import { build } from "esbuild";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { gzipSync, brotliCompressSync, constants } from "node:zlib";
import { spawnSync } from "node:child_process";
import os from "node:os";
import { workloads } from "./workloads.mjs";
function size(buffer) {
  return {
    raw: buffer.length,
    gzip: gzipSync(buffer, { level: 9 }).length,
    brotli: brotliCompressSync(buffer, {
      params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
    }).length,
  };
}
async function bundle(contents) {
  return (
    await build({
      stdin: { contents, resolveDir: process.cwd(), loader: "js" },
      bundle: true,
      minify: true,
      format: "esm",
      target: "es2022",
      write: false,
    })
  ).outputFiles[0].contents;
}
const sizes = {
  typescriptCore: size(
    await bundle("export {StreamEngine} from './dist/index.js'"),
  ),
  typescriptDOMWithRegistry: size(
    await bundle(
      "export {StreamEngine} from './dist/index.js';export {createRenderer,consume} from './dist/dom.js';export {createLibrary} from './dist/library.js';",
    ),
  ),
  typescriptDOMWithRegistryAndPrompt: size(
    await bundle(
      "export {StreamEngine} from './dist/index.js';export {createRenderer,consume} from './dist/dom.js';export {createLibrary} from './dist/library.js';export {generatePrompt} from './dist/prompt.js';",
    ),
  ),
  wasmBridge: size(
    await bundle("export {createWasmEngine} from './dist/wasm.js'"),
  ),
  typescriptDOM: size(
    await bundle(
      "export {StreamEngine} from './dist/index.js'; export {createRenderer,consume} from './dist/dom.js'",
    ),
  ),
  wasmDOMBridge: size(
    await bundle(
      "export {createWasmEngine} from './dist/wasm.js'; export {createRenderer,consume} from './dist/dom.js'",
    ),
  ),
  wasmBinary: size(readFileSync("dist/engine.wasm")),
  css: size(readFileSync("dist/style.css")),
};
const runs = [];
for (const w of workloads)
  for (const kind of ["ts", "wasm"]) {
    const r = spawnSync(process.execPath, ["bench/worker.mjs", kind, w.name], {
      encoding: "utf8",
      timeout: 120000,
    });
    if (r.status !== 0)
      throw new Error(r.stderr || r.error?.message || "Worker failed");
    const data = JSON.parse(r.stdout);
    runs.push(data);
    console.log(`${w.name} / ${kind}: ${data.p50Ms.toFixed(3)} ms median`);
  }
for (const w of workloads) {
  const [a, b] = runs.filter((r) => r.workload === w.name);
  if (a.snapshotSHA256 !== b.snapshotSHA256)
    throw new Error("Parity failed: " + w.name);
}
const version = (cmd) =>
  spawnSync(cmd, ["--version"], { encoding: "utf8" }).stdout.trim();
const report = {
  timestamp: new Date().toISOString(),
  environment: {
    os: os.type(),
    release: os.release(),
    arch: os.arch(),
    cpu: os.cpus()[0].model,
    node: process.version,
    rust: version("rustc"),
    esbuild: JSON.parse(readFileSync("node_modules/esbuild/package.json"))
      .version,
  },
  sizes,
  runs,
  method:
    "Fresh Node process per engine/workload; 10 warmups then 50 sessions. Timed session includes instantiation, byte transfer, parsing/validation, change output decoding, snapshot and disposal. Wasm compilation is separate. No DOM, network or model latency. RSS is whole-process peak, not isolated engine memory. Compression is per delivered file; Wasm totals include bridge + binary.",
};
mkdirSync("bench/results", { recursive: true });
writeFileSync(
  "bench/results/latest.json",
  JSON.stringify(report, null, 2) + "\n",
);
const rows = workloads.map((w) => {
  const [a, b] = runs.filter((r) => r.workload === w.name);
  return `| ${w.name} | ${a.p50Ms.toFixed(3)} | ${b.p50Ms.toFixed(3)} | ${a.p95Ms.toFixed(3)} | ${b.p95Ms.toFixed(3)} |`;
});
const sizeRows = Object.entries(sizes).map(
  ([k, v]) => `| ${k} | ${v.raw} | ${v.gzip} | ${v.brotli} |`,
);
writeFileSync(
  "bench/results/latest.md",
  `# Local benchmark\n\n${report.timestamp}\n\n${report.environment.cpu}; ${report.environment.os} ${report.environment.arch}; Node ${process.version}.\n\n${report.method}\n\n| Workload | TS p50 ms | Wasm p50 ms | TS p95 ms | Wasm p95 ms |\n|---|---:|---:|---:|---:|\n${rows.join("\n")}\n\n| Artifact | Raw bytes | Gzip bytes | Brotli bytes |\n|---|---:|---:|---:|\n${sizeRows.join("\n")}\n\nOne local run, not a general performance guarantee. See [raw results](latest.json) for input sizes, CPU time, compile/first-session timing, snapshot hashes and whole-process memory measurements.\n`,
);
console.log("Saved bench/results/latest.{json,md}");
