import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { pipeline } from "node:stream/promises";

export interface HashedFile {
  absolutePath: string;
  sha256: string;
  size: number;
}

/** Stream a file and return its SHA-256 hex digest plus byte size. */
export async function hashFile(absolutePath: string): Promise<HashedFile> {
  const info = await stat(absolutePath);
  if (!info.isFile()) {
    throw new Error(`Not a regular file: ${absolutePath}`);
  }

  const hash = createHash("sha256");
  await pipeline(createReadStream(absolutePath), hash);
  return {
    absolutePath,
    sha256: hash.digest("hex"),
    size: info.size,
  };
}

/** Compute SHA-256 of an in-memory Buffer (used by tests). */
export function hashBuffer(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}
