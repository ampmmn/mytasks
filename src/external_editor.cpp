#include "external_editor.h"

#include <winsock2.h>
#include <windows.h>

#include <algorithm>
#include <filesystem>
#include <fstream>
#include <iterator>
#include <stdexcept>

#include "third_party/nlohmann/json.hpp"
#include "trigger_action.h"

namespace external_editor {

namespace {

using Json = nlohmann::json;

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

std::string Utf8FromWide(const std::wstring& value) {
    if (value.empty()) return {};
    const int size = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, value.data(), static_cast<int>(value.size()), nullptr, 0, nullptr, nullptr);
    if (size <= 0) throw std::runtime_error("文字列をUTF-8へ変換できませんでした。");
    std::string result(static_cast<std::size_t>(size), '\0');
    if (WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, value.data(), static_cast<int>(value.size()), result.data(), size, nullptr, nullptr) <= 0) {
        throw std::runtime_error("文字列をUTF-8へ変換できませんでした。");
    }
    return result;
}

bool HasControlCharacter(const std::string& value) {
    return std::any_of(value.begin(), value.end(), [](unsigned char character) {
        return character < 0x20 || character == 0x7f;
    });
}

std::string ReplaceAll(std::string value, std::string_view from, std::string_view to) {
    if (from.empty()) return value;
    std::size_t position = 0;
    while ((position = value.find(from, position)) != std::string::npos) {
        value.replace(position, from.size(), to);
        position += to.size();
    }
    return value;
}

bool ContainsTargetPlaceholder(const std::string& value) {
    return value.find(kTargetPlaceholder) != std::string::npos;
}

std::filesystem::path CreateTemporaryNotePath(std::error_code& error) {
    auto directory = std::filesystem::temp_directory_path(error);
    if (error) return {};
    directory /= L"mytasks";
    directory /= L"external-editor";
    std::filesystem::create_directories(directory, error);
    if (error) return {};

    wchar_t buffer[MAX_PATH + 1]{};
    if (GetTempFileNameW(directory.c_str(), L"mte", 0, buffer) == 0) {
        error = std::error_code(static_cast<int>(GetLastError()), std::system_category());
        return {};
    }
    return std::filesystem::path(buffer);
}

bool WriteTemporaryNote(const std::filesystem::path& path, std::string_view noteUtf8) {
    std::ofstream stream(path, std::ios::binary | std::ios::trunc);
    if (!stream) return false;
    // 日本語を確実に扱えるようUTF-8 BOM付きで出力する。
    const char bom[] = {static_cast<char>(0xef), static_cast<char>(0xbb), static_cast<char>(0xbf)};
    stream.write(bom, sizeof(bom));
    stream.write(noteUtf8.data(), static_cast<std::streamsize>(noteUtf8.size()));
    stream.close();
    return static_cast<bool>(stream);
}

std::optional<std::string> ReadTemporaryNote(const std::filesystem::path& path) {
    std::ifstream stream(path, std::ios::binary);
    if (!stream) return std::nullopt;
    std::string bytes((std::istreambuf_iterator<char>(stream)), std::istreambuf_iterator<char>());
    if (stream.bad()) return std::nullopt;
    const bool hasUtf8Bom = bytes.size() >= 3
        && static_cast<unsigned char>(bytes[0]) == 0xef
        && static_cast<unsigned char>(bytes[1]) == 0xbb
        && static_cast<unsigned char>(bytes[2]) == 0xbf;
    const std::size_t contentBytes = hasUtf8Bom ? bytes.size() - 3 : bytes.size();
    if (contentBytes > kMaximumNoteBytes) {
        return std::nullopt;
    }
    return bytes;
}

}  // namespace

std::optional<std::string> Validate(const Settings& settings) {
    if (settings.command.empty()) return "外部エディタが設定されていません。";
    if (HasControlCharacter(settings.command)) return "外部エディタのパスに制御文字が含まれています。";

    std::filesystem::path commandPath;
    try {
        commandPath = std::filesystem::path(Utf8ToWide(settings.command));
    } catch (const std::exception&) {
        return "外部エディタのパスを解釈できませんでした。";
    }
    if (!commandPath.is_absolute()) return "外部エディタは絶対パスで指定してください。";

    std::error_code error;
    if (!std::filesystem::exists(commandPath, error) || error) return "指定された外部エディタが見つかりません。";
    if (std::filesystem::is_directory(commandPath, error) || error) return "外部エディタには実行ファイルを指定してください。";

    if (settings.arguments.size() > 64) return "外部エディタの引数が多すぎます。";
    bool hasTarget = false;
    for (const auto& argument : settings.arguments) {
        if (HasControlCharacter(argument)) return "外部エディタの引数に制御文字が含まれています。";
        if (ContainsTargetPlaceholder(argument)) hasTarget = true;
    }
    if (!hasTarget) return "外部エディタの引数に $target を指定してください。";

    if (trigger_action::BuildCommandLine(settings.command, ResolveTargetArguments(settings.arguments, "C:\\__mytasks_target__.txt")).size() > kMaximumCommandLineLength) {
        return "外部エディタのコマンドラインが長すぎます。";
    }
    return std::nullopt;
}

