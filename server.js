const express = require("express");
const cors = require("cors");
const db = require("./db");

const app = express();
const PORT = process.env.PORT || 4000;

const ALLOWED_DECISIONS = new Set([
  "Approved Swap",
  "Approved Refund/Fee",
  "Rejected"
]);

app.use(cors());
app.use(express.json({ limit: "5mb" }));

// --- Prepared statements ---
const stmtAllOrders = db.prepare(`SELECT * FROM orders ORDER BY updated_at DESC`);
const stmtOrderByIdLower = db.prepare(`SELECT * FROM orders WHERE LOWER(id) = LOWER(?)`);
const stmtHistoryByOrder = db.prepare(`
  SELECT id, status, note, created_at AS at
  FROM order_status_history
  WHERE order_id = ?
  ORDER BY id ASC
`);
const stmtDisputesByOrder = db.prepare(`
  SELECT id, decision, fault, fail_reason AS failReason,
         has_proof_photo AS hasProofPhoto, created_at AS at
  FROM disputes
  WHERE order_id = ?
  ORDER BY id ASC
`);

const stmtInsertOrder = db.prepare(`
  INSERT INTO orders (
    id, status, delivery_status, merchant_handover_confirmed, merchant_handover_at,
    delivery_note, proof_image, dispute_fault, dispute_resolution, raw_json, updated_at
  ) VALUES (
    @id, @status, @delivery_status, @merchant_handover_confirmed, @merchant_handover_at,
    @delivery_note, @proof_image, @dispute_fault, @dispute_resolution, @raw_json, @updated_at
  )
`);

const stmtUpdateOrder = db.prepare(`
  UPDATE orders SET
    status = @status,
    delivery_status = @delivery_status,
    merchant_handover_confirmed = @merchant_handover_confirmed,
    merchant_handover_at = @merchant_handover_at,
    delivery_note = @delivery_note,
    proof_image = @proof_image,
    dispute_fault = @dispute_fault,
    dispute_resolution = @dispute_resolution,
    raw_json = @raw_json,
    updated_at = @updated_at
  WHERE id = @id
`);

const stmtInsertHistory = db.prepare(`
  INSERT INTO order_status_history (order_id, status, note, created_at)
  VALUES (@order_id, @status, @note, @created_at)
`);

const stmtInsertDispute = db.prepare(`
  INSERT INTO disputes (order_id, decision, fault, fail_reason, has_proof_photo, created_at)
  VALUES (@order_id, @decision, @fault, @fail_reason, @has_proof_photo, @created_at)
`);

function isValidOrderId(id) {
  return typeof id === "string" && /^[A-Za-z0-9_-]{2,40}$/.test(id.trim());
}

function getOrderId(item) {
  return String((item && (item.orderId || item.id)) || "").trim();
}

function safeParseRaw(rawJson) {
  if (!rawJson) return {};
  try {
    const parsed = JSON.parse(rawJson);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (_) {
    return {};
  }
}

function dedupeHistory(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    if (!item || typeof item !== "object") {
      out.push(item);
      continue;
    }
    const prev = out[out.length - 1];
    const isSame =
      prev &&
      typeof prev === "object" &&
      String(prev.status || "") === String(item.status || "") &&
      String(prev.note || "") === String(item.note || "") &&
      Math.abs(Date.parse(item.at || 0) - Date.parse(prev.at || 0)) <= 10000;

    if (!isSame) out.push(item);
  }
  return out;
}

function hydrateOrder(row) {
  if (!row) return null;
  const base = safeParseRaw(row.raw_json);
  const history = stmtHistoryByOrder.all(row.id).map((h) => ({
    status: h.status,
    note: h.note,
    at: h.at
  }));
  const disputes = stmtDisputesByOrder.all(row.id).map((d) => ({
    decision: d.decision,
    fault: d.fault,
    failReason: d.failReason || null,
    hasProofPhoto: Boolean(d.hasProofPhoto),
    at: d.at
  }));

  return {
    ...base,
    id: row.id,
    orderId: row.id,
    status: row.status,
    deliveryStatus: row.delivery_status || base.deliveryStatus || "",
    merchantHandoverConfirmed: Boolean(row.merchant_handover_confirmed),
    merchantHandoverAt: row.merchant_handover_at || null,
    deliveryNote: row.delivery_note || "",
    proofImage: row.proof_image || "",
    disputeFault: row.dispute_fault || null,
    disputeResolution: row.dispute_resolution || null,
    statusHistory: history.length ? history : (base.statusHistory || []),
    disputes: disputes.length ? disputes : (base.disputes || []),
    updatedAt: row.updated_at
  };
}

