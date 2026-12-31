// Chromium 159. App Settings owns its button and never accepts an app id,
// URL, profile or shortcut data from its renderer.

const handler = `void WebAppSettingsUI::BindInterface(
    mojo::PendingReceiver<app_management::mojom::LocalAppAppearance> receiver) {
  appearance_receiver_.reset();
  weak_.InvalidateWeakPtrs();
  editing_ = false;
  appearance_receiver_.Bind(std::move(receiver));
}

webapps::AppId WebAppSettingsUI::CurrentApp() {
  const auto& url = web_ui()->GetWebContents()->GetLastCommittedURL();
  if (!url.SchemeIs("chrome") ||
      url.host() != chrome::kChromeUIWebAppSettingsHost) {
    return {};
  }
  auto id = web_app::GetAppIdFromAppSettingsUrl(url);
  auto* profile = Profile::FromWebUI(web_ui());
  if (id.empty() || !web_app::internals::CanEditShortcut(profile, id)) {
    return {};
  }
  return id;
}

void WebAppSettingsUI::RequestAppearance(bool edit,
                                         RequestAppearanceCallback callback) {
  const auto id = CurrentApp();
  if (id.empty() || editing_) {
    std::move(callback).Run("");
    return;
  }
  auto* contents = web_ui()->GetWebContents();
  const auto parent = contents->GetTopLevelNativeWindow();
  if (!edit || !parent ||
      !contents->GetPrimaryMainFrame()->HasTransientUserActivation()) {
    // A refused dialog does not make an eligible app unavailable.
    Read(std::move(callback), id, "");
    return;
  }
  editing_ = true;
  web_app::internals::ShowSettingsShortcutDialog(
      Profile::FromWebUI(web_ui()), id, parent,
      base::BindOnce(&WebAppSettingsUI::Read, weak_.GetWeakPtr(),
                     std::move(callback), id));
}

// Re-read committed state on dialog close, even on cancellation. Never trust
// a value passed to the close callback as the new appearance.
void WebAppSettingsUI::Read(RequestAppearanceCallback callback,
                            const webapps::AppId& id,
                            const std::string&) {
  editing_ = false;
  if (id != CurrentApp()) {
    std::move(callback).Run("");
    return;
  }
  web_app::internals::ReadLocalAppearance(
      Profile::FromWebUI(web_ui()), id,
      base::BindOnce(&WebAppSettingsUI::Reply, weak_.GetWeakPtr(),
                     std::move(callback), id));
}

void WebAppSettingsUI::Reply(RequestAppearanceCallback callback,
                             const webapps::AppId& id,
                             std::string value) {
  if (id != CurrentApp()) {
    value.clear();
  } else if (value.empty()) {
    // An eligible app may have no override yet. Reserve "" for unavailable.
    value = "{}";
  }
  std::move(callback).Run(std::move(value));
}

`

const actions = `  protected readonly editLabel_ = editLabel;
  protected accessor editable_: boolean = false;
  protected accessor editing_: boolean = false;
  protected accessor local_: ReturnType<typeof parseAppearance>;
  private readonly appearanceRemote_ = LocalAppAppearance.getRemote();
  private revision_ = 0;

  protected onEditClick_() {
    if (this.editable_ && !this.editing_) {
      void this.appearance_('edit');
    }
  }

  private async appearance_(action: 'read'|'edit') {
    const id = this.app_.id;
    const revision = ++this.revision_;
    this.editing_ = action === 'edit';
    try {
      const {value} = await this.appearanceRemote_.requestAppearance(
          action === 'edit');
      if (this.isConnected && this.app_.id === id && revision === this.revision_) {
        this.editable_ = !!value;
        this.local_ = parseAppearance(value);
      }
    } catch {
      // A dismissed or detached window leaves the last appearance unchanged.
    } finally {
      if (revision === this.revision_) {
        this.editing_ = false;
      }
    }
  }

`

