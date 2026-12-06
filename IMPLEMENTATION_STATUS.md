# 実装状況メモ

このファイルは、会話のコンテキスト圧縮後に作業を引き継ぐためのメモです。最新コミットを基点に、永続化APIと主要なタスク・設定・管理画面のWebView2確認まで完了しています。

## Git基点

- 現在の基点コミットは`86ec782`（`update`）。その親は`3ecb1b4`（`update`）、さらにその親は`d8306d4`（`update`）。
- `86ec782`までの永続化エラー処理・スキーマバージョン保護とテストはコミット済み。現在はSPEC照合で見つけたプロジェクト説明・ルーチンロードショートカットの未コミット変更がある。

## 目的と合意事項

- `SPEC.md`に基づき、Windows x64向けのC++アプリケーションを実装する。
- Debug／Releaseの64bit構成のみを提供する。exeの出力先は`dist/Debug/`と`dist/Release/`。
- WebView2を表示するC++ホストとループバックHTTPサーバーを同一プロセスに置く。
- ビルド済みHTML、CSS、JavaScriptをexeに埋め込む。実行環境にはWebView2 Runtimeが必要だが、exeには同梱しない。
- SQLiteデータベースは`%USERPROFILE%\.config\mytasks\data.sqlite3`に保存する。`~`は`%USERPROFILE%`を指す。
- SQLiteはC++からC APIを呼び出す。SQLite Amalgamationをコンパイルしてexeに静的リンクし、SQLite DLLは使わない。
- 直近のモックで追加した休憩時間機能を製品版にも含め、SQLiteに保存する。
- レポートの詳細実装は後回しでよい。
- 作業は段階的に進め、区切りごとに停止して状況を報告する。

## 完了した段階

第1段階として、単一exeのホスト・埋め込みフロントエンド・SQLiteの初期基盤を作成した。

- C++ソースと`src/mytasks.vcxproj`を`src/`に配置した。
- フロントエンドのソースを`src/frontend/`へ移動した。`mock/`にはブラウザー確認用の説明を残している。
- Viteのビルド後にリソーススクリプトを生成し、HTML/CSS/JavaScriptをexeへ埋め込む。
- C++アプリはループバック限定のHTTPサーバーを起動し、埋め込みファイルと状態APIを提供する。セッションヘッダーを確認し、別オリジンからのアクセスを拒否する。
- WebView2 Runtimeの存在を前提にウィンドウを作成する。外部ページへの遷移と標準コンテキストメニューを抑止し、ドラッグ＆ドロップを拒否する。
- 名前付きMutexによる多重起動抑止を追加した。
- SQLiteスキーマの初期化、`user_version = 1`、状態スナップショットと正規化テーブルの同一トランザクションでの保存を実装した。状態スナップショットは`app_state`に保存する。
- フロントエンドは起動時に`GET /api/state`で状態を読み、変更状態を`PUT /api/state`で保存する。データベースのVACUUM用APIも追加した。
- `SPEC.md`にWindows上の保存先と休憩時間の仕様・テーブルを反映した。
- ビルド・実行方法を`src/README.md`に記載した。

## 再開後の進捗

