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
        return callback(null, true);
      }
      if (ALLOWED_ORIGINS.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Not allowed by CORS"));
    }
  })
);
app.use(express.json({ limit: "10mb" }));

// --- SQLite Schema ---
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
    must_change_password INTEGER NOT NULL DEFAULT 0,
    pending_edit_json TEXT,
    created_at TEXT NOT NULL,
    approved_at TEXT,
    rejected_reason TEXT DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS riders (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT NOT NULL UNIQUE,
    pin_hash TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    merchant_id TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'men',
    name TEXT NOT NULL,
    brand TEXT NOT NULL DEFAULT '',
    price REAL NOT NULL DEFAULT 0,
    in_stock INTEGER NOT NULL DEFAULT 1,
    raw_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS app_config (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS password_resets (
    id TEXT PRIMARY KEY,
    merchant_id TEXT,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    requested_at TEXT NOT NULL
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

// --- Helpers ---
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

function hashPayload(payload) {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(payload || {}))
    .digest("hex");
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function cleanPhone(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  return digits.startsWith("251") && digits.length === 12
    ? "0" + digits.slice(3)
    : digits;
}

// --- Prepared Statements ---
const stmtAdminByEmail = db.prepare(`SELECT * FROM admins WHERE LOWER(email) = LOWER(?)`);
const stmtAdminById = db.prepare(`SELECT * FROM admins WHERE id = ?`);
const stmtInsertAdmin = db.prepare(`
  INSERT INTO admins (email, password_hash, role, created_at)
  VALUES (@email, @password_hash, @role, @created_at)
`);
const stmtUpdateAdminPassword = db.prepare(`UPDATE admins SET password_hash = ? WHERE id = ?`);

const stmtMerchantByEmail = db.prepare(`SELECT * FROM merchants WHERE LOWER(email) = LOWER(?)`);
const stmtMerchantById = db.prepare(`SELECT * FROM merchants WHERE id = ?`);
const stmtAllMerchants = db.prepare(`
  SELECT id, store_name, email, phone, payout_method, bank_name, account_holder,
         account_number, status, must_change_password, pending_edit_json,
         created_at, approved_at, rejected_reason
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
const stmtUpdateMerchantProfile = db.prepare(`
  UPDATE merchants
  SET store_name = @store_name, email = @email, phone = @phone,
      payout_method = @payout_method, bank_name = @bank_name,
      account_holder = @account_holder, account_number = @account_number
  WHERE id = @id
`);
const stmtUpdateMerchantPassword = db.prepare(`
  UPDATE merchants SET password_hash = ?, must_change_password = 0 WHERE id = ?
`);

const stmtRiderByPhone = db.prepare(`SELECT * FROM riders WHERE phone = ?`);
const stmtRiderById = db.prepare(`SELECT * FROM riders WHERE id = ?`);
const stmtAllRiders = db.prepare(`SELECT id, name, phone, active, created_at FROM riders ORDER BY name ASC`);
const stmtInsertRider = db.prepare(`
  INSERT INTO riders (id, name, phone, pin_hash, active, created_at)
  VALUES (@id, @name, @phone, @pin_hash, @active, @created_at)
`);
const stmtUpdateRiderActive = db.prepare(`UPDATE riders SET active = ? WHERE id = ?`);

const stmtAllProducts = db.prepare(`SELECT * FROM products ORDER BY updated_at DESC`);
const stmtProductsByMerchant = db.prepare(`SELECT * FROM products WHERE merchant_id = ? ORDER BY updated_at DESC`);
const stmtProductById = db.prepare(`SELECT * FROM products WHERE id = ?`);
const stmtUpsertProduct = db.prepare(`
  INSERT INTO products (id, merchant_id, category, name, brand, price, in_stock, raw_json, updated_at)
  VALUES (@id, @merchant_id, @category, @name, @brand, @price, @in_stock, @raw_json, @updated_at)
  ON CONFLICT(id) DO UPDATE SET
    category = excluded.category,
    name = excluded.name,
    brand = excluded.brand,
    price = excluded.price,
    in_stock = excluded.in_stock,
    raw_json = excluded.raw_json,
    updated_at = excluded.updated_at
`);
const stmtDeleteProduct = db.prepare(`DELETE FROM products WHERE id = ? AND merchant_id = ?`);

const stmtGetConfig = db.prepare(`SELECT value_json FROM app_config WHERE key = ?`);
const stmtUpsertConfig = db.prepare(`
  INSERT INTO app_config (key, value_json, updated_at)
  VALUES (?, ?, ?)
  ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
`);

const stmtInsertReset = db.prepare(`
  INSERT INTO password_resets (id, merchant_id, email, phone, status, requested_at)
  VALUES (@id, @merchant_id, @email, @phone, 'pending', @requested_at)
`);

const stmtInsertSession = db.prepare(`
  INSERT INTO sessions (token_hash, role, subject_id, expires_at, created_at)
  VALUES (@token_hash, @role, @subject_id, @expires_at, @created_at)
`);
const stmtSessionByHash = db.prepare(`SELECT * FROM sessions WHERE token_hash = ?`);
const stmtDeleteSession = db.prepare(`DELETE FROM sessions WHERE token_hash = ?`);

const stmtGetIdem = db.prepare(`SELECT * FROM idempotency_keys WHERE scope = ? AND idem_key = ?`);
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
const stmtDeleteIdem = db.prepare(`DELETE FROM idempotency_keys WHERE scope = ? AND idem_key = ?`);

// --- Seed Defaults ---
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

function ensureDefaultRider() {
  if (IS_PROD) return;
  const phone = "0911223344";
  if (stmtRiderByPhone.get(phone)) return;
  stmtInsertRider.run({
    id: "rider_1",
    name: "Dawit Delivery",
    phone,
    pin_hash: hashPassword("1234"),
    active: 1,
    created_at: new Date().toISOString()
  });
}
ensureDefaultRider();

function getDefaultConfig() {
  const row = stmtGetConfig.get("marketplace_config");
  if (row) {
    try {
      return JSON.parse(row.value_json);
    } catch (_) {}
  }
  return {
    deliveryFee: 150,
    currency: "ETB",
    paymentAccount: {
      bankName: "CBE",
      accountName: "DropPay Marketplace",
      accountNumber: ""
    }
  };
}

// --- Session & RBAC ---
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

const ROLE_KEYS = {
  admin: process.env.ADMIN_API_KEY || (IS_PROD ? "" : "dev-admin-key"),
  merchant: process.env.MERCHANT_API_KEY || (IS_PROD ? "" : "dev-merchant-key"),
  rider: process.env.RIDER_API_KEY || (IS_PROD ? "" : "dev-rider-key")
};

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

function optionalIdempotency(scope, bodyField) {
  return (req, res, next) => {
    const headerKey = String(req.header("x-client-action-id") || "").trim();
    const bodyKey = String((req.body && req.body[bodyField]) || "").trim();
    const key = headerKey || bodyKey;
    if (!key) return next();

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
        } catch (_) {}
        res.setHeader("X-Idempotent-Replay", "true");
        return res.status(existing.status_code || 200).json(parsed);
      }
      return res.status(409).json({ error: "Duplicate request is already in progress." });
    }

    const inserted = stmtInsertIdemInFlight.run(scope, key, payloadHash, now, now);
    if (inserted.changes === 0) {
      return res.status(409).json({ error: "Duplicate request is already in progress." });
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

// --- Public Catalog & Config Routes ---
app.get("/api/health", (req, res) => {
  res.json({ ok: true, service: "droppay-api", storage: "sqlite" });
});

app.get("/api/config", (req, res) => {
  res.json({ ok: true, config: getDefaultConfig() });
});

app.put("/api/config", requireRole("admin"), (req, res) => {
  const current = getDefaultConfig();
  const next = {
    ...current,
    ...(req.body || {}),
    paymentAccount: {
      ...(current.paymentAccount || {}),
      ...((req.body && req.body.paymentAccount) || {})
    }
  };
  const now = new Date().toISOString();
  stmtUpsertConfig.run("marketplace_config", JSON.stringify(next), now);
  res.json({ ok: true, config: next });
});

app.get("/api/merchants", (req, res) => {
  const rows = stmtAllMerchants.all()
    .filter((m) => m.status === "approved")
    .map((m) => ({
      id: m.id,
      name: m.store_name,
      status: m.status
    }));
  res.json({ ok: true, merchants: rows });
});

function hydrateProduct(row) {
  let raw = {};
  try {
    raw = JSON.parse(row.raw_json || "{}");
  } catch (_) {}
  return {
    ...raw,
    id: row.id,
    merchantId: row.merchant_id,
    category: row.category,
    name: row.name,
    brand: row.brand,
    price: row.price,
    inStock: Boolean(row.in_stock),
    updatedAt: row.updated_at
  };
}

app.get("/api/products", (req, res) => {
  const rows = stmtAllProducts.all().map(hydrateProduct);
  res.json({ ok: true, products: rows });
});

app.get("/api/products/:id", (req, res) => {
  const row = stmtProductById.get(String(req.params.id || "").trim());
  if (!row) return res.status(404).json({ error: "Product not found" });
  res.json({ ok: true, product: hydrateProduct(row) });
});

// --- Admin Auth ---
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
  res.json({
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
  res.json({ ok: true });
});

app.post("/api/auth/admin/password", (req, res) => {
  const session = resolveSession(req);
  if (!session || session.role !== "admin") {
    return res.status(401).json({ error: "Admin session required" });
  }
  const currentPassword = String((req.body && req.body.currentPassword) || "");
  const newPassword = String((req.body && req.body.newPassword) || "");
  if (!currentPassword || newPassword.length < 8) {
    return res.status(400).json({ error: "Current password and new password (min 8 chars) required" });
  }
  const admin = stmtAdminById.get(Number(session.subject_id));
  if (!admin || !verifyPassword(currentPassword, admin.password_hash)) {
    return res.status(401).json({ error: "Current password is incorrect" });
  }
  stmtUpdateAdminPassword.run(hashPassword(newPassword), admin.id);
  res.json({ ok: true });
});

// --- Merchant Registration, Auth & Dashboard Routes ---
function formatMerchantPublic(m) {
  return {
    id: m.id,
    name: m.store_name,
    store_name: m.store_name,
    email: m.email,
    phone: m.phone,
    status: m.status,
    mustChangePassword: Boolean(m.must_change_password),
    payoutAccount: {
      method: m.payout_method || "Bank Transfer",
      bankName: m.bank_name || "",
      accountName: m.account_holder || "",
      accountNumber: m.account_number || ""
    }
  };
}

function handleMerchantRegister(req, res) {
  const b = req.body || {};
  const payout = b.payoutAccount || {};
  const storeName = String(b.storeName || b.store_name || b.name || "").trim();
  const email = String(b.email || "").trim().toLowerCase();
  const phone = cleanPhone(b.phone || "");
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
    payout_method: String(b.payoutMethod || b.payout_method || payout.method || "").trim(),
    bank_name: String(b.bankName || b.bank_name || payout.bankName || "").trim(),
    account_holder: String(b.accountHolder || b.account_holder || payout.accountName || "").trim(),
    account_number: String(b.accountNumber || b.account_number || payout.accountNumber || "").trim(),
    created_at: now
  });

  res.status(201).json({
    ok: true,
    merchant: { id, name: storeName, store_name: storeName, email, phone, status: "pending" }
  });
}

app.post("/api/merchants/register", handleMerchantRegister);
app.post("/api/auth/merchant/register", handleMerchantRegister);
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
  if (merchant.status !== "approved" && merchant.status !== "active") {
    return res.status(403).json({
      error:
        merchant.status === "pending"
          ? "Your account is pending admin approval."
          : "Your account is currently suspended or rejected."
    });
  }

  const session = createSession("merchant", merchant.id, 12);
  res.json({
    ok: true,
    role: "merchant",
    token: session.token,
    expiresAt: session.expiresAt,
    merchant: formatMerchantPublic(merchant)
  });
});

app.post("/api/auth/merchant/logout", (req, res) => {
  const token = extractBearerToken(req);
  if (token) stmtDeleteSession.run(hashToken(token));
  res.json({ ok: true });
});

app.get("/api/auth/merchant/me", requireRole("merchant"), (req, res) => {
  const m = stmtMerchantById.get(String(req.authSubjectId || ""));
  if (!m) return res.status(404).json({ error: "Merchant not found" });
  res.json({ ok: true, merchant: formatMerchantPublic(m) });
});

app.post("/api/auth/merchant/change-password", requireRole("merchant"), (req, res) => {
  const currentPassword = String((req.body && req.body.currentPassword) || "");
  const newPassword = String((req.body && req.body.newPassword) || "");
  if (!currentPassword || newPassword.length < 6) {
    return res.status(400).json({ error: "Current and new password (min 6 chars) required" });
  }
  const m = stmtMerchantById.get(String(req.authSubjectId || ""));
  if (!m || !verifyPassword(currentPassword, m.password_hash)) {
    return res.status(401).json({ error: "Current password is incorrect" });
  }
  stmtUpdateMerchantPassword.run(hashPassword(newPassword), m.id);
  res.json({ ok: true });
});

app.post("/api/auth/merchant/forgot-password", (req, res) => {
  const email = String((req.body && req.body.email) || "").trim().toLowerCase();
  const phone = cleanPhone((req.body && req.body.phone) || "");
  if (!email || !phone) {
    return res.status(400).json({ error: "Email and phone are required" });
  }
  const m = stmtMerchantByEmail.get(email);
  stmtInsertReset.run({
    id: `rst_${Date.now()}_${crypto.randomInt(100, 999)}`,
    merchant_id: m ? m.id : null,
    email,
    phone,
    requested_at: new Date().toISOString()
  });
  res.json({ ok: true });
});

app.put("/api/merchant/profile", requireRole("merchant"), (req, res) => {
  const id = String(req.authSubjectId || "");
  const current = stmtMerchantById.get(id);
  if (!current) return res.status(404).json({ error: "Merchant not found" });

  const b = req.body || {};
  const payout = b.payoutAccount || {};
  const nextStoreName = String(b.name || b.storeName || current.store_name).trim();
  const nextEmail = String(b.email || current.email).trim().toLowerCase();
  const nextPhone = cleanPhone(b.phone || current.phone);

  stmtUpdateMerchantProfile.run({
    id,
    store_name: nextStoreName,
    email: nextEmail,
    phone: nextPhone,
    payout_method: String(payout.method || current.payout_method || "Bank Transfer").trim(),
    bank_name: String(payout.bankName || current.bank_name || "").trim(),
    account_holder: String(payout.accountName || current.account_holder || "").trim(),
    account_number: String(payout.accountNumber || current.account_number || "").trim()
  });

  const updated = stmtMerchantById.get(id);
  res.json({ ok: true, merchant: formatMerchantPublic(updated) });
});

app.get("/api/merchant/products", requireRole("merchant"), (req, res) => {
  const rows = stmtProductsByMerchant.all(String(req.authSubjectId || "")).map(hydrateProduct);
  res.json({ ok: true, products: rows });
});

app.post("/api/merchant/products", requireRole("merchant"), (req, res) => {
  const merchantId = String(req.authSubjectId || "");
  const b = req.body || {};
  const id = `p_${Date.now()}_${crypto.randomInt(100, 999)}`;
  const now = new Date().toISOString();
  const productObj = { ...b, id, merchantId, updatedAt: now };

  stmtUpsertProduct.run({
    id,
    merchant_id: merchantId,
    category: String(b.category || "men"),
    name: String(b.name || "").trim(),
    brand: String(b.brand || "").trim(),
    price: Number(b.price || 0),
    in_stock: b.inStock === false ? 0 : 1,
    raw_json: JSON.stringify(productObj),
    updated_at: now
  });

  res.status(201).json({ ok: true, product: productObj });
});

app.put("/api/merchant/products/:id", requireRole("merchant"), (req, res) => {
  const merchantId = String(req.authSubjectId || "");
  const id = String(req.params.id || "").trim();
  const existing = stmtProductById.get(id);
  if (!existing || existing.merchant_id !== merchantId) {
    return res.status(404).json({ error: "Product not found" });
  }
  const b = req.body || {};
  const now = new Date().toISOString();
  const productObj = { ...hydrateProduct(existing), ...b, id, merchantId, updatedAt: now };

  stmtUpsertProduct.run({
    id,
    merchant_id: merchantId,
    category: String(productObj.category || "men"),
    name: String(productObj.name || "").trim(),
    brand: String(productObj.brand || "").trim(),
    price: Number(productObj.price || 0),
    in_stock: productObj.inStock === false ? 0 : 1,
    raw_json: JSON.stringify(productObj),
    updated_at: now
  });

  res.json({ ok: true, product: productObj });
});

app.delete("/api/merchant/products/:id", requireRole("merchant"), (req, res) => {
  const merchantId = String(req.authSubjectId || "");
  const id = String(req.params.id || "").trim();
  const result = stmtDeleteProduct.run(id, merchantId);
  if (result.changes === 0) return res.status(404).json({ error: "Product not found" });
  res.json({ ok: true });
});

app.get("/api/merchant/riders", requireRole("merchant"), (req, res) => {
  res.json({ ok: true, riders: stmtAllRiders.all() });
});

app.get("/api/admin/merchants", requireRole("admin"), (req, res) => {
  res.json({ ok: true, merchants: stmtAllMerchants.all() });
});

app.patch("/api/admin/merchants/:id/approve", requireRole("admin"), (req, res) => {
  const id = String(req.params.id || "").trim();
  if (!stmtMerchantById.get(id)) return res.status(404).json({ error: "Merchant not found" });
  stmtApproveMerchant.run(new Date().toISOString(), id);
  res.json({ ok: true, id, status: "approved" });
});

app.patch("/api/admin/merchants/:id/reject", requireRole("admin"), (req, res) => {
  const id = String(req.params.id || "").trim();
  if (!stmtMerchantById.get(id)) return res.status(404).json({ error: "Merchant not found" });
  const reason = String((req.body && req.body.reason) || "Rejected by admin").trim();
  stmtRejectMerchant.run(reason, id);
  res.json({ ok: true, id, status: "rejected", reason });
});

app.get("/api/admin/riders", requireRole("admin"), (req, res) => {
  res.json({ ok: true, riders: stmtAllRiders.all() });
});

app.post("/api/admin/riders", requireRole("admin"), (req, res) => {
  const name = String(req.body?.name || "").trim();
  const phone = cleanPhone(req.body?.phone || "");
  const pin = String(req.body?.pin || "").trim();
  const active = req.body?.active === false ? 0 : 1;

  if (!name || !/^(09|07)\d{8}$/.test(phone) || pin.length < 4) {
    return res.status(400).json({ error: "Invalid rider details." });
  }

  const id = `rider_${Date.now()}_${crypto.randomInt(100, 999)}`;
  const pinHash = hashPassword(pin);
  const now = new Date().toISOString();

  try {
    stmtInsertRider.run({
      id,
      name,
      phone,
      pin_hash: pinHash,
      active,
      created_at: now
    });
    return res.status(201).json({
      ok: true,
      id,
      rider: { id, name, phone, active: Boolean(active), created_at: now }
    });
  } catch (err) {
    if (err && String(err.code || "").includes("UNIQUE")) {
      return res.status(409).json({ error: "Rider phone number already exists." });
    }
    console.error("POST /api/admin/riders error:", err);
    return res.status(500).json({ error: err.message || "Failed to add rider." });
  }
});

app.patch("/api/admin/riders/:id", requireRole("admin"), (req, res) => {
  const id = String(req.params.id || "").trim();
  if (!stmtRiderById.get(id)) return res.status(404).json({ error: "Rider not found." });
  const active = req.body?.active ? 1 : 0;
  stmtUpdateRiderActive.run(active, id);
  res.json({ ok: true, id, active: Boolean(active) });
});

// --- Rider Auth & Orders ---
app.post("/api/auth/rider/login", (req, res) => {
  const phone = cleanPhone((req.body && req.body.phone) || "");
  const pin = String((req.body && req.body.pin) || "").trim();
  const rider = stmtRiderByPhone.get(phone);
  if (!rider || !rider.active || !verifyPassword(pin, rider.pin_hash)) {
    return res.status(401).json({ error: "Invalid rider phone or PIN" });
  }
  const session = createSession("rider", rider.id, 12);
  res.json({
    ok: true,
    role: "rider",
    token: session.token,
    expiresAt: session.expiresAt,
    rider: { id: rider.id, name: rider.name, phone: rider.phone, active: Boolean(rider.active) }
  });
});

// --- Orders Prepared Statements ---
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

  if (isNew) stmtInsertOrder.run(params);
  else stmtUpdateOrder.run(params);
}

function mergeOrderRecord(prev = {}, incoming = {}) {
  const id = getOrderId(incoming) || getOrderId(prev);
  return {
    ...prev,
    ...incoming,
    id,
    orderId: id,
    statusHistory: dedupeHistory(
      Array.isArray(incoming.statusHistory) && incoming.statusHistory.length
        ? incoming.statusHistory
        : (prev.statusHistory || [])
    ),
    disputes:
      Array.isArray(incoming.disputes) && incoming.disputes.length
        ? incoming.disputes
        : (prev.disputes || []),
    proofImage:
      incoming.proofImage ||
      incoming.deliveryProof ||
      incoming.receiptImage ||
      prev.proofImage ||
      prev.deliveryProof ||
      prev.receiptImage ||
      "",
    deliveryNote: incoming.deliveryNote || incoming.failReason || prev.deliveryNote || ""
  };
}

// Public customer tracking endpoint (redacted)
app.get("/api/orders/track", (req, res) => {
  const q = String(req.query.q || "").trim();
  if (!q) return res.status(400).json({ error: "q is required" });

  const upper = q.toUpperCase();
  const phoneDigits = cleanPhone(q);
  const all = stmtAllOrders.all().map(hydrateOrder);

  const matches = all.filter((o) => {
    if (upper.startsWith("BATCH-")) {
      return String(o.batchId || "").toUpperCase() === upper;
    }
    if (String(o.orderId || "").toUpperCase() === upper) return true;
    return phoneDigits.length >= 9 && cleanPhone(o.customerPhone || "") === phoneDigits;
  });

  res.json({ ok: true, orders: matches });
});

app.get("/api/orders", requireRole("admin", "merchant", "rider"), (req, res) => {
  const orderId = String(req.query.orderId || "").trim();
  if (!orderId) return res.json(stmtAllOrders.all().map(hydrateOrder));
  if (!isValidOrderId(orderId)) return res.status(400).json({ error: "Invalid orderId format" });
  const row = stmtOrderByIdLower.get(orderId);
  if (!row) return res.status(404).json({ error: "Order not found" });
  res.json(hydrateOrder(row));
});

app.get("/api/merchant/orders", requireRole("merchant"), (req, res) => {
  const merchantId = String(req.authSubjectId || "");
  const myProductIds = new Set(
    stmtProductsByMerchant.all(merchantId).map((p) => String(p.id))
  );
  const orders = stmtAllOrders.all().map(hydrateOrder).filter((o) => {
    if (o.merchantId && String(o.merchantId) === merchantId) return true;
    return o.productId && myProductIds.has(String(o.productId));
  });
  res.json({ ok: true, orders });
});

app.get("/api/rider/orders", requireRole("rider", "admin"), (req, res) => {
  const all = stmtAllOrders.all().map(hydrateOrder);
  if (req.authRole === "admin") return res.json({ ok: true, orders: all });
  const riderId = String(req.authSubjectId || "");
  const rider = stmtRiderById.get(riderId);
  const riderPhone = rider ? cleanPhone(rider.phone) : "";
  const assigned = all.filter((o) => {
    if (o.riderId && String(o.riderId) === riderId) return true;
    if (riderPhone && o.riderPhone && cleanPhone(o.riderPhone) === riderPhone) return true;
    return false;
  });
  res.json({ ok: true, orders: assigned });
});

app.get("/api/orders/:orderId", (req, res) => {
  const targetId = String(req.params.orderId || "").trim();
  if (!isValidOrderId(targetId)) return res.status(400).json({ error: "Invalid orderId format" });
  const row = stmtOrderByIdLower.get(targetId);
  if (!row) return res.status(404).json({ error: "Order not found" });
  res.json({ ok: true, order: hydrateOrder(row) });
});

const createOrderTx = db.transaction((body, idemKey) => {
  const rawId = getOrderId(body) || `DP-${crypto.randomInt(1000, 9999)}`;
  const id = isValidOrderId(rawId) ? rawId : `DP-${crypto.randomInt(1000, 9999)}`;
  const existing = stmtOrderByIdLower.get(id);
  if (existing) return hydrateOrder(existing);

  const now = new Date().toISOString();
  const orderObj = {
    ...body,
    id,
    orderId: id,
    clientOrderId: idemKey || body.clientOrderId || "",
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

app.post("/api/orders", optionalIdempotency("orders:create", "clientOrderId"), (req, res) => {
  const body = req.body || {};
  if (!body.productName && !body.customerPhone) {
    return res.status(400).json({ error: "Order details are required" });
  }
  const order = createOrderTx(body, req.idempotencyKey);
  res.status(201).json({ ok: true, order });
});

const cancelOrderTx = db.transaction((targetId, reason) => {
  const row = stmtOrderByIdLower.get(targetId);
  if (!row) return { error: "Order not found", statusCode: 404 };
  const order = hydrateOrder(row);
  if (order.status === "Delivered") {
    return { error: "Delivered orders cannot be cancelled", statusCode: 409 };
  }
  if (order.status === "Cancelled") return { order };

  const now = new Date().toISOString();
  const cleanReason = String(reason || "Cancelled by customer").trim();
  stmtInsertHistory.run({
    order_id: order.id,
    status: "Cancelled",
    note: cleanReason,
    created_at: now
  });
  saveOrderRecord(
    { ...order, status: "Cancelled", cancelledAt: now, cancelledBy: "customer", updatedAt: now },
    false
  );
  return { order: hydrateOrder(stmtOrderByIdLower.get(order.id)) };
});

app.patch("/api/orders/:orderId/cancel", optionalIdempotency("orders:cancel", "clientActionId"), (req, res) => {
  const targetId = String(req.params.orderId || "").trim();
  if (!isValidOrderId(targetId)) return res.status(400).json({ error: "Invalid orderId format" });
  const result = cancelOrderTx(targetId, req.body && req.body.reason);
  if (result.error) return res.status(result.statusCode || 400).json({ error: result.error });
  res.json({ ok: true, order: result.order });
});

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
    imported += 1;
  }
  return imported;
});

app.post("/api/orders/import", requireRole("merchant", "admin"), (req, res) => {
  const body = req.body || {};
  const incoming = Array.isArray(body.orders)
    ? body.orders
    : (body.order && typeof body.order === "object" ? [body.order] : []);
  if (!incoming.length) return res.status(400).json({ error: "orders array or order object is required" });
  const imported = importTx(incoming);
  if (!imported) return res.status(400).json({ error: "No valid orders found to import" });
  res.json({ ok: true, imported, count: stmtAllOrders.all().length });
});

const riderStatusTx = db.transaction((targetId, body) => {
  const { status, deliveryStatus, note, proofImage, riderName } = body || {};
  const row = stmtOrderByIdLower.get(targetId);
  const order = row ? hydrateOrder(row) : null;
  if (!order) return null;

  const now = new Date().toISOString();
  const cleanNote = String(note || "").trim();
  stmtInsertHistory.run({
    order_id: order.id,
    status: String(status),
    note: cleanNote || (riderName ? `Updated by ${String(riderName).trim()}` : ""),
    created_at: now
  });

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
  optionalIdempotency("rider:status", "clientActionId"),
  (req, res) => {
    const targetId = String(req.params.orderId || "").trim();
    if (!isValidOrderId(targetId)) return res.status(400).json({ error: "Invalid orderId format" });
    const body = req.body || {};
    const status = String(body.status || "").trim();
    if (!status) return res.status(400).json({ error: "status is required" });
    const result = riderStatusTx(targetId, { ...body, status });
    if (!result) return res.status(404).json({ error: "Order not found" });
    res.json({ ok: true, order: result.order });
  }
);

app.post("/api/merchant/orders/:orderId/prepare", requireRole("merchant", "admin"), (req, res) => {
  const targetId = String(req.params.orderId || "").trim();
  if (!isValidOrderId(targetId)) return res.status(400).json({ error: "Invalid orderId format" });
  const result = riderStatusTx(targetId, {
    status: "Preparing by Merchant",
    deliveryStatus: "preparing",
    note: "Marked preparing by merchant"
  });
  if (!result) return res.status(404).json({ error: "Order not found" });
  res.json({ ok: true, order: result.order });
});

function assignOrderRider(targetId, body = {}) {
  const row = stmtOrderByIdLower.get(targetId);
  const order = row ? hydrateOrder(row) : null;
  if (!order) return null;

  const riderId = String(body.riderId || body.rider_id || "").trim();
  const rider = riderId ? stmtRiderById.get(riderId) : null;
  const now = new Date().toISOString();
  const isUnassign = !riderId && !body.riderName && !body.riderPhone;

  const updated = {
    ...order,
    riderId: isUnassign ? "" : (rider ? rider.id : riderId),
    riderName: isUnassign ? "" : (rider ? rider.name : String(body.riderName || "").trim()),
    riderPhone: isUnassign ? "" : (rider ? rider.phone : cleanPhone(body.riderPhone || "")),
    batchId: body.batchId !== undefined ? body.batchId : order.batchId,
    updatedAt: now
  };

  saveOrderRecord(updated, false);
  stmtInsertHistory.run({
    order_id: order.id,
    status: isUnassign ? "Rider Unassigned" : "Rider Assigned",
    note: isUnassign ? "Removed rider assignment" : `Assigned to ${updated.riderName || updated.riderPhone || riderId}`,
    created_at: now
  });

  return hydrateOrder(stmtOrderByIdLower.get(order.id));
}

app.post("/api/admin/orders/assign-rider", requireRole("admin"), (req, res) => {
  const body = req.body || {};
  const targetId = String(body.orderId || body.order_id || "").trim();
  if (!isValidOrderId(targetId)) return res.status(400).json({ error: "Invalid orderId format" });
  const order = assignOrderRider(targetId, body);
  if (!order) return res.status(404).json({ error: "Order not found" });
  res.json({ ok: true, id: order.id, order });
});

app.post("/api/admin/orders/:orderId/assign", requireRole("admin"), (req, res) => {
  const targetId = String(req.params.orderId || "").trim();
  if (!isValidOrderId(targetId)) return res.status(400).json({ error: "Invalid orderId format" });
  const order = assignOrderRider(targetId, req.body || {});
  if (!order) return res.status(404).json({ error: "Order not found" });
  res.json({ ok: true, id: order.id, order });
});
app.post("/api/admin/orders/:orderId/payout", requireRole("admin"), (req, res) => {
  const targetId = String(req.params.orderId || "").trim();
  if (!isValidOrderId(targetId)) return res.status(400).json({ error: "Invalid orderId format" });

  const row = stmtOrderByIdLower.get(targetId);
  const order = row ? hydrateOrder(row) : null;
  if (!order) return res.status(404).json({ error: "Order not found" });

  const now = new Date().toISOString();
  const payoutStatus = String((req.body && req.body.payoutStatus) || "settled").trim();

  saveOrderRecord({
    ...order,
    payoutStatus,
    paidAt: now,
    updatedAt: now
  }, false);

  stmtInsertHistory.run({
    order_id: order.id,
    status: "Paid / Settled",
    note: `Marked paid (${payoutStatus}) by admin`,
    created_at: now
  });

  res.json({ ok: true, id: order.id, payoutStatus });
});
const disputeTx = db.transaction((targetId, body) => {
  const { decision, fault, allowWithoutProof } = body || {};
  const row = stmtOrderByIdLower.get(targetId);
  const order = row ? hydrateOrder(row) : null;
  if (!order) return { error: "Order not found", statusCode: 404 };

  const hasProofPhoto = Boolean(order.proofImage || order.deliveryProof || order.receiptImage);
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

  stmtInsertDispute.run({
    order_id: order.id,
    decision: String(decision),
    fault: cleanFault,
    fail_reason: order.deliveryNote || "",
    has_proof_photo: hasProofPhoto ? 1 : 0,
    created_at: now
  });

  saveOrderRecord(
    { ...order, disputeFault: cleanFault, disputeResolution: resolution, updatedAt: now },
    false
  );
  return { order: hydrateOrder(stmtOrderByIdLower.get(order.id)) };
});

app.post("/api/orders/:orderId/dispute", requireRole("admin"), (req, res) => {
  const targetId = String(req.params.orderId || "").trim();
  if (!isValidOrderId(targetId)) return res.status(400).json({ error: "Invalid orderId format" });
  const body = req.body || {};
  const decision = String(body.decision || "").trim();
  const fault = String(body.fault || "").trim();
  if (!ALLOWED_DECISIONS.has(decision)) return res.status(400).json({ error: "Invalid decision value" });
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

const handoverTx = db.transaction((targetId, body) => {
  const { merchantName, note } = body || {};
  const row = stmtOrderByIdLower.get(targetId);
  const order = row ? hydrateOrder(row) : null;
  if (!order) return null;

  const now = new Date().toISOString();
  const cleanNote = String(note || "Handover verified by merchant").trim();
  stmtInsertHistory.run({
    order_id: order.id,
    status: "Handover Confirmed",
    note: merchantName ? `${cleanNote} (${String(merchantName).trim()})` : cleanNote,
    created_at: now
  });

  saveOrderRecord(
    { ...order, merchantHandoverConfirmed: true, merchantHandoverAt: now, updatedAt: now },
    false
  );
  return { order: hydrateOrder(stmtOrderByIdLower.get(order.id)) };
});

app.post(
  "/api/orders/:orderId/handover",
  requireRole("merchant", "rider", "admin"),
  optionalIdempotency("merchant:handover", "clientActionId"),
  (req, res) => {
    const targetId = String(req.params.orderId || "").trim();
    if (!isValidOrderId(targetId)) return res.status(400).json({ error: "Invalid orderId format" });
    const result = handoverTx(targetId, req.body || {});
    if (!result) return res.status(404).json({ error: "Order not found" });
    res.json({ ok: true, order: result.order });
  }
);

// --- Guarded Admin Page Route ---
app.get("/pages/admin.html", (req, res) => {
  res.sendFile(path.join(__dirname, "pages", "admin.html"));
});

app.use(express.static(__dirname));

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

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