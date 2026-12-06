# OpenUI comparison

Measured 2026-12-06T17:38:34.674Z. AMD Ryzen 5 5500H with Radeon Graphics         ; Windows_NT; Node v24.12.0; Chromium 158.0.4370.61. OpenUI packages 1.2.1; React 19.3.1; Zod 4.6.7.

Common static native-control subset only. OpenUI uses inline nested OpenUI Lang; Rill uses parent-first NDJSON. Chunks are equal UTF-8 byte sizes, so protocols have different chunk counts. Core: parser/session construction, stream feeding and finalization; excludes imports, schema/library setup, Wasm compilation, snapshot normalization and disposal. Ten warmups/50 samples in fresh Node processes per engine/workload. Browser: production bundles; three warmups/15 samples; mount, all chunk updates and final DOM commit synchronously; React flushSync forces each chunk to commit. Both 1 KiB streaming and whole-source delivery are measured; React may batch naturally in a paced application. Excludes source generation, network, module loading, paint, user input and disposal. Both final trees and final native DOM summaries must match. No upstream built-in UI kit. Shared-React size excludes React/ReactDOM, not Zod. Whole-process RSS is not isolated library memory. No LLM generation/token-quality evaluation.

## Browser bundle sizes

All bytes; production esbuild bundles, gzip level 9/Brotli quality 11. Native renderer applications include equivalent custom controls and setup. Rill and OpenUI share the same optional CSS, excluded here. Parser figures are generic exported parser/core code; the seven-type OpenUI schema is separate.

| Artifact | Raw | Gzip | Brotli |
|---|---:|---:|---:|
| rillCore | 5,321 | 2,096 | 1,867 |
| openuiParser | 493,758 | 105,746 | 87,828 |
| openuiSevenTypeSchema | 1,585 | 356 | 283 |
| rillNativeRendererApp | 9,007 | 3,410 | 3,070 |
| openuiCustomNativeRendererApp | 780,514 | 196,971 | 166,127 |
| openuiRendererSharedReact | 555,394 | 127,845 | 107,343 |

## Core streaming latency

Median milliseconds per completed stream; 1,024-byte chunks. These APIs do different work: Rill emits deltas; OpenUI returns a materialized tree and supports richer language semantics.

| Scenario | Rill TS | Rill Wasm | OpenUI core |
|---|---:|---:|---:|
| small-form | 0.056 | 0.263 | 0.144 |
| dashboard-100 | 0.856 | 1.653 | 1.490 |
| dashboard-1000 | 8.181 | 13.631 | 57.168 |

## Native DOM commits

Median milliseconds. This is synchronous JavaScript and DOM work, not time to first paint or animation smoothness.

| Scenario | Rill stream | OpenUI stream | Rill whole source | OpenUI whole source |
|---|---:|---:|---:|---:|
| small-form | 0.200 | 0.900 | 0.100 | 0.800 |
| dashboard-100 | 1.600 | 2.900 | 1.600 | 2.200 |
| dashboard-1000 | 14.800 | 100.300 | 13.700 | 15.000 |

## Model-output source bytes

Uncompressed UTF-8 bytes for the same completed logical tree. This is not a tokenizer count or generation-quality test.

| Scenario | Rill NDJSON | OpenUI Lang |
|---|---:|---:|
| small-form | 270 | 70 |
| dashboard-100 | 10448 | 3907 |
| dashboard-1000 | 105849 | 39907 |

See [raw results](openui.json) for p95, sample counts, chunk counts, versions, canonical hashes, whole-process RSS and bundled module lists. Rerun with `npm run bench:openui:setup`, then `npm run bench:openui`. Do not extrapolate this narrow benchmark to feature parity, arbitrary libraries, or real LLM end-to-end latency.
