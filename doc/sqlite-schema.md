# SQLiteデータベーススキーマ

## 概要

本書は、MyTasksが設定・タスク状態の保存に使用するSQLiteデータベースのスキーマを記載する。対象は `src/app_store.cpp` のスキーマ初期化処理と移行処理を適用した後の定義である。

| 項目 | 内容 |
| --- | --- |
| データベースファイル | `%USERPROFILE%\.config\mytasks\data.sqlite3` |
| 現行スキーマバージョン | 20（`PRAGMA user_version`） |
| テーブル数 | 24（通常テーブル）＋FTS5仮想テーブル |
| 外部キー制約 | 接続時に `PRAGMA foreign_keys = ON` を設定 |

SQLiteの型は列に宣言された型を記載する。SQLiteは動的型付けのため、宣言型は格納値の厳密な型制約を意味しない。`INTEGER` の真偽値は通常 `0`（偽）または `1`（真）で保存する。日時・日付・時刻は `TEXT` として保存する。

## テーブル一覧

列の制約欄では、`PK` は主キー、`FK` は外部キー、`NOT NULL` はNULL不可、`UNIQUE` は一意制約、`CHECK` は検査制約を表す。記載のない列制約はない。既定値がない列には既定値を補わない。

### マスターデータ

#### `projects` — プロジェクト

プロジェクト名や説明、終了状態、表示色、表示順を保持する。終了は論理的に管理する。

| 列 | 型 | 制約・既定値 | 用途 |
| --- | --- | --- | --- |
| `id` | INTEGER | PK | プロジェクトID |
| `name` | TEXT | NOT NULL | プロジェクト名 |
| `description` | TEXT | NOT NULL、既定値 `''` | 説明 |
| `is_ended` | INTEGER | NOT NULL、既定値 `0` | 終了状態 |
| `color` | TEXT | NULL可、CHECK: NULLまたは `violet` / `blue` / `orange` / `green` / `teal` / `red` / `pink` / `gray` | プロジェクトの表示色。スキーマv6で追加 |
| `sort_order` | INTEGER | NOT NULL、既定値 `0` | 左ペインなどでの表示順。スキーマv15で追加 |

#### `priorities` — 優先度

優先度の名称、説明、表示順、論理削除状態を保持する。

| 列 | 型 | 制約・既定値 | 用途 |
| --- | --- | --- | --- |
| `id` | INTEGER | PK | 優先度ID |
| `name` | TEXT | NOT NULL | 優先度名 |
| `description` | TEXT | NOT NULL、既定値 `''` | 説明 |
| `sort_order` | INTEGER | NOT NULL | 表示順 |
| `is_deleted` | INTEGER | NOT NULL、既定値 `0` | 論理削除状態 |

#### `tags` — タグ

タグ名と論理削除状態を保持する。

| 列 | 型 | 制約・既定値 | 用途 |
| --- | --- | --- | --- |
| `id` | INTEGER | PK | タグID |
| `name` | TEXT | NOT NULL | タグ名 |
| `is_deleted` | INTEGER | NOT NULL、既定値 `0` | 論理削除状態 |

#### `workplaces` — 作業場所

作業場所名、論理削除状態、カレンダー上のマーカー色を保持する。

| 列 | 型 | 制約・既定値 | 用途 |
| --- | --- | --- | --- |
| `id` | INTEGER | PK | 作業場所ID |
| `name` | TEXT | NOT NULL | 作業場所名 |
| `is_deleted` | INTEGER | NOT NULL、既定値 `0` | 論理削除状態 |
| `marker_color` | TEXT | NULL可、CHECK: NULLまたは `red` / `orange` / `green` / `blue` / `purple` / `teal` | カレンダーに表示する色。スキーマv5で追加 |

### タスクと記録

#### `tasks` — タスク本体

日付をまたいで識別されるタスク本体を保持する。予定日と表示順は `task_assignments`、実行状態・履歴は `task_executions` で管理する。

