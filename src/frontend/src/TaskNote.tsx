import type { MouseEvent } from "react";

type TaskNoteProps = {
  note: string;
  variant?: "cell" | "preview";
};

type WebViewWindow = Window & {
  chrome?: {
    webview?: {
      postMessage: (message: string) => void;
    };
  };
};

function getHttpUrl(text: string) {
  if (!/^https?:\/\//i.test(text) || /\s/.test(text)) return null;

  try {
    const url = new URL(text);
    return (url.protocol === "http:" || url.protocol === "https:") && url.hostname
      ? url.href
      : null;
  } catch {
    return null;
  }
}

function openExternalUrl(event: MouseEvent<HTMLAnchorElement>, url: string) {
  event.preventDefault();
  event.stopPropagation();

  const webview = (window as WebViewWindow).chrome?.webview;
  if (webview) {
    webview.postMessage(JSON.stringify({ type: "open-external-url", url }));
    return;
  }

  window.open(url, "_blank", "noopener,noreferrer");
}

export function TaskNote({ note, variant = "cell" }: TaskNoteProps) {
  const firstLine = note.split(/\r\n|\r|\n/, 1)[0].trim();
  const url = getHttpUrl(firstLine);
  const className = `task-note task-note--${variant}`;

  return <span className={className} title={note}>
    {url
      ? <a href={url} onClick={(event) => openExternalUrl(event, url)}>{firstLine}</a>
      : firstLine}
  </span>;
}
