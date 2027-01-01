// Node 22+ on the build host, after the pinned OHOS shortcut and profile edits.
const ui = 'chrome/browser/ui/'
const manager = ui + 'web_applications/web_app_ui_manager_impl.'

const headers = `#include "base/json/json_writer.h"
#include "chrome/browser/lifetime/browser_shutdown.h"
#include "chrome/browser/profiles/profile_attributes_entry.h"
#include "chrome/browser/profiles/profile_attributes_storage.h"
#include "chrome/browser/profiles/profile_manager.h"
#include "chrome/browser/profiles/profile_manager_observer.h"
#include "chrome/browser/ui/ohos/execute_command_singleton.h"
#include "chrome/browser/web_applications/web_app_filter.h"
#include "chrome/browser/web_applications/web_app_install_manager.h"
#include "chrome/browser/web_applications/web_app_install_manager_observer.h"
#include "chrome/browser/web_applications/web_app_registrar_observer.h"
#include "chrome/common/pref_names.h"
#include "components/policy/core/common/policy_pref_names.h"
#include "components/prefs/pref_change_registrar.h"`

const snapshot = `namespace {

using LocalNames = std::map<webapps::AppId, std::u16string>;
using WidgetCommand = chrome::ExecuteCommandSingleton;

ProfileManager* WidgetProfileManager() {
  return g_browser_process && !g_browser_process->IsShuttingDown() &&
                 !browser_shutdown::HasShutdownStarted()
             ? g_browser_process->profile_manager()
             : nullptr;
}

base::ListValue WidgetApps(WebAppProvider& provider, const LocalNames& names) {
  base::ListValue apps;
  const auto& registrar = provider.registrar_unsafe();
  const auto window = WebAppFilter::OpensInDedicatedWindow();
  for (const auto& id : registrar.GetAppIds()) {
    if (!internals::CanEditShortcut(provider.profile(), id)) {
      continue;
    }
    const auto local = names.find(id);
    base::DictValue app;
    app.Set("id", id);
    app.Set("label", local == names.end() || local->second.empty()
                         ? registrar.GetAppShortName(id)
                         : base::UTF16ToUTF8(local->second));
    app.Set("windowed", registrar.AppMatches(id, window));
    apps.Append(std::move(app));
  }
  return apps;
}

// A missing source prunes invalid profiles without replacing anyone's apps.
// Check again after asynchronous alias reads, including the exact loaded object.
void PublishWidgetApps(WebAppProvider* source, const LocalNames& names) {
  auto* manager = WidgetProfileManager();
  if (!manager) {
    return;
  }
  base::ListValue profiles;
  base::ListValue apps;
  std::string directory;
  std::u16string label;
  for (auto* entry : manager->GetProfileAttributesStorage()
                         .GetAllProfilesAttributes()) {
    const auto& path = entry->GetPath();
    const auto key = path.BaseName().value();
    auto* loaded = manager->GetProfileByPath(path);
    // Unloading a saved profile does not remove its apps.
    if (loaded && loaded->ShutdownStarted()) {
      loaded = nullptr;
    }
    if (WidgetCommand::GetDesktopPinEntry(key, loaded) != entry) {
      continue;
    }
    profiles.Append(key);
    if (source && loaded == source->profile() && source->is_registry_ready()) {
      directory = key;
      label = entry->GetLocalProfileName();
      apps = WidgetApps(*source, names);
    }
  }
  base::DictValue data;
  data.Set("profiles", std::move(profiles));
  data.Set("profile", directory);
  data.Set("name", label);
  data.Set("apps", std::move(apps));
  const auto snapshot = base::WriteJson(data);
  CHECK(snapshot);
  ohos::adapter::WebAppAdapter::GetInstance().PublishWebApps(*snapshot);
}

// Storage notifications reach every running profile. Post just one UI task,
// independent of the lifetime of the profile being removed.
void ScheduleWidgetPrune() {
  static bool scheduled = false;
  if (!scheduled) {
    scheduled = base::SequencedTaskRunner::GetCurrentDefault()->PostTask(
        FROM_HERE, base::BindOnce([] {
          scheduled = false;
          PublishWidgetApps(nullptr, {});
        }));
  }
}

}  // namespace`

