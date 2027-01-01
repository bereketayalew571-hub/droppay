(function () {
  const CART_KEY = "droppay_cart";
  const PRODUCTS_KEY = "droppay_products";
  const MERCHANTS_KEY = "droppay_merchants";
  const CONFIG_KEY = "droppay_config";
  const ORDERS_KEY = "droppay_orders";
  const LAST_ORDER_KEY = "droppay_last_order";

  const isLocal =
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";

  const API_BASE_URL = String(
    window.DROPPAY_API_BASE || (isLocal ? "http://localhost:4000" : "")
  ).replace(/\/+$/, "");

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

  function getCart() {
    const items = readJson(CART_KEY, []);
    return Array.isArray(items) ? items : [];
  }

  function saveCart(items) {
    writeJson(CART_KEY, items);
    window.dispatchEvent(new CustomEvent("droppay:cart-updated", { detail: items }));
  }

  function addToCart(product, size, quantity) {
    if (!product || product.inStock === false) {
      return { ok: false, reason: "out_of_stock" };
    }

    const qty = Math.max(1, Math.min(20, Math.round(Number(quantity || 1))));
    const chosenSize = String(size || (product.sizes && product.sizes[0]) || "M");
    const chosenColor = String(product.color || product.selectedColor || "").trim();
    const chosenImage =
      product.image ||
      (Array.isArray(product.images) && product.images[0]) ||
      "";
    const items = getCart();

    const idx = items.findIndex(
      (item) =>
        item.productId === product.id &&
        item.size === chosenSize &&
        String(item.color || "").trim().toLowerCase() === chosenColor.toLowerCase()
    );

    if (idx !== -1) {
      items[idx].quantity = Math.min(20, Number(items[idx].quantity || 1) + qty);
      if (chosenImage) {
        items[idx].image = chosenImage;
        items[idx].productImage = chosenImage;
      }
    } else {
      items.push({
        productId: product.id,
        merchantId: product.merchantId || null,
        name: product.name || "Product",
        brand: product.brand || "",
        category: product.category || "men",
        image: chosenImage,
        productImage: chosenImage,
        size: chosenSize,
        color: chosenColor,
        selectedColor: chosenColor,
        quantity: qty,
        unitPrice: Math.max(0, Number(product.price || 0))
      });
    }

    saveCart(items);
    return { ok: true, count: getCartCount() };
  }

  function updateCartQty(index, quantity) {
    const items = getCart();
    if (!items[index]) return items;
    const qty = Math.round(Number(quantity));
    if (qty <= 0) {
      items.splice(index, 1);
    } else {
      items[index].quantity = Math.min(20, qty);
    }
    saveCart(items);
    return items;
  }

  function removeCartItem(index) {
    const items = getCart();
    if (index >= 0 && index < items.length) {
      items.splice(index, 1);
      saveCart(items);
    }
    return items;
  }

  function clearCart() {
    saveCart([]);
  }

  function getCartCount() {
    return getCart().reduce(
      (sum, item) => sum + Math.max(1, Number(item.quantity || 1)),
      0
    );
  }

  function getConfig() {
    const fallback = window.DROPPAY_CONFIG || { deliveryFee: 150, currency: "ETB" };
    const merged = { ...fallback, ...readJson(CONFIG_KEY, {}) };
    merged.deliveryFee = Math.max(0, Math.round(Number(merged.deliveryFee || 0)));
    merged.currency = merged.currency || "ETB";
    return merged;
  }

  async function refreshCatalogSnapshot() {
    try {
      const [prodRes, cfgRes] = await Promise.allSettled([
        fetch(`${API_BASE_URL}/api/products`),
        fetch(`${API_BASE_URL}/api/config`)
      ]);

      if (prodRes.status === "fulfilled" && prodRes.value.ok) {
        const data = await prodRes.value.json().catch(() => ({}));
        const list = Array.isArray(data)
          ? data
          : Array.isArray(data.products)
            ? data.products
            : null;
        if (list) {
          window.DROPPAY_PRODUCTS = list;
          writeJson(PRODUCTS_KEY, list);
        }
      }

      if (cfgRes.status === "fulfilled" && cfgRes.value.ok) {
        const data = await cfgRes.value.json().catch(() => ({}));
        const cfg = data && data.config ? data.config : data;
        if (cfg && typeof cfg === "object") {
          window.DROPPAY_CONFIG = { ...(window.DROPPAY_CONFIG || {}), ...cfg };
          writeJson(CONFIG_KEY, window.DROPPAY_CONFIG);
        }
      }
    } catch (_) {
      // Keep local snapshot when offline
    }
  }

  function checkoutCart({ customerName, customerPhone, customerAddress }) {
    const cart = getCart();
    if (!cart.length) return { ok: false, error: "Your cart is empty." };

    const products = Array.isArray(window.DROPPAY_PRODUCTS)
      ? window.DROPPAY_PRODUCTS
      : readJson(PRODUCTS_KEY, []);
    const merchants = Array.isArray(window.DROPPAY_MERCHANTS)
      ? window.DROPPAY_MERCHANTS
      : readJson(MERCHANTS_KEY, []);

    const productMap = new Map(
      (Array.isArray(products) ? products : []).map((p) => [p.id, p])
    );
    const merchantMap = new Map(
      (Array.isArray(merchants) ? merchants : []).map((m) => [m.id, m])
    );
    const config = getConfig();

    for (const item of cart) {
      const liveProd = productMap.get(item.productId);
      if (liveProd && liveProd.inStock === false) {
        return { ok: false, error: `${item.name} is currently out of stock.` };
      }
      const merchId = (liveProd && liveProd.merchantId) || item.merchantId;
      const merch = merchId ? merchantMap.get(merchId) : null;
      if (merch && (merch.status === "suspended" || merch.status === "pending")) {
        return { ok: false, error: `${merch.name} is currently unavailable.` };
      }
    }

    const batchId = "BATCH-" + Math.floor(1000 + Math.random() * 9000);
    const createdAt = new Date().toISOString();
    const existingOrders = readJson(ORDERS_KEY, []);
    const ordersList = Array.isArray(existingOrders) ? existingOrders : [];

    const createdOrders = cart.map((item, i) => {
      const liveProd = productMap.get(item.productId);
      const unitPrice = Math.max(
        0,
        Number((liveProd && liveProd.price) ?? item.unitPrice ?? 0)
      );
      const qty = Math.max(1, Number(item.quantity || 1));
      const subtotal = unitPrice * qty;
      const deliveryFee = i === 0 ? config.deliveryFee : 0;
      const clientOrderId =
        "DP-" +
        Math.floor(1000 + Math.random() * 9000) +
        (i > 0 ? `-${i + 1}` : "");
      const chosenImage =
        item.productImage || item.image || (liveProd && liveProd.image) || "";
      const chosenColor = String(item.color || item.selectedColor || "").trim();

      return {
        orderId: clientOrderId,
        clientOrderId,
        batchId,
        createdAt,
        productId: item.productId,
        merchantId: (liveProd && liveProd.merchantId) || item.merchantId || null,
        productName: item.name,
        brand: item.brand,
        category: item.category,
        image: chosenImage,
        productImage: chosenImage,
        size: item.size || "M",
        color: chosenColor,
        selectedColor: chosenColor,
        quantity: qty,
        unitPrice,
        deliveryFee,
        totalPrice: subtotal + deliveryFee,
        currency: config.currency,
        customerName,
        customerPhone,
        customerAddress,
        status: "Pending Confirmation",
        statusForMerchant: "Sent to Merchant",
        statusForAdmin: "Sent to Admin",
        payoutStatus: "unpaid"
      };
    });

    const updatedOrders = [...createdOrders, ...ordersList];
    writeJson(ORDERS_KEY, updatedOrders);
    writeJson(LAST_ORDER_KEY, createdOrders[0]);
    clearCart();

    return { ok: true, batchId, orders: createdOrders };
  }

  window.addEventListener("storage", (e) => {
    if (e.key === CART_KEY) {
      window.dispatchEvent(
        new CustomEvent("droppay:cart-updated", { detail: getCart() })
      );
    }
  });

  window.DropPayCart = {
    getCart,
    saveCart,
    addToCart,
    updateCartQty,
    removeCartItem,
    clearCart,
    getCartCount,
    checkoutCart,
    refreshCatalogSnapshot
  };

  refreshCatalogSnapshot();
})();