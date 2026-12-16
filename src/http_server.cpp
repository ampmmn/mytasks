#include "http_server.h"

#include <algorithm>
#include <array>
#include <cctype>
#include <cstdint>
#include <optional>
#include <random>
#include <sstream>
#include <stdexcept>
#include <string_view>
#include <unordered_map>

#include "generated/frontend_resources.h"
#include "note_search.h"
#include "trigger_action.h"

namespace {

constexpr std::size_t kMaximumRequestBytes = 32 * 1024 * 1024;

struct HttpRequest {
    std::string method;
    std::string target;
    std::unordered_map<std::string, std::string> headers;
    std::string body;
};

std::string Lowercase(std::string value) {
    std::transform(value.begin(), value.end(), value.begin(), [](unsigned char character) {
        return static_cast<char>(std::tolower(character));
    });
    return value;
}

std::string Trim(std::string value) {
    const auto first = value.find_first_not_of(" \t\r\n");
    if (first == std::string::npos) return {};
    const auto last = value.find_last_not_of(" \t\r\n");
    return value.substr(first, last - first + 1);
}

bool SendAll(SOCKET socket, const char* data, std::size_t length) {
    while (length > 0) {
        const int sent = send(socket, data, static_cast<int>(std::min<std::size_t>(length, INT_MAX)), 0);
        if (sent == SOCKET_ERROR || sent == 0) return false;
        data += sent;
        length -= static_cast<std::size_t>(sent);
    }
    return true;
}

void SendResponse(SOCKET socket, int status, std::string_view statusText, std::string_view contentType, const std::string& body) {
    std::ostringstream header;
    header << "HTTP/1.1 " << status << ' ' << statusText << "\r\n"
        << "Content-Type: " << contentType << "\r\n"
        << "Content-Length: " << body.size() << "\r\n"
        << "Connection: close\r\n"
        << "Cache-Control: no-store\r\n"
        << "X-Content-Type-Options: nosniff\r\n"
        << "X-MyTasks-Server: 1\r\n"
        << "Referrer-Policy: no-referrer\r\n"
        << "Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'\r\n"
        << "X-Frame-Options: DENY\r\n\r\n";
    const std::string responseHeader = header.str();
    SendAll(socket, responseHeader.data(), responseHeader.size());
    if (!body.empty()) SendAll(socket, body.data(), body.size());
}

std::string ReadRequest(SOCKET socket) {
    std::string request;
    std::array<char, 8192> buffer{};
    std::size_t expectedBytes = 0;

    while (request.size() < kMaximumRequestBytes) {
        const int received = recv(socket, buffer.data(), static_cast<int>(buffer.size()), 0);
        if (received == SOCKET_ERROR || received == 0) break;
        request.append(buffer.data(), static_cast<std::size_t>(received));

        const auto headerEnd = request.find("\r\n\r\n");
        if (headerEnd != std::string::npos && expectedBytes == 0) {
            const auto lengthHeader = Lowercase(request.substr(0, headerEnd)).find("\r\ncontent-length:");
            if (lengthHeader == std::string::npos) {
                expectedBytes = headerEnd + 4;
            } else {
                const auto valueStart = lengthHeader + std::string("\r\ncontent-length:").size();
                const auto valueEnd = request.find("\r\n", valueStart);
                const auto value = Trim(request.substr(valueStart, valueEnd - valueStart));
                const auto contentLength = std::stoull(value);
                if (contentLength > kMaximumRequestBytes - headerEnd - 4) return {};
                expectedBytes = headerEnd + 4 + static_cast<std::size_t>(contentLength);
            }
        }
        if (expectedBytes > 0 && request.size() >= expectedBytes) break;
    }

    if (expectedBytes == 0 || request.size() < expectedBytes) return {};
    request.resize(expectedBytes);
    return request;
}

HttpRequest ParseRequest(const std::string& raw) {
    HttpRequest request;
    const auto headerEnd = raw.find("\r\n\r\n");
    if (headerEnd == std::string::npos) return request;

    std::istringstream headers(raw.substr(0, headerEnd));
    std::string line;
    if (!std::getline(headers, line)) return request;
    std::istringstream firstLine(line);
    firstLine >> request.method >> request.target;
    while (std::getline(headers, line)) {
        const auto separator = line.find(':');
        if (separator == std::string::npos) continue;
        request.headers[Lowercase(Trim(line.substr(0, separator)))] = Trim(line.substr(separator + 1));
    }
    request.body = raw.substr(headerEnd + 4);
    return request;
}

std::string UrlPath(std::string target) {
    const auto query = target.find('?');
    if (query != std::string::npos) target.resize(query);
    return target.empty() ? "/" : target;
}

std::string JsonError(const std::string& message) {
    return nlohmann::json{{"error", message}}.dump();
}

bool HasValidSession(const HttpRequest& request, const std::string& sessionToken) {
    const auto token = request.headers.find("x-mytasks-session");
    return token != request.headers.end() && token->second == sessionToken;
}

std::optional<std::int64_t> TaskIdFromTaskActionPath(const std::string& path, std::string_view suffix) {
    constexpr std::string_view prefix = "/api/tasks/";
    if (!path.starts_with(prefix) || !path.ends_with(suffix)) return std::nullopt;

    const auto idText = path.substr(prefix.size(), path.size() - prefix.size() - suffix.size());
    if (idText.empty()) return std::nullopt;
    for (const unsigned char character : idText) {
        if (!std::isdigit(character)) return std::nullopt;
    }
    try {
        return std::stoll(idText);
    } catch (const std::exception&) {
        return std::nullopt;
    }
}

std::string CreateSessionToken() {
    std::random_device random;
    std::uniform_int_distribution<unsigned int> distribution(0, 255);
    constexpr char digits[] = "0123456789abcdef";
    std::string token;
    token.reserve(48);
    for (int index = 0; index < 24; ++index) {
        const auto value = distribution(random);
        token.push_back(digits[value >> 4]);
        token.push_back(digits[value & 0x0f]);
    }
    return token;
}

std::string PathToUtf8(const std::filesystem::path& path) {
    const auto widePath = path.wstring();
    const int size = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, widePath.c_str(), static_cast<int>(widePath.size()), nullptr, 0, nullptr, nullptr);
    if (size <= 0) throw std::runtime_error("データベースパスをUTF-8へ変換できませんでした。");
    std::string result(static_cast<std::size_t>(size), '\0');
    WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, widePath.c_str(), static_cast<int>(widePath.size()), result.data(), size, nullptr, nullptr);
    return result;
}

} 

