import assert from "node:assert/strict";
import test from "node:test";
import { installImeFocusBridge, isTextEntryTarget, notifyImeDisableOnFocus } from "../.test-build/imeFocus.js";

function createWebViewHost() {
  const messages = [];
  return {
    messages,
    postMessage: (message) => messages.push(JSON.parse(message)),
  };
}

function createDocumentHost() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, listener) {
      const entries = listeners.get(type) ?? [];
      entries.push(listener);
      listeners.set(type, entries);
    },
    removeEventListener(type, listener) {
      const entries = listeners.get(type) ?? [];
      listeners.set(type, entries.filter((entry) => entry !== listener));
    },
    dispatch(type, target) {
      for (const listener of listeners.get(type) ?? []) listener({ target });
    },
  };
}

test("textareaとtext系inputをIME制御の対象と判定する", () => {
  assert.equal(isTextEntryTarget({ tagName: "textarea" }), true);
  assert.equal(isTextEntryTarget({ tagName: "TEXTAREA" }), true);
  assert.equal(isTextEntryTarget({ tagName: "input", type: "text" }), true);
  assert.equal(isTextEntryTarget({ tagName: "input" }), true);
  assert.equal(isTextEntryTarget({ tagName: "input", type: "SEARCH" }), true);
  assert.equal(isTextEntryTarget({ tagName: "input", type: "number" }), true);
});

test("checkboxやbuttonなどはIME制御の対象外と判定する", () => {
  assert.equal(isTextEntryTarget({ tagName: "input", type: "checkbox" }), false);
  assert.equal(isTextEntryTarget({ tagName: "input", type: "radio" }), false);
  assert.equal(isTextEntryTarget({ tagName: "input", type: "button" }), false);
  assert.equal(isTextEntryTarget({ tagName: "select" }), false);
  assert.equal(isTextEntryTarget({ tagName: "div" }), false);
  assert.equal(isTextEntryTarget(null), false);
  assert.equal(isTextEntryTarget(undefined), false);
});

test("対象要素のフォーカス変化でIME無効化メッセージを送る", () => {
  const webview = createWebViewHost();
  assert.equal(notifyImeDisableOnFocus({ tagName: "textarea" }, webview), true);
  assert.deepEqual(webview.messages, [{ type: "ime-disable" }]);

  assert.equal(notifyImeDisableOnFocus({ tagName: "input", type: "checkbox" }, webview), false);
  assert.equal(webview.messages.length, 1);
  assert.equal(notifyImeDisableOnFocus({ tagName: "textarea" }, null), false);
  assert.equal(notifyImeDisableOnFocus({ tagName: "textarea" }, { postMessage() { throw new Error("closed"); } }), false);
});

test("focusinとfocusoutの両方でIME無効化を送り、解除で監視を止める", () => {
  const webview = createWebViewHost();
  const documentHost = createDocumentHost();
  const cleanup = installImeFocusBridge(webview, documentHost);

  documentHost.dispatch("focusin", { tagName: "INPUT", type: "text" });
  documentHost.dispatch("focusout", { tagName: "TEXTAREA" });
  documentHost.dispatch("focusin", { tagName: "INPUT", type: "checkbox" });
  assert.deepEqual(webview.messages, [{ type: "ime-disable" }, { type: "ime-disable" }]);

  cleanup();
  documentHost.dispatch("focusin", { tagName: "textarea" });
  assert.equal(webview.messages.length, 2);
});
