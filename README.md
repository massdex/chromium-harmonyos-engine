# Chromium engine feasibility on HarmonyOS

Can a standard public GitHub Actions runner host a native engine build for ARM64 HarmonyOS? This repository measures a starting point. It contains no browser source, compiled browser, SDK or signing files.

## Run the measurement

Select **Actions → Engine feasibility → Run workflow** on the default branch. The single job uses a disposable Ubuntu 24.04 x64 runner with a 359-minute timeout. It requires no secrets or repository checkout. Run the workflow only on a GitHub-hosted runner. Its cleanup removes unused Android, .NET, Haskell and CodeQL directories from that disposable VM.

The job checks access to Chromium Git and CIPD, verifies three Linux archives against [Chromium DEPS](https://chromium.googlesource.com/chromium/src/+/566635fe3ce2912169a6ca76a00a7ee1d8e400e9/DEPS), and runs the pinned Clang to emit a freestanding object. It checks the ELF architecture using readelf. Rust and Node are downloaded and verified only.

The SDK test verifies the [port's reference SDK](https://github.com/nimmi114514/chromium-ohos/blob/3be06d7fe57712263c46772438f8292d499302e9/versions.json) by size and SHA-256, then extracts its native tools. It requires a link failure without SDK libraries and checks the linked ARM64 library for native window and libc dependencies.

The independent checkout test requires 50 GB free before fetching the pinned Chromium revision with depth one. It checks the root tree and reports disk usage separately for Git and files. Disk usage differs from network transfer. The initial measurement excludes dependencies and LFS downloads.

## Read the result

Compare free bytes after cleanup with the [port's recommended 150 GB workspace](https://github.com/nimmi114514/chromium-ohos/tree/3be06d7fe57712263c46772438f8292d499302e9). A green run means the probes passed. It can still report insufficient disk. Compare the initial checkout with the sync delta and final free space. Compiler intermediates remain unmeasured.

This does not validate on-device behavior, a security update, a full browser build or the time it would take. No release or artifact is produced.

## Dependency and configuration test

The job uses the [pinned port](https://github.com/nimmi114514/chromium-ohos/tree/3be06d7fe57712263c46772438f8292d499302e9) to sync Chromium DEPS without hooks or history. It checks free space every five seconds during sync and signals the sync group below 10 GB. This is a sampled safeguard. It prepares the pinned tools, checks the patch series and applies it to the disposable checkout.

GN generates a reference ARM64 Chrome graph and Ninja queries the chrome_main_web target without building it. The arguments follow the port's Chrome profile with API 22 reference paths. The production configuration requires DevEco API 26 and the Online Authentication Kit header. The reference stage stops at graph generation.

## API 26 build mode

Only dispatch trusted revisions. By default the job ends after the reference test. For a build, the operator provisions two repository secrets through a secure channel. OHOS_SDK_DELIVERY contains a temporary HTTPS URL and hex key, IV and tag for an AES-256-GCM encrypted native SDK tarball. OHOS_BUILD_CACHE_KEY holds an independent random passphrase. Keep the passphrase stable across attempts. Remove the delivery secret after use. No SDK, keys or signing files belong in Git.

The job verifies the transfer before extraction, imports 26.0.0.105 and runs the port's Chrome configuration. Ninja uses four jobs for up to 4.5 hours, shortened to reserve 40 minutes from the job budget for checkpoint handling, with a sampled 16 GB disk reserve. A failed or interrupted compile stays failed. Inspect the build status and cache save before resuming on the identical commit with a fresh delivery. The overall job limit can end the attempt early.

The encrypted cache includes out/OHOS except the vendor header, with a 9.6 GB checkpoint ceiling. Restore requires a matching SDK digest and successful GPG decryption. The commit must match unless OHOS_RESUME_COMMIT equals the reviewed destination SHA. This permits fallback to run 53208902082 only when changes to compiler inputs occur after timestamp normalization. Ninja rebuilds affected source files and their dependants. The shared `widget.h` depends on both `color_provider.h` and `color_provider_key.h`, so changes to either header can recompile much of the UI even with a warm cache. Clear the variable after restore. No Chromium 158 cache is eligible. Pinned input times are normalized for incremental builds. Cache eviction can force a clean build. A successful compile requires the ARM64 engine library and records its SHA-256. The job publishes no release.

The SDK input is a gzip tar rooted at `sdk/default`, capped at 160 MiB compressed. For the current checkpoint use SDK 26.0.0.105 and Toybox tar. Run this command from that directory and pipe stdout directly into the encrypted delivery step. Preserve file order, timestamps, permissions and owners. Confirm the archive matches `82a16d0a534486569927743981cff161e68f65876315e8ab38ca848da01b862a` before dispatch.

```sh
tar -czf - \
  sdk-pkg.json \
  openharmony/native/build \
  openharmony/native/sysroot \
  openharmony/native/llvm/lib/clang/15.0.4/lib/aarch64-linux-ohos \
  openharmony/native/llvm/lib/aarch64-linux-ohos \
  openharmony/native/oh-uni-package.json \
  openharmony/native/compatible_config.json \
  openharmony/native/nativeapi_syscap_config.json \
  openharmony/native/ndk_system_capability.json \
  openharmony/native/NOTICE.txt \
  hms/native/sysroot/usr/include/OnlineAuthenticationKit/fido2_api.h
```

The OHOS input method needs the generated accessibility feature header. Ninja builds that header first, then attempts the engine with up to twelve failures before stopping. The checkpoint uses POSIX tar to preserve subsecond modification times.

Use the [manual update check](docs/freshness.md) to compare the engine pin and the checkpoint receipt before starting a new build.

## Private runtime recovery

Set OHOS_RUNTIME_COMMIT to a reviewed revision to select recovery instead of compilation on that exact revision. On the same branch, select the successful run's exact OHOS_RUNTIME_CACHE key and OHOS_RUNTIME_SHA256 engine hash. Provide OHOS_RUNTIME_DESTINATIONS as a secret JSON array of single-use Dropbox upload URLs for consecutive 64 MiB pieces. Clear these settings after recovery.

The job checks the decrypted engine against the build log and checks ARM64 shared libraries before delivery. The private archive contains the engine, available runtime companions and SHA256SUMS. Missing companions require investigation before packaging. Concatenate the numbered pieces in order, verify the archive hash from the job and verify SHA256SUMS after extraction. No signing or installation occurs.

## Edit an installed web app

In the app window, open the three-dot menu and select **Edit** above **Uninstall**. Both Chromium menu layouts use the same name and icon editor as Apps and App settings. Save in Chromium or choose **Update shortcut** to confirm the replacement on the HarmonyOS desktop. Edit is available only for eligible apps installed by the user in this profile.

## Native hardening

The API 26 job applies [the native build edits](src/build/harden.mjs) after setting the original input times. The first twenty outputs retain the 628748c commit time (1798540482) only when their paths and hashes match the original set. This invalidates objects from run 52458678240 while preserving matching objects built later in run 52503635503. The eight selection inputs from 5295a1d retain their commit time (1798785529) only when that complete path and digest list is unchanged. Browser, renderer and Mojo edits in that group must match together. Other outputs keep fresh timestamps. The workflow separately pins the LiteRT diagnostic fallback at its first edit time (1798563363). The pinned upstream version is Chromium 159.0.8154.112. The older backport step is unnecessary on this branch. Before dispatch, supply a fresh temporary HTTPS download of the private gzipped port patch in OHOS_PORT_159_URL. The workflow checks the exact archive digest before expanding it. Remove this secret after the run. The desktop application still requires separate packaging and device validation. The OHOS pack must contain the loading screen, both history sync opt-in pages and their scripts. Without them the profile picker cannot finish sign-in.

The adapter requests isolated child startup and separate user IDs. Failure to configure an isolated child stops that launch. The ARM64 renderer policy limits process control and rejects direct file opens and connections. Compatibility and actual enforcement require separate device tests before daily use.

Run `node --experimental-vm-modules test/build/check.mjs /path/to/patched/src` after applying the pinned port and before hardening. It checks every expected build edit in memory without modifying the checkout. Compare stdout with docs/build.md.

OHOS now initializes the system font manager synchronously before the renderer starts its file restrictions. Compare system and web fonts on device to verify text layout and visible pixels.

On ARM64 the renderer accepts exactly the pthread creation flags in OpenHarmony musl (third_party_musl at 07fa503bf652dcaad71e88c9c2bcb93bdc56efc2, src/thread/pthread_create.c). That implementation includes CLONE_DETACHED. The previous glibc thread check does not. All other clone requests receive EPERM. This change targets the observed startup SIGSYS. Its cause remains unconfirmed until device testing.

## Launches and profiles

Create a shortcut from Manage profile. The desktop stores an opaque identifier. Chromium validates the saved regular profile again before opening a blank window. If a profile has been deleted or locked, use the browser's profile picker.

When an external link can go to several profiles, pick the intended one. For a link handled by a web app in that profile, choose the app or a browser tab. Cancelling dismisses the request. A web app's local name appears on removal. Desktop shortcut removal requires separate system confirmation after the web app is removed.

## Desktop windows

HarmonyOS owns the desktop web app caption buttons, including the maximize layout panel. Standalone titled apps reserve at least the 37 vp required by WindowKit. The browser aligns the controls to the actual toolbar after each layout, with the same display scaling as regular windows. The compact title places a 16 DIP app icon after navigation and before the title. It yields space for text in narrow windows. The three-dot menu retains Uninstall on every launch. The dock opens a normal window or asks Chromium to open a blank incognito window, subject to the profile’s incognito policy.

## Browser icon

Settings → Appearance → Browser icon changes this app for every local profile. Mix the colours of the ring, centre and three outer segments, or choose Blue, Gold or Classic. The operating system requires each of the 162 combinations to be packaged with the browser. Only a user action in the trusted Settings window can request a change. The control reads back the system choice and refreshes when the window regains focus. The tab favicon and installed web apps keep their own artwork.

```sh
node test/launcher/choices.mjs
node test/launcher/bridge.mjs "$ported_source"
node test/shortcuts/index.mjs launcher | diff -u docs/launcher.md -
```

## Profile colours and installed themes

Under **Customize Chromium → Appearance → Change theme**, **Installed themes** lists eligible Web Store themes in the current regular profile. Its preview uses locally installed window colours, falling back to the current browser colours where the theme omits them. Select a tile to use that theme again. Switching to a preset keeps the theme available. Themes removed before the update need a fresh installation.

Open the **eyedropper** beside the colour swatches. The hue slider changes the base theme. To keep that theme, enter six hex digits or RGB values for each of the frame, toolbar with active tab, and accent. **Apply** saves a three-part swatch in this profile and sets the current theme’s colours. Selecting a built-in colour restores that preset, even if an older version left custom colours attached to it. **Settings → Appearance → Reset to default** also restores the built-in Default colours. You can still select the saved swatch again. The × removes the swatch and its matching overrides in this profile. A theme that used those colours returns to its own colours. **Reset colours** restores the underlying theme and keeps your saved swatches. The browser chooses contrasting labels and may adjust a focus outline to keep it visible. To use the accent for the default text selection in tabs and web apps, tick **Use accent for selected text on pages** and apply. This starts off for each theme. Sites can use their own colours and may be able to detect the default colour you choose.

With a built-in theme, the address bar, New Tab search and side panels use shades of your accent. Chromium softens the tint as your accent approaches grey. The frame and toolbar keep their exact colours. Developer Tools follows the accent when its browser theme option is on. Web Store themes keep their own artwork and can supply colours for other areas.

**Use browser theme in web apps** starts on for ordinary web app windows, including those with Back and Reload. Turn it off to use the site's title-bar colour. The window keeps the site's content background and security indicators. Private, managed, high-contrast, overlay and system windows retain their own rules. The local choices do not change other devices or the device-wide launcher icon.

## Web app shortcut editor

Right-click a locally installed web app in `chrome://apps` and choose **Edit**, or choose **Edit** beside **Uninstall** in App settings. The single Chromium dialog lets you change the name, picture, background and size. Save updates the tile and the title of open app windows in this profile. Reset selects the site's defaults. The site, permissions, account, normal favicons and manifest are unchanged. Managed and isolated apps and extensions retain their standard menus.

**Create shortcut** shows the same name and artwork controls when you install a page or create a shortcut from Apps. HarmonyOS asks before pinning it. Declining keeps the previous name and artwork. When Chromium verifies this profile’s desktop shortcut, **Save** offers **Back**, **Update shortcut** and **Chromium only**. The update saves locally and asks HarmonyOS to remove and replace the pin. If Chromium cannot verify ownership, the editor explains that saving only changes Chromium. Cancelling removal leaves the old shortcut. If adding its replacement fails, use **Create shortcut** again. The app stays installed.

The app page can request a preview or an image picker. Only the browser resolves an installed app to a profile path. The renderer supplies the display name, style values, a temporary selection number and the requested action. Only an explicit desktop update can replace a shortcut. The installed identity determines the file location, independent of the label. It cannot supply a path or image file to the pin request. The shell owns the image and validates the request. Package with the matching shell that implements the preview and style contract.

The Apps grid, App settings and interactive page installation share a single Chromium Lit dialog. App settings derives the app from the committed page, checks membership and user activation, and reads back the result when the editor closes. An Apps tab in the same profile can refresh the changed tile from its own trusted source. The browser binds an install window to one app and profile. It returns the selection to the waiting shortcut request, so it never schedules a second request under the same app lock. The editor fills the install window. The automatic preview uses the same tile renderer as the desktop pin, even before a file exists. Closing the editor leaves the app installed. HarmonyOS exposes a desktop pin here. The PWA is also available in Chromium Apps. Background sync and managed installations do not open the editor. The engine build runs Chromium's type-aware ESLint and CSS checks on the Apps page. The host tests exercise the shared element and the pages that launch it. They compile the native request guard in memory with the HarmonyOS SDK clang++ under HMOS_CLT_HOME, or clang++ on PATH.

Test with the pinned Chromium checkout after the stable port. Pass a tree containing the original upstream files as well as those overlaid by the port. Run these from the repository root with Node 24 and the SDK TypeScript module on `NODE_PATH`.

```sh
node --experimental-vm-modules test/build/check.mjs "$ported_source"
node test/build/profile.mjs "$ported_source"
node test/build/external-links.mjs "$ported_source"
for feature in library preferences editor surfaces controls; do
  node "test/themes/$feature.mjs" "$ported_source"
done
node test/shortcuts/index.mjs themes | diff -u docs/themes.md -
node test/widgets/catalogue.mjs "$ported_source"
node test/shortcuts/index.mjs widgets | diff -u docs/widgets.md -
node test/launcher/profile-pin.mjs "$ported_source"
node test/shortcuts/removal.mjs "$ported_source"
node test/shortcuts/title-controls.mjs "$ported_source"
node test/shortcuts/settings.mjs "$ported_source"
node test/build/freshness.mjs
node test/shortcuts/dialog.mjs "$ported_source"
node test/shortcuts/index.mjs | diff -u docs/shortcuts.md -
```
