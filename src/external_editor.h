#pragma once

#include <cstddef>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

namespace external_editor {

// メモ欄の上限（バイト）と一致させる。
inline constexpr std::size_t kMaximumNoteBytes = 65535;
inline constexpr std::string_view kTargetPlaceholder = "$target";

struct Settings final {
    std::string command;
    std::vector<std::string> arguments;
};

struct Result final {
    bool success = false;
    std::string contentBase64;
    std::string error;
};

// 設定を検証し、問題があれば日本語のエラーメッセージを返す。
std::optional<std::string> Validate(const Settings& settings);

// 引数中の $target を一時ファイルのパスへ置換する。
std::vector<std::string> ResolveTargetArguments(const std::vector<std::string>& arguments, const std::string& targetPath);

// 一時ファイルへメモを書き、外部エディタの終了を待って内容を読み戻す。
Result Edit(const Settings& settings, std::string_view noteUtf8);

std::string Base64Encode(std::string_view bytes);

// フロントエンドへ返す結果JSONを組み立てる。
std::string BuildResultMessage(const std::string& requestId, const Result& result);

}  // namespace external_editor
