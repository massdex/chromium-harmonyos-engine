// Node 22+ and a clean ported Chromium checkout as working directory.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { patchInstalledThemes } from '../themes/library.mjs'
import { patchWindowPreferences } from '../themes/preferences.mjs'
import { patchThemeEditor } from '../themes/editor.mjs'
import { patchThemeSurfaces } from '../themes/surfaces.mjs'
import { patchWidgetCatalogue } from '../widgets/catalogue.mjs'
import { patchAdapter } from './adapter.mjs'
import { patchDesktopWindows } from './window.mjs'
import { patchExternalLinks } from './external-links.mjs'
import { patchProfilePin } from '../launcher/profile-pin.mjs'
import { patchRemoval } from '../shortcuts/removal.mjs'
import { patchTitleControls } from '../shortcuts/title-controls.mjs'
import { installLauncherSettings } from '../launcher/appearance.mjs'
import { installShortcutEditor } from '../shortcuts/edit.mjs'

const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const pending = new Map()

/** Stage edits only when every pinned input and replacement matches once. */
function stage(path, digest, edits) {
  // Every contributor pins the clean port. Apply its edits to the cumulative text.
  const original = readFileSync(path, 'utf8')
  assert.equal(sha(original), digest, path)
  let text = pending.get(path) ?? original
  for (const [before, after] of edits) {
    assert.equal(text.split(before).length, 2, path)
    text = text.replace(before, () => after)
  }
  pending.set(path, text)
}

// Finish OHOS system font discovery before the renderer stops opening files.
stage('content/renderer/renderer_main.cc', '68f076ef228aad9d74643fb24181f3aa0433c4b9c49e6bffd490b07b4138c283', [
  ['#if !BUILDFLAG(IS_WIN) && !BUILDFLAG(IS_LINUX) && !BUILDFLAG(IS_CHROMEOS)',
   `#if BUILDFLAG(IS_OHOS)
  skia::DefaultFontMgr();
#elif !BUILDFLAG(IS_WIN) && !BUILDFLAG(IS_LINUX) && !BUILDFLAG(IS_CHROMEOS)`]
])

stage('build/config/ohos/config.gni', 'e694f8ce119c0dd53cf050e3e9c9d58a02a67d0ecab2412094ca1d7618971216', [
  ['isolated_level = 0', 'isolated_level = 1']
])

stage('ohos/adapter/multiprocess/child_process_manager.cc', '6d5de2109e8264a19c482898d1b6fdb0ab26ccf7d5ab90c95eb456fd9e0b823a', [
  [' fallback to normal process.', ' refusing isolated launch.'],
  ['is_isolated = false;', 'return kInvalidPid;'],
  ['  child_pid = StartLegacyChildProcess(commands, fds_to_remap);',
   '  if (is_isolated) return kInvalidPid;\n  child_pid = StartLegacyChildProcess(commands, fds_to_remap);'],
  ['} else if (native_api_.SupportsStartChildProcess()) {',
   '} else if (!is_isolated && native_api_.SupportsStartChildProcess()) {'],
  ['entry_point.c_str(), process_name.c_str(), is_isolated, err);',
   `entry_point.c_str(), process_name.c_str(), is_isolated, err);
    if (is_isolated) return kInvalidPid;
  }
  if (is_isolated &&
      OH_Ability_ChildProcessConfigs_SetIsolationUid(configs, true) != NCP_NO_ERROR) {
    return kInvalidPid;`]
])