| 列 | 型 | 制約・既定値 | 用途 |
| --- | --- | --- | --- |
| `id` | INTEGER | PK | タスクID（内部キー） |
| `task_number` | INTEGER | NULL可、CHECK: `task_number IS NULL OR task_number > 0`。スキーマv17で追加 | 画面表示用の連番タスクID。1から単調増加し、削除済みタスクの番号も再利用しない。旧データ移行直後はNULLの場合がある |
| `name` | TEXT | NOT NULL | タスク名 |
| `project_id` | INTEGER | NOT NULL、FK → `projects.id` | 所属プロジェクト |
| `priority_id` | INTEGER | NOT NULL、FK → `priorities.id` | 優先度 |
| `estimate_minutes` | INTEGER | NOT NULL | 見積時間（分） |
| `note` | TEXT | NOT NULL、既定値 `''` | 備考 |
| `is_deleted` | INTEGER | NOT NULL、既定値 `0` | 論理削除状態 |
| `routine_id` | INTEGER | NULL可、FK → `routine_templates.id` | 作成元ルーチン。通常タスクではNULL |
| `routine_scheduled_date` | TEXT | NULL可 | ルーチン上の発生日（`YYYY-MM-DD`） |
| `task_set_item_id` | INTEGER | NULL可、FK → `task_set_items.id`。スキーマv8で追加 | 作成元タスクセット項目。通常タスク・ルーチン由来タスクではNULL |
| `fixed_start_time` | TEXT | NULL可。スキーマv7で追加 | 固定開始時刻 |
| `trigger_action_json` | TEXT | NULL可。スキーマv9で追加 | 着手時に実行するトリガーアクションを表すJSON文字列 |
| `url` | TEXT | NULL可。スキーマv16で追加 | タスクに関連付けるURL。未設定時はNULL |
| `no_screen_lock_interrupt` | INTEGER | NOT NULL、既定値 `0`、CHECK: `0` または `1`。スキーマv11で追加 | スクリーンロック中に中断させないかどうか |
| `reminder_json` | TEXT | NULL可。スキーマv12で追加 | リマインダーの時刻とメッセージを表すJSON文字列。未設定・無効時はNULL |

#### `task_search_fts` — タスク全文検索索引

タスク名・メモ・コメントを全文検索するためのFTS5仮想テーブル。独立型のFTS5テーブルとして本文を保持し、タスクIDと一致する `rowid` を持つ。論理削除されたタスクは検索時に除外する。ルーチンタスクとタスクセット項目は `tasks` ではないため索引対象外である。

`comments` 列には、そのタスクに紐づく `task_comments.text` を改行で連結した値を保持する。ASCII英数字・`_`と日本語などの非ASCII文字を、大文字小文字を区別せず2文字単位（1文字検索用の1文字トークンも併用）で索引化する独自トークナイザ `note_bigram` を使用し、`bm25()` による関連度順の検索を行う。これにより任意の部分一致検索が可能である。`tasks` の追加・更新・削除はトリガー `task_search_fts_ai`・`task_search_fts_au`・`task_search_fts_ad` で、`task_comments` の追加・更新・削除はトリガー `task_comments_search_fts_ai`・`task_comments_search_fts_au`・`task_comments_search_fts_ad` で索引へ反映する。FTS5の内部データ用に `task_search_fts_data` などの付随テーブルが作成される。

| 列 | 型 | 制約・既定値 | 用途 |
| --- | --- | --- | --- |
| `name` | TEXT | NOT NULL相当（独立型の検索列） | 検索対象のタスク名 |
| `note` | TEXT | NOT NULL相当（独立型の検索列） | 検索対象のメモ |
| `comments` | TEXT | NOT NULL相当（独立型の検索列） | 検索対象のコメント連結テキスト |
| `rowid` | INTEGER | `tasks.id` と一致 | 対象タスクID |

#### `task_tags` — タスクとタグの関連

タスクとタグの多対多関連を保持する。

| 列 | 型 | 制約・既定値 | 用途 |
| --- | --- | --- | --- |
| `task_id` | INTEGER | PK（複合）、NOT NULL、FK → `tasks.id` | タスクID |
| `tag_id` | INTEGER | PK（複合）、NOT NULL、FK → `tags.id` | タグID |

#### `task_assignments` — タスクの日付割当

タスクの割当日と、その日の一覧における表示順を保持する。`task_id` が主キーのため、一つのタスクに同時に設定できる割当は一件。

| 列 | 型 | 制約・既定値 | 用途 |
| --- | --- | --- | --- |
| `task_id` | INTEGER | PK、FK → `tasks.id` | タスクID |
| `assigned_date` | TEXT | NOT NULL | 割当日（`YYYY-MM-DD`） |
| `display_order` | INTEGER | NOT NULL | 同日の表示順 |

#### `task_executions` — タスク実行記録

タスクの実行ごとの日付、開始・終了日時、結果を保持する。`project_id` はスキーマv6で追加された任意の参照。

| 列 | 型 | 制約・既定値 | 用途 |
| --- | --- | --- | --- |
| `id` | INTEGER | PK | 実行記録ID |
| `task_id` | INTEGER | NOT NULL、FK → `tasks.id` | 対象タスク |
| `work_date` | TEXT | NOT NULL | 実行日（`YYYY-MM-DD`） |
| `started_at` | TEXT | NULL可 | 開始日時 |
| `ended_at` | TEXT | NULL可 | 終了日時 |
| `result` | TEXT | NOT NULL | 実行結果（例: 作業中、中断、完了に対応する値） |
| `project_id` | INTEGER | NULL可、FK → `projects.id`。スキーマv6で追加 | 実行時点のプロジェクトID |

