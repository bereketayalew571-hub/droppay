(function () {
  const PRODUCTS_KEY = "droppay_products";
  const MERCHANTS_KEY = "droppay_merchants";
  const CONFIG_KEY = "droppay_config";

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

  function getProducts() {
    const stored = readJson(PRODUCTS_KEY, null);
    if (Array.isArray(stored) && stored.length) return stored;
    return Array.isArray(window.DROPPAY_PRODUCTS) ? window.DROPPAY_PRODUCTS : [];
  }

  function getMerchants() {
    const stored = readJson(MERCHANTS_KEY, null);
    if (Array.isArray(stored) && stored.length) return stored;
    return Array.isArray(window.DROPPAY_MERCHANTS) ? window.DROPPAY_MERCHANTS : [];
  }

  function getConfig() {
    const fallback = window.DROPPAY_CONFIG || { deliveryFee: 150, currency: "ETB" };
    const merged = { ...fallback, ...readJson(CONFIG_KEY, {}) };
    merged.deliveryFee = Math.max(0, Math.round(Number(merged.deliveryFee || 0)));
    merged.currency = merged.currency || "ETB";
    return merged;
  }

  function getProductImages(item) {
    if (Array.isArray(item.images) && item.images.length) {
      return item.images.slice(0, 6).filter(Boolean);
    }
    return item.image ? [item.image] : [];
  }

  function getProductColors(item) {
    const fromField = Array.isArray(item.colors) ? item.colors.filter(Boolean) : [];
    const fromVariants = Array.isArray(item.variants)
      ? item.variants.map((v) => v && v.color).filter(Boolean)
      : [];
    return Array.from(new Set([...fromField, ...fromVariants]));
  }

  const params = new URLSearchParams(window.location.search);
  const id = params.get("id");
  const products = getProducts();
  const merchants = getMerchants();
  const merchantMap = new Map(merchants.map((m) => [m.id, m]));
  const config = getConfig();

  const product = products.find((p) => p.id === id) || products[0];
  if (!product) return;

  const merchant = product.merchantId ? merchantMap.get(product.merchantId) : null;
  const merchantBlocked =
    merchant && (merchant.status === "suspended" || merchant.status === "pending");
  const isOutOfStock = product.inStock === false || merchantBlocked;

  const backLink = document.getElementById("backToCollection");
  if (backLink) {
    backLink.href = `collection.html?category=${encodeURIComponent(product.category || "men")}`;
  }

  const galleryImages = getProductImages(product);
  const colors = getProductColors(product);
  const variants = Array.isArray(product.variants) ? product.variants : [];

  let activeImageIndex = 0;
  let selectedColor = colors[0] || "";
  let isSubmittingOrder = false;

  const imgEl = document.getElementById("productImage");
  const thumbsEl = document.getElementById("productGalleryThumbs");
  const colorFieldWrap = document.getElementById("colorFieldWrap");
  const colorSwatchesEl = document.getElementById("colorSwatches");
  const colorSelectEl = document.getElementById("colorSelect");

  function getActiveImageSrc() {
    return galleryImages[activeImageIndex] || galleryImages[0] || product.image || "";
  }

  function renderGallery() {
    if (imgEl) {
      imgEl.src = getActiveImageSrc();
      imgEl.alt = product.name || "Product preview";
    }

    if (!thumbsEl) return;
    if (galleryImages.length <= 1) {
      thumbsEl.style.display = "none";
      thumbsEl.innerHTML = "";
      return;
    }

    thumbsEl.style.display = "grid";
    thumbsEl.innerHTML = galleryImages
      .map((src, idx) => {
        const isActive = idx === activeImageIndex;
        return `
          <button
            type="button"
            class="gallery-thumb-btn"
            data-index="${idx}"
            aria-label="View photo ${idx + 1}"
            style="padding:2px; border-radius:8px; border:2px solid ${isActive ? "#0f172a" : "#cbd5e1"}; background:#fff; cursor:pointer;"
          >
            <img src="${escapeHtml(src)}" alt="${escapeHtml(product.name)} photo ${idx + 1}" style="width:100%; height:58px; object-fit:cover; border-radius:6px; display:block;" />
          </button>
        `;
      })
      .join("");
  }

  function syncColorUi() {
    if (!colors.length || !colorFieldWrap) {
      if (colorFieldWrap) colorFieldWrap.style.display = "none";
      return;
    }

    colorFieldWrap.style.display = "block";

    if (colorSelectEl && !colorSelectEl.options.length) {
      colorSelectEl.innerHTML = colors
        .map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`)
        .join("");
    }
    if (colorSelectEl && selectedColor) {
      colorSelectEl.value = selectedColor;
    }

    if (colorSwatchesEl) {
      colorSwatchesEl.innerHTML = colors
        .map((c) => {
          const active = c === selectedColor;
          const hex = resolveColorHex(c);
          const isLight = hex.toLowerCase() === "#f8fafc" || hex.toLowerCase() === "#eab308";
          return `
            <button
              type="button"
              class="btn-copy color-swatch-btn"
              data-color="${escapeHtml(c)}"
              aria-pressed="${active ? "true" : "false"}"
              style="display:inline-flex; align-items:center; gap:7px; padding:6px 12px; border-radius:999px; border:1.5px solid ${active ? "#0f172a" : "#cbd5e1"}; background:${active ? "#0f172a" : "#fff"}; color:${active ? "#fff" : "#0f172a"}; font-weight:${active ? "600" : "500"};"
            >
              <span
                aria-hidden="true"
                style="width:12px; height:12px; border-radius:999px; background:${hex}; border:1px solid ${isLight ? "#94a3b8" : "rgba(255,255,255,0.45)"}; flex-shrink:0;"
              ></span>
              <span>${escapeHtml(c)}</span>
            </button>
          `;
        })
        .join("");
    }
  }

  function selectColor(colorName, jumpToPhoto = true) {
    selectedColor = colorName || "";
    if (jumpToPhoto && selectedColor) {
      const lower = selectedColor.toLowerCase();
      const matched = variants.find(
        (v) => String(v?.color || "").trim().toLowerCase() === lower
      );
      const targetIdx = Number(matched?.imageIndex);
      if (Number.isInteger(targetIdx) && targetIdx >= 0 && targetIdx < galleryImages.length) {
        activeImageIndex = targetIdx;
      }
    }
    syncColorUi();
    renderGallery();
  }

  if (thumbsEl) {
    thumbsEl.addEventListener("click", (e) => {
      const btn = e.target.closest(".gallery-thumb-btn");
      if (!btn) return;
      const idx = Number(btn.getAttribute("data-index"));
      if (!Number.isInteger(idx) || idx < 0 || idx >= galleryImages.length) return;
      activeImageIndex = idx;
      renderGallery();
    });
  }

  if (colorSwatchesEl) {
    colorSwatchesEl.addEventListener("click", (e) => {
      const btn = e.target.closest(".color-swatch-btn");
      if (!btn) return;
      selectColor(btn.getAttribute("data-color") || "", true);
    });
  }

  if (colorSelectEl) {
    colorSelectEl.addEventListener("change", () => {
      selectColor(colorSelectEl.value || "", true);
    });
  }

  syncColorUi();
  renderGallery();

  const brandEl = document.getElementById("productBrand");
  if (brandEl) brandEl.textContent = product.brand || "";

  const merchantEl = document.getElementById("productMerchant");
  if (merchantEl && merchant) {
    merchantEl.textContent = `Sold by ${merchant.name}`;
  }

  const nameEl = document.getElementById("productName");
  if (nameEl) nameEl.textContent = product.name || "Product";

  const unitPrice = Math.max(0, Number(product.price || 0));
  const priceEl = document.getElementById("productPrice");
  if (priceEl) {
    priceEl.textContent = `${unitPrice.toLocaleString()} ${config.currency}`;
  }

  const deliveryFeeEl = document.getElementById("deliveryFeeText");
  if (deliveryFeeEl) {
    deliveryFeeEl.textContent = `Delivery fee (set by admin): ${config.deliveryFee.toLocaleString()} ${config.currency}`;
  }

  const sizeSelect = document.getElementById("sizeSelect");
  if (sizeSelect) {
    const sizes = Array.isArray(product.sizes) && product.sizes.length ? product.sizes : ["M"];
    sizeSelect.innerHTML = sizes
      .map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`)
      .join("");
  }

  const form = document.getElementById("orderForm");
  const qtyInput = document.getElementById("quantityInput");
  const nameInput = document.getElementById("customerName");
  const phoneInput = document.getElementById("customerPhone");
  const addressInput = document.getElementById("customerAddress");
  const totalPreviewEl = document.getElementById("orderTotalPreview");
  const formErrorEl = document.getElementById("orderErrorMsg");
  const submitBtn = document.getElementById("orderSubmitBtn");
  const addToCartBtn = document.getElementById("addToCartBtn");
  const cartFeedbackEl = document.getElementById("cartFeedbackMsg");
  const cartCountEl = document.getElementById("cartCount");

  function syncCartBadge() {
    if (cartCountEl && window.DropPayCart) {
      cartCountEl.textContent = String(window.DropPayCart.getCartCount());
    }
  }

  window.addEventListener("droppay:cart-updated", syncCartBadge);
  syncCartBadge();

  function getQuantity() {
    const raw = qtyInput ? Number(qtyInput.value) : 1;
    if (!Number.isFinite(raw) || raw < 1) return 1;
    return Math.min(20, Math.round(raw));
  }

  function updateTotalPreview() {
    const qty = getQuantity();
    const subtotal = unitPrice * qty;
    const total = subtotal + config.deliveryFee;
    if (totalPreviewEl) {
      totalPreviewEl.textContent = `Total (incl. delivery): ${total.toLocaleString()} ${config.currency}`;
    }
  }

  updateTotalPreview();

  if (isOutOfStock) {
    if (submitBtn) submitBtn.disabled = true;
    if (addToCartBtn) addToCartBtn.disabled = true;
    if (formErrorEl) {
      formErrorEl.textContent = merchantBlocked
        ? "This merchant is currently unavailable."
        : "This product is currently out of stock.";
    }
  }

  if (addToCartBtn) {
    addToCartBtn.addEventListener("click", () => {
      if (isOutOfStock || !window.DropPayCart) return;
      const qty = getQuantity();
      const size = sizeSelect ? sizeSelect.value : "M";
      const chosenImage = getActiveImageSrc();
      const itemForCart = {
        ...product,
        image: chosenImage || product.image,
        color: selectedColor || ""
      };
      const res = window.DropPayCart.addToCart(itemForCart, size, qty);

      if (!res.ok) {
        if (cartFeedbackEl) {
          cartFeedbackEl.style.color = "#b91c1c";
          cartFeedbackEl.textContent = "This product is currently out of stock.";
        }
        return;
      }

      if (cartFeedbackEl) {
        cartFeedbackEl.style.color = "#0f766e";
        const colorText = selectedColor ? `, ${selectedColor}` : "";
        cartFeedbackEl.textContent = `Added ${qty} × ${product.name} (${size}${colorText}) to cart.`;
      }
      syncCartBadge();
    });
  }

  function ensureErrorEl(input) {
    let el = input.parentElement.querySelector(".field-error");
    if (!el) {
      el = document.createElement("span");
      el.className = "field-error";
      input.parentElement.appendChild(el);
    }
    return el;
  }

  function normalizePhone(raw) {
    const digits = String(raw || "").replace(/\D/g, "");
    if (digits.startsWith("251") && digits.length === 12) {
      return "0" + digits.slice(3);
    }
    return digits;
  }

  function validateForm() {
    let valid = true;

    const qty = getQuantity();
    if (qtyInput && (Number(qtyInput.value) < 1 || !Number.isFinite(Number(qtyInput.value)))) {
      const qtyErr = ensureErrorEl(qtyInput);
      qtyErr.textContent = "Quantity must be at least 1.";
      qtyInput.classList.add("input-invalid");
      valid = false;
    } else if (qtyInput) {
      const qtyErr = ensureErrorEl(qtyInput);
      qtyErr.textContent = "";
      qtyInput.classList.remove("input-invalid");
    }

    const nameVal = nameInput.value.trim();
    const nameErr = ensureErrorEl(nameInput);
    if (nameVal.length < 2) {
      nameErr.textContent = "Please enter your full name (at least 2 characters).";
      nameInput.classList.add("input-invalid");
      valid = false;
    } else {
      nameErr.textContent = "";
      nameInput.classList.remove("input-invalid");
    }

    const phoneVal = normalizePhone(phoneInput.value.trim());
    const phoneErr = ensureErrorEl(phoneInput);
    if (!/^(09|07)\d{8}$/.test(phoneVal)) {
      phoneErr.textContent = "Enter a valid Ethiopian number starting with 09 or 07 (10 digits).";
      phoneInput.classList.add("input-invalid");
      valid = false;
    } else {
      phoneErr.textContent = "";
      phoneInput.classList.remove("input-invalid");
    }

    const addrVal = addressInput.value.trim();
    const addrErr = ensureErrorEl(addressInput);
    if (addrVal.length < 5) {
      addrErr.textContent = "Please enter a clear delivery address (city, area, landmark).";
      addressInput.classList.add("input-invalid");
      valid = false;
    } else {
      addrErr.textContent = "";
      addressInput.classList.remove("input-invalid");
    }

    return { valid, qty, nameVal, phoneVal, addrVal };
  }

  [qtyInput, nameInput, phoneInput, addressInput].forEach((inp) => {
    if (!inp) return;
    inp.addEventListener("input", () => {
      updateTotalPreview();
      validateForm();
    });
  });

  if (form) {
    form.setAttribute("novalidate", "true");
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (isOutOfStock || isSubmittingOrder) return;
      if (formErrorEl) formErrorEl.textContent = "";

      const check = validateForm();
      if (!check.valid) return;

      isSubmittingOrder = true;
      const prevBtnText = submitBtn ? submitBtn.textContent : "";
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = "Placing Order...";
      }

      try {
        const subtotal = unitPrice * check.qty;
        const totalPrice = subtotal + config.deliveryFee;
        const orderId = "DP-" + Math.floor(1000 + Math.random() * 9000);
        const clientOrderId = "ord_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);
        const chosenImage = getActiveImageSrc();

        const draftOrder = {
          orderId,
          clientOrderId,
          createdAt: new Date().toISOString(),
          productId: product.id,
          merchantId: product.merchantId || null,
          productName: product.name,
          brand: product.brand,
          category: product.category,
          image: chosenImage,
          productImage: chosenImage,
          size: sizeSelect ? sizeSelect.value : "M",
          color: selectedColor || "",
          selectedColor: selectedColor || "",
          quantity: check.qty,
          unitPrice,
          deliveryFee: config.deliveryFee,
          totalPrice,
          currency: config.currency,
          customerName: check.nameVal,
          customerPhone: check.phoneVal,
          customerAddress: check.addrVal,
          status: "Pending Confirmation",
          statusForMerchant: "Sent to Merchant",
          statusForAdmin: "Sent to Admin",
          payoutStatus: "unpaid"
        };

        let finalOrderId = orderId;

        if (typeof window.DropPaySubmitOrder === "function") {
          const subRes = await window.DropPaySubmitOrder(draftOrder, submitBtn);
          if (!subRes || (!subRes.ok && !subRes.queued)) {
            if (formErrorEl) {
              formErrorEl.textContent = (subRes && subRes.error) || "Could not submit order.";
            }
            return;
          }
          finalOrderId = (subRes.order && subRes.order.orderId) || orderId;
        } else {
          const existing = readJson("droppay_orders", []);
          const list = Array.isArray(existing) ? existing : [];
          list.unshift(draftOrder);
          localStorage.setItem("droppay_orders", JSON.stringify(list));
          localStorage.setItem("droppay_last_order", JSON.stringify(draftOrder));
        }

        window.location.href = `order.html?id=${encodeURIComponent(finalOrderId)}`;
      } finally {
        isSubmittingOrder = false;
        if (submitBtn && !isOutOfStock) {
          submitBtn.disabled = false;
          if (prevBtnText) submitBtn.textContent = prevBtnText;
        }
      }
    });
  }
})();