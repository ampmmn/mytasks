#pragma once

#include <filesystem>
#include <cstdint>
#include <optional>
#include <string>
#include <vector>

#include "third_party/nlohmann/json.hpp"
#include "third_party/sqlite/sqlite3.h"

class AppStore final {
public:
    struct WindowPlacement final {
        int left = 0;
        int top = 0;
        int right = 0;
        int bottom = 0;
        bool maximized = false;

        bool operator==(const WindowPlacement&) const = default;
    };

    explicit AppStore(const std::filesystem::path& databasePath);
    ~AppStore();

    AppStore(const AppStore&) = delete;
    AppStore& operator=(const AppStore&) = delete;

    struct TaskTriggerAction final {
        bool taskFound = false;
        std::optional<nlohmann::json> action;
        std::optional<std::string> url;
    };

    std::optional<nlohmann::json> LoadState();
    nlohmann::json LoadSettings();
    std::vector<std::int64_t> SearchTaskNoteIds(const std::string& keyword);
    void SaveState(const nlohmann::json& state);
    TaskTriggerAction LoadTaskTriggerAction(std::int64_t taskId);
    std::int64_t StartApplicationSession();
    void EndApplicationSession(std::int64_t sessionId);
    nlohmann::json LoadApplicationSessions();
    std::optional<WindowPlacement> LoadWindowPlacement();
    void SaveWindowPlacement(const WindowPlacement& placement);
    void Vacuum();

private:
    void InitializeSchema();
    void SynchronizeNormalizedTables(const nlohmann::json& state);
    void Execute(const char* sql);

    sqlite3* database_ = nullptr;
};
