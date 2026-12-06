import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { gzipSync, brotliCompressSync, constants } from "node:zlib";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import os from "node:os";
import { chromium } from "playwright-core";
import { serve } from "../../scripts/serve.mjs";
import { scenarios, sources } from "./scenarios.mjs";
import { makeLibrary } from "./library.mjs";
import { createLibrary, defineComponent } from "@openuidev/lang-core";
const directory = resolve("bench/openui");
mkdirSync("artifacts/openui", { recursive: true });
const config = {
  bundle: true,
  minify: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  write: false,
  define: { "process.env.NODE_ENV": '"production"' },
  metafile: true,
};
async function bundle(entry, external = []) {
  const result = await build({
    ...config,
    entryPoints: [resolve(directory, entry)],
    external,
  });
  return {
    bytes: result.outputFiles[0].contents,
    inputs: Object.keys(result.metafile.inputs).sort(),
  };
}
async function core(contents) {
  return (
    await build({ ...config, stdin: { contents, resolveDir: directory } })
  ).outputFiles[0].contents;
}
function sizes(bytes) {
  return {
    raw: bytes.length,
    gzip: gzipSync(bytes, { level: 9 }).length,
    brotli: brotliCompressSync(bytes, {
      params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
    }).length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}
const rill = await bundle("browser-rill.mjs"),
  openui = await bundle("browser-openui.mjs"),
  openuiSharedReact = await bundle("browser-openui.mjs", [
    "react",
    "react-dom",
    "react-dom/client",
  ]);
writeFileSync("artifacts/openui/rill.js", rill.bytes);
writeFileSync("artifacts/openui/openui.js", openui.bytes);
const rillCore = await core(
    "export {StreamEngine} from '../../dist/index.js';",
  ),
  openuiCore = await core(
    "export {createStreamingParser} from '@openuidev/lang-core';",
  );
const schema = Buffer.from(
  JSON.stringify(
    makeLibrary({ createLibrary, defineComponent }).toJSONSchema(),
  ),
);
const delivered = {
  rillCore: sizes(rillCore),
  openuiParser: sizes(openuiCore),
  openuiSevenTypeSchema: sizes(schema),
  rillNativeRendererApp: sizes(rill.bytes),
  openuiCustomNativeRendererApp: sizes(openui.bytes),
  openuiRendererSharedReact: sizes(openuiSharedReact.bytes),
};
const coreRuns = [];
const jobs = scenarios.flatMap((s) =>
  ["ts", "wasm", "openui"].map((engine) => ({
    name: s.name,
    engine,
    size: 1024,
  })),
);
for (const engine of ["ts", "wasm", "openui"])
  jobs.push({ name: "small-form", engine, size: 1 });
for (const job of jobs) {
  const r = spawnSync(
    process.execPath,
    ["bench/openui/core-worker.mjs", job.engine, job.name, String(job.size)],
    {
      encoding: "utf8",
      timeout: 120000,
      env: {
        ...process.env,
        OPENUI_TELEMETRY_DISABLED: "1",
        DO_NOT_TRACK: "1",
      },
    },
  );
  if (r.status !== 0)
    throw new Error(r.stderr || r.error?.message || "Worker failed");
  const data = JSON.parse(r.stdout);
  coreRuns.push(data);
  console.log(
    `${job.name} / ${job.size} B / ${job.engine}: ${data.p50Ms.toFixed(3)} ms`,
  );
}
for (const scenario of scenarios) {
  const runs = coreRuns.filter(
    (r) => r.scenario === scenario.name && r.chunkBytes === 1024,
  );
  assert.equal(new Set(runs.map((r) => r.normalizedSHA256)).size, 1);
}
const server = await serve(0);
let browser;
const browserRuns = [];
try {
  browser = await chromium.launch(
    process.env.RILL_CHROMIUM_PATH
      ? { executablePath: process.env.RILL_CHROMIUM_PATH }
      : process.platform === "win32"
        ? { channel: "msedge" }
        : {},
  );
  for (const scenario of scenarios) {
    for (const delivery of ["stream", "whole-source"]) {
      const pair = [];
      for (const engine of ["rill", "openui"]) {
        const page = await browser.newPage();
        const errors = [];
        page.on("pageerror", (e) => errors.push(e.message));
        try {
          const response = await page.goto(
            `http://127.0.0.1:${server.address().port}/bench/openui/runner.html?engine=${engine}`,
          );
          assert.ok(response.ok());
          await page.waitForFunction(() => window.ready);
          const data = await page.evaluate(
            (input) => window.runComparison(input),
            {
              source: sources(scenario.tree)[engine],
              size:
                delivery === "stream"
                  ? 1024
                  : new TextEncoder().encode(sources(scenario.tree)[engine])
                      .length,
            },
          );
          assert.deepEqual(errors, []);
          pair.push(data.final);
          browserRuns.push({
            engine,
            scenario: scenario.name,
            delivery,
            chunkBytes:
              delivery === "stream"
                ? 1024
                : Buffer.byteLength(sources(scenario.tree)[engine]),
            ...data,
          });
          console.log(
            `${scenario.name} / DOM / ${delivery} / ${engine}: ${data.p50Ms.toFixed(3)} ms`,
          );
        } finally {
          await page.close();
        }
      }
      assert.deepEqual(
        pair[1],
        pair[0],
        `Final DOM mismatch: ${scenario.name}`,
      );
    }
  }
  const versions = JSON.parse(
    readFileSync("bench/openui/package.json"),
  ).dependencies;
  const report = {
    timestamp: new Date().toISOString(),
    environment: {
      node: process.version,
      os: os.type(),
      osRelease: os.release(),
      arch: os.arch(),
      cpu: os.cpus()[0].model,
      browser: browser.version(),
      esbuild: JSON.parse(readFileSync("node_modules/esbuild/package.json"))
        .version,
    },
    versions,
    delivered,
    coreRuns,
    browserRuns,
    bundleInputs: { rill: rill.inputs, openui: openui.inputs },
    sourceBytes: scenarios.map((s) => ({
      scenario: s.name,
      rill: Buffer.byteLength(sources(s.tree).rill),
      openui: Buffer.byteLength(sources(s.tree).openui),
    })),
    method:
      "Common static native-control subset only. OpenUI uses inline nested OpenUI Lang; Rill uses parent-first NDJSON. Chunks are equal UTF-8 byte sizes, so protocols have different chunk counts. Core: parser/session construction, stream feeding and finalization; excludes imports, schema/library setup, Wasm compilation, snapshot normalization and disposal. Ten warmups/50 samples in fresh Node processes per engine/workload. Browser: production bundles; three warmups/15 samples; mount, all chunk updates and final DOM commit synchronously; React flushSync forces each chunk to commit. Both 1 KiB streaming and whole-source delivery are measured; React may batch naturally in a paced application. Excludes source generation, network, module loading, paint, user input and disposal. Both final trees and final native DOM summaries must match. No upstream built-in UI kit. Shared-React size excludes React/ReactDOM, not Zod. Whole-process RSS is not isolated library memory. No LLM generation/token-quality evaluation.",
  };
  mkdirSync("bench/results", { recursive: true });
  writeFileSync(
    "bench/results/openui.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  const bytesRows = Object.entries(delivered).map(
    ([k, v]) =>
      `| ${k} | ${v.raw.toLocaleString("en-US")} | ${v.gzip.toLocaleString("en-US")} | ${v.brotli.toLocaleString("en-US")} |`,
  );
  const latencyRows = scenarios.map((s) => {
    const values = ["ts", "wasm", "openui"].map((e) =>
      coreRuns
        .find(
          (r) =>
            r.scenario === s.name && r.engine === e && r.chunkBytes === 1024,
        )
        .p50Ms.toFixed(3),
    );
    return `| ${s.name} | ${values.join(" | ")} |`;
  });
  const domRows = scenarios.map((s) => {
    const values = ["stream", "whole-source"].flatMap((delivery) =>
      ["rill", "openui"].map((engine) =>
        browserRuns
          .find(
            (r) =>
              r.scenario === s.name &&
              r.engine === engine &&
              r.delivery === delivery,
          )
          .p50Ms.toFixed(3),
      ),
    );
    return `| ${s.name} | ${values.join(" | ")} |`;
  });
  const sourceRows = report.sourceBytes.map(
    (s) => `| ${s.scenario} | ${s.rill} | ${s.openui} |`,
  );
  writeFileSync(
    "bench/results/openui.md",
    `# OpenUI comparison\n\nMeasured ${report.timestamp}. ${report.environment.cpu}; ${report.environment.os}; Node ${process.version}; Chromium ${report.environment.browser}. OpenUI packages ${versions["@openuidev/lang-core"]}; React ${versions.react}; Zod ${versions.zod}.\n\n${report.method}\n\n## Browser bundle sizes\n\nAll bytes; production esbuild bundles, gzip level 9/Brotli quality 11. Native renderer applications include equivalent custom controls and setup. Rill and OpenUI share the same optional CSS, excluded here. Parser figures are generic exported parser/core code; the seven-type OpenUI schema is separate.\n\n| Artifact | Raw | Gzip | Brotli |\n|---|---:|---:|---:|\n${bytesRows.join("\n")}\n\n## Core streaming latency\n\nMedian milliseconds per completed stream; 1,024-byte chunks. These APIs do different work: Rill emits deltas; OpenUI returns a materialized tree and supports richer language semantics.\n\n| Scenario | Rill TS | Rill Wasm | OpenUI core |\n|---|---:|---:|---:|\n${latencyRows.join("\n")}\n\n## Native DOM commits\n\nMedian milliseconds. This is synchronous JavaScript and DOM work, not time to first paint or animation smoothness.\n\n| Scenario | Rill stream | OpenUI stream | Rill whole source | OpenUI whole source |\n|---|---:|---:|---:|---:|\n${domRows.join("\n")}\n\n## Model-output source bytes\n\nUncompressed UTF-8 bytes for the same completed logical tree. This is not a tokenizer count or generation-quality test.\n\n| Scenario | Rill NDJSON | OpenUI Lang |\n|---|---:|---:|\n${sourceRows.join("\n")}\n\nSee [raw results](openui.json) for p95, sample counts, chunk counts, versions, canonical hashes, whole-process RSS and bundled module lists. Rerun with \`npm run bench:openui:setup\`, then \`npm run bench:openui\`. Do not extrapolate this narrow benchmark to feature parity, arbitrary libraries, or real LLM end-to-end latency.\n`,
  );
  console.log("Saved bench/results/openui.{json,md}");
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
