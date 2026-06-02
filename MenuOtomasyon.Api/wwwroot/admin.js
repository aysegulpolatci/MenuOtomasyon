const api = {
  async get(url) {
    const res = await fetch(url, { headers: { "Accept": "application/json" } });
    if (!res.ok) throw new Error(await safeText(res));
    return res.status === 204 ? null : await res.json();
  },
  async send(method, url, body) {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(await safeText(res));
    return res.status === 204 ? null : await res.json();
  },
  async uploadImage(itemId, file) {
    const form = new FormData();
    form.append("file", file);
    const res = await fetch(`/api/menuitems/${itemId}/image`, {
      method: "POST",
      body: form,
    });
    if (!res.ok) throw new Error(await safeText(res));
    return res.status === 204 ? null : await res.json();
  },
  async deleteImage(itemId) {
    const res = await fetch(`/api/menuitems/${itemId}/image`, { method: "DELETE" });
    if (!res.ok) throw new Error(await safeText(res));
  },
};

function $(id) { return document.getElementById(id); }

function setMsg(el, text, kind) {
  el.textContent = text || "";
  el.classList.remove("msg--ok", "msg--err");
  if (kind === "ok") el.classList.add("msg--ok");
  if (kind === "err") el.classList.add("msg--err");
}

async function safeText(res) {
  try {
    const text = await res.text();
    try {
      const json = JSON.parse(text);
      if (json.message) return json.message;
      if (json.title) return json.title;
    } catch {
      // plain text response
    }
    return text;
  } catch {
    return `${res.status} ${res.statusText}`;
  }
}

let categories = [];
let subCategories = [];
let menuItems = [];
let orders = [];
let orderListDay = new Date().toDateString();
let reviews = [];
let reviewSummary = null;
let reviewAiAnalysis = null;
let reviewAiConfigured = false;
let reviewAiSetupHint = "";
let reviewAiProvider = "";

function normalize(s) {
  return (s ?? "").toString().trim().toLocaleLowerCase("tr");
}

function fmtTry(amount) {
  const n = Number(amount);
  if (Number.isNaN(n)) return String(amount ?? "");
  return new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" }).format(n);
}

function fmtDate(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value ?? "");
  return new Intl.DateTimeFormat("tr-TR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(d);
}

function updateOrderDayLabel() {
  const el = $("orderDaySubtitle");
  if (el) el.textContent = `Bugünün siparişleri (${fmtDate(new Date())}) — gece yarısı sıfırlanır`;
}

function checkOrderDayRollover() {
  const today = new Date().toDateString();
  if (today === orderListDay) return;

  orderListDay = today;
  updateOrderDayLabel();
  refreshOrders()
    .then(() => setMsg($("orderMsg"), "Yeni gün başladı. Sipariş listesi sıfırlandı.", "ok"))
    .catch(() => {});
}

function fmtDateTime(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value ?? "");
  return new Intl.DateTimeFormat("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

function orderStatusClass(status) {
  const s = normalize(status);
  if (s.includes("beklemede")) return "order--pending";
  if (s.includes("hazır") || s.includes("hazir")) return "order--preparing";
  if (s.includes("tamam")) return "order--done";
  if (s.includes("iptal")) return "order--cancel";
  return "";
}

function statusBadgeClass(status) {
  const s = normalize(status);
  if (s.includes("beklemede")) return "badge--pending";
  if (s.includes("hazır") || s.includes("hazir")) return "badge--preparing";
  if (s.includes("tamam")) return "badge--done";
  if (s.includes("iptal")) return "badge--cancel";
  return "";
}

function categoryNameById(id) {
  const c = categories.find(x => x.id === id);
  return c ? c.name : `#${id}`;
}

function subCategoryNameById(id) {
  const sc = subCategories.find(x => x.id === id);
  return sc ? sc.name : `#${id}`;
}

function escapeHtml(str) {
  return (str ?? "").toString()
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;")
    .replaceAll("'", "&#039;");
}

function getImageFile(inputId) {
  const input = $(inputId);
  const file = input?.files?.[0];
  return file && file.size > 0 ? file : null;
}

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg", "image/png", "image/webp", "image/gif", "image/jfif", "image/pjpeg"
]);
const ALLOWED_IMAGE_EXT = /\.(jpe?g|jfif|png|webp|gif)$/i;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function validateImageFile(file) {
  if (!file) return "Görsel dosyası seçmelisiniz.";
  if (file.size > MAX_IMAGE_BYTES) return "Görsel en fazla 5 MB olabilir.";
  if (!ALLOWED_IMAGE_TYPES.has(file.type) && !ALLOWED_IMAGE_EXT.test(file.name)) {
    return "Desteklenen formatlar: JPG, PNG, WEBP, GIF. (Telefondan gelen HEIC dosyaları desteklenmez.)";
  }
  return null;
}

async function uploadMenuItemImage(itemId, file, msgEl) {
  const validationError = validateImageFile(file);
  if (validationError) throw new Error(validationError);

  if (msgEl) setMsg(msgEl, "Görsel yükleniyor...", null);
  const result = await api.uploadImage(itemId, file);
  if (msgEl) setMsg(msgEl, "Görsel yüklendi.", "ok");
  return result;
}

