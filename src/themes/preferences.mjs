// Node 22+ on the pinned Chromium port. The preferences stay on this device.
// ThemeService owns registration and change notifications. Only the built-in
// Customize panel may request a write, and the current profile owns the key.

import {storage} from './palettes.mjs'

const labels = [
  ["Remove","Delete saved colours","删除已保存的颜色"],
  ["Title","Custom colours","自定义颜色"],
  ["Frame","Frame","窗口边框"],
  ["Toolbar","Toolbar and active tab","工具栏和当前标签页"],
  ["Accent","Accent","强调色"],
  ["Selection","Use accent for selected text on pages","使用强调色突出显示网页选定文字"],
  ["SelectionHint","Sites may detect this colour or use their own.","网站可能会检测此颜色，也可以使用自己的颜色。"],
  ["Apply","Apply","应用"],
  ["Reset","Reset colours","重置颜色"],
  ["Follow","Use browser theme in web apps","网页应用使用浏览器主题"],
  ["Error","Could not apply. Refresh and try again.","未能应用更改，请刷新后重试。"],
  ["Invalid","Enter six hex digits or RGB values from 0 to 255.","请输入六位十六进制数，或 0 至 255 的 RGB 值。"],
  ["PresetHint","The slider changes the theme. Apply exact colours below to save a preset.","滑块会更改主题。应用下方的精确颜色可保存预设。"],
  ["Hex","Hex","十六进制"],
  ["Red","Red","红"],
  ["Green","Green","绿"],
  ["Blue","Blue","蓝"]
]

const methods = `void CustomizeChromePageHandler::SetWindowPalette(
    const std::string& appearance_key,
    side_panel::mojom::WindowPalettePtr palette,
    SetWindowPaletteCallback callback) {
  std::optional<ohos_appearance::Palette> colors;
  if (palette) {
    colors = ohos_appearance::Palette{palette->frame, palette->toolbar,
                                      palette->accent, palette->page_selection};
  }
  const bool accepted =
      ohos_appearance::SetPalette(profile_, appearance_key, colors);
  std::move(callback).Run(accepted);
}

void CustomizeChromePageHandler::RemoveWindowPalette(
    const std::string& appearance_key,
    side_panel::mojom::WindowPalettePtr palette,
    RemoveWindowPaletteCallback callback) {
  std::move(callback).Run(ohos_appearance::RemovePalette(
      profile_, appearance_key,
      {palette->frame, palette->toolbar, palette->accent}));
}

void CustomizeChromePageHandler::SetFollowBrowserTheme(
    bool enabled,
    SetFollowBrowserThemeCallback callback) {
  const bool accepted = ohos_appearance::SetFollowProfile(profile_, enabled);
  std::move(callback).Run(accepted);
}
`
const paletteState = `  theme->appearance_key = ohos_appearance::ThemeKey(profile_);
  theme->window_palette_editable = !theme->appearance_key.empty();
  theme->follow_browser_theme = ohos_appearance::FollowProfile(profile_);
  auto palette = ohos_appearance::GetPalette(profile_);
  theme->has_window_palette = palette.has_value();
  for (const auto& saved : ohos_appearance::SavedPalettes(profile_)) {
    theme->saved_palettes.push_back(side_panel::mojom::WindowPalette::New(
        saved.frame, saved.toolbar, saved.accent, false));
  }
  const auto& provider = web_contents_->GetColorProvider();
  theme->window_palette = side_panel::mojom::WindowPalette::New(
      palette ? palette->frame : provider.GetColor(ui::kColorFrameActive),
      palette ? palette->toolbar : provider.GetColor(kColorToolbar),
      palette ? palette->accent : provider.GetColor(ui::kColorAccent),
      palette && palette->page_selection);
`
const include = '#include "chrome/browser/themes/ohos_appearance.h"'
const panel = 'chrome/browser/ui/webui/side_panel/customize_chrome/'

