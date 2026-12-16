#include "trigger_action.h"

#include <winsock2.h>
#include <windows.h>
#include <shellapi.h>

#include <algorithm>
#include <cctype>
#include <cstdint>
#include <filesystem>
#include <stdexcept>

namespace trigger_action {

namespace {

using Json = nlohmann::json;

constexpr std::size_t kMaximumUrlLength = 32760;
constexpr std::size_t kMaximumCommandLineLength = 32760;

std::wstring Utf8ToWide(const std::string& value) {
    if (value.empty()) return {};
    const int size = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(), static_cast<int>(value.size()), nullptr, 0);
    if (size <= 0) throw std::runtime_error("文字列をUTF-16へ変換できませんでした。");
    std::wstring result(static_cast<std::size_t>(size), L'\0');
    if (MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(), static_cast<int>(value.size()), result.data(), size) <= 0) {
        throw std::runtime_error("文字列をUTF-16へ変換できませんでした。");
    }
    return result;
}

bool HasControlCharacter(const std::string& value) {
    return std::any_of(value.begin(), value.end(), [](unsigned char character) {
        return character < 0x20 || character == 0x7f;
    });
}

bool StartsWithHttpScheme(const std::string& value) {
    std::string lower = value.substr(0, std::min<std::size_t>(value.size(), 8));
    std::transform(lower.begin(), lower.end(), lower.begin(), [](unsigned char character) {
        return static_cast<char>(std::tolower(character));
    });
    return lower.starts_with("http://") || lower.starts_with("https://");
}

std::optional<std::string> ValidateTaskUrl(const std::string& url) {
    if (url.empty()) return "URLが指定されていません。";
    if (url.size() > kMaximumUrlLength) return "URLが長すぎます。";
    if (HasControlCharacter(url)) return "URLに制御文字が含まれています。";
    if (!StartsWithHttpScheme(url)) return "URLはhttp://またはhttps://で始まる必要があります。";
    return std::nullopt;
}

std::optional<std::string> ValidateCommand(const Json& action) {
    const auto commandField = action.find("command");
    if (commandField == action.end() || !commandField->is_string()) return "コマンドが指定されていません。";
    const auto command = commandField->get<std::string>();
    if (command.empty()) return "コマンドが指定されていません。";
    if (HasControlCharacter(command)) return "コマンドに制御文字が含まれています。";

    std::filesystem::path commandPath;
    try {
        commandPath = std::filesystem::path(Utf8ToWide(command));
    } catch (const std::exception&) {
        return "コマンドのパスを解釈できませんでした。";
    }
    if (!commandPath.is_absolute()) return "コマンドは絶対パスで指定してください。";

    std::error_code error;
    if (!std::filesystem::exists(commandPath, error) || error) return "指定されたコマンドが見つかりません。";

    const auto argumentsField = action.find("arguments");
    std::vector<std::string> arguments;
    if (argumentsField != action.end() && !argumentsField->is_null()) {
        if (!argumentsField->is_array()) return "引数の形式が不正です。";
        for (const auto& argument : *argumentsField) {
            if (!argument.is_string()) return "引数は文字列で指定してください。";
            const auto value = argument.get<std::string>();
            if (HasControlCharacter(value)) return "引数に制御文字が含まれています。";
            arguments.push_back(value);
        }
    }

    if (BuildCommandLine(command, arguments).size() > kMaximumCommandLineLength) {
        return "コマンドラインが長すぎます。";
    }
    return std::nullopt;
}

std::optional<std::string> ExecuteUrl(const std::string& taskUrl) {
    const std::wstring url = Utf8ToWide(taskUrl);
    const HINSTANCE result = ShellExecuteW(nullptr, L"open", url.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
    if (reinterpret_cast<std::intptr_t>(result) <= 32) {
        return "URLを開けませんでした（ShellExecuteW: " + std::to_string(reinterpret_cast<std::intptr_t>(result)) + "）。";
    }
    return std::nullopt;
}

std::optional<std::string> ExecuteCommand(const Json& action) {
    const auto command = action.at("command").get<std::string>();
    std::vector<std::string> arguments;
    const auto argumentsField = action.find("arguments");
    if (argumentsField != action.end() && argumentsField->is_array()) {
        for (const auto& argument : *argumentsField) {
            if (argument.is_string()) arguments.push_back(argument.get<std::string>());
        }
    }

    std::wstring commandLine = Utf8ToWide(BuildCommandLine(command, arguments));
    std::wstring applicationName = Utf8ToWide(command);
    std::wstring workingDirectory = std::filesystem::path(applicationName).parent_path().wstring();

    STARTUPINFOW startupInfo{};
    startupInfo.cb = sizeof(startupInfo);
    PROCESS_INFORMATION processInformation{};
    const BOOL created = CreateProcessW(
        applicationName.c_str(),
        commandLine.data(),
        nullptr,
        nullptr,
        FALSE,
        CREATE_UNICODE_ENVIRONMENT,
        nullptr,
        workingDirectory.empty() ? nullptr : workingDirectory.c_str(),
        &startupInfo,
        &processInformation);
    if (!created) {
        return "コマンドを起動できませんでした（CreateProcessW: " + std::to_string(GetLastError()) + "）。";
    }

    CloseHandle(processInformation.hThread);
    CloseHandle(processInformation.hProcess);
    return std::nullopt;
}

}  // namespace

std::optional<std::string> ValidateUrl(const std::string& url) {
    return ValidateTaskUrl(url);
}

std::optional<std::string> Validate(const nlohmann::json& action, const std::optional<std::string>& taskUrl) {
    if (!action.is_object()) return "トリガーアクションの形式が不正です。";
    const auto typeField = action.find("type");
    if (typeField == action.end() || !typeField->is_string()) return "トリガーアクションの種別が不正です。";
    const auto type = typeField->get<std::string>();
    if (type == "url") {
        if (!taskUrl || taskUrl->empty()) return "URLが設定されていません。";
        return ValidateTaskUrl(*taskUrl);
    }
    if (type == "command") return ValidateCommand(action);
    return "未対応のトリガーアクション種別です。";
}

std::string QuoteWindowsCommandLineArgument(const std::string& argument) {
    std::string result = "\"";
    std::size_t backslashes = 0;
    for (const char character : argument) {
        if (character == '\\') {
            ++backslashes;
            continue;
        }
        if (character == '"') {
            result.append(backslashes * 2 + 1, '\\');
            result.push_back('"');
            backslashes = 0;
            continue;
        }
        result.append(backslashes, '\\');
        backslashes = 0;
        result.push_back(character);
    }
    result.append(backslashes * 2, '\\');
    result.push_back('"');
    return result;
}

std::string BuildCommandLine(const std::string& command, const std::vector<std::string>& arguments) {
    std::string commandLine = QuoteWindowsCommandLineArgument(command);
    for (const auto& argument : arguments) {
        commandLine.push_back(' ');
        commandLine += QuoteWindowsCommandLineArgument(argument);
    }
    return commandLine;
}

std::optional<std::string> Execute(const nlohmann::json& action, const std::optional<std::string>& taskUrl) {
    if (const auto error = Validate(action, taskUrl)) return error;
    if (action.at("type").get<std::string>() == "url") return ExecuteUrl(*taskUrl);
    return ExecuteCommand(action);
}

}  // namespace trigger_action
