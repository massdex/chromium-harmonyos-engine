// Node 22+ on the HarmonyOS host. Pass the pristine ported Chromium root.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {patchDesktopWindows} from '../../src/build/window.mjs'
import {installLauncherSettings} from '../../src/launcher/appearance.mjs'
import {patchTitleControls} from '../../src/shortcuts/title-controls.mjs'

const files = new Map()
function stage(path, digest, edits) {
  const original = readFileSync(process.argv[2] + '/' + path, 'utf8')
  assert.equal(createHash('sha256').update(original).digest('hex'), digest, path)
  let text = files.get(path) ?? original
  for (const [from, to] of edits) {
    assert.equal(text.split(from).length, 2, path + ': ' + from)
    text = text.replace(from, () => to)
  }
  files.set(path, text)
}

patchDesktopWindows(stage)
installLauncherSettings(stage, readFileSync(new URL('../../src/launcher/choices.ts', import.meta.url), 'utf8'))
patchTitleControls(stage)
const view = files.get('chrome/browser/ui/views/frame/browser_view.cc')
const toolbar = 'chrome/browser/ui/views/web_apps/frame_toolbar/web_app_frame_toolbar_view'

test('Appearance toggles are labeled, default on and local to the profile', () => {
  const page = files.get('chrome/browser/resources/settings/appearance_page/appearance_page.html.ts')
  const prefs = files.get('chrome/browser/ui/browser_ui_prefs.cc').split('void RegisterBrowserUserPrefs(')[1]
  const allowed = files.get('chrome/browser/extensions/api/settings_private/prefs_util.cc')
  const names = files.get('chrome/common/pref_names.h')
  assert.match(page, /id="launcherIconRow"[^]*role="group" aria-labelledby="webAppTitleBar"[^]*id="webAppTitleBar"/)
  const group = page.split('id="webAppTitleBar"')[1].split('id="colorSchemeModeRow"')[0]
  assert.equal(group.split('<settings-toggle-button').length, 5)
  for (const [suffix, label] of [['Back', 'Back button'], ['Reload', 'Reload button'],
                                 ['Icon', 'App icon'], ['Title', 'App title']]) {
    const name = 'kShowWebApp' + suffix
    const key = 'browser.show_web_app_' + suffix.toLowerCase()
    assert(names.includes(`char ${name}[] = "${key}";`))
    assert(prefs.includes(`registry->RegisterBooleanPref(prefs::${name}, true);`))
    assert(allowed.includes(`(*s_allowlist)[::prefs::${name}] = settings_api::PrefType::kBoolean;`))
    assert(group.includes(`pref-key="${key}" label="${label}"`))
  }
})

test('Only compact app titles observe all four settings and apply the current profile immediately', () => {
  const setup = view.split('web_app_window_title_->SetID(VIEW_ID_WINDOW_TITLE);')[1]
      .split('refresh.Run();')
  assert.equal(setup.length, 2)
  const body = setup[0].replace(/\s+/g, ' ')
  assert(body.includes('if (views::IsViewClass<WebAppTitle>(web_app_window_title_.get())) {'))
  assert(body.includes('view->GetProfile()->GetPrefs()'))
  assert(body.includes('SetNavigationButtonsVisible( service->GetBoolean(prefs::kShowWebAppBack), ' +
    'service->GetBoolean(prefs::kShowWebAppReload))'))
  assert(body.includes('SetTitleVisibility( service->GetBoolean(prefs::kShowWebAppIcon), ' +
    'service->GetBoolean(prefs::kShowWebAppTitle))'))
  assert(body.includes('registrar_.AddMultiple( {prefs::kShowWebAppBack, prefs::kShowWebAppReload, ' +
    'prefs::kShowWebAppIcon, prefs::kShowWebAppTitle}, refresh);'))
  assert(body.includes('view->InvalidateLayout();'))
})

test('Navigation hides empty space without touching missing buttons, commands or status indicators', () => {
  const method = 'SetNavigationButtonsVisible(bool back, bool reload)'
  assert(files.get(toolbar + '.h').includes(method))
  const frame = files.get(toolbar + '.cc').replace(/\s+/g, ' ')
  assert(frame.includes('if (app_controller->HasMinimalUiButtons()) { left_container_ ='))
  const body = frame.split('WebAppFrameToolbarView::' + method)[1]
      .split('void WebAppFrameToolbarView::UpdateStatusIconsVisibility')[0]
  assert(body.includes('if (!left_container_) { return; } left_container_->back_button()->SetVisible(back);'))
  assert(body.includes('auto* reload_button = left_container_->reload_button(); ' +
    'if (reload_button) { reload_button->SetVisible(reload); }'))
  assert(body.includes('left_container_->SetVisible(back || (reload_button && reload));'))
  assert.doesNotMatch(body, /right_container_|SetEnabled|RemoveChildView/)
})

test('Hiding the title affects paint only and the icon controls both padding and drawing', () => {
  const title = view.split('class WebAppTitle : public views::Label')[1].split('BEGIN_METADATA(WebAppTitle)')[0]
  assert.match(title, /show_title_ = title;\s+SetHandlesTooltips\(title\);/)
  assert.match(title, /show_icon_ = icon;[^]*Label::OnBoundsChanged\(bounds\(\)\);\s+PreferredSizeChanged\(\);[^]*SchedulePaint\(\);/)
  assert.match(title, /if \(show_title_\) \{\s+views::Label::OnPaint\(canvas\);/)
  assert.match(title, /if \(FitsIcon\(\)\)[^]*padding \+=[^]*if \(!FitsIcon\(\)\) \{\s+return;\s+\}[^]*GetWindowAppIcon\(\)/)
  assert.match(title, /return show_icon_ &&\s+width\(\) >= IconSpace\(\) \+ kIconSize && height\(\) >= kIconSize;/)
  assert.doesNotMatch(title, /SetText\(|SetVisible\(|SetAccessibleName\(/)
  assert(view.includes('web_app_window_title_->SetText(GetWindowTitle());'))
  assert(view.includes('std::max(kMinDecorHeight, info.toolbar_minimum_height)'))
  assert(view.includes('->AlignSystemCaptionButtons(*caption_row)'))
})
