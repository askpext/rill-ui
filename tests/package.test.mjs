import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
function npmRun(args, cwd) {
  assert.ok(process.env.npm_execpath, "Run this test through npm test");
  const r = spawnSync(process.execPath, [process.env.npm_execpath, ...args], {
    cwd,
    encoding: "utf8",
  });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  return r;
}
test("packed artifact works as an external ESM and TypeScript consumer", () => {
  const dir = mkdtempSync(join(tmpdir(), "rill-consumer-"));
  const repo = process.cwd();
  const pack = npmRun(
    ["pack", "--ignore-scripts", "--json", "--pack-destination", dir],
    repo,
  );
  const info = JSON.parse(pack.stdout)[0];
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ type: "module", private: true }),
  );
  npmRun(
    [
      "install",
      "--offline",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      join(dir, info.filename),
    ],
    dir,
  );
  const entry = `import {StreamEngine} from '@askpext/rill-ui';
import {createRenderer} from '@askpext/rill-ui/dom';
import {createWasmEngine} from '@askpext/rill-ui/wasm';
import {createLibrary} from '@askpext/rill-ui/library';
import {generatePrompt} from '@askpext/rill-ui/prompt';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
assert.equal(typeof createRenderer,'function');
const bytes=readFileSync(new URL(import.meta.resolve('@askpext/rill-ui/engine.wasm')));
const library=createLibrary({Badge:{props:{type:'object',properties:{title:{type:'string'}},required:['title']}}});
assert.match(generatePrompt(library),/Badge/);
const wasm=await createWasmEngine(bytes,library);const ts=new StreamEngine(library);
const customLine=new TextEncoder().encode(JSON.stringify({op:'upsert',id:'badge',type:'Badge',parent:null,props:{title:'Registered'}})+'\\n');
assert.deepEqual(ts.push(customLine),wasm.push(customLine));
assert.equal(wasm.snapshot()[0].type,'Badge');
const line=new TextEncoder().encode(JSON.stringify({op:'upsert',id:'a',type:'text',parent:null,props:{text:'consumer'}})+'\\n');
assert.deepEqual(ts.push(line),wasm.push(line));assert.equal(wasm.snapshot()[1].props.text,'consumer');
assert.ok(readFileSync(new URL(import.meta.resolve('@askpext/rill-ui/style.css'))).length);ts.dispose();wasm.dispose();`;
  writeFileSync(join(dir, "check.mjs"), entry);
  const run = spawnSync(process.execPath, ["check.mjs"], {
    cwd: dir,
    encoding: "utf8",
  });
  assert.equal(run.status, 0, run.stderr);
  writeFileSync(
    join(dir, "types.ts"),
    `import {createLibrary} from '@askpext/rill-ui/library'; import {generatePrompt} from '@askpext/rill-ui/prompt'; import {StreamEngine,type Engine} from '@askpext/rill-ui'; import {createRenderer} from '@askpext/rill-ui/dom'; import {createWasmEngine} from '@askpext/rill-ui/wasm'; const library=createLibrary({Badge:{props:{type:'object',properties:{title:{type:'string',enum:['hello','world'] as const}},required:['title'] as const}}}); generatePrompt(library); const e:Engine=new StreamEngine(library); e.push(new Uint8Array()); createRenderer(document.body,{engine:e,onAction:event=>console.log(event.values)}); void createWasmEngine(new ArrayBuffer(0));`,
  );
  const typecheck = spawnSync(
    process.execPath,
    [
      resolve("node_modules/typescript/bin/tsc"),
      "--noEmit",
      "--strict",
      "--target",
      "es2022",
      "--module",
      "nodenext",
      "--moduleResolution",
      "nodenext",
      "types.ts",
    ],
    { cwd: dir, encoding: "utf8" },
  );
  assert.equal(typecheck.status, 0, typecheck.stdout + typecheck.stderr);
  assert.ok(info.files.some((f) => f.path === "dist/engine.wasm"));
});
