(function () {
  const isLocal =
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";

  const API_BASE_URL = String(
    window.DROPPAY_API_BASE || (isLocal ? "http://localhost:4000" : "")
  ).replace(/\/+$/, "");

  const DEFAULT_CONFIG = {
    deliveryFee: 150,
    currency: "ETB",
    paymentAccount: {
      bankName: "CBE",
      accountName: "DropPay Marketplace",
      accountNumber: ""
    }
  };

  const DEFAULT_MERCHANTS = [];
  const DEFAULT_PRODUCTS = [];

  function safeReadJson(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed ?? fallback;
    } catch (_) {
      return fallback;
    }
  }

  function safeWriteJson(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {}
  }

  function normalizeList(payload, keys) {
    if (Array.isArray(payload)) return payload;
    for (const k of keys) {
      if (payload && Array.isArray(payload[k])) return payload[k];
    }
    return null;
  }

  const savedConfig = safeReadJson("droppay_config", null);
  const savedMerchants = safeReadJson("droppay_merchants", null);
  const savedProducts = safeReadJson("droppay_products", null);

  window.DROPPAY_CONFIG = savedConfig
    ? {
        ...DEFAULT_CONFIG,
        ...savedConfig,
        paymentAccount: {
          ...DEFAULT_CONFIG.paymentAccount,
          ...(savedConfig.paymentAccount || {})
        }
      }
    : { ...DEFAULT_CONFIG };

  window.DROPPAY_MERCHANTS = Array.isArray(savedMerchants)
    ? savedMerchants
    : DEFAULT_MERCHANTS;

  window.DROPPAY_PRODUCTS = Array.isArray(savedProducts)
    ? savedProducts
    : DEFAULT_PRODUCTS;

  async function syncInitialDataFromBackend() {
    const [cfgRes, merchRes, prodRes] = await Promise.allSettled([
      fetch(`${API_BASE_URL}/api/config`),
      fetch(`${API_BASE_URL}/api/merchants`),
      fetch(`${API_BASE_URL}/api/products`)
    ]);

    let changed = false;

    if (cfgRes.status === "fulfilled" && cfgRes.value.ok) {
      const data = await cfgRes.value.json().catch(() => ({}));
      const cfg = data && data.config ? data.config : data;
      if (cfg && typeof cfg === "object") {
        window.DROPPAY_CONFIG = {
          ...window.DROPPAY_CONFIG,
          ...cfg,
          paymentAccount: {
            ...(window.DROPPAY_CONFIG.paymentAccount || {}),
            ...(cfg.paymentAccount || {})
          }
        };
        safeWriteJson("droppay_config", window.DROPPAY_CONFIG);
        changed = true;
      }
    }

    if (merchRes.status === "fulfilled" && merchRes.value.ok) {
      const data = await merchRes.value.json().catch(() => ({}));
      const list = normalizeList(data, ["merchants", "data", "items"]);
      if (list) {
        window.DROPPAY_MERCHANTS = list;
        safeWriteJson("droppay_merchants", list);
        changed = true;
      }
    }

    if (prodRes.status === "fulfilled" && prodRes.value.ok) {
      const data = await prodRes.value.json().catch(() => ({}));
      const list = normalizeList(data, ["products", "data", "items"]);
      if (list) {
        window.DROPPAY_PRODUCTS = list;
        safeWriteJson("droppay_products", list);
        changed = true;
      }
    }

    if (changed) {
      window.dispatchEvent(
        new CustomEvent("droppay:data-synced", {
          detail: {
            config: window.DROPPAY_CONFIG,
            merchants: window.DROPPAY_MERCHANTS,
            products: window.DROPPAY_PRODUCTS
          }
        })
      );
    }
  }

  window.DropPayDataSync = syncInitialDataFromBackend;
  syncInitialDataFromBackend().catch(() => {});
})();