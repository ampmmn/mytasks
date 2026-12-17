#include <winsock2.h>
#include <windows.h>
#include <imm.h>
#include <shellapi.h>
#include <shlobj.h>
#include <wtsapi32.h>

#include <algorithm>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cwchar>
#include <filesystem>
#include <memory>
#include <optional>
#include <stdexcept>
#include <string>
#include <string_view>
#include <thread>
#include <utility>
#include <vector>

#include <wrl.h>
#include <wrl/event.h>
#include <WebView2.h>

#include "third_party/nlohmann/json.hpp"

#include "app_store.h"
#include "command_line.h"
#include "external_editor.h"
#include "http_server.h"
#include "ime_focus.h"

namespace {

constexpr wchar_t kWindowClassName[] = L"MyTasksMainWindow";
constexpr wchar_t kWindowTitle[] = L"mytasks";
constexpr wchar_t kSingleInstanceName[] = L"Local\\mytasks-desktop-application";
constexpr UINT kDisableImeMessage = WM_APP + 1;
constexpr UINT kTrayIconMessage = WM_APP + 2;
constexpr UINT kExternalEditorResultMessage = WM_APP + 3;
constexpr UINT kOpenCommentDialogMessage = WM_APP + 4;
constexpr UINT kTrayIconId = 1;
constexpr UINT_PTR kIdleWarningTimerId = 1;
constexpr UINT_PTR kOverrunWarningTimerId = 2;
constexpr UINT_PTR kScreenLockTimerId = 3;
constexpr UINT kWarningDelayMilliseconds = 5 * 60 * 1000;
constexpr UINT kScreenLockInterruptDelayMilliseconds = 5 * 60 * 1000;

std::filesystem::path KnownFolderPath(REFKNOWNFOLDERID folderId) {
    PWSTR path = nullptr;
    const HRESULT result = SHGetKnownFolderPath(folderId, KF_FLAG_CREATE, nullptr, &path);
    if (FAILED(result) || !path) throw std::runtime_error("Windowsのユーザーフォルダーを取得できませんでした。");
    const std::filesystem::path resultPath(path);
    CoTaskMemFree(path);
    return resultPath;
}

MyTasks::CommandLineOptions CommandLineOptionsFromProcess() {
    int argumentCount = 0;
    LPWSTR* arguments = CommandLineToArgvW(GetCommandLineW(), &argumentCount);
    if (!arguments) throw std::runtime_error("起動引数を解析できませんでした。");

    std::vector<std::wstring> argumentValues;
    try {
        argumentValues.reserve(static_cast<std::size_t>(std::max(argumentCount, 0)));
        for (int index = 0; index < argumentCount; ++index) argumentValues.emplace_back(arguments[index]);
    } catch (...) {
        LocalFree(arguments);
        throw;
    }
    LocalFree(arguments);

#ifdef MYTASKS_ENABLE_DEBUG_OPTIONS
    return MyTasks::ParseCommandLine(argumentValues, true);
#else
    return MyTasks::ParseCommandLine(argumentValues, false);
#endif
}

void ShowStartupError(const std::string& error) {
    const int length = MultiByteToWideChar(CP_UTF8, 0, error.c_str(), -1, nullptr, 0);
    std::wstring message(static_cast<std::size_t>(std::max(length, 1)), L'\0');
    if (length > 1) MultiByteToWideChar(CP_UTF8, 0, error.c_str(), -1, message.data(), length);
    MessageBoxW(nullptr, message.c_str(), kWindowTitle, MB_OK | MB_ICONERROR);
}

std::string Utf8FromWide(std::wstring_view value) {
    if (value.empty()) return {};
    const int size = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, value.data(), static_cast<int>(value.size()), nullptr, 0, nullptr, nullptr);
    if (size <= 0) return {};
    std::string result(static_cast<std::size_t>(size), '\0');
    if (WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, value.data(), static_cast<int>(value.size()), result.data(), size, nullptr, nullptr) <= 0) return {};
    return result;
}

std::wstring WideFromUtf8(std::string_view value) {
    if (value.empty()) return {};
    const int size = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(), static_cast<int>(value.size()), nullptr, 0);
    if (size <= 0) return {};
    std::wstring result(static_cast<std::size_t>(size), L'\0');
    if (MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(), static_cast<int>(value.size()), result.data(), size) <= 0) return {};
    return result;
}

