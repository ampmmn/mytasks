import { useRef, type KeyboardEvent } from "react";

import { getTaskDialogTabForKey, taskDialogTabLabels, type TaskDialogTab } from "./taskDialogTabs";

type TaskDialogTabBarProps = {
  idPrefix: string;
  activeTab: TaskDialogTab;
  onChange: (tab: TaskDialogTab) => void;
  label: string;
  triggerConfigured?: boolean;
};

export function TaskDialogTabBar({ idPrefix, activeTab, onChange, label, triggerConfigured = false }: TaskDialogTabBarProps) {
  const tabRefs = useRef<Record<TaskDialogTab, HTMLButtonElement | null>>({ basic: null, trigger: null });

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const nextTab = getTaskDialogTabForKey(activeTab, event.key);
    if (!nextTab) return;
    event.preventDefault();
    onChange(nextTab);
    requestAnimationFrame(() => tabRefs.current[nextTab]?.focus());
  };

  return <div className="task-dialog-tabs" role="tablist" aria-label={label}>
    {(Object.keys(taskDialogTabLabels) as TaskDialogTab[]).map((tab) => <button
      key={tab}
      ref={(element) => { tabRefs.current[tab] = element; }}
      type="button"
      role="tab"
      id={`${idPrefix}-tab-${tab}`}
      aria-selected={activeTab === tab}
      aria-controls={`${idPrefix}-panel-${tab}`}
      tabIndex={activeTab === tab ? 0 : -1}
      className={activeTab === tab ? "active" : ""}
      onClick={() => onChange(tab)}
      onKeyDown={handleKeyDown}
    >
      {taskDialogTabLabels[tab]}
      {tab === "trigger" && triggerConfigured && <span className="task-dialog-tab-indicator" aria-hidden="true" />}
    </button>)}
  </div>;
}
