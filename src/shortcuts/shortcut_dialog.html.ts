// Chromium WebUI template for the desktop shortcut dialog.
import {html} from 'chrome://resources/lit/v3_0/lit.rollup.js';

import type {ShortcutDialogElement} from './shortcut_dialog.js';

/** Share the app editor between local saves and desktop pin requests. */
export function getHtml(
    this: ShortcutDialogElement, view: ReturnType<ShortcutDialogElement['view']>) {
  return html`
    <cr-dialog show-on-attach ignore-enter-key .noCancel="${view.submitted}"
        ?hide-backdrop="${view.install}" @close="${this.onClose}">
      <div slot="title">${view.title}</div>
      <div slot="body">
        <div class="row">
          ${view.editing ? html`
            <label class="edit-name">
              ${view.text.name}
              <input type="text" maxlength="${view.text.nameLimit}" dir="auto" .value="${view.name}"
                  ?disabled="${view.busy}" @input="${this.onNameInput}">
              <span class="origin" dir="ltr">${view.origin}</span>
            </label>` : html`<span class="name" dir="auto">${view.name}</span>`}
          <cr-button ?disabled="${view.busy}" @click="${this.onChooseClick}">
            ${view.text.choose}
          </cr-button>
        </div>
        <div class="preview">
          ${[0, 1].map(() => html`
            <div class="surface">
              <div class="tile" style="background:${view.background}">
                <img alt="" src="${view.src}"
                    style="transform:scale(${view.side / view.tile})">
              </div>
            </div>`)}
        </div>
        <fieldset ?hidden="${!view.ready}" ?disabled="${view.busy}">
          <div class="row" role="radiogroup" aria-label="${view.text.background}">
            <span>${view.text.background}</span>
            ${view.text.modes.map((mode, i) => html`
              <label>
                <input type="radio" name="mode" .value="${String(i)}"
                    .checked="${view.mode === i}" @change="${this.onModeChange}">
                ${mode}
              </label>`)}
          </div>
          <div class="row" ?hidden="${view.mode !== 2}">
            <input type="text" .value="${view.rgb}" aria-label="${view.text.colour}"
                maxlength="7" aria-invalid="${!view.chosen}"
                @input="${this.onColourInput}">
            ${view.colours.map(c => html`
              <button class="swatch" style="background:${c}" aria-label="${c}"
                  value="${c}" aria-pressed="${view.chosen === c}"
                  @click="${this.onSwatchClick}"></button>`)}
          </div>
          <label class="row">
            <span>${view.text.size}</span>
            <input type="range" min="1" max="${view.tile}" .value="${String(view.side)}"
                @input="${this.onSizeInput}">
            <output>${Math.round(view.side / view.tile * 100)}%</output>
          </label>
        </fieldset>
        ${view.canReplace ? html`
          <label class="update-pin">
            <input type="checkbox" .checked="${view.replacePin}"
                ?disabled="${view.busy}" @change="${this.onReplaceChange}">
            ${view.text.replace}
          </label>` : ''}
        <div class="note">${view.editing ?
            (view.replacePin ? view.text.replaceNote : view.text.editNote) :
            view.text.note}</div>
        <div class="notice" role="status" ?hidden="${!view.notice}">${view.notice}</div>
      </div>
      <div slot="button-container">
        <cr-button class="reset" ?disabled="${view.busy}"
            @click="${this.onResetClick}">${view.text.reset}</cr-button>
        <cr-button class="cancel-button" ?disabled="${view.submitted}"
            @click="${this.onCancelClick}">${view.text.cancel}</cr-button>
        <cr-button class="action-button" ?disabled="${view.busy || view.invalid}"
            @click="${this.onCreateClick}">${view.button}</cr-button>
      </div>
    </cr-dialog>`;
}
