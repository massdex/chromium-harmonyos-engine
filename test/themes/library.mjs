// Node 22+ on any host. Pass the pristine ported Chromium root as argv[2].
import assert from 'node:assert/strict'
import {prepare} from './stage.mjs'
import {test} from 'node:test'
import {patchInstalledThemes} from '../../src/themes/library.mjs'

const staged = prepare(patchInstalledThemes)

const panel = 'chrome/browser/ui/webui/side_panel/customize_chrome/'
const categories = 'chrome/browser/resources/side_panel/customize_chrome/categories.'
const service = staged.get('chrome/browser/themes/theme_service.cc')
const handler = staged.get(panel + 'customize_chrome_page_handler.cc')

function inOrder(source, ...steps) {
  let offset = 0
  for (const step of steps) {
    const index = source.indexOf(step, offset)
    assert(index >= 0, step)
    offset = index + step.length
  }
}

test('Cleanup preserves user themes before and after the disable notification', () => {
  const cleanup = service.split('void ThemeService::RemoveUnusedThemes() {')[1].split('\n}')[0]
  const loop = cleanup.replace(/\/\/.*$/gm, '').replace(/\s+/g, ' ')
  assert(loop.includes('for (const auto& extension : extensions) { ' +
      'if (ohos_themes::IsUserStoreTheme(*extension)) { continue; }'))
  inOrder(loop, 'continue;', 'saved_local_theme', 'HasOnlyDisableReason',
      'UNINSTALL_REASON_ORPHANED_THEME')
  const clear = service.split('void ThemeService::ClearThemeData(')[1].split('\n}')[0]
  assert.match(clear, /ClearThemePrefs\(\);[^]*DisableExtension\(previous_theme_id\.value\(\)\)/)
  const built = service.split('void ThemeService::OnThemeBuiltFromExtension(')[1].split('\n}')[0]
  assert.match(built, /NotifyThemeChanged\(\);[^]*DisableExtension\(previous_theme_id\.value\(\)\)/)
})

test('Listing and application resolve the same eligible installed theme', () => {
  const origin = service.split('bool IsUserStoreTheme(')[1].split('\n}')[0]
  assert.match(origin, /extension\.is_theme\(\) && extension\.from_webstore\(\)/)
  assert.match(origin, /location\(\) == ManifestLocation::kInternal &&/)
  assert.match(origin, /!extension\.may_be_untrusted\(\)/)
  const gate = handler.split('ExtensionRegistry* ThemeRegistry(')[1].split('#endif')[0]
  for (const condition of [
    '!profile->IsRegularProfile()', 'profile->IsOffTheRecord()', 'IsBrowserManaged(profile)',
    'UsingPolicyTheme()', '!crx_file::id_util::IdIsValid(id)', 'theme->id() != id',
    '!ohos_themes::IsUserStoreTheme(*theme)', 'blocked_extensions().Contains(id)',
    'blocklisted_extensions().Contains(id)', 'terminated_extensions().Contains(id)',
    'policy->MustRemainDisabled', '!policy->UserMayModifySettings', 'GetExtensionBlocklistState',
    'GetInstalledExtensionInfo(id)', 'record->extension_path != theme->path()',
  ]) {
    assert(gate.includes(condition), condition)
  }
  assert(gate.replace(/\s+/g, ' ').includes(
      'disabled ? !prefs->HasOnlyDisableReason( id, ' +
      'extensions::disable_reason::DISABLE_USER_ACTION) : prefs->IsExtensionDisabled(id)'))
  const list = handler.split('::GetInstalledThemes(')[1].split('\n}')[0]
  inOrder(list, 'ThemeRegistry(profile_, theme_service_)', 'enabled_extensions()',
      'disabled_extensions()', 'SelectableTheme(profile_, *registry, entry->id())',
      'ThemePreview(*entry, web_contents_->GetColorProvider())')
  const apply = handler.split('::ApplyInstalledTheme(')[1].split('\n}')[0]
  inOrder(apply, 'ThemeRegistry(profile_, theme_service_)',
      'SelectableTheme(profile_, *registry, id)', 'if (theme &&', 'SelectStoreTheme(')
  assert.doesNotMatch(handler, /->(?:EnableExtension|InstallExtension|UninstallExtension)\(/)
})

test('The reply reflects the completed build, including refusal and cancellation', () => {
  inOrder(service, '->disabled_extensions().Contains(extension.id())',
      'service->RevertToExtensionTheme(extension.id())', 'service->SetTheme(&extension)')
  inOrder(service, '&ThemeService::OnThemeBuiltFromExtension,',
      'selection->id == extension->id()', '.Then(std::move(selection->finished))',
      'PostTaskAndReply(', 'std::move(reply)')
  assert.match(handler, /service->UsingExtensionTheme\(\) &&\s*service->GetThemeID\(\) == id/)
  assert.match(handler, /WrapCallbackWithDefaultInvokeIfNotRun\(\s*std::move\(callback\), false\)/)
})

test('each installed theme presents its own local preview inside the native tile', () => {
  const html = staged.get(categories + 'html.ts')
  const style = staged.get(categories + 'css')
  assert.match(html, /installedThemes_\.map[^]*?class="tile[^]*?customize-chrome-check-mark-wrapper[^]*?class="image-container[^]*?class="label"/)
  assert.match(html, /item\.frame[^]*item\.toolbar[^]*item\.background/)
  assert.match(style, /\.theme-preview/)
  assert.match(handler, /extension\.id\(\), extension\.name\(\),[^]*"frame"[^]*"toolbar"[^]*"ntp_background"/)
  assert.match(handler, /!channel \|\| \*channel < 0 \|\| \*channel > 255/)
  assert.doesNotMatch(style.slice(0, style.indexOf('cr-grid {')), /https?:|url\(/)
})

test('Change theme keeps store themes separate from background collections', () => {
  const html = staged.get(categories + 'html.ts')
  const page = staged.get(categories + 'ts')
  assert.match(html, /installedThemes_\.map[^]*<div class="tile" tabindex="0" role="button" data-theme-id="\$\{item.id\}"[^]*onInstalledThemeClick_/)
  assert.match(page, /dataset\['themeId'\]/)
  assert.doesNotMatch(html, /@[-\w]+="\$\{[^}]*=>/)
  assert.doesNotMatch(staged.get(categories + 'css'), /aria-pressed="/)
  assert.match(html, /aria-pressed="[^"]*thirdPartyThemeInfo\?\.id === item.id/)
  assert.match(html, /role="alert"[^]*<cr-grid[^]*collections_\.map[^]*chromeWebStoreTile/)
  assert.match(page, /this\.theme_ = theme;\s*void this\.refreshInstalledThemes_\(\)/)
  assert.match(page, /getInstalledThemes\(\);\s*this\.installedThemes_ = themes/)
  assert.match(page, /applyInstalledTheme\(id\);\s*this\.themeError_ = !applied/)
  assert.match(page, /if \(this\.themeError_\) \{\s*this\.apiProxy_\.handler\.updateTheme\(\)/)
  assert.match(page, /if \(!this\.theme_ \|\| this\.theme_\.thirdPartyThemeInfo\)/)
})
