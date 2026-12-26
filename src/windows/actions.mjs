import { spawn } from "node:child_process";
import { statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const projectRootUrl = new URL("../../", import.meta.url);
const projectRoot = fileURLToPath(projectRootUrl);
const projectConfig = new URL("pad.config.json", projectRootUrl);
const systemRoot = process.env.SystemRoot || "C:\\Windows";
const system32 = join(systemRoot, "System32");

function launch(executable, args, failure, success) {
  return new Promise((resolveLaunch, reject) => {
    const child = spawn(executable, args, { detached: true, stdio: "ignore" });
    child.once("error", () => reject(new Error(failure)));
    child.once("spawn", () => {
      child.unref();
      resolveLaunch(success);
    });
  });
}

function openZed() {
  const configured = process.env.ZED_EXE;
  const candidates = configured ? [resolve(configured)] : [
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Programs", "Zed", "Zed.exe"),
    process.env.ProgramFiles && join(process.env.ProgramFiles, "Zed", "Zed.exe"),
    "zed.exe",
  ];
  const executable = candidates.find((file) => file && (
    file === "zed.exe" || statSync(file, { throwIfNoEntry: false })?.isFile()
  ));
  const missing = "Không tìm thấy Zed. Hãy cài Zed hoặc đặt biến ZED_EXE trên PC.";
  if (!executable) throw new Error(missing);
  return launch(executable, [], missing, "Đã gửi yêu cầu mở Zed.");
}

function openExplorer(path) {
  return launch(join(systemRoot, "explorer.exe"), path ? [path] : [],
    "Không mở được File Explorer.", path ? "Đã mở thư mục dự án." : "Đã gửi yêu cầu mở File Explorer.");
}

async function openProject() {
  let config;
  try {
    const contents = await readFile(projectConfig, "utf8");
    config = JSON.parse(contents.replace(/^\uFEFF/, ""));
  } catch (error) {
    if (error.code !== "ENOENT") throw new Error("Không đọc được pad.config.json trên PC.");
    config = {};
  }
  const configured = config?.projectFolder ?? ".";
  if (typeof configured !== "string" || !configured.trim()) {
    throw new Error("Hãy đặt đường dẫn thư mục dự án trong pad.config.json.");
  }
  const folder = resolve(projectRoot, configured.trim());
  if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error("Thư mục dự án không tồn tại. Hãy kiểm tra pad.config.json trên PC.");
  }
  return openExplorer(folder);
}

const nativeWorkerScript = [
  "$ErrorActionPreference = 'Stop'",
  "$ProgressPreference = 'SilentlyContinue'",
  "Add-Type -LiteralPath $env:TOUCH_PAD_NATIVE_SOURCE",
  "[Console]::WriteLine('ready')",
  'while ($null -ne ($action = [Console]::ReadLine())) {',
  '  try { [Console]::WriteLine([MacroPad]::Run($action)) }',
  "  catch { [Console]::Error.WriteLine($_.Exception.Message); [Console]::WriteLine('failed') }",
  '}',
].join("\n");

let worker;
let nativeQueue = Promise.resolve();

function startNativeWorker() {
  const powershell = join(system32, "WindowsPowerShell", "v1.0", "powershell.exe");
  const encoded = Buffer.from(nativeWorkerScript, "utf16le").toString("base64");
  const child = spawn(powershell, ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], {
    windowsHide: true,
    env: {
      ...process.env,
      TOUCH_PAD_NATIVE_SOURCE: fileURLToPath(new URL("./native.cs", import.meta.url)),
    },
  });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const instance = { child, lines, ready: false };
  child.on("error", (error) => console.error("Touch Macro Pad Windows:", error.message));
  child.stdin.on("error", () => child.kill());
  child.stderr.on("data", (data) => console.error("Touch Macro Pad Windows:", data.toString().trim()));
  child.once("close", () => {
    if (worker === instance) worker = undefined;
  });
  return instance;
}

