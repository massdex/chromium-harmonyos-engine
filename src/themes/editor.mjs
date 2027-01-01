// Node 22+ with the pinned Chromium port and harden.mjs staging callback.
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
    const pageSelection = this.pageSelectionDraft_ ??
        theme.windowPalette.pageSelection;
    return {
      rows,
      pageSelection,
      invalid: rows.some(item => item.invalid),
      changed: rows.some(item => item.changed) ||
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
        e.currentTarget instanceof HTMLInputElement) {
      this.pageSelectionDraft_ = e.currentTarget.checked;
      this.paletteError_ = false;
      this.requestUpdate();
    }
  }

  protected onPaletteToggle_(e: Event) {
    if (e.currentTarget instanceof HTMLDetailsElement && !e.currentTarget.open) {
      this.discardPalette_();
    }
  }

  protected onPaletteKeydown_(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      this.onPaletteCloseClick_();
    }
  }

  private discardPalette_() {
    this.paletteDraft_ = {};
    this.pageSelectionDraft_ = undefined;
    this.paletteError_ = false;
    this.requestUpdate();
  }

  protected onPaletteCloseClick_() {
    this.discardPalette_();
    const details = this.shadowRoot.querySelector<HTMLDetailsElement>(
        '#windowPalette details');
    if (details) {
      details.open = false;
      details.querySelector('summary')?.focus();
    }
  }

  protected async onPaletteClick_(e: Event) {
    const action = (e.currentTarget as HTMLElement).dataset['action'];
    if (action === 'follow') {
      e.preventDefault();
    } else if (action !== 'apply' && action !== 'reset') {
      return;
    }
    const theme = this.theme_;
    if (!theme?.windowPaletteEditable || this.paletteSaving_ ||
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

    const handler = this.apiProxy_.handler;
    this.paletteSaving_ = true;
    this.paletteError_ = false;
    try {
      const {accepted} = action === 'follow' ?
          await handler.setFollowBrowserTheme(!theme.followBrowserTheme) :
          await handler.setWindowPalette(theme.appearanceKey, palette);
      // A rejected palette may be stale even if the theme key hasn't changed.
      if (action !== 'follow') {
        this.discardPalette_();
      }
      this.paletteError_ = !accepted;
    } catch {
      this.paletteError_ = true;
    } finally {
      this.paletteSaving_ = false;
      handler.updateTheme();
    }
  }

`

const picker = '<cr-theme-color-picker id="chromeColors"'
const presetHint = `<p id="presetHint" ?hidden="\${!this.theme_?.windowPaletteEditable}">
  $i18n{windowPalettePresetHint}
</p>
`

const controls = `
\${this.theme_?.windowPaletteEditable && this.paletteState_ ? html\`
  <div id="windowPalette">
    <details @toggle="\${this.onPaletteToggle_}"
        @keydown="\${this.onPaletteKeydown_}">
      <summary>$i18n{windowPaletteTitle}</summary>
      \${this.paletteState_.rows.map(({part, label, row, rgb, invalidHex}) => html\`
        <fieldset ?disabled="\${this.paletteSaving_}">
          <legend style="--sample: \${row.swatch}">\${label}</legend>
          <div class="paletteFields">
            <input type="color" aria-label="\${label}" .value="\${row.swatch}"
                data-part="\${part}" data-field="swatch"
                @input="\${this.onPaletteInput_}">
            <label>$i18n{windowPaletteHex}
              <input dir="ltr" type="text" .value="\${row.hex}"
                  spellcheck="false" aria-invalid="\${invalidHex}"
                  data-part="\${part}" data-field="hex"
                  @input="\${this.onPaletteInput_}">
            </label>
            \${rgb.map(item => html\`
              <label>\${item.label}
                <input dir="ltr" type="text" inputmode="numeric"
                    .value="\${item.value}" aria-invalid="\${item.invalid}"
                    data-part="\${part}" data-field="\${item.channel}"
                    @input="\${this.onPaletteInput_}">
              </label>
            \`)}
          </div>
        </fieldset>
      \`)}
      <div role="alert" ?hidden="\${!this.paletteState_.invalid}">$i18n{windowPaletteInvalid}</div>
      <label class="paletteFollow">
        <input type="checkbox" .checked="\${this.paletteState_.pageSelection}"
            ?disabled="\${this.paletteSaving_}" aria-describedby="pageSelectionHint"
            @change="\${this.onPageSelectionChange_}">
        $i18n{windowPaletteSelection}
      </label>
      <div id="pageSelectionHint">$i18n{windowPaletteSelectionHint}</div>
      <div class="paletteActions">
        <cr-button class="action-button"
            ?disabled="\${this.paletteSaving_ || this.paletteState_.invalid ||
                !this.paletteState_.changed}"
            data-action="apply" @click="\${this.onPaletteClick_}">
          $i18n{windowPaletteApply}
        </cr-button>
        <cr-button ?disabled="\${this.paletteSaving_ || !this.theme_.hasWindowPalette}"
            data-action="reset" @click="\${this.onPaletteClick_}">
          $i18n{windowPaletteReset}
        </cr-button>
        <cr-button @click="\${this.onPaletteCloseClick_}">$i18n{close}</cr-button>
      </div>
    </details>
    <label class="paletteFollow">
      <input type="checkbox" .checked="\${this.theme_.followBrowserTheme}"
          ?disabled="\${this.paletteSaving_}" data-action="follow"
          @click="\${this.onPaletteClick_}">
      $i18n{windowPaletteFollow}
    </label>
    <div role="alert" ?hidden="\${!this.paletteError_}">$i18n{windowPaletteError}</div>
  </div>
\` : ''}
`

/** Add precise window colours to the existing Customize Chrome panel. */
export function patchThemeEditor(stage, styles) {
  const imports = "import {assert} from 'chrome://resources/js/assert.js';"
  const base = 'const AppearanceElementBase ='
  const connect = '  override connectedCallback() {'
  const theme = '        this.theme_ = theme;'
  stage(panel + '.ts', '70b9cd48850e61b0d6a455a17e5b6fb44c14dd6402985d8e8ba34a992c2f55bb', [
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
  const endPicker = '</cr-theme-color-picker>'
  stage(panel + '.html.ts', 'e2b9c93d0fdff31531990c41ead4ba083c5a2ebcadb9bfcbd487ae5fff0209be', [
    [picker, presetHint + picker],
    [endPicker, endPicker + controls],
  ])
  const swatches = 'cr-theme-color-picker {'
  stage(panel + '.css', '539859e9bdfee4bfea3e34d0d5a4ef7ee22a11dac7f86908d28468401ca1d9ca', [
    [swatches, styles + '\n' + swatches],
  ])
}