const evaluate = 'ResultExpr RendererProcessPolicy::EvaluateSyscall(int sysno) const {'
stage('sandbox/policy/linux/bpf_renderer_policy_linux.cc', '23811e68631e7252191bec420d297bcc8070448f6769984c83a39c0063e2749e', [
  ['#include <errno.h>', '#include <errno.h>\n#include <linux/sched.h>'],
  [evaluate, evaluate + `
#if BUILDFLAG(IS_OHOS) && defined(__aarch64__)
  switch (sysno) {
    case __NR_execve:
    case __NR_execveat:
    case __NR_ptrace:
    case __NR_process_vm_readv:
    case __NR_process_vm_writev:
    case __NR_connect:
    case __NR_openat:
      return Error(EPERM);
    case __NR_clone: {
      // OpenHarmony musl pthread_create uses CLONE_DETACHED as well.
      constexpr uint64_t kOhosThreadFlags =
          CLONE_VM | CLONE_FS | CLONE_FILES | CLONE_SIGHAND | CLONE_THREAD |
          CLONE_SYSVSEM | CLONE_SETTLS | CLONE_PARENT_SETTID |
          CLONE_CHILD_CLEARTID | CLONE_DETACHED;
      const Arg<uint64_t> flags(0);
      return If(flags == kOhosThreadFlags, Allow()).Else(Error(EPERM));
    }
#if defined(__NR_clone3)
    case __NR_clone3:
      return Error(ENOSYS);
#endif
    default:
      break;
  }
#endif`],
  ['.Default(BPFBasePolicy::EvaluateSyscall(sysno));',
   `#if BUILDFLAG(IS_OHOS)
          .Cases({PR_GET_NAME, PR_SET_NAME, PR_GET_DUMPABLE}, Allow())
          .Default(Error(EPERM));
#else
          .Default(BPFBasePolicy::EvaluateSyscall(sysno));
#endif`]
])

// OHOS uses the Linux procfs iterator, including its new constructor.
const procfs = '#if BUILDFLAG(IS_LINUX) || BUILDFLAG(IS_CHROMEOS) || BUILDFLAG(IS_ANDROID)'
stage('base/process/process_iterator.h', '1725e27218c272275fe00ac94290985558d51ed9507b4d3aa6e884b9e62734d8',
  ['  // Iterates over', '  const FilePath procfs_dir_path_;'].map(next => [
    procfs + '\n' + next, procfs + ' || BUILDFLAG(IS_OHOS)\n' + next
  ]))

// MemorySample now declares this member on every platform.
stage('base/memory/available_memory_monitor.h', '8451b026e0735ef3693d52f7e1a18c1a259bf87de40db185f619c0ad19b6f0f6', [
  [`#if BUILDFLAG(IS_OHOS)
    // Physical memory capacity from the same sample as the available bytes.
    base::ByteSize total_physical_bytes;
#endif
`, '']
])

// Construct trust values at use time, retaining the port's certificate rules.
stage('net/cert/internal/trust_store_ohos.cc', '853a8c0fc824d1e78bbc229cc6c42889aa42e43fdf0b071d3738cad182044f92', [
  ['constexpr bssl::CertificateTrust kRootCertTrust =', 'static bssl::CertificateTrust RootCertTrust() {\n  return'],
  ['.WithRequireLeafSelfSigned();\n\n// Applicatioin', '.WithRequireLeafSelfSigned();\n}\n\n// Applicatioin'],
  ['constexpr bssl::CertificateTrust kUserTrust =', 'static bssl::CertificateTrust UserTrust() {\n  return'],
  ['ForTrustedLeaf().WithRequireLeafSelfSigned();', 'ForTrustedLeaf().WithRequireLeafSelfSigned();\n}']
])
const trust = 'net/cert/internal/trust_store_ohos.cc'
pending.set(trust, pending.get(trust).replaceAll('kRootCertTrust', 'RootCertTrust()')
  .replaceAll('kUserTrust', 'UserTrust()'))

// 159 removed the first-run migration path. Preserve reset checks.
stage('services/preferences/tracked/pref_hash_filter.cc', '3352796958dc4f00729757996ce6b5f140f5fcdc1e46e92933a7899266c3b832', [
  ['Keep migration and any possible reset', 'Keep any possible reset'],
  ['job && migrated_paths_.empty() && already_reset_paths.empty()', 'job && already_reset_paths.empty()']
])