std::string UtcNowIso8601() {
    SYSTEMTIME time{};
    GetSystemTime(&time);
    char buffer[32]{};
    std::snprintf(buffer, sizeof(buffer), "%04u-%02u-%02uT%02u:%02u:%02u.000Z", time.wYear, time.wMonth, time.wDay, time.wHour, time.wMinute, time.wSecond);
    return buffer;
}

void OpenExternalHttpUrl(HWND window, std::string_view url) {
    if (url.empty() || url.size() > 32760 || url.find('\0') != std::string_view::npos) return;
    if (!url.starts_with("http://") && !url.starts_with("https://")) return;

    const int wideSize = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, url.data(), static_cast<int>(url.size()), nullptr, 0);
    if (wideSize <= 0) return;

    std::wstring wideUrl(static_cast<std::size_t>(wideSize), L'\0');
    if (MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, url.data(), static_cast<int>(url.size()), wideUrl.data(), wideSize) <= 0) return;
    ShellExecuteW(window, L"open", wideUrl.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
}

HWND BringExistingWindowToFront() {
    HWND existingWindow = nullptr;
    for (int attempt = 0; attempt < 20 && !existingWindow; ++attempt) {
        existingWindow = FindWindowW(kWindowClassName, kWindowTitle);
        if (!existingWindow) std::this_thread::sleep_for(std::chrono::milliseconds(50));
    }
    if (!existingWindow) return nullptr;
    if (IsIconic(existingWindow)) ShowWindow(existingWindow, SW_RESTORE);
    else if (IsZoomed(existingWindow)) ShowWindow(existingWindow, SW_SHOWMAXIMIZED);
    else ShowWindow(existingWindow, SW_SHOW);
    SetForegroundWindow(existingWindow);
    return existingWindow;
}

class Application final {
public:
    Application(HttpServer& server, std::filesystem::path webViewDataPath, bool openCommentDialogOnStartup)
        : server_(server), origin_(server.Origin()), startUrl_(server.StartUrl()), webViewDataPath_(std::move(webViewDataPath)), openCommentDialogRequested_(openCommentDialogOnStartup) {
    }

    void SetWindow(HWND window) {
        window_ = window;
    }

    std::optional<AppStore::WindowPlacement> LastWindowPlacement() const {
        return lastWindowPlacement_;
    }

    bool InitializeTrayIcon() {
        if (!window_) return false;

        trayIconData_ = {};
        trayIconData_.cbSize = sizeof(trayIconData_);
        trayIconData_.hWnd = window_;
        trayIconData_.uID = kTrayIconId;
        trayIconData_.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP;
        trayIconData_.uCallbackMessage = kTrayIconMessage;
        trayIconData_.hIcon = LoadIconW(nullptr, IDI_APPLICATION);
        wcscpy_s(trayIconData_.szTip, L"mytasks");

        trayIconRegistered_ = Shell_NotifyIconW(NIM_ADD, &trayIconData_) != FALSE;
        return trayIconRegistered_;
    }

    bool InitializeSessionNotifications() {
        if (!window_) return false;
        sessionNotificationsRegistered_ = WTSRegisterSessionNotification(window_, NOTIFY_FOR_THIS_SESSION) != FALSE;
        return sessionNotificationsRegistered_;
    }

    void InitializeWebView() {
        const auto dataPath = webViewDataPath_.wstring();
        const HRESULT result = CreateCoreWebView2EnvironmentWithOptions(
            nullptr,
            dataPath.c_str(),
            nullptr,
            Microsoft::WRL::Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>(
                [this](HRESULT environmentResult, ICoreWebView2Environment* environment) -> HRESULT {
                    if (FAILED(environmentResult) || !environment) {
                        ShowStartupError(L"WebView2 Runtimeを初期化できませんでした。WebView2 Runtimeがインストールされているか確認してください。");
                        return environmentResult;
                    }
                    return environment->CreateCoreWebView2Controller(
                        window_,
                        Microsoft::WRL::Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>(
                            [this](HRESULT controllerResult, ICoreWebView2Controller* controller) -> HRESULT {
                                if (FAILED(controllerResult) || !controller) {
                                    ShowStartupError(L"WebView2ウィンドウを作成できませんでした。");
                                    return controllerResult;
                                }
                                controller_ = controller;
                                controller_->get_CoreWebView2(&webView_);
                                if (!webView_) {
                                    ShowStartupError(L"WebView2の制御インターフェイスを取得できませんでした。");
                                    return E_FAIL;
                                }
                                ConfigureWebView();
                                controller_->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
                                ResizeWebView();
                                return webView_->Navigate(startUrl_.c_str());
                            }).Get());
                }).Get());
        if (FAILED(result)) ShowStartupError(L"WebView2の初期化を開始できませんでした。");
    }

