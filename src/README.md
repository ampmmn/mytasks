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

SQLiteデータベースは `%USERPROFILE%\.config\mytasks\data.sqlite3` に作成されます。ウィンドウを閉じるとローカルサーバーも終了します。

## 永続化テスト

リポジトリルートでテスト用プロジェクトをビルドし、AppStoreの保存・再オープン後の読み戻し、正規化テーブルの同期、HTTP状態APIの保存・取得・セッション検証を確認できます。

```powershell
msbuild tests/app_store_tests.vcxproj /p:Configuration=Debug /p:Platform=x64
dist/tests/app_store_tests.exe
```
