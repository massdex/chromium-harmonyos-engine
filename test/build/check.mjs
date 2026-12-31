// Node 24 with --experimental-vm-modules, from the repository root.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { SourceTextModule } from 'node:vm'

const source = readFileSync('src/build/harden.mjs', 'utf8')
const mod = new SourceTextModule(source)
const editor = new SourceTextModule(readFileSync('src/shortcuts/edit.mjs','utf8'))
const grid = new SourceTextModule(readFileSync('src/shortcuts/grid.mjs','utf8'))
const settings = new SourceTextModule(readFileSync('src/shortcuts/settings.mjs','utf8'))
const appAppearance = new SourceTextModule(readFileSync('src/shortcuts/appearance.mjs','utf8'))
const install = new SourceTextModule(readFileSync('src/shortcuts/install.mjs','utf8'))
const appearance = new SourceTextModule(readFileSync('src/launcher/appearance.mjs','utf8'))
const adapter = new SourceTextModule(readFileSync('src/build/adapter.mjs','utf8'))
const desktop = new SourceTextModule(readFileSync('src/build/window.mjs','utf8'))
await mod.link(async specifier => {
  if (specifier === './window.mjs') return desktop
  if (specifier === '../shortcuts/edit.mjs') return editor
  if (specifier === './grid.mjs') return grid
  if (specifier === './settings.mjs') return settings
  if (specifier === './appearance.mjs') return appAppearance
  if (specifier === './install.mjs') return install
  if (specifier === '../launcher/appearance.mjs') return appearance
  if (specifier === './adapter.mjs') return adapter
  const stub = {
    'node:assert/strict': 'export default null',
    'node:fs': 'export let readFileSync, writeFileSync, existsSync',
    'node:crypto': 'export let createHash',
  }[specifier]
  assert(stub,specifier)
  return new SourceTextModule(stub)
})
assert.deepEqual(Object.keys(editor.namespace), ['installShortcutEditor'])
assert.deepEqual(Object.keys(grid.namespace), ['patchApps'])
assert.deepEqual(Object.keys(appAppearance.namespace), ['patchAppAppearance'])
assert.deepEqual(Object.keys(settings.namespace), ['patchAppSettings'])
assert.deepEqual(Object.getOwnPropertyNames(install.namespace), ['patchInstall','shortcutHost'])
assert.deepEqual(Object.keys(appearance.namespace), ['installLauncherSettings'])
assert.deepEqual(Object.keys(adapter.namespace), ['patchAdapter'])
assert.deepEqual(Object.keys(desktop.namespace), ['patchDesktopWindows'])
assert.deepEqual(Object.keys(mod.namespace), [])
const workflow = readFileSync('.github/workflows/probe.yml','utf8')
const fallback = workflow.match(/format\('objects-[0-9a-f]{40}-\{0\}-(\d+)-\d+'/)
assert(fallback, 'Missing pinned build fallback')
assert(readFileSync('README.md','utf8').includes('fallback to run '+fallback[1]+' '),
       'README must name the workflow fallback run')
for (const file of ['build/harden.mjs','build/adapter.mjs','build/window.mjs',
                    'launcher/appearance.mjs',
                    'launcher/choices.ts','shortcuts/edit.mjs','shortcuts/install.mjs',
                    'shortcuts/grid.mjs','shortcuts/appearance.mjs',
                    'shortcuts/settings.mjs','shortcuts/shortcut_appearance.ts',
                    'shortcuts/shortcut_dialog.ts','shortcuts/shortcut_dialog.html.ts',
                    'shortcuts/shortcut_dialog.css']) {
  const sum = createHash('sha256').update(readFileSync('src/'+file)).digest('hex')
  assert(workflow.includes(sum + '  changes/' + file),file)
}
assert(workflow.indexOf('node ../changes/build/harden.mjs') > workflow.indexOf('touch -d @'))
console.log('# Native build entry\n\nRun harden.mjs once in a clean patched source tree.\n')
for (const name of ['adapter','window']) {
  const comment = /\/\*\* (.+) \*\/\nexport function (\w+)/
  const published = readFileSync('src/build/'+name+'.mjs','utf8').match(comment)
  assert(published)
  console.log('- '+published[2]+' — '+published[1])
}

// Run the actual native edits in memory against a pristine, port-patched tree.
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
assert(process.argv[2], 'Supply the pinned Chromium source directory after applying the port')
const check = execFileSync(process.execPath,[resolve('src/build/harden.mjs'),'--check-native'],
  {cwd:process.argv[2],encoding:'utf8'})
assert.deepEqual(check.trim().split('\n'),[
  'c03f019c8d07ee650abb8e4a8ed9a1909149fc1aa5ec38138c5c9bb356801b67 content/renderer/renderer_main.cc',
  'b3467d1d3a08332665658b169b96173b2504dfb2f07ac4a8aaa29ab22d3b84ad build/config/ohos/config.gni',
  '62baad3bf8f8f1c6621fc181a92a618b3b892251cc730e38322230d82cb36b1f ohos/adapter/multiprocess/child_process_manager.cc',
  '31b78d44b414e470399b8ea8bd24016b151a8dafd036c367a713d1f1e1c0f8a4 sandbox/policy/linux/bpf_renderer_policy_linux.cc',
  '411c971a0f70f77e911e85216f220fdb4b9bb3c8bb6f71e756b3c794839be8ee base/process/process_iterator.h',
  '26283907af5046a3f4396073bd9187f5d531618f461200a785d75e3cbfc64464 base/memory/available_memory_monitor.h',
  '9b69d30546fd091c6b05a83e1b69b0b03f26f7d3230caacdd2ae31bf099f0b31 net/cert/internal/trust_store_ohos.cc',
  '472cff60b6fdf2adc91adcd9dafde53adffc33111001343b1d27fb8f9f0b8668 services/preferences/tracked/pref_hash_filter.cc',
  'de4029af9949f0ba2aaff03cdc0a964c078dd998c974a4892bd4ae8a91995dc5 components/variations/proto/study.proto',
  '6d80d210385af593700d8ae02cbc2af8c0a83d899ad471f6c32061184b99e841 chrome/browser/resources/webui_toolbar/location_bar.ts',
  '159bdb160556ad9b5306d2962045a32ec6eba680cbb60b2cfd791915a36cae12 chrome/browser/ui/views/location_bar/webui_location_bar.cc',
  '6f5182bb558b038df320a6f7e1d8286febbba6de3f9c700cf60d211400a3da09 base/process/process_handle.h',
  'ab54c6ec31b2c72f0d2c77bc25726b250f68c6142e9690786a4797105717c4db base/allocator/partition_allocator/src/partition_alloc/partition_tls.h',
  '021344f114c0878ca927869be0465913e1021ee60037bbb585c3472887e7021f media/capture/video/ohos/ohos_capture_delegate.cc',
  'e02f3ab655c1c515bb7761faef949bc1c294fbb370227ed3061aa3ea36d683e0 media/gpu/ohos/video_frame_factory_impl.h',
  '90c8d42a7c9ef35eafbb34f6f01b75b7edc9609a40f5008c6c0c27c588bc9108 media/gpu/ohos/video_frame_factory_impl.cc',
  'b0d5c8dbe21f9b46201a43dca3ac361703611473822bfb853d28cfebee3a1e96 third_party/blink/renderer/core/layout/layout_theme_ohos.cc',
  'f1758532bbcd1e9ecb4ccf69c4f991bb29365aedd436353796d2f5fcc029387e media/filters/ohos/ohos_audio_decoder.cc',
  'de94349288590d0bc796985c0afa22b836524ec105e8e728d946a1a14141d617 content/browser/eye_dropper_chooser_impl.cc',
  '40890e2bf6d1b0ccf29b0c555c7236df6d0ce82559ca19e62e7ec224768aecd1 content/browser/BUILD.gn',
  'ec2c4e46cb63f8a775679ce2c0d25e64367855356f3bfbd64ed4d78931e3d68f chrome/browser/media/ohos/cdm/media_drm_storage_factory.cc',
  'a51ae4ee0226a25675622d40db7c7b93d1261f72872d25d47d8c091f9ca5298c chrome/browser/ui/views/toolbar/history_bookmarks_bubble_view.cc',
  'e5b6e25c4db723e4b3d56761e3cb7fd0564867f9fe77d475aed178b791672bf3 chrome/browser/ui/ohos/execute_command_singleton.h',
  '5568e0df7cb800182f26fef80b16ecadec3940935ea4fd9d9d282a0f420bc070 chrome/browser/ui/views/frame/browser_native_widget_aura_ohos.cc',
  '5729c2432537a8b9fb9a90893d1da9c77827da9e8f593e2b622ed91700394ae8 chrome/browser/ui/ohos/execute_command_singleton.cc',
  'c6cfa6f24b4aa9507ffcd2f1d678ae9c9ce71f66b2f9e16acffa14a75643bc29 chrome/browser/ui/views/frame/browser_frame_view_ohos.cc',
  '7733b61eb7a99e5c01386347190fd8af03f95b443540f5b7cd70afc6db8b46b5 chrome/browser/ui/views/web_apps/frame_toolbar/web_app_toolbar_button_container.cc',
  '04604d8f568b8ec50c9c90d0cdb3d1c0b5ed7a712fb73532d9f343ea31bd6ba6 chrome/browser/ui/views/frame/browser_view.cc',
  'ed73103cd724b779e6b246d28c74bc7bb623bf77d18d6c6e132b0681aade60ab chrome/browser/ui/views/webauthn/authenticator_qr_centered_view.cc',
  'c4b32d5139f68a74cd83c97da518f6ec51c1c648ef7653c376dea424c37896c4 chrome/browser/BUILD.gn',
  'b3751695869042139915b500b18e5dafc3e4d09079709f0caf87be4b5783c643 chrome/browser/enterprise/connectors/device_trust/device_trust_connector_service_factory.cc',
  '143ae503461f8313357425bcbb7bf685c145bb8205435c43f92b4bdb4394b429 chrome/chrome_paks.gni',
  'ad33bb6dd76b9f1b9b6b561b2f340b95054ceecd527fea94a606dff707531663 chrome/browser/chrome_browser_interface_binders_webui_parts_desktop.cc',
  '11d1f1bfcb209132df80134d7142052a90e3515d0f357dca8bd2498aa47846be chrome/browser/ui/webui/chrome_web_ui_configs.cc',
  '3bc31f65ec441f121dde7664026121060dfe9a4e4fd71e4d93b879b9bc1d1a0c chrome/browser/chrome_content_browser_client_navigation_throttles.cc',
  'ce71f88b69269d15720a12422c426022ddcb2b62a758d2d564f1ca692398605b chrome/browser/ui/browser_ui_prefs.cc',
  '6670a342532474f62bdf383b558bf1c57c518a6e08ff205404499f0dafe77e51 chrome/browser/web_applications/os_integration/web_app_shortcut.cc',
  'a58268179fce1ca40182830289f09b4fd702c7b9bcff6e0b0e5142c4dd02299a components/safe_browsing/core/browser/db/sb_protocol_manager_util.cc',
  'f28d3201e5e833af5407734bc37ba6d7f6fdbb90240b791d3408a856361386c4 chrome/browser/web_applications/os_integration/web_app_shortcut_ohos.cc',
  '7f3af79088927d61d25db8de6ca21767f26a08808e942ef4f79cc8784a497f5c chrome/browser/ui/webui/app_home/app_home.mojom',
  '31142c1a394d34d9d6cfc245e2da65bdb4415aab3ae958e7a663dc73d150508b chrome/browser/ui/webui/app_home/app_home_page_handler.h',
  '23d0cf7d6b7399a88598a2ee0786200da1316947896c935214fa073185623a2a chrome/browser/ui/webui/app_home/BUILD.gn',
  'a69aa77519db96447b7c63186147d875584c0fdede846f1cd6d9aeb686409481 chrome/browser/ui/webui/app_home/app_home_page_handler.cc',
  '23a5bb719c205bd4103a49037ad8152f0ef98933ceb8accfa9e7e88bd7bde95b chrome/browser/resources/app_home/app_item.html.ts',
  'a9ff73b02ca15aa5d41f4e1fdc2550617784a47019fd08713fbdf551f086ef7c chrome/browser/resources/app_home/app_item.ts',
  'cb17a911945a998302750c67e6fb927c6dab430fae312aad36c7309c40405fd8 chrome/browser/resources/app_home/BUILD.gn',
  'b0bc31cead7326b0e447c6a5f70b6a9d57bce739d16003e6fcddeea2260c0a7a ui/webui/resources/cr_components/app_management/app_management.mojom',
  '25b15d360886a04d6cf80a5a36c21a8b1f45c10277e65557cdf8ad9e36c4edd9 chrome/browser/ui/webui/app_settings/web_app_settings_ui.h',
  'e8b647f65b1049d8b21cda103cdf7281d0fb37f7765ee66c6d31ed1ff3c41fbe chrome/browser/ui/webui/app_settings/web_app_settings_ui.cc',
  'a58ccd0d9370c54efc85c3f6ab40fb82ab3968695e2ce9bffb36a7fc50f0d232 chrome/browser/resources/app_settings/BUILD.gn',
  '7f576b24fa9a3c5284275e8652312a222c4505ad056890803408eb2ce696be33 chrome/browser/resources/app_settings/app.ts',
  '2affd9edf91e9a0303f16c56f5e2d51c8472b784e58e7a744d5594d8575d6ffd chrome/browser/resources/app_settings/app.html.ts',
  'f0c52e20e90926f6e3046b368868c862bd0b89190395850c98f790ff49533c9f chrome/browser/resources/app_settings/app.css',
  '1f96c5eec751fba77f048600175eac0898e270567df602896870b4d7221ee4bc chrome/browser/web_applications/os_integration/os_integration_sub_manager.h',
  '5714d74d2b379ce6960a84471ee571d96808b6456fa9049b09aa82186959907e chrome/browser/web_applications/os_integration/web_app_shortcut.h',
  '3a7c1ec9db399c842932bb2753c1cb3969ebad291332afca1060cdbed64a8e09 chrome/browser/web_applications/os_integration/web_app_shortcut_ohos.h',
  '0421837f6de169978e7aba94b24449affad29fe85648b48403347c16f9bba457 chrome/browser/web_applications/os_integration/shortcut_sub_manager.cc',
  '564d8c2e7fb33c6a06588dca117d72f274f83f17be1af8065611bcf4a33c5bee chrome/browser/resources/app_home/app_list.ts',
  'ba670e5d7560bc6d354960430bd8c0f39b9ce24c75b8d562e8712e22e4d3d757 chrome/browser/ui/web_applications/web_app_browser_controller.h',
  '616bbb8d3cbdeb31bb540939a349f7eff0e525c58302451450514341c152233f chrome/browser/ui/web_applications/web_app_browser_controller.cc',
  'b497634cc4d29c60fa5ff357062748257a842eedd6bb1f0ab75cf1a1addc8c76 chrome/browser/ui/web_applications/web_app_menu_model.h',
  'eb995d88b76985bf8c986cf970c9e04c38bc04624abe299d88c58f1cb3314b9e chrome/browser/ui/web_applications/web_app_menu_model.cc',
  '9cca584dfbee0f18031bafa71547a1e8e4379edb28f6464030421d38e22e5574 chrome/browser/ui/views/app_menu/action_app_menu_manager.cc',
  '869865842d1f32d2c58eb97166683edbf48357b7a8abf3dd81b3979b4244e870 ohos/adapter/web_app/web_app_adapter.h',
  '36f0c81bafa3e2084dc8903ef7f0b7dab323424531e1e5f7878d044800c1735e ohos/adapter/web_app/web_app_adapter.cc',
  '9a3fb4b9e5fead388af851c34a0494fe3a521f9781af43897ed338198ed5d870 chrome/browser/ui/webui/settings/BUILD.gn',
  'c374669f3eaa7db8d0732c01f17c55dc35d5e7b1f10d7f1c9991c8e52f50e112 chrome/browser/ui/webui/settings/appearance_handler.h',
  'd3afd102bd05ae19e60662ebbc8bad297c113675aeeed94e25e0f20da6f64813 chrome/browser/ui/webui/settings/appearance_handler.cc',
  'fcf6d6663809aae82a462a3a52009db3d9a4314d757cba1b3475bb102e1af1d2 chrome/browser/resources/settings/appearance_page/appearance_browser_proxy.ts',
  '449cdf98a84d002ab36be04d0477e306d3cadb3e867fef25fbd2130a1ca5c7b2 chrome/browser/resources/settings/appearance_page/appearance_page.ts',
  'dd262f989c4573aad2cf6eee1ad900a0e7ccee667dd92d7ae5eed8f0f65071ab chrome/browser/resources/settings/appearance_page/appearance_page.html.ts',
  '2ca6f8ff23c6425d5fbdf16e73a1f026e88c8bb519fcde9ba439b0bf4596eab0 chrome/browser/resources/settings/appearance_page/appearance_page.css',
  'cea00dea5c5cb7e0c05f5678438cf172f9e9695b1340fe2ca8ce9ea3a6a398c6 chrome/browser/resources/app_home/shortcut_appearance.ts',
  '988db1311ce3bd01f0326092651bbc93c1db1facaeaf0e38099929d52cb5d79e chrome/browser/resources/app_home/shortcut_dialog.ts',
  '8ea5d80cf95d9a0a0574bcba5233a79c6ce238eaf5f92fe603adc043eed15069 chrome/browser/resources/app_home/shortcut_dialog.html.ts',
  '3ba60733ac962ebe4f448e116a2cabe2408ede7a878e683d65dd26355e665d06 chrome/browser/resources/app_home/shortcut_dialog.css',
  'cea00dea5c5cb7e0c05f5678438cf172f9e9695b1340fe2ca8ce9ea3a6a398c6 chrome/browser/resources/app_settings/shortcut_appearance.ts'
])