const lifetime = `class WidgetCatalogue final : public WebAppInstallManagerObserver,
                              public WebAppRegistrarObserver,
                              public ProfileManagerObserver,
                              public ProfileAttributesStorage::Observer {
 public:
  explicit WidgetCatalogue(WebAppProvider& provider) : provider_(provider) {
    provider.on_registry_ready().Post(
        FROM_HERE, base::BindOnce(&WidgetCatalogue::Start, tasks_.GetWeakPtr()));
  }

  void Invalidate(const webapps::AppId& id) {
    names_.erase(id);
    Schedule();
  }

 private:
  void Start() {
    auto* manager = WidgetProfileManager();
    if (!manager || !provider_->is_registry_ready()) {
      return;
    }
    manager_.Observe(manager);
    profiles_.Observe(&manager->GetProfileAttributesStorage());
    installs_.Observe(&provider_->install_manager());
    registry_.Observe(&provider_->registrar_unsafe());
    policy_.Init(provider_->profile()->GetPrefs());
    auto changed = base::BindRepeating(&WidgetCatalogue::Schedule,
                                       base::Unretained(this));
    policy_.Add(policy::policy_prefs::kIncognitoModeAvailability, changed);
    policy_.Add(prefs::kForceEphemeralProfiles, changed);
    policy_.Add(prefs::kProfileName, changed);
    Refresh();
  }

  // Notifications can precede a registry update. Read the committed state
  // on the next turn and cancel old label replies before they can publish.
  void Schedule() {
    if (scheduled_ || !manager_.IsObserving()) {
      return;
    }
    tasks_.InvalidateWeakPtrs();
    scheduled_ = base::SequencedTaskRunner::GetCurrentDefault()->PostTask(
        FROM_HERE, base::BindOnce(&WidgetCatalogue::Refresh, tasks_.GetWeakPtr()));
  }

  void Refresh() {
    scheduled_ = false;
    auto* profile = provider_->profile();
    if (!WidgetProfileManager() || !provider_->is_registry_ready() ||
        !WidgetCommand::GetDesktopPinEntry(profile->GetPath().BaseName().value(),
                                     profile)) {
      names_.clear();
      ScheduleWidgetPrune();
      return;
    }

    // Keep only names for this registry's eligible IDs. The existing preview
    // API posts replies to this sequence. Never retain or decode the artwork.
    std::erase_if(names_, [profile](const auto& item) {
      return !internals::CanEditShortcut(profile, item.first);
    });
    pending_ = 0;
    for (const auto& id : provider_->registrar_unsafe().GetAppIds()) {
      if (!names_.contains(id) && internals::CanEditShortcut(profile, id)) {
        ++pending_;
        internals::ReadLocalAppearance(
            profile, id, base::BindOnce(&WidgetCatalogue::OnAppearance,
                                        tasks_.GetWeakPtr(), id));
      }
    }
    if (!pending_) {
      PublishWidgetApps(&provider_.get(), names_);
    }
  }

  void OnAppearance(const webapps::AppId& id, std::string appearance) {
    names_[id] = WebAppBrowserController::ParseLocalAppearance(appearance);
    if (--pending_ == 0) {
      PublishWidgetApps(&provider_.get(), names_);
    }
  }`