function resetImageInput(inputId) {
  const input = $(inputId);
  if (input) input.value = "";
}

function updateEditImagePreview(item) {
  const preview = $("editImagePreview");
  const status = $("editImageStatus");
  if (!preview || !status) return;

  if (item?.imageUrl) {
    status.textContent = "Bu ürünün görseli yüklü (müşteri menüsünde görünür).";
    preview.hidden = false;
  } else {
    status.textContent = "";
    preview.hidden = true;
  }
}

function renderCategories() {
  const q = normalize($("categorySearch").value);
  const list = $("categoryList");
  list.innerHTML = "";

  const filtered = categories
    .filter(c => normalize(c.name).includes(q))
    .sort((a, b) => a.name.localeCompare(b.name, "tr"));

  if (filtered.length === 0) {
    const li = document.createElement("li");
    li.className = "list__item";
    li.textContent = "Kategori yok.";
    list.appendChild(li);
    return;
  }

  for (const c of filtered) {
    const li = document.createElement("li");
    li.className = "list__item";

    const left = document.createElement("div");
    left.className = "pill";
    left.innerHTML = `<span class="pill__dot"></span><span>${escapeHtml(c.name)}</span>`;

    const del = document.createElement("button");
    del.className = "btn btn--danger";
    del.type = "button";
    del.textContent = "Sil";
    del.onclick = async () => {
      if (!confirm(`"${c.name}" kategorisi silinsin mi?`)) return;
      setMsg($("categoryMsg"), "Siliniyor...", null);
      try {
        await api.send("DELETE", `/api/categories/${c.id}`);
        await refreshAll();
        setMsg($("categoryMsg"), "Kategori silindi.", "ok");
      } catch (e) {
        setMsg($("categoryMsg"), String(e.message || e), "err");
      }
    };

    li.appendChild(left);
    li.appendChild(del);
    list.appendChild(li);
  }
}

function renderSubCategories() {
  const q = normalize($("subCategorySearch").value);
  const filterCategory = $("subCategoryFilterCategory").value;
  const list = $("subCategoryList");
  list.innerHTML = "";

  const filtered = subCategories
    .filter(sc => normalize(sc.name).includes(q))
    .filter(sc => !filterCategory || String(sc.categoryId) === filterCategory)
    .sort((a, b) => {
      const catCompare = categoryNameById(a.categoryId).localeCompare(categoryNameById(b.categoryId), "tr");
      if (catCompare !== 0) return catCompare;
      return a.name.localeCompare(b.name, "tr");
    });

  if (filtered.length === 0) {
    const li = document.createElement("li");
    li.className = "list__item";
    li.textContent = "Alt kategori yok.";
    list.appendChild(li);
    return;
  }

  for (const sc of filtered) {
    const li = document.createElement("li");
    li.className = "list__item";

    const left = document.createElement("div");
    left.className = "pill";
    left.innerHTML = `<span class="pill__dot"></span><span>${escapeHtml(categoryNameById(sc.categoryId))} · ${escapeHtml(sc.name)}</span>`;

    const del = document.createElement("button");
    del.className = "btn btn--danger";
    del.type = "button";
    del.textContent = "Sil";
    del.onclick = async () => {
      if (!confirm(`"${sc.name}" alt kategorisi silinsin mi?`)) return;
      setMsg($("subCategoryMsg"), "Siliniyor...", null);
      try {
        await api.send("DELETE", `/api/subcategories/${sc.id}`);
        await refreshAll();
        setMsg($("subCategoryMsg"), "Alt kategori silindi.", "ok");
      } catch (e) {
        setMsg($("subCategoryMsg"), String(e.message || e), "err");
      }
    };

    li.appendChild(left);
    li.appendChild(del);
    list.appendChild(li);
  }
}

function fillCategorySelects() {
  const selectIds = ["subCategoryCategory", "subCategoryFilterCategory"];
  for (const id of selectIds) {
    const sel = $(id);
    const keep = sel.value;
    sel.innerHTML = "";

    const first = document.createElement("option");
    first.value = "";
    first.textContent = id === "subCategoryFilterCategory" ? "Tümü" : "Seçiniz...";
    sel.appendChild(first);

    for (const c of categories.slice().sort((a, b) => a.name.localeCompare(b.name, "tr"))) {
      const opt = document.createElement("option");
      opt.value = String(c.id);
      opt.textContent = c.name;
      sel.appendChild(opt);
    }

    if (keep) sel.value = keep;
  }
}

