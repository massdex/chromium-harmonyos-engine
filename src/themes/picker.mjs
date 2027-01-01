// Linux or HarmonyOS, Node 22+, pinned Chromium tree through harden.mjs.
// The reusable picker knows swatches and slots, never profiles or preferences.
const directory = 'ui/webui/resources/cr_components/theme_color_picker/'
const picker = directory + 'theme_color_picker.'
const dialog = directory + 'theme_hue_slider_dialog.'

const saved = `  \${this.palette?.items.map((item, index) => html\`
    <div class="saved-colour" tabindex="-1" @focus="\${this.onSavedFocus_}">
      <cr-theme-color .foregroundColor="\${item.frame}"
          .backgroundColor="\${item.toolbar}" .baseColor="\${item.accent}"
          title="\${item.name}" aria-label="\${item.name}" role="radio"
          ?checked="\${item.active}" aria-checked="\${item.active}"
          tabindex="\${this.tabIndex_(item.active)}" data-index="\${index}"
          @click="\${this.onSavedClick_}">
      </cr-theme-color>
      <cr-icon-button class="remove-swatch icon-clear"
          title="\${item.remove}" aria-label="\${item.remove}"
          data-index="\${index}" data-remove @click="\${this.onSavedClick_}">
      </cr-icon-button>
    </div>
  \`)}
`
const actions = `  protected onSavedFocus_(event: FocusEvent) {
    // cr-grid arrows focus the cell. Keep its radio and delete action siblings.
    (event.currentTarget as HTMLElement).querySelector('cr-theme-color')!.focus();
  }

  protected onSavedClick_(event: Event) {
    if (this.handleClickForManagedColors_()) {
      return;
    }
    const target = event.currentTarget as HTMLElement;
    const index = Number(target.dataset['index']);
    const item = this.palette?.items[index];
    if (item) {
      this.fire('palette-choice', {item, remove: target.hasAttribute('data-remove')});
    }
  }

`
const chips = `.saved-colour {
  position: relative;
}

.remove-swatch {
  --cr-icon-button-size: 20px;
  --cr-icon-size: 14px;
  background: var(--color-theme-color-picker-option-background,
      var(--cr-fallback-color-neutral-container));
  inset-block-start: 0;
  inset-inline-start: 0;
  margin: 0;
  position: absolute;
}

`
const expanded = `/* Only Customize supplies extra controls. Keep the compact anchored hue
 * picker in other consumers. The extended card fits the side panel even
 * beside a partly scrolled swatch or with enlarged system text. */
:host([expanded]) dialog {
  block-size: auto;
  inline-size: min(360px, calc(100vw - 16px));
  inset: 0;
  margin: auto;
  max-block-size: calc(100dvh - 16px);
  max-inline-size: calc(100vw - 16px);
  overflow: auto;
  overscroll-behavior: contain;
}

:host([expanded]) #contentsWrapper {
  padding: 16px;
}

:host([expanded]) cr-slider {
  margin-block: 8px 4px;
}

`

function patchDialog(stage) {
  const styles = '#contentsWrapper {'
  const slider = '    </cr-slider>'
  const position = '    const anchorBoundingClientRect = anchor.getBoundingClientRect();'
  const track = `    this.eventTracker_.add(
        this.$.dialog, 'pointerdown', this.onPointerdown_.bind(this));`
  stage(dialog + 'css', '7926ad15c57cb848b61c4cdb8053872bffb94308232811dc1c033bf0c02e3ad7', [
    [styles, expanded + styles],
  ])
  stage(dialog + 'html.ts', '870bd34f095e8baf2a02973f75361042ff3fca746ff5397c8ea5afbb5932e950', [
    ['<dialog id="dialog">', '<dialog id="dialog" @close="${this.onDialogClose_}">'],
    [slider, slider + '\n    <slot></slot>'],
  ])
  stage(dialog + 'ts', '5d9508fb74351daf0ce8e1a660ebf4146c16bf552aacb46a50f8019cdaa03c31', [
    [track, ''],
    [position, track + `
    if (this.hasAttribute('expanded')) {
      this.$.dialog.style.removeProperty('left');
      this.$.dialog.style.removeProperty('top');
      return;
    }
` + position],
    ['    this.$.dialog.close();', `    this.$.dialog.close();
  }

  protected onDialogClose_() {
    if (this.$.dialog.open) {
      return;
    }
    if (this.hasAttribute('expanded')) {
      this.fire('palette-closed');
    }`],
  ])
}

function patchGrid(stage) {
  const custom = '  <cr-theme-color id="customColor"'
  const host = '<cr-theme-hue-slider-dialog id="hueSlider"'
  const icon = '#colorPickerIcon {\n  -webkit-mask-image: url(chrome://resources/images/colorize_old.svg);'
  stage(picker + 'html.ts', '3c888890f42fe87ec890a4856cf008174f16f9a1fca8f2256ca5450d370b33cc', [
    [custom, saved + custom],
    [host, host + ' ?expanded="${!!this.palette}"'],
    ['</cr-theme-hue-slider-dialog>', '  <slot name="palette"></slot>\n</cr-theme-hue-slider-dialog>'],
  ])
  stage(picker + 'css', 'bc55344f69d32eadb4b1bf252d2f542625adcff793de3123e62b0e048adecf3a', [
    [' * #scheme=relative', ` * #import=//resources/cr_elements/cr_icons_lit.css.js
 * #include=cr-icons-lit
 * #scheme=relative`],
    [icon, chips + icon],
  ])
}

/** Put saved choices in cr-grid and pass the panel fields into the existing hue dialog. */
export function patchColorPicker(stage) {
  patchGrid(stage)
  patchDialog(stage)
  const base = 'const ThemeColorPickerElementBase ='
  const grid = "import '//resources/cr_elements/cr_grid/cr_grid.js';"
  const custom = '  protected onCustomColorClick_() {'
  const compute = '  private computeSelectedColor_(): SelectedColor {'
  const update = "        changedPrivateProperties.has('colors_')) {"
  stage(picker + 'ts', '9f7a901e269009c28688559a634605ba2b02a69ec30a691d8e1934db1b7c2dec', [
    [grid, grid + "\nimport '//resources/cr_elements/cr_icon_button/cr_icon_button.js';"],
    [base, `interface SavedColor {
  name: string;
  remove: string;
  frame: SkColor;
  toolbar: SkColor;
  accent: SkColor;
  active: boolean;
}

` + base],
    ['      columns: {type: Number},', `      palette: {type: Object},
      columns: {type: Number},`],
    ['  accessor columns: number = 4;', `  accessor palette: {items: SavedColor[], overridden: boolean}|null = null;
  accessor columns: number = 4;`],
    [update, `        changedProperties.has('palette') ||
` + update],
    [compute, compute + `
    if (this.palette?.overridden) {
      return {type: this.palette.items.some(item => item.active) ?
          ColorType.NONE : ColorType.CUSTOM};
    }`],
    ['    if (!this.isCustomColorSelected_) {',
     '    if (!this.isCustomColorSelected_ || this.palette?.overridden) {'],
    [custom, actions + custom],
  ])
}
