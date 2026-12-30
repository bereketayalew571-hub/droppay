(function () {
  const ORDERS_KEY = "droppay_orders";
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

  let isSyncing = false;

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

  function getOrderMedia(order, productMap) {
    const prod = order && order.productId && productMap ? productMap.get(order.productId) : null;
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
      el.closest("#riderOrdersContainer") ||
        el.querySelector(".rider-item-thumb")
    );
  }

  function syncPortalOrdersDom() {
    if (isSyncing) return;
    isSyncing = true;

    try {
      const orders = readJson(ORDERS_KEY, []);
      if (!Array.isArray(orders) || !orders.length) return;

      const products = readJson(PRODUCTS_KEY, window.DROPPAY_PRODUCTS || []);
      const productMap = new Map(
        (Array.isArray(products) ? products : []).map((p) => [p.id, p])
      );

      const ordersById = new Map(
        orders.filter((o) => o && o.orderId).map((o) => [String(o.orderId), o])
      );

      const rows = document.querySelectorAll(
        "#adminOrdersBody tr, .admin-order-row, tr, .order-card"
      );

      rows.forEach((row) => {
        if (isRiderNativeDom(row)) return;

        const text = row.textContent || "";
        let matchedOrder = null;

        for (const [orderId, order] of ordersById.entries()) {
          if (text.includes(orderId)) {
            matchedOrder = order;
            break;
          }
        }
        if (!matchedOrder) return;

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

  const observer = new MutationObserver(() => {
    if (isSyncing) return;
    observer.disconnect();
    syncPortalOrdersDom();
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }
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
    if (!e.key || e.key.startsWith("droppay_")) syncPortalOrdersDom();
  });

  window.DropPayPortalMedia = {
    getOrderMedia,
    buildOrderColorBadgeHtml,
    syncPortalOrdersDom
  };
})();