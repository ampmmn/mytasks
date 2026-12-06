#include "app_store.h"

#include <chrono>
#include <filesystem>
#include <iostream>
#include <stdexcept>
#include <string>

namespace {

using Json = nlohmann::json;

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

Json CreateState() {
    Json state = Json::object();
    state["projects"] = Json::array({Json{{"id", 1}, {"name", "Project"}, {"isEnded", false}}});
    state["priorityEntries"] = Json::array({Json{{"id", 1}, {"name", "Normal"}, {"description", ""}, {"sortOrder", 0}, {"isDeleted", false}}});
    state["tagSettings"] = Json::array({Json{{"id", 1}, {"name", "tag"}, {"isDeleted", false}}});
    state["workplaceSettings"] = Json::array({Json{{"id", 1}, {"name", "Office"}, {"isDeleted", false}}});
    state["taskEntities"]["101"] = Json{
        {"id", 101},
        {"name", "first task"},
        {"projectId", 1},
        {"priorityId", 1},
        {"estimate", 45},
        {"note", "first note"},
        {"tags", Json::array({"tag"})},
        {"isDeleted", false},
    };
    state["taskIdsByDate"] = Json{{"2026-12-06", Json::array({101})}};
    state["taskExecutions"] = Json::array({Json{
        {"id", 1},
        {"taskId", 101},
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
    state["plannedEndTimes"] = Json{{"2026-12-06", "18:15"}};
    state["defaultPlannedEndTime"] = "17:45";
    state["defaultTaskEstimateMinutes"] = 45;
    state["defaultPriorityId"] = 1;
    state["defaultWorkplace"] = "Office";
    state["workplaceByDate"] = Json{{"2026-12-06", "Office"}};
    state["nonWorkingDates"] = Json::array({"2026-12-06"});
    state["breakPeriods"] = Json::array({Json{{"id", 1}, {"name", "Lunch"}, {"startTime", "12:00"}, {"endTime", "13:00"}}});
    state["routines"] = Json::array();
    state["sidebarTags"] = Json::array({"tag"});
    return state;
}

void RunPersistenceTest() {
    const auto uniqueSuffix = std::chrono::steady_clock::now().time_since_epoch().count();
    const auto databasePath = std::filesystem::temp_directory_path() / (L"mytasks-app-store-test-" + std::to_wstring(uniqueSuffix) + L".sqlite3");
    std::error_code ignored;
    std::filesystem::remove(databasePath, ignored);

    Json expected = CreateState();
    {
        AppStore store(databasePath);
        store.SaveState(expected);
    }

    {
        AppStore store(databasePath);
        const auto loaded = store.LoadState();
        Expect(loaded.has_value(), "保存した状態が再起動相当の再オープン後に見つかりません。");
        Expect(*loaded == expected, "再オープン後の状態が保存内容と一致しません。");

        expected["taskEntities"]["101"]["name"] = "updated task";
        expected["taskEntities"]["101"]["note"] = "updated note";
        expected["taskIdsByDate"] = Json{{"2026-12-07", Json::array({101})}};
        expected["taskExecutions"] = Json::array();
        expected["taskDeferrals"] = Json::array();
        expected["plannedEndTimes"] = Json::object();
        expected["workplaceByDate"] = Json::object();
        expected["nonWorkingDates"] = Json::array();
        expected["breakPeriods"] = Json::array();
        store.SaveState(expected);
    }

    {
        AppStore store(databasePath);
        const auto loaded = store.LoadState();
        Expect(loaded.has_value(), "更新状態が再オープン後に見つかりません。");
        Expect(*loaded == expected, "更新状態が再オープン後に一致しません。");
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
        Expect(QueryInteger(database, "SELECT COUNT(*) FROM calendar_day_settings;") == 0, "削除済みのカレンダー設定が残っています。");
        Expect(QueryText(database, "SELECT name FROM tasks WHERE id = 101;") == "updated task", "タスクの正規化テーブルが更新されていません。");
        Expect(QueryText(database, "SELECT default_planned_end_time FROM app_preferences WHERE id = 1;") == "17:45", "既定の終了時刻が設定テーブルへ保存されていません。");
        Expect(QueryInteger(database, "SELECT default_task_estimate_minutes FROM app_preferences WHERE id = 1;") == 45, "既定の見積時間が設定テーブルへ保存されていません。");
        Expect(QueryInteger(database, "SELECT COUNT(*) FROM break_periods WHERE is_deleted = 1;") == 1, "削除した休憩時間が履歴として保存されていません。");
        Expect(QueryInteger(database, "SELECT COUNT(*) FROM break_periods WHERE is_deleted = 0;") == 0, "削除済みの休憩時間が有効なまま残っています。");
    } catch (...) {
        sqlite3_close(database);
        throw;
    }
    sqlite3_close(database);

    std::filesystem::remove(databasePath, ignored);
}

}

int main() {
    try {
        RunPersistenceTest();
        std::cout << "AppStoreの永続化テストに成功しました。\n";
        return 0;
    } catch (const std::exception& error) {
        std::cerr << "AppStoreの永続化テストに失敗しました: " << error.what() << '\n';
        return 1;
    }
}
