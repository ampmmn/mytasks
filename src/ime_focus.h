#ifndef MYTASKS_IME_FOCUS_H
#define MYTASKS_IME_FOCUS_H

#include <windows.h>

#include <string_view>

namespace MyTasks::ImeFocus {

// WebView2のIMEは別プロセスで動作するため、HIMCではなくIMEウィンドウへ直接送る。
// IMC_SETOPENSTATUSはimmdev.hのIME開発者向け定義で、WM_IME_CONTROLの内部コマンド。
constexpr WPARAM kImeControlSetOpenStatus = 0x0006;
constexpr LPARAM kImeOpenStatusClosed = 0; // 0: IME OFF（英数字入力）

// フロントエンドからのIME無効化要求かどうかを判定する。
inline bool IsDisableRequestMessage(std::string_view messageType) {
    return messageType == "ime-disable";
}

// フォーカス中のウィンドウを優先し、無ければメインウィンドウを使う。
inline HWND SelectImeTargetWindow(HWND focusedWindow, HWND mainWindow) {
    return focusedWindow ? focusedWindow : mainWindow;
}

} // namespace MyTasks::ImeFocus

#endif // MYTASKS_IME_FOCUS_H
