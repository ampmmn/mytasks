import assert from "node:assert/strict";
import test from "node:test";

import { getTaskListToolbarState } from "../.test-build/taskListToolbar.js";

const base = {
  hasTask: true,
  status: "未着手",
  isDeferred: false,
  isBacklogMoved: false,
  fixedStartTime: null,
  triggerLabel: null,
  canChangeTaskStatus: true,
  isReadOnly: false,
  isFutureDate: false,
  isNonWorkingDate: false,
  isToday: true,
  isPastDate: false,
  isBlockedByActiveFixedTask: false,
};

test("未着手のタスクは開始・完了・延期・バックログ・編集を操作できる", () => {
  const state = getTaskListToolbarState(base);
  assert.deepEqual(
    Object.fromEntries(Object.entries(state).map(([key, action]) => [key, [action.label, action.disabled]])),
    {
      status: ["開始", false],
      complete: ["完了", false],
      defer: ["延期", false],
      backlog: ["バックログへ", false],
      edit: ["編集", false],
    },
  );
});

test("中断タスクは開始と延期を操作でき、作業中タスクは中断に切り替わる", () => {
  const interrupted = getTaskListToolbarState({ ...base, status: "中断" });
  assert.equal(interrupted.status.label, "開始");
  assert.equal(interrupted.defer.disabled, false);

  const working = getTaskListToolbarState({ ...base, status: "作業中" });
  assert.equal(working.status.label, "中断");
  assert.equal(working.status.disabled, false);
  assert.equal(working.defer.disabled, true);
  assert.equal(working.defer.title, "作業中のタスクは延期できません");
  assert.equal(working.backlog.disabled, true);
});

test("完了タスクは状態操作・完了・延期・バックログが無効で編集だけできる", () => {
  const state = getTaskListToolbarState({ ...base, status: "完了" });
  assert.equal(state.status.disabled, true);
  assert.equal(state.status.title, "完了済み");
  assert.equal(state.complete.disabled, true);
  assert.equal(state.defer.disabled, true);
  assert.equal(state.backlog.disabled, true);
  assert.equal(state.edit.disabled, false);
});

test("過去日は状態操作と編集が無効で、未完了タスクの延期は今日へ移動になる", () => {
  const state = getTaskListToolbarState({ ...base, isToday: false, isPastDate: true, isReadOnly: true, canChangeTaskStatus: false });
  assert.equal(state.status.disabled, true);
  assert.equal(state.status.title, "過去日のため状態を変更できません");
  assert.equal(state.complete.disabled, true);
  assert.equal(state.edit.disabled, true);
  assert.equal(state.defer.label, "今日へ");
  assert.equal(state.defer.disabled, false);
  assert.equal(state.defer.title, "今日へ移動");

  const completed = getTaskListToolbarState({ ...base, status: "完了", isToday: false, isPastDate: true, isReadOnly: true, canChangeTaskStatus: false });
  assert.equal(completed.defer.label, "今日へ");
  assert.equal(completed.defer.disabled, true);
  assert.equal(completed.defer.title, "完了済み");
});

test("将来日・非稼働日は状態操作と完了が無効になる", () => {
  const future = getTaskListToolbarState({ ...base, isToday: false, isFutureDate: true, canChangeTaskStatus: false });
  assert.equal(future.status.disabled, true);
  assert.equal(future.status.title, "将来日のため状態を変更できません");
  assert.equal(future.complete.disabled, true);
  assert.equal(future.defer.disabled, true);
  assert.equal(future.defer.title, "この日付では延期できません");

  const nonWorking = getTaskListToolbarState({ ...base, isNonWorkingDate: true, canChangeTaskStatus: false });
  assert.equal(nonWorking.status.disabled, true);
  assert.equal(nonWorking.status.title, "非稼働日のため状態を変更できません");
  assert.equal(nonWorking.complete.disabled, true);
});

test("固定開始時刻タスクは延期とバックログ移動が無効になる", () => {
  const state = getTaskListToolbarState({ ...base, fixedStartTime: "09:00" });
  assert.equal(state.status.disabled, false);
  assert.equal(state.complete.disabled, false);
  assert.equal(state.defer.disabled, true);
  assert.equal(state.defer.title, "固定時刻タスクは延期・日付移動できません");
  assert.equal(state.backlog.disabled, true);
  assert.equal(state.backlog.title, "固定開始時刻のあるタスクはバックログへ移動できません");
});

test("別の固定タスク実施中は状態操作と完了が無効になる", () => {
  const state = getTaskListToolbarState({ ...base, isBlockedByActiveFixedTask: true });
  assert.equal(state.status.disabled, true);
  assert.equal(state.status.title, "固定タスクの実施中は他のタスクを開始できません");
  assert.equal(state.complete.disabled, true);
  assert.equal(state.complete.title, "固定タスクの実施中は他のタスクを完了できません");
  assert.equal(state.edit.disabled, false);
});

test("延期済みタスクは編集以外が無効になる", () => {
  const state = getTaskListToolbarState({ ...base, isDeferred: true });
  assert.equal(state.status.disabled, true);
  assert.equal(state.complete.disabled, true);
  assert.equal(state.defer.disabled, true);
  assert.equal(state.defer.title, "延期済み");
  assert.equal(state.backlog.disabled, true);
  assert.equal(state.backlog.title, "延期済み");
  assert.equal(state.edit.disabled, false);
});

test("バックログへ移動したタスクはすべて無効になる", () => {
  const state = getTaskListToolbarState({ ...base, isBacklogMoved: true });
  for (const action of Object.values(state)) {
    assert.equal(action.disabled, true);
    assert.equal(action.title, "バックログへ移動したタスクは操作できません");
  }
});

test("選択タスクがない場合はすべて無効になる", () => {
  const state = getTaskListToolbarState({ ...base, hasTask: false });
  for (const action of Object.values(state)) {
    assert.equal(action.disabled, true);
    assert.equal(action.title, "タスクがありません");
  }
});

test("トリガーアクション付きタスクの開始理由にトリガー名を含める", () => {
  const state = getTaskListToolbarState({ ...base, triggerLabel: "ブラウザーで開く" });
  assert.equal(state.status.title, "着手（ブラウザーで開くを実行）");
});
