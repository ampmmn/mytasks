#include "app_store.h"

#include <cstdint>
#include <stdexcept>
#include <string_view>
#include <unordered_map>
#include <vector>

#include "note_search.h"

namespace {

using Json = nlohmann::json;

class Statement final {
public:
    Statement(sqlite3* database, const char* sql) : database_(database) {
        if (sqlite3_prepare_v2(database_, sql, -1, &statement_, nullptr) != SQLITE_OK) {
            throw std::runtime_error(sqlite3_errmsg(database_));
        }
    }

    ~Statement() {
        sqlite3_finalize(statement_);
    }

    Statement(const Statement&) = delete;
    Statement& operator=(const Statement&) = delete;

    void BindInteger(int index, std::int64_t value) {
        Check(sqlite3_bind_int64(statement_, index, value));
    }

    void BindText(int index, const std::string& value) {
        Check(sqlite3_bind_text(statement_, index, value.c_str(), static_cast<int>(value.size()), SQLITE_TRANSIENT));
    }

    void BindOptionalText(int index, const Json& value) {
        if (value.is_null()) {
            Check(sqlite3_bind_null(statement_, index));
        } else {
            BindText(index, value.get<std::string>());
        }
    }

    void BindOptionalPositiveInteger(int index, const Json& value) {
        if (value.is_number_integer() && value.get<std::int64_t>() > 0) {
            BindInteger(index, value.get<std::int64_t>());
        } else {
            Check(sqlite3_bind_null(statement_, index));
        }
    }

    void BindNull(int index) {
        Check(sqlite3_bind_null(statement_, index));
    }

    void Run() {
        const int result = sqlite3_step(statement_);
        if (result != SQLITE_DONE) {
            throw std::runtime_error(sqlite3_errmsg(database_));
        }
        Check(sqlite3_reset(statement_));
        Check(sqlite3_clear_bindings(statement_));
    }

private:
    void Check(int result) {
        if (result != SQLITE_OK) {
            throw std::runtime_error(sqlite3_errmsg(database_));
        }
    }