// 159 reserves 10 for Android Desktop. Keep OHOS distinct in study filters.
stage('components/variations/proto/study.proto', '5317e74ae69626458471ff3005b695ee1952aacbb8d9568cae9bc8660b78aee2', [
  ['// Downstream OHOS platform; retain its existing wire value.\n    PLATFORM_OHOS = 10;',
   '// Downstream OHOS platform.\n    PLATFORM_OHOS = 11;']
])

// Match the Linux desktop width in both halves of the WebUI toolbar.
stage('chrome/browser/resources/webui_toolbar/location_bar.ts', '578cee08d4d723f983f2cb4cf300603242c2733e17693160a5c72f0528049302', [
  ['<if expr="is_linux">', '<if expr="is_linux or is_ohos">']
])
stage('chrome/browser/ui/views/location_bar/webui_location_bar.cc', 'e3e8d9aaf044347b6134cde9bd0242f60aa1cddc6742f8559f731c351ec0a441', [
  ['#elif BUILDFLAG(IS_LINUX)\n  constexpr int kPreferredWidth = 358;',
   '#elif BUILDFLAG(IS_LINUX) || BUILDFLAG(IS_OHOS)\n  constexpr int kPreferredWidth = 358;']
])

stage('base/process/process_handle.h', 'da4750b42f3a3fa1c6119f51bbfba330d112073ffccfcedded0cebad92d26f7d', [
  ['#if BUILDFLAG(IS_LINUX) || BUILDFLAG(IS_CHROMEOS) || BUILDFLAG(IS_ANDROID)', '#if BUILDFLAG(IS_LINUX) || BUILDFLAG(IS_CHROMEOS) || BUILDFLAG(IS_ANDROID) || BUILDFLAG(IS_OHOS)']
])

stage('base/allocator/partition_allocator/src/partition_alloc/partition_tls.h', '0dd02678f8a158b2d6637fc1e8bd3030307d335da1b2ee59cfef92ecf2b78e32', [
  ['    1392 +', `    // OHOS embeds a POSIX mutex instead of the Linux futex word.
#if PA_BUILDFLAG(IS_OHOS)
    sizeof(pthread_mutex_t) +
#endif
    1392 +`]
])

stage('media/capture/video/ohos/ohos_capture_delegate.cc', '807cba97cd303e6934a23d5a50e9cf3e3e064d714625fc02587e15ddc771c1a7', [
  [`RotateAndBlobify(
          data.data(), base::checked_cast<uint32_t>(data.size()), format,
          rotation);`, 'RotateAndBlobify(data, format, rotation);']
])

stage('media/gpu/ohos/video_frame_factory_impl.h', '574a6ca61eb00acbe5355514914467450248342270f23057d4293ac414168a2c', [
  [`      bool video_frame_copy_required,
`, ''],
  [`  bool video_frame_copy_required_ = true;

`, '']
])

stage('media/gpu/ohos/video_frame_factory_impl.cc', 'eba2905c3d6e44d000260442945f47ef4f27756bf6a961c954c8f8c6caa841d9', [
  ['pixel_format, video_frame_copy_required_, gpu_task_runner_', 'pixel_format, gpu_task_runner_'],
  [`    bool video_frame_copy_required,
`, ''],
  [`  frame->metadata().copy_required = video_frame_copy_required;
`, '']
])

stage('third_party/blink/renderer/core/layout/layout_theme_ohos.cc', '71f299c713464ba4a63c1803203ab5509458e80ff12a13cd427fade85e36a57c', [
  ['#include "third_party/blink/public/mojom/frame/color_scheme.mojom-blink.h"', `#include "base/no_destructor.h"
#include "third_party/blink/public/mojom/frame/color_scheme.mojom-blink.h"`],
  [`  DEFINE_STATIC_REF(LayoutTheme, layout_theme, (LayoutThemeOhos::Create()));
  return *layout_theme;`, `  static const base::NoDestructor<scoped_refptr<LayoutTheme>> layout_theme(
      LayoutThemeOhos::Create());
  return **layout_theme;`]
])

