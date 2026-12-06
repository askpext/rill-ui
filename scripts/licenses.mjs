import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
const result = spawnSync(
  "cargo",
  [
    "metadata",
    "--manifest-path",
    "engine/Cargo.toml",
    "--format-version",
    "1",
    "--locked",
    "--offline",
  ],
  { encoding: "utf8" },
);
if (result.status !== 0) throw new Error(result.stderr);
const packages = JSON.parse(result.stdout)
  .packages.filter((p) => p.name !== "rill-engine")
  .sort((a, b) => a.name.localeCompare(b.name));
let text =
  "# Third-party notices\n\nThe optional Rust/Wasm build uses the dependencies below, including build-time dependencies. MIT license texts are retained; unicode-ident also carries the Unicode license. JavaScript runtime modules have no npm dependencies. Development tools have their own licenses in their installed packages.\n";
for (const p of packages) {
  const dir = dirname(p.manifest_path);
  text += `\n## ${p.name} ${p.version}\n\nDeclared license: ${p.license}\n\n`;
  for (const name of readdirSync(dir).filter(
    (n) => n === "LICENSE-MIT" || n === "LICENSE-UNICODE",
  ))
    text += `### ${name}\n\n\`\`\`text\n${readFileSync(join(dir, name), "utf8").trim()}\n\`\`\`\n\n`;
}
writeFileSync("THIRD_PARTY_NOTICES.md", text.trimEnd() + "\n");
