// Apply user choices to app windows without changing site or sync metadata.
const reload = `void WebAppBrowserController::ReloadLocalAppearance() {
  internals::ReadLocalAppearance(
      browser()->GetProfile(), app_id(),
      base::BindOnce(&WebAppBrowserController::OnLocalAppearance,
                     weak_ptr_factory_.GetWeakPtr(), ++appearance_version_));
}

void WebAppBrowserController::OnLocalAppearance(unsigned version,
                                                std::string result) {
  if (version != appearance_version_) {
    return;
  }
  local_icon_.reset();
  local_name_ = ParseLocalAppearance(
      result, has_tab_strip() ? nullptr : &local_icon_);
  if (!has_tab_strip()) {
    if (auto* window = BrowserWindow::FromBrowser(browser())) {
      window->UpdateTitleBar();
    }
  }
}

// static
std::u16string WebAppBrowserController::ParseLocalAppearance(
    const std::string& result,
    std::optional<ui::ImageModel>* icon_out) {
  // Only the shell returns this bounded, normalized PNG. The Apps renderer
  // cannot supply either a URL or the bytes to this path.
  // Artwork.ets caps PNGs at StoreKit's 100 KB. Allow 4 base64 characters
  // per 3 bytes and up to 6 JSON bytes per escaped UTF-16 unit.
  constexpr size_t kMaxPngBytes = 100000;
  constexpr size_t kMaxReply =
      ((kMaxPngBytes + 2) / 3) * 4 + 6 * internals::kMaxShortcutNameUnits +
      sizeof(R"({"name":"","icon":"data:image/png;base64,"})");
  if (!result.empty() && result.size() <= kMaxReply) {
    auto data = base::JSONReader::ReadDict(result, base::JSON_PARSE_RFC);
    const auto* name = data ? data->FindString("name") : nullptr;
    const auto* icon = data ? data->FindString("icon") : nullptr;
    constexpr std::string_view prefix = "data:image/png;base64,";
    if (icon_out && icon && icon->starts_with(prefix)) {
      auto png = base::Base64Decode(std::string_view(*icon).substr(prefix.size()));
      if (png && !png->empty()) {
        auto image = gfx::Image::CreateFrom1xPNGBytes(*png);
        if (!image.IsEmpty()) {
          *icon_out = ui::ImageModel::FromImage(image);
        }
      }
    }
    if (name) {
      return base::UTF8ToUTF16(*name);
    }
  }
  return {};
}

`

function patchActionMenu(stage) {
  const manager = 'chrome/browser/ui/views/app_menu/action_app_menu_manager.cc'
  const anchor = `          section.AddAction(kActionRouteMedia);
        }
      });

#if !BUILDFLAG(IS_CHROMEOS)
  if (app_browser_controller->IsInstalled()) {`
  // Keep the action in the tools section. The footer requires a registered
  // browser-wide ActionId, while this row belongs to one installed app.
  const row = `        if (auto edit = WebAppMenuModel::CreateEditAction(
                browser_window_interface_)) {
          edit->SetProperty(AppMenuActionItem::kContainerColorKey,
                            kColorAppMenuToolsAndActionsBackground);
          edit->SetProperty(AppMenuActionItem::kForegroundColorKey,
                            kColorAppMenuToolsAndActionsForeground);
          section.AddActionItem(std::move(edit));
        }
`
  stage(manager, '5e481bf6ebe47561f734dc6c134155c7b203be8a307899dbe0e70e207b2087f5', [
    [anchor, anchor.replace('      });', row+'      });')],
    [`    builder.AddSection(DisplayType::kFooter, [](AppMenuBuilder& section) {
      section.AddAction(kActionUninstallWebApp);`,
     `    builder.AddSection(DisplayType::kFooter,
                       [app_controller](AppMenuBuilder& section) {
      if (app_controller && !app_controller->local_name().empty()) {
        section.AddAction(kActionUninstallWebApp,
                          {.text_override = WebAppMenuModel::UninstallLabel(
                               app_controller->local_name())});
        return;
      }
      section.AddAction(kActionUninstallWebApp);`]
  ])
}

