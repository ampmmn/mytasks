#pragma once

#include <filesystem>
#include <optional>
#include <string>
#include <vector>

namespace MyTasks {

struct CommandLineOptions final {
    std::optional<std::filesystem::path> databasePathOverride;
    bool addComment = false;
};

CommandLineOptions ParseCommandLine(const std::vector<std::wstring>& arguments, bool allowDatabasePath);

}
