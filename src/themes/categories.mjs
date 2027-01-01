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
    <h3 id="installedThemesTitle">$i18n{themesOnDevice}</h3>
    <cr-grid id="installedThemes" columns="6" disable-arrow-navigation
        aria-labelledby="installedThemesTitle" aria-busy="\${this.applyingTheme_}">
      \${this.installedThemes_.map(item => html\`
        <div class="tile" tabindex="0" role="button" data-theme-id="\${item.id}"
            @click="\${this.onInstalledThemeClick_}"
            aria-pressed="\${this.theme_?.thirdPartyThemeInfo?.id === item.id}">
          <customize-chrome-check-mark-wrapper
              ?checked="\${this.theme_?.thirdPartyThemeInfo?.id === item.id}">
            <div class="image-container theme-preview" aria-hidden="true"
                style="--frame: \${skColorToRgba(item.frame)};
                    --toolbar: \${skColorToRgba(item.toolbar)};
                    --page: \${skColorToRgba(item.background)}">
              <div class="mini-window">
                <div class="mini-tab"></div>
                <div class="mini-toolbar"></div>
                <div class="mini-search"></div>
              </div>
            </div>
          </customize-chrome-check-mark-wrapper>
          <div class="label"><bdi dir="auto">\${item.name}</bdi></div>
        </div>
      \`)}
    </cr-grid>
  \` : ''}
  \${this.themeError_ ? html\`
    <div id="themeError" role="alert">$i18n{installedThemeError}</div>
  \` : ''}
`

const styles = `#installedThemesTitle,
#themeError {
  margin: 0 var(--sp-card-inline-padding) 12px;
  color: var(--cr-primary-text-color);
}

#installedThemesTitle {
  font-size: inherit;
  font-weight: 500;
}

#installedThemes .theme-preview {
  background: var(--frame);
}

.mini-window {
  background: var(--page);
  border-radius: 8px;
  box-shadow: var(--cr-elevation-2);
  inset: 12% -18% -8% 12%;
  outline: 1px solid rgb(128 128 128 / 50%);
}

.mini-tab {
  background: var(--toolbar);
  border-radius: 7px 7px 0 0;
  height: 17%;
  left: 10%;
  top: 3%;
  width: 46%;
}

.mini-window::before {
  background: var(--frame);
  border-radius: 8px 8px 0 0;
  content: '';
  height: 20%;
  position: absolute;
  width: 100%;
}

.mini-tab::before,
.mini-toolbar::before,
.mini-search {
  background: color-mix(in srgb, contrast-color(var(--toolbar)) 16%, transparent);
  border-radius: 100vmax;
  content: '';
  inset: 32% 14%;
  position: absolute;
}

.mini-toolbar {
  background: var(--toolbar);
  box-shadow: 0 1px 0 rgb(128 128 128 / 40%);
  height: 22%;
  top: 20%;
  width: 100%;
}

.mini-search {
  background: color-mix(in srgb, contrast-color(var(--page)) 20%, transparent);
  inset: 62% 18% 28%;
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
      [["import {html} from", "import {skColorToRgba} from 'chrome://resources/js/color_utils.js';\nimport {html} from"],
       [grid, buttons + grid]])
  stage(categories + 'css',
      'e818f5d601b3363a6170c28f2b1b516d06f14a7a30452914a2b9d6f2e3d1be28',
      [['cr-grid {', styles + 'cr-grid {']])
}
