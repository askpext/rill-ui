import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { gzipSync } from "node:zlib";
import assert from "node:assert/strict";
import os from "node:os";
import { chromium } from "playwright-core";
import { serve } from "../scripts/serve.mjs";
import { scenarios, sources } from "./openui/scenarios.mjs";
const baseline = "78cc5e2374767ab42202407ab933a2772caee9df";
function git(path) {
  const r = spawnSync("git", ["show", baseline + ":" + path], {
    encoding: "utf8",
  });
  if (r.status !== 0)
    throw new Error(
      "Baseline unavailable; use a full git checkout. " + r.stderr,
    );
  return r.stdout;
}
mkdirSync("artifacts/registry-baseline", { recursive: true });
mkdirSync("artifacts/openui", { recursive: true });
for (const file of ["index", "dom"])
  writeFileSync(
    `artifacts/registry-baseline/${file}.ts`,
    git(`src/${file}.ts`),
  );
const config = {
  bundle: true,
  minify: true,
  format: "esm",
  target: "es2022",
  write: false,
};
async function bundle(contents) {
  return (
    await build({ ...config, stdin: { contents, resolveDir: process.cwd() } })
  ).outputFiles[0].contents;
}
const beforeCore = await bundle(
  "export {StreamEngine} from './artifacts/registry-baseline/index.ts';",
);
writeFileSync("artifacts/registry-baseline/core.js", beforeCore);
const beforeBrowser = await bundle(
  "import {StreamEngine} from './artifacts/registry-baseline/index.ts'; import {createRenderer} from './artifacts/registry-baseline/dom.ts'; export function start(host){return createRenderer(host,{engine:new StreamEngine(),onError:e=>{throw new Error(JSON.stringify(e));}});}",
);
const currentBrowser = (
  await build({ ...config, entryPoints: ["bench/openui/browser-rill.mjs"] })
).outputFiles[0].contents;
writeFileSync("artifacts/openui/rill-before.js", beforeBrowser);
writeFileSync("artifacts/openui/rill-current.js", currentBrowser);
const sizes = {};
function size(data) {
  return { raw: data.length, gzip: gzipSync(data, { level: 9 }).length };
}
const dom =
  "export {StreamEngine} from './dist/index.js';export {createRenderer,consume} from './dist/dom.js';";
sizes.beforeCore = size(beforeCore);
sizes.beforeDOM = size(
  await bundle(
    "export {StreamEngine} from './artifacts/registry-baseline/index.ts';export {createRenderer,consume} from './artifacts/registry-baseline/dom.ts';",
  ),
);
sizes.currentCore = size(
  await bundle("export {StreamEngine} from './dist/index.js';"),
);
sizes.currentDOM = size(await bundle(dom));
sizes.withRegistry = size(
  await bundle(dom + "export {createLibrary} from './dist/library.js';"),
);
sizes.withRegistryAndPrompt = size(
  await bundle(
    dom +
      "export {createLibrary} from './dist/library.js';export {generatePrompt} from './dist/prompt.js';",
  ),
);
sizes.beforeWasm = JSON.parse(
  git("bench/results/latest.json"),
).sizes.wasmBinary;
sizes.currentWasm = size(readFileSync("dist/engine.wasm"));
// Guard delivered sizes, not npm unpacked sizes. These budgets cover all public exports in the named tier.
const budgets = {
  currentCore: 2560,
  currentDOM: 4096,
  withRegistry: 5120,
  withRegistryAndPrompt: 6144,
};
for (const [name, max] of Object.entries(budgets)) {
  console.log(`${name}: ${sizes[name].gzip} gzip bytes (budget ${max})`);
  assert.ok(sizes[name].gzip <= max, `${name} exceeds gzip budget`);
}
const runs = [];
const jobs = [
  "small-form",
  "dashboard-1000",
  "updates-1000",
  "bytewise-form",
].flatMap((name) => ["before", "current"].map((engine) => ({ name, engine })));
jobs.push(
  { name: "custom-metrics-1000", engine: "current" },
  { name: "custom-metrics-1000", engine: "wasm-custom" },
);
for (const { name, engine } of jobs) {
  const r = spawnSync(
    process.execPath,
    ["bench/registry-worker.mjs", engine, name],
    { encoding: "utf8", timeout: 120000 },
  );
  if (r.status !== 0)
    throw new Error(r.stderr || r.error?.message || "Worker failed");
  const data = JSON.parse(r.stdout);
  runs.push(data);
  console.log(`${name} / ${engine}: ${data.p50Ms.toFixed(3)} ms`);
}
for (const name of new Set(runs.map((r) => r.workload)))
  assert.equal(
    new Set(
      runs.filter((r) => r.workload === name).map((r) => r.snapshotSHA256),
    ).size,
    1,
    `Snapshot mismatch: ${name}`,
  );
