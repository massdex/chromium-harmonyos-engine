// Node 22+ with the pinned Chromium port and harden.mjs staging callback.
import {patchColorPicker} from './picker.mjs'
import {paletteFields} from './fields.mjs'

const panel = 'chrome/browser/resources/side_panel/customize_chrome/appearance'
const colors = "import {hexColorToSkColor, rgbToSkColor, skColorToHexColor} from 'chrome://resources/js/color_utils.js';"

const rows = String.raw`
type PalettePart = Exclude<keyof Theme['windowPalette'], 'pageSelection'>;
type Channel = 'red'|'green'|'blue';
const channels: Channel[] = ['red', 'green', 'blue'];

function paletteRow(color: Theme['windowPalette'][PalettePart]) {
  const swatch = skColorToHexColor(color);
  return {
    swatch,
    hex: swatch,
    red: String((color.value >> 16) & 255),
    green: String((color.value >> 8) & 255),
    blue: String(color.value & 255),
  };
}

type PaletteRow = ReturnType<typeof paletteRow>;

function validChannel(value: string): boolean {
  return /^\d{1,3}$/.test(value) && Number(value) <= 255;
}

function validHex(value: string): boolean {
  return /^#?[\da-f]{6}$/i.test(value);
}

// Keep partial text while typing. Only a complete colour drives the preview.
function editPaletteRow(
    row: PaletteRow, field: keyof PaletteRow, value: string): PaletteRow {
  if (field === 'hex' || field === 'swatch') {
    if (!validHex(value)) {
      return {...row, hex: value};
    }
    const color = hexColorToSkColor('#' + value.slice(-6).toLowerCase());
    return {...paletteRow(color), hex: value};
  }
  const next = {...row, [field]: value};
  const rgb = channels.map(channel => next[channel]);
  if (rgb.every(validChannel)) {
    next.hex = next.swatch = skColorToHexColor(rgbToSkColor(rgb.join(',')));
  }
  return next;
}
`

const editor = `  private paletteDraft_: Partial<Record<PalettePart, PaletteRow>> = {};
  private pageSelectionDraft_: boolean|undefined;
  protected accessor paletteSaving_: boolean = false;
  protected accessor paletteError_: boolean = false;
  protected accessor paletteState_:
      ReturnType<AppearanceElement['computePaletteState_']>|null = null;

  private computePaletteState_(theme: Theme) {
    const labels = {
      frame: this.i18n('windowPaletteFrame'),
      toolbar: this.i18n('windowPaletteToolbar'),
      accent: this.i18n('windowPaletteAccent'),
    };
    const names = {
      red: this.i18n('windowPaletteRed'),
      green: this.i18n('windowPaletteGreen'),
      blue: this.i18n('windowPaletteBlue'),
    };
    const parts: PalettePart[] = ['frame', 'toolbar', 'accent'];
    const rows = parts.map(part => {
      const original = theme.windowPalette[part];
      const row = this.paletteDraft_[part] ?? paletteRow(original);
      const invalidHex = !validHex(row.hex);
      const rgb = channels.map(channel => ({
        channel, label: names[channel], value: row[channel],
        invalid: !validChannel(row[channel]),
      }));
      return {
        part, label: labels[part], row, rgb,
        invalidHex,
        invalid: invalidHex || rgb.some(item => item.invalid),
        changed: row.swatch !== skColorToHexColor(original),
      };
    });
    const items = theme.savedPalettes.map(saved => {
      const colors = parts.map(part => skColorToHexColor(saved[part]));
      const name = this.i18n('windowPaletteTitle') + ' · ' + colors.join(', ');
      return {
        ...saved,
        name,
        remove: this.i18n('windowPaletteRemove') + ' · ' + colors.join(', '),
        active: theme.hasWindowPalette && parts.every(
            part => saved[part].value === theme.windowPalette[part].value),
      };
    });
    const pageSelection = this.pageSelectionDraft_ ??
        theme.windowPalette.pageSelection;
    return {
      rows,
      picker: {items, overridden: theme.hasWindowPalette},
      pageSelection,
      invalid: rows.some(item => item.invalid),
      changed: (theme.hasWindowPalette && !items.some(item => item.active)) ||
          rows.some(item => item.changed) ||
          pageSelection !== theme.windowPalette.pageSelection,
    };
  }

  protected onPaletteInput_(event: Event) {
    const theme = this.theme_;
    const input = event.currentTarget;
    if (!theme?.windowPaletteEditable || this.paletteSaving_ ||
        !(input instanceof HTMLInputElement)) {
      return;
    }
    const part = input.dataset['part'];
    const field = input.dataset['field'];
    if ((part !== 'frame' && part !== 'toolbar' && part !== 'accent') ||
        (field !== 'swatch' && field !== 'hex' && field !== 'red' &&
         field !== 'green' && field !== 'blue')) {
      return;
    }
    const row = this.paletteDraft_[part] ?? paletteRow(theme.windowPalette[part]);
    this.paletteDraft_[part] = editPaletteRow(row, field, input.value);
    this.paletteError_ = false;
    this.requestUpdate();
  }

  protected onPageSelectionChange_(e: Event) {
    if (this.theme_?.windowPaletteEditable && !this.paletteSaving_ &&
        e.currentTarget) {
      this.pageSelectionDraft_ = (e.currentTarget as CrToggleElement).checked;
      this.paletteError_ = false;
      this.requestUpdate();
    }
  }

  protected onPaletteClosed_() {
    this.discardPalette_();
  }

  private discardPalette_() {
    this.paletteDraft_ = {};
    this.pageSelectionDraft_ = undefined;
    this.paletteError_ = false;
    this.requestUpdate();
  }

  protected async onPaletteChoice_(e: CustomEvent<{
    item: Theme['windowPalette'], remove: boolean,
  }>) {
    const theme = this.theme_;
    if (!theme?.windowPaletteEditable || this.paletteSaving_) {
      return;
    }
    // A swatch never copies the other theme's page-selection opt-in.
    const {frame, toolbar, accent} = e.detail.item;
    const palette = {
      frame, toolbar, accent, pageSelection: theme.windowPalette.pageSelection,
    };
    const handler = this.apiProxy_.handler;
    await this.writePalette_(() => e.detail.remove ?
        handler.removeWindowPalette(theme.appearanceKey, palette) :
        handler.setWindowPalette(theme.appearanceKey, palette));
  }

  protected async onFollowAppsChange_(event: Event) {
    const theme = this.theme_;
    const button = event.currentTarget as CrToggleElement;
    if (!theme?.windowPaletteEditable || this.paletteSaving_) {
      return;
    }
    button.checked = theme.followBrowserTheme;
    await this.writePalette_(() =>
        this.apiProxy_.handler.setFollowBrowserTheme(!theme.followBrowserTheme));
  }

  protected async onPaletteClick_(e: Event) {
    const action = (e.currentTarget as HTMLElement).dataset['action'];
    const theme = this.theme_;
    if (!theme?.windowPaletteEditable || this.paletteSaving_ ||
        (action !== 'apply' && action !== 'reset') ||
        (action === 'reset' && !theme.hasWindowPalette)) {
      return;
    }

    let palette: Theme['windowPalette']|null = null;
    if (action === 'apply') {
      const {rows, invalid, changed, pageSelection} =
          this.computePaletteState_(theme);
      if (invalid || !changed) {
        return;
      }
      palette = {...theme.windowPalette, pageSelection};
      for (const {part, row} of rows) {
        palette[part] = hexColorToSkColor(row.swatch);
      }
    }
    const accepted = await this.writePalette_(() =>
        this.apiProxy_.handler.setWindowPalette(theme.appearanceKey, palette));
    if (accepted) {
      this.$.chromeColors.$.hueSlider.hide();
    }
  }

  private async writePalette_(write: () => Promise<{accepted: boolean}>) {
    this.paletteSaving_ = true;
    this.paletteError_ = false;
    try {
      const {accepted} = await write();
      if (!accepted) {
        // Discard stale edits even if the underlying theme key is unchanged.
        this.discardPalette_();
        this.paletteError_ = true;
      }
      return accepted;
    } catch {
      this.paletteError_ = true;
      return false;
    } finally {
      this.paletteSaving_ = false;
      this.apiProxy_.handler.updateTheme();
    }
  }

`

