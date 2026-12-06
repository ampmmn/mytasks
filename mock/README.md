# mytasks 画面モック

このフォルダーには、`src/frontend/` の画面をブラウザーで確認するためのVite開発環境があります。C++ホストがない場合は、画面上の変更はブラウザー内の仮データにのみ反映されます。

## 起動方法

Node.js がインストールされた環境で、リポジトリのルートから次のコマンドを実行してください。

```powershell
npm.cmd --prefix src/frontend install
npm.cmd --prefix src/frontend run dev
```

表示されたローカルURLをブラウザーで開くと確認できます。配布用ファイルの生成は `npm.cmd --prefix src/frontend run build` で行い、`src/frontend/dist/` に画面ビルドを、`src/generated/` にexe埋め込み用リソースを生成します。
