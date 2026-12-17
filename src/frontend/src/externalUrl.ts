import type { MouseEvent } from "react";

type WebViewWindow = Window & {
  chrome?: {
    webview?: {
      postMessage: (message: string) => void;
    };
  };
};

// http/httpsのURL文字列だけを妥当なURLとして正規化し、それ以外はnullを返す。
export function getHttpUrl(text: string): string | null {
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

// OSの既定ブラウザで外部URLを開く。WebView内ならバックエンド経由、それ以外は新しいタブで開く。
export function openExternalUrl(event: MouseEvent<HTMLAnchorElement>, url: string) {
  event.preventDefault();
  event.stopPropagation();

  const webview = (window as WebViewWindow).chrome?.webview;
  if (webview) {
    webview.postMessage(JSON.stringify({ type: "open-external-url", url }));
    return;
  }

  window.open(url, "_blank", "noopener,noreferrer");
}
