# Custom components and generated prompts

Create one immutable library on the host, reuse it across sessions, and give the same definitions to validation and prompt generation. Streams select registered types; they never define renderers or executable code.

```ts
import { StreamEngine } from "@askpext/rill-ui";
import { createLibrary } from "@askpext/rill-ui/library";
import { generatePrompt } from "@askpext/rill-ui/prompt";
import { createRenderer } from "@askpext/rill-ui/dom";

const library = createLibrary({
  Metric: {
    description: "A score from 0 to 100. Clicking requests metric.inspect.",
    props: {
      type: "object",
      properties: {
        label: { type: "string" },
        value: { type: "number", minimum: 0, maximum: 100 },
      },
      required: ["label", "value"],
    },
  },
});

// Usually run on your server. No DOM or provider dependency.
const instructions = generatePrompt(library, {
  task: "Show the workspace health score.",
});

const renderer = createRenderer(document.querySelector<HTMLElement>("#ui")!, {
  engine: new StreamEngine(library),
  components: {
    Metric(initial, context) {
      const element = document.createElement("button");
      element.type = "button";
      let current = initial;
      const click = () =>
        context.emit("metric.inspect", { value: current.props.value });
      element.addEventListener("click", click);
      return {
        element,
        update(node) {
          current = node;
          element.textContent = `${node.props.label}: ${node.props.value} / 100`;
        },
        dispose() {
          element.removeEventListener("click", click);
        },
      };
    },
  },
  onAction(event) {
    // The application allowlists and authorizes requests here.
    if (event.action === "metric.inspect") console.log(event.params);
  },
});
```

The stream can now emit:

```ndjson
{"op":"upsert","id":"health","type":"Metric","parent":null,"props":{"label":"Workspace health","value":94}}
```

The TypeScript and Rust/Wasm engines enforce the same definitions. For Wasm, call `createWasmEngine(wasmBytesOrModule, library)` and pass its returned engine to `createRenderer`. Library/schema validation happens on the JS host once; the normalized manifest is copied to each Wasm instance, whose Rust validator enforces the prop constraints on every operation. The pointer ABI is private.

## Schema subset

`createLibrary(customDefinitions)` returns `{components, toJSON()}`. It always includes the seven built-in types. Custom component names and property names use the same identifier rule as node IDs. You cannot redefine a built-in schema. The input is copied, normalized and deeply frozen; later caller mutations cannot change active validation. `toJSON()` returns a detached `{version:1,components:{...}}` manifest of custom definitions, without render functions. Restore it with `createLibrary(manifest.components)` after checking its version.

Each component has `props` (a root object schema), optional `description`, and optional `container: true`. Supported schema types:

| Type    | Supported fields beyond `type` and optional `description`        |
| ------- | ---------------------------------------------------------------- |
| object  | `properties`, optional `required`, `additionalProperties: false` |
| array   | `items` (one homogeneous item schema)                            |
| string  | optional nonempty `enum` of strings                              |
| number  | optional `minimum`, `maximum`, `enum`                            |
| integer | optional `minimum`, `maximum`, `enum`; safe integers only        |
| boolean | optional `enum` of booleans                                      |
| null    | optional `enum: [null]`                                          |

Objects are closed at every nesting level; normalization adds `additionalProperties:false`. Optional means a prop may be omitted, not that it accepts null. There is no coercion, default insertion, arbitrary validator, `$ref`, union, regex, format, tuple, or full JSON Schema implementation. Unsupported keywords and invalid definitions throw during `createLibrary`, before a session starts. Invalid streamed props report `PROPS` and leave the previous node intact.

Limits: 128 custom component definitions, 512 schema nodes across custom definitions, schema nesting depth 8 (root at 0), 256 unique entries per enum, 1 MiB serialized manifest, descriptions up to 1,024 UTF-16 code units. Schema strings must contain valid Unicode. All existing stream/node/line limits still apply. Schemas and descriptions are trusted host configuration, not a channel for model-supplied instructions.

## Renderer lifecycle and child slots

`components` maps registered names to factories. Factories, updates and disposers are synchronous; asynchronous host work must own its cancellation and cleanup. Each factory receives the initial validated `UINode` and `{emit(action, params?)}`. Return:

- `element`: a fresh, detached HTML element belonging to the host document.
- `update(node, previous?)`: required; called for the initial node and subsequent accepted upserts. Same-type updates reuse the existing view. `previous` is the previous same-ID node, possibly of another type when a new factory replaces it.
- `content`: optional child slot, either the element itself or an element inside it. Container children are mounted here. Without it, the root element is the slot.
- `dispose()`: optional cleanup, called once on removal, type replacement, or renderer disposal. Release listeners, subscriptions and timers created by the factory. Do not depend on a particular parent/child cleanup order.

For a custom container, register `container:true` and return a stable child slot. `update` must preserve that slot and its children; update only the component's own DOM. A leaf cannot receive children regardless of its renderer implementation. A container type replacement transfers existing child elements to the replacement slot.

Missing custom renderers and unregistered renderer names fail preflight before the host is cleared; the caller still owns that unaccepted engine. Built-in renderer implementations can be replaced through the renderer map, while their built-in schemas stay unchanged. Built-in input-value collection applies to the built-in input renderer; custom controls should emit their own `params` and own their state.

`context.emit` calls `onAction({id,action,values,params?})`. `values` contains current built-in input values. Emissions from disposed or replaced views are ignored. Events remain untrusted requests: the host owns authorization and consequential work. Trusted custom renderers can execute application code, so review them as ordinary application code. Text arriving in the stream remains data.

If a factory/update or an error callback throws while a batch is being applied, the renderer fails closed: it attempts all registered cleanup, clears the host and disposes the engine, then rethrows the original error. Explicit `dispose()` also attempts every cleanup when one throws, reporting an `AggregateError` afterwards; repeated disposal is harmless. Factories that throw before returning a view must clean up resources they allocated themselves. A failed session needs a fresh renderer/engine.

## Prompt generation and the portable skill

`generatePrompt(library, {task?})` returns deterministic instructions, the normalized component schemas, and generated examples satisfying every required field. The task is JSON-quoted as user content. Keep the component descriptions application-controlled. This is an ordinary prompt string, not a provider adapter or a guarantee that a model will follow it.

Prompt generation is a separate `/prompt` import. Browser code can import `/library` without bundling the prompt templates; server code can generate prompts without importing the DOM adapter. No runtime npm dependency is added.

The portable skill includes helpers that operate without installing the SDK:

```sh
node skills/rill-ui/scripts/prompt.mjs examples/custom.manifest.json
node skills/rill-ui/scripts/validate.mjs examples/custom.ndjson --library examples/custom.manifest.json
```

Both helpers work from a copied skill folder. `prompt.mjs` also accepts no manifest for built-ins. They read local data and write results to stdout, never execute a stream or contact a provider. The studio's **Custom components** example demonstrates a registered panel, a streaming metric, and a host action; the expandable instructions show the generated prompt. Real model generation and provider-specific adapters remain outside this example.