function saveOrderRecord(orderObj, isNew) {
  const id = getOrderId(orderObj);
  const now = orderObj.updatedAt || new Date().toISOString();
  const rawObj = { ...orderObj, id, orderId: id, updatedAt: now };

  const params = {
    id,
    status: orderObj.status || "pending",
    delivery_status: orderObj.deliveryStatus || "",
    merchant_handover_confirmed: orderObj.merchantHandoverConfirmed ? 1 : 0,
    merchant_handover_at: orderObj.merchantHandoverAt || null,
    delivery_note: orderObj.deliveryNote || "",
    proof_image: orderObj.proofImage || orderObj.deliveryProof || orderObj.receiptImage || "",
    dispute_fault: orderObj.disputeFault || null,
    dispute_resolution: orderObj.disputeResolution || null,
    raw_json: JSON.stringify(rawObj),
    updated_at: now
  };

  if (isNew) {
    stmtInsertOrder.run(params);
  } else {
    stmtUpdateOrder.run(params);
  }
}

function mergeOrderRecord(prev = {}, incoming = {}) {
  const id = getOrderId(incoming) || getOrderId(prev);
  const mergedHistory = dedupeHistory(
    Array.isArray(incoming.statusHistory) && incoming.statusHistory.length
      ? incoming.statusHistory
      : (prev.statusHistory || [])
  );
  const mergedDisputes =
    Array.isArray(incoming.disputes) && incoming.disputes.length
      ? incoming.disputes
      : (prev.disputes || []);

  return {
    ...prev,
    ...incoming,
    id,
    orderId: id,
    statusHistory: mergedHistory,
    disputes: mergedDisputes,
    proofImage:
      incoming.proofImage ||
      incoming.deliveryProof ||
      incoming.receiptImage ||
      prev.proofImage ||
      prev.deliveryProof ||
      prev.receiptImage ||
      "",
    deliveryNote:
      incoming.deliveryNote ||
      incoming.failReason ||
      prev.deliveryNote ||
      ""
  };
}

// 1. Health check
app.get("/api/health", (req, res) => {
  res.json({ ok: true, service: "droppay-api", storage: "sqlite" });
});

// 2. Get all orders (supports ?orderId=DP-1365)
app.get("/api/orders", (req, res) => {
  const orderId = String(req.query.orderId || "").trim();
  if (!orderId) {
    const rows = stmtAllOrders.all();
    return res.json(rows.map(hydrateOrder));
  }

  if (!isValidOrderId(orderId)) {
    return res.status(400).json({ error: "Invalid orderId format" });
  }

  const row = stmtOrderByIdLower.get(orderId);
  if (!row) return res.status(404).json({ error: "Order not found" });
  return res.json(hydrateOrder(row));
});

// 2b. Get single order by ID
app.get("/api/orders/:orderId", (req, res) => {
  const targetId = String(req.params.orderId || "").trim();
  if (!isValidOrderId(targetId)) {
    return res.status(400).json({ error: "Invalid orderId format" });
  }

  const row = stmtOrderByIdLower.get(targetId);
  if (!row) return res.status(404).json({ error: "Order not found" });
  return res.json({ ok: true, order: hydrateOrder(row) });
});

// 3. Create or import orders (accepts { orders: [...] } OR { order: {...} })
const importTx = db.transaction((incoming) => {
  let imported = 0;
  for (const item of incoming) {
    if (!item || typeof item !== "object") continue;
    const id = getOrderId(item);
    if (!isValidOrderId(id)) continue;

    const existingRow = stmtOrderByIdLower.get(id);
    const prev = existingRow ? hydrateOrder(existingRow) : {};
    const merged = mergeOrderRecord(prev, item);
    saveOrderRecord(merged, !existingRow);

    if (Array.isArray(item.statusHistory)) {
      for (const h of item.statusHistory) {
        if (!h || typeof h !== "object") continue;
        stmtInsertHistory.run({
          order_id: id,
          status: h.status || merged.status || "pending",
          note: h.note || "",
          created_at: h.at || h.createdAt || new Date().toISOString()
        });
      }
    }
    imported += 1;
  }
  return imported;
});

