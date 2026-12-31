// Node 24 on HarmonyOS. Drive the actual staged Chromium Settings header.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {installShortcutEditor} from '../../src/shortcuts/edit.mjs'

function stageSettings() {
  const files=new Map()
  installShortcutEditor((path,hash,changes)=>{
    if (!path.includes('/app_settings/') && !path.endsWith('/app_management.mojom') &&
        !path.endsWith('/app_home_page_handler.cc') && !path.includes('/web_app_menu_model.') &&
        !path.endsWith('/action_app_menu_manager.cc')) return
    let body=readFileSync(process.argv[2]+'/'+path,'utf8')
    assert.equal(createHash('sha256').update(body).digest('hex'),hash,path)
    for(const [from,to] of changes) {
      assert.equal(body.split(from).length,2,path)
      body=body.replace(from,()=>to)
    }
    files.set(path.split('/').pop(),body)
  })
  return files
}

// Compile the generated native guard with all nine operation/host
// combinations. Replace only the move of a Mojo callback with a value stub.
// The SDK compiler reads stdin and emits neither a binary nor an object.
function checkHostRequests(source) {
  const method=source.split('void AppHomePageHandler::CreateStyledShortcut(')[1]
  const part=method?.split('auto* host = ShortcutDialogHost::For(web_ui_->GetWebContents());')[1]
  assert(part?.includes('base::DictValue choice;'))
  const guard=part.split('base::DictValue choice;')[0].replace('std::move(callback)','callback')
  const compiler=process.env.HMOS_CLT_HOME ?
    process.env.HMOS_CLT_HOME+'/sdk/default/openharmony/native/llvm/bin/clang++' : 'clang++'
  const input=`
enum class Launch { kGrid, kInstall, kSettings };
namespace app_home::mojom { enum class ShortcutAction { kCreate, kSave, kReplace }; }
using Action = app_home::mojom::ShortcutAction;
struct Host {
  Launch mode;
  constexpr Launch launch() const { return mode; }
};
struct Response {
  bool accepted = true;
  constexpr void Run(bool value) { accepted = value; }
};
constexpr bool accepts(Launch mode, Action action) {
  const Host window{mode};
  const Host* host = mode == Launch::kGrid ? nullptr : &window;
  Response callback;
  auto request = [&] {
    ${guard}
    callback.Run(true);
  };
  request();
  return callback.accepted;
}
static_assert(accepts(Launch::kGrid, Action::kCreate));
static_assert(accepts(Launch::kGrid, Action::kSave));
static_assert(accepts(Launch::kGrid, Action::kReplace));
static_assert(accepts(Launch::kInstall, Action::kCreate));
static_assert(!accepts(Launch::kInstall, Action::kSave));
static_assert(!accepts(Launch::kInstall, Action::kReplace));
static_assert(!accepts(Launch::kSettings, Action::kCreate));
static_assert(accepts(Launch::kSettings, Action::kSave));
static_assert(accepts(Launch::kSettings, Action::kReplace));
`
  execFileSync(compiler,['-std=c++17','-x','c++','-nostdinc','-fsyntax-only','-'],{input})
}

