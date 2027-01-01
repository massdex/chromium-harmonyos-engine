// Node 22+ on any host with the pinned port, staged by build/harden.mjs.
const panel = 'chrome/browser/ui/webui/side_panel/customize_chrome/'
const resources = 'chrome/browser/resources/side_panel/customize_chrome/'

// Keep the service independent of the WebUI and its Mojo types.
const storeTheme = 'bool IsUserStoreTheme(const extensions::Extension& extension)'
const selectTheme = `void SelectStoreTheme(Profile* profile,
                      ThemeService* service,
                      const extensions::Extension& extension,
                      base::OnceClosure finished)`

const service = `namespace ohos_themes {

${storeTheme} {
  using extensions::mojom::ManifestLocation;
  return extension.is_theme() && extension.from_webstore() &&
         extension.location() == ManifestLocation::kInternal &&
         !extension.may_be_untrusted() &&
         !extension.was_installed_by_default() &&
         !extension.was_installed_by_oem() &&
         !(extension.creation_flags() &
           extensions::Extension::INSTALLED_VIA_CDP);
}

// Enabling synchronously calls OnExtensionLoaded, but building the theme
// finishes later. Hand the completion to that specific build on the UI thread.
struct Selection : base::SupportsUserData::Data {
  std::string id;
  base::OnceClosure finished;
};
constexpr char kSelection[] = "ohos_themes.selection";

${selectTheme} {
  if (profile->GetUserData(kSelection)) {
    return;
  }
  auto request = std::make_unique<Selection>();
  request->id = extension.id();
  request->finished = std::move(finished);
  profile->SetUserData(kSelection, std::move(request));
  if (extensions::ExtensionRegistry::Get(profile)
          ->disabled_extensions().Contains(extension.id())) {
    service->RevertToExtensionTheme(extension.id());
  } else {
    service->SetTheme(&extension);
  }
  // A refused activation never starts a build. Dropping its callback reports
  // failure through the caller's default Mojo reply.
  profile->RemoveUserData(kSelection);
}

}  // namespace ohos_themes

`

const buildReply = `  base::OnceClosure reply = base::BindOnce(
      &ThemeService::OnThemeBuiltFromExtension, weak_ptr_factory_.GetWeakPtr(),
      extension->id(), pack, suppress_infobar);
  auto* selection = static_cast<ohos_themes::Selection*>(
      profile_->GetUserData(ohos_themes::kSelection));
  if (selection && selection->id == extension->id() && selection->finished) {
    reply = std::move(reply).Then(std::move(selection->finished));
  }
`

function patchThemeService(stage) {
  const include = '#include "base/scoped_observation.h"'
  const set = 'void ThemeService::SetTheme(const extensions::Extension* extension) {'
  const post = '  build_extension_task_tracker_.PostTaskAndReply('
  const unused = '    if (extension->is_theme() && extension->id() != current_theme &&'
  stage('chrome/browser/themes/theme_service.cc',
      '2d41d376ca42817cb8638c48062dbb8104b66d2e90784dd3ac5e69bf82b394d8', [
        [include, include + '\n#include "base/supports_user_data.h"'],
        [set, service + set],
        [post, buildReply + post],
        [`      base::BindOnce(&ThemeService::OnThemeBuiltFromExtension,
                     weak_ptr_factory_.GetWeakPtr(), extension->id(), pack,
                     suppress_infobar));`, '      std::move(reply));'],
        [unused, `    // Closing an undo bar can run cleanup before the previous theme
    // is disabled. Keep user themes in either state for Change theme.
    if (ohos_themes::IsUserStoreTheme(*extension)) {
      continue;
    }
` + unused],
      ])
}

