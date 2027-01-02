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
const keyHeader = files.get('ui/color/color_provider_key.h')
const colors = files.get('ui/color/color_provider.h')
const mixers = files.get('chrome/browser/ui/color/chrome_color_mixers.cc')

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
  const source = mixers.match(/^(?:unsigned ChannelSpan|void AddWindowTones)\([^]*?^}/gm)
  assert(mixers.includes('AddWindowTones(mixer, accent);'))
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
  for (const writer of [css, preload]) {
    assert.match(writer, /theme_service->GetWebUIColorSource\(&color_provider\)/)
    assert.doesNotMatch(writer, /theme_service->GetIs(?:Grayscale|Baseline)\(/)
  }
  assert.match(frontend, /GetHostConfigDictionary\(profile_, web_contents\(\)\)/)
  assert.match(frontend, /"userColorSource", GetUserColorSource\(profile, frontend\)/)
  assert.match(frontend, /"colorThemeChanged",\s+base::Value\(GetUserColorSource\(profile_, web_contents\(\)\)\)/)
  assert.match(frontend, /GetWebUIColorSource\(\s+frontend \? &frontend->GetColorProvider\(\) : nullptr\)/)
  assert.match(files.get('chrome/browser/devtools/devtools_ui_bindings.h'),
      /GetHostConfigDictionary\(\s+Profile\* profile, content::WebContents\* frontend = nullptr\);/)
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
  static std::optional<std::string> GenerateColorsCss(const ui::ColorProvider&, int, bool, bool);
};
void Preload(Window* theme_service, Profile* profile_, Config* config,
             const ui::ColorProvider& color_provider, int theme_url) {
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
  surfaces: keyHeader.match(/struct WindowColors \{[^]*?std::optional<WindowColors> window_colors;/)?.[0],
  marker: colors.match(/ColorMixer& AddWindowPaletteMixer\(\) \{[^]*?bool has_window_palette_mixer\(\) const \{[^}]+\}/)?.[0]
      .replace('ColorMixer&', 'constexpr ColorMixer&').replace('bool has_', 'constexpr bool has_'),
  flag: colors.match(/bool has_window_palette_mixer_ = false;/)?.[0],
  mixer: mixers.match(/^  if \(key.window_colors[^]*?^  }/m)?.[0],
  windowTypes: method(widget, 'bool IsProfileWindow(BrowserWindowInterface::Type type) {'),
  applyPalette: method(provider, 'void ApplyWindowPalette(Profile* profile, ui::ColorProviderKey& key) {'),
  allowColors: method(provider, 'bool ThemeService::AllowsProfileColors(\n' +
      '    const ui::ColorProviderKey& key,\n    const Profile* profile) const {'),
  webSource: method(provider, 'ThemeService::GetWebUIColorSource(\n    const ui::ColorProvider* provider) const {'),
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
  assert.match(provider, /key.window_colors = ui::ColorProviderKey::WindowColors/)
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
  const protectedCases = ['incognito = true', 'isolated = true', 'focus = true']
  const input = fixture + `
static_assert(Window{}.matches(Window::kBrowser, false));
static_assert([] {
  Window w{};
  w.app.mode = DisplayMode::kMinimalUi;
  if (!w.matches(Window::kBrowser, false)) return false;
  w.prefs.palette = 10;
  if (!w.matches(Window::kBrowser, true)) return false;
  w.prefs.follow = false;
  return w.matches(Window::kSite, false);
}(), "Minimal-UI apps with Back and Reload use the profile unless disabled");
static_assert([] { Window w{}; w.prefs.palette = 10; return w.matches(Window::kBrowser, true); }());
static_assert([] { Window w{}; w.prefs = {false, 10};
  w.app.type = BrowserWindowInterface::TYPE_NORMAL; return w.matches(Window::kBrowser, true); }());
static_assert([] { Window w{}; w.prefs.palette = 10;
  return w.matches(Window::kSite, false, {Key::ContrastMode::kHigh, {}, 1}) &&
         w.matches(Window::kSite, false, {{}, Key::ForcedColors::kSystem, 1}); }());
${protectedCases.map(change => `static_assert([] { Window w{}; w.prefs.palette = 10;
  w.${change}; return w.matches(Window::kNone, false); }(), "${change}");`).join('\n')}
${siteCases.map(change => `static_assert([] { Window w{}; w.prefs.palette = 10;
  w.${change}; return w.matches(Window::kSite, false); }(), "${change}");`).join('\n')}
`
  compile(input)
})

