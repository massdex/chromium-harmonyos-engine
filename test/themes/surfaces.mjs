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
  if (p.active_selection_bg_color != (custom ? 7 : 1) ||
      p.active_selection_fg_color != (custom ? 107 : 2)) return false;
  update(&p, std::nullopt);
  if (p.active_selection_bg_color != 1 || p.active_selection_fg_color != 2) return false;
  update(&p, ohos_appearance::Palette{false, 8});
  if (p.active_selection_bg_color != 1) return false;
  p.use_custom_colors = false;
  update(&p, ohos_appearance::Palette{true, 9});
  return p.active_selection_bg_color == 1 && p.active_selection_fg_color == 2;
}());
`
  for (const [forced, contrast] of [[0,0],[1,0],[0,1]]) {
    compile(program.replaceAll('FORCED', forced).replaceAll('CONTRAST', contrast))
  }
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
enum class DisplayMode { kStandalone, kMinimalUi };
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
    'app.unframed = true', 'app.isolated = true', 'app.mode = DisplayMode::kMinimalUi',
    'app.type = BrowserWindowInterface::TYPE_APP_POPUP'
  ]
  const input = fixture + `
static_assert(Window{}.choose() == 1);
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