stage('media/filters/ohos/ohos_audio_decoder.cc', 'ab1137d1174306764f0e2d4921f6e8c6c634a635c13eddb20f7b0edd042d6b59', [
  ['  frame_count = out.size_ / bytes_per_frame;', `  if (out.size_ > out.data_.size() || out.size_ % bytes_per_frame != 0) {
    return false;
  }
  frame_count = out.size_ / bytes_per_frame;`],
  [`  // channel_data is a AudioBufferMemoryPool and memcpy should not have problem
  memcpy(audio_buffer->channel_data()[0], out.data_.data(), out.size_);`, '  audio_buffer->interleaved_data().copy_from(base::span(out.data_).first(out.size_));']
])

stage('content/browser/eye_dropper_chooser_impl.cc', 'f5475d95f1db16689f08cdd7dc662f2a1ee05f2bc0a50e0a2bd961ecf7c473a2', [
  ['  new EyeDropperChooserImpl(*render_frame_host, std::move(receiver));', `  base::MakeSelfDeleting<EyeDropperChooserImpl>(*render_frame_host,
                                                std::move(receiver));`]
])

stage('content/browser/BUILD.gn', '719cafa0c581bc25e9e84a0a9137eeabd5f8b1fea48afa7209225b540612a48c', [
  [`      "memory/swap_metrics_driver_impl_ohos.cc",
      "memory/swap_metrics_driver_impl_ohos.h",
`, '']
])

stage('chrome/browser/media/ohos/cdm/media_drm_storage_factory.cc', 'c4d7bceba3998136778277642da0aa22c0e35709116f16d3ded0a2f5481475b1', [
  ['new cdm::MediaDrmStorageImpl(', 'base::MakeSelfDeleting<cdm::MediaDrmStorageImpl>(']
])

stage('chrome/browser/ui/views/toolbar/history_bookmarks_bubble_view.cc', 'ef932c5b8be61fc44e9b4dc81a92c8ba32664b42106cbca60c51289dc8f251b3', [
  ['WindowOpenDisposition::CURRENT_TAB', 'WindowOpenDisposition::kCurrentTab'],
  ['WindowOpenDisposition::NEW_FOREGROUND_TAB', 'WindowOpenDisposition::kNewForegroundTab']
])

patchDesktopWindows(stage)
patchProfilePin(stage)
patchExternalLinks(stage)

stage('chrome/browser/ui/views/webauthn/authenticator_qr_centered_view.cc', '76931e4eb7b9433d76c857a7b2b7889564d088cd1af6cfb1d52535191f74352e', [
  ['gfx::Size(qr_size + qr_margin, qr_size + qr_margin)', 'gfx::Size(kQrCodeImageSize + kQrCodeMargin, kQrCodeImageSize + kQrCodeMargin)']
])

/** Move a pinned desktop block into the adjacent guard that includes OHOS. */
function moveBefore(block, anchor) {
  return [[block, ''], [anchor, block + anchor]]
}

// The shared desktop entry verifies the file before calling the OHOS adapter.
// App Home and App Settings already build for OHOS. Match the binder deps.
stage('chrome/browser/BUILD.gn', 'ecca035c78c1eea7d24482419ad48026d558b6f97286763916d8f53c6ac2ffb6', [
  ['      "//components/os_crypt/async/browser:posix_key_provider",', `      "//chrome/browser/lifetime:termination_notification",
      "//components/constrained_window",
      "//components/os_crypt/async/browser:posix_key_provider",`],
  ['      "platform_util_ohos.cc",', '      "platform_util.cc",\n      "platform_util_ohos.cc",'],
  ...moveBefore(`        "//chrome/browser/ui/webui/app_home",
        "//chrome/browser/ui/webui/app_home:mojo_bindings",
        "//chrome/browser/ui/webui/app_settings",
`, '        "//chrome/browser/ui/webui/intro",')
])

