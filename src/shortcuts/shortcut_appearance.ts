// Compiled into each trusted WebUI. No dependency on either page's bindings.

/** Use one label on the Apps menu, App settings and the shared editor. */
export const editLabel = 'Edit';

/** Only allow a PNG data URL returned by the browser, never a network URL. */
export function png(src: string): string {
  return /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(src) ? src : '';
}

/** Keep the site's artwork and label if this profile has no valid override. */
export function parseAppearance(value: string): {name: string, icon: string}|undefined {
  try {
    const saved: {name: string, icon: string} = JSON.parse(value);
    if (typeof saved.name === 'string' && typeof saved.icon === 'string') {
      return {name: saved.name, icon: png(saved.icon)};
    }
  } catch {
    // Missing, unrecognized or malformed local appearance.
  }
  return undefined;
}
