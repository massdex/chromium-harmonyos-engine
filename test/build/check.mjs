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
const external = new SourceTextModule(readFileSync('src/build/external-links.mjs','utf8'))
const pins = new SourceTextModule(readFileSync('src/launcher/profile-pin.mjs','utf8'))
const removal = new SourceTextModule(readFileSync('src/shortcuts/removal.mjs','utf8'))
const catalogue = new SourceTextModule(readFileSync('src/widgets/catalogue.mjs','utf8'))
const launch = new SourceTextModule(readFileSync('src/widgets/launch.mjs','utf8'))
const title = new SourceTextModule(readFileSync('src/shortcuts/title-controls.mjs','utf8'))
const categories = new SourceTextModule(readFileSync('src/themes/categories.mjs','utf8'))
const theme_library = new SourceTextModule(readFileSync('src/themes/library.mjs','utf8'))
const theme_palettes = new SourceTextModule(readFileSync('src/themes/palettes.mjs','utf8'))
const theme_fields = new SourceTextModule(readFileSync('src/themes/fields.mjs','utf8'))
const theme_picker = new SourceTextModule(readFileSync('src/themes/picker.mjs','utf8'))
const theme_preferences = new SourceTextModule(readFileSync('src/themes/preferences.mjs','utf8'))
const theme_editor = new SourceTextModule(readFileSync('src/themes/editor.mjs','utf8'))
const theme_selection = new SourceTextModule(readFileSync('src/themes/selection.mjs','utf8'))
const theme_controls = new SourceTextModule(readFileSync('src/themes/controls.mjs','utf8'))
const theme_surfaces = new SourceTextModule(readFileSync('src/themes/surfaces.mjs','utf8'))
await mod.link(async specifier => {
  if (specifier === './palettes.mjs') return theme_palettes
  if (specifier === './fields.mjs') return theme_fields
  if (specifier === './picker.mjs') return theme_picker
  if (specifier === './categories.mjs') return categories
  if (specifier === './selection.mjs') return theme_selection
  if (specifier === './controls.mjs') return theme_controls
  if (specifier === '../themes/library.mjs') return theme_library
  if (specifier === '../themes/preferences.mjs') return theme_preferences
  if (specifier === '../themes/editor.mjs') return theme_editor
  if (specifier === '../themes/surfaces.mjs') return theme_surfaces
  if (specifier === '../widgets/catalogue.mjs') return catalogue
  if (specifier === '../widgets/launch.mjs') return launch
  if (specifier === './window.mjs') return desktop
  if (specifier === './external-links.mjs') return external
  if (specifier === '../launcher/profile-pin.mjs') return pins
  if (specifier === '../shortcuts/removal.mjs') return removal
  if (specifier === '../shortcuts/title-controls.mjs') return title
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
assert.deepEqual(Object.keys(external.namespace), ['patchExternalLinks'])
assert.deepEqual(Object.keys(pins.namespace), ['patchProfilePin'])
assert.deepEqual(Object.keys(removal.namespace), ['patchRemoval'])
assert.deepEqual(Object.keys(catalogue.namespace), ['patchWidgetCatalogue'])
assert.deepEqual(Object.getOwnPropertyNames(launch.namespace), ['widgetLaunch'])
assert.deepEqual(Object.keys(title.namespace), ['patchTitleControls'])
assert.deepEqual(Object.keys(categories.namespace), ['patchCategories'])
assert.deepEqual(Object.keys(theme_library.namespace), ['patchInstalledThemes'])
assert.deepEqual(Object.getOwnPropertyNames(theme_palettes.namespace), ['storage'])
assert.deepEqual(Object.getOwnPropertyNames(theme_fields.namespace), ['paletteFields'])
assert.deepEqual(Object.keys(theme_picker.namespace), ['patchColorPicker'])
assert.deepEqual(Object.keys(theme_preferences.namespace), ['patchWindowPreferences'])
assert.deepEqual(Object.keys(theme_editor.namespace), ['patchThemeEditor'])
assert.deepEqual(Object.keys(theme_selection.namespace), ['patchPageSelection'])
assert.deepEqual(Object.keys(theme_controls.namespace), ['patchPaletteProvider'])
assert.deepEqual(Object.keys(theme_surfaces.namespace), ['patchThemeSurfaces'])
assert.deepEqual(Object.keys(mod.namespace), [])
const workflow = readFileSync('.github/workflows/probe.yml','utf8')
const fallback = workflow.match(/format\('objects-[0-9a-f]{40}-\{0\}-(\d+)-\d+'/)
assert(fallback, 'Missing pinned build fallback')
assert(readFileSync('README.md','utf8').includes('fallback to run '+fallback[1]+' '),
       'README must name the workflow fallback run')
for (const file of ['build/harden.mjs','build/adapter.mjs','build/window.mjs',
                    'widgets/catalogue.mjs','widgets/launch.mjs',
                    'themes/categories.mjs','themes/editor.css',
                    'themes/fields.mjs','themes/palettes.mjs','themes/picker.mjs',
                    'themes/library.mjs','themes/preferences.mjs','themes/editor.mjs',
                    'themes/controls.mjs','themes/surfaces.mjs','themes/selection.mjs','themes/ohos_appearance.h',
                    'build/external-links.mjs','launcher/profile-pin.mjs',
                    'shortcuts/removal.mjs','shortcuts/title-controls.mjs',
                    'launcher/appearance.mjs',
                    'launcher/choices.ts','shortcuts/edit.mjs','shortcuts/install.mjs',
                    'shortcuts/grid.mjs','shortcuts/appearance.mjs',
                    'shortcuts/settings.mjs','shortcuts/shortcut_appearance.ts',
                    'shortcuts/shortcut_dialog.ts','shortcuts/shortcut_dialog.html.ts',
                    'shortcuts/shortcut_dialog.css']) {
  const sum = createHash('sha256').update(readFileSync('src/'+file)).digest('hex')
  assert(workflow.includes(sum + '  changes/' + file),file)
  assert(workflow.match(/for file in (build\/harden\.mjs .+); do/)[1].split(' ').includes(file),file)
}
assert(workflow.indexOf('node ../changes/build/harden.mjs') > workflow.indexOf('touch -d @'))
console.log('# Native build entry\n\nRun harden.mjs once in a clean patched source tree.\n')
for (const name of ['adapter','window','external-links']) {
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
  'd4659e82beeaff41ac52f54bbf3092f69b7ca8cf79bffc8306fadd5451d0b88d chrome/browser/ui/ohos/execute_command_singleton.h',
  '5568e0df7cb800182f26fef80b16ecadec3940935ea4fd9d9d282a0f420bc070 chrome/browser/ui/views/frame/browser_native_widget_aura_ohos.cc',
  'df699caf9b1a583e5764eb52f922d0efa8a7116c1866a379bece2baca448ad44 chrome/browser/ui/ohos/execute_command_singleton.cc',
  'c6cfa6f24b4aa9507ffcd2f1d678ae9c9ce71f66b2f9e16acffa14a75643bc29 chrome/browser/ui/views/frame/browser_frame_view_ohos.cc',
  '7733b61eb7a99e5c01386347190fd8af03f95b443540f5b7cd70afc6db8b46b5 chrome/browser/ui/views/web_apps/frame_toolbar/web_app_toolbar_button_container.cc',
  '5f4967bd8ba6f5610cb6f6948554f4b6048f733fd74d40ee7710f46306c46770 chrome/browser/ui/views/frame/browser_view.cc',
  '639a68bd8eac554b3a198283d9d64c716720d0bab44ba4660cdc74436b80be61 chrome/browser/ui/webui/settings/settings_manage_profile_handler.h',
  '42e123514ff2ea75ac4b1ec3199ffd4fd6c4e8c15d703d4585f7dab839955e16 chrome/browser/ui/webui/settings/settings_manage_profile_handler.cc',
  '5d28e76920ddd78f80639475a9d2a255d2bdd3813069207531d3cf8d6e059a39 chrome/browser/resources/settings/people_page/manage_profile.ts',
  'b0a2d9d37dac2147dac4acc15bc33d446d6f51e59fe6d1e6125d07110fee9545 chrome/browser/resources/settings/people_page/manage_profile.html.ts',
  '782e7b8386831bd05ed80f85f76edab385f0e0975454f476e8ef9fbda2e80e68 chrome/browser/chrome_browser_main.cc',
  'ed73103cd724b779e6b246d28c74bc7bb623bf77d18d6c6e132b0681aade60ab chrome/browser/ui/views/webauthn/authenticator_qr_centered_view.cc',
  '056aff90abcbcc2a5fa4fcaf6dedbff7064f28e57a9949793f4b935d716e3c0d chrome/browser/BUILD.gn',
  'b3751695869042139915b500b18e5dafc3e4d09079709f0caf87be4b5783c643 chrome/browser/enterprise/connectors/device_trust/device_trust_connector_service_factory.cc',
  '143ae503461f8313357425bcbb7bf685c145bb8205435c43f92b4bdb4394b429 chrome/chrome_paks.gni',
  'ad33bb6dd76b9f1b9b6b561b2f340b95054ceecd527fea94a606dff707531663 chrome/browser/chrome_browser_interface_binders_webui_parts_desktop.cc',
  '11d1f1bfcb209132df80134d7142052a90e3515d0f357dca8bd2498aa47846be chrome/browser/ui/webui/chrome_web_ui_configs.cc',
  '3bc31f65ec441f121dde7664026121060dfe9a4e4fd71e4d93b879b9bc1d1a0c chrome/browser/chrome_content_browser_client_navigation_throttles.cc',
  '010b4f0ccaf1115370f219ad5d7dd06232afebea4d88f2efa98c647e7ebdbf18 chrome/browser/ui/browser_ui_prefs.cc',
  '6670a342532474f62bdf383b558bf1c57c518a6e08ff205404499f0dafe77e51 chrome/browser/web_applications/os_integration/web_app_shortcut.cc',
  'a58268179fce1ca40182830289f09b4fd702c7b9bcff6e0b0e5142c4dd02299a components/safe_browsing/core/browser/db/sb_protocol_manager_util.cc',
  'f28d3201e5e833af5407734bc37ba6d7f6fdbb90240b791d3408a856361386c4 chrome/browser/web_applications/os_integration/web_app_shortcut_ohos.cc',
  '7f3af79088927d61d25db8de6ca21767f26a08808e942ef4f79cc8784a497f5c chrome/browser/ui/webui/app_home/app_home.mojom',
  '31142c1a394d34d9d6cfc245e2da65bdb4415aab3ae958e7a663dc73d150508b chrome/browser/ui/webui/app_home/app_home_page_handler.h',
  '23d0cf7d6b7399a88598a2ee0786200da1316947896c935214fa073185623a2a chrome/browser/ui/webui/app_home/BUILD.gn',
  'bc4124b10e51b809d5ccb1d7502d25c5afa767e9beed41fb0c29dbd1566cfff8 chrome/browser/ui/webui/app_home/app_home_page_handler.cc',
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
  '3becb01f9d0dc6418c9007058e5de8d58a6220a4fbd862b9e696e6ccb0ee28c7 chrome/browser/ui/web_applications/web_app_browser_controller.h',
  'c1d3bd0a76c7d152a4b328da0c7e80eac5693683af8bfc2b363af8b2d3537d52 chrome/browser/ui/web_applications/web_app_browser_controller.cc',
  'e13ca042d4c32e9abc99cee4a9057346cf2bdf76e3afcb09acabc33a5f428c48 chrome/browser/ui/web_applications/web_app_menu_model.h',
  '930f69a2a7620e1966c1bded0cb3fd51b2cae1da7bc3e23847463350c6764382 chrome/browser/ui/web_applications/web_app_menu_model.cc',
  'f85a1b07be88848807dcf4fdb05923573277e76dd4b982ac9cc3aa05bb259227 chrome/browser/ui/views/app_menu/action_app_menu_manager.cc',
  '24a114c0babbeb8500600279149b995dd4b8c6bb0202b8c59098124f0e4d8ddf chrome/browser/ui/web_applications/web_app_ui_manager_impl.h',
  'ba99834ee3610ba5b2f7066e193b7cbe2f545fd51c330a0a9b5e5f86cca33452 chrome/browser/ui/web_applications/web_app_ui_manager_impl.cc',
  '781cfb76e9f2abb69cdd985ffff772f1ca0b9265a50144cf62ad63e738b6eadb chrome/browser/ui/web_applications/web_app_dialogs.h',
  'a205298d5a3605291c9119bbc8a65f814d570dd122dd40a97b47ba1bff0360fd chrome/browser/ui/views/web_apps/web_app_uninstall_dialog_view.h',
  '5a20c32492ba20d728e3c4de30a64d47344bb71048fc8194fdc9d6bc57a1ded0 chrome/browser/ui/views/web_apps/web_app_uninstall_dialog_view.cc',
  'ac301b5e83040692a0160d2cff194aca737ff543a1e554e9db35bcde14dff5cd ohos/adapter/web_app/web_app_adapter.h',
  'dedd2139da8a8b3e37580d524602f5bdf7d1c6520023617bea681bab3a372031 ohos/adapter/web_app/web_app_adapter.cc',
  '9a3fb4b9e5fead388af851c34a0494fe3a521f9781af43897ed338198ed5d870 chrome/browser/ui/webui/settings/BUILD.gn',
  'c374669f3eaa7db8d0732c01f17c55dc35d5e7b1f10d7f1c9991c8e52f50e112 chrome/browser/ui/webui/settings/appearance_handler.h',
  'c808698af0f8e987782508b8ce549ab29cd85985030a272607e0da36e323e0c0 chrome/browser/ui/webui/settings/appearance_handler.cc',
  'c9cd2307d5c41360d9ab2ff14fb74bec018a6a1847da87553dc737b835eb9f7a chrome/browser/resources/settings/appearance_page/appearance_browser_proxy.ts',
  '4a5950a5c8ce876819b528e1730280a7a872497c14ee0d0e8728fea69e2b3b25 chrome/browser/resources/settings/appearance_page/appearance_page.ts',
  '08cf233199c1d80c78fb3155f4f1f837d5f3f705d778d33a1536c2306b596cc7 chrome/browser/resources/settings/appearance_page/appearance_page.html.ts',
  '5b9eda8094edc6d9d8b1e07ead0560e59de80f77ee67a0144d7513911ad1e028 chrome/browser/resources/settings/appearance_page/appearance_page.css',
  '01c2dfdde36f3287798b9709b04a4766282906685f2e30124272ac28eccdc967 chrome/browser/extensions/api/settings_private/prefs_util.cc',
  '84353237c47364ca167a5269373a35474166971083a0455182a9e8e4e5add74b chrome/browser/ui/views/web_apps/frame_toolbar/web_app_frame_toolbar_view.h',
  '52745c8c33d3c2118d3172f2fa759498e4cb920902abada938f610c34eeb85d0 chrome/browser/ui/views/web_apps/frame_toolbar/web_app_frame_toolbar_view.cc',
  '9eb42ab900ada1b99914728d1c7f8cabe7dc9e26af52c1f738c1920e2674e8fd chrome/browser/themes/theme_service.cc',
  '7a6833dca8b4df67fc58046f2139e643451ef7f759e9f4db17c0390afe7529fd chrome/browser/ui/webui/side_panel/customize_chrome/customize_chrome.mojom',
  '0107e5037c76d91093ea5b8e197219f2325cc7a5fbd635f7504883db224707c3 chrome/browser/ui/webui/side_panel/customize_chrome/customize_chrome_page_handler.h',
  '61fe37c1ab353712fe3c0afe8fd6f3da57508af4da050f3d25a5638558c0b9c6 chrome/browser/ui/webui/side_panel/customize_chrome/customize_chrome_page_handler.cc',
  '26d5d843d7156251a65a6f7a0663336ea6cd32b05b5cbee2e399b7fe836507ea chrome/browser/resources/side_panel/customize_chrome/categories.ts',
  'bb52292cd98736679d31df5533510dcd3166da5ee75786d85686a6deef181096 chrome/browser/resources/side_panel/customize_chrome/categories.html.ts',
  '9171a329f9d5917121f5a6a30d42b466ef30b961b6d040e18c28b0383b2e742f chrome/browser/resources/side_panel/customize_chrome/categories.css',
  '752a0953d764d422e06afbc69d1edbe389fc04052c298c2ed7d771ff63e23f2e chrome/browser/themes/BUILD.gn',
  '7c8e57e4565862743a584658124e111d7bcb4789216761a8b53c4614c9ea5c7b chrome/browser/ui/webui/side_panel/customize_chrome/customize_chrome_ui.cc',
  'e27d234bbfbb8f9f6802844e0efaf17dc2abe40813367bcdd8b4d2df87c18efb chrome/browser/ui/webui/cr_components/theme_color_picker/theme_color_picker_handler.cc',
  '942bb77dd884501176c75c7fe0f22f152ee7a1e62d344a90751278d8dece1cb7 ui/webui/resources/cr_components/theme_color_picker/theme_color_picker.html.ts',
  'ac9b6cba6705fba03545abe56cdf2b9cecdbfce51ece28776a9b8d3feb376a58 ui/webui/resources/cr_components/theme_color_picker/theme_color_picker.css',
  '19a47e5bc83a840b8751addb319f021899a4c8a8ce44506d6239eaeb2c1a6084 ui/webui/resources/cr_components/theme_color_picker/theme_hue_slider_dialog.css',
  '3dd2bb1c4855669ee025d589517c89fc1f2fc3524d82852e13296ca6d72ba8a0 ui/webui/resources/cr_components/theme_color_picker/theme_hue_slider_dialog.html.ts',
  '8a6ff4686cdce6cf45bb247d523349d5ee65ea606affd2e9213272c997f77112 ui/webui/resources/cr_components/theme_color_picker/theme_hue_slider_dialog.ts',
  'fa2f7f5026c378629ccd28b67e4da19b5664137a801d4c18cc378f7a226624dd ui/webui/resources/cr_components/theme_color_picker/theme_color_picker.ts',
  '485d583b1581df1b9b70d50fa3c2e17f1bf7a0401298f6e8df8547b6b649086b chrome/browser/resources/side_panel/customize_chrome/appearance.ts',
  'd2ce185e41c31811ba0620a21783ee2a89db8c754a0a5f8e1ff8c171cb769164 chrome/browser/resources/side_panel/customize_chrome/appearance.html.ts',
  'bf20e2f3f680237f397df22e2a33984c8217df514f797ca51372217335d9c9da chrome/browser/resources/side_panel/customize_chrome/appearance.css',
  '5a2e65c41055559c2dc260a41a7e87c599fdb3301c1d43037a48852dd8638eb0 chrome/browser/renderer_preferences_util.cc',
  'f271d87a6294dbf89785e5b8fb0d6af12f0b3cce801d1b71087f4f305bd198e0 third_party/blink/public/common/renderer_preferences/renderer_preferences.h',
  '51cc75370995e8402b6825b6652cee45149169afc7056dcc9376bfeffd973d14 third_party/blink/public/mojom/renderer_preferences.mojom',
  '1412044efba8d6c2f220cafc938bd172bafac916eb1b75b892d26f1ca4492cac third_party/blink/public/common/renderer_preferences/renderer_preferences_mojom_traits.h',
  '93bbc4532c1cf0d75a2679a207d55fbb56605a623ad0e03f44184a25b00029fe third_party/blink/common/renderer_preferences/renderer_preferences_mojom_traits.cc',
  'b55bd909a7424871461b3f9253a1fd4c1fa04aae11d049c683681057b7f15dbd third_party/blink/renderer/core/layout/layout_theme_ohos.h',
  'c3652f515553e61ff1f60e28191211684f7a5f8aae91133d3a29a79b1db667ec third_party/blink/renderer/core/exported/web_view_impl.cc',
  'd134d30a6ae2d471b3edd6c20103ce669452139d18cfbf9668f6c97635596081 third_party/blink/renderer/core/layout/layout_theme.cc',
  'bf4d5d25a1a530784c5cc6a07eb4a322e1a6b13401ec5015de5658352c07e1e2 ui/color/color_provider_key.h',
  '3cece86c78fb478043ae9e702591f76e18d9d7baf3dd3cec7877a6e7dbba5cbf ui/color/color_provider_key.cc',
  '9c2c887d9d79e118543245fad6ef182e7dc601de78587eb8257c13c507304c2b ui/color/color_provider.h',
  '8a76b29bbf2c41894d23a895f4fd5ffa27a4c34943568c1dd8b992dc7a8de5b3 chrome/browser/ui/color/BUILD.gn',
  '3b4ec2d5524eb54f82c11aba5a5690c663e2dd8b1fe2b6311df5eeeeb88208d1 chrome/browser/ui/color/chrome_color_mixers.cc',
  'c5992481feb3dbebc776d25bae07d7257fb56edb094eab7eac4e6c924be63d30 chrome/browser/themes/theme_service.h',
  'd5e117c5dbe322e42da7de11d90e5719a98cc9ecc1aa9e6b2e66dad997b63201 chrome/browser/devtools/devtools_ui_bindings.h',
  'd6b4e8d1b3c8b0b4cd0b254c8367bf8aa78dae9f7e23a91a1bbc5abfa8ce73f8 chrome/browser/devtools/devtools_ui_bindings.cc',
  'af0b6e3e98accf52ad9b35e15160e9069db90e9a6bf25cbff068b2a723ac0bd6 chrome/browser/ui/webui/theme_source.cc',
  'ebc9486797d0e934d55385789ad583674958fa902c2b10e2af15bb58889bcf13 chrome/browser/ui/webui/theme_colors_source_manager.cc',
  '633b60f93d39a924f203c0c72a3a68f2dcaa4f6b5a2e5e07b2b076453e464355 chrome/browser/ui/webui/new_tab_page/new_tab_page_handler.cc',
  '9b35ce3619da9a891f45c91354db075733ea7365a69f564834c738bb25ba31c6 chrome/browser/ui/views/frame/browser_widget.cc',
  'cfa7d03fb150c414833df32dba0b7c54294cca18ac9472a58cad175b60542caa chrome/browser/ui/web_applications/app_browser_controller.h',
  '6d08350535daf409a793ab96b1b98895f428476ada160a8b12ec9ed6589a65a2 chrome/browser/ui/web_applications/app_browser_controller.cc',
  'a55320cab71a072aa5320d07a7648c25d4e1fccb0ba3b209b44f96cdfe2ee657 chrome/browser/themes/ohos_appearance.h',
  'cea00dea5c5cb7e0c05f5678438cf172f9e9695b1340fe2ca8ce9ea3a6a398c6 chrome/browser/resources/app_home/shortcut_appearance.ts',
  '988db1311ce3bd01f0326092651bbc93c1db1facaeaf0e38099929d52cb5d79e chrome/browser/resources/app_home/shortcut_dialog.ts',
  '8ea5d80cf95d9a0a0574bcba5233a79c6ce238eaf5f92fe603adc043eed15069 chrome/browser/resources/app_home/shortcut_dialog.html.ts',
  '3ba60733ac962ebe4f448e116a2cabe2408ede7a878e683d65dd26355e665d06 chrome/browser/resources/app_home/shortcut_dialog.css',
  'cea00dea5c5cb7e0c05f5678438cf172f9e9695b1340fe2ca8ce9ea3a6a398c6 chrome/browser/resources/app_settings/shortcut_appearance.ts'
])

// The workflow may reuse this selection group only while its exact paths and
// outputs still belong to the checked renderer implementation.
const edits = check.trim().split('\n')
const selection = edits.filter(row => / (?:chrome\/browser\/renderer_preferences_util\.cc|third_party\/blink\/.*(?:renderer_preferences|layout_theme\.cc|layout_theme_ohos\.h|web_view_impl))/.test(row))
const stamp = workflow.match(/sed -n '(\d+),(\d+)p' edits\.sha256 > selection-edits\.sha256\s+stamp_verified_edits selection-edits\.sha256 (\d+) ([a-f0-9]{64})/)
assert(stamp, 'Missing verified selection group')
assert.equal(selection.length, 8)
assert.deepEqual(edits.slice(+stamp[1]-1, +stamp[2]), selection)
assert.equal(Number(stamp[3]), 1798785529)
assert.equal(stamp[4],createHash('sha256').update(selection.join('\n')+'\n').digest('hex'))
