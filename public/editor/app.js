const workspace = document.getElementById("workspace");
const status = document.getElementById("status");
const list = document.getElementById("button-list");
const rowTemplate = document.getElementById("list-row").content.firstElementChild;
const form = document.getElementById("button-form");
const labelInput = document.getElementById("label-input");
const iconInput = document.getElementById("icon-input");
const typeInput = document.getElementById("action-type");
const referenceInput = document.getElementById("action-reference");
const appPicker = document.getElementById("app-picker");
const appSearch = document.getElementById("app-search");
const appStatus = document.getElementById("app-status");
const valueInput = document.getElementById("action-value");
const argsInput = document.getElementById("app-args");
const moveUp = document.getElementById("move-up");
const moveDown = document.getElementById("move-down");
const saveButton = document.getElementById("save");
const reloadButton = document.getElementById("reload");

const fields = {
  open_app: { key: "path", label: "Đường dẫn tới file .exe", placeholder: "C:/Program Files/Ứng dụng/app.exe" },
  open_folder: { key: "path", label: "Đường dẫn thư mục", placeholder: "D:/Du-an" },
  open_rdp: { key: "path", label: "Đường dẫn file .rdp", placeholder: "D:/Remote/May-lam-viec.rdp" },
  open_url: { key: "url", label: "Địa chỉ trang web", placeholder: "https://example.com" },
  hotkey: { key: "keys", label: "Tổ hợp phím", placeholder: "Ctrl+Shift+M" },
};

let items = [];
let selected = -1;
let revision;
let builtins = new Map();
let named = new Set();
let apps = [];
let appError = "";
let appsLoading = true;
let dirty = false;
let busy = false;
let drag;
let dropRow;

const current = () => items[selected];
const appKey = (app) => app.type === "open_start_app" ? app.appId : app.path?.toLowerCase();
const exeName = (path) => path?.split(/[\\/]/).at(-1);

function message(text, state = "") {
  status.textContent = text;
  status.dataset.state = state;
}

function controls() {
  workspace.inert = busy;
  reloadButton.disabled = busy;
  saveButton.disabled = busy || !dirty;
}

function markDirty() {
  dirty = true;
  message("Có thay đổi chưa lưu.");
  controls();
}

function draft(spec) {
  const mode = spec.type === "open_start_app" ? "installed" : spec.type === "builtin" ? "reference" : spec.type || "reference";
  return { spec: { ...spec }, mode };
}

function describe({ spec, mode }) {
  if (mode === "reference") return (spec.type === "builtin" || !named.has(spec.action)
    ? builtins.get(spec.action) : spec.action) || "Chọn thao tác";
  if (mode === "installed" || mode === "open_app") {
    return apps.find((app) => appKey(app) === appKey(spec))?.name || exeName(spec.path)
      || spec.appId || "Chọn ứng dụng";
  }
  return spec[fields[mode]?.key] || "Chọn thao tác";
}

function writeRow(row, item) {
  const name = item.spec.label || "Nút mới";
  const action = describe(item);
  row.querySelector(".row-icon").textContent = item.spec.icon || "↗";
  row.querySelector(".row-name").textContent = name;
  const detail = row.querySelector(".row-action");
  detail.textContent = action;
  detail.hidden = action === name;
}

function renderList() {
  const rows = document.createDocumentFragment();
  items.forEach((item, index) => {
    const row = rowTemplate.cloneNode(true);
    row.dataset.index = String(index);
    row.querySelector(".select-button").setAttribute("aria-pressed", String(index === selected));
    writeRow(row, item);
    rows.append(row);
  });
  list.replaceChildren(rows);
  document.getElementById("button-count").textContent = items.length + " nút";
  document.getElementById("empty-list").hidden = items.length !== 0;
}

function updateSelectedRow() {
  const row = list.children[selected];
  if (row && current()) writeRow(row, current());
}

function renderReferences() {
  const standard = document.createElement("optgroup");
  standard.label = "Thao tác mặc định";
  for (const [id, label] of builtins) standard.append(new Option(label, "builtin:" + id));
  const saved = document.createElement("optgroup");
  saved.label = "Thao tác tùy chỉnh";
  for (const id of named) saved.append(new Option(id, "named:" + id));
  referenceInput.replaceChildren(new Option("Chọn thao tác…", ""), standard);
  if (named.size) referenceInput.append(saved);
  const { spec } = current();
  referenceInput.value = spec.action
    ? (spec.type === "builtin" || !named.has(spec.action) ? "builtin:" : "named:") + spec.action
    : "";
}

