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
// Each part occupies one decimal digit in both preset and mixed codes.
const maxColoursPerPart = 10;
const mixPrefix = 'mix_';
const svgPrefix = 'data:image/svg+xml;base64,';
const fill = /fill="#[0-9A-F]{6}"/g;

function iconName(icons: LauncherChoice[], code: string): string {
  return icons.find(icon => icon.code === code)?.name ?? mixPrefix + code;
}

function validColourRow(row: string[]): boolean {
  return Array.isArray(row) && row.length > 0 &&
      row.length <= maxColoursPerPart && new Set(row).size === row.length &&
      row.every(hex => typeof hex === 'string' && /^[0-9A-F]{6}$/.test(hex));
}

function validCode(value: string, colours: string[][]): boolean {
  return typeof value === 'string' && value.length === colours.length &&
      /^\d+$/.test(value) &&
      colours.every((row, part) => Number(value[part]) < row.length);
}

function readLauncherState(response: string) {
  const state: LauncherState|null = JSON.parse(response);
  if (!state) {
    return null;
  }
  const {current, icons, colours, template} = state;
  if (typeof current !== 'string' || typeof template !== 'string' ||
      !template.startsWith(svgPrefix) || !Array.isArray(colours) ||
      colours.length !== partLabels.length || !colours.every(validColourRow) ||
      !Array.isArray(icons) || !icons.length ||
      !icons.every(icon => icon !== null && typeof icon.name === 'string' &&
          /^[a-z]+$/.test(icon.name) && icon.name !== 'query' &&
          typeof icon.label === 'string' && !!icon.label.trim() &&
          validCode(icon.code, colours)) ||
      new Set(icons.map(icon => icon.name)).size !== icons.length ||
      new Set(icons.map(icon => icon.code)).size !== icons.length) {
    return null;
  }
  const code = icons.find(icon => icon.name === current)?.code ??
      current.slice(mixPrefix.length);
  if (!validCode(code, colours) || iconName(icons, code) !== current) {
    return null;
  }
  const svg = atob(template.slice(svgPrefix.length));
  const parts = colourOptions(icons, colours);
  if (!parts || svg.match(fill)?.length !== colours.length) {
    return null;
  }
  return {current, icons, colours, code, svg, parts};
}

function colourOptions(icons: LauncherChoice[], colours: string[][]) {
  const parts = [];
  for (const [index, row] of colours.entries()) {
    const labels = row.map(() => [] as string[]);
    for (const icon of icons) {
      labels[Number(icon.code[index])].push(icon.label);
    }
    if (labels.some(names => !names.length)) {
      return null;
    }
    const options = row.map((hex, digit) => ({
      label: labels[digit].join(' / ') + ' #' + hex,
      src: svgPrefix + btoa(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1">' +
          '<rect width="1" height="1" fill="#' + hex + '"/></svg>'),
    }));
    parts.push({index, label: partLabels[index], options});
  }
  return parts;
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
  parts: NonNullable<ReturnType<typeof colourOptions>> = [];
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
      const hex = this.colours[part][Number(code[part])];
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
      // A draft can survive focus changes only while its digits still
      // select the same colours.
      const keepDraft = name === 'query' && !this.error &&
          this.selected === result.current &&
          (this.draft === result.code || this.pending) &&
          this.colours.every((row, part) => {
            const digit = Number(this.draft[part]);
            return row[digit] === result.colours[part][digit];
          });
      this.svg = result.svg;
      this.colours = result.colours;
      this.icons = result.icons.map(icon => ({
        ...icon, src: this.renderIcon(icon.code),
      }));
      this.parts = result.parts;
      if (!keepDraft) {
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
