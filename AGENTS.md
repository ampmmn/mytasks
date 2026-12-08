## Line Ending Policy

All files in this repository must use **LF** line endings.

## UI確認スキルの保守

- IssueでWindowsアプリのUI操作や画面確認を行う場合は、まず `.opencode/skills/mytasks-ui-check/SKILL.md` と `scripts/ui-check.ps1` を使用する。
- 必要な操作をスクリプトで実行できない場合は、その場限りのPowerShellコードを繰り返し作るのではなく、再利用できる機能としてスクリプトとスキルを更新する。更新後は使い方の例も合わせて保守する。
- UIのデザインや構造を変更した場合は、アクセシブル名、AutomationId、UI Automationの要素種別・操作パターン、表示状態、フォーカス動作がスクリプトの対象指定や操作に影響するか確認する。影響があればスクリプトとスキルの説明・例を更新する。
- UI確認用スクリプトを変更した場合は、PowerShellの構文とヘルプを確認し、一時DBを使って変更箇所に関係するUI操作を最小限で動作確認する。Issueの受け入れ確認とは分けて検証する。

## 動作確認について

- UI自動操作による動作確認はデフォルトで不要
  - 必要な場合は指示する

