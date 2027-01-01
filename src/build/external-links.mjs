// Node 22+ on the pinned OHOS port. Stage after desktop windows and profile pins.
import {widgetLaunch} from '../widgets/launch.mjs'

const command = 'chrome/browser/ui/ohos/execute_command_singleton.cc'
const digest = 'ac09ce872080f40a7454166d4a3ad00d8f6805221c40fa7d3c0e9289a30c553c'

const includes = `#include "base/functional/callback_helpers.h"
#include "base/memory/ref_counted.h"
#include "base/strings/utf_string_conversions.h"
#include "chrome/browser/lifetime/termination_notification.h"
#include "chrome/browser/ui/web_applications/app_browser_controller.h"
#include "chrome/browser/profiles/keep_alive/profile_keep_alive_types.h"
#include "chrome/browser/profiles/keep_alive/scoped_profile_keep_alive.h"
#include "chrome/browser/web_applications/os_integration/web_app_shortcut_ohos.h"
#include "chrome/browser/web_applications/web_app_command_scheduler.h"
#include "chrome/browser/web_applications/web_app_filter.h"
#include "chrome/browser/web_applications/web_app_provider.h"
#include "chrome/browser/web_applications/web_app_registrar.h"
#include "components/constrained_window/constrained_window_views.h"
#include "components/keep_alive_registry/keep_alive_registry.h"
#include "components/keep_alive_registry/keep_alive_types.h"
#include "components/keep_alive_registry/scoped_keep_alive.h"
#include "components/services/app_service/public/cpp/app_launch_params.h"
#include "ohos/adapter/web_app/web_app_adapter.h"
#include "ui/aura/window.h"
#include "ui/aura/window_tree_host.h"
#include "ui/base/interaction/element_identifier.h"
#include "ui/base/models/dialog_model.h"
#include "ui/base/models/simple_combobox_model.h"
#include "ui/base/mojom/window_open_disposition.mojom-shared.h"
#include "ui/views/widget/widget.h"
#include "url/origin.h"`

