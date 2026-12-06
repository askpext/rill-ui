# Developer readiness: Rill versus OpenUI

Rill is usable today for small, controlled streamed interfaces with its seven built-in types. Its public surface is a TypeScript engine, a native DOM adapter, an optional Rust/Wasm engine and a portable agent skill. It is an early foundation, not a feature-equivalent alternative to OpenUI.

## What we actually measured

[The comparison](../bench/results/openui.md) uses published OpenUI `lang-core` and `react-lang` 1.2.1, React 19.3.1 and Zod 4.6.7, pinned in a separate benchmark-only lockfile. It does not load OpenUI's built-in UI kit or charts. Both implementations produce matching canonical trees and matching final native-control DOM summaries for a small form and 100/1,000-text-node dashboards.

The sample renderer application is 2,521 bytes gzipped for Rill versus 196,971 for OpenUI with React/ReactDOM bundled, or 127,845 excluding an application's already-present React/ReactDOM. This includes the benchmark's component setup; it isn't the unpacked npm package size. The generic parser/core bundles are 1,629 versus 105,746 bytes gzipped, with OpenUI's seven-component JSON schema another 356 bytes if delivered separately. OpenUI provides much richer semantics in that parser.

On this local Windows run, median processing and synchronous DOM commit time for the 1,000-text-node stream was 31.7 ms for Rill and 65.4 ms for OpenUI + React. React is forced to commit after every chunk, a deliberate synchronous stress case; a normal React app can batch updates. All chunks are consumed without network pacing. With whole-source delivery, OpenUI instead won: **10.2 ms versus Rill at 25.7 ms** on that dashboard. This is evidence against a blanket speed claim for Rill. The result is not a measurement of paint, human-perceived smoothness, or a real model request.

OpenUI's generated source was **39,907 UTF-8 bytes versus Rill's 105,849** for that dashboard, and 70 versus 270 for the small form. This is a concrete tradeoff of our verbose patch protocol. We did not measure tokenizer counts, generation quality, inference costs, or real time to first useful UI. Runtime savings of tens of milliseconds can be outweighed by generating substantially more output. There is no defensible overall end-to-end winner yet.

## Capability comparison

| Area                    | Rill today                                                                    | OpenUI today                                                                            |
| ----------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Component model         | Seven hardcoded kinds and allowed props                                       | User-defined components with Zod prop schemas; extensible libraries                     |
| Styling                 | Optional scoped CSS, theme variables; own renderer possible                   | Host component implementations and optional built-in UI libraries                       |
| Streaming               | Parent-first NDJSON; complete lines commit; malformed lines reject atomically | Streaming language parser, incomplete structures and forward references                 |
| Generated-output format | Explicit IDs, parents and repeated operation/prop keys                        | Compact component calls and named statements                                            |
| Forms and state         | Native text input preservation; button returns current input values           | Reactive fields, state hooks, form validation and state callbacks                       |
| Actions and data        | Host-owned callback; no tool execution                                        | Action schemas, query/mutation runtime, tool provider integration                       |
| Prompt generation       | Written protocol + agent skill                                                | Programmatic prompts generated from component libraries and tool specs                  |
| Frameworks              | Native DOM adapter; core usable by custom renderers                           | First-party React, Vue, Svelte and Angular integrations                                 |
| Packaging               | Source builds/local tarball; ESM and types; no npm publication yet            | Published versioned packages                                                            |
| Evidence                | Deterministic fixtures, byte-boundary parity, Edge/Chromium interaction tests | Broader upstream APIs/docs/tests; this benchmark does not assess its entire reliability |

OpenUI references: [core API](https://github.com/thesysdev/openui/blob/main/packages/lang-core/README.md), [React API](https://github.com/thesysdev/openui/blob/main/packages/react-lang/README.md), [framework packages](https://github.com/thesysdev/openui#packages). Repository main can evolve; benchmark package versions remain pinned.

## Before a developer-facing first release

These are proposed acceptance criteria, not implemented features or commitments to copy OpenUI's entire product.

1. **A component registry with one schema contract.** Developers need to register their own trusted renderers, prop validation and containers without forking either engine. Keep arbitrary JavaScript out of generated streams. Define a serializable schema subset or compilation path that both TS and Wasm validate identically. Prove that an unfamiliar user-defined component renders, rejects invalid props and streams correctly on both backends. Load optional features separately so built-in-only users retain the small baseline.

2. **A usable model integration path.** Generate the model instructions and output schema from the registered library. Provide a runnable server/browser example with a real provider's streaming envelope adapter, cancellation and error/repair handling, without putting keys in the browser. The current demo only replays a fixture. Measure representative real model tasks: valid completion rate, repair success, useful UI, source tokens and end-to-end latency. Static fixtures alone do not establish model reliability.

3. **An application state contract.** Expose input changes and controlled/default values, validation, submit scopes, disabled/pending states, state restoration and typed action events. Currently the host gets input values on button clicks, not a general field-change/store interface. Preserve user edits under streamed updates and define what happens on type changes, moves, resets and replay. Keep action authorization with the host.

4. **A normal installation and integration experience.** Publish a tested ESM/types package only when authorized; users of the default engine should need no Rust toolchain. Package Wasm as optional. Include a React adapter with an explicit lifecycle and an example in a real host app, plus a plain DOM example. Document asset loading, SSR boundaries, framework teardown and support policy. The fresh-tarball consumer test is useful groundwork, but it doesn't replace a published install path.

5. **Broader interaction and scale evidence.** Add Firefox/WebKit checks, automated accessibility checks plus keyboard/screen-reader review, failure/retry cases, long-lived sessions and large-tree profiling. Current insert/parent checks and DOM sibling ordering scan existing nodes; some workloads can grow quadratically. Add child/sibling indexes and consider scheduling or virtualization before making large-dashboard claims. Verify per-frame responsiveness rather than extrapolating total synchronous benchmark time.

6. **Version the contract and explain failure recovery.** Pin a public protocol version, define compatibility rules and migration guidance, and expose enough diagnostics for a host to identify and repair an invalid line. The document currently calls this protocol v1, but streams have no negotiated/versioned envelope. Define and test reconnect/replay semantics, truncation and duplicate operations; avoid silently treating all transport retries as fresh patches.

The first practical focus should be **custom components → generated prompts plus a real streaming example → application state → published packaging**. Keep the Rust backend experimental until it has a demonstrated advantage. Add charts, chat surfaces or full data-query orchestration as separate extensions when actual consumers need them.

## Reproduce the comparison

```sh
npm ci --ignore-scripts
npm run build
npm run build:wasm
npm run bench:openui:setup
npm run bench:openui
```

Browser requirements match the existing checks: Edge on Windows, or Playwright Chromium on Linux (`npx playwright-core install --with-deps chromium`). `RILL_CHROMIUM_PATH` can select another Chromium executable. Reports are written to `bench/results/openui.json` and `.md`; temporary production bundles go to ignored `artifacts/openui/`. The extra packages are benchmark-only, and stay out of Rill's runtime dependency graph and package tarball.