const changes = `  void OnWebAppInstalled(const webapps::AppId& id) override { Invalidate(id); }
  void OnWebAppInstalledWithOsHooks(const webapps::AppId& id) override {
    Invalidate(id);
  }
  void OnWebAppUninstalled(const webapps::AppId& id,
                           webapps::WebappUninstallSource) override {
    Invalidate(id);
  }
  void OnWebAppManifestUpdated(const webapps::AppId& id) override {
    Invalidate(id);
  }
  void OnWebAppSourceRemoved(const webapps::AppId& id) override {
    Invalidate(id);
  }
  void OnWebAppMigrated(const webapps::AppId& from,
                        const webapps::AppId& to) override {
    names_.erase(from);
    Invalidate(to);
  }
  void OnWebAppUserDisplayModeChanged(const webapps::AppId&,
                                      mojom::UserDisplayMode) override {
    Schedule();
  }
  void OnWebAppsWillBeUpdatedFromSync(base::span<const WebApp* const>) override {
    Schedule();
  }
  void OnWebAppSettingsPolicyChanged() override { Schedule(); }
  void OnAppRegistrarDestroyed() override { registry_.Reset(); }
  void OnWebAppInstallManagerDestroyed() override { installs_.Reset(); }

  void OnProfileAdded(const base::FilePath& path) override {
    if (path == provider_->profile()->GetPath()) {
      Schedule();
    }
  }
  void OnProfileAdded(Profile* profile) override {
    if (profile == provider_->profile()) {
      Schedule();
    }
  }
  void OnProfileNameChanged(const base::FilePath& path,
                            const std::u16string&) override {
    if (path == provider_->profile()->GetPath()) {
      Schedule();
    }
  }
  void OnProfileSigninRequiredChanged(const base::FilePath& path) override {
    EligibilityChanged(path);
  }
  void OnProfileIsOmittedChanged(const base::FilePath& path) override {
    EligibilityChanged(path);
  }
  void EligibilityChanged(const base::FilePath& path) {
    if (path == provider_->profile()->GetPath()) {
      Schedule();
    } else {
      ScheduleWidgetPrune();
    }
  }
  void OnProfileMarkedForPermanentDeletion(Profile*) override {
    ScheduleWidgetPrune();
  }
  void OnProfileWasRemoved(const base::FilePath&, const std::u16string&) override {
    ScheduleWidgetPrune();
  }
  void OnProfileManagerDestroying() override {
    tasks_.InvalidateWeakPtrs();
    profiles_.Reset();
    manager_.Reset();
  }

  const raw_ref<WebAppProvider> provider_;
  LocalNames names_;
  bool scheduled_ = false;
  size_t pending_ = 0;
  base::ScopedObservation<ProfileManager, ProfileManagerObserver> manager_{this};
  base::ScopedObservation<ProfileAttributesStorage,
                          ProfileAttributesStorage::Observer> profiles_{this};
  base::ScopedObservation<WebAppInstallManager, WebAppInstallManagerObserver>
      installs_{this};
  base::ScopedObservation<WebAppRegistrar, WebAppRegistrarObserver> registry_{this};
  PrefChangeRegistrar policy_;
  base::WeakPtrFactory<WidgetCatalogue> tasks_{this};
};

void WebAppUiManagerImpl::WidgetAppearanceChanged(const webapps::AppId& id) {
  if (widget_catalogue_) {
    widget_catalogue_->Invalidate(id);
  }
}`

/** Publish each ready profile's installed web apps and prune obsolete profiles. */
export function patchWidgetCatalogue(stage) {
  const ctor = 'WebAppUiManagerImpl::WebAppUiManagerImpl(Profile* profile)'
  const weak = '  base::WeakPtrFactory<WebAppUiManagerImpl> weak_ptr_factory_{this};'
  const include = '#include "base/barrier_callback.h"'
  const start = '  started_ = true;'
  const stop = 'void WebAppUiManagerImpl::Shutdown() {'
  stage(manager + 'h', '049e6dad93e4af7d39ab247371843535be6e3523986ae4da5741218d30bc2b7f', [
    ['class WithAppResources;', 'class WithAppResources;\nclass WidgetCatalogue;'],
    ['  void Shutdown() override;', `  void Shutdown() override;
  void WidgetAppearanceChanged(const webapps::AppId& id);`],
    [weak, '  std::unique_ptr<WidgetCatalogue> widget_catalogue_;\n' + weak]
  ])
  stage(manager + 'cc', '8cfc703a48e55d34de8c18712ef6e9409a92a32e9eb16455e438b55d025a52ae', [
    [include, include + '\n#include "base/memory/raw_ref.h"\n' + headers],
    [ctor, [snapshot, lifetime + '\n\n' + changes, ctor].join('\n\n')],
    [start, start + `
  if (profile_->IsRegularProfile() && !profile_->IsOffTheRecord()) {
    if (auto* provider = WebAppProvider::GetForWebApps(profile_)) {
      widget_catalogue_ = std::make_unique<WidgetCatalogue>(*provider);
    }
  }`],
    [stop, stop + '\n  widget_catalogue_.reset();']
  ])
  const saved = '  // Refresh only windows in this profile. Never fabricate a manifest change.'
  const controller = '#include "chrome/browser/ui/web_applications/web_app_browser_controller.h"'
  stage(ui + 'webui/app_home/app_home_page_handler.cc', '82c045f7029141012528daac4645e17ec174abf93a66263ceaf1047e1692ece8', [
    [controller, controller + '\n#include "chrome/browser/ui/web_applications/web_app_ui_manager_impl.h"'],
    [saved, `  if (auto* ui = web_app_provider_->ui_manager().AsImpl()) {
    ui->WidgetAppearanceChanged(app_id);
  }
` + saved]
  ])
}
