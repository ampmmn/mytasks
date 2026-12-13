#include "note_search.h"

#include <new>
#include <stdexcept>
#include <string>
#include <vector>

namespace {

struct CodePoint final {
    unsigned int value = 0;
    int length = 1;
};

bool IsAsciiWord(unsigned char character) {
    return (character >= '0' && character <= '9')
        || (character >= 'A' && character <= 'Z')
        || (character >= 'a' && character <= 'z')
        || character == '_';
}

// 日本語の句読点や各種空白を区切りとして扱う。
bool IsSeparator(unsigned int value) {
    if (value <= 0x20 || value == 0x7f) return true;
    // 々・〆・〇は語の一部として扱う。
    if (value == 0x3005 || value == 0x3006 || value == 0x3007) return false;
    if (value == 0x00a0 || value == 0x1680 || value == 0x180e || value == 0x2028 || value == 0x2029 || value == 0x205f || value == 0xfeff) return true;
    if (value >= 0x2000 && value <= 0x206f) return true;
    if (value >= 0x2e00 && value <= 0x2e7f) return true;
    if (value >= 0x3000 && value <= 0x303f) return true;
    if (value == 0x30fb) return true;
    if (value >= 0xfe10 && value <= 0xfe1f) return true;
    if (value >= 0xfe30 && value <= 0xfe6f) return true;
    if (value >= 0xff01 && value <= 0xff20) return true;
    if (value >= 0xff3b && value <= 0xff40) return true;
    if (value >= 0xff5b && value <= 0xff65) return true;
    return false;
}

bool IsContinuation(unsigned char character) {
    return (character & 0xc0) == 0x80;
}

CodePoint DecodeUtf8(const char* text, int size) {
    const auto first = static_cast<unsigned char>(text[0]);
    if (first < 0x80) return {first, 1};
    if ((first & 0xe0) == 0xc0 && size >= 2 && IsContinuation(static_cast<unsigned char>(text[1]))) {
        return {((first & 0x1fu) << 6) | (static_cast<unsigned char>(text[1]) & 0x3fu), 2};
    }
    if ((first & 0xf0) == 0xe0 && size >= 3
        && IsContinuation(static_cast<unsigned char>(text[1]))
        && IsContinuation(static_cast<unsigned char>(text[2]))) {
        return {((first & 0x0fu) << 12)
                | ((static_cast<unsigned char>(text[1]) & 0x3fu) << 6)
                | (static_cast<unsigned char>(text[2]) & 0x3fu), 3};
    }
    if ((first & 0xf8) == 0xf0 && size >= 4
        && IsContinuation(static_cast<unsigned char>(text[1]))
        && IsContinuation(static_cast<unsigned char>(text[2]))
        && IsContinuation(static_cast<unsigned char>(text[3]))) {
        return {((first & 0x07u) << 18)
                | ((static_cast<unsigned char>(text[1]) & 0x3fu) << 12)
                | ((static_cast<unsigned char>(text[2]) & 0x3fu) << 6)
                | (static_cast<unsigned char>(text[3]) & 0x3fu), 4};
    }
    // 不正なバイトは区切りとして扱う。
    return {0xffffffffu, 1};
}

struct TokenizerHandle final {
    int unused = 0;
};

int CreateTokenizer(void*, const char**, int, Fts5Tokenizer** tokenizer) {
    auto* handle = new (std::nothrow) TokenizerHandle();
    if (!handle) return SQLITE_NOMEM;
    *tokenizer = reinterpret_cast<Fts5Tokenizer*>(handle);
    return SQLITE_OK;
}

void DeleteTokenizer(Fts5Tokenizer* tokenizer) {
    delete reinterpret_cast<TokenizerHandle*>(tokenizer);
}

int Tokenize(
    Fts5Tokenizer*,
    void* context,
    int flags,
    const char* text,
    int size,
    int (*emit)(void*, int, const char*, int, int, int)) {
    const bool isQuery = (flags & FTS5_TOKENIZE_QUERY) != 0;
    int index = 0;
    while (index < size) {
        const auto decoded = DecodeUtf8(text + index, size - index);
        if (IsAsciiWord(static_cast<unsigned char>(text[index]))) {
            const int start = index;
            std::string token;
            while (index < size && IsAsciiWord(static_cast<unsigned char>(text[index]))) {
                const unsigned char character = static_cast<unsigned char>(text[index]);
                token.push_back(static_cast<char>(character >= 'A' && character <= 'Z' ? character - 'A' + 'a' : character));
                ++index;
            }
            const int result = emit(context, 0, token.data(), static_cast<int>(token.size()), start, index);
            if (result != SQLITE_OK) return result;
            continue;
        }
        if (IsSeparator(decoded.value)) {
            index += decoded.length;
            continue;
        }

        std::vector<int> starts;
        std::vector<int> ends;
        while (index < size) {
            const auto current = DecodeUtf8(text + index, size - index);
            if (IsAsciiWord(static_cast<unsigned char>(text[index])) || IsSeparator(current.value)) break;
            starts.push_back(index);
            index += current.length;
            ends.push_back(index);
        }
        if (starts.empty()) {
            index += decoded.length;
            continue;
        }

        if (isQuery) {
            if (starts.size() == 1) {
                const int result = emit(context, 0, text + starts[0], ends[0] - starts[0], starts[0], ends[0]);
                if (result != SQLITE_OK) return result;
                continue;
            }
            // 文書側のバイグラムと同じ位置に並ぶよう、2文字単位で出力する。
            for (std::size_t position = 0; position + 1 < starts.size(); ++position) {
                const int start = starts[position];
                const int end = ends[position + 1];
                const int result = emit(context, 0, text + start, end - start, start, end);
                if (result != SQLITE_OK) return result;
            }
            continue;
        }

        // 文書側は2文字トークンと1文字トークンを同じ位置に出力し、1文字検索にも対応する。
        for (std::size_t position = 0; position < starts.size(); ++position) {
            if (position + 1 < starts.size()) {
                const int start = starts[position];
                const int end = ends[position + 1];
                const int result = emit(context, 0, text + start, end - start, start, end);
                if (result != SQLITE_OK) return result;
            }
            const int result = emit(
                context,
                position + 1 < starts.size() ? FTS5_TOKEN_COLOCATED : 0,
                text + starts[position],
                ends[position] - starts[position],
                starts[position],
                ends[position]);
            if (result != SQLITE_OK) return result;
        }
    }
    return SQLITE_OK;
}

void ReplaceFullWidthSpaces(std::string& value) {
    static const std::string fullWidthSpace = "\xe3\x80\x80";
    std::size_t position = 0;
    while ((position = value.find(fullWidthSpace, position)) != std::string::npos) {
        value.replace(position, fullWidthSpace.size(), " ");
        ++position;
    }
}

bool IsAsciiSpace(char character) {
    return character == ' ' || character == '\t' || character == '\r' || character == '\n' || character == '\f' || character == '\v';
}

bool HasSearchableCharacter(const std::string& token) {
    int index = 0;
    while (index < static_cast<int>(token.size())) {
        const auto decoded = DecodeUtf8(token.data() + index, static_cast<int>(token.size()) - index);
        if (IsAsciiWord(static_cast<unsigned char>(token[index])) || !IsSeparator(decoded.value)) return true;
        index += decoded.length;
    }
    return false;
}

}  // namespace