HttpServer::HttpServer(AppStore& store, std::filesystem::path databasePath)
    : store_(store), databasePath_(std::move(databasePath)), sessionToken_(CreateSessionToken()) {
}

HttpServer::~HttpServer() {
    Stop();
}

bool HttpServer::Start() {
    listeningSocket_ = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (listeningSocket_ == INVALID_SOCKET) return false;

    BOOL exclusive = TRUE;
    setsockopt(listeningSocket_, SOL_SOCKET, SO_EXCLUSIVEADDRUSE, reinterpret_cast<const char*>(&exclusive), sizeof(exclusive));

    sockaddr_in address{};
    address.sin_family = AF_INET;
    address.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    address.sin_port = 0;
    if (bind(listeningSocket_, reinterpret_cast<const sockaddr*>(&address), sizeof(address)) == SOCKET_ERROR || listen(listeningSocket_, SOMAXCONN) == SOCKET_ERROR) {
        closesocket(listeningSocket_);
        listeningSocket_ = INVALID_SOCKET;
        return false;
    }

    int addressLength = sizeof(address);
    if (getsockname(listeningSocket_, reinterpret_cast<sockaddr*>(&address), &addressLength) == SOCKET_ERROR) {
        closesocket(listeningSocket_);
        listeningSocket_ = INVALID_SOCKET;
        return false;
    }

    port_ = ntohs(address.sin_port);
    stopping_ = false;
    worker_ = std::thread(&HttpServer::Run, this);
    return true;
}

void HttpServer::Stop() {
    stopping_ = true;
    if (listeningSocket_ != INVALID_SOCKET) {
        shutdown(listeningSocket_, SD_BOTH);
        closesocket(listeningSocket_);
        listeningSocket_ = INVALID_SOCKET;
    }
    if (worker_.joinable()) worker_.join();
}

std::wstring HttpServer::StartUrl() const {
    return L"http://127.0.0.1:" + std::to_wstring(port_) + L"/?session=" + std::wstring(sessionToken_.begin(), sessionToken_.end());
}

std::wstring HttpServer::Origin() const {
    return L"http://127.0.0.1:" + std::to_wstring(port_);
}

void HttpServer::Run() {
    while (!stopping_) {
        const SOCKET client = accept(listeningSocket_, nullptr, nullptr);
        if (client == INVALID_SOCKET) {
            if (stopping_) break;
            continue;
        }

        DWORD timeoutMilliseconds = 5000;
        setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, reinterpret_cast<const char*>(&timeoutMilliseconds), sizeof(timeoutMilliseconds));
        HandleClient(client);
        shutdown(client, SD_BOTH);
        closesocket(client);
    }
}

