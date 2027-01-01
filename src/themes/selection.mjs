// Node 22+ with the pinned HarmonyOS Chromium checkout. Called by surfaces.mjs.
const blink = 'third_party/blink/'
const prefs = blink + 'public/common/renderer_preferences/renderer_preferences'
const layout = blink + 'renderer/core/layout/layout_theme'
const platform = '#if BUILDFLAG(IS_OHOS)\n#include "third_party/blink/renderer/core/layout/layout_theme_ohos.h"\n#endif'

// PrefsTabHelper also calls this function when the profile's theme changes.
// Reset the active pair on each update, before applying any system settings.
// Blink still decides how to paint a selection using the site's own CSS.
function patchBrowserSelection(stage) {
  const profile = '#include "chrome/browser/profiles/profile.h"'
  const system = '#if defined(USE_AURA)\n#if BUILDFLAG(IS_CHROMEOS)'
  const end = '#endif  // BUILDFLAG(IS_LINUX)\n#endif  // BUILDFLAG(USE_AURA)'
  stage('chrome/browser/renderer_preferences_util.cc',
    '51463788562089eeb00d1ffcc02b5ace4489a5f983d4c2292156ef2f71cffee0', [
      [profile, profile + '\n#include "chrome/browser/themes/ohos_appearance.h"'],
      [system, `#if defined(USE_AURA)
  prefs->active_selection_bg_color = blink::kDefaultActiveSelectionBgColor;
  prefs->active_selection_fg_color = blink::kDefaultActiveSelectionFgColor;
  prefs->use_profile_selection = false;
#if BUILDFLAG(IS_CHROMEOS)`],
      [end, `#endif  // BUILDFLAG(IS_LINUX)

  const auto* native = ui::NativeTheme::GetInstanceForWeb();
  if (prefs->use_custom_colors &&
      native->forced_colors() == ui::ColorProviderKey::ForcedColors::kNone &&
      native->preferred_contrast() ==
          ui::NativeTheme::PreferredContrast::kNoPreference) {
    if (auto palette = ohos_appearance::GetPalette(profile);
        palette && palette->page_selection) {
      prefs->use_profile_selection = true;
      prefs->active_selection_bg_color = palette->accent;
      prefs->active_selection_fg_color =
          ohos_appearance::PaletteForeground(palette->accent);
    }
  }
#endif  // BUILDFLAG(USE_AURA)`]
    ])
}

// The requested pair can equal Chromium's light defaults even on a dark page.
// Carry intent explicitly. Never infer the opt-in from a particular RGB value.
function patchSelectionTransport(stage) {
  const field = '  uint32_t active_selection_bg_color{kDefaultActiveSelectionBgColor};'
  const accessor = '  static const uint32_t& active_selection_bg_color('
  const read = '  out->active_selection_bg_color = data.active_selection_bg_color();'
  const last = '  bool? global_privacy_control_devtools_override;\n};'
  stage(prefs + '.h', 'c678694fd348efbea98db4aec04c4eb6ba70d5a8806232b2e782c6c8397cc3f5', [
    [field, '  bool use_profile_selection{false};\n' + field]
  ])
  stage(blink + 'public/mojom/renderer_preferences.mojom',
    'd5572f435cfd34be0ad0610d47e3d9f1517763b5282aa5609901d3268005e7de', [
      [last, `  bool? global_privacy_control_devtools_override;

  // Use the active selection pair instead of the platform default on OHOS.
  bool use_profile_selection = false;
};`]
    ])
  stage(prefs + '_mojom_traits.h', 'faf3d88f5d4fd913b1ecff481c471b718cb0c60ec030029b68d8377ed12a23b8', [
    [accessor, `  static bool use_profile_selection(const ::blink::RendererPreferences& data) {
    return data.use_profile_selection;
  }

` + accessor]
  ])
  stage(blink + 'common/renderer_preferences/renderer_preferences_mojom_traits.cc',
    '400e46828797b30203218e5520f637ab93963c02acc7245808b3654920d46370', [
      [read, '  out->use_profile_selection = data.use_profile_selection();\n' + read]
    ])
}

// Keep the flag in the same renderer scope as LayoutTheme's active pair.
// Repaint on a flag-only change, even if switching to the exact default blue.
function patchSelectionMode(stage) {
  const create = '  static scoped_refptr<LayoutTheme> Create();'
  const member = ' private:\n  static constexpr Color kDefaultActiveSelectionBackgroundColor ='
  stage(layout + '_ohos.h', '93e005a160257a46d0373c36a2a541299c478359bef922803ea0a16dd5a431f0', [
    [create, create + `

  static bool UsesProfileSelection() { return use_profile_selection_; }
  static void SetProfileSelection(bool use_profile) {
    if (use_profile_selection_ != use_profile) {
      use_profile_selection_ = use_profile;
      GetTheme().PlatformColorsDidChange();
    }
  }`],
    [member, `  inline static bool use_profile_selection_ = false;
  static constexpr Color kDefaultActiveSelectionBackgroundColor =`]
  ])
  const include = '#include "third_party/blink/renderer/core/scroll/scrollbar_theme.h"'
  const aura = '#if defined(USE_AURA)\n  if (renderer_preferences_.use_custom_colors) {'
  stage(blink + 'renderer/core/exported/web_view_impl.cc',
    'a0b4a135e111e1efbded17adc06d594862c9653eb1f68f9eed4694f7948a9287', [
      [include, platform + '\n' + include],
      [aura, `#if defined(USE_AURA)
#if BUILDFLAG(IS_OHOS)
  if (LayoutThemeOhos::UsesProfileSelection() &&
      !renderer_preferences_.use_custom_colors) {
    SetSelectionColors(kDefaultActiveSelectionBgColor,
                       kDefaultActiveSelectionFgColor,
                       kDefaultInactiveSelectionBgColor,
                       kDefaultInactiveSelectionFgColor);
  }
  LayoutThemeOhos::SetProfileSelection(
      renderer_preferences_.use_custom_colors &&
      renderer_preferences_.use_profile_selection);
#endif
  if (renderer_preferences_.use_custom_colors) {`]
    ])
}

/** Apply exact colours to default active text selection, keeping site CSS and platform fallbacks. */
export function patchPageSelection(stage) {
  patchBrowserSelection(stage)
  patchSelectionTransport(stage)
  patchSelectionMode(stage)
  const include = '#include "third_party/blink/renderer/core/layout/layout_theme_mobile.h"'
  const selection = (part, color) => {
    const signature = 'Color LayoutTheme::ActiveSelection' + part + 'Color(\n' +
      '    mojom::blink::ColorScheme color_scheme) const {'
    return [signature, signature + `
#if BUILDFLAG(IS_OHOS)
  if (LayoutThemeOhos::UsesProfileSelection()) {
    return active_selection_${color}_color_;
  }
#endif`]
  }
  stage(layout + '.cc', '2639370bcf0132e486eaaf31545640b9ac1afd92ef4c4fcb1fcc6c80783ad6a5', [
    [include, include + '\n' + platform],
    selection('Background', 'background'),
    selection('Foreground', 'foreground')
  ])
}
