// Linux or HarmonyOS, Node 22+, clang++ (C++20), pinned port root as argv[2].
// No shell, SDK libraries or device required.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {prepare, compile} from './stage.mjs'
import {test} from 'node:test'
import {patchThemeSurfaces} from '../../src/themes/surfaces.mjs'

const files = prepare(patchThemeSurfaces)

const widget = files.get('chrome/browser/ui/views/frame/browser_widget.cc')
const controller = 'chrome/browser/ui/web_applications/app_browser_controller.'
const app = files.get(controller + 'cc')
const header = files.get(controller + 'h')
const key = widget.split('BrowserWidget::GetColorProviderKey() const {')[1].split('\n}')[0]

test('browser palette layers exact colours over a stable profile theme', () => {
  assert.match(widget, /Cache::Get\(profile, kCacheKey\)[^]*current->theme_ == theme && current->palette_ == palette[^]*return current;[^]*profile->SetUserData/)
  assert.match(widget, /theme->get_theme_type\(\)/)
  for (const method of ['GetColor', 'GetTint', 'GetDisplayProperty', 'HasCustomImage']) {
    assert(widget.includes('theme_->' + method + '(id'), method)
  }
  assert.match(widget, /theme_->AddColorMixers\(provider, key\);[^]*provider->AddMixer\(\);[^]*AddWindowColors\(mixer, palette_\);[^]*AddWindowAccent\(mixer, palette_.accent\);/)
  assert(widget.includes('using ohos_appearance::PaletteForeground;'))
  assert.match(readFileSync('src/themes/ohos_appearance.h', 'utf8'), /PickContrastingColor\(SK_ColorBLACK, SK_ColorWHITE,\s+background\)/)
  assert(widget.includes('mixer[kColorToolbar] = {palette.toolbar};'))
  assert(widget.includes('mixer[kColorToolbarText] = {PaletteForeground(palette.toolbar)};'))
  for (const state of ['Active', 'Inactive']) {
    assert(widget.includes(`mixer[ui::kColorFrame${state}] = {palette.frame};`))
    assert(widget.includes(`mixer[kColorTabBackgroundActiveFrame${state}] = {kColorToolbar};`))
    assert(widget.includes(`mixer[kColorTabForegroundActiveFrame${state}] = {kColorToolbarText};`))
  }
  assert.match(widget, /kColorToolbarButtonIconDisabled\] =\s+ui::SetAlpha\(kColorToolbarButtonIcon, gfx::kDisabledControlAlpha\)/)
})

