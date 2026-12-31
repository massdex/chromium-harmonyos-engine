// HarmonyOS host. Node 24 with the SDK TypeScript compiler on NODE_PATH.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const ts = createRequire(import.meta.url)('typescript')

const launcher = process.argv[2] === 'launcher'
const files = launcher ? ['appearance.mjs', 'choices.ts', 'profile-pin.mjs'] :
    ['edit.mjs', 'appearance.mjs', 'grid.mjs', 'install.mjs', 'settings.mjs',
     'removal.mjs', 'title-controls.mjs',
     'shortcut_appearance.ts', 'shortcut_dialog.ts', 'shortcut_dialog.html.ts']
console.log(launcher ? '# Browser icon\n' : '# Browser shortcut editor\n')
for (const name of files) {
  const path = (launcher ? 'src/launcher/' : 'src/shortcuts/') + name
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
