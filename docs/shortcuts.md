# Browser shortcut editor

- installShortcutEditor — Bind the shared editor to profile-local saves and explicit desktop pins.
- patchAppAppearance — Add Edit to the app window and refresh its title and icon after changes.
- patchApps — Expose profile-local app edits on eligible tiles and refresh after a save.
- shortcutHost — Bind one browser-owned editor to its opening mode, profile and app.
- patchInstall — Continue one shortcut request with the confirmed choice or cancel just its pin.
- patchAppSettings — Place Edit beside Uninstall and reuse the browser-owned Apps dialog.
- patchRemoval — Name the shared confirmation locally and offer pin removal on full user uninstall.
- patchTitleControls — Bind compact PWA title controls to this profile's Appearance preferences.
- editLabel — Use one label on the Apps menu, App settings and the shared editor.
- png — Only allow a PNG data URL returned by the browser, never a network URL.
- parseAppearance — Keep the site's artwork and label if this profile has no valid override.
- pinnedShortcut — Read this profile's saved app label and optional rendered icon.
- showShortcutDialog — Open a top-level Chromium modal so its clicks cannot launch the app tile.
- ShortcutDialogElement — Dialog for one locally installed PWA.
- getHtml — Share the app editor between local saves and desktop pin requests.
