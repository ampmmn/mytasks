#pragma once

#include <optional>
#include <string>
#include <vector>

#include "third_party/nlohmann/json.hpp"

namespace trigger_action {

// URL属性として保存された値を検証し、問題があればエラーメッセージを返す。
std::optional<std::string> ValidateUrl(const std::string& url);

// トリガーアクション定義を検証し、問題があればエラーメッセージを返す。
// URLを開く場合はtaskUrlにタスク属性のURLが必要になる。
std::optional<std::string> Validate(const nlohmann::json& action, const std::optional<std::string>& taskUrl = std::nullopt);

// Windows のコマンドライン規則で一つの引数をダブルクォートで囲む。
std::string QuoteWindowsCommandLineArgument(const std::string& argument);

// コマンドと引数リストから Windows のコマンドライン文字列を組み立てる。
std::string BuildCommandLine(const std::string& command, const std::vector<std::string>& arguments);

// トリガーアクションを実行し、失敗した場合はエラーメッセージを返す。
std::optional<std::string> Execute(const nlohmann::json& action, const std::optional<std::string>& taskUrl = std::nullopt);

}  // namespace trigger_action
