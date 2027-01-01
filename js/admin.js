(function () {
  const ADMIN_SESSION_KEY = "droppay_admin_session";
  const MERCHANTS_KEY = "droppay_merchants";
  const PRODUCTS_KEY = "droppay_products";
  const ORDERS_KEY = "droppay_orders";
  const LAST_ORDER_KEY = "droppay_last_order";
  const CONFIG_KEY = "droppay_config";
  const RIDERS_KEY = "droppay_riders";
  const PASSWORD_RESETS_KEY = "droppay_password_resets";

  const AUTO_SYNC_INTERVAL_MS = 5000;

  const isLocal =
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";

  const API_BASE_URL = String(
    window.DROPPAY_API_BASE || (isLocal ? "http://localhost:4000" : "")
  ).replace(/\/+$/, "");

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

  const unsupportedPaths = new Set();

  const state = {
    merchants: [],
    products: [],
    orders: [],
    riders: [],
    passwordResets: [],
    config: {
      deliveryFee: 150,
      bankName: "Commercial Bank of Ethiopia",
      accountName: "DropPay Technologies",
      accountNumber: "1000000000000"
    },
    loading: false,
    lastError: "",
    lastSyncedAt: null
  };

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

  let autoSyncTimer = null;
  let isSyncInFlight = false;
  let pendingRenderAfterEdit = false;

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function cleanPhone(raw) {
    const digits = String(raw || "").replace(/\D/g, "");
    if (digits.startsWith("251") && digits.length === 12) return "0" + digits.slice(3);
    return digits;
  }

  function ensureLiveSyncBadge() {
    if (!dashboardSection || document.getElementById("adminLiveSyncBar")) return null;
    const bar = document.createElement("div");
    bar.id = "adminLiveSyncBar";
    bar.style.cssText =
      "display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; margin:0 0 14px; padding:8px 12px; border-radius:8px; background:rgba(15,118,110,0.08); font-size:0.88rem;";
    bar.innerHTML = `
      <div style="display:flex; align-items:center; gap:8px;">
        <span id="adminLiveDot" style="width:9px; height:9px; border-radius:50%; background:#0f766e; display:inline-block;"></span>
        <strong id="adminLiveLabel">Live Auto-Sync</strong>
        <span id="adminSyncTimestamp" class="muted-label">Waiting for first sync...</span>
      </div>
      <button type="button" id="adminManualSyncBtn" class="btn-copy">Sync Now</button>
    `;
    dashboardSection.insertBefore(bar, dashboardSection.firstChild);

    bar.querySelector("#adminManualSyncBtn")?.addEventListener("click", () => {
      runAutoSync({ force: true });
    });
    return bar;
  }

  function setLiveSyncStatus(mode, text) {
    ensureLiveSyncBadge();
    const dot = document.getElementById("adminLiveDot");
    const label = document.getElementById("adminLiveLabel");
    const ts = document.getElementById("adminSyncTimestamp");
    if (dot) {
      if (mode === "paused") dot.style.background = "#d97706";
      else if (mode === "error") dot.style.background = "#dc2626";
      else if (mode === "syncing") dot.style.background = "#2563eb";
      else dot.style.background = "#0f766e";
    }
    if (label) {
      label.textContent =
        mode === "paused"
          ? "Paused (editing)"
          : mode === "error"
            ? "Sync issue"
            : mode === "syncing"
              ? "Syncing..."
              : "Live Auto-Sync";
    }
    if (ts && text) ts.textContent = text;
  }

  function isUserEditingAdminControls() {
    const active = document.activeElement;
    if (!active || !dashboardSection || !dashboardSection.contains(active)) return false;
    const tag = active.tagName;
    if (!["SELECT", "INPUT", "TEXTAREA"].includes(tag)) return false;
    if (active.id === "adminMerchantSearch") return false;
    return Boolean(
      active.closest("#adminOrdersBody") ||
        active.closest("#adminMerchantsBody") ||
        active.closest("#adminRiderManager") ||
        active.closest("#adminConfigForm")
    );
  }

  function getAdminToken() {
    if (typeof getDropPaySessionToken === "function") {
      const t = String(getDropPaySessionToken("admin") || "").trim();
      if (t) return t;
    }
    return String(
      localStorage.getItem("droppay_admin_token") ||
        sessionStorage.getItem("droppay_admin_token") ||
        ""
    ).trim();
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

  async function apiRequest(path, options = {}, timeoutMs = 15000) {
    const token = getAdminToken();
    const headers = {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {})
    };
    if (token) headers.Authorization = `Bearer ${token}`;

    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    let res;
    try {
      res = await fetch(`${API_BASE_URL}${path}`, {
        ...options,
        headers,
        signal: controller ? controller.signal : undefined
      });
    } catch (err) {
      if (timer) clearTimeout(timer);
      const netErr = new Error(
        err && err.name === "AbortError" ? "Request timed out." : "Network error."
      );
      netErr.status = 520;
      throw netErr;
    }
    if (timer) clearTimeout(timer);

    if (res.status === 401) {
      window.dispatchEvent(
        new CustomEvent("droppay:unauthorized", { detail: { role: "admin" } })
      );
      throw new Error("Admin session expired.");
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(
        data.error || data.message || `Request failed (${res.status})`
      );
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async function safeAdminGet(candidates, cacheKey) {
    if (cacheKey && unsupportedPaths.has(cacheKey)) return null;
    for (const path of candidates) {
      try {
        return await apiRequest(path, { method: "GET" });
      } catch (err) {
        if (err && (err.status === 404 || err.status === 405)) {
          continue;
        }
        throw err;
      }
    }
    if (cacheKey) unsupportedPaths.add(cacheKey);
    return null;
  }

  function normalizeList(payload, keys) {
    if (Array.isArray(payload)) return payload;
    for (const k of keys) {
      if (payload && Array.isArray(payload[k])) return payload[k];
    }
    return [];
  }

  function normalizeMerchant(m) {
    const p = m.payoutAccount || {};
    const bankName = p.bankName || m.bank_name || "";
    const accountName = p.accountName || m.account_holder || "";
    const accountNumber = p.accountNumber || m.account_number || "";
    const method = p.method || m.payout_method || "Bank Transfer";

    let pendingEditRequest = m.pendingEditRequest || null;
    if (!pendingEditRequest && m.pending_edit_json) {
      try {
        pendingEditRequest = JSON.parse(m.pending_edit_json);
      } catch (_) {}
    }

    return {
      ...m,
      name: m.name || m.store_name || m.storeName || m.id,
      status: m.status || "pending",
      payoutAccount:
        bankName || accountNumber || accountName
          ? { method, bankName, accountName, accountNumber }
          : null,
      pendingEditRequest
    };
  }

  async function syncFromBackend() {
    if (!isAdminLoggedIn()) return;
    state.loading = true;
    state.lastError = "";

    try {
      const results = await Promise.allSettled([
        apiRequest("/api/admin/merchants"),
        safeAdminGet(["/api/admin/products", "/api/products"], "products"),
        safeAdminGet(["/api/admin/orders", "/api/orders"], "orders"),
        safeAdminGet(["/api/admin/config", "/api/config"], "config"),
        safeAdminGet(["/api/admin/riders"], "riders"),
        safeAdminGet(["/api/admin/password-resets"], "password-resets")
      ]);

      const [mRes, pRes, oRes, cRes, rRes, prRes] = results;

      if (mRes.status === "fulfilled" && mRes.value) {
        state.merchants = normalizeList(mRes.value, ["merchants", "data", "items"]).map(
          normalizeMerchant
        );
        window.DROPPAY_MERCHANTS = state.merchants;
      }
      if (pRes.status === "fulfilled" && pRes.value) {
        state.products = normalizeList(pRes.value, ["products", "data", "items"]);
        window.DROPPAY_PRODUCTS = state.products;
      }
      if (oRes.status === "fulfilled" && oRes.value) {
        state.orders = normalizeList(oRes.value, ["orders", "data", "items"]);
        window.DROPPAY_ORDERS = state.orders;
      }
      if (cRes.status === "fulfilled" && cRes.value) {
        const cfg = cRes.value.config || cRes.value;
        const pay = cfg.paymentAccount || {};
        state.config = {
          ...state.config,
          ...cfg,
          bankName: cfg.bankName || pay.bankName || state.config.bankName,
          accountName: cfg.accountName || pay.accountName || state.config.accountName,
          accountNumber: cfg.accountNumber || pay.accountNumber || state.config.accountNumber
        };
        window.DROPPAY_CONFIG = state.config;
      }
      if (rRes.status === "fulfilled" && rRes.value) {
        state.riders = normalizeList(rRes.value, ["riders", "data", "items"]);
      }
      if (prRes.status === "fulfilled" && prRes.value) {
        state.passwordResets = normalizeList(prRes.value, ["requests", "resets", "data", "items"]);
      }

      if (mRes.status === "rejected" && !state.merchants.length) {
        state.lastError = mRes.reason?.message || "Failed to load merchants.";
      }

      state.lastSyncedAt = new Date();
      setLiveSyncStatus(
        state.lastError ? "error" : "live",
        state.lastError
          ? state.lastError
          : `Synced ${state.lastSyncedAt.toLocaleTimeString()}`
      );
    } catch (err) {
      state.lastError = err?.message || "Sync error.";
      setLiveSyncStatus("error", state.lastError);
    } finally {
      state.loading = false;
    }
  }

  async function runAutoSync({ force = false } = {}) {
    if (!isAdminLoggedIn() || isSyncInFlight) return;
    if (!force && document.hidden) return;
    if (!force && isUserEditingAdminControls()) {
      pendingRenderAfterEdit = true;
      setLiveSyncStatus(
        "paused",
        state.lastSyncedAt
          ? `Synced ${state.lastSyncedAt.toLocaleTimeString()} • will apply after edit`
          : "Waiting for edit to finish"
      );
      return;
    }

    isSyncInFlight = true;
    setLiveSyncStatus("syncing", "Refreshing orders & merchants...");
    try {
      await syncFromBackend();
      if (isUserEditingAdminControls()) {
        pendingRenderAfterEdit = true;
        renderStats();
      } else {
        pendingRenderAfterEdit = false;
        renderDashboard();
      }
    } finally {
      isSyncInFlight = false;
    }
  }

  function startAutoSync() {
    stopAutoSync();
    autoSyncTimer = window.setInterval(() => {
      runAutoSync({ force: false });
    }, AUTO_SYNC_INTERVAL_MS);
  }

  function stopAutoSync() {
    if (autoSyncTimer) {
      clearInterval(autoSyncTimer);
      autoSyncTimer = null;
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
    stopAutoSync();
    pendingRenderAfterEdit = false;
    const token = getAdminToken();
    if (token) {
      try {
        await fetch(`${API_BASE_URL}/api/auth/admin/logout`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` }
        });
      } catch (_) {}
    }
    clearAdminSession();
    unsupportedPaths.clear();
    state.merchants = [];
    state.products = [];
    state.orders = [];
    state.riders = [];
    state.passwordResets = [];
    state.lastSyncedAt = null;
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

  function ensureRiderManagerSection() {
    if (!dashboardSection || document.getElementById("adminRiderManager")) return null;
    const section = document.createElement("section");
    section.id = "adminRiderManager";
    section.className = "order-box";
    section.style.marginTop = "24px";
    section.innerHTML = `
      <h2 style="margin-top:0;">Delivery Riders</h2>
      <p class="muted-label">Add riders or toggle availability. Batch assignments in Orders sync to the backend.</p>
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

    addForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = section.querySelector("#riderNameInput").value.trim();
      const phone = cleanPhone(section.querySelector("#riderPhoneInput").value);
      const pin = section.querySelector("#riderPinInput").value.trim();

      if (!name || !/^(09|07)\d{8}$/.test(phone) || pin.length < 4) {
        msgEl.style.color = "#b91c1c";
        msgEl.textContent = "Enter valid name, 10-digit 09/07 phone, and 4+ digit PIN.";
        return;
      }

      try {
        await apiRequest("/api/admin/riders", {
          method: "POST",
          body: JSON.stringify({ name, phone, pin, active: true })
        });
        addForm.reset();
        msgEl.style.color = "#0f766e";
        msgEl.textContent = `Added rider ${name}.`;
        await syncFromBackend();
        renderDashboard();
      } catch (err) {
        msgEl.style.color = "#b91c1c";
        msgEl.textContent = err.message || "Failed to add rider.";
      }
    });

    section.addEventListener("click", async (e) => {
      const toggleBtn = e.target.closest(".btn-toggle-rider");
      if (!toggleBtn) return;
      const riderId = toggleBtn.getAttribute("data-rider-id");
      const rider = state.riders.find((r) => String(r.id) === String(riderId));
      if (!rider) return;

      try {
        await apiRequest(`/api/admin/riders/${encodeURIComponent(riderId)}`, {
          method: "PATCH",
          body: JSON.stringify({ active: rider.active === false ? true : false })
        });
        await syncFromBackend();
        renderDashboard();
      } catch (err) {
        alert(err.message || "Failed to update rider.");
      }
    });

    return section;
  }

  function renderRiderManager(riders, orders) {
    ensureRiderManagerSection();
    const listEl = document.getElementById("adminRiderList");
    if (!listEl) return;

    if (!riders.length) {
      listEl.innerHTML = `<div class="muted-label">No riders configured yet.</div>`;
      return;
    }

    listEl.innerHTML = riders
      .map((r) => {
        const activeCount = orders.filter(
          (o) =>
            String(o.riderId || "") === String(r.id) &&
            !["Delivered", "Cancelled", "Delivery Failed"].includes(o.status || "")
        ).length;
        const isActive = r.active !== false;
        return `
          <div class="info-card" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <div>
              <strong>${escapeHtml(r.name)}</strong> • <span class="muted-label">${escapeHtml(r.phone)}</span><br />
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

  function ensurePasswordResetsSection() {
    if (!dashboardSection || document.getElementById("adminPasswordResetsSection")) return null;
    const section = document.createElement("section");
    section.id = "adminPasswordResetsSection";
    section.className = "order-box";
    section.style.marginTop = "24px";
    section.innerHTML = `
      <h2 style="margin-top:0;">Merchant Password Reset Requests</h2>
      <p class="muted-label">Verify email and phone before issuing a one-time temporary password.</p>
      <div id="adminPasswordResetBanner" class="info-card notice-ok" style="display:none; margin-bottom:12px;"></div>
      <div id="adminPasswordResetList" style="display:flex; flex-direction:column; gap:8px;"></div>
    `;
    dashboardSection.appendChild(section);

    section.addEventListener("click", async (e) => {
      const btn = e.target.closest("button[data-reset-id]");
      if (!btn) return;
      const resetId = btn.getAttribute("data-reset-id");
      const action = btn.getAttribute("data-action");
      const banner = document.getElementById("adminPasswordResetBanner");

      try {
        const res = await apiRequest(`/api/admin/password-resets/${encodeURIComponent(resetId)}`, {
          method: "POST",
          body: JSON.stringify({ action })
        });
        if (banner && res && res.tempPassword) {
          banner.style.display = "block";
          banner.innerHTML = `One-time temp password: <code>${escapeHtml(res.tempPassword)}</code> — share securely.`;
        }
        await syncFromBackend();
        renderDashboard();
      } catch (err) {
        if (banner) {
          banner.style.display = "block";
          banner.innerHTML = escapeHtml(err.message || "Failed to process reset request.");
        }
      }
    });

    return section;
  }

  function renderPasswordResets() {
    ensurePasswordResetsSection();
    const listEl = document.getElementById("adminPasswordResetList");
    if (!listEl) return;

    const pending = state.passwordResets.filter((r) => r.status === "pending");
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
            <span class="muted-label">Requested: ${escapeHtml(r.requestedAt ? new Date(r.requestedAt).toLocaleString() : "—")}</span>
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

  if (togglePassBtn && adminPassword) {
    togglePassBtn.addEventListener("click", () => {
      const hidden = adminPassword.type === "password";
      adminPassword.type = hidden ? "text" : "password";
      togglePassBtn.textContent = hidden ? "Hide" : "Show";
    });
  }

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
        unsupportedPaths.clear();
        await syncFromBackend();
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
      stopAutoSync();
      clearAdminSession();
      if (loginError) loginError.textContent = "Session expired. Please sign in again.";
      renderApp();
    }
  });

  document.querySelectorAll(".admin-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".admin-tab").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((p) => (p.style.display = "none"));
      btn.classList.add("active");
      const target = document.getElementById(btn.getAttribute("data-tab"));
      if (target) target.style.display = "block";
    });
  });

  [merchantSearch, merchantStatusFilter, merchantPayoutFilter].forEach((el) => {
    if (!el) return;
    el.addEventListener("input", () => {
      if (isAdminLoggedIn()) renderDashboard();
    });
    el.addEventListener("change", () => {
      if (isAdminLoggedIn()) renderDashboard();
    });
  });

  if (merchantsBody) {
    merchantsBody.addEventListener("click", async (e) => {
      const btn = e.target.closest("button[data-merchant-id]");
      if (!btn) return;
      const id = btn.getAttribute("data-merchant-id");
      const action = btn.getAttribute("data-action");
      const encId = encodeURIComponent(id);

      btn.disabled = true;
      try {
        if (action === "approve" || action === "activate") {
          await apiRequest(`/api/admin/merchants/${encId}/approve`, { method: "PATCH" });
        } else if (action === "suspend") {
          await apiRequest(`/api/admin/merchants/${encId}/reject`, {
            method: "PATCH",
            body: JSON.stringify({ reason: "Rejected / suspended by admin" })
          });
        } else if (action === "approve_edit" || action === "reject_edit") {
          await apiRequest(`/api/admin/merchants/${encId}/edit-request`, {
            method: "POST",
            body: JSON.stringify({ action })
          });
        }
        await syncFromBackend();
        renderDashboard();
      } catch (err) {
        alert(err.message || "Failed to update merchant.");
      } finally {
        btn.disabled = false;
      }
    });
  }

  if (ordersBody) {
    ordersBody.addEventListener("change", async (e) => {
      const riderSelect = e.target.closest(".order-rider-select");
      if (riderSelect) {
        const orderId = riderSelect.getAttribute("data-order-id");
        const batchId = riderSelect.getAttribute("data-batch-id") || "";
        const riderId = riderSelect.value || "";

        try {
          await apiRequest("/api/admin/orders/assign-rider", {
            method: "POST",
            body: JSON.stringify({ orderId, batchId, riderId })
          });
          await syncFromBackend();
          renderDashboard();
        } catch (err) {
          alert(err.message || "Failed to assign rider.");
        }
        return;
      }

      const select = e.target.closest(".order-status-select");
      if (!select) return;
      const orderId = select.getAttribute("data-order-id");

      try {
        await apiRequest(`/api/admin/orders/${encodeURIComponent(orderId)}/status`, {
          method: "PATCH",
          body: JSON.stringify({ status: select.value })
        });
        await syncFromBackend();
        renderDashboard();
      } catch (err) {
        alert(err.message || "Failed to update order status.");
      }
    });

    ordersBody.addEventListener("click", async (e) => {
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
        try {
          await apiRequest(`/api/admin/orders/${encodeURIComponent(orderId)}/payout`, {
            method: "POST",
            body: JSON.stringify({ payoutStatus: "settled" })
          });
          await syncFromBackend();
          renderDashboard();
        } catch (err) {
          alert(err.message || "Failed to mark order as paid.");
        }
        return;
      }

      const delBtn = e.target.closest(".btn-admin-del-order");
      if (!delBtn) return;
      const orderId = delBtn.getAttribute("data-order-id");
      const target = state.orders.find((o) => String(o.orderId || o.id) === String(orderId));
      if (!target) return;

      if ((target.status || "Pending Confirmation") !== "Cancelled") {
        alert("Only Cancelled orders can be deleted.");
        return;
      }
      if (!confirm(`Delete cancelled order ${orderId}?`)) return;

      try {
        await apiRequest(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
          method: "DELETE"
        });
        await syncFromBackend();
        renderDashboard();
      } catch (err) {
        alert(err.message || "Failed to delete order.");
      }
    });
  }

  if (productsBody) {
    productsBody.addEventListener("click", async (e) => {
      const delBtn = e.target.closest(".btn-admin-del-prod");
      if (!delBtn) return;
      const id = delBtn.getAttribute("data-id");
      try {
        await apiRequest(`/api/admin/products/${encodeURIComponent(id)}`, {
          method: "DELETE"
        });
        await syncFromBackend();
        renderDashboard();
      } catch (err) {
        alert(err.message || "Failed to delete product.");
      }
    });
  }

  if (configForm) {
    configForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (configStatusMsg) configStatusMsg.style.color = "";

      const fee = Number(cfgDeliveryFee.value);
      const bankName = cfgBankName.value.trim();
      const accountName = cfgAccountName.value.trim();
      const accountNumber = cfgAccountNumber.value.trim();

      if (!Number.isFinite(fee) || fee < 0) {
        if (configStatusMsg) configStatusMsg.textContent = "Delivery fee must be 0 or greater.";
        return;
      }
      if (!bankName || !accountName || !accountNumber) {
        if (configStatusMsg) configStatusMsg.textContent = "Please complete all banking fields.";
        return;
      }

      const payload = {
        deliveryFee: Math.round(fee),
        bankName,
        accountName,
        accountNumber,
        paymentAccount: { bankName, accountName, accountNumber }
      };

      try {
        await apiRequest("/api/admin/config", {
          method: "PUT",
          body: JSON.stringify(payload)
        });
        state.config = { ...state.config, ...payload };
        if (configStatusMsg) {
          configStatusMsg.style.color = "#0f766e";
          configStatusMsg.textContent = "Configuration saved to server.";
        }
        renderStats();
      } catch (err) {
        if (configStatusMsg) {
          configStatusMsg.style.color = "#b91c1c";
          configStatusMsg.textContent = err.message || "Failed to save configuration.";
        }
      }
    });
  }

  if (resetDemoDataBtn) {
    resetDemoDataBtn.addEventListener("click", () => {
      const ok = confirm("Clear local browser cache keys only? (Server SQLite data is not deleted.)");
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

      if (configStatusMsg) {
        configStatusMsg.style.color = "#0f766e";
        configStatusMsg.textContent = "Local cache cleared. Reloading...";
      }
      setTimeout(() => location.reload(), 400);
    });
  }

  function renderStats() {
    const merchants = state.merchants;
    const orders = state.orders;
    const config = state.config;

    const pendingCount = merchants.filter((m) => (m.status || "pending") === "pending").length;
    const activeCount = merchants.filter((m) =>
      ["active", "approved"].includes(String(m.status || "").toLowerCase())
    ).length;

    if (statPendingMerchants) statPendingMerchants.textContent = pendingCount;
    if (statActiveMerchants) statActiveMerchants.textContent = activeCount;
    if (statAdminOrders) statAdminOrders.textContent = orders.length;
    if (statDeliveryFee) {
      statDeliveryFee.textContent = `${Number(config.deliveryFee || 0).toLocaleString()} ETB`;
    }
  }

  function renderDashboard() {
    ensureLiveSyncBadge();
    renderStats();

    const merchants = state.merchants;
    const merchantMap = new Map(merchants.map((m) => [m.id, m]));
    const riders = state.riders;
    const products = state.products;
    const productMap = new Map(products.map((p) => [p.id, p]));
    const orders = state.orders;
    const config = state.config;

    renderRiderManager(riders, orders);
    renderPasswordResets();

    if (cfgDeliveryFee) cfgDeliveryFee.value = config.deliveryFee ?? 150;
    if (cfgBankName) cfgBankName.value = config.bankName || "";
    if (cfgAccountName) cfgAccountName.value = config.accountName || "";
    if (cfgAccountNumber) cfgAccountNumber.value = config.accountNumber || "";

    const query = (merchantSearch ? merchantSearch.value : "").trim().toLowerCase();
    const statusFilter = merchantStatusFilter ? merchantStatusFilter.value : "all";
    const payoutFilter = merchantPayoutFilter ? merchantPayoutFilter.value : "all";

    const filteredMerchants = merchants.filter((m) => {
      const status = m.status || "pending";
      if (statusFilter !== "all") {
        if (statusFilter === "active") {
          if (!["active", "approved"].includes(status)) return false;
        } else if (status !== statusFilter) {
          return false;
        }
      }

      const p = m.payoutAccount || {};
      const hasPayout = Boolean(
        (p.bankName && p.bankName.trim()) || (p.accountNumber && p.accountNumber.trim())
      );
      if (payoutFilter === "has_payout" && !hasPayout) return false;
      if (payoutFilter === "missing_payout" && hasPayout) return false;

      if (!query) return true;
      const hay = [m.name, m.id, m.email, m.phone, p.method, p.bankName, p.accountName, p.accountNumber]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(query);
    });

    if (merchantsBody) {
      if (!filteredMerchants.length) {
        const emptyText = state.lastError
          ? state.lastError
          : merchants.length
            ? "No matching merchants found."
            : "No merchants registered.";
        merchantsBody.innerHTML = `<tr><td colspan="4" class="muted-label">${escapeHtml(emptyText)}</td></tr>`;
      } else {
        merchantsBody.innerHTML = filteredMerchants
          .map((m) => {
            const status = m.status || "pending";
            const isApproved = ["active", "approved"].includes(status);
            const pillClass = isApproved ? "pill-in" : "pill-out";
            const pendingReq = getPendingEditRequest(m);

            const actions = [];
            if (status === "pending") {
              actions.push(
                `<button type="button" class="btn-copy btn-approve" data-merchant-id="${escapeHtml(m.id)}" data-action="approve">Approve</button>`,
                `<button type="button" class="btn-copy btn-danger" data-merchant-id="${escapeHtml(m.id)}" data-action="suspend">Reject / Suspend</button>`
              );
            } else if (isApproved) {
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

            return `
              <tr>
                <td><strong>${escapeHtml(m.name)}</strong><br /><span class="muted-label">${escapeHtml(m.id)}</span></td>
                <td>
                  ${escapeHtml(m.email)}<br /><span class="muted-label">${escapeHtml(m.phone || "—")}</span>
                  <div style="margin-top:6px;">${formatPayoutAccount(m)}</div>
                </td>
                <td><span class="status-pill ${pillClass}">${escapeHtml(status)}</span></td>
                <td><div style="display:flex; gap:6px; flex-wrap:wrap;">${actions.join("")}</div></td>
              </tr>
            `;
          })
          .join("");
      }
    }

    if (ordersBody) {
      if (!orders.length) {
        ordersBody.innerHTML = `<tr><td colspan="7" class="muted-label">No orders recorded yet.</td></tr>`;
      } else {
        ordersBody.innerHTML = orders
          .map((o) => {
            const orderCode = o.orderId || o.id;
            const prod = productMap.get(o.productId);
            const merch =
  (o.merchantId && merchantMap.get(o.merchantId)) ||
  (prod && merchantMap.get(prod.merchantId)) ||
  null;
const merchantLabel = merch ? merch.name : "Marketplace";
const payoutSummaryHtml = merch
  ? formatPayoutAccount(merch)
  : `<span class="muted-label">No merchant payout info</span>`;
            const currentStatus = o.status || "Pending Confirmation";
            const canDelete = currentStatus === "Cancelled";
            const statusPillClass = currentStatus === "Cancelled" ? "pill-out" : "pill-in";
            const qty = Math.max(1, Number(o.quantity || 1));
            const isSettled = o.payoutStatus === "settled";

            const options = ORDER_STATUSES.map(
              (st) => `<option value="${escapeHtml(st)}" ${st === currentStatus ? "selected" : ""}>${escapeHtml(st)}</option>`
            ).join("");

            const riderOptions = [
              `<option value="">Unassigned Rider</option>`,
              ...riders
                .filter((r) => r.active !== false || r.id === o.riderId)
                .map(
                  (r) =>
                    `<option value="${escapeHtml(r.id)}" ${r.id === (o.riderId || "") ? "selected" : ""}>${escapeHtml(r.name)}</option>`
                )
            ].join("");

            const actionButtons = [];
            if (currentStatus === "Delivered" && !isSettled) {
              actionButtons.push(
                `<button type="button" class="btn-copy btn-approve btn-admin-mark-paid" data-order-id="${escapeHtml(orderCode)}">Mark Paid</button>`
              );
            }
            if (canDelete) {
              actionButtons.push(
                `<button type="button" class="btn-copy btn-danger btn-admin-del-order" data-order-id="${escapeHtml(orderCode)}">Delete</button>`
              );
            }

            return `
              <tr data-order-id="${escapeHtml(orderCode)}">
                <td>
                  <strong>${escapeHtml(orderCode)}</strong>
                  <button type="button" class="btn-copy btn-copy-order" data-order-id="${escapeHtml(orderCode)}" style="margin-top:4px;">Copy ID</button>
                </td>
                <td>
                  <strong>${escapeHtml(merchantLabel)}</strong><br />
                  ${escapeHtml(o.productName)} <span class="muted-label">(${escapeHtml(o.size || "—")} × ${qty})</span>
                </td>
                <div style="margin-top:6px;">${payoutSummaryHtml}</div>
                <td>
                  ${escapeHtml(o.customerName)}<br />
                  <span class="muted-label">${escapeHtml(o.customerPhone)} • ${escapeHtml(o.customerAddress)}</span>
                </td>
                <td><strong>${Number(o.totalPrice || 0).toLocaleString()} ${escapeHtml(o.currency || "ETB")}</strong></td>
                <td><span class="status-pill ${statusPillClass}">${escapeHtml(currentStatus)}</span></td>
                <td>
                  <select class="order-status-select" data-order-id="${escapeHtml(orderCode)}">${options}</select>
                  <select class="order-rider-select" data-order-id="${escapeHtml(orderCode)}" data-batch-id="${escapeHtml(o.batchId || "")}" style="margin-top:6px;">${riderOptions}</select>
                </td>
                <td>${actionButtons.length ? actionButtons.join("") : `<span class="muted-label">—</span>`}</td>
              </tr>
            `;
          })
          .join("");
      }
    }

    if (productsBody) {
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
                <td><span class="status-pill ${p.inStock === false ? "pill-out" : "pill-in"}">${p.inStock === false ? "Out of Stock" : "In Stock"}</span></td>
                <td><button type="button" class="btn-copy btn-danger btn-admin-del-prod" data-id="${escapeHtml(p.id)}">Remove</button></td>
              </tr>
            `;
          })
          .join("");
      }
    }
  }

  document.addEventListener("focusout", () => {
    if (!pendingRenderAfterEdit || !isAdminLoggedIn()) return;
    setTimeout(() => {
      if (!isUserEditingAdminControls() && pendingRenderAfterEdit) {
        pendingRenderAfterEdit = false;
        renderDashboard();
        if (state.lastSyncedAt) {
          setLiveSyncStatus("live", `Synced ${state.lastSyncedAt.toLocaleTimeString()}`);
        }
      }
    }, 150);
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && isAdminLoggedIn()) {
      runAutoSync({ force: true });
    }
  });

  window.addEventListener("focus", () => {
    if (isAdminLoggedIn()) {
      runAutoSync({ force: false });
    }
  });

  async function renderApp() {
    if (isAdminLoggedIn()) {
      if (loginSection) loginSection.style.display = "none";
      if (dashboardSection) dashboardSection.style.display = "block";
      if (logoutBtn) logoutBtn.style.display = "inline-block";
      await syncFromBackend();
      renderDashboard();
      startAutoSync();
    } else {
      stopAutoSync();
      if (loginSection) loginSection.style.display = "block";
      if (dashboardSection) dashboardSection.style.display = "none";
      if (logoutBtn) logoutBtn.style.display = "none";
    }
  }

  renderApp();
})();

(function wireAdminDisputePanel() {
  if (typeof window.renderDisputePreview !== "function") return;

  function findOrderById(orderId) {
    const target = String(orderId || "").trim();
    if (!target) return null;

    if (Array.isArray(window.DROPPAY_ORDERS)) {
      const fromMem = window.DROPPAY_ORDERS.find((o) => String(o.orderId || o.id || "") === target);
      if (fromMem) return fromMem;
    }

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
    if (order) window.renderDisputePreview(order);
  });
})();