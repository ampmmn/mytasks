// 外部エディタによるメモ編集で使う型と純粋関数群。

import { decodeNoteFileBytes, NOTE_IMPORT_MAX_BYTES } from "./noteImport.js";

export const EXTERNAL_EDITOR_TARGET = "$target";

const MAX_COMMAND_LENGTH = 4096;
const MAX_ARGUMENT_COUNT = 64;
const MAX_ARGUMENT_LENGTH = 4096;
const MAX_REQUEST_ID_LENGTH = 128;

// 制御文字は設定値やコマンドラインとして扱わない。
const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001f\u007f]/;
// Windowsの絶対パス（ドライブレターまたはUNC）だけを許可する。
const ABSOLUTE_WINDOWS_PATH_PATTERN = /^(?:[A-Za-z]:[\\/]|\\\\)/;

export type ExternalEditorSettings = {
  command: string;
  arguments: string[];
};

export const defaultExternalEditorSettings: ExternalEditorSettings = {
  command: "",
  arguments: [],
};

export type ExternalEditorRequest = {
  type: "edit-note-external";
  requestId: string;
  text: string;
  command: string;
  arguments: string[];
};

export type ExternalEditorResult =
  | { type: "external-editor-result"; requestId: string; ok: true; contentBase64: string }
  | { type: "external-editor-result"; requestId: string; ok: false; error: string };

export type ExternalEditorOutcome =
  | { kind: "ignored" }
  | { kind: "text"; text: string }
  | { kind: "error"; error: string };

export function normalizeExternalEditorArguments(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const argumentsList: string[] = [];
  for (const entry of value) {
    if (argumentsList.length >= MAX_ARGUMENT_COUNT) break;
    if (typeof entry === "string") argumentsList.push(entry);
  }
  return argumentsList;
}

export function normalizeExternalEditorSettings(command: unknown, argumentsValue: unknown): ExternalEditorSettings {
  return {
    command: typeof command === "string" ? command : "",
    arguments: normalizeExternalEditorArguments(argumentsValue),
  };
}

export function isExternalEditorConfigured(settings: ExternalEditorSettings): boolean {
  return settings.command.trim().length > 0;
}

// 未設定（機能無効）はエラーにしない。設定済みの場合だけ検証する。
export function validateExternalEditorSettings(settings: ExternalEditorSettings): string | null {
  if (!isExternalEditorConfigured(settings)) return null;

  const command = settings.command;
  if (command.length > MAX_COMMAND_LENGTH) return "外部エディタのパスが長すぎます。";
  if (CONTROL_CHARACTER_PATTERN.test(command)) return "外部エディタのパスに制御文字が含まれています。";
  if (!ABSOLUTE_WINDOWS_PATH_PATTERN.test(command)) return "外部エディタは絶対パスで指定してください。";

  if (settings.arguments.length > MAX_ARGUMENT_COUNT) return "外部エディタの引数が多すぎます。";
  let hasTarget = false;
  for (const argument of settings.arguments) {
    if (argument.length > MAX_ARGUMENT_LENGTH) return "外部エディタの引数が長すぎます。";
    if (CONTROL_CHARACTER_PATTERN.test(argument)) return "外部エディタの引数に制御文字が含まれています。";
    if (argument.includes(EXTERNAL_EDITOR_TARGET)) hasTarget = true;
  }
  if (!hasTarget) return "外部エディタの引数に $target を指定してください。";
  return null;
}

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

export function createExternalEditorRequestId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === "function") return cryptoApi.randomUUID();
  return `editor-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function buildExternalEditorRequest(
  requestId: string,
  note: string,
  settings: ExternalEditorSettings,
): { message?: ExternalEditorRequest; error?: string } {
  if (!requestId || requestId.length > MAX_REQUEST_ID_LENGTH) return { error: "外部エディタの要求IDが不正です。" };
  if (!isExternalEditorConfigured(settings)) return { error: "外部エディタが設定されていません。アプリ設定から登録してください。" };
  const validationError = validateExternalEditorSettings(settings);
  if (validationError) return { error: validationError };
  if (utf8ByteLength(note) > NOTE_IMPORT_MAX_BYTES) return { error: "メモが上限（65,535バイト）を超えています。" };

  return {
    message: {
      type: "edit-note-external",
      requestId,
      text: note,
      command: settings.command,
      arguments: [...settings.arguments],
    },
  };
}

export function isExternalEditorResult(value: unknown): value is ExternalEditorResult {
  if (!value || typeof value !== "object") return false;
  const data = value as Record<string, unknown>;
  if (data.type !== "external-editor-result" || typeof data.requestId !== "string") return false;
  if (data.ok === true) return typeof data.contentBase64 === "string";
  if (data.ok === false) return typeof data.error === "string";
  return false;
}

const BASE64_CHARACTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function decodeBase64(value: string): Uint8Array | null {
  if (value.length % 4 !== 0) return null;
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  const content = padding > 0 ? value.slice(0, -padding) : value;
  for (const character of content) {
    if (!BASE64_CHARACTERS.includes(character)) return null;
  }

  const bytes = new Uint8Array((content.length * 6) >> 3);
  let buffer = 0;
  let bits = 0;
  let index = 0;
  for (const character of content) {
    buffer = (buffer << 6) | BASE64_CHARACTERS.indexOf(character);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[index++] = (buffer >> bits) & 0xff;
    }
  }
  return bytes.subarray(0, index);
}

export function decodeExternalEditorResult(result: ExternalEditorResult, requestId: string): ExternalEditorOutcome {
  if (result.requestId !== requestId) return { kind: "ignored" };
  if (!result.ok) return { kind: "error", error: result.error || "外部エディタの編集結果を取得できませんでした。" };

  const bytes = decodeBase64(result.contentBase64);
  if (!bytes) return { kind: "error", error: "外部エディタの編集結果を読み込めませんでした。" };
  // 空のメモへ更新することも許可する。
  if (bytes.length === 0) return { kind: "text", text: "" };
  if (bytes.length > NOTE_IMPORT_MAX_BYTES) return { kind: "error", error: "編集結果が上限（65,535バイト）を超えています。" };

  const decoded = decodeNoteFileBytes(bytes);
  if (decoded.error !== undefined) return { kind: "error", error: decoded.error };
  return { kind: "text", text: decoded.text };
}
