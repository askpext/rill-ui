import { builtins, type Registry } from "./schema.js";
import type { Batch, Engine, UINode } from "./index.js";
interface Exports {
  memory: WebAssembly.Memory;
  alloc(n: number): number;
  dealloc(p: number, n: number): void;
  engine_new(): number;
  engine_free(h: number): void;
  engine_configure(h: number, p: number, n: number): number;
  engine_push(h: number, p: number, n: number): number;
  engine_finish(h: number): number;
  engine_snapshot(h: number): number;
  result_len(h: number): number;
}
/** Pass bytes from fetch/file, or a precompiled module. Each instance owns one session. */
export async function createWasmEngine(
  bytes: BufferSource | WebAssembly.Module,
  library?: Registry,
): Promise<Engine> {
  const module =
    bytes instanceof WebAssembly.Module
      ? bytes
      : await WebAssembly.compile(bytes);
  const instance = await WebAssembly.instantiate(module, {});
  const api = instance.exports as unknown as Exports;
  const h = api.engine_new();
  const components = library?.components ?? builtins;
  if (library) {
    const config = new TextEncoder().encode(JSON.stringify(components));
    const p = api.alloc(config.length);
    try {
      new Uint8Array(api.memory.buffer, p, config.length).set(config);
      if (!api.engine_configure(h, p, config.length))
        throw new Error("Invalid component library");
    } catch (error) {
      api.engine_free(h);
      throw error;
    } finally {
      api.dealloc(p, config.length);
    }
  }
  const decoder = new TextDecoder();
  let disposed = false;
  const check = () => {
    if (disposed) throw new Error("Engine disposed");
  };
  const read = <T>(p: number): T =>
    JSON.parse(
      decoder.decode(new Uint8Array(api.memory.buffer, p, api.result_len(h))),
    );
  return {
    components,
    push(chunk) {
      check();
      const p = api.alloc(chunk.byteLength);
      try {
        new Uint8Array(api.memory.buffer, p, chunk.byteLength).set(chunk);
        return read<Batch>(api.engine_push(h, p, chunk.byteLength));
      } finally {
        api.dealloc(p, chunk.byteLength);
      }
    },
    finish() {
      check();
      return read<Batch>(api.engine_finish(h));
    },
    snapshot() {
      check();
      return read<UINode[]>(api.engine_snapshot(h));
    },
    dispose() {
      if (!disposed) {
        api.engine_free(h);
        disposed = true;
      }
    },
  };
}