function fillSubCategorySelects() {
  const selectIds = ["menuItemSubCategory", "menuItemFilterSubCategory", "editSubCategory"];
  for (const id of selectIds) {
    const sel = $(id);
    const keep = sel.value;
    sel.innerHTML = "";

    const first = document.createElement("option");
    first.value = "";
    first.textContent = id === "menuItemFilterSubCategory" ? "Tümü" : "Seçiniz...";
    sel.appendChild(first);

    const ordered = subCategories.slice().sort((a, b) => {
      const catCompare = categoryNameById(a.categoryId).localeCompare(categoryNameById(b.categoryId), "tr");
      if (catCompare !== 0) return catCompare;
      return a.name.localeCompare(b.name, "tr");
    });

    for (const sc of ordered) {
      const opt = document.createElement("option");
      opt.value = String(sc.id);
      opt.textContent = `${categoryNameById(sc.categoryId)} / ${sc.name}`;
      sel.appendChild(opt);
    }

    if (keep) sel.value = keep;
  }
}

function renderMenuItems() {
  const q = normalize($("menuItemSearch").value);
  const filterSubCategory = $("menuItemFilterSubCategory").value;
  const root = $("menuItemList");
  root.innerHTML = "";

  const filtered = menuItems
    .filter(m => normalize(m.name).includes(q) || normalize(m.description).includes(q))
    .filter(m => !filterSubCategory || String(m.subCategoryId) === filterSubCategory)
    .sort((a, b) => a.name.localeCompare(b.name, "tr"));

  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "item";
    empty.textContent = "Ürün yok.";
    root.appendChild(empty);
    return;
  }

  for (const m of filtered) {
    const card = document.createElement("div");
    card.className = "item";

    const top = document.createElement("div");
    top.className = "item__top";

    const title = document.createElement("div");
    title.innerHTML = `
      <div class="item__title">${escapeHtml(m.name)}</div>
      <div class="item__meta">${escapeHtml(m.categoryName ?? "")} / ${escapeHtml(m.subCategoryName ?? "")} · ${escapeHtml(fmtTry(m.price))}</div>
    `;

    const badge = document.createElement("div");
    badge.className = `badge ${m.isActive ? "" : "badge--off"}`;
    badge.textContent = m.isActive ? "Aktif" : "Pasif";

    top.appendChild(title);
    top.appendChild(badge);

    const desc = document.createElement("div");
    desc.className = "item__desc";
    desc.textContent = m.description || "";

    const actions = document.createElement("div");
    actions.className = "item__actions";

    const editBtn = document.createElement("button");
    editBtn.className = "btn btn--ghost";
    editBtn.type = "button";
    editBtn.textContent = "Düzenle";
    editBtn.onclick = () => openEdit(m);

    const delBtn = document.createElement("button");
    delBtn.className = "btn btn--danger";
    delBtn.type = "button";
    delBtn.textContent = "Sil";
    delBtn.onclick = async () => {
      if (!confirm(`"${m.name}" ürünü silinsin mi?`)) return;
      setMsg($("menuItemMsg"), "Siliniyor...", null);
      try {
        await api.send("DELETE", `/api/menuitems/${m.id}`);
        await refreshAll();
        setMsg($("menuItemMsg"), "Ürün silindi.", "ok");
      } catch (e) {
        setMsg($("menuItemMsg"), String(e.message || e), "err");
      }
    };

    actions.appendChild(editBtn);
    actions.appendChild(delBtn);

    card.appendChild(top);
    if (m.description) card.appendChild(desc);
    card.appendChild(actions);

    root.appendChild(card);
  }
}

function openEdit(item) {
  const dlg = $("editDialog");
  setMsg($("editMsg"), "", null);

  $("editId").value = String(item.id);
  $("editSubCategory").value = String(item.subCategoryId);
  $("editName").value = item.name ?? "";
  $("editDesc").value = item.description ?? "";
  $("editPrice").value = Number(item.price ?? 0).toFixed(2);
  $("editActive").checked = !!item.isActive;
  resetImageInput("editImage");
  updateEditImagePreview(item);

  dlg.showModal();
}

function getFilteredOrders() {
  const q = normalize($("orderSearch").value);
  const statusFilter = $("orderFilterStatus").value;

  return orders.filter((o) => {
    if (statusFilter && o.status !== statusFilter) return false;
    if (!q) return true;

    const itemNames = (o.items ?? []).map((i) => normalize(i.menuItemName)).join(" ");
    return (
      normalize(String(o.id)).includes(q) ||
      normalize(o.tableName).includes(q) ||
      normalize(o.customerName).includes(q) ||
      normalize(o.note).includes(q) ||
      itemNames.includes(q)
    );
  });
}

function orderIsUpdated(order) {
  return Boolean(order.updatedAt);
}

