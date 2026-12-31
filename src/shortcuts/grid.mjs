// Chromium 159 App Home. Keep Edit and pinning on the same dialog.

/** Expose profile-local app edits on eligible tiles and refresh after a save. */
export function patchApps(stage) {
  stage('chrome/browser/resources/app_home/app_item.html.ts', '9b9f5b5d98302dbc52e9218d4ee064c39297647cb675c8a8563ab21f3b44844b', [
    ...['title="','alt="','aria-hidden="true">'].map(
        prefix=>[prefix+'${this.appInfo.name}',prefix+'${this.displayName_()}']),
    ['  <button id="createShortcut"', `  <button id="editApp" class="dropdown-item"
      @click="\${this.onEditClick_}"
      ?hidden="\${!this.appInfo.canEditShortcut}">
    \${this.editLabel_}
  </button>
  <button id="createShortcut"`]
  ])
  stage('chrome/browser/resources/app_home/app_item.ts', '4b782bcd53146f4b0cbdd95633a47bd116689ecc77c330635c4646def42f6eaf', [
    ['import {CrLitElement} from',
     `import type {PropertyValues} from 'chrome://resources/lit/v3_0/lit.rollup.js';
import {CrLitElement} from`],
    ['browserProxyFactory, RunOnOsLoginMode}', 'browserProxyFactory, RunOnOsLoginMode, ShortcutLaunch}'],
    ['import {UserDisplayMode} from',
     `import {editLabel} from './shortcut_appearance.js';
import {pinnedShortcut, showShortcutDialog} from './shortcut_dialog.js';
import {UserDisplayMode} from`],
    ['      appInfo: {type: Object},',
     `      appInfo: {type: Object},
      pinned_: {type: Object},`],
    ['  accessor appInfo: AppInfo = {',
     `  protected readonly editLabel_ = editLabel;
  private accessor pinned_: {name: string, icon: string}|undefined;
  private pinnedId_ = '';
  private revision_ = 0;

  accessor appInfo: AppInfo = {
    shortcutLaunch: ShortcutLaunch.kGrid,
    canEditShortcut: false,`],
    ['  closeContextMenu() {',
     `  override updated(changed: PropertyValues<this>) {
    super.updated(changed);
    if (changed.has('appInfo')) {
      void this.refreshIcon_();
    }
  }

  closeContextMenu() {`],
    [`  protected onCreateShortcutItemClick_() {
    if (this.appInfo.id) {
      browserProxyFactory.getInstance().handler.createAppShortcut(
          this.appInfo.id);
      recordUserAction(AppHomeUserAction.CREATE_SHORTCUT);
    }
    this.closeContextMenu();
  }

`,
     `  // Read only the approved, profile-local override. Ignore responses for an
  // older app or from before a more recent pin.
  private async refreshIcon_() {
    const revision = ++this.revision_;
    const app = this.appInfo;
    const pinned = app.canEditShortcut ? await pinnedShortcut(app.id) : undefined;
    if (this.isConnected && revision === this.revision_ && app === this.appInfo) {
      this.pinnedId_ = app.id;
      this.pinned_ = pinned;
      if (app.canEditShortcut) {
        this.ariaLabel = this.displayName_();
      }
    }
  }

  protected displayName_(): string {
    return this.pinnedId_ === this.appInfo.id && this.appInfo.canEditShortcut ?
        (this.pinned_?.name || this.appInfo.name) : this.appInfo.name;
  }

  protected onEditClick_() {
    this.closeContextMenu();
    if (this.appInfo.canEditShortcut) {
      this.showEditor_(true);
    }
  }

  protected onCreateShortcutItemClick_() {
    const app = this.appInfo;
    this.closeContextMenu();
    if (!app.id) {
      return;
    }
    recordUserAction(AppHomeUserAction.CREATE_SHORTCUT);
    if (!app.canEditShortcut) {
      browserProxyFactory.getInstance().handler.createAppShortcut(app.id);
      return;
    }
    this.showEditor_(false);
  }

  private showEditor_(editing: boolean) {
    const app = this.appInfo;
    showShortcutDialog(app, () => {
      if (this.isConnected && this.appInfo.id === app.id) {
        void this.refreshIcon_();
      }
    }, editing);
  }

`],
    ['    const url = new URL(this.appInfo.iconUrl);',
     `    if (this.pinned_?.icon && this.appInfo.canEditShortcut &&
        this.pinnedId_ === this.appInfo.id) {
      return this.pinned_.icon;
    }
    const url = new URL(this.appInfo.iconUrl);`]
  ])
  stage('chrome/browser/resources/app_home/BUILD.gn', '74e6dd528f23ad897c7573e8173fe6edca222f0064d912bf9ef9f1577601d5b1', [
    ['    "app_item.ts",',
     `    "app_item.ts",
    "shortcut_appearance.ts",
    "shortcut_dialog.ts",
    "shortcut_dialog.html.ts",`],
    ['    "app_item.css",',
     `    "app_item.css",
    "shortcut_dialog.css",`]
  ])
}
