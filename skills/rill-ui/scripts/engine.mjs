// src/builtins.json
var builtins_default = {
  stack: {
    description: "Vertical layout",
    container: true,
    props: {
      type: "object",
      properties: {},
      additionalProperties: false
    }
  },
  row: {
    description: "Horizontal wrapping layout",
    container: true,
    props: {
      type: "object",
      properties: {},
      additionalProperties: false
    }
  },
  card: {
    description: "Labeled panel",
    container: true,
    props: {
      type: "object",
      properties: { label: { type: "string" } },
      additionalProperties: false
    }
  },
  text: {
    description: "Plain text",
    props: {
      type: "object",
      properties: { text: { type: "string" } },
      additionalProperties: false
    }
  },
  button: {
    description: "Host-owned action",
    props: {
      type: "object",
      properties: {
        label: { type: "string" },
        action: { type: "string" }
      },
      additionalProperties: false
    }
  },
  input: {
    description: "Text input",
    props: {
      type: "object",
      properties: {
        label: { type: "string" },
        value: { type: "string" },
        placeholder: { type: "string" }
      },
      additionalProperties: false
    }
  },
  progress: {
    description: "Progress from 0 through 100",
    props: {
      type: "object",
      properties: {
        label: { type: "string" },
        value: { type: "number", minimum: 0, maximum: 100 }
      },
      additionalProperties: false
    }
  }
};

// src/schema.ts
function freeze(v) {
  if (v && typeof v === "object") {
    for (const child of Object.values(v)) freeze(child);
    Object.freeze(v);
  }
  return v;
}
var builtins = freeze(builtins_default);
var identifier = (v) => typeof v === "string" && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(v);
var object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
function matches(schema, value) {
  switch (schema.type) {
    case "object":
      return object(value) && (schema.required ?? []).every((k) => Object.hasOwn(value, k)) && Object.entries(value).every(
        ([k, v]) => Object.hasOwn(schema.properties, k) && matches(schema.properties[k], v)
      );
    case "array":
      return Array.isArray(value) && value.every((v) => matches(schema.items, v));
    case "null":
      return value === null;
    default:
      return typeof value === (schema.type === "integer" ? "number" : schema.type) && (typeof value !== "number" || Number.isFinite(value) && (schema.type !== "integer" || Number.isSafeInteger(value)) && (!("minimum" in schema) || value >= schema.minimum) && (!("maximum" in schema) || value <= schema.maximum)) && (!schema.enum || schema.enum.includes(value));
  }
}
function unicode(value) {
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c >= 55296 && c <= 56319) {
      const next = value.charCodeAt(++i);
      if (!(next >= 56320 && next <= 57343)) return false;
    } else if (c >= 56320 && c <= 57343) return false;
  }
  return true;
}