const eligibility = `#if BUILDFLAG(ENABLE_EXTENSIONS)
extensions::ExtensionRegistry* ThemeRegistry(Profile* profile,
                                             ThemeService* service) {
  if (!profile->IsRegularProfile() || profile->IsOffTheRecord() ||
      profile->IsChild() || enterprise_util::IsBrowserManaged(profile) ||
      service->UsingPolicyTheme()) {
    return nullptr;
  }
  auto* system = extensions::ExtensionSystem::Get(profile);
  if (!system || !system->is_ready() || !system->management_policy() ||
      !extensions::ExtensionPrefs::Get(profile) ||
      !extensions::ExtensionRegistrar::Get(profile)) {
    return nullptr;
  }
  return extensions::ExtensionRegistry::Get(profile);
}

const extensions::Extension* SelectableTheme(
    Profile* profile,
    const extensions::ExtensionRegistry& registry,
    const std::string& id) {
  if (!crx_file::id_util::IdIsValid(id)) {
    return nullptr;
  }
  // Set lookups are exact. Registry states may overlap during a transition.
  const auto* enabled = registry.enabled_extensions().GetByID(id);
  const auto* disabled = registry.disabled_extensions().GetByID(id);
  const auto* theme = enabled ? enabled : disabled;
  if (!theme || (enabled && disabled) || theme->id() != id ||
      !ohos_themes::IsUserStoreTheme(*theme) ||
      registry.blocked_extensions().Contains(id) ||
      registry.blocklisted_extensions().Contains(id) ||
      registry.terminated_extensions().Contains(id)) {
    return nullptr;
  }
  auto* prefs = extensions::ExtensionPrefs::Get(profile);
  if (disabled ? !prefs->HasOnlyDisableReason(
                     id, extensions::disable_reason::DISABLE_USER_ACTION)
               : prefs->IsExtensionDisabled(id)) {
    return nullptr;
  }
  auto* policy = extensions::ExtensionSystem::Get(profile)->management_policy();
  // MustRemainDisabled also checks UserMayLoad.
  if (policy->MustRemainDisabled(theme, nullptr) ||
      policy->MustRemainEnabled(theme, nullptr) ||
      policy->MustRemainInstalled(theme, nullptr) ||
      !policy->UserMayModifySettings(theme, nullptr) ||
      extensions::blocklist_prefs::GetExtensionBlocklistState(id, prefs) !=
          extensions::BitMapBlocklistState::NOT_BLOCKLISTED) {
    return nullptr;
  }
  const auto record = prefs->GetInstalledExtensionInfo(id);
  if (prefs->IsExternalExtensionUninstalled(id) || !record ||
      !record->extension_manifest ||
      record->extension_location != theme->location() ||
      record->extension_path != theme->path()) {
    return nullptr;
  }
  return theme;
}
#endif

`
const endpoints = `void CustomizeChromePageHandler::GetInstalledThemes(
    GetInstalledThemesCallback callback) {
  std::vector<side_panel::mojom::ThirdPartyThemeInfoPtr> themes;
#if BUILDFLAG(ENABLE_EXTENSIONS)
  if (auto* registry = ThemeRegistry(profile_, theme_service_)) {
    for (const auto* entries : {&registry->enabled_extensions(),
                                &registry->disabled_extensions()}) {
      for (const auto& entry : *entries) {
        if (entry->is_theme() &&
            SelectableTheme(profile_, *registry, entry->id())) {
          themes.push_back(side_panel::mojom::ThirdPartyThemeInfo::New(
              entry->id(), entry->name()));
        }
      }
    }
    // Keep keyboard focus on the same item when enabled and disabled swap.
    std::ranges::sort(themes, [](const auto& a, const auto& b) {
      return a->id < b->id;
    });
  }
#endif
  std::move(callback).Run(std::move(themes));
}

void CustomizeChromePageHandler::ApplyInstalledTheme(
    const std::string& id,
    ApplyInstalledThemeCallback callback) {
#if BUILDFLAG(ENABLE_EXTENSIONS)
  auto* registry = ThemeRegistry(profile_, theme_service_);
  const auto* theme =
      registry ? SelectableTheme(profile_, *registry, id) : nullptr;
  if (theme && id != theme_service_->GetThemeID()) {
    ohos_themes::SelectStoreTheme(
        profile_, theme_service_, *theme,
        base::BindOnce(
            [](base::WeakPtr<CustomizeChromePageHandler> handler,
               const std::string& id, ApplyInstalledThemeCallback callback) {
              if (handler) {
                auto* service = handler->theme_service_.get();
                std::move(callback).Run(service->UsingExtensionTheme() &&
                                        service->GetThemeID() == id);
              }
            },
            weak_ptr_factory_.GetWeakPtr(), id,
            mojo::WrapCallbackWithDefaultInvokeIfNotRun(
                std::move(callback), false)));
    return;
  }
#endif
  std::move(callback).Run(false);
}

`

