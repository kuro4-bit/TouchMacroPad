import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { configureButtons } from "./buttons.mjs";
import { readPadConfig, watchPadConfig } from "./config.mjs";
import { createEditor } from "./editor.mjs";
import { phoneAddresses, renderPairingQr } from "./pairing-qr.mjs";
import { readWindowsAudio } from "./windows/actions.mjs";

const cookieName = "touch_pad_session";
const assets = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/pad.css": ["pad.css", "text/css; charset=utf-8"],
  "/pad.js": ["pad.js", "text/javascript; charset=utf-8"],
};

function sameSecret(value, secret) {
  if (typeof value !== "string") return false;
  const supplied = Buffer.from(value);
  const expected = Buffer.from(secret);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function isPaired(request, token) {
  const cookie = request.headers.cookie?.split(/;\s*/).find((part) =>
    part.startsWith(cookieName + "="));
  return sameSecret(cookie?.slice(cookieName.length + 1), token);
}

function validHost(request) {
  const { localAddress, localPort } = request.socket;
  const suffix = localPort === 80 ? "" : ":" + localPort;
  return request.headers.host === localAddress + suffix
    || (localAddress === "127.0.0.1" && request.headers.host === "localhost" + suffix);
}

function sameOrigin(request) {
  return request.headers.origin === "http://" + request.headers.host;
}

function json(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

export async function createPad({ actions, bindings, buttons, code, token, readAudio, watchLayout, editor }) {
  const pages = new Map(await Promise.all(Object.entries(assets).map(async ([url, [file, type]]) => [
    url,
    { type, data: await readFile(new URL("../public/" + file, import.meta.url)) },
  ])));
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const paired = new Set();
  let layout = { actions, bindings, buttons };
  let configError = null;
  let invalidAttempts = 0;
  let retryAfter = 0;
  let actionRunning = false;
  let audioRead;

  async function sendAudioState(ws) {
    if (!readAudio) return;
    audioRead ??= readAudio()
      .catch(() => ({ micMuted: null, output: null }))
      .finally(() => { audioRead = undefined; });
    const audio = await audioRead;
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "audio_state", audio }));
    }
  }

  const server = createServer({ requestTimeout: 10000, headersTimeout: 5000 }, async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("X-Frame-Options", "DENY");
    response.setHeader("Content-Security-Policy", "default-src 'self'; "
      + "connect-src 'self' ws:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");

    if (!validHost(request)) {
      json(response, 403, { error: "Hãy mở đúng địa chỉ IP hiển thị trên PC." });
      return;
    }
    if (editor && (request.url === "/edit" || request.url.startsWith("/edit/"))) {
      if (request.socket.localAddress !== "127.0.0.1" || request.socket.remoteAddress !== "127.0.0.1"
          || (request.method !== "GET" && !sameOrigin(request))) {
        json(response, 403, { error: "Hãy mở trang Chỉnh nút trên PC." });
        return;
      }
      await editor(request, response, json);
      return;
    }

    const page = request.method === "GET" && pages.get(request.url);
    if (page) {
      response.writeHead(200, { "Content-Type": page.type });
      response.end(page.data);
      return;
    }
    if (request.method !== "POST" || request.url !== "/pair") {
      json(response, 404, { error: "Không tìm thấy trang." });
      return;
    }
    if (!sameOrigin(request)) {
      json(response, 403, { error: "Hãy ghép nối từ trang Touch Macro Pad." });
      return;
    }
    const length = Number(request.headers["content-length"]);
    if (!request.headers["content-type"]?.startsWith("application/json") ||
        !Number.isInteger(length) || length < 1 || length > 128) {
      request.resume();
      json(response, 400, { error: "Mã ghép nối gồm 6 chữ số." });
      return;
    }

    try {
      request.setTimeout(5000, () => request.destroy());
      let body = "";
      request.setEncoding("utf8");
      for await (const chunk of request) body += chunk;
      const submitted = JSON.parse(body)?.code;
      if (!/^\d{6}$/.test(typeof submitted === "string" ? submitted : "")) {
        json(response, 400, { error: "Mã ghép nối gồm 6 chữ số." });
        return;
      }

      const now = Date.now();
      if (now >= retryAfter) {
        invalidAttempts = 0;
        retryAfter = now + 60000;
      }
      if (invalidAttempts >= 8) {
        json(response, 429, { error: "Đã thử nhiều lần. Hãy đợi một phút rồi nhập lại." });
        return;
      }
      if (!sameSecret(submitted, code)) {
        invalidAttempts += 1;
        json(response, 403, { error: "Mã chưa đúng. Hãy kiểm tra số trên PC." });
        return;
      }
      invalidAttempts = 0;
      response.setHeader("Set-Cookie", cookieName + "=" + token
        + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000");
      json(response, 200, { paired: true });
    } catch {
      if (!response.destroyed) json(response, 400, { error: "Không đọc được mã ghép nối." });
    }
  });

  server.on("upgrade", (request, socket, head) => {
    if (request.url !== "/ws" || !validHost(request) || !sameOrigin(request)) {
      socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      return;
    }
    sockets.handleUpgrade(request, socket, head, (ws) => {
      ws.on("error", () => ws.terminate());
      ws.on("pong", () => { ws.alive = true; });
      if (!isPaired(request, token)) {
        ws.close(4401, "Pairing required");
        return;
      }
      const active = layout;
      paired.add(ws);
      ws.once("close", () => paired.delete(ws));
      ws.send(JSON.stringify({ type: "ready", bindings: active.bindings, buttons: active.buttons, configError }));
      let readingAudio = false;
      const refreshAudio = async () => {
        if (readingAudio) return;
        readingAudio = true;
        try {
          await sendAudioState(ws);
        } finally {
          readingAudio = false;
        }
      };
      void refreshAudio();
      ws.on("message", async (message, binary) => {
        if (ws.readyState !== WebSocket.OPEN) return;
        let data;
        try {
          data = binary ? null : JSON.parse(message.toString());
        } catch {
          ws.close(1008, "Invalid request");
          return;
        }
        if (data?.type === "ping") {
          ws.send(JSON.stringify({ type: "pong" }));
          void refreshAudio();
          return;
        }
        if (data?.type !== "action" || !Number.isSafeInteger(data.id)) {
          ws.close(1008, "Invalid request");
          return;
        }

        const reply = (ok, text, audio) => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "result", id: data.id, ok, text, audio }));
          }
        };
        if (typeof data.action !== "string" || !Object.hasOwn(active.actions, data.action)) {
          reply(false, "Thao tác không có trong Touch Macro Pad.");
          return;
        }
        if (active.bindings?.[data.action] === "lock_pc" && data.confirmed !== true) {
          reply(false, "Hãy tải lại trang nếu cần, rồi nhấn giữ nút để khóa máy.");
          return;
        }
        if (actionRunning) {
          reply(false, "PC đang xử lý thao tác trước. Hãy thử lại.");
          return;
        }
        actionRunning = true;
        try {
          const result = await active.actions[data.action]();
          if (typeof result === "string") reply(true, result);
          else reply(true, result.text, result.audio);
        } catch (error) {
          reply(false, error.message || "Windows không xử lý được thao tác.");
        } finally {
          actionRunning = false;
        }
      });
    });
  });
  const heartbeat = setInterval(() => {
    for (const client of sockets.clients) {
      if (client.readyState !== WebSocket.OPEN) continue;
      if (client.alive === false) {
        client.terminate();
        continue;
      }
      client.alive = false;
      client.ping();
    }
  }, 15000).unref();
  const stopWatching = watchLayout?.((updated) => {
    layout = updated;
    for (const client of paired) client.close(1012, "Layout updated");
  }, (error) => {
    if (error === configError) return;
    configError = error;
    if (error) console.error(error);
    for (const client of paired) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(JSON.stringify({ type: "config_status", error }));
      }
    }
  });
  server.on("close", () => {
    clearInterval(heartbeat);
    stopWatching?.();
  });
  return server;
}