// The desktop controller returns nullptr on OHOS. Keep policy service
// creation intact, attaching the observer only when its provider exists.
stage('chrome/browser/enterprise/connectors/device_trust/device_trust_connector_service_factory.cc', '0d1d9b4a8d7e1b57a43bf1bb9934ea7744a50fef7a399979b70613b22ba1001f', [
  ['->GetDeviceTrustKeyManager();', `->GetDeviceTrustKeyManager();
#if BUILDFLAG(IS_OHOS)
    if (!key_manager) {
      return service;
    }
#endif`]
])

// The port builds the history opt-in controller and its Mojo bindings, but
// omits the page that completes profile creation from the OHOS runtime.
const desktopPages = ['app_home', 'app_settings', 'signin/history_sync_optin']
const packAnchor = '    if (enable_dice_support || is_chromeos) {\n      sources += [ "$root_gen_dir/chrome/batch_upload_resources.pak" ]'
stage('chrome/chrome_paks.gni', '88f4e5d0102780563bca0ed3fe5323c986a7add80cdf39e96a48a9f5175bd634', [
  [packAnchor, '    if (is_ohos) {\n' + desktopPages.map(page =>
    `      sources += [ "$root_gen_dir/chrome/${page.replaceAll('/', '_')}_resources.pak" ]\n` +
    `      deps += [ "//chrome/browser/resources/${page}:resources" ]\n`
  ).join('') + '    }\n\n' + packAnchor]
])

stage('chrome/browser/chrome_browser_interface_binders_webui_parts_desktop.cc', 'c61e98fa6d572fbafa79810dd9fce6f27ed94a5d420640d61bd680d761135504', [
  ...moveBefore(`#include "chrome/browser/ui/webui/app_home/app_home.mojom.h"  // nogncheck
#include "chrome/browser/ui/webui/app_home/app_home_ui.h"  // nogncheck
#include "chrome/browser/ui/webui/app_settings/web_app_settings_ui.h"  // nogncheck
`, '// The intro Mojo targets also exist on ChromeOS;'),
  ...moveBefore(`  RegisterWebUIControllerInterfaceBinder<::app_home::mojom::PageHandlerFactory,
                                         webapps::AppHomeUI>(map);
`, '  RegisterWebUIControllerInterfaceBinder<\n      history_sync_optin::mojom::PageHandlerFactory,'),
  ...moveBefore(`  RegisterWebUIControllerInterfaceBinder<
      app_management::mojom::PageHandlerFactory, WebAppSettingsUI>(map);

`, '  RegisterWebUIControllerInterfaceBinder<\n      history_sync_optin::mojom::PageHandlerFactory,'),
  ['app_management::mojom::PageHandlerFactory, WebAppSettingsUI>(map);',
   `app_management::mojom::PageHandlerFactory, WebAppSettingsUI>(map);
#if BUILDFLAG(IS_OHOS)
  RegisterWebUIControllerInterfaceBinder<
      app_management::mojom::LocalAppAppearance, WebAppSettingsUI>(map);
#endif`]
])

stage('chrome/browser/ui/webui/chrome_web_ui_configs.cc', 'e9d6a7f9822ad7bf395b89911d4294b3cedb52a63db41e6508f76df85bcf1829', [
  ...moveBefore('#include "chrome/browser/ui/webui/app_settings/web_app_settings_ui.h"\n',
                '#include "chrome/browser/ui/webui/signin/history_sync_optin/history_sync_optin_ui.h"'),
  ...moveBefore('  map.AddWebUIConfig(std::make_unique<WebAppSettingsUIConfig>());\n',
                '  map.AddWebUIConfig(std::make_unique<HistorySyncOptinUIConfig>());')
])

