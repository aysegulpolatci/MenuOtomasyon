const $ = (id) => document.getElementById(id);

function setMsg(text, kind) {
  const el = $("msg");
  el.textContent = text || "";
  el.classList.remove("msg--ok", "msg--err");
  if (kind === "ok") el.classList.add("msg--ok");
  if (kind === "err") el.classList.add("msg--err");
}

function normalizeBaseUrl(raw) {
  const s = (raw ?? "").toString().trim().replaceAll("\\", "/");
  if (!s) return "";
  return s.replace(/\/+$/, "");
}

function buildMenuUrl() {
  const baseUrl = normalizeBaseUrl($("baseUrlInput")?.value) || window.location.origin;
  return `${baseUrl}/menu.html`;
}

function getSelectedSize() {
  const val = $("sizeSelect")?.value || "md";
  if (val === "sm" || val === "lg") return val;
  return "md";
}

function qrBoxClass(size) {
  if (size === "sm") return "qr-box qr-box--sm";
  if (size === "lg") return "qr-box qr-box--lg";
  return "qr-box qr-box--md";
}

function qrPixels(size) {
  if (size === "sm") return 240;
  if (size === "lg") return 340;
  return 280;
}

async function renderQrInto(el, text, size) {
  el.innerHTML = "";
  const canvas = document.createElement("canvas");
  el.appendChild(canvas);
  await QRCode.toCanvas(canvas, text, {
    errorCorrectionLevel: "M",
    margin: 1,
    width: qrPixels(size),
    color: { dark: "#111111", light: "#ffffff" },
  });
}

function renderGrid(list) {
  const grid = $("grid");
  const size = getSelectedSize();
  grid.innerHTML = "";

  const url = buildMenuUrl();
  const card = document.createElement("article");
  card.className = "qr-card";

  const meta = document.createElement("div");
  meta.className = "qr-card__meta";
  meta.innerHTML = `
    <p class="qr-card__title">Menü</p>
    <p class="qr-card__url">${escapeHtml(url)}</p>
    <p class="qr-card__token">Masa seçimi: Müşteri panelinden</p>
  `;

  const qrBox = document.createElement("div");
  qrBox.className = qrBoxClass(size);

  card.appendChild(meta);
  card.appendChild(qrBox);
  grid.appendChild(card);

  renderQrInto(qrBox, url, size).catch(() => {
    qrBox.textContent = "QR üretilemedi";
  });
}

function escapeHtml(str) {
  return (str ?? "")
    .toString()
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

async function load() {
  setMsg("Yükleniyor…", null);
  try {
    renderGrid([]);
    setMsg("Tek QR hazır. Yazdırabilirsiniz.", "ok");
  } catch (e) {
    setMsg(`QR listesi alınamadı: ${e.message || e}`, "err");
  }
}

function wire() {
  $("refreshBtn")?.addEventListener("click", load);
  $("printBtn")?.addEventListener("click", () => window.print());
  $("sizeSelect")?.addEventListener("change", load);
}

wire();
load();

