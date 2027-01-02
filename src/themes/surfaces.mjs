// HarmonyOS port on Linux or HarmonyOS, Node 22+ via harden.mjs. No shell tools.
import {patchPageSelection} from './selection.mjs'
import {patchPaletteProvider} from './controls.mjs'

const windowKey = `  auto* app_controller = web_app::AppBrowserController::From(browser);
  const bool allow_profile_colors =
      !IsIncognitoBrowser() && !IsEnterpriseIsolatedModeBrowser() &&
      !user_color_override().has_value() && theme_service->AllowsProfileColors(key);
  ui::ColorProviderKey::InitializerSupplier* title_bar = nullptr;
  if (allow_profile_colors && app_controller &&
      ohos_appearance::FollowProfile(profile)) {
    title_bar = app_controller->GetBrowserTitleBar();
  }
  const bool use_profile_colors =
      allow_profile_colors &&
      (title_bar || (!app_controller && IsProfileWindow(browser->GetType())));
  key = theme_service->GetColorProviderKey(key, profile, use_profile_colors);
  if (!use_profile_colors) {
    key.custom_theme = GetCustomTheme();
  }`

// App windows must provide a following title bar, even during initialization
// before their controller is attached.
const windowTypes = `bool IsProfileWindow(BrowserWindowInterface::Type type) {
  return type == BrowserWindowInterface::TYPE_NORMAL ||
         type == BrowserWindowInterface::TYPE_POPUP ||
         type == BrowserWindowInterface::TYPE_DEVTOOLS ||
         type == BrowserWindowInterface::TYPE_FLOATING;
}

`

// The app mixer is last. Give each controller a second stable initializer
// identity even when both the browser and the site have null suppliers.
const titleBar = `  class BrowserTitleBar final : public ui::ColorProviderKey::InitializerSupplier {
   public:
    explicit BrowserTitleBar(const AppBrowserController& app) : app_(app) {}
    void AddColorMixers(ui::ColorProvider* provider,
                        const ui::ColorProviderKey& key) const override;

   private:
    const raw_ref<const AppBrowserController> app_;
  };

  BrowserTitleBar browser_title_bar_{*this};
`

const appColors = `bool AppBrowserController::SupportsBrowserTitleBar() const {
  if (browser()->GetType() != BrowserWindowInterface::TYPE_APP ||
      has_tab_strip() || AppUsesWindowControlsOverlay() ||
      AppUsesUnframedMode() || AppUsesTabbed() || IsIsolatedWebApp() ||
      !IsInstalled()) {
    return false;
  }
  auto* provider = WebAppProvider::GetForWebApps(browser()->GetProfile());
  if (!provider) {
    return false;
  }
  const auto& registrar = provider->registrar_unsafe();
  // Effective mode also rejects apps without a local OS installation.
  const auto mode = registrar.GetAppEffectiveDisplayMode(app_id());
  return !registrar.IsInstalledByPolicy(app_id()) &&
         !registrar.IsSystemApp(app_id()) &&
         (mode == DisplayMode::kStandalone || mode == DisplayMode::kMinimalUi);
}

ui::ColorProviderKey::InitializerSupplier*
AppBrowserController::GetBrowserTitleBar() {
  return AsWebAppBrowserController() && SupportsBrowserTitleBar()
             ? &browser_title_bar_
             : nullptr;
}

void AppBrowserController::BrowserTitleBar::AddColorMixers(
    ui::ColorProvider* provider,
    const ui::ColorProviderKey& key) const {
  // Retain the app's content background, security chips and custom tab bar.
  // The title toolbar is painted on the frame, unlike a browser toolbar.
  app_->AddColorMixers(provider, key);
  auto& mixer = provider->AddMixer();
  mixer[kColorPwaTheme] = {ui::kColorFrameActive};
  mixer[kColorToolbarText] = {kColorFrameCaptionActive};
  mixer[kColorToolbarButtonText] = {kColorFrameCaptionActive};
  mixer[kColorToolbarTextDisabled] =
      ui::SetAlpha(kColorToolbarText, gfx::kDisabledControlAlpha);
  mixer[kColorToolbarButtonIconDisabled] =
      ui::SetAlpha(kColorToolbarButtonIcon, gfx::kDisabledControlAlpha);
}

`

function patchBrowserWidget(stage) {
  const includes = '#include "chrome/browser/themes/custom_theme_supplier.h"'
  const parent = 'bool IsUsingLinuxSystemTheme(Profile* profile) {'
  const controller = '  auto* app_controller = web_app::AppBrowserController::From(browser);'
  stage('chrome/browser/ui/views/frame/browser_widget.cc',
    '0ce7d88ace0dd23c3b898e024cfb0c1df1f2297c3a2ad17ce42ad5c3ceebbe98', [
      [includes, includes + '\n#include "chrome/browser/themes/ohos_appearance.h"'],
      [parent, windowTypes + parent],
      [`  key = theme_service->GetColorProviderKey(key, profile);
  key.custom_theme = GetCustomTheme();`, windowKey],
      [controller + `
  if (app_controller) {
    key.app_controller = app_controller;`, `  if (app_controller) {
    key.app_controller = title_bar ? title_bar : app_controller;`]
    ])
}

/** Apply profile colours to browser and app windows, controls and the Customize preview. */
export function patchThemeSurfaces(stage) {
  patchPageSelection(stage)
  patchPaletteProvider(stage)
  patchBrowserWidget(stage)
  // Keep the site's own supplier ready when the user switches back. The
  // profile mixer wins only when explicitly selected by the widget above.
  stage('chrome/browser/ui/web_applications/web_app_browser_controller.cc',
    '67d694ed9ee10f7efcbeaf252e5f57eb9d3345b3ba356a142a0efb3079bab6da', [
      [`  // If it's a webapp, always use default theme.
  if (browser()->GetType() == BrowserWindowInterface::Type::TYPE_APP ||
      AppBrowserController::IsWebApp(browser())) {`, '  if (!SupportsBrowserTitleBar()) {']
    ])
  const controller = 'chrome/browser/ui/web_applications/app_browser_controller.'
  const delegate = '  // BrowserThemeProviderDelegate:'
  const member = '  scoped_refptr<CustomThemeSupplier> theme_supplier_;'
  const method = 'void AppBrowserController::AddColorMixers('
  stage(controller + 'h', '57367483a44e6b0878f0f82034baf89ff821699878783a41fee0105faff3614d', [
    ['#include "base/memory/raw_ptr.h"', `#include "base/memory/raw_ptr.h"
#include "base/memory/raw_ref.h"`],
    [delegate, `  // Allow regular app frames with or without minimal navigation controls.
  bool SupportsBrowserTitleBar() const;
  ui::ColorProviderKey::InitializerSupplier* GetBrowserTitleBar();

` + delegate],
    [member, titleBar + '\n' + member]
  ])
  stage(controller + 'cc', '1ca169cdd918b7bba58c5d2eb9a2ea791d147f6ba0b82ecebaf3568c3f0525ec', [
    ['#include "third_party/skia/include/core/SkBitmap.h"',
     `#include "third_party/blink/public/mojom/manifest/display_mode.mojom.h"
#include "third_party/skia/include/core/SkBitmap.h"`],
    [method, appColors + method]
  ])
}
