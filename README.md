# Chromium engine feasibility on HarmonyOS

Can a standard public GitHub Actions runner host a native engine build for ARM64 HarmonyOS? This repository measures a starting point. It contains no browser source, compiled browser, SDK or signing files.

## Run the measurement

Select **Actions → Engine feasibility → Run workflow** on the default branch. The single job uses a disposable Ubuntu 24.04 x64 runner with a 240-minute timeout. It requires no secrets or repository checkout. Run the workflow only on a GitHub-hosted runner. Its cleanup removes unused Android, .NET, Haskell and CodeQL directories from that disposable VM.

The job checks access to Chromium Git and CIPD, verifies three Linux archives against [Chromium DEPS](https://chromium.googlesource.com/chromium/src/+/566635fe3ce2912169a6ca76a00a7ee1d8e400e9/DEPS), and runs the pinned Clang to emit a freestanding object. It checks the ELF architecture using readelf. Rust and Node are downloaded and verified only.

The SDK test verifies the [port's reference SDK](https://github.com/nimmi114514/chromium-ohos/blob/3be06d7fe57712263c46772438f8292d499302e9/versions.json) by size and SHA-256, then extracts its native tools. It requires a link failure without SDK libraries and checks the linked ARM64 library for native window and libc dependencies.

The independent checkout test requires 50 GB free before fetching the pinned Chromium revision with depth one. It checks the root tree and reports disk usage separately for Git and files. Disk usage differs from network transfer. The initial measurement excludes dependencies and LFS downloads.

## Read the result

Compare free bytes after cleanup with the [port's recommended 150 GB workspace](https://github.com/nimmi114514/chromium-ohos/tree/3be06d7fe57712263c46772438f8292d499302e9). A green run means the probes passed. It can still report insufficient disk. Compare the initial checkout with the sync delta and final free space. Compiler intermediates remain unmeasured.

This does not validate on-device behavior, a security update, a full browser build or the time it would take. No release or artifact is produced.

## Dependency and configuration test

The job uses the [pinned port](https://github.com/nimmi114514/chromium-ohos/tree/3be06d7fe57712263c46772438f8292d499302e9) to sync Chromium DEPS without hooks or history. It checks free space every five seconds during sync and signals the sync group below 10 GB. This is a sampled safeguard. It prepares the pinned tools, checks the patch series and applies it to the disposable checkout.

GN generates a reference ARM64 Chrome graph and Ninja queries the chrome_main_web target without building it. The arguments follow the port's Chrome profile with API 22 reference paths. The production configuration requires DevEco API 26 and the Online Authentication Kit header. This test does not run the production build script or supply that header.