    LRESULT HandleMessage(UINT message, WPARAM wParam, LPARAM lParam) {
        switch (message) {
        case WM_SIZE:
            ResizeWebView();
            return 0;
        case WM_SETFOCUS:
            if (controller_) controller_->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
            return 0;
        case WM_ACTIVATE:
            if (LOWORD(wParam) != WA_INACTIVE) PostMessageW(window_, kDisableImeMessage, 0, 0);
            return DefWindowProcW(window_, message, wParam, lParam);
        case kDisableImeMessage:
            DisableImeForFocusedWindow();
            return 0;
        case kTrayIconMessage:
            if (static_cast<UINT>(wParam) == kTrayIconId && LOWORD(lParam) == WM_LBUTTONDBLCLK) {
                ShowWindow(window_, IsIconic(window_) ? SW_RESTORE : SW_SHOW);
                SetForegroundWindow(window_);
            }
            return 0;
        case kExternalEditorResultMessage: {
            std::unique_ptr<std::string> payload(reinterpret_cast<std::string*>(lParam));
            if (payload) PostWebViewJson(*payload);
            return 0;
        }
        case kOpenCommentDialogMessage:
            RequestOpenCommentDialog();
            return 0;
        case WM_WTSSESSION_CHANGE:
            if (wParam == WTS_SESSION_LOCK) OnScreenLocked();
            else if (wParam == WTS_SESSION_UNLOCK) OnScreenUnlocked();
            return 0;
        case WM_TIMER:
            if (wParam == kIdleWarningTimerId) {
                KillTimer(window_, kIdleWarningTimerId);
                if (idleWarningActive_) ShowNotification(L"作業を開始していません", L"未完了タスクがあります。作業を始めるタイミングです。");
                return 0;
            }
            if (wParam == kOverrunWarningTimerId) {
                KillTimer(window_, kOverrunWarningTimerId);
                if (overrunWarningTaskId_) {
                    ShowNotification(L"見積時間を超過しています", overrunWarningTaskName_ + L" の見積時間を超過しています。");
                }
                return 0;
            }
            if (wParam == kScreenLockTimerId) {
                KillTimer(window_, kScreenLockTimerId);
                if (screenLocked_) SendScreenLockEvent("timeout", screenLockedAt_);
                return 0;
            }
            return DefWindowProcW(window_, message, wParam, lParam);
        case WM_CLOSE:
            CaptureWindowPlacement();
            return DefWindowProcW(window_, message, wParam, lParam);
        case WM_DESTROY:
            CaptureWindowPlacement();
            KillTimer(window_, kIdleWarningTimerId);
            KillTimer(window_, kOverrunWarningTimerId);
            KillTimer(window_, kScreenLockTimerId);
            UnregisterSessionNotifications();
            RemoveTrayIcon();
            PostQuitMessage(0);
            return 0;
        default:
            return DefWindowProcW(window_, message, wParam, lParam);
        }
    }

private:
    void DisableImeForFocusedWindow() {
        if (!window_ || GetForegroundWindow() != window_) return;

        const HWND targetWindow = MyTasks::ImeFocus::SelectImeTargetWindow(GetFocus(), window_);

        // WebView2のIMEは別プロセスで動作するため、HIMCではなくIMEウィンドウへ直接送る。
        HWND imeWindow = ImmGetDefaultIMEWnd(targetWindow);
        if (!imeWindow && targetWindow != window_) imeWindow = ImmGetDefaultIMEWnd(window_);
        if (imeWindow) {
            SendMessageW(imeWindow, WM_IME_CONTROL, MyTasks::ImeFocus::kImeControlSetOpenStatus, MyTasks::ImeFocus::kImeOpenStatusClosed);
            return;
        }

        // IMEウィンドウを取得できない場合は従来のHIMC経路にフォールバックする。
        HWND contextWindow = targetWindow;
        HIMC inputContext = ImmGetContext(contextWindow);
        if (!inputContext && contextWindow != window_) {
            contextWindow = window_;
            inputContext = ImmGetContext(contextWindow);
        }
        if (!inputContext) return;

        ImmSetOpenStatus(inputContext, FALSE);
        ImmReleaseContext(contextWindow, inputContext);
    }

    void UnregisterSessionNotifications() {
        if (!sessionNotificationsRegistered_) return;
        WTSUnRegisterSessionNotification(window_);
        sessionNotificationsRegistered_ = false;
    }

