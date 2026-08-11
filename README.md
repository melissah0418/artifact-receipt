# artifact-receipt

Release engineers who ship binaries, tarballs, or build folders need a portable, human-readable checksum record they can attach to a GitHub Release or CI log — without standing up signing infrastructure. **artifact-receipt** hashes files to deterministic `receipt.json` + `receipt.md` (SHA-256 only). Nearest tools are `sha256sum` / `shasum` (no structured JSON+Markdown pair or Action wrapper) and Syft/cosign (SBOMs and signatures; heavier than a plain receipt).

## 60-second quickstart

### bash

```bash
# from the repository root
npm install
npm test
node dist/src/cli.js --help
node dist/src/cli.js generate \
  --created-at 2026-01-01T00:00:00.000Z \
  --out-dir ./out \
  --name demo \
  --root ./fixtures/sample-artifacts \
  -- ./fixtures/sample-artifacts
node dist/src/cli.js verify --root ./fixtures/sample-artifacts ./out/demo.json
```

### PowerShell

```powershell
# from the repository root
npm install
npm test
node dist/src/cli.js --help
node dist/src/cli.js generate `
  --created-at 2026-01-01T00:00:00.000Z `
  --out-dir ./out `
  --name demo `
  --root ./fixtures/sample-artifacts `
  -- ./fixtures/sample-artifacts
node dist/src/cli.js verify --root ./fixtures/sample-artifacts ./out/demo.json
```

## What it does

1. Walks file and directory inputs (recursive for directories).
2. Computes SHA-256 for each regular file.
3. Writes `receipt.json` (machine) and/or `receipt.md` (human table).
4. Can re-verify a receipt against files on disk.

No network calls. No signing keys. Deterministic when `--created-at` is fixed.

## CLI

```
artifact-receipt generate [options] -- <path> [<path> ...]
artifact-receipt verify [options] <receipt.json>
```

| Option | Description |
| --- | --- |
| `--root <dir>` | Root for relative paths in the receipt |
| `--out-dir <dir>` | Where to write outputs |
| `--name <base>` | Base name (`receipt` → `receipt.json` / `receipt.md`) |
| `--format json\|md\|both` | Output format |
| `--created-at <iso>` | Fixed timestamp for reproducible receipts |

## GitHub Action example

```yaml
- uses: actions/checkout@v4

- name: Install artifact-receipt
  working-directory: path/to/artifact-receipt
  run: npm ci && npm run build

- name: Generate receipt for dist/
  uses: ./
  with:
    paths: |
      dist
    root: ${{ github.workspace }}
    out-dir: ./receipts
    name: release
    format: both
    created-at: ${{ github.event.head_commit.timestamp }}
```

### Action inputs

| Input | Required | Default | Description |
| --- | --- | --- | --- |
| `paths` | yes | — | Newline- or comma-separated files/dirs |
| `root` | no | `github.workspace` | Root for relative receipt paths |
| `out-dir` | no | `.` | Output directory |
| `name` | no | `receipt` | Base filename |
| `format` | no | `both` | `json`, `md`, or `both` |
| `created-at` | no | *(wall clock)* | ISO-8601 timestamp |

### Action outputs

| Output | Description |
| --- | --- |
| `json-path` | Path to JSON receipt |
| `md-path` | Path to Markdown receipt |
| `artifact-count` | Number of hashed files |

## Library API

```ts
import { writeReceipt, verifyReceipt, buildReceipt } from "artifact-receipt";

const { receipt, jsonPath, mdPath } = await writeReceipt({
  inputs: ["./dist"],
  root: process.cwd(),
  outDir: "./out",
  name: "release",
  format: "both",
  createdAt: "2026-01-01T00:00:00.000Z",
});
```

## Fixture

`fixtures/sample-artifacts/` contains `app.js`, `style.css`, and `README.txt`. The quickstart above proves hashing → dual receipts → verify.

## v0.2 limitations (honest)

- **No signing / attestations** — digests only; cosign/Sigstore/in-toto are out of scope for v0.1.
- **No ignore globs** — every regular file under a directory is hashed; `.gitignore`-style filters are v0.2.
- **No Merkle root / single aggregate hash** — per-file digests only.
- **Verify does not flag extras** — files present on disk but absent from the receipt are ignored.
- **Action expects a pre-built `dist/`** — composite runner shells out to `dist/src/cli.js`.

## License

MIT
