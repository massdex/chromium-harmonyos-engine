// Profile-scoped window appearance on the pinned HarmonyOS desktop port.
#ifndef CHROME_BROWSER_THEMES_OHOS_APPEARANCE_H_
#define CHROME_BROWSER_THEMES_OHOS_APPEARANCE_H_

#include <optional>
#include <string>

#include "third_party/skia/include/core/SkColor.h"

class Profile;

namespace ohos_appearance {

// Opaque colours for the browser frame, working surface and selected controls.
struct Palette {
  SkColor frame;
  SkColor toolbar;
  SkColor accent;

  bool operator==(const Palette&) const = default;
};

// Exclude private, guest, enterprise-isolated and policy-controlled themes.
bool Editable(Profile* profile);
// Identify the underlying theme or built-in colour preset in this profile.
std::string ThemeKey(Profile* profile);
// Load a complete, valid override or let the underlying theme supply colours.
std::optional<Palette> GetPalette(Profile* profile);
// Apply or remove the current theme's local override if the target is current.
bool SetPalette(Profile* profile,
                const std::string& key,
                std::optional<Palette> palette);
// Query whether the profile supplies colours for ordinary standalone apps.
bool FollowProfile(Profile* profile);
// Select browser or site styling without modifying any installed app.
bool SetFollowProfile(Profile* profile, bool enabled);

}  // namespace ohos_appearance

#endif  // CHROME_BROWSER_THEMES_OHOS_APPEARANCE_H_