void HttpServer::HandleClient(SOCKET client) {
    try {
        const auto raw = ReadRequest(client);
        if (raw.empty()) {
            SendResponse(client, 400, "Bad Request", "application/json; charset=utf-8", JsonError("不正なHTTPリクエストです。"));
            return;
        }

        const auto request = ParseRequest(raw);
        const auto host = request.headers.find("host");
        const auto expectedHost = "127.0.0.1:" + std::to_string(port_);
        if (host == request.headers.end() || Lowercase(host->second) != Lowercase(expectedHost)) {
            SendResponse(client, 403, "Forbidden", "application/json; charset=utf-8", JsonError("許可されていない接続先です。"));
            return;
        }

        const auto origin = request.headers.find("origin");
        if (origin != request.headers.end()) {
            const auto expectedOrigin = "http://127.0.0.1:" + std::to_string(port_);
            if (origin->second != expectedOrigin) {
                SendResponse(client, 403, "Forbidden", "application/json; charset=utf-8", JsonError("許可されていないオリジンです。"));
                return;
            }
        }

        const auto path = UrlPath(request.target);
        if (path == "/api/state" && request.method == "GET") {
            if (!HasValidSession(request, sessionToken_)) {
                SendResponse(client, 403, "Forbidden", "application/json; charset=utf-8", JsonError("セッションが無効です。"));
                return;
            }
            const auto state = store_.LoadState();
            const auto body = nlohmann::json{
                {"state", state ? *state : nlohmann::json(nullptr)},
                {"settings", store_.LoadSettings()},
                {"databasePath", PathToUtf8(databasePath_)},
                {"applicationSessions", store_.LoadApplicationSessions()},
            }.dump();
            SendResponse(client, 200, "OK", "application/json; charset=utf-8", body);
            return;
        }

        if (path == "/api/state" && request.method == "PUT") {
            if (!HasValidSession(request, sessionToken_)) {
                SendResponse(client, 403, "Forbidden", "application/json; charset=utf-8", JsonError("セッションが無効です。"));
                return;
            }
            const auto state = nlohmann::json::parse(request.body);
            if (!state.is_object()) {
                SendResponse(client, 400, "Bad Request", "application/json; charset=utf-8", JsonError("保存データの形式が不正です。"));
                return;
            }
            store_.SaveState(state);
            SendResponse(client, 204, "No Content", "application/json; charset=utf-8", {});
            return;
        }

        if (path == "/api/vacuum" && request.method == "POST") {
            if (!HasValidSession(request, sessionToken_)) {
                SendResponse(client, 403, "Forbidden", "application/json; charset=utf-8", JsonError("セッションが無効です。"));
                return;
            }
            store_.Vacuum();
            SendResponse(client, 204, "No Content", "application/json; charset=utf-8", {});
            return;
        }

        if (path == "/api/tasks/note-search" && request.method == "POST") {
            if (request.body.size() > 8 * 1024) {
                SendResponse(client, 413, "Payload Too Large", "application/json; charset=utf-8", JsonError("リクエストが大きすぎます。"));
                return;
            }
            if (!HasValidSession(request, sessionToken_)) {
                SendResponse(client, 403, "Forbidden", "application/json; charset=utf-8", JsonError("セッションが無効です。"));
                return;
            }
            const auto body = nlohmann::json::parse(request.body, nullptr, false);
            if (!body.is_object()) {
                SendResponse(client, 400, "Bad Request", "application/json; charset=utf-8", JsonError("検索条件の形式が不正です。"));
                return;
            }
            const auto keywordField = body.find("keyword");
            if (keywordField == body.end() || !keywordField->is_string()) {
                SendResponse(client, 400, "Bad Request", "application/json; charset=utf-8", JsonError("キーワードを指定してください。"));
                return;
            }
            const auto keyword = keywordField->get<std::string>();
            if (keyword.size() > 4096) {
                SendResponse(client, 400, "Bad Request", "application/json; charset=utf-8", JsonError("キーワードが長すぎます。"));
                return;
            }
            if (BuildNoteSearchMatchQuery(keyword).empty()) {
                SendResponse(client, 400, "Bad Request", "application/json; charset=utf-8", JsonError("キーワードを入力してください。"));
                return;
            }
            const auto taskIds = store_.SearchTaskNoteIds(keyword);
            const auto responseBody = nlohmann::json{{"taskIds", taskIds}}.dump();
            SendResponse(client, 200, "OK", "application/json; charset=utf-8", responseBody);
            return;
        }

        if (request.method == "POST" && path.starts_with("/api/tasks/") && path.ends_with("/trigger")) {
            if (request.body.size() > 64 * 1024) {
                SendResponse(client, 413, "Payload Too Large", "application/json; charset=utf-8", JsonError("リクエストが大きすぎます。"));
                return;
            }
            if (!HasValidSession(request, sessionToken_)) {
                SendResponse(client, 403, "Forbidden", "application/json; charset=utf-8", JsonError("セッションが無効です。"));
                return;
            }
            const auto taskId = TaskIdFromTaskActionPath(path, "/trigger");
            if (!taskId) {
                SendResponse(client, 400, "Bad Request", "application/json; charset=utf-8", JsonError("タスクIDが不正です。"));
                return;
            }
            const auto taskAction = store_.LoadTaskTriggerAction(*taskId);
            if (!taskAction.taskFound) {
                SendResponse(client, 404, "Not Found", "application/json; charset=utf-8", JsonError("タスクが見つかりません。"));
                return;
            }
            if (!taskAction.action) {
                SendResponse(client, 204, "No Content", "application/json; charset=utf-8", {});
                return;
            }
            if (const auto error = trigger_action::Validate(*taskAction.action, taskAction.url)) {
                SendResponse(client, 400, "Bad Request", "application/json; charset=utf-8", JsonError(*error));
                return;
            }
            if (const auto error = trigger_action::Execute(*taskAction.action, taskAction.url)) {
                SendResponse(client, 500, "Internal Server Error", "application/json; charset=utf-8", JsonError(*error));
                return;
            }
            SendResponse(client, 204, "No Content", "application/json; charset=utf-8", {});
            return;
        }

        if (request.method == "POST" && path.starts_with("/api/tasks/") && path.ends_with("/open-url")) {
            if (request.body.size() > 64 * 1024) {
                SendResponse(client, 413, "Payload Too Large", "application/json; charset=utf-8", JsonError("リクエストが大きすぎます。"));
                return;
            }
            if (!HasValidSession(request, sessionToken_)) {
                SendResponse(client, 403, "Forbidden", "application/json; charset=utf-8", JsonError("セッションが無効です。"));
                return;
            }
            const auto taskId = TaskIdFromTaskActionPath(path, "/open-url");
            if (!taskId) {
                SendResponse(client, 400, "Bad Request", "application/json; charset=utf-8", JsonError("タスクIDが不正です。"));
                return;
            }
            const auto taskInfo = store_.LoadTaskTriggerAction(*taskId);
            if (!taskInfo.taskFound) {
                SendResponse(client, 404, "Not Found", "application/json; charset=utf-8", JsonError("タスクが見つかりません。"));
                return;
            }
            if (!taskInfo.url || taskInfo.url->empty()) {
                SendResponse(client, 204, "No Content", "application/json; charset=utf-8", {});
                return;
            }
            const auto action = nlohmann::json{{"type", "url"}};
            if (const auto error = trigger_action::Validate(action, taskInfo.url)) {
                SendResponse(client, 400, "Bad Request", "application/json; charset=utf-8", JsonError(*error));
                return;
            }
            if (const auto error = trigger_action::Execute(action, taskInfo.url)) {
                SendResponse(client, 500, "Internal Server Error", "application/json; charset=utf-8", JsonError(*error));
                return;
            }
            SendResponse(client, 204, "No Content", "application/json; charset=utf-8", {});
            return;
        }

        if (request.method == "GET") {
            for (std::size_t index = 0; index < kEmbeddedFrontendResourceCount; ++index) {
                const auto& resource = kEmbeddedFrontendResources[index];
                if (path != resource.path) continue;
                const auto resourceHandle = FindResourceW(nullptr, MAKEINTRESOURCEW(resource.id), RT_RCDATA);
                if (!resourceHandle) break;
                const auto loadedResource = LoadResource(nullptr, resourceHandle);
                const auto resourceSize = SizeofResource(nullptr, resourceHandle);
                const auto* bytes = static_cast<const char*>(LockResource(loadedResource));
                if (!bytes) break;
                const std::string body(bytes, resourceSize);
                SendResponse(client, 200, "OK", resource.contentType, body);
                return;
            }
            SendResponse(client, 404, "Not Found", "text/plain; charset=utf-8", "Not Found");
            return;
        }

        SendResponse(client, 405, "Method Not Allowed", "application/json; charset=utf-8", JsonError("許可されていないHTTPメソッドです。"));
    } catch (const std::exception& error) {
        SendResponse(client, 500, "Internal Server Error", "application/json; charset=utf-8", JsonError(error.what()));
    }
}
