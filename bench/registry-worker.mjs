import { performance } from "node:perf_hooks";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { StreamEngine } from "../dist/index.js";
import { createLibrary } from "../dist/library.js";
import { createWasmEngine } from "../dist/wasm.js";
import { workloads, execute } from "./workloads.mjs";
const kind = process.argv[2],
  name = process.argv[3];
const Before = (await import("../artifacts/registry-baseline/core.js"))
  .StreamEngine;
const library = createLibrary(
  JSON.parse(readFileSync("examples/custom.manifest.json")).components,
);
const customLines = [
  {
    op: "upsert",
    id: "root",
    type: "Panel",
    parent: null,
    props: { label: "Metrics" },
  },
];
for (let i = 0; i < 1000; i++)
  customLines.push({
    op: "upsert",
    id: "m" + i,
    type: "Metric",
    parent: "root",
    props: {
      label: "Score " + i,
      value: i % 101,
      tone: "positive",
      samples: [1, 2, 3],
      detail: { enabled: true, note: null },
    },
  });
const custom = {
  name: "custom-metrics-1000",
  operations: customLines.length,
  chunkBytes: 1024,
  bytes: new TextEncoder().encode(
    customLines.map((x) => JSON.stringify(x)).join("\n") + "\n",
  ),
};
const workload =
  name === custom.name ? custom : workloads.find((w) => w.name === name);
if (!workload) throw new Error("Unknown workload");
const wasm =
  kind === "wasm-custom"
    ? new WebAssembly.Module(readFileSync("dist/engine.wasm"))
    : null;
const create = () =>
  kind === "before"
    ? new Before()
    : kind === "wasm-custom"
      ? createWasmEngine(wasm, library)
      : new StreamEngine(name === custom.name ? library : undefined);
let last;
function hash(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
for (let i = 0; i < 10; i++) execute(await create(), workload);
const times = [];
for (let i = 0; i < 50; i++) {
  const start = performance.now();
  last = execute(await create(), workload);
  times.push(performance.now() - start);
}
times.sort((a, b) => a - b);
// Snapshot key order differs across languages; canonicalize before hashing.
function stable(v) {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === "object")
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, stable(v[k])]),
    );
  return v;
}
console.log(
  JSON.stringify({
    engine: kind,
    workload: name,
    p50Ms: times[24],
    p95Ms: times[47],
    warmups: 10,
    samples: 50,
    operations: workload.operations,
    inputBytes: workload.bytes.length,
    chunkBytes: workload.chunkBytes,
    snapshotSHA256: hash(stable(last)),
  }),
);