function patchService(stage) {
  const register = '  registry->RegisterStringPref(prefs::kSavedLocalTheme, "");'
  const initDone = '\n}\n\nvoid ThemeService::Shutdown() {'
  const observer = `
  // Both cached and uncached theme preferences use this registrar.
  for (const char* pref :
       {ohos_appearance::kPalettes, ohos_appearance::kFollow}) {
    pref_change_registrar_.Add(
        pref, base::BindRepeating(&ThemeService::NotifyThemeChanged,
                                  base::Unretained(this)));
  }`
  const themeHeader = '    "custom_theme_supplier.h",'
  stage('chrome/browser/themes/BUILD.gn', 'b9e1c20834c6d16b1430fff53b92ab2d61a25e692429b9ff00e5c76cbf193669', [
    [themeHeader, themeHeader + '\n    "ohos_appearance.h",']
  ])
  stage('chrome/browser/themes/theme_service.cc', '2d41d376ca42817cb8638c48062dbb8104b66d2e90784dd3ac5e69bf82b394d8', [
    ['#include <optional>', '#include <optional>\n#include <string_view>'],
    ['#include "base/strings/string_number_conversions.h"',
     '#include "base/strings/strcat.h"\n#include "base/strings/string_number_conversions.h"'],
    ['#include "base/strings/utf_string_conversions.h"',
     '#include "base/strings/utf_string_conversions.h"\n#include "base/values.h"'],
    ['#include "chrome/browser/profiles/profile.h"',
     '#include "chrome/browser/enterprise/util/managed_browser_utils.h"\n#include "chrome/browser/profiles/profile.h"'],
    ['#include "chrome/browser/themes/custom_theme_supplier.h"',
     '#include "chrome/browser/themes/custom_theme_supplier.h"\n' + include],
    ['#include "components/prefs/pref_service.h"',
     '#include "components/prefs/pref_service.h"\n#include "components/prefs/scoped_user_pref_update.h"'],
    ['// static\nvoid ThemeService::RegisterProfilePrefs(',
     storage + '\n// static\nvoid ThemeService::RegisterProfilePrefs('],
    [register, register + `
  registry->RegisterDictionaryPref(ohos_appearance::kPalettes);
  registry->RegisterBooleanPref(ohos_appearance::kFollow, true);`],
    [initDone, observer + initDone]
  ])
}

const selectPreset = '  ohos_appearance::ClearPresetOverride(profile_);'

function patchPresetChoices(stage) {
  const header = '#include "chrome/browser/themes/theme_service.h"'
  const calls = [
    'SetUserColor(std::nullopt)',
    'SetIsGrayscale(true)',
    'SetUserColorAndBrowserColorVariant(seed_color, variant)',
  ]
  // Resolve the destination after the native service has selected it. Hue
  // already goes through SetSeedColor. Sync and startup do not use these UI actions.
  stage('chrome/browser/ui/webui/cr_components/theme_color_picker/theme_color_picker_handler.cc',
      'c31a69480aa54e15cf5221d5dea54791eae58c21ab92cc4a7c867f91a6303af6', [
    [header, include + '\n' + header],
    ...calls.map(call => {
      const action = '  theme_service_->' + call + ';\n  theme_service_->UseDeviceTheme(false);'
      return [action, action + '\n' + selectPreset]
    }),
  ])
}

function patchSettingsReset(stage) {
  const header = '#include "chrome/browser/themes/theme_service_factory.h"'
  const apply = '  ThemeServiceFactory::GetForProfile(profile_)->UseTheme(system_theme);'
  stage('chrome/browser/ui/webui/settings/appearance_handler.cc',
      'be61f629b2afd796f72c29ee54ce534f2cb9fb54844ce14a884b453c762c708b', [
    [header, include + '\n' + header],
    [apply, apply + `
  if (system_theme == ui::SystemTheme::kDefault) {
  ${selectPreset}
  }`],
  ])
}

