// Linux or HarmonyOS, Node 22+, C++20, pinned port root as argv[2].
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {test} from 'node:test'
import {patchThemeSurfaces} from '../../src/themes/surfaces.mjs'
import {compile, prepare} from './stage.mjs'

const files = prepare(patchThemeSurfaces)
const provider = files.get('chrome/browser/themes/theme_service.cc')
const declaration = files.get('chrome/browser/themes/theme_service.h')

test('the native palette chooses the first full-strength chroma and preserves error roles', () => {
  const path = 'chrome/browser/ui/webui/cr_components/theme_color_picker/customize_chrome_colors.cc'
  const table = readFileSync(join(process.argv[2], path), 'utf8')
      .split(' kDynamicCustomizeChromeColors =')[1].split('};')[0]
  const spans = []
  const seeds = Array.from(table.matchAll(/SkColorSetRGB\((\d+), (\d+), (\d+)\)/g), m => {
    const [r,g,b] = m.slice(1).map(Number)
    spans.push(Math.max(r,g,b) - Math.min(r,g,b))
    return '{' + (0xff000000 + r*65536 + g*256 + b) + 'u}'
  })
  assert.equal(seeds.length, Number(table.match(/std::array<DynamicColorInfo, (\d+)>/)[1]))
  assert(spans.includes(0) && spans.some(n => n > 0))
  const limit = Math.min(...spans.filter(n => n > 0))
  const source = provider.match(/^(?:unsigned ChannelSpan|void AddWindowTones)\([^]*?^}/gm)
  assert(provider.includes('AddWindowTones(mixer, palette_.accent);'))
  const test = readFileSync('test/themes/tones.inc','utf8')
      .replace('/*tones*/', () => source.map(fn => 'constexpr ' + fn).join('\n'))
      .replace('/*presets*/', seeds.join(', '))
      .replace('/*limit*/', String(limit))
  compile(test)
})

test('host and both CSS delivery paths use the active control source', () => {
  const frontend = files.get('chrome/browser/devtools/devtools_ui_bindings.cc')
  const css = files.get('chrome/browser/ui/webui/theme_source.cc')
  const preload = files.get('chrome/browser/ui/webui/theme_colors_source_manager.cc')
  assert(frontend && css && preload, 'the profile label still bypasses the palette')
  for (const writer of [frontend,css,preload]) {
    assert.match(writer, /theme_service->GetWebUIColorSource\(profile_?\)/)
    assert.doesNotMatch(writer, /theme_service->GetIs(?:Grayscale|Baseline)\(/)
  }
  assert.match(frontend, /"userColorSource", GetUserColorSource\(profile\)/)
  assert.match(frontend, /"colorThemeChanged",\s+base::Value\(GetUserColorSource\(profile_\)\)/)
  assert.match(frontend, /::kGrayscale\) \{\s+return "baseline-grayscale";/)
  assert.match(frontend, /::kBaseline\) \{\s+return "baseline-default";\s+}\s+return "dynamic";/)
  assert.match(css, /is_grayscale = color_source == .*::kGrayscale;/)
  assert.match(css, /is_baseline = color_source == .*::kBaseline;/)
  assert.match(preload, /theme_url,\s+color_source == .*::kGrayscale,\s+color_source == .*::kBaseline\);/)
  assert.match(declaration, /UserColorSource GetWebUIColorSource\(/)
})

test('early CSS generation compiles together with the native resource lookup', () => {
  const preload = files.get('chrome/browser/ui/webui/theme_colors_source_manager.cc')
  const fragment = preload.split('  GURL theme_url(kThemeColorsCssUrl);')[1]
      .split('  if (source.is_null())')[0]
  assert(fragment.includes('ThemeSource::GenerateColorsCss('))
  assert(fragment.includes('config->sources[theme_origin]'))
  compile(fixture + `
#include <string>
namespace url { struct Origin { static Origin Create(int); }; }
struct Sources { int& operator[](url::Origin); };
struct Config { Sources sources; };
struct ThemeSource {
  static std::optional<std::string> GenerateColorsCss(int, int, bool, bool);
};
void Preload(Window* theme_service, Profile* profile_, Config* config,
             int color_provider, int theme_url) {
  ${fragment}
}
`)
})

const widget = files.get('chrome/browser/ui/views/frame/browser_widget.cc')
const app = files.get('chrome/browser/ui/web_applications/app_browser_controller.cc')
const key = widget.split('BrowserWidget::GetColorProviderKey() const {')[1].split('\n}')[0]

