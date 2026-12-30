// Node 24 with --experimental-vm-modules, from the repository root.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { SourceTextModule } from 'node:vm'

const source = readFileSync('src/build/harden.mjs', 'utf8')
const mod = new SourceTextModule(source)
const editor = new SourceTextModule(readFileSync('src/shortcuts/edit.mjs','utf8'))
await mod.link(async specifier => {
  if (specifier === '../shortcuts/edit.mjs') return editor
  const stub = {
    'node:assert/strict': 'export default null',
    'node:fs': 'export let readFileSync, writeFileSync, existsSync',
    'node:crypto': 'export let createHash',
  }[specifier]
  assert(stub,specifier)
  return new SourceTextModule(stub)
})
assert.deepEqual(Object.keys(editor.namespace), ['installShortcutEditor'])
assert.deepEqual(Object.keys(mod.namespace), [])
const workflow = readFileSync('.github/workflows/probe.yml','utf8')
const fallback = workflow.match(/format\('objects-[0-9a-f]{40}-\{0\}-(\d+)-\d+'/)
assert(fallback, 'Missing pinned build fallback')
assert(readFileSync('README.md','utf8').includes('fallback to run '+fallback[1]+' '),
       'README must name the workflow fallback run')
for (const file of ['build/harden.mjs','shortcuts/edit.mjs',
                    'shortcuts/shortcut_dialog.ts','shortcuts/shortcut_dialog.html.ts',
                    'shortcuts/shortcut_dialog.css']) {
  const sum = createHash('sha256').update(readFileSync('src/'+file)).digest('hex')
  assert(workflow.includes(sum + '  changes/' + file),file)
}
assert(workflow.indexOf('node ../changes/build/harden.mjs') > workflow.indexOf('touch -d @'))
console.log('# Native build entry\n\nRun harden.mjs once in a clean patched source tree. No public JavaScript exports.')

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
  '3d1e7c7a5b87baeda73a192d35b9e1ae7a308a8674b3c4305bea527ecc52fff7 chrome/browser/ui/ohos/execute_command_singleton.cc',
  'ed73103cd724b779e6b246d28c74bc7bb623bf77d18d6c6e132b0681aade60ab chrome/browser/ui/views/webauthn/authenticator_qr_centered_view.cc',
  'c4b32d5139f68a74cd83c97da518f6ec51c1c648ef7653c376dea424c37896c4 chrome/browser/BUILD.gn',
  'b3751695869042139915b500b18e5dafc3e4d09079709f0caf87be4b5783c643 chrome/browser/enterprise/connectors/device_trust/device_trust_connector_service_factory.cc',
  '143ae503461f8313357425bcbb7bf685c145bb8205435c43f92b4bdb4394b429 chrome/chrome_paks.gni',
  '39e095801a02d83fbc846127bbdc1eee369bfaa3bbdac341585efcaf272de2b7 chrome/browser/chrome_browser_interface_binders_webui_parts_desktop.cc',
  '809faa7b6fe6b2eecd71ffb87adc055e4062eb47f2f918bef887aa893bb5d925 chrome/browser/ui/webui/app_settings/web_app_settings_ui.h',
  '11d1f1bfcb209132df80134d7142052a90e3515d0f357dca8bd2498aa47846be chrome/browser/ui/webui/chrome_web_ui_configs.cc',
  '3bc31f65ec441f121dde7664026121060dfe9a4e4fd71e4d93b879b9bc1d1a0c chrome/browser/chrome_content_browser_client_navigation_throttles.cc',
  'ce71f88b69269d15720a12422c426022ddcb2b62a758d2d564f1ca692398605b chrome/browser/ui/browser_ui_prefs.cc',
  '6670a342532474f62bdf383b558bf1c57c518a6e08ff205404499f0dafe77e51 chrome/browser/web_applications/os_integration/web_app_shortcut.cc',
  'a58268179fce1ca40182830289f09b4fd702c7b9bcff6e0b0e5142c4dd02299a components/safe_browsing/core/browser/db/sb_protocol_manager_util.cc',
  '4ab75a3e57c8cfaae76890e19b36fcdd4bb63ce9b4c619f8cc1bac49795b9c04 chrome/browser/web_applications/os_integration/web_app_shortcut_ohos.cc',
  'd77a1b4a9125a7bc9c78c6383e06692478a2636197404628027e07ff0c51a59e chrome/browser/ui/webui/app_home/app_home.mojom',
  '32e5153670c9cca75f2c92d1508e562903d8a167ac7a6665d12a92fc77af9f95 chrome/browser/ui/webui/app_home/app_home_page_handler.h',
  'fb440896ebeafcdc5635c60c2cb931d1fccb30147d35fbaeb4916ba7b827ff3e chrome/browser/ui/webui/app_home/BUILD.gn',
  '0e50980239128750a48e136f729305671495df04cf43933ce4915b6034e41b59 chrome/browser/ui/webui/app_home/app_home_page_handler.cc',
  '3651e45600eb1ca1247822a0d2b5230fb2fce95462335cc97fc8b0f61cf286d5 chrome/browser/resources/app_home/app_item.ts',
  '835a3f5715327759181d45b530953964822a86a79c8243a02650d9cc4362299a chrome/browser/resources/app_home/BUILD.gn',
  '1f96c5eec751fba77f048600175eac0898e270567df602896870b4d7221ee4bc chrome/browser/web_applications/os_integration/os_integration_sub_manager.h',
  '5714d74d2b379ce6960a84471ee571d96808b6456fa9049b09aa82186959907e chrome/browser/web_applications/os_integration/web_app_shortcut.h',
  '5bc763f08107d0d6ed5f5288f8e9a47bc16df2d5833eb45c2a3d3b7a64ae22ed chrome/browser/web_applications/os_integration/shortcut_sub_manager.cc',
  'd062974e7c56d42ab52986b34453f856cda305d4296631bab4bf18ed56be0da7 ohos/adapter/web_app/web_app_adapter.h',
  '10ad5ccce44e4a846dae7690f353dfaffd944930b31ae8428fdb311aa072606c ohos/adapter/web_app/web_app_adapter.cc',
  'f1be2c4b9b5c9705880b62706d35e43f0020e1778c3d3266f24b2606b20f33ca chrome/browser/resources/app_home/shortcut_dialog.ts',
  'db64fb177f60d72637ec7138bd0b8f525bbaabd481030f16ef8ff828184ae9a8 chrome/browser/resources/app_home/shortcut_dialog.html.ts',
  '16564c691fd5f68bad16e4d3cc52631bfec2b4fa881c0fca17777ae2d48721c3 chrome/browser/resources/app_home/shortcut_dialog.css'
])
