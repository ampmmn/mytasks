#pragma once

#include <optional>
#include <string>
#include <vector>

#include "third_party/nlohmann/json.hpp"

namespace trigger_action {

// トリガーアクション定義を検証し、問題があればエラーメッセージを返す。
std::optional<std::string> Validate(const nlohmann::json& action);

// Windows のコマンドライン規則で一つの引数をダブルクォートで囲む。
std::string QuoteWindowsCommandLineArgument(const std::string& argument);

// コマンドと引数リストから Windows のコマンドライン文字列を組み立てる。
std::string BuildCommandLine(const std::string& command, const std::vector<std::string>& arguments);

// トリガーアクションを実行し、失敗した場合はエラーメッセージを返す。
std::optional<std::string> Execute(const nlohmann::json& action);

}  // namespace trigger_action
