// Node 22+ on any host with the pinned port, staged by build/harden.mjs.
import {patchCategories} from './categories.mjs'
const panel = 'chrome/browser/ui/webui/side_panel/customize_chrome/'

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
// Promotional screenshots are not part of a theme manifest. Pass only
// validated RGB values to the panel, never extension URLs or file paths.
SkColor PreviewColor(const base::DictValue* colors,
                     const char* part,
                     SkColor fallback) {
  const auto* rgb = colors ? colors->FindList(part) : nullptr;
  if (!rgb || rgb->size() < 3) {
    return fallback;
  }
  for (size_t i = 0; i < 3; ++i) {
    auto channel = (*rgb)[i].GetIfInt();
    if (!channel || *channel < 0 || *channel > 255) {
      return fallback;
    }
  }
  return SkColorSetRGB((*rgb)[0].GetInt(), (*rgb)[1].GetInt(),
                       (*rgb)[2].GetInt());
}

side_panel::mojom::ThirdPartyThemeInfoPtr ThemePreview(
    const extensions::Extension& extension,
    const ui::ColorProvider& provider) {
  const auto* colors = extensions::ThemeInfo::GetColors(&extension);
  return side_panel::mojom::ThirdPartyThemeInfo::New(
      extension.id(), extension.name(),
      PreviewColor(colors, "frame", provider.GetColor(ui::kColorFrameActive)),
      PreviewColor(colors, "toolbar", provider.GetColor(kColorToolbar)),
      PreviewColor(colors, "ntp_background",
                   provider.GetColor(kColorNewTabPageBackground)));
}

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
          themes.push_back(ThemePreview(*entry, web_contents_->GetColorProvider()));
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
        ['  // Human-readable theme name.\n  string name;', `  // Human-readable theme name.
  string name;
  skia.mojom.SkColor frame;
  skia.mojom.SkColor toolbar;
  skia.mojom.SkColor background;`],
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
#include "base/values.h"
#include "chrome/common/extensions/manifest_handlers/theme_handler.h"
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
        [`      auto third_party_theme_info =
          side_panel::mojom::ThirdPartyThemeInfo::New();
      third_party_theme_info->id = theme_extension->id();
      third_party_theme_info->name = theme_extension->name();
      theme->third_party_theme_info = std::move(third_party_theme_info);`,
         `      theme->third_party_theme_info =
          ThemePreview(*theme_extension, web_contents_->GetColorProvider());`],
        [open, eligibility + open],
        [follow, endpoints + follow],
      ])
}

/** Keep user-installed Web Store themes available in Change theme. */
export function patchInstalledThemes(stage) {
  patchThemeService(stage)
  patchHandler(stage)
  patchCategories(stage)
}
