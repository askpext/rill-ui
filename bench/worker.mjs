import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { createHash } from "node:crypto";
import { StreamEngine } from "../dist/index.js";
import { createWasmEngine } from "../dist/wasm.js";
import { workloads, execute } from "./workloads.mjs";
const kind = process.argv[2],
  workload = workloads.find((w) => w.name === process.argv[3]);
if (!workload || !["ts", "wasm"].includes(kind))
  throw new Error("Bad benchmark arguments");
const bytes = readFileSync(new URL("../dist/engine.wasm", import.meta.url));
const initialRSS = process.memoryUsage().rss;
let start = performance.now();
const module = kind === "wasm" ? await WebAssembly.compile(bytes) : null;
const compileMs = performance.now() - start;
const create = () =>
  kind === "ts" ? new StreamEngine() : createWasmEngine(module);
start = performance.now();
execute(await create(), workload);
const firstSessionMs = performance.now() - start;
for (let i = 0; i < 10; i++) execute(await create(), workload);
const samples = [];
const cpuStart = process.cpuUsage();
const beforeHeap = process.memoryUsage().heapUsed;
let snapshot;
for (let i = 0; i < 50; i++) {
  start = performance.now();
  snapshot = execute(await create(), workload);
  samples.push(performance.now() - start);
}
const cpu = process.cpuUsage(cpuStart);
samples.sort((a, b) => a - b);
// Stable key order for cross-language snapshot comparison.
function canonical(v) {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === "object")
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, canonical(v[k])]),
    );
  return v;
}
console.log(
  JSON.stringify({
    engine: kind,
    workload: workload.name,
    inputBytes: workload.bytes.length,
    operations: workload.operations,
    chunkBytes: workload.chunkBytes,
    samples: 50,
    warmups: 10,
    compileMs,
    firstSessionMs,
    p50Ms: samples[24],
    p95Ms: samples[47],
    cpuMs: (cpu.user + cpu.system) / 1000,
    initialRSSBytes: initialRSS,
    peakProcessRSSBytes: process.resourceUsage().maxRSS * 1024,
    heapAfterBytes: process.memoryUsage().heapUsed,
    heapBeforeBytes: beforeHeap,
    snapshotSHA256: createHash("sha256")
      .update(JSON.stringify(canonical(snapshot)))
      .digest("hex"),
  }),
);