async function loadToken() {
  const file = new URL("../.pad-session", import.meta.url);
  const candidate = randomBytes(32).toString("hex");
  try {
    await writeFile(file, candidate, { flag: "wx", mode: 0o600 });
    return candidate;
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  const saved = (await readFile(file, "utf8")).trim();
  if (!/^[a-f0-9]{64}$/.test(saved)) throw new Error("Tệp .pad-session không hợp lệ.");
  return saved;
}

export async function start() {
  if (process.platform !== "win32") throw new Error("Hãy chạy Touch Macro Pad trên Windows.");
  const port = Number(process.env.PORT ?? 8765);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT phải nằm trong khoảng từ 1 đến 65535.");
  }
  const code = String(randomInt(100000, 1000000));
  const config = await readPadConfig();
  const server = await createPad({
    ...configureButtons(config),
    code,
    token: await loadToken(),
    readAudio: readWindowsAudio,
    editor: await createEditor(),
    watchLayout: (apply, reportError) =>
      watchPadConfig(config, (updated) => apply(configureButtons(updated)), reportError),
  });
  server.once("error", (error) => {
    console.error(error.code === "EADDRINUSE"
      ? "Cổng " + port + " đang được dùng. Hãy đóng bản đang chạy hoặc đổi PORT."
      : error.message);
    process.exitCode = 1;
  });
  server.listen(port, "0.0.0.0", () => {
    const suffix = port === 80 ? "" : ":" + port;
    const [preferred, ...alternatives] = phoneAddresses(port);
    console.log("\nTouch Macro Pad");
    console.log("Thử trên PC: http://127.0.0.1" + suffix);
    console.log("Chỉnh nút trên PC: http://127.0.0.1" + suffix + "/edit");
    for (const { name, url } of alternatives) {
      console.log("Địa chỉ khác (" + name + "): " + url);
    }
    if (preferred) {
      console.log("Địa chỉ Android (" + preferred.name + "): " + preferred.url);
      if (process.stdout.isTTY) {
        console.log("\nQuét mã QR bằng camera Android hoặc Google Lens.");
        console.log(renderPairingQr(preferred.url));
      }
    } else {
      console.log("PC chưa có địa chỉ Wi-Fi hoặc mạng dây để Android kết nối.");
    }
    console.log("Mã ghép nối: " + code);
    console.log("Nhấn Ctrl+C để dừng.\n");
  });
}
