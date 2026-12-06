# ≈ Rill UI

**A little stream. A live interface.**

A small, framework-independent engine that turns streamed model output into interactive UI. Register your own components and prop schemas, generate the model instructions from that library, and render validated operations as they arrive. Native controls, no generated JavaScript, no runtime npm dependencies.

![Registered components streaming in the Rill studio](docs/custom-components.png)

[Component API](docs/components.md) · [Protocol](docs/protocol.md) · [Agent skill](skills/rill-ui/SKILL.md) · [Size regression checks](bench/results/registry.md) · [OpenUI comparison](bench/results/openui.md) · [Developer readiness](docs/developer-readiness.md)

## Small, with a measured cost

Custom components add validation and lifecycle code; that cost is explicit. The pre-registry runtime is rebuilt from a pinned Git commit for the same-machine comparison. Production-minified, gzip level 9, optional CSS excluded:

| Delivered JavaScript                | Gzip bytes |
| ----------------------------------- | ---------: |
| Previous engine + DOM adapter       |       2659 |
| Current engine + DOM adapter        |       3552 |
| Plus custom-library registration    |       4412 |
| Plus registry and prompt generation |       5216 |

Prompt generation has a separate `/prompt` import. Browser code can use `/library` without shipping prompt templates. CI enforces gzip budgets of **4 KiB for engine + DOM, 5 KiB with registration, 6 KiB with prompts**; the core alone has a 2.5 KiB ceiling. Consumer definitions and CSS are additional application data.

The registry work also removes full-tree scans from ordinary child checks and new-node DOM insertion. Read the [before/after results](bench/results/registry.md) for latency, custom-prop TS/Wasm parity and exact methodology. Reproduce with `npm run bench:registry` from a full Git checkout. These are local measurements, not performance guarantees.

## TypeScript, Rust/Wasm, and OpenUI

TypeScript remains the default. The optional Rust/Wasm backend validates the same component schemas and implements the same streaming API; it is larger and remains experimental. [Backend results](bench/results/latest.md) include the Wasm binary and bridge costs.

We also benchmark **published OpenUI 1.2.1**, using equivalent native form/text controls rather than its full UI kit. The sample Rill renderer application is 3.4 KB gzipped versus 197 KB with OpenUI/React bundled, or 128 KB when React/ReactDOM are already provided. This application figure omits unused registration/prompt exports; the complete Rill export tiers are listed above.

For the 1,000-text-node fixture, Rill/OpenUI took 14.8/100.3 ms with forced per-chunk commits, and 13.7/15.0 ms with whole-source delivery. OpenUI offers richer language, state, query and framework capabilities. Its source also uses **39.9 KB versus Rill's 105.8 KB** on that fixture. More generated text may outweigh runtime savings. These tests exclude model generation, network and paint and do not establish feature parity or overall response-time superiority.

[Read the reproducible comparison](bench/results/openui.md). Install its isolated benchmark dependencies with `npm run bench:openui:setup`, then run `npm run bench:openui`.

## Try the studio

Node 22+; stable Rust is needed only for the optional Wasm engine and differential tests.

```sh
git clone https://github.com/askpext/rill-ui.git
cd rill-ui
npm ci --ignore-scripts
npm run build
npm run demo
```

Open **http://127.0.0.1:4178**. Replay or pause the stream, choose **Custom components** to see registered widgets, and expand the generated model instructions. The studio replays fixtures; it needs no API key and does not call a model.

To enable the Wasm selector:

```sh
rustup target add wasm32-unknown-unknown
npm run build:wasm
```

## Use the library

**Not yet published to npm.** After building, `npm pack --ignore-scripts` produces a local tarball for another project. Build Wasm before packing if you need it. Tests install the actual tarball in an external consumer and check its types and custom-component imports.

```ts
import { StreamEngine } from "@askpext/rill-ui";
import { createRenderer, consume } from "@askpext/rill-ui/dom";
import "@askpext/rill-ui/style.css"; // optional; --rill-* theme variables

const renderer = createRenderer(document.querySelector<HTMLElement>("#ui")!, {
  engine: new StreamEngine(),
  onError: (issue) => console.warn(issue.line, issue.code),
  onAction: ({ action, values }) => {
    // Application-owned allowlist and authorization.
    if (action === "contact.save") console.log(values);
  },
});
const controller = new AbortController();
const response = await fetch("/api/interface", { signal: controller.signal });
if (!response.ok || !response.body) throw new Error("Stream unavailable");
await consume(response.body, renderer, controller.signal);
// Later: controller.abort() stops reading; renderer.dispose() releases UI/state.
```

