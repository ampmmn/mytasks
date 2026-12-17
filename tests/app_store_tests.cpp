#include "app_store.h"
#include "command_line.h"
#include "external_editor.h"
#include "http_server.h"
#include "ime_focus.h"
#include "note_search.h"
#include "trigger_action.h"

#include <gtest/gtest.h>

#include <windows.h>

#include <algorithm>
#include <array>
#include <chrono>
#include <filesystem>
#include <iostream>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

namespace {

using Json = nlohmann::json;

struct HttpResponse {
    int status = 0;
    std::string headers;
    std::string body;
};

class WinsockSession final {
public:
    WinsockSession() {
        WSADATA data{};
        if (WSAStartup(MAKEWORD(2, 2), &data) != 0) throw std::runtime_error("Winsockを初期化できませんでした。");
    }

    ~WinsockSession() {
        WSACleanup();
    }
};

void Expect(bool condition, const char* message) {
    if (!condition) throw std::runtime_error(message);
}

int QueryInteger(sqlite3* database, const char* sql) {
    sqlite3_stmt* statement = nullptr;
    if (sqlite3_prepare_v2(database, sql, -1, &statement, nullptr) != SQLITE_OK) {
        throw std::runtime_error(sqlite3_errmsg(database));
    }
    const int result = sqlite3_step(statement);
    if (result != SQLITE_ROW) {
        const std::string message = sqlite3_errmsg(database);
        sqlite3_finalize(statement);
        throw std::runtime_error(message);
    }
    const int value = sqlite3_column_int(statement, 0);
    sqlite3_finalize(statement);
    return value;
}

std::string QueryText(sqlite3* database, const char* sql) {
    sqlite3_stmt* statement = nullptr;
    if (sqlite3_prepare_v2(database, sql, -1, &statement, nullptr) != SQLITE_OK) {
        throw std::runtime_error(sqlite3_errmsg(database));
    }
    const int result = sqlite3_step(statement);
    if (result != SQLITE_ROW) {
        const std::string message = sqlite3_errmsg(database);
        sqlite3_finalize(statement);
        throw std::runtime_error(message);
    }
    const auto* text = reinterpret_cast<const char*>(sqlite3_column_text(statement, 0));
    const std::string value = text ? text : "";
    sqlite3_finalize(statement);
    return value;
}

void ExecuteSql(sqlite3* database, const char* sql) {
    char* errorMessage = nullptr;
    const int result = sqlite3_exec(database, sql, nullptr, nullptr, &errorMessage);
    if (result != SQLITE_OK) {
        const std::string message = errorMessage ? errorMessage : sqlite3_errmsg(database);
        sqlite3_free(errorMessage);
        throw std::runtime_error(message);
    }
}

std::string NarrowAscii(const std::wstring& value) {
    std::string result;
    result.reserve(value.size());
    for (const wchar_t character : value) {
        if (character < 0 || character > 0x7f) throw std::runtime_error("URLにASCII以外の文字が含まれています。");
        result.push_back(static_cast<char>(character));
    }
    return result;
}

std::string CurrentExecutablePathUtf8() {
    std::wstring buffer(32768, L'\0');
    const DWORD length = GetModuleFileNameW(nullptr, buffer.data(), static_cast<DWORD>(buffer.size()));
    if (length == 0 || static_cast<std::size_t>(length) >= buffer.size()) {
        throw std::runtime_error("現在の実行ファイルパスを取得できませんでした。");
    }
    buffer.resize(length);
    const int size = WideCharToMultiByte(CP_UTF8, 0, buffer.c_str(), -1, nullptr, 0, nullptr, nullptr);
    if (size <= 1) throw std::runtime_error("実行ファイルパスをUTF-8へ変換できませんでした。");
    std::string result(static_cast<std::size_t>(size), '\0');
    WideCharToMultiByte(CP_UTF8, 0, buffer.c_str(), -1, result.data(), size, nullptr, nullptr);
    result.resize(static_cast<std::size_t>(size - 1));
    return result;
}

std::string WidePathToUtf8(const std::filesystem::path& path) {
    const auto value = path.wstring();
    if (value.empty()) return {};
    const int size = WideCharToMultiByte(CP_UTF8, 0, value.data(), static_cast<int>(value.size()), nullptr, 0, nullptr, nullptr);
    if (size <= 0) throw std::runtime_error("パスをUTF-8へ変換できませんでした。");
    std::string result(static_cast<std::size_t>(size), '\0');
    WideCharToMultiByte(CP_UTF8, 0, value.data(), static_cast<int>(value.size()), result.data(), size, nullptr, nullptr);
    return result;
}

std::filesystem::path PowerShellPath() {
    std::wstring buffer(MAX_PATH + 1, L'\0');
    const UINT length = GetSystemDirectoryW(buffer.data(), static_cast<UINT>(buffer.size()));
    if (length == 0 || length >= buffer.size()) throw std::runtime_error("システムディレクトリを取得できませんでした。");
    buffer.resize(length);
    return std::filesystem::path(buffer) / L"WindowsPowerShell" / L"v1.0" / L"powershell.exe";
}

unsigned short PortFromOrigin(const std::string& origin) {
    const auto separator = origin.rfind(':');
    if (separator == std::string::npos) throw std::runtime_error("サーバーURLからポートを取得できません。");
    return static_cast<unsigned short>(std::stoul(origin.substr(separator + 1)));
}

std::string SessionFromStartUrl(const std::string& startUrl) {
    const std::string marker = "?session=";
    const auto position = startUrl.find(marker);
    if (position == std::string::npos) throw std::runtime_error("サーバーURLからセッションを取得できません。");
    return startUrl.substr(position + marker.size());
}

HttpResponse SendRequest(unsigned short port, const std::string& origin, const std::string& method, const std::string& path, const std::string& session, const std::string& body = {}) {
    const SOCKET client = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (client == INVALID_SOCKET) throw std::runtime_error("テスト用接続ソケットを作成できません。");

    sockaddr_in address{};
    address.sin_family = AF_INET;
    address.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    address.sin_port = htons(port);
    if (connect(client, reinterpret_cast<const sockaddr*>(&address), sizeof(address)) == SOCKET_ERROR) {
        const int error = WSAGetLastError();
        closesocket(client);
        throw std::runtime_error("HTTPサーバーへ接続できません。Winsock error: " + std::to_string(error));
    }

    std::ostringstream request;
    request << method << ' ' << path << " HTTP/1.1\r\n"
        << "Host: 127.0.0.1:" << port << "\r\n"
        << "Connection: close\r\n"
        << "Content-Length: " << body.size() << "\r\n";
    if (!session.empty()) request << "X-MyTasks-Session: " << session << "\r\n";
    if (method == "PUT") {
        request << "Origin: " << origin << "\r\n"
            << "Content-Type: application/json\r\n";
    }
    request << "\r\n" << body;
    const std::string rawRequest = request.str();
    const char* remaining = rawRequest.data();
    std::size_t remainingBytes = rawRequest.size();
    while (remainingBytes > 0) {
        const int sent = send(client, remaining, static_cast<int>(remainingBytes), 0);
        if (sent == SOCKET_ERROR || sent == 0) {
            const int error = WSAGetLastError();
            closesocket(client);
            throw std::runtime_error("HTTPリクエストを送信できません。Winsock error: " + std::to_string(error));
        }
        remaining += sent;
        remainingBytes -= static_cast<std::size_t>(sent);
    }

    std::string rawResponse;
    std::array<char, 4096> buffer{};
    while (true) {
        const int received = recv(client, buffer.data(), static_cast<int>(buffer.size()), 0);
        if (received == 0) break;
        if (received == SOCKET_ERROR) {
            const int error = WSAGetLastError();
            closesocket(client);
            throw std::runtime_error("HTTPレスポンスを受信できません。Winsock error: " + std::to_string(error));
        }
        rawResponse.append(buffer.data(), static_cast<std::size_t>(received));
    }
    closesocket(client);

    const auto headerEnd = rawResponse.find("\r\n\r\n");
    if (headerEnd == std::string::npos) throw std::runtime_error("HTTPレスポンスヘッダーがありません。");
    const auto statusEnd = rawResponse.find(' ');
    if (statusEnd == std::string::npos) throw std::runtime_error("HTTPステータス行が不正です。");
    const auto statusCodeEnd = rawResponse.find(' ', statusEnd + 1);
    HttpResponse response;
    response.status = std::stoi(rawResponse.substr(statusEnd + 1, statusCodeEnd - statusEnd - 1));
    response.headers = rawResponse.substr(0, headerEnd);
    response.body = rawResponse.substr(headerEnd + 4);
    return response;
}

Json CreateState() {
    Json state = Json::object();
    state["projects"] = Json::array({
        Json{{"id", 1}, {"name", "Project"}, {"description", "Project description"}, {"isEnded", false}, {"color", "violet"}},
        Json{{"id", 2}, {"name", "Second project"}, {"description", ""}, {"isEnded", false}, {"color", "blue"}},
    });
    state["priorityEntries"] = Json::array({Json{{"id", 1}, {"name", "Normal"}, {"description", ""}, {"sortOrder", 0}, {"isDeleted", false}}});
    state["tagSettings"] = Json::array({Json{{"id", 1}, {"name", "tag"}, {"isDeleted", false}}});
    state["workplaceSettings"] = Json::array({Json{{"id", 1}, {"name", "Office"}, {"isDeleted", false}, {"markerColor", "blue"}}});
    state["taskEntities"]["101"] = Json{
        {"id", 101},
        {"taskNumber", 1},
        {"name", "first task"},
        {"projectId", 1},
        {"priorityId", 1},
        {"estimate", 45},
        {"note", "first note"},
        {"tags", Json::array({"tag"})},
        {"fixedStartTime", "10:00"},
        {"taskSetItemId", 301},
        {"triggerAction", Json{{"type", "url"}}},
        {"url", "https://example.com/task"},
        {"noScreenLockInterrupt", true},
        {"reminder", Json{{"time", "09:30"}, {"message", "start the task"}}},
        {"comments", Json::array({
            Json{{"id", 1}, {"text", "first comment"}, {"createdAt", "2026-12-06T08:00:00.000Z"}},
            Json{{"id", 2}, {"text", "second comment"}, {"createdAt", "2026-12-06T08:05:00.000Z"}},
        })},
        {"isDeleted", false},
    };
    state["taskEntities"]["102"] = Json{
        {"id", 102},
        {"taskNumber", 2},
        {"name", "second task"},
        {"projectId", 1},
        {"priorityId", 1},
        {"estimate", 30},
        {"note", ""},
        {"tags", Json::array()},
        {"isDeleted", false},
    };
    state["taskEntities"]["103"] = Json{
        {"id", 103},
        {"taskNumber", 3},
        {"name", "invalid command task"},
        {"projectId", 1},
        {"priorityId", 1},
        {"estimate", 30},
        {"note", ""},
        {"tags", Json::array()},
        {"triggerAction", Json{{"type", "command"}, {"command", "relative.exe"}, {"arguments", Json::array()}}},
        {"isDeleted", false},
    };
    state["taskEntities"]["104"] = Json{
        {"id", 104},
        {"taskNumber", 4},
        {"name", "invalid url task"},
        {"projectId", 1},
        {"priorityId", 1},
        {"estimate", 30},
        {"note", ""},
        {"tags", Json::array()},
        {"triggerAction", Json{{"type", "url"}}},
        {"url", "file:///C:/secret"},
        {"isDeleted", false},
    };
    state["taskIdsByDate"] = Json{{"2026-12-06", Json::array({101, 102})}};
    state["taskExecutions"] = Json::array({Json{
        {"id", 1},
        {"taskId", 101},
        {"projectId", 1},
        {"workDate", "2026-12-06"},
        {"startedAt", "2026-12-06T09:00:00.000Z"},
        {"endedAt", "2026-12-06T09:30:00.000Z"},
        {"status", "中断"},
    }});
    state["taskDeferrals"] = Json::array({Json{
        {"id", 1},
        {"taskId", 101},
        {"fromDate", "2026-12-06"},
        {"toDate", "2026-12-07"},
        {"deferredAt", "2026-12-06T09:30:00.000Z"},
    }});
    state["backlogBuckets"] = Json::array({
        Json{{"id", 1}, {"name", "Inbox"}, {"isDefault", true}, {"isDeleted", false}, {"taskIds", Json::array({102})}},
        Json{{"id", 2}, {"name", "Archive"}, {"isDefault", false}, {"isDeleted", false}, {"taskIds", Json::array({103})}},
        Json{{"id", 3}, {"name", "Old"}, {"isDefault", false}, {"isDeleted", true}, {"taskIds", Json::array()}},
    });
    state["taskBacklogMoves"] = Json::array({Json{
        {"id", 1},
        {"taskId", 104},
        {"fromDate", "2026-12-06"},
        {"bucketId", 1},
        {"movedAt", "2026-12-06T10:00:00.000Z"},
    }});
    state["plannedEndTimes"] = Json{{"2026-12-06", "18:15"}};
    state["defaultPlannedEndTime"] = "17:45";
    state["defaultTaskEstimateMinutes"] = 45;
    state["defaultPriorityId"] = 1;
    state["defaultWorkplace"] = "Office";
    state["workplaceByDate"] = Json{{"2026-12-06", "Office"}};
    state["nonWorkingDates"] = Json::array({"2026-12-06"});
    state["breakPeriods"] = Json::array({Json{{"id", 1}, {"name", "Lunch"}, {"startTime", "12:00"}, {"endTime", "13:00"}}});
    state["routines"] = Json::array({Json{
        {"id", 401},
        {"name", "Routine"},
        {"projectId", 1},
        {"priorityId", 1},
        {"estimate", 20},
        {"note", ""},
        {"tags", Json::array({"tag"})},
        {"dateRule", Json{{"type", "daily"}}},
        {"workplaceId", nullptr},
        {"nonWorkingPolicy", "skip"},
        {"fixedStartTime", "11:00"},
        {"triggerAction", Json{{"type", "command"}, {"command", "C:\\Tools\\routine.exe"}, {"arguments", Json::array({"a b", "quote\"d"})}}},
        {"url", "https://example.com/routine"},
        {"noScreenLockInterrupt", true},
    }});
    state["taskSets"] = Json::array({Json{
        {"id", 201},
        {"name", "Task set"},
        {"tasks", Json::array({Json{
            {"id", 301},
            {"name", "Template task"},
            {"projectId", 1},
            {"priorityId", 1},
            {"estimate", 25},
            {"note", "template note"},
            {"tags", Json::array({"tag"})},
            {"fixedStartTime", "13:00"},
            {"triggerAction", Json{{"type", "url"}}},
            {"url", "https://example.com/set"},
            {"noScreenLockInterrupt", true},
        }})},
    }});
    state["sidebarTags"] = Json::array({"tag"});
    state["settings"] = Json{
        {"defaultPlannedEndTime", "17:45"},
        {"defaultTaskEstimateMinutes", 45},
        {"defaultWorkplace", "Office"},
        {"defaultPriorityId", 1},
        {"theme", "dark"},
        {"externalEditorCommand", "C:\\Tools\\editor.exe"},
        {"externalEditorArguments", Json::array({"--wait", "$target"})},
    };
    return state;
}

void RunPersistenceTest() {
    const auto uniqueSuffix = std::chrono::steady_clock::now().time_since_epoch().count();
    const auto databasePath = std::filesystem::temp_directory_path() / (L"mytasks-app-store-test-" + std::to_wstring(uniqueSuffix) + L".sqlite3");
    std::error_code ignored;
    std::filesystem::remove(databasePath, ignored);

    Json expected = CreateState();
    const AppStore::WindowPlacement expectedPlacement{120, 80, 1320, 900, false};
    {
        AppStore store(databasePath);
        store.SaveState(expected);
        sqlite3* executionDatabase = nullptr;
        if (sqlite3_open16(databasePath.c_str(), &executionDatabase) != SQLITE_OK) {
            const std::string message = executionDatabase ? sqlite3_errmsg(executionDatabase) : "実行記録のDBを開けませんでした。";
            if (executionDatabase) sqlite3_close(executionDatabase);
            throw std::runtime_error(message);
        }
        Expect(QueryInteger(executionDatabase, "SELECT project_id FROM task_executions WHERE id = 1;") == 1, "実行時のプロジェクト ID が正規化テーブルへ保存されていません。");
        Expect(QueryText(executionDatabase, "SELECT fixed_start_time FROM tasks WHERE id = 101;") == "10:00", "タスクの固定開始時刻が正規化テーブルへ保存されていません。");
        Expect(QueryInteger(executionDatabase, "SELECT task_set_item_id FROM tasks WHERE id = 101;") == 301, "タスクの作成元セット項目IDが正規化テーブルへ保存されていません。");
        Expect(QueryText(executionDatabase, "SELECT fixed_start_time FROM routine_templates WHERE id = 401;") == "11:00", "ルーチンの固定開始時刻が正規化テーブルへ保存されていません。");
        Expect(QueryText(executionDatabase, "SELECT fixed_start_time FROM task_set_items WHERE id = 301;") == "13:00", "セット内タスクの固定開始時刻が正規化テーブルへ保存されていません。");
        Expect(Json::parse(QueryText(executionDatabase, "SELECT trigger_action_json FROM tasks WHERE id = 101;")) == expected["taskEntities"]["101"]["triggerAction"], "タスクのトリガーアクションが正規化テーブルへ保存されていません。");
        Expect(QueryText(executionDatabase, "SELECT url FROM tasks WHERE id = 101;") == "https://example.com/task", "タスクのURLが正規化テーブルへ保存されていません。");
        Expect(QueryInteger(executionDatabase, "SELECT task_number FROM tasks WHERE id = 101;") == 1, "タスクIDが正規化テーブルへ保存されていません。");
        Expect(QueryInteger(executionDatabase, "SELECT task_number FROM tasks WHERE id = 102;") == 2, "2件目のタスクIDが正規化テーブルへ保存されていません。");
        Expect(QueryInteger(executionDatabase, "SELECT url IS NULL FROM tasks WHERE id = 102;") == 1, "URL未設定タスクの列がNULLではありません。");
        Expect(QueryText(executionDatabase, "SELECT url FROM routine_templates WHERE id = 401;") == "https://example.com/routine", "ルーチンのURLが正規化テーブルへ保存されていません。");
        Expect(QueryText(executionDatabase, "SELECT url FROM task_set_items WHERE id = 301;") == "https://example.com/set", "セット内タスクのURLが正規化テーブルへ保存されていません。");
        Expect(Json::parse(QueryText(executionDatabase, "SELECT reminder_json FROM tasks WHERE id = 101;")) == expected["taskEntities"]["101"]["reminder"], "タスクのリマインダーが正規化テーブルへ保存されていません。");
        Expect(QueryInteger(executionDatabase, "SELECT reminder_json IS NULL FROM tasks WHERE id = 102;") == 1, "リマインダー未設定タスクの列がNULLではありません。");
        Expect(Json::parse(QueryText(executionDatabase, "SELECT trigger_action_json FROM routine_templates WHERE id = 401;")) == expected["routines"][0]["triggerAction"], "ルーチンのトリガーアクションが正規化テーブルへ保存されていません。");
        Expect(Json::parse(QueryText(executionDatabase, "SELECT trigger_action_json FROM task_set_items WHERE id = 301;")) == expected["taskSets"][0]["tasks"][0]["triggerAction"], "セット内タスクのトリガーアクションが正規化テーブルへ保存されていません。");
        Expect(QueryText(executionDatabase, "SELECT name FROM backlog_buckets WHERE id = 1;") == "Inbox", "バックログの既定バケットが正規化テーブルへ保存されていません。");
        Expect(QueryInteger(executionDatabase, "SELECT is_default FROM backlog_buckets WHERE id = 1;") == 1, "バックログの既定バケット属性が保存されていません。");
        Expect(QueryInteger(executionDatabase, "SELECT is_deleted FROM backlog_buckets WHERE id = 3;") == 1, "削除済みバケットが論理削除として保存されていません。");
        Expect(QueryInteger(executionDatabase, "SELECT sort_order FROM backlog_buckets WHERE id = 2;") == 1, "バックログのバケットの並び順がスナップショットの配列順で保存されていません。");
        Expect(QueryInteger(executionDatabase, "SELECT sort_order FROM backlog_buckets WHERE id = 3;") == 2, "削除済みバケットを含む並び順が保存されていません。");
        Expect(QueryInteger(executionDatabase, "SELECT bucket_id FROM backlog_bucket_items WHERE task_id = 102;") == 1, "バックログ内タスクの所属バケットが保存されていません。");
        Expect(QueryInteger(executionDatabase, "SELECT sort_order FROM backlog_bucket_items WHERE task_id = 103;") == 0, "バックログ内タスクの並び順が保存されていません。");
        Expect(QueryInteger(executionDatabase, "SELECT bucket_id FROM task_backlog_moves WHERE task_id = 104;") == 1, "バックログ移動履歴が正規化テーブルへ保存されていません。");
        Expect(QueryInteger(executionDatabase, "SELECT no_screen_lock_interrupt FROM tasks WHERE id = 101;") == 1, "タスクのスクリーンロック中断設定が正規化テーブルへ保存されていません。");
        Expect(QueryInteger(executionDatabase, "SELECT no_screen_lock_interrupt FROM routine_templates WHERE id = 401;") == 1, "ルーチンのスクリーンロック中断設定が正規化テーブルへ保存されていません。");
        Expect(QueryInteger(executionDatabase, "SELECT no_screen_lock_interrupt FROM task_set_items WHERE id = 301;") == 1, "セット内タスクのスクリーンロック中断設定が正規化テーブルへ保存されていません。");
        Expect(QueryInteger(executionDatabase, "SELECT no_screen_lock_interrupt FROM tasks WHERE id = 102;") == 0, "未設定タスクのスクリーンロック中断設定が既定値になっていません。");
        Expect(QueryInteger(executionDatabase, "SELECT COUNT(*) FROM task_comments WHERE task_id = 101;") == 2, "タスクコメントが正規化テーブルへ保存されていません。");
        Expect(QueryText(executionDatabase, "SELECT text FROM task_comments WHERE task_id = 101 AND id = 1;") == "first comment", "1件目のコメント本文が正規化テーブルへ保存されていません。");
        Expect(QueryText(executionDatabase, "SELECT created_at FROM task_comments WHERE task_id = 101 AND id = 2;") == "2026-12-06T08:05:00.000Z", "コメントの作成日時が正規化テーブルへ保存されていません。");
        Expect(QueryInteger(executionDatabase, "SELECT COUNT(*) FROM task_comments WHERE task_id = 102;") == 0, "コメント未設定タスクのコメントが保存されています。");
        const auto loadedTrigger = store.LoadTaskTriggerAction(101);
        Expect(loadedTrigger.taskFound, "保存済みタスクのトリガーアクションを取得できません。");
        Expect(loadedTrigger.action.has_value() && *loadedTrigger.action == expected["taskEntities"]["101"]["triggerAction"], "タスクのトリガーアクションが保存内容と一致しません。");
        Expect(loadedTrigger.url.has_value() && *loadedTrigger.url == "https://example.com/task", "タスクのURLがトリガー情報と一緒に取得できません。");
        const auto noTrigger = store.LoadTaskTriggerAction(102);
        Expect(noTrigger.taskFound, "トリガー未設定タスクが見つかりません。");
        Expect(!noTrigger.action.has_value(), "トリガー未設定タスクで不要なアクションが返されました。");
        Expect(!noTrigger.url.has_value(), "URL未設定タスクで不要なURLが返されました。");
        const auto missingTrigger = store.LoadTaskTriggerAction(999);
        Expect(!missingTrigger.taskFound, "存在しないタスクのトリガーアクションが取得できました。");
        sqlite3_close(executionDatabase);
        Expect(!store.LoadWindowPlacement().has_value(), "初回起動で保存済みウィンドウ配置が見つかりました。");
        store.SaveWindowPlacement(expectedPlacement);
    }

    {
        AppStore store(databasePath);
        const auto loaded = store.LoadState();
        Expect(loaded.has_value(), "保存した状態が再起動相当の再オープン後に見つかりません。");
        Expect(*loaded == expected, "再オープン後の状態が保存内容と一致しません。");
        Expect(store.LoadWindowPlacement() == expectedPlacement, "再オープン後のウィンドウ配置が保存内容と一致しません。");

        Json invalid = expected;
        invalid["taskEntities"]["101"]["projectId"] = 999;
        bool saveFailed = false;
        try {
            store.SaveState(invalid);
        } catch (const std::runtime_error&) {
            saveFailed = true;
        }
        Expect(saveFailed, "外部キー制約違反の状態が保存されました。");
        const auto loadedAfterFailure = store.LoadState();
        Expect(loadedAfterFailure.has_value() && *loadedAfterFailure == expected, "保存エラー後に直前の状態が維持されていません。");

        Json invalidTaskSetSource = expected;
        invalidTaskSetSource["taskEntities"]["101"]["taskSetItemId"] = 999999;
        bool invalidTaskSetSourceRejected = false;
        try {
            store.SaveState(invalidTaskSetSource);
        } catch (const std::runtime_error&) {
            invalidTaskSetSourceRejected = true;
        }
        Expect(invalidTaskSetSourceRejected, "存在しないタスクセット項目を作成元として保存できました。");
        Expect(store.LoadState() == expected, "作成元セット項目の保存失敗後に状態が維持されていません。");

        Json invalidMarkerColor = expected;
        invalidMarkerColor["workplaceSettings"][0]["markerColor"] = "chartreuse";
        bool invalidMarkerColorRejected = false;
        try {
            store.SaveState(invalidMarkerColor);
        } catch (const std::runtime_error&) {
            invalidMarkerColorRejected = true;
        }
        Expect(invalidMarkerColorRejected, "未定義の作業場所マーカー色が保存されました。");
        Expect(store.LoadState() == expected, "未定義の作業場所マーカー色の保存失敗後に状態が維持されていません。");

        Json invalidProjectColor = expected;
        invalidProjectColor["projects"][0]["color"] = "chartreuse";
        bool invalidProjectColorRejected = false;
        try {
            store.SaveState(invalidProjectColor);
        } catch (const std::runtime_error&) {
            invalidProjectColorRejected = true;
        }
        Expect(invalidProjectColorRejected, "未定義のプロジェクト色が保存されました。");
        Expect(store.LoadState() == expected, "未定義のプロジェクト色の保存失敗後に状態が維持されていません。");

        expected["taskEntities"]["101"]["name"] = "updated task";
        expected["taskEntities"]["101"]["note"] = "updated note";
        expected["taskEntities"]["101"]["comments"] = Json::array({
            Json{{"id", 2}, {"text", "updated comment"}, {"createdAt", "2026-12-06T08:05:00.000Z"}},
        });
        expected["projects"] = Json::array({
            Json{{"id", 2}, {"name", "Second project"}, {"description", ""}, {"isEnded", false}, {"color", "orange"}},
            Json{{"id", 1}, {"name", "Project"}, {"description", "Project description"}, {"isEnded", false}, {"color", "pink"}},
        });
        expected["taskIdsByDate"] = Json{{"2026-12-07", Json::array({101})}};
        expected["taskExecutions"] = Json::array();
        expected["taskDeferrals"] = Json::array();
        expected["backlogBuckets"] = Json::array();
        expected["taskBacklogMoves"] = Json::array();
        expected["plannedEndTimes"] = Json::object();
        expected["workplaceByDate"] = Json::object();
        expected["nonWorkingDates"] = Json::array();
        expected["breakPeriods"] = Json::array();
        expected["taskSets"] = Json::array();
        store.SaveState(expected);
        store.SaveWindowPlacement(AppStore::WindowPlacement{140, 90, 1440, 990, true});
    }

    {
        AppStore store(databasePath);
        const auto loaded = store.LoadState();
        Expect(loaded.has_value(), "更新状態が再オープン後に見つかりません。");
        Expect(*loaded == expected, "更新状態が再オープン後に一致しません。");
        Expect(store.LoadWindowPlacement() == AppStore::WindowPlacement{140, 90, 1440, 990, true}, "更新したウィンドウ配置が再オープン後に一致しません。");
        Expect(store.LoadSettings() == expected["settings"], "再オープン後の設定が保存内容と一致しません。");
    }

    sqlite3* database = nullptr;
    if (sqlite3_open16(databasePath.c_str(), &database) != SQLITE_OK) {
        const std::string message = database ? sqlite3_errmsg(database) : "SQLiteを開けませんでした。";
        if (database) sqlite3_close(database);
        throw std::runtime_error(message);
    }
    try {
        Expect(QueryInteger(database, "SELECT COUNT(*) FROM task_assignments;") == 1, "タスク割当の古い行が残っています。");
        Expect(QueryText(database, "SELECT assigned_date FROM task_assignments WHERE task_id = 101;") == "2026-12-07", "タスク割当の日付が更新されていません。");
        Expect(QueryInteger(database, "SELECT COUNT(*) FROM task_executions;") == 0, "削除済みの実行履歴が残っています。");
        Expect(QueryInteger(database, "SELECT COUNT(*) FROM task_deferrals;") == 0, "削除済みの延期履歴が残っています。");
        Expect(QueryInteger(database, "SELECT COUNT(*) FROM backlog_bucket_items;") == 0, "削除済みのバックログ内タスクが残っています。");
        Expect(QueryInteger(database, "SELECT COUNT(*) FROM task_backlog_moves;") == 0, "削除済みのバックログ移動履歴が残っています。");
        Expect(QueryInteger(database, "SELECT COUNT(*) FROM backlog_buckets WHERE is_deleted = 1;") == 3, "削除したバケットが論理削除として保存されていません。");
        Expect(QueryInteger(database, "SELECT COUNT(*) FROM calendar_day_settings;") == 0, "削除済みのカレンダー設定が残っています。");
        Expect(QueryText(database, "SELECT marker_color FROM workplaces WHERE id = 1;") == "blue", "作業場所マーカー色が正規化テーブルへ保存されていません。");
        Expect(QueryText(database, "SELECT description FROM projects WHERE id = 1;") == "Project description", "プロジェクトの説明が正規化テーブルへ保存されていません。");
        Expect(QueryText(database, "SELECT color FROM projects WHERE id = 1;") == "pink", "プロジェクト色の変更が正規化テーブルへ保存されていません。");
        Expect(QueryText(database, "SELECT color FROM projects WHERE id = 2;") == "orange", "2件目のプロジェクト色の変更が正規化テーブルへ保存されていません。");
        Expect(QueryInteger(database, "SELECT sort_order FROM projects WHERE id = 2;") == 0, "並び替え後のプロジェクトの表示順がスナップショットの配列順で保存されていません。");
        Expect(QueryInteger(database, "SELECT sort_order FROM projects WHERE id = 1;") == 1, "2件目になったプロジェクトの表示順が保存されていません。");
        Expect(QueryText(database, "SELECT name FROM tasks WHERE id = 101;") == "updated task", "タスクの正規化テーブルが更新されていません。");
        Expect(QueryInteger(database, "SELECT task_number FROM tasks WHERE id = 101;") == 1, "更新後もタスクIDが正規化テーブルに保持されていません。");
        Expect(QueryInteger(database, "SELECT COUNT(*) FROM task_comments WHERE task_id = 101;") == 1, "削除したコメントが正規化テーブルに残っています。");
        Expect(QueryText(database, "SELECT text FROM task_comments WHERE task_id = 101 AND id = 2;") == "updated comment", "更新したコメント本文が正規化テーブルへ保存されていません。");
        Expect(QueryText(database, "SELECT created_at FROM task_comments WHERE task_id = 101 AND id = 2;") == "2026-12-06T08:05:00.000Z", "編集後もコメントの作成日時が保持されていません。");
        Expect(Json::parse(QueryText(database, "SELECT value_json FROM app_settings WHERE key = 'defaultPlannedEndTime';")) == "17:45", "既定の終了時刻が設定ストアへ保存されていません。");
        Expect(Json::parse(QueryText(database, "SELECT value_json FROM app_settings WHERE key = 'defaultTaskEstimateMinutes';")) == 45, "既定の見積時間が設定ストアへ保存されていません。");
        Expect(Json::parse(QueryText(database, "SELECT value_json FROM app_settings WHERE key = 'externalEditorArguments';")) == Json::array({"--wait", "$target"}), "外部エディタの引数が設定ストアへ保存されていません。");
        Expect(QueryInteger(database, "SELECT COUNT(*) FROM break_periods WHERE is_deleted = 1;") == 1, "削除した休憩時間が履歴として保存されていません。");
        Expect(QueryInteger(database, "SELECT COUNT(*) FROM break_periods WHERE is_deleted = 0;") == 0, "削除済みの休憩時間が有効なまま残っています。");
        Expect(QueryInteger(database, "SELECT COUNT(*) FROM task_sets WHERE is_deleted = 1;") == 1, "削除したタスクセットが論理削除として保存されていません。");
        Expect(QueryInteger(database, "SELECT COUNT(*) FROM task_set_items WHERE is_deleted = 1;") == 1, "削除したセット内タスクが論理削除として保存されていません。");
        Expect(QueryText(database, "SELECT name FROM task_sets WHERE id = 201;") == "Task set", "タスクセット名が正規化テーブルへ保存されていません。");
        Expect(QueryText(database, "SELECT name FROM task_set_items WHERE id = 301;") == "Template task", "セット内タスクが正規化テーブルへ保存されていません。");
        Expect(QueryInteger(database, "SELECT COUNT(*) FROM task_set_item_tags WHERE task_set_item_id = 301 AND tag_id = 1;") == 1, "セット内タスクのタグ関連が削除時も保持されていません。");
    } catch (...) {
        sqlite3_close(database);
        throw;
    }
    sqlite3_close(database);

    std::filesystem::remove(databasePath, ignored);
}

void RunSettingsKeyValueTest() {
    const auto uniqueSuffix = std::chrono::steady_clock::now().time_since_epoch().count();
    const auto databasePath = std::filesystem::temp_directory_path() / (L"mytasks-settings-kv-test-" + std::to_wstring(uniqueSuffix) + L".sqlite3");
    std::error_code ignored;
    std::filesystem::remove(databasePath, ignored);

    Json state = CreateState();
    {
        AppStore store(databasePath);
        store.SaveState(state);
    }

    {
        sqlite3* database = nullptr;
        if (sqlite3_open16(databasePath.c_str(), &database) != SQLITE_OK) throw std::runtime_error("設定ストアテスト用DBを開けません。");
        ExecuteSql(database, "INSERT INTO app_settings(key, value_json) VALUES('futureSetting', '{\"enabled\":true}');");
        sqlite3_close(database);
    }

    {
        AppStore store(databasePath);
        const auto loaded = store.LoadSettings();
        Expect(loaded.at("futureSetting") == Json{{"enabled", true}}, "未知の設定キーを読み戻せません。");

        state["settings"]["defaultPlannedEndTime"] = "19:00";
        // スキーマ変更なしで新しい設定キーを追加できることを確認する。
        state["settings"]["futureKnownSetting"] = Json{{"value", 1}};
        store.SaveState(state);

        const auto updated = store.LoadSettings();
        Expect(updated.at("defaultPlannedEndTime") == "19:00", "既知の設定キーを更新できません。");
        Expect(updated.at("futureKnownSetting") == Json{{"value", 1}}, "新しい設定キーを保存できません。");
        Expect(updated.at("futureSetting") == Json{{"enabled", true}}, "保存時に未知の設定キーが削除されました。");

        // 送信しなかった既知のキーは削除せず、値を維持する。
        state["settings"].erase("theme");
        store.SaveState(state);
        const auto afterOmission = store.LoadSettings();
        Expect(afterOmission.at("theme") == "dark", "送信しなかった設定キーが削除されました。");
        Expect(afterOmission.at("futureSetting") == Json{{"enabled", true}}, "設定キー省略時に未知のキーが削除されました。");
    }

    std::filesystem::remove(databasePath, ignored);
}


void RunApplicationSessionPersistenceTest() {
    const auto uniqueSuffix = std::chrono::steady_clock::now().time_since_epoch().count();
    const auto databasePath = std::filesystem::temp_directory_path() / (L"mytasks-app-session-test-" + std::to_wstring(uniqueSuffix) + L".sqlite3");
    std::error_code ignored;
    std::filesystem::remove(databasePath, ignored);

    std::int64_t sessionId = 0;
    std::string startedAt;
    std::string endedAt;
    {
        AppStore store(databasePath);
        sessionId = store.StartApplicationSession();
        const auto openSessions = store.LoadApplicationSessions();
        Expect(openSessions.size() == 1, "アプリ起動記録が保存されていません。");
        startedAt = openSessions.at(0).at("startedAt").get<std::string>();
        Expect(openSessions.at(0).at("endedAt").is_null(), "起動直後のアプリ終了時刻が空ではありません。");

        store.SaveState(CreateState());
        store.EndApplicationSession(sessionId);
        const auto closedSessions = store.LoadApplicationSessions();
        Expect(closedSessions.size() == 1, "状態保存後にアプリ起動記録が失われました。");
        endedAt = closedSessions.at(0).at("endedAt").get<std::string>();
        Expect(!endedAt.empty() && endedAt >= startedAt, "アプリ終了時刻が正しく保存されていません。");
        store.EndApplicationSession(sessionId);
        Expect(store.LoadApplicationSessions().at(0).at("endedAt").get<std::string>() == endedAt, "終了済みアプリ記録の時刻が上書きされました。");
    }

    {
        AppStore store(databasePath);
        const auto sessions = store.LoadApplicationSessions();
        Expect(sessions.size() == 1, "アプリ起動・終了記録を再起動後に読み戻せません。");
        Expect(sessions.at(0).at("startedAt").get<std::string>() == startedAt, "アプリ起動時刻が再起動後に一致しません。");
        Expect(sessions.at(0).at("endedAt").get<std::string>() == endedAt, "アプリ終了時刻が再起動後に一致しません。");
    }

    std::filesystem::remove(databasePath, ignored);
}

void RunLargeNotePersistenceTest() {
    const auto uniqueSuffix = std::chrono::steady_clock::now().time_since_epoch().count();
    const auto databasePath = std::filesystem::temp_directory_path() / (L"mytasks-large-note-test-" + std::to_wstring(uniqueSuffix) + L".sqlite3");
    std::error_code ignored;
    std::filesystem::remove(databasePath, ignored);

    Json expected = CreateState();
    // メモ欄の上限である65,535バイトがJSONと正規化テーブルの両方で欠損しないことを確認する。
    expected["taskEntities"]["101"]["note"] = std::string(65535, 'a');

    {
        AppStore store(databasePath);
        store.SaveState(expected);

        sqlite3* database = nullptr;
        if (sqlite3_open16(databasePath.c_str(), &database) != SQLITE_OK) {
            const std::string message = database ? sqlite3_errmsg(database) : "メモのDBを開けませんでした。";
            if (database) sqlite3_close(database);
            throw std::runtime_error(message);
        }
        Expect(QueryInteger(database, "SELECT length(note) FROM tasks WHERE id = 101;") == 65535, "上限サイズのメモが正規化テーブルへ保存されていません。");
        sqlite3_close(database);
    }

    {
        AppStore store(databasePath);
        const auto loaded = store.LoadState();
        Expect(loaded.has_value(), "上限サイズのメモを含む状態を読み戻せません。");
        Expect((*loaded)["taskEntities"]["101"]["note"].get<std::string>().size() == 65535, "上限サイズのメモが読み戻しで欠損しました。");
        Expect(*loaded == expected, "上限サイズのメモを含む状態が再オープン後に一致しません。");
    }

    std::filesystem::remove(databasePath, ignored);
}

void RunSchemaVersionTest() {
    const auto uniqueSuffix = std::chrono::steady_clock::now().time_since_epoch().count();
    const auto initialDatabasePath = std::filesystem::temp_directory_path() / (L"mytasks-schema-v0-test-" + std::to_wstring(uniqueSuffix) + L".sqlite3");
    const auto existingDatabasePath = std::filesystem::temp_directory_path() / (L"mytasks-schema-v4-test-" + std::to_wstring(uniqueSuffix) + L".sqlite3");
    const auto legacyExecutionDatabasePath = std::filesystem::temp_directory_path() / (L"mytasks-schema-v5-execution-test-" + std::to_wstring(uniqueSuffix) + L".sqlite3");
    const auto version7DatabasePath = std::filesystem::temp_directory_path() / (L"mytasks-schema-v7-test-" + std::to_wstring(uniqueSuffix) + L".sqlite3");
    const auto version12DatabasePath = std::filesystem::temp_directory_path() / (L"mytasks-schema-v12-settings-test-" + std::to_wstring(uniqueSuffix) + L".sqlite3");
    const auto newerDatabasePath = std::filesystem::temp_directory_path() / (L"mytasks-schema-v21-test-" + std::to_wstring(uniqueSuffix) + L".sqlite3");
    std::error_code ignored;
    std::filesystem::remove(initialDatabasePath, ignored);
    std::filesystem::remove(existingDatabasePath, ignored);
    std::filesystem::remove(legacyExecutionDatabasePath, ignored);
    std::filesystem::remove(version7DatabasePath, ignored);
    std::filesystem::remove(version12DatabasePath, ignored);
    std::filesystem::remove(newerDatabasePath, ignored);

    sqlite3* database = nullptr;
    if (sqlite3_open16(initialDatabasePath.c_str(), &database) != SQLITE_OK) throw std::runtime_error("初期スキーマテスト用DBを作成できません。");
    ExecuteSql(database, "PRAGMA user_version = 0;");
    sqlite3_close(database);
    database = nullptr;
    {
        AppStore store(initialDatabasePath);
        Expect(!store.LoadState().has_value(), "初期スキーマ移行後に存在しない状態が返されました。");
    }
    if (sqlite3_open16(initialDatabasePath.c_str(), &database) != SQLITE_OK) throw std::runtime_error("初期スキーマ移行後のDBを開けません。");
    Expect(QueryInteger(database, "PRAGMA user_version;") == 20, "初期スキーマがバージョン20へ移行されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'task_search_fts';") == 1, "初期スキーマにタスク検索用FTSテーブルがありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'task_notes_fts';") == 0, "初期スキーマに旧メモ検索FTSテーブルが残っています。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'app_state';") == 1, "初期スキーマに状態テーブルがありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'app_settings';") == 1, "初期スキーマに設定ストアテーブルがありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'app_preferences';") == 0, "初期スキーマに旧設定テーブルが残っています。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'window_placement';") == 1, "初期スキーマにウィンドウ配置テーブルがありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'task_set_items';") == 1, "初期スキーマにセット内タスクテーブルがありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'application_sessions';") == 1, "初期スキーマにアプリ起動記録テーブルがありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('projects') WHERE name = 'color';") == 1, "初期スキーマにプロジェクト色の列がありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('projects') WHERE name = 'sort_order';") == 1, "初期スキーマにプロジェクト表示順の列がありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('task_executions') WHERE name = 'project_id';") == 1, "初期スキーマに実行時プロジェクトの列がありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('tasks') WHERE name = 'fixed_start_time';") == 1, "初期スキーマにタスク固定時刻の列がありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('routine_templates') WHERE name = 'fixed_start_time';") == 1, "初期スキーマにルーチン固定時刻の列がありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('task_set_items') WHERE name = 'fixed_start_time';") == 1, "初期スキーマにセット内タスク固定時刻の列がありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('tasks') WHERE name = 'task_set_item_id';") == 1, "初期スキーマにタスクの作成元セット項目IDがありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('tasks') WHERE name = 'trigger_action_json';") == 1, "初期スキーマにタスクのトリガーアクション列がありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('tasks') WHERE name = 'reminder_json';") == 1, "初期スキーマにタスクのリマインダー列がありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('routine_templates') WHERE name = 'trigger_action_json';") == 1, "初期スキーマにルーチンのトリガーアクション列がありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('task_set_items') WHERE name = 'trigger_action_json';") == 1, "初期スキーマにセット内タスクのトリガーアクション列がありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'backlog_buckets';") == 1, "初期スキーマにバックログバケットテーブルがありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'backlog_bucket_items';") == 1, "初期スキーマにバックログ内タスクテーブルがありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'task_backlog_moves';") == 1, "初期スキーマにバックログ移動履歴テーブルがありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'task_comments';") == 1, "初期スキーマにタスクコメントテーブルがありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('tasks') WHERE name = 'no_screen_lock_interrupt';") == 1, "初期スキーマにタスクのスクリーンロック中断設定列がありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('routine_templates') WHERE name = 'no_screen_lock_interrupt';") == 1, "初期スキーマにルーチンのスクリーンロック中断設定列がありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('task_set_items') WHERE name = 'no_screen_lock_interrupt';") == 1, "初期スキーマにセット内タスクのスクリーンロック中断設定列がありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('tasks') WHERE name = 'url';") == 1, "初期スキーマにタスクのURL列がありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('tasks') WHERE name = 'task_number';") == 1, "初期スキーマにタスクのID列がありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name = 'idx_tasks_task_number';") == 1, "初期スキーマにタスクIDの一意インデックスがありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('routine_templates') WHERE name = 'url';") == 1, "初期スキーマにルーチンのURL列がありません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('task_set_items') WHERE name = 'url';") == 1, "初期スキーマにセット内タスクのURL列がありません。");
    sqlite3_close(database);
    database = nullptr;

    if (sqlite3_open16(existingDatabasePath.c_str(), &database) != SQLITE_OK) throw std::runtime_error("既存スキーマテスト用DBを作成できません。");
    ExecuteSql(database, "CREATE TABLE app_state(id INTEGER PRIMARY KEY CHECK (id = 1), snapshot_json TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); INSERT INTO app_state(id, snapshot_json) VALUES(1, '{\"retained\":true}'); CREATE TABLE workplaces(id INTEGER PRIMARY KEY, name TEXT NOT NULL, is_deleted INTEGER NOT NULL DEFAULT 0); INSERT INTO workplaces(id, name, is_deleted) VALUES(7, 'Office', 0); PRAGMA user_version = 4;");
    sqlite3_close(database);
    database = nullptr;
    {
        AppStore store(existingDatabasePath);
        Expect(store.LoadState() == Json{{"retained", true}}, "スキーマ移行で既存のアプリ状態が保持されていません。");
        Expect(!store.LoadWindowPlacement().has_value(), "スキーマ移行前のDBにウィンドウ配置が存在しています。");
    }
    if (sqlite3_open16(existingDatabasePath.c_str(), &database) != SQLITE_OK) throw std::runtime_error("既存スキーマ移行後のDBを開けません。");
    Expect(QueryInteger(database, "PRAGMA user_version;") == 20, "既存スキーマがバージョン20へ移行されていません。");
    Expect(QueryText(database, "SELECT snapshot_json FROM app_state WHERE id = 1;") == "{\"retained\":true}", "移行後に既存の状態JSONが変更されました。");
    Expect(QueryText(database, "SELECT name FROM workplaces WHERE id = 7;") == "Office", "スキーマ移行後に既存の作業場所が失われました。");
    Expect(QueryInteger(database, "SELECT marker_color IS NULL FROM workplaces WHERE id = 7;") == 1, "移行前の作業場所色が無印として初期化されていません。");
    sqlite3_close(database);
    database = nullptr;

    if (sqlite3_open16(legacyExecutionDatabasePath.c_str(), &database) != SQLITE_OK) throw std::runtime_error("既存実行履歴テスト用DBを作成できません。");
    ExecuteSql(database, "CREATE TABLE app_state(id INTEGER PRIMARY KEY CHECK (id = 1), snapshot_json TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); INSERT INTO app_state(id, snapshot_json) VALUES(1, '{\"legacyExecution\":true}'); CREATE TABLE projects(id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', is_ended INTEGER NOT NULL DEFAULT 0); INSERT INTO projects(id, name) VALUES(9, 'Legacy project'); CREATE TABLE tasks(id INTEGER PRIMARY KEY, name TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT ''); INSERT INTO tasks(id, name, note) VALUES(90, 'Legacy task', 'legacy note'); CREATE TABLE task_executions(id INTEGER PRIMARY KEY, task_id INTEGER NOT NULL, work_date TEXT NOT NULL, started_at TEXT, ended_at TEXT, result TEXT NOT NULL); INSERT INTO task_executions(id, task_id, work_date, started_at, ended_at, result) VALUES(900, 90, '2026-12-01', '2026-12-01T09:00:00.000Z', '2026-12-01T09:10:00.000Z', '中断'); PRAGMA user_version = 5;");
    sqlite3_close(database);
    database = nullptr;
    {
        AppStore store(legacyExecutionDatabasePath);
        Expect(store.LoadState() == Json{{"legacyExecution", true}}, "実行履歴付きDBの移行でアプリ状態が変更されました。");
    }
    if (sqlite3_open16(legacyExecutionDatabasePath.c_str(), &database) != SQLITE_OK) throw std::runtime_error("実行履歴付きDBの移行後に開けません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM task_executions WHERE id = 900;") == 1, "スキーマ移行で既存の実行履歴が削除されました。");
    Expect(QueryInteger(database, "SELECT project_id IS NULL FROM task_executions WHERE id = 900;") == 1, "移行前の実行履歴に存在しないプロジェクト ID が設定されました。");
    Expect(QueryInteger(database, "SELECT color IS NULL FROM projects WHERE id = 9;") == 1, "移行前のプロジェクト色が初期値なしとして保持されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('tasks') WHERE name = 'task_set_item_id';") == 1, "既存タスクテーブルが作成元セット項目IDに移行されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('tasks') WHERE name = 'trigger_action_json';") == 1, "既存タスクテーブルがトリガーアクション列に移行されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('tasks') WHERE name = 'reminder_json';") == 1, "既存タスクテーブルがリマインダー列に移行されていません。");
    Expect(QueryInteger(database, "SELECT reminder_json IS NULL FROM tasks WHERE id = 90;") == 1, "移行前のタスクにリマインダーが設定されました。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'backlog_buckets';") == 1, "既存DBにバックログバケットテーブルが作成されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'task_comments';") == 1, "既存DBにタスクコメントテーブルが作成されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('tasks') WHERE name = 'no_screen_lock_interrupt';") == 1, "既存タスクテーブルがスクリーンロック中断設定列に移行されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('tasks') WHERE name = 'url';") == 1, "既存タスクテーブルがURL列に移行されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('tasks') WHERE name = 'task_number';") == 1, "既存タスクテーブルがタスクID列に移行されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('routine_templates') WHERE name = 'url';") == 1, "既存ルーチンテーブルがURL列に移行されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('task_set_items') WHERE name = 'url';") == 1, "既存セット項目テーブルがURL列に移行されていません。");
    sqlite3_close(database);
    database = nullptr;

    if (sqlite3_open16(version7DatabasePath.c_str(), &database) != SQLITE_OK) throw std::runtime_error("スキーマv7テスト用DBを作成できません。");
    ExecuteSql(database, "CREATE TABLE app_state(id INTEGER PRIMARY KEY CHECK (id = 1), snapshot_json TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); INSERT INTO app_state(id, snapshot_json) VALUES(1, '{\"v7\":true}'); CREATE TABLE projects(id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', is_ended INTEGER NOT NULL DEFAULT 0, color TEXT); INSERT INTO projects(id, name, color) VALUES(1, 'Legacy project', 'blue'); CREATE TABLE priorities(id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL, is_deleted INTEGER NOT NULL DEFAULT 0); INSERT INTO priorities(id, name, sort_order) VALUES(1, 'High', 0); CREATE TABLE tasks(id INTEGER PRIMARY KEY, name TEXT NOT NULL, project_id INTEGER NOT NULL, priority_id INTEGER NOT NULL, estimate_minutes INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', is_deleted INTEGER NOT NULL DEFAULT 0, routine_id INTEGER, routine_scheduled_date TEXT, fixed_start_time TEXT); INSERT INTO tasks(id, name, project_id, priority_id, estimate_minutes, fixed_start_time) VALUES(101, 'Legacy task', 1, 1, 30, '09:30'); CREATE TABLE task_sets(id INTEGER PRIMARY KEY, name TEXT NOT NULL, is_deleted INTEGER NOT NULL DEFAULT 0); INSERT INTO task_sets(id, name) VALUES(5, 'Legacy set'); CREATE TABLE task_set_items(id INTEGER PRIMARY KEY, task_set_id INTEGER NOT NULL, name TEXT NOT NULL, project_id INTEGER NOT NULL, priority_id INTEGER NOT NULL, estimate_minutes INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL, is_deleted INTEGER NOT NULL DEFAULT 0, fixed_start_time TEXT); INSERT INTO task_set_items(id, task_set_id, name, project_id, priority_id, estimate_minutes, sort_order, fixed_start_time) VALUES(301, 5, 'Legacy set item', 1, 1, 30, 0, '10:00'); CREATE TABLE routine_templates(id INTEGER PRIMARY KEY, name TEXT NOT NULL, project_id INTEGER NOT NULL, priority_id INTEGER NOT NULL, estimate_minutes INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', date_rule_json TEXT NOT NULL, workplace_id INTEGER, nonworking_policy TEXT NOT NULL, is_deleted INTEGER NOT NULL DEFAULT 0, fixed_start_time TEXT); INSERT INTO routine_templates(id, name, project_id, priority_id, estimate_minutes, date_rule_json, nonworking_policy, fixed_start_time) VALUES(401, 'Legacy routine', 1, 1, 30, '{}', 'ignore', '11:00'); PRAGMA user_version = 7;");
    sqlite3_close(database);
    database = nullptr;
    {
        AppStore store(version7DatabasePath);
        Expect(store.LoadState() == Json{{"v7", true}}, "スキーマv7からの移行でアプリ状態が変更されました。");
    }
    if (sqlite3_open16(version7DatabasePath.c_str(), &database) != SQLITE_OK) throw std::runtime_error("スキーマv7移行後のDBを開けません。");
    Expect(QueryInteger(database, "PRAGMA user_version;") == 20, "スキーマv7がバージョン20へ移行されていません。");
    Expect(QueryText(database, "SELECT name FROM tasks WHERE id = 101;") == "Legacy task", "スキーマv7移行で既存タスクが失われました。");
    Expect(QueryText(database, "SELECT fixed_start_time FROM tasks WHERE id = 101;") == "09:30", "スキーマv7のタスク固定開始時刻が保持されていません。");
    Expect(QueryText(database, "SELECT fixed_start_time FROM routine_templates WHERE id = 401;") == "11:00", "スキーマv7のルーチン固定開始時刻が保持されていません。");
    Expect(QueryText(database, "SELECT fixed_start_time FROM task_set_items WHERE id = 301;") == "10:00", "スキーマv7のセット項目固定開始時刻が保持されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('tasks') WHERE name = 'task_set_item_id';") == 1, "スキーマv7のタスクに作成元セット項目IDが追加されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('tasks') WHERE name = 'trigger_action_json';") == 1, "スキーマv7のタスクにトリガーアクション列が追加されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('routine_templates') WHERE name = 'trigger_action_json';") == 1, "スキーマv7のルーチンにトリガーアクション列が追加されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('task_set_items') WHERE name = 'trigger_action_json';") == 1, "スキーマv7のセット項目にトリガーアクション列が追加されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('tasks') WHERE name = 'no_screen_lock_interrupt';") == 1, "スキーマv7のタスクにスクリーンロック中断設定列が追加されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('routine_templates') WHERE name = 'no_screen_lock_interrupt';") == 1, "スキーマv7のルーチンにスクリーンロック中断設定列が追加されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('task_set_items') WHERE name = 'no_screen_lock_interrupt';") == 1, "スキーマv7のセット項目にスクリーンロック中断設定列が追加されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('projects') WHERE name = 'sort_order';") == 1, "スキーマv7のプロジェクトに表示順の列が追加されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('tasks') WHERE name = 'url';") == 1, "スキーマv7のタスクにURL列が追加されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('tasks') WHERE name = 'task_number';") == 1, "スキーマv7のタスクにタスクID列が追加されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('routine_templates') WHERE name = 'url';") == 1, "スキーマv7のルーチンにURL列が追加されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM pragma_table_info('task_set_items') WHERE name = 'url';") == 1, "スキーマv7のセット項目にURL列が追加されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'backlog_buckets';") == 1, "スキーマv7移行後にバックログバケットテーブルが作成されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'backlog_bucket_items';") == 1, "スキーマv7移行後にバックログ内タスクテーブルが作成されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'task_backlog_moves';") == 1, "スキーマv7移行後にバックログ移動履歴テーブルが作成されていません。");
    Expect(QueryInteger(database, "SELECT no_screen_lock_interrupt FROM tasks WHERE id = 101;") == 0, "スキーマv7のタスクのスクリーンロック中断設定が既定値0になっていません。");
    Expect(QueryInteger(database, "SELECT no_screen_lock_interrupt FROM routine_templates WHERE id = 401;") == 0, "スキーマv7のルーチンのスクリーンロック中断設定が既定値0になっていません。");
    Expect(QueryInteger(database, "SELECT no_screen_lock_interrupt FROM task_set_items WHERE id = 301;") == 0, "スキーマv7のセット項目のスクリーンロック中断設定が既定値0になっていません。");
    Expect(QueryInteger(database, "SELECT task_set_item_id IS NULL FROM tasks WHERE id = 101;") == 1, "スキーマv7のタスクに作成元セット項目IDが設定されました。");
    Expect(QueryInteger(database, "SELECT trigger_action_json IS NULL FROM tasks WHERE id = 101;") == 1, "スキーマv7のタスクにトリガーアクションが設定されました。");
    Expect(QueryInteger(database, "SELECT url IS NULL FROM tasks WHERE id = 101;") == 1, "スキーマv7のタスクにURLが設定されました。");
    sqlite3_close(database);
    database = nullptr;

    if (sqlite3_open16(version12DatabasePath.c_str(), &database) != SQLITE_OK) throw std::runtime_error("スキーマv12テスト用DBを作成できません。");
    ExecuteSql(database, "CREATE TABLE app_state(id INTEGER PRIMARY KEY CHECK (id = 1), snapshot_json TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); INSERT INTO app_state(id, snapshot_json) VALUES(1, '{\"theme\":\"dark\",\"defaultPlannedEndTime\":\"16:00\",\"defaultTaskEstimateMinutes\":25,\"defaultWorkplace\":\"Snapshot Office\",\"defaultPriorityId\":2,\"retained\":true}'); CREATE TABLE workplaces(id INTEGER PRIMARY KEY, name TEXT NOT NULL, is_deleted INTEGER NOT NULL DEFAULT 0); INSERT INTO workplaces(id, name, is_deleted) VALUES(5, 'Migrated Office', 0); CREATE TABLE app_preferences(id INTEGER PRIMARY KEY CHECK (id = 1), default_planned_end_time TEXT NOT NULL DEFAULT '17:30', default_task_estimate_minutes INTEGER NOT NULL DEFAULT 30, default_workplace_id INTEGER, default_priority_id INTEGER); INSERT INTO app_preferences(id, default_planned_end_time, default_task_estimate_minutes, default_workplace_id, default_priority_id) VALUES(1, '18:30', 50, 5, 3); PRAGMA user_version = 12;");
    sqlite3_close(database);
    database = nullptr;
    {
        AppStore store(version12DatabasePath);
        const auto loadedSettings = store.LoadSettings();
        Expect(loadedSettings.at("defaultPlannedEndTime") == "18:30", "スキーマv12の既定終業時刻が設定ストアへ移行されていません。");
        Expect(loadedSettings.at("defaultTaskEstimateMinutes") == 50, "スキーマv12の見積時間が設定ストアへ移行されていません。");
        Expect(loadedSettings.at("defaultWorkplace") == "Migrated Office", "スキーマv12の既定作業場所が設定ストアへ移行されていません。");
        Expect(loadedSettings.at("defaultPriorityId") == 3, "スキーマv12の既定優先度が設定ストアへ移行されていません。");
        Expect(loadedSettings.at("theme") == "dark", "スキーマv12のテーマが設定ストアへ移行されていません。");
        const auto loadedState = store.LoadState();
        Expect(loadedState.has_value() && (*loadedState)["retained"] == true, "設定移行で既存スナップショットが失われました。");
    }
    if (sqlite3_open16(version12DatabasePath.c_str(), &database) != SQLITE_OK) throw std::runtime_error("スキーマv12移行後のDBを開けません。");
    Expect(QueryInteger(database, "PRAGMA user_version;") == 20, "スキーマv12がバージョン20へ移行されていません。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'app_preferences';") == 0, "設定移行後に旧設定テーブルが残っています。");
    Expect(QueryInteger(database, "SELECT COUNT(*) FROM app_settings;") == 5, "設定移行後の設定キー数が一致しません。");
    sqlite3_close(database);
    database = nullptr;

    if (sqlite3_open16(newerDatabasePath.c_str(), &database) != SQLITE_OK) throw std::runtime_error("将来スキーマテスト用DBを作成できません。");
    ExecuteSql(database, "CREATE TABLE preserved_data(value TEXT NOT NULL); INSERT INTO preserved_data VALUES('preserved'); PRAGMA user_version = 21;");
    sqlite3_close(database);
    database = nullptr;
    bool newerVersionRejected = false;
    try {
        AppStore store(newerDatabasePath);
    } catch (const std::runtime_error&) {
        newerVersionRejected = true;
    }
    Expect(newerVersionRejected, "未対応の将来スキーマを拒否していません。");
    if (sqlite3_open16(newerDatabasePath.c_str(), &database) != SQLITE_OK) throw std::runtime_error("将来スキーマのDBを再確認できません。");
    Expect(QueryInteger(database, "PRAGMA user_version;") == 21, "未対応の将来スキーマのバージョンが書き換わりました。");
    Expect(QueryText(database, "SELECT value FROM preserved_data;") == "preserved", "未対応の将来スキーマのデータが変更されました。");
    sqlite3_close(database);

    std::filesystem::remove(initialDatabasePath, ignored);
    std::filesystem::remove(existingDatabasePath, ignored);
    std::filesystem::remove(legacyExecutionDatabasePath, ignored);
    std::filesystem::remove(version7DatabasePath, ignored);
    std::filesystem::remove(version12DatabasePath, ignored);
    std::filesystem::remove(newerDatabasePath, ignored);
}