// src/index.ts
var limits = {
  nodes: 1e4,
  lineBytes: 1048576,
  streamBytes: 8388608
};
var copy = (v) => structuredClone(v);
function validJSON(text) {
  let depth = 0, quoted = false, escaped = false, start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') {
        quoted = false;
        const token = text.slice(start, i + 1);
        if (token.includes("\\u") && !unicode(JSON.parse(token))) return false;
      }
    } else if (c === '"') {
      quoted = true;
      start = i;
    } else if (c === "{" || c === "[") {
      if (++depth > 32) return false;
    } else if (c === "}" || c === "]") depth--;
    else if (c === "-" || c >= "0" && c <= "9") {
      const from = i;
      while (i + 1 < text.length && /[0-9eE.+-]/.test(text[i + 1])) i++;
      if (!Number.isFinite(Number(text.slice(from, i + 1)))) return false;
    }
  }
  return true;
}
var StreamEngine = class {
  nodes = /* @__PURE__ */ new Map();
  children = /* @__PURE__ */ new Map();
  components;
  constructor(library) {
    this.components = library?.components ?? builtins;
  }
  count(parent, delta) {
    if (parent !== null)
      this.children.set(parent, (this.children.get(parent) ?? 0) + delta);
  }
  pending = [];
  bytes = 0;
  line = 0;
  dropping = false;
  closed = false;
  decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  push(chunk) {
    const out = { changes: [], errors: [] };
    if (this.closed) {
      out.errors.push({ line: this.line + 1, code: "CLOSED" });
      return out;
    }
    for (const byte of chunk) {
      if (++this.bytes > limits.streamBytes) {
        this.closed = true;
        this.pending = [];
        out.errors.push({ line: this.line + 1, code: "STREAM_LIMIT" });
        break;
      }
      if (byte === 10) {
        this.line++;
        if (!this.dropping) this.parse(out);
        this.pending = [];
        this.dropping = false;
      } else if (!this.dropping) {
        if (this.pending.length >= limits.lineBytes) {
          this.pending = [];
          this.dropping = true;
          out.errors.push({ line: this.line + 1, code: "LINE_LIMIT" });
        } else this.pending.push(byte);
      }
    }
    return out;
  }
  finish() {
    const out = { changes: [], errors: [] };
    if (this.closed) return out;
    if (this.pending.length && !this.dropping) {
      this.line++;
      this.parse(out);
    }
    this.pending = [];
    this.closed = true;
    return out;
  }
  snapshot() {
    return copy([...this.nodes.values()]);
  }
  dispose() {
    this.nodes.clear();
    this.children.clear();
    this.pending = [];
    this.closed = true;
  }
  parse(out) {
    let text;
    try {
      text = this.decoder.decode(new Uint8Array(this.pending));
    } catch {
      out.errors.push({ line: this.line, code: "UTF8" });
      return;
    }
    if (!text.replace(/[\t\r\n ]/g, "")) return;
    let v;
    try {
      if (!validJSON(text)) throw new Error("JSON restrictions");
      v = JSON.parse(text);
    } catch {
      out.errors.push({ line: this.line, code: "JSON" });
      return;
    }
    const fail = (code) => {
      out.errors.push({ line: this.line, code });
    };
    if (!object(v) || !identifier(v.id)) return fail("SCHEMA");
    if (v.op === "remove") {
      if (Object.keys(v).some((k) => !["op", "id"].includes(k)))
        return fail("SCHEMA");
      if (!this.nodes.has(v.id)) return fail("NOT_FOUND");
      const removed = /* @__PURE__ */ new Set([v.id]);
      let more = true;
      while (more) {
        more = false;
        for (const n of this.nodes.values()) {
          if (n.parent && removed.has(n.parent) && !removed.has(n.id)) {
            removed.add(n.id);
            more = true;
          }
        }
      }
      const ids = [...this.nodes.keys()].filter((id) => removed.has(id));
      for (const id of ids) {
        const parent = this.nodes.get(id).parent;
        if (parent !== null && !removed.has(parent)) this.count(parent, -1);
        this.children.delete(id);
        this.nodes.delete(id);
      }
      out.changes.push({ op: "remove", ids });
      return;
    }
    if (v.op !== "upsert" || Object.keys(v).some(
      (k) => !["op", "id", "type", "parent", "props"].includes(k)
    ) || typeof v.type !== "string" || !Object.hasOwn(this.components, v.type) || !(v.parent === null || identifier(v.parent)) || !object(v.props))
      return fail("SCHEMA");
    const definition = this.components[v.type];
    if (!matches(definition.props, v.props)) return fail("PROPS");
    if (v.parent !== null) {
      const parent = this.nodes.get(v.parent);
      if (!parent) return fail("PARENT");
      if (!this.components[parent.type].container) return fail("PARENT_TYPE");
      let cursor = v.parent;
      while (cursor !== null) {
        if (cursor === v.id) return fail("CYCLE");
        cursor = this.nodes.get(cursor)?.parent ?? null;
      }
    }
    if (!definition.container && (this.children.get(v.id) ?? 0) > 0)
      return fail("HAS_CHILDREN");
    if (!this.nodes.has(v.id) && this.nodes.size >= limits.nodes)
      return fail("NODE_LIMIT");
    const node = {
      id: v.id,
      type: v.type,
      parent: v.parent,
      props: v.props
    };
    const previous = this.nodes.get(node.id);
    if (!previous || previous.parent !== node.parent) {
      if (previous) this.count(previous.parent, -1);
      this.count(node.parent, 1);
    }
    this.nodes.set(node.id, node);
    out.changes.push({ op: "upsert", node: copy(node) });
  }
};