function renderOrders() {
  const root = $("orderList");
  const badge = $("orderCountBadge");
  if (!root) return;

  const filtered = getFilteredOrders();
  root.innerHTML = "";

  if (badge) {
    const pending = orders.filter((o) => o.status === "Beklemede").length;
    badge.textContent = pending > 0
      ? `${orders.length} sipariş · ${pending} bekliyor`
      : `${orders.length} sipariş`;
  }

  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "orders-empty";
    empty.textContent = orders.length === 0
      ? "Bugün henüz sipariş yok. Müşteriler menüden sipariş verdiğinde burada görünür."
      : "Filtreye uygun sipariş bulunamadı.";
    root.appendChild(empty);
    return;
  }

  for (const order of filtered) {
    const isUpdated = orderIsUpdated(order);
    const card = document.createElement("article");
    card.className = `order ${orderStatusClass(order.status)}${isUpdated ? " order--updated" : ""}`.trim();

    const head = document.createElement("div");
    head.className = "order__head";

    const info = document.createElement("div");
    info.innerHTML = `
      <div class="order__title">Sipariş #${escapeHtml(order.id)} · ${escapeHtml(order.tableName ?? `Masa ${order.tableId}`)}</div>
      <div class="order__meta">
        <span>${escapeHtml(fmtDateTime(order.createdAt))}</span>
        ${isUpdated ? `<span class="order__updated-at">Güncellendi: ${escapeHtml(fmtDateTime(order.updatedAt))}</span>` : ""}
        ${order.customerName ? `<span>Müşteri: ${escapeHtml(order.customerName)}</span>` : ""}
      </div>
    `;

    const badges = document.createElement("div");
    badges.className = "order__badges";

    if (isUpdated) {
      const updatedBadge = document.createElement("div");
      updatedBadge.className = "badge badge--updated";
      updatedBadge.textContent = "Güncel";
      badges.appendChild(updatedBadge);
    }

    const status = document.createElement("div");
    status.className = `badge ${statusBadgeClass(order.status)}`;
    status.textContent = order.status ?? "Beklemede";
    badges.appendChild(status);

    head.appendChild(info);
    head.appendChild(badges);
    card.appendChild(head);

    if (order.note) {
      const note = document.createElement("div");
      note.className = "order__note";
      note.innerHTML = `<strong>Not:</strong> ${escapeHtml(order.note)}`;
      card.appendChild(note);
    }

    const list = document.createElement("ul");
    list.className = "order-items";
    for (const item of order.items ?? []) {
      const li = document.createElement("li");
      li.className = "order-item";
      li.innerHTML = `
        <span class="order-item__name">${escapeHtml(item.menuItemName ?? "Ürün")}</span>
        <span class="order-item__qty">${item.quantity} × ${escapeHtml(fmtTry(item.unitPrice))}</span>
        <span class="order-item__price">${escapeHtml(fmtTry(item.lineTotal))}</span>
      `;
      list.appendChild(li);
    }
    card.appendChild(list);

    const foot = document.createElement("div");
    foot.className = "order__foot";

    const total = document.createElement("div");
    total.className = "order__total";
    total.innerHTML = `Toplam<strong>${escapeHtml(fmtTry(order.totalPrice))}</strong>`;

    const actions = document.createElement("div");
    actions.className = "order__actions";

    if (order.status === "Beklemede") {
      actions.appendChild(makeStatusBtn(order.id, "Hazırlanıyor", "btn"));
      actions.appendChild(makeStatusBtn(order.id, "İptal", "btn btn--danger"));
    } else if (order.status === "Hazırlanıyor") {
      actions.appendChild(makeStatusBtn(order.id, "Tamamlandı", "btn"));
      actions.appendChild(makeStatusBtn(order.id, "İptal", "btn btn--danger"));
    }

    foot.appendChild(total);
    foot.appendChild(actions);
    card.appendChild(foot);
    root.appendChild(card);
  }
}

function makeStatusBtn(orderId, status, className) {
  const btn = document.createElement("button");
  btn.className = className;
  btn.type = "button";
  btn.textContent = status;
  btn.onclick = () => updateOrderStatus(orderId, status);
  return btn;
}

function sentimentLabel(sentiment) {
  const map = {
    positive: "Olumlu",
    neutral: "Nötr",
    negative: "Olumsuz",
    mixed: "Karışık",
  };
  return map[normalize(sentiment)] ?? sentiment ?? "—";
}

function sentimentClass(sentiment) {
  const s = normalize(sentiment);
  if (s === "positive") return "review-ai__sentiment--positive";
  if (s === "negative") return "review-ai__sentiment--negative";
  if (s === "mixed") return "review-ai__sentiment--mixed";
  return "review-ai__sentiment--neutral";
}

function getReviewTag(reviewId) {
  if (!reviewAiAnalysis?.reviewTags) return null;
  return reviewAiAnalysis.reviewTags.find((t) => t.reviewId === reviewId) ?? null;
}

function renderReviewAiStatus() {
  const statusEl = $("reviewAiStatus");
  const btn = $("reviewAnalyzeBtn");
  if (!statusEl || !btn) return;

  if (!reviewAiConfigured) {
    statusEl.textContent = reviewAiSetupHint || "Yapay zeka yapılandırılmamış. appsettings.json içinde Ai bölümünü ayarlayın.";
    btn.disabled = true;
    return;
  }

  btn.disabled = reviews.length === 0;
  if (reviews.length === 0) {
    statusEl.textContent = "Analiz için önce müşteri değerlendirmesi gerekli.";
    return;
  }

  const providerLabel = reviewAiProvider ? ` (${reviewAiProvider})` : "";
  if (reviewAiAnalysis) {
    statusEl.textContent = `Son analiz yüklendi${providerLabel}. Yeniden analiz etmek için butona tıklayın.`;
    return;
  }

  statusEl.textContent = `Yorumları kategorize etmek ve genel özet çıkarmak için analiz başlatın${providerLabel}.`;
}