    void OnScreenLocked() {
        if (screenLocked_) return;
        screenLocked_ = true;
        screenLockedAt_ = UtcNowIso8601();
        SendScreenLockEvent("locked", screenLockedAt_);
        SetTimer(window_, kScreenLockTimerId, kScreenLockInterruptDelayMilliseconds, nullptr);
    }

    void OnScreenUnlocked() {
        if (!screenLocked_) return;
        screenLocked_ = false;
        KillTimer(window_, kScreenLockTimerId);
        screenLockedAt_.clear();
        SendScreenLockEvent("unlocked", UtcNowIso8601());
    }

    void SendScreenLockEvent(std::string_view phase, const std::string& at) {
        if (!webView_) return;
        const auto message = nlohmann::json{
            {"type", "screen-lock"},
            {"phase", std::string(phase)},
            {"at", at},
        }.dump();
        PostWebViewJson(message);
    }

    void PostWebViewJson(const std::string& message) {
        if (!webView_) return;
        const auto wideMessage = WideFromUtf8(message);
        if (!wideMessage.empty()) webView_->PostWebMessageAsJson(wideMessage.c_str());
    }

    void CaptureWindowPlacement() {
        if (lastWindowPlacement_ || !window_) return;
        WINDOWPLACEMENT placement{};
        placement.length = sizeof(placement);
        if (!GetWindowPlacement(window_, &placement)) return;
        lastWindowPlacement_ = AppStore::WindowPlacement{
            placement.rcNormalPosition.left,
            placement.rcNormalPosition.top,
            placement.rcNormalPosition.right,
            placement.rcNormalPosition.bottom,
            placement.showCmd == SW_SHOWMAXIMIZED || (placement.flags & WPF_RESTORETOMAXIMIZED) != 0,
        };
    }

    void ConfigureWebView() {
        Microsoft::WRL::ComPtr<ICoreWebView2Settings> settings;
        if (SUCCEEDED(webView_->get_Settings(&settings)) && settings) {
            settings->put_AreDefaultContextMenusEnabled(FALSE);
            settings->put_AreDevToolsEnabled(FALSE);
            settings->put_IsStatusBarEnabled(FALSE);
            settings->put_IsZoomControlEnabled(FALSE);
            Microsoft::WRL::ComPtr<ICoreWebView2Settings3> settings3;
            if (SUCCEEDED(settings.As(&settings3)) && settings3) {
                settings3->put_AreBrowserAcceleratorKeysEnabled(FALSE);
            }
        }

        Microsoft::WRL::ComPtr<ICoreWebView2Controller4> controller4;
        if (SUCCEEDED(controller_.As(&controller4)) && controller4) {
            // メモ欄へのテキストファイル取り込みのため、外部ファイルのドロップを許可する。
            controller4->put_AllowExternalDrop(TRUE);
        }

        webView_->AddScriptToExecuteOnDocumentCreated(
            L"document.addEventListener('dragover',event=>event.preventDefault(),true);document.addEventListener('drop',event=>event.preventDefault(),true);",
            nullptr);
        webView_->add_NavigationStarting(
            Microsoft::WRL::Callback<ICoreWebView2NavigationStartingEventHandler>(
                [this](ICoreWebView2*, ICoreWebView2NavigationStartingEventArgs* arguments) -> HRESULT {
                    LPWSTR rawUri = nullptr;
                    if (FAILED(arguments->get_Uri(&rawUri)) || !rawUri) return S_OK;
                    const std::wstring uri(rawUri);
                    CoTaskMemFree(rawUri);
                    const std::wstring originPrefix = origin_ + L"/";
                    const bool allowed = uri == origin_ || uri.starts_with(originPrefix) || uri.starts_with(origin_ + L"?");
                    if (!allowed) arguments->put_Cancel(TRUE);
                    return S_OK;
                }).Get(),
            &navigationToken_);
        webView_->add_WebMessageReceived(
            Microsoft::WRL::Callback<ICoreWebView2WebMessageReceivedEventHandler>(
                [this](ICoreWebView2*, ICoreWebView2WebMessageReceivedEventArgs* arguments) -> HRESULT {
                    HandleWebMessage(arguments);
                    return S_OK;
                }).Get(),
            &webMessageToken_);
    }