// Validate the installed web app and profile before serving app settings.
const desktop = '#if BUILDFLAG(IS_LINUX) || BUILDFLAG(IS_MAC) || BUILDFLAG(IS_WIN)'
stage('chrome/browser/chrome_content_browser_client_navigation_throttles.cc', '82cbc6c3fd4416605e6ed8f8ef82ca1c264cfdc2b6dd04007b3d42f551292f26', [
  ['#include "chrome/browser/ui/webui/app_settings/web_app_settings_navigation_throttle.h"\n#endif  // BUILDFLAG(IS_LINUX) || BUILDFLAG(IS_MAC) || BUILDFLAG(IS_WIN)',
   '#endif\n\n' + desktop + ' || BUILDFLAG(IS_OHOS)\n#include "chrome/browser/ui/webui/app_settings/web_app_settings_navigation_throttle.h"\n#endif'],
  [desktop + '\n  WebAppSettingsNavigationThrottle::MaybeCreateAndAdd(registry);',
   desktop + ' || BUILDFLAG(IS_OHOS)\n  WebAppSettingsNavigationThrottle::MaybeCreateAndAdd(registry);\n#endif\n' + desktop]
])

// The desktop profile picker reads badge and label preferences when sign-in
// finishes. Enable both original registration blocks without changing defaults.
const badgePrefs = [
  ['kEnterpriseCustomLabelForBrowser', 'prefs::kNTPFooterManagementNoticeEnabled, true);'],
  ['kEnterpriseLogoUrlForProfile', 'prefs::kEnterpriseProfileBadgeToolbarSettings,\n                                0);']
]
stage('chrome/browser/ui/browser_ui_prefs.cc', 'ee729a1902d9e3c2e4fcd2309d2ad0dbd958f22e6729d58a0c02158a1743145b',
  badgePrefs.flatMap(([first, last]) => {
    const line = '\n  registry->RegisterStringPref(prefs::' + first + ','
    return [
      [desktop + line, desktop + ' || BUILDFLAG(IS_OHOS)' + line],
      [last + '\n' + desktop.replace('#if ', '#endif  // '), last + '\n#endif']
    ]
  }))

// StoreKit pins one PNG under 100 KB. Chromium generates 128px icons,
// large enough for the Fold's 100px desktop tile even at 1x image scale.
stage('chrome/browser/web_applications/os_integration/web_app_shortcut.cc', 'ed289bc89c1e437179f7b7bd5df97a530367d40083355561eab07f15e1d51aae', [
  ['#else\n  static constexpr int kDesiredIconSizesForShortcut[] = {32};',
   `#elif BUILDFLAG(IS_OHOS)
  static constexpr int kDesiredIconSizesForShortcut[] = {128};
  return kDesiredIconSizesForShortcut;
#else
  static constexpr int kDesiredIconSizesForShortcut[] = {32};`]
])

// OHOS uses the desktop database and list set. The final upstream fallback
// is Android, which asks the update service for mobile list identifiers.
stage('components/safe_browsing/core/browser/db/sb_protocol_manager_util.cc', '8ea98f7b3bc757c64d7654341a8c8f0a54ecae25db8cca754bf9ac73e9112b4d', [
  ['#elif BUILDFLAG(IS_LINUX) || BUILDFLAG(IS_CHROMEOS)\n  return LINUX_PLATFORM;',
   '#elif BUILDFLAG(IS_LINUX) || BUILDFLAG(IS_CHROMEOS) || BUILDFLAG(IS_OHOS)\n  return LINUX_PLATFORM;']
])

