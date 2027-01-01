(function () {
  const API_BASE = String(
    window.DROPPAY_API_BASE ||
      (window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1"
        ? "http://localhost:4000"
        : "")
  ).replace(/\/+$/, "");

  const ORDERS_KEY = "droppay_orders";
  const LAST_ORDER_KEY = "droppay_last_order";
  const LAST_ORDER_ID_KEY = "droppay_last_order_id";
  const SUBMIT_TIMEOUT_MS = 25000;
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

    try {
      localStorage.setItem(ORDERS_KEY, JSON.stringify(list));
      localStorage.setItem(LAST_ORDER_KEY, JSON.stringify(order));
      sessionStorage.setItem(LAST_ORDER_ID_KEY, order.orderId || "");
    } catch (_) {}
  }

  function extractBackendOrder(data) {
    if (!data || typeof data !== "object") return null;
    if (data.order && typeof data.order === "object") return data.order;
    if (data.data && data.data.order && typeof data.data.order === "object") {
      return data.data.order;
    }
    if (data.orderId || data.id) return data;
    return null;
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

  function enqueueOrderSync(baseOrder, clientOrderId) {
    window.DropPaySyncQueue?.enqueue?.({
      url: `${API_BASE}/api/orders`,
      method: "POST",
      headers: { "X-Client-Action-Id": clientOrderId },
      body: baseOrder,
      clientActionId: clientOrderId
    });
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
        enqueueOrderSync(baseOrder, clientOrderId);
        return { ok: true, queued: true, order: baseOrder };
      }

      const result = await postOrderWithTimeout(baseOrder, clientOrderId);
      const serverOrder = result.ok ? extractBackendOrder(result.data) : null;

      if (result.ok && serverOrder) {
        const finalId = serverOrder.orderId || serverOrder.id || orderId;
        const synced = {
          ...baseOrder,
          ...serverOrder,
          id: finalId,
          orderId: finalId,
          clientOrderId,
          pendingSync: false
        };
        upsertOrderLocal(synced);
        return { ok: true, queued: false, order: synced };
      }

      if (result.ok) {
        const synced = { ...baseOrder, pendingSync: false };
        upsertOrderLocal(synced);
        return { ok: true, queued: false, order: synced };
      }

      const retryable =
        result.status === 408 || result.status === 429 || result.status >= 500;
      if (retryable) {
        enqueueOrderSync(baseOrder, clientOrderId);
        return { ok: true, queued: true, order: baseOrder };
      }

      return {
        ok: false,
        status: result.status,
        error: (result.data && result.data.error) || "Order rejected"
      };
    } catch (_) {
      enqueueOrderSync(baseOrder, clientOrderId);
      return { ok: true, queued: true, order: baseOrder };
    } finally {
      submittingKeys.delete(clientOrderId);
      if (submitBtn) submitBtn.disabled = false;
    }
  };
})();