function renderReviewAiResult() {
  const resultEl = $("reviewAiResult");
  if (!resultEl) return;

  if (!reviewAiAnalysis) {
    resultEl.hidden = true;
    return;
  }

  resultEl.hidden = false;

  const sentimentEl = $("reviewAiSentiment");
  sentimentEl.textContent = sentimentLabel(reviewAiAnalysis.overallSentiment);
  sentimentEl.className = `review-ai__sentiment ${sentimentClass(reviewAiAnalysis.overallSentiment)}`;

  $("reviewAiSummary").textContent = reviewAiAnalysis.summary || "";

  const categoriesRoot = $("reviewAiCategories");
  categoriesRoot.innerHTML = "";
  for (const category of reviewAiAnalysis.categories || []) {
    const card = document.createElement("article");
    card.className = "review-ai__category";
    card.innerHTML = `
      <div class="review-ai__category-head">
        <span class="review-ai__category-name">${escapeHtml(category.name)}</span>
        <span class="review-ai__category-meta">
          <span class="${sentimentClass(category.sentiment)} review-ai__category-sentiment">${escapeHtml(sentimentLabel(category.sentiment))}</span>
          · ${escapeHtml(String(category.reviewCount))} değerlendirme
        </span>
      </div>
      <p class="review-ai__category-desc">${escapeHtml(category.description || "")}</p>
      ${category.keywords?.length ? `<div class="review-ai__keywords">${category.keywords.map((k) => `<span class="review-ai__keyword">${escapeHtml(k)}</span>`).join("")}</div>` : ""}
    `;
    categoriesRoot.appendChild(card);
  }

  const insightsEl = $("reviewAiInsights");
  insightsEl.innerHTML = "";
  for (const item of reviewAiAnalysis.insights || []) {
    const li = document.createElement("li");
    li.textContent = item;
    insightsEl.appendChild(li);
  }

  const recsEl = $("reviewAiRecommendations");
  recsEl.innerHTML = "";
  for (const item of reviewAiAnalysis.recommendations || []) {
    const li = document.createElement("li");
    li.textContent = item;
    recsEl.appendChild(li);
  }
}

async function loadReviewAiStatus() {
  try {
    const status = await api.get("/api/reviews/ai-status");
    reviewAiConfigured = Boolean(status?.configured);
    reviewAiProvider = status?.provider || "";
    reviewAiSetupHint = status?.setupHint || "";
  } catch {
    reviewAiConfigured = false;
    reviewAiProvider = "";
    reviewAiSetupHint = "";
  }
  renderReviewAiStatus();
}

async function analyzeReviews() {
  const btn = $("reviewAnalyzeBtn");
  setMsg($("reviewMsg"), "", null);
  btn.disabled = true;
  setMsg($("reviewMsg"), "Yapay zeka değerlendirmeleri analiz ediyor...", null);

  try {
    reviewAiAnalysis = await api.send("POST", "/api/reviews/analyze");
    renderReviewAiResult();
    renderReviewAiStatus();
    renderReviews();
    setMsg($("reviewMsg"), "Analiz tamamlandı.", "ok");
  } catch (err) {
    setMsg($("reviewMsg"), String(err.message || err), "err");
  } finally {
    btn.disabled = !reviewAiConfigured || reviews.length === 0;
  }
}

function renderStars(score, max = 5) {
  const filled = Math.round(Number(score) || 0);
  let html = "";
  for (let i = 1; i <= max; i++) {
    html += `<span class="${i <= filled ? "" : "review-stars--muted"}">★</span>`;
  }
  return html;
}

function renderReviewSummary() {
  const box = $("reviewSummary");
  if (!box) return;

  if (!reviewSummary || reviewSummary.totalCount === 0) {
    box.hidden = true;
    return;
  }

  box.hidden = false;
  $("reviewOverallAvg").textContent = String(reviewSummary.overallAverage ?? 0);
  $("reviewRestaurantAvg").textContent = String(reviewSummary.restaurantAverage ?? 0);
  $("reviewServiceAvg").textContent = String(reviewSummary.serviceAverage ?? 0);
  $("reviewFoodAvg").textContent = String(reviewSummary.foodAverage ?? 0);
  $("reviewCountBadge").textContent = `${reviewSummary.totalCount} değerlendirme`;
}

function getFilteredReviews() {
  const q = normalize($("reviewSearch")?.value ?? "");
  if (!q) return reviews;

  return reviews.filter((r) => {
    const tableLabel = r.tableName ? normalize(r.tableName) : "";
    const comment = normalize(r.comment);
    const id = normalize(String(r.id));
    return tableLabel.includes(q) || comment.includes(q) || id.includes(q);
  });
}

