interface LauncherChoice {
  name: string;
  label: string;
  code: string;
}

interface LauncherState {
  current: string;
  icons: LauncherChoice[];
  colours: string[][];
  template: string;
}

const partLabels = ['Ring', 'Left', 'Right', 'Centre', 'Top'];
const mixPrefix = 'mix_';
const svgPrefix = 'data:image/svg+xml;base64,';
const fill = /fill="#[0-9A-F]{6}"/g;

function iconName(icons: LauncherChoice[], code: string): string {
  return icons.find(icon => icon.code === code)?.name ?? mixPrefix + code;
}

function readLauncherState(response: string) {
  const state: LauncherState = JSON.parse(response);
  const {current, icons, colours, template} = state;
  const code = icons.find(icon => icon.name === current)?.code ??
      current.slice(mixPrefix.length);
  const validCode = (value: string) => typeof value === 'string' &&
      value.length === colours.length && /^\d+$/.test(value) &&
      value.split('').every((digit, part) => !!colours[part]![Number(digit)]);
  if (icons.length !== 3 ||
      new Set(icons.map(icon => icon.name)).size !== icons.length ||
      !icons.every(icon => typeof icon.name === 'string' &&
          /^[a-z]+$/.test(icon.name) && icon.name !== 'query' &&
          validCode(icon.code) &&
          typeof icon.label === 'string' && !!icon.label) ||
      colours.length !== partLabels.length ||
      !colours.every((options, part) =>
          options.length === (part === 0 ? 2 : icons.length) &&
          new Set(options).size === options.length &&
          options.every(hex => typeof hex === 'string' &&
              /^[0-9A-F]{6}$/.test(hex))) ||
      new Set(icons.map(icon => icon.code)).size !== icons.length ||
      !validCode(code) ||
      iconName(icons, code) !== current ||
      !template.startsWith(svgPrefix)) {
    return null;
  }
  const svg = atob(template.slice(svgPrefix.length));
  if (svg.match(fill)?.length !== colours.length) {
    return null;
  }
  return {current, icons, colours, code, svg};
}

function colourOptions(icons: LauncherChoice[], colours: string[][]) {
  return colours.map((row, index) => {
    const labels = row.map(() => [] as string[]);
    for (const icon of icons) {
      labels[Number(icon.code[index])]!.push(icon.label);
    }
    const options = row.map((hex, digit) => ({
      label: labels[digit]!.join(' / ') + ' #' + hex,
      src: svgPrefix + btoa(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1">' +
          '<rect width="1" height="1" fill="#' + hex + '"/></svg>'),
    }));
    return {index, label: partLabels[index]!, options};
  });
}

/** Show the app-wide icon reported by HarmonyOS, even after a cancelled change. */
export class LauncherIcons {
  readonly labels = {
    title: 'Browser icon',
    scope: 'Applies to all profiles on this device',
    refresh: 'Refresh',
    unavailable: 'Couldn’t confirm the browser icon.',
    unchanged: 'Icon unchanged.',
    apply: 'Apply',
    preview: 'Preview',
    current: 'Current icon',
    mix: 'Mix colours',
  };

  icons: Array<LauncherChoice&{src: string}> = [];
  parts: ReturnType<typeof colourOptions> = [];
  unchanged: boolean = false;
  selected: string = '';
  draft: string = '';
  busy: boolean = false;
  error: boolean = false;
  private svg: string = '';
  private colours: string[][] = [];

  constructor(
      private readonly request: (name: string) => Promise<string>,
      private readonly notify: () => void) {}

  readonly refresh = () => this.update('query');

  connect(surface: Window): Promise<void> {
    surface.addEventListener('focus', this.refresh);
    return this.refresh();
  }

  disconnect(surface: Window): void {
    surface.removeEventListener('focus', this.refresh);
  }

  get pending(): boolean {
    return !!this.draft && iconName(this.icons, this.draft) !== this.selected;
  }

  get preview(): string {
    return this.renderIcon(this.draft);
  }

  choose(name: string): void {
    const preset = this.icons.find(icon => icon.name === name);
    if (preset) {
      this.edit(preset.code);
    }
  }

  mix(part: number, digit: number): void {
    if (this.colours[part]?.[digit]) {
      this.edit(this.draft.slice(0, part) + digit + this.draft.slice(part + 1));
    }
  }

  readonly apply = async () => {
    if (this.pending && !this.error) {
      await this.update(iconName(this.icons, this.draft));
    }
  };

  private edit(code: string): void {
    if (!this.busy && !this.error) {
      this.draft = code;
      this.unchanged = false;
      this.notify();
    }
  }

  private renderIcon(code: string): string {
    let part = 0;
    return svgPrefix + btoa(this.svg.replace(fill, () => {
      const hex = this.colours[part]![Number(code[part])];
      ++part;
      return 'fill="#' + hex + '"';
    }));
  }

  private async update(name: string): Promise<void> {
    if (this.busy) {
      return;
    }
    this.busy = true;
    this.notify();
    try {
      const result = readLauncherState(await this.request(name));
      if (!result) {
        this.error = true;
        return;
      }
      this.svg = result.svg;
      this.colours = result.colours;
      this.icons = result.icons.map(icon => ({
        ...icon, src: this.renderIcon(icon.code),
      }));
      this.parts = colourOptions(this.icons, this.colours);
      // Focus can return during an edit. Keep it until the OS choice changes.
      if (name !== 'query' || this.selected !== result.current || this.error) {
        this.draft = result.code;
        this.unchanged = name !== 'query' && name !== result.current;
      }
      this.selected = result.current;
      this.error = false;
    } catch {
      this.error = true;
    } finally {
      this.busy = false;
      this.notify();
    }
  }
}
