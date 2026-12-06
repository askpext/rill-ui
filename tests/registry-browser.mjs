import { test } from "node:test";
import assert from "node:assert/strict";
export function registryBrowserChecks(browser, base) {
  for (const kind of ["ts", "wasm"]) {
    test(`custom component updates, actions, reparenting and cleanup with ${kind}`, async () => {
      const page = await browser.newPage();
      try {
        await page.goto(base);
        await page.evaluate(async (kind) => {
          const { StreamEngine } = await import("/dist/index.js"),
            { createLibrary } = await import("/dist/library.js"),
            { createWasmEngine } = await import("/dist/wasm.js"),
            { createRenderer } = await import("/dist/dom.js");
          const definitions = await (
            await fetch("/examples/custom.manifest.json")
          ).json();
          const library = createLibrary(definitions.components),
            example = await import("/examples/components.js");
          const host = document.createElement("div");
          host.id = "registry-test";
          host.textContent = "Keep until preflight succeeds";
          document.body.append(host);
          const preflight = new StreamEngine(library);
          try {
            createRenderer(host, { engine: preflight });
            throw new Error("Should reject missing renderers");
          } catch (e) {
            if (!e.message.startsWith("Missing renderer:")) throw e;
          }
          if (host.textContent !== "Keep until preflight succeeds")
            throw new Error("Preflight damaged host");
          preflight.dispose();
          window.stats = { made: {}, updated: {}, disposed: {}, actions: [] };
          window.elements = {};
          const components = Object.fromEntries(
            Object.entries(example.components).map(([name, factory]) => [
              name,
              (node, ctx) => {
                const view = factory(node, ctx),
                  id = node.id;
                stats.made[id] = (stats.made[id] ?? 0) + 1;
                elements[id] = view.element;
                return {
                  ...view,
                  update(next, previous) {
                    stats.updated[id] = (stats.updated[id] ?? 0) + 1;
                    view.update(next, previous);
                  },
                  dispose() {
                    stats.disposed[id] = (stats.disposed[id] ?? 0) + 1;
                    view.dispose?.();
                  },
                };
              },
            ]),
          );
          const engine =
            kind === "ts"
              ? new StreamEngine(library)
              : await createWasmEngine(
                  await (await fetch("/dist/engine.wasm")).arrayBuffer(),
                  library,
                );
          window.r = createRenderer(host, {
            engine,
            components,
            onAction: (e) => stats.actions.push(e),
            onError: (e) => {
              throw new Error(e.code);
            },
          });
          window.up = (id, type, parent, props) => ({
            op: "upsert",
            id,
            type,
            parent,
            props,
          });
          window.send = (ops) =>
            r.push(
              new TextEncoder().encode(
                ops.map((o) => JSON.stringify(o)).join("\n") + "\n",
              ),
            );
          send([
            up("a", "Panel", null, { label: "A" }),
            up("b", "Panel", null, { label: "B" }),
            up("metric", "Metric", "a", { label: "Score", value: 3 }),
            up("name", "input", "a", { label: "Name", value: "Ada" }),
            up("later", "Metric", "b", { label: "Later", value: 5 }),
          ]);
        }, kind);
        await page.locator("#registry-test input").fill("User edit");
        await page.evaluate(() =>
          send([
            up("metric", "Metric", "a", { label: "Updated score", value: 7 }),
            up("a", "Panel", null, { label: "Updated panel" }),
          ]),
        );
        assert.equal(
          await page.locator("#registry-test input").inputValue(),
          "User edit",
        );
        await page.getByRole("button", { name: "Updated score" }).click();
        assert.deepEqual(await page.evaluate(() => stats.actions), [
          {
            id: "metric",
            action: "metric.inspect",
            values: { name: "User edit" },
            params: { value: 7 },
          },
        ]);
        await page.evaluate(() =>
          send([
            up("metric", "Metric", "b", { label: "Moved", value: 9 }),
            up("a", "card", null, { label: "Built-in replacement" }),
          ]),
        );
        assert.deepEqual(
          await page
            .locator("#registry-test [data-rill-id=b] button")
            .allTextContents(),
          ["Moved · 9 / 100 ↗", "Later · 5 / 100 ↗"],
        );
        assert.equal(
          await page.locator("#registry-test input").inputValue(),
          "User edit",
        );
        await page.evaluate(() => {
          send([
            up("metric", "text", "b", { text: "Replaced" }),
            { op: "remove", id: "b" },
          ]);
          elements.metric.click();
          r.dispose();
          r.dispose();
        });
        const stats = await page.evaluate(() => window.stats);
        assert.deepEqual(stats.made, { a: 1, b: 1, metric: 1, later: 1 });
        assert.deepEqual(stats.disposed, { a: 1, b: 1, metric: 1, later: 1 });
        assert.equal(stats.updated.metric, 3);
        assert.equal(stats.actions.length, 1);
        assert.equal(await page.locator("#registry-test > *").count(), 0);
      } finally {
        await page.close();
      }
    });
    test(`custom update failures and throwing disposers still release every view with ${kind}`, async () => {
      const page = await browser.newPage();
      try {
        await page.goto(base);
        const result = await page.evaluate(async (kind) => {
          const { StreamEngine } = await import("/dist/index.js"),
            { createLibrary } = await import("/dist/library.js"),
            { createWasmEngine } = await import("/dist/wasm.js"),
            { createRenderer } = await import("/dist/dom.js");
          const lib = createLibrary({
            Widget: {
              props: {
                type: "object",
                properties: { value: { type: "number" } },
                required: ["value"],
              },
            },
          });
          const outcomes = [];
          for (const mode of ["update", "dispose"]) {
            const host = document.createElement("div");
            document.body.append(host);
            const calls = [];
            const engine =
              kind === "ts"
                ? new StreamEngine(lib)
                : await createWasmEngine(
                    await (await fetch("/dist/engine.wasm")).arrayBuffer(),
                    lib,
                  );
            const r = createRenderer(host, {
              engine,
              components: {
                Widget(node) {
                  return {
                    element: document.createElement("div"),
                    update(next) {
                      if (next.props.value === 13)
                        throw new Error("Update failed");
                    },
                    dispose() {
                      calls.push(node.id);
                      if (mode === "dispose" && node.id === "a")
                        throw new Error("Dispose failed");
                    },
                  };
                },
              },
            });
            const send = (value) =>
              r.push(new TextEncoder().encode(JSON.stringify(value) + "\n"));
            for (const id of ["a", "b"])
              send({
                op: "upsert",
                id,
                type: "Widget",
                parent: null,
                props: { value: 1 },
              });
            let error;
            try {
              if (mode === "update")
                send({
                  op: "upsert",
                  id: "a",
                  type: "Widget",
                  parent: null,
                  props: { value: 13 },
                });
              else r.dispose();
            } catch (e) {
              error = e.message;
            }
            r.dispose();
            outcomes.push({
              mode,
              calls,
              empty: host.children.length === 0,
              error,
            });
            host.remove();
          }
          return outcomes;
        }, kind);
        assert.deepEqual(result, [
          {
            mode: "update",
            calls: ["a", "b"],
            empty: true,
            error: "Update failed",
          },
          {
            mode: "dispose",
            calls: ["a", "b"],
            empty: true,
            error: "Component cleanup failed",
          },
        ]);
      } finally {
        await page.close();
      }
    });
  }
}