function renderApps() {
  const item = current();
  const selectedKey = appKey(item.spec);
  const filter = appSearch.value.toLocaleLowerCase().trim();
  const visible = apps.filter((app) => app.name.toLocaleLowerCase().includes(filter));
  appPicker.replaceChildren(...visible.map((app) => new Option(app.name, appKey(app))));
  if (selectedKey && !visible.some((app) => appKey(app) === selectedKey)) {
    appPicker.add(new Option(describe(item), selectedKey));
  }
  appPicker.value = selectedKey || "";
  appStatus.textContent = appsLoading ? "Đang tìm ứng dụng trên PC…" :
    appError || (visible.length ? "" : "Không tìm thấy ứng dụng phù hợp.");
}

function renderDetails() {
  const item = current();
  form.hidden = !item;
  document.getElementById("no-selection").hidden = Boolean(item);
  document.getElementById("move-controls").hidden = !item;
  document.getElementById("selection-number").textContent = item ? `Nút ${selected + 1} / ${items.length}` : "";
  if (!item) return;
  moveUp.disabled = selected === 0;
  moveDown.disabled = selected === items.length - 1;
  labelInput.value = item.spec.label ?? "";
  iconInput.value = item.spec.icon ?? "";
  typeInput.value = item.mode;
  const field = fields[item.mode];
  document.getElementById("app-fields").hidden = item.mode !== "installed";
  document.getElementById("reference-field").hidden = item.mode !== "reference";
  document.getElementById("value-fields").hidden = !field;
  document.getElementById("args-field").hidden = item.mode !== "open_app";
  if (item.mode === "installed") renderApps();
  if (item.mode === "reference") renderReferences();
  if (field) {
    document.getElementById("value-label").textContent = field.label;
    valueInput.placeholder = field.placeholder;
    valueInput.value = item.spec[field.key] ?? "";
    argsInput.value = (item.spec.args ?? []).join("\n");
  }
}

function selectItem(index, reveal = false) {
  selected = index;
  appSearch.value = "";
  renderList();
  renderDetails();
  if (reveal) list.children[selected]?.scrollIntoView({ block: "nearest" });
}

function moveItem(from, to) {
  if (from < 0 || to < 0 || to >= items.length || from === to) return;
  const active = current();
  const [item] = items.splice(from, 1);
  items.splice(to, 0, item);
  markDirty();
  selectItem(items.indexOf(active), true);
}

function clearDrop() {
  if (dropRow) dropRow.removeAttribute("data-drop");
  dropRow = undefined;
}

function stopDrag() {
  if (!drag) return;
  const { id, row, frame } = drag;
  drag = undefined;
  cancelAnimationFrame(frame);
  row.classList.remove("dragging");
  if (list.hasPointerCapture(id)) list.releasePointerCapture(id);
  clearDrop();
}

function highlightDrop() {
  clearDrop();
  const bounds = list.getBoundingClientRect();
  if (drag.x < bounds.left || drag.x > bounds.right) return;
  const y = Math.max(bounds.top + 1, Math.min(drag.y, bounds.bottom - 1));
  for (const row of list.children) {
    const rect = row.getBoundingClientRect();
    if (rect.bottom <= y) continue;
    dropRow = row;
    row.dataset.drop = y < rect.top + rect.height / 2 ? "before" : "after";
    return;
  }
  dropRow = list.lastElementChild;
  if (dropRow) dropRow.dataset.drop = "after";
}

function scrollDrag() {
  if (!drag?.active) return;
  const bounds = list.getBoundingClientRect();
  if (drag.x >= bounds.left && drag.x <= bounds.right) {
    const previous = list.scrollTop;
    const edge = 30;
    if (drag.y < bounds.top + edge) list.scrollTop -= 9;
    else if (drag.y > bounds.bottom - edge) list.scrollTop += 9;
    if (list.scrollTop !== previous) highlightDrop();
  }
  drag.frame = requestAnimationFrame(scrollDrag);
}

list.addEventListener("click", (event) => {
  if (event.target.closest(".select-button")) selectItem(Number(event.target.closest(".list-row").dataset.index));
});
list.addEventListener("pointerdown", (event) => {
  if (drag || event.button !== 0 || !event.target.closest(".drag-handle")) return;
  const row = event.target.closest(".list-row");
  event.preventDefault();
  drag = { id: event.pointerId, row, startY: event.clientY };
  list.setPointerCapture(event.pointerId);
});
list.addEventListener("pointermove", (event) => {
  if (!drag || drag.id !== event.pointerId) return;
  drag.x = event.clientX;
  drag.y = event.clientY;
  if (!drag.active) {
    if (Math.abs(drag.y - drag.startY) < 5) return;
    drag.active = true;
    drag.row.classList.add("dragging");
    drag.frame = requestAnimationFrame(scrollDrag);
  }
  highlightDrop();
});
list.addEventListener("pointerup", (event) => {
  if (!drag || drag.id !== event.pointerId) return;
  const from = Number(drag.row.dataset.index);
  const insertion = dropRow ? Number(dropRow.dataset.index) + (dropRow.dataset.drop === "after" ? 1 : 0) : from;
  stopDrag();
  moveItem(from, insertion > from ? insertion - 1 : insertion);
});
list.addEventListener("pointercancel", stopDrag);
list.addEventListener("lostpointercapture", stopDrag);

