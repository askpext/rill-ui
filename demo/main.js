import { generatePrompt } from "/dist/prompt.js";
import { createLibrary } from "/dist/library.js";
import { components as customComponents } from "/examples/components.js";
import { StreamEngine } from "/dist/index.js";
import { createRenderer } from "/dist/dom.js";
import { createWasmEngine } from "/dist/wasm.js";
const $ = (id) => document.getElementById(id);
let renderer,
  timer,
  paused = false,
  position = 0,
  generation = 0;
let lines = [];
function tick() {
  if (paused) return;
  if (position === lines.length) {
    renderer.finish();
    clearInterval(timer);
    $("status").textContent = "Complete · " + lines.length + " operations";
    return;
  }
  const line = lines[position++];
  renderer.push(new TextEncoder().encode(line + "\n"));
  $("source").textContent += line + "\n";
  $("source").scrollTop = $("source").scrollHeight;
  $("status").textContent = "Streaming · " + position + " / " + lines.length;
}
async function start() {
  const own = ++generation;
  clearInterval(timer);
  renderer?.dispose();
  $("source").textContent = "";
  $("action").textContent = "";
  position = 0;
  paused = false;
  $("pause").textContent = "Pause";
  $("status").textContent = "Starting";
  const custom = $("example").value === "custom";
  const [source, manifest] = await Promise.all([
    fetch(custom ? "/examples/custom.ndjson" : "/examples/welcome.ndjson").then(
      (r) => r.text(),
    ),
    custom
      ? fetch("/examples/custom.manifest.json").then((r) => r.json())
      : Promise.resolve({ components: {} }),
  ]);
  if (own !== generation) return;
  lines = source.trim().split("\n");
  const library = createLibrary(manifest.components);
  $("prompt").textContent = generatePrompt(library);
  const engine =
    $("engine").value === "wasm"
      ? await createWasmEngine(await wasmBytes(), library)
      : new StreamEngine(library);
  if (own !== generation) {
    engine?.dispose();
    return;
  }
  renderer = createRenderer($("output"), {
    engine,
    components: custom ? customComponents : {},
    onError: (e) => {
      $("status").textContent = e.code;
    },
    onAction: (e) => {
      $("action").textContent =
        "↳ " +
        e.action +
        " · " +
        (e.params
          ? JSON.stringify(e.params)
          : e.values.name || "Hello, stranger");
    },
  });
  tick();
  timer = setInterval(tick, 270);
}
function replay() {
  void start().catch((e) => {
    $("status").textContent = "Unable to start: " + e.message;
  });
}
$("play").onclick = replay;
$("engine").onchange = replay;
$("example").onchange = replay;
$("pause").onclick = () => {
  paused = !paused;
  $("pause").textContent = paused ? "Resume" : "Pause";
};
replay();

async function wasmBytes() {
  const response = await fetch("/dist/engine.wasm");
  if (!response.ok)
    throw new Error("run npm run build:wasm to enable this engine");
  return response.arrayBuffer();
}
