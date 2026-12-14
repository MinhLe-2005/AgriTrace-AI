import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export function parseEnvText(text) {
  const values = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const normalized = line.startsWith("export ") ? line.slice(7).trim() : line;
    const separator = normalized.indexOf("=");
    if (separator < 1) continue;
    const key = normalized.slice(0, separator).trim();
    let value = normalized.slice(separator + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

export function loadProjectEnvironment(rootDirectory = process.cwd(), processEnvironment = process.env) {
  const backendEnvPath = resolve(rootDirectory, "backend", ".env");
  const fileEnvironment = existsSync(backendEnvPath)
    ? parseEnvText(readFileSync(backendEnvPath, "utf8"))
    : {};
  return { ...fileEnvironment, ...processEnvironment };
}
