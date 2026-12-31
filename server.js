const crypto = require("crypto");
const path = require("path");
const express = require("express");
const cors = require("cors");
const db = require("./db");

const app = express();
const PORT = process.env.PORT || 4000;
const IS_PROD = process.env.NODE_ENV === "production";

const ALLOWED_DECISIONS = new Set([
  "Approved Swap",
  "Approved Refund/Fee",
  "Rejected"
]);

const ALLOWED_ORIGINS = String(process.env.CORS_ORIGIN || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      if (!ALLOWED_ORIGINS.length) {
        return IS_PROD
          ? callback(new Error("Not allowed by CORS"))
          : callback(null, true);
      }
      if (ALLOWED_ORIGINS.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Not allowed by CORS"));
    }
  })
);
app.use(express.json({ limit: "5mb" }));

// --- Admin Auth, Session, Merchants & Idempotency Store (SQLite) ---
db.exec(`
  CREATE TABLE IF NOT EXISTS admins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'admin',
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS merchants (
    id TEXT PRIMARY KEY,
    store_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    phone TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    payout_method TEXT DEFAULT '',
    bank_name TEXT DEFAULT '',
    account_holder TEXT DEFAULT '',
    account_number TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    approved_at TEXT,
    rejected_reason TEXT DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    role TEXT NOT NULL,
    subject_id TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS idempotency_keys (
    scope TEXT NOT NULL,
    idem_key TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    status TEXT NOT NULL,
    status_code INTEGER,
    response_json TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (scope, idem_key)
  );
`);

const stmtAdminByEmail = db.prepare(`SELECT * FROM admins WHERE LOWER(email) = LOWER(?)`);
const stmtAdminById = db.prepare(`SELECT * FROM admins WHERE id = ?`);
const stmtInsertAdmin = db.prepare(`
  INSERT INTO admins (email, password_hash, role, created_at)
  VALUES (@email, @password_hash, @role, @created_at)
`);
const stmtUpdateAdminPassword = db.prepare(`
  UPDATE admins SET password_hash = ? WHERE id = ?
`);

const stmtMerchantByEmail = db.prepare(`SELECT * FROM merchants WHERE LOWER(email) = LOWER(?)`);
const stmtMerchantById = db.prepare(`SELECT * FROM merchants WHERE id = ?`);
const stmtAllMerchants = db.prepare(`
  SELECT id, store_name, email, phone, payout_method, bank_name, account_holder,
         account_number, status, created_at, approved_at, rejected_reason
  FROM merchants
  ORDER BY created_at DESC
`);
const stmtInsertMerchant = db.prepare(`
  INSERT INTO merchants (
    id, store_name, email, phone, password_hash, payout_method,
    bank_name, account_holder, account_number, status, created_at
  ) VALUES (
    @id, @store_name, @email, @phone, @password_hash, @payout_method,
    @bank_name, @account_holder, @account_number, 'pending', @created_at
  )
`);
const stmtApproveMerchant = db.prepare(`
  UPDATE merchants SET status = 'approved', approved_at = ?, rejected_reason = '' WHERE id = ?
`);
const stmtRejectMerchant = db.prepare(`
  UPDATE merchants SET status = 'rejected', rejected_reason = ? WHERE id = ?
`);

const stmtInsertSession = db.prepare(`
  INSERT INTO sessions (token_hash, role, subject_id, expires_at, created_at)
  VALUES (@token_hash, @role, @subject_id, @expires_at, @created_at)
`);
const stmtSessionByHash = db.prepare(`SELECT * FROM sessions WHERE token_hash = ?`);
const stmtDeleteSession = db.prepare(`DELETE FROM sessions WHERE token_hash = ?`);

const stmtGetIdem = db.prepare(`
  SELECT * FROM idempotency_keys WHERE scope = ? AND idem_key = ?
`);
const stmtInsertIdemInFlight = db.prepare(`
  INSERT OR IGNORE INTO idempotency_keys (
    scope, idem_key, payload_hash, status, created_at, updated_at
  ) VALUES (?, ?, ?, 'in_flight', ?, ?)
`);
const stmtCompleteIdem = db.prepare(`
  UPDATE idempotency_keys
  SET status = 'completed', status_code = ?, response_json = ?, updated_at = ?
  WHERE scope = ? AND idem_key = ?
`);
const stmtDeleteIdem = db.prepare(`
  DELETE FROM idempotency_keys WHERE scope = ? AND idem_key = ?
`);

