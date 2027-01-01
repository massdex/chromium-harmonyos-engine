// Node 22+ with a pristine OHOS-patched Chromium checkout as argv[2].
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import test from 'node:test'
import {patchExternalLinks} from '../../src/build/external-links.mjs'
import {patchDesktopWindows} from '../../src/build/window.mjs'
import {patchProfilePin} from '../../src/launcher/profile-pin.mjs'

const command = 'chrome/browser/ui/ohos/execute_command_singleton.cc'
const input = readFileSync(join(process.argv[2], command), 'utf8')
const hash = createHash('sha256').update(input).digest('hex')
let source = input
for (const patch of [patchDesktopWindows, patchProfilePin, patchExternalLinks]) {
  const before = source
  patch((file, digest, edits) => {
    if (patch === patchExternalLinks) assert.equal(file, command)
    if (file !== command) return
    assert.equal(hash, digest, file)
    for (const [from, to] of edits) {
      assert.equal(source.split(from).length, 2, file + ' ' + from)
      source = source.replace(from, () => to)
    }
  })
  assert(source !== before, patch.name)
}

test('OnExecute and its queued task both take the OHOS adapter result', () => {
  const result = 'std::shared_ptr<ohos::adapter::CommandResult> result)'
  const code = source.replace(/\s+/g, ' ').replaceAll('( ', '(')
  assert(code.includes('void ExecuteCommandSingleton::OnExecute(CommandParameter& param, ' + result))
  assert(code.includes('auto task = [](base::WeakPtr<ExecuteCommandSingleton> executor, ' +
    'const CommandParameter param, ' + result))
})

test('only the external tag admits a validated URL, independently of file and continuation', () => {
  const entry = source.slice(source.indexOf('case CommandType::kOpenURL:'),
    source.indexOf('case CommandType::kNewWindow:'))
  assert.match(entry, /"\/external"[\s\S]+FindWindowForWidget[\s\S]+link\.is_valid\(\)/)
  assert.match(entry, /link\.SchemeIsHTTPOrHTTPS\(\) && !link\.has_username\(\) &&\s*!link\.has_password\(\)/)
  assert(entry.replace(/\s+/g, ' ').includes(
    'if (content::GetUIThreadTaskRunner({})->PostTask( FROM_HERE, ' +
    'base::BindOnce(&DesktopLaunchRequest::Start, std::move(request)))) { ' +
    'result->ret_code = 0;'))
  assert.match(entry, /DesktopLaunchRequest::Start[\s\S]+break;[\s\S]+!file[\s\S]+FilePathToFileURL/)
  assert.match(entry, /GetOriginalProfile\(\)/)
})

const route = source.slice(source.indexOf('class DesktopLaunchRequest'),
  source.indexOf('void ProcessSingletonNotificationCallbackImpl('))

