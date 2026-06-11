const api = {
  async get(url) {
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) {
      const text = await safeText(res);
      const err = new Error(text || `${res.status} ${res.statusText}`);
      err.status = res.status;
      throw err;
    }
    return res.status === 204 ? null : res.json();
  },
  async send(method, url, body) {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const text = await safeText(res);
      const err = new Error(text || `${res.status} ${res.statusText}`);
      err.status = res.status;
      throw err;
    }
    return res.status === 204 ? null : res.json();
  },
};

const $ = (id) => document.getElementById(id);

const CATEGORY_ICONS = {
  içecek: "🥤",
  icecek: "🥤",
  drink: "🥤",
  yemek: "🍽️",
  ana: "🍽️",
  tatlı: "🍰",
  tatli: "🍰",
  dessert: "🍰",
  kahve: "☕",
  coffee: "☕",
  çorba: "🍲",
  corba: "🍲",
  salata: "🥗",
  pizza: "🍕",
  burger: "🍔",
  default: "✨",
};

const CATEGORY_GRADIENTS = [
  "linear-gradient(135deg, #451a03, #78350f)",
  "linear-gradient(135deg, #1e3a2f, #14532d)",
  "linear-gradient(135deg, #312e81, #4338ca)",
  "linear-gradient(135deg, #4a044e, #86198f)",
  "linear-gradient(135deg, #450a0a, #991b1b)",
  "linear-gradient(135deg, #0c4a6e, #0369a1)",
];

let categories = [];
let menuItems = [];
let tables = [];
let cart = new Map();
let activeCategory = "all";
let tableId = null;
let tableName = null;
let lastOrderId = null;
let trackPollTimer = null;
let trackedOrderId = null;

const LAST_ORDER_KEY = "menuOtomasyon_lastOrderId";
const TRACK_POLL_MS = 10000;

const TRACK_STEPS = [
  { key: "beklemede", title: "Sipariş alındı", desc: "Siparişiniz mutfağa iletildi" },
  { key: "hazir", title: "Hazırlanıyor", desc: "Siparişiniz hazırlanıyor" },
  { key: "tamam", title: "Tamamlandı", desc: "Siparişiniz masanıza hazır" },
];

function normalize(s) {
  return (s ?? "").toString().trim().toLocaleLowerCase("tr");
}

