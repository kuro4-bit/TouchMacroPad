import { customWindowsActions, windowsActions } from "./windows/actions.mjs";

export const defaultButtons = [
  ["open_zed", "Mở Zed"], ["open_project", "Thư mục dự án"],
  ["capture_region", "Chụp vùng chọn"], ["mute_mic", "Tắt/bật mic"],
  ["volume_down", "Giảm âm lượng"], ["volume_up", "Tăng âm lượng"],
  ["mute_speakers", "Tắt/bật loa"], ["play_pause", "Phát/tạm dừng"],
  ["open_remote_desktop", "Remote Desktop"], ["show_desktop", "Hiện desktop"],
  ["open_explorer", "File Explorer"], ["lock_pc", "Khóa máy"],
];

const modifiers = new Map([
  ["CTRL", 0x11], ["CONTROL", 0x11], ["SHIFT", 0x10], ["ALT", 0x12],
  ["WIN", 0x5B], ["WINDOWS", 0x5B],
]);

const namedKeys = new Map([
  ["BACKSPACE", 0x08], ["TAB", 0x09], ["ENTER", 0x0D],
  ["ESC", 0x1B], ["ESCAPE", 0x1B], ["SPACE", 0x20],
  ["PAGEUP", 0x21], ["PAGEDOWN", 0x22], ["END", 0x23], ["HOME", 0x24],
  ["LEFT", 0x25], ["UP", 0x26], ["RIGHT", 0x27], ["DOWN", 0x28],
  ["PRINTSCREEN", 0x2C], ["INSERT", 0x2D], ["DELETE", 0x2E],
]);

function fieldError(field, message, reason = "invalid") {
  return Object.assign(new Error(message), { field, reason });
}

function requiredText(value, field) {
  if (typeof value !== "string" || !value.trim()) {
    throw fieldError(field, field + " phải là văn bản có nội dung.", "required");
  }
  if (value.includes("\0")) throw fieldError(field, field + " có ký tự không hợp lệ.");
  return value.trim();
}

function parseHotkey(value) {
  const names = requiredText(value, "keys").split("+").map((name) => name.trim().toUpperCase());
  const key = names.pop();
  const prefix = names.map((name) => modifiers.get(name));
  if (prefix.includes(undefined) || new Set(prefix).size !== prefix.length) {
    throw fieldError("keys", "Dùng Ctrl, Alt, Shift hoặc Win trước phím chính, ví dụ Ctrl+Shift+M.");
  }
  const functionKey = /^F([1-9]|1\d|2[0-4])$/.exec(key);
  const code = /^[A-Z0-9]$/.test(key)
    ? key.charCodeAt(0)
    : functionKey ? 0x6F + Number(functionKey[1]) : namedKeys.get(key);
  if (code === undefined) {
    throw fieldError("keys", "Phím chính có thể là chữ, số, F1–F24 hoặc tên phím như Enter hay Left.");
  }
  return [...prefix, code];
}

function parseWebUrl(value) {
  const address = requiredText(value, "url");
  let url;
  try {
    url = new URL(address);
  } catch {
    throw fieldError("url", "Nhập địa chỉ trang web đầy đủ, ví dụ https://example.com.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw fieldError("url", "Địa chỉ trang web phải bắt đầu bằng http:// hoặc https://.");
  }
  return url.href;
}

function customAction(spec, handlers) {
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
    throw fieldError("type", "Chọn loại thao tác cho nút.");
  }
  switch (spec.type) {
    case "open_app": {
      const path = requiredText(spec.path, "path");
      if (!/\.exe$/i.test(path)) throw fieldError("path", "Nhập đường dẫn tới ứng dụng .exe.");
      const args = Object.hasOwn(spec, "args") ? spec.args : [];
      if (!Array.isArray(args) || args.some((arg) => typeof arg !== "string" || arg.includes("\0"))) {
        throw fieldError("args", "Đối số phải là văn bản, mỗi dòng một đối số.");
      }
      return () => handlers.openApp(path, args);
    }
    case "open_folder": {
      const path = requiredText(spec.path, "path");
      return () => handlers.openFolder(path);
    }
    case "open_start_app": {
      const appId = requiredText(spec.appId, "appId");
      if (!/^[a-z0-9._!{}-]{1,128}$/i.test(appId)) {
        throw fieldError("appId", "Chọn lại một ứng dụng trong danh sách.");
      }
      return () => handlers.openStartApp(appId);
    }
    case "open_rdp": {
      const path = requiredText(spec.path, "path");
      if (!/\.rdp$/i.test(path)) throw fieldError("path", "Nhập đường dẫn tới file Remote Desktop .rdp.");
      return () => handlers.openRdp(path);
    }
    case "open_url": {
      const url = parseWebUrl(spec.url);
      return () => handlers.openUrl(url);
    }
    case "hotkey": {
      const codes = parseHotkey(spec.keys);
      return () => handlers.hotkey(codes);
    }
    default:
      throw fieldError("type", "Loại thao tác chưa được hỗ trợ.");
  }
}