function hashPayload(payload) {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(payload || {}))
    .digest("hex");
}

function getIdempotencyKey(req, bodyField) {
  const headerKey = String(req.header("x-client-action-id") || "").trim();
  const bodyKey = String((req.body && req.body[bodyField]) || "").trim();
  return headerKey || bodyKey || "";
}

function requireIdempotency(scope, bodyField) {
  return (req, res, next) => {
    const key = getIdempotencyKey(req, bodyField);
    if (!key) {
      return res.status(400).json({
        error: `Missing idempotency key (${bodyField} or X-Client-Action-Id)`
      });
    }

    const payloadHash = hashPayload(req.body);
    const now = new Date().toISOString();
    const existing = stmtGetIdem.get(scope, key);

    if (existing) {
      if (existing.payload_hash !== payloadHash) {
        return res.status(409).json({
          error: "Idempotency key reused with a different payload."
        });
      }
      if (existing.status === "completed") {
        let parsed = {};
        try {
          parsed = JSON.parse(existing.response_json || "{}");
        } catch (_) {
          parsed = {};
        }
        res.setHeader("X-Idempotent-Replay", "true");
        return res.status(existing.status_code || 200).json(parsed);
      }
      return res.status(409).json({
        error: "Duplicate request is already in progress."
      });
    }

    const inserted = stmtInsertIdemInFlight.run(scope, key, payloadHash, now, now);
    if (inserted.changes === 0) {
      return res.status(409).json({
        error: "Duplicate request is already in progress."
      });
    }

    const originalJson = res.json.bind(res);
    res.json = (body) => {
      const code = res.statusCode || 200;
      if (code < 500) {
        stmtCompleteIdem.run(
          code,
          JSON.stringify(body ?? {}),
          new Date().toISOString(),
          scope,
          key
        );
      } else {
        stmtDeleteIdem.run(scope, key);
      }
      return originalJson(body);
    };

    res.on("close", () => {
      const current = stmtGetIdem.get(scope, key);
      if (current && current.status === "in_flight") {
        stmtDeleteIdem.run(scope, key);
      }
    });

    req.idempotencyKey = key;
    next();
  };
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  const [salt, expectedHex] = String(storedHash || "").split(":");
  if (!salt || !expectedHex) return false;
  const actualBuf = crypto.scryptSync(String(password), salt, 64);
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function hashToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

function ensureInitialAdmin() {
  const email = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const password = String(process.env.ADMIN_PASSWORD || "").trim();
  if (!email || !password) return;
  if (stmtAdminByEmail.get(email)) return;

  stmtInsertAdmin.run({
    email,
    password_hash: hashPassword(password),
    role: "admin",
    created_at: new Date().toISOString()
  });
}
ensureInitialAdmin();

function extractBearerToken(req) {
  const auth = String(req.header("authorization") || "").trim();
  if (!auth.toLowerCase().startsWith("bearer ")) return "";
  return auth.slice(7).trim();
}

function resolveSession(req) {
  const token = extractBearerToken(req);
  if (!token) return null;
  const row = stmtSessionByHash.get(hashToken(token));
  if (!row) return null;
  if (Date.parse(row.expires_at) <= Date.now()) {
    stmtDeleteSession.run(row.token_hash);
    return null;
  }
  return row;
}

function createSession(role, subjectId, ttlHours = 12) {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlHours * 3600 * 1000).toISOString();
  stmtInsertSession.run({
    token_hash: hashToken(rawToken),
    role,
    subject_id: String(subjectId),
    expires_at: expiresAt,
    created_at: now.toISOString()
  });
  return { token: rawToken, expiresAt };
}

