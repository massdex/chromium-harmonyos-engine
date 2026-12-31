// Node 24 on a pristine OHOS-patched checkout supplied as argv[2].
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {patchDesktopWindows} from '../../src/build/window.mjs'

// Inspect the actual port output, including the inherited dock and file branches.
const output = new Map()
patchDesktopWindows((file, digest, edits) => {
  let text = readFileSync(join(process.argv[2], file), 'utf8')
  for (const [before, after] of edits) {
    assert.equal(text.split(before).length, 2, file)
    text = text.replace(before, () => after)
  }
  output.set(file, text)
})
const ui = 'chrome/browser/ui/'
const command = output.get(ui + 'ohos/execute_command_singleton.cc')
const frame = output.get(ui + 'views/frame/browser_native_widget_aura_ohos.cc')
const failures = []
function expect(condition, message) {
  if (!condition) failures.push(message)
}
expect(command.includes('AppendSwitchASCII(switches::kAppId, url)') &&
       command.includes('AppendSwitchPath(switches::kProfileDirectory, profile)'),
       'App and profile need independent Chromium switches')
expect(command.includes('GetProfileAttributesWithPath(') &&
       command.includes('startup_profile_path_info.path.BaseName() !=') &&
       !command.includes('{"chrome", url}'), 'A missing or redirected profile must not launch')
expect(command.includes('CreateNewWindow(param, browser)') &&
       command.includes('const base::FilePath profile(param.user_data)'),
       'Carry the validated profile all the way from the shell')
expect(frame?.includes('browser->GetProfile()->GetPath().BaseName().value()') &&
       frame.includes('app_controller->app_id() + "_"'), 'Return the profile to the window lookup')
expect(command.includes('IDC_NEW_INCOGNITO_WINDOW') && command.includes('GetPathForUri('),
       'Preserve the other launch routes')
assert.deepEqual(failures, [])
console.log('Checked app and profile propagation, window identity, stale profiles and dock actions')
