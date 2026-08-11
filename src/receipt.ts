import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { hashFile } from "./hash.js";
import { relativeToRoot, resolvePath } from "./paths.js";

/** Deterministic, case-sensitive string order (Windows-safe vs localeCompare). */
export function comparePosix(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export interface ReceiptArtifact {
  path: string;
  sha256: string;
  size: number;
}

export interface ArtifactReceipt {
  version: 1;
  algorithm: "sha256";
  createdAt: string;
  root: string;
  artifacts: ReceiptArtifact[];
}

export interface CollectOptions {
  /** Absolute or relative inputs (files or directories). */
  inputs: string[];
  /** Root used for relative paths in the receipt. */
  root: string;
  /** Working directory for resolving relative inputs. */
  cwd?: string;
}

export interface BuildReceiptOptions extends CollectOptions {
  /** ISO-8601 timestamp; defaults to Date.now(). */
  createdAt?: string;
  /** Clock inject for tests. */
  now?: () => Date;
}

/** Recursively list regular files under a directory (sorted). */
export async function listFilesRecursive(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listFilesRecursive(full)));
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  files.sort(comparePosix);
  return files;
}

/** Expand inputs into a sorted unique list of absolute file paths. */
export async function expandInputs(
  inputs: string[],
  cwd: string = process.cwd(),
): Promise<string[]> {
  if (inputs.length === 0) {
    throw new Error("At least one file or directory path is required");
  }

  const seen = new Set<string>();
  const files: string[] = [];

  for (const input of inputs) {
    const absolute = resolvePath(input, cwd);
    let info;
    try {
      info = await stat(absolute);
    } catch {
      throw new Error(`Path not found: ${input}`);
    }

    if (info.isFile()) {
      if (!seen.has(absolute)) {
        seen.add(absolute);
        files.push(absolute);
      }
    } else if (info.isDirectory()) {
      const nested = await listFilesRecursive(absolute);
      for (const f of nested) {
        if (!seen.has(f)) {
          seen.add(f);
          files.push(f);
        }
      }
    } else {
      throw new Error(`Unsupported path type: ${input}`);
    }
  }

  files.sort(comparePosix);
  return files;
}

/** Hash all inputs and build a deterministic receipt object. */
export async function buildReceipt(
  options: BuildReceiptOptions,
): Promise<ArtifactReceipt> {
  const cwd = options.cwd ?? process.cwd();
  const root = resolvePath(options.root, cwd);
  const createdAt =
    options.createdAt ?? (options.now ?? (() => new Date()))().toISOString();

  const files = await expandInputs(options.inputs, cwd);
  const artifacts: ReceiptArtifact[] = [];

  for (const absolutePath of files) {
    const hashed = await hashFile(absolutePath);
    artifacts.push({
      path: relativeToRoot(hashed.absolutePath, root),
      sha256: hashed.sha256,
      size: hashed.size,
    });
  }

  artifacts.sort((a, b) => comparePosix(a.path, b.path));

  return {
    version: 1,
    algorithm: "sha256",
    createdAt,
    root: relativeToRoot(root, cwd) === "" ? "." : relativeToRoot(root, cwd),
    artifacts,
  };
}

/** Render receipt as pretty JSON (stable key order via object construction). */
export function formatReceiptJson(receipt: ArtifactReceipt): string {
  return `${JSON.stringify(receipt, null, 2)}\n`;
}

/** Render receipt as a Markdown table for humans / PR comments. */
export function formatReceiptMarkdown(receipt: ArtifactReceipt): string {
  const lines: string[] = [
    "# Artifact Receipt",
    "",
    `- Algorithm: \`${receipt.algorithm}\``,
    `- Created: \`${receipt.createdAt}\``,
    `- Root: \`${receipt.root}\``,
    `- Artifacts: ${receipt.artifacts.length}`,
    "",
    "| Path | SHA-256 | Size (bytes) |",
    "| --- | --- | ---: |",
  ];

  for (const a of receipt.artifacts) {
    lines.push(`| \`${a.path}\` | \`${a.sha256}\` | ${a.size} |`);
  }

  lines.push("");
  return lines.join("\n");
}

export interface VerifyResult {
  ok: boolean;
  mismatches: Array<{
    path: string;
    expected: string;
    actual: string | null;
    reason: "missing" | "hash_mismatch" | "size_mismatch";
  }>;
  extras: string[];
}

/**
 * Re-hash files listed in a receipt and compare digests.
 * Missing files and hash mismatches fail verification.
 */
export async function verifyReceipt(
  receipt: ArtifactReceipt,
  options: { root: string; cwd?: string } = { root: process.cwd() },
): Promise<VerifyResult> {
  const cwd = options.cwd ?? process.cwd();
  const root = resolvePath(options.root, cwd);
  const mismatches: VerifyResult["mismatches"] = [];

  for (const artifact of receipt.artifacts) {
    const absolute = resolvePath(artifact.path, root);
    try {
      const hashed = await hashFile(absolute);
      if (hashed.sha256 !== artifact.sha256) {
        mismatches.push({
          path: artifact.path,
          expected: artifact.sha256,
          actual: hashed.sha256,
          reason: "hash_mismatch",
        });
      } else if (hashed.size !== artifact.size) {
        mismatches.push({
          path: artifact.path,
          expected: artifact.sha256,
          actual: hashed.sha256,
          reason: "size_mismatch",
        });
      }
    } catch {
      mismatches.push({
        path: artifact.path,
        expected: artifact.sha256,
        actual: null,
        reason: "missing",
      });
    }
  }

  return {
    ok: mismatches.length === 0,
    mismatches,
    extras: [],
  };
}
