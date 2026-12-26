"use strict";

const connection = document.getElementById("connection");
const keys = document.getElementById("keys");
const buttons = [];
const keyTemplate = document.getElementById("button-template").content.firstElementChild;
const notes = new Map();
const keyFeedback = new Map();
const configError = document.getElementById("config-error");
const feedback = document.getElementById("feedback");
const pairing = document.getElementById("pairing");
const pairForm = document.getElementById("pair-form");
const pairCode = document.getElementById("pair-code");
const pairButton = document.getElementById("pair-button");
const pairError = document.getElementById("pair-error");
const fullscreen = document.getElementById("fullscreen");
const appearances = new Map([
  ["open_zed", ["key-zed", "zed-icon", "Z"]],
  ["open_project", ["key-zed", "folder-icon"]],
  ["capture_region", ["key-capture", "corner-icon"]],
  ["mute_mic", ["key-audio", "mic-icon"]],
  ["volume_down", ["key-audio", "symbol-icon", "−"]],
  ["volume_up", ["key-audio", "symbol-icon", "+"]],
  ["mute_speakers", ["key-audio", "speaker-icon"]],
  ["play_pause", ["key-audio", "play-icon"]],
  ["open_remote_desktop", ["key-zed", "desktop-icon remote-icon"]],
  ["show_desktop", ["key-zed", "desktop-icon"]],
  ["open_explorer", ["key-zed", "folder-icon explorer-icon"]],
  ["lock_pc", ["key-lock", "lock-icon"]],
]);

let socket;
let heartbeat;
let retryTimer;
let retryDelay = 1000;
let lastReply = 0;
let ready = false;
let needsPairing = false;
let pending;
let nextId = 0;
let audio = { micMuted: null, output: null };
let lockHold;
let bindings;

function actionFor(button) {
  const slot = button.dataset.action;
  return bindings && Object.prototype.hasOwnProperty.call(bindings, slot) ? bindings[slot] : slot;
}

function renderNote(button) {
  const current = keyFeedback.get(button);
  const note = notes.get(button);
  let text = "";
  switch (actionFor(button)) {
    case "mute_mic":
      text = audio.micMuted === null ? "Chưa rõ" : audio.micMuted ? "Mic đã tắt" : "Mic đang bật";
      break;
    case "volume_down":
    case "volume_up":
      text = audio.output ? audio.output.level + "%" : "Chưa rõ";
      break;
    case "mute_speakers":
      text = audio.output ? (audio.output.muted ? "Loa tắt tiếng" : "Loa đang bật") : "Chưa rõ";
      break;
    case "lock_pc":
      text = lockHold && lockHold.button === button ? "Đang giữ…" : "Giữ để khóa";
      break;
  }
  text = (current && current.text) || text;
  if (note.textContent !== text) note.textContent = text;
}

function showKeyFeedback(button, state, text, duration) {
  const previous = keyFeedback.get(button);
  if (previous) clearTimeout(previous.timer);
  const current = { text: text };
  keyFeedback.set(button, current);
  button.dataset.feedback = state;
  renderNote(button);
  if (duration) {
    current.timer = setTimeout(function () {
      keyFeedback.delete(button);
      delete button.dataset.feedback;
      renderNote(button);
    }, duration);
  }
}

function updateAudio(values) {
  if (!values) return;
  Object.assign(audio, values);
  const speakerMuted = audio.output ? audio.output.muted : null;
  buttons.forEach(function (button) {
    const action = actionFor(button);
    const muted = action === "mute_mic" ? audio.micMuted : action === "mute_speakers" ? speakerMuted : null;
    if (muted === null) button.removeAttribute("aria-pressed");
    else button.setAttribute("aria-pressed", String(muted));
    renderNote(button);
  });
}

function updateKeys() {
  keys.classList.toggle("ready", ready);
  buttons.forEach(function (button) { button.disabled = !ready || Boolean(pending); });
}