/** Place Edit beside Uninstall and reuse the browser-owned Apps dialog. */
export function patchAppSettings(stage) {
  const ui = 'chrome/browser/resources/app_settings/'
  const guards = '#if BUILDFLAG(IS_WIN) || BUILDFLAG(IS_MAC) || BUILDFLAG(IS_LINUX)'
  const bindings = 'ui/webui/resources/cr_components/app_management/app_management.mojom'
  stage(bindings, 'c6c8b8a64b062b4c9a1c89d8f68097b7cab78497cd1df6c8714e2ec2dfb6bd0f', [
    ['interface PageHandlerFactory {', `// Bound only by chrome://app-settings. The document identifies the app.
interface LocalAppAppearance {
  // Returns the local appearance as JSON, or an empty string if unavailable.
  RequestAppearance(bool edit) => (string value);
};

interface PageHandlerFactory {`]
  ])
  stage('chrome/browser/ui/webui/app_settings/web_app_settings_ui.h', 'be9929da997dd2d42c30ecc1a5ee5b8fb948791e4b8a10d12bea28e3243c5872', [
    ...['#include "chrome/common/webui_url_constants.h"', 'class WebAppSettingsUI;'].map(line =>
      [guards + '\n' + line, guards + ' || BUILDFLAG(IS_OHOS)\n' + line]),
    ['#include "base/scoped_observation.h"', `#include <string>

#include "base/memory/weak_ptr.h"
#include "base/scoped_observation.h"
#include "mojo/public/cpp/bindings/receiver.h"`],
    [bindings + '-forward.h', bindings + '.h'],
    ['public web_app::WebAppInstallManagerObserver {', `public app_management::mojom::LocalAppAppearance,
                         public web_app::WebAppInstallManagerObserver {`],
    ['  // WebAppInstallManagerObserver:', `  void BindInterface(
      mojo::PendingReceiver<app_management::mojom::LocalAppAppearance> receiver);

  // WebAppInstallManagerObserver:`],
    ['  WEB_UI_CONTROLLER_TYPE_DECL();', `  void RequestAppearance(bool edit, RequestAppearanceCallback callback) override;
  webapps::AppId CurrentApp();
  void Read(RequestAppearanceCallback callback, const webapps::AppId& id,
            const std::string& result);
  void Reply(RequestAppearanceCallback callback, const webapps::AppId& id,
             std::string value);

  bool editing_ = false;
  mojo::Receiver<app_management::mojom::LocalAppAppearance>
      appearance_receiver_{this};
  base::WeakPtrFactory<WebAppSettingsUI> weak_{this};

  WEB_UI_CONTROLLER_TYPE_DECL();`]
  ])
  stage('chrome/browser/ui/webui/app_settings/web_app_settings_ui.cc', '82ea8cca68f08fbe2abca2d23ec5ca2e7950deb9af296334eca62b50816ee1c8', [
    ['#include "chrome/browser/profiles/profile.h"',
     `#include "base/functional/bind.h"
#include "chrome/browser/web_applications/os_integration/web_app_shortcut_ohos.h"
#include "content/public/browser/render_frame_host.h"
#include "chrome/browser/profiles/profile.h"`],
    ['void WebAppSettingsUI::BindInterface(', handler + 'void WebAppSettingsUI::BindInterface(']
  ])
  stage(ui + 'BUILD.gn', '29af89da5c76547b64228983ebc9e417b70507f1771ddfe2e4c88fee8e2d6f8e', [
    ['    "app.ts",', '    "app.ts",\n    "shortcut_appearance.ts",']
  ])
  stage(ui + 'app.ts', '405c4bfeefb4bb90debce26a78aed1be9003b0ef38ba4e89574defa4a40ed136', [
    ["import './uninstall_button.js';", `import 'chrome://resources/cr_elements/cr_button/cr_button.js';
import './uninstall_button.js';`],
    ['import {browserProxyFactory} from', 'import {browserProxyFactory, LocalAppAppearance} from'],
    ['import {createDummyApp} from', `import {editLabel, parseAppearance} from './shortcut_appearance.js';
import {createDummyApp} from`],
    ['      iconUrl_: {type: String},', `      iconUrl_: {type: String},
      editable_: {type: Boolean},
      editing_: {type: Boolean},
      local_: {type: Object},`],
    ['  override connectedCallback()', actions + '  override connectedCallback()'],
    ['      this.hidden = false;', '      this.hidden = false;\n      void this.appearance_(\'read\');'],
    ["    return this.app_.title || '';", "    return this.local_?.name || this.app_.title || '';"]
  ])
  stage(ui + 'app.html.ts', '18e45eb90b7c66576f2602dc9e75da1d8293138282b896dc4dd6bad4573e3735', [
    ['${this.iconUrl_}', '${this.local_?.icon || this.iconUrl_}'],
    ['class="permission-card-row" .app="${this.app_}" .apps="${this.apps_}"',
     'class="permission-card-row" .app="${this.local_?.name ? {...this.app_, title: this.local_.name} : this.app_}" .apps="${this.apps_}"'],
    ['    <app-management-uninstall-button', `    <div id="appActions">
      \${this.editable_ ? html\`
        <cr-button id="editApp" ?disabled="\${this.editing_}"
            @click="\${this.onEditClick_}">\${this.editLabel_}</cr-button>
      \` : ''}
      <app-management-uninstall-button`],
    ['    </app-management-uninstall-button>', '      </app-management-uninstall-button>\n    </div>']
  ])
  stage(ui + 'app.css', '10e73e25daa60f68710cd247ad3d361bd89a1ac6e44673d5dcf92a7247b98de5', [
    ['#headerLine {', '#headerLine {\n  flex-wrap: wrap;\n  row-gap: 8px;'],
    ['#uninstall-button {\n  /* Push the button to the right in flex layout. */',
     `#headerLine h1 {
  min-width: 0;
  overflow-wrap: anywhere;
}

#appActions {
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;`]
  ])
}