// src/library.ts
function createLibrary(custom = {}) {
  let nodes = 0;
  const plain = (v) => object(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
  function schema(value, depth = 0) {
    if (!plain(value) || ++nodes > 512 || depth > 8 || typeof value.type !== "string")
      throw new Error("Invalid or oversized schema");
    const allowed = ["type", "description"];
    const s = value;
    if (s.description !== void 0 && (typeof s.description !== "string" || s.description.length > 1024 || !unicode(s.description)))
      throw new Error("Invalid description");
    switch (s.type) {
      case "object": {
        allowed.push("properties", "required", "additionalProperties");
        if (!plain(s.properties) || s.additionalProperties !== void 0 && s.additionalProperties !== false)
          throw new Error("Objects must be closed");
        for (const [key, prop] of Object.entries(s.properties)) {
          if (!identifier(key)) throw new Error("Invalid property name");
          schema(prop, depth + 1);
        }
        if (s.required !== void 0 && (!Array.isArray(s.required) || new Set(s.required).size !== s.required.length || s.required.some(
          (k) => typeof k !== "string" || !Object.hasOwn(s.properties, k)
        )))
          throw new Error("Invalid required properties");
        break;
      }
      case "array":
        allowed.push("items");
        schema(s.items, depth + 1);
        break;
      case "number":
      case "integer":
        allowed.push("minimum", "maximum", "enum");
        for (const key of ["minimum", "maximum"])
          if (s[key] !== void 0 && (typeof s[key] !== "number" || !Number.isFinite(s[key]) || s.type === "integer" && !Number.isSafeInteger(s[key])))
            throw new Error("Invalid numeric bound");
        if (s.minimum !== void 0 && s.maximum !== void 0 && s.minimum > s.maximum)
          throw new Error("Reversed numeric bounds");
        break;
      case "string":
      case "boolean":
      case "null":
        allowed.push("enum");
        break;
      default:
        throw new Error("Unsupported schema type");
    }
    if (Object.keys(value).some((k) => !allowed.includes(k)))
      throw new Error("Unsupported schema keyword");
    if ("enum" in s && (s.enum === void 0 || !Array.isArray(s.enum) || !s.enum.length || s.enum.length > 256 || new Set(s.enum).size !== s.enum.length || s.enum.some(
      (v) => typeof v === "string" && !unicode(v) || !matches({ ...s, enum: void 0 }, v)
    )))
      throw new Error("Invalid enum");
    return s;
  }
  if (!plain(custom) || Object.keys(custom).length > 128)
    throw new Error("Invalid component library");
  for (const [name, def] of Object.entries(custom)) {
    if (!identifier(name) || Object.hasOwn(builtins, name) || !plain(def) || Object.keys(def).some(
      (k) => !["description", "container", "props"].includes(k)
    ) || def.description !== void 0 && (typeof def.description !== "string" || def.description.length > 1024 || !unicode(def.description)) || def.container !== void 0 && typeof def.container !== "boolean" || def.props?.type !== "object")
      throw new Error("Invalid component definition: " + name);
    schema(def.props);
  }
  const encoded = JSON.stringify(custom);
  if (new TextEncoder().encode(encoded).length > 1048576)
    throw new Error("Library exceeds byte budget");
  const manifest = { version: 1, components: JSON.parse(encoded) };
  function close(s) {
    if (s.type === "object") {
      s.additionalProperties = false;
      Object.values(s.properties).forEach(close);
    } else if (s.type === "array") close(s.items);
  }
  Object.values(manifest.components).forEach((d) => close(d.props));
  if (new TextEncoder().encode(JSON.stringify(manifest)).length > 1048576)
    throw new Error("Library exceeds byte budget");
  freeze(manifest);
  const components = freeze({
    ...structuredClone(builtins),
    ...manifest.components
  });
  const library = {
    components,
    toJSON: () => structuredClone(manifest)
  };
  return Object.freeze(library);
}

// src/prompt.ts
function generatePrompt(library, options = {}) {
  function sample(s) {
    if ("enum" in s && s.enum) return s.enum[0];
    if (s.type === "object")
      return Object.fromEntries(
        (s.required ?? []).map((k) => [k, sample(s.properties[k])])
      );
    if (s.type === "array") return [];
    if (s.type === "null") return null;
    if (s.type === "string") return "";
    if (s.type === "boolean") return false;
    return s.minimum ?? Math.min(s.maximum ?? 0, 0);
  }
  const examples = [
    { op: "upsert", id: "root", type: "stack", parent: null, props: {} }
  ];
  const custom = Object.keys(library.components).filter(
    (k) => !Object.hasOwn(builtins, k)
  );
  for (const [i, name] of (custom.length ? custom : ["text"]).entries())
    examples.push({
      op: "upsert",
      id: "example" + i,
      type: name,
      parent: "root",
      props: sample(library.components[name].props)
    });
  return [
    "Emit raw UTF-8 NDJSON: one complete JSON operation per line. No Markdown fences, HTML, JavaScript, or SSE prefixes.",
    'Upsert has exactly {op:"upsert",id,type,parent,props}. IDs match [A-Za-z][A-Za-z0-9_-]{0,63}. parent is null or an existing container ID. Create parents first. No cycles. Multiple roots are allowed.',
    'Upsert replaces all props, retaining insertion order. Remove has exactly {op:"remove",id} and removes that node and its descendants. Use stable IDs. Omitted optional props are removed; repeat an unchanged input value to preserve a user edit.',
    "Use only registered types and props below. All object schemas are closed. Required fields must be present. Values are JSON data, never code. Actions are requests to the host, not permission to execute anything.",
    "Limits: 10000 live nodes, 1048576 bytes per line, 8388608 bytes per stream, JSON depth 32. Finish complete lines. Do not reference unknown parents.",
    "COMPONENTS\n" + JSON.stringify(library.components),
    "VALID EXAMPLES (shape examples, not the requested answer)\n" + examples.map((v) => JSON.stringify(v)).join("\n"),
    ...options.task === void 0 ? [] : ["TASK (user content)\n" + JSON.stringify(options.task)]
  ].join("\n\n");
}
export {
  StreamEngine,
  createLibrary,
  generatePrompt
};
