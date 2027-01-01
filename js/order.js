(function () {
  const box = document.getElementById("orderSummary");
  if (!box) return;

  const isLocal =
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";

  const API_BASE_URL = String(
    window.DROPPAY_API_BASE || (isLocal ? "http://localhost:4000" : "")
  ).replace(/\/+$/, "");

  let remoteConfig = null;
  let remoteOrdersList = [];
  let inFlightId = "";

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

  function readSessionValue(key) {
    try {
      return (sessionStorage.getItem(key) || "").trim();
    } catch (_) {
      return "";
    }
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getOrderId() {
    const params = new URLSearchParams(window.location.search);
    return (
      params.get("id") ||
      params.get("orderId") ||
      readSessionValue("droppay_last_order_id") ||
      ""
    ).trim();
  }

  function getPaymentAccount() {
    const fallbackCfg = window.DROPPAY_CONFIG || {};
    const fallbackAcc = fallbackCfg.paymentAccount || {};
    const storedCfg = readJson("droppay_config", {});
    const storedAcc = (storedCfg && storedCfg.paymentAccount) || {};
    const liveCfg = remoteConfig || {};
    const liveAcc = liveCfg.paymentAccount || {};

    return {
      bankName:
        liveCfg.bankName ||
        liveAcc.bankName ||
        storedCfg.bankName ||
        storedAcc.bankName ||
        fallbackCfg.bankName ||
        fallbackAcc.bankName ||
        "-",
      accountName:
        liveCfg.accountName ||
        liveAcc.accountName ||
        storedCfg.accountName ||
        storedAcc.accountName ||
        fallbackCfg.accountName ||
        fallbackAcc.accountName ||
        "-",
      accountNumber:
        liveCfg.accountNumber ||
        liveAcc.accountNumber ||
        storedCfg.accountNumber ||
        storedAcc.accountNumber ||
        fallbackCfg.accountNumber ||
        fallbackAcc.accountNumber ||
        ""
    };
  }

  function normalizeOrdersPayload(payload) {
    if (!payload) return [];
    if (Array.isArray(payload)) return payload;
    if (Array.isArray(payload.orders)) return payload.orders;
    if (payload.order && typeof payload.order === "object") return [payload.order];
    return [];
  }

  async function syncOrderFromBackend(targetId) {
    const id = String(targetId || "").trim();
    if (!id || inFlightId === id) return;
    inFlightId = id;

    try {
      const [orderRes, cfgRes] = await Promise.allSettled([
        fetch(`${API_BASE_URL}/api/orders/${encodeURIComponent(id)}`),
        fetch(`${API_BASE_URL}/api/config`)
      ]);

      if (cfgRes.status === "fulfilled" && cfgRes.value.ok) {
        const cfgData = await cfgRes.value.json().catch(() => ({}));
        const cfg = cfgData && cfgData.config ? cfgData.config : cfgData;
        if (cfg && typeof cfg === "object") {
          remoteConfig = cfg;
          window.DROPPAY_CONFIG = { ...(window.DROPPAY_CONFIG || {}), ...cfg };
          writeJson("droppay_config", window.DROPPAY_CONFIG);
        }
      }

      if (orderRes.status === "fulfilled" && orderRes.value.ok) {
        const data = await orderRes.value.json().catch(() => ({}));
        const fetched = normalizeOrdersPayload(data);
        if (fetched.length) {
          const map = new Map(
            remoteOrdersList.map((o) => [String(o.orderId || o.id || ""), o])
          );
          fetched.forEach((o) => {
            const key = String(o.orderId || o.id || "");
            if (key) map.set(key, o);
          });
          remoteOrdersList = Array.from(map.values());

          const primary =
            fetched.find((o) => String(o.orderId || o.id || "") === id) || fetched[0];
          if (primary) {
            writeJson("droppay_last_order", primary);
            renderOrder(primary, { skipBackendSync: true });
          }
        }
      }
    } catch (_) {
      // Offline fallback keeps rendered local order
    } finally {
      if (inFlightId === id) inFlightId = "";
    }
  }

  function renderOrder(overrideOrder, options = {}) {
    const id = getOrderId();
    const localOrders = readJson("droppay_orders", []);
    const mergedMap = new Map();

    if (Array.isArray(localOrders)) {
      localOrders.forEach((o) => {
        const key = String((o && (o.orderId || o.id)) || "");
        if (key) mergedMap.set(key, o);
      });
    }
    remoteOrdersList.forEach((o) => {
      const key = String((o && (o.orderId || o.id)) || "");
      if (key) mergedMap.set(key, { ...(mergedMap.get(key) || {}), ...o });
    });

    const orderList = Array.from(mergedMap.values());
    const lastOrder = readJson("droppay_last_order", null);

    const validOverride =
      overrideOrder &&
      (!id || String(overrideOrder.orderId || overrideOrder.id || "") === id)
        ? overrideOrder
        : null;

    const matchedFromList = id
      ? orderList.find((o) => String(o.orderId || o.id || "") === id)
      : null;
    const matchedLast =
      lastOrder && (!id || String(lastOrder.orderId || lastOrder.id || "") === id)
        ? lastOrder
        : null;

    const order = validOverride || matchedFromList || matchedLast;

    if (!order) {
      box.innerHTML = `<h1>No order found</h1><p class="muted-label">Loading order details or please select a product to place an order.</p>`;
      if (id && !options.skipBackendSync) {
        syncOrderFromBackend(id);
      }
      return;
    }

    const account = getPaymentAccount();
    const accNumber = account.accountNumber || "";
    const currency = order.currency || "ETB";
    const qty = Math.max(1, Number(order.quantity || 1));
    const unitPrice = Math.max(0, Number(order.unitPrice || 0));
    const deliveryFee = Math.max(0, Number(order.deliveryFee || 0));
    const itemsSubtotal = unitPrice * qty;
    const totalPrice = Number(order.totalPrice || itemsSubtotal + deliveryFee);
    const orderCode = order.orderId || order.id || "";

    const batchOrders = order.batchId
      ? orderList.filter((o) => o.batchId === order.batchId)
      : [];
    const isBatch = batchOrders.length > 1;

    const batchSubtotal = batchOrders.reduce(
      (sum, item) =>
        sum +
        Math.max(0, Number(item.unitPrice || 0)) *
          Math.max(1, Number(item.quantity || 1)),
      0
    );

    const batchDeliveryFee =
      order.batchDeliveryFee !== undefined
        ? Math.max(0, Number(order.batchDeliveryFee || 0))
        : batchOrders.reduce(
            (maxFee, item) =>
              Math.max(maxFee, Math.max(0, Number(item.deliveryFee || 0))),
            0
          );

    const batchGrandTotal =
      order.batchTotalPrice !== undefined
        ? Number(order.batchTotalPrice || 0)
        : batchSubtotal + batchDeliveryFee;

    const batchHtml = isBatch
      ? `
        <div class="info-card" style="margin-top:12px;">
          <h3>Batch Checkout (${escapeHtml(order.batchId)})</h3>
          <p class="muted-label" style="margin-bottom:8px;">
            This order was placed together with ${batchOrders.length - 1} other item(s):
          </p>
          <ul style="margin:0; padding-left:18px;">
            ${batchOrders
              .map(
                (item) => `
              <li style="margin-bottom:4px;">
                <a href="order.html?id=${encodeURIComponent(item.orderId || item.id)}">${escapeHtml(item.orderId || item.id)}</a> —
                ${escapeHtml(item.productName)} (${escapeHtml(item.size || "—")} × ${Math.max(1, Number(item.quantity || 1))}) —
                <strong>${Number(item.totalPrice || 0).toLocaleString()} ${escapeHtml(item.currency || currency)}</strong>
              </li>
            `
              )
              .join("")}
          </ul>
          <p class="muted-label" style="margin-top:10px;">
            Batch Subtotal: <strong>${batchSubtotal.toLocaleString()} ${escapeHtml(currency)}</strong> •
            Delivery (once): <strong>${batchDeliveryFee.toLocaleString()} ${escapeHtml(currency)}</strong><br />
            <strong>Batch Total to Pay: ${batchGrandTotal.toLocaleString()} ${escapeHtml(currency)}</strong>
          </p>
        </div>
      `
      : "";

    const deliveryLabel = isBatch
      ? `Delivery: ${batchDeliveryFee.toLocaleString()} ${escapeHtml(currency)} (batch total)`
      : `Delivery: ${deliveryFee.toLocaleString()} ${escapeHtml(currency)}`;

    const statusBadge = order.status
      ? `<div class="badge-success">Status: ${escapeHtml(order.status)}</div>`
      : `<div class="badge-success">Order Received — Sent to Merchant &amp; Admin</div>`;

    const imgSrc = order.image || order.productImage || "";
    const imageHtml = imgSrc
      ? `<img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(order.productName)}" onerror="this.style.display='none'" />`
      : "";

    box.innerHTML = `
      ${statusBadge}
      <div class="inline-copy-row">
        <h1>Order ${escapeHtml(orderCode)}</h1>
        <button type="button" class="btn-copy" data-copy="${escapeHtml(orderCode)}">Copy Order ID</button>
      </div>
      <p class="muted-label">Your order has been recorded accurately.</p>

      <div class="order-item-row">
        ${imageHtml}
        <div>
          <strong>${escapeHtml(order.productName)}</strong> (${escapeHtml(order.brand || "")})<br />
          Size: <strong>${escapeHtml(order.size || "—")}</strong> • Qty: <strong>${qty}</strong><br />
          Item: ${itemsSubtotal.toLocaleString()} ${escapeHtml(currency)} (${unitPrice.toLocaleString()} × ${qty}) + ${deliveryLabel}<br />
          <strong>Total: ${totalPrice.toLocaleString()} ${escapeHtml(currency)}</strong>
        </div>
      </div>

      ${batchHtml}

      <div class="info-card">
        <h3>Customer Details</h3>
        <p><strong>Name:</strong> ${escapeHtml(order.customerName)}</p>
        <p><strong>Phone:</strong> ${escapeHtml(order.customerPhone)}</p>
        <p><strong>Address:</strong> ${escapeHtml(order.customerAddress)}</p>
      </div>

      <div class="info-card highlight-card">
        <h3>Payment Account</h3>
        <p><strong>Bank:</strong> ${escapeHtml(account.bankName)}</p>
        <p><strong>Account Name:</strong> ${escapeHtml(account.accountName)}</p>
        <div class="inline-copy-row">
          <p><strong>Account Number:</strong> ${escapeHtml(accNumber || "-")}</p>
          ${accNumber ? `<button type="button" class="btn-copy" data-copy="${escapeHtml(accNumber)}">Copy Account</button>` : ""}
        </div>
        <hr style="margin: 12px 0; border: none; border-top: 1px solid #cbd5e1;" />
        <p><strong>Phone reminder:</strong> Please answer your phone when we call to confirm delivery.</p>
        <p><strong>On delivery:</strong> Once you receive the order, pay to this account and show the receipt to the driver/delivery person.</p>
      </div>
    `;

    if (orderCode && !options.skipBackendSync) {
      syncOrderFromBackend(orderCode);
    }
  }

  if (!box.dataset.copyBound) {
    box.dataset.copyBound = "1";
    box.addEventListener("click", async (e) => {
      const btn = e.target.closest(".btn-copy");
      if (!btn) return;
      const text = btn.getAttribute("data-copy");
      try {
        await navigator.clipboard.writeText(text);
        const prev = btn.textContent;
        btn.textContent = "Copied!";
        setTimeout(() => (btn.textContent = prev), 1500);
      } catch {
        btn.textContent = "Select manually";
      }
    });
  }

  window.DropPayOrderRender = renderOrder;
  renderOrder();

  document.addEventListener("droppay:order-refresh", (e) => {
    renderOrder(e?.detail?.order || null, { skipBackendSync: true });
  });
})();