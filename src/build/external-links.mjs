// Node 22+ on the pinned OHOS port. Stage after desktop windows and profile pins.
const command = 'chrome/browser/ui/ohos/execute_command_singleton.cc'
const digest = 'ac09ce872080f40a7454166d4a3ad00d8f6805221c40fa7d3c0e9289a30c553c'

const includes = `#include "base/functional/callback_helpers.h"
#include "base/memory/ref_counted.h"
#include "base/strings/utf_string_conversions.h"
#include "chrome/browser/prefs/incognito_mode_prefs.h"
#include "chrome/browser/profiles/keep_alive/profile_keep_alive_types.h"
#include "chrome/browser/profiles/keep_alive/scoped_profile_keep_alive.h"
#include "chrome/browser/profiles/nuke_profile_directory_utils.h"
#include "chrome/browser/profiles/profile_attributes_entry.h"
#include "chrome/browser/web_applications/web_app_command_scheduler.h"
#include "chrome/browser/web_applications/web_app_filter.h"
#include "chrome/browser/web_applications/web_app_provider.h"
#include "chrome/browser/web_applications/web_app_registrar.h"
#include "components/services/app_service/public/cpp/app_launch_params.h"
#include "ui/base/interaction/element_identifier.h"
#include "ui/base/models/dialog_model.h"
#include "ui/base/models/simple_combobox_model.h"
#include "ui/base/mojom/window_open_disposition.mojom-shared.h"
#include "ui/views/bubble/bubble_dialog_model_host.h"
#include "ui/views/widget/widget.h"
#include "ui/views/window/dialog_delegate.h"
#include "url/origin.h"`

const chooser = `DEFINE_LOCAL_ELEMENT_IDENTIFIER_VALUE(kExternalDestination);
constexpr char16_t kChooseProfile[] = u"Choose a profile";
constexpr char16_t kOpenWith[] = u"Open with";
constexpr char16_t kOpenLink[] = u"Open external link";
constexpr char16_t kUnavailable[] = u"Link destination unavailable";
constexpr char16_t kBrowserTab[] = u"Browser tab";
constexpr char16_t kAppPrefix[] = u"Web app: ";

// Each command owns its URL and selection. Only the outstanding callback or
// dialog holds the request. Dismissing the dialog drops that continuation.
class ExternalLinkRequest : public base::RefCounted<ExternalLinkRequest> {
 public:
  ExternalLinkRequest(base::WeakPtr<BrowserWindowInterface> source, GURL url)
      : source_(std::move(source)), url_(std::move(url)) {}

  void Start() {
    auto* manager = Manager();
    if (!manager) {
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
             base::BindOnce(&ExternalLinkRequest::Load, this, std::move(paths)));
    }
  }

 private:
  friend class base::RefCounted<ExternalLinkRequest>;
  using Items = std::vector<ui::SimpleComboboxModel::Item>;
  using Choice = base::OnceCallback<void(size_t)>;
  ~ExternalLinkRequest() = default;

  ProfileManager* Manager() const {
    if (!source_ || source_->IsDeleteScheduled() || !g_browser_process ||
        g_browser_process->IsShuttingDown() ||
        browser_shutdown::HasShutdownStarted()) {
      return nullptr;
    }
    return g_browser_process->profile_manager();
  }

  void Show(ui::DialogModel::Builder& builder) {
    if (!Manager() || !source_->GetWindow()) {
      return;
    }
    auto* parent = source_->GetWindow()->GetNativeWindow();
    if (!parent) {
      return;
    }
    builder.AddParagraph(ui::DialogModelLabel(
        base::UTF8ToUTF16(url::Origin::Create(url_).Serialize())));
    auto host = views::BubbleDialogModelHost::CreateModal(
        builder.Build(), ui::mojom::ModalType::kWindow);
    views::DialogDelegate::CreateDialogWidget(std::move(host), nullptr, parent)
        ->Show();
  }

  void Unavailable() {
    ui::DialogModel::Builder builder;
    builder.SetTitle(kUnavailable).AddOkButton(base::DoNothing());
    Show(builder);
  }

  void Choose(std::u16string label, Items items, Choice choice) {
    ui::DialogModel::Builder builder;
    builder.SetTitle(kOpenLink)
        .AddCombobox(kExternalDestination, std::move(label),
                     std::make_unique<ui::SimpleComboboxModel>(std::move(items)))
        .AddCancelButton(base::DoNothing())
        .AddOkButton(base::BindOnce(
            [](ui::DialogModel* model, Choice selected) {
              const auto index =
                  model->GetComboboxByUniqueId(kExternalDestination)
                      ->selected_index();
              // Let the old modal close before presenting a second choice.
              content::GetUIThreadTaskRunner({})->PostTask(
                  FROM_HERE, base::BindOnce(std::move(selected), index));
            },
            base::Unretained(builder.model()), std::move(choice)))
        .OverrideDefaultButton(ui::mojom::DialogButton::kNone);
    Show(builder);
  }
`

