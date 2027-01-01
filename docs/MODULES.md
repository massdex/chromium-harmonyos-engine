# Modules

| Job | Folder | Public entry | Dependencies | Namespace | Tests |
| --- | --- | --- | --- | --- | --- |
| Apply pinned native changes, route external links and bind shell calls | src/build | [harden.mjs](build.md) | Node, SHA-256 | build | test/build |
| Back up, verify and retain one encrypted Ninja checkpoint | src/build | [vault.mjs and checkpoint.mjs](checkpoints.md) | Node, git, gh, dbxcli, Composio, GPG, zstd | build | test/build |
| Check the pinned engine and checkpoint against current release data | src/build | [freshness.mjs](freshness.md) | Node, public release data | build | test/build |
| Create browser profile shortcuts and select the app-wide browser icon | src/launcher | [Appearance settings and picker](launcher.md) | Settings WebUI and the OHOS adapter | launcher | test/launcher, test/build |
| Edit PWA names and artwork, customise navigation controls and manage desktop pins | src/shortcuts | [Apps, App settings, dialog host and appearance](shortcuts.md) | Chromium WebUI, Mojo, WebDialogs and the OHOS web app adapter | shortcuts | test/shortcuts, test/build |
| Select installed themes and edit per-theme window colours for a profile | src/themes | [Customize panel and window suppliers](themes.md) | ThemeService, WebUI, profile preferences, ColorProvider and Blink selection preferences | themes | test/themes |
| Publish each regular profile’s installed apps and open verified widget targets | src/widgets | [Catalogue and app launch](widgets.md) | Chromium profile and app registries, OHOS adapter and shared profile loader | widgets | test/widgets, test/build/external-links.mjs |
