// Profile-scoped window appearance on the pinned HarmonyOS desktop port.
#ifndef CHROME_BROWSER_THEMES_OHOS_APPEARANCE_H_
#define CHROME_BROWSER_THEMES_OHOS_APPEARANCE_H_

#include <optional>
#include <string>
#include <vector>

#include "third_party/skia/include/core/SkColor.h"
#include "ui/gfx/color_utils.h"

class Profile;

namespace ohos_appearance {

// Opaque colours for the browser frame, working surface and selected controls.
struct Palette {
  SkColor frame;
  SkColor toolbar;
  SkColor accent;
  bool page_selection = false;

  bool operator==(const Palette&) const = default;
};

// Chromium's dark endpoint can be lighter than black. Use both full
// endpoints so arbitrary opaque RGB backgrounds have readable text.
inline SkColor PaletteForeground(SkColor background) {
  return color_utils::PickContrastingColor(SK_ColorBLACK, SK_ColorWHITE,
                                          background);
}

// Exclude private, guest, enterprise-isolated and policy-controlled themes.
bool Editable(Profile* profile);
// Identify the underlying theme or built-in colour preset in this profile.
std::string ThemeKey(Profile* profile);
// Load a complete, valid override or let the underlying theme supply colours.
std::optional<Palette> GetPalette(Profile* profile);
// List colour choices without copying the active theme's selection preference.
std::vector<Palette> SavedPalettes(Profile* profile);
// Remove the saved triple and its matching local uses together.
bool RemovePalette(Profile* profile, const std::string& key, Palette colors);
// Apply or remove the current theme's local override if the target is current.
bool SetPalette(Profile* profile,
                const std::string& key,
                std::optional<Palette> palette);
// Restore the selected built-in preset on an explicit picker action.
void ClearPresetOverride(Profile* profile);
// Query whether the profile supplies colours for ordinary web apps.
bool FollowProfile(Profile* profile);
// Select browser or site styling without modifying any installed app.
bool SetFollowProfile(Profile* profile, bool enabled);

}  // namespace ohos_appearance

#endif  // CHROME_BROWSER_THEMES_OHOS_APPEARANCE_H_
