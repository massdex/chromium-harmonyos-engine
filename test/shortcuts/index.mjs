// HarmonyOS host. Node 24 with the SDK TypeScript compiler on NODE_PATH.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const ts = createRequire(import.meta.url)('typescript')

const group = process.argv[2] ?? 'shortcuts'
if (!['themes','widgets','launcher','shortcuts'].includes(group)) throw Error('Unexpected module')
const launcher = group === 'launcher'
const files = group === 'themes' ? ['categories.mjs','library.mjs','palettes.mjs','preferences.mjs',
    'fields.mjs','picker.mjs','editor.mjs','selection.mjs','controls.mjs','surfaces.mjs'] :
    group === 'widgets' ? ['catalogue.mjs','launch.mjs'] : launcher ? ['appearance.mjs', 'choices.ts', 'profile-pin.mjs'] :
    ['edit.mjs', 'appearance.mjs', 'grid.mjs', 'install.mjs', 'settings.mjs',
     'removal.mjs', 'title-controls.mjs',
     'shortcut_appearance.ts', 'shortcut_dialog.ts', 'shortcut_dialog.html.ts']
console.log(group === 'themes' ? '# Profile themes and app windows\n' :
    group === 'widgets' ? '# Web app widgets\n' : launcher ? '# Browser icon\n' : '# Browser shortcut editor\n')
for (const name of files) {
  const path = 'src/' + group + '/' + name
  const tree = ts.createSourceFile(path, readFileSync(path, 'utf8'),
                                   ts.ScriptTarget.Latest, true)
  for (const item of tree.statements) {
    if (!item.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)) continue
    const doc = item.jsDoc?.[0]?.comment
    const symbol = ts.isVariableStatement(item) ? item.declarationList.declarations[0].name : item.name
    if (!doc || !symbol) throw Error('Missing documentation for ' + item.getText().slice(0, 64))
    console.log('- ' + symbol.text + ' — ' + doc)
  }
}
