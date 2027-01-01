// Node 22+, pinned desktop port. Reuse the profile loader and launch callback for links.
const admission = `      // A card is independent of the last focused profile. Intercept this tag
      // even during teardown before falling through to a command-line launch.
      if (param.type == CommandType::kNewWindow &&
          param.user_data.starts_with("widget:")) {
        if (param.is_webapp && param.url.size() == 32 &&
            param.url.find_first_not_of("abcdefghijklmnop") == std::string::npos) {
          auto request = base::MakeRefCounted<DesktopLaunchRequest>(param.url);
          request->StartWidget(param.user_data.substr(sizeof("widget:") - 1));
          result->ret_code = 0;
        }
        break;
      }
`

const start = `  explicit DesktopLaunchRequest(webapps::AppId app_id)
      : widget_app_(std::move(app_id)) {}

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
export const widgetLaunch = {admission,start,methods}
