import {
  createLibrary,
  defineComponent,
  createStreamingParser,
} from "@openuidev/lang-core";
import { makeLibrary } from "./library.mjs";
import {
  scenarios,
  sources,
  chunks,
  openuiTree,
  canonical,
} from "./scenarios.mjs";
import assert from "node:assert/strict";
const library = makeLibrary({ createLibrary, defineComponent });
for (const s of scenarios) {
  const parser = createStreamingParser(library.toJSONSchema());
  let result;
  const decoder = new TextDecoder();
  for (const c of chunks(sources(s.tree).openui, 1024))
    result = parser.push(decoder.decode(c, { stream: true }));
  result = parser.push(decoder.decode(), true);
  assert.deepEqual(result.meta.errors, []);
  assert.deepEqual(result.meta.unresolved, []);
  assert.deepEqual(openuiTree(result.root), canonical(s.tree));
  console.log(s.name, "valid", result.meta.statementCount);
}
