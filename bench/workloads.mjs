const encoder = new TextEncoder();
const up = (id, type, parent, props) =>
  JSON.stringify({ op: "upsert", id, type, parent, props });
const form = [
  up("root", "card", null, { label: "Contact" }),
  up("name", "input", "root", { label: "Name", value: "" }),
  up("submit", "button", "root", { label: "Send", action: "send" }),
];
const dashboard = [up("root", "stack", null, {})];
for (let i = 0; i < 1000; i++)
  dashboard.push(
    up("item" + i, "text", "root", { text: "Reading " + i + " · こんにちは" }),
  );
const updates = [up("root", "stack", null, {})];
for (let i = 0; i < 100; i++)
  updates.push(up("p" + i, "progress", "root", { value: 0 }));
for (let i = 0; i < 1000; i++)
  updates.push(
    up("p" + (i % 100), "progress", "root", {
      label: "Receiving",
      value: i % 101,
    }),
  );
export const workloads = [
  { name: "small-form", lines: form, chunkBytes: 256 },
  { name: "dashboard-1000", lines: dashboard, chunkBytes: 1024 },
  { name: "updates-1000", lines: updates, chunkBytes: 1024 },
  { name: "bytewise-form", lines: form, chunkBytes: 1 },
].map(({ lines, ...x }) => ({
  ...x,
  operations: lines.length,
  bytes: encoder.encode(lines.join("\n") + "\n"),
}));
export function execute(engine, workload) {
  let changes = 0,
    errors = 0;
  const { bytes, chunkBytes } = workload;
  for (let i = 0; i < bytes.length; i += chunkBytes) {
    const b = engine.push(bytes.subarray(i, i + chunkBytes));
    changes += b.changes.length;
    errors += b.errors.length;
  }
  const end = engine.finish();
  changes += end.changes.length;
  errors += end.errors.length;
  const snapshot = engine.snapshot();
  engine.dispose();
  if (errors || changes !== workload.operations)
    throw new Error("Benchmark workload failed");
  return snapshot;
}
