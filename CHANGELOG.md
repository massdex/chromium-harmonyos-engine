# Changelog

- Initialize OHOS system fonts before renderer sandbox activation. Include the new desktop Settings search targets in the OHOS graph.

## [Unreleased]

### Fixed

- Use the custom accent for Chromium controls and panels after switching from a preset. Keep neutral accents neutral and show the chosen frame and toolbar in the Customize preview.
- Selecting Default, Violet or any other built-in colour restores the selected preset even after an earlier edit. Deleting a swatch clears its matching overrides in this profile. Align the delete button opposite the checkmark and the web app theme switch with the rest of the panel.
- Honour the profile theme and custom frame colour in ordinary web app windows with Back and Reload, including the option to restore site colours.
- On a cold widget launch, check the saved profile and open the installed app directly in its current display mode. Handle system exit while Chromium is still waiting for the first app.
- Anchor external link choosers to their browser window. Restore site colours on eligible app windows when browser colours are off. Use the chosen selection accent on light and dark pages while preserving site selection rules and accessibility settings.

### Added

- Edit exact colours inside the hue picker, reuse or remove saved three-colour swatches and see local previews of installed themes.
- Reuse installed Web Store themes, customise frame, toolbar and accent colours and let standalone web apps follow their owning profile.
- Publish ready profiles to the web app widget. Validate the saved profile and installed app again before opening a tile.

- Route external links to a chosen regular profile and eligible web app. Support desktop shortcuts for profiles.
- Show the local app name on removal and request cleanup of that profile’s shortcut after uninstall.
- Customise compact web app controls and mix the browser icon colours using packaged resources.
- Check the pinned engine and its checkpoint against release data on demand.
- Keep the profile with a running app request and its HarmonyOS window. Reject a missing or redirected profile.
- Open the existing name and icon editor from an installed web app’s three-dot menu in both Chromium menu layouts.
- Use one name and picture editor for direct installs, Create shortcut and Edit. Display the saved name in the Settings link choice too.
- Open Edit from Apps or App settings. Allow local edits with an optional desktop update, preserving the app identity and origin.
- Show the app icon in the compact title bar. Keep HarmonyOS window controls and their hover menu. Leave Uninstall in the app menu.
- Support a dock command for a new incognito window.
- Choose a packaged browser icon in Appearance and verify the operating system selection.
- Combine the desktop icon preview and shortcut action in a Chromium dialog for locally installed, user-controlled web apps. Read back only the confirmed icon in Apps.
- Measure a pinned Chromium checkout and verify native SDK linking on the hosted runner.
- Sync Chromium dependencies, check OHOS patches and query the reference Chrome build graph.
- Support optional authenticated API 26 input, bounded ARM64 compilation and encrypted incremental builds.

### Fixed

- Fit the page installation window to the shared shortcut editor, preview the proposed icon, and align the browser icon row in Appearance.
- Keep one verified compiler checkpoint. The [backup command](docs/checkpoints.md) requires an exact successful build and checks a replacement before retiring its predecessor.

- A page install now opens the same Chromium icon editor as Apps. Confirming continues the original shortcut request once. Closing the editor cancels the pin without cancelling the installed app.

- Include the history sync consent screen and its loading page in the OHOS resource pack so the profile picker can finish setup.
- Register the desktop browser and profile badge preferences on HarmonyOS to prevent a crash during sign-in.
- Use the Linux desktop list identifiers for Safe Browsing v4 on HarmonyOS. Keep the Chromium service and its existing configuration.
- Fit transparent web app artwork on a contrasting desktop tile and preserve opaque icons. Fail a shortcut request if the icon cannot be encoded.
- Request a 128-pixel PNG for new HarmonyOS web app shortcuts instead of stretching the 32-pixel fallback.
- Include the Apps and App Settings pages on HarmonyOS with their native handlers and the installed-app navigation check.
- Generate the accessibility feature header before compiling the OHOS input method and retain existing build progress.

### Added

- Recover verified engine outputs from a selected checkpoint into private storage.

### Security

- Backport the stable libxslt source changes, require isolated startup for isolated children and tighten the ARM64 renderer policy.
- Match OpenHarmony musl pthread creation on ARM64 while denying other clone requests.
- Stage Chromium 159.0.8154.112 with updated dependency pins and a separate compiler checkpoint.
