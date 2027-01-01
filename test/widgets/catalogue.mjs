// Node 22+ on the build host. Pass the pristine ported Chromium source root.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {basename, join} from 'node:path'
import {test} from 'node:test'
import {installShortcutEditor} from '../../src/shortcuts/edit.mjs'
import {patchRemoval} from '../../src/shortcuts/removal.mjs'
import {patchWidgetCatalogue} from '../../src/widgets/catalogue.mjs'

// Apply earlier contributions to the same inputs, including the local save hook.
const files = new Map()
const target = name => /^(web_app_ui_manager_impl\.(cc|h)|app_home_page_handler\.cc)$/.test(name)
for (const patch of [installShortcutEditor, patchRemoval, patchWidgetCatalogue]) {
  patch((path, hash, edits) => {
    const name = basename(path)
    if (!target(name)) {
      assert.notEqual(patch, patchWidgetCatalogue, path)
      return
    }
    const original = readFileSync(join(process.argv[2], path), 'utf8')
    assert.equal(createHash('sha256').update(original).digest('hex'), hash, path)
    let text = files.get(name) ?? original
    for (const [anchor, change] of edits) {
      const parts = text.split(anchor)
      assert.equal(parts.length, 2, path + ' ' + anchor)
      text = parts.join(change)
    }
    files.set(name, text)
  })
}

const manager = files.get('web_app_ui_manager_impl.cc')
const publication = manager.slice(manager.indexOf('using LocalNames ='),
                                  manager.indexOf('WebAppUiManagerImpl::WebAppUiManagerImpl('))
const handler = files.get('app_home_page_handler.cc')

test('one complete, path-free profile or a prune-only snapshot', () => {
  const fields = [...publication.matchAll(/\b(app|data)\.Set\("([^"]+)"/g)]
  assert.deepEqual(fields.map(match => match[2]).sort(),
                   ['apps', 'id', 'label', 'name', 'profile', 'profiles', 'windowed'])
  assert.match(publication, /GetAllProfilesAttributes\(\)[^]*path\.BaseName\(\)\.value\(\)[^]*GetProfileByPath\(path\)/)
  assert.match(publication, /GetDesktopPinEntry\(key, loaded\) != entry[^]*profiles\.Append\(key\)[^]*loaded == source->profile\(\) && source->is_registry_ready\(\)/)
  assert.match(publication, /directory = key;[^]*entry->GetLocalProfileName\(\)[^]*WidgetApps\(\*source, names\)/)
  assert.match(publication, /base::WriteJson\(data\)[^]*WebAppAdapter::GetInstance\(\)\.PublishWebApps\(\*snapshot\)/)
  assert.match(publication, /PublishWidgetApps\(nullptr, \{\}\)/)
  assert.doesNotMatch(publication, /GetProfile\(|LoadProfile|GetLastUsed|GetName\(|GAIA|GetUserName|GURL|GetAppStartUrl|CreateDesktopShortcut/)
})

test('both locally installed states share the editor guard and independent window mode', () => {
  const guard = handler.split('bool web_app::internals::CanEditShortcut(')[1].split('\n}')[0]
  for (const rule of ['!registrar.IsInstalledByPolicy', 'INSTALLED_WITH_OS_INTEGRATION',
                      'INSTALLED_WITHOUT_OS_INTEGRATION', 'IsAppSurfaceableToUser',
                      'InstalledByUser', 'IsIsolatedApp', 'IsIsolatedSubApp']) {
    assert(guard.includes(rule), rule)
  }
  assert.match(publication, /registrar\.GetAppIds\(\)[^]*!internals::CanEditShortcut\(provider\.profile\(\), id\)[^]*continue;[^]*apps\.Append/)
  assert.match(publication, /OpensInDedicatedWindow\(\)[^]*"windowed", registrar\.AppMatches\(id, window\)/)
  assert.match(publication, /local->second\.empty\(\)[^]*registrar\.GetAppShortName\(id\)[^]*UTF16ToUTF8\(local->second\)/)
})

test('a saved alias and live registry updates supersede outstanding preview replies', () => {
  assert.match(handler, /!saved \|\| !CanEditShortcut\(app_id\)[^]*return;[^]*ui->WidgetAppearanceChanged\(app_id\)/)
  assert.match(publication, /names_\.erase\(id\);\s*Schedule\(\)/)
  assert.match(publication, /InvalidateWeakPtrs\(\)[^]*PostTask[^]*WidgetCatalogue::Refresh/)
  assert.match(publication, /ReadLocalAppearance\([^]*WidgetCatalogue::OnAppearance,\s*tasks_\.GetWeakPtr\(\), id/)
  assert.match(publication, /ParseLocalAppearance\(appearance\)[^]*--pending_ == 0[^]*PublishWidgetApps/)
  for (const event of ['Installed', 'InstalledWithOsHooks', 'Uninstalled', 'ManifestUpdated',
                       'SourceRemoved', 'Migrated', 'UserDisplayModeChanged', 'SettingsPolicyChanged']) {
    assert(publication.includes('OnWebApp' + event + '('), event)
  }
})

test('observe after readiness, prune on ineligibility and stop with the UI owner', () => {
  assert.match(files.get('web_app_ui_manager_impl.h'), /std::unique_ptr<WidgetCatalogue> widget_catalogue_/)
  assert.match(manager, /IsRegularProfile\(\) && !profile_->IsOffTheRecord\(\)[^]*make_unique<WidgetCatalogue>/)
  assert.match(publication, /on_registry_ready\(\)\.Post[^]*!provider_->is_registry_ready\(\)[^]*installs_\.Observe/)
  for (const event of ['NameChanged', 'SigninRequiredChanged', 'IsOmittedChanged',
                       'MarkedForPermanentDeletion', 'WasRemoved', 'ManagerDestroying']) {
    assert(publication.includes('OnProfile' + event + '('), event)
  }
  assert.match(publication, /kIncognitoModeAvailability[^]*kForceEphemeralProfiles/)
  assert.match(publication, /IsShuttingDown\(\)[^]*HasShutdownStarted\(\)/)
  assert.match(manager, /void WebAppUiManagerImpl::Shutdown\(\) \{\s*widget_catalogue_\.reset\(\)/)
})