// StoreKit takes one foreground file. Keep opaque artwork intact.
// Fit transparent artwork inside 80% of the tile, with contrast for pale logos.
// Pass the final image to the original checksum and persistence path.
stage('chrome/browser/web_applications/os_integration/web_app_shortcut_ohos.cc', '408dffd7729526e34ee00dd52094419a519acbab32e8058a978138612ed11d83', [
  ['#include "base/files/file_enumerator.h"', `#include "base/base64.h"
#include "base/files/file_enumerator.h"`],
  ['icon_file.value(), "", shortcut_info.open_as_window};',
   'icon_file.value(), "", shortcut_info.open_as_window, shortcut_info.shortcut_style};'],
  ['#include "ui/gfx/image/image_family.h"', `#include "ui/gfx/color_analysis.h"
#include "ui/gfx/color_utils.h"
#include "ui/gfx/geometry/size_f.h"
#include "ui/gfx/image/image_family.h"
#include "ui/gfx/image/image_skia.h"
#include "ui/gfx/image/image_skia_operations.h"`],
  ['      // If the bitmap could not be encoded to PNG format, skip it.\n', ''],
  ['      continue;\n    }\n    if (!base::WriteFile(icon_file, *png_data))',
   '      return false;\n    }\n    if (!base::WriteFile(icon_file, *png_data))'],
  ['void CreatePlatformShortcuts(', `namespace {

gfx::ImageFamily MakeShortcutTile(const gfx::ImageFamily& favicon) {
  const int side = GetDesiredIconSizesForShortcut().back();
  gfx::ImageFamily tile;
  const gfx::Image* icon = favicon.GetBest(side, side);
  if (icon && !icon->IsEmpty()) {
    const SkBitmap bitmap = icon->AsBitmap();
    if (bitmap.pixmap().computeIsOpaque()) {
      tile.Add(favicon.CreateExact(side, side));
    } else {
      const int inner = side * 4 / 5;
      const auto logo = favicon.CreateExact(inner, inner);
      const SkColor dominant = color_utils::CalculateKMeanColorOfBitmap(bitmap);
      const bool pale = color_utils::GetContrastRatio(dominant, SK_ColorWHITE) <
                        color_utils::kMinimumVisibleContrastRatio;
      tile.Add(gfx::ImageSkiaOperations::CreateImageWithRoundRectBackground(
          gfx::SizeF(side, side), 0, pale ? SK_ColorDKGRAY : SK_ColorWHITE,
          logo.AsImageSkia()));
    }
  }
  return tile;
}

}  // namespace

GURL GetShortcutTilePreview(const gfx::ImageFamily& favicon) {
  const gfx::ImageFamily tile = MakeShortcutTile(favicon);
  if (tile.empty()) {
    return GURL();
  }
  const auto png = tile.begin()->As1xPNGBytes();
  if (!png || !png->size()) {
    return GURL();
  }
  return GURL("data:image/png;base64," + base::Base64Encode(*png));
}

void CreatePlatformShortcuts(`],
  ['  if (!CheckAndSaveIcon(icon_file, shortcut_info.favicon)) {',
   `  const gfx::ImageFamily tile = MakeShortcutTile(shortcut_info.favicon);
  if (tile.empty() || !CheckAndSaveIcon(icon_file, tile)) {`]
])

installShortcutEditor(stage)
patchRemoval(stage)
patchAdapter(stage)
installLauncherSettings(stage, readFileSync(new URL('../launcher/choices.ts', import.meta.url), 'utf8'))
patchTitleControls(stage)
patchWidgetCatalogue(stage)
patchInstalledThemes(stage)
patchWindowPreferences(stage)
patchThemeEditor(stage, readFileSync(new URL('../themes/editor.css', import.meta.url), 'utf8'))
patchThemeSurfaces(stage)
const paletteHeader = 'chrome/browser/themes/ohos_appearance.h'
assert(!existsSync(paletteHeader), paletteHeader)
pending.set(paletteHeader, readFileSync(new URL('../themes/ohos_appearance.h', import.meta.url), 'utf8'))
const shared = 'shortcut_appearance.ts'
for (const page of ['app_home', 'app_settings']) {
  const files = page === 'app_home' ? [
    shared, 'shortcut_dialog.ts', 'shortcut_dialog.html.ts', 'shortcut_dialog.css'
  ] : [shared]
  for (const file of files) {
    const target = 'chrome/browser/resources/' + page + '/' + file
    assert(!existsSync(target), target)
    pending.set(target, readFileSync(new URL('../shortcuts/' + file, import.meta.url), 'utf8'))
  }
}

if (process.argv[2] === '--check-native') {
  for (const [path, text] of pending) console.log(sha(text), path)
  process.exit(0)
}

for (const [path, content] of pending) {
  writeFileSync(path, content)
  assert.equal(sha(readFileSync(path)), sha(content))
  console.log(sha(content), path)
}
