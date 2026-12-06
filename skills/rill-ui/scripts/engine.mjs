export const limits = {
    nodes: 10000,
    lineBytes: 1048576,
    streamBytes: 8388608,
};
const containers = new Set(["stack", "row", "card"]);
const keys = {
    stack: {},
    row: {},
    card: { label: "string" },
    text: { text: "string" },
    button: { label: "string", action: "string" },
    input: { label: "string", value: "string", placeholder: "string" },
    progress: { label: "string", value: "number" },
};
const identifier = (v) => typeof v === "string" && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(v);
const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const copy = (v) => structuredClone(v);
function unicode(value) {
    for (let i = 0; i < value.length; i++) {
        const c = value.charCodeAt(i);
        if (c >= 0xd800 && c <= 0xdbff) {
            const next = value.charCodeAt(++i);
            if (!(next >= 0xdc00 && next <= 0xdfff))
                return false;
        }
        else if (c >= 0xdc00 && c <= 0xdfff)
            return false;
    }
    return true;
}
function validJSON(text) {
    let depth = 0, quoted = false, escaped = false, start = 0;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (escaped)
                escaped = false;
            else if (c === "\\")
                escaped = true;
            else if (c === '"') {
                quoted = false;
                const token = text.slice(start, i + 1);
                if (token.includes("\\u") && !unicode(JSON.parse(token)))
                    return false;
            }
        }
        else if (c === '"') {
            quoted = true;
            start = i;
        }
        else if (c === "{" || c === "[") {
            if (++depth > 32)
                return false;
        }
        else if (c === "}" || c === "]")
            depth--;
        else if (c === "-" || (c >= "0" && c <= "9")) {
            const from = i;
            while (i + 1 < text.length && /[0-9eE.+-]/.test(text[i + 1]))
                i++;
            if (!Number.isFinite(Number(text.slice(from, i + 1))))
                return false;
        }
    }
    return true;
}
/** A session owns its tree. Each complete line commits atomically; errors leave that line unapplied. */
export class StreamEngine {
    nodes = new Map();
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
                if (!this.dropping)
                    this.parse(out);
                this.pending = [];
                this.dropping = false;
            }
            else if (!this.dropping) {
                if (this.pending.length >= limits.lineBytes) {
                    this.pending = [];
                    this.dropping = true;
                    out.errors.push({ line: this.line + 1, code: "LINE_LIMIT" });
                }
                else
                    this.pending.push(byte);
            }
        }
        return out;
    }
    finish() {
        const out = { changes: [], errors: [] };
        if (this.closed)
            return out;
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
        this.pending = [];
        this.closed = true;
    }
    parse(out) {
        let text;
        try {
            text = this.decoder.decode(new Uint8Array(this.pending));
        }
        catch {
            out.errors.push({ line: this.line, code: "UTF8" });
            return;
        }
        if (!text.replace(/[\t\r\n ]/g, ""))
            return;
        let v;
        try {
            if (!validJSON(text))
                throw new Error("JSON restrictions");
            v = JSON.parse(text);
        }
        catch {
            out.errors.push({ line: this.line, code: "JSON" });
            return;
        }
        const fail = (code) => {
            out.errors.push({ line: this.line, code });
        };
        if (!object(v) || !identifier(v.id))
            return fail("SCHEMA");
        if (v.op === "remove") {
            if (Object.keys(v).some((k) => !["op", "id"].includes(k)))
                return fail("SCHEMA");
            if (!this.nodes.has(v.id))
                return fail("NOT_FOUND");
            const removed = new Set([v.id]);
            // Fixed point also covers descendants inserted before a later reparented ancestor.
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
            for (const id of ids)
                this.nodes.delete(id);
            out.changes.push({ op: "remove", ids });
            return;
        }
        if (v.op !== "upsert" ||
            Object.keys(v).some((k) => !["op", "id", "type", "parent", "props"].includes(k)) ||
            typeof v.type !== "string" ||
            !Object.hasOwn(keys, v.type) ||
            !(v.parent === null || identifier(v.parent)) ||
            !object(v.props))
            return fail("SCHEMA");
        const allowed = keys[v.type];
        for (const [k, value] of Object.entries(v.props)) {
            if (!Object.hasOwn(allowed, k) ||
                typeof value !== allowed[k] ||
                (typeof value === "number" && !Number.isFinite(value)))
                return fail("PROPS");
        }
        if (v.type === "progress" &&
            typeof v.props.value === "number" &&
            (v.props.value < 0 || v.props.value > 100))
            return fail("PROPS");
        if (v.parent !== null) {
            const parent = this.nodes.get(v.parent);
            if (!parent)
                return fail("PARENT");
            if (!containers.has(parent.type))
                return fail("PARENT_TYPE");
            let cursor = v.parent;
            while (cursor !== null) {
                if (cursor === v.id)
                    return fail("CYCLE");
                cursor = this.nodes.get(cursor)?.parent ?? null;
            }
        }
        if (!containers.has(v.type) &&
            [...this.nodes.values()].some((n) => n.parent === v.id))
            return fail("HAS_CHILDREN");
        if (!this.nodes.has(v.id) && this.nodes.size >= limits.nodes)
            return fail("NODE_LIMIT");
        const node = {
            id: v.id,
            type: v.type,
            parent: v.parent,
            props: v.props,
        };
        this.nodes.set(node.id, node);
        out.changes.push({ op: "upsert", node: copy(node) });
    }
}
