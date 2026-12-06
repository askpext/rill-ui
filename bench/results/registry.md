# Registry cost and regression checks

2026-12-06T17:38:10.508Z; AMD Ryzen 5 5500H with Radeon Graphics         ; Windows_NT; Node v24.12.0; Chromium 158.0.4370.61.

Same-machine before/after. Before code rebuilt from pinned Git commit; current includes generic schema validation, custom renderer lifecycle and child-count/append-path optimizations. JS bundles minified with identical esbuild options; gzip level 9; CSS excluded. Node includes session creation, stream processing, snapshot and disposal (10 warmups, 50 samples). Browser 1000 text nodes, same comparison harness (3 warmups,15 samples), 1 KiB chunks or whole-source, synchronous commits; excludes network, paint and disposal. Custom case has 1000 nested-prop Metric nodes under Panel; TS and Wasm hashes must match. Wasm compilation and createLibrary validation are outside timing. Before Wasm size is the original recorded artifact, not rebuilt.

## Delivered bytes

| Tier | Minified bytes | Gzip bytes |
|---|---:|---:|
| beforeCore | 3765 | 1628 |
| beforeDOM | 6611 | 2659 |
| currentCore | 5321 | 2096 |
| currentDOM | 9311 | 3552 |
| withRegistry | 12163 | 4412 |
| withRegistryAndPrompt | 13874 | 5216 |
| beforeWasm | 113545 | 49234 |
| currentWasm | 132473 | 55609 |

Prompt generation is a separate import. A custom-component browser can import the registry without including prompt instructions. CI enforces gzip ceilings: core 2.5 KiB, core + DOM 4 KiB, plus registry 5 KiB, plus registry and prompts 6 KiB.

## Engine sessions

| Case | Engine | p50 ms | p95 ms |
|---|---|---:|---:|
| small-form | before | 0.061 | 0.207 |
| small-form | current | 0.068 | 0.163 |
| dashboard-1000 | before | 20.285 | 37.680 |
| dashboard-1000 | current | 12.431 | 18.019 |
| updates-1000 | before | 11.567 | 15.303 |
| updates-1000 | current | 9.997 | 12.948 |
| bytewise-form | before | 0.119 | 0.446 |
| bytewise-form | current | 0.074 | 0.302 |
| custom-metrics-1000 | current | 17.972 | 25.114 |
| custom-metrics-1000 | wasm-custom | 34.629 | 43.175 |

## 1000-node DOM

| Delivery | Version | p50 ms | p95 ms |
|---|---|---:|---:|
| stream | before | 46.300 | 55.800 |
| stream | current | 16.900 | 21.000 |
| whole-source | before | 37.000 | 42.000 |
| whole-source | current | 16.100 | 18.100 |

See [raw results](registry.json), or run `npm run bench:registry` from a full Git checkout after building both backends. Performance measurements are local samples, not guarantees.
