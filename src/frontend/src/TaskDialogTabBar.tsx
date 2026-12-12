import { useRef, type KeyboardEvent } from "react";

import { defaultTaskDialogTabs, getTaskDialogTabForKey, taskDialogTabLabels, type TaskDialogTab } from "./taskDialogTabs";

type TaskDialogTabBarProps = {
  idPrefix: string;
  activeTab: TaskDialogTab;
  onChange: (tab: TaskDialogTab) => void;
  label: string;
  tabs?: TaskDialogTab[];
  triggerConfigured?: boolean;
  reminderConfigured?: boolean;
};

export function TaskDialogTabBar({ idPrefix, activeTab, onChange, label, tabs = defaultTaskDialogTabs, triggerConfigured = false, reminderConfigured = false }: TaskDialogTabBarProps) {
  const tabRefs = useRef<Record<TaskDialogTab, HTMLButtonElement | null>>({ basic: null, trigger: null, reminder: null });
  const selectedTab = tabs.includes(activeTab) ? activeTab : tabs[0];

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const nextTab = getTaskDialogTabForKey(selectedTab, event.key, tabs);
    if (!nextTab) return;
    event.preventDefault();
    onChange(nextTab);
    requestAnimationFrame(() => tabRefs.current[nextTab]?.focus());
  };

  return <div className="task-dialog-tabs" role="tablist" aria-label={label}>
    {tabs.map((tab) => <button
      key={tab}
      ref={(element) => { tabRefs.current[tab] = element; }}
      type="button"
      role="tab"
      id={`${idPrefix}-tab-${tab}`}
      aria-selected={selectedTab === tab}
      aria-controls={`${idPrefix}-panel-${tab}`}
      tabIndex={selectedTab === tab ? 0 : -1}
      className={selectedTab === tab ? "active" : ""}
      onClick={() => onChange(tab)}
      onKeyDown={handleKeyDown}
    >
      {taskDialogTabLabels[tab]}
      {((tab === "trigger" && triggerConfigured) || (tab === "reminder" && reminderConfigured)) && <span className="task-dialog-tab-indicator" aria-hidden="true" />}
    </button>)}
  </div>;
}
