#include "command_line.h"

#include <stdexcept>
#include <string_view>

namespace MyTasks {

CommandLineOptions ParseCommandLine(const std::vector<std::wstring>& arguments, bool allowDatabasePath) {
    CommandLineOptions options;
    for (std::size_t index = 1; index < arguments.size(); ++index) {
        const std::wstring_view argument(arguments[index]);
        if (argument == L"--add-comment") {
            if (options.addComment) throw std::runtime_error("--add-comment は一度だけ指定できます。");
            options.addComment = true;
            continue;
        }
        if (argument == L"--database-path") {
            if (options.databasePathOverride) throw std::runtime_error("--database-path は一度だけ指定できます。");
            if (index + 1 >= arguments.size()) throw std::runtime_error("--database-path の後にDBファイルの絶対パスを指定してください。");

            std::filesystem::path candidate(arguments[++index]);
            if (candidate.empty() || !candidate.is_absolute()) {
                throw std::runtime_error("--database-path にはDBファイルの絶対パスを指定してください。");
            }
            options.databasePathOverride = candidate.lexically_normal();
            continue;
        }
        throw std::runtime_error("未対応の起動オプションです。");
    }

    if (options.databasePathOverride && !allowDatabasePath) {
        throw std::runtime_error("--database-path はDebugビルドでのみ使用できます。");
    }
    if (options.databasePathOverride && options.addComment) {
        throw std::runtime_error("--add-comment と --database-path は同時に指定できません。");
    }
    return options;
}

}