    sqlite3* database_ = nullptr;
    sqlite3_stmt* statement_ = nullptr;
};

Json ArrayOrEmpty(const Json& value, const char* key) {
    const auto iterator = value.find(key);
    return iterator != value.end() && iterator->is_array() ? *iterator : Json::array();
}

Json ObjectOrEmpty(const Json& value, const char* key) {
    const auto iterator = value.find(key);
    return iterator != value.end() && iterator->is_object() ? *iterator : Json::object();
}

std::string TextValue(const Json& value, const char* key, const std::string& fallback = {}) {
    const auto iterator = value.find(key);
    return iterator != value.end() && iterator->is_string() ? iterator->get<std::string>() : fallback;
}

std::int64_t IntegerValue(const Json& value, const char* key, std::int64_t fallback = 0) {
    const auto iterator = value.find(key);
    return iterator != value.end() && iterator->is_number_integer() ? iterator->get<std::int64_t>() : fallback;
}

bool BooleanValue(const Json& value, const char* key, bool fallback = false) {
    const auto iterator = value.find(key);
    return iterator != value.end() && iterator->is_boolean() ? iterator->get<bool>() : fallback;
}

void BindOptionalForeignKey(Statement& statement, int index, const Json& value, const std::unordered_map<std::string, std::int64_t>& ids) {
    if (!value.is_string()) {
        statement.BindNull(index);
        return;
    }
    const auto found = ids.find(value.get<std::string>());
    if (found == ids.end()) {
        statement.BindNull(index);
        return;
    }
    statement.BindInteger(index, found->second);
}

void BindOptionalJson(Statement& statement, int index, const Json& value) {
    if (value.is_null()) {
        statement.BindNull(index);
        return;
    }
    statement.BindText(index, value.dump());
}

bool TableExists(sqlite3* database, const char* name) {
    sqlite3_stmt* statement = nullptr;
    if (sqlite3_prepare_v2(database, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1;", -1, &statement, nullptr) != SQLITE_OK) {
        throw std::runtime_error(sqlite3_errmsg(database));
    }
    sqlite3_bind_text(statement, 1, name, -1, SQLITE_TRANSIENT);
    const int result = sqlite3_step(statement);
    if (result != SQLITE_ROW) {
        const std::string message = sqlite3_errmsg(database);
        sqlite3_finalize(statement);
        throw std::runtime_error(message);
    }
    const bool exists = sqlite3_column_int(statement, 0) > 0;
    sqlite3_finalize(statement);
    return exists;
}

void CopyScalarSetting(Json& settings, const Json& source, const char* key) {
    const auto iterator = source.find(key);
    if (iterator == source.end()) return;
    if (iterator->is_string() || iterator->is_number() || iterator->is_boolean()) settings[key] = *iterator;
}

// 旧スナップショットから既知のアプリ設定を取り出す。KVストア移行時のフォールバックに使う。
Json LegacySettingsFromState(const Json& state) {
    Json settings = Json::object();
    CopyScalarSetting(settings, state, "defaultPlannedEndTime");
    CopyScalarSetting(settings, state, "defaultTaskEstimateMinutes");
    CopyScalarSetting(settings, state, "defaultWorkplace");
    CopyScalarSetting(settings, state, "defaultPriorityId");
    CopyScalarSetting(settings, state, "theme");
    CopyScalarSetting(settings, state, "externalEditorCommand");
    const auto arguments = state.find("externalEditorArguments");
    if (arguments != state.end() && arguments->is_array()) {
        Json normalized = Json::array();
        for (const auto& argument : *arguments) {
            if (argument.is_string()) normalized.push_back(argument);
        }
        settings["externalEditorArguments"] = normalized;
    }
    return settings;
}

// キー・バリュー設定を保存する。未知のキーは削除せず、渡されたキーだけを更新する。
void UpsertSettings(sqlite3* database, const Json& settings) {
    if (!settings.is_object()) return;
    Statement statement(database, "INSERT INTO app_settings(key, value_json, updated_at) VALUES(?1, ?2, CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = CURRENT_TIMESTAMP;");
    for (const auto& [key, value] : settings.items()) {
        if (key.empty() || key.size() > 128) continue;
        bool hasControlCharacter = false;
        for (const unsigned char character : key) {
            if (character < 0x20 || character == 0x7f) {
                hasControlCharacter = true;
                break;
            }
        }
        if (hasControlCharacter) continue;
        const auto serialized = value.dump();
        if (serialized.size() > 1024 * 1024) continue;
        statement.BindText(1, key);
        statement.BindText(2, serialized);
        statement.Run();
    }
}

// 旧 app_preferences とスナップショットから、キー・バリュー形式の設定へ移行する。
void MigrateLegacyPreferences(sqlite3* database) {
    Json settings = Json::object();

    sqlite3_stmt* snapshotStatement = nullptr;
    if (sqlite3_prepare_v2(database, "SELECT snapshot_json FROM app_state WHERE id = 1;", -1, &snapshotStatement, nullptr) != SQLITE_OK) {
        throw std::runtime_error(sqlite3_errmsg(database));
    }
    const int snapshotResult = sqlite3_step(snapshotStatement);
    if (snapshotResult == SQLITE_ROW) {
        const auto* text = reinterpret_cast<const char*>(sqlite3_column_text(snapshotStatement, 0));
        if (text) {
            const auto snapshot = Json::parse(text, nullptr, false);
            if (snapshot.is_object()) settings = LegacySettingsFromState(snapshot);
        }
    }
    sqlite3_finalize(snapshotStatement);

    if (TableExists(database, "app_preferences")) {
        sqlite3_stmt* preferenceStatement = nullptr;
        if (sqlite3_prepare_v2(database, "SELECT p.default_planned_end_time, p.default_task_estimate_minutes, p.default_priority_id, w.name FROM app_preferences p LEFT JOIN workplaces w ON w.id = p.default_workplace_id WHERE p.id = 1;", -1, &preferenceStatement, nullptr) != SQLITE_OK) {
            throw std::runtime_error(sqlite3_errmsg(database));
        }
        const int preferenceResult = sqlite3_step(preferenceStatement);
        if (preferenceResult == SQLITE_ROW) {
            if (sqlite3_column_type(preferenceStatement, 0) != SQLITE_NULL) {
                settings["defaultPlannedEndTime"] = reinterpret_cast<const char*>(sqlite3_column_text(preferenceStatement, 0));
            }
            if (sqlite3_column_type(preferenceStatement, 1) != SQLITE_NULL) {
                settings["defaultTaskEstimateMinutes"] = sqlite3_column_int64(preferenceStatement, 1);
            }
            if (sqlite3_column_type(preferenceStatement, 2) != SQLITE_NULL) {
                settings["defaultPriorityId"] = sqlite3_column_int64(preferenceStatement, 2);
            }
            if (sqlite3_column_type(preferenceStatement, 3) != SQLITE_NULL) {
                settings["defaultWorkplace"] = reinterpret_cast<const char*>(sqlite3_column_text(preferenceStatement, 3));
            }
        }
        sqlite3_finalize(preferenceStatement);
        char* errorMessage = nullptr;
        if (sqlite3_exec(database, "DROP TABLE app_preferences;", nullptr, nullptr, &errorMessage) != SQLITE_OK) {
            const std::string message = errorMessage ? errorMessage : sqlite3_errmsg(database);
            sqlite3_free(errorMessage);
            throw std::runtime_error(message);
        }
    }
    UpsertSettings(database, settings);
}

} 

AppStore::AppStore(const std::filesystem::path& databasePath) {
    if (sqlite3_open16(databasePath.c_str(), &database_) != SQLITE_OK) {
        const std::string message = database_ ? sqlite3_errmsg(database_) : "SQLiteを初期化できませんでした。";
        if (database_) sqlite3_close(database_);
        database_ = nullptr;
        throw std::runtime_error(message);
    }
    try {
        sqlite3_busy_timeout(database_, 5000);
        Execute("PRAGMA foreign_keys = ON;");
        RegisterNoteSearchTokenizer(database_);
        InitializeSchema();
    } catch (...) {
        sqlite3_close(database_);
        database_ = nullptr;
        throw;
    }
}

AppStore::~AppStore() {
    if (database_) sqlite3_close(database_);
}

void AppStore::Execute(const char* sql) {
    char* errorMessage = nullptr;
    const int result = sqlite3_exec(database_, sql, nullptr, nullptr, &errorMessage);
    if (result != SQLITE_OK) {
        const std::string message = errorMessage ? errorMessage : sqlite3_errmsg(database_);
        sqlite3_free(errorMessage);
        throw std::runtime_error(message);
    }
}

void AppStore::InitializeSchema() {
    sqlite3_stmt* versionStatement = nullptr;
    if (sqlite3_prepare_v2(database_, "PRAGMA user_version;", -1, &versionStatement, nullptr) != SQLITE_OK) {
        throw std::runtime_error(sqlite3_errmsg(database_));
    }
    const int versionResult = sqlite3_step(versionStatement);
    if (versionResult != SQLITE_ROW) {
        const std::string message = sqlite3_errmsg(database_);
        sqlite3_finalize(versionStatement);
        throw std::runtime_error(message);
    }
    const int schemaVersion = sqlite3_column_int(versionStatement, 0);
    sqlite3_finalize(versionStatement);
    if (schemaVersion > 20) {
        throw std::runtime_error("このデータベースのスキーマバージョンには対応していません。");
    }

    Execute("BEGIN IMMEDIATE;");
    try {
        Execute(R"sql(
        CREATE TABLE IF NOT EXISTS app_settings (
            key TEXT PRIMARY KEY,
            value_json TEXT NOT NULL,
            updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS projects (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            is_ended INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS priorities (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            sort_order INTEGER NOT NULL,
            is_deleted INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS tags (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            is_deleted INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS workplaces (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            is_deleted INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS routine_templates (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            project_id INTEGER NOT NULL REFERENCES projects(id),
            priority_id INTEGER NOT NULL REFERENCES priorities(id),
            estimate_minutes INTEGER NOT NULL,
            note TEXT NOT NULL DEFAULT '',
            date_rule_json TEXT NOT NULL,
            workplace_id INTEGER REFERENCES workplaces(id),
            nonworking_policy TEXT NOT NULL,
            is_deleted INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS tasks (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            project_id INTEGER NOT NULL REFERENCES projects(id),
            priority_id INTEGER NOT NULL REFERENCES priorities(id),
            estimate_minutes INTEGER NOT NULL,
            note TEXT NOT NULL DEFAULT '',
            is_deleted INTEGER NOT NULL DEFAULT 0,
            routine_id INTEGER REFERENCES routine_templates(id),
            routine_scheduled_date TEXT
        );
        CREATE TABLE IF NOT EXISTS task_tags (
            task_id INTEGER NOT NULL REFERENCES tasks(id),
            tag_id INTEGER NOT NULL REFERENCES tags(id),
            PRIMARY KEY (task_id, tag_id)
        );
        CREATE TABLE IF NOT EXISTS task_assignments (
            task_id INTEGER PRIMARY KEY REFERENCES tasks(id),
            assigned_date TEXT NOT NULL,
            display_order INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS task_executions (
            id INTEGER PRIMARY KEY,
            task_id INTEGER NOT NULL REFERENCES tasks(id),
            work_date TEXT NOT NULL,
            started_at TEXT,
            ended_at TEXT,
            result TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS task_deferrals (
            id INTEGER PRIMARY KEY,
            task_id INTEGER NOT NULL REFERENCES tasks(id),
            from_date TEXT NOT NULL,
            to_date TEXT NOT NULL,
            deferred_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS task_comments (
            task_id INTEGER NOT NULL REFERENCES tasks(id),
            id INTEGER NOT NULL CHECK (id > 0),
            text TEXT NOT NULL,
            created_at TEXT NOT NULL,
            PRIMARY KEY (task_id, id)
        );
        CREATE TABLE IF NOT EXISTS backlog_buckets (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            sort_order INTEGER NOT NULL,
            is_deleted INTEGER NOT NULL DEFAULT 0,
            is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1))
        );
        CREATE TABLE IF NOT EXISTS backlog_bucket_items (
            task_id INTEGER PRIMARY KEY REFERENCES tasks(id),
            bucket_id INTEGER NOT NULL REFERENCES backlog_buckets(id),
            sort_order INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS task_backlog_moves (
            id INTEGER PRIMARY KEY,
            task_id INTEGER NOT NULL REFERENCES tasks(id),
            from_date TEXT NOT NULL,
            bucket_id INTEGER NOT NULL REFERENCES backlog_buckets(id),
            moved_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS calendar_day_settings (
            calendar_date TEXT PRIMARY KEY,
            is_nonworking INTEGER NOT NULL DEFAULT 0,
            workplace_id INTEGER REFERENCES workplaces(id),
            planned_end_time TEXT
        );
        CREATE TABLE IF NOT EXISTS routine_tags (
            routine_id INTEGER NOT NULL REFERENCES routine_templates(id),
            tag_id INTEGER NOT NULL REFERENCES tags(id),
            PRIMARY KEY (routine_id, tag_id)
        );
        CREATE TABLE IF NOT EXISTS task_sets (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            is_deleted INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS task_set_items (
            id INTEGER PRIMARY KEY,
            task_set_id INTEGER NOT NULL REFERENCES task_sets(id),
            name TEXT NOT NULL,
            project_id INTEGER NOT NULL REFERENCES projects(id),
            priority_id INTEGER NOT NULL REFERENCES priorities(id),
            estimate_minutes INTEGER NOT NULL,
            note TEXT NOT NULL DEFAULT '',
            sort_order INTEGER NOT NULL,
            is_deleted INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS task_set_item_tags (
            task_set_item_id INTEGER NOT NULL REFERENCES task_set_items(id),
            tag_id INTEGER NOT NULL REFERENCES tags(id),
            PRIMARY KEY (task_set_item_id, tag_id)
        );
        CREATE TABLE IF NOT EXISTS break_periods (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            start_time TEXT NOT NULL,
            end_time TEXT NOT NULL,
            repeats_daily INTEGER NOT NULL DEFAULT 1,
            is_deleted INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS app_state (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            snapshot_json TEXT NOT NULL,
            updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS window_placement (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            left INTEGER NOT NULL,
            top INTEGER NOT NULL,
            right INTEGER NOT NULL,
            bottom INTEGER NOT NULL,
            maximized INTEGER NOT NULL DEFAULT 0 CHECK (maximized IN (0, 1))
        );
        CREATE TABLE IF NOT EXISTS application_sessions (
            id INTEGER PRIMARY KEY,
            started_at TEXT NOT NULL,
            ended_at TEXT
        );
        CREATE VIRTUAL TABLE IF NOT EXISTS task_search_fts USING fts5(
            name,
            note,
            comments,
            tokenize='note_bigram'
        );
        CREATE TRIGGER IF NOT EXISTS task_search_fts_ai AFTER INSERT ON tasks BEGIN
            INSERT INTO task_search_fts(rowid, name, note, comments)
            VALUES (
                new.id,
                new.name,
                new.note,
                COALESCE((SELECT group_concat(text, char(10)) FROM task_comments WHERE task_id = new.id), '')
            );
        END;
        CREATE TRIGGER IF NOT EXISTS task_search_fts_ad AFTER DELETE ON tasks BEGIN
            DELETE FROM task_search_fts WHERE rowid = old.id;
        END;
        CREATE TRIGGER IF NOT EXISTS task_search_fts_au AFTER UPDATE ON tasks BEGIN
            DELETE FROM task_search_fts WHERE rowid = old.id;
            INSERT INTO task_search_fts(rowid, name, note, comments)
            VALUES (
                new.id,
                new.name,
                new.note,
                COALESCE((SELECT group_concat(text, char(10)) FROM task_comments WHERE task_id = new.id), '')
            );
        END;
        CREATE TRIGGER IF NOT EXISTS task_comments_search_fts_ai AFTER INSERT ON task_comments BEGIN
            UPDATE task_search_fts
            SET comments = COALESCE((SELECT group_concat(text, char(10)) FROM task_comments WHERE task_id = new.task_id), '')
            WHERE rowid = new.task_id;
        END;
        CREATE TRIGGER IF NOT EXISTS task_comments_search_fts_ad AFTER DELETE ON task_comments BEGIN
            UPDATE task_search_fts
            SET comments = COALESCE((SELECT group_concat(text, char(10)) FROM task_comments WHERE task_id = old.task_id), '')
            WHERE rowid = old.task_id;
        END;
        CREATE TRIGGER IF NOT EXISTS task_comments_search_fts_au AFTER UPDATE ON task_comments BEGIN
            UPDATE task_search_fts
            SET comments = COALESCE((SELECT group_concat(text, char(10)) FROM task_comments WHERE task_id = old.task_id), '')
            WHERE rowid = old.task_id;
            UPDATE task_search_fts
            SET comments = COALESCE((SELECT group_concat(text, char(10)) FROM task_comments WHERE task_id = new.task_id), '')
            WHERE rowid = new.task_id;
        END;
        CREATE INDEX IF NOT EXISTS idx_task_executions_task_date ON task_executions(task_id, work_date);
        CREATE INDEX IF NOT EXISTS idx_task_deferrals_task_dates ON task_deferrals(task_id, from_date, to_date);
        CREATE INDEX IF NOT EXISTS idx_backlog_bucket_items_bucket ON backlog_bucket_items(bucket_id, sort_order);
        CREATE INDEX IF NOT EXISTS idx_task_backlog_moves_task_date ON task_backlog_moves(task_id, from_date);
        CREATE INDEX IF NOT EXISTS idx_application_sessions_started_at ON application_sessions(started_at);
    )sql");
        if (schemaVersion < 5) {
            Execute("ALTER TABLE workplaces ADD COLUMN marker_color TEXT CHECK (marker_color IS NULL OR marker_color IN ('red', 'orange', 'green', 'blue', 'purple', 'teal'));");
        }
        if (schemaVersion < 6) {
            Execute("ALTER TABLE projects ADD COLUMN color TEXT CHECK (color IS NULL OR color IN ('violet', 'blue', 'orange', 'green', 'teal', 'red', 'pink', 'gray'));");
            Execute("ALTER TABLE task_executions ADD COLUMN project_id INTEGER REFERENCES projects(id);");
        }
        if (schemaVersion < 7) {
            Execute("ALTER TABLE tasks ADD COLUMN fixed_start_time TEXT;");
            Execute("ALTER TABLE routine_templates ADD COLUMN fixed_start_time TEXT;");
            Execute("ALTER TABLE task_set_items ADD COLUMN fixed_start_time TEXT;");
        }
        if (schemaVersion < 8) {
            Execute("ALTER TABLE tasks ADD COLUMN task_set_item_id INTEGER REFERENCES task_set_items(id) DEFERRABLE INITIALLY DEFERRED;");
        }
        if (schemaVersion < 9) {
            Execute("ALTER TABLE tasks ADD COLUMN trigger_action_json TEXT;");
            Execute("ALTER TABLE routine_templates ADD COLUMN trigger_action_json TEXT;");
            Execute("ALTER TABLE task_set_items ADD COLUMN trigger_action_json TEXT;");
        }
        if (schemaVersion < 11) {
            Execute("ALTER TABLE tasks ADD COLUMN no_screen_lock_interrupt INTEGER NOT NULL DEFAULT 0 CHECK (no_screen_lock_interrupt IN (0, 1));");
            Execute("ALTER TABLE routine_templates ADD COLUMN no_screen_lock_interrupt INTEGER NOT NULL DEFAULT 0 CHECK (no_screen_lock_interrupt IN (0, 1));");
            Execute("ALTER TABLE task_set_items ADD COLUMN no_screen_lock_interrupt INTEGER NOT NULL DEFAULT 0 CHECK (no_screen_lock_interrupt IN (0, 1));");
        }
        if (schemaVersion < 12) {
            Execute("ALTER TABLE tasks ADD COLUMN reminder_json TEXT;");
        }
        if (schemaVersion < 13) {
            MigrateLegacyPreferences(database_);
        }
        if (schemaVersion < 15) {
            Execute("ALTER TABLE projects ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;");
        }
        if (schemaVersion < 16) {
            Execute("ALTER TABLE tasks ADD COLUMN url TEXT;");
            Execute("ALTER TABLE routine_templates ADD COLUMN url TEXT;");
            Execute("ALTER TABLE task_set_items ADD COLUMN url TEXT;");
        }
        if (schemaVersion < 17) {
            Execute("ALTER TABLE tasks ADD COLUMN task_number INTEGER CHECK (task_number IS NULL OR task_number > 0);");
            Execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_task_number ON tasks(task_number) WHERE task_number IS NOT NULL;");
        }
        if (schemaVersion < 18) {
            Execute("CREATE TABLE IF NOT EXISTS task_comments (task_id INTEGER NOT NULL REFERENCES tasks(id), id INTEGER NOT NULL CHECK (id > 0), text TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (task_id, id));");
        }
        if (schemaVersion < 20) {
            Execute("DROP TRIGGER IF EXISTS task_notes_fts_ai; DROP TRIGGER IF EXISTS task_notes_fts_ad; DROP TRIGGER IF EXISTS task_notes_fts_au; DROP TABLE IF EXISTS task_notes_fts;");
            Execute("DELETE FROM task_search_fts;");
            Execute("INSERT INTO task_search_fts(rowid, name, note, comments) SELECT t.id, t.name, t.note, COALESCE((SELECT group_concat(text, char(10)) FROM task_comments WHERE task_id = t.id), '') FROM tasks t;");
        }
        Execute("PRAGMA user_version = 20;");
        Execute("COMMIT;");
    } catch (...) {
        try { Execute("ROLLBACK;"); } catch (...) {}
        throw;
    }
}

std::optional<nlohmann::json> AppStore::LoadState() {
    sqlite3_stmt* rawStatement = nullptr;
    if (sqlite3_prepare_v2(database_, "SELECT snapshot_json FROM app_state WHERE id = 1;", -1, &rawStatement, nullptr) != SQLITE_OK) {
        throw std::runtime_error(sqlite3_errmsg(database_));
    }
    const int stepResult = sqlite3_step(rawStatement);
    if (stepResult == SQLITE_DONE) {
        sqlite3_finalize(rawStatement);
        return std::nullopt;
    }
    if (stepResult != SQLITE_ROW) {
        const std::string message = sqlite3_errmsg(database_);
        sqlite3_finalize(rawStatement);
        throw std::runtime_error(message);
    }
    const auto* text = reinterpret_cast<const char*>(sqlite3_column_text(rawStatement, 0));
    const int byteCount = sqlite3_column_bytes(rawStatement, 0);
    const std::string jsonText(text ? text : "", static_cast<std::size_t>(byteCount));
    sqlite3_finalize(rawStatement);
    return nlohmann::json::parse(jsonText);
}

nlohmann::json AppStore::LoadSettings() {
    sqlite3_stmt* statement = nullptr;
    if (sqlite3_prepare_v2(database_, "SELECT key, value_json FROM app_settings ORDER BY key;", -1, &statement, nullptr) != SQLITE_OK) {
        throw std::runtime_error(sqlite3_errmsg(database_));
    }

    nlohmann::json settings = nlohmann::json::object();
    while (true) {
        const int result = sqlite3_step(statement);
        if (result == SQLITE_DONE) break;
        if (result != SQLITE_ROW) {
            const std::string message = sqlite3_errmsg(database_);
            sqlite3_finalize(statement);
            throw std::runtime_error(message);
        }
        const auto* key = reinterpret_cast<const char*>(sqlite3_column_text(statement, 0));
        const auto* valueText = reinterpret_cast<const char*>(sqlite3_column_text(statement, 1));
        if (!key || !valueText) continue;
        // 破損した値は起動を妨げないよう読み飛ばす。
        const auto value = nlohmann::json::parse(valueText, nullptr, false);
        if (value.is_discarded()) continue;
        settings[key] = value;
    }
    sqlite3_finalize(statement);
    return settings;
}

std::vector<std::int64_t> AppStore::SearchTaskNoteIds(const std::string& keyword) {
    const auto matchQuery = BuildNoteSearchMatchQuery(keyword);
    if (matchQuery.empty()) return {};

    sqlite3_stmt* statement = nullptr;
    if (sqlite3_prepare_v2(
            database_,
            "SELECT t.id FROM task_search_fts JOIN tasks t ON t.id = task_search_fts.rowid "
            "WHERE task_search_fts MATCH ?1 AND t.is_deleted = 0 "
            "ORDER BY bm25(task_search_fts), t.id LIMIT 5000;",
            -1,
            &statement,
            nullptr) != SQLITE_OK) {
        throw std::runtime_error(sqlite3_errmsg(database_));
    }
    if (sqlite3_bind_text(statement, 1, matchQuery.c_str(), static_cast<int>(matchQuery.size()), SQLITE_TRANSIENT) != SQLITE_OK) {
        const std::string message = sqlite3_errmsg(database_);
        sqlite3_finalize(statement);
        throw std::runtime_error(message);
    }

    std::vector<std::int64_t> taskIds;
    while (true) {
        const int result = sqlite3_step(statement);
        if (result == SQLITE_DONE) break;
        if (result != SQLITE_ROW) {
            const std::string message = sqlite3_errmsg(database_);
            sqlite3_finalize(statement);
            throw std::runtime_error(message);
        }
        taskIds.push_back(sqlite3_column_int64(statement, 0));
    }
    sqlite3_finalize(statement);
    return taskIds;
}

AppStore::TaskTriggerAction AppStore::LoadTaskTriggerAction(std::int64_t taskId) {
    sqlite3_stmt* statement = nullptr;
    if (sqlite3_prepare_v2(database_, "SELECT trigger_action_json, url FROM tasks WHERE id = ?1 AND is_deleted = 0;", -1, &statement, nullptr) != SQLITE_OK) {
        throw std::runtime_error(sqlite3_errmsg(database_));
    }
    sqlite3_bind_int64(statement, 1, taskId);

    const int stepResult = sqlite3_step(statement);
    if (stepResult == SQLITE_DONE) {
        sqlite3_finalize(statement);
        return {};
    }
    if (stepResult != SQLITE_ROW) {
        const std::string message = sqlite3_errmsg(database_);
        sqlite3_finalize(statement);
        throw std::runtime_error(message);
    }

    std::optional<std::string> jsonText;
    if (sqlite3_column_type(statement, 0) != SQLITE_NULL) {
        const auto* text = reinterpret_cast<const char*>(sqlite3_column_text(statement, 0));
        const int byteCount = sqlite3_column_bytes(statement, 0);
        jsonText = std::string(text ? text : "", static_cast<std::size_t>(byteCount));
    }
    std::optional<std::string> url;
    if (sqlite3_column_type(statement, 1) != SQLITE_NULL) {
        const auto* text = reinterpret_cast<const char*>(sqlite3_column_text(statement, 1));
        const int byteCount = sqlite3_column_bytes(statement, 1);
        url = std::string(text ? text : "", static_cast<std::size_t>(byteCount));
    }
    sqlite3_finalize(statement);

    TaskTriggerAction taskAction;
    taskAction.taskFound = true;
    if (jsonText) taskAction.action = nlohmann::json::parse(*jsonText);
    taskAction.url = url;
    return taskAction;
}

void AppStore::SaveState(const nlohmann::json& state) {
    Execute("BEGIN IMMEDIATE;");
    try {
        SynchronizeNormalizedTables(state);
        Statement statement(database_, "INSERT INTO app_state(id, snapshot_json, updated_at) VALUES(1, ?1, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET snapshot_json = excluded.snapshot_json, updated_at = CURRENT_TIMESTAMP;");
        statement.BindText(1, state.dump());
        statement.Run();
        Execute("COMMIT;");
    } catch (...) {
        try { Execute("ROLLBACK;"); } catch (...) {}
        throw;
    }
}

std::int64_t AppStore::StartApplicationSession() {
    Statement statement(database_, "INSERT INTO application_sessions(started_at) VALUES(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));");
    statement.Run();
    return sqlite3_last_insert_rowid(database_);
}

void AppStore::EndApplicationSession(std::int64_t sessionId) {
    Statement statement(database_, "UPDATE application_sessions SET ended_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?1 AND ended_at IS NULL;");
    statement.BindInteger(1, sessionId);
    statement.Run();
}

nlohmann::json AppStore::LoadApplicationSessions() {
    sqlite3_stmt* statement = nullptr;
    if (sqlite3_prepare_v2(database_, "SELECT id, started_at, ended_at FROM application_sessions ORDER BY started_at, id;", -1, &statement, nullptr) != SQLITE_OK) {
        throw std::runtime_error(sqlite3_errmsg(database_));
    }

    nlohmann::json sessions = nlohmann::json::array();
    while (true) {
        const int result = sqlite3_step(statement);
        if (result == SQLITE_DONE) break;
        if (result != SQLITE_ROW) {
            const std::string message = sqlite3_errmsg(database_);
            sqlite3_finalize(statement);
            throw std::runtime_error(message);
        }

        const auto* startedAt = reinterpret_cast<const char*>(sqlite3_column_text(statement, 1));
        const auto* endedAt = reinterpret_cast<const char*>(sqlite3_column_text(statement, 2));
        sessions.push_back({
            {"id", sqlite3_column_int64(statement, 0)},
            {"startedAt", startedAt ? startedAt : ""},
            {"endedAt", endedAt ? nlohmann::json(endedAt) : nlohmann::json(nullptr)},
        });
    }
    sqlite3_finalize(statement);
    return sessions;
}

std::optional<AppStore::WindowPlacement> AppStore::LoadWindowPlacement() {
    sqlite3_stmt* statement = nullptr;
    if (sqlite3_prepare_v2(database_, "SELECT left, top, right, bottom, maximized FROM window_placement WHERE id = 1;", -1, &statement, nullptr) != SQLITE_OK) {
        throw std::runtime_error(sqlite3_errmsg(database_));
    }
    const int stepResult = sqlite3_step(statement);
    if (stepResult == SQLITE_DONE) {
        sqlite3_finalize(statement);
        return std::nullopt;
    }
    if (stepResult != SQLITE_ROW) {
        const std::string message = sqlite3_errmsg(database_);
        sqlite3_finalize(statement);
        throw std::runtime_error(message);
    }

    WindowPlacement placement{
        sqlite3_column_int(statement, 0),
        sqlite3_column_int(statement, 1),
        sqlite3_column_int(statement, 2),
        sqlite3_column_int(statement, 3),
        sqlite3_column_int(statement, 4) != 0,
    };
    sqlite3_finalize(statement);
    if (placement.right <= placement.left || placement.bottom <= placement.top) return std::nullopt;
    return placement;
}

void AppStore::SaveWindowPlacement(const WindowPlacement& placement) {
    if (placement.right <= placement.left || placement.bottom <= placement.top) return;
    Statement statement(database_, "INSERT INTO window_placement(id, left, top, right, bottom, maximized) VALUES(1, ?1, ?2, ?3, ?4, ?5) ON CONFLICT(id) DO UPDATE SET left = excluded.left, top = excluded.top, right = excluded.right, bottom = excluded.bottom, maximized = excluded.maximized;");
    statement.BindInteger(1, placement.left);
    statement.BindInteger(2, placement.top);
    statement.BindInteger(3, placement.right);
    statement.BindInteger(4, placement.bottom);
    statement.BindInteger(5, placement.maximized ? 1 : 0);
    statement.Run();
}

void AppStore::SynchronizeNormalizedTables(const nlohmann::json& state) {
    const auto projects = ArrayOrEmpty(state, "projects");
    const auto priorities = ArrayOrEmpty(state, "priorityEntries");
    const auto tags = ArrayOrEmpty(state, "tagSettings");
    const auto workplaces = ArrayOrEmpty(state, "workplaceSettings");
    const auto routines = ArrayOrEmpty(state, "routines");
    const auto taskSets = ArrayOrEmpty(state, "taskSets");
    const auto backlogBuckets = ArrayOrEmpty(state, "backlogBuckets");
    const auto taskEntities = ObjectOrEmpty(state, "taskEntities");
    const auto taskIdsByDate = ObjectOrEmpty(state, "taskIdsByDate");

    Execute("UPDATE projects SET is_ended = 1;");
    Statement projectStatement(database_, "INSERT INTO projects(id, name, description, is_ended, color, sort_order) VALUES(?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description, is_ended = excluded.is_ended, color = excluded.color, sort_order = excluded.sort_order;");
    for (std::size_t projectIndex = 0; projectIndex < projects.size(); ++projectIndex) {
        const auto& project = projects[projectIndex];
        projectStatement.BindInteger(1, IntegerValue(project, "id"));
        projectStatement.BindText(2, TextValue(project, "name"));
        projectStatement.BindText(3, TextValue(project, "description"));
        projectStatement.BindInteger(4, BooleanValue(project, "isEnded") ? 1 : 0);
        const auto color = project.find("color");
        if (color == project.end() || color->is_null() || !color->is_string()) projectStatement.BindNull(5);
        else projectStatement.BindText(5, color->get<std::string>());
        projectStatement.BindInteger(6, static_cast<std::int64_t>(projectIndex));
        projectStatement.Run();
    }

    Execute("UPDATE priorities SET is_deleted = 1;");
    Statement priorityStatement(database_, "INSERT INTO priorities(id, name, description, sort_order, is_deleted) VALUES(?1, ?2, ?3, ?4, ?5) ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description, sort_order = excluded.sort_order, is_deleted = excluded.is_deleted;");
    for (const auto& priority : priorities) {
        priorityStatement.BindInteger(1, IntegerValue(priority, "id"));
        priorityStatement.BindText(2, TextValue(priority, "name"));
        priorityStatement.BindText(3, TextValue(priority, "description"));
        priorityStatement.BindInteger(4, IntegerValue(priority, "sortOrder"));
        priorityStatement.BindInteger(5, BooleanValue(priority, "isDeleted") ? 1 : 0);
        priorityStatement.Run();
    }

    Execute("UPDATE tags SET is_deleted = 1;");
    Statement tagStatement(database_, "INSERT INTO tags(id, name, is_deleted) VALUES(?1, ?2, ?3) ON CONFLICT(id) DO UPDATE SET name = excluded.name, is_deleted = excluded.is_deleted;");
    std::unordered_map<std::string, std::int64_t> tagIds;
    for (const auto& tag : tags) {
        const auto id = IntegerValue(tag, "id");
        const auto name = TextValue(tag, "name");
        tagIds[name] = id;
        tagStatement.BindInteger(1, id);
        tagStatement.BindText(2, name);
        tagStatement.BindInteger(3, BooleanValue(tag, "isDeleted") ? 1 : 0);
        tagStatement.Run();
    }

    Execute("UPDATE workplaces SET is_deleted = 1;");
    Statement workplaceStatement(database_, "INSERT INTO workplaces(id, name, is_deleted, marker_color) VALUES(?1, ?2, ?3, ?4) ON CONFLICT(id) DO UPDATE SET name = excluded.name, is_deleted = excluded.is_deleted, marker_color = excluded.marker_color;");
    std::unordered_map<std::string, std::int64_t> workplaceIds;
    for (const auto& workplace : workplaces) {
        const auto id = IntegerValue(workplace, "id");
        const auto name = TextValue(workplace, "name");
        workplaceIds[name] = id;
        workplaceStatement.BindInteger(1, id);
        workplaceStatement.BindText(2, name);
        workplaceStatement.BindInteger(3, BooleanValue(workplace, "isDeleted") ? 1 : 0);
        const auto markerColor = workplace.find("markerColor");
        if (markerColor == workplace.end() || markerColor->is_null() || !markerColor->is_string()) workplaceStatement.BindNull(4);
        else workplaceStatement.BindText(4, markerColor->get<std::string>());
        workplaceStatement.Run();
    }

    Execute("UPDATE routine_templates SET is_deleted = 1;");
    Statement routineStatement(database_, "INSERT INTO routine_templates(id, name, project_id, priority_id, estimate_minutes, note, date_rule_json, workplace_id, nonworking_policy, fixed_start_time, trigger_action_json, no_screen_lock_interrupt, url, is_deleted) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 0) ON CONFLICT(id) DO UPDATE SET name = excluded.name, project_id = excluded.project_id, priority_id = excluded.priority_id, estimate_minutes = excluded.estimate_minutes, note = excluded.note, date_rule_json = excluded.date_rule_json, workplace_id = excluded.workplace_id, nonworking_policy = excluded.nonworking_policy, fixed_start_time = excluded.fixed_start_time, trigger_action_json = excluded.trigger_action_json, no_screen_lock_interrupt = excluded.no_screen_lock_interrupt, url = excluded.url, is_deleted = 0;");
    for (const auto& routine : routines) {
        routineStatement.BindInteger(1, IntegerValue(routine, "id"));
        routineStatement.BindText(2, TextValue(routine, "name"));
        routineStatement.BindInteger(3, IntegerValue(routine, "projectId"));
        routineStatement.BindInteger(4, IntegerValue(routine, "priorityId"));
        routineStatement.BindInteger(5, IntegerValue(routine, "estimate"));
        routineStatement.BindText(6, TextValue(routine, "note"));
        const auto rule = routine.value("dateRule", Json::object());
        routineStatement.BindText(7, rule.dump());
        BindOptionalForeignKey(routineStatement, 8, routine.value("workplaceId", Json()), workplaceIds);
        routineStatement.BindText(9, TextValue(routine, "nonWorkingPolicy", "skip"));
        routineStatement.BindOptionalText(10, routine.value("fixedStartTime", Json()));
        BindOptionalJson(routineStatement, 11, routine.value("triggerAction", Json()));
        routineStatement.BindInteger(12, BooleanValue(routine, "noScreenLockInterrupt") ? 1 : 0);
        routineStatement.BindOptionalText(13, routine.value("url", Json()));
        routineStatement.Run();
    }

    Execute("UPDATE tasks SET is_deleted = 1;");
    Statement taskStatement(database_, "INSERT INTO tasks(id, name, project_id, priority_id, estimate_minutes, note, is_deleted, routine_id, routine_scheduled_date, fixed_start_time, task_set_item_id, trigger_action_json, no_screen_lock_interrupt, reminder_json, url, task_number) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16) ON CONFLICT(id) DO UPDATE SET name = excluded.name, project_id = excluded.project_id, priority_id = excluded.priority_id, estimate_minutes = excluded.estimate_minutes, note = excluded.note, is_deleted = excluded.is_deleted, routine_id = excluded.routine_id, routine_scheduled_date = excluded.routine_scheduled_date, fixed_start_time = excluded.fixed_start_time, task_set_item_id = excluded.task_set_item_id, trigger_action_json = excluded.trigger_action_json, no_screen_lock_interrupt = excluded.no_screen_lock_interrupt, reminder_json = excluded.reminder_json, url = excluded.url, task_number = excluded.task_number;");
    Execute("DELETE FROM task_tags;");
    Execute("DELETE FROM task_comments;");
    Statement taskTagStatement(database_, "INSERT OR IGNORE INTO task_tags(task_id, tag_id) VALUES(?1, ?2);");
    Statement taskCommentStatement(database_, "INSERT INTO task_comments(task_id, id, text, created_at) VALUES(?1, ?2, ?3, ?4);");
    for (const auto& [key, task] : taskEntities.items()) {
        const auto id = IntegerValue(task, "id", std::stoll(key));
        taskStatement.BindInteger(1, id);
        taskStatement.BindText(2, TextValue(task, "name"));
        taskStatement.BindInteger(3, IntegerValue(task, "projectId"));
        taskStatement.BindInteger(4, IntegerValue(task, "priorityId"));
        taskStatement.BindInteger(5, IntegerValue(task, "estimate"));
        taskStatement.BindText(6, TextValue(task, "note"));
        taskStatement.BindInteger(7, BooleanValue(task, "isDeleted") ? 1 : 0);
        const auto routineId = task.find("routineId");
        if (routineId == task.end() || routineId->is_null()) taskStatement.BindNull(8);
        else taskStatement.BindInteger(8, routineId->get<std::int64_t>());
        const auto routineDate = task.find("routineScheduledDate");
        if (routineDate == task.end() || routineDate->is_null()) taskStatement.BindNull(9);
        else taskStatement.BindText(9, routineDate->get<std::string>());
        taskStatement.BindOptionalText(10, task.value("fixedStartTime", Json()));
        const auto taskSetItemId = task.find("taskSetItemId");
        if (taskSetItemId == task.end() || taskSetItemId->is_null()) taskStatement.BindNull(11);
        else taskStatement.BindInteger(11, taskSetItemId->get<std::int64_t>());
        BindOptionalJson(taskStatement, 12, task.value("triggerAction", Json()));
        taskStatement.BindInteger(13, BooleanValue(task, "noScreenLockInterrupt") ? 1 : 0);
        BindOptionalJson(taskStatement, 14, task.value("reminder", Json()));
        taskStatement.BindOptionalText(15, task.value("url", Json()));
        taskStatement.BindOptionalPositiveInteger(16, task.value("taskNumber", Json()));
        taskStatement.Run();
        const auto taskComments = task.find("comments");
        if (taskComments != task.end() && taskComments->is_array()) {
            for (const auto& comment : *taskComments) {
                if (!comment.is_object()) continue;
                const auto commentId = IntegerValue(comment, "id");
                if (commentId <= 0) continue;
                taskCommentStatement.BindInteger(1, id);
                taskCommentStatement.BindInteger(2, commentId);
                taskCommentStatement.BindText(3, TextValue(comment, "text"));
                taskCommentStatement.BindText(4, TextValue(comment, "createdAt"));
                taskCommentStatement.Run();
            }
        }
        const auto taskTags = task.find("tags");
        if (taskTags != task.end() && taskTags->is_array()) {
            for (const auto& tag : *taskTags) {
                if (!tag.is_string()) continue;
                const auto found = tagIds.find(tag.get<std::string>());
                if (found == tagIds.end()) continue;
                taskTagStatement.BindInteger(1, id);
                taskTagStatement.BindInteger(2, found->second);
                taskTagStatement.Run();
            }
        }
    }

    Execute("DELETE FROM task_assignments;");
    Statement assignmentStatement(database_, "INSERT INTO task_assignments(task_id, assigned_date, display_order) VALUES(?1, ?2, ?3);");
    for (const auto& [date, ids] : taskIdsByDate.items()) {
        if (!ids.is_array()) continue;
        std::int64_t displayOrder = 0;
        for (const auto& taskId : ids) {
            if (!taskId.is_number_integer()) continue;
            assignmentStatement.BindInteger(1, taskId.get<std::int64_t>());
            assignmentStatement.BindText(2, date);
            assignmentStatement.BindInteger(3, displayOrder++);
            assignmentStatement.Run();
        }
    }

    Execute("DELETE FROM task_executions;");
    Statement executionStatement(database_, "INSERT INTO task_executions(id, task_id, project_id, work_date, started_at, ended_at, result) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7);");
    for (const auto& execution : ArrayOrEmpty(state, "taskExecutions")) {
        executionStatement.BindInteger(1, IntegerValue(execution, "id"));
        executionStatement.BindInteger(2, IntegerValue(execution, "taskId"));
        const auto projectId = execution.find("projectId");
        if (projectId == execution.end() || !projectId->is_number_integer()) executionStatement.BindNull(3);
        else executionStatement.BindInteger(3, projectId->get<std::int64_t>());
        executionStatement.BindText(4, TextValue(execution, "workDate"));
        const auto startedAt = execution.find("startedAt");
        if (startedAt == execution.end() || startedAt->is_null()) executionStatement.BindNull(5);
        else executionStatement.BindText(5, startedAt->get<std::string>());
        const auto endedAt = execution.find("endedAt");
        if (endedAt == execution.end() || endedAt->is_null()) executionStatement.BindNull(6);
        else executionStatement.BindText(6, endedAt->get<std::string>());
        executionStatement.BindText(7, TextValue(execution, "status"));
        executionStatement.Run();
    }

    Execute("DELETE FROM task_deferrals;");
    Statement deferralStatement(database_, "INSERT INTO task_deferrals(id, task_id, from_date, to_date, deferred_at) VALUES(?1, ?2, ?3, ?4, ?5);");
    for (const auto& deferral : ArrayOrEmpty(state, "taskDeferrals")) {
        deferralStatement.BindInteger(1, IntegerValue(deferral, "id"));
        deferralStatement.BindInteger(2, IntegerValue(deferral, "taskId"));
        deferralStatement.BindText(3, TextValue(deferral, "fromDate"));
        deferralStatement.BindText(4, TextValue(deferral, "toDate"));
        deferralStatement.BindText(5, TextValue(deferral, "deferredAt"));
        deferralStatement.Run();
    }

    Execute("UPDATE backlog_buckets SET is_deleted = 1;");
    Execute("DELETE FROM backlog_bucket_items;");
    Statement backlogBucketStatement(database_, "INSERT INTO backlog_buckets(id, name, sort_order, is_deleted, is_default) VALUES(?1, ?2, ?3, ?4, ?5) ON CONFLICT(id) DO UPDATE SET name = excluded.name, sort_order = excluded.sort_order, is_deleted = excluded.is_deleted, is_default = excluded.is_default;");
    Statement backlogItemStatement(database_, "INSERT OR REPLACE INTO backlog_bucket_items(task_id, bucket_id, sort_order) VALUES(?1, ?2, ?3);");
    std::int64_t bucketSortOrder = 0;
    for (const auto& bucket : backlogBuckets) {
        const auto bucketId = IntegerValue(bucket, "id");
        backlogBucketStatement.BindInteger(1, bucketId);
        backlogBucketStatement.BindText(2, TextValue(bucket, "name"));
        backlogBucketStatement.BindInteger(3, bucketSortOrder++);
        backlogBucketStatement.BindInteger(4, BooleanValue(bucket, "isDeleted") ? 1 : 0);
        backlogBucketStatement.BindInteger(5, BooleanValue(bucket, "isDefault") ? 1 : 0);
        backlogBucketStatement.Run();

        const auto taskIds = bucket.find("taskIds");
        if (taskIds == bucket.end() || !taskIds->is_array()) continue;
        std::int64_t itemSortOrder = 0;
        for (const auto& taskId : *taskIds) {
            if (!taskId.is_number_integer()) continue;
            backlogItemStatement.BindInteger(1, taskId.get<std::int64_t>());
            backlogItemStatement.BindInteger(2, bucketId);
            backlogItemStatement.BindInteger(3, itemSortOrder++);
            backlogItemStatement.Run();
        }
    }

    Execute("DELETE FROM task_backlog_moves;");
    Statement backlogMoveStatement(database_, "INSERT INTO task_backlog_moves(id, task_id, from_date, bucket_id, moved_at) VALUES(?1, ?2, ?3, ?4, ?5);");
    for (const auto& move : ArrayOrEmpty(state, "taskBacklogMoves")) {
        backlogMoveStatement.BindInteger(1, IntegerValue(move, "id"));
        backlogMoveStatement.BindInteger(2, IntegerValue(move, "taskId"));
        backlogMoveStatement.BindText(3, TextValue(move, "fromDate"));
        backlogMoveStatement.BindInteger(4, IntegerValue(move, "bucketId"));
        backlogMoveStatement.BindText(5, TextValue(move, "movedAt"));
        backlogMoveStatement.Run();
    }

    Execute("DELETE FROM routine_tags;");
    Statement routineTagStatement(database_, "INSERT OR IGNORE INTO routine_tags(routine_id, tag_id) VALUES(?1, ?2);");
    for (const auto& routine : routines) {
        const auto routineTags = routine.find("tags");
        if (routineTags == routine.end() || !routineTags->is_array()) continue;
        for (const auto& tag : *routineTags) {
            if (!tag.is_string()) continue;
            const auto found = tagIds.find(tag.get<std::string>());
            if (found == tagIds.end()) continue;
            routineTagStatement.BindInteger(1, IntegerValue(routine, "id"));
            routineTagStatement.BindInteger(2, found->second);
            routineTagStatement.Run();
        }
    }

    Execute("UPDATE task_sets SET is_deleted = 1;");
    Execute("UPDATE task_set_items SET is_deleted = 1;");
    Statement taskSetStatement(database_, "INSERT INTO task_sets(id, name, is_deleted) VALUES(?1, ?2, 0) ON CONFLICT(id) DO UPDATE SET name = excluded.name, is_deleted = 0;");
    Statement taskSetItemStatement(database_, "INSERT INTO task_set_items(id, task_set_id, name, project_id, priority_id, estimate_minutes, note, sort_order, fixed_start_time, trigger_action_json, no_screen_lock_interrupt, url, is_deleted) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 0) ON CONFLICT(id) DO UPDATE SET task_set_id = excluded.task_set_id, name = excluded.name, project_id = excluded.project_id, priority_id = excluded.priority_id, estimate_minutes = excluded.estimate_minutes, note = excluded.note, sort_order = excluded.sort_order, fixed_start_time = excluded.fixed_start_time, trigger_action_json = excluded.trigger_action_json, no_screen_lock_interrupt = excluded.no_screen_lock_interrupt, url = excluded.url, is_deleted = 0;");
    Statement clearTaskSetItemTagsStatement(database_, "DELETE FROM task_set_item_tags WHERE task_set_item_id = ?1;");
    Statement taskSetItemTagStatement(database_, "INSERT OR IGNORE INTO task_set_item_tags(task_set_item_id, tag_id) VALUES(?1, ?2);");
    for (const auto& taskSet : taskSets) {
        const auto taskSetId = IntegerValue(taskSet, "id");
        taskSetStatement.BindInteger(1, taskSetId);
        taskSetStatement.BindText(2, TextValue(taskSet, "name"));
        taskSetStatement.Run();
        std::int64_t sortOrder = 0;
        for (const auto& item : ArrayOrEmpty(taskSet, "tasks")) {
            const auto itemId = IntegerValue(item, "id");
            taskSetItemStatement.BindInteger(1, itemId);
            taskSetItemStatement.BindInteger(2, taskSetId);
            taskSetItemStatement.BindText(3, TextValue(item, "name"));
            taskSetItemStatement.BindInteger(4, IntegerValue(item, "projectId"));
            taskSetItemStatement.BindInteger(5, IntegerValue(item, "priorityId"));
            taskSetItemStatement.BindInteger(6, IntegerValue(item, "estimate"));
            taskSetItemStatement.BindText(7, TextValue(item, "note"));
            taskSetItemStatement.BindInteger(8, sortOrder++);
            taskSetItemStatement.BindOptionalText(9, item.value("fixedStartTime", Json()));
            BindOptionalJson(taskSetItemStatement, 10, item.value("triggerAction", Json()));
            taskSetItemStatement.BindInteger(11, BooleanValue(item, "noScreenLockInterrupt") ? 1 : 0);
            taskSetItemStatement.BindOptionalText(12, item.value("url", Json()));
            taskSetItemStatement.Run();

            clearTaskSetItemTagsStatement.BindInteger(1, itemId);
            clearTaskSetItemTagsStatement.Run();
            const auto itemTags = item.find("tags");
            if (itemTags == item.end() || !itemTags->is_array()) continue;
            for (const auto& tag : *itemTags) {
                if (!tag.is_string()) continue;
                const auto found = tagIds.find(tag.get<std::string>());
                if (found == tagIds.end()) continue;
                taskSetItemTagStatement.BindInteger(1, itemId);
                taskSetItemTagStatement.BindInteger(2, found->second);
                taskSetItemTagStatement.Run();
            }
        }
    }

    Execute("DELETE FROM calendar_day_settings;");
    const auto workplaceByDate = ObjectOrEmpty(state, "workplaceByDate");
    const auto plannedEndTimes = ObjectOrEmpty(state, "plannedEndTimes");
    std::unordered_map<std::string, std::int64_t> nonworkingDates;
    for (const auto& date : ArrayOrEmpty(state, "nonWorkingDates")) {
        if (date.is_string()) nonworkingDates[date.get<std::string>()] = 1;
    }
    std::unordered_map<std::string, bool> calendarDates;
    for (const auto& [date, value] : nonworkingDates) { static_cast<void>(value); calendarDates[date] = true; }
    for (const auto& [date, value] : workplaceByDate.items()) { static_cast<void>(value); calendarDates[date] = true; }
    for (const auto& [date, value] : plannedEndTimes.items()) { static_cast<void>(value); calendarDates[date] = true; }
    Statement calendarStatement(database_, "INSERT INTO calendar_day_settings(calendar_date, is_nonworking, workplace_id, planned_end_time) VALUES(?1, ?2, ?3, ?4);");
    for (const auto& [date, included] : calendarDates) {
        static_cast<void>(included);
        calendarStatement.BindText(1, date);
        calendarStatement.BindInteger(2, nonworkingDates.contains(date) ? 1 : 0);
        const auto workplace = workplaceByDate.find(date);
        if (workplace == workplaceByDate.end()) calendarStatement.BindNull(3);
        else BindOptionalForeignKey(calendarStatement, 3, *workplace, workplaceIds);
        const auto endTime = plannedEndTimes.find(date);
        if (endTime == plannedEndTimes.end() || !endTime->is_string()) calendarStatement.BindNull(4);
        else calendarStatement.BindText(4, endTime->get<std::string>());
        calendarStatement.Run();
    }

    Execute("UPDATE break_periods SET is_deleted = 1;");
    Statement breakStatement(database_, "INSERT INTO break_periods(id, name, start_time, end_time, repeats_daily, is_deleted) VALUES(?1, ?2, ?3, ?4, 1, 0) ON CONFLICT(id) DO UPDATE SET name = excluded.name, start_time = excluded.start_time, end_time = excluded.end_time, is_deleted = 0;");
    for (const auto& period : ArrayOrEmpty(state, "breakPeriods")) {
        breakStatement.BindInteger(1, IntegerValue(period, "id"));
        breakStatement.BindText(2, TextValue(period, "name"));
        breakStatement.BindText(3, TextValue(period, "startTime"));
        breakStatement.BindText(4, TextValue(period, "endTime"));
        breakStatement.Run();
    }

    const auto settings = state.find("settings");
    // 旧形式の状態（settingsオブジェクトを持たない）にも対応する。
    UpsertSettings(database_, settings != state.end() && settings->is_object() ? *settings : LegacySettingsFromState(state));
}

void AppStore::Vacuum() {
    Execute("VACUUM;");
}
