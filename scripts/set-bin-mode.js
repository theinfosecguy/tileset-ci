const { chmodSync } = require("node:fs");
const { resolve } = require("node:path");

chmodSync(resolve(__dirname, "../dist/src/cli.js"), 0o755);