function fmtTry(amount) {
  const n = Number(amount);
  if (Number.isNaN(n)) return "₺0,00";
  return new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" }).format(n);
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

async function safeText(res) {
  try {
    return await res.text();
  } catch {
    return `${res.status} ${res.statusText}`;
  }
}

function getCategoryIcon(name) {
  const n = normalize(name);
  for (const [key, icon] of Object.entries(CATEGORY_ICONS)) {
    if (key !== "default" && n.includes(key)) return icon;
  }
  return CATEGORY_ICONS.default;
}

function getCategoryGradient(categoryId) {
  return CATEGORY_GRADIENTS[categoryId % CATEGORY_GRADIENTS.length];
}

function fmtDateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("tr-TR", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function parseOrderFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get("order") ?? params.get("siparis") ?? params.get("siparisNo");
  if (!raw) return null;
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function saveLastOrderId(id) {
  if (!id) return;
  lastOrderId = id;
  try {
    localStorage.setItem(LAST_ORDER_KEY, String(id));
  } catch {
    /* ignore storage errors */
  }
}

function loadLastOrderId() {
  if (lastOrderId) return lastOrderId;
  try {
    const raw = localStorage.getItem(LAST_ORDER_KEY);
    const id = Number(raw);
    if (Number.isInteger(id) && id > 0) {
      lastOrderId = id;
      return id;
    }
  } catch {
    /* ignore storage errors */
  }
  return null;
}

function getStatusStepIndex(status) {
  const s = normalize(status);
  if (s.includes("iptal")) return -1;
  if (s.includes("tamam")) return 2;
  if (s.includes("hazır") || s.includes("hazir")) return 1;
  return 0;
}

function trackStatusBadgeClass(status) {
  const s = normalize(status);
  if (s.includes("beklemede")) return "track-status-badge--pending";
  if (s.includes("hazır") || s.includes("hazir")) return "track-status-badge--preparing";
  if (s.includes("tamam")) return "track-status-badge--done";
  if (s.includes("iptal")) return "track-status-badge--cancel";
  return "";
}

function isOrderActive(status) {
  const s = normalize(status);
  return !s.includes("tamam") && !s.includes("iptal");
}

function setTrackMsg(text, kind) {
  const el = $("trackMsg");
  el.textContent = text || "";
  el.classList.remove("track-msg--ok", "track-msg--err");
  if (kind === "ok") el.classList.add("track-msg--ok");
  if (kind === "err") el.classList.add("track-msg--err");
}

function renderTrackTimeline(status) {
  const timeline = $("trackTimeline");
  timeline.innerHTML = "";

  const s = normalize(status);
  if (s.includes("iptal")) {
    const step = document.createElement("div");
    step.className = "track-step track-step--cancel";
    step.innerHTML = `
      <div class="track-step__dot">!</div>
      <div class="track-step__body">
        <span class="track-step__title">Sipariş iptal edildi</span>
        <span class="track-step__desc">Bu sipariş iptal edilmiştir.</span>
      </div>
    `;
    timeline.appendChild(step);
    return;
  }

  const currentIndex = getStatusStepIndex(status);

  TRACK_STEPS.forEach((step, index) => {
    const el = document.createElement("div");
    let stateClass = "track-step--pending";
    if (index < currentIndex) stateClass = "track-step--done";
    else if (index === currentIndex) stateClass = "track-step--active";

    el.className = `track-step ${stateClass}`;
    el.innerHTML = `
      <div class="track-step__dot">${index < currentIndex ? "✓" : index + 1}</div>
      <div class="track-step__body">
        <span class="track-step__title">${escapeHtml(step.title)}</span>
        <span class="track-step__desc">${escapeHtml(step.desc)}</span>
      </div>
    `;
    timeline.appendChild(el);
  });
}

function renderTrackResult(order) {
  $("trackOrderNo").textContent = `#${order.id}`;
  $("trackTableName").textContent = order.tableName ?? (order.tableId ? `Masa ${order.tableId}` : "—");
  $("trackCreatedAt").textContent = fmtDateTime(order.createdAt);
  $("trackTotal").textContent = fmtTry(order.totalPrice);

  const badge = $("trackStatusBadge");
  badge.textContent = order.status ?? "Beklemede";
  badge.className = `track-status-badge ${trackStatusBadgeClass(order.status)}`.trim();

  renderTrackTimeline(order.status ?? "Beklemede");

  const list = $("trackItems");
  list.innerHTML = "";
  for (const item of order.items ?? []) {
    const li = document.createElement("li");
    li.className = "track-item";
    li.innerHTML = `
      <span class="track-item__name">${escapeHtml(item.menuItemName ?? "Ürün")}</span>
      <span class="track-item__qty">${item.quantity} × ${escapeHtml(fmtTry(item.unitPrice))}</span>
    `;
    list.appendChild(li);
  }

  const noteEl = $("trackNote");
  if (order.note) {
    noteEl.hidden = false;
    noteEl.innerHTML = `<strong>Not:</strong> ${escapeHtml(order.note)}`;
  } else {
    noteEl.hidden = true;
    noteEl.textContent = "";
  }

  $("trackResult").hidden = false;
}

function stopTrackPolling() {
  if (trackPollTimer) {
    clearInterval(trackPollTimer);
    trackPollTimer = null;
  }
}

function startTrackPolling() {
  stopTrackPolling();
  if (!trackedOrderId) return;

  trackPollTimer = setInterval(async () => {
    if ($("trackPanel").hidden || !trackedOrderId) return;
    try {
      const order = await api.get(`/api/orders/${trackedOrderId}`);
      renderTrackResult(order);
      if (!isOrderActive(order.status)) stopTrackPolling();
    } catch {
      /* silent refresh failure */
    }
  }, TRACK_POLL_MS);
}

async function lookupOrder(orderId, { silent = false } = {}) {
  const id = Number(orderId);
  if (!Number.isInteger(id) || id <= 0) {
    setTrackMsg("Geçerli bir sipariş numarası girin.", "err");
    $("trackResult").hidden = true;
    stopTrackPolling();
    trackedOrderId = null;
    return null;
  }

  if (!silent) {
    setTrackMsg("Sorgulanıyor…", null);
    $("trackSubmitBtn").disabled = true;
    $("trackRefreshBtn").disabled = true;
  }

  try {
    const order = await api.get(`/api/orders/${id}`);
    trackedOrderId = id;
    saveLastOrderId(id);
    $("trackOrderInput").value = String(id);
    renderTrackResult(order);
    setTrackMsg("", null);

    if (isOrderActive(order.status)) startTrackPolling();
    else stopTrackPolling();

    return order;
  } catch (err) {
    $("trackResult").hidden = true;
    stopTrackPolling();
    trackedOrderId = null;
    setTrackMsg(err.status === 404 ? "Bu numaraya ait sipariş bulunamadı." : String(err.message || err), "err");
    return null;
  } finally {
    if (!silent) {
      $("trackSubmitBtn").disabled = false;
      $("trackRefreshBtn").disabled = false;
    }
  }
}

function openTrack(orderId = null) {
  closeCart();
  closeReview();
  $("successDialog").close?.();

  const preferredId = orderId ?? loadLastOrderId();
  if (preferredId) $("trackOrderInput").value = String(preferredId);

  $("trackOverlay").hidden = false;
  $("trackPanel").hidden = false;
  $("trackToggle").setAttribute("aria-expanded", "true");
  document.body.style.overflow = "hidden";

  if (preferredId) lookupOrder(preferredId);
  else {
    $("trackResult").hidden = true;
    setTrackMsg("", null);
    stopTrackPolling();
    trackedOrderId = null;
  }
}

function closeTrack() {
  $("trackOverlay").hidden = true;
  $("trackPanel").hidden = true;
  $("trackToggle").setAttribute("aria-expanded", "false");
  stopTrackPolling();
  if ($("cartPanel").hidden && $("reviewPanel").hidden) {
    document.body.style.overflow = "";
  }
}

function showOrderSuccess(result) {
  const orderId = result?.id;
  const merged = Boolean(result?.merged);

  if (merged) {
    $("successText").textContent = tableName
      ? `${tableName} için mevcut siparişinize ürünler eklendi.`
      : "Mevcut siparişinize ürünler eklendi.";
  } else {
    $("successText").textContent = tableName
      ? `${tableName} için siparişiniz mutfağa iletildi. Afiyet olsun!`
      : "Siparişiniz mutfağa iletildi. Afiyet olsun!";
  }

  if (orderId) {
    saveLastOrderId(orderId);
    $("successOrderNoValue").textContent = `#${orderId}`;
    $("successOrderNo").hidden = false;
  } else {
    $("successOrderNo").hidden = true;
  }

  $("successDialog").showModal();
}

function parseTableFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get("table") ?? params.get("masa");
  if (!raw) return null;
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function setTableInfo(id, name) {
  tableId = id;
  tableName = name;

  const sel = $("cartTableSelect");
  const input = $("cartTableInput");
  if (!sel || !input) return;

  if (tables.length > 0) {
    sel.value = id ? String(id) : "";
  } else {
    input.value = id ? String(id) : "";
  }

  updateHeroStats();
}

function fillCartTableSelect() {
  const sel = $("cartTableSelect");
  const input = $("cartTableInput");
  const hint = $("cartTableHint");
  if (!sel || !input) return;

  if (tables.length > 0) {
    sel.hidden = false;
    input.hidden = true;
    sel.innerHTML = "";
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Masa seçin…";
    sel.appendChild(placeholder);

    for (const t of tables) {
      const opt = document.createElement("option");
      opt.value = String(t.id);
      opt.textContent = t.name;
      sel.appendChild(opt);
    }

    hint.textContent = "Siparişinizin doğru masaya gitmesi için masanızı seçin.";
    if (tableId) sel.value = String(tableId);
    return;
  }

  sel.hidden = true;
  input.hidden = false;
  hint.textContent = "Masa numaranızı girin (URL'deki ?table= numarası).";
  if (tableId) input.value = String(tableId);
}

function getTableFromCart() {
  if (tables.length > 0) {
    const id = Number($("cartTableSelect").value);
    if (!id) return null;
    const t = tables.find((x) => x.id === id);
    return t ? { id: t.id, name: t.name } : null;
  }

  const id = Number($("cartTableInput").value);
  if (!Number.isInteger(id) || id <= 0) return null;
  const t = tables.find((x) => x.id === id);
  return { id, name: t?.name ?? `Masa ${id}` };
}

function ensureTable() {
  const selected = getTableFromCart();
  if (!selected) {
    const msg = $("orderMsg");
    msg.textContent = "Lütfen masa numaranızı seçin veya girin.";
    msg.className = "order-msg order-msg--err";
    $("cartTableField")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    return false;
  }

  setTableInfo(selected.id, selected.name);
  return true;
}

function getCartCount() {
  let count = 0;
  for (const qty of cart.values()) count += qty;
  return count;
}

function getCartTotal() {
  let total = 0;
  for (const [itemId, qty] of cart.entries()) {
    const id = Number(itemId);
    const item = menuItems.find((m) => Number(m.id) === id);
    if (item) total += Number(item.price) * qty;
  }
  return total;
}

function getItemQty(itemId) {
  return cart.get(itemId) ?? 0;
}

function updateMenuItemCard(itemId) {
  const card = document.querySelector(`[data-item-id="${String(itemId)}"]`);
  if (!card) return;

  const qty = getItemQty(itemId);

  card.classList.toggle("product-card--in-cart", qty > 0);

  const badge = card.querySelector(".product-card__in-cart-badge");
  if (badge) {
    badge.textContent = `${qty} adet`;
    badge.hidden = qty <= 0;
  }

  const addBtn = card.querySelector(".product-card__add");
  const control = card.querySelector(".product-card__control");
  const qtyValue = card.querySelector(".product-card__control .qty-value");

  if (addBtn) addBtn.hidden = qty > 0;
  if (control) control.hidden = qty <= 0;
  if (qtyValue) qtyValue.textContent = String(qty);
}

function setItemQty(itemId, qty) {
  if (qty <= 0) cart.delete(itemId);
  else cart.set(itemId, qty);
  updateCartUi();
  updateMenuItemCard(itemId);
}

function updateHeroStats() {
  const activeItems = menuItems.filter((m) => m.isActive);
  const activeCatIds = new Set(activeItems.map((m) => m.categoryId));
  const meta = $("heroMeta");

  if (activeItems.length === 0) {
    meta.hidden = true;
    return;
  }

  const parts = [];
  if (tableName) parts.push(tableName);
  parts.push(`${activeCatIds.size} kategori`);
  parts.push(`${activeItems.length} ürün`);
  meta.textContent = parts.join(" · ");
  meta.hidden = false;
}

function updateCartUi() {
  const count = getCartCount();
  const total = getCartTotal();
  const hasItems = count > 0;

  $("cartToggleBadge").textContent = String(count);
  $("cartToggleBadge").hidden = !hasItems;
  $("cartTotal").textContent = fmtTry(total);
  $("cartItemCount").textContent = `${count} ürün`;

  $("cartEmpty").hidden = hasItems;
  $("cartList").hidden = !hasItems;
  $("submitOrderBtn").disabled = !hasItems;

  const list = $("cartList");
  list.innerHTML = "";

  if (!hasItems) return;

  for (const [itemId, qty] of cart.entries()) {
    const id = Number(itemId);
    const item = menuItems.find((m) => Number(m.id) === id);
    if (!item) continue;

    const li = document.createElement("li");
    li.className = "cart-item";

    const visual = document.createElement("div");
    visual.className = "cart-item__visual";
    visual.style.setProperty("--item-gradient", getCategoryGradient(item.categoryId ?? 0));
    visual.textContent = getCategoryIcon(item.categoryName);

    const info = document.createElement("div");
    info.innerHTML = `
      <p class="cart-item__name">${escapeHtml(item.name)}</p>
      <p class="cart-item__price">${escapeHtml(fmtTry(item.price))} × ${qty}</p>
      <p class="cart-item__line">${escapeHtml(fmtTry(item.price * qty))}</p>
    `;

    const controls = document.createElement("div");
    controls.className = "qty-control";
    controls.innerHTML = `
      <button class="qty-btn" type="button" aria-label="Azalt">−</button>
      <span class="qty-value">${qty}</span>
      <button class="qty-btn" type="button" aria-label="Artır">+</button>
    `;

    const [minusBtn, plusBtn] = controls.querySelectorAll(".qty-btn");
    minusBtn.onclick = () => setItemQty(id, qty - 1);
    plusBtn.onclick = () => setItemQty(id, qty + 1);

    const removeBtn = document.createElement("button");
    removeBtn.className = "cart-remove";
    removeBtn.type = "button";
    removeBtn.setAttribute("aria-label", `${item.name} sepetten sil`);
    removeBtn.innerHTML =
      `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">` +
      `<path d="M3 6h18"></path><path d="M8 6V4h8v2"></path>` +
      `<path d="M19 6l-1 14H6L5 6"></path>` +
      `<path d="M10 11v6M14 11v6"></path></svg>`;
    removeBtn.onclick = () => setItemQty(id, 0);

    const actions = document.createElement("div");
    actions.className = "cart-item__actions";
    actions.appendChild(controls);
    actions.appendChild(removeBtn);

    li.appendChild(visual);
    li.appendChild(info);
    li.appendChild(actions);
    list.appendChild(li);
  }
}

function groupMenuItems(items) {
  const groups = new Map();

  for (const item of items) {
    const catId = item.categoryId ?? 0;
    const catName = item.categoryName ?? "Diğer";
    if (!groups.has(catId)) {
      groups.set(catId, { id: catId, name: catName, subCategories: new Map() });
    }
    const group = groups.get(catId);
    const subId = item.subCategoryId ?? 0;
    const subName = item.subCategoryName ?? "";
    if (!group.subCategories.has(subId)) {
      group.subCategories.set(subId, { id: subId, name: subName, items: [] });
    }
    group.subCategories.get(subId).items.push(item);
  }

  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, "tr"));
}