const editAction = `// static
std::u16string WebAppMenuModel::UninstallLabel(const std::u16string& name) {
  return l10n_util::GetStringFUTF16(IDS_UNINSTALL_FROM_OS_LAUNCH_SURFACE,
                                    ui::EscapeMenuLabelAmpersands(name));
}

// static
std::unique_ptr<actions::ActionItem> WebAppMenuModel::CreateEditAction(
    BrowserWindowInterface* browser) {
  if (!EditableApp(browser)) {
    return nullptr;
  }
  auto invoke = base::BindRepeating(
      [](base::WeakPtr<BrowserWindowInterface> owner, actions::ActionItem*,
         actions::ActionInvocationContext) {
        if (owner) {
          EditApp(owner.get());
        }
      },
      browser->GetWeakPtr());
  return actions::ActionItem::Builder(std::move(invoke))
      .SetText(l10n_util::GetStringUTF16(IDS_EDIT))
      .SetImage(ui::ImageModel::FromVectorIcon(EditIcon(), ui::kColorMenuIcon))
      .Build();
}

`

function patchAppMenu(stage) {
  const menu = 'chrome/browser/ui/web_applications/web_app_menu_model.'
  stage(menu+'h', '84b84246c636ffd050e65ed323f6683e5f9f9a3040eb7f7e0c8a63d59ed994fd', [
    ['#include "chrome/browser/ui/toolbar/app_menu_model.h"',
     `#include <memory>
#include <string>

#include "chrome/browser/ui/toolbar/app_menu_model.h"

namespace actions {
class ActionItem;
}  // namespace actions`],
    ['  static constexpr int kExtensionsMenuCommandId = 2;',
     `  static constexpr int kExtensionsMenuCommandId = 2;
  static constexpr int kEditAppCommandId = 3;

  static std::u16string UninstallLabel(const std::u16string& name);
  static std::unique_ptr<actions::ActionItem> CreateEditAction(
      BrowserWindowInterface* browser);`]
  ])
  stage(menu+'cc', 'fe4bdc3227970c103264808ae53087d2a2f4517ebe16c9ed756a92e3aefc8724', [
    ['#include "base/feature_list.h"',
     `#include <utility>

#include "base/feature_list.h"
#include "base/functional/bind.h"
#include "base/functional/callback_helpers.h"
#include "base/memory/weak_ptr.h"`],
    ['#include "chrome/common/chrome_features.h"',
     `#include "chrome/browser/web_applications/os_integration/web_app_shortcut_ohos.h"
#include "chrome/common/chrome_features.h"`],
    ['#include "content/public/common/content_features.h"',
     `#include "content/public/common/content_features.h"
#include "ui/actions/actions.h"`],
    ['bool ShouldAllowOpenInChrome(',
     `// Check the owning window again on activation. Policy or installation
// state can change while the menu is open.
web_app::WebAppBrowserController* EditableApp(BrowserWindowInterface* browser) {
  auto* app = web_app::WebAppBrowserController::From(browser);
  auto* window = browser->GetWindow();
  if (!app || !app->IsInstalled() || !window || !window->GetNativeWindow() ||
      !web_app::internals::CanEditShortcut(browser->GetProfile(), app->app_id())) {
    return nullptr;
  }
  return app;
}

void EditApp(BrowserWindowInterface* browser) {
  if (auto* app = EditableApp(browser)) {
    web_app::internals::ShowSettingsShortcutDialog(
        browser->GetProfile(), app->app_id(),
        browser->GetWindow()->GetNativeWindow(), base::DoNothing());
  }
}

const gfx::VectorIcon& EditIcon() {
  return features::IsRoundedIconsEnabled() ? kEditIcon
                                          : vector_icons::kEditChromeRefreshOldIcon;
}

bool ShouldAllowOpenInChrome(`],
    ['WebAppMenuModel::WebAppMenuModel(',
     editAction+'WebAppMenuModel::WebAppMenuModel('],
    ['    case kUninstallAppCommandId:\n      return',
     `    case kEditAppCommandId:
      return EditableApp(browser()) != nullptr;
    case kUninstallAppCommandId:
      return`],
    ['    case kUninstallAppCommandId:\n      LogMenuAction',
     `    case kEditAppCommandId:
      EditApp(browser());
      break;
    case kUninstallAppCommandId:
      LogMenuAction`],
    ['    AddItemWithIcon(\n        kUninstallAppCommandId,',
     `    if (IsCommandIdEnabled(kEditAppCommandId)) {
      AddItemWithStringIdAndVectorIcon(this, kEditAppCommandId, IDS_EDIT,
                                       EditIcon());
    }
    AddItemWithIcon(
        kUninstallAppCommandId,`],
    [`        l10n_util::GetStringFUTF16(
            IDS_UNINSTALL_FROM_OS_LAUNCH_SURFACE,
            ui::EscapeMenuLabelAmpersands(
                app_browser_controller->GetAppShortName())),`,
     `        UninstallLabel(app_controller && !app_controller->local_name().empty()
                           ? app_controller->local_name()
                           : app_browser_controller->GetAppShortName()),`]
  ])
  patchActionMenu(stage)
}

