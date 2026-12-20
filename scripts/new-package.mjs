import { join } from "node:path";
import { checkName, rootDir, scaffold } from "./lib.mjs";

const name = process.argv.slice(2).filter((arg) => arg !== "--")[0];

checkName(name);

await scaffold({
  templateName: "package",
  targetDir: join(rootDir, "packages", name),
  name,
});

console.log(`Created packages/${name}.`);
console.log("Next: run `pnpm install`, then add it to an app with:");
console.log(`pnpm --filter @app/<app-name> add @repo/${name}@workspace:*`);
