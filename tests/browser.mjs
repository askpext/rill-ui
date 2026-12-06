import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { serve } from "../scripts/serve.mjs";
import { mkdirSync } from "node:fs";
import { registryBrowserChecks } from "./registry-browser.mjs";
const server = await serve(0),
  base = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch(
    process.env.RILL_CHROMIUM_PATH
      ? { executablePath: process.env.RILL_CHROMIUM_PATH }
      : process.platform === "win32"
        ? { channel: "msedge" }
        : {},
  );
  registryBrowserChecks(browser, base);
  for (const kind of ["ts", "wasm"])
    test(`native DOM behavior with ${kind}`, async () => {
      const page = await browser.newPage();
      try {
        await page.goto(base + "/demo/index.html");
        await page.evaluate(async (kind) => {
          const { StreamEngine } = await import("/dist/index.js");
          const { createRenderer } = await import("/dist/dom.js");
          const { createWasmEngine } = await import("/dist/wasm.js");
          const host = document.createElement("div");
          host.id = "test";
          document.body.append(host);
          window.actions = [];
          window.errors = [];
          window.r = createRenderer(host, {
            engine:
              kind === "ts"
                ? new StreamEngine()
                : await createWasmEngine(
                    await (await fetch("/dist/engine.wasm")).arrayBuffer(),
                  ),
            onAction: (e) => window.actions.push(e),
            onError: (e) => window.errors.push(e),
          });
          window.send = (ops) =>
            window.r.push(
              new TextEncoder().encode(
                ops.map((x) => JSON.stringify(x)).join("\n") + "\n",
              ),
            );
          window.up = (id, type, parent, props) => ({
            op: "upsert",
            id,
            type,
            parent,
            props,
          });
          send([
            up("root", "card", null, { label: "Test" }),
            up("name", "input", "root", { label: "Name", value: "Ada" }),
            up("text", "text", "root", {
              text: "<img src=x onerror=alert(1)>",
            }),
            up("go", "button", "root", { label: "Save", action: "save" }),
          ]);
        }, kind);
        assert.equal(await page.locator("#test img").count(), 0);
        assert.match(
          await page.locator("#test [data-rill-id=text]").textContent(),
          /<img/,
        );
        const input = page.locator("#test input");
        await input.fill("Typed by user");
        await input.focus();
        await page.evaluate(() =>
          send([
            up("name", "input", "root", { label: "Your name", value: "Ada" }),
            up("text", "text", "root", { text: "Updated" }),
          ]),
        );
        assert.equal(await input.inputValue(), "Typed by user");
        assert.equal(
          await input.evaluate((el) => document.activeElement === el),
          true,
        );
        assert.equal(await page.locator("#test img").count(), 0);
        await page.locator("#test button").press("Enter");
        assert.deepEqual(await page.evaluate(() => actions), [
          { id: "go", action: "save", values: { name: "Typed by user" } },
        ]);
        await page.evaluate(() =>
          send([
            up("name", "input", "root", {
              label: "Name",
              value: "Explicit replacement",
            }),
          ]),
        );
        assert.equal(await input.inputValue(), "Explicit replacement");
        await page.evaluate(() =>
          send([
            up("root", "stack", null, {}),
            up("second", "card", null, { label: "Second" }),
            up("name", "input", "second", {
              label: "Moved",
              value: "Explicit replacement",
            }),
          ]),
        );
        assert.equal(
          await page.locator("#test [data-rill-id=second] input").inputValue(),
          "Explicit replacement",
        );
        await page.evaluate(() => send([{ op: "remove", id: "second" }]));
        assert.equal(await page.locator("#test input").count(), 0);
        await page.evaluate(() => r.dispose());
        assert.equal(await page.locator("#test > *").count(), 0);
      } finally {
        await page.close();
      }
    });
  test("stream reader respects cancellation while awaiting bytes", async () => {
    const page = await browser.newPage();
    try {
      await page.goto(base);
      const result = await page.evaluate(async () => {
        const { consume } = await import("/dist/dom.js");
        const c = new AbortController();
        let cancelled = false;
        const stream = new ReadableStream({
          cancel() {
            cancelled = true;
          },
        });
        const task = consume(
          stream,
          {
            push() {},
            finish() {
              throw new Error("Should not finish");
            },
          },
          c.signal,
        ).then(
          () => false,
          (e) => e.name === "AbortError",
        );
        c.abort();
        return { aborted: await task, cancelled };
      });
      assert.deepEqual(result, { aborted: true, cancelled: true });
    } finally {
      await page.close();
    }
  });
  test("demo streams and switches engines without page errors", async () => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
      deviceScaleFactor: 1,
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    try {
      await page.goto(base);
      await page.getByRole("button", { name: "Let's begin" }).waitFor();
      await page.waitForFunction(() =>
        document.getElementById("status").textContent.startsWith("Complete"),
      );
      mkdirSync("docs", { recursive: true });
      await page.screenshot({ path: "docs/studio.png", fullPage: true });
      await page.getByLabel("Engine", { exact: true }).selectOption("wasm");
      await page.getByRole("button", { name: "Let's begin" }).waitFor();
      await page.getByPlaceholder("Your name").fill("Ada");
      await page.getByRole("button", { name: "Let's begin" }).click();
      assert.match(await page.locator("#action").textContent(), /Ada/);
      await page.getByLabel("Example", { exact: true }).selectOption("custom");
      await page
        .getByRole("button", { name: "Workspace health · 94" })
        .waitFor();
      await page.getByRole("button", { name: "Workspace health · 94" }).click();
      assert.match(
        await page.locator("#action").textContent(),
        /metric.inspect/,
      );
      assert.match(await page.locator("#prompt").textContent(), /Metric/);
      await page.screenshot({
        path: "docs/custom-components.png",
        fullPage: true,
      });
      assert.deepEqual(errors, []);
      await page.setViewportSize({ width: 390, height: 844 });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
    } finally {
      await page.close();
    }
  });
} catch (e) {
  server.close();
  throw e;
}
// node:test runs declared cases after module evaluation; close resources after all tests.
import { after } from "node:test";
after(async () => {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
});
