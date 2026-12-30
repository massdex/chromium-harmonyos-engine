// Node 22+ in the pinned, ported Chromium tree. All changes go through harden.mjs.
import {installHost, patchInstall} from './install.mjs'

function patchShortcutApi(stage) {
  stage('chrome/browser/ui/webui/app_home/app_home.mojom', '7b959cbe527a06c08d4cf745bd8382f3c9493272eb340f3fbce946622518c78b', [
    ['  // The type of the app.',
     `  // Editable only for an installed, user-controlled web app in this profile.
  bool can_edit_shortcut;
  // Only the browser-created install window sets this, never a page URL.
  bool edit_on_open;
  // The type of the app.`],
    [`// Renderer to browser interface to support chrome://apps WebUI.
interface PageHandler {`,
     `// Keep the app identifier separate from selections. No URLs, paths or image
// bytes are accepted from the Apps renderer.
enum ShortcutPreview {
  kPinned,
  kEdit,
  kChoose,
  kDiscard,
};

struct ShortcutStyle {
  uint8 background;
  uint32 colour;
  uint8 side;
  bool original;
  uint32 selection;
};

// Renderer to browser interface to support chrome://apps WebUI.
interface PageHandler {
  GetShortcutPreview(string app_id, ShortcutPreview request, uint32 selection)
      => (string preview);
  CreateStyledShortcut(string app_id, ShortcutStyle style) => (bool scheduled);
  CancelInstallShortcut();`]
  ])
  stage('chrome/browser/ui/webui/app_home/app_home_page_handler.h', 'becea2cd2845bbbe0b89a7ef1ab55ab997b1948bc63dab0649c3aafc94526ab8', [
    ['  void CreateAppShortcut(',
     `  // App-specific HarmonyOS shortcut artwork. The app ID is scoped to profile_.
  void GetShortcutPreview(const std::string& app_id,
                          app_home::mojom::ShortcutPreview request,
                          uint32_t selection,
                          GetShortcutPreviewCallback callback) override;
  void CreateStyledShortcut(const std::string& app_id,
                            app_home::mojom::ShortcutStylePtr style,
                            CreateStyledShortcutCallback callback) override;
  bool CanEditShortcut(const std::string& app_id) const;
  void CancelInstallShortcut() override;
  void CreateAppShortcut(`]
  ])
  stage('chrome/browser/ui/webui/app_home/BUILD.gn', '30a24102423f5d3454ec467f21b3c85c3d7c592d4de133239ed1ffeb06842319', [
    ['    "//chrome/browser/resources/app_home:resources",',
     `    "//chrome/browser/resources/app_home:resources",
    "//ohos/adapter:adapter",
    "//ui/web_dialogs",`]
  ])
  stage('chrome/browser/ui/webui/app_home/app_home_page_handler.cc', '82c045f7029141012528daac4645e17ec174abf93a66263ceaf1047e1692ece8', [
    ['#include "base/check_deref.h"',
     `#include <memory>

#include "base/json/json_writer.h"
#include "base/supports_user_data.h"
#include "base/task/bind_post_task.h"
#include "chrome/browser/ui/browser_window/public/profile_browser_collection.h"
#include "chrome/common/webui_url_constants.h"
#include "chrome/browser/web_applications/extensions/web_app_extension_shortcut.h"
#include "chrome/browser/web_applications/os_integration/os_integration_sub_manager.h"
#include "chrome/browser/web_applications/os_integration/web_app_shortcut.h"
#include "chrome/browser/web_applications/os_integration/web_app_shortcut_ohos.h"
#include "content/public/browser/render_frame_host.h"
#include "content/public/browser/web_contents.h"
#include "ohos/adapter/web_app/web_app_adapter.h"
#include "ui/gfx/geometry/size.h"
#include "ui/web_dialogs/web_dialog_delegate.h"

#include "base/check_deref.h"`],
    ['namespace webapps {', installHost + `bool web_app::internals::CanEditShortcut(
    Profile* profile, const webapps::AppId& app_id) {
  auto* provider = web_app::WebAppProvider::GetForWebApps(profile);
  if (!provider || profile->IsOffTheRecord()) {
    return false;
  }
  const auto& registrar = provider->registrar_unsafe();
  const auto state = registrar.GetInstallState(app_id);
  return !registrar.IsInstalledByPolicy(app_id) &&
         (state == web_app::proto::INSTALLED_WITH_OS_INTEGRATION ||
          state == web_app::proto::INSTALLED_WITHOUT_OS_INTEGRATION) &&
         registrar.AppMatches(app_id,
                              web_app::WebAppFilter::IsAppSurfaceableToUser()) &&
         registrar.AppMatches(app_id, web_app::WebAppFilter::InstalledByUser()) &&
         !registrar.AppMatches(app_id, web_app::WebAppFilter::IsIsolatedApp() |
                                          web_app::WebAppFilter::IsIsolatedSubApp());
}

namespace webapps {`],
    ['  app_info->is_locally_installed = is_locally_installed;',
     `  app_info->is_locally_installed = is_locally_installed;
  app_info->can_edit_shortcut = CanEditShortcut(app_id);`],
    ['  FillWebAppInfoList(&result);',
     `  if (auto* dialog = InstallShortcutDialog::For(web_ui_->GetWebContents())) {
    const std::string app_id = dialog->GetDialogArgs();
    if (CanEditShortcut(app_id)) {
      auto app = CreateAppInfoPtrFromWebApp(app_id, /*is_update=*/false);
      app->edit_on_open = true;
      result.push_back(std::move(app));
    } else {
      dialog->OnDialogCloseFromWebUI("");
    }
    std::move(callback).Run(std::move(result));
    return;
  }
  FillWebAppInfoList(&result);`],
    ['void AppHomePageHandler::CreateAppShortcut(',
     `bool AppHomePageHandler::CanEditShortcut(const std::string& app_id) const {
  auto* dialog = InstallShortcutDialog::For(web_ui_->GetWebContents());
  return (!dialog || dialog->GetDialogArgs() == app_id) &&
         web_app::internals::CanEditShortcut(profile_, app_id);
}

void AppHomePageHandler::CancelInstallShortcut() {
  if (auto* dialog = InstallShortcutDialog::For(web_ui_->GetWebContents())) {
    dialog->OnDialogCloseFromWebUI("");
  }
}

// The UI can ask for pixels, never a filesystem path. Resolve the installed
// app again on every call, including when the user completes a long edit.
void AppHomePageHandler::GetShortcutPreview(
    const std::string& app_id,
    app_home::mojom::ShortcutPreview request,
    uint32_t selection,
    GetShortcutPreviewCallback callback) {
  if (!CanEditShortcut(app_id) ||
      (request == app_home::mojom::ShortcutPreview::kChoose &&
       !web_ui_->GetWebContents()->GetPrimaryMainFrame()
            ->HasTransientUserActivation())) {
    std::move(callback).Run("");
    return;
  }
  auto directory = web_app::GetOsIntegrationResourcesDirectoryForApp(
      profile_->GetPath(), app_id, GURL());
  auto icon = web_app::internals::GetIconFilePath(
      directory, base::UTF8ToUTF16(
                     web_app_provider_->registrar_unsafe().GetAppShortName(app_id)));
  auto reply = std::make_shared<GetShortcutPreviewCallback>(
      base::BindPostTaskToCurrentDefault(std::move(callback)));
  ohos::adapter::WebAppAdapter::GetInstance().GetShortcutPreview(
      app_id, icon.value(), static_cast<int>(request), selection,
      [reply](std::string result) {
        if (*reply) {
          std::move(*reply).Run(std::move(result));
        }
      });
}

void AppHomePageHandler::CreateStyledShortcut(
    const std::string& app_id,
    app_home::mojom::ShortcutStylePtr style,
    CreateStyledShortcutCallback callback) {
  if (!CanEditShortcut(app_id) ||
      !web_ui_->GetWebContents()->GetPrimaryMainFrame()
           ->HasTransientUserActivation()) {
    std::move(callback).Run(false);
    return;
  }
  base::DictValue choice;
  choice.Set("background", static_cast<int>(style->background));
  choice.Set("colour", static_cast<double>(style->colour));
  choice.Set("side", static_cast<int>(style->side));
  choice.Set("original", style->original);
  choice.Set("selection", static_cast<double>(style->selection));
  auto selection = base::WriteJson(choice).value();
  if (auto* dialog = InstallShortcutDialog::For(web_ui_->GetWebContents())) {
    std::move(callback).Run(true);
    dialog->OnDialogCloseFromWebUI(selection);
    return;
  }
  web_app::ShortcutLocations locations;
  locations.on_desktop = true;
  auto options = web_app::ConvertShortcutLocationsToSynchronizeOptions(
      locations, web_app::SHORTCUT_CREATION_BY_USER);
  options.shortcut_style = std::move(selection);
  web_app_provider_->scheduler().SynchronizeOsIntegration(
      app_id, base::BindOnce(std::move(callback), true), std::move(options),
      /*upgrade_to_fully_installed_if_installed=*/true);
}

void AppHomePageHandler::CreateAppShortcut(`]
  ])
}

