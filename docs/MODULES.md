# Modules

| Job | Folder | Public entry | Dependencies | Namespace | Tests |
| --- | --- | --- | --- | --- | --- |
| Apply pinned native source changes and bind shell calls | src/build | [harden.mjs](build.md) | Node, SHA-256 | build | test/build |
| Back up, verify and retain one encrypted Ninja checkpoint | src/build | [vault.mjs and checkpoint.mjs](checkpoints.md) | Node, git, gh, dbxcli, Composio, GPG, zstd | build | test/build |
| Select and confirm the app-wide browser icon | src/launcher | [Appearance settings and picker](launcher.md) | Settings WebUI and the OHOS adapter | launcher | test/launcher, test/build |
| Edit a PWA’s name and artwork, refresh its windows and request desktop pins | src/shortcuts | [Apps, App settings, dialog host and appearance](shortcuts.md) | Chromium WebUI, Mojo, WebDialogs and the OHOS web app adapter | shortcuts | test/shortcuts, test/build |