void RegisterNoteSearchTokenizer(sqlite3* database) {
    fts5_api* api = nullptr;
    sqlite3_stmt* statement = nullptr;
    if (sqlite3_prepare_v2(database, "SELECT fts5(?1);", -1, &statement, nullptr) != SQLITE_OK) {
        throw std::runtime_error(sqlite3_errmsg(database));
    }
    if (sqlite3_bind_pointer(statement, 1, &api, "fts5_api_ptr", nullptr) != SQLITE_OK) {
        const std::string message = sqlite3_errmsg(database);
        sqlite3_finalize(statement);
        throw std::runtime_error(message);
    }
    const int result = sqlite3_step(statement);
    sqlite3_finalize(statement);
    if (result != SQLITE_ROW || api == nullptr) {
        throw std::runtime_error("FTS5 APIを取得できませんでした。");
    }

    static fts5_tokenizer tokenizer{CreateTokenizer, DeleteTokenizer, Tokenize};
    if (api->xCreateTokenizer(api, "note_bigram", nullptr, &tokenizer, nullptr) != SQLITE_OK) {
        throw std::runtime_error("メモ検索用トークナイザを登録できませんでした。");
    }
}

std::string BuildNoteSearchMatchQuery(const std::string& keyword) {
    std::string normalized = keyword;
    ReplaceFullWidthSpaces(normalized);

    std::string query;
    std::string token;
    const auto flush = [&query, &token]() {
        if (token.empty() || !HasSearchableCharacter(token)) {
            token.clear();
            return;
        }
        if (!query.empty()) query.push_back(' ');
        query.push_back('"');
        for (const char character : token) {
            if (character == '"') query.push_back('"');
            query.push_back(character);
        }
        query.push_back('"');
        token.clear();
    };

    for (const char character : normalized) {
        if (IsAsciiSpace(character)) {
            flush();
            continue;
        }
        token.push_back(character);
    }
    flush();
    return query;
}
