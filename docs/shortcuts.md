# Browser shortcut editor

- installShortcutEditor — Bind the shared editor to profile-local saves and explicit desktop pins.
- patchAppAppearance — Reuse the web app controller's title and icon path, including manifest refresh.
- patchApps — Expose profile-local app edits on eligible tiles and refresh after a save.
- installHost — Bind an install to one browser-owned dialog, never to a URL or an active tab.
- patchInstall — Continue one shortcut request with the confirmed choice or cancel just its pin.
- editLabel — Use the same action label on the Apps menu and dialog.
- pinnedShortcut — Read this profile's saved app label and optional rendered icon.
- showShortcutDialog — Open a top-level Chromium modal so its clicks cannot launch the app tile.
- ShortcutDialogElement — Dialog for one locally installed PWA.
- getHtml — Share the app editor between local saves and desktop pin requests.
