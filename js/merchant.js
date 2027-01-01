(function () {
  const isLocal =
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";

  const DROPPAY_API_BASE = String(
    window.DROPPAY_API_BASE || (isLocal ? "http://localhost:4000" : "")
  ).replace(/\/+$/, "");

  const SESSION_KEY = "droppay_merchant_session";
  const MERCHANTS_KEY = "droppay_merchants";
  const PRODUCTS_KEY = "droppay_products";
  const ORDERS_KEY = "droppay_orders";
  const RIDERS_KEY = "droppay_riders";
  const CONFIG_KEY = "droppay_config";
  const PASSWORD_RESETS_KEY = "droppay_password_resets";
  const MAX_PRODUCT_PHOTOS = 6;
  const COMPLETED_STATUSES = ["Delivered", "Cancelled"];

  const state = {
    merchant: null,
    products: [],
    orders: [],
    riders: [],
    config: { deliveryFee: 150, currency: "ETB" },
    lastError: ""
  };

  const loginSection = document.getElementById("loginSection");
  const dashboardSection = document.getElementById("dashboardSection");
  const logoutBtn = document.getElementById("logoutBtn");

  const authHeading = document.getElementById("authHeading");
  const authSubtitle = document.getElementById("authSubtitle");
  const loginForm = document.getElementById("loginForm");
  const loginEmail = document.getElementById("loginEmail");
  const loginPassword = document.getElementById("loginPassword");
  const loginError = document.getElementById("loginError");
  const togglePasswordBtn = document.getElementById("togglePasswordBtn");

  const forgotPasswordBtn = document.getElementById("forgotPasswordBtn");
  const forgotPasswordBox = document.getElementById("forgotPasswordBox");
  const forgotEmail = document.getElementById("forgotEmail");
  const forgotPhone = document.getElementById("forgotPhone");
  const forgotSubmitBtn = document.getElementById("forgotSubmitBtn");
  const forgotCancelBtn = document.getElementById("forgotCancelBtn");
  const forgotMessage = document.getElementById("forgotMessage");

  const registerForm = document.getElementById("registerForm");
  const regStoreName = document.getElementById("regStoreName");
  const regEmail = document.getElementById("regEmail");
  const regPhone = document.getElementById("regPhone");
  const regPassword = document.getElementById("regPassword");
  const regPayoutMethod = document.getElementById("regPayoutMethod");
  const regBankName = document.getElementById("regBankName");
  const regAccountName = document.getElementById("regAccountName");
  const regAccountNumber = document.getElementById("regAccountNumber");
  const registerMessage = document.getElementById("registerMessage");
  const toggleRegPasswordBtn = document.getElementById("toggleRegPasswordBtn");

  const merchantNameTitle = document.getElementById("merchantNameTitle");
  const statTotalProducts = document.getElementById("statTotalProducts");
  const statInStock = document.getElementById("statInStock");
  const statTotalOrders = document.getElementById("statTotalOrders");
  const statEarnedAmount = document.getElementById("statEarnedAmount");

  const productForm = document.getElementById("productForm");
  const formHeading = document.getElementById("formHeading");
  const editProductId = document.getElementById("editProductId");
  const prodCategory = document.getElementById("prodCategory");
  const prodName = document.getElementById("prodName");
  const prodBrand = document.getElementById("prodBrand");
  const prodPrice = document.getElementById("prodPrice");
  const prodSizes = document.getElementById("prodSizes");
  const prodStock = document.getElementById("prodStock");
  const prodColors = document.getElementById("prodColors");

  const prodImageFile = document.getElementById("prodImageFile");
  const prodImageData = document.getElementById("prodImageData");
  const prodImagesData = document.getElementById("prodImagesData");
  const prodGalleryPreview = document.getElementById("prodGalleryPreview");
  const prodImagePreviewWrap = document.getElementById("prodImagePreviewWrap");
  const prodImagePreview = document.getElementById("prodImagePreview");
  const clearProdImagesBtn = document.getElementById("clearProdImagesBtn");
  const prodImageInfo = document.getElementById("prodImageInfo");
  const cancelEditBtn = document.getElementById("cancelEditBtn");

  const merchantProductSearch = document.getElementById("merchantProductSearch");
  const productsBody = document.getElementById("merchantProductsBody");
  const ordersBody = document.getElementById("merchantOrdersBody");
  const merchantOrderFilter = document.getElementById("merchantOrderFilter");

  const payoutForm = document.getElementById("payoutForm");
  const pendingEditBanner = document.getElementById("pendingEditBanner");
  const profileStoreName = document.getElementById("profileStoreName");
  const profileEmail = document.getElementById("profileEmail");
  const profilePhone = document.getElementById("profilePhone");
  const payMethod = document.getElementById("payMethod");
  const payBankName = document.getElementById("payBankName");
  const payAccountName = document.getElementById("payAccountName");
  const payAccountNumber = document.getElementById("payAccountNumber");
  const payoutStatusMsg = document.getElementById("payoutStatusMsg");

  const changePasswordForm = document.getElementById("changePasswordForm");
  const currentPasswordInput = document.getElementById("currentPasswordInput");
  const newPasswordInput = document.getElementById("newPasswordInput");
  const confirmPasswordInput = document.getElementById("confirmPasswordInput");
  const passwordChangeMsg = document.getElementById("passwordChangeMsg");
  const mustChangePasswordBanner = document.getElementById("mustChangePasswordBanner");

  let draftMedia = [];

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

  function isValidEtPhone(phone) {
    return /^(09|07)\d{8}$/.test(String(phone || "").trim());
  }

  function getMerchantToken() {
    if (typeof window.getDropPaySessionToken === "function") {
      return String(window.getDropPaySessionToken("merchant") || "").trim();
    }
    return String(
      localStorage.getItem("droppay_merchant_token") ||
        sessionStorage.getItem("droppay_merchant_token") ||
        ""
    ).trim();
  }

  function setMerchantSession(payload) {
    const token = String((payload && payload.token) || "").trim();
    if (token) {
      if (typeof window.setDropPaySessionToken === "function") {
        window.setDropPaySessionToken("merchant", token, true);
      } else {
        localStorage.setItem("droppay_merchant_token", token);
      }
    }
    const merchantObj = (payload && payload.merchant) || payload || null;
    if (merchantObj && merchantObj.id) {
      state.merchant = merchantObj;
      writeJson(SESSION_KEY, merchantObj);
    }
  }

  function clearMerchantSession() {
    if (typeof window.clearDropPayAuth === "function") {
      window.clearDropPayAuth("merchant");
    } else {
      localStorage.removeItem("droppay_merchant_token");
      sessionStorage.removeItem("droppay_merchant_token");
    }
    localStorage.removeItem(SESSION_KEY);
    state.merchant = null;
  }

  async function apiRequest(path, options = {}) {
    const token = getMerchantToken();
    const headers = {
      ...(options.body !== undefined && !(options.body instanceof FormData)
        ? { "Content-Type": "application/json" }
        : {}),
      ...(options.headers || {})
    };
    if (token && !headers.Authorization) {
      headers.Authorization = `Bearer ${token}`;
    }

    const res = await fetch(`${DROPPAY_API_BASE}${path}`, {
      ...options,
      headers
    });

    if (res.status === 401) {
      clearMerchantSession();
      window.dispatchEvent(
        new CustomEvent("droppay:unauthorized", { detail: { role: "merchant" } })
      );
      throw new Error("Session expired. Please sign in again.");
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || data.message || `Request failed (${res.status})`);
    }
    return data;
  }

  function getActiveMerchant() {
    if (state.merchant) return state.merchant;
    const cached = readJson(SESSION_KEY, null);
    if (cached && cached.id) {
      state.merchant = cached;
      return cached;
    }
    return null;
  }

  function getProducts() {
    return Array.isArray(state.products) ? state.products : [];
  }

  function getOrders() {
    return Array.isArray(state.orders) ? state.orders : [];
  }

  function getRidersMap() {
    const list = Array.isArray(state.riders) ? state.riders : [];
    return new Map(list.map((r) => [r.id, r]));
  }

  function getDefaultDeliveryFee() {
    const fee = Number(
      state.config?.deliveryFee ?? window.DROPPAY_CONFIG?.deliveryFee ?? 150
    );
    return Number.isFinite(fee) && fee >= 0 ? fee : 0;
  }

  function getOrderMerchantEarnings(order, productMap) {
    const explicitPrice = Number(order.unitPrice ?? order.productPrice);
    if (Number.isFinite(explicitPrice) && explicitPrice > 0) {
      const qty = Number(order.quantity || 1);
      return explicitPrice * (Number.isFinite(qty) && qty > 0 ? qty : 1);
    }

    const prod = productMap.get(order.productId);
    if (prod && Number.isFinite(Number(prod.price))) {
      const qty = Number(order.quantity || 1);
      return Number(prod.price) * (Number.isFinite(qty) && qty > 0 ? qty : 1);
    }

    const total = Number(order.totalPrice || 0);
    const fee = Number(order.deliveryFee ?? getDefaultDeliveryFee());
    return Math.max(0, total - fee);
  }

  function filterMerchantOrders(orders) {
    const mode = merchantOrderFilter ? merchantOrderFilter.value : "active";
    if (mode === "history") {
      return orders.filter((o) =>
        COMPLETED_STATUSES.includes(o.status || "Pending Confirmation")
      );
    }
    if (mode === "all") return orders;
    return orders.filter(
      (o) => !COMPLETED_STATUSES.includes(o.status || "Pending Confirmation")
    );
  }

  async function syncMerchantData() {
    if (!getMerchantToken()) return;
    state.lastError = "";

    const [meRes, prodRes, ordRes, cfgRes, ridersRes] = await Promise.allSettled([
      apiRequest("/api/auth/merchant/me"),
      apiRequest("/api/merchant/products"),
      apiRequest("/api/merchant/orders"),
      fetch(`${DROPPAY_API_BASE}/api/config`).then((r) => (r.ok ? r.json() : null)),
      apiRequest("/api/merchant/riders")
    ]);

    if (meRes.status === "fulfilled" && meRes.value) {
      const m = meRes.value.merchant || meRes.value;
      if (m && m.id) {
        state.merchant = m;
        writeJson(SESSION_KEY, m);
      }
    }
    if (prodRes.status === "fulfilled") {
      state.products = normalizeList(prodRes.value, ["products", "data", "items"]);
      window.DROPPAY_PRODUCTS = state.products;
      writeJson(PRODUCTS_KEY, state.products);
    }
    if (ordRes.status === "fulfilled") {
      state.orders = normalizeList(ordRes.value, ["orders", "data", "items"]);
      window.DROPPAY_ORDERS = state.orders;
      writeJson(ORDERS_KEY, state.orders);
    }
    if (cfgRes.status === "fulfilled" && cfgRes.value) {
      const cfg = cfgRes.value.config || cfgRes.value;
      state.config = { ...state.config, ...cfg };
      writeJson(CONFIG_KEY, state.config);
    }
    if (ridersRes.status === "fulfilled") {
      state.riders = normalizeList(ridersRes.value, ["riders", "data", "items"]);
      writeJson(RIDERS_KEY, state.riders);
    }
  }

  function openPhotoLightbox(src, title) {
    if (!src) return;
    const overlay = document.createElement("div");
    overlay.style.cssText =
      "position:fixed;inset:0;background:rgba(15,23,42,0.82);display:flex;flex-direction:column;align-items:center;justify-content:center;z-index:9999;padding:18px;gap:10px;";
    overlay.innerHTML = `
      <img src="${escapeHtml(src)}" alt="${escapeHtml(title || "Order product")}" style="max-width:92vw;max-height:82vh;border-radius:10px;background:#fff;box-shadow:0 12px 32px rgba(0,0,0,0.35);" />
      <span style="color:#f8fafc;font-size:0.9rem;">${escapeHtml(title || "Click anywhere to close")}</span>
    `;
    overlay.addEventListener("click", () => overlay.remove());
    document.body.appendChild(overlay);
  }

  function syncDraftMediaInputs(infoText) {
    const images = draftMedia.map((m) => m.src).filter(Boolean);
    if (prodImageData) prodImageData.value = images[0] || "";
    if (prodImagesData) prodImagesData.value = JSON.stringify(images);

    if (!images.length) {
      if (prodGalleryPreview) {
        prodGalleryPreview.innerHTML = "";
        prodGalleryPreview.classList.add("is-hidden");
        prodGalleryPreview.style.display = "none";
      }
      if (prodImagePreviewWrap) {
        prodImagePreviewWrap.classList.add("is-hidden");
        prodImagePreviewWrap.style.display = "none";
      }
      if (prodImagePreview) prodImagePreview.src = "";
      if (prodImageInfo) {
        prodImageInfo.textContent =
          infoText || "Tip: Upload 1 photo to save quickly, or select up to 6 angles/color photos.";
      }
      return;
    }

    if (prodImagePreviewWrap) {
      prodImagePreviewWrap.classList.remove("is-hidden");
      prodImagePreviewWrap.style.display = "flex";
    }
    if (prodImagePreview) prodImagePreview.src = images[0];

    if (prodGalleryPreview) {
      prodGalleryPreview.classList.remove("is-hidden");
      prodGalleryPreview.style.display = "grid";
      prodGalleryPreview.innerHTML = draftMedia
        .map(
          (item, idx) => `
          <div style="border:1px solid #e2e8f0; border-radius:8px; padding:6px; background:#fff; display:flex; flex-direction:column; gap:6px;">
            <div style="position:relative;">
              <img src="${escapeHtml(item.src)}" alt="Photo ${idx + 1}" style="width:100%; height:84px; object-fit:cover; border-radius:6px;" />
              <button type="button" class="btn-remove-media" data-index="${idx}" title="Remove photo" style="position:absolute; top:4px; right:4px; background:rgba(15,23,42,0.75); color:#fff; border:none; border-radius:6px; padding:2px 6px; font-size:0.75rem; cursor:pointer;">×</button>
            </div>
            <span class="muted-label" style="font-size:0.72rem;">${idx === 0 ? "Cover" : `Photo ${idx + 1}`}</span>
            <input type="text" class="media-color-input" data-index="${idx}" value="${escapeHtml(item.color || "")}" placeholder="Color tag (opt.)" style="padding:4px 6px; font-size:0.76rem;" />
          </div>
        `
        )
        .join("");
    }

    const totalKb = Math.round(
      images.reduce((sum, src) => sum + (src.length * 3) / 4, 0) / 1024
    );
    if (prodImageInfo) {
      prodImageInfo.textContent =
        infoText || `${images.length}/${MAX_PRODUCT_PHOTOS} photo(s) ready (~${totalKb} KB total)`;
    }
  }

  function setDraftMediaFromProduct(product) {
    if (!product) {
      draftMedia = [];
      if (prodImageFile) prodImageFile.value = "";
      syncDraftMediaInputs();
      return;
    }

    const rawImages =
      Array.isArray(product.images) && product.images.length
        ? product.images.slice(0, MAX_PRODUCT_PHOTOS)
        : product.image
          ? [product.image]
          : [];

    const variants = Array.isArray(product.variants) ? product.variants : [];
    draftMedia = rawImages.map((src, idx) => {
      const matchedVar = variants.find((v) => Number(v.imageIndex) === idx);
      return { src, color: matchedVar?.color || "" };
    });

    if (prodImageFile) prodImageFile.value = "";
    syncDraftMediaInputs(
      draftMedia.length
        ? `${draftMedia.length} saved photo(s) loaded (upload to add/replace)`
        : ""
    );
  }

  function compressImageFile(file, maxWidth = 700, quality = 0.72) {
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

  if (prodImageFile) {
    prodImageFile.addEventListener("change", async () => {
      const files = Array.from(prodImageFile.files || []);
      if (!files.length) return;
      const validFiles = files.filter((f) => f.type.startsWith("image/"));
      if (!validFiles.length) {
        alert("Please select valid image files.");
        prodImageFile.value = "";
        return;
      }

      const remainingSlots = MAX_PRODUCT_PHOTOS - draftMedia.length;
      if (remainingSlots <= 0) {
        alert(`Maximum of ${MAX_PRODUCT_PHOTOS} photos reached.`);
        prodImageFile.value = "";
        return;
      }

      const selectedFiles = validFiles.slice(0, remainingSlots);
      const skippedCount = validFiles.length - selectedFiles.length;

      try {
        if (prodImageInfo) prodImageInfo.textContent = "Compressing photos...";
        const compressedList = await Promise.all(
          selectedFiles.map((f) => compressImageFile(f, 700, 0.72))
        );
        compressedList.forEach((src) => draftMedia.push({ src, color: "" }));
        const note =
          skippedCount > 0
            ? `Added ${selectedFiles.length} photo(s) (limit ${MAX_PRODUCT_PHOTOS}; ${skippedCount} skipped).`
            : undefined;
        prodImageFile.value = "";
        syncDraftMediaInputs(note);
      } catch (err) {
        alert(err.message || "Could not process selected images.");
        prodImageFile.value = "";
        syncDraftMediaInputs();
      }
    });
  }

  if (prodGalleryPreview) {
    prodGalleryPreview.addEventListener("click", (e) => {
      const removeBtn = e.target.closest(".btn-remove-media");
      if (!removeBtn) return;
      const idx = Number(removeBtn.getAttribute("data-index"));
      if (!Number.isInteger(idx) || idx < 0 || idx >= draftMedia.length) return;
      draftMedia.splice(idx, 1);
      syncDraftMediaInputs();
    });

    prodGalleryPreview.addEventListener("input", (e) => {
      const input = e.target.closest(".media-color-input");
      if (!input) return;
      const idx = Number(input.getAttribute("data-index"));
      if (!Number.isInteger(idx) || !draftMedia[idx]) return;
      draftMedia[idx].color = input.value;
    });
  }

  if (clearProdImagesBtn) {
    clearProdImagesBtn.addEventListener("click", () => setDraftMediaFromProduct(null));
  }

  // Auth tabs
  document.querySelectorAll(".auth-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.getAttribute("data-auth");
      document.querySelectorAll(".auth-tab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");

      const isRegister = mode === "register";
      if (loginForm) {
        loginForm.classList.toggle("is-hidden", isRegister);
        loginForm.style.display = isRegister ? "none" : "flex";
      }
      if (registerForm) {
        registerForm.classList.toggle("is-hidden", !isRegister);
        registerForm.style.display = isRegister ? "flex" : "none";
      }
      if (forgotPasswordBox) {
        forgotPasswordBox.classList.add("is-hidden");
        forgotPasswordBox.style.display = "none";
      }
      if (authHeading) {
        authHeading.textContent = isRegister ? "Create Merchant Account" : "Merchant Sign In";
      }
      if (authSubtitle) {
        authSubtitle.textContent = isRegister
          ? "Register your store and payout account. Admin approval is required before accessing the dashboard."
          : "Sign in to manage your products and view incoming orders.";
      }
      if (loginError) loginError.textContent = "";
      if (registerMessage) {
        registerMessage.style.color = "";
        registerMessage.textContent = "";
      }
    });
  });

  // Forgot password
  if (forgotPasswordBtn && forgotPasswordBox) {
    forgotPasswordBtn.addEventListener("click", () => {
      if (forgotEmail && loginEmail && !forgotEmail.value) {
        forgotEmail.value = loginEmail.value.trim();
      }
      if (forgotMessage) {
        forgotMessage.style.color = "";
        forgotMessage.textContent = "";
      }
      forgotPasswordBox.classList.remove("is-hidden");
      forgotPasswordBox.style.display = "flex";
    });
  }

  if (forgotCancelBtn && forgotPasswordBox) {
    forgotCancelBtn.addEventListener("click", () => {
      forgotPasswordBox.classList.add("is-hidden");
      forgotPasswordBox.style.display = "none";
    });
  }

  if (forgotSubmitBtn) {
    forgotSubmitBtn.addEventListener("click", async () => {
      const email = (forgotEmail ? forgotEmail.value : "").trim().toLowerCase();
      const phone = (forgotPhone ? forgotPhone.value : "").trim();
      if (!forgotMessage) return;

      forgotMessage.style.color = "";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        forgotMessage.textContent = "Please enter a valid registered email.";
        return;
      }
      if (!isValidEtPhone(phone)) {
        forgotMessage.textContent = "Phone must start with 09 or 07 and have 10 digits.";
        return;
      }

      try {
        await apiRequest("/api/auth/merchant/forgot-password", {
          method: "POST",
          body: JSON.stringify({ email, phone })
        });
        forgotMessage.style.color = "#0f766e";
        forgotMessage.textContent =
          "Reset request submitted. Admin will verify your account and issue a one-time reset.";
      } catch (err) {
        forgotMessage.style.color = "#b91c1c";
        forgotMessage.textContent = err.message || "Failed to submit reset request.";
      }
    });
  }

  // Show / Hide password
  if (togglePasswordBtn && loginPassword) {
    togglePasswordBtn.addEventListener("click", () => {
      const isHidden = loginPassword.type === "password";
      loginPassword.type = isHidden ? "text" : "password";
      togglePasswordBtn.textContent = isHidden ? "Hide" : "Show";
    });
  }

  if (toggleRegPasswordBtn && regPassword) {
    toggleRegPasswordBtn.addEventListener("click", () => {
      const isHidden = regPassword.type === "password";
      regPassword.type = isHidden ? "text" : "password";
      toggleRegPasswordBtn.textContent = isHidden ? "Hide" : "Show";
    });
  }

  // Login via Backend API
  if (loginForm) {
    loginForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = loginEmail.value.trim().toLowerCase();
      const pass = loginPassword.value;
      if (loginError) loginError.textContent = "";

      const submitBtn = loginForm.querySelector("button[type='submit']");
      if (submitBtn) submitBtn.disabled = true;

      try {
        const res = await fetch(`${DROPPAY_API_BASE}/api/auth/merchant/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password: pass })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.token) {
          throw new Error(data.error || "Invalid email or password.");
        }
        setMerchantSession(data);
        loginPassword.value = "";
        await renderApp();
      } catch (err) {
        if (loginError) loginError.textContent = err.message || "Invalid email or password.";
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  // Register via Backend API
  if (registerForm) {
    registerForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (registerMessage) registerMessage.style.color = "";

      const name = regStoreName.value.trim();
      const email = regEmail.value.trim().toLowerCase();
      const phone = regPhone.value.trim();
      const password = regPassword.value;
      const payoutMethod = regPayoutMethod ? regPayoutMethod.value : "Bank Transfer";
      const bankName = regBankName ? regBankName.value.trim() : "";
      const accountName = regAccountName ? regAccountName.value.trim() : "";
      const accountNumber = regAccountNumber ? regAccountNumber.value.trim() : "";

      if (!name || !email || !phone || !password || !bankName || !accountName || !accountNumber) {
        if (registerMessage) registerMessage.textContent = "Please fill in all store and payout account fields.";
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        if (registerMessage) registerMessage.textContent = "Please enter a valid email address.";
        return;
      }
      if (!isValidEtPhone(phone)) {
        if (registerMessage) registerMessage.textContent = "Phone must start with 09 or 07 and have 10 digits.";
        return;
      }
      if (password.length < 6) {
        if (registerMessage) registerMessage.textContent = "Password must be at least 6 characters.";
        return;
      }

      try {
        await apiRequest("/api/auth/merchant/register", {
          method: "POST",
          body: JSON.stringify({
            name,
            email,
            phone,
            password,
            payoutAccount: { method: payoutMethod, bankName, accountName, accountNumber }
          })
        });
        registerForm.reset();
        if (registerMessage) {
          registerMessage.style.color = "#0f766e";
          registerMessage.textContent =
            "Account & payout details submitted! Status: Pending Admin Approval.";
        }
      } catch (err) {
        if (registerMessage) {
          registerMessage.style.color = "#b91c1c";
          registerMessage.textContent = err.message || "Registration failed.";
        }
      }
    });
  }

  // Save Store Profile
  if (payoutForm) {
    payoutForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const merchant = getActiveMerchant();
      if (!merchant) return;
      if (payoutStatusMsg) payoutStatusMsg.style.color = "";

      const nextName = profileStoreName ? profileStoreName.value.trim() : merchant.name;
      const nextEmail = profileEmail
        ? profileEmail.value.trim().toLowerCase()
        : String(merchant.email || "").toLowerCase();
      const nextPhone = profilePhone
        ? profilePhone.value.trim()
        : String(merchant.phone || "").trim();
      const method = payMethod ? payMethod.value : "Bank Transfer";
      const bankName = payBankName ? payBankName.value.trim() : "";
      const accountName = payAccountName ? payAccountName.value.trim() : "";
      const accountNumber = payAccountNumber ? payAccountNumber.value.trim() : "";

      if (!nextName || !nextEmail || !nextPhone || !bankName || !accountName || !accountNumber) {
        if (payoutStatusMsg) payoutStatusMsg.textContent = "Please complete all store and payout fields.";
        return;
      }

      try {
        const res = await apiRequest("/api/merchant/profile", {
          method: "PUT",
          body: JSON.stringify({
            name: nextName,
            email: nextEmail,
            phone: nextPhone,
            payoutAccount: { method, bankName, accountName, accountNumber }
          })
        });
        if (res && res.merchant) {
          state.merchant = res.merchant;
          writeJson(SESSION_KEY, res.merchant);
        }
        if (payoutStatusMsg) {
          payoutStatusMsg.style.color = "#0f766e";
          payoutStatusMsg.textContent =
            res.message || "Profile & payout details updated.";
        }
        await syncMerchantData();
        renderDashboard(getActiveMerchant());
      } catch (err) {
        if (payoutStatusMsg) {
          payoutStatusMsg.style.color = "#b91c1c";
          payoutStatusMsg.textContent = err.message || "Failed to save profile.";
        }
      }
    });
  }

  // Change Password
  if (changePasswordForm) {
    changePasswordForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const merchant = getActiveMerchant();
      if (!merchant || !passwordChangeMsg) return;

      passwordChangeMsg.style.color = "";
      const currentPassword = currentPasswordInput ? currentPasswordInput.value : "";
      const newPassword = newPasswordInput ? newPasswordInput.value : "";
      const confirmPassword = confirmPasswordInput ? confirmPasswordInput.value : "";

      if (!currentPassword || newPassword.length < 6 || newPassword !== confirmPassword) {
        passwordChangeMsg.textContent =
          "Enter current password, a 6+ char new password, and matching confirmation.";
        return;
      }

      try {
        await apiRequest("/api/auth/merchant/change-password", {
          method: "POST",
          body: JSON.stringify({ currentPassword, newPassword })
        });
        changePasswordForm.reset();
        passwordChangeMsg.style.color = "#0f766e";
        passwordChangeMsg.textContent = "Password updated.";
        await syncMerchantData();
        renderDashboard(getActiveMerchant());
      } catch (err) {
        passwordChangeMsg.style.color = "#b91c1c";
        passwordChangeMsg.textContent = err.message || "Failed to update password.";
      }
    });
  }

  // Logout
  if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
      const token = getMerchantToken();
      if (token) {
        try {
          await fetch(`${DROPPAY_API_BASE}/api/auth/merchant/logout`, {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` }
          });
        } catch (_) {}
      }
      clearMerchantSession();
      await renderApp();
    });
  }

  window.addEventListener("droppay:unauthorized", (e) => {
    if (e?.detail?.role === "merchant") {
      clearMerchantSession();
      if (loginError) loginError.textContent = "Session expired. Please sign in again.";
      renderApp();
    }
  });

  // Tabs
  document.querySelectorAll(".tab-btn:not(.auth-tab)").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn:not(.auth-tab)").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((p) => {
        p.classList.add("is-hidden");
        p.style.display = "none";
      });
      btn.classList.add("active");
      const target = document.getElementById(btn.getAttribute("data-tab"));
      if (target) {
        target.classList.remove("is-hidden");
        target.style.display = "block";
      }
    });
  });

  if (merchantOrderFilter) {
    merchantOrderFilter.addEventListener("change", () => {
      const merchant = getActiveMerchant();
      if (merchant) renderDashboard(merchant);
    });
  }

  if (merchantProductSearch) {
    merchantProductSearch.addEventListener("input", () => {
      const merchant = getActiveMerchant();
      if (merchant) renderDashboard(merchant);
    });
  }

  function resetProductForm() {
    if (!productForm) return;
    productForm.reset();
    if (editProductId) editProductId.value = "";
    if (formHeading) formHeading.textContent = "Add New Product";
    if (cancelEditBtn) {
      cancelEditBtn.classList.add("is-hidden");
      cancelEditBtn.style.display = "none";
    }
    setDraftMediaFromProduct(null);
  }

  if (cancelEditBtn) {
    cancelEditBtn.addEventListener("click", resetProductForm);
  }

  // Save (Add or Edit) Product via Backend API
  if (productForm) {
    productForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const merchant = getActiveMerchant();
      if (!merchant) return;

      const name = prodName.value.trim();
      const brand = prodBrand.value.trim();
      const price = Number(prodPrice.value);
      const images = draftMedia.slice(0, MAX_PRODUCT_PHOTOS).map((m) => m.src).filter(Boolean);

      if (!name || !brand || !Number.isFinite(price) || price <= 0) {
        alert("Please fill in product name, brand, and a valid price.");
        return;
      }
      if (!images.length) {
        alert("Please upload at least 1 product photo.");
        return;
      }

      const sizes = prodSizes.value
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const typedColors = prodColors
        ? prodColors.value.split(",").map((c) => c.trim()).filter(Boolean)
        : [];
      const taggedColors = draftMedia
        .slice(0, MAX_PRODUCT_PHOTOS)
        .map((m) => (m.color || "").trim())
        .filter(Boolean);
      const colors = Array.from(new Set([...typedColors, ...taggedColors]));

      const variants = colors.map((color) => {
        const lower = color.toLowerCase();
        const matchedIdx = draftMedia.findIndex(
          (m) => (m.color || "").trim().toLowerCase() === lower
        );
        return {
          color,
          imageIndex: matchedIdx >= 0 ? matchedIdx : 0,
          inStock: prodStock.value === "true"
        };
      });

      const payload = {
        merchantId: merchant.id,
        category: prodCategory.value,
        name,
        brand,
        price,
        sizes: sizes.length ? sizes : ["M"],
        colors,
        variants,
        inStock: prodStock.value === "true",
        image: images[0],
        images
      };

      const editingId = editProductId ? editProductId.value : "";

      try {
        if (editingId) {
          await apiRequest(`/api/merchant/products/${encodeURIComponent(editingId)}`, {
            method: "PUT",
            body: JSON.stringify(payload)
          });
        } else {
          await apiRequest("/api/merchant/products", {
            method: "POST",
            body: JSON.stringify(payload)
          });
        }
        resetProductForm();
        await syncMerchantData();
        renderDashboard(getActiveMerchant());
      } catch (err) {
        alert(err.message || "Failed to save product.");
      }
    });
  }

  // Edit / Delete actions
  if (productsBody) {
    productsBody.addEventListener("click", async (e) => {
      const merchant = getActiveMerchant();
      if (!merchant) return;

      const editBtn = e.target.closest(".btn-edit-prod");
      const delBtn = e.target.closest(".btn-del-prod");

      if (editBtn) {
        const id = editBtn.getAttribute("data-id");
        const item = getProducts().find((p) => String(p.id) === String(id));
        if (!item) return;

        if (editProductId) editProductId.value = item.id;
        prodCategory.value = item.category;
        prodName.value = item.name;
        prodBrand.value = item.brand;
        prodPrice.value = item.price;
        prodSizes.value = (item.sizes || []).join(", ");
        if (prodColors) prodColors.value = (item.colors || []).join(", ");
        prodStock.value = item.inStock === false ? "false" : "true";
        setDraftMediaFromProduct(item);

        if (formHeading) formHeading.textContent = "Edit Product: " + item.name;
        if (cancelEditBtn) {
          cancelEditBtn.classList.remove("is-hidden");
          cancelEditBtn.style.display = "inline-block";
        }
        window.scrollTo({ top: 0, behavior: "smooth" });
      }

      if (delBtn) {
        const id = delBtn.getAttribute("data-id");
        try {
          await apiRequest(`/api/merchant/products/${encodeURIComponent(id)}`, {
            method: "DELETE"
          });
          if (editProductId && editProductId.value === id) resetProductForm();
          await syncMerchantData();
          renderDashboard(getActiveMerchant());
        } catch (err) {
          alert(err.message || "Failed to delete product.");
        }
      }
    });
  }

  // Order photo lightbox, handover & preparing
  if (ordersBody) {
    ordersBody.addEventListener("click", async (e) => {
      const merchant = getActiveMerchant();
      if (!merchant) return;

      const thumb = e.target.closest(".order-photo-thumb");
      if (thumb) {
        openPhotoLightbox(
          thumb.getAttribute("data-full-src"),
          thumb.getAttribute("data-title")
        );
        return;
      }

      const handoverBtn = e.target.closest(".btn-confirm-handover");
      if (handoverBtn) {
        const orderId = handoverBtn.getAttribute("data-order-id");
        try {
          await apiRequest(`/api/orders/${encodeURIComponent(orderId)}/handover`, {
            method: "POST",
            body: JSON.stringify({ merchantName: merchant.name })
          });
          await syncMerchantData();
          renderDashboard(getActiveMerchant());
        } catch (err) {
          alert(err.message || "Failed to confirm handover.");
        }
        return;
      }

      const btn = e.target.closest(".btn-prepare-order");
      if (!btn) return;
      const orderId = btn.getAttribute("data-order-id");

      try {
        await apiRequest(`/api/merchant/orders/${encodeURIComponent(orderId)}/prepare`, {
          method: "POST",
          body: JSON.stringify({ status: "Preparing by Merchant" })
        });
        await syncMerchantData();
        renderDashboard(getActiveMerchant());
      } catch (err) {
        alert(err.message || "Failed to update order.");
      }
    });
  }

  function renderDashboard(merchant) {
    if (!merchant) return;
    const allProducts = getProducts();
    const productMap = new Map(allProducts.map((p) => [p.id, p]));
    const ridersMap = getRidersMap();
    const myProducts = allProducts.filter(
      (p) => !p.merchantId || String(p.merchantId) === String(merchant.id)
    );
    const myOrders = getOrders();
    const visibleOrders = filterMerchantOrders(myOrders);
    const filterMode = merchantOrderFilter ? merchantOrderFilter.value : "active";

    const deliveredOrders = myOrders.filter((o) => o.status === "Delivered");
    const earnedTotal = deliveredOrders.reduce(
      (sum, o) => sum + getOrderMerchantEarnings(o, productMap),
      0
    );
    const settledTotal = deliveredOrders
      .filter((o) => o.payoutStatus === "settled")
      .reduce((sum, o) => sum + getOrderMerchantEarnings(o, productMap), 0);
    const pendingPayoutTotal = Math.max(0, earnedTotal - settledTotal);

    if (merchantNameTitle) merchantNameTitle.textContent = merchant.name;
    if (statTotalProducts) statTotalProducts.textContent = myProducts.length;
    if (statInStock) {
      statInStock.textContent = myProducts.filter((p) => p.inStock !== false).length;
    }
    if (statTotalOrders) statTotalOrders.textContent = myOrders.length;
    if (statEarnedAmount) {
      statEarnedAmount.innerHTML = `${earnedTotal.toLocaleString()} ETB<div class="muted-label" style="font-size:0.75rem; font-weight:400;">Pending: ${pendingPayoutTotal.toLocaleString()} • Paid: ${settledTotal.toLocaleString()}</div>`;
    }

    if (mustChangePasswordBanner) {
      const needsReset = Boolean(merchant.mustChangePassword);
      mustChangePasswordBanner.classList.toggle("is-hidden", !needsReset);
      mustChangePasswordBanner.style.display = needsReset ? "block" : "none";
    }

    const pendingReq = merchant.pendingEditRequest;
    const reqChanges =
      pendingReq && pendingReq.status === "pending_admin_approval"
        ? pendingReq.changes
        : null;
    const payout = merchant.payoutAccount || {};

    if (profileStoreName) profileStoreName.value = merchant.name || "";
    if (profileEmail) profileEmail.value = (reqChanges && reqChanges.email) || merchant.email || "";
    if (profilePhone) profilePhone.value = (reqChanges && reqChanges.phone) || merchant.phone || "";

    const displayPayout = (reqChanges && reqChanges.payoutAccount) || payout;
    if (payMethod) payMethod.value = displayPayout.method || "Bank Transfer";
    if (payBankName) payBankName.value = displayPayout.bankName || "";
    if (payAccountName) payAccountName.value = displayPayout.accountName || "";
    if (payAccountNumber) payAccountNumber.value = displayPayout.accountNumber || "";

    if (pendingEditBanner) {
      if (reqChanges) {
        const nextP = reqChanges.payoutAccount || {};
        pendingEditBanner.classList.remove("is-hidden");
        pendingEditBanner.style.display = "block";
        pendingEditBanner.innerHTML = `<strong style="color:#b45309;">Pending Admin Approval:</strong> Requested email: <strong>${escapeHtml(reqChanges.email || "—")}</strong> • phone: <strong>${escapeHtml(reqChanges.phone || "—")}</strong> • payout: <strong>${escapeHtml(nextP.method || "")} ${escapeHtml(nextP.bankName || "")} (${escapeHtml(nextP.accountNumber || "")})</strong>.`;
      } else {
        pendingEditBanner.classList.add("is-hidden");
        pendingEditBanner.style.display = "none";
        pendingEditBanner.innerHTML = "";
      }
    }

    const prodQuery = (merchantProductSearch ? merchantProductSearch.value : "")
      .trim()
      .toLowerCase();
    const filteredProducts = prodQuery
      ? myProducts.filter((p) =>
          [p.name, p.brand, p.category, ...(p.sizes || []), ...(p.colors || [])]
            .filter(Boolean)
            .join(" ")
            .toLowerCase()
            .includes(prodQuery)
        )
      : myProducts;

    if (productsBody) {
      if (!filteredProducts.length) {
        const emptyMsg = myProducts.length
          ? "No matching products found."
          : "No products uploaded yet.";
        productsBody.innerHTML = `<tr><td colspan="6" class="muted-label">${emptyMsg}</td></tr>`;
      } else {
        productsBody.innerHTML = filteredProducts
          .map((p) => {
            const photoCount =
              Array.isArray(p.images) && p.images.length
                ? p.images.length
                : p.image
                  ? 1
                  : 0;
            const colorsText = (p.colors || []).join(", ");
            return `
              <tr>
                <td>
                  <div style="display:flex; align-items:center; gap:10px;">
                    <img src="${escapeHtml(p.image)}" alt="${escapeHtml(p.name)}" class="table-thumb" />
                    <div>
                      <strong>${escapeHtml(p.name)}</strong><br />
                      <span class="muted-label">${escapeHtml(p.brand)} • ${photoCount} photo${photoCount === 1 ? "" : "s"}</span>
                      ${colorsText ? `<br /><span class="muted-label">Colors: ${escapeHtml(colorsText)}</span>` : ""}
                    </div>
                  </div>
                </td>
                <td style="text-transform:capitalize;">${escapeHtml(p.category)}</td>
                <td><strong>${Number(p.price).toLocaleString()} ETB</strong></td>
                <td>${escapeHtml((p.sizes || []).join(", "))}</td>
                <td>
                  <span class="status-pill ${p.inStock === false ? "pill-out" : "pill-in"}">
                    ${p.inStock === false ? "Out of Stock" : "In Stock"}
                  </span>
                </td>
                <td>
                  <div style="display:flex; gap:6px;">
                    <button type="button" class="btn-copy btn-edit-prod" data-id="${escapeHtml(p.id)}">Edit</button>
                    <button type="button" class="btn-copy btn-danger btn-del-prod" data-id="${escapeHtml(p.id)}">Delete</button>
                  </div>
                </td>
              </tr>
            `;
          })
          .join("");
      }
    }

    if (ordersBody) {
      if (!visibleOrders.length) {
        const emptyMsg =
          filterMode === "history"
            ? "No delivered or cancelled orders in history."
            : filterMode === "all"
              ? "No orders for your products yet."
              : "No active orders right now.";
        ordersBody.innerHTML = `<tr><td colspan="6" class="muted-label">${emptyMsg}</td></tr>`;
      } else {
        ordersBody.innerHTML = visibleOrders
          .map((o) => {
            const orderCode = o.orderId || o.id;
            const status = o.status || "Pending Confirmation";
            const isCompleted = COMPLETED_STATUSES.includes(status);
           const isSettled = o.payoutStatus === "settled" || Boolean(o.paidAt);
const pillClass = isSettled
  ? "pill-paid"
  : status === "Cancelled"
    ? "pill-out"
    : "pill-in";
const statusLabel = isSettled ? "Paid" : o.statusForMerchant || status;
            const qty = Math.max(1, Number(o.quantity || 1));

            const prodObj = productMap.get(o.productId);
            const orderImg = o.productImage || (prodObj && prodObj.image) || "";
            const thumbHtml = orderImg
              ? `<img src="${escapeHtml(orderImg)}" alt="${escapeHtml(o.productName)}" class="table-thumb order-photo-thumb" data-full-src="${escapeHtml(orderImg)}" data-title="${escapeHtml(o.productName)}" style="cursor:zoom-in;" />`
              : "";

            const riderObj = o.riderId ? ridersMap.get(o.riderId) : null;
            const riderName = o.riderName || (riderObj && riderObj.name) || "";
            const riderPhone = (riderObj && riderObj.phone) || "";
            const pickupCode = o.pickupCode || "";

            const riderBadge = riderName
              ? `<div class="muted-label" style="margin-top:4px;">
                   Rider: <strong>${escapeHtml(riderName)}</strong>${riderPhone ? ` (${escapeHtml(riderPhone)})` : ""}
                   ${pickupCode ? `• Code: <strong>${escapeHtml(pickupCode)}</strong>` : ""}
                 </div>`
              : `<div class="muted-label" style="margin-top:4px;">Rider: Unassigned</div>`;

            const colorMeta =
              o.color || o.selectedColor
                ? ` • Color: <strong>${escapeHtml(o.color || o.selectedColor)}</strong>`
                : "";

            let actionHtml = `<span class="muted-label">${escapeHtml(status)}</span>`;
            if (!isCompleted) {
              const buttons = [];
              if (
                o.statusForMerchant !== "Preparing" &&
                status === "Pending Confirmation"
              ) {
                buttons.push(
                  `<button type="button" class="btn-copy btn-prepare-order" data-order-id="${escapeHtml(orderCode)}">Mark Preparing</button>`
                );
              } else if (!o.merchantHandoverConfirmed && riderName) {
                buttons.push(
                  `<button type="button" class="btn-copy btn-approve btn-confirm-handover" data-order-id="${escapeHtml(orderCode)}">Confirm Handover</button>`
                );
              } else if (o.merchantHandoverConfirmed) {
                buttons.push(
                  `<span class="muted-label" style="color:#0f766e;">Handover Verified</span>`
                );
              } else {
                buttons.push(`<span class="muted-label">Ready</span>`);
              }
              actionHtml = `<div style="display:flex; gap:6px; flex-wrap:wrap;">${buttons.join("")}</div>`;
            }

            const disputeBadge = o.disputeResolution
              ? `<div class="dp-dispute-badge" style="margin-top:6px; padding:4px 8px; border-radius:6px; font-size:0.78rem; font-weight:600; display:inline-block; width:fit-content; background:rgba(245,158,11,0.16); border:1px solid rgba(245,158,11,0.45); color:#92400e;">Dispute: ${escapeHtml(o.disputeResolution)}</div>`
              : "";

            return `
              <tr data-order-id="${escapeHtml(orderCode)}">
                <td><strong>${escapeHtml(orderCode)}</strong></td>
                <td>
                  <div style="display:flex; align-items:center; gap:10px;">
                    ${thumbHtml}
                    <div>
                      ${escapeHtml(o.productName)}<br />
                      <span class="muted-label">Size: ${escapeHtml(o.size || "—")} • Qty: ${qty}${colorMeta}</span>
                      ${riderBadge}
                    </div>
                  </div>
                </td>
                <td>${escapeHtml(o.customerName)}<br /><span class="muted-label">${escapeHtml(o.customerPhone)} • ${escapeHtml(o.customerAddress)}</span></td>
                <td><strong>${Number(o.totalPrice).toLocaleString()} ${escapeHtml(o.currency || "ETB")}</strong></td>
                <td><span class="status-pill ${pillClass}">${escapeHtml(statusLabel)}</span>${disputeBadge}</td>
                <td>${actionHtml}</td>
              </tr>
            `;
          })
          .join("");
      }
    }
  }

  async function renderApp() {
    const token = getMerchantToken();
    const merchant = getActiveMerchant();
    if (token || merchant) {
      if (loginSection) {
        loginSection.classList.add("is-hidden");
        loginSection.style.display = "none";
      }
      if (dashboardSection) {
        dashboardSection.classList.remove("is-hidden");
        dashboardSection.style.display = "block";
      }
      if (logoutBtn) {
        logoutBtn.classList.remove("is-hidden");
        logoutBtn.style.display = "inline-block";
      }
      await syncMerchantData();
      renderDashboard(getActiveMerchant());
    } else {
      if (loginSection) {
        loginSection.classList.remove("is-hidden");
        loginSection.style.display = "block";
      }
      if (dashboardSection) {
        dashboardSection.classList.add("is-hidden");
        dashboardSection.style.display = "none";
      }
      if (logoutBtn) {
        logoutBtn.classList.add("is-hidden");
        logoutBtn.style.display = "none";
      }
    }
  }

  renderApp();

  setInterval(async () => {
    if (!getMerchantToken() || document.visibilityState !== "visible") return;
    const el = document.activeElement;
    const isTyping =
      el && (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA");
    if (isTyping) return;
    await syncMerchantData();
    renderDashboard(getActiveMerchant());
  }, 8000);
})();