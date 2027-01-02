// Pinned HarmonyOS port. Used on Linux or HarmonyOS by Node 22+.
// The library and preferences patches supply the user data and palette headers.
const browserColors = `using ohos_appearance::PaletteForeground;

unsigned ChannelSpan(SkColor color) {
  const auto [low, high] = std::minmax(
      {SkColorGetR(color), SkColorGetG(color), SkColorGetB(color)});
  return high - low;
}

void AddWindowTones(ui::ColorMixer& mixer, SkColor accent) {
  // Tonal Spot colours even grey seeds. Fade linearly from grey to the
  // faintest non-grey seed in Chrome's picker. This is the widest fade
  // that preserves every coloured preset. HSL saturation alone would treat
  // #000001 as fully saturated.
  unsigned full_span = std::numeric_limits<uint8_t>::max();
  for (const auto& preset : kDynamicCustomizeChromeColors) {
    const unsigned spread = ChannelSpan(preset.color);
    if (spread) {
      full_span = std::min(full_span, spread);
    }
  }
  const unsigned span = ChannelSpan(accent);
  if (span >= full_span) {
    return;
  }
  // HSLShift scales saturation by twice the shift up to 0.5. The error
  // family sits between these two ranges and keeps its original colours.
  const auto tint = ui::HSLShift(ui::FromTransformInput(),
                                 {-1, 0.5 * span / full_span, -1});
  for (ui::ColorId id = ui::kColorRefPrimary0; id <= ui::kColorRefTertiary100;
       ++id) {
    mixer[id] = tint;
  }
  for (ui::ColorId id = ui::kColorRefNeutral0;
       id <= ui::kColorRefNeutralVariant100; ++id) {
    mixer[id] = tint;
  }
}

void AddWindowColors(ui::ColorMixer& mixer,
                     const ui::ColorProviderKey::WindowColors& palette) {
  mixer[ui::kColorFrameActive] = {palette.frame};
  mixer[ui::kColorFrameInactive] = {palette.frame};
  mixer[kColorFrameCaptionActive] = {PaletteForeground(palette.frame)};
  mixer[kColorFrameCaptionInactive] = {kColorFrameCaptionActive};
  mixer[kColorToolbar] = {palette.toolbar};
  mixer[kColorToolbarText] = {PaletteForeground(palette.toolbar)};
  mixer[kColorToolbarButtonText] = {kColorToolbarText};
  mixer[kColorToolbarButtonIcon] = {kColorToolbarText};
  mixer[kColorToolbarButtonIconHovered] = {kColorToolbarButtonIcon};
  mixer[kColorToolbarButtonIconPressed] = {kColorToolbarButtonIcon};
  mixer[kColorToolbarButtonIconDisabled] =
      ui::SetAlpha(kColorToolbarButtonIcon, gfx::kDisabledControlAlpha);
  mixer[kColorToolbarTextDisabled] =
      ui::SetAlpha(kColorToolbarText, gfx::kDisabledControlAlpha);
  mixer[kColorBookmarkBarForeground] = {kColorToolbarText};
  mixer[kColorTabBackgroundActiveFrameActive] = {kColorToolbar};
  mixer[kColorTabBackgroundActiveFrameInactive] = {kColorToolbar};
  mixer[kColorTabForegroundActiveFrameActive] = {kColorToolbarText};
  mixer[kColorTabForegroundActiveFrameInactive] = {kColorToolbarText};
  mixer[kColorTabBackgroundInactiveFrameActive] = {ui::kColorFrameActive};
  mixer[kColorTabBackgroundInactiveFrameInactive] = {ui::kColorFrameInactive};
  mixer[kColorTabForegroundInactiveFrameActive] = {kColorFrameCaptionActive};
  mixer[kColorTabForegroundInactiveFrameInactive] = {kColorFrameCaptionInactive};

  // The Customize thumbnail should depict the window, not Material's
  // approximations of its frame, active tab and toolbar.
  mixer[kColorSidePanelCustomizeChromeMiniNtpTabStripBackground] =
      {ui::kColorFrameActive};
  mixer[kColorSidePanelCustomizeChromeMiniNtpActiveTab] = {kColorToolbar};
  mixer[kColorSidePanelCustomizeChromeMiniNtpBackground] = {kColorToolbar};
  mixer[kColorSidePanelCustomizeChromeMiniNtpArrowsAndRefreshButton] =
      {kColorToolbarButtonIcon};
  mixer[kColorSidePanelCustomizeChromeMiniNtpChromeLogo] = {kColorToolbarText};
  mixer[kColorSidePanelCustomizeChromeMiniNtpOmnibox] =
      {kColorLocationBarBackground};
}

void AddWindowAccent(ui::ColorMixer& mixer, SkColor accent) {
  mixer[ui::kColorAccent] = {accent};
  mixer[ui::kColorSysStateFocusRing] = ui::BlendForMinContrast(
      accent, kColorToolbar, kColorToolbarText,
      color_utils::kMinimumVisibleContrastRatio);
  mixer[ui::kColorFocusableBorderFocused] = {ui::kColorSysStateFocusRing};
  mixer[ui::kColorTextSelectionBackground] = {accent};
  mixer[ui::kColorTextSelectionForeground] = {PaletteForeground(accent)};
  mixer[ui::kColorTextfieldSelectionBackground] =
      {ui::kColorTextSelectionBackground};
  mixer[ui::kColorTextfieldSelectionForeground] =
      {ui::kColorTextSelectionForeground};
  mixer[kColorOmniboxSelectionBackground] = {ui::kColorTextSelectionBackground};
  mixer[kColorOmniboxSelectionForeground] = {ui::kColorTextSelectionForeground};
  mixer[kColorOmniboxResultsFocusIndicator] = ui::BlendForMinContrast(
      accent, kColorOmniboxResultsBackgroundSelected, std::nullopt,
      color_utils::kMinimumVisibleContrastRatio);
}

`

