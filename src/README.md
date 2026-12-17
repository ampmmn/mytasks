# C++アプリケーション

## ビルド

Visual Studio 2022のDeveloper PowerShellで、MSVC x64ツールセットとWindows SDK 10.0.26100.0、Node.js/npmを使用します。リポジトリのルートで一度フロントエンドの依存関係を復元し、MSBuildを実行してください。

```powershell
npm.cmd ci --prefix src/frontend
msbuild src/mytasks.vcxproj /p:Configuration=Debug /p:Platform=x64
msbuild src/mytasks.vcxproj /p:Configuration=Release /p:Platform=x64
```

ビルド時にViteがHTML/CSS/JavaScriptを生成し、リソーススクリプトを通してexeに埋め込みます。成果物は `dist/Debug/mytasks.exe` と `dist/Release/mytasks.exe` です。32bit構成はありません。

## 実行

WebView2 RuntimeがインストールされたWindows環境で `mytasks.exe` を起動します。WebView2 Runtimeはexeに含めません。SQLite本体とWebView2の静的ローダーはexeにリンクされ、HTML/CSS/JavaScriptもexeのリソースに含まれます。

SQLiteデータベースは `%USERPROFILE%\.config\mytasks\data.sqlite3` に作成されます。ウィンドウの位置・サイズと最大化状態も同じDBに保存し、次回起動時に復元します。最小化状態は復元しません。ウィンドウを閉じるとローカルサーバーも終了します。

Debugビルドでは、起動引数 `--database-path` で使用するSQLiteファイルを指定できます。パスは絶対パスで指定してください。ファイルが存在しない場合は新規作成し、親ディレクトリも作成します。既存のDBファイルを指定した場合は、そのDBを開きます。

```powershell
.\dist\Debug\mytasks.exe --database-path "C:\Temp\mytasks-issue2\data.sqlite3"
```

このオプションはDebugビルド専用です。Releaseビルドで指定すると起動エラーになります。別のDBで起動する場合は、既に起動しているmytasksを先に終了してください。オプションを指定しない場合の保存先は従来どおりです。

起動引数 `--add-comment` を指定すると、作業中タスクに対するコメント入力欄を表示します。既にmytasksが起動している場合は、既存ウィンドウをアクティブにしてコメント入力欄を表示します。作業中タスクがない場合は、Windowsの通知で `コメント追加対象となる作業中タスクがありません` と表示します。

```powershell
.\dist\Release\mytasks.exe --add-comment
```

`--add-comment` と `--database-path` は同時に指定できません。併用した場合は起動エラーになります。

## テスト

### フロントエンドのユニットテスト

Node.js標準のテストランナーを使用します。TypeScriptのテスト対象をコンパイルしてからテストを実行します。追加のテスト用npmパッケージはなく、依存関係が復元済みであればテスト実行時にネットワーク通信は発生しません。

```powershell
npm.cmd --prefix src/frontend run test
```

テストは `src/frontend/tests/` に配置し、テスト対象モジュールを `tsconfig.test.json` のコンパイル対象に追加します。

### バックエンドのGoogleTest

GoogleTestのソースを `tests/third_party/googletest/` に同梱しています。MSBuildでテスト用プロジェクトをビルドするため、ビルド・実行時にネットワーク通信は発生しません。テストケースはGoogleTestの `TEST` マクロで追加します。

```powershell
msbuild tests/app_store_tests.vcxproj /p:Configuration=Debug /p:Platform=x64
dist/tests/app_store_tests.exe
```

GoogleTestのテスト一覧や一部のテストだけを実行する場合は、次のように指定できます。

```powershell
dist/tests/app_store_tests.exe --gtest_list_tests
dist/tests/app_store_tests.exe --gtest_filter="AppStorePersistence.*"
```

既存テストでは、AppStoreの保存・再オープン後の読み戻し、正規化テーブルの同期、HTTP状態APIの保存・取得・セッション検証を確認します。
