# Architecture

## Goal

The MVP provides a predictable adapter between the official 3D Tiles validator
and CI policy. It does not reimplement the 3D Tiles specification. The wrapper
owns input checks, normalization, policy, baseline comparison, serialization,
and exit behavior; `3d-tiles-validator` owns format validation.

## Flow

```text
CLI arguments
    |
    v
input preflight --> 3d-tiles-validator --> normalized findings
                                              |
                         optional baseline ---+--> multiset diff
                                              |
                                              v
                                      threshold policy
                                              |
                                              v
                                canonical JSON + exit code
```

The implementation is split by responsibility:

- `src/validator.ts` is the upstream adapter and input preflight.
- `src/findings.ts` normalizes, sorts, counts, and fingerprints findings.
- `src/baseline.ts` validates baseline integrity and performs multiset diffing.
- `src/canonical.ts` provides recursively key-sorted JSON and hashing.
- `src/cli.ts` parses commands, applies policy, emits reports, and maps failures
  to exit codes.

## Report and fingerprint stability

Upstream validation results include a run date. The adapter reads the typed
`ValidationResult.issues` collection instead of forwarding serialized upstream
reports, so dates never enter the wrapper's model.

A finding fingerprint is SHA-256 over canonical JSON containing its type,
severity, path, message, and recursively normalized causes. Fingerprints do not
include array position, report path, counts, or a timestamp. Findings and nested
causes are sorted before serialization. Baseline diffing is a multiset operation,
so duplicate identical findings are counted correctly.

The invocation working directory is the logical project root. Inputs outside it
are rejected. Targets use normalized paths relative to that root, which keeps
`one/tileset.json` distinct from `two/tileset.json` while remaining portable when
the whole project moves. Baseline report references use only their filename.
Known absolute input, input-directory, and working-directory strings in upstream
paths and messages are replaced with stable tokens. Remaining common
machine-rooted paths are redacted before fingerprinting. This avoids encoding
workstation or CI directory layouts in reports. Canonical files use two-space
JSON, lexicographically sorted keys, UTF-8, and exactly one trailing newline.

## Baseline semantics

`snapshot` records the complete normalized finding set. A baseline binds to:

- schema version;
- normalized target path;
- upstream package name and exact version; and
- integrity-checked finding fingerprints.

`check --baseline` reports `new`, `unchanged`, and `resolved` findings. Only
`new` findings are evaluated against `--fail-on`. A message, path, type,
severity, or nested-cause change becomes one resolved finding plus one new
finding. Target or validator mismatches are operational errors rather than
silent suppression.

Baseline files are policy artifacts and should receive the same review as a CI
configuration change.

## Trust boundaries and failure behavior

The wrapper invokes the upstream library in-process and does not spawn a shell.
Only explicitly requested report or baseline paths are written. Before writing,
it compares resolved paths and filesystem device/inode identity so symlink and
hardlink aliases cannot overlap the input, baseline, or report. Canonical output
is first written to an exclusive sibling temporary file and atomically renamed,
so the write itself does not follow a destination link.

Exit code `1` is reserved for completed validation that violates policy. Bad
arguments, missing files, invalid or mismatched baselines, unexpected upstream
exceptions, and write failures return `2`. This separation lets CI distinguish a
content regression from a broken validation run.

The official package transitively includes native modules for image and package
handling. Node.js 22 is the supported runtime for this project and the CI
workflow pins it. JSON-only validation still loads the upstream package surface,
so installation must complete successfully even when a particular native path
is not exercised. The dependency graph is forced to `sharp` 0.35.0 because the
upstream package's declared 0.32 range is affected by published libvips security
advisories. The project remains source-only because npm does not propagate a
library package's overrides into consuming projects. Fixture, reproducibility,
and audit checks exercise the overridden root graph; upstream range resolution
or dependency isolation is required before any npm publication.

## Deliberate non-goals

The MVP accepts local `.json` tilesets only. It has no 3TZ or 3DTILES input,
directory discovery, network access policy, concurrency layer, SARIF conversion,
browser-based rendering, performance benchmark, or npm distribution. These are
separate product decisions and are not required to prove deterministic
validation and baseline gating.
