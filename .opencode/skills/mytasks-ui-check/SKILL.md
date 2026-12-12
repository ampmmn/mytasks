---
name: mytasks-ui-check
description: Use the repository's scripts/ui-check.ps1 for MyTasks Windows UI Automation, temporary Debug launches, snapshots, clicks, text entry, keyboard shortcuts, and UI waits instead of writing ad-hoc PowerShell automation.
---

# MyTasks UI確認

MyTasksの画面確認では、UI Automationの操作コードを都度作らず、リポジトリルートの `scripts/ui-check.ps1` を使用する。

## 安全な起動と終了

- `start` は `dist/Debug/mytasks.exe` を起動し、毎回 `%TEMP%\mytasktool-ui-check\<session-id>\data.sqlite3` を指定する。通常のユーザーDBを使う起動オプションは用意されていない。
- `restart` は管理中のアプリを通常終了し、同じ一時DBを指定して再起動する。再起動後の読み戻し確認に使う。
- 既に `mytasks.exe` が起動中なら、スクリプトは起動を拒否する。既存アプリを強制終了せず、必要ならユーザーへ通常終了を依頼する。
- UI操作系コマンドは、このスクリプトが記録した一時DBセッションだけを対象にする。
- `stop` はウィンドウの通常終了を要求する。応答がない場合でも強制終了しない。一時DBは診断用に残す。
- セッション開始前の検証では、Issueの受け入れ確認を再開せず、ヘルプ・画面取得・通常終了など最小限の確認に留める。

## よく使うコマンド

リポジトリルートから実行する。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\ui-check.ps1 help
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\ui-check.ps1 start
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\ui-check.ps1 restart
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\ui-check.ps1 status
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\ui-check.ps1 snapshot
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\ui-check.ps1 snapshot -Name "予定終業時刻"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\ui-check.ps1 click -Name "今日"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\ui-check.ps1 focus -Name "予定終業時刻（HH:MM）"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\ui-check.ps1 type -Name "予定終業時刻（HH:MM）" -Text "17:30" -Commit
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\ui-check.ps1 key -Key "s"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\ui-check.ps1 focus -Name "確認タスク1をロード"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\ui-check.ps1 key -Key " "
# タスク編集／セット内タスク編集のトリガーアクションタブへ切り替える
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\ui-check.ps1 click -AutomationId "task-dialog-tab-trigger"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\ui-check.ps1 click -AutomationId "task-set-item-dialog-tab-trigger"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\ui-check.ps1 wait -Name "設定" -TimeoutSeconds 10
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\ui-check.ps1 stop

$actions = @(
    @{ action = 'click'; name = '今日' }
    @{ action = 'wait'; name = '今日'; timeoutSeconds = 10 }
    @{ action = 'snapshot'; maxElements = 40 }
)
$actionsJson = ConvertTo-Json -InputObject $actions -Depth 4 -Compress
$actionsBase64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($actionsJson))
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\ui-check.ps1 batch -ActionsBase64 $actionsBase64
```

PowerShellの実行ポリシーでスクリプトの直接実行が拒否される環境では、上記のようにプロセス単位の `-ExecutionPolicy Bypass` を付けて起動する。永続的な実行ポリシー変更は行わない。

同名の要素が複数ある場合は、`snapshot` で `automationId` や順序を確認し、`-AutomationId` または1始まりの `-Index` で対象を絞る。`click` はUI Automationの操作パターンを優先し、利用できない場合は要素のクリック可能位置を使う。`focus` も必要に応じてクリックでフォーカスする。`type` はValuePatternが利用できる場合はそれを使い、利用できない場合は対象をクリックして全選択後、Unicodeキー入力を送る。ComboBoxには候補文字列を入力してEnterで確定する。`-Commit` を付けるとTabで確定する。`key` はWindows SendKeys形式を受け取り、Spaceは `-Key " "` で送る。

`snapshot` の各要素には、UI Automationから取得できる `hasKeyboardFocus` と `toggleState` が含まれる。ValuePattern対応要素には `value` も含まれる。チェックボックスの状態やキー操作後のフォーカス移動、HTMLの時刻入力などの確認に使う。

複数操作は `batch -ActionsJson <JSON配列>` または `batch -ActionsBase64 <Base64化したJSON配列>` でまとめて実行できる。PowerShellから別の `powershell.exe` を起動する場合は、コマンドラインの引用符処理を避けるため、例のようにUTF-8のBase64形式で渡す。配列要素には通常のアクションと同じ指定を使い、`status`、`snapshot`、`focus`、`click`、`type`、`key`、`wait` のみ指定できる。プロセス起動・再起動・終了はバッチ対象外。各操作の結果は最後にまとめてJSONで返り、失敗時はそこで停止して失敗位置・完了済みの結果を返す。

## 推奨する確認手順

1. `start` のJSON出力から一時DBとPIDを確認する。
2. `snapshot` で表示中の要素を調べる。通常は最大80件のコンパクトな出力になり、必要な場合だけ `-MaxElements` や `-IncludeOffscreen` を使う。`hasKeyboardFocus` と `toggleState` でキー操作によるフォーカスとチェック状態も確認できる。
3. 要素のクリック・入力・ショートカットは `click`、`type`、`focus`、`key` で行う。
4. 非同期表示は固定の待ち時間ではなく `wait` で待つ。
5. 再起動後の読み戻しは `restart` で同じ一時DBを開き直して確認する。検証を終えたら `stop` でアプリを通常終了する。出力された一時DBパスは、必要なら後から読み取り確認に使える。

スクリプトの構文や使い方に問題がある場合は、まず `help` と `snapshot` の短い出力で状態を確認し、長いUI Automationコードをインラインで再作成しない。
