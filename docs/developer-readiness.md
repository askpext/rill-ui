# Developer readiness: Rill versus OpenUI

Rill now supports its seven built-in types plus registered custom components, a closed schema subset, and schema-generated prompts. TypeScript and Rust/Wasm enforce the same normalized definitions. The DOM adapter supports factories, stable child slots, streamed updates, action events and cleanup. See the [complete component API](components.md).

## What is implemented and measured

- `createLibrary` validates, normalizes and freezes custom definitions. Nested object/array props, required fields, enums, numeric bounds and safe integers work on both engines.
- `generatePrompt` derives instructions and valid examples from that same registry. It has its own import, so a browser can omit prompt-generation code.
- Custom views update without remounting, containers retain child elements, and resources are cleaned on removal, replacement, disposal and update failure. Real browser tests cover this on both engines.
- The portable skill can generate prompts and validate custom streams from a saved versioned manifest without installing the SDK.
- [Before/after registry benchmarks](../bench/results/registry.md) rebuild the pre-registry code from a pinned commit and compare both versions on the same machine. Delivered gzip budgets are enforced in CI.

The [OpenUI comparison](../bench/results/openui.md) uses published `lang-core` and `react-lang` 1.2.1 with React 19.3.1 and Zod 4.6.7. OpenUI uses custom native controls, without its full UI kit. Final logical trees and native DOM summaries must match. Reports retain exact package versions, compressed bytes, sample counts, hashes and methodology.

These remain narrow runtime benchmarks. Forced per-chunk React commits stress a different delivery pattern than whole-source rendering. Normal applications may batch. The benchmark excludes model generation, network and paint; source byte counts are not tokenizer counts or inference-cost measurements. OpenUI's source is substantially more compact for these fixtures. No overall model-response latency claim follows from the runtime numbers.

## Capability comparison

| Area         | Rill today                                                                           | OpenUI today                                                              |
| ------------ | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| Components   | Seven built-ins plus registered custom types and containers                          | Extensible component libraries with Zod schemas                           |
| Schemas      | Closed, bounded subset shared by TS/Wasm                                             | Richer schema and language capabilities                                   |
| Streaming    | Parent-first NDJSON; atomic complete-line commits                                    | Compact streaming language with partial structures and forward references |
| Prompts      | Schema-generated instructions and valid examples; portable CLI                       | Component/tool-driven prompt generation                                   |
| Forms/state  | Native input preservation, host action callback, custom-view state owned by the host | Reactive fields, validation, state hooks and callbacks                    |
| Tools/data   | Host callback; no automatic query or mutation execution                              | Query/mutation runtime and tool-provider integration                      |
| Frameworks   | Native DOM adapter; core change stream for other renderers                           | React, Vue, Svelte and Angular packages                                   |
| Installation | Source builds or local tarball; no npm publication yet                               | Published versioned packages                                              |

References: [OpenUI core API](https://github.com/thesysdev/openui/blob/main/packages/lang-core/README.md), [React API](https://github.com/thesysdev/openui/blob/main/packages/react-lang/README.md), [framework packages](https://github.com/thesysdev/openui#packages). Repository main can evolve; benchmark dependencies stay pinned.

## Remaining work before a developer-facing first release

1. **Real model integration and evaluation.** The prompt generator is implemented, but the studio still replays fixtures. Provide a server/browser example extracting a provider's streaming text, with cancellation, error and repair handling. Measure valid completion rate, repairs, useful interfaces, tokens and end-to-end latency on real tasks. Keep keys server-side. A valid example generator is not evidence that every model follows the protocol.

2. **An application state contract.** Expose field changes, controlled/default values, validation, submit scopes, pending states and state restoration. Built-in input values currently arrive with button actions; custom controls own their state and may emit JSON params. Preserve the tiny baseline by keeping broader form behavior optional. Authorization stays with the host.

3. **Packaging and integration.** Publish only when authorized, with a default path requiring no Rust. Keep Wasm optional. Add a maintained React adapter and a real host-app example, with explicit lifecycle, asset loading, SSR boundaries and support policy. External tarball/type checks already provide groundwork.

4. **Broader reliability and scale evidence.** Firefox/WebKit, accessibility tooling and keyboard/screen-reader review, failure/retry behavior and long-lived sessions need coverage. Ordinary child checks and DOM appends are now indexed or direct; reparenting and subtree removal still scan existing nodes. Benchmark per-frame responsiveness and actual consumer workloads before adding virtualization or making large-dashboard claims.

5. **Protocol evolution and reconnects.** Saved custom manifests carry version 1. Stream operations still have no negotiated version envelope. Define compatibility, migrations, reconnect/replay semantics, truncation and duplicate-operation behavior, plus diagnostics useful for automatic repair.

Keep the Rust backend experimental until it has a demonstrated advantage. Rill's current scope is a small UI runtime with extensible host components, not a full query engine or chat/application framework.

## Reproduce

```sh
npm ci --ignore-scripts
npm run build
npm run build:wasm
npm run bench:registry
npm run bench:openui:setup
npm run bench:openui
```

Use a full Git checkout for the pinned before/after comparison. Windows browser checks use Edge; Linux requires `npx playwright-core install --with-deps chromium`. `RILL_CHROMIUM_PATH` selects another Chromium executable. All comparison dependencies and temporary bundles stay out of Rill's runtime package.
