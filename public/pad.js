"use strict";

const connection = document.getElementById("connection");
const keys = document.getElementById("keys");
const buttons = Array.from(keys.querySelectorAll("button"));
const notes = new Map(buttons.map(function (button) {
  return [button, button.querySelector(".key-note")];
}));
const keyFeedback = new Map();
const lockButton = keys.querySelector('[data-action="lock_pc"]');
const micButton = keys.querySelector('[data-action="mute_mic"]');
const speakerButton = keys.querySelector('[data-action="mute_speakers"]');
const feedback = document.getElementById("feedback");
const pairing = document.getElementById("pairing");
const pairForm = document.getElementById("pair-form");
const pairCode = document.getElementById("pair-code");
const pairButton = document.getElementById("pair-button");
const pairError = document.getElementById("pair-error");
const fullscreen = document.getElementById("fullscreen");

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

function renderNote(button) {
  const current = keyFeedback.get(button);
  const note = notes.get(button);
  let text = "";
  switch (button.dataset.action) {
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
      text = lockHold ? "Đang giữ…" : "Giữ để khóa";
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
  [[micButton, audio.micMuted], [speakerButton, speakerMuted]].forEach(function (entry) {
    const button = entry[0];
    if (entry[1] === null) button.removeAttribute("aria-pressed");
    else button.setAttribute("aria-pressed", String(entry[1]));
  });
  buttons.forEach(renderNote);
}

function updateKeys() {
  keys.classList.toggle("ready", ready);
  buttons.forEach(function (button) { button.disabled = !ready || Boolean(pending); });
}

function status(state, text) {
  connection.dataset.state = state;
  connection.textContent = text;
}

function showFeedback(text, error) {
  feedback.dataset.error = String(Boolean(error));
  feedback.textContent = text;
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
      ready = true;
      retryDelay = 1000;
      status("ready", "Đã kết nối");
      if (feedback.dataset.error === "true") showFeedback("");
      updateKeys();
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

function sendAction(button) {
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
  socket.send(JSON.stringify({ type: "action", id: id, action: button.dataset.action }));
}

function cancelLockHold() {
  if (!lockHold) return;
  clearTimeout(lockHold.timer);
  lockHold = null;
  lockButton.classList.remove("holding");
  renderNote(lockButton);
}

function startLockHold(trigger) {
  if (lockHold || !ready || pending) return;
  lockHold = {
    trigger: trigger,
    timer: setTimeout(function () { sendAction(lockButton); }, 700),
  };
  const previous = keyFeedback.get(lockButton);
  if (previous) {
    clearTimeout(previous.timer);
    keyFeedback.delete(lockButton);
    delete lockButton.dataset.feedback;
  }
  lockButton.classList.add("holding");
  renderNote(lockButton);
}

buttons.forEach(function (button) {
  if (button !== lockButton) {
    button.addEventListener("click", function () { sendAction(button); });
  }
});

lockButton.addEventListener("pointerdown", function (event) {
  if (event.button === 0 && event.isPrimary) startLockHold(event.pointerId);
});
["pointerup", "pointerleave", "pointercancel", "lostpointercapture"].forEach(function (eventName) {
  lockButton.addEventListener(eventName, function (event) {
    if (lockHold && lockHold.trigger === event.pointerId) cancelLockHold();
  });
});
lockButton.addEventListener("pointermove", function (event) {
  if (!lockHold || lockHold.trigger !== event.pointerId) return;
  const area = lockButton.getBoundingClientRect();
  if (event.clientX < area.left || event.clientX > area.right ||
      event.clientY < area.top || event.clientY > area.bottom) cancelLockHold();
});
lockButton.addEventListener("contextmenu", function (event) { event.preventDefault(); });
lockButton.addEventListener("keydown", function (event) {
  if (event.key !== " " && event.key !== "Enter") return;
  event.preventDefault();
  if (!event.repeat) startLockHold(event.key);
});
lockButton.addEventListener("keyup", function (event) {
  if (event.key !== " " && event.key !== "Enter") return;
  event.preventDefault();
  if (lockHold && lockHold.trigger === event.key) cancelLockHold();
});
lockButton.addEventListener("blur", cancelLockHold);
lockButton.addEventListener("click", function (event) {
  if ((event.detail === 0 || !window.PointerEvent) && ready && !pending
      && window.confirm("Khóa máy tính ngay?")) sendAction(lockButton);
});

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
