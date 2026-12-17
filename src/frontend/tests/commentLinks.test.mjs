import assert from "node:assert/strict";
import test from "node:test";

import { splitCommentLinks } from "../.test-build/commentLinks.js";

test("URLを含まないコメントは全文をテキストとして返す", () => {
  assert.deepEqual(splitCommentLinks("通常のコメントです。"), [
    { type: "text", text: "通常のコメントです。" },
  ]);
});

test("日本語本文中の単一URLをリンクとして分割する", () => {
  assert.deepEqual(splitCommentLinks("詳細はhttps://example.com/path?x=1#topを参照"), [
    { type: "text", text: "詳細は" },
    { type: "link", text: "https://example.com/path?x=1#top", url: "https://example.com/path?x=1#top" },
    { type: "text", text: "を参照" },
  ]);
});

test("同じ文中の複数URLをそれぞれ別のリンクとして分割する", () => {
  assert.deepEqual(splitCommentLinks("https://example.com/a と http://example.org/b を確認"), [
    { type: "link", text: "https://example.com/a", url: "https://example.com/a" },
    { type: "text", text: " と " },
    { type: "link", text: "http://example.org/b", url: "http://example.org/b" },
    { type: "text", text: " を確認" },
  ]);
});

test("空白なしで連続するURLも別々のリンクとして分割する", () => {
  assert.deepEqual(splitCommentLinks("https://example.com/ahttps://example.org/b"), [
    { type: "link", text: "https://example.com/a", url: "https://example.com/a" },
    { type: "link", text: "https://example.org/b", url: "https://example.org/b" },
  ]);
});

test("改行を含むコメントでもURLをリンクとして分割する", () => {
  assert.deepEqual(splitCommentLinks("1行目\nhttps://example.com/a\n2行目"), [
    { type: "text", text: "1行目\n" },
    { type: "link", text: "https://example.com/a", url: "https://example.com/a" },
    { type: "text", text: "\n2行目" },
  ]);
});

test("URL末尾の句読点と閉じ括弧をテキストへ戻す", () => {
  assert.deepEqual(splitCommentLinks("参照（https://example.com/a）。"), [
    { type: "text", text: "参照（" },
    { type: "link", text: "https://example.com/a", url: "https://example.com/a" },
    { type: "text", text: "）。" },
  ]);
});

test("URL内の対応する括弧は保持し、対応しない閉じ括弧だけ除外する", () => {
  assert.deepEqual(splitCommentLinks("https://en.wikipedia.org/wiki/Foo_(bar)"), [
    { type: "link", text: "https://en.wikipedia.org/wiki/Foo_(bar)", url: "https://en.wikipedia.org/wiki/Foo_(bar)" },
  ]);
  assert.deepEqual(splitCommentLinks("https://example.com/a(b))"), [
    { type: "link", text: "https://example.com/a(b)", url: "https://example.com/a(b)" },
    { type: "text", text: ")" },
  ]);
});

test("http/https以外や不正なURLはリンクにしない", () => {
  assert.deepEqual(splitCommentLinks("ftp://example.com/a と javascript:alert(1)"), [
    { type: "text", text: "ftp://example.com/a と javascript:alert(1)" },
  ]);
  assert.deepEqual(splitCommentLinks("https://"), [
    { type: "text", text: "https://" },
  ]);
});

test("分割結果を連結すると元の本文と一致する", () => {
  const text = "確認: https://example.com/a、http://example.org/b。\n以上";
  const joined = splitCommentLinks(text).map((segment) => segment.text).join("");
  assert.equal(joined, text);
});
