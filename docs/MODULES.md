# Modules

| Job | Folder | Public entry | Dependencies | Namespace | Tests |
| --- | --- | --- | --- | --- | --- |
| Apply pinned native source changes | src/build | [harden.mjs](build.md) | Node, curl, SHA-256 | build | test/build |
| Archive and restore encrypted Ninja outputs | src/build | [vault.mjs and checkpoint.mjs](checkpoints.md) | Node, git, gh, dbxcli, Composio, GPG, zstd | build | test/build |
