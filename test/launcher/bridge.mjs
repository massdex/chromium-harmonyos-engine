// Check the generated boundary and Chromium bindings, independently of pinned hashes.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {installLauncherSettings} from '../../src/launcher/appearance.mjs'
import {patchAdapter} from '../../src/build/adapter.mjs'
import {patchDesktopWindows} from '../../src/build/window.mjs'

const files=new Map()
function collect(path,digest,edits) {
  let text=readFileSync(process.argv[2]+'/'+path,'utf8')
  for(const [before,after] of edits) text=text.replace(before,()=>after)
  files.set(path.split('/').pop(),text)
}
installLauncherSettings(collect,readFileSync('src/launcher/choices.ts','utf8'))
patchAdapter(collect)
patchDesktopWindows(collect)
const cpp=files.get('appearance_handler.cc')
const handler=cpp.split('void AppearanceHandler::HandleLauncherIcon(')[1].split('\n}')[0]
assert.match(handler,/args\.size\(\) == 2 \? args\[1\]\.GetIfString\(\) : nullptr/)
assert.match(handler,/if \(!name \|\|\s+\(\*name != "query" &&\s+!web_ui\(\)->GetWebContents\(\)->GetPrimaryMainFrame\(\)\s*->HasTransientUserActivation\(\)\)\) \{\s+ResolveJavascriptCallback\(args\[0\], base::Value\(""\)\);\s+return;/)
assert(!/blue|classic|gold/.test(handler))
assert.match(cpp,/OnJavascriptDisallowed\(\) \{\s+weak_ptr_factory_\.InvalidateWeakPtrs\(\)/)
assert.match(handler,/BindOnce\(\s*&AppearanceHandler::OnLauncherIcon,\s+weak_ptr_factory_\.GetWeakPtr\(\)/)
assert(handler.includes('ReplyOnce('))
assert.match(files.get('web_app_adapter.h'),/if \(\*reply\) \{\s+std::move\(\*reply\)\.Run\(/)
assert(files.get('web_app_adapter.cc').includes('"WebAppAdapter.LauncherIcon"'))
const page=files.get('appearance_page.ts')
assert(page.includes('this.launcher_.connect(window)') && page.includes('this.launcher_.disconnect(window)'))
const template=files.get('appearance_page.html.ts')
const buttons=template.split('id="launcherChoices"')[1].split('</div>')[0]
assert(!/@click="[^"]*=>/.test(buttons),'Chromium forbids inline event handlers')
assert(buttons.includes('data-icon="${icon.name}"'))
assert(buttons.includes('@click="${this.onLauncherIconClick_}"'))
assert.match(page,/protected onLauncherIconClick_\(event: Event\) \{\s+const button = event.currentTarget as HTMLElement;\s+this.launcher_\.choose\(button.dataset\['icon'\]!\);/)
assert(buttons.includes('aria-pressed="${this.launcher_.draft === icon.code}"'))
const mixer = template.split('id="launcherMixer"')[1].split('id="launcherError"')[0]
assert(mixer.includes('role="radiogroup" aria-label="${part.label}"'))
assert(mixer.includes('type="radio" name="launcher-${part.index}"'))
assert(mixer.includes('aria-label="${option.label}"'))
assert(mixer.includes('.checked="${this.launcher_.draft[part.index] === String(digit)}"'))
assert(mixer.includes('@change="${this.onLauncherColourChange_}"'))
assert(page.includes("this.launcher_.mix(Number(input.dataset['part']), Number(input.value))"))
assert(mixer.includes('src="${this.launcher_.preview}"'))
assert(mixer.includes('@click="${this.launcher_.apply}"'))
assert(mixer.includes('?disabled="${this.launcher_.busy || !this.launcher_.pending}"'))
assert(!/@(?:change|click)="[^"]*=>/.test(mixer))

// Match the neighbouring two-line settings controls. Chromium supplies the
// horizontal insets, divider and button icon spacing in these shared elements.
const row=template.split('id="launcherIconRow"')[0].split('\n').at(-1)
const css=files.get('appearance_page.css').split('#launcherIconRow {')[1].split('#toolbarRow {')[0]
const mismatches=[]
if (!row.includes('class="cr-row"')) mismatches.push('standard row')
if (!buttons.includes('<img slot="prefix-icon"')) mismatches.push('centred icon')
if (/launcherChoices img\s*\{[^}]*margin-inline/.test(css)) mismatches.push('double gap')
if (css.includes('padding-block:') &&
    template.split('id="launcherIconRow"')[1].split('id="launcherChoices"')[0]
        .includes('cr-padded-text')) mismatches.push('double padding')
if (!/launcherIconRow .flex\s*\{[^}]*flex-basis: auto/.test(css)) mismatches.push('intrinsic label')
assert.match(css, /#launcherMixer label:focus-within\s*\{[^}]*outline:/)
assert.match(css, /#launcherMixer input:checked \+ img\s*\{[^}]*outline:/)
assert.match(css, /#launcherMixer,[^{]+\{[^}]*flex-wrap: wrap/)
assert.deepEqual(mismatches,[],'Use Chromium row spacing and icon slots')

// Keep native buttons and the system hover menu throughout the window's lifetime.
const controls=files.get('browser_frame_view_ohos.cc')||''
const command=files.get('execute_command_singleton.cc')||''
const dock=command.split('case CommandType::kNewWindow:')[1]?.split('case CommandType::')[0]||''
assert.match(dock,/param.user_data == "incognito"/)
assert.match(dock,/!param.url.empty\(\) \|\| param.is_webapp/)
assert.match(dock,/IsCommandEnabled\(IDC_NEW_INCOGNITO_WINDOW\)/)
assert.match(dock,/IDC_NEW_INCOGNITO_WINDOW, WindowOpenDisposition::kOffTheRecord/)
assert.match(dock,/break;\s*\}\s*result->ret_code = 0;\s*executor->CreateNewWindow/)
assert(controls.includes('CaptionButtonsRegionWidth()'))
assert(controls.includes('caption_button_rect.IsEmpty() && GetBrowserView()->GetIsWebAppType()'))
assert(!controls.includes('ShouldShowCaptionButtons()'))
assert(!controls.includes('RequestAppControls'))
for (const glyph of ['chrome_minimize.icon','window_control_minimize_old.icon']) {
  assert(!files.has(glyph))
}
const adapter=files.get('web_app_adapter.cc')
assert(!adapter.includes('UseAppControls'))
const edit=adapter.split('void WebAppAdapter::EditApp(')[1].split('\n}')[0]
assert(edit.includes('GetJSFunction("WebAppAdapter.EditApp")'))
assert(!edit.includes('CreateDesktopShortcut'))
assert.match(edit,/if \(!func\) \{\s+reply\(false\);\s+return;/)
assert(edit.includes('InvokeAsync<void>(shortcut, reply)'))
const toolbar=files.get('web_app_toolbar_button_container.cc')||''
assert.match(toolbar,/!BUILDFLAG\(IS_OHOS\) &&\s*base::FeatureList::IsEnabled\(features::kWebAppInstallDialog\)/)
const title=files.get('browser_view.cc')||''
assert.match(title,/if \(UseWebAppTitle\(\*this\)\) \{[^}]+kMinDecorHeight = 37;[^}]+std::max\(kMinDecorHeight, info.toolbar_minimum_height\)/)
assert.match(title,/UseWebAppTitle\(\*this\) && ShouldDrawWebAppFrameToolbar\(\)\) \{\s*caption_row = web_app_frame_toolbar_\.get\(\);/)
assert(title.includes('->AlignSystemCaptionButtons(*caption_row)'))
assert(title.includes('if (!browser_widget_->IsFullscreen())'))
assert.match(title,/class WebAppTitle : public views::Label/)
assert(title.includes('GetWindowAppIcon()'))
assert.match(title,/kIconSize = gfx::kFaviconSize/)
assert.match(title,/views::DISTANCE_RELATED_LABEL_HORIZONTAL/)
assert.match(title,/width\(\) >= IconSpace\(\) \+ kIconSize && height\(\) >= kIconSize/)
assert(title.includes('GetMirroredXForRect'))
console.log('Generated Settings and OS adapter contract checks passed')
