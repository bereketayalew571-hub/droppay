(function () {
  const ORDERS_KEY = "droppay_orders";
  const API_BASE = String(
    window.DROPPAY_API_BASE ||
      (window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1"
        ? "http://localhost:4000"
        : "")
  ).replace(/\/+$/, "");

  const FETCH_TIMEOUT_MS = 25000;

  const form = document.getElementById("trackForm");
  const input = document.getElementById("trackQuery");
  const resultsEl = document.getElementById("trackResults");

  const STEPS = [
    { key: "pending", label: "Pending" },
    { key: "confirmed", label: "Confirmed" },
    { key: "preparing", label: "Preparing" },
    { key: "picked_up", label: "Picked Up" },
    { key: "out_for_delivery", label: "On the Way" },
    { key: "delivered", label: "Delivered" }
  ];

  let lastQuery = { raw: "", mode: "" };
  let isSyncing = false;
  const cancellingKeys = new Set();

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function cleanPhone(val) {
    const digits = String(val || "").replace(/\D/g, "");
    return digits.startsWith("251") && digits.length === 12
      ? "0" + digits.slice(3)
      : digits;
  }

  function getOrderCode(order) {
    return String((order && (order.orderId || order.id)) || "").trim();
  }

  function readOrders() {
    try {
      const parsed = JSON.parse(localStorage.getItem(ORDERS_KEY) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveOrders(list) {
    try {
      localStorage.setItem(ORDERS_KEY, JSON.stringify(list));
    } catch (_) {
      // Ignore storage quota errors
    }
  }

  function fetchWithTimeout(url, options = {}) {
    const controller = "AbortController" in window ? new AbortController() : null;
    const timeoutId = controller
      ? window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
      : null;

    return fetch(url, {
      ...options,
      signal: controller ? controller.signal : undefined
    }).finally(() => {
      if (timeoutId !== null) window.clearTimeout(timeoutId);
    });
  }

  function getStepIndex(status) {
    const s = String(status || "").toLowerCase();
    if (s.includes("deliver") && !s.includes("out for") && !s.includes("fail")) return 5;
    if (s.includes("out for") || s.includes("dispatch")) return 4;
    if (s.includes("picked up")) return 3;
    if (s.includes("prepar")) return 2;
    if (s.includes("confirm") && !s.includes("pending")) return 1;
    return 0;
  }

  function renderTimeline(status) {
    const s = String(status || "Pending Confirmation");
    const lower = s.toLowerCase();

    if (lower.includes("cancel")) {
      return `<div class="info-card" style="margin:10px 0; border-left:4px solid #b91c1c;">
        <strong style="color:#b91c1c;">Order Cancelled</strong>
      </div>`;
    }

    if (lower.includes("fail")) {
      return `<div class="info-card" style="margin:10px 0; border-left:4px solid #b45309;">
        <strong style="color:#b45309;">Delivery Attempt Failed</strong> — We will contact you to reschedule.
      </div>`;
    }

    const activeIdx = getStepIndex(s);
    const stepsHtml = STEPS.map((step, idx) => {
      const done = idx <= activeIdx;
      const color = done ? "#0f766e" : "#94a3b8";
      const bg = done ? "#0f766e" : "#e2e8f0";
      const weight = idx === activeIdx ? "700" : "500";
      return `
        <div style="flex:1; min-width:58px; text-align:center;">
          <div style="height:6px; border-radius:999px; background:${bg}; margin-bottom:5px;"></div>
          <span style="font-size:0.72rem; color:${color}; font-weight:${weight};">${escapeHtml(step.label)}</span>
        </div>
      `;
    }).join("");

    return `<div style="display:flex; gap:6px; margin:12px 0; flex-wrap:nowrap; overflow-x:auto;">${stepsHtml}</div>`;
  }

  function renderSingleOrderCard(o, allOrders) {
    const code = getOrderCode(o);
    const qty = Math.max(1, Number(o.quantity || 1));
    const sizeLabel = o.size || "—";
    const totalLabel = Number(o.totalPrice || 0).toLocaleString();
    const currency = o.currency || "ETB";
    const status = o.status || "Pending Confirmation";
    const canCancel = status === "Pending Confirmation";

    const riderHtml = o.riderName
      ? `<p class="muted-label" style="margin:4px 0;"><strong>Rider:</strong> ${escapeHtml(o.riderName)}</p>`
      : "";

    const siblings = o.batchId
      ? allOrders.filter(
          (item) => item.batchId === o.batchId && getOrderCode(item) !== code
        )
      : [];

    const batchNote =
      siblings.length > 0
        ? `
          <div class="info-card" style="margin-top:10px;">
            <strong>Part of ${escapeHtml(o.batchId)}</strong> (${siblings.length} other item${siblings.length > 1 ? "s" : ""})
            <ul style="margin:6px 0 0; padding-left:18px;">
              ${siblings
                .map((s) => {
                  const sCode = getOrderCode(s);
                  return `
                    <li>
                      <a href="order.html?id=${encodeURIComponent(sCode)}">${escapeHtml(sCode)}</a> —
                      ${escapeHtml(s.productName)} (${escapeHtml(s.size || "—")} × ${Math.max(1, Number(s.quantity || 1))})
                    </li>
                  `;
                })
                .join("")}
            </ul>
          </div>
        `
        : "";

    const cancelBtn = canCancel
      ? `<button type="button" class="btn-copy btn-danger btn-cancel-track" data-order-id="${escapeHtml(code)}" style="margin-top:10px;">Cancel Order</button>`
      : "";

    return `
      <div class="order-box" style="margin-bottom:16px;">
        <div class="badge-success">${escapeHtml(status)}</div>
        <h2>${escapeHtml(code)} — ${escapeHtml(o.productName)}</h2>
        ${renderTimeline(status)}
        <p class="muted-label">Size: ${escapeHtml(sizeLabel)} | Qty: ${qty} | Total: ${totalLabel} ${escapeHtml(currency)}</p>
        <p><strong>Customer:</strong> ${escapeHtml(o.customerName)} (${escapeHtml(o.customerPhone)})</p>
        <p><strong>Address:</strong> ${escapeHtml(o.customerAddress)}</p>
        ${riderHtml}
        ${batchNote}
        <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap;">
          <a href="order.html?id=${encodeURIComponent(code)}" class="back-link" style="margin-top:10px;">Open full receipt &amp; account details →</a>
          ${cancelBtn}
        </div>
      </div>
    `;
  }

  function renderBatchCard(batchId, items) {
    const first = items[0];
    const currency = first.currency || "ETB";
    const status = first.status || "Pending Confirmation";
    const allPending = items.every(
      (o) => (o.status || "Pending Confirmation") === "Pending Confirmation"
    );

    const subtotal = items.reduce(
      (sum, o) =>
        sum +
        Math.max(0, Number(o.unitPrice || 0)) *
          Math.max(1, Number(o.quantity || 1)),
      0
    );
    const deliveryFee =
      first.batchDeliveryFee !== undefined
        ? Math.max(0, Number(first.batchDeliveryFee || 0))
        : items.reduce(
            (maxFee, o) => Math.max(maxFee, Math.max(0, Number(o.deliveryFee || 0))),
            0
          );
    const grandTotal =
      first.batchTotalPrice !== undefined
        ? Number(first.batchTotalPrice || 0)
        : subtotal + deliveryFee;

    const riderHtml = first.riderName
      ? `<p class="muted-label" style="margin:4px 0;"><strong>Assigned Rider:</strong> ${escapeHtml(first.riderName)}</p>`
      : "";

    const cancelBatchBtn = allPending
      ? `<button type="button" class="btn-copy btn-danger btn-cancel-track" data-batch-id="${escapeHtml(batchId)}" style="margin-top:8px;">Cancel Entire Batch</button>`
      : "";

    return `
      <div class="order-box" style="margin-bottom:16px;">
        <div class="badge-success">Batch Checkout (${items.length} items) • ${escapeHtml(status)}</div>
        <h2>${escapeHtml(batchId)}</h2>
        ${renderTimeline(status)}
        <p class="muted-label">
          <strong>Customer:</strong> ${escapeHtml(first.customerName)} (${escapeHtml(first.customerPhone)}) •
          <strong>Address:</strong> ${escapeHtml(first.customerAddress)}
        </p>
        ${riderHtml}

        <ul style="margin:10px 0; padding-left:18px;">
          ${items
            .map((o) => {
              const code = getOrderCode(o);
              const qty = Math.max(1, Number(o.quantity || 1));
              return `
                <li style="margin-bottom:6px;">
                  <strong>${escapeHtml(code)}</strong> — ${escapeHtml(o.productName)}
                  (${escapeHtml(o.size || "—")} × ${qty}) —
                  <span class="muted-label">${escapeHtml(o.status || "Pending Confirmation")}</span> —
                  <strong>${Number(o.totalPrice || 0).toLocaleString()} ${escapeHtml(o.currency || currency)}</strong>
                  <a href="order.html?id=${encodeURIComponent(code)}" style="margin-left:6px;">Receipt</a>
                </li>
              `;
            })
            .join("")}
        </ul>

        <p class="muted-label" style="margin-top:8px;">
          Batch Subtotal: <strong>${subtotal.toLocaleString()} ${escapeHtml(currency)}</strong> •
          Delivery (once): <strong>${deliveryFee.toLocaleString()} ${escapeHtml(currency)}</strong><br />
          <strong>Batch Total to Pay: ${grandTotal.toLocaleString()} ${escapeHtml(currency)}</strong>
        </p>
        ${cancelBatchBtn}
      </div>
    `;
  }

  function renderResults(matches, allOrders, mode, { loading = false } = {}) {
    if (!resultsEl) return;

    if (loading && !matches.length) {
      resultsEl.innerHTML = `<div class="order-box"><p class="muted-label">Searching orders...</p></div>`;
      return;
    }

    if (!matches.length) {
      resultsEl.innerHTML = `<div class="order-box"><p class="muted-label">No matching order found.</p></div>`;
      return;
    }

    if (mode === "single_order") {
      resultsEl.innerHTML = matches.map((o) => renderSingleOrderCard(o, allOrders)).join("");
      return;
    }

    const batchGroups = new Map();
    const standalone = [];

    matches.forEach((o) => {
      if (o.batchId) {
        if (!batchGroups.has(o.batchId)) batchGroups.set(o.batchId, []);
        batchGroups.get(o.batchId).push(o);
      } else {
        standalone.push(o);
      }
    });

    const htmlParts = [];
    batchGroups.forEach((items, batchId) => {
      if (items.length > 1) {
        htmlParts.push(renderBatchCard(batchId, items));
      } else {
        htmlParts.push(renderSingleOrderCard(items[0], allOrders));
      }
    });

    standalone.forEach((o) => {
      htmlParts.push(renderSingleOrderCard(o, allOrders));
    });

    resultsEl.innerHTML = htmlParts.join("");
  }

  function runSearch(raw, { loading = false } = {}) {
    const trimmed = String(raw || "").trim();
    const upper = trimmed.toUpperCase();
    const phoneDigits = cleanPhone(trimmed);
    const allOrders = readOrders();

    if (upper.startsWith("BATCH-")) {
      lastQuery = { raw: trimmed, mode: "batch" };
      const matches = allOrders.filter(
        (o) => String(o.batchId || "").toUpperCase() === upper
      );
      renderResults(matches, allOrders, "batch", { loading });
      return;
    }

    const exactOrderMatches = allOrders.filter(
      (o) => getOrderCode(o).toUpperCase() === upper
    );
    if (exactOrderMatches.length) {
      lastQuery = { raw: trimmed, mode: "single_order" };
      renderResults(exactOrderMatches, allOrders, "single_order", { loading });
      return;
    }

    lastQuery = { raw: trimmed, mode: "phone" };
    const phoneMatches = allOrders.filter(
      (o) =>
        phoneDigits.length >= 9 &&
        cleanPhone(o.customerPhone || "") === phoneDigits
    );
    renderResults(phoneMatches, allOrders, "phone", { loading });
  }

  async function fetchTrackOrdersFromBackend(query) {
    const trimmed = String(query || "").trim();
    if (!trimmed) return null;

    const urls = [
      `${API_BASE}/api/orders/track?q=${encodeURIComponent(trimmed)}`,
      `${API_BASE}/api/orders/${encodeURIComponent(trimmed.toUpperCase())}`
    ];

    for (const url of urls) {
      try {
        const res = await fetchWithTimeout(url, { cache: "no-store" });
        if (!res.ok) continue;
        const data = await res.json();

        if (Array.isArray(data)) return data;
        if (Array.isArray(data?.orders)) return data.orders;
        if (data?.order && getOrderCode(data.order)) return [data.order];
        if (getOrderCode(data)) return [data];
      } catch (_) {
        // Fallback to next URL or localStorage cache
      }
    }
    return null;
  }

  async function refreshTrackFromBackend(explicitQuery) {
    const raw = (
      explicitQuery ||
      (input ? input.value : "") ||
      lastQuery.raw ||
      ""
    ).trim();
    if (!raw || isSyncing) return;

    isSyncing = true;
    try {
      const remoteList = await fetchTrackOrdersFromBackend(raw);
      if (Array.isArray(remoteList) && remoteList.length) {
        const localOrders = readOrders();
        const byId = new Map(localOrders.map((o) => [getOrderCode(o), o]));
        remoteList.forEach((item) => {
          const code = getOrderCode(item);
          if (code) {
            byId.set(code, {
              ...(byId.get(code) || {}),
              ...item,
              orderId: item.orderId || code,
              pendingSync: false
            });
          }
        });
        const merged = Array.from(byId.values());
        window.DROPPAY_ORDERS = merged;
        saveOrders(merged);
      }
      runSearch(raw);
    } finally {
      isSyncing = false;
    }
  }

  async function syncCancellationToBackend(orderId, reason) {
    const clientActionId = `cancel_${orderId}_${Date.now()}`;
    const url = `${API_BASE}/api/orders/${encodeURIComponent(orderId)}/cancel`;
    const body = { status: "Cancelled", cancelledBy: "customer", reason, clientActionId };

    try {
      const res = await fetchWithTimeout(url, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Client-Action-Id": clientActionId
        },
        body: JSON.stringify(body)
      });
      if (!res.ok && (res.status === 408 || res.status === 429 || res.status >= 500)) {
        window.DropPaySyncQueue?.enqueue?.({
          url,
          method: "PATCH",
          headers: { "X-Client-Action-Id": clientActionId },
          body,
          clientActionId
        });
      }
    } catch (_) {
      window.DropPaySyncQueue?.enqueue?.({
        url,
        method: "PATCH",
        headers: { "X-Client-Action-Id": clientActionId },
        body,
        clientActionId
      });
    }
  }

  if (resultsEl) {
    resultsEl.addEventListener("click", async (e) => {
      const btn = e.target.closest(".btn-cancel-track");
      if (!btn || btn.disabled) return;
      const orderId = btn.getAttribute("data-order-id");
      const batchId = btn.getAttribute("data-batch-id");
      const lockKey = batchId ? `batch:${batchId}` : `order:${orderId}`;
      if (cancellingKeys.has(lockKey)) return;

      const ok = window.confirm(
        batchId ? `Cancel all orders in ${batchId}?` : `Cancel order ${orderId}?`
      );
      if (!ok) return;

      cancellingKeys.add(lockKey);
      btn.disabled = true;
      const prevText = btn.textContent;
      btn.textContent = "Cancelling...";

      try {
        const orders = readOrders();
        const now = new Date().toISOString();
        const affectedIds = [];

        orders.forEach((o, i) => {
          const code = getOrderCode(o);
          const match = batchId ? o.batchId === batchId : code === orderId;
          if (match && (o.status || "Pending Confirmation") === "Pending Confirmation") {
            orders[i] = {
              ...o,
              status: "Cancelled",
              cancelledAt: now,
              cancelledBy: "customer"
            };
            if (code) affectedIds.push(code);
          }
        });

        saveOrders(orders);
        if (lastQuery.raw) runSearch(lastQuery.raw);

        for (const id of affectedIds) {
          await syncCancellationToBackend(id, "Cancelled by customer");
        }
        if (lastQuery.raw) {
          await refreshTrackFromBackend(lastQuery.raw);
        }
      } finally {
        cancellingKeys.delete(lockKey);
        if (document.body.contains(btn)) {
          btn.disabled = false;
          btn.textContent = prevText;
        }
      }
    });
  }

  if (form) {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const q = input ? input.value : "";
      runSearch(q, { loading: true });
      refreshTrackFromBackend(q);
    });
  }

  window.DropPayTrackRefresh = refreshTrackFromBackend;
  document.addEventListener("droppay:track-refresh", (e) => {
    refreshTrackFromBackend(e?.detail?.query);
  });

  const params = new URLSearchParams(window.location.search);
  const urlQuery = (params.get("q") || params.get("id") || params.get("orderId") || "").trim();
  const initialQuery = (input && input.value.trim()) || urlQuery;

  if (initialQuery) {
    if (input && !input.value.trim()) input.value = initialQuery;
    runSearch(initialQuery, { loading: true });
    refreshTrackFromBackend(initialQuery);
  }
})();