    void HandleWebMessage(ICoreWebView2WebMessageReceivedEventArgs* arguments) {
        LPWSTR rawSource = nullptr;
        if (FAILED(arguments->get_Source(&rawSource)) || !rawSource) return;
        const std::wstring source(rawSource);
        CoTaskMemFree(rawSource);
        const std::wstring originPrefix = origin_ + L"/";
        if (!source.starts_with(originPrefix) && !source.starts_with(origin_ + L"?")) return;

        LPWSTR rawMessage = nullptr;
        if (FAILED(arguments->TryGetWebMessageAsString(&rawMessage)) || !rawMessage) return;
        const auto messageText = Utf8FromWide(rawMessage);
        CoTaskMemFree(rawMessage);

        const auto message = nlohmann::json::parse(messageText, nullptr, false);
        if (message.is_discarded() || !message.is_object()) return;
        const auto type = message.find("type");
        if (type == message.end() || !type->is_string()) return;
        const auto messageType = type->get<std::string>();
        if (MyTasks::ImeFocus::IsDisableRequestMessage(messageType)) {
            PostMessageW(window_, kDisableImeMessage, 0, 0);
            return;
        }
        if (messageType == "open-external-url") {
            const auto url = message.find("url");
            if (url != message.end() && url->is_string()) OpenExternalHttpUrl(window_, url->get<std::string>());
            return;
        }
        if (messageType == "edit-note-external") {
            HandleExternalEditorRequest(message);
            return;
        }
        if (messageType == "screen-lock-notification") {
            const auto notificationMessage = message.find("message");
            if (notificationMessage != message.end() && notificationMessage->is_string()) {
                const auto wideMessage = WideFromUtf8(notificationMessage->get<std::string>());
                if (!wideMessage.empty()) ShowNotification(L"スクリーンロックからの復帰", wideMessage);
            }
            return;
        }
        if (messageType == "app-ready") {
            webViewReady_ = true;
            if (openCommentDialogRequested_) {
                openCommentDialogRequested_ = false;
                PostWebViewJson(nlohmann::json{{"type", "open-comment-dialog"}}.dump());
            }
            return;
        }
        if (messageType == "show-notification") {
            const auto messageField = message.find("message");
            if (messageField == message.end() || !messageField->is_string()) return;
            std::wstring title = L"リマインダー";
            const auto titleField = message.find("title");
            if (titleField != message.end() && titleField->is_string()) {
                const auto utf8Title = titleField->get<std::string>();
                if (!utf8Title.empty()) title = WideFromUtf8(utf8Title);
            }
            ShowNotification(title, WideFromUtf8(messageField->get<std::string>()), NIIF_INFO);
            return;
        }
        if (messageType != "warning-state") return;

        const auto idleField = message.find("idle");
        const bool idle = idleField != message.end() && idleField->is_boolean() && idleField->get<bool>();
        if (idle != idleWarningActive_) {
            KillTimer(window_, kIdleWarningTimerId);
            idleWarningActive_ = idle;
            if (idleWarningActive_) SetTimer(window_, kIdleWarningTimerId, kWarningDelayMilliseconds, nullptr);
        }

        std::optional<std::int64_t> nextOverrunTaskId;
        std::wstring nextOverrunTaskName;
        const auto taskId = message.find("overrunTaskId");
        const auto taskName = message.find("overrunTaskName");
        if (taskId != message.end() && taskId->is_number_integer() && taskName != message.end() && taskName->is_string()) {
            nextOverrunTaskId = taskId->get<std::int64_t>();
            const auto utf8Name = taskName->get<std::string>();
            const int wideSize = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, utf8Name.c_str(), static_cast<int>(utf8Name.size()), nullptr, 0);
            if (wideSize > 0) {
                nextOverrunTaskName.resize(static_cast<std::size_t>(wideSize));
                MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, utf8Name.c_str(), static_cast<int>(utf8Name.size()), nextOverrunTaskName.data(), wideSize);
            }
        }

        if (nextOverrunTaskId != overrunWarningTaskId_) {
            KillTimer(window_, kOverrunWarningTimerId);
            overrunWarningTaskId_ = nextOverrunTaskId;
            overrunWarningTaskName_ = std::move(nextOverrunTaskName);
            if (overrunWarningTaskId_) SetTimer(window_, kOverrunWarningTimerId, kWarningDelayMilliseconds, nullptr);
        } else if (overrunWarningTaskId_) {
            overrunWarningTaskName_ = std::move(nextOverrunTaskName);
        }
    }

    void HandleExternalEditorRequest(const nlohmann::json& message) {
        const auto requestIdField = message.find("requestId");
        if (requestIdField == message.end() || !requestIdField->is_string()) return;
        const auto requestId = requestIdField->get<std::string>();
        if (requestId.empty() || requestId.size() > 128) return;

        const auto sendFailure = [this, &requestId](const std::string& error) {
            external_editor::Result result;
            result.error = error;
            PostWebViewJson(external_editor::BuildResultMessage(requestId, result));
        };

        try {
            const auto textField = message.find("text");
            const auto commandField = message.find("command");
            const auto argumentsField = message.find("arguments");
            if (textField == message.end() || !textField->is_string()) {
                sendFailure("メモの内容が不正です。");
                return;
            }
            if (commandField == message.end() || !commandField->is_string()) {
                sendFailure("外部エディタの設定が不正です。");
                return;
            }

            external_editor::Settings settings;
            settings.command = commandField->get<std::string>();
            if (argumentsField != message.end()) {
                if (!argumentsField->is_array()) {
                    sendFailure("外部エディタの引数が不正です。");
                    return;
                }
                for (const auto& argument : *argumentsField) {
                    if (!argument.is_string()) {
                        sendFailure("外部エディタの引数が不正です。");
                        return;
                    }
                    settings.arguments.push_back(argument.get<std::string>());
                }
            }
            const auto text = textField->get<std::string>();
            if (const auto validationError = external_editor::Validate(settings)) {
                sendFailure(*validationError);
                return;
            }
            if (text.size() > external_editor::kMaximumNoteBytes) {
                sendFailure("メモが上限（65,535バイト）を超えています。");
                return;
            }

            // UIスレッドを止めずに外部エディタの終了を待つ。結果はWM_APPメッセージでUIスレッドへ戻す。
            const HWND window = window_;
            std::thread([window, requestId, settings = std::move(settings), text]() {
                std::string resultJson;
                try {
                    resultJson = external_editor::BuildResultMessage(requestId, external_editor::Edit(settings, text));
                } catch (const std::exception&) {
                    external_editor::Result result;
                    result.error = "外部エディタの処理中にエラーが発生しました。";
                    resultJson = external_editor::BuildResultMessage(requestId, result);
                } catch (...) {
                    external_editor::Result result;
                    result.error = "外部エディタの処理中に不明なエラーが発生しました。";
                    resultJson = external_editor::BuildResultMessage(requestId, result);
                }
                auto* payload = new std::string(std::move(resultJson));
                if (!PostMessageW(window, kExternalEditorResultMessage, 0, reinterpret_cast<LPARAM>(payload))) delete payload;
            }).detach();
        } catch (const std::exception&) {
            sendFailure("外部エディタの処理を開始できませんでした。");
        }
    }

    void RequestOpenCommentDialog() {
        if (!webViewReady_) {
            openCommentDialogRequested_ = true;
            return;
        }
        openCommentDialogRequested_ = false;
        PostWebViewJson(nlohmann::json{{"type", "open-comment-dialog"}}.dump());
    }

    void ShowNotification(const std::wstring& title, const std::wstring& message, DWORD icon = NIIF_WARNING) {
        if (!trayIconRegistered_) return;
        NOTIFYICONDATAW notification{};
        notification.cbSize = sizeof(notification);
        notification.hWnd = window_;
        notification.uID = kTrayIconId;
        notification.uFlags = NIF_INFO;
        notification.dwInfoFlags = icon;
        wcsncpy_s(notification.szInfoTitle, title.c_str(), _TRUNCATE);
        wcsncpy_s(notification.szInfo, message.c_str(), _TRUNCATE);
        Shell_NotifyIconW(NIM_MODIFY, &notification);
    }

    void RemoveTrayIcon() {
        if (!trayIconRegistered_) return;
        Shell_NotifyIconW(NIM_DELETE, &trayIconData_);
        trayIconRegistered_ = false;
    }

    void ResizeWebView() {
        if (!controller_ || !window_) return;
        RECT bounds{};
        GetClientRect(window_, &bounds);
        controller_->put_Bounds(bounds);
    }

    void ShowStartupError(const wchar_t* message) {
        if (window_) MessageBoxW(window_, message, kWindowTitle, MB_OK | MB_ICONERROR);
    }

    HttpServer& server_;
    HWND window_ = nullptr;
    std::wstring origin_;
    std::wstring startUrl_;
    std::filesystem::path webViewDataPath_;
    Microsoft::WRL::ComPtr<ICoreWebView2Controller> controller_;
    Microsoft::WRL::ComPtr<ICoreWebView2> webView_;
    EventRegistrationToken navigationToken_{};
    EventRegistrationToken webMessageToken_{};
    NOTIFYICONDATAW trayIconData_{};
    bool trayIconRegistered_ = false;
    bool sessionNotificationsRegistered_ = false;
    bool webViewReady_ = false;
    bool openCommentDialogRequested_ = false;
    bool idleWarningActive_ = false;
    bool screenLocked_ = false;
    std::string screenLockedAt_;
    std::optional<std::int64_t> overrunWarningTaskId_;
    std::wstring overrunWarningTaskName_;
    std::optional<AppStore::WindowPlacement> lastWindowPlacement_;
};

