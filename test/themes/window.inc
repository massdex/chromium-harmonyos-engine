// C++20 with clang++ on a Linux host or the HarmonyOS SDK.
// The tests insert the staged controller and widget decisions at the markers.
#include <optional>

namespace ui {
struct ColorProviderKey {
  struct InitializerSupplier {};
  enum class ContrastMode { kNormal, kHigh };
  enum class ForcedColors { kNone, kSystem };
  ContrastMode contrast_mode{};
  ForcedColors forced_colors{};
  int custom_theme;
  enum class UserColorSource { kBaseline, kGrayscale, kAccent };
  enum class SchemeVariant { kTonalSpot, kNeutral, kVibrant, kExpressive };
  UserColorSource user_color_source = UserColorSource::kBaseline;
  std::optional<unsigned> user_color = 0xff503a79u;
  std::optional<SchemeVariant> scheme_variant = SchemeVariant::kExpressive;
  constexpr bool sameSeed(const ColorProviderKey& other) const {
    return user_color == other.user_color &&
           user_color_source == other.user_color_source &&
           scheme_variant == other.scheme_variant;
  }
};
}
using Key = ui::ColorProviderKey;
using Mixer = Key::InitializerSupplier;
enum class DisplayMode { kStandalone, kMinimalUi, kBrowser, kUndefined };
struct BrowserWindowInterface {
  enum Type { TYPE_NORMAL, TYPE_POPUP, TYPE_APP, TYPE_DEVTOOLS, TYPE_APP_POPUP, TYPE_FLOATING };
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
    /*eligible*/
  }
  constexpr Mixer* GetBrowserTitleBar() {
    /*appGuard*/
  }
  bool attached = true;
  static constexpr auto* From(AppBrowserController* app) {
    return app->attached && (app->type == TYPE_APP || app->type == TYPE_APP_POPUP)
               ? app : nullptr;
  }
};
}
struct Profile {
  bool follow = true;
  unsigned palette = 0;
};
namespace ohos_appearance {
constexpr bool FollowProfile(Profile* p) { return p->follow; }
struct Palette { unsigned accent; };
constexpr std::optional<Palette> GetPalette(Profile* p) {
  if (!p->palette) return std::nullopt;
  return Palette{p->palette};
}
}
struct WindowPaletteTheme {
  static constexpr int ForProfile(Profile*, int theme, ohos_appearance::Palette palette) {
    return theme + static_cast<int>(palette.accent & 255);
  }
};
constexpr bool IsProfileWindow(BrowserWindowInterface::Type type) {
  /*windowTypes*/
}
constexpr void ApplyWindowPalette(Profile* profile, Key& key) {
  /*applyPalette*/
}
struct Window {
  web_app::AppBrowserController app;
  Profile prefs;
  bool incognito = false, enterprise = false, focus = false, managed = false;
  constexpr bool IsIncognitoBrowser() const { return incognito; }
  constexpr bool IsEnterpriseIsolatedModeBrowser() const { return enterprise; }
  constexpr bool UsingPolicyTheme() const { return managed; }
  constexpr const Window& user_color_override() const { return *this; }
  constexpr bool has_value() const { return focus; }
  constexpr int GetCustomTheme() { return web_app::AppBrowserController::From(&app) ? 2 : 1; }
  constexpr bool AllowsProfileColors(const Key& key) const {
    /*allowColors*/
  }
  // Supply the native preset as the result of Chromium's original key logic.
  constexpr Key GetColorProviderKey(Key key, const Profile* profile,
                                    bool use_profile_palette = true) {
    struct Stored {
      Profile* value;
      constexpr Profile* get() const { return value; }
      constexpr operator Profile*() const { return value; }
    };
    Stored profile_{&prefs};
    bool is_incognito = incognito, is_isolated = enterprise;
    /*providerKey*/
  }
  constexpr Key colors(Key key) {
    auto* browser = &app;
    auto* profile = &prefs;
    auto* theme_service = this;
    /*windowGuard*/
    return key;
  }
  constexpr int choose(Key key = {{}, {}, 1}) {
    const auto result = colors(key);
    if (result.custom_theme == 2 && !result.sameSeed(key)) return -1;
    return result.custom_theme;
  }
};