// --- Auth & Role-Based Access Control ---
const ROLE_KEYS = {
  admin: process.env.ADMIN_API_KEY || (IS_PROD ? "" : "dev-admin-key"),
  merchant: process.env.MERCHANT_API_KEY || (IS_PROD ? "" : "dev-merchant-key"),
  rider: process.env.RIDER_API_KEY || (IS_PROD ? "" : "dev-rider-key")
};

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function extractApiKey(req) {
  const headerKey = String(req.header("x-api-key") || "").trim();
  if (headerKey) return headerKey;
  const auth = String(req.header("authorization") || "").trim();
  if (auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return "";
}

function resolveRoleFromKey(key) {
  for (const [role, secret] of Object.entries(ROLE_KEYS)) {
    if (safeEqual(key, secret)) return role;
  }
  return null;
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    const session = resolveSession(req);
    if (session) {
      if (!allowedRoles.includes(session.role)) {
        return res.status(403).json({
          error: `Role '${session.role}' is not allowed for this action`
        });
      }
      req.authRole = session.role;
      req.authSubjectId = session.subject_id;
      return next();
    }

    const apiKey = extractApiKey(req);
    if (!apiKey) {
      return res.status(401).json({ error: "Missing session token or API key" });
    }

    const role = resolveRoleFromKey(apiKey);
    if (!role) {
      return res.status(403).json({ error: "Invalid API key" });
    }

    if (!allowedRoles.includes(role)) {
      return res.status(403).json({
        error: `Role '${role}' is not allowed for this action`
      });
    }

    req.authRole = role;
    return next();
  };
}

// --- Admin Auth Endpoints ---
app.post("/api/auth/admin/login", (req, res) => {
  const email = String((req.body && req.body.email) || "").trim().toLowerCase();
  const password = String((req.body && req.body.password) || "");
  if (!email || !password) {
    return res.status(400).json({ error: "Email and password are required" });
  }

  const admin = stmtAdminByEmail.get(email);
  if (!admin || !verifyPassword(password, admin.password_hash)) {
    return res.status(401).json({ error: "Invalid admin credentials" });
  }

  const session = createSession("admin", admin.id, 12);
  return res.json({
    ok: true,
    role: "admin",
    email: admin.email,
    token: session.token,
    expiresAt: session.expiresAt
  });
});

app.post("/api/auth/admin/logout", (req, res) => {
  const token = extractBearerToken(req);
  if (token) stmtDeleteSession.run(hashToken(token));
  return res.json({ ok: true });
});

app.post("/api/auth/admin/password", (req, res) => {
  const session = resolveSession(req);
  if (!session || session.role !== "admin") {
    return res.status(401).json({ error: "Admin session required" });
  }

  const currentPassword = String((req.body && req.body.currentPassword) || "");
  const newPassword = String((req.body && req.body.newPassword) || "");
  if (!currentPassword || newPassword.length < 8) {
    return res.status(400).json({
      error: "Current password and new password (min 8 chars) required"
    });
  }

  const admin = stmtAdminById.get(Number(session.subject_id));
  if (!admin || !verifyPassword(currentPassword, admin.password_hash)) {
    return res.status(401).json({ error: "Current password is incorrect" });
  }

  stmtUpdateAdminPassword.run(hashPassword(newPassword), admin.id);
  return res.json({ ok: true });
});

// --- Merchant Registration, Auth & Admin Management ---
function handleMerchantRegister(req, res) {
  const b = req.body || {};
  const storeName = String(b.storeName || b.store_name || "").trim();
  const email = String(b.email || "").trim().toLowerCase();
  const phone = String(b.phone || "").trim();
  const password = String(b.password || "");

  if (!storeName || !email || !phone || password.length < 6) {
    return res.status(400).json({
      error: "Store name, email, phone, and password (min 6 chars) are required"
    });
  }
  if (stmtMerchantByEmail.get(email)) {
    return res.status(409).json({ error: "Merchant email already registered" });
  }

  const id = `merch_${Date.now()}_${crypto.randomInt(100, 999)}`;
  const now = new Date().toISOString();

  stmtInsertMerchant.run({
    id,
    store_name: storeName,
    email,
    phone,
    password_hash: hashPassword(password),
    payout_method: String(b.payoutMethod || b.payout_method || "").trim(),
    bank_name: String(b.bankName || b.bank_name || "").trim(),
    account_holder: String(b.accountHolder || b.account_holder || "").trim(),
    account_number: String(b.accountNumber || b.account_number || "").trim(),
    created_at: now
  });

  return res.status(201).json({
    ok: true,
    merchant: { id, store_name: storeName, email, phone, status: "pending" }
  });
}

app.post("/api/merchants/register", handleMerchantRegister);
app.post("/api/merchants", handleMerchantRegister);

