import { access, cp, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const rootDir = join(dirname(fileURLToPath(import.meta.url)), "..");

export function fail(message) {
  console.error(message);
  process.exit(1);
}

export function checkName(name) {
  if (!name || !/^[a-z][a-z0-9-]*$/.test(name)) {
    fail("Name must use lowercase letters, numbers and dashes, for example: task-worker");
  }
}

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function scaffold({ templateName, targetDir, name }) {
  if (await exists(targetDir)) {
    fail(`${targetDir} already exists`);
  }

  await cp(join(rootDir, "scripts", "templates", templateName), targetDir, { recursive: true });

  const entries = await readdir(targetDir, { recursive: true, withFileTypes: true });

  for (const entry of entries) {
    if (!entry.isFile()) continue;

    const filePath = join(entry.parentPath, entry.name);
    const content = await readFile(filePath, "utf8");
    await writeFile(filePath, content.replaceAll("__NAME__", name));
  }
}
