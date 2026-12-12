// メモ欄へのテキストファイル取り込みで使う純粋関数群。

export const NOTE_IMPORT_MAX_BYTES = 65535;

export type NoteImportFileInfo = {
  name: string;
  size: number;
};

export type NoteFileDecodeResult =
  | { text: string; error?: undefined }
  | { text?: undefined; error: string };

export function validateNoteImportFiles(files: readonly NoteImportFileInfo[]): string | null {
  if (files.length === 0) return null;
  if (files.length > 1) return "メモ欄に取り込めるファイルは1つだけです。";
  const file = files[0];
  if (file.size === 0) return "空のファイルは取り込めません。";
  if (file.size > NOTE_IMPORT_MAX_BYTES) return "ファイルサイズが上限（65,535バイト）を超えています。";
  return null;
}

function decodeWith(encoding: string, bytes: Uint8Array): NoteFileDecodeResult {
  try {
    return { text: new TextDecoder(encoding, { fatal: true }).decode(bytes) };
  } catch {
    return { error: "テキストファイルとして読み込めませんでした。" };
  }
}

export function decodeNoteFileBytes(bytes: Uint8Array): NoteFileDecodeResult {
  if (bytes.length === 0) return { error: "空のファイルは取り込めません。" };
  // NULバイトを含むものはテキストファイルとして扱わない。
  if (bytes.includes(0)) return { error: "テキストファイルとして読み込めませんでした。" };

  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return decodeWith("utf-8", bytes.subarray(3));
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return decodeWith("utf-16le", bytes.subarray(2));
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return decodeWith("utf-16be", bytes.subarray(2));
  }

  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
  } catch {
    // UTF-8として不正な場合はShift_JISとして読み直す。
    return decodeWith("shift_jis", bytes);
  }
}

export function insertNoteText(value: string, text: string, start: number, end = start): { value: string; caret: number } {
  const length = value.length;
  const insertionStart = Math.max(0, Math.min(start, length));
  const insertionEnd = Math.max(insertionStart, Math.min(end, length));
  return {
    value: `${value.slice(0, insertionStart)}${text}${value.slice(insertionEnd)}`,
    caret: insertionStart + text.length,
  };
}
