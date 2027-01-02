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
                     const ohos_appearance::Palette& palette) {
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
      {kColorToolbarBackgroundSubtleEmphasis};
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

const supplier = `// ColorProviderKey retains the supplier, so snapshots must never change
// under existing keys. No snapshot holds a profile or a widget.
class WindowPaletteTheme final
    : public ui::ColorProviderKey::ThemeInitializerSupplier {
 public:
  WindowPaletteTheme(scoped_refptr<ThemeInitializerSupplier> theme,
                     const ohos_appearance::Palette& palette)
      : ThemeInitializerSupplier(theme ? theme->get_theme_type()
                                       : ThemeType::kAutogenerated),
        theme_(std::move(theme)),
        palette_(palette) {}

  static scoped_refptr<WindowPaletteTheme> ForProfile(
      Profile* profile,
      const scoped_refptr<ThemeInitializerSupplier>& theme,
      const ohos_appearance::Palette& palette) {
    // Share one current snapshot across browser and app windows. Allocating
    // on every lookup would defeat the provider's pointer-based cache.
    static constexpr char kCacheKey[] = "WindowPaletteTheme";
    using Cache = base::UserDataAdapter<WindowPaletteTheme>;
    auto* current = Cache::Get(profile, kCacheKey);
    if (current && current->theme_ == theme && current->palette_ == palette) {
      return current;
    }
    auto snapshot = base::MakeRefCounted<WindowPaletteTheme>(theme, palette);
    profile->SetUserData(kCacheKey, std::make_unique<Cache>(snapshot));
    return snapshot;
  }

  bool GetColor(int id, SkColor* color) const override {
    return theme_ && theme_->GetColor(id, color);
  }
  bool GetTint(int id, color_utils::HSL* tint) const override {
    return theme_ && theme_->GetTint(id, tint);
  }
  bool GetDisplayProperty(int id, int* value) const override {
    return theme_ && theme_->GetDisplayProperty(id, value);
  }
  bool HasCustomImage(int id) const override {
    return theme_ && theme_->HasCustomImage(id);
  }

  void AddColorMixers(ui::ColorProvider* provider,
                      const ui::ColorProviderKey& key) const override {
    if (theme_) {
      theme_->AddColorMixers(provider, key);
    }
    auto& mixer = provider->AddMixer();
    AddWindowTones(mixer, palette_.accent);
    AddWindowColors(mixer, palette_);
    AddWindowAccent(mixer, palette_.accent);
  }

 private:
  ~WindowPaletteTheme() override = default;
  const scoped_refptr<ThemeInitializerSupplier> theme_;
  const ohos_appearance::Palette palette_;
};

`

const applyPalette = `void ApplyWindowPalette(Profile* profile, ui::ColorProviderKey& key) {
  if (const auto palette = ohos_appearance::GetPalette(profile)) {
    // Keep the preset as the saved edit's identity. Replace only the
    // current colour provider's inputs, including any prior variant.
    key.user_color = palette->accent;
    key.user_color_source = ui::ColorProviderKey::UserColorSource::kAccent;
    key.scheme_variant.reset();
    key.custom_theme = WindowPaletteTheme::ForProfile(
        profile, key.custom_theme, *palette);
  }
}

`

// Editable owns policy, profile type and preference restrictions for both
// GetPalette and FollowProfile. The shared service must also distinguish the
// actual requesting profile from its original, and honour native overrides.
const eligible = `bool ThemeService::AllowsProfileColors(
    const ui::ColorProviderKey& key,
    const Profile* profile) const {
  return profile && profile == profile_.get() &&
         !profile->IsEnterpriseIsolatedModeProfile() &&
         key.contrast_mode == ui::ColorProviderKey::ContrastMode::kNormal &&
         key.forced_colors == ui::ColorProviderKey::ForcedColors::kNone;
}

ui::ColorProviderKey::UserColorSource ThemeService::GetWebUIColorSource(
    const Profile* profile) const {
  using Source = ui::ColorProviderKey::UserColorSource;
  const bool grayscale = GetIsGrayscale();
  if (!grayscale && !GetIsBaseline()) {
    return Source::kAccent;
  }
  const auto key = ui::NativeTheme::GetInstanceForNativeUi()
                       ->GetColorProviderKey(nullptr);
  if (AllowsProfileColors(key, profile) && ohos_appearance::GetPalette(profile_)) {
    return Source::kAccent;
  }
  return grayscale ? Source::kGrayscale : Source::kBaseline;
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
  // Report the effective source for WebUI without changing preset identity.
  ui::ColorProviderKey::UserColorSource GetWebUIColorSource(
      const Profile* profile) const;`],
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
      ['#include <algorithm>', '#include <algorithm>\n#include <cstdint>\n#include <limits>'],
      ['#include "chrome/browser/ui/color/chrome_color_id.h"',
       '#include "chrome/browser/ui/color/chrome_color_id.h"\n' +
       '#include "chrome/browser/ui/webui/cr_components/theme_color_picker/customize_chrome_colors.h"'],
      ['#include "ui/color/color_id.h"', `#include "ui/color/color_id.h"
#include "ui/color/color_mixer.h"
#include "ui/color/color_recipe.h"
#include "ui/color/color_transform.h"
#include "ui/gfx/color_palette.h"
#include "ui/gfx/color_utils.h"`],
      [provider, browserColors + supplier + applyPalette + provider],
      [signature + ') const {',
       eligible + signature + earlyKey +
       signature.replace('GetColorProviderKey', 'BuildColorProviderKey') +
       ',\n    bool use_profile_palette) const {'],
      ['  return key;', finishKey]
    ])
}
