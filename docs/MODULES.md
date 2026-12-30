# Modules

| Job | Folder | Public entry | Dependencies | Namespace | Tests |
| --- | --- | --- | --- | --- | --- |
| Apply pinned native source changes | src/build | [harden.mjs](build.md) | Node, SHA-256 | build | test/build |
| Archive and restore encrypted Ninja outputs | src/build | [vault.mjs and checkpoint.mjs](checkpoints.md) | Node, git, gh, dbxcli, Composio, GPG, zstd | build | test/build |
| Carry an icon choice from Apps to one desktop shortcut | src/shortcuts | [editor patch, preview and dialog](shortcuts.md) | Chromium WebUI, Mojo and the OHOS web app adapter | shortcuts | test/shortcuts, test/build |
