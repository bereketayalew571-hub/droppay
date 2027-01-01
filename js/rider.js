const DROPPAY_API_BASE = String(
  window.DROPPAY_API_BASE ||
    (window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1"
      ? "http://localhost:4000"
      : "")
).replace(/\/+$/, "");

async function syncRiderStatusToBackend(orderId, payload, options = {}) {
  const clientActionId =
    options.clientActionId ||
    "act_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);

  const requestBody = {
    ...payload,
    clientActionId
  };

  const url = `${DROPPAY_API_BASE}/api/orders/${encodeURIComponent(orderId)}/rider-status`;

  try {
    const res =
      typeof apiFetch === "function"
        ? await apiFetch(url, {
            role: "rider",
            method: "POST",
            headers: {
              "X-Client-Action-Id": clientActionId
            },
            body: requestBody
          })
        : await fetch(url, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Client-Action-Id": clientActionId
            },
            body: JSON.stringify(requestBody)
          });

    let data = null;
    try {
      data = await res.json();
    } catch (_) {
      data = null;
    }

    const shouldQueue =
      !res.ok && (res.status === 408 || res.status === 429 || res.status >= 500);

    if (shouldQueue && window.DropPaySyncQueue?.enqueue) {
      window.DropPaySyncQueue.enqueue({
        url,
        method: "POST",
        headers: {
          role: "rider",
          "X-Client-Action-Id": clientActionId
        },
        body: requestBody,
        clientActionId
      });
      return { ok: false, queued: true, status: res.status, data };
    }

    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    if (window.DropPaySyncQueue?.enqueue) {
      window.DropPaySyncQueue.enqueue({
        url,
        method: "POST",
        headers: {
          role: "rider",
          "X-Client-Action-Id": clientActionId
        },
        body: requestBody,
        clientActionId
      });
      return { ok: false, offline: true, queued: true, error: err };
    }
    return { ok: false, offline: true, error: err };
  }
}