// Cache the two exact surfaces by value, beside the existing user accent.
// A custom_theme would disable Chromium's Material recipes even on Default.
function patchWindowColors(stage) {
  const at = '  std::optional<SchemeVariant> scheme_variant = std::nullopt;'
  stage('ui/color/color_provider_key.h',
    'beecabbfda41f6e30b7a163672026374ee835aeb0fd35a86be6e5784ea6079b5', [
      ['#include <optional>', '#include <compare>\n#include <optional>'],
      [at, at + `
  struct WindowColors {
    SkColor frame;
    SkColor toolbar;
    auto operator<=>(const WindowColors&) const = default;
  };
  std::optional<WindowColors> window_colors;`]
    ])
  stage('ui/color/color_provider_key.cc',
    '72af052076d0bd330ca51e44e88798b51bd0dae8d874609c8c7538fccb2fa5a2', [
      ...['==', '<'].map(op => {
        const head = 'bool ColorProviderKey::operator' + op + '(const ColorProviderKey& other) const {'
        const result = op === '==' ? 'false' : 'window_colors < other.window_colors'
        return [head, head + `
  if (window_colors != other.window_colors) {
    return ${result};
  }`]
      })
    ])
  // The provider outlives its construction key. Report the mixer it actually
  // received, even when other windows of the same profile chose differently.
  const add = '  ColorMixer& AddMixer();'
  const cache = '  mutable ColorMap color_map_;'
  stage('ui/color/color_provider.h',
    '045f532ee70e33991d80e3a00673ab41bab28a2b7cd96de189de798db4c93754', [
      [add, add + `

  ColorMixer& AddWindowPaletteMixer() {
    has_window_palette_mixer_ = true;
    return AddMixer();
  }
  bool has_window_palette_mixer() const { return has_window_palette_mixer_; }`],
      [cache, cache + '\n  bool has_window_palette_mixer_ = false;']
    ])
}

function patchMixers(stage) {
  const dep = '    "//chrome/browser/ui:ui_features",'
  stage('chrome/browser/ui/color/BUILD.gn',
    'b48f8aef4782eaf9073c2a9eabce888a8931ee81318b0e4e545c9632d7d10540', [
      [dep, dep + '\n    "//chrome/browser/ui/webui/cr_components/theme_color_picker",']
    ])
  const app = '  if (key.app_controller) {'
  stage('chrome/browser/ui/color/chrome_color_mixers.cc',
    'ad2dbc4032617693de4e9ae62ac7e2a36a7f5c94a0381b0239da2efb1f9596ca', [
      ['#include <memory>', `#include <algorithm>
#include <cstdint>
#include <limits>
#include <memory>`],
      ['#include "chrome/browser/ui/color/chrome_color_mixer.h"',
       `#include "chrome/browser/themes/ohos_appearance.h"
#include "chrome/browser/ui/color/chrome_color_id.h"
#include "chrome/browser/ui/color/chrome_color_mixer.h"`],
      ['#include "ui/color/color_provider_utils.h"',
       `#include "chrome/browser/ui/webui/cr_components/theme_color_picker/customize_chrome_colors.h"
#include "ui/color/color_mixer.h"
#include "ui/color/color_provider.h"
#include "ui/color/color_provider_utils.h"
#include "ui/color/color_recipe.h"
#include "ui/color/color_transform.h"
#include "ui/gfx/color_palette.h"
#include "ui/gfx/color_utils.h"`],
      ['namespace {\n', 'namespace {\n\n' + browserColors.trimEnd() + '\n'],
      [app, `  if (key.window_colors && key.user_color) {
    auto& mixer = provider->AddWindowPaletteMixer();
    const SkColor accent = *key.user_color;
    AddWindowTones(mixer, accent);
    AddWindowColors(mixer, *key.window_colors);
    AddWindowAccent(mixer, accent);
  }

` + app]
    ])
}

