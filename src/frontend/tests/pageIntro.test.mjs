import assert from "node:assert/strict";
import test from "node:test";

import { renderToStaticMarkup } from "react-dom/server";

import { PageIntro } from "../.test-build/PageIntro.js";

test("ページ上部は見出しを出力せず、説明文と操作要素を表示する", () => {
  const markup = renderToStaticMarkup(PageIntro({
    description: "ページの説明",
    actions: "操作ボタン",
  }));

  assert.equal(markup.includes("<h1"), false);
  assert.match(markup, /ページの説明/);
  assert.match(markup, /操作ボタン/);
});

test("説明文がないページでも操作要素を表示できる", () => {
  const markup = renderToStaticMarkup(PageIntro({
    actions: "操作ボタン",
  }));

  assert.equal(markup.includes("page-intro-description"), false);
  assert.match(markup, /操作ボタン/);
});

test("ヘッダー要素として表示できる", () => {
  const markup = renderToStaticMarkup(PageIntro({
    as: "header",
    description: "説明",
  }));

  assert.match(markup, /^<header class="page-intro">/);
  assert.equal(markup.includes("page-intro-actions"), false);
});