const profiles = `
  static bool Eligible(ProfileManager* manager, const base::FilePath& path) {
    if (!manager || !manager->IsAllowedProfilePath(path) ||
        path == ProfileManager::GetGuestProfilePath() ||
        path == ProfileManager::GetSystemProfilePath() ||
        IsProfileDirectoryMarkedForDeletion(path)) {
      return false;
    }
    auto* entry = manager->GetProfileAttributesStorage()
                      .GetProfileAttributesWithPath(path);
    auto* loaded = manager->GetProfileByPath(path);
    return entry && !entry->IsOmitted() && !entry->IsSigninRequired() &&
           (!loaded || (loaded->IsRegularProfile() &&
                        !loaded->IsOffTheRecord() &&
                        IncognitoModePrefs::CanOpenBrowser(loaded)));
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
        base::BindOnce(&ExternalLinkRequest::Loaded, this));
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
      OpenTab();
      return;
    }
    provider->on_registry_ready().Post(
        FROM_HERE, base::BindOnce(&ExternalLinkRequest::Destinations, this));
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

  void Destinations() {
    auto* provider = Provider();
    if (!provider) {
      Unavailable();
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
           base::BindOnce(&ExternalLinkRequest::Open, this, std::move(ids)));
  }

  void OpenTab() {
    // AUTO_TOPLEVEL is an explicit external navigation. LINK would allow
    // navigation capturing to override the user's browser-tab choice.
    NavigateParams params(profile_.get(), url_, ui::PAGE_TRANSITION_AUTO_TOPLEVEL);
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
    provider->scheduler().LaunchAppWithCustomParams(
        std::move(params), base::BindOnce(&ExternalLinkRequest::Launched, this));
  }

  void Launched(base::WeakPtr<BrowserWindowInterface> window,
                base::WeakPtr<content::WebContents> contents,
                apps::LaunchContainer) {
    if (!window || !contents) {
      Unavailable();
    }
  }

  const base::WeakPtr<BrowserWindowInterface> source_;
  const GURL url_;
  base::FilePath path_;
  base::WeakPtr<Profile> profile_;
  std::unique_ptr<ScopedProfileKeepAlive> keep_alive_;
};

`

const admission = `          if (split != std::string::npos &&
              param.user_data.substr(split) == "/external") {
            auto* source = FindWindowForWidget(param.user_data.substr(0, split));
            const GURL link(param.url);
            if (source && !param.is_webapp && link.is_valid() &&
                link.SchemeIsHTTPOrHTTPS() && !link.has_username() &&
                !link.has_password()) {
              auto request = base::MakeRefCounted<ExternalLinkRequest>(
                  source->GetWeakPtr(), link);
              if (content::GetUIThreadTaskRunner({})->PostTask(
                      FROM_HERE, base::BindOnce(&ExternalLinkRequest::Start,
                                                std::move(request)))) {
                result->ret_code = 0;
              }
            }
            break;
          }
`

/** Extend the desktop URL command without changing file or continuation routing. */
export function patchExternalLinks(stage) {
  const header = '#include "url/gurl.h"'
  const callback = 'void ProcessSingletonNotificationCallbackImpl('
  const reject = '          if (split != std::string::npos && !file) {'
  stage(command, digest, [
    [header, includes + '\n' + header],
    [callback, chooser + profiles + destinations + callback],
    [reject, admission + reject]
  ])
}