#### `task_deferrals` — タスク延期記録

タスクの延期元・延期先の日付と延期日時を、延期ごとに保持する。

| 列 | 型 | 制約・既定値 | 用途 |
| --- | --- | --- | --- |
| `id` | INTEGER | PK | 延期記録ID |
| `task_id` | INTEGER | NOT NULL、FK → `tasks.id` | 対象タスク |
| `from_date` | TEXT | NOT NULL | 延期元の日付（`YYYY-MM-DD`） |
| `to_date` | TEXT | NOT NULL | 延期先の日付（`YYYY-MM-DD`） |
| `deferred_at` | TEXT | NOT NULL | 延期した日時 |

#### `task_comments` — タスクコメント

タスクに紐づくコメント本文と、コメントを確定した日時を保持する。一つのタスクに複数のコメントを保持できる。スキーマv18で追加。

| 列 | 型 | 制約・既定値 | 用途 |
| --- | --- | --- | --- |
| `task_id` | INTEGER | PK（複合）、NOT NULL、FK → `tasks.id` | 対象タスク |
| `id` | INTEGER | PK（複合）、NOT NULL、CHECK: `id > 0` | タスク内で一意なコメントID |
| `text` | TEXT | NOT NULL | コメント本文 |
| `created_at` | TEXT | NOT NULL | コメントを確定した日時 |

#### `backlog_buckets` — バックログのバケット

バックログ内のタスクを分類するバケットを保持する。削除は論理削除で管理し、既定バケットは削除できない。

| 列 | 型 | 制約・既定値 | 用途 |
| --- | --- | --- | --- |
| `id` | INTEGER | PK | バケットID |
| `name` | TEXT | NOT NULL | バケット名 |
| `sort_order` | INTEGER | NOT NULL | 表示順 |
| `is_deleted` | INTEGER | NOT NULL、既定値 `0` | 論理削除状態 |
| `is_default` | INTEGER | NOT NULL、既定値 `0`、CHECK: `is_default IN (0, 1)` | 既定バケット（Inbox）かどうか |

#### `backlog_bucket_items` — バケット内タスク

バケットに所属するタスクと表示順を保持する。`task_id` が主キーのため、一つのタスクは同時に一つのバケットにのみ所属する。

| 列 | 型 | 制約・既定値 | 用途 |
| --- | --- | --- | --- |
| `task_id` | INTEGER | PK、FK → `tasks.id` | タスクID |
| `bucket_id` | INTEGER | NOT NULL、FK → `backlog_buckets.id` | 所属バケット |
| `sort_order` | INTEGER | NOT NULL | バケット内の表示順 |

#### `task_backlog_moves` — バックログ移動履歴

タスクを日付一覧からバックログへ移動した履歴を保持する。同日中にタスク一覧へ戻した場合は対応する履歴を削除する。

| 列 | 型 | 制約・既定値 | 用途 |
| --- | --- | --- | --- |
| `id` | INTEGER | PK | 移動履歴ID |
| `task_id` | INTEGER | NOT NULL、FK → `tasks.id` | 対象タスク |
| `from_date` | TEXT | NOT NULL | 移動元の日付（`YYYY-MM-DD`） |
| `bucket_id` | INTEGER | NOT NULL、FK → `backlog_buckets.id` | 移動先バケット |
| `moved_at` | TEXT | NOT NULL | 移動した日時 |

### ルーチン

#### `routine_templates` — ルーチンテンプレート

繰り返しタスクの内容、日付条件、作業場所条件、非稼働日の扱いを保持する。

| 列 | 型 | 制約・既定値 | 用途 |
| --- | --- | --- | --- |
| `id` | INTEGER | PK | ルーチンID |
| `name` | TEXT | NOT NULL | ルーチン名 |
| `project_id` | INTEGER | NOT NULL、FK → `projects.id` | プロジェクト |
| `priority_id` | INTEGER | NOT NULL、FK → `priorities.id` | 優先度 |
| `estimate_minutes` | INTEGER | NOT NULL | 見積時間（分） |
| `note` | TEXT | NOT NULL、既定値 `''` | 備考 |
| `date_rule_json` | TEXT | NOT NULL | 適用日条件を表すJSON文字列 |
| `workplace_id` | INTEGER | NULL可、FK → `workplaces.id` | 作業場所条件。NULLは場所を限定しない |
| `nonworking_policy` | TEXT | NOT NULL | 該当日が非稼働日の場合の扱い |
| `is_deleted` | INTEGER | NOT NULL、既定値 `0` | 論理削除状態 |
| `fixed_start_time` | TEXT | NULL可。スキーマv7で追加 | 固定開始時刻 |
| `trigger_action_json` | TEXT | NULL可。スキーマv9で追加 | ロード時に作成タスクへ引き継ぐトリガーアクションのJSON文字列 |
| `url` | TEXT | NULL可。スキーマv16で追加 | ロード時に作成タスクへ引き継ぐURL。未設定時はNULL |
| `no_screen_lock_interrupt` | INTEGER | NOT NULL、既定値 `0`、CHECK: `0` または `1`。スキーマv11で追加 | ロード時に作成タスクへ引き継ぐスクリーンロック中断設定 |

