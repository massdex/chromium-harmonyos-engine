// Node 22+ on the pinned desktop port. Apply through harden.mjs.

function patchDock(stage) {
  stage('chrome/browser/ui/ohos/execute_command_singleton.cc', 'ac09ce872080f40a7454166d4a3ad00d8f6805221c40fa7d3c0e9289a30c553c', [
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

// Keep WindowKit controls until the shell has hidden them for this widget.
// Chromium already owns sizing, hit testing, accessibility and all four actions.
const caption = `void BrowserFrameViewOhos::RequestAppControls() {
  if (!app_frame_ || controls_ != Controls::kSystem ||
      !GetBrowserView()->ShouldDrawWebAppFrameToolbar() ||
      GetClientFrameElementInfo().toolbar_minimum_height <= 0) {
    return;
  }
  auto* window = GetBrowserView()->GetNativeWindow();
  auto* host = window ? window->GetHost() : nullptr;
  if (!host || !host->GetAcceleratedWidget()) {
    return;
  }
  controls_ = Controls::kPending;
  using ohos::adapter::WebAppAdapter;
  WebAppAdapter::GetInstance().UseAppControls(
      host->GetAcceleratedWidget(),
      WebAppAdapter::ReplyOnce<bool>(base::BindPostTaskToCurrentDefault(
          base::BindOnce(&BrowserFrameViewOhos::OnAppControls,
                         weak_factory_.GetWeakPtr()))));
}

void BrowserFrameViewOhos::OnAppControls(bool hidden) {
  controls_ = hidden ? Controls::kChromium : Controls::kUnavailable;
  if (hidden) {
    InvalidateLayout();
    SchedulePaint();
  }
}

bool BrowserFrameViewOhos::ShouldShowCaptionButtons() const {
  return controls_ == Controls::kChromium &&
         GetBrowserView()->ShouldDrawWebAppFrameToolbar();
}

OpaqueBrowserFrameView::FrameButtonStyle
BrowserFrameViewOhos::GetFrameButtonStyle() const {
  // InitViews picks a concrete button class once, before the shell replies.
  return app_frame_ ? FrameButtonStyle::kMdButton
                    : OpaqueBrowserFrameView::GetFrameButtonStyle();
}

bool BrowserFrameViewOhos::IsFrameCondensed() const {
  // Keep the existing borderless content bounds when buttons become visible.
  return app_frame_ || OpaqueBrowserFrameView::IsFrameCondensed();
}

int BrowserFrameViewOhos::GetTopAreaHeight() const {
  const int height = OpaqueBrowserFrameView::GetTopAreaHeight();
  // The condensed layout adds the frame shadow back to the hit target.
  if (!ShouldShowCaptionButtons()) {
    return height;
  }
  return std::max(
      0, height - OpaqueBrowserFrameViewLayout::kFrameShadowThickness);
}

`

function patchFrame(stage) {
  const frame = 'chrome/browser/ui/views/frame/browser_frame_view_ohos.'
  stage(frame+'h', 'c9b1f5ccd2a4bac25cb3271aaaf1de3b93a43f04b15a1dc80f3655671fd6c0e0', [
    ['#include "chrome/browser/ui/views/frame/browser_widget.h"', `#include "base/memory/weak_ptr.h"
#include "chrome/browser/ui/views/frame/browser_widget.h"`],
    ['  bool CaptionButtonsOnLeadingEdge()', `  bool ShouldShowCaptionButtons() const override;
  FrameButtonStyle GetFrameButtonStyle() const override;
  bool IsFrameCondensed() const override;
  int GetTopAreaHeight() const override;
  bool CaptionButtonsOnLeadingEdge()`],
    ['  int CaptionButtonsRegionWidth() const;', `  enum class Controls { kSystem, kPending, kChromium, kUnavailable };
  void RequestAppControls();
  void OnAppControls(bool hidden);
  int CaptionButtonsRegionWidth() const;

  const bool app_frame_;
  Controls controls_ = Controls::kSystem;`],
    ['  SkColor status_bar_color_ = SK_ColorTRANSPARENT;', `  SkColor status_bar_color_ = SK_ColorTRANSPARENT;
  base::WeakPtrFactory<BrowserFrameViewOhos> weak_factory_{this};`]
  ])
  stage(frame+'cc', 'e961e21da7542875f0c8d98aa161131cbdeeaf887dad8940a690514e3363312d', [
    ['#include "base/i18n/rtl.h"', `#include <algorithm>

#include "base/functional/bind.h"
#include "base/i18n/rtl.h"
#include "base/task/bind_post_task.h"`],
    ['#include "ohos/adapter/window/app_window_adapter.h"', `#include "ohos/adapter/web_app/web_app_adapter.h"
#include "ohos/adapter/window/app_window_adapter.h"`],
    ['    : OpaqueBrowserFrameView(widget, browser_view, layout) {}',
     `    : OpaqueBrowserFrameView(widget, browser_view, layout),
      app_frame_(browser_view->GetIsWebAppType() &&
                 !browser_view->GetSupportsTabStrip() &&
                 !browser_view->AppUsesUnframedMode() &&
                 ohos::adapter::ContextAdapter::GetInstance().IsPcMode()) {
  if (app_frame_) {
    // Keep Harmony's order, with restore replacing maximize when required.
    layout->SetButtonOrdering({}, {views::FrameButton::kMaximize,
                                   views::FrameButton::kMinimize,
                                   views::FrameButton::kClose});
  }
}`],
    ['void BrowserFrameViewOhos::OnPaint(gfx::Canvas* canvas) {',
     caption + `void BrowserFrameViewOhos::OnPaint(gfx::Canvas* canvas) {
  RequestAppControls();`],
    ['  const int caption_width = CaptionButtonsRegionWidth();', `  if (controls_ == Controls::kChromium) {
    return OpaqueBrowserFrameView::GetCaptionButtonBounds();
  }
  const int caption_width = CaptionButtonsRegionWidth();`]
  ])
}

// Keep the glyph, its hit target and the other three controls independent.
// These inputs are the rounded and legacy vector sets of the OHOS build.
function patchSymbols(stage) {
  const icons = 'ui/views/window/vector_icons/'
  stage(icons+'chrome_minimize.icon', '91caff2e432ed951a55e4293dd6c32574921c537fbd3dc8366beab5354edb440', [
    ['MOVE_TO, 5, 20,', 'MOVE_TO, 5, 13,'],
    ['1, 4, 19,', '1, 4, 12,'],
    ['1, 5, 18,', '1, 5, 11,'],
    ['1, 19, 20,', '1, 19, 13,']
  ])
  stage(icons+'window_control_minimize_old.icon', 'ca147319d12dca6a1e41de72e9fc23602d05edb3fc7826a1864aff6cc6c3366d', [
    ['MOVE_TO, 1, 20,', 'MOVE_TO, 1, 10.5f,'],
    ['MOVE_TO, 1, 9,', 'MOVE_TO, 1, 5,']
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

/** Route dock launches and fit the app icon, title and controls in the compact toolbar. */
export function patchDesktopWindows(stage) {
  patchDock(stage)
  patchFrame(stage)
  patchSymbols(stage)
  patchTitle(stage)
}