app.post("/api/orders/import", (req, res) => {
  const body = req.body || {};
  const incoming = Array.isArray(body.orders)
    ? body.orders
    : (body.order && typeof body.order === "object" ? [body.order] : []);

  if (!incoming.length) {
    return res.status(400).json({ error: "orders array or order object is required" });
  }

  const imported = importTx(incoming);
  if (!imported) {
    return res.status(400).json({ error: "No valid orders found to import" });
  }

  const count = stmtAllOrders.all().length;
  res.json({ ok: true, imported, count });
});

// 4. Rider status / failure update
const riderStatusTx = db.transaction((targetId, body) => {
  const { status, deliveryStatus, note, proofImage, riderName, orderSnapshot } = body || {};
  let row = stmtOrderByIdLower.get(targetId);
  let order = row ? hydrateOrder(row) : null;

  if (!order && orderSnapshot && typeof orderSnapshot === "object") {
    const snapId = getOrderId(orderSnapshot) || targetId;
    if (!isValidOrderId(snapId)) return { invalidSnapshot: true };
    order = mergeOrderRecord({}, { ...orderSnapshot, id: snapId, orderId: snapId });
    saveOrderRecord(order, true);
    row = stmtOrderByIdLower.get(snapId);
  }

  if (!order) return null;

  const now = new Date().toISOString();
  const cleanNote = String(note || "").trim();
  const history = dedupeHistory(Array.isArray(order.statusHistory) ? [...order.statusHistory] : []);

  const last = history[history.length - 1];
  const isDuplicateRecent =
    last &&
    typeof last === "object" &&
    String(last.status || "") === String(status) &&
    String(last.note || "") === cleanNote &&
    Math.abs(Date.parse(now) - Date.parse(last.at || 0)) <= 10000;

  if (!isDuplicateRecent) {
    stmtInsertHistory.run({
      order_id: order.id,
      status: String(status),
      note: cleanNote || (riderName ? `Updated by ${String(riderName).trim()}` : ""),
      created_at: now
    });
  }

  const updated = {
    ...order,
    status: String(status),
    deliveryStatus: deliveryStatus ? String(deliveryStatus).trim() : order.deliveryStatus,
    deliveryNote: status === "Delivery Failed" ? (cleanNote || "Customer unreachable") : order.deliveryNote,
    proofImage: proofImage !== undefined ? proofImage : order.proofImage,
    updatedAt: now
  };

  saveOrderRecord(updated, false);
  return { order: hydrateOrder(stmtOrderByIdLower.get(order.id)) };
});

app.post("/api/orders/:orderId/rider-status", (req, res) => {
  const targetId = String(req.params.orderId || "").trim();
  if (!isValidOrderId(targetId)) {
    return res.status(400).json({ error: "Invalid orderId format" });
  }

  const body = req.body || {};
  const status = String(body.status || "").trim();
  if (!status) {
    return res.status(400).json({ error: "status is required" });
  }

  const result = riderStatusTx(targetId, { ...body, status });
  if (result && result.invalidSnapshot) {
    return res.status(400).json({ error: "Invalid orderSnapshot id" });
  }
  if (!result) return res.status(404).json({ error: "Order not found" });
  res.json({ ok: true, order: result.order });
});

// 5. Admin dispute arbitration
const disputeTx = db.transaction((targetId, body) => {
  const { decision, fault, allowWithoutProof, orderSnapshot } = body || {};
  let row = stmtOrderByIdLower.get(targetId);
  let order = row ? hydrateOrder(row) : null;

  if (!order && orderSnapshot && typeof orderSnapshot === "object") {
    const snapId = getOrderId(orderSnapshot) || targetId;
    if (!isValidOrderId(snapId)) {
      return { error: "Invalid orderSnapshot id", statusCode: 400 };
    }
    order = mergeOrderRecord({}, { ...orderSnapshot, id: snapId, orderId: snapId });
    saveOrderRecord(order, true);
  }

  if (!order) return { error: "Order not found", statusCode: 404 };

  const hasProofPhoto = Boolean(
    order.proofImage || order.deliveryProof || order.receiptImage
  );

  if (decision !== "Rejected" && !hasProofPhoto && allowWithoutProof !== true) {
    return {
      error: "Proof photo required before approving dispute",
      requiresConfirmation: true,
      statusCode: 409
    };
  }

  const now = new Date().toISOString();
  const cleanFault = decision === "Rejected" ? "none" : String(fault || "").trim();
  const resolution = `${decision} (${cleanFault || "none"})`;
  const disputes = Array.isArray(order.disputes) ? [...order.disputes] : [];
  const lastDispute = disputes[disputes.length - 1];

  const isDuplicateDispute =
    lastDispute &&
    String(lastDispute.decision || "") === String(decision) &&
    String(lastDispute.fault || "") === cleanFault &&
    Math.abs(Date.parse(now) - Date.parse(lastDispute.at || 0)) <= 5000;

  if (!isDuplicateDispute) {
    stmtInsertDispute.run({
      order_id: order.id,
      decision: String(decision),
      fault: cleanFault,
      fail_reason: order.deliveryNote || "",
      has_proof_photo: hasProofPhoto ? 1 : 0,
      created_at: now
    });
  }

  const updated = {
    ...order,
    disputeFault: cleanFault,
    disputeResolution: resolution,
    updatedAt: now
  };

  saveOrderRecord(updated, false);
  return { order: hydrateOrder(stmtOrderByIdLower.get(order.id)) };
});

