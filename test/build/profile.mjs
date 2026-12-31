// Node 24 on a pristine OHOS-patched checkout supplied as argv[2].
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {patchDesktopWindows} from '../../src/build/window.mjs'

// Inspect the actual port output, including the inherited dock and file branches.
const output = new Map()
patchDesktopWindows((file, digest, edits) => {
  let text = readFileSync(join(process.argv[2], file), 'utf8')
  assert.equal(createHash('sha256').update(text).digest('hex'), digest, file)
  for (const [before, after] of edits) {
    assert.equal(text.split(before).length, 2, file)
    text = text.replace(before, () => after)
  }
  output.set(file, text)
})
const ui = 'chrome/browser/ui/'
const command = output.get(ui + 'ohos/execute_command_singleton.cc')
const frame = output.get(ui + 'views/frame/browser_native_widget_aura_ohos.cc')
const launch = command.replace(/\/\/[^\n]*/g, '').replace(/\s+/g, ' ')
const failures = []
function expect(condition, message) {
  if (!condition) failures.push(message)
}
expect(command.includes('AppendSwitchASCII(switches::kAppId, url)') &&
       command.includes('AppendSwitchPath(switches::kProfileDirectory, profile)'),
       'App and profile need independent Chromium switches')
expect(launch.includes('if (startup_profile_path_info.mode != StartupProfileMode::kBrowserWindow || ' +
       'startup_profile_path_info.path.BaseName() != command_line.GetSwitchValuePath(switches::kProfileDirectory) || ' +
       '!g_browser_process->profile_manager()->GetProfileAttributesStorage() ' +
       '.GetProfileAttributesWithPath(startup_profile_path_info.path)) { return; } ' +
       'StartupBrowserCreator::ProcessCommandLineAlreadyRunning(') &&
       !command.includes('{"chrome", url}'), 'A missing or redirected profile must not launch')
expect(launch.includes('if (param.is_webapp) { const base::FilePath profile(param.user_data); ' +
       'if (url.empty() || profile.empty() || profile != profile.BaseName() || ' +
       'profile.IsAbsolute() || profile.ReferencesParent() || ' +
       'profile.value() == base::FilePath::kCurrentDirectory) { return; } ' +
       'base::CommandLine command_line('), 'Require a single relative profile directory before dispatch')
expect(command.includes('CreateNewWindow(param, browser)') &&
       command.includes('const base::FilePath profile(param.user_data)'),
       'Carry the validated profile all the way from the shell')
expect(frame?.includes('browser->GetProfile()->GetPath().BaseName().value()') &&
       frame.includes('app_controller->app_id() + "_"'), 'Return the profile to the window lookup')
expect(command.includes('IDC_NEW_INCOGNITO_WINDOW') && command.includes('GetPathForUri('),
       'Preserve the other launch routes')
assert.deepEqual(failures, [])
console.log('Checked app and profile propagation, window identity, stale profiles and dock actions')
