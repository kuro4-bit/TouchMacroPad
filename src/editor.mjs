import { readFile } from "node:fs/promises";
import { configureButtons, defaultButtons, editableButtons } from "./buttons.mjs";
import { readConfigSnapshot, writePadConfig } from "./config.mjs";
import { readInstalledApps } from "./windows/installed-apps.mjs";

const assets = {
  "/edit": ["index.html", "text/html; charset=utf-8"],
  "/edit/style.css": ["style.css", "text/css; charset=utf-8"],
  "/edit/app.js": ["app.js", "text/javascript; charset=utf-8"],
};

const builtins = defaultButtons.map(([id, label]) => ({ id, label }));
const maxSaveBytes = 256 * 1024;

function editorData({ config, revision }) {
  return { buttons: editableButtons(config), actions: Object.keys(config.actions ?? {}), builtins, revision };
}

export async function createEditor({ file, listApps = readInstalledApps } = {}) {
  const pages = new Map(await Promise.all(Object.entries(assets).map(async ([path, [name, type]]) => [
    path, { contents: await readFile(new URL("../public/editor/" + name, import.meta.url)), type },
  ])));
  let pendingSave = Promise.resolve();

  async function save(body, response, json) {
    const snapshot = await readConfigSnapshot({ file });
    if (snapshot.revision !== body.revision) {
      json(response, 409, { error: "Cấu hình vừa thay đổi. Bấm Tải lại để lấy bản mới trước khi lưu." });
      return;
    }
    const { extraButtons, ...config } = snapshot.config;
    const next = { ...config, buttons: body.buttons };
    try {
      configureButtons(next);
    } catch (error) {
      json(response, 400, { error: error.message, issue: error.issue });
      return;
    }
    const saved = await writePadConfig(next, snapshot.revision, file);
    if (!saved) {
      json(response, 409, { error: "Cấu hình vừa thay đổi. Bấm Tải lại để lấy bản mới trước khi lưu." });
      return;
    }
    json(response, 200, editorData(saved));
  }

  return async function editor(request, response, json) {
    const page = request.method === "GET" && pages.get(request.url === "/edit/" ? "/edit" : request.url);
    if (page) {
      response.writeHead(200, { "Content-Type": page.type, "Cache-Control": "no-cache" });
      response.end(page.contents);
      return;
    }
    if (request.method === "GET" && request.url === "/edit/apps") {
      try {
        json(response, 200, { apps: await listApps() });
      } catch {
        json(response, 500, { error: "Không đọc được danh sách ứng dụng Windows. Bạn vẫn có thể nhập đường dẫn .exe." });
      }
      return;
    }
    if (request.method === "GET" && request.url === "/edit/config") {
      try {
        json(response, 200, editorData(await readConfigSnapshot({ file })));
      } catch (error) {
        json(response, 500, { error: error.message });
      }
      return;
    }
    if (request.method !== "POST" || request.url !== "/edit/config") {
      json(response, 404, { error: "Không tìm thấy trang." });
      return;
    }

    const length = Number(request.headers["content-length"]);
    if (request.headers["content-type"]?.split(";")[0] !== "application/json"
        || !Number.isInteger(length) || length < 1 || length > maxSaveBytes) {
      request.resume();
      json(response, length > maxSaveBytes ? 413 : 400, { error: "Không đọc được dữ liệu chỉnh nút." });
      return;
    }

    let body;
    try {
      request.setTimeout(5000, () => request.destroy());
      request.setEncoding("utf8");
      let contents = "";
      for await (const chunk of request) contents += chunk;
      body = JSON.parse(contents);
      if (!Array.isArray(body?.buttons) || (body.revision !== null
          && (typeof body.revision !== "string" || !/^[a-f0-9]{64}$/.test(body.revision)))) {
        throw new Error("Invalid editor payload");
      }
    } catch {
      if (!response.destroyed) json(response, 400, { error: "Không đọc được dữ liệu chỉnh nút." });
      return;
    }

    const done = pendingSave.then(() => save(body, response, json));
    pendingSave = done.catch(() => {});
    try {
      await done;
    } catch (error) {
      console.error("Touch Macro Pad editor:", error.message);
      if (!response.destroyed) json(response, 500, { error: "Không lưu được pad.config.json trên PC." });
    }
  };
}