function patchHandler(stage) {
  const handler = panel + 'customize_chrome_page_handler.'
  const method = '  void SetFollowDeviceTheme(bool follow) override;'
  const follow = 'void CustomizeChromePageHandler::SetFollowDeviceTheme(bool follow) {'
  const open = 'void OpenWebPage(Profile* profile, const GURL& url) {'
  stage(panel + 'customize_chrome.mojom',
      '132b23e0ba439d20970799b3cfde8c049c973ecacbc53b4dbb6d612f67f5b2c1', [
        ['  SetFollowDeviceTheme(bool follow);', `  SetFollowDeviceTheme(bool follow);

  // Only installed user themes in this profile, independent of NTP images.
  GetInstalledThemes() => (array<ThirdPartyThemeInfo> themes);
  ApplyInstalledTheme(string id) => (bool applied);`],
      ])
  stage(handler + 'h',
      '3c8c39cf552233308403653e9bf157ba834d9eba5226aaaa42e616fca3be0f8e', [
        [method, method + `
  void GetInstalledThemes(GetInstalledThemesCallback callback) override;
  void ApplyInstalledTheme(const std::string& id,
                           ApplyInstalledThemeCallback callback) override;`],
      ])
  stage(handler + 'cc',
      '16aa5e5e2cca6fbb1693aa76b2f866b29df33f8ee6ae2601bcb67ab4cd8e090a', [
        ['namespace {', `#if BUILDFLAG(ENABLE_EXTENSIONS)
#include "components/crx_file/id_util.h"
#include "extensions/browser/blocklist_extension_prefs.h"
#include "extensions/browser/extension_prefs.h"
#include "extensions/browser/extension_registrar.h"
#include "extensions/browser/extension_system.h"
#include "extensions/browser/management_policy.h"

namespace ohos_themes {
${storeTheme};
${selectTheme};
}  // namespace ohos_themes
#endif

namespace {`],
        [open, eligibility + open],
        [follow, endpoints + follow],
      ])
}

const actions = `  private async refreshInstalledThemes_() {
    try {
      const {themes} = await this.apiProxy_.handler.getInstalledThemes();
      this.installedThemes_ = themes;
    } catch {
      this.installedThemes_ = [];
      this.themeError_ = true;
    }
  }

  protected async applyInstalledTheme_(id: string) {
    if (this.applyingTheme_ || this.theme_?.thirdPartyThemeInfo?.id === id) {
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
    <section id="installedThemes" aria-labelledby="installedThemesTitle"
        aria-busy="\${this.applyingTheme_}">
      <h3 id="installedThemesTitle">$i18n{themesOnDevice}</h3>
      \${this.installedThemes_.map(item => html\`
        <cr-button @click="\${() => this.applyInstalledTheme_(item.id)}"
            aria-pressed="\${this.theme_?.thirdPartyThemeInfo?.id === item.id}">
          <bdi dir="auto">\${item.name}</bdi>
        </cr-button>
      \`)}
    </section>
  \` : ''}
  \${this.themeError_ ? html\`
    <div id="themeError" role="alert">$i18n{genericErrorTitle}</div>
  \` : ''}
`

const styles = `#installedThemes,
#themeError {
  margin: 0 var(--sp-card-inline-padding) 16px;
}

#installedThemes cr-button {
  display: flex;
  margin-block: 8px;
  width: 100%;
}

#installedThemes bdi {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

#installedThemes [aria-pressed="true"] {
  --cr-button-border: 2px solid currentColor;
  font-weight: bold;
}

#themeError {
  color: var(--cr-primary-text-color);
}

`

function patchCategories(stage) {
  const categories = resources + 'categories.'
  const heading = '      {"categoriesHeader", IDS_NTP_CUSTOMIZE_THEMES_HEADER},'
  const grid = '  <cr-grid columns="6" disable-arrow-navigation>'
  const properties = '      collections_: {type: Array},'
  const focus = '  focusOnBackButton() {'
  stage(panel + 'customize_chrome_ui.cc',
      'a539fd19df83bf28de45a58c58aa6425a7ba6ea6c4f5881a5c5647dbd1b86093', [
        [heading, heading + '\n      {"themesOnDevice", IDS_WEBAUTHN_THIS_DEVICE_LABEL},'],
      ])
  stage(categories + 'ts',
      '36e4155968951cd34ca264f851ec72ef14c3f72f057ae1fa0256d113569274f0', [
        ["import './check_mark_wrapper.js';",
         `import 'chrome://resources/cr_elements/cr_button/cr_button.js';
import './check_mark_wrapper.js';`],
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
      [[grid, buttons + grid]])
  stage(categories + 'css',
      'e818f5d601b3363a6170c28f2b1b516d06f14a7a30452914a2b9d6f2e3d1be28',
      [['cr-grid {', styles + 'cr-grid {']])
}

/** Keep user-installed Web Store themes available in Change theme. */
export function patchInstalledThemes(stage) {
  patchThemeService(stage)
  patchHandler(stage)
  patchCategories(stage)
}
