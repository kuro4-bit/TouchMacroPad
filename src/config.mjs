import { createHash, randomUUID } from "node:crypto";
import { unwatchFile, watchFile } from "node:fs";
import { readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const configFile = new URL("../pad.config.json", import.meta.url);
export const projectRoot = fileURLToPath(new URL("../", import.meta.url));

const revisionOf = (contents) => createHash("sha256").update(contents).digest("hex");

export async function readConfigSnapshot({ required = false, file = configFile } = {}) {
  let contents;
  try {
    contents = await readFile(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT" && !required) return { config: {}, revision: null };
    throw new Error("Không đọc được pad.config.json trên PC.");
  }

  let config;
  try {
    config = JSON.parse(contents.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("pad.config.json có lỗi cú pháp JSON.");
  }
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    throw new Error("pad.config.json phải chứa một đối tượng JSON.");
  }
  return { config, revision: revisionOf(contents) };
}

export async function readPadConfig(options) {
  return (await readConfigSnapshot(options)).config;
}

export async function writePadConfig(config, expectedRevision, file = configFile) {
  const destination = typeof file === "string" ? file : fileURLToPath(file);
  const temporary = join(dirname(destination), ".pad-config-" + randomUUID() + ".tmp");
  const contents = JSON.stringify(config, null, 2) + "\n";
  try {
    await writeFile(temporary, contents, { flag: "wx" });
    const current = await readConfigSnapshot({ file });
    if (current.revision !== expectedRevision) return null;
    await rename(temporary, destination);
    return { config, revision: revisionOf(contents) };
  } finally {
    await unlink(temporary).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
}

const layoutKey = (config) => JSON.stringify([config.buttons, config.actions, config.extraButtons]);

export function watchPadConfig(initial, apply, reportError) {
  let saved = layoutKey(initial);
  let generation = 0;

  function changed(stat) {
    const reading = ++generation;
    if (!stat.nlink) {
      reportError("Không tìm thấy pad.config.json trên PC.");
      return;
    }
    readPadConfig({ required: true }).then((config) => {
      if (reading !== generation) return;
      const next = layoutKey(config);
      if (next !== saved) {
        apply(config);
        saved = next;
      }
      reportError(null);
    }).catch((error) => {
      if (reading === generation) reportError(error.message);
    });
  }

  watchFile(configFile, { interval: 600, persistent: false }, changed);
  return () => {
    generation += 1;
    unwatchFile(configFile, changed);
  };
}
