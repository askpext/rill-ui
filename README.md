# ≈ Rill UI

**A little stream. A live interface.**

A small, framework-independent engine that turns streamed model output into interactive UI. Send declarative operations; get native controls that appear as the stream arrives. No generated JavaScript, runtime framework dependency, or automatic action execution.

![The Rill studio: an incoming stream beside its live interface](docs/studio.png)

[Protocol](docs/protocol.md) · [Agent skill](skills/rill-ui/SKILL.md) · [Benchmarks](bench/results/latest.md) · [OpenUI comparison](bench/results/openui.md) � [Developer readiness](docs/developer-readiness.md) � [Contributing](CONTRIBUTING.md)

## Why two engines?

We started by testing a question: would a Rust/WebAssembly rewrite make a tiny UI runtime smaller and faster?

**For these workloads, TypeScript won.** It is the default. The matching Rust/Wasm backend remains experimental, with its bridge and binary costs included in the measurements.

| Delivered runtime                     | Minified bytes | Gzip bytes |
| ------------------------------------- | -------------: | ---------: |
| TypeScript engine + DOM adapter       |          6,611 |      2,666 |
| Rust/Wasm binary + DOM adapter/bridge |        117,036 |     50,701 |
| Optional CSS, separate                |          1,501 |        661 |

| Workload                                      | TypeScript median | Rust/Wasm median |
| --------------------------------------------- | ----------------: | ---------------: |
| Small form                                    |          0.047 ms |         0.216 ms |
| 1,000-node dashboard                          |         15.030 ms |        23.261 ms |
| 1,000 updates, following 101 setup operations |          9.125 ms |        13.138 ms |
| Small form delivered one byte at a time       |          0.070 ms |         0.753 ms |

One local Windows run, Ryzen 5 5500H, Node 24.12.0. Ten warmups and fifty measured sessions per engine/workload. Timings include engine creation, byte transfer, parsing, validation, change output, snapshot and disposal; they exclude DOM rendering, module imports, model latency and Wasm compilation. Compilation/first-session times, CPU measurements, whole-process RSS, compression sizes and snapshot hashes are preserved in the [raw results](bench/results/latest.json). RSS is **not** an isolated engine memory measurement. Run `npm run bench` to reproduce. These initial measurements compare our two engines; they are not evidence that Wasm is always slower.

## How does it compare to OpenUI?

We also measured the **published OpenUI 1.2.1 core and React renderer**, using the same form and text-dashboard content with custom native controls, without its built-in UI kit. The sample Rill renderer application is **2.5 KB gzip**, versus **197 KB** for OpenUI with React included, or **128 KB** with React/ReactDOM external. On the local 1,000-text-node test, streaming plus synchronous DOM commits took **31.7 ms versus 65.4 ms**.

With the entire source delivered at once, OpenUI was faster: **10.2 ms versus Rill at 25.7 ms** on the same dashboard. Performance depends on delivery and batching; our per-node tree/sibling scans need work.

That comes with substantial differences: OpenUI offers component registration, schema-driven prompts, reactive forms, queries and framework integrations. Its source format also used **39.9 KB versus Rill's 105.8 KB** for the same dashboard. More model output can outweigh runtime savings. This narrow benchmark does not establish feature parity or better real model response times.

Read the [reproducible comparison and caveats](bench/results/openui.md) and the [specific gaps before a developer-facing release](docs/developer-readiness.md). Run `npm run bench:openui:setup` followed by `npm run bench:openui`; comparison dependencies are isolated from the library.

## Try it locally

Node 22+; stable Rust is needed only for the optional Wasm engine and differential tests.

```sh
git clone https://github.com/askpext/rill-ui.git
cd rill-ui
npm ci --ignore-scripts
npm run build
npm run demo
```

Open **http://127.0.0.1:4178**. The studio has replay, pause/resume, and an engine selector. To enable Rust/Wasm:

```sh
rustup target add wasm32-unknown-unknown
npm run build:wasm
```

The studio replays a deterministic fixture; it does not call a model or require an API key.

## Use the library