#### `routine_tags` — ルーチンとタグの関連

ルーチンテンプレートとタグの多対多関連を保持する。

| 列 | 型 | 制約・既定値 | 用途 |
| --- | --- | --- | --- |
| `routine_id` | INTEGER | PK（複合）、NOT NULL、FK → `routine_templates.id` | ルーチンID |
| `tag_id` | INTEGER | PK（複合）、NOT NULL、FK → `tags.id` | タグID |

### タスクセット

#### `task_sets` — タスクセット

名前付きタスクセットと論理削除状態を保持する。

| 列 | 型 | 制約・既定値 | 用途 |
| --- | --- | --- | --- |
| `id` | INTEGER | PK | タスクセットID |
| `name` | TEXT | NOT NULL | セット名 |
| `is_deleted` | INTEGER | NOT NULL、既定値 `0` | 論理削除状態 |

#### `task_set_items` — タスクセット項目

セットに登録されたタスク内容、所属セット、表示順、論理削除状態を保持する。

| 列 | 型 | 制約・既定値 | 用途 |
| --- | --- | --- | --- |
| `id` | INTEGER | PK | セット項目ID |
| `task_set_id` | INTEGER | NOT NULL、FK → `task_sets.id` | 所属セット |
| `name` | TEXT | NOT NULL | タスク名 |
| `project_id` | INTEGER | NOT NULL、FK → `projects.id` | プロジェクト |
| `priority_id` | INTEGER | NOT NULL、FK → `priorities.id` | 優先度 |
| `estimate_minutes` | INTEGER | NOT NULL | 見積時間（分） |
| `note` | TEXT | NOT NULL、既定値 `''` | 備考 |
| `sort_order` | INTEGER | NOT NULL | セット内の表示順 |
| `is_deleted` | INTEGER | NOT NULL、既定値 `0` | 論理削除状態 |
| `fixed_start_time` | TEXT | NULL可。スキーマv7で追加 | 固定開始時刻 |
| `trigger_action_json` | TEXT | NULL可。スキーマv9で追加 | ロード時に作成タスクへ引き継ぐトリガーアクションのJSON文字列 |
| `url` | TEXT | NULL可。スキーマv16で追加 | ロード時に作成タスクへ引き継ぐURL。未設定時はNULL |
| `no_screen_lock_interrupt` | INTEGER | NOT NULL、既定値 `0`、CHECK: `0` または `1`。スキーマv11で追加 | ロード時に作成タスクへ引き継ぐスクリーンロック中断設定 |

#### `task_set_item_tags` — セット項目とタグの関連

タスクセット項目とタグの多対多関連を保持する。

| 列 | 型 | 制約・既定値 | 用途 |
| --- | --- | --- | --- |
| `task_set_item_id` | INTEGER | PK（複合）、NOT NULL、FK → `task_set_items.id` | セット項目ID |
| `tag_id` | INTEGER | PK（複合）、NOT NULL、FK → `tags.id` | タグID |

### 設定

#### `app_settings` — アプリ設定

アプリ設定をキー・バリュー形式で保持する。値はJSON文字列として保存する。設定を追加する場合はキーを追加するだけでよく、スキーマ変更は不要である。保存時は渡されたキーだけをUPSERTし、未知のキーや保存対象から外れたキーは削除しない。

| 列 | 型 | 制約・既定値 | 用途 |
| --- | --- | --- | --- |
| `key` | TEXT | PK | 設定キー（例: `defaultPlannedEndTime`、`externalEditorCommand`） |
| `value_json` | TEXT | NOT NULL | 設定値のJSON文字列 |
| `updated_at` | TEXT | NOT NULL、既定値 `CURRENT_TIMESTAMP` | 更新日時 |

#### `calendar_day_settings` — 日付ごとのカレンダー設定

日付ごとの非稼働状態、作業場所、予定終業時刻の上書きを保持する。設定がない日は、アプリ側で稼働日・既定値として扱う。

