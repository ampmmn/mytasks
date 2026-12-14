export type TaskProgressState = "safe" | "near" | "over";

// 見積時間と累積作業時間から作業状態を判定する。
// 画面上部の作業状態アイコンとゲージで同じ基準を使うため、ここに集約する。
export function getTaskProgressState(estimateMinutes: number, workedMilliseconds: number): TaskProgressState {
  const estimateMilliseconds = Math.max(1, estimateMinutes) * 60_000;
  const remainingMilliseconds = estimateMilliseconds - workedMilliseconds;
  if (workedMilliseconds >= estimateMilliseconds) return "over";
  if (remainingMilliseconds <= Math.max(60_000, estimateMilliseconds * 0.2)) return "near";
  return "safe";
}

// 見積時間に対する累積作業時間の割合を返す。1を超える場合は超過を表す。
export function getTaskProgressRatio(estimateMinutes: number, workedMilliseconds: number) {
  const estimateMilliseconds = Math.max(1, estimateMinutes) * 60_000;
  if (workedMilliseconds <= 0) return 0;
  return workedMilliseconds / estimateMilliseconds;
}