void RunDatabaseErrorTest() {
    const auto uniqueSuffix = std::chrono::steady_clock::now().time_since_epoch().count();
    const auto missingDirectory = std::filesystem::temp_directory_path() / (L"mytasks-missing-directory-" + std::to_wstring(uniqueSuffix));
    const auto databasePath = missingDirectory / L"data.sqlite3";
    bool openFailed = false;
    try {
        AppStore store(databasePath);
    } catch (const std::runtime_error&) {
        openFailed = true;
    }
    Expect(openFailed, "存在しない親ディレクトリのDBを開けないエラーが通知されません。");
    std::error_code ignored;
    std::filesystem::remove_all(missingDirectory, ignored);
}

void RunCorruptStateApiTest() {
    const auto uniqueSuffix = std::chrono::steady_clock::now().time_since_epoch().count();
    const auto databasePath = std::filesystem::temp_directory_path() / (L"mytasks-corrupt-state-test-" + std::to_wstring(uniqueSuffix) + L".sqlite3");
    std::error_code ignored;
    std::filesystem::remove(databasePath, ignored);

    {
        AppStore store(databasePath);
        store.SaveState(CreateState());
        sqlite3* database = nullptr;
        if (sqlite3_open16(databasePath.c_str(), &database) != SQLITE_OK) throw std::runtime_error("破損状態テスト用DBを開けません。");
        ExecuteSql(database, "UPDATE app_state SET snapshot_json = '{' WHERE id = 1;");
        sqlite3_close(database);

        HttpServer server(store, databasePath);
        Expect(server.Start(), "破損状態テスト用HTTPサーバーを起動できません。");
        const auto origin = NarrowAscii(server.Origin());
        const auto port = PortFromOrigin(origin);
        const auto session = SessionFromStartUrl(NarrowAscii(server.StartUrl()));
        const auto response = SendRequest(port, origin, "GET", "/api/state", session);
        Expect(response.status == 500, "不正な状態JSONを読み込んだAPIがエラーを返しません。");
        server.Stop();
    }

    std::filesystem::remove(databasePath, ignored);
}

