# Rill stream protocol v1

A stream is UTF-8 NDJSON: one JSON object per physical line. Emit raw objects, without Markdown fences, SSE `data:` prefixes, arrays wrapping the stream, HTML, or JavaScript. JSON strings escape embedded newlines. CRLF and ASCII-whitespace-only lines are accepted. A final complete object without a newline commits at `finish()`; truncated JSON reports `JSON` and never commits.

```ndjson
{"op":"upsert","id":"root","type":"card","parent":null,"props":{"label":"Contact"}}
{"op":"upsert","id":"name","type":"input","parent":"root","props":{"label":"Name","placeholder":"Ada"}}
{"op":"upsert","id":"save","type":"button","parent":"root","props":{"label":"Save","action":"contact.save"}}
```

`upsert` requires exactly `op`, `id`, `type`, `parent`, and `props`. IDs match `[A-Za-z][A-Za-z0-9_-]{0,63}`. `parent` is null for a root, or the ID of an existing registered container (stack, row and card are built-in containers). Create parents first. Unknown keys and props are errors. No built-in prop is required; custom schemas may require props.

| Type     | Allowed props                                          |
| -------- | ------------------------------------------------------ |
| stack    | none                                                   |
| row      | none                                                   |
| card     | label: string                                          |
| text     | text: string                                           |
| button   | label: string, action: string                          |
| input    | label: string, placeholder: string, value: string      |
| progress | label: string, value: finite number from 0 through 100 |

The host may register additional component names, prop schemas and containers through `createLibrary` from `/library`. Pass that same library to `new StreamEngine(library)` or `createWasmEngine(bytes, library)`. Custom props can include nested objects, arrays, booleans and null; their required fields, enum and numeric bounds are enforced by both engines. See [custom components](components.md) for the supported schema subset and renderer lifecycle. Unregistered types remain `SCHEMA` errors, and invalid custom props produce `PROPS` without changing the previous node.

An upsert **replaces** the node's props, retaining its position in global insertion order. It can change type or parent, provided the tree remains valid. Sibling order follows global insertion order, including after reparenting. You cannot turn a parent with children into a leaf, or create a cycle. Multiple roots are allowed.

```ndjson
{"op":"remove","id":"root"}
```

`remove` accepts only `op` and `id`. It removes the node and all descendants. Removing an unknown ID is an error. A removed ID can later be reused at the end of insertion order.

## Streaming and failure behavior

`push(Uint8Array)` accepts arbitrary byte chunks, including splits inside multibyte characters. Complete lines return `{changes, errors}` synchronously; incomplete lines stay buffered. Each valid line commits atomically. A bad line leaves the current tree unchanged, reports its 1-based physical line, and processing continues. Consumers may instead stop on the first error. A batch's changes are ordered by input line; errors carry line numbers. There is no whole-stream rollback.

Changes are `{op:"upsert", node:{id,type,parent,props}}` or `{op:"remove",ids:[...]}`. Removal IDs follow insertion order. `snapshot()` returns a detached ordered array. Mutating a returned node doesn't change session state. `finish()` closes input and is idempotent. Pushing after completion reports `CLOSED`. Do not use an engine after `dispose()`; dispose is idempotent. Use a new engine per independent stream.

Limits per session: 10,000 live nodes, 1,048,576 bytes per line excluding LF, 8,388,608 total received bytes including delimiters, JSON nesting depth 32. An oversized line is discarded through LF, allowing recovery; total stream overflow closes input. UTF-8 must be valid. A BOM is rejected. JSON escaped strings must contain paired Unicode surrogates, and numbers must be finite. Duplicate JSON keys use their last value. These restrictions keep both implementations consistent.

Error codes: `UTF8`, `JSON` (including depth/nonfinite/unpaired-surrogate errors), `SCHEMA`, `PROPS`, `PARENT`, `PARENT_TYPE`, `CYCLE`, `HAS_CHILDREN`, `NOT_FOUND`, `NODE_LIMIT`, `LINE_LIMIT`, `STREAM_LIMIT`, `CLOSED`.

## DOM adapter behavior

The renderer owns the host's children. It uses native inputs, buttons and progress elements, scoped styles, and `textContent`; stream content never becomes executable HTML. There are no arbitrary URLs, styles, event handlers, script evaluation, or generated network calls. Keep the host free of unrelated content.

Input nodes retain the same DOM element on same-type updates. An unchanged `value` prop preserves the user's edit and selection; a changed or removed `value` explicitly resets it. Replacing a node's type or moving it between parents can affect focus according to browser behavior. Other updates do not intentionally restore focus.

A button emits `{id, action, values}` to the host callback. `values` maps current built-in input IDs to user-entered text. A trusted custom renderer can emit the same event with optional JSON `params`; emissions from removed or disposed views are ignored. **Action strings are untrusted requests.** The application must allowlist them and perform its own authentication, authorization and confirmation for consequential actions. The engine never executes an action itself. Streams can still contain misleading content: this protocol is not a trusted-content or process sandbox.

`consume(readableStream, renderer, signal?)` reads an already-decoded byte stream and finishes on EOF. It does not extract text from a provider's SSE/JSON envelopes. Extract model text on your server before forwarding NDJSON. Cancellation stops reading, leaves committed UI visible, and discards nothing automatically; dispose or replace the renderer when abandoning a session. Never expose provider API keys in the browser.