function renderCategoryNav() {
  const track = $("categoryTrack");
  track.innerHTML = "";

  const allBtn = document.createElement("button");
  allBtn.className = `category-pill${activeCategory === "all" ? " category-pill--active" : ""}`;
  allBtn.type = "button";
  allBtn.dataset.category = "all";
  allBtn.innerHTML = `<span class="category-pill__icon" aria-hidden="true">✦</span><span>Tümü</span>`;
  allBtn.onclick = () => selectCategory("all");
  track.appendChild(allBtn);

  const activeCats = new Set(
    menuItems.filter((m) => m.isActive).map((m) => m.categoryId)
  );

  for (const cat of categories.filter((c) => activeCats.has(c.id))) {
    const btn = document.createElement("button");
    btn.className = `category-pill${activeCategory === String(cat.id) ? " category-pill--active" : ""}`;
    btn.type = "button";
    btn.dataset.category = String(cat.id);
    const icon = getCategoryIcon(cat.name);
    btn.innerHTML = `<span class="category-pill__icon" aria-hidden="true">${icon}</span><span>${escapeHtml(cat.name)}</span>`;
    btn.onclick = () => selectCategory(String(cat.id));
    track.appendChild(btn);
  }
}

function selectCategory(id) {
  activeCategory = id;
  renderCategoryNav();
  renderMenu();
  const section = document.querySelector(`[data-section="${id}"]`);
  if (section && id !== "all") {
    section.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function getFilteredItems() {
  const q = normalize($("searchInput").value);
  return menuItems
    .filter((m) => m.isActive)
    .filter((m) => {
      if (activeCategory !== "all" && String(m.categoryId) !== activeCategory) return false;
      if (!q) return true;
      return (
        normalize(m.name).includes(q) ||
        normalize(m.description).includes(q) ||
        normalize(m.categoryName).includes(q) ||
        normalize(m.subCategoryName).includes(q)
      );
    });
}

function renderProductCard(item, index) {
  const card = document.createElement("article");
  card.className = "product-card";
  card.style.animationDelay = `${Math.min(index * 0.05, 0.4)}s`;
  const itemId = Number(item.id);
  card.dataset.itemId = String(itemId);

  const qty = getItemQty(itemId);
  const icon = getCategoryIcon(item.categoryName);
  const gradient = getCategoryGradient(item.categoryId ?? 0);

  if (qty > 0) card.classList.add("product-card--in-cart");

  const visual = document.createElement("div");
  visual.className = "product-card__visual";
  visual.style.setProperty("--card-gradient", gradient);

  const visualContent = item.imageUrl
    ? `<img class="product-card__img" src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.name)}" loading="lazy" />`
    : `<div class="product-card__pattern" aria-hidden="true"></div>
       <span class="product-card__emoji" aria-hidden="true">${icon}</span>`;

  visual.innerHTML = `
    ${visualContent}
    ${item.subCategoryName ? `<span class="product-card__tag">${escapeHtml(item.subCategoryName)}</span>` : ""}
    <span class="product-card__in-cart-badge" ${qty > 0 ? "" : "hidden"}>${qty} adet</span>
  `;

  const body = document.createElement("div");
  body.className = "product-card__body";
  body.innerHTML = `
    <h3 class="product-card__name">${escapeHtml(item.name)}</h3>
    ${item.description ? `<p class="product-card__desc">${escapeHtml(item.description)}</p>` : ""}
  `;

  const footer = document.createElement("div");
  footer.className = "product-card__footer";

  const price = document.createElement("div");
  price.className = "product-card__price";
  price.innerHTML = `<small>Fiyat</small>${escapeHtml(fmtTry(item.price))}`;

  const actions = document.createElement("div");
  actions.className = "product-card__actions";

  const addBtn = document.createElement("button");
  addBtn.className = "qty-btn qty-btn--add product-card__add";
  addBtn.type = "button";
  addBtn.setAttribute("aria-label", `${item.name} ekle`);
  addBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M12 5v14M5 12h14"></path></svg><span>Ekle</span>`;
    addBtn.onclick = () => setItemQty(itemId, 1);
  addBtn.hidden = qty > 0;

  const control = document.createElement("div");
  control.className = "qty-control product-card__control";
  control.innerHTML = `
    <button class="qty-btn" type="button" aria-label="Azalt">−</button>
    <span class="qty-value">${qty}</span>
    <button class="qty-btn" type="button" aria-label="Artır">+</button>
  `;
  const [minusBtn, plusBtn] = control.querySelectorAll(".qty-btn");
  minusBtn.onclick = () => setItemQty(itemId, getItemQty(itemId) - 1);
  plusBtn.onclick = () => setItemQty(itemId, getItemQty(itemId) + 1);
  control.hidden = qty <= 0;

  actions.appendChild(addBtn);
  actions.appendChild(control);

  footer.appendChild(price);
  footer.appendChild(actions);
  card.appendChild(visual);
  card.appendChild(body);
  card.appendChild(footer);
  return card;
}

function renderMenu() {
  const content = $("menuContent");
  const filtered = getFilteredItems();
  content.innerHTML = "";

  if (filtered.length === 0) {
    showEmpty();
    return;
  }

  showMenuContent();

  const groups = groupMenuItems(filtered);
  let cardIndex = 0;

  for (const group of groups) {
    const section = document.createElement("section");
    section.className = "menu-section";
    section.dataset.section = String(group.id);

    const itemCount = [...group.subCategories.values()].reduce(
      (sum, sc) => sum + sc.items.length,
      0
    );

    const icon = getCategoryIcon(group.name);
    const gradient = getCategoryGradient(group.id);

    const header = document.createElement("div");
    header.className = "menu-section__header";
    header.innerHTML = `
      <div class="menu-section__icon" style="--section-gradient: ${gradient}">${icon}</div>
      <div class="menu-section__meta">
        <h2 class="menu-section__title">${escapeHtml(group.name)}</h2>
        <p class="menu-section__count">${itemCount} ürün</p>
      </div>
      <div class="menu-section__line" aria-hidden="true"></div>
    `;
    section.appendChild(header);

    for (const sub of [...group.subCategories.values()].sort((a, b) =>
      a.name.localeCompare(b.name, "tr")
    )) {
      if (sub.name) {
        const subEl = document.createElement("div");
        subEl.className = "subsection";
        subEl.innerHTML = `<h3 class="subsection__title">${escapeHtml(sub.name)}</h3>`;

        const grid = document.createElement("div");
        grid.className = "product-grid";
        for (const item of sub.items.sort((a, b) => a.name.localeCompare(b.name, "tr"))) {
          grid.appendChild(renderProductCard(item, cardIndex++));
        }
        subEl.appendChild(grid);
        section.appendChild(subEl);
      } else {
        const grid = document.createElement("div");
        grid.className = "product-grid";
        for (const item of sub.items.sort((a, b) => a.name.localeCompare(b.name, "tr"))) {
          grid.appendChild(renderProductCard(item, cardIndex++));
        }
        section.appendChild(grid);
      }
    }

    content.appendChild(section);
  }
}

function setView(view) {
  $("loadingState").hidden = view !== "loading";
  $("errorState").hidden = view !== "error";
  $("emptyState").hidden = view !== "empty";
  $("menuContent").hidden = view !== "menu";
}

let reviewScores = {
  restaurant: 0,
  service: 0,
  food: 0,
};

function renderStarsHtml(score, max = 5) {
  let html = "";
  for (let i = 1; i <= max; i++) {
    html += `<span class="${i <= Math.round(score) ? "" : "star--dim"}">★</span>`;
  }
  return html;
}

function initStarRatings() {
  document.querySelectorAll(".rating-row").forEach((row) => {
    const field = row.dataset.field;
    const stars = row.querySelectorAll(".star-rating__btn");

    stars.forEach((btn) => {
      btn.addEventListener("click", () => {
        const value = Number(btn.dataset.value);
        reviewScores[field] = value;
        updateStarRow(row, value);
      });

      btn.addEventListener("mouseenter", () => {
        highlightStars(stars, Number(btn.dataset.value));
      });

      btn.addEventListener("mouseleave", () => {
        highlightStars(stars, reviewScores[field] || 0);
      });
    });
  });
}

function highlightStars(stars, upTo) {
  stars.forEach((btn) => {
    const val = Number(btn.dataset.value);
    btn.classList.toggle("star-rating__btn--active", val <= upTo);
    btn.classList.toggle("star-rating__btn--hover", val <= upTo);
  });
}

function updateStarRow(row, value) {
  const stars = row.querySelectorAll(".star-rating__btn");
  highlightStars(stars, value);
}

function resetReviewForm() {
  reviewScores = { restaurant: 0, service: 0, food: 0 };
  document.querySelectorAll(".rating-row").forEach((row) => updateStarRow(row, 0));
  $("reviewComment").value = "";
  setReviewMsg("", null);
}

function setReviewMsg(text, kind) {
  const el = $("reviewMsg");
  el.textContent = text || "";
  el.classList.remove("review-msg--ok", "review-msg--err");
  if (kind === "ok") el.classList.add("review-msg--ok");
  if (kind === "err") el.classList.add("review-msg--err");
}

async function loadReviewSummary() {
  try {
    const summary = await api.get("/api/reviews/summary");
    const section = $("ratingSummary");

    if (!summary || summary.totalCount === 0) {
      section.hidden = true;
      return;
    }

    $("ratingOverallAvg").textContent = String(summary.overallAverage).replace(".", ",");
    $("ratingSummaryStars").innerHTML = renderStarsHtml(summary.overallAverage);
    $("ratingSummaryCount").textContent =
      summary.totalCount === 1 ? "1 değerlendirme" : `${summary.totalCount} değerlendirme`;
    section.hidden = false;
  } catch {
    $("ratingSummary").hidden = true;
  }
}

function openReview() {
  closeCart();
  closeTrack();
  loadReviewSummary();
  $("reviewOverlay").hidden = false;
  $("reviewPanel").hidden = false;
  $("reviewToggle").setAttribute("aria-expanded", "true");
  document.body.style.overflow = "hidden";
}

function closeReview() {
  $("reviewOverlay").hidden = true;
  $("reviewPanel").hidden = true;
  $("reviewToggle").setAttribute("aria-expanded", "false");
  if ($("cartPanel").hidden && $("trackPanel").hidden) document.body.style.overflow = "";
}

async function submitReview(e) {
  e.preventDefault();

  if (!reviewScores.restaurant || !reviewScores.service || !reviewScores.food) {
    setReviewMsg("Lütfen tüm kategoriler için puan verin.", "err");
    return;
  }

  const btn = $("submitReviewBtn");
  btn.disabled = true;
  setReviewMsg("Gönderiliyor…", null);

  try {
    await api.send("POST", "/api/reviews", {
      restaurantScore: reviewScores.restaurant,
      serviceScore: reviewScores.service,
      foodScore: reviewScores.food,
      comment: $("reviewComment").value.trim() || null,
      tableId: tableId || null,
    });

    resetReviewForm();
    setReviewMsg("Teşekkürler! Değerlendirmeniz alındı.", "ok");
    await loadReviewSummary();
  } catch (err) {
    setReviewMsg(String(err.message || err), "err");
  } finally {
    btn.disabled = false;
  }
}

function showLoading() {
  setView("loading");
}

function showError(message) {
  setView("error");
  $("errorText").textContent = message;
}

function showEmpty() {
  setView("empty");
}

function showMenuContent() {
  setView("menu");
}

function openCart() {
  closeReview();
  closeTrack();
  fillCartTableSelect();
  $("cartOverlay").hidden = false;
  $("cartPanel").hidden = false;
  $("cartToggle").setAttribute("aria-expanded", "true");
  document.body.style.overflow = "hidden";
}

function closeCart() {
  $("cartOverlay").hidden = true;
  $("cartPanel").hidden = true;
  $("cartToggle").setAttribute("aria-expanded", "false");
  if ($("reviewPanel").hidden && $("trackPanel").hidden) document.body.style.overflow = "";
}

async function submitOrder() {
  const msg = $("orderMsg");
  msg.textContent = "";
  msg.className = "order-msg";

  if (getCartCount() === 0) return;
  if (!ensureTable()) return;

  const btn = $("submitOrderBtn");
  btn.disabled = true;
  msg.textContent = "Sipariş gönderiliyor…";

  try {
    const items = [...cart.entries()].map(([menuItemId, quantity]) => ({
      menuItemId,
      quantity,
    }));

    const note = $("orderNote").value.trim();

    const result = await api.send("POST", "/api/orders", {
      tableId,
      customerName: null,
      note: note || null,
      items,
    });

    cart.clear();
    $("orderNote").value = "";
    updateCartUi();
    renderMenu();
    closeCart();

    showOrderSuccess(result);
  } catch (e) {
    msg.textContent = String(e.message || e);
    msg.className = "order-msg order-msg--err";
    btn.disabled = getCartCount() === 0;
  }
}

async function loadData() {
  showLoading();
  try {
    const [cats, items, tbls] = await Promise.all([
      api.get("/api/categories"),
      api.get("/api/menuitems"),
      api.get("/api/tables").catch(() => []),
    ]);

    categories = cats || [];
    menuItems = (items || []).map((m) => ({
      ...m,
      id: Number(m.id),
      categoryId: Number(m.categoryId),
      subCategoryId: Number(m.subCategoryId),
      price: Number(m.price),
    }));
    tables = tbls || [];

    const urlTableId = parseTableFromUrl();
    const urlOrderId = parseOrderFromUrl();
    fillCartTableSelect();

    if (urlTableId) {
      const table = tables.find((t) => t.id === urlTableId);
      setTableInfo(urlTableId, table?.name ?? `Masa ${urlTableId}`);
    }

    loadLastOrderId();

    showMenuContent();
    updateHeroStats();
    renderCategoryNav();
    renderMenu();
    updateCartUi();

    if (urlOrderId) openTrack(urlOrderId);
  } catch (e) {
    showError("Menü yüklenemedi. Lütfen bağlantınızı kontrol edip tekrar deneyin.");
  }
}

function wireEvents() {
  $("searchInput").addEventListener("input", () => {
    renderMenu();
  });

  $("cartTableSelect").addEventListener("change", () => {
    const id = Number($("cartTableSelect").value);
    const t = tables.find((x) => x.id === id);
    if (t) setTableInfo(t.id, t.name);
    else {
      tableId = null;
      tableName = null;
    }
  });

  $("cartTableInput").addEventListener("input", () => {
    const id = Number($("cartTableInput").value);
    if (Number.isInteger(id) && id > 0) {
      const t = tables.find((x) => x.id === id);
      setTableInfo(id, t?.name ?? `Masa ${id}`);
    } else {
      tableId = null;
      tableName = null;
    }
  });

  $("cartToggle").addEventListener("click", openCart);
  $("trackToggle").addEventListener("click", () => openTrack());
  $("closeTrackBtn").addEventListener("click", closeTrack);
  $("trackOverlay").addEventListener("click", closeTrack);
  $("trackForm").addEventListener("submit", (e) => {
    e.preventDefault();
    lookupOrder($("trackOrderInput").value.trim());
  });
  $("trackRefreshBtn").addEventListener("click", () => {
    if (trackedOrderId) lookupOrder(trackedOrderId);
    else lookupOrder($("trackOrderInput").value.trim());
  });
  $("reviewToggle").addEventListener("click", openReview);
  $("closeReviewBtn").addEventListener("click", closeReview);
  $("reviewOverlay").addEventListener("click", closeReview);
  $("closeCartBtn").addEventListener("click", closeCart);
  $("cartOverlay").addEventListener("click", closeCart);

  $("submitOrderBtn").addEventListener("click", submitOrder);
  $("reviewForm").addEventListener("submit", submitReview);
  $("retryBtn").addEventListener("click", loadData);
  $("successCloseBtn").addEventListener("click", () => $("successDialog").close());
  $("successTrackBtn").addEventListener("click", () => {
    const id = lastOrderId ?? Number($("successOrderNoValue").textContent.replace("#", ""));
    openTrack(id || null);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!$("reviewPanel").hidden) closeReview();
    else if (!$("trackPanel").hidden) closeTrack();
    else if (!$("cartPanel").hidden) closeCart();
  });
}

loadData();
initStarRatings();
wireEvents();
