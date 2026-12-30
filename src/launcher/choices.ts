interface LauncherChoice {
  name: string;
  label: string;
  src: string;
}

/** Show the app-wide icon reported by HarmonyOS, even after a cancelled change. */
export class LauncherIcons {
  icons: LauncherChoice[] = [];
  selected: string = '';
  busy: boolean = false;
  error: boolean = false;

  constructor(
      private readonly request: (name: string) => Promise<string>,
      private readonly notify: () => void) {}

  readonly refresh = () => this.update('query');

  async choose(name: string): Promise<void> {
    if (name !== this.selected && this.icons.some(icon => icon.name === name)) {
      await this.update(name);
    }
  }

  private async update(name: string): Promise<void> {
    if (this.busy) {
      return;
    }
    this.busy = true;
    this.error = false;
    this.notify();
    try {
      const result: {current: string, icons: LauncherChoice[]} =
          JSON.parse(await this.request(name));
      if (!result.icons.some(icon => icon.name === result.current) ||
          !result.icons.every(icon =>
              icon.src.startsWith('data:image/svg+xml;base64,'))) {
        throw new Error('Invalid launcher icon response');
      }
      this.icons = result.icons;
      this.selected = result.current;
      this.error = name !== 'query' && this.selected !== name;
    } catch {
      this.error = true;
    } finally {
      this.busy = false;
      this.notify();
    }
  }
}
