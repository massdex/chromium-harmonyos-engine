// Node 22+ on the pinned desktop port. Apply through harden.mjs.

function patchLaunch(stage) {
  stage('chrome/browser/ui/ohos/execute_command_singleton.h', 'f214eee7cb79a03fed462e2394c9c51ff6ed67da8452a22a5dfe022f9e25a18f', [
    [`  void CreateNewWindow(const std::string& url, const bool& is_webapp, BrowserWindowInterface* browser);`,
     `  void CreateNewWindow(const ohos::adapter::CommandParameter& param,
                       BrowserWindowInterface* browser);`]
  ])
  stage('chrome/browser/ui/views/frame/browser_native_widget_aura_ohos.cc', '34a586195b91f151d35a7ddbfd2c99be1d800467281fff734576d9b1f63eb229', [
    [`#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"`,
     `#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"`],
    [`    params.app_id = app_controller->app_id();`,
     `    // Only the HarmonyOS window key includes the profile. The web app ID
    // and the user-visible profile name remain unchanged.
    params.app_id = app_controller->app_id() + "_" +
                    browser->GetProfile()->GetPath().BaseName().value();`]
  ])

  stage('chrome/browser/ui/ohos/execute_command_singleton.cc', 'ac09ce872080f40a7454166d4a3ad00d8f6805221c40fa7d3c0e9289a30c553c', [
    [`#include "chrome/browser/profiles/profile.h"`,
     `#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/profiles/profile_attributes_storage.h"
#include "chrome/browser/profiles/profile_manager.h"
#include "chrome/common/chrome_switches.h"`],
    [`  DCHECK_NE(startup_profile_path_info.mode, StartupProfileMode::kError);`,
     `  // Never recreate a deleted profile or open the app under the last user.
  if (startup_profile_path_info.mode != StartupProfileMode::kBrowserWindow ||
      startup_profile_path_info.path.BaseName() !=
          command_line.GetSwitchValuePath(switches::kProfileDirectory) ||
      !g_browser_process->profile_manager()->GetProfileAttributesStorage()
           .GetProfileAttributesWithPath(startup_profile_path_info.path)) {
    return;
  }`],
    [`void ExecuteCommandSingleton::CreateNewWindow(const std::string& url,
                                              const bool& is_webapp,
                                              BrowserWindowInterface* browser) {`,
     `void ExecuteCommandSingleton::CreateNewWindow(
    const ohos::adapter::CommandParameter& param,
    BrowserWindowInterface* browser) {
  const std::string& url = param.url;`],
    [`  if (url.empty()) {`,
     `  if (param.is_webapp) {
    const base::FilePath profile(param.user_data);
    if (url.empty() || profile.empty() || profile != profile.BaseName() ||
        profile.IsAbsolute() || profile.ReferencesParent() ||
        profile.value() == base::FilePath::kCurrentDirectory) {
      return;
    }
    base::CommandLine command_line(base::CommandLine::NO_PROGRAM);
    command_line.AppendSwitchASCII(switches::kAppId, url);
    command_line.AppendSwitchPath(switches::kProfileDirectory, profile);
    base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
        FROM_HERE, base::BindOnce(&ProcessSingletonNotificationCallbackImpl,
                                  std::move(command_line), base::FilePath()));
  } else if (url.empty()) {`],
    [`  } else if (is_webapp) {
    std::vector<std::string> args = {"chrome", url};
    base::CommandLine command_line(args);
    base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
        FROM_HERE, base::BindOnce(&ProcessSingletonNotificationCallbackImpl,
                                  std::move(command_line), base::FilePath()));
`,
     ``],
    [`executor->CreateNewWindow(param.url, param.is_webapp, browser);`,
     `executor->CreateNewWindow(param, browser);`],
    ['WindowOpenDisposition::NEW_WINDOW', 'WindowOpenDisposition::kNewWindow'],
    ['WindowOpenDisposition::NEW_FOREGROUND_TAB', 'WindowOpenDisposition::kNewForegroundTab'],
    ['        case CommandType::kNewWindow:', `        case CommandType::kNewWindow:
          // A private dock request can only open a blank incognito window.
          // Never fall back to the regular command if policy disables it.
          if (param.user_data == "incognito") {
            if (!param.url.empty() || param.is_webapp) {
              break;
            }
            auto* commands = BrowserCommandController::From(browser);
            if (commands &&
                commands->IsCommandEnabled(IDC_NEW_INCOGNITO_WINDOW)) {
              commands->ExecuteCommandWithDisposition(
                  IDC_NEW_INCOGNITO_WINDOW, WindowOpenDisposition::kOffTheRecord,
                  std::nullopt, base::TimeTicks::Now());
              result->ret_code = 0;
            }
            break;
          }`]
  ])
}

// WindowKit owns the glyphs, hit targets and maximize hover panel.
// Retain the port's native measurements even during a frame rebuild.
function patchFrame(stage) {
  stage('chrome/browser/ui/views/frame/browser_frame_view_ohos.cc', 'e961e21da7542875f0c8d98aa161131cbdeeaf887dad8940a690514e3363312d', [
    ['    const auto display = display::Screen::Get()->GetDisplayNearestWindow(window);',
     `    // The first layout may precede windowTitleButtonRectChange.
    if (caption_button_rect.IsEmpty() && GetBrowserView()->GetIsWebAppType()) {
      return kDefaultCaptionButtonWidth;
    }
    const auto display = display::Screen::Get()->GetDisplayNearestWindow(window);`]
  ])
  stage('chrome/browser/ui/views/web_apps/frame_toolbar/web_app_toolbar_button_container.cc', '90fa928315b1393a135ad50d2dccb4431d00b808273e42e62160e682bf302faf', [
    ['  if (base::FeatureList::IsEnabled(features::kWebAppInstallDialog) &&',
     '  if (!BUILDFLAG(IS_OHOS) &&\n      base::FeatureList::IsEnabled(features::kWebAppInstallDialog) &&']
  ])
}

