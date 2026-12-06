import { StreamEngine } from "../../dist/index.js";
import { createRenderer } from "../../dist/dom.js";
export function start(host) {
  return createRenderer(host, {
    engine: new StreamEngine(),
    onError: (e) => {
      throw new Error(JSON.stringify(e));
    },
  });
}
