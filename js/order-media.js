(function () {
  const ORDERS_KEY = "droppay_orders";
  const CART_KEY = "droppay_cart";
  const LAST_ORDER_KEY = "droppay_last_order";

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

  const remoteOrdersCache = new Map();
  let remoteFetchInFlight = null;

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

  function buildColorDotHtml(colorName) {
    const color = String(colorName || "").trim();
    if (!color) return "";
    const hex = resolveColorHex(color);
    const isLight = hex.toLowerCase() === "#f8fafc" || hex.toLowerCase() === "#eab308";
    return `
      <span class="droppay-color-badge" style="display:inline-flex; align-items:center; gap:6px; font-size:0.85em; color:#334155;">
        <span aria-hidden="true" style="width:10px; height:10px; border-radius:999px; background:${hex}; border:1px solid ${isLight ? "#94a3b8" : "rgba(15,23,42,0.25)"}; display:inline-block; flex-shrink:0;"></span>
        <span>${escapeHtml(color)}</span>
      </span>
    `;
  }

  function getOrdersMap() {
    const map = new Map();

    const localOrders = readJson(ORDERS_KEY, []);
    if (Array.isArray(localOrders)) {
      localOrders.forEach((o) => {
        const id = String((o && (o.orderId || o.id)) || "").trim();
        if (id) map.set(id, o);
      });
    }

    const lastOrder = readJson(LAST_ORDER_KEY, null);
    if (lastOrder) {
      const id = String(lastOrder.orderId || lastOrder.id || "").trim();
      if (id && !map.has(id)) map.set(id, lastOrder);
    }

    if (Array.isArray(window.DROPPAY_ORDERS)) {
      window.DROPPAY_ORDERS.forEach((o) => {
        const id = String((o && (o.orderId || o.id)) || "").trim();
        if (id) map.set(id, { ...(map.get(id) || {}), ...o });
      });
    }

    for (const [id, o] of remoteOrdersCache.entries()) {
      map.set(id, { ...(map.get(id) || {}), ...o });
    }

    return map;
  }

  async function fetchOrderFromBackend(orderId) {
    const target = String(orderId || "").trim();
    if (!target) return null;
    if (remoteOrdersCache.has(target)) return remoteOrdersCache.get(target);
    if (remoteFetchInFlight) return remoteFetchInFlight;

    remoteFetchInFlight = (async () => {
      try {
        const res = await fetch(
          `${API_BASE_URL}/api/orders/${encodeURIComponent(target)}`
        );
        if (!res.ok) return null;
        const data = await res.json().catch(() => null);
        const order = data && data.order ? data.order : data;
        if (order && (order.orderId || order.id)) {
          const key = String(order.orderId || order.id).trim();
          remoteOrdersCache.set(key, order);
          return order;
        }
        return null;
      } catch (_) {
        return null;
      } finally {
        remoteFetchInFlight = null;
      }
    })();

    return remoteFetchInFlight;
  }

  function syncCartDom() {
    const cart = readJson(CART_KEY, []);
    if (!Array.isArray(cart) || !cart.length) return;

    const containers = document.querySelectorAll(
      "#cartItems, #cartList, .cart-items, .cart-item, tr, .order-item"
    );

    containers.forEach((el) => {
      if (el.dataset.droppayColorSynced === "1") return;
      const text = (el.textContent || "").toLowerCase();
      const matched = cart.find((item) => {
        const name = String(item.name || item.productName || "").trim().toLowerCase();
        return name && text.includes(name);
      });
      if (!matched) return;

      const color = String(matched.color || matched.selectedColor || "").trim();
      const imgSrc = matched.productImage || matched.image || "";

      const img = el.querySelector("img");
      if (img && imgSrc && img.getAttribute("src") !== imgSrc) {
        img.src = imgSrc;
      }

      if (color && !el.querySelector(".droppay-color-badge")) {
        const badgeWrap = document.createElement("div");
        badgeWrap.style.marginTop = "4px";
        badgeWrap.innerHTML = buildColorDotHtml(color);
        const target =
          el.querySelector(".cart-item-meta, .item-meta, td:nth-child(2), .product-info") || el;
        target.appendChild(badgeWrap);
      }

      el.dataset.droppayColorSynced = "1";
    });
  }

  function syncOrderAndTrackDom() {
    const ordersMap = getOrdersMap();
    const params = new URLSearchParams(window.location.search);
    const queryOrderId = (params.get("id") || params.get("orderId") || "").trim();

    if (queryOrderId && !ordersMap.has(queryOrderId)) {
      fetchOrderFromBackend(queryOrderId).then((order) => {
        if (order) scheduleSync();
      });
    }

    if (!ordersMap.size) return;

    const cards = document.querySelectorAll(
      "#orderSummary, #orderDetails, #trackResult, #trackingResult, .order-card, .order-box, .track-card"
    );

    cards.forEach((card) => {
      const cardText = card.textContent || "";
      let matchedOrder = null;

      if (queryOrderId && ordersMap.has(queryOrderId)) {
        matchedOrder = ordersMap.get(queryOrderId);
      } else {
        for (const [orderId, order] of ordersMap.entries()) {
          if (cardText.includes(orderId)) {
            matchedOrder = order;
            break;
          }
        }
      }

      if (!matchedOrder) return;

      const color = String(matchedOrder.color || matchedOrder.selectedColor || "").trim();
      const imgSrc = matchedOrder.productImage || matchedOrder.image || "";

      const img = card.querySelector("img");
      if (img && imgSrc && img.getAttribute("src") !== imgSrc) {
        img.src = imgSrc;
      }

      if (color && !card.querySelector(".droppay-color-badge")) {
        const row = document.createElement("div");
        row.style.marginTop = "6px";
        row.innerHTML = `<strong>Color:</strong> ${buildColorDotHtml(color)}`;
        const anchor = card.querySelector("h1, h2, .order-meta, .detail-panel") || card;
        anchor.appendChild(row);
      }
    });
  }

  function syncAll() {
    syncCartDom();
    syncOrderAndTrackDom();
  }

  let syncScheduled = false;
  function scheduleSync() {
    if (syncScheduled) return;
    syncScheduled = true;
    requestAnimationFrame(() => {
      syncScheduled = false;
      syncAll();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", syncAll);
  } else {
    syncAll();
  }

  const observer = new MutationObserver(() => {
    scheduleSync();
  });
  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
  }

  window.addEventListener("droppay:cart-updated", scheduleSync);
  window.addEventListener("storage", (e) => {
    if (!e.key || e.key.startsWith("droppay_")) scheduleSync();
  });

  window.DropPayOrderMedia = {
    resolveColorHex,
    buildColorDotHtml,
    syncAll,
    fetchOrderFromBackend
  };
})();