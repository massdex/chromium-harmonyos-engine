// Node 22+ on the Chromium build host. Inputs are the pinned OHOS port and Chromium.
const ui = 'chrome/browser/ui/'
const manager = ui + 'web_applications/web_app_ui_manager_impl.'
const view = ui + 'views/web_apps/web_app_uninstall_dialog_view.'

// Read alongside the icons, before Chromium checks the window tracker. Keep the
// result in this request so two profiles uninstalling the same ID cannot mix.
const readName = `  internals::ReadLocalAppearance(
      profile_, app_id,
      base::BindOnce(
          [](scoped_refptr<base::RefCountedData<UninstallDialogState>> state,
             base::OnceClosure done, std::string appearance) {
            state->data.local_name =
                WebAppBrowserController::ParseLocalAppearance(appearance);
            std::move(done).Run();
          },
          state, barrier));`

// The scheduler can report success when only an install source was removed.
// Preserve the original completion (including site-data cleanup) independently
// of the optional OS prompt. No window or profile pointer survives the command.
const onRemoval = `      app_id, uninstall_source,
      base::BindOnce(
          [](const webapps::AppId& id, const base::FilePath& profile_dir,
             UninstallCompleteCallback complete,
             webapps::UninstallResultCode result) {
            if (result == webapps::UninstallResultCode::kAppRemoved) {
              ohos::adapter::WebAppAdapter::GetInstance().RemoveAppPin(
                  id, profile_dir.value(), [](bool) {});
            }
            std::move(complete).Run(result);
          },
          app_id, profile_->GetPath(), std::move(final_callback)));`

function patchUninstallRequest(stage) {
  const subApps = 'std::vector<SubAppUninstallMetadata> sub_apps'
  const lastArg = 'std::move(uninstall_scheduled_callback)));'
  stage(manager + 'h', '049e6dad93e4af7d39ab247371843535be6e3523986ae4da5741218d30bc2b7f', [
    [subApps + ');', subApps + ',\n      std::u16string local_name);']
  ])
  stage(manager + 'cc', '8cfc703a48e55d34de8c18712ef6e9409a92a32e9eb16455e438b55d025a52ae', [
    ['#include "chrome/browser/ui/web_applications/web_app_dialogs.h"',
     `#include "chrome/browser/ui/web_applications/web_app_dialogs.h"
#include "chrome/browser/web_applications/os_integration/web_app_shortcut_ohos.h"
#include "ohos/adapter/web_app/web_app_adapter.h"`],
    ['struct UninstallDialogState {', 'struct UninstallDialogState {\n  std::u16string local_name;'],
    ['1 + sub_app_ids.size(),', '2 + sub_app_ids.size(),  // Main icon, local name and sub-app icons.'],
    ['std::move(state->data.sub_apps));',
     'std::move(state->data.sub_apps),\n                  std::move(state->data.local_name));'],
    ['std::move(uninstall_scheduled_callback), state));',
     'std::move(uninstall_scheduled_callback), state));\n\n' + readName],
    [subApps + ') {', subApps + ',\n    std::u16string local_name) {'],
    [lastArg, 'std::move(uninstall_scheduled_callback)),\n      std::move(local_name));'],
    ['      app_id, uninstall_source, std::move(final_callback));', onRemoval]
  ])
}

function patchIdentity(stage) {
  const result = 'web_app::UninstallDialogCallback uninstall_dialog_result_callback'
  const choice = 'web_app::UninstallDialogCallback uninstall_choice_callback'
  const argument = ',\n    std::u16string local_name'
  stage(ui + 'web_applications/web_app_dialogs.h',
    '2f1a098242dec10164da90417a45c4b299660450411a8f1e72646ce21e6be754', [
      ['UninstallDialogCallback uninstall_dialog_result_callback);',
       'UninstallDialogCallback uninstall_dialog_result_callback' + argument + ' = {});']
    ])
  stage(view + 'h', '5055c7361aec6cf33d95005590753db44236c5393c6ee83771c712dfb778acb7', [
    ['#include "base/functional/callback.h"', '#include <string>\n\n#include "base/functional/callback.h"'],
    [choice + ');', choice + ',\n      std::u16string local_name = {});']
  ])
  stage(view + 'cc', '4ecd7e2794c66566effdc6a196fc9710cfd3eda34b6a30e6821b060d2c4080d5', [
    [result + ') {', result + argument + ') {'],
    ['std::move(sub_apps), std::move(uninstall_dialog_result_callback));',
     'std::move(sub_apps), std::move(uninstall_dialog_result_callback),\n      std::move(local_name));'],
    [choice + ')', choice + argument + ')'],
    [`    bool is_maskable) {
  std::u16string app_name =
      base::UTF8ToUTF16(registrar.GetAppShortName(app_id));`,
     '    std::u16string app_name,\n    bool is_maskable) {'],
    ['  AddChildView(CreateAppIdentityView(\n      image_, registrar, app_id_,',
     `  if (local_name.empty()) {
    local_name = base::UTF8ToUTF16(registrar.GetAppShortName(app_id_));
  }
  AddChildView(CreateAppIdentityView(
      image_, registrar, app_id_, local_name,`],
    ['            base::UTF8ToUTF16(registrar.GetAppShortName(app_id_)));',
     '            local_name);']
  ])
}

/** Name the shared confirmation locally and offer pin removal on full user uninstall. */
export function patchRemoval(stage) {
  patchUninstallRequest(stage)
  patchIdentity(stage)
}
