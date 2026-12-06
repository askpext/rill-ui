import { generatePrompt } from "../dist/prompt.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { StreamEngine } from "../dist/index.js";
import { createLibrary } from "../dist/library.js";
import { createWasmEngine } from "../dist/wasm.js";
const module = new WebAssembly.Module(
  readFileSync(new URL("../dist/engine.wasm", import.meta.url)),
);
const custom = JSON.parse(
  readFileSync(new URL("../examples/custom.manifest.json", import.meta.url)),
).components;
const library = createLibrary(custom),
  enc = new TextEncoder();
const up = (id, type, parent, props) => ({
  op: "upsert",
  id,
  type,
  parent,
  props,
});
async function run(operations, chunkSize = 7, lib = library) {
  const source = enc.encode(
      operations.map((x) => JSON.stringify(x)).join("\n") + "\n",
    ),
    results = [];
  for (const engine of [
    new StreamEngine(lib),
    await createWasmEngine(module, lib),
  ]) {
    const changes = [],
      errors = [];
    for (let i = 0; i < source.length; i += chunkSize) {
      const b = engine.push(source.subarray(i, i + chunkSize));
      changes.push(...b.changes);
      errors.push(...b.errors);
    }
    const last = engine.finish();
    changes.push(...last.changes);
    errors.push(...last.errors);
    results.push({ changes, errors, nodes: engine.snapshot() });
    engine.dispose();
  }
  assert.deepEqual(results[1], results[0]);
  return results[0];
}
test("custom containers and nested props validate identically across byte boundaries", async () => {
  const ops = [
    up("panel", "Panel", null, { label: "Custom 👋" }),
    up("score", "Metric", "panel", {
      label: "Health",
      value: 54,
      tone: "positive",
      samples: [2, 34, 54],
      detail: { enabled: true, note: null },
    }),
  ];
  const reference = await run(ops, 1024);
  for (const n of [1, 2, 3, 17]) assert.deepEqual(await run(ops, n), reference);
  assert.equal(reference.errors.length, 0);
  assert.equal(reference.nodes.length, 2);
});
test("missing required, extra and invalid nested props leave previous values intact", async () => {
  const r = await run([
    up("score", "Metric", null, { label: "Good", value: 50 }),
    up("score", "Metric", null, { value: 51 }),
    up("score", "Metric", null, { label: "Bad", value: 101 }),
    up("score", "Metric", null, { label: "Bad", value: 51, tone: "invalid" }),
    up("score", "Metric", null, {
      label: "Bad",
      value: 51,
      samples: [1, "bad"],
    }),
    up("score", "Metric", null, {
      label: "Bad",
      value: 51,
      detail: { enabled: "yes" },
    }),
    up("score", "Metric", null, {
      label: "Bad",
      value: 51,
      detail: { enabled: true, unknown: 1 },
    }),
    up("score", "Metric", null, { label: "Bad", value: 51, onclick: "run()" }),
    up("child", "text", "score", { text: "No children allowed" }),
    up("unknown", "Unknown", null, {}),
  ]);
  assert.deepEqual(
    r.errors.map((e) => e.code),
    [...Array(7).fill("PROPS"), "PARENT_TYPE", "SCHEMA"],
  );
  assert.equal(r.nodes[0].props.label, "Good");
});
test("integer, scalar enum and required nullable properties agree", async () => {
  const lib = createLibrary({
    Counter: {
      props: {
        type: "object",
        properties: {
          n: { type: "integer", minimum: -3, maximum: 3, enum: [-3, 0, 3] },
          flag: { type: "boolean", enum: [true] },
          nil: { type: "null" },
        },
        required: ["n", "flag", "nil"],
      },
    },
  });
  const r = await run(
    [
      up("c", "Counter", null, { n: 3, flag: true, nil: null }),
      up("c", "Counter", null, { n: 1, flag: true, nil: null }),
      up("c", "Counter", null, { n: 1.5, flag: true, nil: null }),
      up("c", "Counter", null, { n: 0, flag: false, nil: null }),
      up("c", "Counter", null, { n: 0, flag: true }),
    ],
    1,
    lib,
  );
  assert.equal(r.errors.length, 4);
  assert.deepEqual(r.nodes[0].props, { n: 3, flag: true, nil: null });
});
test("parent counts survive reparent, replacement, removal and ID reuse", async () => {
  const r = await run([
    up("a", "Panel", null, { label: "A" }),
    up("b", "Panel", null, { label: "B" }),
    up("x", "Metric", "a", { label: "X", value: 1 }),
    up("x", "Metric", "b", { label: "X", value: 2 }),
    up("a", "text", null, { text: "Now a leaf" }),
    up("b", "text", null, { text: "Still has children" }),
    { op: "remove", id: "x" },
    up("b", "text", null, { text: "Now empty" }),
    { op: "remove", id: "a" },
    up("a", "Panel", null, { label: "Reused" }),
    up("y", "text", "a", { text: "Child" }),
    { op: "remove", id: "a" },
  ]);
  assert.deepEqual(
    r.errors.map((e) => e.code),
    ["HAS_CHILDREN"],
  );
  assert.deepEqual(
    r.nodes.map((n) => n.id),
    ["b"],
  );
});
test("unsupported or unbounded schema definitions fail before streams start", () => {
  const wrap = (props) => ({ Custom: { props } });
  for (const props of [
    { type: "object", properties: { x: { type: "string", pattern: ".*" } } },
    {
      type: "object",
      properties: { x: { type: "number", minimum: 2, maximum: 1 } },
    },
    { type: "object", properties: { x: { type: "number", enum: [Infinity] } } },
    { type: "object", properties: { x: { type: "string", enum: [] } } },
    { type: "object", properties: {}, required: ["absent"] },
    { type: "object", properties: {}, additionalProperties: true },
    { type: "object", properties: { x: { type: "array" } } },
  ])
    assert.throws(() => createLibrary(wrap(props)));
  assert.throws(() =>
    createLibrary(
      wrap({
        type: "object",
        properties: { x: { type: "string", enum: ["\ud800"] } },
      }),
    ),
  );
  assert.throws(() =>
    createLibrary(
      wrap({
        type: "object",
        properties: { x: { type: "string", enum: ["a", "a"] } },
      }),
    ),
  );
  assert.throws(() =>
    createLibrary({ text: { props: { type: "object", properties: {} } } }),
  );
  assert.throws(() =>
    createLibrary(
      Object.fromEntries(
        Array.from({ length: 129 }, (_, i) => [
          "C" + i,
          { props: { type: "object", properties: {} } },
        ]),
      ),
    ),
  );
  let deep = { type: "string" };
  for (let i = 0; i < 10; i++) deep = { type: "array", items: deep };
  assert.throws(() =>
    createLibrary(wrap({ type: "object", properties: { deep } })),
  );
});
test("registry and manifest are isolated from caller mutations", async () => {
  const defs = structuredClone(custom),
    lib = createLibrary(defs);
  defs.Metric.props.required = [];
  const manifest = lib.toJSON();
  manifest.components.Metric.props.required = [];
  assert.throws(() => {
    lib.components.Metric.props.required.length = 0;
  });
  const r = await run([up("s", "Metric", null, { value: 3 })], 1, lib);
  assert.equal(r.errors[0].code, "PROPS");
});
test("generated prompt examples validate and reflect required schema fields", async () => {
  const prompt = generatePrompt(library, {
    task: 'A dashboard with "quoted" user text',
  });
  assert.match(prompt, /Metric/);
  assert.match(prompt, /required/);
  assert.match(prompt, /"minimum":0/);
  const exampleText = prompt
    .split("VALID EXAMPLES (shape examples, not the requested answer)\n")[1]
    .split("\n\n")[0];
  const examples = exampleText.split("\n").map((s) => JSON.parse(s));
  const r = await run(examples, 1);
  assert.deepEqual(r.errors, []);
  assert.equal(r.nodes.find((n) => n.type === "Metric").props.value, 0);
  assert.equal(
    prompt,
    generatePrompt(library, { task: 'A dashboard with "quoted" user text' }),
  );
  const restored = createLibrary(library.toJSON().components);
  assert.equal(generatePrompt(restored), generatePrompt(library));
});
