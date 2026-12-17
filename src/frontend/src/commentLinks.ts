import { getHttpUrl } from "./externalUrl.js";

export type CommentLinkSegment =
  | { type: "text"; text: string }
  | { type: "link"; text: string; url: string };

const TRAILING_PUNCTUATION = new Set(["。", "、", "，", "．", ".", ",", "!", "?", "！", "？", ";", "；", ":", "："]);
const CLOSING_TO_OPENING: Record<string, string> = {
  ")": "(",
  "）": "（",
  "]": "[",
  "］": "［",
  "}": "{",
  "｝": "｛",
  "」": "「",
  "』": "『",
  "】": "【",
  "〉": "〈",
  "》": "《",
};
// URLとして扱うASCII文字。日本語などの非ASCII文字は本文の区切りとして扱う。
const URL_CHARACTER = /[A-Za-z0-9\-._~:/?#[\]@!$&()*+,;=%]/;

function countOccurrences(text: string, target: string): number {
  let count = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === target) count += 1;
  }
  return count;
}

// URL末尾に付いた句読点や文全体の閉じ括弧をURL本体から取り除く。
function trimUrlCandidate(candidate: string): string {
  let end = candidate.length;
  while (end > 0) {
    const lastCharacter = candidate[end - 1];
    if (TRAILING_PUNCTUATION.has(lastCharacter)) {
      end -= 1;
      continue;
    }
    const opening = CLOSING_TO_OPENING[lastCharacter];
    if (opening) {
      const current = candidate.slice(0, end);
      if (countOccurrences(current, lastCharacter) > countOccurrences(current, opening)) {
        end -= 1;
        continue;
      }
    }
    break;
  }
  return candidate.slice(0, end);
}

function findNextHttpPrefix(lowerText: string, from: number): number {
  const http = lowerText.indexOf("http://", from);
  const https = lowerText.indexOf("https://", from);
  if (http < 0) return https;
  if (https < 0) return http;
  return Math.min(http, https);
}

function startsWithHttpPrefix(lowerText: string, position: number): boolean {
  return lowerText.startsWith("http://", position) || lowerText.startsWith("https://", position);
}

// コメント本文を通常テキストとURLリンクのセグメントに分割する。
export function splitCommentLinks(text: string): CommentLinkSegment[] {
  const segments: CommentLinkSegment[] = [];
  const lowerText = text.toLowerCase();
  let cursor = 0;
  let searchFrom = 0;

  while (searchFrom < text.length) {
    const start = findNextHttpPrefix(lowerText, searchFrom);
    if (start < 0) break;

    let end = start + (lowerText.startsWith("https://", start) ? "https://".length : "http://".length);
    while (end < text.length && URL_CHARACTER.test(text[end]) && !startsWithHttpPrefix(lowerText, end)) {
      end += 1;
    }

    const candidate = trimUrlCandidate(text.slice(start, end));
    const url = candidate ? getHttpUrl(candidate) : null;
    if (url && candidate) {
      if (start > cursor) segments.push({ type: "text", text: text.slice(cursor, start) });
      segments.push({ type: "link", text: candidate, url });
      cursor = start + candidate.length;
    }
    searchFrom = Math.max(end, start + 1);
  }

  if (cursor < text.length) segments.push({ type: "text", text: text.slice(cursor) });
  return segments;
}
