// Node 22+, in the pinned OHOS port via harden.mjs after patchDesktopWindows.
const browser = 'chrome/browser/'
const settings = browser + 'ui/webui/settings/settings_manage_profile_handler.'
const page = browser + 'resources/settings/people_page/manage_profile.'
const command = browser + 'ui/ohos/execute_command_singleton.'

// Site identity and profile selection never come from the settings renderer.
const requests = `void ManageProfileHandler::HandleDesktopPin(const base::ListValue& args) {
  if (args.empty() || !args[0].is_string()) {
    return;
  }
  AllowJavascript();
  auto* contents = web_ui()->GetWebContents();
  const auto name = profile_->GetPath().BaseName().value();
  auto* entry = chrome::ExecuteCommandSingleton::GetDesktopPinEntry(
      name, profile_);
  if (!entry || Profile::FromWebUI(web_ui()) != profile_ ||
      args.size() != 2 || !args[1].is_bool()) {
    ResolveJavascriptCallback(args[0], base::Value(false));
    return;
  }
  if (!args[1].GetBool()) {
    ResolveJavascriptCallback(args[0], base::Value(true));
    return;
  }
  if (!contents->GetPrimaryMainFrame()->HasTransientUserActivation()) {
    ResolveJavascriptCallback(args[0], base::Value(false));
    return;
  }
  using ohos::adapter::WebAppAdapter;
  WebAppAdapter::GetInstance().PinProfile(
      name, base::UTF16ToUTF8(entry->GetName()),
      WebAppAdapter::ReplyOnce<bool>(base::BindPostTaskToCurrentDefault(
          base::BindOnce(&ManageProfileHandler::OnDesktopPin,
                         weak_factory_.GetWeakPtr(), args[0].GetString()))));
}

void ManageProfileHandler::OnDesktopPin(const std::string& callback_id,
                                        bool added) {
  ResolveJavascriptCallback(base::Value(callback_id), base::Value(added));
}`

function settingsHandler(stage) {
  const register = 'void ManageProfileHandler::RegisterMessages() {'
  stage(settings+'h', 'c8cd4245c7ab941c1cdf0d0f55c7978488148a4598bae0f3b79800cb5873d0bd', [
    ['  // Non-owning pointer to the associated profile.', `  void HandleDesktopPin(const base::ListValue& args);
  void OnDesktopPin(const std::string& callback_id, bool added);

  // Non-owning pointer to the associated profile.`]
  ])
  stage(settings+'cc', '061c4d87e10acb7c395d20da95e30293e2efb83f8b3148fb75b719340896d47d', [
    ['#include "base/values.h"', `#include "base/task/bind_post_task.h"
#include "base/values.h"
#include "chrome/browser/ui/ohos/execute_command_singleton.h"
#include "content/public/browser/render_frame_host.h"
#include "content/public/browser/web_contents.h"
#include "ohos/adapter/web_app/web_app_adapter.h"`],
    [register, requests + '\n\n' + register + `
  web_ui()->RegisterMessageCallback(
      "desktopProfilePin", base::BindRepeating(
          &ManageProfileHandler::HandleDesktopPin, base::Unretained(this)));`],
    ['  observation_.Reset();', '  weak_factory_.InvalidateWeakPtrs();\n  observation_.Reset();']
  ])
}

function settingsPage(stage) {
  const input = "import 'chrome://resources/cr_elements/cr_input/cr_input.js';"
  const row = '  ${this.isProfileShortcutSettingVisible_ ? html`'
  stage(page+'ts', '38379505cac779fc61692bd55c59be038b11d814cadb3bbf3999a0c84971600e', [
    [input, `import 'chrome://resources/cr_elements/cr_button/cr_button.js';
import {sendWithPromise} from 'chrome://resources/js/cr.js';
` + input],
    ['      profileName_: {type: String},', `      profileName_: {type: String},
      canPin_: {type: Boolean},
      pinning_: {type: Boolean},
      pinStatus_: {type: String},`],
    ['  override connectedCallback() {', `  protected accessor canPin_: boolean = false;
  protected accessor pinning_: boolean = false;
  protected accessor pinStatus_: string = '';
  protected readonly pinLabel_ = 'Create desktop shortcut';
  private readonly added_ = 'Desktop shortcut created.';
  private readonly unchanged_ = 'No new shortcut was added.';

  protected async onPinProfileClick_() {
    if (!this.canPin_ || this.pinning_) {
      return;
    }
    this.pinning_ = true;
    this.pinStatus_ = '';
    try {
      const added = await sendWithPromise<boolean>('desktopProfilePin', true);
      this.pinStatus_ = added ? this.added_ : this.unchanged_;
    } catch {
      this.pinStatus_ = this.unchanged_;
    } finally {
      this.pinning_ = false;
    }
  }

  override connectedCallback() {`],
    ['    super.connectedCallback();', `    super.connectedCallback();
    void sendWithPromise<boolean>('desktopProfilePin', false).then(
        allowed => this.canPin_ = allowed, () => this.canPin_ = false);`]
  ])
  stage(page+'html.ts', 'a0ebce0fc627ebe91f8dd6bda3a72360b0c8e90c8be77a328237c691078cdcb5', [
    [row, `  <div class="cr-row" ?hidden="\${!this.canPin_}">
    <cr-button id="pinProfile" ?disabled="\${this.pinning_}"
        @click="\${this.onPinProfileClick_}">\${this.pinLabel_}</cr-button>
    <span class="secondary" role="status">\${this.pinStatus_}</span>
  </div>
` + row]
  ])
}