Your server extracts model text from the provider's stream and forwards UTF-8 NDJSON. Keep provider keys server-side. Rill does not parse provider-specific SSE envelopes.

```ndjson
{"op":"upsert","id":"contact","type":"card","parent":null,"props":{"label":"Say hello"}}
{"op":"upsert","id":"name","type":"input","parent":"contact","props":{"label":"Your name"}}
{"op":"upsert","id":"save","type":"button","parent":"contact","props":{"label":"Save","action":"contact.save"}}
```

Parents arrive first. Stable IDs update existing elements. Complete lines commit atomically; malformed lines report errors without corrupting the tree. `push(bytes)`/`finish()` return `{changes,errors}`; `snapshot()` returns a detached tree. The core works without a DOM adapter for server validation or your own renderer.

## Register your own components

```ts
import { createLibrary } from "@askpext/rill-ui/library";
import { generatePrompt } from "@askpext/rill-ui/prompt";

const library = createLibrary({
  Metric: {
    description: "A score from 0 to 100",
    props: {
      type: "object",
      properties: {
        label: { type: "string" },
        value: { type: "number", minimum: 0, maximum: 100 },
      },
      required: ["label", "value"],
    },
  },
});
const instructions = generatePrompt(library, {
  task: "Show workspace health.",
});
const engine = new StreamEngine(library);
```

Pass factories through `createRenderer(host, {engine, components:{Metric: factory}})`. A factory returns an element, synchronous update function, optional child slot and optional cleanup. Existing widgets survive same-type updates. Containers declare `container:true`; both engines reject invalid parents or props before rendering. Actions request host work; they never execute tools automatically.

The schema subset supports closed objects, homogeneous arrays, strings, finite numbers, safe integers, booleans, null, required fields, primitive enums and numeric bounds. Unsupported keywords fail early. Definitions are copied and frozen. `library.toJSON()` saves a versioned custom manifest. This is a bounded subset, not full JSON Schema or Zod compatibility.

[The complete example](docs/components.md) includes a working interactive factory, lifecycle/failure behavior, schema limits, manifest restoration and Wasm setup. Use `createWasmEngine(bytesOrModule, library)` from `/wasm`; the binary is exported as `/engine.wasm` for bundler asset handling.

## Give your agent the skill

```sh
npx skills add askpext/rill-ui --skill rill-ui
```

The [portable skill](skills/rill-ui/SKILL.md) includes zero-dependency helpers:

```sh
node skills/rill-ui/scripts/prompt.mjs examples/custom.manifest.json
node skills/rill-ui/scripts/validate.mjs examples/custom.ndjson --library examples/custom.manifest.json
node skills/rill-ui/scripts/validate.mjs fixtures/broken/cycle.ndjson
```

Validation exits `0` for valid, `1` for protocol errors, `2` for invocation/I/O failure. It accepts stdin and optional snapshots. Helpers are tested from a copied folder outside the checkout. Broken fixtures catch cycles, missing parents, forbidden event-handler props and truncation; custom tests cover required/nested props, enums, bounds and TS/Wasm parity. These are helper/runtime tests, not an evaluation of every model's output quality.

## Checks and scope

```sh
npm run build:wasm
npm run check
cargo test --manifest-path engine/Cargo.toml --locked
npm run bench
npm run bench:registry
```

Windows browser checks use Edge. Linux needs `npx playwright-core install --with-deps chromium`; `RILL_CHROMIUM_PATH` selects another Chromium executable. Windows/Linux CI runs package-consumer, portable-skill, differential, real-browser, size-budget and upstream-comparison checks.

Built-ins: stack, row, card, text, button, input, progress. Custom schemas and renderers extend them. Rill is **not OpenUI Lang compatible**. There is no React adapter, built-in chart/Markdown suite, reactive form store or query/mutation engine yet. Real model/provider evaluation, broader accessibility/browser coverage and reconnect/version negotiation remain on the [readiness checklist](docs/developer-readiness.md).

MIT licensed. Independently implemented; not affiliated with Thesys/OpenUI.
