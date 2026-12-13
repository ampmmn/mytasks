#pragma once

#include <string>
#include <vector>

#include "third_party/sqlite/sqlite3.h"

// タスクメモ検索用のFTS5トークナイザを接続へ登録する。
void RegisterNoteSearchTokenizer(sqlite3* database);

// ユーザー入力をFTS5のMATCH用クエリへ変換する。空の場合は空文字を返す。
std::string BuildNoteSearchMatchQuery(const std::string& keyword);