// Check the same live registration on display, click, load and window creation.
const entry = `ProfileAttributesEntry* ExecuteCommandSingleton::GetDesktopPinEntry(
    const std::string& name,
    Profile* loaded) {
  if (name != chrome::kInitialProfile) {
    const std::string prefix = chrome::kMultiProfileDirPrefix;
    unsigned int number = 0;
    if (!name.starts_with(prefix) ||
        !base::StringToUint(name.substr(prefix.size()), &number) || !number ||
        name != prefix + base::NumberToString(number)) {
      return nullptr;
    }
  }
  if (!g_browser_process || g_browser_process->IsShuttingDown()) {
    return nullptr;
  }
  auto* manager = g_browser_process->profile_manager();
  if (!manager) {
    return nullptr;
  }
  const auto path = manager->user_data_dir().AppendASCII(name);
  if (!manager->IsAllowedProfilePath(path) ||
      path == ProfileManager::GetGuestProfilePath() ||
      path == ProfileManager::GetSystemProfilePath()) {
    return nullptr;
  }
  auto* saved = manager->GetProfileAttributesStorage()
                    .GetProfileAttributesWithPath(path);
  if (!saved || saved->IsEphemeral() || saved->IsOmitted() ||
      saved->IsSigninRequired() || IsProfileDirectoryMarkedForDeletion(path)) {
    return nullptr;
  }
  if (loaded && (!loaded->IsRegularProfile() || loaded->IsOffTheRecord() ||
                 loaded->IsGuestSession() || loaded->ShutdownStarted() ||
                 loaded != manager->GetProfileByPath(path) ||
                 !IncognitoModePrefs::CanOpenBrowser(loaded))) {
    return nullptr;
  }
  return saved;
}`

const launch = `// The app-private marker was checked in ArkTS. Check the browser's own
// durable state again before using a loader that can create a directory.
bool ExecuteCommandSingleton::HasSavedProfile(const base::FilePath& path) {
  const auto prefs = path.Append(kPreferencesFilename);
  base::File::Info info;
  return !base::IsLink(path) && !base::IsLink(prefs) &&
         base::GetFileInfo(prefs, &info) && !info.is_directory;
}

bool ExecuteCommandSingleton::OpenPinnedProfile(const std::string& name,
                                                Profile* profile) {
  if (!profile || !g_browser_process || g_browser_process->IsShuttingDown() ||
      !GetDesktopPinEntry(name, profile)) {
    return false;
  }
  return OpenEmptyWindow(profile, /*should_trigger_session_restore=*/false) !=
         nullptr;
}

void ExecuteCommandSingleton::LoadPinnedProfile(const std::string& name) {
  auto* saved = GetDesktopPinEntry(name, nullptr);
  if (!saved) {
    return;
  }
  base::ThreadPool::PostTaskAndReplyWithResult(
      FROM_HERE, {base::MayBlock()},
      base::BindOnce(&HasSavedProfile, saved->GetPath()),
      base::BindOnce([](std::string name, bool present) {
        if (!present || !g_browser_process ||
            g_browser_process->IsShuttingDown()) {
          return;
        }
        auto* saved = GetDesktopPinEntry(name, nullptr);
        if (saved) {
          g_browser_process->profile_manager()->LoadProfileByPath(
              saved->GetPath(), /*incognito=*/false,
              base::BindOnce(base::IgnoreResult(&OpenPinnedProfile), name));
        }
      }, name));
}`

function windowCommand(stage) {
  const instance = '  static ExecuteCommandSingleton* GetInstance();'
  const hook = 'void ExecuteCommandSingleton::Register() {'
  const dock = '          // A private dock request can only open a blank incognito window.'
  stage(command+'h', 'f214eee7cb79a03fed462e2394c9c51ff6ed67da8452a22a5dfe022f9e25a18f', [
    ['class BrowserWindowInterface;', 'class BrowserWindowInterface;\nclass Profile;\nclass ProfileAttributesEntry;\nnamespace base { class FilePath; }'],
    [instance, instance + `

  // Pins and external URLs must resolve to a saved regular profile.
  static ProfileAttributesEntry* GetDesktopPinEntry(const std::string& name,
                                                    Profile* loaded);
  static bool HasSavedProfile(const base::FilePath& path);
  static bool OpenPinnedProfile(const std::string& name, Profile* profile);
  static void RejectWidgetStartup();
  static bool StartWidgetForProfile(const std::string& name,
                                    const std::string& app_id,
                                    Profile* profile);`],
    ['  ExecuteCommandSingleton();', '  static void LoadPinnedProfile(const std::string& name);\n\n  ExecuteCommandSingleton();']
  ])
  stage(command+'cc', 'ac09ce872080f40a7454166d4a3ad00d8f6805221c40fa7d3c0e9289a30c553c', [
    ['#include "base/command_line.h"', `#include "base/command_line.h"
#include "base/files/file.h"
#include "base/task/thread_pool.h"
#include "chrome/browser/prefs/incognito_mode_prefs.h"
#include "chrome/browser/profiles/nuke_profile_directory_utils.h"
#include "chrome/browser/profiles/profile_attributes_entry.h"
#include "chrome/browser/ui/browser_commands.h"
#include "chrome/common/chrome_constants.h"`],
    [hook, entry + '\n\n' + launch + '\n\n' + hook],
    [dock, `          if (param.user_data.starts_with("profile:")) {
            if (param.url.empty() && !param.is_webapp) {
              LoadPinnedProfile(param.user_data.substr(sizeof("profile:") - 1));
              result->ret_code = 0;
            }
            break;
          }
` + dock]
  ])
}

