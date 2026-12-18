export type TaskListToolbarStatus = "未着手" | "作業中" | "中断" | "完了";

export type TaskListToolbarAction = {
  label: string;
  disabled: boolean;
  title: string;
};

export type TaskListToolbarState = {
  status: TaskListToolbarAction;
  complete: TaskListToolbarAction;
  defer: TaskListToolbarAction;
  backlog: TaskListToolbarAction;
  edit: TaskListToolbarAction;
};

export type TaskListToolbarInput = {
  hasTask: boolean;
  status: TaskListToolbarStatus;
  isDeferred: boolean;
  isBacklogMoved: boolean;
  fixedStartTime: string | null;
  triggerLabel: string | null;
  canChangeTaskStatus: boolean;
  isReadOnly: boolean;
  isFutureDate: boolean;
  isNonWorkingDate: boolean;
  isToday: boolean;
  isPastDate: boolean;
  isBlockedByActiveFixedTask: boolean;
};

const NO_TASK_TITLE = "タスクがありません";
const BACKLOG_MOVED_TITLE = "バックログへ移動したタスクは操作できません";

export const getTaskListToolbarState = (input: TaskListToolbarInput): TaskListToolbarState => {
  const deferLabel = input.isPastDate ? "今日へ" : "延期";
  if (!input.hasTask) {
    return {
      status: { label: input.status === "作業中" ? "中断" : "開始", disabled: true, title: NO_TASK_TITLE },
      complete: { label: "完了", disabled: true, title: NO_TASK_TITLE },
      defer: { label: deferLabel, disabled: true, title: NO_TASK_TITLE },
      backlog: { label: "バックログへ", disabled: true, title: NO_TASK_TITLE },
      edit: { label: "編集", disabled: true, title: NO_TASK_TITLE },
    };
  }

  if (input.isBacklogMoved) {
    return {
      status: { label: "開始", disabled: true, title: BACKLOG_MOVED_TITLE },
      complete: { label: "完了", disabled: true, title: BACKLOG_MOVED_TITLE },
      defer: { label: deferLabel, disabled: true, title: BACKLOG_MOVED_TITLE },
      backlog: { label: "バックログへ", disabled: true, title: BACKLOG_MOVED_TITLE },
      edit: { label: "編集", disabled: true, title: BACKLOG_MOVED_TITLE },
    };
  }

  const isStatusActionDisabled = !input.canChangeTaskStatus
    || input.isDeferred
    || input.status === "完了"
    || input.isBlockedByActiveFixedTask;
  const statusTitle = input.isBlockedByActiveFixedTask
    ? "固定タスクの実施中は他のタスクを開始できません"
    : input.isFutureDate
      ? "将来日のため状態を変更できません"
      : input.isNonWorkingDate
        ? "非稼働日のため状態を変更できません"
        : input.isReadOnly
          ? "過去日のため状態を変更できません"
          : input.status === "完了"
            ? "完了済み"
            : input.status === "作業中"
              ? "タスクを中断"
              : input.triggerLabel
                ? `着手（${input.triggerLabel}を実行）`
                : "着手";

  const isCompleteDisabled = !input.canChangeTaskStatus
    || input.isDeferred
    || input.status === "完了"
    || input.isBlockedByActiveFixedTask;
  const completeTitle = input.isBlockedByActiveFixedTask
    ? "固定タスクの実施中は他のタスクを完了できません"
    : input.isFutureDate
      ? "将来日のため状態を変更できません"
      : input.isNonWorkingDate
        ? "非稼働日のため状態を変更できません"
        : input.isReadOnly
          ? "過去日のため状態を変更できません"
          : input.status === "完了"
            ? "完了済み"
            : "タスクを完了";

  const isDeferDisabled = input.isDeferred
    || Boolean(input.fixedStartTime)
    || (input.isPastDate && input.status === "完了")
    || (input.isToday && input.status !== "未着手" && input.status !== "中断")
    || (!input.isPastDate && !input.isToday);
  const deferTitle = input.isDeferred
    ? "延期済み"
    : input.fixedStartTime
      ? "固定時刻タスクは延期・日付移動できません"
      : input.isPastDate
        ? input.status === "完了"
          ? "完了済み"
          : "今日へ移動"
        : input.isToday
          ? input.status === "未着手" || input.status === "中断"
            ? "翌日に延期"
            : input.status === "作業中"
              ? "作業中のタスクは延期できません"
              : "完了済み"
          : "この日付では延期できません";

  const isBacklogDisabled = input.isDeferred
    || Boolean(input.fixedStartTime)
    || input.status === "作業中"
    || input.status === "完了";
  const backlogTitle = input.isDeferred
    ? "延期済み"
    : input.fixedStartTime
      ? "固定開始時刻のあるタスクはバックログへ移動できません"
      : input.status === "作業中"
        ? "作業中のタスクはバックログへ移動できません"
        : input.status === "完了"
          ? "完了済み"
          : "バックログへ移動";

  return {
    status: {
      label: input.status === "作業中" ? "中断" : "開始",
      disabled: isStatusActionDisabled,
      title: statusTitle,
    },
    complete: {
      label: "完了",
      disabled: isCompleteDisabled,
      title: completeTitle,
    },
    defer: {
      label: deferLabel,
      disabled: isDeferDisabled,
      title: deferTitle,
    },
    backlog: {
      label: "バックログへ",
      disabled: isBacklogDisabled,
      title: backlogTitle,
    },
    edit: {
      label: "編集",
      disabled: input.isReadOnly,
      title: input.isReadOnly ? "過去日は閲覧のみのため編集できません" : "タスクを編集",
    },
  };
};
