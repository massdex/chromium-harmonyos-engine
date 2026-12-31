// Node 22+ on the pinned HarmonyOS port, through harden.mjs.
// These toggles filter the controls each app already provides.
const controls = [
  ['kShowWebAppBack', 'browser.show_web_app_back', 'Back button'],
  ['kShowWebAppReload', 'browser.show_web_app_reload', 'Reload button'],
  ['kShowWebAppIcon', 'browser.show_web_app_icon', 'App icon'],
  ['kShowWebAppTitle', 'browser.show_web_app_title', 'App title']
]

const settings = `    <div role="group" aria-labelledby="webAppTitleBar">
      <div class="cr-row">
        <div class="flex cr-padded-text">
          <div id="webAppTitleBar">Web app title bars</div>
          <div class="secondary">
            Applies to web apps in this profile. Back and Reload are available
            only in apps that provide them.
          </div>
        </div>
      </div>
${controls.map(([, key, label]) => `      <settings-toggle-button class="hr"
          pref-key="${key}" label="${label}">
      </settings-toggle-button>`).join('\n')}
    </div>
`

function patchPreferences(stage) {
  const home = 'inline constexpr char kShowHomeButton[] = "browser.show_home_button";'
  const register = '  registry->RegisterBooleanPref(prefs::kShowHomeButton, false,'
  const allow = '  (*s_allowlist)[::prefs::kShowHomeButton] = settings_api::PrefType::kBoolean;'
  const row = '    <div id="colorSchemeModeRow" class="cr-row"'
  stage('chrome/common/pref_names.h', '6fbf16be8162098448e9cdea4a2a9c568403e8c674bcce40c32f92a81a5e4040', [
    [home, home + '\n\n// Compact web app title bar visibility, local to this profile.\n' +
      controls.map(([name, key]) => `inline constexpr char ${name}[] = "${key}";`).join('\n')]
  ])
  stage('chrome/browser/ui/browser_ui_prefs.cc', 'ee729a1902d9e3c2e4fcd2309d2ad0dbd958f22e6729d58a0c02158a1743145b', [
    [register, controls.map(([name]) =>
      `  registry->RegisterBooleanPref(prefs::${name}, true);\n`).join('') + register]
  ])
  stage('chrome/browser/extensions/api/settings_private/prefs_util.cc', '7d9897e3a88819761d69afaab3d2b36cb99cb8c4214e9658fc8f34f5bf1257c6', [
    [allow, allow + controls.map(([name]) =>
      `\n  (*s_allowlist)[::prefs::${name}] = settings_api::PrefType::kBoolean;`).join('')]
  ])
  stage('chrome/browser/resources/settings/appearance_page/appearance_page.html.ts', '140f723031fa6e3383d08fdc7c29d98bfc0726f17a8554a3410249fcfddcd0b8', [
    [row, settings + row]
  ])
}

const toolbar = 'chrome/browser/ui/views/web_apps/frame_toolbar/web_app_frame_toolbar_view'
const navigation = `void WebAppFrameToolbarView::SetNavigationButtonsVisible(bool back,
                                                         bool reload) {
  // Chromium only creates this container for minimal-ui windows.
  if (!left_container_) {
    return;
  }
  left_container_->back_button()->SetVisible(back);
  auto* reload_button = left_container_->reload_button();
  if (reload_button) {
    reload_button->SetVisible(reload);
  }
  left_container_->SetVisible(back || (reload_button && reload));
}

`

function patchNavigation(stage) {
  const declaration = '  void UpdateStatusIconsVisibility();'
  const definition = 'void WebAppFrameToolbarView::UpdateStatusIconsVisibility() {'
  stage(toolbar + '.h', '8dbcf50bae273a5a50d680d4e10766b93cd7546642241da64a137560f3d3d4d3', [
    [declaration, `  // Show or hide existing buttons without changing their commands.
  void SetNavigationButtonsVisible(bool back, bool reload);

` + declaration]
  ])
  stage(toolbar + '.cc', 'a0a8b8f6cabe909f00dd080415b2fa00cd18e9c2dee78f1f6a573add4ddc27dd', [
    [definition, navigation + definition]
  ])
}

const visibility = `  void SetTitleVisibility(bool icon, bool title) {
    show_title_ = title;
    SetHandlesTooltips(title);
    if (show_icon_ != icon) {
      show_icon_ = icon;
      // Icon insets change the cached text rectangle even if the frame
      // keeps exactly the same bounds. Recompute elision and AX offsets.
      views::Label::OnBoundsChanged(bounds());
      PreferredSizeChanged();
    }
    SchedulePaint();
  }

`

// The BrowserView owns both the registrar and the child views. Read their
// current pointers on notification, including during window teardown.
const observe = `
      if (views::IsViewClass<WebAppTitle>(web_app_window_title_.get())) {
        auto refresh = base::BindRepeating(
            [](BrowserView* view) {
              auto* title = views::AsViewClass<WebAppTitle>(
                  view->web_app_window_title_.get());
              if (!title) {
                return;
              }
              const auto* service = view->GetProfile()->GetPrefs();
              view->web_app_frame_toolbar_->SetNavigationButtonsVisible(
                  service->GetBoolean(prefs::kShowWebAppBack),
                  service->GetBoolean(prefs::kShowWebAppReload));
              title->SetTitleVisibility(
                  service->GetBoolean(prefs::kShowWebAppIcon),
                  service->GetBoolean(prefs::kShowWebAppTitle));
              view->InvalidateLayout();
            },
            base::Unretained(this));
        registrar_.AddMultiple(
            {${controls.map(([name]) => 'prefs::' + name).join(',\n             ')}},
            refresh);
        refresh.Run();
      }`

/** Bind compact PWA title controls to this profile's Appearance preferences. */
export function patchTitleControls(stage) {
  patchPreferences(stage)
  patchNavigation(stage)
  const insets = '  gfx::Insets GetInsets() const override {\n    gfx::Insets padding = views::Label::GetInsets();'
  const member = '  const raw_ref<BrowserView> browser_;\n};\n\nBEGIN_METADATA(WebAppTitle)'
  const created = '      web_app_window_title_->SetID(VIEW_ID_WINDOW_TITLE);'
  stage('chrome/browser/ui/views/frame/browser_view.cc', '1aecc320353bdd224503ff29e7d731900c49db279844bc079ce331adadb619fa', [
    [insets, visibility + insets],
    [member, '  bool show_icon_ = false;\n  bool show_title_ = false;\n' + member],
    ['    views::Label::OnPaint(canvas);', `    // Preserve the label and window names for accessibility.
    if (show_title_) {
      views::Label::OnPaint(canvas);
    } else {
      views::View::OnPaint(canvas);
    }`],
    ['    return width() >= IconSpace() + kIconSize && height() >= kIconSize;',
     `    return show_icon_ &&
           width() >= IconSpace() + kIconSize && height() >= kIconSize;`],
    [created, created + observe]
  ])
}