const initial = `  if (parsed_command_line.HasSwitch(kStartupWidget) &&
      !parsed_command_line.HasSwitch(kDesktopPin)) {
    return {nullptr, StartupProfileMode::kError};
  }
  if (parsed_command_line.HasSwitch(kDesktopPin)) {
    const auto name = parsed_command_line.GetSwitchValueASCII(kDesktopPin);
    auto* manager = g_browser_process->profile_manager();
    auto* entry =
        chrome::ExecuteCommandSingleton::GetDesktopPinEntry(name, nullptr);
    if (entry &&
        chrome::ExecuteCommandSingleton::HasSavedProfile(entry->GetPath())) {
      Profile* pinned = manager->GetProfile(entry->GetPath());
      if (pinned &&
          chrome::ExecuteCommandSingleton::GetDesktopPinEntry(name, pinned)) {
        return {pinned, StartupProfileMode::kBrowserWindow};
      }
    }
    // Skip both profile creation and the ordinary startup fallback.
    return {nullptr, StartupProfileMode::kError};
  }`

function coldStart(stage) {
  const profile = '#include "chrome/browser/profiles/profile_manager.h"'
  const start = `browser_creator_->Start(*base::CommandLine::ForCurrentProcess(),
                              base::FilePath(), profile_info,
                              last_opened_profiles)`
  stage(browser+'chrome_browser_main.cc', '5ec429636f765616069b5ea5b2fbbfcc03a2bd6ae32601f40305b106e6b17717', [
    ['namespace {', 'namespace {\nconstexpr char kDesktopPin[] = "ohos-profile-pin";\nconstexpr char kStartupWidget[] = "ohos-widget-app";'],
    [profile, profile + `
#include "chrome/browser/profiles/profile_attributes_entry.h"
#include "chrome/browser/ui/ohos/execute_command_singleton.h"`],
    ['  bool last_used_profile_set = false;', initial + '\n\n  bool last_used_profile_set = false;'],
    [`  if (profile_info.mode == StartupProfileMode::kError) {
    return content::RESULT_CODE_NORMAL_EXIT;`, `  if (profile_info.mode == StartupProfileMode::kError) {
    if (base::CommandLine::ForCurrentProcess()->HasSwitch(kStartupWidget)) {
      chrome::ExecuteCommandSingleton::RejectWidgetStartup();
    }
    return content::RESULT_CODE_NORMAL_EXIT;`],
    ['  std::vector<Profile*> last_opened_profiles;', `  auto* startup = base::CommandLine::ForCurrentProcess();
  const bool from_pin = startup->HasSwitch(kDesktopPin);
  const auto pin_name = startup->GetSwitchValueASCII(kDesktopPin);
  const bool from_widget = startup->HasSwitch(kStartupWidget);
  const auto widget_app = startup->GetSwitchValueASCII(kStartupWidget);
  if (from_widget) {
    startup->RemoveSwitch(kStartupWidget);
  }
  if (from_pin) {
    startup->RemoveSwitch(kDesktopPin);
  }
  std::vector<Profile*> last_opened_profiles;`],
    ['  if (!base::CommandLine::ForCurrentProcess()->HasSwitch(switches::kAppId)) {',
     '  if (!from_pin && !startup->HasSwitch(switches::kAppId)) {'],
    ['  if (' + start + ') {', `  const bool started = from_widget
      ? chrome::ExecuteCommandSingleton::StartWidgetForProfile(
            pin_name, widget_app, profile)
      : from_pin
          ? chrome::ExecuteCommandSingleton::OpenPinnedProfile(
                pin_name, profile)
          : ${start};
  if ((from_pin || from_widget) && !started) {
    return content::RESULT_CODE_NORMAL_EXIT;
  }
  if (started) {`]
  ])
}

/** Bind Manage profile and both launch routes to the same saved regular profile. */
export function patchProfilePin(stage) {
  settingsHandler(stage)
  settingsPage(stage)
  windowCommand(stage)
  coldStart(stage)
}
