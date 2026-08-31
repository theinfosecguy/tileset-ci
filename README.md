# tileset-ci

`tileset-ci` is a small Node.js 22 CLI that turns the official
[`3d-tiles-validator`](https://www.npmjs.com/package/3d-tiles-validator) library
into a deterministic CI gate. It removes the upstream report timestamp, sorts
findings, fingerprints their stable content, and emits canonical JSON.

It is an independent community proof, not an official Cesium project. It does
not reimplement conformance rules. The scope is motivated by open upstream work
on [recursive report totals and report handling](https://github.com/CesiumGS/3d-tiles-validator/issues/268),
[build-machine packaging](https://github.com/CesiumGS/3d-tiles-validator/issues/275),
and [continuing after non-critical structural errors](https://github.com/CesiumGS/3d-tiles-validator/issues/360).

The MVP validates one local `.json` tileset at a time. Archive inputs such as
3TZ and 3DTILES are deliberately rejected until their path handling has dedicated
portable fixtures and tests. Inputs must be inside the invocation working
directory, which acts as the logical project root.

## Install and build

Requirements: Node.js 22 and npm.

```sh
npm ci
npm run build
```

Use the compiled CLI directly:

```sh
node dist/src/cli.js check fixtures/valid/tileset.json
```

The package also declares a `tileset-ci` binary, so it can be linked locally
with `npm link` when convenient.

This proof release is source-only and intentionally marked private in
`package.json`; it is not published to npm. The official validator currently
depends on `sharp` below 0.35.0. This repository's root-level override selects
the patched version, but npm does not propagate library overrides into a
consumer project. Clone the repository and use `npm ci` until the upstream
dependency range is updated or the adapter can be packaged without that tree.

## Commands

Validate a tileset and fail on errors:

```sh
tileset-ci check path/to/tileset.json
```

Change the policy threshold:

```sh
tileset-ci check path/to/tileset.json --fail-on warning
```

Supported thresholds are `error` (default), `warning`, `info`, and `none`.
`--output report.json` writes the exact same canonical report that is printed to
standard output.

Create an explicitly accepted baseline:

```sh
tileset-ci snapshot path/to/tileset.json --output .tileset-ci-baseline.json
```

Gate only newly introduced findings while still reporting unchanged and
resolved findings:

```sh
tileset-ci check path/to/tileset.json --baseline .tileset-ci-baseline.json
```

Snapshot creation returns success when validation completes, even if the
snapshot contains findings. This makes acceptance an explicit command. A check
without a baseline applies policy to every finding; a check with a baseline
applies policy only to findings in `diff.new`.

## Exit codes

| Code | Meaning |
| ---: | --- |
| `0` | Validation completed and policy passed, or a snapshot was written |
| `1` | Validation completed but findings violated policy |
| `2` | Usage, input, baseline, validator, or output operation failed |

Operational errors are also canonical JSON, with a stable error code. Human
help and version output are the only non-JSON command outputs.

## Determinism contract

- no timestamps or machine identifiers;
- recursively sorted object keys and one trailing newline;
- stable finding order;
- SHA-256 fingerprints over type, severity, path, message, and nested causes;
- exact upstream dependency pin (`3d-tiles-validator` 0.6.1);
- a tested root-level `sharp` 0.35.0 override for the upstream dependency tree;
- targets represented by normalized paths relative to the logical project root,
  so same-named files remain distinct without exposing absolute paths;
- baseline references reduced to portable filenames;
- known upstream filesystem paths rewritten as stable tokens and unknown
  machine-rooted paths redacted;
- recursive cause ordering that includes every descendant.

Run the fixture-backed test suite and an independent byte-for-byte check:

```sh
npm test
npm run repro
npm audit --audit-level=high
```

The invalid fixture intentionally produces four upstream errors. The valid
fixture produces none.

## MVP boundaries

This version intentionally omits archive inputs, directory/glob mode, SARIF,
remote resource fetching policy, browser or rendering benchmarks, and
performance regression measurement. It is also intentionally not distributed
through npm while the upstream dependency range requires a repository-level
override. Upstream issue type strings are documented as unstable, so an
upstream upgrade must be deliberate and existing baselines must be regenerated.

See [docs/architecture.md](docs/architecture.md) for design and trust-boundary
details.