(function () {
  const ORDERS_KEY = "droppay_orders";
  const RIDERS_KEY = "droppay_riders";
  const SESSION_KEY = "droppay_rider_session";
  const MERCHANTS_KEY = "droppay_merchants";
  const PRODUCTS_KEY = "droppay_products";

  const COLOR_HEX_MAP = {
    black: "#111827",
    ጥቁር: "#111827",
    white: "#f8fafc",
    whait: "#f8fafc",
    ነጭ: "#f8fafc",
    grey: "#6b7280",
    gray: "#6b7280",
    ግራጫ: "#6b7280",
    red: "#dc2626",
    ቀይ: "#dc2626",
    blue: "#2563eb",
    ሰማያዊ: "#2563eb",
    navy: "#1e3a8a",
    green: "#16a34a",
    አረንጓዴ: "#16a34a",
    olive: "#4d7c0f",
    yellow: "#eab308",
    ቢጫ: "#eab308",
    orange: "#ea580c",
    ብርቱካናማ: "#ea580c",
    brown: "#78350f",
    ቡናማ: "#78350f",
    beige: "#d6c7b2",
    pink: "#db2777",
    ሮዝ: "#db2777",
    purple: "#7c3aed",
    ሐምራዊ: "#7c3aed"
  };

  const loginSection = document.getElementById("riderLoginSection");
  const dashboardSection = document.getElementById("riderDashboardSection");
  const logoutBtn = document.getElementById("riderLogoutBtn");
  const loginForm = document.getElementById("riderLoginForm");
  const phoneInput = document.getElementById("riderPhone");
  const pinInput = document.getElementById("riderPin");
  const togglePinBtn = document.getElementById("toggleRiderPin");
  const loginError = document.getElementById("riderLoginError");

  const riderNameTitle = document.getElementById("riderNameTitle");
  const filterSelect = document.getElementById("riderStatusFilter");
  const statActive = document.getElementById("statRiderActive");
  const statDelivered = document.getElementById("statRiderDelivered");
  const statCod = document.getElementById("statRiderCod");
  const container = document.getElementById("riderOrdersContainer");

  const DEFAULT_RIDERS = [
    { id: "rider_1", name: "Dawit Delivery", phone: "0911223344", pin: "1234", active: true }
  ];

  const STAGE_RANK = {
    pending: 0,
    confirmed: 1,
    preparing: 2,
    picked_up: 3,
    out_for_delivery: 4,
    delivered: 5
  };

  let isPollingBackend = false;
  const inFlightActionKeys = new Set();

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed ?? fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {}
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function ensureSyncBanner() {
    if (!dashboardSection) return null;
    let banner = document.getElementById("riderSyncBanner");
    if (!banner) {
      banner = document.createElement("div");
      banner.id = "riderSyncBanner";
      banner.style.cssText =
        "display:none; align-items:center; justify-content:space-between; gap:10px; padding:10px 14px; margin-bottom:14px; border-radius:8px; border:1px solid #f59e0b; background:#fffbeb; color:#92400e; font-size:0.9rem;";
      banner.innerHTML = `
        <span id="riderSyncBannerText"></span>
        <button type="button" id="riderRetrySyncBtn" class="btn-copy">Retry Now</button>
      `;
      dashboardSection.insertBefore(banner, dashboardSection.firstChild);

      const retryBtn = banner.querySelector("#riderRetrySyncBtn");
      retryBtn?.addEventListener("click", async () => {
        retryBtn.disabled = true;
        retryBtn.textContent = "Retrying...";
        try {
          if (window.DropPaySyncQueue?.flush) {
            await window.DropPaySyncQueue.flush();
          }
          await refreshRiderOrdersFromBackend();
        } finally {
          retryBtn.disabled = false;
          retryBtn.textContent = "Retry Now";
          updateSyncBanner();
        }
      });
    }
    return banner;
  }

  function updateSyncBanner() {
    const banner = ensureSyncBanner();
    if (!banner) return;
    const textEl = banner.querySelector("#riderSyncBannerText");
    const pending = window.DropPaySyncQueue?.getPendingCount
      ? window.DropPaySyncQueue.getPendingCount()
      : 0;
    const isOffline = navigator.onLine === false;

    if (!isOffline && pending === 0) {
      banner.style.display = "none";
      return;
    }

    banner.style.display = "flex";
    if (isOffline && pending > 0) {
      textEl.textContent = `Offline — ${pending} update(s) queued and will auto-retry when connected.`;
    } else if (isOffline) {
      textEl.textContent = "Weak / no connection — showing cached orders.";
    } else {
      textEl.textContent = `Pending sync: ${pending} update(s) retrying automatically...`;
    }
  }

  function resolveColorHex(colorName) {
    const key = String(colorName || "").trim().toLowerCase();
    if (COLOR_HEX_MAP[key]) return COLOR_HEX_MAP[key];
    if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(key)) return key;
    return "#64748b";
  }

  function buildColorDotHtml(colorName) {
    const color = String(colorName || "").trim();
    if (!color) return "";
    const hex = resolveColorHex(color);
    const isLight = hex.toLowerCase() === "#f8fafc" || hex.toLowerCase() === "#eab308";
    return `
      <span style="display:inline-flex; align-items:center; gap:5px; color:#334155;">
        <span aria-hidden="true" style="width:10px; height:10px; border-radius:999px; background:${hex}; border:1px solid ${isLight ? "#94a3b8" : "rgba(15,23,42,0.25)"}; display:inline-block; flex-shrink:0;"></span>
        <strong>${escapeHtml(color)}</strong>
      </span>
    `;
  }

  function openPhotoLightbox(src, title) {
    if (!src) return;
    const overlay = document.createElement("div");
    overlay.style.cssText =
      "position:fixed;inset:0;background:rgba(15,23,42,0.82);display:flex;flex-direction:column;align-items:center;justify-content:center;z-index:9999;padding:18px;gap:10px;";
    overlay.innerHTML = `
      <img src="${escapeHtml(src)}" alt="${escapeHtml(title || "Order item")}" style="max-width:92vw;max-height:82vh;border-radius:10px;background:#fff;box-shadow:0 12px 32px rgba(0,0,0,0.35);" />
      <span style="color:#f8fafc;font-size:0.9rem;">${escapeHtml(title || "Click anywhere to close")}</span>
    `;
    overlay.addEventListener("click", () => overlay.remove());
    document.body.appendChild(overlay);
  }

  function cleanPhone(raw) {
    const digits = String(raw || "").replace(/\D/g, "");
    if (digits.startsWith("251") && digits.length === 12) return "0" + digits.slice(3);
    return digits;
  }

  function getRiders() {
    const stored = readJson(RIDERS_KEY, null);
    if (Array.isArray(stored) && stored.length) return stored;
    writeJson(RIDERS_KEY, DEFAULT_RIDERS);
    return DEFAULT_RIDERS;
  }

  function getOrders() {
    const parsed = readJson(ORDERS_KEY, []);
    return Array.isArray(parsed) ? parsed : [];
  }

  function saveOrders(list) {
    writeJson(ORDERS_KEY, list);
  }

  function getMerchantsMap() {
    const list = readJson(MERCHANTS_KEY, []);
    return new Map((Array.isArray(list) ? list : []).map((m) => [String(m.id), m]));
  }

  function getProductsMap() {
    const stored = readJson(PRODUCTS_KEY, null);
    const list =
      Array.isArray(stored) && stored.length
        ? stored
        : Array.isArray(window.DROPPAY_PRODUCTS)
          ? window.DROPPAY_PRODUCTS
          : [];
    return new Map(list.map((p) => [String(p.id), p]));
  }

  function getOrderMedia(order, productMap) {
    const prod =
      order && order.productId && productMap
        ? productMap.get(String(order.productId))
        : null;
    const color = String((order && (order.color || order.selectedColor)) || "").trim();

    let image = (order && (order.productImage || order.image)) || "";
    if (!image && prod) {
      const images = Array.isArray(prod.images) ? prod.images.filter(Boolean) : [];
      const variants = Array.isArray(prod.variants) ? prod.variants : [];
      if (color) {
        const matched = variants.find(
          (v) => String(v?.color || "").trim().toLowerCase() === color.toLowerCase()
        );
        const idx = Number(matched?.imageIndex);
        if (Number.isInteger(idx) && images[idx]) {
          image = images[idx];
        }
      }
      if (!image) image = images[0] || prod.image || "";
    }

    return { color, image };
  }

  function getSession() {
    return readJson(SESSION_KEY, null);
  }

  function getDeliveryStage(order) {
    if (order.deliveryStatus) return order.deliveryStatus;
    const s = String(order.status || "").toLowerCase();
    if (s === "delivered") return "delivered";
    if (s.includes("out for") || s === "dispatched") return "out_for_delivery";
    if (s.includes("picked up")) return "picked_up";
    if (s.includes("prepar")) return "preparing";
    if (s.includes("confirm") && !s.includes("pending")) return "confirmed";
    return "pending";
  }

  function compressImageFile(file, maxWidth = 800, quality = 0.72) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Failed to read file."));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("Invalid image file."));
        img.onload = () => {
          const scale = img.width > maxWidth ? maxWidth / img.width : 1;
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL("image/jpeg", quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  async function tryBackendRiderLogin(phone, pin) {
    const endpoints = [
      `${DROPPAY_API_BASE}/api/auth/rider/login`,
      `${DROPPAY_API_BASE}/api/rider/login`
    ];
    for (const url of endpoints) {
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone, pin })
        });
        if (!res.ok) continue;
        const data = await res.json().catch(() => null);
        const rider = (data && (data.rider || data.user)) || data;
        if (rider && (rider.id || rider.phone)) {
          if (data && data.token && typeof window.setDropPaySessionToken === "function") {
            window.setDropPaySessionToken("rider", data.token, true);
          } else if (data && data.token) {
            try {
              localStorage.setItem("droppay_rider_token", data.token);
            } catch (_) {}
          }
          return rider;
        }
      } catch (_) {}
    }
    return null;
  }

  async function fetchOrdersFromBackend() {
    const endpoints = [
      `${DROPPAY_API_BASE}/api/rider/orders`,
      `${DROPPAY_API_BASE}/api/orders`
    ];

    for (const url of endpoints) {
      try {
        const res =
          typeof apiFetch === "function"
            ? await apiFetch(url, { role: "rider", method: "GET" })
            : await fetch(url);
        if (!res.ok) continue;
        const data = await res.json().catch(() => null);
        const list = Array.isArray(data)
          ? data
          : Array.isArray(data?.orders)
            ? data.orders
            : null;
        if (list) return list;
      } catch (_) {
        // Fallback to next endpoint or localStorage
      }
    }
    return null;
  }

  async function refreshRiderOrdersFromBackend() {
    const rider = getSession();
    if (!rider || isPollingBackend) return;

    const active = document.activeElement;
    if (active && active.matches("input, select, textarea")) return;

    isPollingBackend = true;
    try {
      const remoteOrders = await fetchOrdersFromBackend();
      if (!Array.isArray(remoteOrders)) {
        renderDashboard(rider);
        return;
      }

      const localOrders = getOrders();
      const localById = new Map(
        localOrders.map((o) => [String(o.orderId || o.id || ""), o])
      );

      // Server is authoritative for assigned orders; keep only local pendingSync items
      const mergedById = new Map();
      remoteOrders.forEach((remote) => {
        if (!remote) return;
        const key = String(remote.orderId || remote.id || "").trim();
        if (!key) return;
        const prev = localById.get(key) || {};
        mergedById.set(key, { ...prev, ...remote, orderId: remote.orderId || key });
      });

      localOrders.forEach((local) => {
        if (!local || !local.pendingSync) return;
        const key = String(local.orderId || local.id || "").trim();
        if (key && !mergedById.has(key)) {
          mergedById.set(key, local);
        }
      });

      const merged = Array.from(mergedById.values());
      window.DROPPAY_ORDERS = merged;
      saveOrders(merged);
      renderDashboard(rider);
    } finally {
      isPollingBackend = false;
      updateSyncBanner();
    }
  }

  if (togglePinBtn && pinInput) {
    togglePinBtn.addEventListener("click", () => {
      const hidden = pinInput.type === "password";
      pinInput.type = hidden ? "text" : "password";
      togglePinBtn.textContent = hidden ? "Hide" : "Show";
    });
  }

  if (loginForm) {
    loginForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const phone = cleanPhone(phoneInput.value);
      const pin = pinInput.value.trim();

      let match = await tryBackendRiderLogin(phone, pin);
      if (!match) {
        match = getRiders().find(
          (r) =>
            cleanPhone(r.phone) === phone &&
            String(r.pin) === pin &&
            r.active !== false
        );
      }

      if (!match) {
        if (loginError) loginError.textContent = "Invalid rider phone or PIN.";
        return;
      }

      if (loginError) loginError.textContent = "";
      writeJson(SESSION_KEY, match);
      renderApp();
      await refreshRiderOrdersFromBackend();
    });
  }

  if (logoutBtn) {
    logoutBtn.addEventListener("click", () => {
      window.__riderAutoRefresh?.stop?.();
      localStorage.removeItem(SESSION_KEY);
      renderApp();
    });
  }

  if (filterSelect) {
    filterSelect.addEventListener("change", () => {
      const rider = getSession();
      if (rider) renderDashboard(rider);
    });
  }

  function appendHistory(order, rider, statusLabel, note) {
    const prev = Array.isArray(order.statusHistory) ? order.statusHistory : [];
    return [
      ...prev,
      {
        status: statusLabel,
        by: rider ? rider.name : "Rider",
        role: "rider",
        note: note || "",
        at: new Date().toISOString()
      }
    ];
  }

  async function updateOrderGroup(orderIds, updatesBuilder, syncMeta = null) {
    const rider = getSession();
    const orders = getOrders();
    const idSet = new Set(orderIds.map((x) => String(x)));
    const snapshots = [];

    orders.forEach((o, i) => {
      const key = String(o.orderId || o.id || "");
      if (idSet.has(key)) {
        const patch = typeof updatesBuilder === "function" ? updatesBuilder(o) : updatesBuilder;
        const merged = { ...o, ...patch, orderId: o.orderId || key };
        orders[i] = merged;
        snapshots.push(merged);
      }
    });

    saveOrders(orders);
    if (rider) renderDashboard(rider);

    if (!syncMeta) return;

    let anyQueued = false;

    for (const order of snapshots) {
      const key = String(order.orderId || order.id || "");
      const clientActionId =
        "act_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);

      const res = await syncRiderStatusToBackend(
        key,
        {
          status: syncMeta.status ?? order.status,
          deliveryStatus: syncMeta.deliveryStatus ?? order.deliveryStatus,
          note: syncMeta.note ?? order.deliveryNote ?? "",
          proofImage:
            syncMeta.proofImage !== undefined ? syncMeta.proofImage : order.proofImage,
          riderName: rider ? rider.name : "Rider",
          orderSnapshot: order
        },
        { clientActionId }
      );

      if (res.queued) anyQueued = true;

      if (res.ok && res.data && res.data.order) {
        const latestOrders = getOrders();
        const idx = latestOrders.findIndex(
          (item) => String(item.orderId || item.id || "") === key
        );
        if (idx !== -1) {
          latestOrders[idx] = { ...latestOrders[idx], ...res.data.order, pendingSync: false };
          saveOrders(latestOrders);
        }
      }
    }

    const currentRider = getSession();
    if (currentRider) renderDashboard(currentRider);
    updateSyncBanner();

    if (anyQueued) {
      console.info("Rider action queued for auto-retry.");
    }
  }

  function setGroupButtonsBusy(containerEl, idsAttr, busy) {
    if (!containerEl || !idsAttr) return;
    containerEl
      .querySelectorAll(`.btn-rider-action[data-ids="${CSS.escape(idsAttr)}"]`)
      .forEach((b) => {
        b.disabled = busy;
      });
  }

  if (container) {
    container.addEventListener("change", async (e) => {
      const fileInput = e.target.closest(".rider-proof-input");
      if (!fileInput) return;
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;

      if (!file.type.startsWith("image/")) {
        alert("Please select a valid image file.");
        fileInput.value = "";
        return;
      }

      const ids = (fileInput.getAttribute("data-ids") || "").split(",").filter(Boolean);
      if (!ids.length) return;

      try {
        const compressed = await compressImageFile(file, 800, 0.72);
        const rider = getSession();
        const now = new Date().toISOString();
        await updateOrderGroup(
          ids,
          (o) => ({
            proofImage: compressed,
            proofUploadedAt: now,
            statusHistory: appendHistory(o, rider, "Receipt Uploaded", "Payment proof attached")
          }),
          {
            note: "Payment proof attached",
            proofImage: compressed
          }
        );
      } catch (err) {
        alert(err.message || "Could not process receipt photo.");
      }
    });

    container.addEventListener("click", async (e) => {
      const thumb = e.target.closest(".rider-item-thumb");
      if (thumb) {
        openPhotoLightbox(
          thumb.getAttribute("data-full-src"),
          thumb.getAttribute("data-title")
        );
        return;
      }

      const removeProofBtn = e.target.closest(".btn-remove-proof");
      if (removeProofBtn) {
        const idsAttr = removeProofBtn.getAttribute("data-ids") || "";
        const ids = idsAttr.split(",").filter(Boolean);
        if (!ids.length) return;
        removeProofBtn.disabled = true;
        try {
          await updateOrderGroup(
            ids,
            { proofImage: "", proofUploadedAt: null },
            { proofImage: "", note: "Payment proof removed" }
          );
        } finally {
          removeProofBtn.disabled = false;
        }
        return;
      }

      const btn = e.target.closest(".btn-rider-action");
      if (!btn || btn.disabled) return;
      const action = btn.getAttribute("data-action");
      const idsAttr = btn.getAttribute("data-ids") || "";
      const ids = idsAttr.split(",").filter(Boolean);
      if (!ids.length) return;

      const lockKey = `${action}:${idsAttr}`;
      if (inFlightActionKeys.has(lockKey)) return;

      const rider = getSession();
      const now = new Date().toISOString();

      let reason = "";
      if (action === "failed") {
        const rawReason = window.prompt(
          "Reason for failed delivery (required — e.g. phone off, wrong address):"
        );
        if (rawReason === null) return;
        reason = rawReason.trim();
        if (!reason) {
          alert("Please enter a reason before marking delivery as failed.");
          return;
        }
      }

      inFlightActionKeys.add(lockKey);
      setGroupButtonsBusy(container, idsAttr, true);
      const prevLabel = btn.textContent;
      btn.textContent = "Saving...";

      try {
        if (action === "pickup") {
          await updateOrderGroup(
            ids,
            (o) => ({
              status: "Picked Up by Rider",
              deliveryStatus: "picked_up",
              pickedUpAt: now,
              statusHistory: appendHistory(o, rider, "Picked Up by Rider")
            }),
            { status: "Picked Up by Rider", deliveryStatus: "picked_up" }
          );
        } else if (action === "transit") {
          await updateOrderGroup(
            ids,
            (o) => ({
              status: "Out for Delivery",
              deliveryStatus: "out_for_delivery",
              outForDeliveryAt: now,
              statusHistory: appendHistory(o, rider, "Out for Delivery")
            }),
            { status: "Out for Delivery", deliveryStatus: "out_for_delivery" }
          );
        } else if (action === "delivered") {
          await updateOrderGroup(
            ids,
            (o) => ({
              status: "Delivered",
              deliveryStatus: "delivered",
              deliveredAt: now,
              statusForMerchant: "Delivered",
              statusForAdmin: "Delivered",
              statusHistory: appendHistory(o, rider, "Delivered", "COD / payment confirmed")
            }),
            {
              status: "Delivered",
              deliveryStatus: "delivered",
              note: "COD / payment confirmed"
            }
          );
        } else if (action === "failed") {
          await updateOrderGroup(
            ids,
            (o) => ({
              status: "Delivery Failed",
              deliveryStatus: "failed",
              deliveryNote: reason,
              statusHistory: appendHistory(o, rider, "Delivery Failed", reason)
            }),
            {
              status: "Delivery Failed",
              deliveryStatus: "failed",
              note: reason
            }
          );
        }
      } finally {
        inFlightActionKeys.delete(lockKey);
        if (document.body.contains(btn)) {
          btn.textContent = prevLabel;
        }
        if (getSession()) renderDashboard(getSession());
        updateSyncBanner();
      }
    });
  }

  function renderGroupCard(title, items, merchantMap, productMap, isBatch) {
    const first = items[0];
    const ids = items.map((o) => o.orderId || o.id);
    const idsAttr = escapeHtml(ids.join(","));
    const currency = first.currency || "ETB";
    const totalToCollect = items.reduce((sum, o) => sum + Number(o.totalPrice || 0), 0);
    const deliveryTotal = items.reduce((sum, o) => sum + Number(o.deliveryFee || 0), 0);
    const currentStatus = first.status || "Pending Confirmation";
    const isFinished = currentStatus === "Delivered" || currentStatus === "Cancelled";
    const stage = getDeliveryStage(first);
    const rank = STAGE_RANK[stage] ?? 0;

    const pickupCodeHtml = first.pickupCode
      ? `<span class="muted-label" style="margin-left:8px;">Pickup Code: <strong>${escapeHtml(first.pickupCode)}</strong></span>`
      : "";

    const deliveryNote = first.deliveryNote
      ? `<p class="muted-label" style="color:#b91c1c;">Note: ${escapeHtml(first.deliveryNote)}</p>`
      : "";
    const proofImage = first.proofImage || "";

    const itemsHtml = items
      .map((o) => {
        const orderCode = o.orderId || o.id;
        const qty = Math.max(1, Number(o.quantity || 1));
        const merch = o.merchantId ? merchantMap.get(String(o.merchantId)) : null;
        const { color, image } = getOrderMedia(o, productMap);
        const colorDot = color ? ` • Color: ${buildColorDotHtml(color)}` : "";
        const thumbHtml = image
          ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(o.productName || orderCode)}" class="rider-item-thumb" data-full-src="${escapeHtml(image)}" data-title="${escapeHtml(o.productName || orderCode)}" style="width:42px; height:42px; object-fit:cover; border-radius:6px; border:1px solid #cbd5e1; cursor:zoom-in; flex-shrink:0;" />`
          : "";

        return `
          <li style="margin-bottom:8px; display:flex; align-items:center; gap:10px;">
            ${thumbHtml}
            <div>
              <strong>${escapeHtml(orderCode)}</strong> — ${escapeHtml(o.productName)}
              (${escapeHtml(o.size || "—")} × ${qty}${colorDot})
              ${merch ? `<span class="muted-label">• Pickup: ${escapeHtml(merch.name)}</span>` : ""}
            </div>
          </li>
        `;
      })
      .join("");

    const proofSection = proofImage
      ? `
        <div class="info-card" style="margin-top:12px; display:flex; align-items:center; gap:12px; flex-wrap:wrap;">
          <img src="${escapeHtml(proofImage)}" alt="Payment receipt" style="width:72px; height:72px; object-fit:cover; border-radius:6px; border:1px solid #cbd5e1;" />
          <div>
            <strong style="color:#0f766e;">Receipt Uploaded</strong><br />
            <span class="muted-label">Saved for Admin verification</span>
          </div>
          ${
            !isFinished
              ? `<button type="button" class="btn-copy btn-danger btn-remove-proof" data-ids="${idsAttr}" style="margin-left:auto;">Remove</button>`
              : ""
          }
        </div>
      `
      : `
        <div style="margin-top:12px;">
          <label class="muted-label" style="display:block; margin-bottom:4px;"><strong>Payment Receipt / Proof (Optional)</strong></label>
          <input type="file" accept="image/*" class="rider-proof-input" data-ids="${idsAttr}" />
        </div>
      `;

    const canPickup = rank < 3;
    const canTransit = rank >= 3 && rank < 4;
    const canDeliver = rank >= 4;

    const actionButtons = isFinished
      ? `<div style="margin-top:12px;"><span class="status-pill pill-in">${escapeHtml(currentStatus)}</span></div>`
      : `
        <div style="display:flex; flex-wrap:wrap; gap:8px; margin-top:12px;">
          <button type="button" class="btn-copy btn-rider-action" data-action="pickup" data-ids="${idsAttr}" ${canPickup ? "" : "disabled"}>Picked Up</button>
          <button type="button" class="btn-copy btn-rider-action" data-action="transit" data-ids="${idsAttr}" ${canTransit ? "" : "disabled"}>Out for Delivery</button>
          <button type="button" class="btn-primary btn-rider-action" data-action="delivered" data-ids="${idsAttr}" ${canDeliver ? "" : "disabled"}>Mark Delivered (Paid)</button>
          <button type="button" class="btn-copy btn-danger btn-rider-action" data-action="failed" data-ids="${idsAttr}">Failed</button>
        </div>
      `;

    const historyItems = Array.isArray(first.statusHistory) ? first.statusHistory : [];
    const historyHtml = historyItems.length
      ? `<div class="muted-label" style="margin-top:10px; font-size:0.8rem;">
          Last update: <strong>${escapeHtml(historyItems[historyItems.length - 1].status)}</strong>
          ${historyItems[historyItems.length - 1].note ? `(${escapeHtml(historyItems[historyItems.length - 1].note)})` : ""}
        </div>`
      : "";

    return `
      <div class="order-box">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap;">
          <div>
            <span class="badge-success">${isBatch ? `Batch (${items.length} items)` : "Single Order"} • ${escapeHtml(currentStatus)}</span>
            ${pickupCodeHtml}
            <h2 style="margin:6px 0 4px;">${escapeHtml(title)}</h2>
          </div>
          <div style="text-align:right;">
            <span class="muted-label" style="font-size:0.8rem;">COD to Collect</span><br />
            <strong style="font-size:1.25rem; color:#0f766e;">${totalToCollect.toLocaleString()} ${escapeHtml(currency)}</strong><br />
            <span class="muted-label" style="font-size:0.78rem;">Delivery fee: ${deliveryTotal.toLocaleString()} ${escapeHtml(currency)}</span>
          </div>
        </div>

        <p style="margin:8px 0 4px;">
          <strong>Customer:</strong> ${escapeHtml(first.customerName)} •
          <a href="tel:${escapeHtml(first.customerPhone)}"><strong>${escapeHtml(first.customerPhone)}</strong></a>
        </p>
        <p style="margin:0 0 10px;"><strong>Address:</strong> ${escapeHtml(first.customerAddress)}</p>
        ${deliveryNote}

        <ul style="margin:0; padding-left:18px; list-style:none;">${itemsHtml}</ul>
        ${proofSection}
        ${actionButtons}
        ${historyHtml}
      </div>
    `;
  }

  function renderDashboard(rider) {
    if (riderNameTitle) riderNameTitle.textContent = rider.name;
    const allOrders = getOrders();
    const merchantMap = getMerchantsMap();
    const productMap = getProductsMap();

    const riderId = String(rider.id || "");
    const riderPhone = cleanPhone(rider.phone);
    const assigned = allOrders.filter((o) => {
      if (o.riderId && String(o.riderId) === riderId) return true;
      if (o.riderPhone && cleanPhone(o.riderPhone) === riderPhone) return true;
      return false;
    });

    const activeOrders = assigned.filter(
      (o) => !["Delivered", "Cancelled", "Delivery Failed"].includes(o.status || "")
    );
    const deliveredOrders = assigned.filter((o) => o.status === "Delivered");
    const codTotal = activeOrders.reduce((sum, o) => sum + Number(o.totalPrice || 0), 0);

    if (statActive) statActive.textContent = activeOrders.length;
    if (statDelivered) statDelivered.textContent = deliveredOrders.length;
    if (statCod) statCod.textContent = `${codTotal.toLocaleString()} ETB`;

    const mode = filterSelect ? filterSelect.value : "active";
    let filtered = assigned;
    if (mode === "active") {
      filtered = activeOrders;
    } else if (mode === "completed") {
      filtered = assigned.filter((o) =>
        ["Delivered", "Cancelled", "Delivery Failed"].includes(o.status || "")
      );
    }

    if (!filtered.length) {
      if (container) {
        container.innerHTML = `
          <div class="order-box">
            <p class="muted-label">No assigned deliveries in this view yet. Ask Admin to assign an order to <strong>${escapeHtml(rider.name)}</strong>.</p>
          </div>
        `;
      }
      updateSyncBanner();
      return;
    }

    const groups = new Map();
    const standalone = [];

    filtered.forEach((o) => {
      if (o.batchId) {
        if (!groups.has(o.batchId)) groups.set(o.batchId, []);
        groups.get(o.batchId).push(o);
      } else {
        standalone.push(o);
      }
    });

    const cards = [];
    groups.forEach((items, batchId) => {
      cards.push(renderGroupCard(batchId, items, merchantMap, productMap, items.length > 1));
    });
    standalone.forEach((o) => {
      const code = o.orderId || o.id;
      cards.push(renderGroupCard(code, [o], merchantMap, productMap, false));
    });

    if (container) container.innerHTML = cards.join("");
    updateSyncBanner();
  }

  function renderApp() {
    const rider = getSession();
    if (rider) {
      if (loginSection) loginSection.style.display = "none";
      if (dashboardSection) dashboardSection.style.display = "block";
      if (logoutBtn) logoutBtn.style.display = "inline-block";
      ensureSyncBanner();
      renderDashboard(rider);
    } else {
      if (loginSection) loginSection.style.display = "block";
      if (dashboardSection) dashboardSection.style.display = "none";
      if (logoutBtn) logoutBtn.style.display = "none";
    }
  }

  window.DropPayRiderRefresh = refreshRiderOrdersFromBackend;
  document.addEventListener("droppay:rider-refresh", refreshRiderOrdersFromBackend);
  document.addEventListener("droppay:queue-change", () => {
    updateSyncBanner();
    if (getSession()) refreshRiderOrdersFromBackend();
  });
  window.addEventListener("online", updateSyncBanner);
  window.addEventListener("offline", updateSyncBanner);

  renderApp();
  if (getSession()) {
    refreshRiderOrdersFromBackend();
  }
})();