// Follow the actual title-bar dispatch in the pinned source. The legacy model
// alone can pass while the visible action menu still lacks Edit.
function checkActionMenu(files) {
  const views=process.argv[2]+'/chrome/browser/ui/views/'
  const source=path=>readFileSync(views+path,'utf8')
  const button=source('web_apps/frame_toolbar/web_app_menu_button.cc')
      .split('void WebAppMenuButton::ShowMenuWithFlags(')[1].split('\n}')[0]
      .replace(/\s+/g,' ')
  assert(button.includes('if (base::FeatureList::IsEnabled(features::kAppMenuGlowUp)) { '+
    'RunActionMenu(browser, run_types); } else { '+
    'RunMenu(std::make_unique<WebAppMenuModel>(browser_view_, browser), browser, run_types); }'))
  const action=source('frame/app_menu_button.cc').split('void AppMenuButton::RunActionMenu(')[1]
  assert(action.split('\n}')[0].includes('std::make_unique<ActionAppMenu>'))
  const view=source('app_menu/action_app_menu.cc')
  assert(view.includes('menu_manager_->CreateMenuHierarchy();'))
  assert(view.includes('int command_id = action_id.value_or(next_id_++);'))
  assert(view.includes('command_to_action_map_[command_id] = base_action_item;'))
  assert(view.includes('action_ptr->InvokeAction('))
  const manager=files.get('action_app_menu_manager.cc')
  assert(manager,'Missing the PWA action menu changes')
  const route=manager.split('void ActionAppMenuManager::CreateMenuHierarchy()')[1].split('\n}')[0]
  assert.match(route,/if \(web_app::AppBrowserController::IsWebApp\(browser_window_interface_\)\) \{\s+AddWebAppActions\(root\);/)
  const apps=manager.split('void ActionAppMenuManager::AddWebAppActions(')[1].split('\n}')[0]
  assert.equal(manager.split('WebAppMenuModel::CreateEditAction(').length,2)
  const [tools,footer]=apps.split('builder.AddSection(DisplayType::kFooter,')
  const edit=tools.split('if (auto edit = WebAppMenuModel::CreateEditAction(')[1]
  assert(edit?.trimStart().startsWith('browser_window_interface_)) {'))
  assert(edit.includes('section.AddActionItem(std::move(edit));'))
  assert(footer.includes('section.AddAction(kActionUninstallWebApp);'))
  const menu=files.get('web_app_menu_model.cc')
  const factory=menu.split('WebAppMenuModel::CreateEditAction(')[1].split('\n}')[0]
      .replace(/\s+/g,' ')
  assert(factory.includes('if (!EditableApp(browser)) { return nullptr; }'))
  assert(factory.includes('if (owner) { EditApp(owner.get()); } }, browser->GetWeakPtr());'))
  assert(factory.includes('Builder(std::move(invoke)) .SetText(l10n_util::GetStringUTF16(IDS_EDIT))'))
  assert.equal(menu.split('ShowSettingsShortcutDialog(').length,2)
}

/** Run the settings entry through the same Chromium element harness as Apps. */
export async function checkSettings({component,mocks,events,app,picture}) {
  const files=stageSettings()
  await test('Title-bar dispatch includes Edit in the action menu above Uninstall',()=>{
    checkActionMenu(files)
  })
  await test('The legacy PWA menu and action menu use one window-bound editor',()=>{
    const header=files.get('web_app_menu_model.h')
    const menu=files.get('web_app_menu_model.cc')
    assert(header && menu,'Missing the PWA menu changes')
    const ids=[...header.matchAll(/constexpr int k\w+CommandId = (\d+);/g)].map(m=>m[1])
    assert.equal(new Set(ids).size,ids.length)
    assert(header.includes('kEditAppCommandId'))
    const build=menu.split('void WebAppMenuModel::Build()')[1].replace(/\s+/g,' ')
    assert.equal(build.split('this, kEditAppCommandId,').length,2)
    const installed=build.split('if (app_browser_controller->IsInstalled()) {')[1]
    assert(installed.includes('if (IsCommandIdEnabled(kEditAppCommandId)) { '+
      'AddItemWithStringIdAndVectorIcon(this, kEditAppCommandId, IDS_EDIT,'))
    assert(installed.includes('} AddItemWithIcon( kUninstallAppCommandId,'))
    assert(installed.indexOf('kEditAppCommandId') < installed.indexOf('kUninstallAppCommandId'))
    const [enabled,execute]=menu.split('case kEditAppCommandId:').slice(1)
        .map(s=>s.split('case kUninstallAppCommandId:')[0].replace(/\s+/g,' ').trim())
    assert.equal(enabled,'return EditableApp(browser()) != nullptr;')
    assert.equal(execute,'EditApp(browser()); break;')
    const edit=menu.split('void EditApp(BrowserWindowInterface* browser) {')[1].split('\n}')[0]
        .replace(/\s+/g,' ').trim()
    assert.equal(edit,'if (auto* app = EditableApp(browser)) { '+
      'web_app::internals::ShowSettingsShortcutDialog( browser->GetProfile(), app->app_id(), '+
      'browser->GetWindow()->GetNativeWindow(), base::DoNothing()); }')
    assert.match(menu,/auto\* app = web_app::WebAppBrowserController::From\(browser\);/)
    const gate=menu.split('EditableApp(BrowserWindowInterface* browser) {')[1].split('\n}')[0]
        .replace(/\s+/g,' ')
    assert(gate.includes('if (!app || !app->IsInstalled() || !window || !window->GetNativeWindow() || '+
      '!web_app::internals::CanEditShortcut(browser->GetProfile(), app->app_id())) { '+
      'return nullptr; } return app;'))
    assert.doesNotMatch(menu,/IDC_(?:EXIT|CLOSE_WINDOW)|GetLastActiveBrowser|new ShortcutDialogHost/)
  })
  await test('Only matching browser-owned shortcut operations pass the native guard',()=>{
    checkHostRequests(files.get('app_home_page_handler.cc'))
  })
  await test('Creation and editing use the same verified app name and refresh saved appearance',()=>{
    const handler=files.get('app_home_page_handler.cc')
    const body=handler.split('void AppHomePageHandler::CreateStyledShortcut(')[1]
        .split('void AppHomePageHandler::AppEdited(')[0].replace(/\s+/g,' ')
    assert(body.includes('if (!CanEditShortcut(app_id) || !ValidAppName(name) ||'))
    assert(body.includes('choice.Set("name", name == original ? "" : name); if (host && !editing)'))
    assert(body.includes('if (editing) { choice.Set("replacePin", action == Action::kReplace);'))
    assert(body.includes('auto refreshed = base::BindOnce(&AppHomePageHandler::AppEdited,'))
    assert(body.includes('base::BindPostTaskToCurrentDefault(std::move(refreshed))'))
    assert(body.includes('SynchronizeOsIntegration( app_id, base::BindOnce(std::move(refreshed), true)'))
  })
  const native=files.get('web_app_settings_ui.cc')
  await test('The settings host derives the app from the committed URL and guards the dialog',()=>{
    for(const token of ['GetLastCommittedURL()', 'GetAppIdFromAppSettingsUrl(url)',
        'CanEditShortcut(profile, id)', 'RequestAppearance(bool edit',
        'contents->GetTopLevelNativeWindow()',
        'appearance_receiver_.reset()', 'weak_.InvalidateWeakPtrs()', 'editing_ = true;']) {
      assert(native.includes(token),token)
    }
    const request=native.split('void WebAppSettingsUI::RequestAppearance(')[1]
      .split('editing_ = true;')[0].replace(/\/\/[^\n]*/g,'').replace(/\s+/g,' ')
    assert(request.includes('if (id.empty() || editing_) { std::move(callback).Run(""); return; }'))
    assert(request.includes('if (!edit || !parent || '+
      '!contents->GetPrimaryMainFrame()->HasTransientUserActivation()) { '+
      'Read(std::move(callback), id, ""); return; }'))
    for(const method of ['Read','Reply']){
      const body=native.split('void WebAppSettingsUI::'+method+'(')[1].split('\n}')[0]
      assert(body.includes('if (id != CurrentApp()) {'))
      assert(native.includes('base::BindOnce(&WebAppSettingsUI::'+method+', weak_.GetWeakPtr(),'))
    }
    assert.match(files.get('app_management.mojom'),
      /interface LocalAppAppearance {[^}]*RequestAppearance\(bool edit\) => \(string value\);\s*};/)
    assert.match(files.get('web_app_settings_ui.h'),/mojo::Receiver<app_management::mojom::LocalAppAppearance>/)
    assert.doesNotMatch(files.get('app.ts'), /resources\/js\/cr\.js|sendWithPromise/)
    assert.doesNotMatch(native, /AddMessageHandler\(|RegisterMessageCallback\(/)
    assert.equal(native.split('ShowSettingsShortcutDialog(').length,2)
    assert.match(files.get('app.html.ts'),/id="editApp"[^]*id="uninstall-button"/)
    assert.match(files.get('app.css'),/#appActions\s*{[^}]*flex-wrap: wrap/)
  })
  const tick=()=>new Promise(resolve=>setImmediate(resolve))
  const source=files.get('app.ts')
  for(const [,key] of source.matchAll(/^import '([^']+)';/gm))mocks[key]??={}
  const listen={addListener(){}}
  const handler={getApp:async id=>({app:{id,title:app.name,publisherId:''}}),getApps:async()=>({apps:[]})}
  const callbackRouter={onAppChanged:listen,onAppRemoved:listen}
  const requests=[]
  let response='{}'
  mocks['chrome://resources/js/assert.js']={assert}
  mocks['chrome://resources/js/load_time_data.js']={loadTimeData:{getBoolean:()=>false,getString:()=>''}}
  mocks['chrome://resources/cr_components/app_management/app_management.mojom-webui.js']={
    LocalAppAppearance:{getRemote:()=>({requestAppearance:async(...args)=>{
      requests.push(args)
      return {value:await response}
    }})},
    browserProxyFactory:{getInstance:()=>({handler,callbackRouter})}
  }
  mocks['chrome://resources/cr_components/app_management/util.js']={getAppIcon:()=>app.iconUrl}
  mocks['chrome://resources/cr_elements/i18n_mixin_lit.js']={I18nMixinLit:base=>class extends base { i18n(key){return key} }}
  mocks['./web_app_settings_utils.js']={createDummyApp:()=>({})}
  mocks['./app.css.js']={getCss:()=>[]}
  mocks['./app.html.js']=component('app.html.ts',files.get('app.html.ts'))
  const {AppElement}=component('app.ts',source)
  const settings=new AppElement()
  const edit=()=>events(settings.render(),'click')[0]
  await test('Settings shows Edit, passes no ID, waits for close and refreshes the title and icon',async()=>{
    settings.isConnected=true
    settings.connectedCallback()
    await tick()
    assert.deepEqual(requests,[[false]])
    assert.equal(settings.getTitle_(),app.name)
    assert.equal(edit(),settings.onEditClick_)
    let finish
    response=new Promise(resolve=>{finish=resolve})
    edit().call(settings)
    edit().call(settings)
    assert.deepEqual(requests.slice(1),[[true]])
    assert(settings.editing_)
    finish(JSON.stringify({name:'My app',icon:picture.src}))
    await tick()
    assert.equal(settings.getTitle_(),'My app')
    const view=settings.render()
    assert(view.values.includes(picture.src))
    const index=view.parts.findIndex(part=>part.includes('id="supportedLinksOption"'))
    assert(index>=0)
    assert.equal(view.values[index].title,'My app')
    assert.equal(view.values[index].id,app.id)
    assert.equal(settings.app_.title,app.name,'The managed record remains unmodified')
    assert(!settings.editing_)
  })
  await test('A late read cannot overwrite the current appearance or release a busy editor',async()=>{
    const page=new AppElement()
    const start=requests.length
    const read=Promise.withResolvers()
    response=read.promise
    page.isConnected=true
    page.connectedCallback()
    await tick()
    page.isConnected=false
    response=JSON.stringify({name:'Latest',icon:picture.src})
    page.isConnected=true
    page.connectedCallback()
    await tick()
    assert.equal(page.getTitle_(),'Latest')
    const dialog=Promise.withResolvers()
    response=dialog.promise
    page.onEditClick_()
    assert.deepEqual(requests.slice(start),[[false],[false],[true]])
    assert(page.editing_)
    read.resolve(JSON.stringify({name:'Previous',icon:''}))
    await tick()
    assert.equal(page.getTitle_(),'Latest')
    assert(page.render().values.includes(picture.src))
    assert(page.editable_)
    assert(page.editing_)
    page.onEditClick_()
    assert.equal(requests.length,start+3)
    dialog.resolve(JSON.stringify({name:'Edited',icon:picture.src}))
    await tick()
    assert.equal(page.getTitle_(),'Edited')
    assert(!page.editing_)
  })
  await test('Settings ignores detached and rejected replies and hides Edit for an unavailable app',async()=>{
    response=Promise.reject(new Error('connection closed'))
    edit().call(settings)
    await tick()
    assert.equal(settings.getTitle_(),'My app')
    assert(!settings.editing_)
    response=JSON.stringify({name:'stale',icon:'https://invalid.example'})
    edit().call(settings)
    settings.isConnected=false
    await tick()
    assert.equal(settings.getTitle_(),'My app')
    settings.isConnected=true
    response=''
    edit().call(settings)
    await tick()
    assert.equal(settings.getTitle_(),app.name)
    assert(!settings.render().values.includes(picture.src))
    assert(!settings.editable_)
    assert.notEqual(edit(),settings.onEditClick_)
    const count=requests.length
    settings.onEditClick_()
    assert.equal(requests.length,count)
  })
}
