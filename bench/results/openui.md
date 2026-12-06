# OpenUI comparison

Measured 2026-12-06T16:16:32.777Z. AMD Ryzen 5 5500H with Radeon Graphics         ; Windows_NT; Node v24.12.0; Chromium 158.0.4370.61. OpenUI packages 1.2.1; React 19.3.1; Zod 4.6.7.

Common static native-control subset only. OpenUI uses inline nested OpenUI Lang; Rill uses parent-first NDJSON. Chunks are equal UTF-8 byte sizes, so protocols have different chunk counts. Core: parser/session construction, stream feeding and finalization; excludes imports, schema/library setup, Wasm compilation, snapshot normalization and disposal. Ten warmups/50 samples in fresh Node processes per engine/workload. Browser: production bundles; three warmups/15 samples; mount, all chunk updates and final DOM commit synchronously; React flushSync forces each chunk to commit. Both 1 KiB streaming and whole-source delivery are measured; React may batch naturally in a paced application. Excludes source generation, network, module loading, paint, user input and disposal. Both final trees and final native DOM summaries must match. No upstream built-in UI kit. Shared-React size excludes React/ReactDOM, not Zod. Whole-process RSS is not isolated library memory. No LLM generation/token-quality evaluation.

## Browser bundle sizes

All bytes; production esbuild bundles, gzip level 9/Brotli quality 11. Native renderer applications include equivalent custom controls and setup. Rill and OpenUI share the same optional CSS, excluded here. Parser figures are generic exported parser/core code; the seven-type OpenUI schema is separate.

| Artifact | Raw | Gzip | Brotli |
|---|---:|---:|---:|
| rillCore | 3,765 | 1,629 | 1,470 |
| openuiParser | 493,758 | 105,746 | 87,828 |
| openuiSevenTypeSchema | 1,585 | 356 | 283 |
| rillNativeRendererApp | 6,307 | 2,521 | 2,285 |
| openuiCustomNativeRendererApp | 780,514 | 196,971 | 166,127 |
| openuiRendererSharedReact | 555,394 | 127,845 | 107,343 |

## Core streaming latency

Median milliseconds per completed stream; 1,024-byte chunks. These APIs do different work: Rill emits deltas; OpenUI returns a materialized tree and supports richer language semantics.

| Scenario | Rill TS | Rill Wasm | OpenUI core |
|---|---:|---:|---:|
| small-form | 0.045 | 0.208 | 0.089 |
| dashboard-100 | 0.755 | 1.262 | 0.789 |
| dashboard-1000 | 11.826 | 18.017 | 43.467 |

## Native DOM commits

Median milliseconds. This is synchronous JavaScript and DOM work, not time to first paint or animation smoothness.

| Scenario | Rill stream | OpenUI stream | Rill whole source | OpenUI whole source |
|---|---:|---:|---:|---:|
| small-form | 0.200 | 1.300 | 0.100 | 0.600 |
| dashboard-100 | 1.300 | 2.700 | 1.600 | 3.300 |
| dashboard-1000 | 31.700 | 65.400 | 25.700 | 10.200 |

## Model-output source bytes

Uncompressed UTF-8 bytes for the same completed logical tree. This is not a tokenizer count or generation-quality test.

| Scenario | Rill NDJSON | OpenUI Lang |
|---|---:|---:|
| small-form | 270 | 70 |
| dashboard-100 | 10448 | 3907 |
| dashboard-1000 | 105849 | 39907 |

See [raw results](openui.json) for p95, sample counts, chunk counts, versions, canonical hashes, whole-process RSS and bundled module lists. Rerun with `npm run bench:openui:setup`, then `npm run bench:openui`. Do not extrapolate this narrow benchmark to feature parity, arbitrary libraries, or real LLM end-to-end latency.