| 列 | 型 | 制約・既定値 | 用途 |
| --- | --- | --- | --- |
| `calendar_date` | TEXT | PK | 対象日（`YYYY-MM-DD`） |
| `is_nonworking` | INTEGER | NOT NULL、既定値 `0` | 非稼働日かどうか |
| `workplace_id` | INTEGER | NULL可、FK → `workplaces.id` | 当日の作業場所 |
| `planned_end_time` | TEXT | NULL可 | 既定値を上書きする予定終業時刻 |

#### `break_periods` — 休憩時間帯

休憩時間帯の名称、開始・終了時刻、繰り返し設定、論理削除状態を保持する。

| 列 | 型 | 制約・既定値 | 用途 |
| --- | --- | --- | --- |
| `id` | INTEGER | PK | 休憩時間帯ID |
| `name` | TEXT | NOT NULL | 名称 |
| `start_time` | TEXT | NOT NULL | 開始時刻 |
| `end_time` | TEXT | NOT NULL | 終了時刻 |
| `repeats_daily` | INTEGER | NOT NULL、既定値 `1` | 毎日繰り返すかどうか |
| `is_deleted` | INTEGER | NOT NULL、既定値 `0` | 論理削除状態 |

### アプリ状態・履歴

#### `app_state` — アプリ状態スナップショット

フロントエンド状態全体のJSONスナップショットと更新日時を保持する。正規化テーブルの更新と同じトランザクションで保存される。`id = 1` の一行を使用する。

| 列 | 型 | 制約・既定値 | 用途 |
| --- | --- | --- | --- |
| `id` | INTEGER | PK、CHECK: `id = 1` | 固定値1の状態行ID |
| `snapshot_json` | TEXT | NOT NULL | 状態スナップショットのJSON文字列 |
| `updated_at` | TEXT | NOT NULL、既定値 `CURRENT_TIMESTAMP` | 更新日時 |

#### `window_placement` — ウィンドウ配置

ウィンドウの位置・サイズと最大化状態を保持する。`id = 1` の一行を使用する。

| 列 | 型 | 制約・既定値 | 用途 |
| --- | --- | --- | --- |
| `id` | INTEGER | PK、CHECK: `id = 1` | 固定値1の配置行ID |
| `left` | INTEGER | NOT NULL | 左端座標 |
| `top` | INTEGER | NOT NULL | 上端座標 |
| `right` | INTEGER | NOT NULL | 右端座標 |
| `bottom` | INTEGER | NOT NULL | 下端座標 |
| `maximized` | INTEGER | NOT NULL、既定値 `0`、CHECK: `0` または `1` | 最大化状態 |

#### `application_sessions` — アプリ起動セッション

アプリの起動日時と終了日時を起動セッションごとに保持する。終了日時がNULLの場合は、終了記録がまだないセッションを表す。

| 列 | 型 | 制約・既定値 | 用途 |
| --- | --- | --- | --- |
| `id` | INTEGER | PK | セッションID |
| `started_at` | TEXT | NOT NULL | 起動日時 |
| `ended_at` | TEXT | NULL可 | 終了日時 |

## インデックス

| インデックス | テーブル | 対象列 | 用途 |
| --- | --- | --- | --- |
| `idx_task_executions_task_date` | `task_executions` | `(task_id, work_date)` | タスクと実行日による実行記録の検索 |
| `idx_task_deferrals_task_dates` | `task_deferrals` | `(task_id, from_date, to_date)` | タスクと延期元・延期先の日付による検索 |
| `idx_backlog_bucket_items_bucket` | `backlog_bucket_items` | `(bucket_id, sort_order)` | バケット内タスクの表示順検索 |
| `idx_task_backlog_moves_task_date` | `task_backlog_moves` | `(task_id, from_date)` | タスクと移動元日付による移動履歴の検索 |
| `idx_application_sessions_started_at` | `application_sessions` | `(started_at)` | 起動日時によるセッション検索・並べ替え |
| `idx_tasks_task_number` | `tasks` | `(task_number) WHERE task_number IS NOT NULL`（部分ユニークインデックス） | 表示用タスクIDの一意性保証と検索 |

## ER図

図には列名と宣言型を示す。線は実装で定義されている外部キー制約を表し、列のNULL可否やその他の制約は上記のテーブル一覧を参照する。

