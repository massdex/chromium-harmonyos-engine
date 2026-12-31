// Node 22+ on the build host. Pass the pristine ported Chromium source root.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {basename, join} from 'node:path'
import {test} from 'node:test'
import {patchAppAppearance} from '../../src/shortcuts/appearance.mjs'
import {patchRemoval} from '../../src/shortcuts/removal.mjs'

const sources = new Map()
function stage(path, digest, edits) {
  const file = basename(path)
  assert(!sources.has(file), path)
  let source = readFileSync(join(process.argv[2], path), 'utf8')
  assert.equal(createHash('sha256').update(source).digest('hex'), digest, path)
  for (const [anchor, replacement] of edits) {
    assert.equal(source.split(anchor).length, 2, anchor)
    source = source.replace(anchor, () => replacement)
  }
  sources.set(file, source.replace(/\s+/g, ' '))
}
patchAppAppearance(stage)
patchRemoval(stage)

test('both menus escape the current local name and preserve the app action', () => {
  const legacy = sources.get('web_app_menu_model.cc')
  assert.match(legacy, /UninstallLabel\(const std::u16string& name\).*?ui::EscapeMenuLabelAmpersands\(name\)/)
  assert.match(legacy, /kUninstallAppCommandId, UninstallLabel\(.*?\? app_controller->local_name\(\) : app_browser_controller->GetAppShortName\(\)/)
  const footer = sources.get('action_app_menu_manager.cc')
  assert.match(footer, /kActionUninstallWebApp, \{\.text_override = WebAppMenuModel::UninstallLabel\( app_controller->local_name\(\)\)/)
  assert(footer.includes('return; } section.AddAction(kActionUninstallWebApp);'))
})

test('the uninstall dialog keeps HarmonyOS support and accepts an optional local name', () => {
  const header = sources.get('web_app_dialogs.h')
  const [before, declaration] = header.split('void ShowWebAppUninstallDialog(')
  assert(before.includes('static_assert(BUILDFLAG(IS_WIN) || BUILDFLAG(IS_MAC) || BUILDFLAG(IS_LINUX) || ' +
    'BUILDFLAG(IS_CHROMEOS) || BUILDFLAG(IS_OHOS));'))
  assert.match(declaration, /^[^;]*UninstallDialogCallback uninstall_dialog_result_callback, std::u16string local_name = \{\}\);/)
})

const request = sources.get('web_app_ui_manager_impl.cc')
test('confirmation joins the requested profile’s appearance with the trusted site identity', () => {
  assert(request.includes('2 + sub_app_ids.size()'))
  assert(request.includes('internals::ReadLocalAppearance( profile_, app_id,'))
  assert(request.includes('state->data.local_name = WebAppBrowserController::ParseLocalAppearance(appearance);'))
  assert(request.includes('std::move(state->data.local_name)'))
  assert(request.includes('std::move(uninstall_scheduled_callback)), std::move(local_name));'))
  const dialog = sources.get('web_app_uninstall_dialog_view.cc')
  assert(dialog.includes('if (local_name.empty()) { local_name = base::UTF8ToUTF16(registrar.GetAppShortName(app_id_));'))
  assert(dialog.includes('CreateAppIdentityView( image_, registrar, app_id_, local_name,'))
  assert(dialog.includes('registrar.GetAppStartUrl(app_id); return WebAppIconNameAndOriginView::Create(image, std::move(app_name), app_start_url,'))
  assert(dialog.includes('"APP_NAME", local_name);'))
})

test('only full removal prompts, once, with the scheduled profile and unchanged completion', () => {
  assert.equal(request.split('RemoveAppPin(').length, 2)
  const schedule = request.split('void WebAppUiManagerImpl::ScheduleUninstallIfUserRequested(')[1]
  const [decision, command] = schedule.split('provider->scheduler().RemoveUserUninstallableManagements(')
  assert(decision.includes('uninstall_options.user_wants_uninstall && provider->registrar_unsafe().CanUserUninstallWebApp(app_id)'))
  assert(decision.includes('if (!uninstall_scheduled) { std::move(complete_callback).Run(webapps::UninstallResultCode::kCancelled); return; }'))
  assert(decision.includes('WebAppUiManagerImpl::ClearWebAppSiteDataIfNeeded'))
  assert(command.includes('if (result == webapps::UninstallResultCode::kAppRemoved) { ' +
    'ohos::adapter::WebAppAdapter::GetInstance().RemoveAppPin( id, profile_dir.value(), [](bool) {}); ' +
    '} std::move(complete).Run(result); }, app_id, profile_->GetPath(), std::move(final_callback))'))
})