app.post("/api/auth/merchant/login", (req, res) => {
  const b = req.body || {};
  const email = String(b.email || "").trim().toLowerCase();
  const password = String(b.password || "");
  if (!email || !password) {
    return res.status(400).json({ error: "Email and password are required" });
  }

  const merchant = stmtMerchantByEmail.get(email);
  if (!merchant || !verifyPassword(password, merchant.password_hash)) {
    return res.status(401).json({ error: "Invalid merchant credentials" });
  }

  const session = createSession("merchant", merchant.id, 12);
  return res.json({
    ok: true,
    role: "merchant",
    token: session.token,
    expiresAt: session.expiresAt,
    merchant: {
      id: merchant.id,
      store_name: merchant.store_name,
      email: merchant.email,
      phone: merchant.phone,
      status: merchant.status
    }
  });
});

app.get("/api/admin/merchants", requireRole("admin"), (req, res) => {
  const rows = stmtAllMerchants.all();
  return res.json({ ok: true, merchants: rows });
});

app.patch("/api/admin/merchants/:id/approve", requireRole("admin"), (req, res) => {
  const id = String(req.params.id || "").trim();
  const existing = stmtMerchantById.get(id);
  if (!existing) return res.status(404).json({ error: "Merchant not found" });

  stmtApproveMerchant.run(new Date().toISOString(), id);
  return res.json({ ok: true, id, status: "approved" });
});

app.patch("/api/admin/merchants/:id/reject", requireRole("admin"), (req, res) => {
  const id = String(req.params.id || "").trim();
  const existing = stmtMerchantById.get(id);
  if (!existing) return res.status(404).json({ error: "Merchant not found" });

  const reason = String((req.body && req.body.reason) || "Rejected by admin").trim();
  stmtRejectMerchant.run(reason, id);
  return res.json({ ok: true, id, status: "rejected", reason });
});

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
    status: orderObj.status || "Pending Confirmation",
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

// 2. Get all orders (Role-protected: Admin, Merchant, Rider)
app.get("/api/orders", requireRole("admin", "merchant", "rider"), (req, res) => {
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

// 2b. Get single order by ID (Role-protected: Admin, Merchant, Rider)
app.get("/api/orders/:orderId", requireRole("admin", "merchant", "rider"), (req, res) => {
  const targetId = String(req.params.orderId || "").trim();
  if (!isValidOrderId(targetId)) {
    return res.status(400).json({ error: "Invalid orderId format" });
  }

  const row = stmtOrderByIdLower.get(targetId);
  if (!row) return res.status(404).json({ error: "Order not found" });
  return res.json({ ok: true, order: hydrateOrder(row) });
});

// 2c. Idempotent Customer Order Creation
const createOrderTx = db.transaction((body, idemKey) => {
  const rawId = getOrderId(body) || `DP-${crypto.randomInt(1000, 9999)}`;
  const id = isValidOrderId(rawId) ? rawId : `DP-${crypto.randomInt(1000, 9999)}`;
  const existing = stmtOrderByIdLower.get(id);
  if (existing) {
    return hydrateOrder(existing);
  }

  const now = new Date().toISOString();
  const orderObj = {
    ...body,
    id,
    orderId: id,
    clientOrderId: idemKey,
    status: body.status || "Pending Confirmation",
    updatedAt: now
  };
  saveOrderRecord(orderObj, true);
  stmtInsertHistory.run({
    order_id: id,
    status: orderObj.status,
    note: "Order created",
    created_at: now
  });
  return hydrateOrder(stmtOrderByIdLower.get(id));
});

app.post("/api/orders", requireIdempotency("orders:create", "clientOrderId"), (req, res) => {
  const body = req.body || {};
  if (!body.productName && !body.customerPhone) {
    return res.status(400).json({ error: "Order details are required" });
  }
  const order = createOrderTx(body, req.idempotencyKey);
  return res.status(201).json({ ok: true, order });
});

// 2d. Idempotent Customer Cancel
const cancelOrderTx = db.transaction((targetId, reason) => {
  const row = stmtOrderByIdLower.get(targetId);
  if (!row) return { error: "Order not found", statusCode: 404 };
  const order = hydrateOrder(row);
  if (order.status === "Delivered") {
    return { error: "Delivered orders cannot be cancelled", statusCode: 409 };
  }
  if (order.status === "Cancelled") {
    return { order };
  }

  const now = new Date().toISOString();
  const cleanReason = String(reason || "Cancelled by customer").trim();
  stmtInsertHistory.run({
    order_id: order.id,
    status: "Cancelled",
    note: cleanReason,
    created_at: now
  });

  saveOrderRecord(
    {
      ...order,
      status: "Cancelled",
      cancelledAt: now,
      cancelledBy: "customer",
      updatedAt: now
    },
    false
  );
  return { order: hydrateOrder(stmtOrderByIdLower.get(order.id)) };
});

app.patch(
  "/api/orders/:orderId/cancel",
  requireIdempotency("orders:cancel", "clientActionId"),
  (req, res) => {
    const targetId = String(req.params.orderId || "").trim();
    if (!isValidOrderId(targetId)) {
      return res.status(400).json({ error: "Invalid orderId format" });
    }
    const result = cancelOrderTx(targetId, req.body && req.body.reason);
    if (result.error) {
      return res.status(result.statusCode || 400).json({ error: result.error });
    }
    return res.json({ ok: true, order: result.order });
  }
);

// 3. Create or import orders (Merchant or Admin)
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
          status: h.status || merged.status || "Pending Confirmation",
          note: h.note || "",
          created_at: h.at || h.createdAt || new Date().toISOString()
        });
      }
    }
    imported += 1;
  }
  return imported;
});

