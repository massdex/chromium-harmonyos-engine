// Apply user choices to app windows without changing site or sync metadata.
const reload = `void WebAppBrowserController::ReloadLocalAppearance() {
  if (has_tab_strip()) {
    return;
  }
  internals::ReadLocalAppearance(
      browser()->GetProfile(), app_id(),
      base::BindOnce(&WebAppBrowserController::OnLocalAppearance,
                     weak_ptr_factory_.GetWeakPtr(), ++appearance_version_));
}

void WebAppBrowserController::OnLocalAppearance(unsigned version,
                                                   std::string result) {
  if (version != appearance_version_) {
    return;
  }
  local_name_.clear();
  local_icon_.reset();
  // Only the shell returns this bounded, normalized PNG. The Apps renderer
  // cannot supply either a URL or the bytes to this path.
  // Artwork.ets caps PNGs at StoreKit's 100 KB. Allow 4 base64 characters
  // per 3 bytes and up to 6 JSON bytes per escaped UTF-16 unit.
  constexpr size_t kMaxPngBytes = 100000;
  constexpr size_t kMaxReply =
      ((kMaxPngBytes + 2) / 3) * 4 + 6 * internals::kMaxShortcutNameUnits +
      sizeof(R"({"name":"","icon":"data:image/png;base64,"})");
  if (!result.empty() && result.size() <= kMaxReply) {
    auto data = base::JSONReader::ReadDict(result, base::JSON_PARSE_RFC);
    const auto* name = data ? data->FindString("name") : nullptr;
    const auto* icon = data ? data->FindString("icon") : nullptr;
    if (name) {
      local_name_ = base::UTF8ToUTF16(*name);
    }
    constexpr std::string_view prefix = "data:image/png;base64,";
    if (icon && icon->starts_with(prefix)) {
      auto png = base::Base64Decode(std::string_view(*icon).substr(prefix.size()));
      if (png && !png->empty()) {
        auto image = gfx::Image::CreateFrom1xPNGBytes(*png);
        if (!image.IsEmpty()) {
          local_icon_ = ui::ImageModel::FromImage(image);
        }
      }
    }
  }
  if (auto* window = BrowserWindow::FromBrowser(browser())) {
    window->UpdateTitleBar();
  }
}

`

/** Reuse the web app controller's title and icon path, including manifest refresh. */
export function patchAppAppearance(stage) {
  const controller = 'chrome/browser/ui/web_applications/web_app_browser_controller.'
  stage(controller+'h', 'e47779cd16284dec25f02bd15ba2031c0264614af1d46c4ce7d8ac822dda0430', [
    ['  ui::ImageModel GetWindowAppIcon() const override;',
     `  void ReloadLocalAppearance();
  ui::ImageModel GetWindowAppIcon() const override;`],
    ['  mutable std::optional<ui::ImageModel> app_icon_;',
     `  void OnLocalAppearance(unsigned version, std::string result);
  unsigned appearance_version_ = 0;
  std::u16string local_name_;
  std::optional<ui::ImageModel> local_icon_;
  mutable std::optional<ui::ImageModel> app_icon_;`]
  ])
  stage(controller+'cc', '67d694ed9ee10f7efcbeaf252e5f57eb9d3345b3ba356a142a0efb3079bab6da', [
    ['#include <algorithm>', `#include <algorithm>
#include <string_view>`],
    ['#include "base/callback_list.h"', `#include "base/base64.h"
#include "base/callback_list.h"`],
    ['#include "base/memory/raw_ptr.h"', `#include "base/json/json_reader.h"
#include "base/memory/raw_ptr.h"`],
    ['#include "chrome/browser/web_applications/proto/web_app.pb.h"',
     `#include "chrome/browser/web_applications/os_integration/web_app_shortcut_ohos.h"
#include "chrome/browser/web_applications/proto/web_app.pb.h"`],
    ['  PerformDigitalAssetLinkVerification(browser);',
     '  PerformDigitalAssetLinkVerification(browser);\n  ReloadLocalAppearance();'],
    ['    app_icon_.reset();\n    BrowserWindow::FromBrowser',
     '    app_icon_.reset();\n    ReloadLocalAppearance();\n    BrowserWindow::FromBrowser'],
    ['ui::ImageModel WebAppBrowserController::GetWindowAppIcon() const {',
     reload + `ui::ImageModel WebAppBrowserController::GetWindowAppIcon() const {
  if (local_icon_) {
    return *local_icon_;
  }`],
    [`  std::u16string app_name = base::UTF8ToUTF16(
      provider_->registrar_unsafe().GetAppShortName(app_id()));`,
     `  const std::u16string app_name =
      local_name_.empty() ? GetAppShortName() : local_name_;`]
  ])
}