constexpr bool CustomColours() {
  using Source = Key::UserColorSource;
  using Variant = Key::SchemeVariant;
  Window w{};
  for (auto type : {w.app.TYPE_NORMAL, w.app.TYPE_POPUP, w.app.TYPE_DEVTOOLS,
                    w.app.TYPE_FLOATING, w.app.TYPE_APP}) {
    w.app.type = type;
    for (auto source : {Source::kBaseline, Source::kGrayscale, Source::kAccent}) {
      Key before{{}, {}, 1, source};
      for (auto accent : {0xff00a782u, 0xffffffffu, 0xff000000u}) {
        w.prefs.palette = accent;
        const auto active = w.colors(before);
        if (active.custom_theme != 1 + static_cast<int>(accent & 255)) return false;
        if (active.user_color != accent || active.user_color_source != Source::kAccent ||
            active.scheme_variant.value_or(Variant::kTonalSpot) != Variant::kTonalSpot)
          return false;
        w.prefs.palette = 0;
        const auto restored = w.colors(before);
        if (restored.custom_theme != 1 || !restored.sameSeed(before)) return false;
      }
    }
  }
  return true;
}

constexpr bool ProtectedWindows() {
  Window w{};
  w.prefs.palette = 0xff102030u;
  w.app.attached = false;
  Key key{{}, {}, 1};
  for (auto type : {w.app.TYPE_APP, w.app.TYPE_APP_POPUP}) {
    w.app.type = type;
    const auto unchanged = w.colors(key);
    if (unchanged.custom_theme != 1 || !unchanged.sameSeed(key)) return false;
  }
  for (auto type : {w.app.TYPE_NORMAL, w.app.TYPE_POPUP, w.app.TYPE_DEVTOOLS,
                    w.app.TYPE_FLOATING}) {
    for (int guard = 0; guard < 6; ++guard) {
      Window guarded{};
      guarded.app.type = type;
      guarded.prefs = {false, 0xff102030u};
      Key before = key;
      guarded.incognito = guard == 0;
      guarded.enterprise = guard == 1;
      guarded.focus = guard == 2;
      guarded.managed = guard == 3;
      if (guard == 4) before.contrast_mode = Key::ContrastMode::kHigh;
      if (guard == 5) before.forced_colors = Key::ForcedColors::kSystem;
      const auto result = guarded.colors(before);
      if (result.custom_theme != 1 || !result.sameSeed(before)) return false;
    }
  }
  return true;
}

constexpr bool BeforeAttachment() {
  Window w{};
  w.prefs.palette = 0xff123456u;
  w.app.type = w.app.TYPE_POPUP;
  Key native{{}, {}, 1};
  const auto early = w.GetColorProviderKey(native, &w.prefs);
  const auto attached = w.colors(native);
  if (!early.sameSeed(attached) || early.custom_theme != attached.custom_theme ||
      early.user_color != w.prefs.palette || early.custom_theme == 1) return false;
  Profile other{true, 0xff112233u};
  if (!w.GetColorProviderKey(native, &other).sameSeed(native)) return false;
  for (int i = 0; i < 5; ++i) {
    Window guarded = w;
    guarded.incognito = i == 0;
    guarded.enterprise = i == 1;
    guarded.managed = i == 2;
    Key input = native;
    if (i == 3) input.contrast_mode = Key::ContrastMode::kHigh;
    if (i == 4) input.forced_colors = Key::ForcedColors::kSystem;
    const auto result = guarded.GetColorProviderKey(input, &guarded.prefs);
    if (!result.sameSeed(input) || result.custom_theme != input.custom_theme) return false;
  }
  w.prefs.palette = 0;
  const auto reset = w.GetColorProviderKey(native, &w.prefs);
  return reset.sameSeed(native) && reset.custom_theme == native.custom_theme;
}