void RunHttpApiTest() {
    const auto uniqueSuffix = std::chrono::steady_clock::now().time_since_epoch().count();
    const auto databasePath = std::filesystem::temp_directory_path() / (L"mytasks-http-api-test-" + std::to_wstring(uniqueSuffix) + L".sqlite3");
    std::error_code ignored;
    std::filesystem::remove(databasePath, ignored);
    const Json expected = CreateState();
    Json expectedAfterShutdown = expected;
    std::string firstSession;

    {
        AppStore store(databasePath);
        const auto applicationSessionId = store.StartApplicationSession();
        HttpServer server(store, databasePath);
        Expect(server.Start(), "HTTPサーバーを起動できません。");
        const auto origin = NarrowAscii(server.Origin());
        const auto startUrl = NarrowAscii(server.StartUrl());
        const auto port = PortFromOrigin(origin);
        firstSession = SessionFromStartUrl(startUrl);

        const auto initialResponse = SendRequest(port, origin, "GET", "/api/state", firstSession);
        Expect(initialResponse.status == 200, "初回の状態取得APIが200を返しません。");
        const Json initialPayload = Json::parse(initialResponse.body);
        Expect(initialPayload.at("state").is_null(), "初回の状態取得APIが空状態を返しません。");
        Expect(initialPayload.at("settings").is_object() && initialPayload.at("settings").empty(), "初回の状態取得APIが空の設定を返しません。");
        Expect(initialPayload.at("applicationSessions").is_array(), "初回の状態取得APIがアプリ起動記録を返しません。");
        Expect(initialPayload.at("applicationSessions").size() == 1, "状態取得APIがアプリ起動記録を返しません。");
        Expect(initialPayload.at("applicationSessions").at(0).at("endedAt").is_null(), "起動中のアプリ終了時刻が空ではありません。");

        const auto saveResponse = SendRequest(port, origin, "PUT", "/api/state", firstSession, expected.dump());
        Expect(saveResponse.status == 204, "状態保存APIが204を返しません。");

        const auto searchResponse = SendRequest(port, origin, "POST", "/api/tasks/note-search", firstSession, Json{{"keyword", "first"}}.dump());
        Expect(searchResponse.status == 200, "メモ検索APIが200を返しません。");
        const auto searchPayload = Json::parse(searchResponse.body);
        Expect(searchPayload.at("taskIds").size() == 1 && searchPayload.at("taskIds").at(0) == 101, "メモ検索APIが対象タスクを返しません。");
        const auto templateSearchResponse = SendRequest(port, origin, "POST", "/api/tasks/note-search", firstSession, Json{{"keyword", "template"}}.dump());
        Expect(Json::parse(templateSearchResponse.body).at("taskIds").empty(), "メモ検索APIがテンプレートのメモを返しました。");
        const auto searchWithoutSession = SendRequest(port, origin, "POST", "/api/tasks/note-search", "", Json{{"keyword", "first"}}.dump());
        Expect(searchWithoutSession.status == 403, "セッションなしのメモ検索APIが拒否されません。");
        const auto emptyKeywordResponse = SendRequest(port, origin, "POST", "/api/tasks/note-search", firstSession, Json{{"keyword", "   "}}.dump());
        Expect(emptyKeywordResponse.status == 400, "空キーワードのメモ検索APIが400を返しません。");
        const auto invalidKeywordResponse = SendRequest(port, origin, "POST", "/api/tasks/note-search", firstSession, Json{{"keyword", 1}}.dump());
        Expect(invalidKeywordResponse.status == 400, "不正なキーワードのメモ検索APIが400を返しません。");

        const auto loadedResponse = SendRequest(port, origin, "GET", "/api/state", firstSession);
        Expect(loadedResponse.status == 200, "保存後の状態取得APIが200を返しません。");
        const Json loadedPayload = Json::parse(loadedResponse.body);
        Expect(loadedPayload.at("state") == expected, "状態API経由の保存後に状態が一致しません。");
        Expect(loadedPayload.at("settings") == expected.at("settings"), "状態API経由の保存後に設定が一致しません。");
        Expect(loadedPayload.at("applicationSessions").size() == 1, "状態保存後にアプリ起動記録が失われました。");
        Expect(loadedResponse.headers.find("Content-Security-Policy:") != std::string::npos, "CSPヘッダーが返されていません。");
        Expect(loadedResponse.headers.find("X-Frame-Options: DENY") != std::string::npos, "X-Frame-Optionsヘッダーが返されていません。");

        const auto triggerWithoutSession = SendRequest(port, origin, "POST", "/api/tasks/101/trigger", "");
        Expect(triggerWithoutSession.status == 403, "セッションなしのトリガーAPIが拒否されません。");

        const auto triggerUnknownTask = SendRequest(port, origin, "POST", "/api/tasks/999/trigger", firstSession);
        Expect(triggerUnknownTask.status == 404, "存在しないタスクのトリガーAPIが404を返しません。");

        const auto triggerInvalidId = SendRequest(port, origin, "POST", "/api/tasks/abc/trigger", firstSession);
        Expect(triggerInvalidId.status == 400, "不正なタスクIDのトリガーAPIが400を返しません。");

        const auto triggerNoAction = SendRequest(port, origin, "POST", "/api/tasks/102/trigger", firstSession);
        Expect(triggerNoAction.status == 204, "トリガー未設定タスクのAPIが204を返しません。");

        const auto triggerInvalidCommand = SendRequest(port, origin, "POST", "/api/tasks/103/trigger", firstSession);
        Expect(triggerInvalidCommand.status == 400, "相対パスのコマンドが拒否されません。");

        const auto triggerInvalidUrl = SendRequest(port, origin, "POST", "/api/tasks/104/trigger", firstSession);
        Expect(triggerInvalidUrl.status == 400, "http/https以外のURLが拒否されません。");

        const auto openUrlWithoutSession = SendRequest(port, origin, "POST", "/api/tasks/101/open-url", "");
        Expect(openUrlWithoutSession.status == 403, "セッションなしのURL起動APIが拒否されません。");

        const auto openUrlUnknownTask = SendRequest(port, origin, "POST", "/api/tasks/999/open-url", firstSession);
        Expect(openUrlUnknownTask.status == 404, "存在しないタスクのURL起動APIが404を返しません。");

        const auto openUrlInvalidId = SendRequest(port, origin, "POST", "/api/tasks/abc/open-url", firstSession);
        Expect(openUrlInvalidId.status == 400, "不正なタスクIDのURL起動APIが400を返しません。");

        const auto openUrlNoUrl = SendRequest(port, origin, "POST", "/api/tasks/102/open-url", firstSession);
        Expect(openUrlNoUrl.status == 204, "URL未設定タスクのURL起動APIが204を返しません。");

        const auto openUrlInvalidUrl = SendRequest(port, origin, "POST", "/api/tasks/104/open-url", firstSession);
        Expect(openUrlInvalidUrl.status == 400, "http/https以外のタスクURLが拒否されません。");

        const auto unauthorizedResponse = SendRequest(port, origin, "GET", "/api/state", "");
        Expect(unauthorizedResponse.status == 403, "セッションなしの状態取得APIが拒否されません。");

        Json invalid = expected;
        invalid["taskEntities"]["101"]["projectId"] = 999;
        const auto failedSaveResponse = SendRequest(port, origin, "PUT", "/api/state", firstSession, invalid.dump());
        Expect(failedSaveResponse.status == 500, "DB保存エラーがHTTP 500として返されません。");
        const auto stateAfterFailedSave = SendRequest(port, origin, "GET", "/api/state", firstSession);
        Expect(Json::parse(stateAfterFailedSave.body).at("state") == expected, "DB保存エラーで既存状態が変更されました。");

        expectedAfterShutdown["taskEntities"]["101"]["note"] = "saved before shutdown";
        const auto finalSaveResponse = SendRequest(port, origin, "PUT", "/api/state", firstSession, expectedAfterShutdown.dump());
        Expect(finalSaveResponse.status == 204, "終了直前の状態保存が完了しません。");
        store.EndApplicationSession(applicationSessionId);
        const auto endedSessionResponse = SendRequest(port, origin, "GET", "/api/state", firstSession);
        Expect(Json::parse(endedSessionResponse.body).at("applicationSessions").at(0).at("endedAt").is_string(), "アプリ終了時刻が状態APIから取得できません。");
        server.Stop();
    }

    {
        AppStore store(databasePath);
        HttpServer server(store, databasePath);
        Expect(server.Start(), "再起動相当のHTTPサーバーを起動できません。");
        const auto origin = NarrowAscii(server.Origin());
        const auto port = PortFromOrigin(origin);
        const auto newSession = SessionFromStartUrl(NarrowAscii(server.StartUrl()));
        Expect(newSession != firstSession, "HTTPサーバー再起動後にセッションが更新されていません。");

        const auto loadedResponse = SendRequest(port, origin, "GET", "/api/state", newSession);
        Expect(loadedResponse.status == 200, "再起動後の状態取得APIが200を返しません。");
        Expect(Json::parse(loadedResponse.body).at("state") == expectedAfterShutdown, "終了直前に保存した状態を再起動後に読み戻せません。");
        Expect(Json::parse(loadedResponse.body).at("settings") == expectedAfterShutdown.at("settings"), "終了直前に保存した設定を再起動後に読み戻せません。");

        const auto staleSessionResponse = SendRequest(port, origin, "GET", "/api/state", firstSession);
        Expect(staleSessionResponse.status == 403, "古いセッションが再起動後も有効になっています。");
        server.Stop();
    }

    std::filesystem::remove(databasePath, ignored);
}

