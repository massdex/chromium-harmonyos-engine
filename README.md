# Chromium engine feasibility on HarmonyOS

Can a standard public GitHub Actions runner host a native engine build for ARM64 HarmonyOS? This repository measures a starting point. It contains no browser source, compiled browser, SDK or signing files.

## Run the measurement

Select **Actions → Engine feasibility → Run workflow** on the default branch. The single job uses a disposable Ubuntu 24.04 x64 runner with a 20-minute timeout. It requires no secrets or repository checkout. Run the workflow only on a GitHub-hosted runner. Its cleanup removes unused Android, .NET, Haskell and CodeQL directories from that disposable VM.

The job checks access to Chromium Git and CIPD, verifies three Linux archives against [Chromium DEPS](https://chromium.googlesource.com/chromium/src/+/566635fe3ce2912169a6ca76a00a7ee1d8e400e9/DEPS), and runs the pinned Clang to emit a freestanding object. It checks the ELF architecture using readelf. Rust and Node are downloaded and verified only.

## Read the result

Compare free bytes after cleanup with the [port's recommended 150 GB workspace](https://github.com/nimmi114514/chromium-ohos/tree/3be06d7fe57712263c46772438f8292d499302e9). A green run means the probes passed. It can still report insufficient disk. Archive sizes exclude the full source tree, remaining dependencies, SDK and intermediate files.

This does not validate SDK linking, a security update, a full browser build or the time it would take. No release or artifact is produced.