// Exercise the actual generated decisions with constant inputs. The browser
// and registrar stubs expose facts only. No copied selection predicates.
const eligible = app.split('AppBrowserController::SupportsBrowserTitleBar() const {')[1]?.split('\n}')[0]
const appGuard = app.split('AppBrowserController::GetBrowserTitleBar() {')[1]?.split('\n}')[0]
const method = (source, head) => source.split(head)[1].split('\n}')[0]
const windowGuard = key.slice(key.indexOf('  auto* app_controller ='),
    key.indexOf('// Re-apply Widget overrides'))
const logic = {
  eligible, appGuard, windowGuard,
  windowTypes: method(widget, 'bool IsProfileWindow(BrowserWindowInterface::Type type) {'),
  applyPalette: method(provider, 'void ApplyWindowPalette(Profile* profile, ui::ColorProviderKey& key) {'),
  allowColors: method(provider, 'bool ThemeService::AllowsProfileColors(\n' +
      '    const ui::ColorProviderKey& key,\n    const Profile* profile) const {'),
  webSource: method(provider, 'ThemeService::GetWebUIColorSource(\n    const Profile* profile) const {'),
  earlyKey: method(provider, 'ThemeService::GetColorProviderKey(\n' +
      '    const ui::ColorProviderKey& base_key,\n    const Profile* profile) const {'),
  providerKey: provider.match(/^  if \(use_profile_palette\) {[^]*?^  return key;/m)?.[0],
}
const fixture = readFileSync('test/themes/window.inc', 'utf8')
    .replace(/\/\*(\w+)\*\//g, (_, part) => {
      assert(logic[part], part)
      return logic[part]
    })

test('custom control colours in browsers and following apps forget the previous preset', () => {
  compile(fixture + 'static_assert(CustomColours());')
})

test('native and protected windows preserve both their colour source and supplier', () => {
  compile(fixture + 'static_assert(ProtectedWindows());')
})

test('a popup requesting early WebUI colours shares the browser palette', () => {
  assert.match(declaration, /BuildColorProviderKey\([^;]*bool use_profile_palette\) const;/)
  assert.match(provider, /WindowPaletteTheme::ForProfile/, 'Early UI must use the active edit')
  compile(fixture + 'static_assert(BeforeAttachment());')
})

test('DevTools and WebUI switch source only for an active eligible edit', () => {
  compile(fixture + 'static_assert(SourceLabels());')
})

test('profile, site, override and standalone gates select the correct supplier', () => {
  assert(appGuard, 'Standalone app title-bar decision missing')
  const siteCases = [
    'prefs.follow = false',
    'prefs.editable = false', 'app.policy = true', 'app.system = true', 'app.installed = false',
    'app.web = false', 'app.overlay = true', 'app.tabs = true', 'app.tabbed = true',
    'app.unframed = true', 'app.isolated = true', 'app.mode = DisplayMode::kBrowser',
    'app.mode = DisplayMode::kUndefined',
    'app.type = BrowserWindowInterface::TYPE_APP_POPUP'
  ]
  const protectedCases = ['incognito = true', 'prefs.isolated = true', 'focus = true']
  const input = fixture + `
static_assert(Window{}.choose() == 1);
static_assert([] {
  Window w{};
  w.app.mode = DisplayMode::kMinimalUi;
  if (w.choose() != 1) return false;
  w.prefs.palette = 10;
  if (w.choose() != 11) return false;
  w.prefs.follow = false;
  return w.choose() == 2;
}(), "Minimal-UI apps with Back and Reload use the profile unless disabled");
static_assert([] { Window w{}; w.prefs.palette = 10; return w.choose() == 11; }());
static_assert([] { Window w{}; w.prefs = {false, 10};
  w.app.type = BrowserWindowInterface::TYPE_NORMAL; return w.choose() == 11; }());
static_assert([] { Window w{}; w.prefs.palette = 10;
  return w.choose({Key::ContrastMode::kHigh, {}, 1}) == 2 &&
         w.choose({{}, Key::ForcedColors::kSystem, 1}) == 2; }());
${protectedCases.map(change => `static_assert([] { Window w{}; w.prefs.palette = 10;
  w.${change}; return w.choose() == 0; }(), "${change}");`).join('\n')}
${siteCases.map(change => `static_assert([] { Window w{}; w.prefs.palette = 10;
  w.${change}; return w.choose() == 2; }(), "${change}");`).join('\n')}
`
  compile(input)
})