bool ContainsTaskId(const std::vector<std::int64_t>& taskIds, std::int64_t taskId) {
    return std::find(taskIds.begin(), taskIds.end(), taskId) != taskIds.end();
}

void RunTrashMetadataPersistenceTest() {
    const auto uniqueSuffix = std::chrono::steady_clock::now().time_since_epoch().count();
    const auto databasePath = std::filesystem::temp_directory_path() / (L"mytasks-trash-metadata-test-" + std::to_wstring(uniqueSuffix) + L".sqlite3");
    std::error_code ignored;
    std::filesystem::remove(databasePath, ignored);

    Json state = CreateState();
    state["taskEntities"]["102"]["isDeleted"] = true;
    state["taskEntities"]["102"]["deletedAt"] = "2026-12-01T10:00:00.000Z";
    state["taskEntities"]["102"]["deletedFrom"] = "backlog";
    state["taskEntities"]["102"]["deletedBacklogBucketId"] = 2;

    {
        AppStore store(databasePath);
        store.SaveState(state);
        sqlite3* database = nullptr;
        if (sqlite3_open16(databasePath.c_str(), &database) != SQLITE_OK) throw std::runtime_error("ごみ箱メタデータテスト用DBを開けません。");
        Expect(QueryInteger(database, "SELECT is_deleted FROM tasks WHERE id = 102;") == 1, "ごみ箱の削除済みタスクが正規化テーブルへ反映されていません。");
        sqlite3_close(database);
    }

    {
        AppStore store(databasePath);
        const auto loaded = store.LoadState();
        Expect(loaded.has_value(), "ごみ箱メタデータを含む状態が再オープン後に見つかりません。");
        Expect(*loaded == state, "ごみ箱メタデータを含む状態が保存内容と一致しません。");
        const auto& deletedTask = (*loaded)["taskEntities"]["102"];
        Expect(deletedTask.at("deletedAt") == "2026-12-01T10:00:00.000Z", "削除日時が読み戻されていません。");
        Expect(deletedTask.at("deletedFrom") == "backlog", "削除元の種別が読み戻されていません。");
        Expect(deletedTask.at("deletedBacklogBucketId") == 2, "削除前のバケットIDが読み戻されていません。");
    }

    std::filesystem::remove(databasePath, ignored);
}

