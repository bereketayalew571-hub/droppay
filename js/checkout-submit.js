(function () {
const API_BASE =
  window.DROPPAY_API_BASE ||
  (window.location.hostname === "localhost" ||
  window.location.hostname === "127.0.0.1"
    ? "http://localhost:4000"
    : "");
  const ORDERS_KEY = "droppay_orders";
  const LAST_ORDER_KEY = "droppay_last_order";
  const LAST_ORDER_ID_KEY = "droppay_last_order_id";
  const SUBMIT_TIMEOUT_MS = 8000;
  const submittingKeys = new Set();

  function createClientOrderId() {
    return "ord_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);
  }

  function createOrderCode() {
    return "DP-" + Math.floor(1000 + Math.random() * 9000);
  }

  function readOrders() {
    try {
      const list = JSON.parse(localStorage.getItem(ORDERS_KEY) || "[]");
      return Array.isArray(list) ? list : [];
    } catch (_) {
      return [];
    }
  }

  function upsertOrderLocal(order) {
    const list = readOrders();
    const idx = list.findIndex(
      (o) =>
        (order.clientOrderId && o.clientOrderId === order.clientOrderId) ||
        (order.orderId && o.orderId === order.orderId)
    );
    if (idx >= 0) {
      list[idx] = { ...list[idx], ...order };
    } else {
      list.unshift(order);
    }
    localStorage.setItem(ORDERS_KEY, JSON.stringify(list));
    localStorage.setItem(LAST_ORDER_KEY, JSON.stringify(order));
    try {
      sessionStorage.setItem(LAST_ORDER_ID_KEY, order.orderId || "");
    } catch (_) {}
  }

  async function postOrderWithTimeout(payload, clientOrderId) {
    const controller = "AbortController" in window ? new AbortController() : null;
    const timer = controller
      ? window.setTimeout(() => controller.abort(), SUBMIT_TIMEOUT_MS)
      : null;

    try {
      const res = await fetch(`${API_BASE}/api/orders`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Client-Action-Id": clientOrderId
        },
        body: JSON.stringify({ ...payload, clientOrderId }),
        signal: controller ? controller.signal : undefined
      });
      const data = await res.json().catch(() => null);
      return { ok: res.ok, status: res.status, data };
    } finally {
      if (timer !== null) window.clearTimeout(timer);
    }
  }

  window.DropPaySubmitOrder = async function submitOrder(draftOrder, submitBtn) {
    const clientOrderId = draftOrder.clientOrderId || createClientOrderId();
    const orderId = draftOrder.orderId || createOrderCode();
    if (submittingKeys.has(clientOrderId)) {
      return { ok: false, duplicateInFlight: true, orderId };
    }

    submittingKeys.add(clientOrderId);
    if (submitBtn) submitBtn.disabled = true;

    const baseOrder = {
      ...draftOrder,
      id: orderId,
      orderId,
      clientOrderId,
      status: draftOrder.status || "Pending Confirmation",
      pendingSync: true,
      updatedAt: new Date().toISOString()
    };

    upsertOrderLocal(baseOrder);

    try {
      if (navigator.onLine === false) {
        window.DropPaySyncQueue?.enqueue?.({
          url: `${API_BASE}/api/orders`,
          method: "POST",
          headers: { "X-Client-Action-Id": clientOrderId },
          body: baseOrder,
          clientActionId: clientOrderId
        });
        return { ok: true, queued: true, order: baseOrder };
      }

      const result = await postOrderWithTimeout(baseOrder, clientOrderId);
      if (result.ok && result.data?.order) {
        const synced = { ...baseOrder, ...result.data.order, pendingSync: false };
        upsertOrderLocal(synced);
        return { ok: true, queued: false, order: synced };
      }

      const retryable = result.status === 408 || result.status === 429 || result.status >= 500;
      if (retryable) {
        window.DropPaySyncQueue?.enqueue?.({
          url: `${API_BASE}/api/orders`,
          method: "POST",
          headers: { "X-Client-Action-Id": clientOrderId },
          body: baseOrder,
          clientActionId: clientOrderId
        });
        return { ok: true, queued: true, order: baseOrder };
      }

      return { ok: false, status: result.status, error: result.data?.error || "Order rejected" };
    } catch (_) {
      window.DropPaySyncQueue?.enqueue?.({
        url: `${API_BASE}/api/orders`,
        method: "POST",
        headers: { "X-Client-Action-Id": clientOrderId },
        body: baseOrder,
        clientActionId: clientOrderId
      });
      return { ok: true, queued: true, order: baseOrder };
    } finally {
      submittingKeys.delete(clientOrderId);
      if (submitBtn) submitBtn.disabled = false;
    }
  };
})();