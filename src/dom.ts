import { type Batch, type Engine, type UINode } from "./index.js";
export interface Action {
  id: string;
  action: string;
  values: Record<string, string>;
}
interface View {
  node: UINode;
  element: HTMLElement;
  content: HTMLElement;
  control?: HTMLInputElement;
  caption?: HTMLElement;
}
export interface RendererOptions {
  engine: Engine;
  onAction?: (event: Action) => void;
  onError?: (error: { line: number; code: string }) => void;
}
/** Owns the host's children. No HTML injection, generated code, global listeners, or background timers. */
export function createRenderer(host: HTMLElement, options: RendererOptions) {
  const engine = options.engine;
  const views = new Map<string, View>();
  let disposed = false;
  host.replaceChildren();
  host.classList.add("rill");
  function make(node: UINode): View {
    const el = document.createElement(
      node.type === "button"
        ? "button"
        : node.type === "input"
          ? "label"
          : node.type === "progress"
            ? "label"
            : node.type === "card"
              ? "section"
              : node.type === "text"
                ? "p"
                : "div",
    );
    el.className = `rill-${node.type}`;
    el.dataset.rillId = node.id;
    const view: View = { node, element: el, content: el };
    if (node.type === "input") {
      view.caption = document.createElement("span");
      view.control = document.createElement("input");
      view.control.type = "text";
      el.append(view.caption, view.control);
    } else if (node.type === "card") {
      view.caption = document.createElement("h3");
      view.content = document.createElement("div");
      view.content.className = "rill-stack";
      el.append(view.caption, view.content);
    } else if (node.type === "progress") {
      view.caption = document.createElement("span");
      const progress = document.createElement("progress");
      progress.max = 100;
      el.append(view.caption, progress);
    } else if (node.type === "button") {
      (el as HTMLButtonElement).type = "button";
      el.addEventListener("click", () => {
        if (disposed) return;
        const current = views.get(node.id)!;
        if (typeof current.node.props.action !== "string") return;
        const values = Object.fromEntries(
          [...views]
            .filter(([, v]) => v.control)
            .map(([id, v]) => [id, v.control!.value]),
        );
        options.onAction?.({
          id: node.id,
          action: current.node.props.action,
          values,
        });
      });
    }
    return view;
  }
  function upsert(node: UINode) {
    let view = views.get(node.id);
    const previous = view?.node;
    if (!view || view.node.type !== node.type) {
      const fresh = make(node);
      if (view) {
        for (const child of views.values())
          if (child.node.parent === node.id)
            fresh.content.append(child.element);
        view.element.replaceWith(fresh.element);
      }
      view = fresh;
      views.set(node.id, view);
    }
    const p = node.props;
    if (node.type === "text") view.element.textContent = String(p.text ?? "");
    if (node.type === "button")
      view.element.textContent = String(p.label ?? node.id);
    if (view.caption) view.caption.textContent = String(p.label ?? node.id);
    if (view.control) {
      view.control.placeholder = String(p.placeholder ?? "");
      // Repeated model echoes must not overwrite user edits or reset selection/focus.
      if (!previous || p.value !== previous.props.value)
        view.control.value = String(p.value ?? "");
    }
    if (node.type === "progress")
      view.element.querySelector("progress")!.value = Number(p.value ?? 0);
    view.node = node;
    const parent =
      node.parent === null ? host : views.get(node.parent)!.content;
    const siblings = [...views.values()].filter(
      (v) => v.node.parent === node.parent,
    );
    const next =
      siblings
        .slice(siblings.indexOf(view) + 1)
        .find((v) => v.element.parentElement === parent)?.element ?? null;
    if (
      view.element.parentElement !== parent ||
      view.element.nextElementSibling !== next
    )
      parent.insertBefore(view.element, next);
  }
  function apply(batch: Batch) {
    for (const change of batch.changes) {
      if (change.op === "upsert") upsert(change.node);
      else
        for (const id of change.ids) {
          views.get(id)?.element.remove();
          views.delete(id);
        }
    }
    for (const error of batch.errors) options.onError?.(error);
    return batch;
  }
  const check = () => {
    if (disposed) throw new Error("Renderer disposed");
  };
  return {
    push(bytes: Uint8Array) {
      check();
      return apply(engine.push(bytes));
    },
    finish() {
      check();
      return apply(engine.finish());
    },
    snapshot() {
      check();
      return engine.snapshot();
    },
    dispose() {
      if (!disposed) {
        disposed = true;
        engine.dispose();
        views.clear();
        host.replaceChildren();
        host.classList.remove("rill");
      }
    },
  };
}

/** Backpressure follows reader consumption. Cancellation leaves committed UI visible. */
export async function consume(
  stream: ReadableStream<Uint8Array>,
  renderer: Pick<ReturnType<typeof createRenderer>, "push" | "finish">,
  signal?: AbortSignal,
) {
  const reader = stream.getReader();
  const abort = () => {
    void reader.cancel(signal?.reason).catch(() => {});
  };
  signal?.addEventListener("abort", abort, { once: true });
  try {
    signal?.throwIfAborted();
    while (true) {
      const { value, done } = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      renderer.push(value);
    }
    renderer.finish();
  } catch (error) {
    await reader.cancel(error).catch(() => {});
    throw error;
  } finally {
    signal?.removeEventListener("abort", abort);
    reader.releaseLock();
  }
}
