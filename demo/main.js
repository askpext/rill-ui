import { StreamEngine } from "/dist/index.js";
import { createRenderer } from "/dist/dom.js";
import { createWasmEngine } from "/dist/wasm.js";
const $ = (id) => document.getElementById(id);
let renderer,
  timer,
  paused = false,
  position = 0,
  generation = 0;
const lines = (await (await fetch("/examples/welcome.ndjson")).text())
  .trim()
  .split("\n");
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
  const engine =
    $("engine").value === "wasm"
      ? await createWasmEngine(await wasmBytes())
      : new StreamEngine();
  if (own !== generation) {
    engine?.dispose();
    return;
  }
  renderer = createRenderer($("output"), {
    engine,
    onError: (e) => {
      $("status").textContent = e.code;
    },
    onAction: (e) => {
      $("action").textContent =
        "↳ " + e.action + " · " + (e.values.name || "Hello, stranger");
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
