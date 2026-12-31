// Chromium Apps UI. Only the trusted browser can resolve profile paths and
// ask HarmonyOS to pin the result. Nothing here can replace a site's identity.
import '//resources/cr_elements/cr_button/cr_button.js';
import '//resources/cr_elements/cr_dialog/cr_dialog.js';

import type {CrDialogElement} from '//resources/cr_elements/cr_dialog/cr_dialog.js';
import {CrLitElement} from 'chrome://resources/lit/v3_0/lit.rollup.js';

import type {AppInfo, ShortcutStyle} from './app_home.mojom-webui.js';
import {browserProxyFactory, ShortcutAction, ShortcutLaunch, ShortcutPreview} from './app_home.mojom-webui.js';
import {editLabel, parseAppearance, png} from './shortcut_appearance.js';
import {getCss} from './shortcut_dialog.css.js';
import {getHtml} from './shortcut_dialog.html.js';

// StoreKit SDK 26 checkPinShortcutPermitted(label). Match kMaxShortcutNameUnits.
const nameLimit = 255;
const text = {
  nameLimit,
  name: 'App name',
  save: 'Save',
  question: 'Update desktop shortcut too?',
  replace: 'Update shortcut',
  local: 'Chromium only',
  back: 'Back',
  replaceNote: 'HarmonyOS will ask to remove the old shortcut and add its replacement. The app stays installed.',
  editNote: 'When you save, you can also update your desktop shortcut.',
  localNote: 'Saves in Chromium only. No desktop shortcut could be verified for this profile. To add one, use Create shortcut in Apps.',
  badName: `Enter an app name of up to ${nameLimit} characters.`,
  saveError: 'Could not save changes. Try again.',
  title: 'Create shortcut',
  choose: 'Choose image',
  reset: 'Reset',
  background: 'Background',
  modes: ['Auto', 'Transparent', 'Colour'],
  colour: 'Background colour',
  size: 'Icon size',
  cancel: 'Cancel',
  create: 'Create',
  note: 'After you approve the desktop shortcut, Apps will use this name and icon.',
  opaque: 'This picture already has a solid background. Try a transparent PNG.',
  invalid: 'Enter a six-digit colour such as #255BB5.',
  readError: 'Could not load the icon. Close this dialog and try again.',
  imageError: 'Choose a PNG, JPEG or WebP up to 16 MiB and 16,777,216 pixels.',
  pinError: 'Could not request a shortcut. Please try again.',
};
const tile = 128;
const colours = ['#FFFFFF', '#202124', '#3565CF', '#16856F', '#9955B8', '#D59B37'];
const handler = () => browserProxyFactory.getInstance().handler;

interface Picture {
  src: string;
  automatic: string;
}

interface Draft {
  name?: string;
  canReplace?: boolean;
  site: Picture;
  native: string;
  picture: Picture;
  style: ShortcutStyle;
}

/** Read this profile's saved app label and optional rendered icon. */
export async function pinnedShortcut(id: string):
    Promise<{name: string, icon: string}|undefined> {
  try {
    const {preview} =
        await handler().getShortcutPreview(id, ShortcutPreview.kPinned, 0);
    return parseAppearance(preview);
  } catch {
    // Keep Chromium's original app identity if the local record is unavailable.
  }
  return undefined;
}

function original(): ShortcutStyle {
  return {background: 0, colour: 0xFFFFFF, side: tile, original: true, selection: 0};
}

function hex(input: string): string {
  return /^#?[\da-f]{6}$/i.test(input.trim()) ?
      '#' + input.trim().replace('#', '').toUpperCase() : '';
}

/** Open a top-level Chromium modal so its clicks cannot launch the app tile. */
export function showShortcutDialog(
    app: AppInfo, refresh?: () => void, editing = false) {
  const dialog = document.createElement('app-shortcut-dialog');
  void dialog.edit(app, editing, refresh);
}

/** Dialog for one locally installed PWA. */
export class ShortcutDialogElement extends CrLitElement {
  static get is() {
    return 'app-shortcut-dialog';
  }