function callWindows(action, failure) {
  const result = nativeQueue.then(() => runWindows(action, failure));
  nativeQueue = result.catch(() => {});
  return result;
}

async function runWindows(action, failure) {
  const instance = worker ??= startNativeWorker();
  const timeout = setTimeout(() => instance.child.kill(), 6500);
  try {
    if (!instance.ready) {
      const startup = await instance.lines.next();
      if (startup.value !== "ready") throw new Error("Không khởi động được trình điều khiển Windows.");
      instance.ready = true;
    }
    instance.child.stdin.write(action + "\n");
    const result = await instance.lines.next();
    if (result.done) throw new Error("Trình điều khiển Windows đã dừng.");
    if (result.value !== "failed") return result.value;
  } catch (error) {
    console.error("Touch Macro Pad Windows:", error.message);
    instance.child.kill();
    if (worker === instance) worker = undefined;
  } finally {
    clearTimeout(timeout);
  }
  throw new Error(failure);
}

function nativeAction(action, success, failure = "Windows không nhận thao tác. Hãy kiểm tra phiên đăng nhập trên PC.") {
  return async () => {
    await callWindows(action, failure);
    return success;
  };
}

function parseMute(value) {
  return value === "1" ? true : value === "0" ? false : null;
}

function parseOutput(value) {
  const parts = /^(\d{1,3}),([01])$/.exec(value);
  return parts && Number(parts[1]) <= 100
    ? { level: Number(parts[1]), muted: parseMute(parts[2]) }
    : null;
}

export async function readWindowsAudio() {
  const result = await callWindows("audio_state", "Không đọc được thiết bị âm thanh mặc định.");
  const [mic, output] = result.split(";");
  return { micMuted: parseMute(mic), output: parseOutput(output) };
}

function outputAction(action, message) {
  return async () => {
    const failure = "Không điều khiển được loa. Hãy kiểm tra thiết bị đầu ra mặc định.";
    const output = parseOutput(await callWindows(action, failure));
    if (!output) throw new Error(failure);
    return { text: message(output), audio: { output } };
  };
}

export const windowsActions = Object.freeze({
  open_zed: openZed,
  open_remote_desktop: () => launch(join(system32, "mstsc.exe"), [],
    "Không tìm thấy Remote Desktop Connection (mstsc.exe).", "Đã gửi yêu cầu mở Remote Desktop."),
  open_project: openProject,
  capture_region: nativeAction("capture_region", "Đã gửi phím chụp. Kéo chuột trên PC để chọn vùng.",
    "Không gửi được phím chụp. Hãy thử Win + Shift + S trực tiếp trên PC."),
  mute_mic: async () => {
    const failure = "Không điều khiển được mic. Hãy kiểm tra thiết bị đầu vào mặc định.";
    const micMuted = parseMute(await callWindows("mute_mic", failure));
    if (micMuted === null) throw new Error(failure);
    return { text: micMuted ? "Đã tắt tiếng mic mặc định." : "Đã bật tiếng mic mặc định.", audio: { micMuted } };
  },
  volume_down: outputAction("volume_down", (output) => "Âm lượng " + output.level + "%."),
  volume_up: outputAction("volume_up", (output) => "Âm lượng " + output.level + "%."),
  mute_speakers: outputAction("mute_speakers", (output) =>
    output.muted ? "Đã tắt tiếng loa." : "Đã bật tiếng loa."),
  play_pause: nativeAction("play_pause", "Đã gửi phím phát/tạm dừng."),
  show_desktop: nativeAction("show_desktop", "Đã gửi Win + D."),
  open_explorer: () => openExplorer(),
  lock_pc: nativeAction("lock_pc", "Đã gửi yêu cầu khóa máy.",
    "Windows không nhận yêu cầu khóa. Hãy kiểm tra phiên đăng nhập trên PC."),
});