class ApplicationSession final {
public:
    explicit ApplicationSession(AppStore& store) : store_(store), sessionId_(store_.StartApplicationSession()) {
    }

    ~ApplicationSession() {
        try {
            store_.EndApplicationSession(sessionId_);
        } catch (...) {
        }
    }

    ApplicationSession(const ApplicationSession&) = delete;
    ApplicationSession& operator=(const ApplicationSession&) = delete;

private:
    AppStore& store_;
    std::int64_t sessionId_ = 0;
};

LRESULT CALLBACK WindowProcedure(HWND window, UINT message, WPARAM wParam, LPARAM lParam) {
    Application* application = reinterpret_cast<Application*>(GetWindowLongPtrW(window, GWLP_USERDATA));
    if (message == WM_NCCREATE) {
        const auto* creation = reinterpret_cast<const CREATESTRUCTW*>(lParam);
        application = static_cast<Application*>(creation->lpCreateParams);
        SetWindowLongPtrW(window, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(application));
        application->SetWindow(window);
    }
    if (application) return application->HandleMessage(message, wParam, lParam);
    return DefWindowProcW(window, message, wParam, lParam);
}

HWND CreateMainWindow(HINSTANCE instance, Application& application) {
    WNDCLASSEXW windowClass{};
    windowClass.cbSize = sizeof(windowClass);
    windowClass.hInstance = instance;
    windowClass.lpfnWndProc = WindowProcedure;
    windowClass.lpszClassName = kWindowClassName;
    windowClass.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    windowClass.hbrBackground = reinterpret_cast<HBRUSH>(COLOR_WINDOW + 1);
    if (!RegisterClassExW(&windowClass) && GetLastError() != ERROR_CLASS_ALREADY_EXISTS) return nullptr;

    return CreateWindowExW(
        0,
        kWindowClassName,
        kWindowTitle,
        WS_OVERLAPPEDWINDOW,
        CW_USEDEFAULT,
        CW_USEDEFAULT,
        1280,
        820,
        nullptr,
        nullptr,
        instance,
        &application);
}

