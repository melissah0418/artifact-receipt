import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  buildReceipt,
  formatReceiptJson,
  formatReceiptMarkdown,
  type ArtifactReceipt,
  type BuildReceiptOptions,
} from "./receipt.js";
import { resolvePath } from "./paths.js";

export type ReceiptFormat = "json" | "md" | "both";

export interface WriteReceiptOptions extends BuildReceiptOptions {
  outDir: string;
  name?: string;
  format?: ReceiptFormat;
}

export interface WriteReceiptResult {
  receipt: ArtifactReceipt;
  jsonPath: string | null;
  mdPath: string | null;
}

/** Build a receipt and write json/md files to outDir. */
export async function writeReceipt(
  options: WriteReceiptOptions,
): Promise<WriteReceiptResult> {
  const format = options.format ?? "both";
  const name = options.name ?? "receipt";
  const outDir = resolvePath(options.outDir, options.cwd ?? process.cwd());
  await mkdir(outDir, { recursive: true });

  const receipt = await buildReceipt(options);
  let jsonPath: string | null = null;
  let mdPath: string | null = null;

  if (format === "json" || format === "both") {
    jsonPath = path.join(outDir, `${name}.json`);
    await writeFile(jsonPath, formatReceiptJson(receipt), "utf8");
  }
  if (format === "md" || format === "both") {
    mdPath = path.join(outDir, `${name}.md`);
    await writeFile(mdPath, formatReceiptMarkdown(receipt), "utf8");
  }

  return { receipt, jsonPath, mdPath };
}

export {
  buildReceipt,
  formatReceiptJson,
  formatReceiptMarkdown,
  verifyReceipt,
  expandInputs,
  listFilesRecursive,
} from "./receipt.js";
export type {
  ArtifactReceipt,
  ReceiptArtifact,
  BuildReceiptOptions,
  VerifyResult,
} from "./receipt.js";
export { hashFile, hashBuffer } from "./hash.js";
export type { HashedFile } from "./hash.js";
export { toReceiptPath, relativeToRoot, resolvePath } from "./paths.js";