test('the native cache compares exact surfaces independently of the accent', () => {
  const operators = files.get('ui/color/color_provider_key.cc')
      .match(/^bool ColorProviderKey::operator(?:==|<)\([^]*?^}/gm)
  assert.equal(operators.length, 2)

  compile(`
#include <tuple>
#include <compare>
#include <optional>
#define BUILDFLAG(x) 0
using SkColor = unsigned;
struct ColorProviderKey {
  int color_mode{}, contrast_mode{}, forced_colors{}, system_theme{};
  int frame_type{}, frame_style{}, user_color_source{}, user_color{};
  int scheme_variant{}, custom_theme{}, app_background_color{}, system_theme_version{};
  struct Pointer { constexpr int* get() const { return nullptr; } } app_controller;
  ${logic.surfaces}
  constexpr bool operator==(const ColorProviderKey&) const;
  constexpr bool operator<(const ColorProviderKey&) const;
};
${operators.map(fn => 'constexpr ' + fn).join('\n')}
constexpr bool SurfaceOrder() {
  ColorProviderKey a, b, c;
  a.window_colors = ColorProviderKey::WindowColors{1, 1};
  b.window_colors = ColorProviderKey::WindowColors{1, 2};
  c.window_colors = ColorProviderKey::WindowColors{2, 1};
  const auto copy = a;
  if (!(copy == a) || copy < a || a < copy) return false;
  if (a == b || a == c || a == ColorProviderKey{}) return false;
  if (!(ColorProviderKey{} < a && a < b && b < c && a < c) || c < a) return false;
  b = a;
  ++b.user_color;
  return a != b && a < b;
}
static_assert(SurfaceOrder());`)
})

test('an edit on a built-in swatch still uses the native Material mixers', () => {
  const rules = readFileSync(join(process.argv[2],
      'chrome/browser/ui/color/chrome_color_provider_utils.cc'), 'utf8')
  const material = rules.match(/^bool ShouldApply(?:HighContrastColors|ChromeMaterialOverrides)\([^]*?^}/gm)
  assert.equal(material.length, 2)
  compile(fixture + `
#define BUILDFLAG(x) 0
${material.map(fn => 'constexpr ' + fn).join('\n')}
static_assert([] {
  Window w{};
  w.app.type = w.app.TYPE_NORMAL;
  w.prefs.palette = 0xff101010u;
  auto builtin = w.colors({{}, {}, 0});
  auto theme = w.colors({{}, {}, 1});
  auto incomplete = builtin;
  incomplete.user_color.reset();
  ui::ColorProvider without_accent;
  Mix(&without_accent, incomplete);
  if (without_accent.has_window_palette_mixer()) return false;
  return builtin.window_colors && ShouldApplyChromeMaterialOverrides(builtin) &&
         theme.window_colors && !ShouldApplyChromeMaterialOverrides(theme);
}());
`)
})

test('New Tab uses a built-in palette for search controls and preserves theme artwork', () => {
  const ntp = files.get('chrome/browser/ui/webui/new_tab_page/new_tab_page_handler.cc')
  const flags = ntp.split('theme->background_color = color_provider.GetColor(kColorNewTabPageBackground);')[1]
      .split('#if BUILDFLAG(IS_ANDROID)')[0]
  const logo = ntp.split('bool use_alternate_logo =')[1].split('    use_alternate_logo =')[1]
      .split('if (use_alternate_logo)')[0]
  assert.match(ntp, /if \(custom_background.has_value\(\)\)[^]*else if \(theme_has_custom_image\)[^]*else \{[^]*bool use_alternate_logo/)
  compile(`
#include <optional>
struct Theme { bool is_baseline{}, is_gm3{}; };
struct Palette {
  bool active, installed, seed, grey;
  constexpr bool has_window_palette_mixer() const { return active; }
  constexpr bool UsingExtensionTheme() const { return installed; }
  constexpr bool GetIsBaseline() const { return !seed; }
  constexpr bool GetIsGrayscale() const { return grey; }
  constexpr std::optional<int> GetUserColor() const { return seed ? std::optional<int>(1) : std::nullopt; }
};
constexpr bool NewTab(Palette color_provider, Theme expected, bool logo_expected) {
  const auto* theme_service = &color_provider;
  Theme t;
  auto* theme = &t;
  ${flags}
  bool use_alternate_logo = false;
  use_alternate_logo = ${logo}
  return t.is_baseline == expected.is_baseline &&
         t.is_gm3 == expected.is_gm3 && use_alternate_logo == logo_expected;
}
static_assert(NewTab({false, false, false, false}, {true, true}, false));
static_assert(NewTab({true, false, false, false}, {false, true}, true));
static_assert(NewTab({true, false, true, true}, {false, true}, true));
static_assert(NewTab({false, false, true, true}, {false, true}, false));
static_assert(NewTab({true, true, false, false}, {true, false}, false));`)
})
