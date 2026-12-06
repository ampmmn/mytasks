#pragma once

#include <filesystem>
#include <optional>
#include <string>

#include "third_party/nlohmann/json.hpp"
#include "third_party/sqlite/sqlite3.h"

class AppStore final {
public:
    explicit AppStore(const std::filesystem::path& databasePath);
    ~AppStore();

    AppStore(const AppStore&) = delete;
    AppStore& operator=(const AppStore&) = delete;

    std::optional<nlohmann::json> LoadState();
    void SaveState(const nlohmann::json& state);
    void Vacuum();

private:
    void InitializeSchema();
    void SynchronizeNormalizedTables(const nlohmann::json& state);
    void Execute(const char* sql);

    sqlite3* database_ = nullptr;
};
