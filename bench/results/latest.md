# Local benchmark

2026-12-06T15:33:10.801Z

AMD Ryzen 5 5500H with Radeon Graphics         ; Windows_NT x64; Node v24.12.0.

Fresh Node process per engine/workload; 10 warmups then 50 sessions. Timed session includes instantiation, byte transfer, parsing/validation, change output decoding, snapshot and disposal. Wasm compilation is separate. No DOM, network or model latency. RSS is whole-process peak, not isolated engine memory. Compression is per delivered file; Wasm totals include bridge + binary.

| Workload | TS p50 ms | Wasm p50 ms | TS p95 ms | Wasm p95 ms |
|---|---:|---:|---:|---:|
| small-form | 0.047 | 0.216 | 0.165 | 0.459 |
| dashboard-1000 | 15.030 | 23.261 | 25.113 | 35.396 |
| updates-1000 | 9.125 | 13.138 | 12.876 | 16.529 |
| bytewise-form | 0.070 | 0.753 | 0.282 | 1.099 |

| Artifact | Raw bytes | Gzip bytes | Brotli bytes |
|---|---:|---:|---:|
| typescriptCore | 3765 | 1629 | 1470 |
| wasmBridge | 645 | 372 | 328 |
| typescriptDOM | 6611 | 2666 | 2411 |
| wasmDOMBridge | 3491 | 1467 | 1305 |
| wasmBinary | 113545 | 49234 | 42640 |
| css | 1501 | 661 | 543 |

One local run, not a general performance guarantee. See [raw results](latest.json) for input sizes, CPU time, compile/first-session timing, snapshot hashes and whole-process memory measurements.