function patchPanel(stage) {
  const data = '  source->AddLocalizedStrings(kLocalizedStrings);'
  const imports = '#include "ui/base/webui/web_ui_util.h"'
  const title = '  void SetDefaultColor() override;'
  const update = '  page_->SetTheme(std::move(theme));'
  const setDefault = `void CustomizeChromePageHandler::SetDefaultColor() {
  theme_service_->UseDeviceTheme(false);
  theme_service_->UseDefaultTheme();`
  const after = '#include "chrome/browser/themes/theme_service.h"'
  const defaultColor = '  SetDefaultColor();'
  const shape = '// A generic theme.\nstruct Theme {'
  const strings = labels.map(([id,en,zh]) =>
    `  source->AddString("windowPalette${id}",\n                    palette_zh ? "${zh}" : "${en}");`)
  stage(panel+'customize_chrome_ui.cc', 'a539fd19df83bf28de45a58c58aa6425a7ba6ea6c4f5881a5c5647dbd1b86093', [
    [imports, '#include "ui/base/resource/resource_bundle.h"\n'+imports],
    [data, data + `
  const bool palette_zh =
      ui::ResourceBundle::GetSharedInstance().GetLoadedLocale().starts_with(
          "zh");
  source->AddString("themesOnDevice",
                    palette_zh ? "已安装的主题" : "Installed themes");
  source->AddString("installedThemeError",
                    palette_zh ? "无法使用此主题，请重试。"
                               : "Could not load the theme. Try again.");
` + strings.join('\n')]
  ])
  stage(panel+'customize_chrome.mojom', '132b23e0ba439d20970799b3cfde8c049c973ecacbc53b4dbb6d612f67f5b2c1', [
    [shape, `// Exact opaque window colours for the current profile and theme.
struct WindowPalette {
  skia.mojom.SkColor frame;
  skia.mojom.SkColor toolbar;
  skia.mojom.SkColor accent;
  bool page_selection;
};

${shape}
  WindowPalette window_palette;
  array<WindowPalette> saved_palettes;
  bool has_window_palette;
  bool window_palette_editable;
  bool follow_browser_theme;
  string appearance_key;`],
    [defaultColor, defaultColor + `

  // A null palette restores just the selected theme's own colours.
  SetWindowPalette(string appearance_key, WindowPalette? palette)
      => (bool accepted);
  RemoveWindowPalette(string appearance_key, WindowPalette palette)
      => (bool accepted);
  SetFollowBrowserTheme(bool enabled) => (bool accepted);`]
  ])
  stage(panel+'customize_chrome_page_handler.h', '3c8c39cf552233308403653e9bf157ba834d9eba5226aaaa42e616fca3be0f8e', [
    [title, title + `
  void SetWindowPalette(const std::string& appearance_key,
                        side_panel::mojom::WindowPalettePtr palette,
                        SetWindowPaletteCallback callback) override;
  void RemoveWindowPalette(const std::string& appearance_key,
                           side_panel::mojom::WindowPalettePtr palette,
                           RemoveWindowPaletteCallback callback) override;
  void SetFollowBrowserTheme(bool enabled,
                             SetFollowBrowserThemeCallback callback) override;`]
  ])
  stage(panel+'customize_chrome_page_handler.cc', '16aa5e5e2cca6fbb1693aa76b2f866b29df33f8ee6ae2601bcb67ab4cd8e090a', [
    ['#include "ui/color/color_provider.h"',
     '#include "ui/color/color_id.h"\n#include "ui/color/color_provider.h"'],
    [after, include + '\n' + after],
    [setDefault, methods + '\n' + setDefault + '\n' + selectPreset],
    [update, paletteState + update]
  ])
}

/** Connect the Customize Chromium colour controls to local profile preferences. */
export function patchWindowPreferences(stage) {
  patchService(stage)
  patchPanel(stage)
  patchPresetChoices(stage)
  patchSettingsReset(stage)
}
