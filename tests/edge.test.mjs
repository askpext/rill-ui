import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { StreamEngine } from "../dist/index.js";
import { createWasmEngine } from "../dist/wasm.js";
const wasm = new WebAssembly.Module(
  readFileSync(new URL("../dist/engine.wasm", import.meta.url)),
);
const encoder = new TextEncoder();
test("bounded JSON depth, BOM, escaped strings and nonfinite numbers agree", async () => {
  const lines = [
    '{"op":"upsert","id":"s","type":"text","parent":null,"props":{"text":"\\ud800","text":"valid"}}',
    '{"op":"upsert","id":"p","type":"progress","parent":null,"props":{"value":1e400,"value":0}}',
    "\ufeff",
    "\ufeff{}",
    "\u00a0",
    " ".repeat(5),
    "[".repeat(40) + "0" + "]".repeat(40),
    '{"op":"upsert","id":"p","type":"progress","parent":null,"props":{"value":1e400}}',
    JSON.stringify({
      op: "upsert",
      id: "s",
      type: "text",
      parent: null,
      props: { text: '[[[ " \\ ]]' },
    }),
    '{"op":"upsert","id":"p","type":"progress","parent":null,"props":{"value":-0}}',
    '{"op":"upsert","id":"p","type":"progress","parent":null,"props":{"value":1.2345678901234567}}',
    '{"op":"upsert","id":"s","type":"text","parent":null,"props":{"text":"\\ud800"}}',
  ];
  const results = [];
  for (const engine of [new StreamEngine(), await createWasmEngine(wasm)]) {
    const batch = engine.push(encoder.encode(lines.join("\n") + "\n"));
    engine.finish();
    results.push({ batch, nodes: engine.snapshot() });
    engine.dispose();
  }
  assert.deepEqual(results[1], results[0]);
});
