// Node 22+ in the ported Chromium tree. Host one Apps editor for both
// interactive page installs and per-app settings.

/** Bind one browser-owned editor to its opening mode, profile and app. */
export const shortcutHost = `namespace {

using Launch = app_home::mojom::ShortcutLaunch;

// Only the WebContents created by ShowWebDialog has this binding. A URL
// entered in a tab cannot supply a pending install or close another window.
class ShortcutDialogHost final : public ui::WebDialogDelegate {
 public:
  ShortcutDialogHost(const webapps::AppId& app_id,
                     Launch launch,
                     GURL preview,
                     OnDialogClosedCallback done)
      : launch_(launch), preview_(std::move(preview)) {
    set_dialog_content_url(GURL(chrome::kChromeUIAppsURL));
    set_dialog_args(app_id);
    set_dialog_modal_type(ui::mojom::ModalType::kWindow);
    set_dialog_frame_kind(FrameKind::kDialog);
    set_show_dialog_title(false);
    // The Apps editor measured 820 by 699 physical pixels at its 456 DIP
    // width. Round its height up to 389 DIP and allow 52 for Colour (20
    // line + 16 padding + 16 gap). Notices scroll in cr-dialog's body.
    // Cancel and Escape both release the pending request.
    set_show_close_button(false);
    set_can_resize(false);
    // Edit adds a label and origin (two 20 DIP lines with two 6 DIP
    // gaps) around its input. Keep the install footprint unchanged.
    gfx::Size size(456, 441);
    if (launch == Launch::kSettings) {
      size.Enlarge(0, 2 * (20 + 6));
    }
    set_dialog_size(size);
    set_can_close(true);
    set_can_download(false);
    set_allow_default_context_menu(false);
    set_allow_web_contents_creation(false);
    RegisterOnDialogClosedCallback(std::move(done));
  }

  void OnLoadingStateChanged(content::WebContents* contents) override {
    if (!contents->GetUserData(&key_)) {
      contents->SetUserData(&key_, std::make_unique<Binding>(GetWeakPtr()));
    }
  }

  Launch launch() const { return launch_; }
  const GURL& preview() const { return preview_; }

  static ShortcutDialogHost* For(content::WebContents* contents) {
    auto* binding = static_cast<Binding*>(contents->GetUserData(&key_));
    return binding ? static_cast<ShortcutDialogHost*>(binding->dialog.get())
                   : nullptr;
  }

 private:
  struct Binding final : base::SupportsUserData::Data {
    explicit Binding(base::WeakPtr<ui::WebDialogDelegate> owner)
        : dialog(std::move(owner)) {}
    const base::WeakPtr<ui::WebDialogDelegate> dialog;
  };
  static inline constexpr int key_ = 0;
  const Launch launch_;
  const GURL preview_;
};

}  // namespace

void web_app::internals::ShowInstallShortcutDialog(
    Profile* profile,
    const webapps::AppId& app_id,
    GURL preview,
    base::OnceCallback<void(const std::string&)> done) {
  auto* windows = ProfileBrowserCollection::GetForProfile(profile);
  auto* browser = windows ? windows->GetLastActiveBrowser() : nullptr;
  if (!browser || browser->GetProfile() != profile || !browser->GetWindow()) {
    std::move(done).Run("");
    return;
  }
  // The delegate deletes itself on close and reports an empty string for
  // window dismissal. Resume the original install after the window closes.
  auto* dialog = new ShortcutDialogHost(
      app_id, Launch::kInstall, std::move(preview), std::move(done));
  chrome::ShowWebDialog(browser->GetWindow()->GetNativeWindow(), profile, dialog);
}

void web_app::internals::ShowSettingsShortcutDialog(
    Profile* profile,
    const webapps::AppId& app_id,
    gfx::NativeWindow parent,
    base::OnceCallback<void(const std::string&)> done) {
  auto* dialog = new ShortcutDialogHost(app_id, Launch::kSettings, GURL(),
                                        std::move(done));
  chrome::ShowWebDialog(parent, profile, dialog);
}

`

// FinalizeInstallOrUpdateJob also marks Sync as BY_USER. Only actual
// interactive install surfaces can start a new editor.
const fromPage = `bool IsPageInstall(const WebAppRegistrar& registrar,
                   const webapps::AppId& app_id) {
  using Source = webapps::WebappInstallSource;
  const auto source = registrar.GetLatestAppInstallSource(app_id);
  return source == Source::MENU_BROWSER_TAB ||
         source == Source::OMNIBOX_INSTALL_ICON ||
         source == Source::MENU_CREATE_SHORTCUT ||
         source == Source::API_BROWSER_TAB ||
         source == Source::AUTOMATIC_PROMPT_BROWSER_TAB ||
         source == Source::AMBIENT_BADGE_BROWSER_TAB ||
         source == Source::ML_PROMOTION || source == Source::WEB_INSTALL;
}

`