function configSection(config, name) {
  const section = Object.hasOwn(config, name) ? config[name] : {};
  if (!section || typeof section !== "object" || Array.isArray(section)) {
    throw new Error("pad.config.json: " + name + " phải là một đối tượng JSON.");
  }
  return Object.entries(section);
}

function resolveButton(spec, slot, builtins, catalog, handlers) {
  if (typeof spec === "string") {
    requiredText(spec, "action");
    const action = catalog.get(spec);
    if (action) return { action, binding: null };
    if (Object.hasOwn(builtins, spec)) return { action: builtins[spec], binding: spec };
    throw fieldError("action", "Không tìm thấy thao tác “" + spec + "”.");
  }
  if (spec?.type === "builtin") {
    const target = Object.hasOwn(spec, "action") ? spec.action : slot;
    requiredText(target, "action");
    if (!Object.hasOwn(builtins, target)) {
      throw fieldError("action", "Chọn một thao tác mặc định có trong danh sách.");
    }
    return { action: builtins[target], binding: target };
  }
  return { action: customAction(spec, handlers), binding: null };
}

function legacyButtonEntries(config, builtins) {
  const overrides = new Map(configSection(config, "buttons"));
  for (const slot of overrides.keys()) {
    if (!Object.hasOwn(builtins, slot)) {
      throw new Error("pad.config.json, buttons." + slot + ": Mã nút không tồn tại.");
    }
  }
  const entries = defaultButtons.map(([id, label]) => {
    const spec = overrides.has(id) ? overrides.get(id) : { type: "builtin" };
    const entry = typeof spec === "string" ? { label, action: spec } : { ...spec, label };
    if (entry.type === "builtin" && !Object.hasOwn(entry, "action")) entry.action = id;
    return [id, entry, "buttons." + id, id];
  });
  const extras = Object.hasOwn(config, "extraButtons") ? config.extraButtons : [];
  if (!Array.isArray(extras)) throw new Error("pad.config.json: extraButtons phải là một danh sách.");
  extras.forEach((entry, index) => entries.push(["extra_" + (index + 1), entry, "extraButtons[" + index + "]"]));
  return entries;
}

export function editableButtons(config) {
  return Array.isArray(config.buttons) ? config.buttons : legacyButtonEntries(config, windowsActions).map(([, entry]) => entry);
}

export function configureButtons(config, builtins = windowsActions, handlers = customWindowsActions) {
  const catalog = new Map();
  for (const [name, spec] of configSection(config, "actions")) {
    try {
      catalog.set(name, customAction(spec, handlers));
    } catch (error) {
      throw new Error("pad.config.json, actions." + name + ": " + error.message);
    }
  }
  const actions = {};
  const bindings = {};
  const buttons = [];

  function addButton(id, entry, location, appearance, index) {
    try {
      const label = requiredText(entry?.label, "label");
      const icon = Object.hasOwn(entry, "icon") ? requiredText(entry.icon, "icon") : undefined;
      const spec = Object.hasOwn(entry, "type") ? entry : entry.action;
      const { action, binding } = resolveButton(spec, id, builtins, catalog, handlers);
      actions[id] = action;
      bindings[id] = binding;
      buttons.push({ id, label, icon, appearance: appearance ?? binding });
    } catch (error) {
      const invalid = new Error("pad.config.json, " + location + ": " + error.message);
      if (Number.isInteger(index) && error.field) {
        invalid.issue = { index, field: error.field, reason: error.reason, message: error.message };
      }
      throw invalid;
    }
  }

  if (Array.isArray(config.buttons)) {
    config.buttons.forEach((entry, index) =>
      addButton("button_" + (index + 1), entry, "buttons[" + index + "]", undefined, index));
  } else {
    for (const args of legacyButtonEntries(config, builtins)) addButton(...args);
  }
  return { actions, bindings, buttons };
}