/** Add Edit to the app window and refresh its title and icon after changes. */
export function patchAppAppearance(stage) {
  const controller = 'chrome/browser/ui/web_applications/web_app_browser_controller.'
  stage(controller+'h', 'e47779cd16284dec25f02bd15ba2031c0264614af1d46c4ce7d8ac822dda0430', [
    ['  ui::ImageModel GetWindowAppIcon() const override;',
     `  void ReloadLocalAppearance();
  const std::u16string& local_name() const { return local_name_; }
  static std::u16string ParseLocalAppearance(
      const std::string& result,
      std::optional<ui::ImageModel>* icon_out = nullptr);
  ui::ImageModel GetWindowAppIcon() const override;`],
    ['  mutable std::optional<ui::ImageModel> app_icon_;',
     `  void OnLocalAppearance(unsigned version, std::string result);
  unsigned appearance_version_ = 0;
  std::u16string local_name_;
  std::optional<ui::ImageModel> local_icon_;
  mutable std::optional<ui::ImageModel> app_icon_;`]
  ])
  stage(controller+'cc', '67d694ed9ee10f7efcbeaf252e5f57eb9d3345b3ba356a142a0efb3079bab6da', [
    ['#include <algorithm>', `#include <algorithm>
#include <string_view>`],
    ['#include "base/callback_list.h"', `#include "base/base64.h"
#include "base/callback_list.h"`],
    ['#include "base/memory/raw_ptr.h"', `#include "base/json/json_reader.h"
#include "base/memory/raw_ptr.h"`],
    ['#include "chrome/browser/web_applications/proto/web_app.pb.h"',
     `#include "chrome/browser/web_applications/os_integration/web_app_shortcut_ohos.h"
#include "chrome/browser/web_applications/proto/web_app.pb.h"`],
    ['  PerformDigitalAssetLinkVerification(browser);',
     '  PerformDigitalAssetLinkVerification(browser);\n  ReloadLocalAppearance();'],
    ['    app_icon_.reset();\n    BrowserWindow::FromBrowser',
     '    app_icon_.reset();\n    ReloadLocalAppearance();\n    BrowserWindow::FromBrowser'],
    ['ui::ImageModel WebAppBrowserController::GetWindowAppIcon() const {',
     reload + `ui::ImageModel WebAppBrowserController::GetWindowAppIcon() const {
  if (local_icon_) {
    return *local_icon_;
  }`],
    [`  std::u16string app_name = base::UTF8ToUTF16(
      provider_->registrar_unsafe().GetAppShortName(app_id()));`,
     `  const std::u16string app_name =
      has_tab_strip() || local_name_.empty() ? GetAppShortName() : local_name_;`]
  ])
  patchAppMenu(stage)
}