const chooser = `DEFINE_LOCAL_ELEMENT_IDENTIFIER_VALUE(kExternalDestination);
constexpr char16_t kChooseProfile[] = u"Choose a profile";
constexpr char16_t kOpenWith[] = u"Open with";
constexpr char16_t kOpenLink[] = u"Open external link";
constexpr char16_t kUnavailable[] = u"Link destination unavailable";
constexpr char16_t kBrowserTab[] = u"Browser tab";
constexpr char16_t kAppPrefix[] = u"Web app: ";
constexpr char kNoManager[] = "External link profile manager unavailable";
constexpr char kNoHost[] = "No browser window for external link dialog";
constexpr char kPostFailed[] = "Could not queue external link choice";

// Both desktop links and tiles use a verified profile and its ready app registry.
// Only link choices need a dialog parent. A tile cannot fall back to a URL.
class DesktopLaunchRequest : public base::RefCounted<DesktopLaunchRequest> {
 public:
  DesktopLaunchRequest(base::WeakPtr<BrowserWindowInterface> source, GURL url)
      : source_(std::move(source)), url_(std::move(url)) {}

${widgetLaunch.start}
  void Start() {
    auto* manager = Manager();
    if (!manager) {
      LOG(ERROR) << kNoManager;
      return;
    }
    std::vector<base::FilePath> paths;
    Items labels;
    for (auto* entry : manager->GetProfileAttributesStorage()
                           .GetAllProfilesAttributesSortedForDisplay()) {
      const auto path = entry->GetPath();
      if (Eligible(manager, path)) {
        paths.push_back(path);
        labels.emplace_back(entry->GetName() + u" (" +
                            path.BaseName().LossyDisplayName() + u")");
      }
    }
    if (paths.empty()) {
      Unavailable();
    } else if (paths.size() == 1) {
      Load(paths, 0);
    } else {
      Choose(kChooseProfile, std::move(labels),
             base::BindOnce(&DesktopLaunchRequest::Load, this,
                            std::move(paths)));
    }
  }

 private:
  friend class base::RefCounted<DesktopLaunchRequest>;
  using Items = std::vector<ui::SimpleComboboxModel::Item>;
  using Choice = base::OnceCallback<void(size_t)>;
  using Pending = scoped_refptr<base::RefCountedData<Choice>>;
  ~DesktopLaunchRequest() = default;

  static ProfileManager* Manager() {
    if (!g_browser_process || g_browser_process->IsShuttingDown() ||
        browser_shutdown::HasShutdownStarted()) {
      return nullptr;
    }
    return g_browser_process->profile_manager();
  }

  static gfx::NativeWindow DialogWindow(BrowserWindowInterface* browser) {
    if (!browser || browser->IsDeleteScheduled() ||
        (browser->GetType() != BrowserWindowInterface::TYPE_NORMAL &&
         browser->GetType() != BrowserWindowInterface::TYPE_APP) ||
        !browser->GetProfile()->IsRegularProfile()) {
      return nullptr;
    }
    auto* window = browser->GetWindow();
    auto* native = window ? window->GetNativeWindow() : nullptr;
    auto* widget =
        native ? views::Widget::GetWidgetForNativeWindow(native) : nullptr;
    return widget && !widget->IsClosed() ? native : nullptr;
  }

  gfx::NativeWindow DialogParent() const {
    if (!Manager()) {
      return nullptr;
    }
    auto* parent = DialogWindow(source_.get());
    if (parent) {
      return parent;
    }
    if (auto* browsers = GlobalBrowserCollection::GetInstance()) {
      browsers->ForEach(
          [&parent](BrowserWindowInterface* browser) {
            parent = DialogWindow(browser);
            return !parent;
          },
          BrowserCollection::Order::kActivation);
    }
    return parent;
  }

  void Show(ui::DialogModel::Builder& builder) {
    builder.AddParagraph(ui::DialogModelLabel(
        base::UTF8ToUTF16(url::Origin::Create(url_).Serialize())));
    // The builder requires Build() even if shutdown left no parent.
    auto model = builder.Build();
    auto* parent = DialogParent();
    if (!parent) {
      LOG(ERROR) << kNoHost;
      if (Manager()) {
        ohos::adapter::WebAppAdapter::GetInstance().LinkUnavailable();
      }
      return;
    }
    constrained_window::ShowBrowserModal(std::move(model), parent);
  }

${widgetLaunch.startup}
  void Unavailable() {
    if (!widget_app_.empty()) {
      if (Manager()) {
        ohos::adapter::WebAppAdapter::GetInstance().WidgetUnavailable();
        FinishStartup(nullptr);
      }
      return;
    }
    ui::DialogModel::Builder builder;
    builder.SetTitle(kUnavailable).AddOkButton(base::DoNothing());
    Show(builder);
  }

  // Leave the closing modal's stack before continuing on the UI thread.
  static void PostChoice(base::OnceClosure task) {
    if (!content::GetUIThreadTaskRunner({})->PostTask(
            FROM_HERE, std::move(task))) {
      LOG(ERROR) << kPostFailed;
      if (Manager()) {
        ohos::adapter::WebAppAdapter::GetInstance().LinkUnavailable();
      }
    }
  }

  void OnDialogDestroyed(Pending pending, std::u16string label, Items items) {
    // Only destruction without a user action leaves a pending choice. Keep
    // the original labels paired with the same profile paths or app IDs.
    if (pending->data) {
      PostChoice(base::BindOnce(&DesktopLaunchRequest::Choose, this,
                                std::move(label), std::move(items),
                                std::move(pending->data)));
    }
  }

  void Choose(std::u16string label, Items items, Choice choice) {
    auto pending = base::MakeRefCounted<base::RefCountedData<Choice>>(
        std::move(choice));
    auto cancel = [](Pending state) { state->data.Reset(); };
    ui::DialogModel::Builder builder;
    builder.SetTitle(kOpenLink)
        .AddCombobox(kExternalDestination, label,
                     std::make_unique<ui::SimpleComboboxModel>(items))
        .AddCancelButton(base::BindOnce(cancel, pending))
        .SetCloseActionCallback(base::BindOnce(cancel, pending))
        .AddOkButton(base::BindOnce(
            [](ui::DialogModel* model, Pending state) {
              const auto index =
                  model->GetComboboxByUniqueId(kExternalDestination)
                      ->selected_index();
              PostChoice(base::BindOnce(std::move(state->data), index));
            },
            base::Unretained(builder.model()), pending))
        .SetDialogDestroyingCallback(base::BindOnce(
            &DesktopLaunchRequest::OnDialogDestroyed, this, pending,
            std::move(label), std::move(items)))
        .OverrideDefaultButton(ui::mojom::DialogButton::kNone);
    Show(builder);
  }
`

