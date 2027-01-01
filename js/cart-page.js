(function () {
  const CONFIG_KEY = "droppay_config";

  const isLocal =
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";

  const API_BASE_URL = String(
    window.DROPPAY_API_BASE || (isLocal ? "http://localhost:4000" : "")
  ).replace(/\/+$/, "");

  const countEl = document.getElementById("cartCount");
  const itemsWrap = document.getElementById("cartItemsWrap");
  const subtotalEl = document.getElementById("cartSubtotal");
  const deliveryEl = document.getElementById("cartDeliveryFee");
  const totalEl = document.getElementById("cartTotal");

  const form = document.getElementById("cartCheckoutForm");
  const nameInput = document.getElementById("checkoutName");
  const phoneInput = document.getElementById("checkoutPhone");
  const addressInput = document.getElementById("checkoutAddress");

  const nameErr = document.getElementById("checkoutNameErr");
  const phoneErr = document.getElementById("checkoutPhoneErr");
  const addressErr = document.getElementById("checkoutAddressErr");
  const globalErr = document.getElementById("checkoutGlobalErr");
  const submitBtn = document.getElementById("checkoutSubmitBtn");

  let isSubmittingCheckout = false;
  let remoteConfig = null;

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getConfig() {
    let stored = {};
    try {
      stored = JSON.parse(localStorage.getItem(CONFIG_KEY) || "{}");
    } catch (_) {
      stored = {};
    }
    const fallback = window.DROPPAY_CONFIG || { deliveryFee: 150, currency: "ETB" };
    const merged = { ...fallback, ...stored, ...(remoteConfig || {}) };
    merged.deliveryFee = Math.max(0, Math.round(Number(merged.deliveryFee ?? 150)));
    merged.currency = merged.currency || "ETB";
    return merged;
  }

  async function syncConfigFromBackend() {
    try {
      const res = await fetch(`${API_BASE_URL}/api/config`);
      if (!res.ok) return;
      const data = await res.json().catch(() => ({}));
      const cfg = data && data.config ? data.config : data;
      if (cfg && typeof cfg === "object" && cfg.deliveryFee !== undefined) {
        remoteConfig = {
          ...cfg,
          deliveryFee: Math.max(0, Math.round(Number(cfg.deliveryFee)))
        };
        window.DROPPAY_CONFIG = { ...(window.DROPPAY_CONFIG || {}), ...remoteConfig };
        try {
          localStorage.setItem(CONFIG_KEY, JSON.stringify(window.DROPPAY_CONFIG));
        } catch (_) {}
        renderCart();
      }
    } catch (_) {
      // Keep local/fallback config when offline
    }
  }

  function normalizePhone(raw) {
    const digits = String(raw || "").replace(/\D/g, "");
    if (digits.startsWith("251") && digits.length === 12) {
      return "0" + digits.slice(3);
    }
    return digits;
  }

  function validateCheckout() {
    let valid = true;

    const nameVal = (nameInput ? nameInput.value : "").trim();
    if (nameVal.length < 2) {
      if (nameErr) nameErr.textContent = "Please enter your full name (at least 2 characters).";
      if (nameInput) nameInput.classList.add("input-invalid");
      valid = false;
    } else {
      if (nameErr) nameErr.textContent = "";
      if (nameInput) nameInput.classList.remove("input-invalid");
    }

    const phoneVal = normalizePhone((phoneInput ? phoneInput.value : "").trim());
    if (!/^(09|07)\d{8}$/.test(phoneVal)) {
      if (phoneErr) phoneErr.textContent = "Enter a valid Ethiopian number starting with 09 or 07 (10 digits).";
      if (phoneInput) phoneInput.classList.add("input-invalid");
      valid = false;
    } else {
      if (phoneErr) phoneErr.textContent = "";
      if (phoneInput) phoneInput.classList.remove("input-invalid");
    }

    const addrVal = (addressInput ? addressInput.value : "").trim();
    if (addrVal.length < 5) {
      if (addressErr) addressErr.textContent = "Please enter a clear delivery address (city, area, landmark).";
      if (addressInput) addressInput.classList.add("input-invalid");
      valid = false;
    } else {
      if (addressErr) addressErr.textContent = "";
      if (addressInput) addressInput.classList.remove("input-invalid");
    }

    return { valid, nameVal, phoneVal, addrVal };
  }

  function renderCart() {
    const cartApi = window.DropPayCart;
    const items = cartApi ? cartApi.getCart() : [];
    const config = getConfig();

    const totalQty = items.reduce((sum, it) => sum + Math.max(1, Number(it.quantity || 1)), 0);
    if (countEl) countEl.textContent = String(totalQty);

    if (!items.length) {
      if (itemsWrap) {
        itemsWrap.innerHTML = `
          <p class="muted-label">Your cart is empty.</p>
          <a href="collection.html" class="back-link" style="margin-top:10px; display:inline-block;">Browse products →</a>
        `;
      }
      if (subtotalEl) subtotalEl.textContent = `0 ${config.currency}`;
      if (deliveryEl) deliveryEl.textContent = `0 ${config.currency}`;
      if (totalEl) totalEl.textContent = `0 ${config.currency}`;
      if (submitBtn) submitBtn.disabled = true;
      return;
    }

    if (submitBtn) submitBtn.disabled = Boolean(isSubmittingCheckout);

    const subtotal = items.reduce(
      (sum, it) =>
        sum +
        Math.max(0, Number(it.unitPrice || 0)) *
          Math.max(1, Number(it.quantity || 1)),
      0
    );
    const deliveryFee = config.deliveryFee;
    const grandTotal = subtotal + deliveryFee;

    if (subtotalEl) subtotalEl.textContent = `${subtotal.toLocaleString()} ${config.currency}`;
    if (deliveryEl) deliveryEl.textContent = `${deliveryFee.toLocaleString()} ${config.currency}`;
    if (totalEl) totalEl.textContent = `${grandTotal.toLocaleString()} ${config.currency}`;

    if (itemsWrap) {
      itemsWrap.innerHTML = items
        .map((it, idx) => {
          const qty = Math.max(1, Number(it.quantity || 1));
          const lineTotal = Math.max(0, Number(it.unitPrice || 0)) * qty;
          return `
            <div style="display:flex; gap:14px; align-items:center; padding:12px 0; border-bottom:1px solid #e5e7eb;">
              <img src="${escapeHtml(it.image)}" alt="${escapeHtml(it.name)}" class="table-thumb" style="width:68px; height:68px; object-fit:cover; border-radius:8px;" />
              <div style="flex:1;">
                <strong>${escapeHtml(it.name)}</strong>
                <div class="muted-label">${escapeHtml(it.brand || "")} • Size: ${escapeHtml(it.size || "M")}</div>
                <div style="margin-top:4px;"><strong>${lineTotal.toLocaleString()} ${escapeHtml(config.currency)}</strong></div>
              </div>
              <div style="display:flex; align-items:center; gap:6px;">
                <button type="button" class="btn-copy btn-cart-dec" data-index="${idx}">-</button>
                <span style="min-width:24px; text-align:center;">${qty}</span>
                <button type="button" class="btn-copy btn-cart-inc" data-index="${idx}">+</button>
                <button type="button" class="btn-copy btn-danger btn-cart-del" data-index="${idx}">Remove</button>
              </div>
            </div>
          `;
        })
        .join("");
    }
  }

  if (itemsWrap) {
    itemsWrap.addEventListener("click", (e) => {
      if (isSubmittingCheckout) return;
      const cartApi = window.DropPayCart;
      if (!cartApi) return;

      const dec = e.target.closest(".btn-cart-dec");
      if (dec) {
        const idx = Number(dec.getAttribute("data-index"));
        const current = cartApi.getCart()[idx];
        if (current) cartApi.updateCartQty(idx, Number(current.quantity || 1) - 1);
        renderCart();
        return;
      }

      const inc = e.target.closest(".btn-cart-inc");
      if (inc) {
        const idx = Number(inc.getAttribute("data-index"));
        const current = cartApi.getCart()[idx];
        if (current) cartApi.updateCartQty(idx, Number(current.quantity || 1) + 1);
        renderCart();
        return;
      }

      const del = e.target.closest(".btn-cart-del");
      if (del) {
        const idx = Number(del.getAttribute("data-index"));
        cartApi.removeCartItem(idx);
        renderCart();
      }
    });
  }

  [nameInput, phoneInput, addressInput].forEach((inp) => {
    if (!inp) return;
    inp.addEventListener("input", () => {
      if (globalErr) globalErr.textContent = "";
      validateCheckout();
    });
  });

  if (form) {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (isSubmittingCheckout) return;
      if (globalErr) globalErr.textContent = "";

      const check = validateCheckout();
      if (!check.valid) return;

      const cartApi = window.DropPayCart;
      if (!cartApi) {
        if (globalErr) globalErr.textContent = "Cart service is unavailable.";
        return;
      }

      isSubmittingCheckout = true;
      const prevBtnText = submitBtn ? submitBtn.textContent : "";
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = "Placing Order...";
      }

      try {
        await syncConfigFromBackend();

        const result = cartApi.checkoutCart({
          customerName: check.nameVal,
          customerPhone: check.phoneVal,
          customerAddress: check.addrVal
        });

        if (!result || !result.ok) {
          if (globalErr) globalErr.textContent = (result && result.error) || "Checkout failed.";
          return;
        }

        const orders = Array.isArray(result.orders) ? result.orders : [];
        const batchSeed = result.batchId || (orders[0] && orders[0].orderId) || "batch";
        const syncedOrders = [];
        const rejectedErrors = [];

        for (let i = 0; i < orders.length; i += 1) {
          const item = orders[i];
          const clientOrderId = item.clientOrderId || `${batchSeed}_item_${i + 1}`;
          const draft = {
            ...item,
            clientOrderId,
            deliveryFee: getConfig().deliveryFee
          };

          if (typeof window.DropPaySubmitOrder === "function") {
            const subRes = await window.DropPaySubmitOrder(draft);
            if (subRes && subRes.ok && subRes.order) {
              syncedOrders.push(subRes.order);
              continue;
            }
            if (
              subRes &&
              !subRes.ok &&
              !subRes.queued &&
              subRes.status &&
              subRes.status < 500 &&
              subRes.status !== 408 &&
              subRes.status !== 429
            ) {
              rejectedErrors.push(subRes.error || "Order rejected by server.");
              continue;
            }
          }
          syncedOrders.push({ ...draft, pendingSync: true });
        }

        if (rejectedErrors.length && !syncedOrders.length) {
          if (globalErr) globalErr.textContent = rejectedErrors[0];
          return;
        }

        const firstOrder = syncedOrders[0] || orders[0];
        const targetId = firstOrder && (firstOrder.orderId || firstOrder.id);
        if (targetId) {
          window.location.href = `order.html?id=${encodeURIComponent(targetId)}`;
        } else {
          window.location.href = "track.html";
        }
      } finally {
        isSubmittingCheckout = false;
        if (submitBtn) {
          submitBtn.disabled = false;
          if (prevBtnText) submitBtn.textContent = prevBtnText;
        }
      }
    });
  }

  window.addEventListener("droppay:cart-updated", renderCart);
  renderCart();
  syncConfigFromBackend();
})();