import { copyFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { checkName, fail, rootDir, scaffold } from "./lib.mjs";

const args = process.argv.slice(2).filter((arg) => arg !== "--");

const { values, positionals } = parseArgs({
  args,
  options: { type: { type: "string", default: "api" } },
  allowPositionals: true,
});

const name = positionals[0];
const type = values.type;

checkName(name);

if (type !== "api" && type !== "worker") {
  fail('--type must be "api" or "worker"');
}

const targetDir = join(rootDir, "apps", name);

await scaffold({ templateName: type, targetDir, name });
await copyFile(join(targetDir, ".env.example"), join(targetDir, ".env"));

console.log(`Created apps/${name} (${type}) with a .env file.`);
console.log("Next: run `pnpm install`, then `pnpm --filter @app/" + name + " dev`");