const profiles = `
  static bool Eligible(ProfileManager* manager, const base::FilePath& path) {
    if (!manager || path.DirName() != manager->user_data_dir()) {
      return false;
    }
    const auto* entry = ExecuteCommandSingleton::GetDesktopPinEntry(
        path.BaseName().value(), manager->GetProfileByPath(path));
    return entry && entry->GetPath() == path;
  }

  void Load(const std::vector<base::FilePath>& paths, size_t index) {
    auto* manager = Manager();
    if (index >= paths.size() || !Eligible(manager, paths[index])) {
      Unavailable();
      return;
    }
    path_ = paths[index];
    manager->LoadProfileByPath(
        path_, /*incognito=*/false,
        base::BindOnce(&DesktopLaunchRequest::Loaded, this));
  }

  bool Current(Profile* profile) const {
    auto* manager = Manager();
    return profile && Eligible(manager, path_) &&
           manager->GetProfileByPath(path_) == profile;
  }

  void Loaded(Profile* profile) {
    if (!Current(profile)) {
      Unavailable();
      return;
    }
    profile_ = profile->GetWeakPtr();
    keep_alive_ = ScopedProfileKeepAlive::TryAcquire(
        profile, ProfileKeepAliveOrigin::kGettingWebAppInfo);
    if (!keep_alive_) {
      Unavailable();
      return;
    }
    // Cancellation may leave a newly loaded profile without a first window.
    Manager()->ClearFirstBrowserWindowKeepAlive(profile);
    auto* provider = web_app::WebAppProvider::GetForWebApps(profile);
    if (!provider) {
      if (!widget_app_.empty()) {
        Unavailable();
        return;
      }
      OpenTab();
      return;
    }
    provider->on_registry_ready().Post(
        FROM_HERE, base::BindOnce(&DesktopLaunchRequest::Destinations, this));
  }
`

const destinations = `
  web_app::WebAppProvider* Provider() const {
    if (!Current(profile_.get())) {
      return nullptr;
    }
    auto* provider = web_app::WebAppProvider::GetForWebApps(profile_.get());
    return provider && provider->is_registry_ready() ? provider : nullptr;
  }

  // The registrar filters uninstalled, browser-mode and out-of-scope apps.
  // Prevent-close apps can focus an existing client without visiting the URL.
  auto Apps(web_app::WebAppProvider& provider) const {
    auto& registrar = provider.registrar_unsafe();
    auto apps = registrar.GetAllAppsControllingUrl(url_);
    const auto filter = web_app::WebAppFilter::OpensInDedicatedWindow() &
                        !web_app::WebAppFilter::IsIsolatedApp() &
                        !web_app::WebAppFilter::IsIsolatedSubApp();
    base::EraseIf(apps, [&](const auto& item) {
      return !registrar.AppMatches(item.first, filter) ||
             registrar.IsPreventCloseEnabled(item.first);
    });
    return apps;
  }

${widgetLaunch.methods}
  void Destinations() {
    auto* provider = Provider();
    if (!provider) {
      Unavailable();
      return;
    }
    if (!widget_app_.empty()) {
      OpenWidget(*provider);
      return;
    }
    auto apps = Apps(*provider);
    if (apps.empty()) {
      OpenTab();
      return;
    }
    Items labels;
    labels.emplace_back(kBrowserTab);
    std::vector<webapps::AppId> ids;
    for (const auto& [id, name] : apps) {
      labels.emplace_back(kAppPrefix + base::UTF8ToUTF16(name));
      ids.push_back(id);
    }
    Choose(kOpenWith + std::u16string(u" — ") +
               profile_->GetPath().BaseName().LossyDisplayName(),
           std::move(labels),
           base::BindOnce(&DesktopLaunchRequest::Open, this, std::move(ids)));
  }

  void OpenTab() {
    // AUTO_TOPLEVEL is an explicit external navigation. LINK would allow
    // navigation capturing to override the user's browser-tab choice.
    NavigateParams params(profile_.get(), url_,
                          ui::PAGE_TRANSITION_AUTO_TOPLEVEL);
    params.disposition = WindowOpenDisposition::kNewForegroundTab;
    params.window_action = NavigateParams::WindowAction::kShowWindow;
    Navigate(&params);
    if (!params.navigated_or_inserted_contents) {
      Unavailable();
    }
  }

  void Open(const std::vector<webapps::AppId>& ids, size_t index) {
    auto* provider = Provider();
    if (!provider || index > ids.size()) {
      Unavailable();
      return;
    }
    if (!index) {
      OpenTab();
      return;
    }
    const auto& id = ids[index - 1];
    if (!Apps(*provider).contains(id)) {
      Unavailable();
      return;
    }
    // A new app window avoids focus-existing handlers losing deep links.
    apps::AppLaunchParams params(
        id, apps::LaunchContainer::kLaunchContainerWindow,
        WindowOpenDisposition::kNewWindow, apps::LaunchSource::kFromOtherApp);
    params.override_url = url_;
    Launch(*provider, std::move(params));
  }

  void Launch(web_app::WebAppProvider& provider, apps::AppLaunchParams params) {
    provider.scheduler().LaunchAppWithCustomParams(
        std::move(params),
        base::BindOnce(&DesktopLaunchRequest::Launched, this));
  }

  void Launched(base::WeakPtr<BrowserWindowInterface> window,
                base::WeakPtr<content::WebContents> contents,
                apps::LaunchContainer) {
    if (!window || !contents) {
      Unavailable();
      return;
    }
    FinishStartup(window.get());
  }

  const base::WeakPtr<BrowserWindowInterface> source_;
  const GURL url_;
  const webapps::AppId widget_app_;
  base::FilePath path_;
  base::WeakPtr<Profile> profile_;
  std::unique_ptr<ScopedProfileKeepAlive> keep_alive_;
  std::unique_ptr<ScopedKeepAlive> startup_;
  base::CallbackListSubscription terminating_;
};

`