void RunNoteSearchTest() {
    const auto uniqueSuffix = std::chrono::steady_clock::now().time_since_epoch().count();
    const auto databasePath = std::filesystem::temp_directory_path() / (L"mytasks-note-search-test-" + std::to_wstring(uniqueSuffix) + L".sqlite3");
    std::error_code ignored;
    std::filesystem::remove(databasePath, ignored);

    Json state = CreateState();
    state["taskEntities"]["101"]["note"] = "会議の議事録をまとめる。設計メモ HogeHogeKit2";
    state["taskEntities"]["102"]["note"] = "SQLiteの設計と全文検索 note_value_123 設計ABC123テスト";
    state["taskEntities"]["103"]["name"] = "削除済み専用タスク名";
    state["taskEntities"]["103"]["note"] = "削除済みの設計メモ";
    state["taskEntities"]["103"]["isDeleted"] = true;
    state["taskEntities"]["104"]["name"] = "PartialName_Kit";
    state["taskEntities"]["104"]["note"] = "名前とメモの横断検索メモ";
    state["taskEntities"]["104"]["comments"] = Json::array({
        Json{{"id", 1}, {"text", "コメント検索の対象語"}, {"createdAt", "2026-12-06T08:00:00.000Z"}},
    });
    state["routines"][0]["note"] = "テンプレートのルーチンメモ";
    state["taskSets"][0]["tasks"][0]["note"] = "テンプレートのセットメモ";

    {
        AppStore store(databasePath);
        store.SaveState(state);

        const auto meeting = store.SearchTaskNoteIds("会議");
        Expect(meeting.size() == 1 && ContainsTaskId(meeting, 101), "日本語2文字のメモ検索ができません。");
        Expect(ContainsTaskId(store.SearchTaskNoteIds("議"), 101), "日本語1文字のメモ検索ができません。");
        Expect(ContainsTaskId(store.SearchTaskNoteIds("議事録 設計"), 101), "複数キーワードのAND検索ができません。");

        const auto design = store.SearchTaskNoteIds("設計");
        Expect(ContainsTaskId(design, 101) && ContainsTaskId(design, 102), "日本語メモの検索結果が不足しています。");
        Expect(!ContainsTaskId(design, 103), "論理削除したタスクが検索結果に含まれています。");
        Expect(store.SearchTaskNoteIds("テンプレート").empty(), "ルーチン・タスクセットのテンプレートが検索対象になっています。");

        const auto sqlite = store.SearchTaskNoteIds("SQLITE");
        Expect(sqlite.size() == 1 && ContainsTaskId(sqlite, 102), "英字メモの大文字小文字を無視した検索ができません。");
        const auto asciiPrefix = store.SearchTaskNoteIds("HogeHogeKit");
        Expect(asciiPrefix.size() == 1 && ContainsTaskId(asciiPrefix, 101), "ASCII英数字の前方一致検索ができません。");
        Expect(ContainsTaskId(store.SearchTaskNoteIds("Kit2"), 101), "ASCII英数字の末尾一致検索ができません。");
        Expect(ContainsTaskId(store.SearchTaskNoteIds("eHoge"), 101), "ASCII英数字の途中一致検索ができません。");
        Expect(ContainsTaskId(store.SearchTaskNoteIds("hOgEhOgEkIt"), 101), "ASCII英数字の大文字小文字を無視した部分一致検索ができません。");
        Expect(ContainsTaskId(store.SearchTaskNoteIds("K"), 101), "ASCII1文字の部分一致検索ができません。");
        Expect(ContainsTaskId(store.SearchTaskNoteIds("value_123"), 102), "数字とアンダースコアを含む部分一致検索ができません。");
        Expect(ContainsTaskId(store.SearchTaskNoteIds("note_val"), 102), "アンダースコアを含む語の部分一致検索ができません。");
        Expect(ContainsTaskId(store.SearchTaskNoteIds("設計AB"), 102), "日本語とASCIIが混在する語の部分一致検索ができません。");
        Expect(ContainsTaskId(store.SearchTaskNoteIds("C123テ"), 102), "ASCIIと日本語が混在する語の部分一致検索ができません。");
        Expect(store.SearchTaskNoteIds("存在しない語").empty(), "一致しないキーワードで検索結果が返されました。");

        const auto nameOnly = store.SearchTaskNoteIds("PartialName_Kit");
        Expect(nameOnly.size() == 1 && ContainsTaskId(nameOnly, 104), "タスク名の部分一致検索ができません。");
        Expect(ContainsTaskId(store.SearchTaskNoteIds("partialname_kit"), 104), "タスク名の大文字小文字を無視した検索ができません。");
        Expect(ContainsTaskId(store.SearchTaskNoteIds("Name_Kit"), 104), "タスク名の途中一致検索ができません。");
        Expect(ContainsTaskId(store.SearchTaskNoteIds("対象語"), 104), "コメントの部分一致検索ができません。");
        Expect(ContainsTaskId(store.SearchTaskNoteIds("PartialName_Kit 対象語"), 104), "タスク名とコメントをまたぐAND検索ができません。");
        Expect(ContainsTaskId(store.SearchTaskNoteIds("PartialName_Kit 横断検索メモ"), 104), "タスク名とメモをまたぐAND検索ができません。");
        Expect(!ContainsTaskId(store.SearchTaskNoteIds("専用タスク"), 103), "論理削除したタスク名が検索結果に含まれています。");
        Expect(!ContainsTaskId(store.SearchTaskNoteIds("削除済み専用"), 103), "論理削除したタスクが検索結果に含まれています。");

        state["taskEntities"]["102"]["note"] = "検索対象を更新したメモ";
        state["taskEntities"]["104"]["name"] = "名称更新テスト";
        state["taskEntities"]["104"]["comments"] = Json::array({
            Json{{"id", 1}, {"text", "コメント更新後テキスト"}, {"createdAt", "2026-12-06T08:00:00.000Z"}},
        });
        store.SaveState(state);
        Expect(store.SearchTaskNoteIds("全文検索").empty(), "メモ更新後も古い索引が残っています。");
        Expect(ContainsTaskId(store.SearchTaskNoteIds("更新した"), 102), "メモ更新後の検索結果が反映されていません。");
        Expect(store.SearchTaskNoteIds("PartialName_Kit").empty(), "タスク名更新後も古い索引が残っています。");
        Expect(ContainsTaskId(store.SearchTaskNoteIds("名称更新"), 104), "タスク名更新後の検索結果が反映されていません。");
        Expect(store.SearchTaskNoteIds("対象語").empty(), "コメント更新後も古い索引が残っています。");
        Expect(ContainsTaskId(store.SearchTaskNoteIds("コメント更新後"), 104), "コメント更新後の検索結果が反映されていません。");

        state["taskEntities"]["104"]["comments"] = Json::array();
        store.SaveState(state);
        Expect(store.SearchTaskNoteIds("コメント更新後").empty(), "コメント削除後も古い索引が残っています。");
        Expect(ContainsTaskId(store.SearchTaskNoteIds("名称更新"), 104), "コメント削除後にタスク名の索引が失われています。");

        state["taskEntities"]["104"]["comments"] = Json::array({
            Json{{"id", 1}, {"text", "移行後も検索できるコメント"}, {"createdAt", "2026-12-06T08:00:00.000Z"}},
        });
        store.SaveState(state);
    }

    {
        sqlite3* database = nullptr;
        if (sqlite3_open16(databasePath.c_str(), &database) != SQLITE_OK) throw std::runtime_error("タスク検索のv19移行テスト用DBを開けません。");
        ExecuteSql(database,
            "DROP TRIGGER IF EXISTS task_search_fts_ai; DROP TRIGGER IF EXISTS task_search_fts_ad; DROP TRIGGER IF EXISTS task_search_fts_au; "
            "DROP TRIGGER IF EXISTS task_comments_search_fts_ai; DROP TRIGGER IF EXISTS task_comments_search_fts_ad; DROP TRIGGER IF EXISTS task_comments_search_fts_au; "
            "DROP TABLE IF EXISTS task_search_fts; "
            "CREATE VIRTUAL TABLE task_notes_fts USING fts5(note, content='tasks', content_rowid='id'); "
            "CREATE TRIGGER task_notes_fts_ai AFTER INSERT ON tasks BEGIN INSERT INTO task_notes_fts(rowid, note) VALUES (new.id, new.note); END; "
            "CREATE TRIGGER task_notes_fts_ad AFTER DELETE ON tasks BEGIN INSERT INTO task_notes_fts(task_notes_fts, rowid, note) VALUES ('delete', old.id, old.note); END; "
            "CREATE TRIGGER task_notes_fts_au AFTER UPDATE ON tasks BEGIN INSERT INTO task_notes_fts(task_notes_fts, rowid, note) VALUES ('delete', old.id, old.note); INSERT INTO task_notes_fts(rowid, note) VALUES (new.id, new.note); END; "
            "PRAGMA user_version = 19;");
        sqlite3_close(database);
    }

    {
        AppStore store(databasePath);
        Expect(ContainsTaskId(store.SearchTaskNoteIds("HogeHogeKit"), 101), "スキーマv20移行時に既存メモの索引が再構築されていません。");
        Expect(ContainsTaskId(store.SearchTaskNoteIds("更新した"), 102), "スキーマv20移行後の既存メモ検索ができません。");
        Expect(ContainsTaskId(store.SearchTaskNoteIds("名称更新"), 104), "スキーマv20移行時に既存タスク名の索引が再構築されていません。");
        Expect(ContainsTaskId(store.SearchTaskNoteIds("移行後も検索できる"), 104), "スキーマv20移行時に既存コメントの索引が再構築されていません。");
    }

    {
        sqlite3* database = nullptr;
        if (sqlite3_open16(databasePath.c_str(), &database) != SQLITE_OK) throw std::runtime_error("タスク検索の移行確認用DBを開けません。");
        Expect(QueryInteger(database, "PRAGMA user_version;") == 20, "タスク検索の移行後にバージョン20になっていません。");
        Expect(QueryInteger(database, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'task_notes_fts';") == 0, "移行後に旧メモ検索FTSテーブルが残っています。");
        ExecuteSql(database,
            "DROP TRIGGER IF EXISTS task_search_fts_ai; DROP TRIGGER IF EXISTS task_search_fts_ad; DROP TRIGGER IF EXISTS task_search_fts_au; "
            "DROP TRIGGER IF EXISTS task_comments_search_fts_ai; DROP TRIGGER IF EXISTS task_comments_search_fts_ad; DROP TRIGGER IF EXISTS task_comments_search_fts_au; "
            "DROP TABLE IF EXISTS task_search_fts; "
            "DROP INDEX IF EXISTS idx_tasks_task_number; ALTER TABLE projects DROP COLUMN sort_order; ALTER TABLE tasks DROP COLUMN task_number; ALTER TABLE tasks DROP COLUMN url; ALTER TABLE routine_templates DROP COLUMN url; ALTER TABLE task_set_items DROP COLUMN url; PRAGMA user_version = 13;");
        sqlite3_close(database);
    }

    {
        AppStore store(databasePath);
        Expect(ContainsTaskId(store.SearchTaskNoteIds("更新した"), 102), "スキーマv13移行時に既存メモの索引が再構築されていません。");
        Expect(ContainsTaskId(store.SearchTaskNoteIds("名称更新"), 104), "スキーマv13移行時に既存タスク名の索引が再構築されていません。");
        Expect(ContainsTaskId(store.SearchTaskNoteIds("移行後も検索できる"), 104), "スキーマv13移行時に既存コメントの索引が再構築されていません。");
    }

    std::filesystem::remove(databasePath, ignored);
}

void RunResetTaskExecutionHistoryTest() {
    const auto uniqueSuffix = std::chrono::steady_clock::now().time_since_epoch().count();
    const auto databasePath = std::filesystem::temp_directory_path() / (L"mytasks-reset-execution-test-" + std::to_wstring(uniqueSuffix) + L".sqlite3");
    std::error_code ignored;
    std::filesystem::remove(databasePath, ignored);

    Json initialState = CreateState();
    initialState["taskExecutions"] = Json::array({
        Json{{"id", 1}, {"taskId", 101}, {"projectId", 1}, {"workDate", "2026-12-06"}, {"startedAt", "2026-12-06T09:00:00.000Z"}, {"endedAt", "2026-12-06T09:30:00.000Z"}, {"status", "中断"}},
        Json{{"id", 2}, {"taskId", 101}, {"projectId", 1}, {"workDate", "2026-12-07"}, {"startedAt", "2026-12-07T09:00:00.000Z"}, {"endedAt", nullptr}, {"status", "作業中"}},
        Json{{"id", 3}, {"taskId", 102}, {"projectId", 1}, {"workDate", "2026-12-07"}, {"startedAt", "2026-12-07T10:00:00.000Z"}, {"endedAt", "2026-12-07T10:20:00.000Z"}, {"status", "完了"}},
    });

    {
        AppStore store(databasePath);
        store.SaveState(initialState);
    }

    {
        AppStore store(databasePath);
        const auto loaded = store.LoadState();
        Expect(loaded.has_value(), "リセット前の状態が読み込めません。");
        Json resetState = *loaded;
        resetState["taskExecutions"] = Json::array({
            Json{{"id", 3}, {"taskId", 102}, {"projectId", 1}, {"workDate", "2026-12-07"}, {"startedAt", "2026-12-07T10:00:00.000Z"}, {"endedAt", "2026-12-07T10:20:00.000Z"}, {"status", "完了"}},
        });
        store.SaveState(resetState);
    }

    {
        AppStore store(databasePath);
        const auto loaded = store.LoadState();
        Expect(loaded.has_value(), "リセット後の状態が読み込めません。");
        const auto& executions = (*loaded)["taskExecutions"];
        Expect(executions.size() == 1, "リセット後の実行履歴が保存されていません。");
        Expect(executions.at(0).at("taskId").get<int>() == 102, "リセット対象外の実行履歴が失われました。");

        sqlite3* database = nullptr;
        if (sqlite3_open16(databasePath.c_str(), &database) != SQLITE_OK) {
            const std::string message = database ? sqlite3_errmsg(database) : "リセット後のDBを開けませんでした。";
            if (database) sqlite3_close(database);
            throw std::runtime_error(message);
        }
        try {
            Expect(QueryInteger(database, "SELECT COUNT(*) FROM task_executions WHERE task_id = 101;") == 0, "リセット対象タスクの実行履歴が残っています。");
            Expect(QueryInteger(database, "SELECT COUNT(*) FROM task_executions WHERE task_id = 102;") == 1, "リセット対象外タスクの実行履歴がDBから削除されました。");
        } catch (...) {
            sqlite3_close(database);
            throw;
        }
        sqlite3_close(database);
    }

    std::filesystem::remove(databasePath, ignored);
}

void RunLegacyTaskNumberSnapshotTest() {
    const auto uniqueSuffix = std::chrono::steady_clock::now().time_since_epoch().count();
    const auto databasePath = std::filesystem::temp_directory_path() / (L"mytasks-legacy-task-number-test-" + std::to_wstring(uniqueSuffix) + L".sqlite3");
    std::error_code ignored;
    std::filesystem::remove(databasePath, ignored);

    Json state = CreateState();
    state.erase("taskNumberSequence");
    for (auto& item : state["taskEntities"].items()) {
        item.value().erase("taskNumber");
        item.value().erase("comments");
    }

    {
        AppStore store(databasePath);
        store.SaveState(state);
        sqlite3* database = nullptr;
        if (sqlite3_open16(databasePath.c_str(), &database) != SQLITE_OK) throw std::runtime_error("旧タスクIDスナップショットテスト用DBを開けませんでした。");
        Expect(QueryInteger(database, "SELECT COUNT(*) FROM tasks WHERE task_number IS NULL;") == 4, "タスクID未設定の旧スナップショットがNULLとして保存されていません。");
        Expect(QueryInteger(database, "SELECT COUNT(*) FROM task_comments;") == 0, "コメント未設定の旧スナップショットでコメントが保存されています。");
        sqlite3_close(database);
    }

    {
        AppStore store(databasePath);
        const auto loaded = store.LoadState();
        Expect(loaded.has_value() && *loaded == state, "旧スナップショットが再オープン後に一致しません。");
    }

    std::filesystem::remove(databasePath, ignored);
}

}

TEST(NoteSearch, BuildMatchQuery) {
    EXPECT_EQ(BuildNoteSearchMatchQuery("  会議　メモ "), "\"会議\" \"メモ\"");
    EXPECT_EQ(BuildNoteSearchMatchQuery("a\"b"), "\"a\"\"b\"");
    EXPECT_EQ(BuildNoteSearchMatchQuery("   "), "");
    EXPECT_EQ(BuildNoteSearchMatchQuery("、。！"), "");
}

TEST(AppStorePersistence, TaskNoteSearch) {
    RunNoteSearchTest();
}

TEST(AppStorePersistence, StateRoundTripAndNormalizedTables) {
    RunPersistenceTest();
}

TEST(AppStorePersistence, ResetTaskExecutionHistory) {
    RunResetTaskExecutionHistoryTest();
}

TEST(AppStorePersistence, TrashMetadataRoundTrip) {
    RunTrashMetadataPersistenceTest();
}

TEST(AppStorePersistence, LegacyTaskNumberSnapshotCompatibility) {
    RunLegacyTaskNumberSnapshotTest();
}

TEST(AppStorePersistence, SettingsKeyValuePreservesUnknownKeys) {
    RunSettingsKeyValueTest();
}

TEST(AppStorePersistence, ApplicationSessionRoundTrip) {
    RunApplicationSessionPersistenceTest();
}

TEST(AppStorePersistence, LargeNoteRoundTrip) {
    RunLargeNotePersistenceTest();
}

TEST(AppStorePersistence, SchemaVersionCompatibility) {
    RunSchemaVersionTest();
}

TEST(AppStorePersistence, DatabaseOpenError) {
    RunDatabaseErrorTest();
}

TEST(HttpServer, CorruptPersistedStateReturnsServerError) {
    WinsockSession winsock;
    RunCorruptStateApiTest();
}

TEST(HttpServer, StateApiAndSessionValidation) {
    WinsockSession winsock;
    RunHttpApiTest();
}

TEST(TriggerAction, QuoteWindowsCommandLineArgument) {
    using trigger_action::QuoteWindowsCommandLineArgument;
    EXPECT_EQ(QuoteWindowsCommandLineArgument(""), "\"\"");
    EXPECT_EQ(QuoteWindowsCommandLineArgument("plain"), "\"plain\"");
    EXPECT_EQ(QuoteWindowsCommandLineArgument("a b"), "\"a b\"");
    EXPECT_EQ(QuoteWindowsCommandLineArgument("quote\"d"), "\"quote\\\"d\"");
    EXPECT_EQ(QuoteWindowsCommandLineArgument("trailing\\"), "\"trailing\\\\\"");
    EXPECT_EQ(QuoteWindowsCommandLineArgument("日本語 引数"), "\"日本語 引数\"");
}

TEST(TriggerAction, BuildCommandLine) {
    using trigger_action::BuildCommandLine;
    EXPECT_EQ(BuildCommandLine("C:\\Tools\\app.exe", {}), "\"C:\\Tools\\app.exe\"");
    EXPECT_EQ(
        BuildCommandLine("C:\\Tools\\app.exe", {"--name", "a b", "q\"d"}),
        "\"C:\\Tools\\app.exe\" \"--name\" \"a b\" \"q\\\"d\"");
}

TEST(TriggerAction, ValidateUrlAndCommand) {
    using trigger_action::Validate;
    using trigger_action::ValidateUrl;
    const auto urlAction = Json{{"type", "url"}};
    EXPECT_TRUE(Validate(urlAction).has_value());
    EXPECT_FALSE(Validate(urlAction, std::optional<std::string>("https://example.com")).has_value());
    EXPECT_FALSE(Validate(urlAction, std::optional<std::string>("http://127.0.0.1:8080/path")).has_value());
    EXPECT_TRUE(Validate(urlAction, std::optional<std::string>("file:///C:/secret")).has_value());
    EXPECT_TRUE(Validate(urlAction, std::optional<std::string>("javascript:alert(1)")).has_value());
    EXPECT_TRUE(Validate(urlAction, std::optional<std::string>("")).has_value());
    EXPECT_FALSE(ValidateUrl("https://example.com").has_value());
    EXPECT_TRUE(ValidateUrl("file:///C:/secret").has_value());
    EXPECT_FALSE(Validate(Json{{"type", "url"}, {"url", "file:///C:/secret"}}, std::optional<std::string>("https://example.com")).has_value());
    EXPECT_TRUE(Validate(Json{{"type", "command"}, {"command", "relative.exe"}}).has_value());
    EXPECT_TRUE(Validate(Json{{"type", "command"}, {"command", "C:\\__mytasks_missing_trigger_action__.exe"}}).has_value());
    EXPECT_TRUE(Validate(Json{{"type", "command"}, {"command", CurrentExecutablePathUtf8()}, {"arguments", Json::array({1})}}).has_value());
    EXPECT_TRUE(Validate(Json{{"type", "command"}, {"command", CurrentExecutablePathUtf8()}, {"arguments", Json::array({"a\nb"})}}).has_value());
    EXPECT_FALSE(Validate(Json{{"type", "command"}, {"command", CurrentExecutablePathUtf8()}, {"arguments", Json::array({"a b", "q\"d"})}}).has_value());
    EXPECT_TRUE(Validate(Json{{"type", "unknown"}}).has_value());
    EXPECT_TRUE(Validate(Json::array()).has_value());
}

TEST(ExternalEditor, Base64Encode) {
    using external_editor::Base64Encode;
    EXPECT_EQ(Base64Encode(""), "");
    EXPECT_EQ(Base64Encode("a"), "YQ==");
    EXPECT_EQ(Base64Encode("ab"), "YWI=");
    EXPECT_EQ(Base64Encode("abc"), "YWJj");
}

TEST(ExternalEditor, ResolveTargetArguments) {
    using external_editor::ResolveTargetArguments;
    EXPECT_EQ(
        ResolveTargetArguments({"--file=$target", "$target", "plain"}, "C:\\Temp\\note.txt"),
        std::vector<std::string>({"--file=C:\\Temp\\note.txt", "C:\\Temp\\note.txt", "plain"}));
}

TEST(ExternalEditor, ValidateSettings) {
    using external_editor::Settings;
    using external_editor::Validate;
    EXPECT_TRUE(Validate(Settings{}).has_value());
    EXPECT_TRUE(Validate(Settings{"relative.exe", {"$target"}}).has_value());
    EXPECT_TRUE(Validate(Settings{"C:\\__mytasks_missing_editor__.exe", {"$target"}}).has_value());
    EXPECT_TRUE(Validate(Settings{CurrentExecutablePathUtf8(), {}}).has_value());
    EXPECT_TRUE(Validate(Settings{CurrentExecutablePathUtf8(), {"--wait"}}).has_value());
    EXPECT_TRUE(Validate(Settings{CurrentExecutablePathUtf8(), {"a\nb", "$target"}}).has_value());
    EXPECT_FALSE(Validate(Settings{CurrentExecutablePathUtf8(), {"--wait", "$target"}}).has_value());
}

TEST(ExternalEditor, BuildResultMessage) {
    external_editor::Result success;
    success.success = true;
    success.contentBase64 = "YWJj";
    const auto successMessage = Json::parse(external_editor::BuildResultMessage("req-1", success));
    EXPECT_EQ(successMessage.at("type"), "external-editor-result");
    EXPECT_EQ(successMessage.at("requestId"), "req-1");
    EXPECT_EQ(successMessage.at("ok"), true);
    EXPECT_EQ(successMessage.at("contentBase64"), "YWJj");

    external_editor::Result failure;
    failure.error = "failed";
    const auto failureMessage = Json::parse(external_editor::BuildResultMessage("req-2", failure));
    EXPECT_EQ(failureMessage.at("requestId"), "req-2");
    EXPECT_EQ(failureMessage.at("ok"), false);
    EXPECT_EQ(failureMessage.at("error"), "failed");
}

TEST(ExternalEditor, EditWritesBackViaPowerShell) {
    external_editor::Settings settings;
    settings.command = WidePathToUtf8(PowerShellPath());
    settings.arguments = {"-NoProfile", "-NonInteractive", "-Command", "Set-Content -LiteralPath '$target' -Value updated -NoNewline"};
    const auto result = external_editor::Edit(settings, "initial");
    EXPECT_TRUE(result.success) << result.error;
    EXPECT_EQ(result.contentBase64, "dXBkYXRlZA==");
}

TEST(ExternalEditor, EditRejectsOversizedNote) {
    external_editor::Settings settings;
    settings.command = WidePathToUtf8(PowerShellPath());
    settings.arguments = {"$target"};
    const auto result = external_editor::Edit(settings, std::string(external_editor::kMaximumNoteBytes + 1, 'a'));
    EXPECT_FALSE(result.success);
    EXPECT_FALSE(result.error.empty());
}

TEST(ImeFocus, DisableRequestMessage) {
    EXPECT_TRUE(MyTasks::ImeFocus::IsDisableRequestMessage("ime-disable"));
    EXPECT_FALSE(MyTasks::ImeFocus::IsDisableRequestMessage("warning-state"));
    EXPECT_FALSE(MyTasks::ImeFocus::IsDisableRequestMessage(""));
}

TEST(ImeFocus, SelectTargetWindow) {
    const HWND focusedWindow = reinterpret_cast<HWND>(0x1);
    const HWND mainWindow = reinterpret_cast<HWND>(0x2);
    EXPECT_EQ(MyTasks::ImeFocus::SelectImeTargetWindow(focusedWindow, mainWindow), focusedWindow);
    EXPECT_EQ(MyTasks::ImeFocus::SelectImeTargetWindow(nullptr, mainWindow), mainWindow);
}

TEST(CommandLine, ParseSupportedOptions) {
    const auto defaults = MyTasks::ParseCommandLine({L"mytasks.exe"}, true);
    EXPECT_FALSE(defaults.databasePathOverride.has_value());
    EXPECT_FALSE(defaults.addComment);

    const auto addComment = MyTasks::ParseCommandLine({L"mytasks.exe", L"--add-comment"}, false);
    EXPECT_FALSE(addComment.databasePathOverride.has_value());
    EXPECT_TRUE(addComment.addComment);

    const auto databasePath = MyTasks::ParseCommandLine({L"mytasks.exe", L"--database-path", L"C:\\Temp\\mytasks\\data.sqlite3"}, true);
    ASSERT_TRUE(databasePath.databasePathOverride.has_value());
    EXPECT_EQ(*databasePath.databasePathOverride, std::filesystem::path(L"C:\\Temp\\mytasks\\data.sqlite3").lexically_normal());
    EXPECT_FALSE(databasePath.addComment);
}

TEST(CommandLine, RejectInvalidOptions) {
    EXPECT_THROW(MyTasks::ParseCommandLine({L"mytasks.exe", L"--unknown"}, true), std::runtime_error);
    EXPECT_THROW(MyTasks::ParseCommandLine({L"mytasks.exe", L"--add-comment", L"--add-comment"}, true), std::runtime_error);
    EXPECT_THROW(MyTasks::ParseCommandLine({L"mytasks.exe", L"--database-path", L"C:\\Temp\\a.sqlite3", L"--database-path", L"C:\\Temp\\b.sqlite3"}, true), std::runtime_error);
    EXPECT_THROW(MyTasks::ParseCommandLine({L"mytasks.exe", L"--database-path"}, true), std::runtime_error);
    EXPECT_THROW(MyTasks::ParseCommandLine({L"mytasks.exe", L"--database-path", L"relative.sqlite3"}, true), std::runtime_error);
    EXPECT_THROW(MyTasks::ParseCommandLine({L"mytasks.exe", L"--database-path", L"C:\\Temp\\mytasks\\data.sqlite3"}, false), std::runtime_error);
    EXPECT_THROW(MyTasks::ParseCommandLine({L"mytasks.exe", L"--add-comment", L"--database-path", L"C:\\Temp\\mytasks\\data.sqlite3"}, true), std::runtime_error);
}
