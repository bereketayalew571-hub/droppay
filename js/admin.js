(function () {
  const ADMIN_SESSION_KEY = "droppay_admin_session";
  const MERCHANTS_KEY = "droppay_merchants";
  const PRODUCTS_KEY = "droppay_products";
  const ORDERS_KEY = "droppay_orders";
  const LAST_ORDER_KEY = "droppay_last_order";
  const CONFIG_KEY = "droppay_config";
  const RIDERS_KEY = "droppay_riders";
  const PASSWORD_RESETS_KEY = "droppay_password_resets";

  const isLocal =
  window.location.hostname === "localhost" ||
  window.location.hostname === "127.0.0.1";

const API_BASE_URL = String(
  window.DROPPAY_API_BASE || (isLocal ? "http://localhost:4000" : "")
).replace(/\/+$/, "");

  const DEFAULT_RIDERS = [
    { id: "rider_1", name: "Dawit Delivery", phone: "0911223344", pin: "1234", active: true }
  ];

  const loginSection = document.getElementById("adminLoginSection");
  const dashboardSection = document.getElementById("adminDashboardSection");
  const logoutBtn = document.getElementById("adminLogoutBtn");
  const loginForm = document.getElementById("adminLoginForm");
  const adminEmail = document.getElementById("adminEmail");
  const adminPassword = document.getElementById("adminPassword");
  const loginError = document.getElementById("adminLoginError");
  const togglePassBtn = document.getElementById("toggleAdminPassBtn");

  const statPendingMerchants = document.getElementById("statPendingMerchants");
  const statActiveMerchants = document.getElementById("statActiveMerchants");
  const statAdminOrders = document.getElementById("statAdminOrders");
  const statDeliveryFee = document.getElementById("statDeliveryFee");

  const merchantSearch = document.getElementById("adminMerchantSearch");
  const merchantStatusFilter = document.getElementById("adminMerchantStatusFilter");
  const merchantPayoutFilter = document.getElementById("adminMerchantPayoutFilter");

  const merchantsBody = document.getElementById("adminMerchantsBody");
  const ordersBody = document.getElementById("adminOrdersBody");
  const productsBody = document.getElementById("adminProductsBody");

  const configForm = document.getElementById("adminConfigForm");
  const cfgDeliveryFee = document.getElementById("cfgDeliveryFee");
  const cfgBankName = document.getElementById("cfgBankName");
  const cfgAccountName = document.getElementById("cfgAccountName");
  const cfgAccountNumber = document.getElementById("cfgAccountNumber");
  const configStatusMsg = document.getElementById("configStatusMsg");
  const resetDemoDataBtn = document.getElementById("resetDemoDataBtn");

  const ORDER_STATUSES = [
    "Pending Confirmation",
    "Confirmed",
    "Preparing by Merchant",
    "Picked Up by Rider",
    "Out for Delivery",
    "Dispatched",
    "Delivered",
    "Delivery Failed",
    "Cancelled"
  ];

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

  function cleanPhone(raw) {
    const digits = String(raw || "").replace(/\D/g, "");
    if (digits.startsWith("251") && digits.length === 12) return "0" + digits.slice(3);
    return digits;
  }

  function getAdminToken() {
    if (typeof getDropPaySessionToken === "function") {
      return String(getDropPaySessionToken("admin") || "").trim();
    }
    return String(localStorage.getItem("droppay_admin_token") || "").trim();
  }

  function setAdminSession(payload) {
    const token = String((payload && payload.token) || "").trim();
    if (token) {
      if (typeof setDropPaySessionToken === "function") {
        setDropPaySessionToken("admin", token, true);
      } else {
        localStorage.setItem("droppay_admin_token", token);
      }
    }
    sessionStorage.setItem(
      ADMIN_SESSION_KEY,
      JSON.stringify({
        authenticated: true,
        email: (payload && payload.email) || "",
        expiresAt: (payload && payload.expiresAt) || "",
        loggedInAt: new Date().toISOString()
      })
    );
  }

  function clearAdminSession() {
    if (typeof clearDropPayAuth === "function") {
      clearDropPayAuth("admin");
    } else {
      localStorage.removeItem("droppay_admin_token");
      sessionStorage.removeItem("droppay_admin_token");
      localStorage.removeItem("droppay_admin_api_key");
    }
    localStorage.removeItem(ADMIN_SESSION_KEY);
    sessionStorage.removeItem(ADMIN_SESSION_KEY);
  }

  function isAdminLoggedIn() {
    if (getAdminToken()) return true;
    try {
      const raw = JSON.parse(sessionStorage.getItem(ADMIN_SESSION_KEY) || "null");
      return Boolean(raw && raw.authenticated);
    } catch (_) {
      return false;
    }
  }

  async function loginAdminWithBackend(email, password) {
    const res = await fetch(`${API_BASE_URL}/api/auth/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.token) {
      throw new Error(data.error || "Invalid admin credentials.");
    }
    setAdminSession(data);
    return data;
  }

  async function logoutAdminBackend() {
    const token = getAdminToken();
    if (token) {
      try {
        await fetch(`${API_BASE_URL}/api/auth/admin/logout`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` }
        });
      } catch (_) {
        // Ignore network errors during logout
      }
    }
    clearAdminSession();
  }

  function getRiders() {
    const stored = readJson(RIDERS_KEY, null);
    if (Array.isArray(stored) && stored.length) return stored;
    localStorage.setItem(RIDERS_KEY, JSON.stringify(DEFAULT_RIDERS));
    return DEFAULT_RIDERS;
  }

  function saveRiders(list) {
    localStorage.setItem(RIDERS_KEY, JSON.stringify(list));
  }

  function getMerchants() {
    const stored = readJson(MERCHANTS_KEY, null);
    if (Array.isArray(stored) && stored.length) return stored;
    return Array.isArray(window.DROPPAY_MERCHANTS) ? window.DROPPAY_MERCHANTS : [];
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

  function generateTempPassword() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let out = "DP-";
    for (let i = 0; i < 6; i += 1) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
  }

  function getProducts() {
    const stored = readJson(PRODUCTS_KEY, null);
    if (Array.isArray(stored)) return stored;
    return Array.isArray(window.DROPPAY_PRODUCTS) ? window.DROPPAY_PRODUCTS : [];
  }

  function saveProducts(list) {
    localStorage.setItem(PRODUCTS_KEY, JSON.stringify(list));
    window.DROPPAY_PRODUCTS = list;
  }

  function getOrders() {
    return readJson(ORDERS_KEY, []);
  }

  function saveOrders(list) {
    localStorage.setItem(ORDERS_KEY, JSON.stringify(list));
  }

  function getConfig() {
    const fallback = window.DROPPAY_CONFIG || {
      deliveryFee: 150,
      bankName: "Commercial Bank of Ethiopia",
      accountName: "DropPay Technologies",
      accountNumber: "1000000000000"
    };
    return { ...fallback, ...readJson(CONFIG_KEY, {}) };
  }

  function saveConfig(cfg) {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
    window.DROPPAY_CONFIG = cfg;
  }

  function getOrderMerchantEarnings(order, productMap, deliveryFeeFallback) {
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
    const fee = Number(order.deliveryFee ?? deliveryFeeFallback ?? 0);
    return Math.max(0, total - fee);
  }

  function formatPayoutAccount(merchant) {
    const p = merchant && merchant.payoutAccount;
    if (!p || (!p.bankName && !p.accountNumber)) {
      return `<span class="muted-label">No payout account</span>`;
    }
    return `
      <div><strong>${escapeHtml(p.method || "Bank")} — ${escapeHtml(p.bankName || "")}</strong></div>
      <div class="muted-label">${escapeHtml(p.accountName || "")} • ${escapeHtml(p.accountNumber || "")}</div>
    `;
  }

  function getPendingEditRequest(merchant) {
    const req = merchant && merchant.pendingEditRequest;
    if (!req || req.status !== "pending_admin_approval" || !req.changes) return null;
    return req;
  }

  // Ensure Rider Management section exists inside admin dashboard
  function ensureRiderManagerSection() {
    if (!dashboardSection || document.getElementById("adminRiderManager")) return null;
    const section = document.createElement("section");
    section.id = "adminRiderManager";
    section.className = "order-box";
    section.style.marginTop = "24px";
    section.innerHTML = `
      <h2 style="margin-top:0;">Delivery Riders</h2>
      <p class="muted-label">Add riders or toggle availability. Batch assignments in Orders automatically sync to the rider portal.</p>
      <form id="addRiderForm" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(160px, 1fr)); gap:10px; margin-bottom:14px;">
        <input type="text" id="riderNameInput" placeholder="Rider Name" required />
        <input type="text" id="riderPhoneInput" placeholder="Phone (09...)" required />
        <input type="text" id="riderPinInput" placeholder="4-digit PIN" maxlength="6" required />
        <button type="submit" class="btn-primary">Add Rider</button>
      </form>
      <div id="adminRiderMsg" class="muted-label" style="margin-bottom:10px;"></div>
      <div id="adminRiderList" style="display:flex; flex-direction:column; gap:8px;"></div>
    `;
    dashboardSection.appendChild(section);

    const addForm = section.querySelector("#addRiderForm");
    const msgEl = section.querySelector("#adminRiderMsg");

    addForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = section.querySelector("#riderNameInput").value.trim();
      const phone = cleanPhone(section.querySelector("#riderPhoneInput").value);
      const pin = section.querySelector("#riderPinInput").value.trim();

      if (!name || !/^(09|07)\d{8}$/.test(phone) || pin.length < 4) {
        msgEl.style.color = "#b91c1c";
        msgEl.textContent = "Enter valid name, 10-digit 09/07 phone, and 4+ digit PIN.";
        return;
      }

      const riders = getRiders();
      if (riders.some((r) => cleanPhone(r.phone) === phone)) {
        msgEl.style.color = "#b91c1c";
        msgEl.textContent = "A rider with this phone number already exists.";
        return;
      }

      riders.push({
        id: "rider_" + Date.now(),
        name,
        phone,
        pin,
        active: true
      });
      saveRiders(riders);
      addForm.reset();
      msgEl.style.color = "#0f766e";
      msgEl.textContent = `Added rider ${name}.`;
      renderDashboard();
    });

    section.addEventListener("click", (e) => {
      const toggleBtn = e.target.closest(".btn-toggle-rider");
      if (!toggleBtn) return;
      const riderId = toggleBtn.getAttribute("data-rider-id");
      const riders = getRiders();
      const idx = riders.findIndex((r) => r.id === riderId);
      if (idx === -1) return;
      riders[idx].active = riders[idx].active === false ? true : false;
      saveRiders(riders);
      renderDashboard();
    });

    return section;
  }

  function renderRiderManager(riders, orders) {
    ensureRiderManagerSection();
    const listEl = document.getElementById("adminRiderList");
    if (!listEl) return;

    listEl.innerHTML = riders
      .map((r) => {
        const activeCount = orders.filter(
          (o) => o.riderId === r.id && !["Delivered", "Cancelled", "Delivery Failed"].includes(o.status || "")
        ).length;
        const isActive = r.active !== false;
        return `
          <div class="info-card" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <div>
              <strong>${escapeHtml(r.name)}</strong> • <span class="muted-label">${escapeHtml(r.phone)} (PIN: ${escapeHtml(r.pin)})</span><br />
              <span class="muted-label">Active tasks: <strong>${activeCount}</strong> • Status: <strong>${isActive ? "Active" : "Inactive"}</strong></span>
            </div>
            <button type="button" class="btn-copy btn-toggle-rider" data-rider-id="${escapeHtml(r.id)}">
              ${isActive ? "Set Inactive" : "Set Active"}
            </button>
          </div>
        `;
      })
      .join("");
  }

  // Ensure Password Reset Requests queue exists inside admin dashboard
  function ensurePasswordResetsSection() {
    if (!dashboardSection || document.getElementById("adminPasswordResetsSection")) return null;
    const section = document.createElement("section");
    section.id = "adminPasswordResetsSection";
    section.className = "order-box";
    section.style.marginTop = "24px";
    section.innerHTML = `
      <h2 style="margin-top:0;">Merchant Password Reset Requests</h2>
      <p class="muted-label">Verify email and phone before issuing a one-time temporary password. Passwords are never shown in plain text for existing accounts.</p>
      <div id="adminPasswordResetBanner" class="info-card notice-ok" style="display:none; margin-bottom:12px;"></div>
      <div id="adminPasswordResetList" style="display:flex; flex-direction:column; gap:8px;"></div>
    `;
    dashboardSection.appendChild(section);

    section.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-reset-id]");
      if (!btn) return;
      const resetId = btn.getAttribute("data-reset-id");
      const action = btn.getAttribute("data-action");
      const resets = getPasswordResets();
      const rIdx = resets.findIndex((r) => r.id === resetId);
      if (rIdx === -1) return;

      const req = resets[rIdx];
      const banner = document.getElementById("adminPasswordResetBanner");

      if (action === "reject_reset") {
        resets[rIdx] = { ...req, status: "rejected", resolvedAt: new Date().toISOString() };
        savePasswordResets(resets);
        renderDashboard();
        return;
      }

      if (action === "approve_reset") {
        const merchants = getMerchants();
        const mIdx = merchants.findIndex(
          (m) =>
            (req.merchantId && m.id === req.merchantId) ||
            String(m.email || "").toLowerCase() === String(req.email || "").toLowerCase()
        );
        if (mIdx === -1) {
          if (banner) {
            banner.style.display = "block";
            banner.innerHTML = `No matching merchant found for <strong>${escapeHtml(req.email)}</strong>.`;
          }
          return;
        }

        const tempPass = generateTempPassword();
        merchants[mIdx] = {
          ...merchants[mIdx],
          password: tempPass,
          mustChangePassword: true,
          passwordResetAt: new Date().toISOString()
        };
        saveMerchants(merchants);

        resets[rIdx] = {
          ...req,
          status: "approved",
          resolvedAt: new Date().toISOString()
        };
        savePasswordResets(resets);

        const session = readJson("droppay_merchant_session", null);
        if (session && session.id === merchants[mIdx].id) {
          localStorage.removeItem("droppay_merchant_session");
        }

        if (banner) {
          banner.style.display = "block";
          banner.innerHTML = `One-time temp password for <strong>${escapeHtml(merchants[mIdx].name)}</strong> (${escapeHtml(merchants[mIdx].email)}): <code>${escapeHtml(tempPass)}</code> — share securely and ask them to change it after sign-in.`;
        }
        renderDashboard();
      }
    });

    return section;
  }

  function renderPasswordResets() {
    ensurePasswordResetsSection();
    const listEl = document.getElementById("adminPasswordResetList");
    if (!listEl) return;

    const pending = getPasswordResets().filter((r) => r.status === "pending");
    if (!pending.length) {
      listEl.innerHTML = `<div class="muted-label">No pending password reset requests.</div>`;
      return;
    }

    listEl.innerHTML = pending
      .map(
        (r) => `
        <div class="info-card" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
          <div>
            <strong>${escapeHtml(r.email)}</strong> • <span class="muted-label">${escapeHtml(r.phone || "—")}</span><br />
            <span class="muted-label">Requested: ${escapeHtml(new Date(r.requestedAt).toLocaleString())}</span>
          </div>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn-copy btn-approve" data-reset-id="${escapeHtml(r.id)}" data-action="approve_reset">Issue Temp Password</button>
            <button type="button" class="btn-copy btn-danger" data-reset-id="${escapeHtml(r.id)}" data-action="reject_reset">Reject</button>
          </div>
        </div>
      `
      )
      .join("");
  }

  // Show / Hide password
  if (togglePassBtn && adminPassword) {
    togglePassBtn.addEventListener("click", () => {
      const hidden = adminPassword.type === "password";
      adminPassword.type = hidden ? "text" : "password";
      togglePassBtn.textContent = hidden ? "Hide" : "Show";
    });
  }

  // Admin Sign In (Backend session token)
  if (loginForm) {
    loginForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = adminEmail.value.trim().toLowerCase();
      const pass = adminPassword.value;

      if (!email || !pass) {
        loginError.textContent = "Email and password are required.";
        return;
      }

      const submitBtn = loginForm.querySelector("button[type='submit']");
      if (submitBtn) submitBtn.disabled = true;
      loginError.textContent = "";

      try {
        await loginAdminWithBackend(email, pass);
        adminPassword.value = "";
        renderApp();
      } catch (err) {
        loginError.textContent = err && err.message ? err.message : "Invalid admin credentials.";
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
      await logoutAdminBackend();
      renderApp();
    });
  }

  window.addEventListener("droppay:unauthorized", (e) => {
    const detail = e && e.detail;
    if (detail && detail.role === "admin") {
      clearAdminSession();
      if (loginError) loginError.textContent = "Session expired. Please sign in again.";
      renderApp();
    }
  });

  // Tabs
  document.querySelectorAll(".admin-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".admin-tab").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((p) => (p.style.display = "none"));
      btn.classList.add("active");
      const target = document.getElementById(btn.getAttribute("data-tab"));
      if (target) target.style.display = "block";
    });
  });

  // Merchant Search & Filter Listeners
  [merchantSearch, merchantStatusFilter, merchantPayoutFilter].forEach((el) => {
    if (!el) return;
    el.addEventListener("input", () => {
      if (isAdminLoggedIn()) renderDashboard();
    });
    el.addEventListener("change", () => {
      if (isAdminLoggedIn()) renderDashboard();
    });
  });

  // Merchant Actions (Approve / Suspend / Reactivate + Approve/Reject Profile Edit)
  if (merchantsBody) {
    merchantsBody.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-merchant-id]");
      if (!btn) return;
      const id = btn.getAttribute("data-merchant-id");
      const action = btn.getAttribute("data-action");

      const merchants = getMerchants();
      const idx = merchants.findIndex((m) => m.id === id);
      if (idx === -1) return;

      const currentMerchant = merchants[idx];

      if (action === "approve" || action === "activate") {
        currentMerchant.status = "active";
      } else if (action === "suspend") {
        currentMerchant.status = "suspended";
      } else if (action === "approve_edit") {
        const req = getPendingEditRequest(currentMerchant);
        if (req) {
          merchants[idx] = {
            ...currentMerchant,
            email: req.changes.email ?? currentMerchant.email,
            phone: req.changes.phone ?? currentMerchant.phone,
            payoutAccount: req.changes.payoutAccount ?? currentMerchant.payoutAccount,
            pendingEditRequest: null,
            lastProfileApprovedAt: new Date().toISOString()
          };
        }
      } else if (action === "reject_edit") {
        merchants[idx] = {
          ...currentMerchant,
          pendingEditRequest: null,
          lastProfileRejectedAt: new Date().toISOString()
        };
      }

      saveMerchants(merchants);

      const session = readJson("droppay_merchant_session", null);
      if (session && session.id === id) {
        if (merchants[idx].status !== "active") {
          localStorage.removeItem("droppay_merchant_session");
        } else {
          localStorage.setItem("droppay_merchant_session", JSON.stringify(merchants[idx]));
        }
      }

      renderDashboard();
    });
  }

  // Order Status Update, Batch/Single Rider Assignment, Copy Order ID, Mark Paid & Delete Cancelled Orders
  if (ordersBody) {
    ordersBody.addEventListener("change", (e) => {
      const riderSelect = e.target.closest(".order-rider-select");
      if (riderSelect) {
        const orderId = riderSelect.getAttribute("data-order-id");
        const batchId = riderSelect.getAttribute("data-batch-id") || "";
        const riderId = riderSelect.value || "";
        const rider = getRiders().find((r) => r.id === riderId);
        const orders = getOrders();
        const now = rider ? new Date().toISOString() : null;

        orders.forEach((o, i) => {
          const matchesTarget = batchId ? o.batchId === batchId : o.orderId === orderId;
          if (matchesTarget) {
            orders[i] = {
              ...o,
              riderId: rider ? rider.id : "",
              riderName: rider ? rider.name : "",
              riderAssignedAt: now
            };
          }
        });

        saveOrders(orders);
        renderDashboard();
        return;
      }

      const select = e.target.closest(".order-status-select");
      if (!select) return;
      const orderId = select.getAttribute("data-order-id");
      const orders = getOrders();
      const idx = orders.findIndex((o) => o.orderId === orderId);
      if (idx === -1) return;

      orders[idx].status = select.value;
      if (select.value !== "Delivered") {
        orders[idx].payoutStatus = "unpaid";
      }
      saveOrders(orders);
      renderDashboard();
    });

    ordersBody.addEventListener("click", (e) => {
      const copyBtn = e.target.closest(".btn-copy-order");
      if (copyBtn) {
        const code = copyBtn.getAttribute("data-order-id");
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(code).catch(() => {});
        }
        copyBtn.textContent = "Copied";
        setTimeout(() => {
          copyBtn.textContent = "Copy ID";
        }, 1200);
        return;
      }

      const payBtn = e.target.closest(".btn-admin-mark-paid");
      if (payBtn) {
        const orderId = payBtn.getAttribute("data-order-id");
        const orders = getOrders();
        const idx = orders.findIndex((o) => o.orderId === orderId);
        if (idx === -1) return;
        if (orders[idx].status !== "Delivered") {
          alert("Mark the order as Delivered before paying the merchant.");
          return;
        }
        orders[idx].payoutStatus = "settled";
        orders[idx].settledAt = new Date().toISOString();
        saveOrders(orders);
        renderDashboard();
        return;
      }

      const delBtn = e.target.closest(".btn-admin-del-order");
      if (!delBtn) return;
      const orderId = delBtn.getAttribute("data-order-id");
      const orders = getOrders();
      const target = orders.find((o) => o.orderId === orderId);
      if (!target) return;

      const status = target.status || "Pending Confirmation";
      if (status !== "Cancelled") {
        alert("Only Cancelled orders can be deleted. Delivered orders stay for records.");
        return;
      }

      const ok = confirm(`Delete cancelled order ${orderId}?`);
      if (!ok) return;

      const updated = orders.filter((o) => o.orderId !== orderId);
      saveOrders(updated);

      const lastOrder = readJson(LAST_ORDER_KEY, null);
      if (lastOrder && lastOrder.orderId === orderId) {
        localStorage.removeItem(LAST_ORDER_KEY);
      }

      renderDashboard();
    });
  }

  // Product Moderation (Delete)
  if (productsBody) {
    productsBody.addEventListener("click", (e) => {
      const delBtn = e.target.closest(".btn-admin-del-prod");
      if (!delBtn) return;
      const id = delBtn.getAttribute("data-id");
      const updated = getProducts().filter((p) => p.id !== id);
      saveProducts(updated);
      renderDashboard();
    });
  }

  // Global Config Save
  if (configForm) {
    configForm.addEventListener("submit", (e) => {
      e.preventDefault();
      configStatusMsg.style.color = "";

      const fee = Number(cfgDeliveryFee.value);
      const bankName = cfgBankName.value.trim();
      const accountName = cfgAccountName.value.trim();
      const accountNumber = cfgAccountNumber.value.trim();

      if (!Number.isFinite(fee) || fee < 0) {
        configStatusMsg.textContent = "Delivery fee must be 0 or greater.";
        return;
      }
      if (!bankName || !accountName || !accountNumber) {
        configStatusMsg.textContent = "Please complete all banking fields.";
        return;
      }

      saveConfig({
        deliveryFee: Math.round(fee),
        bankName,
        accountName,
        accountNumber
      });

      configStatusMsg.style.color = "#0f766e";
      configStatusMsg.textContent = "Configuration saved to localStorage.";
      renderStats();
    });
  }

  if (resetDemoDataBtn) {
    resetDemoDataBtn.addEventListener("click", () => {
      const ok = confirm(
        "Reset DropPay merchants, products, orders, and config in localStorage?"
      );
      if (!ok) return;

      [
        MERCHANTS_KEY,
        PRODUCTS_KEY,
        ORDERS_KEY,
        LAST_ORDER_KEY,
        CONFIG_KEY,
        RIDERS_KEY,
        PASSWORD_RESETS_KEY,
        "droppay_merchant_session",
        "droppay_rider_session"
      ].forEach((k) => localStorage.removeItem(k));

      renderDashboard();
      if (configStatusMsg) {
        configStatusMsg.style.color = "#0f766e";
        configStatusMsg.textContent = "Prototype storage cleared. Reloading defaults...";
      }
      setTimeout(() => location.reload(), 500);
    });
  }

  function renderStats() {
    const merchants = getMerchants();
    const orders = getOrders();
    const config = getConfig();

    const pendingCount = merchants.filter((m) => (m.status || "active") === "pending").length;
    const activeCount = merchants.filter((m) => (m.status || "active") === "active").length;

    statPendingMerchants.textContent = pendingCount;
    statActiveMerchants.textContent = activeCount;
    statAdminOrders.textContent = orders.length;
    statDeliveryFee.textContent = `${Number(config.deliveryFee || 0).toLocaleString()} ETB`;
  }

  function renderDashboard() {
    renderStats();

    const merchants = getMerchants();
    const merchantMap = new Map(merchants.map((m) => [m.id, m]));
    const riders = getRiders();
    const products = getProducts();
    const productMap = new Map(products.map((p) => [p.id, p]));
    const orders = getOrders();
    const config = getConfig();
    const deliveryFeeFallback = Number(config.deliveryFee || 0);

    renderRiderManager(riders, orders);
    renderPasswordResets();

    // Populate Config form
    cfgDeliveryFee.value = config.deliveryFee ?? 150;
    cfgBankName.value = config.bankName || "";
    cfgAccountName.value = config.accountName || "";
    cfgAccountNumber.value = config.accountNumber || "";

    // Filter merchants by search + status + payout
    const query = (merchantSearch ? merchantSearch.value : "").trim().toLowerCase();
    const statusFilter = merchantStatusFilter ? merchantStatusFilter.value : "all";
    const payoutFilter = merchantPayoutFilter ? merchantPayoutFilter.value : "all";

    const filteredMerchants = merchants.filter((m) => {
      const status = m.status || "active";
      if (statusFilter !== "all" && status !== statusFilter) return false;

      const p = m.payoutAccount || {};
      const hasPayout = Boolean(
        (p.bankName && p.bankName.trim()) || (p.accountNumber && p.accountNumber.trim())
      );
      if (payoutFilter === "has_payout" && !hasPayout) return false;
      if (payoutFilter === "missing_payout" && hasPayout) return false;

      if (!query) return true;
      const hay = [
        m.name,
        m.id,
        m.email,
        m.phone,
        p.method,
        p.bankName,
        p.accountName,
        p.accountNumber
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return hay.includes(query);
    });

    // Merchants table
    if (!filteredMerchants.length) {
      const emptyText = merchants.length
        ? "No matching merchants found."
        : "No merchants registered.";
      merchantsBody.innerHTML = `<tr><td colspan="4" class="muted-label">${emptyText}</td></tr>`;
    } else {
      merchantsBody.innerHTML = filteredMerchants
        .map((m) => {
          const status = m.status || "active";
          const pillClass = status === "active" ? "pill-in" : "pill-out";
          const pendingReq = getPendingEditRequest(m);

          const actions = [];
          if (status === "pending") {
            actions.push(
              `<button type="button" class="btn-copy btn-approve" data-merchant-id="${escapeHtml(m.id)}" data-action="approve">Approve</button>`,
              `<button type="button" class="btn-copy btn-danger" data-merchant-id="${escapeHtml(m.id)}" data-action="suspend">Reject / Suspend</button>`
            );
          } else if (status === "active") {
            actions.push(
              `<button type="button" class="btn-copy btn-danger" data-merchant-id="${escapeHtml(m.id)}" data-action="suspend">Suspend</button>`
            );
          } else {
            actions.push(
              `<button type="button" class="btn-copy btn-approve" data-merchant-id="${escapeHtml(m.id)}" data-action="activate">Reactivate</button>`
            );
          }

          if (pendingReq) {
            actions.push(
              `<button type="button" class="btn-copy btn-approve" data-merchant-id="${escapeHtml(m.id)}" data-action="approve_edit">Approve Edit</button>`,
              `<button type="button" class="btn-copy btn-danger" data-merchant-id="${escapeHtml(m.id)}" data-action="reject_edit">Reject Edit</button>`
            );
          }

          const editRequestBox = pendingReq
            ? (() => {
                const ch = pendingReq.changes || {};
                const np = ch.payoutAccount || {};
                return `
                  <div class="info-card notice-pending" style="margin-top:8px; padding:8px 10px;">
                    <div style="font-size:0.8rem; font-weight:600; color:#b45309;">Pending Account Edit Request</div>
                    <div class="muted-label" style="font-size:0.78rem;">
                      Email: <strong>${escapeHtml(ch.email || m.email)}</strong> •
                      Phone: <strong>${escapeHtml(ch.phone || m.phone || "—")}</strong><br />
                      Payout: <strong>${escapeHtml(np.method || "")} — ${escapeHtml(np.bankName || "")}</strong> (${escapeHtml(np.accountName || "")} • ${escapeHtml(np.accountNumber || "")})
                    </div>
                  </div>
                `;
              })()
            : "";

          return `
            <tr>
              <td><strong>${escapeHtml(m.name)}</strong><br /><span class="muted-label">${escapeHtml(m.id)}</span></td>
              <td>
                ${escapeHtml(m.email)}<br /><span class="muted-label">${escapeHtml(m.phone || "—")}</span>
                <div style="margin-top:6px;">${formatPayoutAccount(m)}</div>
                ${editRequestBox}
              </td>
              <td><span class="status-pill ${pillClass}">${escapeHtml(status)}</span>${pendingReq ? `<div class="muted-label" style="margin-top:4px; color:#b45309;">Edit Pending</div>` : ""}</td>
              <td><div style="display:flex; gap:6px; flex-wrap:wrap;">${actions.join("")}</div></td>
            </tr>
          `;
        })
        .join("");
    }

    // Orders table
    if (!orders.length) {
      ordersBody.innerHTML = `<tr><td colspan="7" class="muted-label">No orders recorded yet.</td></tr>`;
    } else {
      ordersBody.innerHTML = orders
        .map((o) => {
          const prod = productMap.get(o.productId);
          const merch = prod ? merchantMap.get(prod.merchantId) : null;
          const merchantLabel = merch ? merch.name : "Marketplace";
          const currentStatus = o.status || "Pending Confirmation";
          const canDelete = currentStatus === "Cancelled";
          const statusPillClass = currentStatus === "Cancelled" ? "pill-out" : "pill-in";
          const qty = Math.max(1, Number(o.quantity || 1));
          const batchBadge = o.batchId
            ? `<div class="muted-label">${escapeHtml(o.batchId)}</div>`
            : "";

          const merchantEarnings = getOrderMerchantEarnings(o, productMap, deliveryFeeFallback);
          const isSettled = o.payoutStatus === "settled";

          const payoutBadge =
            currentStatus === "Delivered"
              ? isSettled
                ? `<div class="muted-label" style="margin-top:4px; color:#0f766e;">Payout: Paid (${merchantEarnings.toLocaleString()} ETB)</div>`
                : `<div class="muted-label" style="margin-top:4px; color:#b45309;">Payout due: ${merchantEarnings.toLocaleString()} ETB</div>`
              : "";

          const payoutAccount = merch && merch.payoutAccount;
          const payoutInfoHtml =
            currentStatus === "Delivered"
              ? payoutAccount && (payoutAccount.bankName || payoutAccount.accountNumber)
                ? `<div class="muted-label" style="margin-top:4px;">
                     <strong>${escapeHtml(payoutAccount.method || "Bank")} — ${escapeHtml(payoutAccount.bankName || "")}</strong><br />
                     ${escapeHtml(payoutAccount.accountName || "")} • ${escapeHtml(payoutAccount.accountNumber || "")}
                   </div>`
                : `<div class="muted-label" style="margin-top:4px; color:#b91c1c;">No payout account set</div>`
              : "";

          const options = ORDER_STATUSES.map(
            (st) =>
              `<option value="${escapeHtml(st)}" ${st === currentStatus ? "selected" : ""}>${escapeHtml(st)}</option>`
          ).join("");

          const riderOptions = [
            `<option value="">Unassigned Rider</option>`,
            ...riders
              .filter((r) => r.active !== false || r.id === o.riderId)
              .map(
                (r) =>
                  `<option value="${escapeHtml(r.id)}" ${r.id === (o.riderId || "") ? "selected" : ""}>${escapeHtml(r.name)}${r.active === false ? " (Inactive)" : ""}</option>`
              )
          ].join("");

          const actionButtons = [];
          if (currentStatus === "Delivered" && !isSettled) {
            actionButtons.push(
              `<button type="button" class="btn-copy btn-approve btn-admin-mark-paid" data-order-id="${escapeHtml(o.orderId)}">Mark Paid</button>`
            );
          }
          if (canDelete) {
            actionButtons.push(
              `<button type="button" class="btn-copy btn-danger btn-admin-del-order" data-order-id="${escapeHtml(o.orderId)}">Delete</button>`
            );
          }
          const actionHtml = actionButtons.length
            ? `<div style="display:flex; gap:6px; flex-wrap:wrap;">${actionButtons.join("")}</div>`
            : `<span class="muted-label">—</span>`;

          return `
            <tr>
              <td>
                <strong>${escapeHtml(o.orderId)}</strong>${batchBadge}
                <button type="button" class="btn-copy btn-copy-order" data-order-id="${escapeHtml(o.orderId)}" style="margin-top:4px;">Copy ID</button>
              </td>
              <td>
                <strong>${escapeHtml(merchantLabel)}</strong><br />
                ${escapeHtml(o.productName)} <span class="muted-label">(${escapeHtml(o.size || "—")} × ${qty})</span>
              </td>
              <td>
                ${escapeHtml(o.customerName)}<br />
                <span class="muted-label">${escapeHtml(o.customerPhone)} • ${escapeHtml(o.customerAddress)}</span>
              </td>
              <td>
                <strong>${Number(o.totalPrice || 0).toLocaleString()} ${escapeHtml(o.currency || "ETB")}</strong>
                ${payoutBadge}
                ${payoutInfoHtml}
              </td>
              <td><span class="status-pill ${statusPillClass}">${escapeHtml(currentStatus)}</span></td>
              <td>
                <select class="order-status-select" data-order-id="${escapeHtml(o.orderId)}">
                  ${options}
                </select>
                <select class="order-rider-select" data-order-id="${escapeHtml(o.orderId)}" data-batch-id="${escapeHtml(o.batchId || "")}" style="margin-top:6px;">
                  ${riderOptions}
                </select>
                ${o.batchId ? `<div class="muted-label" style="margin-top:2px;">Assigns entire batch</div>` : ""}
              </td>
              <td>${actionHtml}</td>
            </tr>
          `;
        })
        .join("");
    }

    // Products table
    if (!products.length) {
      productsBody.innerHTML = `<tr><td colspan="6" class="muted-label">No products in catalog.</td></tr>`;
    } else {
      productsBody.innerHTML = products
        .map((p) => {
          const merch = merchantMap.get(p.merchantId);
          return `
            <tr>
              <td>
                <div style="display:flex; align-items:center; gap:10px;">
                  <img src="${escapeHtml(p.image)}" alt="${escapeHtml(p.name)}" class="table-thumb" />
                  <div><strong>${escapeHtml(p.name)}</strong><br /><span class="muted-label">${escapeHtml(p.brand)}</span></div>
                </div>
              </td>
              <td>${escapeHtml(merch ? merch.name : p.merchantId || "—")}</td>
              <td style="text-transform:capitalize;">${escapeHtml(p.category)}</td>
              <td><strong>${Number(p.price || 0).toLocaleString()} ETB</strong></td>
              <td>
                <span class="status-pill ${p.inStock === false ? "pill-out" : "pill-in"}">
                  ${p.inStock === false ? "Out of Stock" : "In Stock"}
                </span>
              </td>
              <td>
                <button type="button" class="btn-copy btn-danger btn-admin-del-prod" data-id="${escapeHtml(p.id)}">Remove</button>
              </td>
            </tr>
          `;
        })
        .join("");
    }
  }

  function renderApp() {
    if (isAdminLoggedIn()) {
      loginSection.style.display = "none";
      dashboardSection.style.display = "block";
      logoutBtn.style.display = "inline-block";
      renderDashboard();
    } else {
      loginSection.style.display = "block";
      dashboardSection.style.display = "none";
      logoutBtn.style.display = "none";
    }
  }

  renderApp();

  window.addEventListener("storage", (e) => {
    if (!e.key || e.key.startsWith("droppay_")) renderApp();
  });

  setInterval(() => {
    if (!isAdminLoggedIn() || document.visibilityState !== "visible") return;
    const el = document.activeElement;
    const isTyping = el && (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA");
    if (!isTyping) renderDashboard();
  }, 4000);
})();

// Connect Admin order rows/cards to Dispute & Proof Review panel
(function wireAdminDisputePanel() {
  if (typeof window.renderDisputePreview !== "function") return;

  function findOrderById(orderId) {
    const target = String(orderId || "").trim();
    if (!target) return null;

    const keys = ["droppay_orders", "orders", "dp_orders"];
    for (const k of keys) {
      try {
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        const list = JSON.parse(raw);
        if (!Array.isArray(list)) continue;
        const found = list.find((o) => String(o.orderId || o.id || "") === target);
        if (found) return found;
      } catch (_) {}
    }
    return null;
  }

  document.addEventListener("click", (e) => {
    const target = e.target;
    if (!target) return;

    if (target.closest("#adminDisputePanel")) return;

    const row = target.closest("[data-order-id], tr, .order-card, .info-card");
    const attrId = row?.getAttribute("data-order-id") || target.getAttribute("data-order-id");
    const textMatch = (row?.textContent || target.textContent || "").match(/\bDP-\d+\b/i);
    const orderId = attrId || (textMatch ? textMatch[0].toUpperCase() : "");

    if (!orderId) return;

    const order = findOrderById(orderId);
    if (order) {
      window.renderDisputePreview(order);
    }
  });
})();