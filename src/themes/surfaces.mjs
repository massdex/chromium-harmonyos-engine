// HarmonyOS port on Linux or HarmonyOS, Node 22+ via harden.mjs. No shell tools.
import {patchPageSelection} from './selection.mjs'
import {patchPaletteProvider} from './controls.mjs'

const windowKey = `  auto* app_controller = web_app::AppBrowserController::From(browser);
  const bool allow_profile_colors =
      !user_color_override().has_value() &&
      theme_service->AllowsProfileColors(key, profile);
  ui::ColorProviderKey::InitializerSupplier* title_bar = nullptr;
  if (allow_profile_colors && app_controller &&
      ohos_appearance::FollowProfile(profile)) {
    title_bar = app_controller->GetBrowserTitleBar();
  }
  const bool use_profile_colors =
      allow_profile_colors &&
      (title_bar || (!app_controller && IsProfileWindow(browser->GetType())));
  key = theme_service->BuildColorProviderKey(key, profile, use_profile_colors);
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

// The baseline marker changes DevTools surfaces independently of the RGB
// variables. Use the same profile decision for host config, live updates,
// ordinary CSS requests and the stylesheet supplied before attachment.
function patchColorSource(stage) {
  const config = 'GetHostConfigDictionary(Profile* profile)'
  stage('chrome/browser/devtools/devtools_ui_bindings.h',
    'aa077e6c211435aa8996a65aa29f9a21a2aee7dc408bca1a001cb6a1436cfad4', [
      [config, 'GetHostConfigDictionary(\n      Profile* profile, content::WebContents* frontend = nullptr)']
    ])
  stage('chrome/browser/devtools/devtools_ui_bindings.cc',
    '467a883bcbd514c50170fc31dc260f1c0676a4fe933021e3169a2a8a6124e35e', [
      [config, 'GetHostConfigDictionary(\n    Profile* profile, content::WebContents* frontend)'],
      ['GetHostConfigDictionary(profile_)', 'GetHostConfigDictionary(profile_, web_contents())'],
      ['GetUserColorSource(Profile* profile)',
       'GetUserColorSource(Profile* profile,\n                                    content::WebContents* frontend)'],
      ['GetUserColorSource(profile)', 'GetUserColorSource(profile, frontend)'],
      ['GetUserColorSource(profile_)', 'GetUserColorSource(profile_, web_contents())'],
      ['      if (theme_service->GetIsGrayscale()) {',
       `      const auto color_source = theme_service->GetWebUIColorSource(
          frontend ? &frontend->GetColorProvider() : nullptr);
      if (color_source == ui::ColorProviderKey::UserColorSource::kGrayscale) {`],
      ['      if (theme_service->GetIsBaseline()) {',
       '      if (color_source == ui::ColorProviderKey::UserColorSource::kBaseline) {']
    ])
  stage('chrome/browser/ui/webui/theme_source.cc',
    'ac51ea1a04fb3c83bfc44e6f31b6836098d67f33804f37216f2eb5ac49411cb4', [
      [`    is_grayscale = theme_service->GetIsGrayscale();
    is_baseline = theme_service->GetIsBaseline();`,
       `    const auto color_source = theme_service->GetWebUIColorSource(&color_provider);
    is_grayscale = color_source == ui::ColorProviderKey::UserColorSource::kGrayscale;
    is_baseline = color_source == ui::ColorProviderKey::UserColorSource::kBaseline;`]
    ])
  stage('chrome/browser/ui/webui/theme_colors_source_manager.cc',
    '39d6fcfa4e65653dd1a4a49619665e47717a1f5f6a6d083348120128e748f5a2', [
      [`  std::optional<std::string> css_content = ThemeSource::GenerateColorsCss(
      color_provider, theme_url, theme_service->GetIsGrayscale(),
      theme_service->GetIsBaseline());`,
       `  const auto color_source = theme_service->GetWebUIColorSource(&color_provider);
  std::optional<std::string> css_content = ThemeSource::GenerateColorsCss(
      color_provider, theme_url,
      color_source == ui::ColorProviderKey::UserColorSource::kGrayscale,
      color_source == ui::ColorProviderKey::UserColorSource::kBaseline);`]
    ])
}

// New Tab picks its icon masks and the GM3 search layout from theme
// metadata. Keep extension artwork and background images under their owners.
function patchNewTab(stage) {
  const baseline = '  theme->is_baseline = theme_service->GetIsBaseline();'
  stage('chrome/browser/ui/webui/new_tab_page/new_tab_page_handler.cc',
    '3cc6295667c9247d828a1788fc12e1bde5ddc5d3035166fe4fdd550ee7acb70d', [
      [baseline, `  const bool use_window_palette_for_new_tab =
      color_provider.has_window_palette_mixer() &&
      !theme_service->UsingExtensionTheme();
  theme->is_baseline =
      !use_window_palette_for_new_tab && theme_service->GetIsBaseline();`],
      ['      (theme_service->GetUserColor().has_value() || theme->is_baseline) &&',
       `      (use_window_palette_for_new_tab ||
       theme_service->GetUserColor().has_value() || theme->is_baseline) &&`],
      [`        use_alternate_logo || (!theme_service->GetIsGrayscale() &&
                               theme_service->GetUserColor().has_value());`,
       `        use_alternate_logo || use_window_palette_for_new_tab ||
        (!theme_service->GetIsGrayscale() && theme_service->GetUserColor().has_value());`]
    ])
}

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
  patchColorSource(stage)
  patchNewTab(stage)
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