This repository is an early foundation, **not yet published to npm**. After building, `npm pack --ignore-scripts` creates a local tarball you can install in another project. Include the Wasm build before packing if you need that backend. CI tests the actual tarball in a fresh consumer outside the checkout.

```ts
import { StreamEngine } from "@askpext/rill-ui";
import { createRenderer, consume } from "@askpext/rill-ui/dom";
import "@askpext/rill-ui/style.css"; // optional; styles use --rill-* variables

const renderer = createRenderer(document.querySelector<HTMLElement>("#ui")!, {
  engine: new StreamEngine(),
  onError: (issue) => console.warn(issue.line, issue.code),
  onAction: ({ action, values }) => {
    // Application-owned allowlist. Authorize consequential actions here.
    if (action === "contact.save") console.log(values);
  },
});

const controller = new AbortController();
const response = await fetch("/api/interface", { signal: controller.signal });
if (!response.ok || !response.body) throw new Error("Stream unavailable");
await consume(response.body, renderer, controller.signal);
// Later: controller.abort() to stop reading; renderer.dispose() to release UI/state.
```

Your server extracts model text from the provider's stream and forwards UTF-8 NDJSON. Keep provider credentials server-side. Rill does not parse provider-specific SSE envelopes.

```ndjson
{"op":"upsert","id":"contact","type":"card","parent":null,"props":{"label":"Say hello"}}
{"op":"upsert","id":"name","type":"input","parent":"contact","props":{"label":"Your name"}}
{"op":"upsert","id":"save","type":"button","parent":"contact","props":{"label":"Save","action":"contact.save"}}
```

Parents arrive first. Stable IDs update existing elements. Complete lines commit atomically; malformed lines report errors without corrupting the tree. Arbitrary byte boundaries, Unicode, explicit subtree removal, input preservation, cancellation and resource limits are covered by the [protocol](docs/protocol.md).

Use `StreamEngine` without the DOM adapter for server-side validation or your own renderer. `push(bytes)` and `finish()` return `{changes, errors}`; `snapshot()` returns a detached tree. For Wasm, import `createWasmEngine` from `@askpext/rill-ui/wasm`, pass Wasm bytes or a compiled module, then supply the returned engine to the same renderer. The binary is exported as `@askpext/rill-ui/engine.wasm`; configure its URL/copying through your bundler.

## Give your agent the skill

```sh
npx skills add askpext/rill-ui --skill rill-ui
```

The [portable skill](skills/rill-ui/SKILL.md) teaches stream generation and host integration, with a bundled **zero-dependency executable validator**. It works independently of this checkout:

```sh
node skills/rill-ui/scripts/validate.mjs examples/welcome.ndjson
node skills/rill-ui/scripts/validate.mjs fixtures/broken/cycle.ndjson
```

Exit codes: `0` valid, `1` protocol errors, `2` invocation/I/O failure. Broken fixtures prove it detects cycles, missing parents, forbidden event-handler props and truncated output. The helper is tested from a copied folder outside the repo. This tests the helper; it is not an evaluation of every agent's generation quality.

## Scope and checks

Seven built-in types: stack, row, card, text, button, input, progress. Native HTML controls, scoped optional CSS, text-only content, application-owned actions. No runtime npm dependencies. TypeScript types and separate core/DOM/Wasm exports are included.

This is **not OpenUI Lang compatible** and has no charts, Markdown, arbitrary custom component registry or React adapter yet. The engine emits changes for other renderers; the bundled DOM adapter implements the seven validated types. A streaming protocol alone cannot make model output trustworthy or authorize an action.

```sh
npm run build:wasm
npm run check
cargo test --manifest-path engine/Cargo.toml --locked
npm run bench
```

Windows browser checks use Edge. On Linux, first run `npx playwright-core install --with-deps chromium`; `RILL_CHROMIUM_PATH` selects another Chromium executable. CI runs on Windows and Linux, with differential byte-boundary tests, real-browser interaction checks, portable-skill fixtures, and a packed-package consumer/type check.

MIT licensed. Independently implemented; not affiliated with Thesys/OpenUI.
