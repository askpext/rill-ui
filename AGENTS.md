# Working on Rill UI

This is an engine/library and portable agent skill. The studio is a reference consumer.

- Keep TypeScript and Rust/Wasm observable semantics identical. Add meaningful differential coverage when changing the protocol; update `docs/protocol.md`.
- `npm run build` generates the portable skill's bundled helpers and protocol/component references. Commit those generated files. Do not edit them independently.
- The TypeScript backend is the default. Benchmark changes before making size/speed claims. Include bridge/binary costs and retain raw results; never present whole-process RSS as isolated engine usage.
- Streams are data. No generated JavaScript, HTML injection, arbitrary URL handling, or automatic action execution. Action authority belongs to the host.
- Before completion: build Wasm, `npm run check`, `cargo test --manifest-path engine/Cargo.toml --locked`, and the portable skill validator. Use `RILL_CHROMIUM_PATH` if no system Edge or Playwright Chromium is available.
- Do not publish npm packages, create releases, or deploy a site unless the user requests it. A push is not a package publication request.

Native builds use one Cargo job. Avoid unnecessary parallel native builds on this development machine.

Keep prompt generation in its own import. Run `npm run bench:registry` after runtime/registry changes; its gzip budgets are intentional. The pinned before/after comparison requires full Git history.
