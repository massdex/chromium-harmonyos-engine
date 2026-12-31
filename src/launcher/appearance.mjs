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

#include "base/check.h"`],
    ['#include "base/functional/bind.h"', `#include "base/functional/bind.h"
#include "base/logging.h"
#include "base/task/bind_post_task.h"`],
    ['#include "content/public/browser/web_ui.h"', `#include "content/public/browser/render_frame_host.h"
#include "content/public/browser/web_contents.h"
#include "content/public/browser/web_ui.h"
#include "ohos/adapter/web_app/web_app_adapter.h"`],
    ['namespace settings {', `namespace settings {
namespace {
constexpr char kMissingLauncherCallback[] =
    "Browser icon request missing callback ID";
}  // namespace`],
    ['void AppearanceHandler::OnJavascriptDisallowed() {}',
     `void AppearanceHandler::OnJavascriptDisallowed() {
  weak_ptr_factory_.InvalidateWeakPtrs();
}

void AppearanceHandler::HandleLauncherIcon(const base::ListValue& args) {
  // Without a callback ID there is no promise on this WebUI to settle.
  if (args.empty() || !args[0].is_string()) {
    LOG(ERROR) << kMissingLauncherCallback;
    return;
  }
  AllowJavascript();
  const auto* name = args.size() == 2 ? args[1].GetIfString() : nullptr;
  if (!name ||
      (*name != "query" &&
       !web_ui()->GetWebContents()->GetPrimaryMainFrame()
            ->HasTransientUserActivation())) {
    ResolveJavascriptCallback(args[0], base::Value(""));
    return;
  }
  using ohos::adapter::WebAppAdapter;
  auto reply = base::BindOnce(&AppearanceHandler::OnLauncherIcon,
                              weak_ptr_factory_.GetWeakPtr(),
                              args[0].GetString());
  WebAppAdapter::GetInstance().LauncherIcon(
      *name, WebAppAdapter::ReplyOnce(
                 base::BindPostTaskToCurrentDefault(std::move(reply))));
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
    ['  protected onCustomizeToolbarClick_() {',
     `  protected onLauncherIconClick_(event: Event) {
    const button = event.currentTarget as HTMLElement;
    this.launcher_.choose(button.dataset['icon']!);
  }

  protected onLauncherColourChange_(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    this.launcher_.mix(Number(input.dataset['part']), Number(input.value));
  }

  protected onCustomizeToolbarClick_() {`],
    ['    super.connectedCallback();',
     `    super.connectedCallback();
    void this.launcher_.connect(window);`],
    ['    super.disconnectedCallback();',
     `    this.launcher_.disconnect(window);
    super.disconnectedCallback();`]
  ])
}

/** Add the shared browser icon control to Chromium's existing Appearance page. */
export function installLauncherSettings(stage, choices) {
  patchHandler(stage)
  patchState(stage, choices)
  const toolbar = '    <div id="toolbarRow" class="settings-row">'
  stage(page+'appearance_page.html.ts', '140f723031fa6e3383d08fdc7c29d98bfc0726f17a8554a3410249fcfddcd0b8', [
    [toolbar, `    <div class="cr-row" id="launcherIconRow">
      <div class="flex">
        <div id="launcherIconTitle">\${this.launcher_.labels.title}</div>
        <div class="secondary">\${this.launcher_.labels.scope}</div>
      </div>
      \${this.launcher_.draft && !this.launcher_.error ? html\`
        <div id="launcherChoices" role="group" aria-labelledby="launcherIconTitle">
          \${this.launcher_.icons.map(icon => html\`
            <cr-button ?disabled="\${this.launcher_.busy}"
                aria-pressed="\${this.launcher_.draft === icon.code}"
                data-icon="\${icon.name}" @click="\${this.onLauncherIconClick_}">
              <img slot="prefix-icon" src="\${icon.src}" alt="">
              \${icon.label}
            </cr-button>
          \`)}
        </div>
        <div id="launcherMixer" role="group"
            aria-label="\${this.launcher_.labels.mix}">
          \${this.launcher_.parts.map(part => html\`
            <div role="radiogroup" aria-label="\${part.label}">
              <div class="secondary">\${part.label}</div>
              \${part.options.map((option, digit) => html\`
                <label title="\${option.label}">
                  <input type="radio" name="launcher-\${part.index}"
                      data-part="\${part.index}" value="\${digit}"
                      aria-label="\${option.label}"
                      .checked="\${this.launcher_.draft[part.index] === String(digit)}"
                      ?disabled="\${this.launcher_.busy}"
                      @change="\${this.onLauncherColourChange_}">
                  <img src="\${option.src}" alt="">
                </label>
              \`)}
            </div>
          \`)}
        </div>
        <div id="launcherPreview">
          <img src="\${this.launcher_.preview}" alt="">
          <span role="status" class="secondary">
            \${this.launcher_.pending ? this.launcher_.labels.preview :
                this.launcher_.labels.current}
            \${this.launcher_.unchanged ? this.launcher_.labels.unchanged : ''}
          </span>
          <cr-button class="action-button" @click="\${this.launcher_.apply}"
              ?disabled="\${this.launcher_.busy || !this.launcher_.pending}">
            \${this.launcher_.labels.apply}
          </cr-button>
        </div>
      \` : ''}
      <div id="launcherError" role="status" ?hidden="\${!this.launcher_.error}">
        \${this.launcher_.labels.unavailable}
        <cr-button @click="\${this.launcher_.refresh}"
            ?disabled="\${this.launcher_.busy}">
          \${this.launcher_.labels.refresh}
        </cr-button>
      </div>
    </div>
` + toolbar]
  ])
  stage(page+'appearance_page.css', '8adc2fa5ccb1832831c2539573ee2fce8e65099ba90efb9b169ba7d5daff63ea', [
    ['#toolbarRow {', `#launcherIconRow {
  flex-wrap: wrap;
  gap: 8px;
  padding-block: var(--cr-section-vertical-padding);
}

/* Let the choices wrap together before the description gets squeezed. */
#launcherIconRow .flex {
  flex-basis: auto;
}

#launcherMixer,
#launcherPreview,
#launcherError {
  flex-basis: 100%;
}

#launcherMixer,
#launcherPreview,
#launcherChoices {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

#launcherMixer {
  gap: 16px;
}

#launcherMixer label {
  display: inline-flex;
  padding: 5px;
  position: relative;
}

/* Keep the native radio focus and arrow-key behaviour. */
#launcherMixer input {
  inset: 0;
  margin: 0;
  opacity: 0;
  position: absolute;
}

#launcherMixer img {
  border: 1px solid var(--cr-secondary-text-color);
  border-radius: 50%;
  height: 20px;
  width: 20px;
}

#launcherMixer input:checked + img {
  outline: 2px solid currentColor;
  outline-offset: 2px;
}

#launcherMixer label:focus-within {
  outline: 2px solid var(--cr-focus-outline-color);
}

#launcherPreview {
  align-items: center;
}

#launcherPreview img {
  height: 64px;
  width: 64px;
}

#launcherPreview cr-button {
  margin-inline-start: auto;
}

#launcherChoices img {
  height: 24px;
  width: 24px;
}

#launcherChoices cr-button {
  height: auto;
  min-height: var(--cr-button-height);
}

#launcherChoices cr-button[aria-pressed='true'] {
  background: var(--cr-active-background-color);
  border-color: currentColor;
  box-shadow: inset 0 0 0 1px currentColor;
}

#launcherError {
  color: var(--cr-secondary-text-color);
}

#launcherError cr-button {
  margin-inline-start: 8px;
}

#toolbarRow {`]
  ])
}