test('native highlights pair accent with contrasting text and visible focus', () => {
  assert(widget.includes('mixer[ui::kColorAccent] = {accent};'))
  assert(widget.includes('mixer[ui::kColorTextSelectionBackground] = {accent};'))
  assert(widget.includes('mixer[ui::kColorTextSelectionForeground] = {PaletteForeground(accent)};'))
  for (const surface of ['kColorOmnibox', 'ui::kColorTextfield']) {
    for (const part of ['Background', 'Foreground']) {
      assert(widget.replaceAll(/\s+/g, ' ').includes(
        `mixer[${surface}Selection${part}] = {ui::kColorTextSelection${part}};`))
    }
  }
  assert.match(widget, /kColorSysStateFocusRing\] = ui::BlendForMinContrast\(\s+accent, kColorToolbar, kColorToolbarText,/)
  assert.doesNotMatch(widget, /mixer\[(?:ui::)?kColor(?:Alert|Web|Css|Native|PwaSecurity)/)
})

test('browser selection preferences restore defaults and honour accessibility', () => {
  const prefs = files.get('chrome/browser/renderer_preferences_util.cc')
  const body = prefs.split('#if defined(USE_AURA)\n  prefs->active_selection')[1]
  const code = 'prefs->active_selection' + body.split('#endif  // BUILDFLAG(USE_AURA)')[0]
  const program = `
#include <optional>
#define BUILDFLAG(flag) 0
namespace blink {
constexpr unsigned kDefaultActiveSelectionBgColor = 1;
constexpr unsigned kDefaultActiveSelectionFgColor = 2;
}
namespace ui {
struct ColorProviderKey { enum class ForcedColors { kNone, kSystem }; };
struct NativeTheme {
  enum class PreferredContrast { kNoPreference, kMore };
  bool forced, contrast;
  constexpr auto forced_colors() const {
    using F = ColorProviderKey::ForcedColors;
    return forced ? F::kSystem : F::kNone;
  }
  constexpr auto preferred_contrast() const {
    return contrast ? PreferredContrast::kMore : PreferredContrast::kNoPreference;
  }
  static constexpr const NativeTheme* GetInstanceForWeb();
};
constexpr NativeTheme sample{FORCED, CONTRAST};
constexpr const NativeTheme* NativeTheme::GetInstanceForWeb() { return &sample; }
}
struct Prefs {
  unsigned active_selection_bg_color = 3, active_selection_fg_color = 4;
  bool use_custom_colors = true;
  bool use_profile_selection = false;
};
namespace ohos_appearance {
struct Palette { bool page_selection; unsigned accent; };
constexpr auto GetPalette(std::optional<Palette> p) { return p; }
constexpr unsigned PaletteForeground(unsigned c) { return 100 + c; }
}
constexpr void update(Prefs* prefs, std::optional<ohos_appearance::Palette> profile) {
  ${code}
}
static_assert([] {
  Prefs p;
  update(&p, ohos_appearance::Palette{true, 7});
  constexpr bool custom = !FORCED && !CONTRAST;
  if (p.use_profile_selection != custom || p.active_selection_bg_color != (custom ? 7 : 1) ||
      p.active_selection_fg_color != (custom ? 107 : 2)) return false;
  update(&p, std::nullopt);
  if (p.use_profile_selection || p.active_selection_bg_color != 1 || p.active_selection_fg_color != 2) return false;
  update(&p, ohos_appearance::Palette{false, 8});
  if (p.use_profile_selection || p.active_selection_bg_color != 1) return false;
  p.use_custom_colors = false;
  update(&p, ohos_appearance::Palette{true, 9});
  return !p.use_profile_selection && p.active_selection_bg_color == 1 && p.active_selection_fg_color == 2;
}());
`
  for (const [forced, contrast] of [[0,0],[1,0],[0,1]]) {
    compile(program.replaceAll('FORCED', forced).replaceAll('CONTRAST', contrast))
  }
})

test('the explicit opt-in crosses Mojo and resets before renderer colour changes', () => {
  const blink = path => files.get('third_party/blink/' + path) ?? ''
  const prefs = 'public/common/renderer_preferences/renderer_preferences'
  assert(blink(prefs + '.h').includes('bool use_profile_selection{false};'))
  assert(blink('public/mojom/renderer_preferences.mojom').includes('bool use_profile_selection = false;'))
  assert(blink(prefs + '_mojom_traits.h').includes('return data.use_profile_selection;'))
  assert.match(blink('common/renderer_preferences/renderer_preferences_mojom_traits.cc'),
    /out->use_profile_selection = data.use_profile_selection\(\);/)
  const view = blink('renderer/core/exported/web_view_impl.cc')
  assert.match(view, /LayoutThemeOhos::SetProfileSelection\(\s*renderer_preferences_\.use_custom_colors &&\s*renderer_preferences_\.use_profile_selection\);\s*#endif\s*if \(renderer_preferences_\.use_custom_colors\)/)
})

test('light and dark selection use exact chosen ink and paper, including the native blue', () => {
  const layout = 'third_party/blink/renderer/core/layout/layout_theme'
  const ohos = readFileSync(process.argv[2] + '/' + layout + '_ohos.cc', 'utf8')
  const shared = files.get(layout + '.cc')
  assert(shared, 'selection must reach the platform painter')
  const body = (source, method) => source.split(method + '(\n    mojom::blink::ColorScheme color_scheme) const {')[1].split('\n}')[0]
  const pick = part => body(ohos, 'LayoutThemeOhos::PlatformActiveSelection' + part + 'Color')
  const paint = part => body(shared, 'LayoutTheme::ActiveSelection' + part + 'Color')
  compile(`
#define IS_OHOS 1
#define IS_MAC 0
#define BUILDFLAG(flag) flag
namespace mojom::blink { enum class ColorScheme { kDark, kLight }; }
using Scheme = mojom::blink::ColorScheme;
struct Color {
  unsigned value;
  static constexpr Color FromRGBA32(unsigned v) { return {v}; }
  constexpr Color BlendWithWhite() const { return {value + 1}; }
};
struct LayoutThemeDefault {
  Color active_selection_background_color_, active_selection_foreground_color_;
  constexpr Color PlatformActiveSelectionForegroundColor(Scheme) const {
    return active_selection_foreground_color_;
  }
};
struct LayoutThemeOhos : LayoutThemeDefault {
  bool custom;
  static constexpr Color kDefaultActiveSelectionBackgroundColor{0xff1967d2};
  constexpr bool UsesProfileSelection() const { return custom; }
  constexpr Color PlatformActiveSelectionBackgroundColor(Scheme color_scheme) const {
    ${pick('Background')}
  }
  constexpr Color PlatformActiveSelectionForegroundColor(Scheme color_scheme) const {
    ${pick('Foreground')}
  }
  constexpr Color Paint(Scheme color_scheme) const {
    ${paint('Background')}
  }
  constexpr Color Foreground(Scheme color_scheme) const {
    ${paint('Foreground')}
  }
};
constexpr bool check(Scheme scheme) {
  bool dark = scheme == Scheme::kDark;
  LayoutThemeOhos theme{{{0xffffb000}, {0xff000000}}, true};
  if (theme.Paint(scheme).value != 0xffffb000 ||
      theme.Foreground(scheme).value != 0xff000000) return false;
  theme.active_selection_background_color_ = {0xff1967d2};
  theme.active_selection_foreground_color_ = {0xffffffff};
  if (theme.Paint(scheme).value != 0xff1967d2 ||
      theme.Foreground(scheme).value != 0xffffffff) return false;
  theme.custom = false;
  return theme.Paint(scheme).value == (dark ? 0xff99c8ff : 0xff1967d2) + 1 &&
         theme.Foreground(scheme).value ==
           (dark ? 0xff3b3b3b : 0xffffffff);
}
static_assert(check(Scheme::kDark) && check(Scheme::kLight));
`)
})

test('a site can supply colour on eligible standalone app windows', () => {
  const web = files.get('chrome/browser/ui/web_applications/web_app_browser_controller.cc')
  assert(web, 'OHOS must not suppress every web app theme')
  const colour = web.split('WebAppBrowserController::GetThemeColor() const {')[1].split('\n}')[0]
  assert.match(colour, /if \(!SupportsBrowserTitleBar\(\)\) \{\s*return std::nullopt;/)
  assert.doesNotMatch(colour, /IsWebApp\(browser\(\)\)/)
  assert.match(colour, /AppBrowserController::GetThemeColor\(\);[^]*GetAppDarkModeThemeColor[^]*GetAppThemeColor/)
})

test('app title bar follows after site mixing without recolouring content or alerts', () => {
  assert(header.includes('BrowserTitleBar browser_title_bar_{*this};'))
  assert(key.includes('key.app_controller = title_bar ? title_bar : app_controller;'))
  assert(key.includes('key.app_background_color = app_controller->GetBackgroundColor();'))
  const follow = app.split('BrowserTitleBar::AddColorMixers(')[1].split('\n}')[0]
  assert.match(follow, /app_->AddColorMixers\(provider, key\);[^]*provider->AddMixer\(\);[^]*mixer\[kColorPwaTheme\] = \{ui::kColorFrameActive\}/)
  assert(follow.includes('mixer[kColorToolbarText] = {kColorFrameCaptionActive};'))
  assert.doesNotMatch(follow, /WebContents|PwaBackground|SecurityChip|PwaToolbarBackground/)
  assert(app.includes('mixer[kColorPwaTheme] = theme_color ?'))
  assert(app.includes('mixer[kColorToolbar] = {ui::kColorFrameActive};'))
  assert.match(app, /kColorPwaSecurityChipForegroundDangerous\] = \{\s+ui::kColorAlertHighSeverity\}/)
})

// Exercise the actual generated decisions with constant inputs. The browser
// and registrar stubs expose facts only. No copied selection predicates.
const eligible = app.split('AppBrowserController::SupportsBrowserTitleBar() const {')[1]?.split('\n}')[0]
const appGuard = app.split('AppBrowserController::GetBrowserTitleBar() {')[1]?.split('\n}')[0]
const seed = 'key = theme_service->GetColorProviderKey(key, profile);'
const windowGuard = key.split(seed)[1].split('// Re-apply Widget overrides')[0]
const fixture = `
namespace ui {
struct ColorProviderKey {
  struct InitializerSupplier {};
  enum class ContrastMode { kNormal, kHigh };
  enum class ForcedColors { kNone, kSystem };
  ContrastMode contrast_mode{};
  ForcedColors forced_colors{};
  int custom_theme;
};
}
using Key = ui::ColorProviderKey;
using Mixer = Key::InitializerSupplier;
enum class DisplayMode { kStandalone, kMinimalUi, kBrowser, kUndefined };
struct BrowserWindowInterface {
  enum Type { TYPE_NORMAL, TYPE_POPUP, TYPE_APP, TYPE_APP_POPUP };
  Type type = TYPE_APP;
  constexpr Type GetType() const { return type; }
  constexpr auto GetProfile() const { return this; }
};
struct WebAppProvider : BrowserWindowInterface {
  bool policy = false, system = false;
  DisplayMode mode{};
  constexpr auto GetProfile() const { return this; }
  static constexpr auto GetForWebApps(const WebAppProvider* p) { return p; }
  constexpr auto& registrar_unsafe() const { return *this; }
  constexpr bool IsInstalledByPolicy(int) const { return policy; }
  constexpr bool IsSystemApp(int) const { return system; }
  constexpr DisplayMode GetAppEffectiveDisplayMode(int) const { return mode; }
};
namespace web_app {
struct AppBrowserController : WebAppProvider {
  Mixer browser_title_bar_;
  bool web = true, tabs = false, overlay = false, unframed = false;
  bool tabbed = false, isolated = false, installed = true;
  constexpr int app_id() const { return 1; }
  constexpr auto browser() const { return this; }
  constexpr bool AsWebAppBrowserController() const { return web; }
  constexpr bool has_tab_strip() const { return tabs; }
  constexpr bool AppUsesWindowControlsOverlay() const { return overlay; }
  constexpr bool AppUsesUnframedMode() const { return unframed; }
  constexpr bool AppUsesTabbed() const { return tabbed; }
  constexpr bool IsIsolatedWebApp() const { return isolated; }
  constexpr bool IsInstalled() const { return installed; }
  constexpr bool SupportsBrowserTitleBar() const {
    ${eligible}
  }
  constexpr Mixer* GetBrowserTitleBar() {
    ${appGuard}
  }
  static constexpr auto* From(AppBrowserController* app) {
    return app->type == TYPE_NORMAL ? nullptr : app;
  }
};
}
struct Profile {
  bool follow = true;
  int palette = 0;
};
namespace ohos_appearance {
constexpr bool FollowProfile(Profile* p) { return p->follow; }
constexpr int* GetPalette(Profile* p) { return p->palette ? &p->palette : nullptr; }
}
struct WindowPaletteTheme {
  static constexpr int ForProfile(Profile*, int theme, int palette) {
    return theme + palette;
  }
};
struct Window {
  web_app::AppBrowserController app;
  Profile prefs;
  bool incognito = false, enterprise = false, focus = false, managed = false;
  constexpr bool IsIncognitoBrowser() const { return incognito; }
  constexpr bool IsEnterpriseIsolatedModeBrowser() const { return enterprise; }
  constexpr bool UsingPolicyTheme() const { return managed; }
  constexpr const Window& user_color_override() const { return *this; }
  constexpr bool has_value() const { return focus; }
  constexpr int GetCustomTheme() const { return app.type == app.TYPE_NORMAL ? 1 : 2; }
  constexpr int choose(Key key = {{}, {}, 1}) {
    auto* browser = &app;
    auto* profile = &prefs;
    const auto* theme_service = this;
    ${windowGuard}
    return key.custom_theme;
  }
};
`

test('profile, site, override and standalone gates select the correct supplier', () => {
  assert(appGuard, 'Standalone app title-bar decision missing')
  const siteCases = [
    'prefs.follow = false', 'incognito = true', 'enterprise = true', 'focus = true',
    'managed = true', 'app.policy = true', 'app.system = true', 'app.installed = false',
    'app.web = false', 'app.overlay = true', 'app.tabs = true', 'app.tabbed = true',
    'app.unframed = true', 'app.isolated = true', 'app.mode = DisplayMode::kBrowser',
    'app.mode = DisplayMode::kUndefined',
    'app.type = BrowserWindowInterface::TYPE_APP_POPUP'
  ]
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
${siteCases.map(change => `static_assert([] { Window w{}; w.prefs.palette = 10;
  w.${change}; return w.choose() == 2; }(), "${change}");`).join('\n')}
`
  compile(input)
})