test('a queued request can load and navigate without its source window', () => {
  const start = route.slice(route.indexOf('void Start()'), route.indexOf(' private:'))
  const manager = route.slice(route.indexOf('static ProfileManager* Manager()'),
    route.indexOf('static gfx::NativeWindow DialogWindow'))
  const dispatch = route.slice(route.indexOf('static bool Eligible('),
    route.indexOf('const base::WeakPtr<BrowserWindowInterface> source_'))
  assert.match(manager, /IsShuttingDown\(\).*HasShutdownStarted\(\)/s)
  assert(manager.includes('return g_browser_process->profile_manager();'))
  assert(start.replace(/\s+/g, ' ').includes(
    'if (paths.size() == 1) { Load(paths, 0); } else { Choose(kChooseProfile'))
  assert.match(dispatch, /if \(apps\.empty\(\)\) \{\s*OpenTab\(\);\s*return;/)
  assert.doesNotMatch(start + manager + dispatch, /source_|DialogParent|DialogWindow|GetWindow\(|IsDeleteScheduled/)
})

test('a dialog accepts regular browser and PWA hosts, reporting lost hosts to the shell', () => {
  const host = route.slice(route.indexOf('static gfx::NativeWindow DialogWindow'),
    route.indexOf('void Unavailable()'))
  assert.match(host, /!browser \|\| browser->IsDeleteScheduled\(\)/)
  assert.match(host, /GetType\(\) != BrowserWindowInterface::TYPE_NORMAL/)
  assert.match(host, /!browser->GetProfile\(\)->IsRegularProfile\(\)/)
  assert.match(host, /GetNativeWindow\(\)[\s\S]+widget && !widget->IsClosed\(\)/)
  assert.match(host, /DialogWindow\(source_\.get\(\)\).*GlobalBrowserCollection::GetInstance/s)
  assert.match(host, /ForEach\(.*parent = DialogWindow\(browser\);\s*return !parent;.*Order::kActivation/s)
  assert(host.replace(/\s+/g, ' ').includes(
    'builder.Build(); auto* parent = DialogParent(); ' +
    'if (!parent) { LOG(ERROR) << kNoHost; if (Manager()) { ' +
    'ohos::adapter::WebAppAdapter::GetInstance().LinkUnavailable(); } return; }'))
  assert(host.includes('browser->GetType() != BrowserWindowInterface::TYPE_APP'))
  assert.doesNotMatch(host, /OpenTab|Navigate\(|Load\(|GetOriginalProfile|path_ =|profile_ =/)
})

test('both external choices use a browser modal tied to the host window', () => {
  assert(source.includes('#include "components/constrained_window/constrained_window_views.h"'))
  assert.equal(source.split('constrained_window::ShowBrowserModal(std::move(model), parent);').length, 2)
  assert.doesNotMatch(source, /BubbleDialogModelHost|CreateDialogWidget/)
  assert.equal(route.split('Show(builder);').length, 3)
  const build = readFileSync('src/build/harden.mjs', 'utf8')
  assert(build.includes('"//components/constrained_window"'))
})

test('only involuntary teardown can re-present the same unresolved choice', () => {
  const choice = route.slice(route.indexOf('static void PostChoice'),
    route.indexOf('static bool Eligible('))
  assert.match(choice, /if \(!content::GetUIThreadTaskRunner\(\{\}\)->PostTask[\s\S]+LOG\(ERROR\) << kPostFailed;/)
  assert(choice.replace(/\s+/g, ' ').includes(
    'if (pending->data) { PostChoice(base::BindOnce(&DesktopLaunchRequest::Choose, ' +
    'this, std::move(label), std::move(items), std::move(pending->data)))'))
  assert.match(choice, /auto cancel = .*state->data\.Reset\(\);/)
  assert.match(choice, /AddCancelButton\(base::BindOnce\(cancel, pending\)\)/)
  assert.match(choice, /SetCloseActionCallback\(base::BindOnce\(cancel, pending\)\)/)
  assert.match(choice, /AddOkButton[\s\S]+PostChoice\(base::BindOnce\(std::move\(state->data\), index\)\)/)
  assert.match(choice, /SetDialogDestroyingCallback[\s\S]+OnDialogDestroyed, this, pending/)
  assert.doesNotMatch(choice, /::Start|::Load|::Open|OpenTab\(|Navigate\(/)
})

test('regular profiles come only from live storage and are checked again before use', () => {
  assert(route.includes('path.DirName() != manager->user_data_dir()'))
  assert(route.includes('ExecuteCommandSingleton::GetDesktopPinEntry('))
  assert(route.includes('path.BaseName().value(), manager->GetProfileByPath(path)'))
  assert(route.includes('entry && entry->GetPath() == path'))
  assert.match(route, /paths\.size\(\) == 1[\s\S]+Choose\(kChooseProfile/)
  assert.match(route, /LoadProfileByPath\(\s*path_, \/\*incognito=\*\/false/)
  assert.match(route, /GetProfileByPath\(path_\) == profile/)
  assert.doesNotMatch(route, /CommandLine|GetLastActiveBrowser|GetOriginalProfile|param\.user_data/)
})

test('origin, cancellation and explicit tab choice survive app discovery and launch', () => {
  assert.match(route, /Origin::Create\(url_\)\.Serialize\(\)/)
  assert.match(route, /OverrideDefaultButton\(ui::mojom::DialogButton::kNone\)/)
  assert.match(route, /on_registry_ready\(\)\.Post[\s\S]+GetAllAppsControllingUrl\(url_\)/)
  assert.match(route, /apps\.empty\(\)[\s\S]+OpenTab\(\)[\s\S]+Choose\(kOpenWith/)
  assert.match(route, /profile_\.get\(\), url_,\s*ui::PAGE_TRANSITION_AUTO_TOPLEVEL/)
  assert.match(route, /Apps\(\*provider\)\.contains\(id\)[\s\S]+params\.override_url = url_;[\s\S]+LaunchAppWithCustomParams/)
})

test('a first app reuses the verified profile and registry before binding a real app window', () => {
  const begin = source.slice(source.indexOf('bool ExecuteCommandSingleton::StartWidgetForProfile('))
  assert.match(begin, /GetDesktopPinEntry\(name, profile\)[^]*IsWidgetId\(app_id\)[^]*StartInitialWidget\(profile\)/)
  assert.match(route, /bool StartInitialWidget\(Profile\* profile\)[^]*ScopedKeepAlive>[^]*AddAppTerminatingCallback[^]*path_ = profile->GetPath\(\);[^]*Loaded\(profile\);/)
  assert.match(route, /void EndStartup\(\)[^]*keep_alive_\.reset\(\);[^]*startup_\.reset\(\);/)
  assert.match(route, /if \(!Current\(profile\)\)[^]*TryAcquire[^]*on_registry_ready\(\)\.Post/)
  const finish = route.slice(route.indexOf('void FinishStartup('),
    route.indexOf('void Unavailable()')).replace(/\s+/g, ' ')
  assert(finish.includes('if (browser && browser->GetProfile() == profile_.get() && ' +
    'browser->GetType() == BrowserWindowInterface::TYPE_APP) {'))
  assert(finish.includes('if (app && app->app_id() == widget_app_ && native && native->GetHost()) { ' +
    'widget = native->GetHost()->GetAcceleratedWidget();'))
  assert.match(finish, /WidgetStartupFinished\( widget, !browser && windows && windows->IsEmpty\(\)\); EndStartup\(\);/)
  assert.match(route, /void Launched\([^]*if \(!window \|\| !contents\)[^]*Unavailable\(\);[^]*FinishStartup\(window.get\(\)\);/)
  assert.doesNotMatch(route, /GetLastUsedProfile|GetFallbackStartupProfile|OpenEmptyWindow/)
})

test('a system exit can cancel startup before any browser has become active', () => {
  const exit = source.indexOf('CommandType::kAppExit')
  assert(exit > 0 && exit < source.indexOf('auto* window = GlobalBrowserCollection::GetInstance()->GetLastActiveBrowser()'))
  assert.equal(source.split('chrome::AttemptUserExit();').length,2)
  assert.match(source.slice(exit), /BrowserExitMonitorOhos::GetInstance\(\)\.Reset\(\);\s*chrome::AttemptUserExit\(\);\s*result->ret_code = 0;\s*break;/)
})

test('a refusal before acquiring a keep-alive cannot strand an unused window', () => {
  const refuse = source.slice(source.indexOf('void ExecuteCommandSingleton::RejectWidgetStartup()'))
  assert.match(refuse,/WidgetUnavailable\(\);\s*[\w.]+WidgetStartupFinished\(0, true\);/)
  assert.match(source, /!registry \|\| registry->IsShuttingDown\(\)\) \{\s*ExecuteCommandSingleton::RejectWidgetStartup\(\);\s*return false;/)
  assert.match(source, /!DesktopLaunchRequest::IsWidgetId\(app_id\)\) \{\s*RejectWidgetStartup\(\);\s*return false;/)
})

test('only an exact app command can select a tile before other window routes', () => {
  const entry = source.slice(source.indexOf('// A card is independent'),
    source.indexOf('auto* window = GlobalBrowserCollection::GetInstance()->GetLastActiveBrowser()'))
  assert.match(entry, /kNewWindow &&\s*param.user_data.starts_with\("widget:"\)/)
  assert.match(entry, /param.is_webapp && DesktopLaunchRequest::IsWidgetId\(param.url\)/)
  assert.match(route, /bool IsWidgetId[^]*id.size\(\) == 32 &&\s*id.find_first_not_of\("abcdefghijklmnop"\) == std::string::npos;/)
  assert.match(entry, /StartWidget\(param.user_data.substr\(sizeof\("widget:"\) - 1\)\);[\s\S]*break;/)
  assert.doesNotMatch(entry, /CommandLine|Navigate|GetLastActive|GURL/)
})

test('missing tile, saved profile or provider cannot degrade to another profile, URL or link chooser', () => {
  const start = route.slice(route.indexOf('void StartWidget('),route.indexOf('void Start()'))
  assert.match(start, /GetDesktopPinEntry[\s\S]+PostTaskAndReplyWithResult[\s\S]+HasSavedProfile/)
  assert.match(route, /void CheckedWidget[\s\S]*!present[\s\S]*Unavailable\(\);\s*return;[\s\S]*Load\(\{path\}, 0\)/)
  assert.match(route, /if \(!provider\) \{\s*if \(!widget_app_.empty\(\)\) \{\s*Unavailable\(\);\s*return;/)
  assert.match(route, /Destinations\(\)[\s\S]+OpenWidget\(\*provider\);\s*return;\s*\}\s*auto apps = Apps/)
  const unavailable = route.slice(route.indexOf('void Unavailable()'),
    route.indexOf('static void PostChoice(')).replace(/\s+/g, ' ')
  assert(unavailable.includes('if (!widget_app_.empty()) { if (Manager()) { ' +
    'ohos::adapter::WebAppAdapter::GetInstance().WidgetUnavailable(); FinishStartup(nullptr); } return; }'))
  const open = route.slice(route.indexOf('void OpenWidget('),route.indexOf('void Destinations()'))
  assert.match(open, /CanEditShortcut\(profile_\.get\(\), widget_app_\)[\s\S]+Unavailable\(\);\s*return;/)
  assert.match(open, /AppMatches[\s\S]*OpensInDedicatedWindow[\s\S]+kLaunchContainerWindow[\s\S]+kLaunchContainerTab/)
  assert.match(open, /Launch\(provider, std::move\(params\)\)/)
  assert.doesNotMatch(open, /Choose\(|OpenTab\(|override_url\s*=|CommandLine|GetOriginalProfile/)
})
