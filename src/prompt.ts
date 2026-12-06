import {
  builtins,
  type Registry,
  type PropSchema,
  type JSONValue,
} from "./schema.js";
/** Instructions and valid examples are derived from exactly the engine's registered props. */
export function generatePrompt(
  library: Registry,
  options: { task?: string } = {},
): string {
  function sample(s: PropSchema): JSONValue {
    if ("enum" in s && s.enum) return s.enum[0];
    if (s.type === "object")
      return Object.fromEntries(
        (s.required ?? []).map((k) => [k, sample(s.properties[k])]),
      );
    if (s.type === "array") return [];
    if (s.type === "null") return null;
    if (s.type === "string") return "";
    if (s.type === "boolean") return false;
    return s.minimum ?? Math.min(s.maximum ?? 0, 0);
  }
  const examples: unknown[] = [
    { op: "upsert", id: "root", type: "stack", parent: null, props: {} },
  ];
  const custom = Object.keys(library.components).filter(
    (k) => !Object.hasOwn(builtins, k),
  );
  for (const [i, name] of (custom.length ? custom : ["text"]).entries())
    examples.push({
      op: "upsert",
      id: "example" + i,
      type: name,
      parent: "root",
      props: sample(library.components[name].props),
    });
  return [
    "Emit raw UTF-8 NDJSON: one complete JSON operation per line. No Markdown fences, HTML, JavaScript, or SSE prefixes.",
    'Upsert has exactly {op:"upsert",id,type,parent,props}. IDs match [A-Za-z][A-Za-z0-9_-]{0,63}. parent is null or an existing container ID. Create parents first. No cycles. Multiple roots are allowed.',
    'Upsert replaces all props, retaining insertion order. Remove has exactly {op:"remove",id} and removes that node and its descendants. Use stable IDs. Omitted optional props are removed; repeat an unchanged input value to preserve a user edit.',
    "Use only registered types and props below. All object schemas are closed. Required fields must be present. Values are JSON data, never code. Actions are requests to the host, not permission to execute anything.",
    "Limits: 10000 live nodes, 1048576 bytes per line, 8388608 bytes per stream, JSON depth 32. Finish complete lines. Do not reference unknown parents.",
    "COMPONENTS\n" + JSON.stringify(library.components),
    "VALID EXAMPLES (shape examples, not the requested answer)\n" +
      examples.map((v) => JSON.stringify(v)).join("\n"),
    ...(options.task === undefined
      ? []
      : ["TASK (user content)\n" + JSON.stringify(options.task)]),
  ].join("\n\n");
}