const title = `// Keep a single label in Chromium's title slot. It already handles elision,
// accessibility, dragging, overlay mode and navigation-button exclusions.
class WebAppTitle : public views::Label {
  METADATA_HEADER(WebAppTitle, views::Label)

 public:
  explicit WebAppTitle(BrowserView& browser)
      : views::Label(browser.GetWindowTitle()), browser_(browser) {}

  gfx::Insets GetInsets() const override {
    gfx::Insets padding = views::Label::GetInsets();
    if (FitsIcon()) {
      const int space = IconSpace();
      padding += GetMirrored() ? gfx::Insets::TLBR(0, 0, 0, space)
                               : gfx::Insets::TLBR(0, space, 0, 0);
    }
    return padding;
  }

 protected:
  void OnPaint(gfx::Canvas* canvas) override {
    views::Label::OnPaint(canvas);
    if (!FitsIcon()) {
      return;
    }
    auto model = browser_->GetWindowAppIcon();
    if (model.IsEmpty()) {
      return;
    }
    const auto icon = model.Rasterize(GetColorProvider());
    if (!icon.isNull()) {
      gfx::Rect dest(0, (height() - kIconSize) / 2, kIconSize, kIconSize);
      canvas->DrawImageInt(icon, 0, 0, icon.width(), icon.height(),
                           GetMirroredXForRect(dest), dest.y(), kIconSize,
                           kIconSize, /*filter=*/true);
    }
  }

 private:
  static constexpr int kIconSize = gfx::kFaviconSize;

  int IconSpace() const {
    return kIconSize + views::LayoutProvider::Get()->GetDistanceMetric(
                           views::DISTANCE_RELATED_LABEL_HORIZONTAL);
  }

  bool FitsIcon() const {
    // Leave at least one icon's width for text after the icon and its gap.
    return width() >= IconSpace() + kIconSize && height() >= kIconSize;
  }

  const raw_ref<BrowserView> browser_;
};

BEGIN_METADATA(WebAppTitle)
END_METADATA

bool UseWebAppTitle(const BrowserView& view) {
  return view.GetIsWebAppType() && !view.GetSupportsTabStrip() &&
         !view.AppUsesUnframedMode() && view.ShouldShowWindowTitle() &&
         ohos::adapter::ContextAdapter::GetInstance().IsPcMode();
}

`

function patchTitle(stage) {
  stage('chrome/browser/ui/views/frame/browser_view.cc', '1aecc320353bdd224503ff29e7d731900c49db279844bc079ce331adadb619fa', [
    ['#include "ohos/adapter/window/app_window_adapter.h"', `#include "ohos/adapter/context/context_adapter.h"
#include "ohos/adapter/window/app_window_adapter.h"`],
    ['#include "ui/gfx/canvas.h"', `#include "ui/gfx/canvas.h"
#include "ui/gfx/favicon_size.h"
#include "ui/gfx/image/image_skia.h"
#include "ui/views/controls/label.h"
#include "ui/views/layout/layout_provider.h"`],
    ['// The visible height of the shadow above the tabs.',
     title + '// The visible height of the shadow above the tabs.'],
    ['        web_app_frame_toolbar_->GetMinimumSize().height();',
     `        web_app_frame_toolbar_->GetMinimumSize().height();
    if (UseWebAppTitle(*this)) {
      // WindowKit setWindowDecorHeight accepts 37..112 vp. The OHOS port
      // maps the frame's DIP to vp, then converts for the current display.
      constexpr int kMinDecorHeight = 37;
      info.toolbar_minimum_height =
          std::max(kMinDecorHeight, info.toolbar_minimum_height);
    }`],
    [`  if (GetIsNormalType() && !browser_widget_->IsFullscreen()) {
    const views::View* caption_row = horizontal_tab_strip_region_view_.get();
    if (ShouldDrawVerticalTabStrip()) {
      caption_row = toolbar_.get();
    }`,
     `  if (!browser_widget_->IsFullscreen()) {
    const views::View* caption_row = nullptr;
    if (GetIsNormalType()) {
      caption_row = horizontal_tab_strip_region_view_.get();
      if (ShouldDrawVerticalTabStrip()) {
        caption_row = toolbar_.get();
      }
    } else if (UseWebAppTitle(*this) && ShouldDrawWebAppFrameToolbar()) {
      caption_row = web_app_frame_toolbar_.get();
    }`],
    ['bool BrowserView::ShouldShowWindowIcon() const {',
     `bool BrowserView::ShouldShowWindowIcon() const {
  if (UseWebAppTitle(*this)) {
    return false;
  }`],
    [`      web_app_window_title_ =
          AddChildView(std::make_unique<views::Label>(GetWindowTitle()));`,
     `      web_app_window_title_ = UseWebAppTitle(*this)
          ? AddChildView(std::make_unique<WebAppTitle>(*this))
          : AddChildView(std::make_unique<views::Label>(GetWindowTitle()));`],
    ['    web_app_window_title_->SetText(GetWindowTitle());',
     `    web_app_window_title_->SetText(GetWindowTitle());
    web_app_window_title_->SchedulePaint();`]
  ])
}

/** Route dock launches and align the PWA title with native HarmonyOS controls. */
export function patchDesktopWindows(stage) {
  patchLaunch(stage)
  patchFrame(stage)
  patchTitle(stage)
}
