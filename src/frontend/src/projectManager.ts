export type ProjectNameTarget = {
  id: number;
  name: string;
};

// プロジェクト名の空欄と重複を検証する。
export function validateProjectName(projects: ProjectNameTarget[], value: string, exceptProjectId?: number): string {
  const name = value.trim();
  if (!name) return "プロジェクト名を入力してください。";
  if (projects.some((project) => project.id !== exceptProjectId && project.name.toLocaleLowerCase("ja") === name.toLocaleLowerCase("ja"))) {
    return "同じ名前のプロジェクトが既にあります。";
  }
  return "";
}