function patchApps(stage) {
  stage('chrome/browser/resources/app_home/app_item.ts', '4b782bcd53146f4b0cbdd95633a47bd116689ecc77c330635c4646def42f6eaf', [
    ['import {CrLitElement} from',
     `import type {PropertyValues} from 'chrome://resources/lit/v3_0/lit.rollup.js';
import {CrLitElement} from`],
    ['import {UserDisplayMode} from',
     `import {pinnedShortcut, showShortcutDialog} from './shortcut_dialog.js';
import {UserDisplayMode} from`],
    ['      appInfo: {type: Object},',
     `      appInfo: {type: Object},
      pinned_: {type: String},`],
    ['  accessor appInfo: AppInfo = {',
     `  private accessor pinned_ = '';
  private pinnedId_ = '';
  private revision_ = 0;

  accessor appInfo: AppInfo = {
    editOnOpen: false,
    canEditShortcut: false,`],
    ['  closeContextMenu() {',
     `  override updated(changed: PropertyValues<this>) {
    super.updated(changed);
    if (changed.has('appInfo')) {
      void this.refreshIcon_();
    }
  }

  closeContextMenu() {`],
    [`  protected onCreateShortcutItemClick_() {
    if (this.appInfo.id) {
      browserProxyFactory.getInstance().handler.createAppShortcut(
          this.appInfo.id);
      recordUserAction(AppHomeUserAction.CREATE_SHORTCUT);
    }
    this.closeContextMenu();
  }

`,
     `  // Read only the approved, profile-local override. Ignore responses for an
  // older app or from before a more recent pin.
  private async refreshIcon_() {
    const revision = ++this.revision_;
    const app = this.appInfo;
    const pinned = app.canEditShortcut ? await pinnedShortcut(app.id) : '';
    if (this.isConnected && revision === this.revision_ && app === this.appInfo) {
      this.pinnedId_ = app.id;
      this.pinned_ = pinned;
    }
  }

  protected onCreateShortcutItemClick_() {
    const app = this.appInfo;
    this.closeContextMenu();
    if (!app.id) {
      return;
    }
    recordUserAction(AppHomeUserAction.CREATE_SHORTCUT);
    if (!app.canEditShortcut) {
      browserProxyFactory.getInstance().handler.createAppShortcut(app.id);
      return;
    }
    showShortcutDialog(app, () => {
      if (this.isConnected && this.appInfo.id === app.id) {
        void this.refreshIcon_();
      }
    });
  }

`],
    ['    const url = new URL(this.appInfo.iconUrl);',
     `    if (this.pinned_ && this.appInfo.canEditShortcut &&
        this.pinnedId_ === this.appInfo.id) {
      return this.pinned_;
    }
    const url = new URL(this.appInfo.iconUrl);`]
  ])
  stage('chrome/browser/resources/app_home/BUILD.gn', '74e6dd528f23ad897c7573e8173fe6edca222f0064d912bf9ef9f1577601d5b1', [
    ['    "app_item.ts",',
     `    "app_item.ts",
    "shortcut_dialog.ts",
    "shortcut_dialog.html.ts",`],
    ['    "app_item.css",',
     `    "app_item.css",
    "shortcut_dialog.css",`]
  ])
}

