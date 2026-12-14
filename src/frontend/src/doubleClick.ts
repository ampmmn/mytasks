const interactiveSelector = "button, a, input, select, textarea, [contenteditable='true']";

export function shouldOpenOnDoubleClick(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== "function") return false;
  return (target as Element).closest(interactiveSelector) === null;
}