WINDOWPLACEMENT NativeWindowPlacement(const AppStore::WindowPlacement& storedPlacement) {
    WINDOWPLACEMENT placement{};
    placement.length = sizeof(placement);
    placement.showCmd = storedPlacement.maximized ? SW_SHOWMAXIMIZED : SW_SHOWNORMAL;
    placement.rcNormalPosition = RECT{
        storedPlacement.left,
        storedPlacement.top,
        storedPlacement.right,
        storedPlacement.bottom,
    };

    HMONITOR monitor = MonitorFromRect(&placement.rcNormalPosition, MONITOR_DEFAULTTONEAREST);
    MONITORINFO monitorInfo{};
    monitorInfo.cbSize = sizeof(monitorInfo);
    if (monitor && GetMonitorInfoW(monitor, &monitorInfo)) {
        const LONG visibleWidth = std::max<LONG>(0, std::min(placement.rcNormalPosition.right, monitorInfo.rcWork.right) - std::max(placement.rcNormalPosition.left, monitorInfo.rcWork.left));
        const LONG visibleHeight = std::max<LONG>(0, std::min(placement.rcNormalPosition.bottom, monitorInfo.rcWork.bottom) - std::max(placement.rcNormalPosition.top, monitorInfo.rcWork.top));
        if (visibleWidth < 64 || visibleHeight < 64) {
            const LONG width = placement.rcNormalPosition.right - placement.rcNormalPosition.left;
            const LONG height = placement.rcNormalPosition.bottom - placement.rcNormalPosition.top;
            const LONG workWidth = monitorInfo.rcWork.right - monitorInfo.rcWork.left;
            const LONG workHeight = monitorInfo.rcWork.bottom - monitorInfo.rcWork.top;
            placement.rcNormalPosition.left = monitorInfo.rcWork.left + std::max<LONG>(0, (workWidth - width) / 2);
            placement.rcNormalPosition.top = monitorInfo.rcWork.top + std::max<LONG>(0, (workHeight - height) / 2);
            placement.rcNormalPosition.right = placement.rcNormalPosition.left + width;
            placement.rcNormalPosition.bottom = placement.rcNormalPosition.top + height;
        }
    }
    return placement;
}

} 

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE, PWSTR, int showCommand) {
    MyTasks::CommandLineOptions commandLineOptions;
    try {
        commandLineOptions = CommandLineOptionsFromProcess();
    } catch (const std::exception& error) {
        ShowStartupError(error.what());
        return 1;
    }

    HANDLE singleInstance = CreateMutexW(nullptr, TRUE, kSingleInstanceName);
    if (!singleInstance) {
        MessageBoxW(nullptr, L"多重起動を確認できませんでした。", kWindowTitle, MB_OK | MB_ICONERROR);
        return 1;
    }
    if (GetLastError() == ERROR_ALREADY_EXISTS) {
        if (commandLineOptions.databasePathOverride) {
            MessageBoxW(nullptr, L"mytasksが既に起動しています。指定したDBで起動するには、先に既存のウィンドウを閉じてください。", kWindowTitle, MB_OK | MB_ICONERROR);
            CloseHandle(singleInstance);
            return 1;
        }
        const HWND existingWindow = BringExistingWindowToFront();
        if (commandLineOptions.addComment && existingWindow) PostMessageW(existingWindow, kOpenCommentDialogMessage, 0, 0);
        CloseHandle(singleInstance);
        return 0;
    }

    WSADATA socketData{};
    if (WSAStartup(MAKEWORD(2, 2), &socketData) != 0) {
        MessageBoxW(nullptr, L"ローカルサーバーを初期化できませんでした。", kWindowTitle, MB_OK | MB_ICONERROR);
        CloseHandle(singleInstance);
        return 1;
    }

    const HRESULT apartmentResult = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    if (FAILED(apartmentResult)) {
        WSACleanup();
        CloseHandle(singleInstance);
        return 1;
    }

    int exitCode = 0;
    try {
        const std::filesystem::path databasePath = commandLineOptions.databasePathOverride
            ? *commandLineOptions.databasePathOverride
            : KnownFolderPath(FOLDERID_Profile) / L".config" / L"mytasks" / L"data.sqlite3";
        std::filesystem::create_directories(databasePath.parent_path());
        const auto webViewDataPath = KnownFolderPath(FOLDERID_LocalAppData) / L"mytasks" / L"webview2";
        std::filesystem::create_directories(webViewDataPath);

        AppStore store(databasePath);
        ApplicationSession applicationSession(store);
        const auto savedWindowPlacement = store.LoadWindowPlacement();
        HttpServer server(store, databasePath);
        if (!server.Start()) throw std::runtime_error("ループバックHTTPサーバーを開始できませんでした。");

        Application application(server, webViewDataPath, commandLineOptions.addComment);
        HWND window = CreateMainWindow(instance, application);
        if (!window) throw std::runtime_error("アプリケーションウィンドウを作成できませんでした。");
        if (!application.InitializeTrayIcon()) {
            MessageBoxW(window, L"通知領域のアイコンを登録できませんでした。Windows通知を表示できない場合があります。", kWindowTitle, MB_OK | MB_ICONWARNING);
        }
        if (!application.InitializeSessionNotifications()) {
            MessageBoxW(window, L"スクリーンロックの検知を開始できませんでした。", kWindowTitle, MB_OK | MB_ICONWARNING);
        }
        if (savedWindowPlacement) {
            const auto placement = NativeWindowPlacement(*savedWindowPlacement);
            SetWindowPlacement(window, &placement);
            ShowWindow(window, savedWindowPlacement->maximized ? SW_SHOWMAXIMIZED : SW_SHOWNORMAL);
        } else {
            ShowWindow(window, showCommand);
        }
        UpdateWindow(window);
        application.InitializeWebView();

        MSG message{};
        while (GetMessageW(&message, nullptr, 0, 0) > 0) {
            TranslateMessage(&message);
            DispatchMessageW(&message);
        }
        exitCode = static_cast<int>(message.wParam);
        server.Stop();
        if (const auto placement = application.LastWindowPlacement()) store.SaveWindowPlacement(*placement);
    } catch (const std::exception& error) {
        ShowStartupError(error.what());
        exitCode = 1;
    }

    CoUninitialize();
    WSACleanup();
    ReleaseMutex(singleInstance);
    CloseHandle(singleInstance);
    return exitCode;
}