- 状態スナップショットとSQLite正規化テーブルの同期を確認し、タスク割当・実行履歴・延期履歴・カレンダー設定が更新前の古い行を残さないよう、保存トランザクション内で対象テーブルを状態全体から再構築するよう修正した。
- `tests/app_store_tests.cpp`と`tests/app_store_tests.vcxproj`を追加した。DBを閉じて再オープンする保存・読み戻し、タスク更新、設定、休憩時間、関連テーブルの古い行削除を確認する。
- 永続化テストは成功。`src/README.md`にテスト実行手順を記載し、`tests/obj/`を`.gitignore`へ追加した。
- 今回の変更後にDebug／Releaseアプリをビルドし、両方成功（警告0、エラー0）。Debugテスト実行ファイルもビルド・実行成功。
- C++ HTTPクライアントから状態APIを確認するテストを追加した。初回GETの空状態、PUTの204、GETの状態一致、セッションなしの403、サーバー再生成後の状態読み戻し、新セッションへの更新、古いセッションの403を確認する。
- Debug／Release構成のAppStore／HTTP APIテストをビルド・実行し成功した。HTTP APIテストはフロントエンドの`api.ts`が呼ぶ同一ルート・メソッド・ヘッダー形式を送信する。
- インストール済みWebView2 RuntimeでDebugアプリを起動し、UI Automationから設定画面へ遷移できること、保存先パス・優先度・休憩時間などの設定項目が表示されることを確認した。
- UIから一時的な作業場所を追加し、アプリを終了・再起動して設定画面をスクロールした後も項目が表示されることを確認した。画面外にある項目はUI Automationの検索対象に出ないため、スクロール後に読み戻しを確認する。
- UI確認前にユーザーDBとSHA-256を退避し、確認後にアプリを終了して元DBを復元した。復元後のハッシュは退避時と一致し、一時項目は保持されていない。退避ファイルも削除済み。
- Debugアプリでタスクを作成し、名称・見積時間を編集し、別のテストタスクを論理削除した。作業開始、中断、再開、完了を画面のショートカット操作で行い、実行履歴に中断・完了が表示されることを確認した。
- アプリ再起動後に編集済みの名称・15分の見積時間・完了状態・中断／完了履歴が読み戻され、論理削除したタスクは表示されないことを確認した。
- 今回もDBのSHA-256を退避し、UI確認後に元DBを復元した。復元後ハッシュは退避時と一致し、テストタスクは保持されていない。アプリは終了し、退避ファイルも削除済み。
- UIから当日分のテストタスクを作成し、`p`ショートカットで翌日に延期した。翌日の日付で通常タスクとして表示され、アプリ再起動後にも延期先で読み戻されることを確認した。
- 「完了・延期分を非表示」をオフにすると、延期元日の一覧に同じタスクと「12/7へ延期」の表示が現れ、延期履歴が確認できる。
- 今回のUI確認前にユーザーDBをSHA-256付きで退避し、確認後に復元した。復元後ハッシュは`025C6A7D14A7D51354FF5FCEB1E0E689780D1C844B4BE903E917C20FD4DE05B5`で退避時と一致。アプリ終了、SQLiteサイドカーファイルなし、一時退避ファイル削除済み。
- UIからテスト用プロジェクトを追加して名称変更し、タグと作業場所を追加した。ルーチンを追加してテスト用タグと作業場所を関連付け、カレンダーの`2026-12-08`を非稼働日にして同じ作業場所を設定した。
- アプリ再起動後、プロジェクト・タグ・作業場所・ルーチン・カレンダー設定が画面に読み戻されることを確認した。SQLiteも読み取り専用で確認し、`projects`、`tags`、`workplaces`、`routine_templates`、`routine_tags`、`calendar_day_settings`の各行・関連ID・名前・非稼働フラグが一致した。
- 今回のUI確認前にもユーザーDBをSHA-256付きで退避し、検証後に元DBを復元した。復元後ハッシュは`025C6A7D14A7D51354FF5FCEB1E0E689780D1C844B4BE903E917C20FD4DE05B5`で退避時と一致。アプリ終了、SQLiteサイドカーファイルなし、一時退避ファイル削除済み。
- 見積60分のテストタスクを作り、休憩時間`15:32–15:52`を追加後、`15:35–15:55`へ編集した。再起動後も編集値が読み戻され、作業見込が休憩分20分延びることを確認した。休憩時間を削除すると見込終了が20分戻った。
- SQLiteでは削除した休憩時間が`break_periods.is_deleted = 1`として保持され、タスク見積60分と一致することを確認した。`PRAGMA integrity_check`は`ok`。設定画面からVACUUMを実行し、完了メッセージを確認した。
- 検証後にユーザーDBを退避状態へ復元した。復元後SHA-256は`025C6A7D14A7D51354FF5FCEB1E0E689780D1C844B4BE903E917C20FD4DE05B5`で退避時と一致。アプリ終了、SQLiteサイドカーファイルなし、一時退避ファイル削除済み。
- 続けてDebugアプリをビルドし、警告0・エラー0で成功した。プロジェクトを終了状態にしてから再開し、SQLiteの`projects.is_ended = 0`を確認した。
- 一時タグと作業場所を追加後に削除し、削除済み一覧から復元した。SQLiteの`tags.is_deleted = 0`と`workplaces.is_deleted = 0`を確認した。
- 日付条件を「特定の曜日」（月曜日）に、非稼働日ポリシーを「翌稼働日に延期」にした一時ルーチンを追加した。SQLiteの`date_rule_json = {"type":"weekday","weekday":1}`と`nonworking_policy = "next"`を確認した。
- カレンダー一括入力でコメント行と`2026-12-24`を入力し、その日が非稼働日として反映された。SQLiteの`calendar_day_settings`で`is_nonworking = 1`を確認した。`PRAGMA integrity_check`は`ok`。
- この検証後もユーザーDBを退避状態へ復元し、SHA-256は`025C6A7D14A7D51354FF5FCEB1E0E689780D1C844B4BE903E917C20FD4DE05B5`で一致。アプリ終了、サイドカーファイルなし、一時退避ファイル削除済み。
- 隔離DBで不正な保存JSONを読み込んだ場合、状態APIがHTTP 500を返すことを確認した。存在しない親ディレクトリのDBを開いた場合も、AppStoreが例外で失敗を通知した。
- 外部キー違反となる状態保存が失敗し、HTTP 500を返すこと、トランザクションのロールバック後も直前のスナップショットが保たれることを確認した。
- `user_version = 0`の空DBがトランザクション内でスキーマバージョン1へ初期化されることを確認した。未対応の`user_version = 2`は開く前に拒否し、バージョン値と既存データが変更されないようにした。
- HTTP APIテストで最後の状態保存が204で完了した直後にサーバーを停止し、再生成後にその状態が読み戻されることを確認した。
- SPEC照合でプロジェクト説明が管理画面になく、SQLite同期でも空文字に固定されていた点を確認した。プロジェクトの追加・編集・表示、状態スナップショット互換、`projects.description`への保存を実装した。
- SPECのキーボード仕様では製品版がCtrl+L、ブラウザー用モックがAlt+Lだが、従来は両方Alt+Lだった。アプリ実行時の検出状態に応じてショートカット、ボタンのヒント、ヘルプ表示を切り替えるようにした。

