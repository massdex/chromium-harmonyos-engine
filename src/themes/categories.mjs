// Node 22+ on any host with the pinned port, staged by build/harden.mjs.
const resources = 'chrome/browser/resources/side_panel/customize_chrome/'

const actions = `  private async refreshInstalledThemes_() {
    try {
      const {themes} = await this.apiProxy_.handler.getInstalledThemes();
      this.installedThemes_ = themes;
    } catch {
      this.installedThemes_ = [];
      this.themeError_ = true;
    }
  }

  protected async onInstalledThemeClick_(e: Event) {
    const id = (e.currentTarget as HTMLElement).dataset['themeId'];
    if (!id || this.applyingTheme_ ||
        this.theme_?.thirdPartyThemeInfo?.id === id) {
      return;
    }
    this.applyingTheme_ = true;
    this.themeError_ = false;
    try {
      const {applied} = await this.apiProxy_.handler.applyInstalledTheme(id);
      this.themeError_ = !applied;
    } catch {
      this.themeError_ = true;
    } finally {
      this.applyingTheme_ = false;
      // Success already triggers OnThemeChanged. Refresh stale items too.
      if (this.themeError_) {
        this.apiProxy_.handler.updateTheme();
      }
    }
  }

`

const buttons = `  \${this.installedThemes_.length ? html\`
    <section id="installedThemes" aria-labelledby="installedThemesTitle"
        aria-busy="\${this.applyingTheme_}">
      <h3 id="installedThemesTitle">$i18n{themesOnDevice}</h3>
      \${this.installedThemes_.map(item => html\`
        <cr-button data-theme-id="\${item.id}"
            @click="\${this.onInstalledThemeClick_}"
            aria-pressed="\${this.theme_?.thirdPartyThemeInfo?.id === item.id}">
          <bdi dir="auto">\${item.name}</bdi>
        </cr-button>
      \`)}
    </section>
  \` : ''}
  \${this.themeError_ ? html\`
    <div id="themeError" role="alert">$i18n{installedThemeError}</div>
  \` : ''}
`

const styles = `#installedThemes,
#themeError {
  margin: 0 var(--sp-card-inline-padding) 16px;
}

#installedThemes cr-button {
  display: flex;
  margin-block: 8px;
  width: 100%;
}

#installedThemes bdi {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

#installedThemes [aria-pressed='true'] {
  --cr-button-border: 2px solid currentColor;
  font-weight: bold;
}

#themeError {
  color: var(--cr-primary-text-color);
}

`

/** Show eligible installed themes before the built-in background collections. */
export function patchCategories(stage) {
  const categories = resources + 'categories.'
  const grid = '  <cr-grid columns="6" disable-arrow-navigation>'
  const properties = '      collections_: {type: Array},'
  const focus = '  focusOnBackButton() {'
  stage(categories + 'ts',
      '36e4155968951cd34ca264f851ec72ef14c3f72f057ae1fa0256d113569274f0', [
        ["import './check_mark_wrapper.js';",
         `import 'chrome://resources/cr_elements/cr_button/cr_button.js';
import './check_mark_wrapper.js';`],
        ['import type {BackgroundCollection, BrowserProxy, Theme}', `import type {
  BackgroundCollection,
  BrowserProxy,
  Theme,
  ThirdPartyThemeInfo,
}`],
        [properties, properties + `
      installedThemes_: {type: Array},
      applyingTheme_: {type: Boolean},
      themeError_: {type: Boolean},`],
        ['  private accessor theme_:',
         `  protected accessor installedThemes_: ThirdPartyThemeInfo[] = [];
  protected accessor applyingTheme_: boolean = false;
  protected accessor themeError_: boolean = false;
  protected accessor theme_:`],
        ['          this.theme_ = theme;', `          this.theme_ = theme;
          void this.refreshInstalledThemes_();`],
        [focus, actions + focus + `
    this.themeError_ = false;
    void this.refreshInstalledThemes_();`],
      ])
  stage(categories + 'html.ts',
      '35325d49f921b014b1eaa4255b69128dd508cd6d351aed72d076cdf34f1e1fe6',
      [[grid, buttons + grid]])
  stage(categories + 'css',
      'e818f5d601b3363a6170c28f2b1b516d06f14a7a30452914a2b9d6f2e3d1be28',
      [['cr-grid {', styles + 'cr-grid {']])
}
