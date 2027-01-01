// Linux with clang++ or HarmonyOS SDK, Node 22+, pristine port root as argv[2].
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {patchInstalledThemes} from '../../src/themes/library.mjs'
import {patchWindowPreferences} from '../../src/themes/preferences.mjs'
import {compile, prepare} from './stage.mjs'

// The installed-theme library edits several of these same source files first.
const files = prepare(patchInstalledThemes, patchWindowPreferences)
const service = files.get('chrome/browser/themes/theme_service.cc')
const panel = name => files.get('chrome/browser/ui/webui/side_panel/customize_chrome/customize_chrome' + name)
const header = readFileSync('src/themes/ohos_appearance.h', 'utf8')
const storage = service.match(/^namespace ohos_appearance \{[^]*?^}  \/\/ namespace ohos_appearance/m)?.[0] ?? ''
const fixture = readFileSync('test/themes/profile.inc', 'utf8') +
    header.slice(header.indexOf('namespace ohos_appearance {'), header.indexOf('};', header.indexOf('struct Palette')) + 2) +
    '}\n' + storage.replace(/^(std::optional<(?:SkColor|Palette)>|bool|std::string|std::vector<Palette>|base::DictValue) /gm, 'constexpr $1 ') +
    '\nusing namespace ohos_appearance;\nconstexpr Palette choice{0xff000000, 0xfffefdfc, 0xff00824f};\n'

test('local overrides survive a switch and never cross profiles or preset keys', () => {
  compile(fixture + `
static_assert([] {
  Profile p, other;
  const auto id = ThemeKey(&p);
  if (!SetPalette(&p, id, choice) || GetPalette(&p) != choice ||
      GetPalette(&other) || !FollowProfile(&p)) return false;
  p.extension = false;
  const auto preset = ThemeKey(&p);
  if (preset == id || GetPalette(&p) || SetPalette(&p, id, {}) ||
      SetPalette(&p, id, choice)) return false;
  ++p.seed;
  if (ThemeKey(&p) == preset) return false;
  --p.seed;
  ++p.variant;
  if (ThemeKey(&p) == preset) return false;
  p.extension = true;
  if (GetPalette(&p) != choice || !SetFollowProfile(&p, false) ||
      FollowProfile(&p) || !FollowProfile(&other)) return false;
  return SetPalette(&p, id, {}) && !GetPalette(&p) && !FollowProfile(&p);
}());
`)
})

test('stored page-selection choice is local, opt-in and reset with the palette', () => {
  compile(fixture + `
static_assert([] {
  Profile p, other;
  auto key = ThemeKey(&p);
  auto selected = choice;
  selected.page_selection = true;
  if (!SetPalette(&p, key, selected) || !GetPalette(&p)->page_selection ||
      GetPalette(&other)) return false;
  p.extension = false;
  if (GetPalette(&p)) return false;
  p.extension = true;
  if (!GetPalette(&p)->page_selection) return false;
  p.prefs.entry.selection.reset();
  if (GetPalette(&p)->page_selection) return false;
  return SetPalette(&p, key, std::nullopt) && !GetPalette(&p);
}());`)
  assert.match(panel('.mojom'), /bool page_selection;/)
  assert.match(panel('_page_handler.cc'), /palette->accent, palette->page_selection/)
  assert.match(panel('_page_handler.cc'), /palette && palette->page_selection/)
})

test('private, guest, managed, malformed and translucent changes are rejected', () => {
  const locked = ['policy = true', 'private_mode = true', 'regular = false',
                  'managed = true', 'child = true', 'prefs.writable = false']
  compile(fixture + `
static_assert(!Editable(nullptr));
${locked.map(change => `static_assert([] {
  Profile p;
  auto id = ThemeKey(&p);
  if (!SetPalette(&p, id, choice)) return false;
  p.${change};
  return !Editable(&p) && !GetPalette(&p) && !FollowProfile(&p) &&
         !SetPalette(&p, id, {}) && !SetFollowProfile(&p, false);
}(), "${change}");`).join('\n')}
static_assert([] {
  Profile p;
  auto id = ThemeKey(&p);
  if (SetPalette(&p, "", choice) || !SetPalette(&p, id, choice)) return false;
  for (auto value : {Palette{0, choice.toolbar, choice.accent},
                     Palette{choice.frame, 0x7fffffff, choice.accent},
                     Palette{choice.frame, choice.toolbar, 0x01010101}}) {
    if (SetPalette(&p, id, value) || GetPalette(&p) != choice) return false;
  }
  p.prefs.entry.accent.reset();
  if (GetPalette(&p)) return false;
  p.prefs.entry.accent = -1;
  return !GetPalette(&p);
}());
`)
})

test('presets share three colours across themes only within one regular profile', () => {
  compile(fixture + `
static_assert([] {
  Profile p, other;
  const auto key = ThemeKey(&p);
  auto black = choice;
  black.toolbar = black.frame;
  black.accent = 0xffffffff;
  auto marked = black;
  marked.page_selection = true;
  if (!SetPalette(&p, key, marked) || !SetPalette(&p, key, black) ||
      !SetPalette(&p, key, choice) || !SavedPalettes(&other).empty())
    return false;
  const auto items = SavedPalettes(&p);
  if (items.size() != 2 || items[0] != black || items[1] != choice)
    return false;
  p.extension = false;
  if (SavedPalettes(&p) != items || GetPalette(&p) ||
      RemovePalette(&p, key, choice)) return false;
  p.extension = true;
  if (!RemovePalette(&p, key, choice) || GetPalette(&p) != choice ||
      RemovePalette(&p, key, choice)) return false;
  if (!SetPalette(&p, key, {}) || SavedPalettes(&p).size() != 1) return false;
  p.private_mode = true;
  if (!SavedPalettes(&p).empty() || RemovePalette(&p, key, black)) return false;
  p.private_mode = false;
  p.prefs.swatches.front().toolbar.reset();
  return SavedPalettes(&p).empty();
}());
`)
  assert.match(panel('.mojom'), /array<WindowPalette> saved_palettes;/)
  assert.match(panel('_page_handler.cc'), /ohos_appearance::RemovePalette\(/)
})

test('the existing Customize panel receives all three values and the two local controls', () => {
  assert.match(service, /RegisterDictionaryPref\(ohos_appearance::kPalettes\);/)
  assert.match(service, /RegisterBooleanPref\(ohos_appearance::kFollow, true\);/)
  assert.match(service, /kPalettes, ohos_appearance::kFollow[^]*?&ThemeService::NotifyThemeChanged/)
  assert.match(panel('.mojom'), /SetWindowPalette\(string appearance_key, WindowPalette\? palette\)/)
  assert.match(panel('_page_handler.cc'), /SetPalette\(profile_, appearance_key, colors\)/)
  assert.match(panel('_page_handler.cc'), /SetFollowProfile\(profile_, enabled\)/)
  for (const part of ['frame', 'toolbar', 'accent']) {
    assert(panel('.mojom').includes('skia.mojom.SkColor ' + part + ';'))
    assert(panel('_page_handler.cc').includes('palette ? palette->' + part))
  }
  assert.match(panel('_page_handler.h'), /SetFollowBrowserThemeCallback callback\) override;/)
  const editor = ['editor', 'fields'].map(name =>
      readFileSync('src/themes/' + name + '.mjs', 'utf8')).join('\n')
  const ids = new Set(editor.match(/windowPalette[A-Z]\w+/g))
  ids.delete('windowPaletteEditable')
  assert(ids.size >= 12)
  for (const id of ids) assert(panel('_ui.cc').includes('"' + id + '"'), id)
})