app.post("/api/orders/:orderId/dispute", (req, res) => {
  const targetId = String(req.params.orderId || "").trim();
  if (!isValidOrderId(targetId)) {
    return res.status(400).json({ error: "Invalid orderId format" });
  }

  const body = req.body || {};
  const decision = String(body.decision || "").trim();
  const fault = String(body.fault || "").trim();

  if (!decision) {
    return res.status(400).json({ error: "decision is required" });
  }
  if (!ALLOWED_DECISIONS.has(decision)) {
    return res.status(400).json({ error: "Invalid decision value" });
  }
  if (decision !== "Rejected" && (!fault || fault.toLowerCase() === "none")) {
    return res.status(400).json({ error: "fault is required for approval" });
  }

  const result = disputeTx(targetId, { ...body, decision, fault });
  if (result.error) {
    const payload = { error: result.error };
    if (result.requiresConfirmation) payload.requiresConfirmation = true;
    return res.status(result.statusCode || 400).json(payload);
  }
  res.json({ ok: true, order: result.order });
});

// 6. Merchant handover confirmation
const handoverTx = db.transaction((targetId, body) => {
  const { merchantName, note, orderSnapshot } = body || {};
  let row = stmtOrderByIdLower.get(targetId);
  let order = row ? hydrateOrder(row) : null;

  if (!order && orderSnapshot && typeof orderSnapshot === "object") {
    const snapId = getOrderId(orderSnapshot) || targetId;
    if (!isValidOrderId(snapId)) return { invalidSnapshot: true };
    order = mergeOrderRecord({}, { ...orderSnapshot, id: snapId, orderId: snapId });
    saveOrderRecord(order, true);
  }

  if (!order) return null;

  const now = new Date().toISOString();
  const cleanNote = String(note || "Handover verified by merchant").trim();
  const history = dedupeHistory(Array.isArray(order.statusHistory) ? [...order.statusHistory] : []);
  const last = history[history.length - 1];

  const isDuplicateRecent =
    last &&
    typeof last === "object" &&
    String(last.status || "") === "Handover Confirmed" &&
    String(last.note || "") === cleanNote &&
    Math.abs(Date.parse(now) - Date.parse(last.at || 0)) <= 10000;

  if (!isDuplicateRecent) {
    stmtInsertHistory.run({
      order_id: order.id,
      status: "Handover Confirmed",
      note: merchantName ? `${cleanNote} (${String(merchantName).trim()})` : cleanNote,
      created_at: now
    });
  }

  const updated = {
    ...order,
    merchantHandoverConfirmed: true,
    merchantHandoverAt: now,
    updatedAt: now
  };

  saveOrderRecord(updated, false);
  return { order: hydrateOrder(stmtOrderByIdLower.get(order.id)) };
});

app.post("/api/orders/:orderId/handover", (req, res) => {
  const targetId = String(req.params.orderId || "").trim();
  if (!isValidOrderId(targetId)) {
    return res.status(400).json({ error: "Invalid orderId format" });
  }

  const result = handoverTx(targetId, req.body || {});
  if (result && result.invalidSnapshot) {
    return res.status(400).json({ error: "Invalid orderSnapshot id" });
  }
  if (!result) return res.status(404).json({ error: "Order not found" });
  res.json({ ok: true, order: result.order });
});

// Central error handler (JSON parse & unexpected errors)
app.use((err, req, res, next) => {
  if (err && err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Invalid JSON payload" });
  }
  console.error("Unhandled API error:", err);
  res.status(500).json({ error: "Internal server error" });
});

app.listen(PORT, () => {
  console.log(`DropPay API running on http://localhost:${PORT} (SQLite)`);
});