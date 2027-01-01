(function () {
  const ORDERS_KEY = "droppay_orders";
  const PRODUCTS_KEY = "droppay_products";

  const isLocal =
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";

  const API_BASE_URL = String(
    window.DROPPAY_API_BASE || (isLocal ? "http://localhost:4000" : "")
  ).replace(/\/+$/, "");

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

  const remoteOrdersMap = new Map();
  const attemptedFetches = new Set();
  let isSyncing = false;
  let scheduled = false;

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

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function resolveColorHex(colorName) {
    const key = String(colorName || "").trim().toLowerCase();
    if (COLOR_HEX_MAP[key]) return COLOR_HEX_MAP[key];
    if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(key)) return key;
    return "#64748b";
  }

  function getOrdersByIdMap() {
    const map = new Map();
    const localOrders = readJson(ORDERS_KEY, []);
    if (Array.isArray(localOrders)) {
      localOrders.forEach((o) => {
        const key = String((o && (o.orderId || o.id)) || "").trim();
        if (key) map.set(key, o);
      });
    }
    if (Array.isArray(window.DROPPAY_ORDERS)) {
      window.DROPPAY_ORDERS.forEach((o) => {
        const key = String((o && (o.orderId || o.id)) || "").trim();
        if (key) map.set(key, { ...(map.get(key) || {}), ...o });
      });
    }
    for (const [key, o] of remoteOrdersMap.entries()) {
      map.set(key, { ...(map.get(key) || {}), ...o });
    }
    return map;
  }

  function getProductsMap() {
    const stored = readJson(PRODUCTS_KEY, null);
    const list = Array.isArray(window.DROPPAY_PRODUCTS)
      ? window.DROPPAY_PRODUCTS
      : Array.isArray(stored)
        ? stored
        : [];
    return new Map(
      list.filter((p) => p && (p.id || p.productId)).map((p) => [String(p.id || p.productId), p])
    );
  }

  async function fetchOrderMedia(orderId) {
    const id = String(orderId || "").trim();
    if (!id || attemptedFetches.has(id)) return;
    attemptedFetches.add(id);

    try {
      const res = await fetch(`${API_BASE_URL}/api/orders/${encodeURIComponent(id)}`);
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      const order = data && data.order ? data.order : data;
      if (order && (order.orderId || order.id)) {
        remoteOrdersMap.set(id, order);
        scheduleSync();
      }
    } catch (_) {
      // Ignore offline errors
    }
  }

  function getOrderMedia(order, productMap) {
    const prodKey = String((order && order.productId) || "");
    const prod = prodKey && productMap ? productMap.get(prodKey) : null;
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

  function buildOrderColorBadgeHtml(colorName) {
    const color = String(colorName || "").trim();
    if (!color) return "";
    const hex = resolveColorHex(color);
    const isLight = hex.toLowerCase() === "#f8fafc" || hex.toLowerCase() === "#eab308";
    return `
      <span class="droppay-portal-color" style="display:inline-flex; align-items:center; gap:5px; font-size:0.82em; color:#334155;">
        <span aria-hidden="true" style="width:10px; height:10px; border-radius:999px; background:${hex}; border:1px solid ${isLight ? "#94a3b8" : "rgba(15,23,42,0.25)"}; display:inline-block; flex-shrink:0;"></span>
        <span>${escapeHtml(color)}</span>
      </span>
    `;
  }

  function isRiderNativeDom(el) {
    return Boolean(
      el.closest("#riderOrdersContainer") || el.querySelector(".rider-item-thumb")
    );
  }

  function extractOrderIdFromEl(el) {
    const attr = el.getAttribute("data-order-id") || el.querySelector("[data-order-id]")?.getAttribute("data-order-id");
    if (attr) return String(attr).trim();
    const match = (el.textContent || "").match(/\bDP-[A-Z0-9-]+\b/i);
    return match ? match[0].toUpperCase() : "";
  }

  function syncPortalOrdersDom() {
    if (isSyncing) return;
    isSyncing = true;

    try {
      const ordersById = getOrdersByIdMap();
      const productMap = getProductsMap();

      const rows = document.querySelectorAll(
        "#adminOrdersBody tr, .admin-order-row, tr, .order-card"
      );

      rows.forEach((row) => {
        if (isRiderNativeDom(row)) return;
        if (row.closest("thead")) return;

        const orderId = extractOrderIdFromEl(row);
        if (!orderId) return;

        let matchedOrder = ordersById.get(orderId) || null;
        if (!matchedOrder) {
          for (const [key, o] of ordersById.entries()) {
            if (key.toUpperCase() === orderId.toUpperCase()) {
              matchedOrder = o;
              break;
            }
          }
        }

        if (!matchedOrder) {
          fetchOrderMedia(orderId);
          return;
        }

        const { color, image } = getOrderMedia(matchedOrder, productMap);

        const img = row.querySelector("img");
        if (img && image && img.getAttribute("src") !== image) {
          img.src = image;
          img.dataset.fullSrc = image;
        }

        if (color && !row.querySelector(".droppay-portal-color")) {
          const badgeHolder = document.createElement("div");
          badgeHolder.style.marginTop = "4px";
          badgeHolder.innerHTML = `Color: ${buildOrderColorBadgeHtml(color)}`;
          const targetCell =
            row.querySelector("td:nth-child(2), .order-item-meta, .order-details") || row;
          targetCell.appendChild(badgeHolder);
        }
      });
    } finally {
      isSyncing = false;
    }
  }

  function scheduleSync() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      syncPortalOrdersDom();
    });
  }

  const observer = new MutationObserver(() => {
    if (!isSyncing) scheduleSync();
  });

  function start() {
    syncPortalOrdersDom();
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }

  window.addEventListener("storage", (e) => {
    if (!e.key || e.key.startsWith("droppay_")) scheduleSync();
  });

  window.DropPayPortalMedia = {
    getOrderMedia,
    buildOrderColorBadgeHtml,
    syncPortalOrdersDom,
    fetchOrderMedia
  };
})();