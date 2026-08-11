import path from "node:path";

/** Normalize a relative path for receipt entries (always POSIX separators). */
export function toReceiptPath(relativePath: string): string {
  return relativePath.split(path.sep).join("/").replace(/^\.\//, "");
}

/** Resolve and normalize an absolute path in a Windows/Linux-safe way. */
export function resolvePath(p: string, cwd: string = process.cwd()): string {
  return path.resolve(cwd, p);
}

/**
 * Return a path relative to root, using POSIX separators in the receipt.
 * Falls back to the absolute POSIX-normalized path when outside root.
 */
export function relativeToRoot(absolutePath: string, root: string): string {
  const rel = path.relative(root, absolutePath);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
    return toReceiptPath(absolutePath);
  }
  return toReceiptPath(rel);
}