```mermaid
erDiagram
    app_settings {
        TEXT key PK
        TEXT value_json
        TEXT updated_at
    }
    projects {
        INTEGER id PK
        TEXT name
        TEXT description
        INTEGER is_ended
        TEXT color
        INTEGER sort_order
    }
    priorities {
        INTEGER id PK
        TEXT name
        TEXT description
        INTEGER sort_order
        INTEGER is_deleted
    }
    tags {
        INTEGER id PK
        TEXT name
        INTEGER is_deleted
    }
    workplaces {
        INTEGER id PK
        TEXT name
        INTEGER is_deleted
        TEXT marker_color
    }
    routine_templates {
        INTEGER id PK
        TEXT name
        INTEGER project_id FK
        INTEGER priority_id FK
        INTEGER estimate_minutes
        TEXT note
        TEXT date_rule_json
        INTEGER workplace_id FK
        TEXT nonworking_policy
        INTEGER is_deleted
        TEXT fixed_start_time
        TEXT trigger_action_json
        TEXT url
        INTEGER no_screen_lock_interrupt
    }
    tasks {
        INTEGER id PK
        INTEGER task_number
        TEXT name
        INTEGER project_id FK
        INTEGER priority_id FK
        INTEGER estimate_minutes
        TEXT note
        INTEGER is_deleted
        INTEGER routine_id FK
        TEXT routine_scheduled_date
        INTEGER task_set_item_id FK
        TEXT fixed_start_time
        TEXT trigger_action_json
        TEXT url
        INTEGER no_screen_lock_interrupt
        TEXT reminder_json
    }
    task_tags {
        INTEGER task_id PK, FK
        INTEGER tag_id PK, FK
    }
    task_assignments {
        INTEGER task_id PK, FK
        TEXT assigned_date
        INTEGER display_order
    }
    task_executions {
        INTEGER id PK
        INTEGER task_id FK
        TEXT work_date
        TEXT started_at
        TEXT ended_at
        TEXT result
        INTEGER project_id FK
    }
    task_deferrals {
        INTEGER id PK
        INTEGER task_id FK
        TEXT from_date
        TEXT to_date
        TEXT deferred_at
    }
    task_comments {
        INTEGER task_id PK, FK
        INTEGER id PK
        TEXT text
        TEXT created_at
    }
    backlog_buckets {
        INTEGER id PK
        TEXT name
        INTEGER sort_order
        INTEGER is_deleted
        INTEGER is_default
    }
    backlog_bucket_items {
        INTEGER task_id PK, FK
        INTEGER bucket_id FK
        INTEGER sort_order
    }
    task_backlog_moves {
        INTEGER id PK
        INTEGER task_id FK
        TEXT from_date
        INTEGER bucket_id FK
        TEXT moved_at
    }
    calendar_day_settings {
        TEXT calendar_date PK
        INTEGER is_nonworking
        INTEGER workplace_id FK
        TEXT planned_end_time
    }
    routine_tags {
        INTEGER routine_id PK, FK
        INTEGER tag_id PK, FK
    }
    task_sets {
        INTEGER id PK
        TEXT name
        INTEGER is_deleted
    }
    task_set_items {
        INTEGER id PK
        INTEGER task_set_id FK
        TEXT name
        INTEGER project_id FK
        INTEGER priority_id FK
        INTEGER estimate_minutes
        TEXT note
        INTEGER sort_order
        INTEGER is_deleted
        TEXT fixed_start_time
        TEXT trigger_action_json
        TEXT url
        INTEGER no_screen_lock_interrupt
    }
    task_set_item_tags {
        INTEGER task_set_item_id PK, FK
        INTEGER tag_id PK, FK
    }
    break_periods {
        INTEGER id PK
        TEXT name
        TEXT start_time
        TEXT end_time
        INTEGER repeats_daily
        INTEGER is_deleted
    }
    app_state {
        INTEGER id PK
        TEXT snapshot_json
        TEXT updated_at
    }
    window_placement {
        INTEGER id PK
        INTEGER left
        INTEGER top
        INTEGER right
        INTEGER bottom
        INTEGER maximized
    }
    application_sessions {
        INTEGER id PK
        TEXT started_at
        TEXT ended_at
    }

    projects ||--o{ routine_templates : project
    priorities ||--o{ routine_templates : priority
    workplaces o|--o{ routine_templates : workplace
    projects ||--o{ tasks : project
    priorities ||--o{ tasks : priority
    routine_templates o|--o{ tasks : source_routine
    task_set_items o|--o{ tasks : source_task_set_item
    tasks ||--o{ task_tags : task
    tags ||--o{ task_tags : tag
    tasks ||--o| task_assignments : assignment
    tasks ||--o{ task_executions : execution
    projects o|--o{ task_executions : execution_project
    tasks ||--o{ task_deferrals : deferral
    tasks ||--o{ task_comments : comment
    tasks ||--o| backlog_bucket_items : backlog_item
    backlog_buckets ||--o{ backlog_bucket_items : bucket
    tasks ||--o{ task_backlog_moves : backlog_move
    backlog_buckets ||--o{ task_backlog_moves : move_bucket
    workplaces o|--o{ calendar_day_settings : workplace
    routine_templates ||--o{ routine_tags : routine
    tags ||--o{ routine_tags : tag
    task_sets ||--o{ task_set_items : item
    projects ||--o{ task_set_items : project
    priorities ||--o{ task_set_items : priority
    task_set_items ||--o{ task_set_item_tags : item
    tags ||--o{ task_set_item_tags : tag
```

