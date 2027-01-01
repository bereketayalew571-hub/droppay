(function () {
  const isLocal =
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";

  const DROPPAY_API_BASE = String(
    window.DROPPAY_API_BASE || (isLocal ? "http://localhost:4000" : "")
  ).replace(/\/+$/, "");

  const PENDING_DISPUTES_KEY = "droppay_pending_dispute_syncs";

  async function apiFetchJson(url, options = {}) {
    if (typeof window.apiFetch === "function") {
      const res = await window.apiFetch(url, options);
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, status: res.status, data };
    }

    const token =
      localStorage.getItem("droppay_admin_token") ||
      sessionStorage.getItem("droppay_admin_token") ||
      "";
    const headers = {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {})
    };
    const res = await fetch(url, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  }

  async function syncDisputeToBackend(orderId, payload) {
    try {
      const body = typeof payload === "string" ? payload : JSON.stringify(payload);
      return await apiFetchJson(
        `${DROPPAY_API_BASE}/api/orders/${encodeURIComponent(orderId)}/dispute`,
        {
          role: "admin",
          method: "POST",
          body
        }
      );
    } catch (err) {
      return { ok: false, offline: true, error: err };
    }
  }

  async function fetchOrderFromBackend(orderId) {
    try {
      const res = await fetch(
        `${DROPPAY_API_BASE}/api/orders/${encodeURIComponent(orderId)}`
      );
      if (!res.ok) return null;
      const data = await res.json().catch(() => ({}));
      return data && data.order ? data.order : null;
    } catch (_) {
      return null;
    }
  }

  const panel = document.getElementById("adminDisputePanel");
  const previewEl = document.getElementById("disputeOrderPreview");
  const faultEl = document.getElementById("disputeFaultSelect");
  const swapBtn = document.getElementById("resolveSwapBtn");
  const refundBtn = document.getElementById("resolveRefundBtn");
  const rejectBtn = document.getElementById("rejectClaimBtn");
  if (!panel || !previewEl || !faultEl) return;

  const pickerWrap = document.createElement("div");
  pickerWrap.style.cssText = "display:flex; gap:8px; flex-wrap:wrap; margin-top:10px;";
  pickerWrap.innerHTML = `
    <input id="disputeOrderInput" type="text" placeholder="Enter Order ID (e.g. DP-1365)" style="flex:1; min-width:180px; padding:6px 10px;">
    <button type="button" id="loadDisputeOrderBtn" class="btn-copy">Load Order</button>
    <span id="disputeStatusMsg" class="muted-label" style="align-self:center; font-size:0.85rem;"></span>
  `;
  previewEl.parentNode.insertBefore(pickerWrap, previewEl);

  const orderInput = document.getElementById("disputeOrderInput");
  const loadBtn = document.getElementById("loadDisputeOrderBtn");
  const statusMsg = document.getElementById("disputeStatusMsg");

  let activeOrder = null;
  let activeKey = null;

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function readPendingQueue() {
    try {
      const raw = JSON.parse(localStorage.getItem(PENDING_DISPUTES_KEY) || "[]");
      return Array.isArray(raw) ? raw : [];
    } catch (_) {
      return [];
    }
  }

  function writePendingQueue(list) {
    try {
      localStorage.setItem(PENDING_DISPUTES_KEY, JSON.stringify(list));
    } catch (_) {}
  }

  function queuePendingSync(orderId, payload) {
    const queue = readPendingQueue().filter((item) => item.orderId !== orderId);
    queue.push({ orderId, payload, queuedAt: new Date().toISOString() });
    writePendingQueue(queue);
  }

  async function flushPendingSyncs() {
    const queue = readPendingQueue();
    if (!queue.length) return;
    const remaining = [];
    for (const item of queue) {
      const res = await syncDisputeToBackend(item.orderId, item.payload);
      if (!res.ok && res.offline) {
        remaining.push(item);
      }
    }
    writePendingQueue(remaining);
  }

  function findOrdersStore() {
    const keys = ["droppay_orders", "orders", "dp_orders"];
    for (const k of keys) {
      try {
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return { key: k, list: parsed };
      } catch (_) {}
    }
    return { key: "droppay_orders", list: [] };
  }

  function syncOrderIntoCaches(order, preferredKey) {
    if (!order) return;
    const orderId = String(order.orderId || order.id || "");
    if (!orderId) return;

    if (Array.isArray(window.DROPPAY_ORDERS)) {
      const idx = window.DROPPAY_ORDERS.findIndex(
        (o) => String(o.orderId || o.id || "") === orderId
      );
      if (idx !== -1) window.DROPPAY_ORDERS[idx] = order;
    }

    const keys = [preferredKey, activeKey, "droppay_orders"].filter(Boolean);
    const uniqueKeys = [...new Set(keys)];
    for (const k of uniqueKeys) {
      try {
        const raw = localStorage.getItem(k);
        const list = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(list)) continue;
        const idx = list.findIndex((o) => String(o.orderId || o.id || "") === orderId);
        if (idx !== -1) {
          list[idx] = order;
          localStorage.setItem(k, JSON.stringify(list));
        }
      } catch (_) {}
    }
  }

  function setMsg(text) {
    if (statusMsg) statusMsg.textContent = text;
  }

  function extractProofImage(order) {
    return (
      order.proofImage ||
      order.deliveryProof ||
      order.receiptImage ||
      order.failProof ||
      order.failureProof ||
      ""
    );
  }

  function extractFailureReason(order) {
    const direct =
      order.failReason ||
      order.failureReason ||
      order.failedReason ||
      order.deliveryFailReason ||
      order.lastFailReason ||
      order.failNote ||
      "";

    if (String(direct).trim()) return String(direct).trim();

    if (Array.isArray(order.statusHistory)) {
      for (let i = order.statusHistory.length - 1; i >= 0; i--) {
        const h = order.statusHistory[i];
        if (!h || typeof h !== "object") continue;
        const statusText = String(h.status || "").toLowerCase();
        const reason = h.reason || h.note || h.failReason || h.comment || "";
        if (
          String(reason).trim() &&
          (statusText.includes("fail") || i === order.statusHistory.length - 1)
        ) {
          return String(reason).trim();
        }
      }
    }

    if (Array.isArray(order.disputes) && order.disputes.length) {
      const last = order.disputes[order.disputes.length - 1];
      if (last && (last.reason || last.failReason || last.note)) {
        return String(last.reason || last.failReason || last.note).trim();
      }
    }

    return "";
  }

  function formatHistory(order) {
    if (!Array.isArray(order.statusHistory) || !order.statusHistory.length) {
      return "No statusHistory logged";
    }
    return order.statusHistory
      .map((h) => {
        if (typeof h === "string") return h;
        const status = h.status || "";
        const reason = h.reason || h.note || h.failReason || "";
        const at = h.at || "";
        const reasonPart = reason ? ` [Reason: ${reason}]` : "";
        const atPart = at ? ` (${at})` : "";
        return `${status}${reasonPart}${atPart}`.trim();
      })
      .join(" → ");
  }

  window.renderDisputePreview = function (order) {
    activeOrder = order || null;
    if (!order) {
      previewEl.innerHTML = `<p class="muted-label">Select or load an order ID to inspect proof.</p>`;
      return;
    }

    faultEl.value = order.disputeFault || "none";

    const failReason = extractFailureReason(order);
    const historyText = formatHistory(order);
    const proofImg = extractProofImage(order);

    previewEl.innerHTML = `
      <div><strong>Order ID:</strong> ${escapeHtml(order.orderId || order.id || "-")}</div>
      <div><strong>Variant:</strong> ${escapeHtml(order.color || "Default")} / ${escapeHtml(order.size || "-")}</div>
      <div style="margin-top:4px;"><strong>History:</strong> ${escapeHtml(historyText)}</div>
      <div style="margin-top:4px;">
        <strong>Delivery Failed Reason:</strong>
        ${
          failReason
            ? `<span style="color:#f59e0b; font-weight:600;">${escapeHtml(failReason)}</span>`
            : `<span class="muted-label">No reason recorded yet</span>`
        }
      </div>
      ${
        order.disputeResolution
          ? `<div style="margin-top:4px;"><strong>Last Decision:</strong> ${escapeHtml(order.disputeResolution)}</div>`
          : ""
      }
      ${
        proofImg
          ? `<img src="${escapeHtml(proofImg)}" alt="Proof" style="margin-top:8px; max-width:220px; border-radius:8px; display:block;">`
          : `<p class="muted-label" style="margin-top:6px;">No proof photo attached.</p>`
      }
    `;
  };

  async function loadById(idText) {
    const query = (idText || "").trim();
    if (!query) {
      setMsg("Type an Order ID first.");
      return;
    }

    await flushPendingSyncs();

    const store = findOrdersStore();
    activeKey = store.key;
    const localFound = store.list.find(
      (o) => String(o.orderId || o.id || "").toLowerCase() === query.toLowerCase()
    );

    const backendFound = await fetchOrderFromBackend(query);
    const found = backendFound || localFound;

    if (!found) {
      window.renderDisputePreview(null);
      setMsg("Order not found in API or localStorage.");
      return;
    }

    if (backendFound) {
      syncOrderIntoCaches(backendFound, store.key);
    }

    setMsg(backendFound ? "Loaded from API" : `Loaded from ${store.key}`);
    window.renderDisputePreview(found);
  }

  function applyLocalFallback(decision, fault, proofImg) {
    const store = findOrdersStore();
    const targetId = String(activeOrder.orderId || activeOrder.id || "");
    const idx = store.list.findIndex((o) => String(o.orderId || o.id || "") === targetId);
    const failReason = extractFailureReason(activeOrder);

    const record = {
      decision,
      fault,
      failReason: failReason || null,
      hasProofPhoto: Boolean(proofImg),
      at: new Date().toISOString()
    };

    if (idx !== -1) {
      store.list[idx].disputeFault = fault;
      store.list[idx].disputeResolution = `${decision} (${fault})`;
      store.list[idx].disputes = Array.isArray(store.list[idx].disputes)
        ? store.list[idx].disputes
        : [];
      store.list[idx].disputes.push(record);
      localStorage.setItem(activeKey || store.key, JSON.stringify(store.list));
      activeOrder = store.list[idx];
    } else {
      activeOrder.disputeFault = fault;
      activeOrder.disputeResolution = `${decision} (${fault})`;
    }
    syncOrderIntoCaches(activeOrder, activeKey || store.key);
  }

  async function saveResolution(decision) {
    if (!activeOrder) {
      setMsg("Load an order first.");
      return;
    }
    const fault = faultEl.value;
    if (decision !== "Rejected" && fault === "none") {
      setMsg("Select who is at fault first.");
      return;
    }

    const targetId = String(activeOrder.orderId || activeOrder.id || "");
    const proofImg = extractProofImage(activeOrder);

    let allowWithoutProof = false;
    if (decision !== "Rejected" && !proofImg) {
      const ok = window.confirm(
        "No proof photo is attached to this order. Are you sure you want to approve this decision?"
      );
      if (!ok) {
        setMsg("Cancelled: attach proof photo before approving.");
        return;
      }
      allowWithoutProof = true;
    }

    const payload = {
      decision,
      fault,
      allowWithoutProof,
      orderSnapshot: activeOrder
    };

    setMsg("Syncing with API...");
    let apiResult = await syncDisputeToBackend(targetId, payload);

    if (
      !apiResult.offline &&
      apiResult.status === 409 &&
      apiResult.data &&
      apiResult.data.requiresConfirmation
    ) {
      const confirmed = window.confirm(
        apiResult.data.error || "Proof photo required before approving dispute. Continue anyway?"
      );
      if (!confirmed) {
        setMsg("Cancelled: proof confirmation declined.");
        return;
      }
      payload.allowWithoutProof = true;
      apiResult = await syncDisputeToBackend(targetId, payload);
    }

    if (apiResult.ok && apiResult.data && apiResult.data.order) {
      activeOrder = apiResult.data.order;
      syncOrderIntoCaches(activeOrder, activeKey);
      await flushPendingSyncs();
      setMsg(`Saved to API: ${decision} (${fault})`);
      window.renderDisputePreview(activeOrder);
      return;
    }

    if (!apiResult.offline && !apiResult.ok) {
      setMsg((apiResult.data && apiResult.data.error) || `API error (${apiResult.status})`);
      return;
    }

    applyLocalFallback(decision, fault, proofImg);
    queuePendingSyncs(targetId, payload);
    setMsg(`Queued offline (will sync when online): ${decision} (${fault})`);
    window.renderDisputePreview(activeOrder);
  }

  window.addEventListener("online", () => {
    flushPendingSyncs().catch(() => {});
  });

  loadBtn?.addEventListener("click", () => loadById(orderInput.value));
  orderInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      loadById(orderInput.value);
    }
  });

  swapBtn?.addEventListener("click", () => saveResolution("Approved Swap"));
  refundBtn?.addEventListener("click", () => saveResolution("Approved Refund/Fee"));
  rejectBtn?.addEventListener("click", () => saveResolution("Rejected"));

  window.renderDisputePreview(null);
})();