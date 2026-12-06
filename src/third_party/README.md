# サードパーティー依存物

- `sqlite/` はSQLite Amalgamation 3.54.1を公式サイトから取得したものです。`sqlite3.c`をCソースとしてコンパイルし、`sqlite3.h`をC++側から使用します。SQLiteはパブリックドメインです。
- `nlohmann/` はnlohmann/json 3.11.3の単一ヘッダー版です。MITライセンスを`nlohmann/LICENSE.txt`に含めています。
- `webview2/` はMicrosoft.Web.WebView2 NuGetパッケージ1.0.2903.40からx64用ヘッダーと静的ローダーライブラリを配置したものです。`WebView2LoaderStatic.lib`はexeに静的リンクし、WebView2 Runtime自体は実行環境に別途必要です。ライセンスと通知を`webview2/`に含めています。
