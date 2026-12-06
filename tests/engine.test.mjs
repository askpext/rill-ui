import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { StreamEngine, limits } from "../dist/index.js";
import { createWasmEngine } from "../dist/wasm.js";
const wasm = new WebAssembly.Module(
  readFileSync(new URL("../dist/engine.wasm", import.meta.url)),
);
const enc = new TextEncoder();
const up = (id, type = "text", parent = null, props = { text: id }) => ({
  op: "upsert",
  id,
  type,
  parent,
  props,
});
function run(engine, data, sizes = [data.length || 1]) {
  const changes = [],
    errors = [];
  let offset = 0,
    i = 0;
  while (offset < data.length) {
    const end = Math.min(data.length, offset + sizes[i++ % sizes.length]);
    const b = engine.push(data.subarray(offset, end));
    changes.push(...b.changes);
    errors.push(...b.errors);
    offset = end;
  }
  const b = engine.finish();
  changes.push(...b.changes);
  errors.push(...b.errors);
  const snapshot = engine.snapshot();
  engine.dispose();
  return { changes, errors, snapshot };
}
const encode = (ops) =>
  enc.encode(
    ops.map((v) => (typeof v === "string" ? v : JSON.stringify(v))).join("\n"),
  );
async function parity(data, sizes) {
  const a = run(new StreamEngine(), data, sizes),
    b = run(await createWasmEngine(wasm), data, sizes);
  assert.deepEqual(b, a);
  return a;
}
test("every UTF-8 byte boundary produces the same committed UI", async () => {
  const data = encode([
    up("root", "stack", null, {}),
    up("hello", "text", "root", { text: "こんにちは 👋 café" }),
    up("name", "input", "root", { label: "Name", value: "Ada" }),
  ]);
  const reference = await parity(data, [data.length]);
  for (const sizes of [[1], [2], [7], [3, 11, 1, 29]])
    assert.deepEqual(await parity(data, sizes), reference);
  for (let split = 1; split < data.length; split++)
    assert.deepEqual(await parity(data, [split, data.length]), reference);
});
test("partial operations stay invisible until newline or finish", async () => {
  for (const engine of [new StreamEngine(), await createWasmEngine(wasm)]) {
    assert.deepEqual(engine.push(enc.encode(JSON.stringify(up("a")))), {
      changes: [],
      errors: [],
    });
    assert.deepEqual(engine.snapshot(), []);
    assert.equal(engine.finish().changes.length, 1);
    assert.deepEqual(engine.finish(), { changes: [], errors: [] });
    assert.equal(engine.push(enc.encode(" ")).errors[0].code, "CLOSED");
    engine.dispose();
  }
});
test("invalid lines are atomic and following valid lines recover", async () => {
  const data = encode([
    "{",
    {},
    up("bad", "text", null, { html: "<script>" }),
    up("missing", "text", "absent"),
    up("good"),
  ]);
  const r = await parity(data, [17]);
  assert.deepEqual(
    r.errors.map((e) => e.code),
    ["JSON", "SCHEMA", "PROPS", "PARENT"],
  );
  assert.deepEqual(
    r.snapshot.map((n) => n.id),
    ["good"],
  );
});
test("cycles, noncontainer parents, changing containers and subtree removal", async () => {
  const r = await parity(
    encode([
      up("a", "stack", null, {}),
      up("b", "card", "a", { label: "B" }),
      up("c", "text", "b"),
      up("a", "stack", "b", {}),
      up("b", "text", "a"),
      up("x", "text", "c"),
      { op: "remove", id: "b" },
      { op: "remove", id: "missing" },
      up("d"),
      { op: "remove", id: "d", extra: true },
    ]),
    [11],
  );
  assert.deepEqual(
    r.errors.map((e) => e.code),
    ["CYCLE", "HAS_CHILDREN", "PARENT_TYPE", "NOT_FOUND", "SCHEMA"],
  );
  assert.deepEqual(
    r.snapshot.map((n) => n.id),
    ["a", "d"],
  );
});
test("invalid UTF-8 and CRLF", async () => {
  const good = enc.encode("\r\n" + JSON.stringify(up("ok")) + "\r\n");
  const bytes = new Uint8Array([0xff, 10, ...good]);
  const r = await parity(bytes, [1]);
  assert.equal(r.errors[0].code, "UTF8");
  assert.equal(r.snapshot.length, 1);
});
test("line limit discards through the next newline, then recovers", async () => {
  const r = await parity(
    enc.encode(
      "x".repeat(limits.lineBytes + 1) + "\n" + JSON.stringify(up("ok")),
    ),
    [65536],
  );
  assert.deepEqual(r.errors, [{ line: 1, code: "LINE_LIMIT" }]);
  assert.equal(r.snapshot[0].id, "ok");
});
test("stream budget closes the session", async () => {
  const data = enc.encode(" ".repeat(limits.streamBytes + 1));
  const r = await parity(data, [65536]);
  assert.equal(r.errors.at(-1).code, "STREAM_LIMIT");
});
test("snapshots cannot mutate engine state", async () => {
  for (const e of [new StreamEngine(), await createWasmEngine(wasm)]) {
    e.push(encode([up("a"), ""]));
    const s = e.snapshot();
    s[0].props.text = "changed";
    assert.equal(e.snapshot()[0].props.text, "a");
    e.dispose();
  }
});
test("deterministic malformed and valid corpus across random chunk sizes", async () => {
  let seed = 19;
  const random = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const ops = [up("root", "stack", null, {})];
  for (let i = 0; i < 500; i++) {
    ops.push(
      i % 7 === 0
        ? '{"op":'
        : i % 11 === 0
          ? up("n" + i, "progress", "root", { value: 101 })
          : up("n" + i, "text", "root", { text: "item " + i + " 🫧" }),
    );
  }
  const data = encode(ops);
  const reference = await parity(data, [data.length]);
  for (let i = 0; i < 10; i++)
    assert.deepEqual(
      await parity(
        data,
        Array.from({ length: 17 }, () => 1 + Math.floor(random() * 1024)),
      ),
      reference,
    );
});