function patchRequest(stage) {
  stage('chrome/browser/web_applications/os_integration/os_integration_sub_manager.h', '8629e060345cd8f6e14b6f08b960f92791ccb30d1e282bc1f6b129e34ed5a1bd', [
    ['  std::string portal_token;',
     `  std::string portal_token;
#elif BUILDFLAG(IS_OHOS)
  // Transient selection for one user-initiated shortcut request.
  std::string shortcut_style;`]
  ])
  stage('chrome/browser/web_applications/os_integration/web_app_shortcut.h', '276001404e72a16ad91d51c24a0f57d220995430ab9b89a6c00b2a8c766bd69f', [
    ['  bool open_as_window = true;',
     `  bool open_as_window = true;
  std::string shortcut_style;`]
  ])
  patchInstall(stage)
}

function patchAdapter(stage) {
  stage('ohos/adapter/web_app/web_app_adapter.h', '3163ac7e5880f618f458c3323f0b866da4073e5c5f9cb7bfbbee96688f5320f0', [
    ['#include <string>',
     `#include <cstdint>
#include <functional>
#include <string>`],
    ['  bool openAsWindow = true;',
     `  bool openAsWindow = true;
  std::string shortcutStyle = "";`],
    ['  bool CreateDesktopShortcut(',
     `  // Return a preview via the ArkUI picker without blocking the browser.
  void GetShortcutPreview(const std::string& app_id,
                          const std::string& icon,
                          int request,
                          uint32_t selection,
                          std::function<void(std::string)> reply);

  bool CreateDesktopShortcut(`]
  ])
  stage('ohos/adapter/web_app/web_app_adapter.cc', 'e4ad60f8af772befd07417995ec34da9f0c5e90b1fa54d2bbb84193e7ccbaa6d', [
    ['bool WebAppAdapter::CreateDesktopShortcut(',
     `void WebAppAdapter::GetShortcutPreview(
    const std::string& app_id,
    const std::string& icon,
    int request,
    uint32_t selection,
    std::function<void(std::string)> reply) {
  auto* func = ohos::adapter::GetJSFunction("WebAppAdapter.GetShortcutPreview");
  if (!func) {
    reply("");
    return;
  }
  func->InvokeAsync<void>(app_id, icon, request, selection, reply);
}

bool WebAppAdapter::CreateDesktopShortcut(`],
    ['  JSBIND_PROPERTY(openAsWindow);',
     `  JSBIND_PROPERTY(openAsWindow);
  JSBIND_PROPERTY(shortcutStyle);`]
  ])
}

/** Add a profile-bound editor to Apps and carry its choice through OS integration. */
export function installShortcutEditor(stage) {
  patchShortcutApi(stage)
  patchApps(stage)
  patchRequest(stage)
  patchAdapter(stage)
}
