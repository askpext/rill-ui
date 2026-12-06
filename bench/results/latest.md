# Local benchmark

2026-12-06T17:37:54.757Z

AMD Ryzen 5 5500H with Radeon Graphics         ; Windows_NT x64; Node v24.12.0.

Fresh Node process per engine/workload; 10 warmups then 50 sessions. Timed session includes instantiation, byte transfer, parsing/validation, change output decoding, snapshot and disposal. Wasm compilation is separate. No DOM, network or model latency. RSS is whole-process peak, not isolated engine memory. Compression is per delivered file; Wasm totals include bridge + binary.

| Workload | TS p50 ms | Wasm p50 ms | TS p95 ms | Wasm p95 ms |
|---|---:|---:|---:|---:|
| small-form | 0.097 | 0.412 | 0.216 | 0.937 |
| dashboard-1000 | 13.866 | 23.649 | 21.597 | 30.048 |
| updates-1000 | 12.110 | 20.755 | 15.016 | 26.370 |
| bytewise-form | 0.106 | 1.079 | 0.281 | 1.716 |

| Artifact | Raw bytes | Gzip bytes | Brotli bytes |
|---|---:|---:|---:|
| typescriptCore | 5321 | 2096 | 1867 |
| typescriptDOMWithRegistry | 12163 | 4412 | 3972 |
| typescriptDOMWithRegistryAndPrompt | 13874 | 5216 | 4630 |
| wasmBridge | 2039 | 782 | 679 |
| typescriptDOM | 9311 | 3552 | 3196 |
| wasmDOMBridge | 6029 | 2272 | 2028 |
| wasmBinary | 132473 | 55609 | 46303 |
| css | 1501 | 661 | 543 |

One local run, not a general performance guarantee. See [raw results](latest.json) for input sizes, CPU time, compile/first-session timing, snapshot hashes and whole-process memory measurements.
