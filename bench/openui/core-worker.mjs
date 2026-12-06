import { performance } from "node:perf_hooks";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  createLibrary,
  defineComponent,
  createStreamingParser,
} from "@openuidev/lang-core";
import { StreamEngine } from "../../dist/index.js";
import { createWasmEngine } from "../../dist/wasm.js";
import { makeLibrary } from "./library.mjs";
import {
  scenarios,
  sources,
  chunks,
  canonical,
  rillTree,
  openuiTree,
} from "./scenarios.mjs";
const [kind, name, size] = process.argv.slice(2);
const scenario = scenarios.find((s) => s.name === name);
if (!scenario) throw new Error("Unknown scenario");
const library = makeLibrary({ createLibrary, defineComponent }),
  schema = library.toJSONSchema();
const source = sources(scenario.tree)[kind === "openui" ? "openui" : "rill"];
const pieces = chunks(source, Number(size));
const compiled =
  kind === "wasm"
    ? new WebAssembly.Module(
        readFileSync(new URL("../../dist/engine.wasm", import.meta.url)),
      )
    : null;
async function session(validate = false) {
  const begin = performance.now();
  let final, engine;
  if (kind === "openui") {
    const decoder = new TextDecoder(),
      parser = createStreamingParser(schema);
    for (const chunk of pieces)
      parser.push(decoder.decode(chunk, { stream: true }));
    final = parser.push(decoder.decode(), true);
  } else {
    engine =
      kind === "wasm" ? await createWasmEngine(compiled) : new StreamEngine();
    for (const chunk of pieces) {
      const result = engine.push(chunk);
      if (result.errors.length) throw new Error(JSON.stringify(result.errors));
    }
    const result = engine.finish();
    if (result.errors.length) throw new Error("Rill finish error");
  }
  const elapsed = performance.now() - begin;
  let normalized;
  if (validate) {
    if (kind === "openui") {
      assert.deepEqual(final.meta.errors, []);
      assert.deepEqual(final.meta.unresolved, []);
      assert.equal(final.meta.incomplete, false);
      normalized = openuiTree(final.root);
    } else normalized = rillTree(engine.snapshot());
    assert.deepEqual(normalized, canonical(scenario.tree));
  }
  engine?.dispose();
  return { elapsed, normalized };
}
await session(true);
for (let i = 0; i < 10; i++) await session();
const samples = [];
const cpuBegin = process.cpuUsage();
for (let i = 0; i < 50; i++) samples.push((await session()).elapsed);
const cpu = process.cpuUsage(cpuBegin),
  last = await session(true);
samples.sort((a, b) => a - b);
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
    scenario: name,
    chunkBytes: Number(size),
    inputBytes: new TextEncoder().encode(source).length,
    chunks: pieces.length,
    p50Ms: samples[24],
    p95Ms: samples[47],
    samples: 50,
    warmups: 10,
    cpuMs: (cpu.user + cpu.system) / 1000,
    peakProcessRSSBytes: process.resourceUsage().maxRSS * 1024,
    normalizedSHA256: createHash("sha256")
      .update(JSON.stringify(stable(last.normalized)))
      .digest("hex"),
  }),
);
