import assert from "node:assert/strict";
import test from "node:test";

import { ValidationIssue, ValidationIssueSeverity } from "3d-tiles-validator";

import { issueToFinding } from "../src/findings";

function nestedIssue(reverse: boolean): ValidationIssue {
  const root = new ValidationIssue("ROOT", "/", "root", ValidationIssueSeverity.ERROR);
  const first = new ValidationIssue("PARENT", "/same", "same", ValidationIssueSeverity.ERROR);
  const second = new ValidationIssue("PARENT", "/same", "same", ValidationIssueSeverity.ERROR);
  first.addCause(new ValidationIssue("CHILD_A", "/a", "a", ValidationIssueSeverity.WARNING));
  second.addCause(new ValidationIssue("CHILD_B", "/b", "b", ValidationIssueSeverity.WARNING));
  for (const cause of reverse ? [second, first] : [first, second]) root.addCause(cause);
  return root;
}

test("nested cause permutations have one canonical order and fingerprint", () => {
  const forward = issueToFinding(nestedIssue(false));
  const reversed = issueToFinding(nestedIssue(true));
  assert.deepEqual(forward, reversed);
  assert.equal(forward.fingerprint, reversed.fingerprint);
  assert.deepEqual(
    forward.causes.map((cause) => cause.causes[0]?.type),
    ["CHILD_A", "CHILD_B"],
  );
});
