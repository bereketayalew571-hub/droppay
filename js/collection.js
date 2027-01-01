(function () {
  const PRODUCTS_KEY = "droppay_products";
  const MERCHANTS_KEY = "droppay_merchants";
  const CONFIG_KEY = "droppay_config";

  const isLocal =
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";

  const API_BASE_URL = String(
    window.DROPPAY_API_BASE || (isLocal ? "http://localhost:4000" : "")
  ).replace(/\/+$/, "");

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

  function writeJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {}
  }

  function normalizeList(payload, keys) {
    if (Array.isArray(payload)) return payload;
    for (const k of keys) {
      if (payload && Array.isArray(payload[k])) return payload[k];
    }
    return [];
  }

  function getProducts() {
    if (Array.isArray(window.DROPPAY_PRODUCTS)) return window.DROPPAY_PRODUCTS;
    const stored = readJson(PRODUCTS_KEY, null);
    return Array.isArray(stored) ? stored : [];
  }

  function getMerchants() {
    if (Array.isArray(window.DROPPAY_MERCHANTS)) return window.DROPPAY_MERCHANTS;
    const stored = readJson(MERCHANTS_KEY, null);
    return Array.isArray(stored) ? stored : [];
  }

  function getCurrency() {
    const fallbackCfg = window.DROPPAY_CONFIG || {};
    const storedCfg = readJson(CONFIG_KEY, null);
    return (
      fallbackCfg.currency ||
      (storedCfg && storedCfg.currency) ||
      "ETB"
    );
  }

  function getProductImages(item) {
    if (Array.isArray(item.images) && item.images.length) {
      return item.images.filter(Boolean);
    }
    return item.image ? [item.image] : [];
  }

  function computeVisibleProducts() {
    const merchants = getMerchants();
    const merchantStatusMap = new Map(
      merchants.map((m) => [String(m.id), m.status || "active"])
    );

    return getProducts().filter((item) => {
      if (!item) return false;
      if (category && String(item.category || "").toLowerCase() !== category) {
        return false;
      }
      if (item.merchantId && merchantStatusMap.has(String(item.merchantId))) {
        const status = merchantStatusMap.get(String(item.merchantId));
        if (status === "suspended" || status === "pending") return false;
      }
      return true;
    });
  }

  function renderProducts(list, { loading = false, errorMsg = "" } = {}) {
    if (!gridEl) return;

    if (loading && !list.length) {
      gridEl.innerHTML = `<p style="color:#6b7280;">Loading products...</p>`;
      return;
    }

    if (!list.length) {
      const msg = errorMsg || "No matching products found.";
      gridEl.innerHTML = `<p style="color:#6b7280;">${escapeHtml(msg)}</p>`;
      return;
    }

    const currency = getCurrency();

    gridEl.innerHTML = list
      .map((item) => {
        const images = getProductImages(item);
        const coverSrc = images[0] || "";
        const extraPhotos = images.length > 1 ? images.length - 1 : 0;
        const colors = Array.isArray(item.colors) ? item.colors.filter(Boolean) : [];
        const isOutOfStock = item.inStock === false;
        const productId = item.id || item.productId || "";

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
          <a class="product-card" href="product.html?id=${encodeURIComponent(productId)}">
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

  let lastError = "";

  function applyFilter(options = {}) {
    const visibleProducts = computeVisibleProducts();
    const q = (searchEl ? searchEl.value : "").trim().toLowerCase();

    if (!q) {
      renderProducts(visibleProducts, { ...options, errorMsg: lastError });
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

    renderProducts(filtered, { ...options, errorMsg: lastError });
  }

  async function syncFromBackend() {
    const query = category ? `?category=${encodeURIComponent(category)}` : "";

    const [prodRes, cfgRes, merchRes] = await Promise.allSettled([
      fetch(`${API_BASE_URL}/api/products${query}`),
      fetch(`${API_BASE_URL}/api/config`),
      fetch(`${API_BASE_URL}/api/merchants`)
    ]);

    let loadedProducts = false;

    if (prodRes.status === "fulfilled" && prodRes.value.ok) {
      const data = await prodRes.value.json().catch(() => ({}));
      const list = normalizeList(data, ["products", "data", "items"]);
      if (!category) {
        window.DROPPAY_PRODUCTS = list;
        writeJson(PRODUCTS_KEY, list);
      } else {
        const existing = getProducts().filter(
          (p) => String(p.category || "").toLowerCase() !== category
        );
        const merged = [...list, ...existing];
        window.DROPPAY_PRODUCTS = merged;
        writeJson(PRODUCTS_KEY, merged);
      }
      loadedProducts = true;
      lastError = "";
    }

    if (cfgRes.status === "fulfilled" && cfgRes.value.ok) {
      const data = await cfgRes.value.json().catch(() => ({}));
      const cfg = data && data.config ? data.config : data;
      if (cfg && typeof cfg === "object") {
        window.DROPPAY_CONFIG = { ...(window.DROPPAY_CONFIG || {}), ...cfg };
        writeJson(CONFIG_KEY, window.DROPPAY_CONFIG);
      }
    }

    if (merchRes.status === "fulfilled" && merchRes.value.ok) {
      const data = await merchRes.value.json().catch(() => ({}));
      const list = normalizeList(data, ["merchants", "data", "items"]);
      if (list.length) {
        window.DROPPAY_MERCHANTS = list;
        writeJson(MERCHANTS_KEY, list);
      }
    }

    if (!loadedProducts && !getProducts().length) {
      lastError = "Unable to load products from server.";
    }

    applyFilter();
  }

  if (searchEl) {
    if (initialQuery) searchEl.value = initialQuery;
    searchEl.addEventListener("input", () => applyFilter());
  }

  window.addEventListener("storage", (e) => {
    if (e.key === PRODUCTS_KEY || e.key === MERCHANTS_KEY || e.key === CONFIG_KEY) {
      applyFilter();
    }
  });

  const initialList = computeVisibleProducts();
  applyFilter({ loading: initialList.length === 0 });
  syncFromBackend().catch(() => applyFilter());
})();