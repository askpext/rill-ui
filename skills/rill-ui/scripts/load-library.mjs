import { readFileSync } from "node:fs";
import { createLibrary } from "./engine.mjs";
export function loadLibrary(path) {
  if (!path) return createLibrary();
  const bytes = readFileSync(path);
  if (bytes.length > 1048576) throw new Error("Manifest exceeds byte budget");
  const manifest = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(bytes),
  );
  if (
    !manifest ||
    manifest.version !== 1 ||
    !manifest.components ||
    Object.keys(manifest).some((k) => !["version", "components"].includes(k))
  )
    throw new Error("Expected {version:1,components:{...}}");
  return createLibrary(manifest.components);
}