const resume = `  // The app lock is held until on_complete runs. Do not queue another
  // SynchronizeOsIntegration for the same app while showing its editor.
  const auto& registrar = provider_->registrar_unsafe();
  if (options.reason == SHORTCUT_CREATION_BY_USER &&
      options.add_shortcut_to_desktop && options.shortcut_style.empty() &&
      IsPageInstall(registrar, app_id) &&
      internals::CanEditShortcut(&profile_.get(), app_id)) {
    // Read the icon before moving its owner into the continuation.
    auto preview = internals::GetShortcutTilePreview(shortcut_info->favicon);
    internals::ShowInstallShortcutDialog(
        &profile_.get(), app_id, std::move(preview),
        base::BindOnce(
            [](base::WeakPtr<ShortcutSubManager> owner,
               SynchronizeOsOptions options, base::OnceClosure done,
               std::unique_ptr<ShortcutInfo> info, const std::string& style) {
              if (!owner) {
                return;
              }
              if (style.empty()) {
                std::move(done).Run();
                return;
              }
              options.shortcut_style = style;
              ScheduleShortcut(std::move(options), std::move(done),
                               std::move(info));
            },
            weak_ptr_factory_.GetWeakPtr(), std::move(options),
            std::move(on_complete), std::move(shortcut_info)));
    return;
  }
  ScheduleShortcut(std::move(options), std::move(on_complete),
                   std::move(shortcut_info));
}`

/** Continue one shortcut request with the confirmed choice or cancel just its pin. */
export function patchInstall(stage) {
  const os = 'chrome/browser/web_applications/os_integration/'
  stage(os + 'web_app_shortcut_ohos.h', '7c81f0ef7a5f587c8dde02d571510243f845108aa6fb3cce5ac499b5216e5f9b', [
    ['namespace web_app {', '#include "ui/gfx/native_ui_types.h"\n\nnamespace web_app {'],
    ['namespace internals {', `namespace internals {

// StoreKit SDK 26, productViewManager.checkPinShortcutPermitted(label).
// Match the editor's UTF-16 input limit, including names used only in Apps.
inline constexpr size_t kMaxShortcutNameUnits = 255;

// Preview the desktop PNG without changing any files on cancellation.
GURL GetShortcutTilePreview(const gfx::ImageFamily& favicon);

// Implemented by the Apps WebUI. The current profile owns the request.
void ReadLocalAppearance(Profile* profile, const webapps::AppId& app_id,
                         base::OnceCallback<void(std::string)> reply);
bool CanEditShortcut(Profile* profile, const webapps::AppId& app_id);
void ShowInstallShortcutDialog(
    Profile* profile,
    const webapps::AppId& app_id,
    GURL preview,
    base::OnceCallback<void(const std::string&)> done);
void ShowSettingsShortcutDialog(
    Profile* profile,
    const webapps::AppId& app_id,
    gfx::NativeWindow parent,
    base::OnceCallback<void(const std::string&)> done);`]
  ])
  const begin = `void ShortcutSubManager::CreateShortcut(
    const webapps::AppId& app_id,
    std::optional<SynchronizeOsOptions> synchronize_options,
    base::OnceClosure on_complete,
    std::unique_ptr<ShortcutInfo> shortcut_info) {
  SynchronizeOsOptions options =
      synchronize_options.value_or(SynchronizeOsOptions());`
  const end = 'void ShortcutSubManager::UpdateShortcut('
  stage(os + 'shortcut_sub_manager.cc', '37d4606bb6b47dac47e37943f9c490010ac86384f1c42345fd782634354be2f5', [
    ['#include "chrome/common/pref_names.h"', `#include "chrome/browser/web_applications/os_integration/web_app_shortcut_ohos.h"
#include "components/webapps/browser/installable/installable_metrics.h"
#include "chrome/common/pref_names.h"`],
    [begin, `namespace {

${fromPage}void ScheduleShortcut(SynchronizeOsOptions options,
                      base::OnceClosure on_complete,
                      std::unique_ptr<ShortcutInfo> shortcut_info) {`],
    ['  shortcut_info->portal_token = options.portal_token;\n#endif  // BUILDFLAG(IS_LINUX)',
     `  shortcut_info->portal_token = options.portal_token;
#elif BUILDFLAG(IS_OHOS)
  shortcut_info->shortcut_style = std::move(options.shortcut_style);
#endif`],
    [end, `}  // namespace

${begin}
${resume}

${end}`]
  ])
  stage('chrome/browser/resources/app_home/app_list.ts', 'cec561ca5d121f231ccf05554077a4d29dd16c045c328704f2f184e62bd62fbc', [
    ['import {browserProxyFactory} from', 'import {browserProxyFactory, ShortcutLaunch} from'],
    ["import {getHtml} from './app_list.html.js';",
     `import {getHtml} from './app_list.html.js';
import {showShortcutDialog} from './shortcut_dialog.js';`],
    ['export interface ActionMenuModel {', `// One channel per Apps document. Signal a changed ID only. Each open grid
// reads the appearance from its own profile using the normal tile binding.
const localEdits = new BroadcastChannel('app-local-appearance');

export interface ActionMenuModel {`],
    ['  private listenerIds_: number[] = [];', `  private listenerIds_: number[] = [];
  private readonly onLocalEdit_ = (event: MessageEvent<unknown>) => {
    const app = this.apps_.find(item => item.id === event.data);
    if (app?.canEditShortcut) {
      this.addApp_({...app});
    }
  };`],
    ['    super.connectedCallback();', `    super.connectedCallback();
    localEdits.addEventListener('message', this.onLocalEdit_);`],
    ['    super.disconnectedCallback();', `    super.disconnectedCallback();
    localEdits.removeEventListener('message', this.onLocalEdit_);`],
    ['      this.apps_ = result.appList;', `      const app = result.appList[0];
      if (app && app.shortcutLaunch !== ShortcutLaunch.kGrid) {
        this.remove();
        document.querySelector('deprecated-apps-link')?.remove();
        const edit = app.shortcutLaunch === ShortcutLaunch.kSettings;
        const notify = edit ? () => localEdits.postMessage(app.id) : undefined;
        showShortcutDialog(app, notify, edit);
        return;
      }
      this.apps_ = result.appList;`]
  ])
}
