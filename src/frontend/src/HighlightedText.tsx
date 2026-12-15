import { memo, useMemo } from "react";
import { getNoteHighlightSegments } from "./noteSearch";
import { getLiteralHighlightSegments } from "./textHighlight";

import "./textHighlight.css";

type HighlightedTextMode = "terms" | "literal";

type HighlightedTextProps = {
  text: string;
  query: string;
  mode?: HighlightedTextMode;
};

// 検索語または絞り込み文字列に一致した箇所をmark要素で強調し、それ以外はテキストとして描画する。
export const HighlightedText = memo(function HighlightedText({ text, query, mode = "terms" }: HighlightedTextProps) {
  const segments = useMemo(
    () => mode === "literal"
      ? getLiteralHighlightSegments(text, query)
      : getNoteHighlightSegments(text, query),
    [mode, query, text],
  );
  return <>{segments.map((segment, index) => segment.highlighted
    ? <mark key={index} className="text-match-highlight">{segment.text}</mark>
    : <span key={index}>{segment.text}</span>)}</>;
});
