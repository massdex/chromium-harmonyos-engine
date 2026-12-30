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
assert.match(handler,/BindOnce\(\s*&AppearanceHandler::OnLauncherIcon, weak_ptr_factory_\.GetWeakPtr\(\)/)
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
assert.match(page,/protected onLauncherIconClick_\(event: Event\) \{\s+const button = event.currentTarget as HTMLElement;\s+void this.launcher_\.choose\(button.dataset\['icon'\]!\);/)
assert(template.includes('this.launcher_.selected === icon.name'))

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
assert.deepEqual(mismatches,[],'Use Chromium row spacing and icon slots')

// Control ownership must stay with the system until it acknowledges hiding
// the native buttons. Never let a private dock request reach the normal path.
const controls=files.get('browser_frame_view_ohos.cc')||''
const command=files.get('execute_command_singleton.cc')||''
const dock=command.split('case CommandType::kNewWindow:')[1]?.split('case CommandType::')[0]||''
assert.match(dock,/param.user_data == "incognito"/)
assert.match(dock,/!param.url.empty\(\) \|\| param.is_webapp/)
assert.match(dock,/IsCommandEnabled\(IDC_NEW_INCOGNITO_WINDOW\)/)
assert.match(dock,/IDC_NEW_INCOGNITO_WINDOW, WindowOpenDisposition::kOffTheRecord/)
assert.match(dock,/break;\s*\}\s*result->ret_code = 0;\s*executor->CreateNewWindow/)
assert.match(controls,/GetIsWebAppType\(\) &&\s*!browser_view->GetSupportsTabStrip\(\)/)
assert.match(controls,/hidden \? Controls::kChromium : Controls::kUnavailable/)
assert.match(controls,/return controls_ == Controls::kChromium &&\s*GetBrowserView\(\)->ShouldDrawWebAppFrameToolbar/)
assert.match(controls,/return OpaqueBrowserFrameView::GetCaptionButtonBounds\(\)/)
assert.match(controls,/kMaximize,\s*views::FrameButton::kMinimize,\s*views::FrameButton::kClose/)
assert(controls.includes('FrameButtonStyle::kMdButton'))
assert(controls.includes('weak_factory_.GetWeakPtr()'))
const adapter=files.get('web_app_adapter.cc')
assert(adapter.includes('"WebAppAdapter.UseAppControls"'))
const edit=adapter.split('void WebAppAdapter::EditApp(')[1].split('\n}')[0]
assert(edit.includes('GetJSFunction("WebAppAdapter.EditApp")'))
assert(!edit.includes('CreateDesktopShortcut'))
assert.match(edit,/if \(!func\) \{\s+reply\(false\);\s+return;/)
assert(edit.includes('InvokeAsync<void>(shortcut, reply)'))
// Align the symbol inside its canvas, leaving the actual hit box alone.
const line=files.get('chrome_minimize.icon')||''
const coords=[...line.matchAll(/^(?:MOVE_TO|ARC_TO), [^\n]*?, (\d+),$/gm)]
    .map(m=>Number(m[1]))
assert.deepEqual(coords,[13,12,11,13],'minimize stroke centred on 12/24')
const legacy=files.get('window_control_minimize_old.icon')||''
const bars=[...legacy.matchAll(/CANVAS_DIMENSIONS, (\d+),\s*MOVE_TO, 1, ([\d.]+)f?,\s*R_H_LINE_TO, \d+,\s*R_V_LINE_TO, (\d+),/g)]
assert.equal(bars.length,2)
for(const [,size,y,h] of bars) assert.equal(Number(y)*2+Number(h),Number(size))
const toolbar=files.get('web_app_toolbar_button_container.cc')||''
assert.match(toolbar,/!BUILDFLAG\(IS_OHOS\) &&\s*base::FeatureList::IsEnabled\(features::kWebAppInstallDialog\)/)
const title=files.get('browser_view.cc')||''
assert.match(title,/class WebAppTitle : public views::Label/)
assert(title.includes('GetWindowAppIcon()'))
assert.match(title,/kIconSize = gfx::kFaviconSize/)
assert.match(title,/views::DISTANCE_RELATED_LABEL_HORIZONTAL/)
assert.match(title,/width\(\) >= IconSpace\(\) \+ kIconSize && height\(\) >= kIconSize/)
assert(title.includes('GetMirroredXForRect'))
console.log('Generated Settings and OS adapter contract checks passed')
