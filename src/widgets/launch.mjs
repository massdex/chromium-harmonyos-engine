// Node 22+, pinned desktop port. Reuse the profile loader and launch callback for links.
const admission = `      // A card is independent of the last focused profile. Intercept this tag
      // even during teardown before falling through to a command-line launch.
      if (param.type == CommandType::kNewWindow &&
          param.user_data.starts_with("widget:")) {
        if (param.is_webapp && DesktopLaunchRequest::IsWidgetId(param.url)) {
          auto request = base::MakeRefCounted<DesktopLaunchRequest>(param.url);
          request->StartWidget(param.user_data.substr(sizeof("widget:") - 1));
          result->ret_code = 0;
        }
        break;
      }
`

const start = `  explicit DesktopLaunchRequest(webapps::AppId app_id)
      : widget_app_(std::move(app_id)) {}

  static bool IsWidgetId(const std::string& id) {
    return id.size() == 32 &&
           id.find_first_not_of("abcdefghijklmnop") == std::string::npos;
  }

  // Profile selection already checked the saved entry and Preferences file.
  // Hold Chromium while its first browser waits for the installed app list.
  bool StartInitialWidget(Profile* profile) {
    auto* registry = KeepAliveRegistry::GetInstance();
    if (!Manager() || !registry || registry->IsShuttingDown()) {
      ExecuteCommandSingleton::RejectWidgetStartup();
      return false;
    }
    startup_ = std::make_unique<ScopedKeepAlive>(
        KeepAliveOrigin::WEB_APP_INTENT_PICKER, KeepAliveRestartOption::DISABLED);
    terminating_ = browser_shutdown::AddAppTerminatingCallback(base::BindOnce(
        &DesktopLaunchRequest::EndStartup, base::Unretained(this)));
    path_ = profile->GetPath();
    Loaded(profile);
    // A synchronous refusal has already released the empty startup host.
    return startup_ != nullptr;
  }

  void StartWidget(const std::string& directory) {
    auto* saved = Manager() ? ExecuteCommandSingleton::GetDesktopPinEntry(
                                  directory, nullptr)
                            : nullptr;
    if (!saved ||
        !base::ThreadPool::PostTaskAndReplyWithResult(
            FROM_HERE, {base::MayBlock(), base::TaskPriority::USER_VISIBLE},
            base::BindOnce(&ExecuteCommandSingleton::HasSavedProfile,
                           saved->GetPath()),
            base::BindOnce(&DesktopLaunchRequest::CheckedWidget, this,
                           saved->GetPath()))) {
      Unavailable();
    }
  }
`

const startup = `  void EndStartup() {
    keep_alive_.reset();
    startup_.reset();
  }

  void FinishStartup(BrowserWindowInterface* browser) {
    if (!startup_ || !Manager()) {
      return;
    }
    // The first surface can be reused by the port. Bind a key only after
    // confirming which native app window received that surface. A browser
    // tab remains an ordinary window and does not acquire an app key.
    int32_t widget = 0;
    if (browser && browser->GetProfile() == profile_.get() &&
        browser->GetType() == BrowserWindowInterface::TYPE_APP) {
      auto* app = web_app::AppBrowserController::From(browser);
      auto* native = DialogWindow(browser);
      if (app && app->app_id() == widget_app_ && native && native->GetHost()) {
        widget = native->GetHost()->GetAcceleratedWidget();
      }
    }
    auto* windows = GlobalBrowserCollection::GetInstance();
    ohos::adapter::WebAppAdapter::GetInstance().WidgetStartupFinished(
        widget, !browser && windows && windows->IsEmpty());
    EndStartup();
  }
`

const initial = `void ExecuteCommandSingleton::RejectWidgetStartup() {
  // No browser has been launched. Retire only the shell's waiting stage.
  auto& adapter = ohos::adapter::WebAppAdapter::GetInstance();
  adapter.WidgetUnavailable();
  adapter.WidgetStartupFinished(0, true);
}

bool ExecuteCommandSingleton::StartWidgetForProfile(
    const std::string& name,
    const std::string& app_id,
    Profile* profile) {
  if (!profile || !GetDesktopPinEntry(name, profile) ||
      !DesktopLaunchRequest::IsWidgetId(app_id)) {
    RejectWidgetStartup();
    return false;
  }
  auto request = base::MakeRefCounted<DesktopLaunchRequest>(app_id);
  return request->StartInitialWidget(profile);
}

`

const methods = `  void CheckedWidget(const base::FilePath& path, bool present) {
    if (!present) {
      Unavailable();
      return;
    }
    // Load repeats eligibility after the asynchronous disk check.
    Load({path}, 0);
  }

  void OpenWidget(web_app::WebAppProvider& provider) {
    if (!web_app::internals::CanEditShortcut(profile_.get(), widget_app_)) {
      Unavailable();
      return;
    }
    const bool window = provider.registrar_unsafe().AppMatches(
        widget_app_, web_app::WebAppFilter::OpensInDedicatedWindow());
    apps::AppLaunchParams params(
        widget_app_, window ? apps::LaunchContainer::kLaunchContainerWindow
                            : apps::LaunchContainer::kLaunchContainerTab,
        window ? WindowOpenDisposition::kNewWindow
               : WindowOpenDisposition::kNewForegroundTab,
        apps::LaunchSource::kFromOtherApp);
    // Leave override_url unset. The live installed app owns its destination.
    Launch(provider, std::move(params));
  }
`

/** Add a verified profile-and-app target to the shared desktop launch request. */
export const widgetLaunch = {admission,start,methods,startup,initial}