function renderReviews() {
  const root = $("reviewList");
  if (!root) return;

  const filtered = getFilteredReviews();
  root.innerHTML = "";

  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "reviews-empty";
    empty.textContent = reviews.length === 0
      ? "Henüz değerlendirme yok. Müşteriler menüden puan verdiğinde burada görünür."
      : "Aramaya uygun değerlendirme bulunamadı.";
    root.appendChild(empty);
    return;
  }

  for (const review of filtered) {
    const card = document.createElement("article");
    card.className = "review-card";

    const head = document.createElement("div");
    head.className = "review-card__head";

    const info = document.createElement("div");
    const tableLabel = review.tableName
      ? review.tableName
      : review.tableId
        ? `Masa #${review.tableId}`
        : "Masa belirtilmedi";
    info.innerHTML = `
      <div class="review-card__title">#${escapeHtml(review.id)} · ${escapeHtml(tableLabel)}</div>
      <div class="review-card__meta">${escapeHtml(fmtDateTime(review.createdAt))}</div>
    `;

    const overall = document.createElement("div");
    overall.className = "review-card__overall";
    overall.innerHTML = `
      <span class="review-card__overall-value">${escapeHtml(String(review.overallScore ?? 0))}</span>
      <span class="review-stars" aria-label="Genel puan ${review.overallScore}">${renderStars(review.overallScore)}</span>
    `;

    head.appendChild(info);
    head.appendChild(overall);
    card.appendChild(head);

    const scores = document.createElement("div");
    scores.className = "review-scores";
    scores.innerHTML = `
      <div class="review-score">
        <span class="review-score__label">Restoran</span>
        <span class="review-score__value">${escapeHtml(String(review.restaurantScore))}/5</span>
      </div>
      <div class="review-score">
        <span class="review-score__label">Hizmet</span>
        <span class="review-score__value">${escapeHtml(String(review.serviceScore))}/5</span>
      </div>
      <div class="review-score">
        <span class="review-score__label">Yemek</span>
        <span class="review-score__value">${escapeHtml(String(review.foodScore))}/5</span>
      </div>
    `;
    card.appendChild(scores);

    if (review.comment) {
      const comment = document.createElement("div");
      comment.className = "review-card__comment";
      comment.textContent = review.comment;
      card.appendChild(comment);
    }

    const aiTag = getReviewTag(review.id);
    if (aiTag) {
      const aiBlock = document.createElement("div");
      aiBlock.className = "review-card__ai";

      const tags = document.createElement("div");
      tags.className = "review-card__ai-tags";
      tags.innerHTML = (aiTag.categories || [])
        .map((c) => `<span class="review-card__ai-tag">${escapeHtml(c)}</span>`)
        .join("");

      const meta = document.createElement("div");
      meta.className = "review-card__ai-meta";
      meta.innerHTML = `
        <span class="${sentimentClass(aiTag.sentiment)} review-card__ai-sentiment">${escapeHtml(sentimentLabel(aiTag.sentiment))}</span>
        <span class="review-card__ai-text">${escapeHtml(aiTag.briefAnalysis || "")}</span>
      `;

      aiBlock.appendChild(tags);
      aiBlock.appendChild(meta);
      card.appendChild(aiBlock);
    }

    root.appendChild(card);
  }
}

async function loadReviews() {
  const [list, summary] = await Promise.all([
    api.get("/api/reviews"),
    api.get("/api/reviews/summary"),
  ]);
  reviews = list || [];
  reviewSummary = summary || null;
  renderReviewSummary();
  renderReviewAiStatus();
  renderReviews();
}

async function updateOrderStatus(orderId, status) {
  setMsg($("orderMsg"), "Güncelleniyor...", null);
  try {
    await api.send("PUT", `/api/orders/${orderId}/status`, { status });
    await refreshAll();
    setMsg($("orderMsg"), `Sipariş #${orderId} → ${status}`, "ok");
  } catch (err) {
    setMsg($("orderMsg"), String(err.message || err), "err");
  }
}

async function refreshOrders() {
  const ords = await api.get("/api/orders");
  orders = ords || [];
  renderOrders();
}

async function refreshAll() {
  const [cats, subs, items, ords] = await Promise.all([
    api.get("/api/categories"),
    api.get("/api/subcategories"),
    api.get("/api/menuitems"),
    api.get("/api/orders"),
  ]);

  categories = cats || [];
  subCategories = subs || [];
  menuItems = items || [];
  orders = ords || [];

  fillCategorySelects();
  fillSubCategorySelects();
  renderCategories();
  renderSubCategories();
  renderMenuItems();
  renderOrders();
}

function setPanelOpenState(isOpen) {
  if (isOpen) document.body.classList.add("panel-open");
  else document.body.classList.remove("panel-open");
}

function openMenuPanel() {
  closeReviewsPanel(false);
  const panel = $("menuPanel");
  panel.hidden = false;
  requestAnimationFrame(() => panel.classList.add("is-open"));
  setPanelOpenState(true);
  $("openMenuPanelBtn").setAttribute("aria-expanded", "true");
}

