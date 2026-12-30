(function () {
  const PRODUCTS_KEY = "droppay_products";
  const MERCHANTS_KEY = "droppay_merchants";
  const CONFIG_KEY = "droppay_config";

  const params = new URLSearchParams(window.location.search);
  const rawCategory = (params.get("category") || "").toLowerCase().trim();
  const category = rawCategory === "all" ? "" : rawCategory;
  const initialQuery = (params.get("q") || "").trim();

  const titles = {
    men: "Men Collection",
    women: "Women Collection",
    shoes: "Shoes"
  };

  const titleEl = document.getElementById("collectionTitle");
  const gridEl = document.getElementById("productGrid");
  const searchEl = document.getElementById("searchInput");

  if (titleEl) {
    titleEl.textContent = titles[category] || "All Products";
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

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

  function getProducts() {
    const stored = readJson(PRODUCTS_KEY, null);
    if (Array.isArray(stored)) return stored;
    return Array.isArray(window.DROPPAY_PRODUCTS) ? window.DROPPAY_PRODUCTS : [];
  }

  function getMerchants() {
    const stored = readJson(MERCHANTS_KEY, null);
    if (Array.isArray(stored) && stored.length) return stored;
    return Array.isArray(window.DROPPAY_MERCHANTS) ? window.DROPPAY_MERCHANTS : [];
  }

  function getCurrency() {
    const storedCfg = readJson(CONFIG_KEY, null);
    const fallbackCfg = window.DROPPAY_CONFIG || {};
    return (storedCfg && storedCfg.currency) || fallbackCfg.currency || "ETB";
  }

  function getProductImages(item) {
    if (Array.isArray(item.images) && item.images.length) {
      return item.images.filter(Boolean);
    }
    return item.image ? [item.image] : [];
  }

  const merchants = getMerchants();
  const merchantStatusMap = new Map(
    merchants.map((m) => [m.id, m.status || "active"])
  );

  const visibleProducts = getProducts().filter((item) => {
    if (!item) return false;
    if (category && String(item.category || "").toLowerCase() !== category) {
      return false;
    }
    if (item.merchantId && merchantStatusMap.has(item.merchantId)) {
      const status = merchantStatusMap.get(item.merchantId);
      if (status === "suspended" || status === "pending") return false;
    }
    return true;
  });

  const currency = getCurrency();

  function renderProducts(list) {
    if (!gridEl) return;

    if (!list.length) {
      gridEl.innerHTML = `<p style="color:#6b7280;">No matching products found.</p>`;
      return;
    }

    gridEl.innerHTML = list
      .map((item) => {
        const images = getProductImages(item);
        const coverSrc = images[0] || "";
        const extraPhotos = images.length > 1 ? images.length - 1 : 0;
        const colors = Array.isArray(item.colors) ? item.colors.filter(Boolean) : [];
        const isOutOfStock = item.inStock === false;

        const photoBadge = extraPhotos
          ? `<span style="position:absolute; top:8px; right:8px; background:rgba(15,23,42,0.75); color:#fff; font-size:11px; padding:3px 7px; border-radius:999px;">+${extraPhotos} photos</span>`
          : "";

        const stockBadge = isOutOfStock
          ? `<span class="status-pill pill-out" style="margin-top:6px; display:inline-block;">Out of Stock</span>`
          : "";

        const colorsLine = colors.length
          ? `<span style="font-size:12px; color:#475569;">Colors: ${escapeHtml(colors.join(", "))}</span>`
          : "";

        return `
          <a class="product-card" href="product.html?id=${encodeURIComponent(item.id)}">
            <div style="position:relative;">
              <img src="${escapeHtml(coverSrc)}" alt="${escapeHtml(item.name)}" loading="lazy" />
              ${photoBadge}
            </div>
            <div class="product-info">
              <span class="product-name">${escapeHtml(item.name)}</span>
              <span style="font-size:13px; color:#6b7280;">${escapeHtml(item.brand)}</span>
              ${colorsLine}
              <span class="product-price">${Number(item.price || 0).toLocaleString()} ${escapeHtml(currency)}</span>
              ${stockBadge}
            </div>
          </a>
        `;
      })
      .join("");
  }

  function applyFilter() {
    const q = (searchEl ? searchEl.value : "").trim().toLowerCase();
    if (!q) {
      renderProducts(visibleProducts);
      return;
    }
    const filtered = visibleProducts.filter((item) => {
      const colorsText = Array.isArray(item.colors) ? item.colors.join(" ") : "";
      return (
        String(item.name || "").toLowerCase().includes(q) ||
        String(item.brand || "").toLowerCase().includes(q) ||
        colorsText.toLowerCase().includes(q)
      );
    });
    renderProducts(filtered);
  }

  if (searchEl) {
    if (initialQuery) searchEl.value = initialQuery;
    searchEl.addEventListener("input", applyFilter);
  }

  applyFilter();
})();