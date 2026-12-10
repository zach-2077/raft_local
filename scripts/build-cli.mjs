import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { build } from "esbuild";

const outfile = resolve("out/cli/lraft.mjs");
mkdirSync(dirname(outfile), { recursive: true });

await build({
  entryPoints: [resolve("src/cli/lraft.ts")],
  outfile,
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  banner: {
    js: "#!/usr/bin/env node",
  },
});

chmodSync(outfile, 0o755);

const wrapper = resolve("out/cli/lraft");
writeFileSync(
  wrapper,
  `#!/bin/sh\nexec node "$(dirname "$0")/lraft.mjs" "$@"\n`,
  { mode: 0o755 },
);
chmodSync(wrapper, 0o755);
