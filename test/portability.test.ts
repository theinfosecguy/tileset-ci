import assert from "node:assert/strict";
import test from "node:test";

import { createFindingTextSanitizer } from "../src/portability";

test("upstream input, workspace, URI, and unknown temporary paths are portable", () => {
  const first = createFindingTextSanitizer({
    inputPaths: ["/Users/alice/work/data/tileset.json"],
    workingDirectories: ["/Users/alice/work"],
  });
  const second = createFindingTextSanitizer({
    inputPaths: ["/home/bob/project/data/tileset.json"],
    workingDirectories: ["/home/bob/project"],
  });

  const firstMessage = first.message(
    "Could not read file:///Users/alice/work/data/tileset.json from /Users/alice/work; cache /private/var/folders/random/cache.bin",
  );
  const secondMessage = second.message(
    "Could not read file:///home/bob/project/data/tileset.json from /home/bob/project; cache /tmp/random/cache.bin",
  );
  assert.equal(firstMessage, secondMessage);
  assert.equal(
    firstMessage,
    "Could not read <INPUT> from <WORKDIR>; cache <ABSOLUTE_PATH>",
  );
  assert.equal(first.path("/root/content//Users/alice/work/data/tileset.json"), "/root/content/<INPUT>");
});