document.getElementById("add").addEventListener("click", () => {
  items.push({ mode: "installed", spec: { label: "", type: "open_app", path: "" } });
  markDirty();
  selectItem(items.length - 1, true);
  labelInput.focus();
});
document.getElementById("delete").addEventListener("click", () => {
  items.splice(selected, 1);
  markDirty();
  selectItem(Math.min(selected, items.length - 1), true);
});
moveUp.addEventListener("click", () => moveItem(selected, selected - 1));
moveDown.addEventListener("click", () => moveItem(selected, selected + 1));
form.addEventListener("submit", (event) => event.preventDefault());

function identity(spec) {
  return spec.icon ? { label: spec.label, icon: spec.icon } : { label: spec.label };
}

labelInput.addEventListener("input", () => {
  current().spec.label = labelInput.value;
  markDirty();
  updateSelectedRow();
});
iconInput.addEventListener("input", () => {
  if (iconInput.value.trim()) current().spec.icon = iconInput.value;
  else delete current().spec.icon;
  markDirty();
  updateSelectedRow();
});
typeInput.addEventListener("change", () => {
  const item = current();
  const next = typeInput.value;
  const old = item.spec;
  item.mode = next;
  if (next === "installed" || next === "open_app") {
    item.spec = { ...identity(old), type: "open_app", path: old.path ?? "" };
    if (old.type === "open_app" && old.args) item.spec.args = old.args;
  } else if (next === "reference") {
    item.spec = { ...identity(old), action: "" };
  } else {
    item.spec = { ...identity(old), type: next, [fields[next].key]: "" };
  }
  markDirty();
  updateSelectedRow();
  renderDetails();
});
referenceInput.addEventListener("change", () => {
  const item = current();
  const colon = referenceInput.value.indexOf(":");
  const action = referenceInput.value.slice(colon + 1);
  const type = referenceInput.value.startsWith("builtin:") ? { type: "builtin" } : {};
  item.spec = { ...identity(item.spec), ...type, action };
  markDirty();
  updateSelectedRow();
});
appSearch.addEventListener("input", renderApps);
appPicker.addEventListener("change", () => {
  const item = current();
  const app = apps.find((candidate) => appKey(candidate) === appPicker.value);
  if (!app) return;
  const { name, ...action } = app;
  const previous = item.spec;
  item.spec = { ...identity(previous), ...action };
  if (previous.args && appKey(previous) === appKey(app)) item.spec.args = previous.args;
  if (!item.spec.label?.trim()) item.spec.label = "Mở " + name;
  labelInput.value = item.spec.label;
  markDirty();
  updateSelectedRow();
});
valueInput.addEventListener("input", () => {
  const item = current();
  item.spec[fields[item.mode].key] = valueInput.value;
  markDirty();
  updateSelectedRow();
});
argsInput.addEventListener("input", () => {
  if (argsInput.value) current().spec.args = argsInput.value.split("\n");
  else delete current().spec.args;
  markDirty();
});

async function request(path, options) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Không đọc được cấu hình.");
  return data;
}

function applyData(data) {
  revision = data.revision;
  builtins = new Map(data.builtins.map(({ id, label }) => [id, label]));
  named = new Set(data.actions);
  items = data.buttons.map(draft);
  dirty = false;
  selectItem(Math.max(-1, Math.min(selected < 0 ? 0 : selected, items.length - 1)));
}

async function load() {
  if (dirty && !window.confirm("Tải lại cấu hình và bỏ các thay đổi chưa lưu?")) return;
  busy = true;
  controls();
  message("Đang tải cấu hình…");
  try {
    applyData(await request("/edit/config"));
    workspace.hidden = false;
    message("Cấu hình đã được tải.");
  } catch (error) {
    message(error.message, "error");
  } finally {
    busy = false;
    controls();
  }
}

reloadButton.addEventListener("click", load);
saveButton.addEventListener("click", async () => {
  if (busy || !dirty) return;
  busy = true;
  controls();
  message("Đang lưu…");
  try {
    const data = await request("/edit/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revision, buttons: items.map((item) => item.spec) }),
    });
    revision = data.revision;
    dirty = false;
    message("Đã lưu. Bảng trên Realme sẽ tự cập nhật.", "saved");
  } catch (error) {
    message(error.message, "error");
  } finally {
    busy = false;
    controls();
  }
});
window.addEventListener("beforeunload", (event) => {
  if (!dirty) return;
  event.preventDefault();
  event.returnValue = "";
});

void load();
request("/edit/apps").then((data) => { apps = data.apps; }).catch((error) => {
  appError = error.message;
}).finally(() => {
  appsLoading = false;
  if (!drag) renderList();
  if (current()?.mode === "installed") renderApps();
});