## 主要ファイル

- `SPEC.md`: 機能・データ保存仕様。レポート詳細は未確定。
- `src/mytasks.vcxproj`: x64 Debug／ReleaseのVisual C++プロジェクト。出力先は`dist/$(Configuration)/`。
- `src/main.cpp`: Win32ウィンドウ、WebView2、単一起動制御。
- `src/http_server.h`, `src/http_server.cpp`: ループバックHTTPサーバー、埋め込み資源配信、状態API。
- `src/app_store.h`, `src/app_store.cpp`: SQLiteスキーマ、状態の保存、正規化テーブルとの同期。
- `src/frontend/src/App.tsx`: メイン画面、各機能の状態と永続化接続。
- `src/frontend/src/api.ts`: フロントエンドからローカルサーバーへのAPI。
- `src/frontend/src/AppSettingsView.tsx`: アプリ設定、休憩時間・データベース保守UI。
- `src/frontend/build-resources.mjs`: Vite成果物からexe用リソース定義を生成する。
- `src/third_party/README.md`: 含めた第三者依存物と版の記録。
- `.gitignore`: ビルド出力、生成リソース、npmキャッシュを除外する。
- `tests/app_store_tests.cpp`, `tests/app_store_tests.vcxproj`: AppStoreの永続化、HTTP状態API、セッション再生成の統合テスト。

## 依存物

- SQLite Amalgamation 3.54.1: `src/third_party/sqlite/`。公式SQLite配布物。`sqlite3.c`をCとしてコンパイルし、`sqlite3.h`を利用する。
- nlohmann/json 3.11.3: `src/third_party/nlohmann/`。単一ヘッダー版とMITライセンスを含む。
- Microsoft.Web.WebView2 NuGet 1.0.2903.40由来のx64用ヘッダーと`WebView2LoaderStatic.lib`: `src/third_party/webview2/`。ライセンス／通知を含む。静的ローダーはexeにリンクし、WebView2 Runtimeは外部依存。

## ビルド・確認結果

リポジトリルートで、Visual Studio 2022のDeveloper PowerShellを使う。

```powershell
npm.cmd ci --prefix src/frontend
msbuild src/mytasks.vcxproj /p:Configuration=Debug /p:Platform=x64
msbuild src/mytasks.vcxproj /p:Configuration=Release /p:Platform=x64
```

この段階では以下を確認済み。