const applyPalette = `void ApplyWindowPalette(Profile* profile, ui::ColorProviderKey& key) {
  if (const auto palette = ohos_appearance::GetPalette(profile)) {
    // Keep the preset as the saved edit's identity. Replace only the
    // current colour provider's inputs, including any prior variant.
    key.user_color = palette->accent;
    key.user_color_source = ui::ColorProviderKey::UserColorSource::kAccent;
    key.scheme_variant.reset();
    key.window_colors = ui::ColorProviderKey::WindowColors{
        palette->frame, palette->toolbar};
  }
}

`

// Editable owns policy, profile type and preference restrictions for both
// GetPalette and FollowProfile. The shared service must also distinguish the
// actual requesting profile from its original, and honour native overrides.
const eligible = `bool ThemeService::AllowsProfileColors(
    const ui::ColorProviderKey& key,
    const Profile* profile) const {
  return profile == profile_.get() &&
         key.contrast_mode == ui::ColorProviderKey::ContrastMode::kNormal &&
         key.forced_colors == ui::ColorProviderKey::ForcedColors::kNone;
}

ui::ColorProviderKey::UserColorSource ThemeService::GetWebUIColorSource(
    const ui::ColorProvider* provider) const {
  using Source = ui::ColorProviderKey::UserColorSource;
  if (provider && provider->has_window_palette_mixer()) {
    return Source::kAccent;
  }
  if (GetIsGrayscale()) {
    return Source::kGrayscale;
  }
  return GetIsBaseline() ? Source::kBaseline : Source::kAccent;
}

`

const earlyKey = `) const {
  return BuildColorProviderKey(base_key, profile,
                               AllowsProfileColors(base_key, profile));
}

`

const finishKey = `  if (use_profile_palette) {
    ApplyWindowPalette(profile_, key);
  }
  return key;`

/** Supply the same controls and window colours before and after WebUI attaches. */
export function patchPaletteProvider(stage) {
  patchWindowColors(stage)
  patchMixers(stage)
  const declaration = `  ui::ColorProviderKey GetColorProviderKey(const ui::ColorProviderKey& base_key,
                                           const Profile* profile) const;`
  const start = 'ui::ColorProviderKey ThemeService::GetColorProviderKey('
  const signature = start + `
    const ui::ColorProviderKey& base_key,
    const Profile* profile`
  const provider = 'class DefaultThemeProviderDelegate : public BrowserThemeProviderDelegate {'
  stage('chrome/browser/themes/theme_service.h',
    'f2b4c877ec2d564e7860414cfa9577af72119c5e5b475b777fcc91a634a5633c', [
      ['  virtual bool GetIsBaseline() const;', `  virtual bool GetIsBaseline() const;
  // Describe the displayed colours without changing preset identity.
  ui::ColorProviderKey::UserColorSource GetWebUIColorSource(
      const ui::ColorProvider* provider) const;`],
      [declaration, declaration + `
  bool AllowsProfileColors(const ui::ColorProviderKey& key,
                           const Profile* profile) const;
  ui::ColorProviderKey BuildColorProviderKey(
      const ui::ColorProviderKey& base_key,
      const Profile* profile,
      bool use_profile_palette) const;`]
    ])
  stage('chrome/browser/themes/theme_service.cc',
    '2d41d376ca42817cb8638c48062dbb8104b66d2e90784dd3ac5e69bf82b394d8', [
      [provider, applyPalette + provider],
      [signature + ') const {',
       eligible + signature + earlyKey +
       signature.replace('GetColorProviderKey', 'BuildColorProviderKey') +
       ',\n    bool use_profile_palette) const {'],
      ['  return key;', finishKey]
    ])
}