`app_state` はスナップショットと正規化テーブルを併用するが、両者の間に外部キー制約はない。`window_placement`、`application_sessions`、`break_periods` も他テーブルへの外部キーを持たない。ER図では外部キー制約のない概念上の関連を線で表していない。FTS5仮想テーブル `task_search_fts` とその付随テーブルは、SQLiteの内部管理用のため図から省略している。

## 保存形式・補足

- 日付は `YYYY-MM-DD` 形式、日時はUTCを含むテキスト形式で扱う。
- 時刻や日時は `TEXT` 列に保存する。文字列書式に関する制約は、列定義上のCHECK制約としては設けていない。
- タスク・ルーチン・タスクセットなどの削除状態は主に `is_deleted` による論理削除で表す。`projects` は `is_ended` で終了状態を表す。
- `task_assignments` はタスク本体と別に日付割当を管理する。タスクを別の日に移動しても、タスク本体のIDを維持する。
- `task_executions` の `project_id` は実行記録に保持する任意項目で、`tasks.project_id` とは独立して参照する。
- `url` はタスク属性としてのURLを保存する。未設定時はNULLとし、`http://` または `https://` で始まるURLを対象とする。
- `trigger_action_json` はトリガーアクションを表すJSON文字列を保存する。URLを開く場合は `{"type":"url"}`、コマンドの場合は `{"type":"command","command":"C:\\...","arguments":["..."]}` の形式とし、未設定時はNULLとする。URLを開くアクションは同じ行の `url` を開く。
- `reminder_json` はリマインダーを表すJSON文字列を保存する。`{"time":"HH:MM","message":"..."}` の形式とし、リマインダー無効時はNULLとする。メッセージが空文字の場合は通知時に既定文を使用する。
- `backlog_buckets` は論理削除を保持する。既定バケット（Inbox）は削除できず、バケット削除時は所属タスクをInboxへ移動する。
- `backlog_bucket_items` は日付一覧に割り当てられていないバックログ内タスクを保持する。タスクを今日へ戻すと、この行は削除され `task_assignments` に割当が作成される。
- `task_backlog_moves` は日付一覧からバックログへの移動通知に使用する。同日中にタスク一覧へ戻した場合は対応する行を削除する。
- `task_comments` はタスクごとのコメントを保持する。コメントIDはタスク内で一意とし、作成日時は編集後も変更しない。タスクの論理削除・復元でもコメントは保持する。コメント本文はトリガーで `task_search_fts.comments` へ同期する。
- `tasks.task_number` は画面表示用の連番タスクIDを保存する。採番カウンタはアプリ状態スナップショットの `taskNumberSequence` に保持し、削除済みタスクを含めて番号を再利用しない。
- 外部キー列に個別のインデックスがあるとは限らない。追加インデックスは上記「インデックス」に列挙した6件。
- `no_screen_lock_interrupt` は、スクリーンロック中に中断させない場合に `1`、中断させる場合に `0` を保存する。タスク・ルーチン・タスクセット項目で同じ意味を持つ。
- 新規DBではテーブル作成後に移行処理も実行され、最終的に `PRAGMA user_version = 20` となる。
- `app_settings` の値はJSON文字列として保存する。既存の既定設定はキー名をフロントエンドの設定名（例: `defaultPlannedEndTime`）に合わせて移行する。保存時に未知のキーは削除しない。

## スキーマバージョン履歴

`PRAGMA user_version` の値ごとの変更内容を記載する。マイグレーション処理は `src/app_store.cpp` の `InitializeSchema` に実装している。

