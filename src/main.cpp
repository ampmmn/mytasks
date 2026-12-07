#include <winsock2.h>
#include <windows.h>
#include <imm.h>
#include <shellapi.h>
#include <shlobj.h>

#include <algorithm>
#include <chrono>
#include <filesystem>
#include <memory>
#include <optional>
#include <stdexcept>
#include <string>
#include <string_view>
#include <thread>

#include <wrl.h>
#include <wrl/event.h>
#include <WebView2.h>

#include "app_store.h"
#include "http_server.h"

namespace {

constexpr wchar_t kWindowClassName[] = L"MyTasksMainWindow";
constexpr wchar_t kWindowTitle[] = L"mytasks";
constexpr wchar_t kSingleInstanceName[] = L"Local\\mytasks-desktop-application";
constexpr UINT kDisableImeMessage = WM_APP + 1;

std::filesystem::path KnownFolderPath(REFKNOWNFOLDERID folderId) {
    PWSTR path = nullptr;
    const HRESULT result = SHGetKnownFolderPath(folderId, KF_FLAG_CREATE, nullptr, &path);
    if (FAILED(result) || !path) throw std::runtime_error("Windowsのユーザーフォルダーを取得できませんでした。");
    const std::filesystem::path resultPath(path);
    CoTaskMemFree(path);
    return resultPath;
}

std::optional<std::filesystem::path> DatabasePathOverrideFromCommandLine() {
    int argumentCount = 0;
    LPWSTR* arguments = CommandLineToArgvW(GetCommandLineW(), &argumentCount);
    if (!arguments) throw std::runtime_error("起動引数を解析できませんでした。");

    std::optional<std::filesystem::path> databasePathOverride;
    try {
        for (int index = 1; index < argumentCount; ++index) {
            if (std::wstring_view(arguments[index]) != L"--database-path") {
                throw std::runtime_error("未対応の起動オプションです。");
            }
            if (databasePathOverride) throw std::runtime_error("--database-path は一度だけ指定できます。");
            if (index + 1 >= argumentCount) throw std::runtime_error("--database-path の後にDBファイルの絶対パスを指定してください。");

            std::filesystem::path candidate(arguments[++index]);
            if (candidate.empty() || !candidate.is_absolute()) {
                throw std::runtime_error("--database-path にはDBファイルの絶対パスを指定してください。");
            }
            databasePathOverride = candidate.lexically_normal();
        }
    } catch (...) {
        LocalFree(arguments);
        throw;
    }
    LocalFree(arguments);

#ifdef MYTASKS_ENABLE_DEBUG_OPTIONS
    return databasePathOverride;
#else
    if (databasePathOverride) throw std::runtime_error("--database-path はDebugビルドでのみ使用できます。");
    return std::nullopt;
#endif
}

void ShowStartupError(const std::string& error) {
    const int length = MultiByteToWideChar(CP_UTF8, 0, error.c_str(), -1, nullptr, 0);
    std::wstring message(static_cast<std::size_t>(std::max(length, 1)), L'\0');
    if (length > 1) MultiByteToWideChar(CP_UTF8, 0, error.c_str(), -1, message.data(), length);
    MessageBoxW(nullptr, message.c_str(), kWindowTitle, MB_OK | MB_ICONERROR);
}

void BringExistingWindowToFront() {
    HWND existingWindow = nullptr;
    for (int attempt = 0; attempt < 20 && !existingWindow; ++attempt) {
        existingWindow = FindWindowW(kWindowClassName, kWindowTitle);
        if (!existingWindow) std::this_thread::sleep_for(std::chrono::milliseconds(50));
    }
    if (!existingWindow) return;
    if (IsIconic(existingWindow)) ShowWindow(existingWindow, SW_RESTORE);
    else ShowWindow(existingWindow, SW_SHOW);
    SetForegroundWindow(existingWindow);
}

class Application final {
public:
    Application(HttpServer& server, std::filesystem::path webViewDataPath)
        : server_(server), origin_(server.Origin()), startUrl_(server.StartUrl()), webViewDataPath_(std::move(webViewDataPath)) {
    }

    void SetWindow(HWND window) {
        window_ = window;
    }

    std::optional<AppStore::WindowPlacement> LastWindowPlacement() const {
        return lastWindowPlacement_;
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
        case WM_CLOSE:
            CaptureWindowPlacement();
            return DefWindowProcW(window_, message, wParam, lParam);
        case WM_DESTROY:
            CaptureWindowPlacement();
            PostQuitMessage(0);
            return 0;
        default:
            return DefWindowProcW(window_, message, wParam, lParam);
        }
    }

private:
    void DisableImeForFocusedWindow() {
        if (!window_ || GetForegroundWindow() != window_) return;

        HWND contextWindow = GetFocus();
        if (!contextWindow) contextWindow = window_;
        HIMC inputContext = ImmGetContext(contextWindow);
        if (!inputContext && contextWindow != window_) {
            contextWindow = window_;
            inputContext = ImmGetContext(contextWindow);
        }
        if (!inputContext) return;

        ImmSetOpenStatus(inputContext, FALSE);
        ImmReleaseContext(contextWindow, inputContext);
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
    std::optional<AppStore::WindowPlacement> lastWindowPlacement_;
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
    std::optional<std::filesystem::path> databasePathOverride;
    try {
        databasePathOverride = DatabasePathOverrideFromCommandLine();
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
        if (databasePathOverride) {
            MessageBoxW(nullptr, L"mytasksが既に起動しています。指定したDBで起動するには、先に既存のウィンドウを閉じてください。", kWindowTitle, MB_OK | MB_ICONERROR);
            CloseHandle(singleInstance);
            return 1;
        }
        BringExistingWindowToFront();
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
        const std::filesystem::path databasePath = databasePathOverride
            ? *databasePathOverride
            : KnownFolderPath(FOLDERID_Profile) / L".config" / L"mytasks" / L"data.sqlite3";
        std::filesystem::create_directories(databasePath.parent_path());
        const auto webViewDataPath = KnownFolderPath(FOLDERID_LocalAppData) / L"mytasks" / L"webview2";
        std::filesystem::create_directories(webViewDataPath);

        AppStore store(databasePath);
        const auto savedWindowPlacement = store.LoadWindowPlacement();
        HttpServer server(store, databasePath);
        if (!server.Start()) throw std::runtime_error("ループバックHTTPサーバーを開始できませんでした。");

        Application application(server, webViewDataPath);
        HWND window = CreateMainWindow(instance, application);
        if (!window) throw std::runtime_error("アプリケーションウィンドウを作成できませんでした。");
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