function closeMenuPanel(updateBody = true) {
  const panel = $("menuPanel");
  panel.classList.remove("is-open");
  $("openMenuPanelBtn").setAttribute("aria-expanded", "false");
  setTimeout(() => {
    if (!panel.classList.contains("is-open")) panel.hidden = true;
    if (updateBody && !$("reviewsPanel").classList.contains("is-open")) setPanelOpenState(false);
  }, 280);
}

function toggleMenuPanel() {
  if ($("menuPanel").classList.contains("is-open")) closeMenuPanel();
  else openMenuPanel();
}

function openReviewsPanel() {
  closeMenuPanel(false);
  const panel = $("reviewsPanel");
  panel.hidden = false;
  requestAnimationFrame(() => panel.classList.add("is-open"));
  setPanelOpenState(true);
  $("openReviewsPanelBtn").setAttribute("aria-expanded", "true");
  loadReviews().catch((err) => setMsg($("reviewMsg"), String(err.message || err), "err"));
}

function closeReviewsPanel(updateBody = true) {
  const panel = $("reviewsPanel");
  panel.classList.remove("is-open");
  $("openReviewsPanelBtn").setAttribute("aria-expanded", "false");
  setTimeout(() => {
    if (!panel.classList.contains("is-open")) panel.hidden = true;
    if (updateBody && !$("menuPanel").classList.contains("is-open")) setPanelOpenState(false);
  }, 280);
}

function toggleReviewsPanel() {
  if ($("reviewsPanel").classList.contains("is-open")) closeReviewsPanel();
  else openReviewsPanel();
}

