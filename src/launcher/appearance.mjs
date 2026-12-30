// Only the pinned HarmonyOS desktop port consumes these patches.
const page = 'chrome/browser/resources/settings/appearance_page/'
const handler = 'chrome/browser/ui/webui/settings/'

function patchHandler(stage) {
  stage(handler+'BUILD.gn', '3d69cdfee0df1b71ebf91d6016e85dade7764f0217738e799243d06902397b48', [
    ['      "settings_utils_ohos.cc",\n    ]',
     '      "settings_utils_ohos.cc",\n    ]\n    deps += [ "//ohos/adapter:adapter" ]']
  ])
  stage(handler+'appearance_handler.h', '77317efa6c9dc365bd1a1fc9c4bbb43529e0a58fa845838e66a190544f1faeeb', [
    ['#include "base/memory/raw_ptr.h"', '#include <string>\n\n#include "base/memory/raw_ptr.h"'],
    ['  // Changes the UI theme', `  void HandleLauncherIcon(const base::ListValue& args);
  void OnLauncherIcon(const std::string& callback_id, std::string result);

  // Changes the UI theme`]
  ])
  stage(handler+'appearance_handler.cc', 'be61f629b2afd796f72c29ee54ce534f2cb9fb54844ce14a884b453c762c708b', [
    ['#include "base/check.h"', `#include <utility>

#include "base/task/bind_post_task.h"
#include "base/check.h"`],
    ['#include "content/public/browser/web_ui.h"', `#include "content/public/browser/render_frame_host.h"
#include "content/public/browser/web_contents.h"
#include "content/public/browser/web_ui.h"
#include "ohos/adapter/web_app/web_app_adapter.h"`],
    ['void AppearanceHandler::OnJavascriptDisallowed() {}',
     `void AppearanceHandler::OnJavascriptDisallowed() {
  weak_ptr_factory_.InvalidateWeakPtrs();
}

void AppearanceHandler::HandleLauncherIcon(const base::ListValue& args) {
  if (args.size() != 2 || !args[0].is_string()) {
    return;
  }
  AllowJavascript();
  const std::string* name = args[1].GetIfString();
  if (!name ||
      (*name != "query" &&
       ((*name != "blue" && *name != "gold" && *name != "classic") ||
        !web_ui()->GetWebContents()->GetPrimaryMainFrame()
             ->HasTransientUserActivation()))) {
    ResolveJavascriptCallback(args[0], base::Value(""));
    return;
  }
  auto reply = base::BindPostTaskToCurrentDefault(base::BindRepeating(
      &AppearanceHandler::OnLauncherIcon, weak_ptr_factory_.GetWeakPtr(),
      args[0].GetString()));
  ohos::adapter::WebAppAdapter::GetInstance().LauncherIcon(
      *name, [reply](std::string result) { reply.Run(std::move(result)); });
}

void AppearanceHandler::OnLauncherIcon(const std::string& callback_id,
                                        std::string result) {
  ResolveJavascriptCallback(base::Value(callback_id),
                            base::Value(std::move(result)));
}`],
    ['void AppearanceHandler::RegisterMessages() {',
     `void AppearanceHandler::RegisterMessages() {
  web_ui()->RegisterMessageCallback(
      "launcherIcon", base::BindRepeating(&AppearanceHandler::HandleLauncherIcon,
                                          base::Unretained(this)));`]
  ])
}

function patchState(stage, choices) {
  stage(page+'appearance_browser_proxy.ts', '8baab32fb4c8f9cebcdf58f54025ef55f0171b475542b06ff1806b722baf8173', [
    ['export interface AppearanceBrowserProxy {',
     choices+'\nexport interface AppearanceBrowserProxy {\n  launcherIcon(name: string): Promise<string>;'],
    ['  useDefaultTheme() {',
     `  launcherIcon(name: string) {
    return sendWithPromise<string>('launcherIcon', name);
  }

  useDefaultTheme() {`]
  ])
  stage(page+'appearance_page.ts', '774f8de0b42b5f475773ce21827861314bf578947b49e5d7eaeac369132c8bec', [
    ['import {AppearanceBrowserProxyImpl}', 'import {AppearanceBrowserProxyImpl, LauncherIcons}'],
    ['      AppearanceBrowserProxyImpl.getInstance();',
     `      AppearanceBrowserProxyImpl.getInstance();
  protected readonly launcher_ = new LauncherIcons(
      name => this.appearanceBrowserProxy_.launcherIcon(name),
      () => this.requestUpdate());`],
    ['    super.connectedCallback();',
     `    super.connectedCallback();
    void this.launcher_.refresh();
    window.addEventListener('focus', this.launcher_.refresh);
    document.addEventListener('visibilitychange', this.launcher_.refresh);`],
    ['    super.disconnectedCallback();',
     `    window.removeEventListener('focus', this.launcher_.refresh);
    document.removeEventListener('visibilitychange', this.launcher_.refresh);
    super.disconnectedCallback();`]
  ])
}

/** Add the shared browser icon control to Chromium's existing Appearance page. */
export function installLauncherSettings(stage, choices) {
  patchHandler(stage)
  patchState(stage, choices)
  const toolbar = '    <div id="toolbarRow" class="settings-row">'
  stage(page+'appearance_page.html.ts', '140f723031fa6e3383d08fdc7c29d98bfc0726f17a8554a3410249fcfddcd0b8', [
    [toolbar, `    <div class="settings-row" id="launcherIconRow">
      <div class="flex cr-padded-text">
        <div id="launcherIconTitle">Browser icon</div>
        <div class="secondary">Applies to all profiles on this device</div>
      </div>
      <div id="launcherChoices" role="group" aria-labelledby="launcherIconTitle">
        \${this.launcher_.icons.map(icon => html\`
          <cr-button ?disabled="\${this.launcher_.busy}"
              aria-pressed="\${this.launcher_.selected === icon.name}"
              @click="\${() => this.launcher_.choose(icon.name)}">
            <img src="\${icon.src}" alt="">
            \${icon.label}
          </cr-button>
        \`)}
      </div>
      <div id="launcherError" role="status" ?hidden="\${!this.launcher_.error}">
        Couldn't confirm the browser icon.
        <cr-button @click="\${this.launcher_.refresh}">Refresh</cr-button>
      </div>
    </div>
` + toolbar]
  ])
  stage(page+'appearance_page.css', '8adc2fa5ccb1832831c2539573ee2fce8e65099ba90efb9b169ba7d5daff63ea', [
    ['#toolbarRow {', `#launcherIconRow {
  flex-wrap: wrap;
  gap: 8px;
  padding-block: 12px;
}

#launcherChoices {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

#launcherChoices img {
  height: 24px;
  margin-inline-end: 8px;
  width: 24px;
}

#launcherChoices cr-button {
  min-height: 40px;
}

#launcherChoices cr-button[aria-pressed='true'] {
  background: var(--cr-active-background-color);
  border-color: currentColor;
  box-shadow: inset 0 0 0 1px currentColor;
}

#launcherError {
  color: var(--cr-secondary-text-color);
  width: 100%;
}

#launcherError cr-button {
  margin-inline-start: 8px;
}

#toolbarRow {`]
  ])
}
