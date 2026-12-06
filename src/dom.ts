import { builtins, type JSONValue } from "./schema.js";
import { type Batch, type Engine, type UINode } from "./index.js";
export interface Action {
  id: string;
  action: string;
  values: Record<string, string>;
  params?: JSONValue;
}
export interface ComponentView {
  element: HTMLElement;
  content?: HTMLElement;
  update(node: UINode, previous?: UINode): void;
  dispose?(): void;
}
export interface ComponentContext {
  emit(action: string, params?: JSONValue): void;
}
export type ComponentFactory = (
  node: UINode,
  context: ComponentContext,
) => ComponentView;
interface View {
  node: UINode;
  active: boolean;
  custom?: ComponentView;
  element: HTMLElement;
  content: HTMLElement;
  control?: HTMLInputElement;
  caption?: HTMLElement;
}
export interface RendererOptions {
  engine: Engine;
  components?: Record<string, ComponentFactory>;
  onAction?: (event: Action) => void;
  onError?: (error: { line: number; code: string }) => void;
}
/** Owns the host's children. No HTML injection, generated code, global listeners, or background timers. */
export function createRenderer(host: HTMLElement, options: RendererOptions) {
  const engine = options.engine;
  const views = new Map<string, View>();
  const factories = { ...options.components };
  for (const name of Object.keys(factories))
    if (
      !Object.hasOwn(engine.components, name) ||
      typeof factories[name] !== "function"
    )
      throw new Error("Unregistered renderer: " + name);
  for (const name of Object.keys(engine.components))
    if (!Object.hasOwn(builtins, name) && !Object.hasOwn(factories, name))
      throw new Error("Missing renderer: " + name);
  let disposed = false;
  host.replaceChildren();
  host.classList.add("rill");
  function emit(view: View, action: string, params?: JSONValue) {
    if (disposed || !view.active || views.get(view.node.id) !== view) return;
    const values = Object.fromEntries(
      [...views]
        .filter(([, v]) => v.control)
        .map(([id, v]) => [id, v.control!.value]),
    );
    options.onAction?.({
      id: view.node.id,
      action,
      values,
      ...(params === undefined ? {} : { params }),
    });
  }
  function cleanup(view: View) {
    if (view.active) {
      view.active = false;
      view.custom?.dispose?.();
    }
  }
  function make(node: UINode): View {
    if (Object.hasOwn(factories, node.type)) {
      const view: View = { node, active: true, element: host, content: host };
      const custom = factories[node.type](node, {
        emit: (action, params) => emit(view, action, params),
      });
      const element = custom?.element,
        content = custom?.content ?? element;
      if (
        !element ||
        element.nodeType !== 1 ||
        element.ownerDocument !== host.ownerDocument ||
        element.parentNode ||
        element === host ||
        !content ||
        content.nodeType !== 1 ||
        !element.contains(content) ||
        typeof custom.update !== "function"
      ) {
        custom?.dispose?.();
        throw new Error("Invalid component view: " + node.type);
      }
      view.element = element;
      view.content = content;
      view.custom = custom;
      element.dataset.rillId = node.id;
      return view;
    }
    const el = host.ownerDocument.createElement(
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
    const view: View = { node, active: true, element: el, content: el };
    if (node.type === "input") {
      view.caption = host.ownerDocument.createElement("span");
      view.control = host.ownerDocument.createElement("input");
      view.control.type = "text";
      el.append(view.caption, view.control);
    } else if (node.type === "card") {
      view.caption = host.ownerDocument.createElement("h3");
      view.content = host.ownerDocument.createElement("div");
      view.content.className = "rill-stack";
      el.append(view.caption, view.content);
    } else if (node.type === "progress") {
      view.caption = host.ownerDocument.createElement("span");
      const progress = host.ownerDocument.createElement("progress");
      progress.max = 100;
      el.append(view.caption, progress);
    } else if (node.type === "button") {
      (el as HTMLButtonElement).type = "button";
      el.addEventListener("click", () => {
        const action = view.node.props.action;
        if (typeof action === "string") emit(view, action);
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
        views.set(node.id, fresh);
        cleanup(view);
      }
      view = fresh;
      views.set(node.id, view);
    }
    if (view.custom) view.custom.update(node, previous);
    else {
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
    }
    view.node = node;
    const parent =
      node.parent === null ? host : views.get(node.parent)!.content;
    if (!previous) parent.append(view.element);
    else if (previous.parent !== node.parent) {
      const siblings = [...views.values()].filter(
        (v) => v.node.parent === node.parent,
      );
      const next =
        siblings
          .slice(siblings.indexOf(view) + 1)
          .find((v) => v.element.parentElement === parent)?.element ?? null;
      parent.insertBefore(view.element, next);
    }
  }

  function apply(batch: Batch) {
    try {
      for (const change of batch.changes) {
        if (change.op === "upsert") upsert(change.node);
        else
          for (const id of change.ids) {
            const view = views.get(id);
            views.delete(id);
            if (view) {
              view.element.remove();
              cleanup(view);
            }
          }
      }
      for (const error of batch.errors) options.onError?.(error);
      return batch;
    } catch (error) {
      try {
        dispose();
      } catch {}
      throw error;
    }
  }
  const check = () => {
    if (disposed) throw new Error("Renderer disposed");
  };
  function dispose() {
    if (disposed) return;
    disposed = true;
    const errors: unknown[] = [];
    for (const view of views.values())
      try {
        cleanup(view);
      } catch (error) {
        errors.push(error);
      }
    views.clear();
    try {
      engine.dispose();
    } catch (error) {
      errors.push(error);
    }
    host.replaceChildren();
    host.classList.remove("rill");
    if (errors.length)
      throw new AggregateError(errors, "Component cleanup failed");
  }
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
    dispose,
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
