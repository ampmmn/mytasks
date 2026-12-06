#pragma once

#include <atomic>
#include <filesystem>
#include <string>
#include <thread>

#include <winsock2.h>

#include "app_store.h"

class HttpServer final {
public:
    HttpServer(AppStore& store, std::filesystem::path databasePath);
    ~HttpServer();

    HttpServer(const HttpServer&) = delete;
    HttpServer& operator=(const HttpServer&) = delete;

    bool Start();
    void Stop();
    std::wstring StartUrl() const;
    std::wstring Origin() const;

private:
    void Run();
    void HandleClient(SOCKET client);

    AppStore& store_;
    std::filesystem::path databasePath_;
    SOCKET listeningSocket_ = INVALID_SOCKET;
    std::atomic<bool> stopping_ = false;
    std::thread worker_;
    unsigned short port_ = 0;
    std::string sessionToken_;
};