app.post("/api/orders/import", requireRole("merchant", "admin"), (req, res) => {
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

// 4. Rider status / failure update (Rider or Admin)
const riderStatusTx = db.transaction((targetId, body) => {
  const { status, deliveryStatus, note, proofImage, riderName } = body || {};
  const row = stmtOrderByIdLower.get(targetId);
  const order = row ? hydrateOrder(row) : null;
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

app.post(
  "/api/orders/:orderId/rider-status",
  requireRole("rider", "admin"),
  requireIdempotency("rider:status", "clientActionId"),
  (req, res) => {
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
    if (!result) return res.status(404).json({ error: "Order not found" });
    res.json({ ok: true, order: result.order });
  }
);

// 5. Admin dispute arbitration (Admin only)
const disputeTx = db.transaction((targetId, body) => {
  const { decision, fault, allowWithoutProof } = body || {};
  const row = stmtOrderByIdLower.get(targetId);
  const order = row ? hydrateOrder(row) : null;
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

app.post("/api/orders/:orderId/dispute", requireRole("admin"), (req, res) => {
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

// 6. Merchant handover confirmation (Merchant, Rider, or Admin)
const handoverTx = db.transaction((targetId, body) => {
  const { merchantName, note } = body || {};
  const row = stmtOrderByIdLower.get(targetId);
  const order = row ? hydrateOrder(row) : null;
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

app.post(
  "/api/orders/:orderId/handover",
  requireRole("merchant", "rider", "admin"),
  requireIdempotency("merchant:handover", "clientActionId"),
  (req, res) => {
    const targetId = String(req.params.orderId || "").trim();
    if (!isValidOrderId(targetId)) {
      return res.status(400).json({ error: "Invalid orderId format" });
    }

    const result = handoverTx(targetId, req.body || {});
    if (!result) return res.status(404).json({ error: "Order not found" });
    res.json({ ok: true, order: result.order });
  }
);

// --- Guarded Admin Page Route (must come BEFORE express.static) ---
app.get("/pages/admin.html", (req, res, next) => {
  const session = resolveSession(req);
  const apiKey = extractApiKey(req);
  const role = session ? session.role : resolveRoleFromKey(apiKey);
  if (role === "admin") {
    return res.sendFile(path.join(__dirname, "pages", "admin.html"));
  }
  // Browser navigation without bearer header falls back to client-side login check;
  // if you want strict server-side block for direct fetches, return 401 on XHR/API calls.
  if (req.xhr || String(req.header("accept") || "").includes("application/json")) {
    return res.status(401).json({ error: "Admin session required" });
  }
  return res.sendFile(path.join(__dirname, "pages", "admin.html"));
});

// --- Static Frontend Files (index.html, pages/, css/, js/) ---
app.use(express.static(__dirname));

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

// Central error handler (JSON parse, CORS & unexpected errors)
app.use((err, req, res, next) => {
  if (err && err.message === "Not allowed by CORS") {
    return res.status(403).json({ error: "CORS origin denied" });
  }
  if (err && err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Invalid JSON payload" });
  }
  console.error("Unhandled API error:", err);
  res.status(500).json({ error: "Internal server error" });
});

app.listen(PORT, () => {
  console.log(`DropPay API running on port ${PORT} (SQLite)`);
});