// Node 24. Supply the pristine port-patched Chromium tree as argv[2].
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {test} from 'node:test'
import {patchDesktopWindows} from '../../src/build/window.mjs'
import {patchProfilePin} from '../../src/launcher/profile-pin.mjs'

const staged = new Map()
function stage(path, hash, edits) {
  const input = readFileSync(join(process.argv[2], path), 'utf8')
  assert.equal(createHash('sha256').update(input).digest('hex'), hash, path)
  let source = staged.get(path) ?? input
  for (const [anchor, replacement] of edits) {
    assert.equal(source.split(anchor).length, 2, path + ' ' + anchor)
    source = source.replace(anchor, () => replacement)
  }
  staged.set(path, source)
}
patchDesktopWindows(stage)
patchProfilePin(stage)
const browser = path => staged.get('chrome/browser/' + path)

await test('Only a trusted, activated settings page can publish its own profile', () => {
  const ts = browser('resources/settings/people_page/manage_profile.ts')
  assert.match(ts, /'Create desktop shortcut'/)
  assert.match(ts, /protected async onPinProfileClick_\(\)/)
  assert.match(ts, /!this\.canPin_ \|\| this\.pinning_/)
  assert.match(ts, /sendWithPromise<boolean>\('desktopProfilePin', true\)/)
  const html = browser('resources/settings/people_page/manage_profile.html.ts')
  assert(html.includes('@click="${this.onPinProfileClick_}"'))
  const handler = browser('ui/webui/settings/settings_manage_profile_handler.cc')
    .split('void ManageProfileHandler::HandleDesktopPin(')[1].split('\n}')[0]
  assert.match(handler, /Profile::FromWebUI\(web_ui\(\)\) != profile_/)
  assert.match(handler, /args\.size\(\) != 2 \|\| !args\[1\]\.is_bool\(\)/)
  assert.doesNotMatch(handler, /args\[1\]\.GetString/)
  assert.match(handler, /GetPath\(\)\.BaseName\(\)\.value\(\)/)
  assert.match(handler, /!contents->GetPrimaryMainFrame\(\)->HasTransientUserActivation\(\)[^]*return;[^]*PinProfile\(\s*name, base::UTF16ToUTF8\(entry->GetName\(\)\)/)
  assert.match(handler, /ReplyOnce<bool>[^]*weak_factory_\.GetWeakPtr/)
})

await test('Saved regular profiles only, even if the target changed during load', () => {
  const check = browser('ui/ohos/execute_command_singleton.cc').split('ExecuteCommandSingleton::GetDesktopPinEntry(')[1].split('\n}')[0]
  for (const reject of ['name != chrome::kInitialProfile', '!name.starts_with(prefix)',
                        'name != prefix + base::NumberToString(number)', '!saved',
                        'IsEphemeral()', 'IsOmitted()', 'IsSigninRequired()',
                        'IsProfileDirectoryMarkedForDeletion(path)', 'GetGuestProfilePath()',
                        'GetSystemProfilePath()', 'IsAllowedProfilePath(path)', '!loaded->IsRegularProfile()',
                        'IsOffTheRecord()', 'IsGuestSession()', 'ShutdownStarted()',
                        'loaded != manager->GetProfileByPath(path)', '!IncognitoModePrefs::CanOpenBrowser']) {
    assert(check.includes(reject), reject)
  }
  assert.doesNotMatch(check, /GetLastUsed|CreateProfile/)
})

await test('Warm and cold pins use the same normal window without restoring another profile', () => {
  const cc = browser('ui/ohos/execute_command_singleton.cc')
  const dispatch = cc.split('case CommandType::kNewWindow:')[1].split('case CommandType::')[0]
  assert.match(dispatch, /starts_with\("profile:"\)[^]*param\.url\.empty\(\) && !param\.is_webapp[^]*LoadPinnedProfile[^]*break;[^]*"incognito"[^]*CreateNewWindow/)
  assert.match(cc, /HasSavedProfile, saved->GetPath\(\)[^]*GetDesktopPinEntry[^]*LoadProfileByPath[^]*IgnoreResult\(&OpenPinnedProfile\)/)
  assert.match(cc, /GetDesktopPinEntry\(name, profile\)[^]*OpenEmptyWindow\(profile, .*false\)/)
  assert.match(cc, /!base::IsLink\(path\) && !base::IsLink\(prefs\)/)
  const main = browser('chrome_browser_main.cc')
  const selection = main.split('if (parsed_command_line.HasSwitch(kDesktopPin)) {')[1].split('bool last_used_profile_set')[0]
  assert.match(selection, /GetDesktopPinEntry[^]*HasSavedProfile[^]*GetProfile\(entry->GetPath\(\)\)[^]*GetDesktopPinEntry[^]*kError/)
  assert.doesNotMatch(selection, /GetFallbackStartupProfile|GetLastUsed|CreateProfile/)
  assert.match(main, /profile_info.mode == StartupProfileMode::kError\) \{\s*if \(.*HasSwitch\(kStartupWidget\)\) \{\s*chrome::ExecuteCommandSingleton::RejectWidgetStartup\(\);/)
  // A widget is allowed only with the saved-profile switch. Consume both
  // before startup can open tabs or restore a different browser window.
  assert.match(main, /HasSwitch\(kStartupWidget\) &&\s*!parsed_command_line.HasSwitch\(kDesktopPin\)[^]*StartupProfileMode::kError/)
  assert.match(main, /RemoveSwitch\(kStartupWidget\)[^]*from_widget\s*\? chrome::ExecuteCommandSingleton::StartWidgetForProfile\(\s*pin_name, widget_app, profile\)/)
  assert.match(main, /if \(\(from_pin \|\| from_widget\) && !started\)[^]*return content::RESULT_CODE_NORMAL_EXIT;/)
  assert.match(main, /!from_pin && !startup->HasSwitch\(switches::kAppId\)/)
  assert.match(main, /from_pin\s*\? chrome::ExecuteCommandSingleton::OpenPinnedProfile[^]*: browser_creator_->Start/)
})