std::vector<std::string> ResolveTargetArguments(const std::vector<std::string>& arguments, const std::string& targetPath) {
    std::vector<std::string> resolved;
    resolved.reserve(arguments.size());
    for (const auto& argument : arguments) {
        resolved.push_back(ReplaceAll(argument, kTargetPlaceholder, targetPath));
    }
    return resolved;
}

Result Edit(const Settings& settings, std::string_view noteUtf8) {
    Result result;
    if (const auto error = Validate(settings)) {
        result.error = *error;
        return result;
    }
    if (noteUtf8.size() > kMaximumNoteBytes) {
        result.error = "メモが上限（65,535バイト）を超えています。";
        return result;
    }

    std::error_code error;
    const auto temporaryPath = CreateTemporaryNotePath(error);
    if (temporaryPath.empty()) {
        result.error = "一時ファイルを作成できませんでした。";
        return result;
    }

    const auto removeTemporaryFile = [&temporaryPath]() {
        std::error_code ignored;
        std::filesystem::remove(temporaryPath, ignored);
    };

    if (!WriteTemporaryNote(temporaryPath, noteUtf8)) {
        removeTemporaryFile();
        result.error = "一時ファイルへメモを書き込めませんでした。";
        return result;
    }

    std::wstring commandLine;
    std::wstring applicationName;
    std::wstring workingDirectory;
    try {
        const auto targetPath = Utf8FromWide(temporaryPath.wstring());
        commandLine = Utf8ToWide(trigger_action::BuildCommandLine(settings.command, ResolveTargetArguments(settings.arguments, targetPath)));
        applicationName = Utf8ToWide(settings.command);
        workingDirectory = std::filesystem::path(applicationName).parent_path().wstring();
    } catch (const std::exception&) {
        removeTemporaryFile();
        result.error = "外部エディタの起動引数を組み立てられませんでした。";
        return result;
    }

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
        removeTemporaryFile();
        result.error = "外部エディタを起動できませんでした（CreateProcessW: " + std::to_string(GetLastError()) + "）。";
        return result;
    }

    WaitForSingleObject(processInformation.hProcess, INFINITE);
    CloseHandle(processInformation.hThread);
    CloseHandle(processInformation.hProcess);

    const auto content = ReadTemporaryNote(temporaryPath);
    removeTemporaryFile();
    if (!content) {
        result.error = "外部エディタの編集結果を読み込めませんでした（上限は65,535バイトです）。";
        return result;
    }

    result.success = true;
    result.contentBase64 = Base64Encode(*content);
    return result;
}

std::string Base64Encode(std::string_view bytes) {
    static constexpr char characters[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    std::string encoded;
    encoded.reserve((bytes.size() + 2) / 3 * 4);
    std::size_t index = 0;
    while (index + 2 < bytes.size()) {
        const auto value = (static_cast<unsigned char>(bytes[index]) << 16)
            | (static_cast<unsigned char>(bytes[index + 1]) << 8)
            | static_cast<unsigned char>(bytes[index + 2]);
        encoded.push_back(characters[(value >> 18) & 0x3f]);
        encoded.push_back(characters[(value >> 12) & 0x3f]);
        encoded.push_back(characters[(value >> 6) & 0x3f]);
        encoded.push_back(characters[value & 0x3f]);
        index += 3;
    }
    if (index + 1 == bytes.size()) {
        const auto value = static_cast<unsigned char>(bytes[index]) << 16;
        encoded.push_back(characters[(value >> 18) & 0x3f]);
        encoded.push_back(characters[(value >> 12) & 0x3f]);
        encoded.push_back('=');
        encoded.push_back('=');
    } else if (index + 2 == bytes.size()) {
        const auto value = (static_cast<unsigned char>(bytes[index]) << 16)
            | (static_cast<unsigned char>(bytes[index + 1]) << 8);
        encoded.push_back(characters[(value >> 18) & 0x3f]);
        encoded.push_back(characters[(value >> 12) & 0x3f]);
        encoded.push_back(characters[(value >> 6) & 0x3f]);
        encoded.push_back('=');
    }
    return encoded;
}

std::string BuildResultMessage(const std::string& requestId, const Result& result) {
    Json message{
        {"type", "external-editor-result"},
        {"requestId", requestId},
        {"ok", result.success},
    };
    if (result.success) message["contentBase64"] = result.contentBase64;
    else message["error"] = result.error;
    return message.dump();
}

}  // namespace external_editor
