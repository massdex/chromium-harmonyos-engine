/** Extend the port's single WebAppAdapter with asynchronous calls into the shell. */
export function patchAdapter(stage) {
  stage('ohos/adapter/web_app/web_app_adapter.h', '3163ac7e5880f618f458c3323f0b866da4073e5c5f9cb7bfbbee96688f5320f0', [
    ['#include <string>',
     `#include <cstdint>
#include <functional>
#include <memory>
#include <string>
#include <utility>`],
    ['  bool openAsWindow = true;',
     `  bool openAsWindow = true;
  std::string shortcutStyle = "";`],
    ['  bool CreateDesktopShortcut(',
     `  // The JS bridge copies std::function. Its copies must share one reply.
  template <typename Result = std::string, typename Callback>
  static std::function<void(Result)> ReplyOnce(Callback callback) {
    auto reply = std::make_shared<Callback>(std::move(callback));
    return [reply](Result result) {
      if (*reply) {
        std::move(*reply).Run(std::move(result));
      }
    };
  }

  // Reuse the shortcut handler asynchronously on the browser UI thread.
  void EditApp(const DesktopShortcut& shortcut, std::function<void(bool)> reply);

  void UseAppControls(int32_t widget, std::function<void(bool)> reply);

  void LauncherIcon(const std::string& name,
                    std::function<void(std::string)> reply);

  // Return a preview via the ArkUI picker without blocking the browser.
  void GetShortcutPreview(const std::string& app_id,
                          const std::string& icon,
                          int request,
                          uint32_t selection,
                          std::function<void(std::string)> reply);

  bool CreateDesktopShortcut(`]
  ])
  stage('ohos/adapter/web_app/web_app_adapter.cc', 'e4ad60f8af772befd07417995ec34da9f0c5e90b1fa54d2bbb84193e7ccbaa6d', [
    ['bool WebAppAdapter::CreateDesktopShortcut(',
     `void WebAppAdapter::EditApp(const DesktopShortcut& shortcut,
                            std::function<void(bool)> reply) {
  auto* func = ohos::adapter::GetJSFunction("WebAppAdapter.CreateDesktopShortcut");
  if (!func) {
    reply(false);
    return;
  }
  func->InvokeAsync<void>(shortcut, reply);
}

void WebAppAdapter::UseAppControls(int32_t widget,
                                   std::function<void(bool)> reply) {
  auto* func = ohos::adapter::GetJSFunction("WebAppAdapter.UseAppControls");
  if (!func) {
    reply(false);
    return;
  }
  func->InvokeAsync<void>(widget, reply);
}

void WebAppAdapter::LauncherIcon(
    const std::string& name,
    std::function<void(std::string)> reply) {
  auto* func = ohos::adapter::GetJSFunction("WebAppAdapter.LauncherIcon");
  if (!func) {
    reply("");
    return;
  }
  func->InvokeAsync<void>(name, reply);
}

void WebAppAdapter::GetShortcutPreview(
    const std::string& app_id,
    const std::string& icon,
    int request,
    uint32_t selection,
    std::function<void(std::string)> reply) {
  auto* func = ohos::adapter::GetJSFunction("WebAppAdapter.GetShortcutPreview");
  if (!func) {
    reply("");
    return;
  }
  func->InvokeAsync<void>(app_id, icon, request, selection, reply);
}

bool WebAppAdapter::CreateDesktopShortcut(`],
    ['  JSBIND_PROPERTY(openAsWindow);',
     `  JSBIND_PROPERTY(openAsWindow);
  JSBIND_PROPERTY(shortcutStyle);`]
  ])
}
