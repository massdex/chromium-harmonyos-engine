// Node 22+ on the pinned desktop port. Lit templates use the panel's strings.

/** Slot the precise colour fields into the hue dialog, beside the profile's app switch. */
export const paletteFields = `<cr-theme-color-picker id="chromeColors" ?hidden="\${!this.showColorPicker_}"
    .palette="\${this.paletteState_?.picker ?? null}"
    @palette-choice="\${this.onPaletteChoice_}"
    @palette-closed="\${this.onPaletteClosed_}">
  \${this.theme_?.windowPaletteEditable && this.paletteState_ ? html\`
    <div id="windowPalette" slot="palette">
      <p class="paletteHint">$i18n{windowPalettePresetHint}</p>
      <div class="paletteFields paletteHeader" aria-hidden="true">
        <span></span><span>$i18n{windowPaletteHex}</span>
        <span>$i18n{windowPaletteRed}</span>
        <span>$i18n{windowPaletteGreen}</span>
        <span>$i18n{windowPaletteBlue}</span>
      </div>
      \${this.paletteState_.rows.map(({part, label, row, rgb, invalidHex}) => html\`
        <fieldset ?disabled="\${this.paletteSaving_}">
          <legend>\${label}</legend>
          <div class="paletteFields">
            <input type="color" aria-label="\${label}" .value="\${row.swatch}"
                data-part="\${part}" data-field="swatch"
                @input="\${this.onPaletteInput_}">
            <input dir="ltr" type="text" .value="\${row.hex}"
                aria-label="$i18n{windowPaletteHex}" spellcheck="false"
                aria-invalid="\${invalidHex}" data-part="\${part}" data-field="hex"
                @input="\${this.onPaletteInput_}">
            \${rgb.map(item => html\`
              <input dir="ltr" type="text" inputmode="numeric"
                  aria-label="\${item.label}" .value="\${item.value}"
                  aria-invalid="\${item.invalid}" data-part="\${part}"
                  data-field="\${item.channel}" @input="\${this.onPaletteInput_}">
            \`)}
          </div>
        </fieldset>
      \`)}
      <div role="alert" ?hidden="\${!this.paletteState_.invalid}">$i18n{windowPaletteInvalid}</div>
      <div class="paletteFollow">
        <div>
          <div id="paletteSelection">$i18n{windowPaletteSelection}</div>
          <div class="paletteHint" id="pageSelectionHint">$i18n{windowPaletteSelectionHint}</div>
        </div>
        <cr-toggle .checked="\${this.paletteState_.pageSelection}"
            ?disabled="\${this.paletteSaving_}" aria-labelledby="paletteSelection"
            aria-describedby="pageSelectionHint" @change="\${this.onPageSelectionChange_}">
        </cr-toggle>
      </div>
      <div role="alert" ?hidden="\${!this.paletteError_}">$i18n{windowPaletteError}</div>
      <div class="paletteActions">
        <cr-button ?disabled="\${this.paletteSaving_ || !this.theme_.hasWindowPalette}"
            data-action="reset" @click="\${this.onPaletteClick_}">
          $i18n{windowPaletteReset}
        </cr-button>
        <cr-button class="action-button"
            ?disabled="\${this.paletteSaving_ || this.paletteState_.invalid ||
                !this.paletteState_.changed}"
            data-action="apply" @click="\${this.onPaletteClick_}">
          $i18n{windowPaletteApply}
        </cr-button>
      </div>
    </div>
  \` : ''}
</cr-theme-color-picker>
\${this.theme_?.windowPaletteEditable ? html\`
  <div id="appColours" class="sp-card-content">
    <div class="paletteFollow">
      <div id="appColoursTitle">$i18n{windowPaletteFollow}</div>
      <cr-toggle aria-labelledby="appColoursTitle"
          .checked="\${this.theme_.followBrowserTheme}"
          ?disabled="\${this.paletteSaving_}" @change="\${this.onFollowAppsChange_}">
      </cr-toggle>
    </div>
    <div role="alert" ?hidden="\${!this.paletteError_}">$i18n{windowPaletteError}</div>
  </div>
\` : ''}`
