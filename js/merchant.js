(function () {
  const DROPPAY_API_BASE =
  window.DROPPAY_API_BASE ||
  (window.location.hostname === "localhost" ||
  window.location.hostname === "127.0.0.1"
    ? "http://localhost:4000"
    : "");
  const SESSION_KEY = "droppay_merchant_session";
  const MERCHANTS_KEY = "droppay_merchants";
  const PRODUCTS_KEY = "droppay_products";
  const ORDERS_KEY = "droppay_orders";
  const RIDERS_KEY = "droppay_riders";
  const CONFIG_KEY = "droppay_config";
  const PASSWORD_RESETS_KEY = "droppay_password_resets";
  const MAX_PRODUCT_PHOTOS = 6;

  const loginSection = document.getElementById("loginSection");
  const dashboardSection = document.getElementById("dashboardSection");
  const logoutBtn = document.getElementById("logoutBtn");

  // Auth tabs & forms
  const authHeading = document.getElementById("authHeading");
  const authSubtitle = document.getElementById("authSubtitle");
  const loginForm = document.getElementById("loginForm");
  const loginEmail = document.getElementById("loginEmail");
  const loginPassword = document.getElementById("loginPassword");
  const loginError = document.getElementById("loginError");
  const togglePasswordBtn = document.getElementById("togglePasswordBtn");

  // Forgot password elements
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

  // Dashboard elements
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

  // File upload + compressed multi-photo preview elements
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

  // Account, Payout & Password Change elements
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

  const COMPLETED_STATUSES = ["Delivered", "Cancelled"];

  // Draft gallery state: [{ src: string, color: string }]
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

  function getMerchants() {
    const stored = readJson(MERCHANTS_KEY, null);
    if (Array.isArray(stored) && stored.length) return stored;
    return window.DROPPAY_MERCHANTS || [];
  }

  function saveMerchants(list) {
    localStorage.setItem(MERCHANTS_KEY, JSON.stringify(list));
    window.DROPPAY_MERCHANTS = list;
  }

  function getPasswordResets() {
    const list = readJson(PASSWORD_RESETS_KEY, []);
    return Array.isArray(list) ? list : [];
  }

  function savePasswordResets(list) {
    localStorage.setItem(PASSWORD_RESETS_KEY, JSON.stringify(list));
  }

  function getRidersMap() {
    const list = readJson(RIDERS_KEY, []);
    return new Map((Array.isArray(list) ? list : []).map((r) => [r.id, r]));
  }

  function isValidEtPhone(phone) {
    return /^(09|07)\d{8}$/.test(String(phone || "").trim());
  }

  function getProducts() {
    return readJson(PRODUCTS_KEY, []);
  }

  function saveProducts(list) {
    localStorage.setItem(PRODUCTS_KEY, JSON.stringify(list));
    window.DROPPAY_PRODUCTS = list;
  }

  function getOrders() {
    return readJson(ORDERS_KEY, []);
  }

  function getDefaultDeliveryFee() {
    const cfg = readJson(CONFIG_KEY, null);
    const fee = Number(cfg?.deliveryFee ?? window.DROPPAY_CONFIG?.deliveryFee ?? 150);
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

  function getActiveMerchant() {
    const session = readJson(SESSION_KEY, null);
    if (!session) return null;
    const latest = getMerchants().find((m) => m.id === session.id);
    return latest ? { ...session, ...latest } : session;
  }

  function filterMerchantOrders(orders) {
    const mode = merchantOrderFilter ? merchantOrderFilter.value : "active";
    if (mode === "history") {
      return orders.filter((o) => COMPLETED_STATUSES.includes(o.status || "Pending Confirmation"));
    }
    if (mode === "all") {
      return orders;
    }
    return orders.filter((o) => !COMPLETED_STATUSES.includes(o.status || "Pending Confirmation"));
  }

  function appendMerchantHistory(order, merchantName, statusLabel, note) {
    const prev = Array.isArray(order.statusHistory) ? order.statusHistory : [];
    return [
      ...prev,
      {
        status: statusLabel,
        by: merchantName,
        role: "merchant",
        note: note || "",
        at: new Date().toISOString()
      }
    ];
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
              <button
                type="button"
                class="btn-remove-media"
                data-index="${idx}"
                title="Remove photo"
                style="position:absolute; top:4px; right:4px; background:rgba(15,23,42,0.75); color:#fff; border:none; border-radius:6px; padding:2px 6px; font-size:0.75rem; cursor:pointer;"
              >×</button>
            </div>
            <span class="muted-label" style="font-size:0.72rem;">${idx === 0 ? "Cover" : `Photo ${idx + 1}`}</span>
            <input
              type="text"
              class="media-color-input"
              data-index="${idx}"
              value="${escapeHtml(item.color || "")}"
              placeholder="Color tag (opt.)"
              style="padding:4px 6px; font-size:0.76rem;"
            />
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

    const rawImages = Array.isArray(product.images) && product.images.length
      ? product.images.slice(0, MAX_PRODUCT_PHOTOS)
      : product.image
        ? [product.image]
        : [];

    const variants = Array.isArray(product.variants) ? product.variants : [];
    draftMedia = rawImages.map((src, idx) => {
      const matchedVar = variants.find((v) => Number(v.imageIndex) === idx);
      return {
        src,
        color: matchedVar?.color || ""
      };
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
        alert(`Maximum of ${MAX_PRODUCT_PHOTOS} photos reached. Remove one to add another.`);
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

        const note = skippedCount > 0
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
    clearProdImagesBtn.addEventListener("click", () => {
      setDraftMediaFromProduct(null);
    });
  }

  // Auth tabs (Sign In / Create Account)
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

  // Forgot password toggle & submit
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
    forgotSubmitBtn.addEventListener("click", () => {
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

      const resets = getPasswordResets();
      const duplicate = resets.some((r) => r.email === email && r.status === "pending");
      if (!duplicate) {
        const matched = getMerchants().find(
          (m) => String(m.email || "").toLowerCase() === email
        );
        resets.unshift({
          id: "rst_" + Date.now(),
          merchantId: matched ? matched.id : null,
          email,
          phone,
          status: "pending",
          requestedAt: new Date().toISOString()
        });
        savePasswordResets(resets);
      }

      forgotMessage.style.color = "#0f766e";
      forgotMessage.textContent =
        "Reset request submitted. Admin will verify your account and issue a one-time reset.";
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

  // Login
  if (loginForm) {
    loginForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const email = loginEmail.value.trim().toLowerCase();
      const pass = loginPassword.value;
      const merchants = getMerchants();

      const match = merchants.find(
        (m) => m.email.toLowerCase() === email && m.password === pass
      );

      if (!match) {
        loginError.textContent = "Invalid email or password.";
        return;
      }

      const status = match.status || "active";
      if (status === "pending") {
        loginError.textContent = "Your account is pending admin approval.";
        return;
      }
      if (status === "suspended") {
        loginError.textContent = "Your account is currently suspended. Contact Admin.";
        return;
      }

      loginError.textContent = "";
      localStorage.setItem(SESSION_KEY, JSON.stringify(match));
      renderApp();
    });
  }

  // Register new Merchant
  if (registerForm) {
    registerForm.addEventListener("submit", (e) => {
      e.preventDefault();
      registerMessage.style.color = "";

      const name = regStoreName.value.trim();
      const email = regEmail.value.trim().toLowerCase();
      const phone = regPhone.value.trim();
      const password = regPassword.value;

      const payoutMethod = regPayoutMethod ? regPayoutMethod.value : "Bank Transfer";
      const bankName = regBankName ? regBankName.value.trim() : "";
      const accountName = regAccountName ? regAccountName.value.trim() : "";
      const accountNumber = regAccountNumber ? regAccountNumber.value.trim() : "";

      if (!name || !email || !phone || !password || !bankName || !accountName || !accountNumber) {
        registerMessage.textContent = "Please fill in all store and payout account fields.";
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        registerMessage.textContent = "Please enter a valid email address.";
        return;
      }
      if (!isValidEtPhone(phone)) {
        registerMessage.textContent = "Phone must start with 09 or 07 and have 10 digits.";
        return;
      }
      if (password.length < 6) {
        registerMessage.textContent = "Password must be at least 6 characters.";
        return;
      }

      const merchants = getMerchants();
      if (merchants.some((m) => m.email.toLowerCase() === email)) {
        registerMessage.textContent = "An account with this email already exists.";
        return;
      }

      const newMerchant = {
        id: "merch_" + Date.now(),
        name,
        email,
        phone,
        password,
        status: "pending",
        payoutAccount: {
          method: payoutMethod,
          bankName,
          accountName,
          accountNumber
        },
        createdAt: new Date().toISOString()
      };

      merchants.push(newMerchant);
      saveMerchants(merchants);

      registerForm.reset();
      registerMessage.style.color = "#0f766e";
      registerMessage.textContent =
        "Account & payout details submitted! Status: Pending Admin Approval.";
    });
  }

  // Save Store Profile
  if (payoutForm) {
    payoutForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const merchant = getActiveMerchant();
      if (!merchant) return;

      if (payoutStatusMsg) payoutStatusMsg.style.color = "";

      const nextName = profileStoreName ? profileStoreName.value.trim() : merchant.name;
      const nextEmail = profileEmail
        ? profileEmail.value.trim().toLowerCase()
        : String(merchant.email || "").toLowerCase();
      const nextPhone = profilePhone ? profilePhone.value.trim() : String(merchant.phone || "").trim();

      const method = payMethod ? payMethod.value : "Bank Transfer";
      const bankName = payBankName ? payBankName.value.trim() : "";
      const accountName = payAccountName ? payAccountName.value.trim() : "";
      const accountNumber = payAccountNumber ? payAccountNumber.value.trim() : "";

      if (!nextName || !nextEmail || !nextPhone || !bankName || !accountName || !accountNumber) {
        if (payoutStatusMsg) payoutStatusMsg.textContent = "Please complete all store and payout fields.";
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
        if (payoutStatusMsg) payoutStatusMsg.textContent = "Please enter a valid email address.";
        return;
      }
      if (!isValidEtPhone(nextPhone)) {
        if (payoutStatusMsg) payoutStatusMsg.textContent = "Phone must start with 09 or 07 and have 10 digits.";
        return;
      }

      const currentPayout = merchant.payoutAccount || {};
      const nextPayout = { method, bankName, accountName, accountNumber };

      const accountChanged =
        nextEmail !== String(merchant.email || "").toLowerCase() ||
        nextPhone !== String(merchant.phone || "").trim() ||
        nextPayout.method !== (currentPayout.method || "Bank Transfer") ||
        nextPayout.bankName !== (currentPayout.bankName || "") ||
        nextPayout.accountName !== (currentPayout.accountName || "") ||
        nextPayout.accountNumber !== (currentPayout.accountNumber || "");

      const merchants = getMerchants();
      const idx = merchants.findIndex((m) => m.id === merchant.id);
      if (idx === -1) return;

      merchants[idx] = { ...merchants[idx], name: nextName };

      if (accountChanged) {
        merchants[idx].pendingEditRequest = {
          status: "pending_admin_approval",
          submittedAt: new Date().toISOString(),
          changes: { email: nextEmail, phone: nextPhone, payoutAccount: nextPayout }
        };
      }

      saveMerchants(merchants);
      localStorage.setItem(SESSION_KEY, JSON.stringify(merchants[idx]));

      if (payoutStatusMsg) {
        payoutStatusMsg.style.color = "#0f766e";
        payoutStatusMsg.textContent = accountChanged
          ? "Store name updated! Email, phone & payout changes sent for Admin approval."
          : "Store name updated.";
      }

      renderDashboard(merchants[idx]);
    });
  }

  // Change / Update Merchant Password
  if (changePasswordForm) {
    changePasswordForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const merchant = getActiveMerchant();
      if (!merchant || !passwordChangeMsg) return;

      passwordChangeMsg.style.color = "";
      const currentVal = currentPasswordInput ? currentPasswordInput.value : "";
      const nextVal = newPasswordInput ? newPasswordInput.value : "";
      const confirmVal = confirmPasswordInput ? confirmPasswordInput.value : "";

      if (!currentVal || currentVal !== merchant.password) {
        passwordChangeMsg.textContent = "Current or temporary password is incorrect.";
        return;
      }
      if (nextVal.length < 6) {
        passwordChangeMsg.textContent = "New password must be at least 6 characters.";
        return;
      }
      if (nextVal !== confirmVal) {
        passwordChangeMsg.textContent = "New passwords do not match.";
        return;
      }

      const merchants = getMerchants();
      const idx = merchants.findIndex((m) => m.id === merchant.id);
      if (idx === -1) return;

      merchants[idx] = {
        ...merchants[idx],
        password: nextVal,
        mustChangePassword: false,
        passwordUpdatedAt: new Date().toISOString()
      };

      saveMerchants(merchants);
      localStorage.setItem(SESSION_KEY, JSON.stringify(merchants[idx]));
      changePasswordForm.reset();

      passwordChangeMsg.style.color = "#0f766e";
      passwordChangeMsg.textContent = "Password updated.";
      renderDashboard(merchants[idx]);
    });
  }

  // Logout
  logoutBtn.addEventListener("click", () => {
    localStorage.removeItem(SESSION_KEY);
    renderApp();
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
    productForm.reset();
    editProductId.value = "";
    formHeading.textContent = "Add New Product";
    cancelEditBtn.classList.add("is-hidden");
    cancelEditBtn.style.display = "none";
    setDraftMediaFromProduct(null);
  }

  cancelEditBtn.addEventListener("click", resetProductForm);

  // Save (Add or Edit) Product with 1..6 photos & optional color variants
  productForm.addEventListener("submit", (e) => {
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
      ? prodColors.value
          .split(",")
          .map((c) => c.trim())
          .filter(Boolean)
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

    const list = getProducts();
    const editingId = editProductId.value;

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

    try {
      if (editingId) {
        const idx = list.findIndex(
          (p) => p.id === editingId && p.merchantId === merchant.id
        );
        if (idx !== -1) {
          list[idx] = { ...list[idx], ...payload };
        }
      } else {
        list.unshift({
          id: "p_" + Date.now(),
          ...payload
        });
      }

      saveProducts(list);
      resetProductForm();
      renderDashboard(merchant);
    } catch (_) {
      alert("Storage limit reached. Remove extra photos or delete unused items.");
    }
  });

  // Edit / Delete actions
  productsBody.addEventListener("click", (e) => {
    const merchant = getActiveMerchant();
    if (!merchant) return;

    const editBtn = e.target.closest(".btn-edit-prod");
    const delBtn = e.target.closest(".btn-del-prod");

    if (editBtn) {
      const id = editBtn.getAttribute("data-id");
      const item = getProducts().find(
        (p) => p.id === id && p.merchantId === merchant.id
      );
      if (!item) return;

      editProductId.value = item.id;
      prodCategory.value = item.category;
      prodName.value = item.name;
      prodBrand.value = item.brand;
      prodPrice.value = item.price;
      prodSizes.value = (item.sizes || []).join(", ");
      if (prodColors) prodColors.value = (item.colors || []).join(", ");
      prodStock.value = item.inStock === false ? "false" : "true";
      setDraftMediaFromProduct(item);

      formHeading.textContent = "Edit Product: " + item.name;
      cancelEditBtn.classList.remove("is-hidden");
      cancelEditBtn.style.display = "inline-block";
      window.scrollTo({ top: 0, behavior: "smooth" });
    }

    if (delBtn) {
      const id = delBtn.getAttribute("data-id");
      const updated = getProducts().filter(
        (p) => !(p.id === id && p.merchantId === merchant.id)
      );
      saveProducts(updated);
      if (editProductId.value === id) resetProductForm();
      renderDashboard(merchant);
    }
  });

  // Photo lightbox + Mark Order as Preparing OR Confirm Rider Handover
  ordersBody.addEventListener("click", (e) => {
    const merchant = getActiveMerchant();
    if (!merchant) return;

    const thumb = e.target.closest(".order-photo-thumb");
    if (thumb) {
      openPhotoLightbox(thumb.getAttribute("data-full-src"), thumb.getAttribute("data-title"));
      return;
    }

    const handoverBtn = e.target.closest(".btn-confirm-handover");
    if (handoverBtn) {
      const orderId = handoverBtn.getAttribute("data-order-id");
      const orders = getOrders();
      const idx = orders.findIndex((o) => o.orderId === orderId);
      if (idx === -1) return;

      const riderLabel = orders[idx].riderName || "Assigned Rider";
      orders[idx].merchantHandoverConfirmed = true;
      orders[idx].merchantHandoverAt = new Date().toISOString();
      orders[idx].statusHistory = appendMerchantHistory(
        orders[idx],
        merchant.name,
        "Handover Confirmed",
        `Verified rider: ${riderLabel}`
      );
      localStorage.setItem(ORDERS_KEY, JSON.stringify(orders));
      renderDashboard(merchant);
      return;
    }

    const btn = e.target.closest(".btn-prepare-order");
    if (!btn) return;
    const orderId = btn.getAttribute("data-order-id");
    const orders = getOrders();
    const idx = orders.findIndex((o) => o.orderId === orderId);
    if (idx !== -1) {
      orders[idx].statusForMerchant = "Preparing";
      orders[idx].status = "Preparing by Merchant";
      orders[idx].statusHistory = appendMerchantHistory(
        orders[idx],
        merchant.name,
        "Preparing by Merchant"
      );
      localStorage.setItem(ORDERS_KEY, JSON.stringify(orders));
      renderDashboard(merchant);
    }
  });

  function renderDashboard(merchant) {
    const allProducts = getProducts();
    const productMap = new Map(allProducts.map((p) => [p.id, p]));
    const ridersMap = getRidersMap();
    const myProducts = allProducts.filter((p) => p.merchantId === merchant.id);
    const myProductIds = new Set(myProducts.map((p) => p.id));
    const myOrders = getOrders().filter((o) => myProductIds.has(o.productId));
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

    merchantNameTitle.textContent = merchant.name;
    statTotalProducts.textContent = myProducts.length;
    statInStock.textContent = myProducts.filter((p) => p.inStock !== false).length;
    statTotalOrders.textContent = myOrders.length;
    if (statEarnedAmount) {
      statEarnedAmount.innerHTML = `${earnedTotal.toLocaleString()} ETB<div class="muted-label" style="font-size:0.75rem; font-weight:400;">Pending: ${pendingPayoutTotal.toLocaleString()} • Paid: ${settledTotal.toLocaleString()}</div>`;
    }

    if (mustChangePasswordBanner) {
      const needsReset = Boolean(merchant.mustChangePassword);
      mustChangePasswordBanner.classList.toggle("is-hidden", !needsReset);
      mustChangePasswordBanner.style.display = needsReset ? "block" : "none";
    }

    // Account & Payout tab sync
    const pendingReq = merchant.pendingEditRequest;
    const reqChanges = pendingReq && pendingReq.status === "pending_admin_approval" ? pendingReq.changes : null;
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

    // Products table with search
    const prodQuery = (merchantProductSearch ? merchantProductSearch.value : "").trim().toLowerCase();
    const filteredProducts = prodQuery
      ? myProducts.filter((p) =>
          [p.name, p.brand, p.category, ...(p.sizes || []), ...(p.colors || [])]
            .filter(Boolean)
            .join(" ")
            .toLowerCase()
            .includes(prodQuery)
        )
      : myProducts;

    if (!filteredProducts.length) {
      const emptyMsg = myProducts.length ? "No matching products found." : "No products uploaded yet.";
      productsBody.innerHTML = `<tr><td colspan="6" class="muted-label">${emptyMsg}</td></tr>`;
    } else {
      productsBody.innerHTML = filteredProducts
        .map((p) => {
          const photoCount = Array.isArray(p.images) && p.images.length ? p.images.length : p.image ? 1 : 0;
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
          const status = o.status || "Pending Confirmation";
          const isCompleted = COMPLETED_STATUSES.includes(status);
          const pillClass = status === "Cancelled" ? "pill-out" : "pill-in";
          const statusLabel = o.statusForMerchant || status;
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

          const payoutBadge =
            status === "Delivered"
              ? o.payoutStatus === "settled"
                ? `<div class="muted-label" style="margin-top:4px; color:#0f766e;">Settled / Paid</div>`
                : `<div class="muted-label" style="margin-top:4px; color:#b45309;">Payout Pending</div>`
              : "";

          const colorMeta = o.color || o.selectedColor ? ` • Color: <strong>${escapeHtml(o.color || o.selectedColor)}</strong>` : "";

          let actionHtml = `<span class="muted-label">${escapeHtml(status)}</span>`;
          if (!isCompleted) {
            const buttons = [];
            if (o.statusForMerchant !== "Preparing" && status === "Pending Confirmation") {
              buttons.push(
                `<button type="button" class="btn-copy btn-prepare-order" data-order-id="${escapeHtml(o.orderId)}">Mark Preparing</button>`
              );
            } else if (!o.merchantHandoverConfirmed && riderName) {
              buttons.push(
                `<button type="button" class="btn-copy btn-approve btn-confirm-handover" data-order-id="${escapeHtml(o.orderId)}">Confirm Handover</button>`
              );
            } else if (o.merchantHandoverConfirmed) {
              buttons.push(`<span class="muted-label" style="color:#0f766e;">Handover Verified</span>`);
            } else {
              buttons.push(`<span class="muted-label">Ready</span>`);
            }
            actionHtml = `<div style="display:flex; gap:6px; flex-wrap:wrap;">${buttons.join("")}</div>`;
          }

          return `
          <tr>
            <td><strong>${escapeHtml(o.orderId)}</strong></td>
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
            <td><span class="status-pill ${pillClass}">${escapeHtml(statusLabel)}</span>${payoutBadge}</td>
            <td>${actionHtml}</td>
          </tr>
        `;
        })
        .join("");
    }
  }

  function renderApp() {
    const merchant = getActiveMerchant();
    if (merchant) {
      loginSection.classList.add("is-hidden");
      loginSection.style.display = "none";
      dashboardSection.classList.remove("is-hidden");
      dashboardSection.style.display = "block";
      logoutBtn.classList.remove("is-hidden");
      logoutBtn.style.display = "inline-block";
      renderDashboard(merchant);
    } else {
      loginSection.classList.remove("is-hidden");
      loginSection.style.display = "block";
      dashboardSection.classList.add("is-hidden");
      dashboardSection.style.display = "none";
      logoutBtn.classList.add("is-hidden");
      logoutBtn.style.display = "none";
    }
  }

  renderApp();

  window.addEventListener("storage", (e) => {
    if (!e.key || e.key.startsWith("droppay_")) renderApp();
  });

  setInterval(() => {
    const merchant = getActiveMerchant();
    if (!merchant || document.visibilityState !== "visible") return;
    const el = document.activeElement;
    const isTyping = el && (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA");
    if (!isTyping) renderDashboard(merchant);
  }, 4000);
})();
// Keep Admin dispute/swap decision badges persistent across Merchant re-renders
(function showMerchantDisputeBadges() {
  const DROPPAY_API_BASE = "http://localhost:4000";
  let apiOrdersCache = [];
  let apiFetchInFlight = null;

  function findOrdersStore() {
    const keys = ["droppay_orders", "orders", "dp_orders"];
    for (const k of keys) {
      try {
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        const list = JSON.parse(raw);
        if (Array.isArray(list)) return list;
      } catch (_) {}
    }
    return [];
  }

  async function refreshFromApi() {
    if (apiFetchInFlight) return apiFetchInFlight;
    apiFetchInFlight = (async () => {
      try {
        const res = await fetch(`${DROPPAY_API_BASE}/api/orders`);
        if (!res.ok) return;
        const data = await res.json();
        if (Array.isArray(data)) {
          apiOrdersCache = data;
          scheduleApply();
        }
      } catch (_) {
        // Offline fallback: keep using localStorage
      } finally {
        apiFetchInFlight = null;
      }
    })();
    return apiFetchInFlight;
  }

  function extractRowOrderId(el) {
    const directAttr = el.getAttribute("data-order-id");
    if (directAttr) return directAttr.trim().toUpperCase();

    const childWithId = el.querySelector("[data-order-id]");
    if (childWithId) {
      const v = childWithId.getAttribute("data-order-id");
      if (v) return v.trim().toUpperCase();
    }

    const match = (el.textContent || "").match(/\bDP-\d+\b/i);
    return match ? match[0].toUpperCase() : "";
  }

  function findStatusCell(row) {
    const cells = Array.from(row.querySelectorAll("td"));
    if (!cells.length) return row;

    const byClass = row.querySelector(".order-status, .status-cell, [data-col='status']");
    if (byClass) return byClass;

    const statusLike = cells.find((td) =>
      /sent to merchant|delivered|delivery failed|pending|picked up|out for delivery/i.test(
        td.textContent || ""
      )
    );
    return statusLike || cells[cells.length - 2] || cells[cells.length - 1];
  }

  function applyBadges() {
    const localOrders = findOrdersStore();
    const map = new Map();

    // API takes precedence over stale localStorage entries
    for (const o of localOrders) {
      const id = String(o.orderId || o.id || "").trim().toUpperCase();
      if (id && o.disputeResolution) {
        map.set(id, o.disputeResolution);
      }
    }
    for (const o of apiOrdersCache) {
      const id = String(o.orderId || o.id || "").trim().toUpperCase();
      if (id) {
        if (o.disputeResolution) {
          map.set(id, o.disputeResolution);
        } else {
          map.delete(id);
        }
      }
    }

    // Remove stale badges first so re-renders never double up
    document.querySelectorAll(".dp-dispute-badge").forEach((b) => b.remove());
    if (!map.size) return;

    const seenTargets = new Set();
    document.querySelectorAll("[data-order-id], tr, .order-card, .info-card").forEach((el) => {
      if (el.id === "merchantRulesCard") return;
      if (el.closest("thead")) return;

      // Avoid double-processing a card that wraps a tr
      if (el.matches(".order-card, .info-card") && el.querySelector("tr")) return;

      const id = extractRowOrderId(el);
      const decision = id ? map.get(id) : "";
      if (!decision) return;

      const target = el.tagName === "TR" ? findStatusCell(el) : el;
      if (!target || seenTargets.has(target)) return;
      seenTargets.add(target);

      const badge = document.createElement("div");
      badge.className = "dp-dispute-badge";
      badge.style.cssText =
        "margin-top:6px; padding:4px 8px; border-radius:6px; font-size:0.78rem; font-weight:600; display:inline-block; width:fit-content; background:rgba(245,158,11,0.16); border:1px solid rgba(245,158,11,0.45); color:#92400e;";
      badge.textContent = `Dispute: ${decision}`;
      target.appendChild(badge);
    });
  }

  let scheduled = false;
  function scheduleApply() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      applyBadges();
    });
  }

  const observer = new MutationObserver(() => {
    scheduleApply();
  });

  function start() {
    applyBadges();
    refreshFromApi();
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();

async function syncMerchantHandoverToBackend(orderId, payload = {}) {
  const apiBase = window.DROPPAY_API_BASE || "http://localhost:4000";
  try {
    const res = await apiFetch(
      `${apiBase}/api/orders/${encodeURIComponent(orderId)}/handover`,
      {
        role: "merchant",
        method: "POST",
        body: payload
      }
    );
    const data = await res.json();
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    return { ok: false, offline: true, error: err };
  }
}

(function bindMerchantHandoverApiSync() {
  document.addEventListener("click", async (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;

    const btnText = (btn.textContent || "").trim().toLowerCase();
    const isHandoverBtn =
      btn.matches("[data-action='confirm-handover'], .btn-confirm-handover, #confirmHandoverBtn") ||
      btnText.includes("confirm handover");
    if (!isHandoverBtn) return;

    const row = btn.closest("[data-order-id], tr, .order-card, .info-card");
    const attrId = row?.getAttribute("data-order-id") || btn.getAttribute("data-order-id") || "";
    const match = (row?.textContent || "").match(/\bDP-\d+\b/i);
    const orderId = (attrId || (match ? match[0] : "")).trim().toUpperCase();
    if (!orderId) return;

    let snapshot = null;
    for (const k of ["droppay_orders", "orders", "dp_orders"]) {
      try {
        const list = JSON.parse(localStorage.getItem(k) || "[]");
        if (Array.isArray(list)) {
          const found = list.find((o) => String(o.orderId || o.id || "").toUpperCase() === orderId);
          if (found) {
            snapshot = found;
            break;
          }
        }
      } catch (_) {}
    }

    const res = await syncMerchantHandoverToBackend(orderId, {
      merchantName: snapshot?.merchantName || "Merchant",
      orderSnapshot: snapshot
    });

    if (res.ok && res.data && res.data.order) {
      for (const k of ["droppay_orders", "orders", "dp_orders"]) {
        try {
          const list = JSON.parse(localStorage.getItem(k) || "[]");
          if (!Array.isArray(list)) continue;
          const idx = list.findIndex((o) => String(o.orderId || o.id || "").toUpperCase() === orderId);
          if (idx !== -1) {
            list[idx] = { ...list[idx], ...res.data.order };
            localStorage.setItem(k, JSON.stringify(list));
          }
        } catch (_) {}
      }
    }
  });
})();