function wireEvents() {
  $("openMenuPanelBtn").addEventListener("click", toggleMenuPanel);
  $("closeMenuPanelBtn").addEventListener("click", closeMenuPanel);
  $("openReviewsPanelBtn").addEventListener("click", toggleReviewsPanel);
  $("closeReviewsPanelBtn").addEventListener("click", closeReviewsPanel);
  $("reviewSearch")?.addEventListener("input", renderReviews);
  $("reviewAnalyzeBtn")?.addEventListener("click", analyzeReviews);

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if ($("menuPanel").classList.contains("is-open")) closeMenuPanel();
    else if ($("reviewsPanel").classList.contains("is-open")) closeReviewsPanel();
  });

  $("refreshBtn").addEventListener("click", async () => {
    setMsg($("categoryMsg"), "", null);
    setMsg($("subCategoryMsg"), "", null);
    setMsg($("menuItemMsg"), "", null);
    setMsg($("orderMsg"), "", null);
    setMsg($("reviewMsg"), "", null);
    await refreshAll();
    if ($("reviewsPanel").classList.contains("is-open")) {
      try {
        await loadReviews();
      } catch (err) {
        setMsg($("reviewMsg"), String(err.message || err), "err");
      }
    }
  });

  $("categorySearch").addEventListener("input", renderCategories);
  $("subCategorySearch").addEventListener("input", renderSubCategories);
  $("subCategoryFilterCategory").addEventListener("change", renderSubCategories);
  $("menuItemSearch").addEventListener("input", renderMenuItems);
  $("menuItemFilterSubCategory").addEventListener("change", renderMenuItems);
  $("orderSearch").addEventListener("input", renderOrders);
  $("orderFilterStatus").addEventListener("change", renderOrders);

  $("createCategoryForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("categoryName").value.trim();
    if (!name) return;

    setMsg($("categoryMsg"), "Ekleniyor...", null);
    try {
      await api.send("POST", "/api/categories", { name });
      $("categoryName").value = "";
      await refreshAll();
      setMsg($("categoryMsg"), "Kategori eklendi.", "ok");
    } catch (err) {
      setMsg($("categoryMsg"), String(err.message || err), "err");
    }
  });

  $("createSubCategoryForm").addEventListener("submit", async (e) => {
    e.preventDefault();

    const categoryId = Number($("subCategoryCategory").value);
    const name = $("subCategoryName").value.trim();

    if (!categoryId) {
      setMsg($("subCategoryMsg"), "Önce kategori seçmelisin.", "err");
      return;
    }

    if (!name) {
      setMsg($("subCategoryMsg"), "Alt kategori adı zorunlu.", "err");
      return;
    }

    setMsg($("subCategoryMsg"), "Ekleniyor...", null);
    try {
      await api.send("POST", "/api/subcategories", { name, categoryId });
      $("subCategoryName").value = "";
      await refreshAll();
      setMsg($("subCategoryMsg"), "Alt kategori eklendi.", "ok");
    } catch (err) {
      setMsg($("subCategoryMsg"), String(err.message || err), "err");
    }
  });

  $("createMenuItemForm").addEventListener("submit", async (e) => {
    e.preventDefault();

    const subCategoryId = Number($("menuItemSubCategory").value);
    const name = $("menuItemName").value.trim();
    const description = $("menuItemDesc").value.trim();
    const price = Number($("menuItemPrice").value);
    const isActive = $("menuItemActive").checked;

    if (!subCategoryId) {
      setMsg($("menuItemMsg"), "Alt kategori seçmelisin.", "err");
      return;
    }

    if (!name) {
      setMsg($("menuItemMsg"), "Ürün adı zorunlu.", "err");
      return;
    }

    if (Number.isNaN(price) || price < 0) {
      setMsg($("menuItemMsg"), "Fiyat geçersiz.", "err");
      return;
    }

    setMsg($("menuItemMsg"), "Ekleniyor...", null);
    try {
      const created = await api.send("POST", "/api/menuitems", {
        subCategoryId,
        name,
        description: description || null,
        price,
        isActive,
      });

      const imageFile = getImageFile("menuItemImage");
      if (imageFile && created?.id) {
        try {
          await uploadMenuItemImage(created.id, imageFile, $("menuItemMsg"));
        } catch (imageErr) {
          await refreshAll();
          setMsg($("menuItemMsg"), `Ürün eklendi fakat görsel yüklenemedi: ${imageErr.message || imageErr}`, "err");
          return;
        }
      }

      $("menuItemSubCategory").value = "";
      $("menuItemName").value = "";
      $("menuItemDesc").value = "";
      $("menuItemPrice").value = "";
      $("menuItemActive").checked = true;
      resetImageInput("menuItemImage");

      await refreshAll();
      setMsg($("menuItemMsg"), "Ürün eklendi.", "ok");
    } catch (err) {
      setMsg($("menuItemMsg"), String(err.message || err), "err");
    }
  });

  $("editForm").addEventListener("submit", async (e) => {
    if (e.submitter?.value === "cancel") return;
    e.preventDefault();

    const id = Number($("editId").value);
    const subCategoryId = Number($("editSubCategory").value);
    const name = $("editName").value.trim();
    const description = $("editDesc").value.trim();
    const price = Number($("editPrice").value);
    const isActive = $("editActive").checked;

    if (!id) return;

    if (!subCategoryId) {
      setMsg($("editMsg"), "Alt kategori seçmelisin.", "err");
      return;
    }

    if (!name) {
      setMsg($("editMsg"), "Ürün adı zorunlu.", "err");
      return;
    }

    if (Number.isNaN(price) || price < 0) {
      setMsg($("editMsg"), "Fiyat geçersiz.", "err");
      return;
    }

    setMsg($("editMsg"), "Kaydediliyor...", null);
    try {
      await api.send("PUT", `/api/menuitems/${id}`, {
        subCategoryId,
        name,
        description: description || null,
        price,
        isActive,
      });

      const imageFile = getImageFile("editImage");
      if (imageFile) {
        try {
          await uploadMenuItemImage(id, imageFile, $("editMsg"));
        } catch (imageErr) {
          setMsg($("editMsg"), `Bilgiler kaydedildi fakat görsel yüklenemedi: ${imageErr.message || imageErr}`, "err");
          await refreshAll();
          return;
        }
      }

      await refreshAll();
      setMsg($("editMsg"), "Kaydedildi.", "ok");
      $("editDialog").close();
    } catch (err) {
      setMsg($("editMsg"), String(err.message || err), "err");
    }
  });

  $("editRemoveImageBtn").addEventListener("click", async () => {
    const id = Number($("editId").value);
    if (!id) return;

    setMsg($("editMsg"), "Görsel kaldırılıyor...", null);
    try {
      await api.deleteImage(id);
      resetImageInput("editImage");
      updateEditImagePreview(null);
      await refreshAll();
      setMsg($("editMsg"), "Görsel kaldırıldı.", "ok");
    } catch (err) {
      setMsg($("editMsg"), String(err.message || err), "err");
    }
  });

  $("editImage").addEventListener("change", async () => {
    const id = Number($("editId").value);
    const file = getImageFile("editImage");
    if (!id || !file) return;

    try {
      const result = await uploadMenuItemImage(id, file, $("editMsg"));
      updateEditImagePreview({ imageUrl: result?.imageUrl, name: $("editName").value });
      resetImageInput("editImage");
      await refreshAll();
    } catch (err) {
      resetImageInput("editImage");
      setMsg($("editMsg"), String(err.message || err), "err");
    }
  });

  $("menuItemImage").addEventListener("change", () => {
    const file = getImageFile("menuItemImage");
    const validationError = file ? validateImageFile(file) : null;
    if (validationError) {
      resetImageInput("menuItemImage");
      setMsg($("menuItemMsg"), validationError, "err");
    } else {
      setMsg($("menuItemMsg"), file ? "Görsel seçildi. Ürünü ekleyince yüklenecek." : "", null);
    }
  });
}

async function main() {
  wireEvents();
  updateOrderDayLabel();
  try {
    await Promise.all([refreshAll(), loadReviewAiStatus()]);
    setInterval(() => {
      checkOrderDayRollover();
      refreshOrders().catch(() => {});
    }, 10000);
  } catch (e) {
    setMsg($("categoryMsg"), "API'ye bağlanılamadı. Sunucu çalışıyor mu?", "err");
    setMsg($("subCategoryMsg"), String(e.message || e), "err");
    setMsg($("menuItemMsg"), String(e.message || e), "err");
    setMsg($("orderMsg"), String(e.message || e), "err");
  }
}

main();