function setButtons(entries) {
  buttons.splice(0).forEach(function (button) {
    const state = keyFeedback.get(button);
    if (state) clearTimeout(state.timer);
    button.remove();
    keyFeedback.delete(button);
    notes.delete(button);
  });
  if (!Array.isArray(entries)) return;

  const fragment = document.createDocumentFragment();
  entries.forEach(function (entry) {
    const button = keyTemplate.cloneNode(true);
    const appearance = appearances.get(entry.appearance) || ["key-zed", "symbol-icon", "↗"];
    const icon = button.querySelector(".key-icon");
    button.classList.add(appearance[0]);
    if (entry.icon || appearance[2]) {
      icon.classList.add(entry.icon ? "symbol-icon" : appearance[1]);
      icon.textContent = entry.icon || appearance[2];
    } else {
      const symbol = document.createElement("span");
      symbol.className = appearance[1];
      icon.appendChild(symbol);
    }
    button.dataset.action = entry.id;
    button.querySelector("strong").textContent = entry.label;
    notes.set(button, button.querySelector(".key-note"));
    attachButton(button);
    buttons.push(button);
    fragment.appendChild(button);
  });
  keys.appendChild(fragment);
}

function status(state, text) {
  connection.dataset.state = state;
  connection.textContent = text;
}

function showFeedback(text, error) {
  feedback.dataset.error = String(Boolean(error));
  feedback.textContent = text;
}

function showConfigError(text) {
  configError.textContent = text || "";
  configError.hidden = !text;
}

function finishAction(state, note, message, values) {
  if (!pending) return;
  clearTimeout(pending.timeout);
  const button = pending.button;
  button.removeAttribute("aria-busy");
  pending = null;
  updateAudio(values);
  showKeyFeedback(button, state, note, state === "error" ? 3500 : 1000);
  showFeedback(message, state === "error");
  updateKeys();
}

function disconnect() {
  clearTimeout(retryTimer);
  clearInterval(heartbeat);
  const previous = socket;
  socket = null;
  if (previous) previous.close();
  ready = false;
  cancelLockHold();
  finishAction("error", "Mất kết nối", "Chưa nhận được phản hồi từ PC.");
  updateAudio({ micMuted: null, output: null });
  updateKeys();
}

function reconnect() {
  if (needsPairing || document.hidden || navigator.onLine === false) return;
  retryTimer = setTimeout(connect, retryDelay);
  retryDelay = Math.min(retryDelay * 2, 6000);
}

function connect() {
  if (socket || needsPairing || document.hidden || navigator.onLine === false) return;
  clearTimeout(retryTimer);
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const current = new WebSocket(protocol + "//" + location.host + "/ws");
  socket = current;
  lastReply = Date.now();
  heartbeat = setInterval(function () {
    if (Date.now() - lastReply > 11000) {
      disconnect();
      status("offline", "Mất kết nối");
      reconnect();
    } else if (ready && current.readyState === WebSocket.OPEN) {
      current.send(JSON.stringify({ type: "ping" }));
    }
  }, 3500);

  current.addEventListener("message", function (event) {
    if (socket !== current) return;
    lastReply = Date.now();
    const data = JSON.parse(event.data);
    if (data.type === "ready") {
      bindings = data.bindings;
      setButtons(data.buttons);
      ready = true;
      retryDelay = 1000;
      status("ready", "Đã kết nối");
      showConfigError(data.configError);
      showFeedback(buttons.length ? "" : "Danh sách nút đang trống. Bạn có thể thêm nút trong pad.config.json.");
      updateAudio(audio);
      updateKeys();
    } else if (data.type === "config_status") {
      showConfigError(data.error);
    } else if (data.type === "audio_state") {
      updateAudio(data.audio);
    } else if (data.type === "result" && pending && pending.id === data.id) {
      finishAction(data.ok ? "success" : "error",
        data.ok ? (data.audio ? "" : "Đã gửi") : "Lỗi thao tác", data.text, data.audio);
    }
  });

  current.addEventListener("close", function (event) {
    if (socket !== current) return;
    disconnect();
    if (event.code === 4401) {
      needsPairing = true;
      keys.hidden = true;
      pairing.hidden = false;
      status("waiting", "Chưa ghép nối");
    } else if (event.code === 1012) {
      status("waiting", "Đang cập nhật");
      connect();
    } else {
      status("offline", "Mất kết nối");
      reconnect();
    }
  });
}

pairForm.addEventListener("submit", function (event) {
  event.preventDefault();
  pairError.textContent = "";
  pairButton.disabled = true;
  fetch("/pair", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({ code: pairCode.value }),
  }).then(function (response) {
    return response.json();
  }).then(function (data) {
    if (!data.paired) {
      pairError.textContent = data.error || "Không ghép nối được.";
      return;
    }
    pairForm.reset();
    pairing.hidden = true;
    keys.hidden = false;
    needsPairing = false;
    status("waiting", "Đang kết nối");
    connect();
  }).catch(function () {
    pairError.textContent = "Không liên lạc được với PC. Hãy kiểm tra Wi-Fi.";
  }).then(function () {
    pairButton.disabled = false;
  });
});

