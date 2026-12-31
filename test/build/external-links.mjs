// Node 22+ with a pristine OHOS-patched Chromium checkout as argv[2].
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import test from 'node:test'
import {patchExternalLinks} from '../../src/build/external-links.mjs'

let source
patchExternalLinks((file, digest, edits) => {
  assert.equal(file, 'chrome/browser/ui/ohos/execute_command_singleton.cc')
  source = readFileSync(join(process.argv[2], file), 'utf8')
  assert.equal(createHash('sha256').update(source).digest('hex'), digest)
  for (const [from, to] of edits) {
    assert.equal(source.split(from).length, 2, file)
    source = source.replace(from, () => to)
  }
})

test('only the external tag admits a validated URL, independently of file and continuation', () => {
  const entry = source.slice(source.indexOf('case CommandType::kOpenURL:'),
    source.indexOf('case CommandType::kNewWindow:'))
  assert.match(entry, /"\/external"[\s\S]+FindWindowForWidget[\s\S]+link\.is_valid\(\)/)
  assert.match(entry, /link\.SchemeIsHTTPOrHTTPS\(\) && !link\.has_username\(\) &&\s*!link\.has_password\(\)/)
  assert.match(entry, /ExternalLinkRequest::Start[\s\S]+break;[\s\S]+!file[\s\S]+FilePathToFileURL/)
  assert.match(entry, /GetOriginalProfile\(\)/)
})

const route = source.slice(source.indexOf('class ExternalLinkRequest'),
  source.indexOf('void ProcessSingletonNotificationCallbackImpl('))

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
  assert.match(route, /AddCancelButton\(base::DoNothing\(\)\)/)
  assert.match(route, /on_registry_ready\(\)\.Post[\s\S]+GetAllAppsControllingUrl\(url_\)/)
  assert.match(route, /apps\.empty\(\)[\s\S]+OpenTab\(\)[\s\S]+Choose\(kOpenWith/)
  assert.match(route, /profile_\.get\(\), url_, ui::PAGE_TRANSITION_AUTO_TOPLEVEL/)
  assert.match(route, /Apps\(\*provider\)\.contains\(id\)[\s\S]+params\.override_url = url_;[\s\S]+LaunchAppWithCustomParams/)
})
