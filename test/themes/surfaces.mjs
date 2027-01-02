// Linux or HarmonyOS, Node 22+, clang++ (C++20), pinned port root as argv[2].
// No shell, SDK libraries or device required.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {prepare, compile} from './stage.mjs'
import {test} from 'node:test'
import {patchInstalledThemes} from '../../src/themes/library.mjs'
import {patchWindowPreferences} from '../../src/themes/preferences.mjs'
import {patchThemeSurfaces} from '../../src/themes/surfaces.mjs'

const files = prepare(patchInstalledThemes, patchWindowPreferences, patchThemeSurfaces)

const service = files.get('chrome/browser/themes/theme_service.cc')
const provider = files.get('chrome/browser/ui/color/chrome_color_mixers.cc')
const widget = files.get('chrome/browser/ui/views/frame/browser_widget.cc')
const controller = 'chrome/browser/ui/web_applications/app_browser_controller.'
const app = files.get(controller + 'cc')
const header = files.get(controller + 'h')
const key = widget.split('BrowserWidget::GetColorProviderKey() const {')[1].split('\n}')[0]

test('browser palette layers exact colours over a stable profile theme', () => {
  assert.doesNotMatch(service, /WindowPaletteTheme|ApplyWindowPalette[^}]*key\.custom_theme\s*=/)
  assert(provider, 'Exact window colours must not impersonate a theme pack')
  for (const header of ['chrome/browser/themes/ohos_appearance.h',
    'chrome/browser/ui/color/chrome_color_id.h', 'ui/color/color_transform.h']) {
    assert(provider.includes('#include "' + header + '"'), header)
  }
  assert.match(provider, /AddMaterialNewTabPageColorMixer\(provider, key\);[^]*AddMaterialOmniboxColorMixer\(provider, key\);[^]*key\.custom_theme->AddColorMixers\(provider, key\);[^]*AddWindowPaletteMixer\(\);[^]*key\.app_controller->AddColorMixers\(provider, key\);/)
  assert.match(provider, /AddWindowTones\(mixer, accent\);\s+AddWindowColors\(mixer, \*key.window_colors\);\s+AddWindowAccent\(mixer, accent\);/)
  assert.match(files.get('chrome/browser/ui/color/BUILD.gn'), /source_set\("mixers"\)[^]*"\/\/chrome\/browser\/ui\/webui\/cr_components\/theme_color_picker"/)
  assert(provider.includes('using ohos_appearance::PaletteForeground;'))
  assert.match(readFileSync('src/themes/ohos_appearance.h', 'utf8'), /PickContrastingColor\(SK_ColorBLACK, SK_ColorWHITE,\s+background\)/)
  assert(provider.includes('mixer[kColorToolbar] = {palette.toolbar};'))
  assert(provider.includes('mixer[kColorToolbarText] = {PaletteForeground(palette.toolbar)};'))
  for (const state of ['Active', 'Inactive']) {
    assert(provider.includes(`mixer[ui::kColorFrame${state}] = {palette.frame};`))
    assert(provider.includes(`mixer[kColorTabBackgroundActiveFrame${state}] = {kColorToolbar};`))
    assert(provider.includes(`mixer[kColorTabForegroundActiveFrame${state}] = {kColorToolbarText};`))
  }
  assert.match(provider, /kColorToolbarButtonIconDisabled\] =\s+ui::SetAlpha\(kColorToolbarButtonIcon, gfx::kDisabledControlAlpha\)/)
})

test('native highlights pair accent with contrasting text and visible focus', () => {
  assert(provider.includes('mixer[ui::kColorAccent] = {accent};'))
  assert(provider.includes('mixer[ui::kColorTextSelectionBackground] = {accent};'))
  assert(provider.includes('mixer[ui::kColorTextSelectionForeground] = {PaletteForeground(accent)};'))
  for (const surface of ['kColorOmnibox', 'ui::kColorTextfield']) {
    for (const part of ['Background', 'Foreground']) {
      assert(provider.replaceAll(/\s+/g, ' ').includes(
        `mixer[${surface}Selection${part}] = {ui::kColorTextSelection${part}};`))
    }
  }
  assert.match(provider, /kColorSysStateFocusRing\] = ui::BlendForMinContrast\(\s+accent, kColorToolbar, kColorToolbarText,/)
  assert.doesNotMatch(provider, /mixer\[(?:ui::)?kColor(?:Alert|Web|Css|Native|PwaSecurity)/)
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

test('Customize preview uses the same frame, tab, toolbar and readable icons as its window', () => {
  const preview = {
    TabStripBackground: 'ui::kColorFrameActive', ActiveTab: 'kColorToolbar',
    Background: 'kColorToolbar', ArrowsAndRefreshButton: 'kColorToolbarButtonIcon',
    ChromeLogo: 'kColorToolbarText', Omnibox: 'kColorLocationBarBackground',
  }
  for (const [part, color] of Object.entries(preview)) {
    assert(provider.replaceAll(/\s+/g, ' ').includes(
      `mixer[kColorSidePanelCustomizeChromeMiniNtp${part}] = {${color}};`), part)
  }
})
