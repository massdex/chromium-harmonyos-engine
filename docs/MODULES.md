# Modules

| Job | Folder | Public entry | Dependencies | Namespace | Tests |
| --- | --- | --- | --- | --- | --- |
| Apply pinned native source changes and bind shell calls | src/build | [harden.mjs](build.md) | Node, SHA-256 | build | test/build |
| Back up, verify and retain one encrypted Ninja checkpoint | src/build | [vault.mjs and checkpoint.mjs](checkpoints.md) | Node, git, gh, dbxcli, Composio, GPG, zstd | build | test/build |
| Select and confirm the app-wide browser icon | src/launcher | [Appearance settings and picker](launcher.md) | Settings WebUI and the OHOS adapter | launcher | test/launcher, test/build |
| Carry an icon choice from Apps or a page installation to one desktop shortcut | src/shortcuts | [editor patch, install host, preview and dialog](shortcuts.md) | Chromium WebUI, Mojo, WebDialogs and the OHOS web app adapter | shortcuts | test/shortcuts, test/build |