const admission = `          if (split != std::string::npos &&
              param.user_data.substr(split) == "/external") {
            auto* source =
                FindWindowForWidget(param.user_data.substr(0, split));
            const GURL link(param.url);
            if (source && !param.is_webapp && link.is_valid() &&
                link.SchemeIsHTTPOrHTTPS() && !link.has_username() &&
                !link.has_password()) {
              auto request = base::MakeRefCounted<DesktopLaunchRequest>(
                  source->GetWeakPtr(), link);
              if (content::GetUIThreadTaskRunner({})->PostTask(
                      FROM_HERE, base::BindOnce(&DesktopLaunchRequest::Start,
                                                std::move(request)))) {
                result->ret_code = 0;
              }
            }
            break;
          }
`

/** Route links and widget apps through one desktop profile loader without changing file or continuation routing. */
export function patchExternalLinks(stage) {
  const header = '#include "url/gurl.h"'
  const callback = 'void ProcessSingletonNotificationCallbackImpl('
  const active = '      auto* window = GlobalBrowserCollection::GetInstance()->GetLastActiveBrowser();'
  // The OS can request termination while the first app is waiting for
  // registry readiness. This command does not require an active browser.
  const exit = `          BrowserExitMonitorOhos::GetInstance().Reset();
          chrome::AttemptUserExit();
          result->ret_code = 0;
          break;`
  const quit = `      if (param.type == CommandType::kAppExit) {
${exit.replace(/^  /gm, '')}
      }
`
  const reject = '          if (split != std::string::npos && !file) {'
  // Match the adapter declaration even when added headers expose another CommandResult.
  const result = 'std::shared_ptr<ohos::adapter::CommandResult> result'
  stage(command, digest, [
    [header, includes + '\n' + header],
    [callback, chooser + profiles + destinations + callback],
    ['void ExecuteCommandSingleton::Register() {',
     widgetLaunch.initial + 'void ExecuteCommandSingleton::Register() {'],
    [`void ExecuteCommandSingleton::OnExecute(CommandParameter& param,
                                        std::shared_ptr<CommandResult> result`,
     `void ExecuteCommandSingleton::OnExecute(
    CommandParameter& param,
    ${result}`],
    [`const CommandParameter param,
                 std::shared_ptr<CommandResult> result`,
     `const CommandParameter param,
                 ${result}`],
    ['        case CommandType::kAppExit:\n' + exit + '\n', ''],
    [active, quit + widgetLaunch.admission + active],
    [reject, admission + reject]
  ])
}