  static override get styles() {
    return getCss();
  }

  override render() {
    return getHtml.call(this, this.view());
  }

  private app!: AppInfo;
  private editing = false;
  private label = '';
  private confirming = false;
  private draft?: Draft;
  private photo?: Picture;
  private choice = original();
  private rgb = colours[0]!;
  private reading = true;
  private error = '';
  private refresh?: () => void;
  private submitted = false;

  private get dialog() {
    return this.shadowRoot.querySelector<CrDialogElement>('cr-dialog')!;
  }

  async edit(app: AppInfo, editing: boolean, refresh?: () => void) {
    this.app = app;
    this.editing = editing && app.shortcutLaunch !== ShortcutLaunch.kInstall;
    this.label = app.name;
    this.refresh = refresh;
    document.body.appendChild(this);
    await this.updateComplete;
    if (!this.isConnected) {
      return;
    }
    try {
      const {preview} = await handler().getShortcutPreview(
          app.id, ShortcutPreview.kEdit, 0);
      const draft: Draft = JSON.parse(preview);
      this.label = draft.name || app.name;
      this.choice = {...draft.style};
      this.rgb = '#' + this.choice.colour.toString(16).padStart(6, '0').toUpperCase();
      this.photo = draft.picture;
      this.draft = draft;
    } catch {
      this.error = text.readError;
    } finally {
      this.reading = false;
      this.requestUpdate();
    }
  }

  private discard_(selection = this.choice.selection) {
    if (selection) {
      void handler().getShortcutPreview(
          this.app.id, ShortcutPreview.kDiscard, selection).catch(() => {});
    }
  }

  override disconnectedCallback() {
    if (!this.submitted) {
      this.discard_();
    }
    if (this.app.shortcutLaunch === ShortcutLaunch.kSettings ||
        (!this.submitted && this.app.shortcutLaunch === ShortcutLaunch.kInstall)) {
      handler().closeShortcutDialog();
    }
    super.disconnectedCallback();
  }

  async onChooseClick() {
    if (this.submitted || this.reading || !this.draft) {
      return;
    }
    this.reading = true;
    this.error = '';
    this.requestUpdate();
    try {
      const {preview} = await handler().getShortcutPreview(
          this.app.id, ShortcutPreview.kChoose, 0);
      if (!preview) {
        return;
      }
      const result: {picture: Picture, selection: number} = JSON.parse(preview);
      if (!result.selection || !png(result.picture.src)) {
        throw new Error(text.imageError);
      }
      if (!this.isConnected || !this.dialog.open) {
        this.discard_(result.selection);
        return;
      }
      this.photo = result.picture;
      this.choice.original = false;
      this.choice.selection = result.selection;
    } catch {
      this.error = text.imageError;
    } finally {
      this.reading = false;
      this.requestUpdate();
    }
  }

  onResetClick() {
    this.discard_();
    this.choice = original();
    this.label = this.app.name;
    this.rgb = colours[0]!;
    this.photo = undefined;
    this.error = '';
    this.requestUpdate();
  }

  private setColour_(value: string) {
    this.rgb = value;
    const colour = hex(value);
    if (colour) {
      this.choice.colour = parseInt(colour.slice(1), 16);
    }
    this.requestUpdate();
  }

  onNameInput(event: Event) {
    this.label = (event.target as HTMLInputElement).value;
    this.error = '';
    this.requestUpdate();
  }

  private validName_(): boolean {
    return !!this.label.trim() && this.label.length <= nameLimit &&
        !Array.from(this.label).some(c => c.charCodeAt(0) < 32) &&
        !/[\x7f-\x9f\u2028-\u202e\u2066-\u2069]/.test(this.label);
  }

  async onCreateClick() {
    if (this.confirming) {
      return;
    }
    if (this.editing && this.draft?.canReplace) {
      if (!this.reading && !this.submitted && !this.view().invalid) {
        this.error = '';
        this.confirming = true;
        this.requestUpdate();
        await this.updateComplete;
        this.shadowRoot.querySelector<HTMLElement>('#back')?.focus();
      }
      return;
    }
    await this.submit_(false);
  }

