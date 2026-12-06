import { mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const frontendDirectory = path.dirname(fileURLToPath(import.meta.url));
const distributionDirectory = path.join(frontendDirectory, "dist");
const generatedDirectory = path.resolve(frontendDirectory, "../generated");

async function collectFiles(directory, relativeDirectory = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const relativePath = path.join(relativeDirectory, entry.name);
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...await collectFiles(absolutePath, relativePath));
    } else {
      files.push({ absolutePath, relativePath });
    }
  }

  return files;
}

function quoteCpp(value) {
  return JSON.stringify(value.replaceAll("\\", "/"));
}

function quoteResourcePath(value) {
  return value.replaceAll("\\", "\\\\").replaceAll("/", "\\\\");
}

function mimeType(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  if (extension === ".html") return "text/html; charset=utf-8";
  if (extension === ".js") return "text/javascript; charset=utf-8";
  if (extension === ".css") return "text/css; charset=utf-8";
  if (extension === ".svg") return "image/svg+xml";
  if (extension === ".png") return "image/png";
  if (extension === ".woff2") return "font/woff2";
  if (extension === ".json") return "application/json; charset=utf-8";
  return "application/octet-stream";
}

const files = await collectFiles(distributionDirectory);
if (files.length === 0 || !files.some((file) => file.relativePath === "index.html")) {
  throw new Error("Viteのビルド成果物が見つかりません。");
}

await mkdir(generatedDirectory, { recursive: true });

const entries = files.map((file, index) => ({
  ...file,
  id: 1000 + index,
  urlPath: file.relativePath === "index.html" ? "/" : `/${file.relativePath.replaceAll("\\", "/")}`,
}));

const resourceFile = [
  "#include <windows.h>",
  ...entries.map((entry) => `${entry.id} RCDATA \"${quoteResourcePath(path.join("frontend", "dist", entry.relativePath))}\"`),
  "",
].join("\r\n");

const headerFile = [
  "#pragma once",
  "#include <cstddef>",
  "struct EmbeddedFrontendResource { int id; const char* path; const char* contentType; };",
  `inline constexpr EmbeddedFrontendResource kEmbeddedFrontendResources[] = {${entries.map((entry) => `{${entry.id}, ${quoteCpp(entry.urlPath)}, ${quoteCpp(mimeType(entry.relativePath))}}`).join(",")}};`,
  `inline constexpr std::size_t kEmbeddedFrontendResourceCount = ${entries.length};`,
  "",
].join("\r\n");

await writeFile(path.join(generatedDirectory, "frontend_resources.rc"), resourceFile, "utf8");
await writeFile(path.join(generatedDirectory, "frontend_resources.h"), headerFile, "utf8");
