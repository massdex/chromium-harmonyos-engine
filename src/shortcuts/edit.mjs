// Node 22+ in the pinned, ported Chromium tree. All changes go through harden.mjs.
import {patchAppAppearance} from './appearance.mjs'
import {patchApps} from './grid.mjs'
import {patchAppSettings} from './settings.mjs'
import {shortcutHost, patchInstall} from './install.mjs'

function patchShortcutApi(stage) {
  stage('chrome/browser/ui/webui/app_home/app_home.mojom', '7b959cbe527a06c08d4cf745bd8382f3c9493272eb340f3fbce946622518c78b', [
    ['struct AppInfo {', `// Assigned by a browser-owned WebDialog, never by a page URL.
enum ShortcutLaunch {
  kGrid,
  kInstall,
  kSettings,
};

struct AppInfo {`],
    ['  // The type of the app.',
     `  // Editable only for an installed, user-controlled web app in this profile.
  bool can_edit_shortcut;
  ShortcutLaunch shortcut_launch;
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

// An alias can accompany any action. Only an explicit replacement can
// remove a shortcut, and only after a second ownership check in the shell.
enum ShortcutAction {
  kCreate,
  kSave,
  kReplace,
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
  CreateStyledShortcut(string app_id, ShortcutStyle style, string name,
                       ShortcutAction action)
      => (bool scheduled);
  CloseShortcutDialog();`]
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
                            const std::string& name,
                            app_home::mojom::ShortcutAction action,
                            CreateStyledShortcutCallback callback) override;
  void AppEdited(const std::string& app_id,
                 CreateStyledShortcutCallback callback,
                 bool saved);
  bool CanEditShortcut(const std::string& app_id) const;
  void CloseShortcutDialog() override;
  void CreateAppShortcut(`]
  ])
  stage('chrome/browser/ui/webui/app_home/BUILD.gn', '30a24102423f5d3454ec467f21b3c85c3d7c592d4de133239ed1ffeb06842319', [
    ['    "//chrome/browser/resources/app_home:resources",',
     `    "//chrome/browser/resources/app_home:resources",
    "//chrome/browser/ui/web_applications",
    "//ohos/adapter:adapter",
    "//ui/web_dialogs",`]
  ])
  stage('chrome/browser/ui/webui/app_home/app_home_page_handler.cc', '82c045f7029141012528daac4645e17ec174abf93a66263ceaf1047e1692ece8', [
    ['#include "base/check_deref.h"',
     `#include <memory>

#include "base/json/json_writer.h"
#include "base/strings/string_util.h"
#include "base/supports_user_data.h"
#include "base/task/bind_post_task.h"
#include "chrome/browser/ui/browser_window/public/profile_browser_collection.h"
#include "chrome/browser/ui/web_applications/web_app_browser_controller.h"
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
    ['namespace webapps {', shortcutHost + `bool web_app::internals::CanEditShortcut(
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

// Chrome derives the file location only from the installed identity. A local
// display name is never a filename, part of the launch intent or a web origin.
namespace {
base::FilePath ShortcutTile(Profile* profile, const webapps::AppId& app_id) {
  auto directory = web_app::GetOsIntegrationResourcesDirectoryForApp(
      profile->GetPath(), app_id, GURL());
  auto* provider = web_app::WebAppProvider::GetForWebApps(profile);
  return web_app::internals::GetIconFilePath(
      directory,
      base::UTF8ToUTF16(provider->registrar_unsafe().GetAppShortName(app_id)));
}

bool ValidAppName(const std::string& name) {
  const auto utf16 = base::UTF8ToUTF16(name);
  if (utf16.size() > web_app::internals::kMaxShortcutNameUnits ||
      base::TrimWhitespace(utf16, base::TRIM_ALL).empty()) {
    return false;
  }
  for (const auto c : utf16) {
    if (c < 32 || (c >= 127 && c <= 159) || (c >= 0x2028 && c <= 0x202e) ||
        (c >= 0x2066 && c <= 0x2069)) {
      return false;
    }
  }
  return true;
}
}  // namespace

void web_app::internals::ReadLocalAppearance(
    Profile* profile, const webapps::AppId& app_id,
    base::OnceCallback<void(std::string)> reply) {
  auto posted = base::BindPostTaskToCurrentDefault(std::move(reply));
  if (!CanEditShortcut(profile, app_id)) {
    std::move(posted).Run("");
    return;
  }
  using ohos::adapter::WebAppAdapter;
  WebAppAdapter::GetInstance().GetShortcutPreview(
      app_id, ShortcutTile(profile, app_id).value(),
      static_cast<int>(app_home::mojom::ShortcutPreview::kPinned), 0,
      WebAppAdapter::ReplyOnce(std::move(posted)));
}

namespace webapps {`],
    ['  app_info->is_locally_installed = is_locally_installed;',
     `  app_info->is_locally_installed = is_locally_installed;
  app_info->can_edit_shortcut = CanEditShortcut(app_id);`],
    ['  FillWebAppInfoList(&result);',
     `  if (auto* dialog = ShortcutDialogHost::For(web_ui_->GetWebContents())) {
    const std::string app_id = dialog->GetDialogArgs();
    if (CanEditShortcut(app_id)) {
      auto app = CreateAppInfoPtrFromWebApp(app_id, /*is_update=*/false);
      app->shortcut_launch = dialog->launch();
      if (dialog->preview().is_valid()) {
        app->icon_url = dialog->preview();
      }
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
  auto* dialog = ShortcutDialogHost::For(web_ui_->GetWebContents());
  return (!dialog || dialog->GetDialogArgs() == app_id) &&
         web_app::internals::CanEditShortcut(profile_, app_id);
}

void AppHomePageHandler::CloseShortcutDialog() {
  if (auto* dialog = ShortcutDialogHost::For(web_ui_->GetWebContents())) {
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
  const auto icon = ShortcutTile(profile_, app_id);
  using ohos::adapter::WebAppAdapter;
  WebAppAdapter::GetInstance().GetShortcutPreview(
      app_id, icon.value(), static_cast<int>(request), selection,
      WebAppAdapter::ReplyOnce(
          base::BindPostTaskToCurrentDefault(std::move(callback))));
}

void AppHomePageHandler::CreateStyledShortcut(
    const std::string& app_id,
    app_home::mojom::ShortcutStylePtr style,
    const std::string& name,
    app_home::mojom::ShortcutAction action,
    CreateStyledShortcutCallback callback) {
  if (!CanEditShortcut(app_id) || !ValidAppName(name) ||
      !web_ui_->GetWebContents()->GetPrimaryMainFrame()
           ->HasTransientUserActivation()) {
    std::move(callback).Run(false);
    return;
  }
  auto* host = ShortcutDialogHost::For(web_ui_->GetWebContents());
  using Action = app_home::mojom::ShortcutAction;
  const bool editing = action != Action::kCreate;
  if (host && (host->launch() == Launch::kSettings) != editing) {
    std::move(callback).Run(false);
    return;
  }
  base::DictValue choice;
  choice.Set("background", static_cast<int>(style->background));
  choice.Set("colour", static_cast<double>(style->colour));
  choice.Set("side", static_cast<int>(style->side));
  choice.Set("original", style->original);
  choice.Set("selection", static_cast<double>(style->selection));
  const auto& registrar = web_app_provider_->registrar_unsafe();
  const auto original = registrar.GetAppShortName(app_id);
  choice.Set("name", name == original ? "" : name);
  if (host && !editing) {
    std::move(callback).Run(true);
    host->OnDialogCloseFromWebUI(base::WriteJson(choice).value());
    return;
  }
  // After the shell finishes, both grid actions read the saved appearance.
  // This also leaves open windows unchanged if the user refuses the pin.
  auto refreshed = base::BindOnce(&AppHomePageHandler::AppEdited,
                                  weak_ptr_factory_.GetWeakPtr(), app_id,
                                  std::move(callback));
  if (editing) {
    choice.Set("replacePin", action == Action::kReplace);
    const bool window = registrar.AppMatches(
        app_id, web_app::WebAppFilter::OpensInDedicatedWindow());
    ohos::adapter::DesktopShortcut shortcut{
        app_id, original, ShortcutTile(profile_, app_id).value(), "", window,
        base::WriteJson(choice).value()};
    using ohos::adapter::WebAppAdapter;
    WebAppAdapter::GetInstance().EditApp(
        shortcut, WebAppAdapter::ReplyOnce<bool>(
                      base::BindPostTaskToCurrentDefault(std::move(refreshed))));
    return;
  }
  web_app::ShortcutLocations locations;
  locations.on_desktop = true;
  auto options = web_app::ConvertShortcutLocationsToSynchronizeOptions(
      locations, web_app::SHORTCUT_CREATION_BY_USER);
  options.shortcut_style = base::WriteJson(choice).value();
  web_app_provider_->scheduler().SynchronizeOsIntegration(
      app_id, base::BindOnce(std::move(refreshed), true), std::move(options),
      /*upgrade_to_fully_installed_if_installed=*/true);
}

void AppHomePageHandler::AppEdited(const std::string& app_id,
                                    CreateStyledShortcutCallback callback,
                                    bool saved) {
  if (!saved || !CanEditShortcut(app_id)) {
    std::move(callback).Run(false);
    return;
  }
  // Refresh only windows in this profile. Never fabricate a manifest change.
  ProfileBrowserCollection::GetForProfile(profile_)->ForEach(
      [&](BrowserWindowInterface* browser) {
        auto* app = web_app::WebAppBrowserController::From(browser);
        if (app && app->app_id() == app_id) {
          app->ReloadLocalAppearance();
        }
        return true;
      });
  std::move(callback).Run(true);
}

void AppHomePageHandler::CreateAppShortcut(`]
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

/** Bind the shared editor to profile-local saves and explicit desktop pins. */
export function installShortcutEditor(stage) {
  patchShortcutApi(stage)
  patchApps(stage)
  patchAppSettings(stage)
  patchRequest(stage)
  patchAppAppearance(stage)
}
