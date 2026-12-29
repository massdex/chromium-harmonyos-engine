# Changelog

- Initialize OHOS system fonts before renderer sandbox activation. Pin incremental recovery to the prior Chromium 158 checkpoint.

## [Unreleased]

### Added

- Measure a pinned Chromium checkout and verify native SDK linking on the hosted runner.
- Sync Chromium dependencies, check OHOS patches and query the reference Chrome build graph.
- Support optional authenticated API 26 input, bounded ARM64 compilation and encrypted incremental builds.

### Fixed

- Generate the accessibility feature header before compiling the OHOS input method and retain existing build progress.

### Added

- Recover verified engine outputs from a selected checkpoint into private storage.

### Security

- Backport the stable libxslt source changes, require isolated startup for isolated children and tighten the ARM64 renderer policy.
- Match OpenHarmony musl pthread creation on ARM64 while denying other clone requests.