  onBackClick() {
    if (!this.submitted) {
      this.confirming = false;
      this.error = '';
      this.requestUpdate();
    }
  }

  async onLocalClick() {
    if (this.confirming) {
      await this.submit_(false);
    }
  }

  async onReplaceClick() {
    if (this.confirming && this.editing && this.draft?.canReplace) {
      await this.submit_(true);
    }
  }

  private async submit_(replacePin: boolean) {
    if (!this.isConnected || !this.draft || this.reading || this.submitted || !this.validName_() ||
        (this.choice.background === 2 && !hex(this.rgb))) {
      return;
    }
    this.submitted = true;
    try {
      this.requestUpdate();
      const action = this.editing ?
          (replacePin ? ShortcutAction.kReplace : ShortcutAction.kSave) :
          ShortcutAction.kCreate;
      const {scheduled} = await handler().createStyledShortcut(
          this.app.id, this.choice, this.label.trim(), action);
      if (!scheduled) {
        throw new Error(text.pinError);
      }
      this.dialog.close();
      this.refresh?.();
    } catch {
      this.submitted = false;
      if (this.isConnected) {
        this.error = this.editing ? text.saveError : text.pinError;
        this.requestUpdate();
      }
    }
  }

  onModeChange(event: Event) {
    this.choice.background = Number((event.target as HTMLInputElement).value);
    this.requestUpdate();
  }

  onSizeInput(event: Event) {
    this.choice.side = (event.target as HTMLInputElement).valueAsNumber;
    this.requestUpdate();
  }

  onColourInput(event: Event) {
    this.setColour_((event.target as HTMLInputElement).value);
  }

  onSwatchClick(event: Event) {
    this.setColour_((event.currentTarget as HTMLButtonElement).value);
  }

  onCancelClick() {
    this.dialog.cancel();
  }

  onClose() {
    this.remove();
  }

  /** Compute the preview and labels together whenever an edit changes. */
  view() {
    const s = this.choice;
    const native = s.original && s.background === 0 && s.side === tile;
    const picture = s.original ? this.draft?.site : this.photo;
    // An install's automatic tile is still in memory. The file may be
    // absent or belong to an earlier pin of the same app.
    const install = this.app.shortcutLaunch === ShortcutLaunch.kInstall;
    const hosted = this.app.shortcutLaunch !== ShortcutLaunch.kGrid;
    const preview = install ? this.app.iconUrl : this.draft?.native;
    const src = (native && png(preview || '')) ||
        png(picture?.src || '') || this.app.iconUrl;
    const chosen = hex(this.rgb);
    const fill = native ? 'transparent' :
        (s.background === 0 ? picture?.automatic : s.background === 2 ? chosen : '');
    const background = hex(fill || '') || 'transparent';
    const badColour = s.background === 2 && !chosen;
    const opaque = s.background === 1 && picture?.automatic === 'transparent';
    const invalid = !this.validName_() ? text.badName : badColour ? text.invalid : '';
    const notice = this.error || invalid || (opaque ? text.opaque : '');
    const busy = this.reading || this.submitted || !this.draft;
    return {
      text, colours, tile, src, background, notice, chosen, busy, hosted,
      invalid: !!invalid,
      editing: this.editing,
      title: this.confirming ? text.question : this.editing ? editLabel : text.title,
      button: this.editing ? text.save : text.create,
      name: this.label,
      origin: this.app.startUrl ? new URL(this.app.startUrl).origin : '',
      canReplace: this.editing && !!this.draft?.canReplace,
      confirming: this.confirming,
      mode: s.background,
      side: s.side,
      rgb: this.rgb,
      ready: !!this.draft,
      submitted: this.submitted,
    };
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'app-shortcut-dialog': ShortcutDialogElement;
  }
}

customElements.define(ShortcutDialogElement.is, ShortcutDialogElement);