- DebugとReleaseの両ビルドが成功し、`dist/Debug/mytasks.exe`と`dist/Release/mytasks.exe`が生成された。
- Release exeを起動し、WebView2子プロセスを確認した。
- ループバックサーバーから埋め込みHTMLとJavaScriptがHTTP 200で返ること、セッションなしの状態APIが403で拒否されることを確認した。
- データベースが`%USERPROFILE%\.config\mytasks\data.sqlite3`に作成され、`user_version = 1`と初回スナップショットを確認した。
- 初回DBにはプロジェクト1件、優先度3件、作業場所2件があり、タスクと休憩時間は0件。
- 2つ目のプロセスが終了する多重起動抑止を確認した。
- `dumpbin`でexeがx64であること、SQLite DLLやWebView2Loader DLLの動的依存がないことを確認した。OS標準DLLへの依存はある。
- `git diff --check`が成功した。
- 再開後に`msbuild tests/app_store_tests.vcxproj /p:Configuration=Debug /p:Platform=x64`と`dist/tests/app_store_tests.exe`が成功した。テストは状態の再読み込みと、変更・削除後のタスク割当、実行履歴、延期履歴、カレンダー設定、設定値、休憩時間を確認する。
- 再開後にDebug／Release両アプリのビルドが成功した（警告0、エラー0）。
- HTTP APIテストのDebug／Releaseビルドと実行が成功した（各警告0、エラー0）。
- DebugアプリのWebView2画面で設定表示・作業場所の追加・再起動後の読み戻しを確認した。ユーザーDBを退避状態へ戻し、SHA-256一致を確認した。
- DebugアプリのWebView2画面でタスク作成・編集・論理削除、開始／中断／再開／完了、実行履歴の表示を確認した。再起動後の編集内容・完了状態・履歴の読み戻しと、論理削除項目の非表示も確認し、DBを退避時と同じSHA-256の状態へ復元した。
- Debugアプリでタスクを翌日に延期し、翌日側への表示・再起動後の復元、延期元日の「12/7へ延期」履歴表示を確認した。検証後はユーザーDBを退避時と同じSHA-256の状態へ復元した。
- Debugアプリでプロジェクト追加・名称変更、タグ・作業場所追加、ルーチン追加・タグ／場所との関連、カレンダーの日別非稼働日・作業場所を確認した。再起動後の画面表示とSQLite正規化テーブルの関連を確認し、ユーザーDBを退避時と同じSHA-256の状態へ復元した。
- Debugアプリで休憩時間の追加・編集・削除、再起動後の読み戻し、見込時刻への20分の反映と削除後の戻り、VACUUM完了を確認した。SQLite整合性検査は`ok`。ユーザーDBは退避時と同じSHA-256の状態へ復元した。
- AppStore／HTTP APIテストにDBオープン失敗、不正な保存JSON、保存トランザクション失敗時のロールバック、スキーマバージョン初期化・将来版拒否、終了直前保存後の再読込を追加した。
- 変更後にDebug／Releaseアプリをビルドし、警告0・エラー0で成功した。Debug／ReleaseのAppStore／HTTP APIテストもビルド・実行成功した。
- プロジェクト説明を追加後、Debug／Releaseアプリをビルドし、各警告0・エラー0で成功した。TypeScriptビルドも両構成で成功した。AppStoreテストで`projects.description`の保存を確認した。

## 未完了・次段階候補

引き続き一度に全機能へ広げず、次のように機能単位で確認する。

1. 完了: プロジェクトの終了／再開、タグ・作業場所の削除／復元、ルーチンの日付条件・非稼働日ポリシー、カレンダー一括設定とSQLite整合を確認した。
2. 完了: DBオープン／保存エラー、不正な状態JSON、user_version 0から1への初期化と未対応将来版の拒否、サーバー停止直前の保存と再読込をテストした。
3. 完了: SPECに明記されたプロジェクト説明と、製品版Ctrl+L／モック版Alt+Lの違いを実装した。次段階では残りの画面・データ仕様を引き続き照合する。レポート詳細は仕様が固まるまで後回し。

## 作業ツリー

`86ec782`までコミット済み。現在の未コミット変更はプロジェクト説明のUI・永続化、ルーチンロードの製品版ショートカット切り替え、および本状況メモ。ユーザーが配置したルートの`opencode.json`は未追跡ファイルとして保持しており、変更していない。直近のAppStoreテストは隔離用一時DBのみで実行した。ユーザーDBは変更していない。作業再開時は必ず最新のGit状態と差分を確認すること。