/** Connect the Customize panel's profile state to the existing colour picker. */
export function patchThemeEditor(stage, styles) {
  patchColorPicker(stage)
  const imports = "import {assert} from 'chrome://resources/js/assert.js';"
  const base = 'const AppearanceElementBase ='
  const connect = '  override connectedCallback() {'
  const theme = '        this.theme_ = theme;'
  stage(panel + '.ts', '70b9cd48850e61b0d6a455a17e5b6fb44c14dd6402985d8e8ba34a992c2f55bb', [
    ['    chromeColors: HTMLElement,', "    chromeColors: HTMLElementTagNameMap['cr-theme-color-picker'],"],
    [imports, imports + '\n' + colors],
    ['      showColorPicker_: {type: Boolean},', `      paletteSaving_: {type: Boolean, state: true},
      paletteError_: {type: Boolean, state: true},
      paletteState_: {type: Object, state: true},
      showColorPicker_: {type: Boolean},`],
    ['    super.willUpdate(changedProperties);', `    super.willUpdate(changedProperties);
    this.paletteState_ = this.theme_?.windowPaletteEditable ?
        this.computePaletteState_(this.theme_) : null;`],
    [base, rows + '\n' + base],
    [connect, editor + connect],
    [theme, `        if (this.theme_?.appearanceKey !== theme.appearanceKey ||
            !theme.windowPaletteEditable) {
          this.discardPalette_();
        }
` + theme],
    ['return !!this.theme_ && !this.theme_.thirdPartyThemeInfo;',
     'return !!this.theme_;'],
  ])
  const picker = '<cr-theme-color-picker id="chromeColors" ?hidden="${!this.showColorPicker_}">'
  stage(panel + '.html.ts', 'e2b9c93d0fdff31531990c41ead4ba083c5a2ebcadb9bfcbd487ae5fff0209be', [
    [picker + '\n</cr-theme-color-picker>', paletteFields],
  ])
  const swatches = 'cr-theme-color-picker {'
  stage(panel + '.css', '539859e9bdfee4bfea3e34d0d5a4ef7ee22a11dac7f86908d28468401ca1d9ca', [
    [swatches, styles + '\n' + swatches],
  ])
}