function sendAction(button, confirmed) {
  if (!ready || pending || !socket || socket.readyState !== WebSocket.OPEN) return;
  cancelLockHold();
  if (socket.bufferedAmount || Date.now() - lastReply > 7000) {
    disconnect();
    status("offline", "Mất kết nối");
    showKeyFeedback(button, "error", "Mất kết nối", 3500);
    reconnect();
    return;
  }
  const id = ++nextId;
  pending = {
    id: id,
    button: button,
    timeout: setTimeout(function () {
      finishAction("error", "PC chưa trả lời", "PC chưa phản hồi thao tác này.");
    }, 8500),
  };
  button.setAttribute("aria-busy", "true");
  showKeyFeedback(button, "pending", "Đang gửi…");
  showFeedback("");
  updateKeys();
  socket.send(JSON.stringify({ type: "action", id: id, action: button.dataset.action, confirmed: confirmed }));
}

function cancelLockHold() {
  if (!lockHold) return;
  const button = lockHold.button;
  clearTimeout(lockHold.timer);
  lockHold = null;
  button.classList.remove("holding");
  renderNote(button);
}

function startLockHold(button, trigger) {
  if (lockHold || !ready || pending || actionFor(button) !== "lock_pc") return;
  lockHold = {
    button: button,
    trigger: trigger,
    timer: setTimeout(function () { sendAction(button, true); }, 700),
  };
  const previous = keyFeedback.get(button);
  if (previous) {
    clearTimeout(previous.timer);
    keyFeedback.delete(button);
    delete button.dataset.feedback;
  }
  button.classList.add("holding");
  renderNote(button);
}

function attachButton(button) {
  button.addEventListener("pointerdown", function (event) {
    if (event.button === 0 && event.isPrimary) startLockHold(button, event.pointerId);
  });
  ["pointerup", "pointerleave", "pointercancel", "lostpointercapture"].forEach(function (eventName) {
    button.addEventListener(eventName, function (event) {
      if (lockHold && lockHold.button === button && lockHold.trigger === event.pointerId) cancelLockHold();
    });
  });
  button.addEventListener("pointermove", function (event) {
    if (!lockHold || lockHold.button !== button || lockHold.trigger !== event.pointerId) return;
    const area = button.getBoundingClientRect();
    if (event.clientX < area.left || event.clientX > area.right ||
        event.clientY < area.top || event.clientY > area.bottom) cancelLockHold();
  });
  button.addEventListener("contextmenu", function (event) {
    if (actionFor(button) === "lock_pc") event.preventDefault();
  });
  button.addEventListener("keydown", function (event) {
    if (actionFor(button) !== "lock_pc" || (event.key !== " " && event.key !== "Enter")) return;
    event.preventDefault();
    if (!event.repeat) startLockHold(button, event.key);
  });
  button.addEventListener("keyup", function (event) {
    if (actionFor(button) !== "lock_pc" || (event.key !== " " && event.key !== "Enter")) return;
    event.preventDefault();
    if (lockHold && lockHold.button === button && lockHold.trigger === event.key) cancelLockHold();
  });
  button.addEventListener("blur", function () {
    if (lockHold && lockHold.button === button) cancelLockHold();
  });
  button.addEventListener("click", function (event) {
    if (actionFor(button) !== "lock_pc") {
      sendAction(button);
    } else if ((event.detail === 0 || !window.PointerEvent) && ready && !pending
        && window.confirm("Khóa máy tính ngay?")) {
      sendAction(button, true);
    }
  });
}

window.addEventListener("offline", function () {
  disconnect();
  status("offline", "Mất kết nối");
});
window.addEventListener("online", connect);
document.addEventListener("visibilitychange", function () {
  if (document.hidden) {
    disconnect();
    if (!needsPairing) status("waiting", "Đang kết nối");
  } else {
    connect();
  }
});

if (document.fullscreenEnabled && document.documentElement.requestFullscreen) {
  fullscreen.hidden = false;
  fullscreen.addEventListener("click", function () {
    const request = document.fullscreenElement
      ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    if (request) request.catch(function () { showFeedback("Không bật được toàn màn hình.", true); });
  });
  document.addEventListener("fullscreenchange", function () {
    fullscreen.setAttribute("aria-label", document.fullscreenElement ? "Thoát toàn màn hình" : "Toàn màn hình");
  });
}

updateAudio(audio);
connect();