| バージョン | 変更内容 |
| --- | --- |
| 0 | 新規作成（未初期化）。テーブル作成後にバージョン20まで移行する。 |
| 1 | 初期スキーマ。 |
| 2 | `window_placement` テーブルを追加（ウィンドウの位置・サイズ・最大化状態）。 |
| 3 | `task_sets`・`task_set_items`・`task_set_item_tags` を追加（タスクセット機能）。 |
| 4 | `application_sessions` テーブルと `idx_application_sessions_started_at` インデックスを追加（起動セッション記録）。 |
| 5 | `workplaces.marker_color` を追加（カレンダーの作業場所マーカー色）。 |
| 6 | `projects.color` と `task_executions.project_id` を追加。 |
| 7 | `tasks`・`routine_templates`・`task_set_items` に `fixed_start_time` を追加（開始時間固定型タスク）。 |
| 8 | `tasks.task_set_item_id` を追加（タスクセット項目由来タスクの参照）。 |
| 9 | `tasks`・`routine_templates`・`task_set_items` に `trigger_action_json` を追加（トリガーアクション）。 |
| 10 | `backlog_buckets`・`backlog_bucket_items`・`task_backlog_moves` と `idx_backlog_bucket_items_bucket`・`idx_task_backlog_moves_task_date` を追加（バックログ機能）。 |
| 11 | `tasks`・`routine_templates`・`task_set_items` に `no_screen_lock_interrupt` を追加（スクリーンロック中に中断しない設定）。 |
| 12 | `tasks.reminder_json` を追加（リマインダー）。 |
| 13 | `app_preferences` をキー・バリュー形式の `app_settings` へ移行し、旧テーブルを削除。既存の既定設定4件と `theme` を移行する。 |
| 14 | タスクメモ検索用のFTS5仮想テーブル `task_notes_fts` と同期トリガーを追加。既存タスクのメモを索引へ再構築する。 |
| 15 | `projects.sort_order` を追加（プロジェクトの表示順）。 |
| 16 | `tasks`・`routine_templates`・`task_set_items` に `url` を追加（タスク属性のURL）。 |
| 17 | `tasks.task_number` と部分ユニークインデックス `idx_tasks_task_number` を追加（画面表示用の連番タスクID）。 |
| 18 | `task_comments` テーブルを追加（タスクごとのコメント）。 |
| 19 | タスクメモ検索用トークナイザ `note_bigram` をASCII英数字・`_`のバイグラム化に対応させ、既存タスクのメモを索引へ再構築する。 |
| 20 | 検索対象にタスク名とコメントを追加し、独立型FTS5テーブル `task_search_fts` とタスク・コメント同期トリガーを作成する。旧 `task_notes_fts` を削除し、既存のタスク名・メモ・コメントから索引を再構築する。 |

### マイグレーションの仕様

- 起動時に `PRAGMA user_version` を読み、20より大きい場合は「このデータベースのスキーマバージョンには対応していません」として起動を拒否する。DBのバージョンやデータは変更しない。
- 不足しているテーブル・インデックスは `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` で最新定義のとおり作成する。
- 既存テーブルへの列追加は、`if (schemaVersion < N)` を**累積的に**適用する。たとえばバージョン7のDBでは、v8・v9・v11・v12・v13・v14・v15・v16・v17・v18・v19・v20の移行ブロックが順に実行される。
- v13では `app_preferences` が存在する場合に既定設定を `app_settings` へ移行し、旧テーブルを削除する。`theme` はスナップショットから移行する。
- v14では `task_notes_fts` と同期トリガーを作成し、既存の `tasks.note` から索引を再構築する。FTS5を利用するため、`sqlite3.c` は `SQLITE_ENABLE_FTS5` を定義してビルドする。
- v15では `projects.sort_order` を追加し、スナップショットのプロジェクト配列順を保存する。
- v16では `tasks`・`routine_templates`・`task_set_items` に `url` を追加する。
- v17では `tasks.task_number` と部分ユニークインデックス `idx_tasks_task_number` を追加する。既存タスクの番号は次回状態保存時にフロントエンドが補完する。
- v18では `task_comments` テーブルを追加する。
- v19ではトークナイザ変更に合わせて当時の `task_notes_fts` を再構築する（v20で `task_search_fts` へ置き換わる）。ASCII英数字と `_` も2文字トークンと1文字トークンで索引化する。
- v20では旧 `task_notes_fts` のトリガーとテーブルを削除し、`task_search_fts` と同期トリガーを作成する。既存の `tasks.name`・`tasks.note`・`task_comments.text` から索引を再構築する。
- 下限バージョンのチェックは設けていない。v2〜v4・v10 は新規テーブルの追加のみで、不足分は `CREATE TABLE IF NOT EXISTS` で補完されるため、v0〜v19のいずれからでもバージョン20へ移行できる。
- 移行は一方通行で、一度バージョン20へ更新すると旧バージョンのアプリでは開けない。旧バージョンへ戻す可能性がある場合は、事前にデータベースファイルを退避する。
- 自動テストでは、v0・v4・v5・v7・v12・v13・v17・v19からの移行とv21（未対応の将来版）の拒否を検証している（`tests/app_store_tests.cpp`）。
