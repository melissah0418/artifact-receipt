#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  verifyReceipt,
  writeReceipt,
  type ArtifactReceipt,
  type ReceiptFormat,
} from "./index.js";

const HELP = `artifact-receipt — SHA-256 receipt.json / receipt.md for release artifacts

Usage:
  artifact-receipt generate [options] -- <path> [<path> ...]
  artifact-receipt verify [options] <receipt.json>
  artifact-receipt --help

Commands:
  generate   Hash files/dirs and write receipt outputs (default if omitted)
  verify     Re-hash files listed in a receipt and compare digests

Generate options:
  --root <dir>         Root for relative paths in the receipt (default: cwd)
  --out-dir <dir>      Output directory (default: cwd)
  --name <base>        Base filename without extension (default: receipt)
  --format <fmt>       json | md | both (default: both)
  --created-at <iso>   Fixed ISO-8601 timestamp (deterministic receipts)

Verify options:
  --root <dir>         Root to resolve receipt paths against (default: cwd)

Exit codes:
  0  success / verify ok
  1  error or verify failed

Examples:
  artifact-receipt generate --out-dir ./out -- fixtures/sample-artifacts
  artifact-receipt generate --format json --name release -- ./dist/app.js ./dist/app.js.map
  artifact-receipt verify --root ./fixtures/sample-artifacts ./out/receipt.json
`;

interface GenerateArgs {
  command: "generate";
  help: boolean;
  root: string;
  outDir: string;
  name: string;
  format: ReceiptFormat;
  createdAt?: string;
  paths: string[];
}

interface VerifyArgs {
  command: "verify";
  help: boolean;
  root: string;
  receiptPath: string;
}

type CliArgs = GenerateArgs | VerifyArgs | { command: "help"; help: true };

function parseFormat(value: string): ReceiptFormat {
  if (value === "json" || value === "md" || value === "both") {
    return value;
  }
  throw new Error(`Invalid --format: ${value} (expected json|md|both)`);
}

function parseArgs(argv: string[]): CliArgs {
  if (argv.length === 0 || argv.includes("-h") || argv.includes("--help")) {
    return { command: "help", help: true };
  }

  let command: "generate" | "verify" = "generate";
  let start = 0;
  if (argv[0] === "generate" || argv[0] === "verify") {
    command = argv[0];
    start = 1;
  }

  const rootDefault = process.cwd();
  let root = rootDefault;
  let outDir = rootDefault;
  let name = "receipt";
  let format: ReceiptFormat = "both";
  let createdAt: string | undefined;
  const paths: string[] = [];
  let receiptPath = "";
  let sawDashDash = false;

  for (let i = start; i < argv.length; i++) {
    const a = argv[i];
    if (!sawDashDash && a === "--") {
      sawDashDash = true;
      continue;
    }
    if (!sawDashDash && (a === "-h" || a === "--help")) {
      return { command: "help", help: true };
    }
    if (!sawDashDash && a === "--root") {
      const next = argv[++i];
      if (!next) throw new Error("--root requires a value");
      root = path.resolve(next);
      continue;
    }
    if (!sawDashDash && a === "--out-dir") {
      const next = argv[++i];
      if (!next) throw new Error("--out-dir requires a value");
      outDir = path.resolve(next);
      continue;
    }
    if (!sawDashDash && a === "--name") {
      const next = argv[++i];
      if (!next) throw new Error("--name requires a value");
      name = next;
      continue;
    }
    if (!sawDashDash && a === "--format") {
      const next = argv[++i];
      if (!next) throw new Error("--format requires a value");
      format = parseFormat(next);
      continue;
    }
    if (!sawDashDash && a === "--created-at") {
      const next = argv[++i];
      if (!next) throw new Error("--created-at requires a value");
      createdAt = next;
      continue;
    }
    if (!sawDashDash && a.startsWith("-")) {
      throw new Error(`Unknown option: ${a}`);
    }
    if (command === "verify" && !receiptPath) {
      receiptPath = path.resolve(a);
    } else {
      paths.push(a);
    }
  }

  if (command === "verify") {
    if (!receiptPath) {
      throw new Error("verify requires a <receipt.json> path");
    }
    return { command: "verify", help: false, root, receiptPath };
  }

  if (paths.length === 0) {
    throw new Error("generate requires at least one path (after -- is optional)");
  }

  return {
    command: "generate",
    help: false,
    root,
    outDir,
    name,
    format,
    createdAt,
    paths,
  };
}

async function runGenerate(args: GenerateArgs): Promise<number> {
  const result = await writeReceipt({
    inputs: args.paths,
    root: args.root,
    outDir: args.outDir,
    name: args.name,
    format: args.format,
    createdAt: args.createdAt,
  });

  if (result.jsonPath) {
    console.log(`json: ${result.jsonPath}`);
  }
  if (result.mdPath) {
    console.log(`md: ${result.mdPath}`);
  }
  console.log(`artifacts: ${result.receipt.artifacts.length}`);
  for (const a of result.receipt.artifacts) {
    console.log(`  ${a.sha256}  ${a.path}`);
  }
  return 0;
}

async function runVerify(args: VerifyArgs): Promise<number> {
  const raw = await readFile(args.receiptPath, "utf8");
  const receipt = JSON.parse(raw) as ArtifactReceipt;
  if (receipt.version !== 1 || receipt.algorithm !== "sha256") {
    throw new Error("Unsupported receipt format (expected version 1 / sha256)");
  }

  const result = await verifyReceipt(receipt, { root: args.root });
  if (result.ok) {
    console.log(`OK — ${receipt.artifacts.length} artifact(s) match`);
    return 0;
  }

  console.error(`FAIL — ${result.mismatches.length} mismatch(es)`);
  for (const m of result.mismatches) {
    console.error(
      `  ${m.path}: ${m.reason}` +
        (m.actual ? ` expected=${m.expected} actual=${m.actual}` : ` expected=${m.expected}`),
    );
  }
  return 1;
}

async function main(): Promise<void> {
  let args: CliArgs;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${(err as Error).message}`);
    console.error("Run with --help for usage.");
    process.exitCode = 1;
    return;
  }

  if (args.command === "help" || args.help) {
    process.stdout.write(HELP);
    return;
  }

  try {
    if (args.command === "generate") {
      process.exitCode = await runGenerate(args);
    } else if (args.command === "verify") {
      process.exitCode = await runVerify(args);
    }
  } catch (err) {
    console.error(`Error: ${(err as Error).message}`);
    process.exitCode = 1;
  }
}

main();
