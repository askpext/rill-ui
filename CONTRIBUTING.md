# Contributing

Use Node 22+ and stable Rust with `wasm32-unknown-unknown` installed. `npm ci --ignore-scripts`, then `npm run build:wasm` and `npm run check`. Linux browser tests need `npx playwright-core install --with-deps chromium`; Windows tests use installed Microsoft Edge. `RILL_CHROMIUM_PATH` selects another Chromium executable.

For protocol changes, add a fixture that would fail with the old behavior and test both engines at multiple byte boundaries. For renderer changes, test a real browser interaction, including focus and typed values when relevant. Do not replace differential checks with snapshots that only mirror code structure.

Run `cargo fmt --manifest-path engine/Cargo.toml` on Rust changes. Run `npm run bench` after engine changes and explain performance differences with the environment and feature set held constant. Benchmarks are evidence, not universal promises. CI uploads its own results without overwriting the checked-in local measurement.

Bug reports are most useful with a minimal NDJSON stream, chunk sizes, engine choice, browser/Node version and expected behavior. Remove private user text before sharing. The self-contained `skills/rill-ui/scripts/validate.mjs` can produce line-level diagnostics without browser or Rust setup.

Custom component changes should cover nested/required props on both engines, prompt examples that actually validate, view reuse, child slots, and cleanup after failure. `npm run bench:registry` checks the default, registry-only and registry-plus-prompt gzip tiers, and rebuilds the pre-registry baseline from Git history.
