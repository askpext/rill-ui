import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, cpSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
test("portable skill helper validates real fixtures outside the repository", () => {
  const dir = mkdtempSync(join(tmpdir(), "rill skill "));
  cpSync("skills/rill-ui", join(dir, "skill"), { recursive: true });
  assert.equal(
    readFileSync("docs/protocol.md", "utf8"),
    readFileSync(join(dir, "skill/references/protocol.md"), "utf8"),
  );
  const cases = [
    ["examples/welcome.ndjson", 0, []],
    ["fixtures/broken/orphan.ndjson", 1, ["PARENT"]],
    ["fixtures/broken/injection.ndjson", 1, ["PROPS"]],
    ["fixtures/broken/truncated.ndjson", 1, ["JSON"]],
    ["fixtures/broken/cycle.ndjson", 1, ["CYCLE"]],
  ];
  for (const [file, exit, codes] of cases) {
    const r = spawnSync(
      process.execPath,
      [join(dir, "skill/scripts/validate.mjs"), resolve(file)],
      { cwd: dir, encoding: "utf8" },
    );
    assert.equal(r.status, exit, r.stderr);
    assert.deepEqual(
      JSON.parse(r.stdout).errors.map((e) => e.code),
      codes,
    );
  }
  const r = spawnSync(
    process.execPath,
    [join(dir, "skill/scripts/validate.mjs"), "-"],
    {
      cwd: dir,
      input: readFileSync("examples/welcome.ndjson"),
      encoding: "utf8",
    },
  );
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).nodes, 5);
  const missing = spawnSync(
    process.execPath,
    [join(dir, "skill/scripts/validate.mjs"), join(dir, "missing")],
    { encoding: "utf8" },
  );
  assert.equal(missing.status, 2);
  const custom = spawnSync(
    process.execPath,
    [
      join(dir, "skill/scripts/validate.mjs"),
      resolve("examples/custom.ndjson"),
      "--library",
      resolve("examples/custom.manifest.json"),
    ],
    { cwd: dir, encoding: "utf8" },
  );
  assert.equal(custom.status, 0, custom.stderr);
  assert.equal(JSON.parse(custom.stdout).nodes, 4);
  const prompt = spawnSync(
    process.execPath,
    [
      join(dir, "skill/scripts/prompt.mjs"),
      resolve("examples/custom.manifest.json"),
    ],
    { cwd: dir, encoding: "utf8" },
  );
  assert.equal(prompt.status, 0, prompt.stderr);
  assert.match(prompt.stdout, /Metric/);
  assert.match(prompt.stdout, /required/);
});