const server = await serve(0);
let browser;
const domRuns = [];
try {
  browser = await chromium.launch(
    process.env.RILL_CHROMIUM_PATH
      ? { executablePath: process.env.RILL_CHROMIUM_PATH }
      : process.platform === "win32"
        ? { channel: "msedge" }
        : {},
  );
  for (const delivery of ["stream", "whole-source"]) {
    const pair = [];
    for (const engine of ["before", "current"]) {
      const page = await browser.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      try {
        await page.goto(
          `http://127.0.0.1:${server.address().port}/bench/openui/runner.html?engine=rill-${engine}`,
        );
        await page.waitForFunction(() => window.ready);
        const source = sources(
          scenarios.find((s) => s.name === "dashboard-1000").tree,
        ).rill;
        const data = await page.evaluate(
          (input) => window.runComparison(input),
          {
            source,
            size: delivery === "stream" ? 1024 : Buffer.byteLength(source),
          },
        );
        assert.deepEqual(errors, []);
        pair.push(data.final);
        const { final, ...timings } = data;
        domRuns.push({ engine, delivery, ...timings });
        console.log(
          `DOM / ${delivery} / ${engine}: ${data.p50Ms.toFixed(3)} ms`,
        );
      } finally {
        await page.close();
      }
    }
    assert.deepEqual(pair[1], pair[0]);
  }
  const report = {
    timestamp: new Date().toISOString(),
    baseline,
    environment: {
      node: process.version,
      os: os.type(),
      cpu: os.cpus()[0].model,
      browser: browser.version(),
    },
    sizes,
    budgets,
    runs,
    domRuns,
    method:
      "Same-machine before/after. Before code rebuilt from pinned Git commit; current includes generic schema validation, custom renderer lifecycle and child-count/append-path optimizations. JS bundles minified with identical esbuild options; gzip level 9; CSS excluded. Node includes session creation, stream processing, snapshot and disposal (10 warmups, 50 samples). Browser 1000 text nodes, same comparison harness (3 warmups,15 samples), 1 KiB chunks or whole-source, synchronous commits; excludes network, paint and disposal. Custom case has 1000 nested-prop Metric nodes under Panel; TS and Wasm hashes must match. Wasm compilation and createLibrary validation are outside timing. Before Wasm size is the original recorded artifact, not rebuilt.",
  };
  mkdirSync("bench/results", { recursive: true });
  writeFileSync(
    "bench/results/registry.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  const sizeRows = Object.entries(sizes).map(
    ([k, v]) => `| ${k} | ${v.raw} | ${v.gzip} |`,
  );
  const rows = runs.map(
    (r) =>
      `| ${r.workload} | ${r.engine} | ${r.p50Ms.toFixed(3)} | ${r.p95Ms.toFixed(3)} |`,
  );
  const domRows = domRuns.map(
    (r) =>
      `| ${r.delivery} | ${r.engine} | ${r.p50Ms.toFixed(3)} | ${r.p95Ms.toFixed(3)} |`,
  );
  writeFileSync(
    "bench/results/registry.md",
    `# Registry cost and regression checks\n\n${report.timestamp}; ${report.environment.cpu}; ${report.environment.os}; Node ${process.version}; Chromium ${report.environment.browser}.\n\n${report.method}\n\n## Delivered bytes\n\n| Tier | Minified bytes | Gzip bytes |\n|---|---:|---:|\n${sizeRows.join("\n")}\n\nPrompt generation is a separate import. A custom-component browser can import the registry without including prompt instructions. CI enforces gzip ceilings: core 2.5 KiB, core + DOM 4 KiB, plus registry 5 KiB, plus registry and prompts 6 KiB.\n\n## Engine sessions\n\n| Case | Engine | p50 ms | p95 ms |\n|---|---|---:|---:|\n${rows.join("\n")}\n\n## 1000-node DOM\n\n| Delivery | Version | p50 ms | p95 ms |\n|---|---|---:|---:|\n${domRows.join("\n")}\n\nSee [raw results](registry.json), or run \`npm run bench:registry\` from a full Git checkout after building both backends. Performance measurements are local samples, not guarantees.\n`,
  );
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
