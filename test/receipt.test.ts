import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { hashBuffer, hashFile } from "../src/hash.js";
import { toReceiptPath, relativeToRoot } from "../src/paths.js";
import {
  buildReceipt,
  formatReceiptJson,
  formatReceiptMarkdown,
  verifyReceipt,
} from "../src/receipt.js";
import { writeReceipt } from "../src/index.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
// Compiled tests live in dist/test — package root is two levels up.
const PKG_ROOT = path.resolve(HERE, "..", "..");
const FIXTURES = path.join(PKG_ROOT, "fixtures", "sample-artifacts");

describe("hashFile / hashBuffer", () => {
  it("hashes known UTF-8 content to the expected SHA-256", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "artifact-receipt-hash-"));
    try {
      const file = path.join(dir, "hello.txt");
      await writeFile(file, "hello\n", "utf8");
      const hashed = await hashFile(file);
      assert.equal(
        hashed.sha256,
        hashBuffer("hello\n"),
      );
      assert.equal(hashed.size, Buffer.byteLength("hello\n"));
      assert.equal(
        hashed.sha256,
        "5891b5b522d5df086d0ff0b110fbd9d21bb4fc7163af34d08286a2e846f6be03",
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("paths", () => {
  it("normalizes separators to POSIX receipt paths", () => {
    assert.equal(toReceiptPath("a\\b\\c.txt"), "a/b/c.txt");
    assert.equal(toReceiptPath("a/b/c.txt"), "a/b/c.txt");
  });

  it("computes root-relative paths", () => {
    const absRoot = path.resolve("/tmp-root-artifact");
    const absFile = path.join(absRoot, "dist", "app.js");
    assert.equal(relativeToRoot(absFile, absRoot), "dist/app.js");
  });
});

describe("buildReceipt + writeReceipt", () => {
  it("hashes fixture directory into sorted receipt entries", async () => {
    const receipt = await buildReceipt({
      inputs: [FIXTURES],
      root: FIXTURES,
      createdAt: "2026-01-01T00:00:00.000Z",
    });

    assert.equal(receipt.version, 1);
    assert.equal(receipt.algorithm, "sha256");
    assert.equal(receipt.createdAt, "2026-01-01T00:00:00.000Z");
    assert.equal(receipt.artifacts.length, 3);

    const paths = receipt.artifacts.map((a) => a.path);
    assert.deepEqual(paths, ["README.txt", "app.js", "style.css"]);

    for (const a of receipt.artifacts) {
      assert.match(a.sha256, /^[a-f0-9]{64}$/);
      assert.ok(a.size > 0);
    }

    const app = receipt.artifacts.find((a) => a.path === "app.js");
    assert.ok(app);
    const expected = hashBuffer(await readFile(path.join(FIXTURES, "app.js")));
    assert.equal(app.sha256, expected);
  });

  it("writes both receipt.json and receipt.md", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "artifact-receipt-out-"));
    try {
      const result = await writeReceipt({
        inputs: [FIXTURES],
        root: FIXTURES,
        outDir: dir,
        name: "demo",
        format: "both",
        createdAt: "2026-01-01T00:00:00.000Z",
      });

      assert.ok(result.jsonPath);
      assert.ok(result.mdPath);

      const json = JSON.parse(await readFile(result.jsonPath!, "utf8"));
      assert.equal(json.artifacts.length, 3);
      assert.equal(json.algorithm, "sha256");

      const md = await readFile(result.mdPath!, "utf8");
      assert.match(md, /# Artifact Receipt/);
      assert.match(md, /app\.js/);
      assert.match(md, /sha256/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("formats markdown with a table row per artifact", () => {
    const md = formatReceiptMarkdown({
      version: 1,
      algorithm: "sha256",
      createdAt: "2026-01-01T00:00:00.000Z",
      root: ".",
      artifacts: [
        { path: "a.bin", sha256: "abc", size: 3 },
        { path: "b.bin", sha256: "def", size: 4 },
      ],
    });
    assert.match(md, /\| `a\.bin` \| `abc` \| 3 \|/);
    assert.match(md, /\| `b\.bin` \| `def` \| 4 \|/);

    const json = formatReceiptJson({
      version: 1,
      algorithm: "sha256",
      createdAt: "2026-01-01T00:00:00.000Z",
      root: ".",
      artifacts: [{ path: "a.bin", sha256: "abc", size: 3 }],
    });
    assert.equal(JSON.parse(json).artifacts[0].path, "a.bin");
  });
});

describe("verifyReceipt", () => {
  it("passes when files match and fails when a file changes", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "artifact-receipt-verify-"));
    try {
      const nested = path.join(dir, "bundle");
      await mkdir(nested, { recursive: true });
      const file = path.join(nested, "payload.txt");
      await writeFile(file, "stable-payload\n", "utf8");

      const receipt = await buildReceipt({
        inputs: [nested],
        root: nested,
        createdAt: "2026-01-01T00:00:00.000Z",
      });

      const ok = await verifyReceipt(receipt, { root: nested });
      assert.equal(ok.ok, true);
      assert.equal(ok.mismatches.length, 0);

      await writeFile(file, "tampered\n", "utf8");
      const bad = await verifyReceipt(receipt, { root: nested });
      assert.equal(bad.ok, false);
      assert.equal(bad.mismatches[0]?.reason, "hash_mismatch");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("reports missing artifacts", async () => {
    const receipt = await buildReceipt({
      inputs: [FIXTURES],
      root: FIXTURES,
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    const empty = await mkdtemp(path.join(tmpdir(), "artifact-receipt-empty-"));
    try {
      const result = await verifyReceipt(receipt, { root: empty });
      assert.equal(result.ok, false);
      assert.ok(result.mismatches.every((m) => m.reason === "missing"));
    } finally {
      await rm(empty, { recursive: true, force: true });
    }
  });
});
