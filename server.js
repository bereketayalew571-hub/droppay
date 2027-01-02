const crypto = require("crypto");
const path = require("path");
const express = require("express");
const cors = require("cors");
const { pool, query, prepare, initDb } = require("./db");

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

async function runInTransaction(fn) {
  const client = await pool.connect();
  const txPrepare = (sql) => {
    const names = [];
    let idx = 0;
    let out = sql.replace(/@([a-zA-Z0-9_]+)/g, (_, name) => {
      names.push(name);
      return `$${++idx}`;
    });
    out = out.replace(/\?/g, () => {
      names.push(null);
      return `$${++idx}`;
    });
    const bind = (args) => {
      if (args.length === 1 && args[0] && typeof args[0] === "object" && !Array.isArray(args[0])) {
        const obj = args[0];
        return names.map((n) => (n ? obj[n] : undefined));
      }
      return args;
    };
    return {
      async get(...args) {
        const res = await client.query(out, bind(args));
        return res.rows[0];
      },
      async all(...args) {
        const res = await client.query(out, bind(args));
        return res.rows;
      },
      async run(...args) {
        const res = await client.query(out, bind(args));
        return { changes: res.rowCount, rowCount: res.rowCount };
      }
    };
  };

  try {
    await client.query("BEGIN");
    const result = await fn({ query: (sql, params = []) => client.query(sql, params), prepare: txPrepare });
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (_) {}
    throw err;
  } finally {
    client.release();
  }
}

// --- Prepared Statements (PostgreSQL async wrappers) ---
const stmtAdminByEmail = prepare(`SELECT * FROM admins WHERE LOWER(email) = LOWER(?)`);
const stmtAdminById = prepare(`SELECT * FROM admins WHERE id = ?`);
const stmtInsertAdmin = prepare(`
  INSERT INTO admins (email, password_hash, role, created_at)
  VALUES (@email, @password_hash, @role, @created_at)
`);
const stmtUpdateAdminPassword = prepare(`UPDATE admins SET password_hash = ? WHERE id = ?`);

const stmtMerchantByEmail = prepare(`SELECT * FROM merchants WHERE LOWER(email) = LOWER(?)`);
const stmtMerchantById = prepare(`SELECT * FROM merchants WHERE id = ?`);
const stmtAllMerchants = prepare(`
  SELECT id, store_name, email, phone, payout_method, bank_name, account_holder,
         account_number, status, must_change_password, pending_edit_json,
         created_at, approved_at, rejected_reason
  FROM merchants
  ORDER BY created_at DESC
`);
const stmtInsertMerchant = prepare(`
  INSERT INTO merchants (
    id, store_name, email, phone, password_hash, payout_method,
    bank_name, account_holder, account_number, status, created_at
  ) VALUES (
    @id, @store_name, @email, @phone, @password_hash, @payout_method,
    @bank_name, @account_holder, @account_number, 'pending', @created_at
  )
`);
const stmtApproveMerchant = prepare(`
  UPDATE merchants SET status = 'approved', approved_at = ?, rejected_reason = '' WHERE id = ?
`);
const stmtRejectMerchant = prepare(`
  UPDATE merchants SET status = 'rejected', rejected_reason = ? WHERE id = ?
`);
const stmtUpdateMerchantProfile = prepare(`
  UPDATE merchants
  SET store_name = @store_name, email = @email, phone = @phone,
      payout_method = @payout_method, bank_name = @bank_name,
      account_holder = @account_holder, account_number = @account_number
  WHERE id = @id
`);
const stmtUpdateMerchantPassword = prepare(`
  UPDATE merchants SET password_hash = ?, must_change_password = 0 WHERE id = ?
`);

const stmtRiderByPhone = prepare(`SELECT * FROM riders WHERE phone = ?`);
const stmtRiderById = prepare(`SELECT * FROM riders WHERE id = ?`);
const stmtAllRiders = prepare(`SELECT id, name, phone, active, created_at FROM riders ORDER BY name ASC`);
const stmtInsertRider = prepare(`
  INSERT INTO riders (id, name, phone, pin_hash, active, created_at)
  VALUES (@id, @name, @phone, @pin_hash, @active, @created_at)
`);
const stmtUpdateRiderActive = prepare(`UPDATE riders SET active = ? WHERE id = ?`);

const stmtAllProducts = prepare(`SELECT * FROM products ORDER BY updated_at DESC`);
const stmtProductsByMerchant = prepare(`SELECT * FROM products WHERE merchant_id = ? ORDER BY updated_at DESC`);
const stmtProductById = prepare(`SELECT * FROM products WHERE id = ?`);
const stmtUpsertProduct = prepare(`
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
const stmtDeleteProduct = prepare(`DELETE FROM products WHERE id = ? AND merchant_id = ?`);

const stmtGetConfig = prepare(`SELECT value_json FROM app_config WHERE key = ?`);
const stmtUpsertConfig = prepare(`
  INSERT INTO app_config (key, value_json, updated_at)
  VALUES (?, ?, ?)
  ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
`);

const stmtInsertReset = prepare(`
  INSERT INTO password_resets (id, merchant_id, email, phone, status, requested_at)
  VALUES (@id, @merchant_id, @email, @phone, 'pending', @requested_at)
`);

const stmtInsertSession = prepare(`
  INSERT INTO sessions (token_hash, role, subject_id, expires_at, created_at)
  VALUES (@token_hash, @role, @subject_id, @expires_at, @created_at)
`);
const stmtSessionByHash = prepare(`SELECT * FROM sessions WHERE token_hash = ?`);
const stmtDeleteSession = prepare(`DELETE FROM sessions WHERE token_hash = ?`);

const stmtGetIdem = prepare(`SELECT * FROM idempotency_keys WHERE scope = ? AND idem_key = ?`);
const stmtInsertIdemInFlight = prepare(`
  INSERT INTO idempotency_keys (
    scope, idem_key, payload_hash, status, created_at, updated_at
  ) VALUES (?, ?, ?, 'in_flight', ?, ?)
  ON CONFLICT (scope, idem_key) DO NOTHING
`);
const stmtCompleteIdem = prepare(`
  UPDATE idempotency_keys
  SET status = 'completed', status_code = ?, response_json = ?, updated_at = ?
  WHERE scope = ? AND idem_key = ?
`);
const stmtDeleteIdem = prepare(`DELETE FROM idempotency_keys WHERE scope = ? AND idem_key = ?`);

const stmtAllOrders = prepare(`SELECT * FROM orders ORDER BY updated_at DESC`);
const stmtOrderByIdLower = prepare(`SELECT * FROM orders WHERE LOWER(id) = LOWER(?)`);
const stmtHistoryByOrder = prepare(`
  SELECT id, status, note, created_at AS at
  FROM order_status_history
  WHERE order_id = ?
  ORDER BY id ASC
`);
const stmtDisputesByOrder = prepare(`
  SELECT id, decision, fault, fail_reason AS "failReason",
         has_proof_photo AS "hasProofPhoto", created_at AS at
  FROM disputes
  WHERE order_id = ?
  ORDER BY id ASC
`);

const stmtInsertOrder = prepare(`
  INSERT INTO orders (
    id, status, delivery_status, merchant_handover_confirmed, merchant_handover_at,
    delivery_note, proof_image, dispute_fault, dispute_resolution, raw_json, updated_at
  ) VALUES (
    @id, @status, @delivery_status, @merchant_handover_confirmed, @merchant_handover_at,
    @delivery_note, @proof_image, @dispute_fault, @dispute_resolution, @raw_json, @updated_at
  )
`);

const stmtUpdateOrder = prepare(`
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

const stmtInsertHistory = prepare(`
  INSERT INTO order_status_history (order_id, status, note, created_at)
  VALUES (@order_id, @status, @note, @created_at)
`);

const stmtInsertDispute = prepare(`
  INSERT INTO disputes (order_id, decision, fault, fail_reason, has_proof_photo, created_at)
  VALUES (@order_id, @decision, @fault, @fail_reason, @has_proof_photo, @created_at)
`);

// --- Seed Defaults ---
async function ensureInitialAdmin() {
  const email = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const password = String(process.env.ADMIN_PASSWORD || "").trim();
  if (!email || !password) return;
  if (await stmtAdminByEmail.get(email)) return;

  await stmtInsertAdmin.run({
    email,
    password_hash: hashPassword(password),
    role: "admin",
    created_at: new Date().toISOString()
  });
}

async function ensureDefaultRider() {
  if (IS_PROD) return;
  const phone = "0911223344";
  if (await stmtRiderByPhone.get(phone)) return;
  await stmtInsertRider.run({
    id: "rider_1",
    name: "Dawit Delivery",
    phone,
    pin_hash: hashPassword("1234"),
    active: 1,
    created_at: new Date().toISOString()
  });
}

async function getDefaultConfig() {
  const row = await stmtGetConfig.get("marketplace_config");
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

async function resolveSession(req) {
  const token = extractBearerToken(req);
  if (!token) return null;
  const row = await stmtSessionByHash.get(hashToken(token));
  if (!row) return null;
  if (Date.parse(row.expires_at) <= Date.now()) {
    await stmtDeleteSession.run(row.token_hash);
    return null;
  }
  return row;
}

async function createSession(role, subjectId, ttlHours = 12) {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlHours * 3600 * 1000).toISOString();
  await stmtInsertSession.run({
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
  return async (req, res, next) => {
    try {
      const session = await resolveSession(req);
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
    } catch (err) {
      return next(err);
    }
  };
}

function optionalIdempotency(scope, bodyField) {
  return async (req, res, next) => {
    try {
      const headerKey = String(req.header("x-client-action-id") || "").trim();
      const bodyKey = String((req.body && req.body[bodyField]) || "").trim();
      const key = headerKey || bodyKey;
      if (!key) return next();

      const payloadHash = hashPayload(req.body);
      const now = new Date().toISOString();
      const existing = await stmtGetIdem.get(scope, key);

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

      const inserted = await stmtInsertIdemInFlight.run(scope, key, payloadHash, now, now);
      if (inserted.changes === 0) {
        return res.status(409).json({ error: "Duplicate request is already in progress." });
      }

      const originalJson = res.json.bind(res);
      res.json = (body) => {
        const code = res.statusCode || 200;
        const doneAt = new Date().toISOString();
        if (code < 500) {
          stmtCompleteIdem.run(code, JSON.stringify(body ?? {}), doneAt, scope, key)
            .catch((err) => console.error("Idempotency complete error:", err));
        } else {
          stmtDeleteIdem.run(scope, key)
            .catch((err) => console.error("Idempotency delete error:", err));
        }
        return originalJson(body);
      };

      res.on("close", async () => {
        try {
          const current = await stmtGetIdem.get(scope, key);
          if (current && current.status === "in_flight") {
            await stmtDeleteIdem.run(scope, key);
          }
        } catch (_) {}
      });

      req.idempotencyKey = key;
      next();
    } catch (err) {
      next(err);
    }
  };
}

// --- Public Catalog & Config Routes ---
app.get("/api/health", (req, res) => {
  res.json({ ok: true, service: "droppay-api", storage: "postgres" });
});

app.get("/api/config", async (req, res, next) => {
  try {
    res.json({ ok: true, config: await getDefaultConfig() });
  } catch (err) {
    next(err);
  }
});

app.put("/api/config", requireRole("admin"), async (req, res, next) => {
  try {
    const current = await getDefaultConfig();
    const nextCfg = {
      ...current,
      ...(req.body || {}),
      paymentAccount: {
        ...(current.paymentAccount || {}),
        ...((req.body && req.body.paymentAccount) || {})
      }
    };
    const now = new Date().toISOString();
    await stmtUpsertConfig.run("marketplace_config", JSON.stringify(nextCfg), now);
    res.json({ ok: true, config: nextCfg });
  } catch (err) {
    next(err);
  }
});

app.get("/api/merchants", async (req, res, next) => {
  try {
    const all = await stmtAllMerchants.all();
    const rows = all
      .filter((m) => m.status === "approved")
      .map((m) => ({
        id: m.id,
        name: m.store_name,
        status: m.status
      }));
    res.json({ ok: true, merchants: rows });
  } catch (err) {
    next(err);
  }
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

app.get("/api/products", async (req, res, next) => {
  try {
    const rows = (await stmtAllProducts.all()).map(hydrateProduct);
    res.json({ ok: true, products: rows });
  } catch (err) {
    next(err);
  }
});

app.get("/api/products/:id", async (req, res, next) => {
  try {
    const row = await stmtProductById.get(String(req.params.id || "").trim());
    if (!row) return res.status(404).json({ error: "Product not found" });
    res.json({ ok: true, product: hydrateProduct(row) });
  } catch (err) {
    next(err);
  }
});

// --- Admin Auth ---
app.post("/api/auth/admin/login", async (req, res, next) => {
  try {
    const email = String((req.body && req.body.email) || "").trim().toLowerCase();
    const password = String((req.body && req.body.password) || "");
    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }
    const admin = await stmtAdminByEmail.get(email);
    if (!admin || !verifyPassword(password, admin.password_hash)) {
      return res.status(401).json({ error: "Invalid admin credentials" });
    }
    const session = await createSession("admin", admin.id, 12);
    res.json({
      ok: true,
      role: "admin",
      email: admin.email,
      token: session.token,
      expiresAt: session.expiresAt
    });
  } catch (err) {
    next(err);
  }
});

app.post("/api/auth/admin/logout", async (req, res, next) => {
  try {
    const token = extractBearerToken(req);
    if (token) await stmtDeleteSession.run(hashToken(token));
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.post("/api/auth/admin/password", async (req, res, next) => {
  try {
    const session = await resolveSession(req);
    if (!session || session.role !== "admin") {
      return res.status(401).json({ error: "Admin session required" });
    }
    const currentPassword = String((req.body && req.body.currentPassword) || "");
    const newPassword = String((req.body && req.body.newPassword) || "");
    if (!currentPassword || newPassword.length < 8) {
      return res.status(400).json({ error: "Current password and new password (min 8 chars) required" });
    }
    const admin = await stmtAdminById.get(Number(session.subject_id));
    if (!admin || !verifyPassword(currentPassword, admin.password_hash)) {
      return res.status(401).json({ error: "Current password is incorrect" });
    }
    await stmtUpdateAdminPassword.run(hashPassword(newPassword), admin.id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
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

async function handleMerchantRegister(req, res, next) {
  try {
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
    if (await stmtMerchantByEmail.get(email)) {
      return res.status(409).json({ error: "Merchant email already registered" });
    }

    const id = `merch_${Date.now()}_${crypto.randomInt(100, 999)}`;
    const now = new Date().toISOString();

    await stmtInsertMerchant.run({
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
  } catch (err) {
    next(err);
  }
}

app.post("/api/merchants/register", handleMerchantRegister);
app.post("/api/auth/merchant/register", handleMerchantRegister);
app.post("/api/merchants", handleMerchantRegister);

app.post("/api/auth/merchant/login", async (req, res, next) => {
  try {
    const b = req.body || {};
    const email = String(b.email || "").trim().toLowerCase();
    const password = String(b.password || "");
    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }

    const merchant = await stmtMerchantByEmail.get(email);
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

    const session = await createSession("merchant", merchant.id, 12);
    res.json({
      ok: true,
      role: "merchant",
      token: session.token,
      expiresAt: session.expiresAt,
      merchant: formatMerchantPublic(merchant)
    });
  } catch (err) {
    next(err);
  }
});

app.post("/api/auth/merchant/logout", async (req, res, next) => {
  try {
    const token = extractBearerToken(req);
    if (token) await stmtDeleteSession.run(hashToken(token));
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.get("/api/auth/merchant/me", requireRole("merchant"), async (req, res, next) => {
  try {
    const m = await stmtMerchantById.get(String(req.authSubjectId || ""));
    if (!m) return res.status(404).json({ error: "Merchant not found" });
    res.json({ ok: true, merchant: formatMerchantPublic(m) });
  } catch (err) {
    next(err);
  }
});

app.post("/api/auth/merchant/change-password", requireRole("merchant"), async (req, res, next) => {
  try {
    const currentPassword = String((req.body && req.body.currentPassword) || "");
    const newPassword = String((req.body && req.body.newPassword) || "");
    if (!currentPassword || newPassword.length < 6) {
      return res.status(400).json({ error: "Current and new password (min 6 chars) required" });
    }
    const m = await stmtMerchantById.get(String(req.authSubjectId || ""));
    if (!m || !verifyPassword(currentPassword, m.password_hash)) {
      return res.status(401).json({ error: "Current password is incorrect" });
    }
    await stmtUpdateMerchantPassword.run(hashPassword(newPassword), m.id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.post("/api/auth/merchant/forgot-password", async (req, res, next) => {
  try {
    const email = String((req.body && req.body.email) || "").trim().toLowerCase();
    const phone = cleanPhone((req.body && req.body.phone) || "");
    if (!email || !phone) {
      return res.status(400).json({ error: "Email and phone are required" });
    }
    const m = await stmtMerchantByEmail.get(email);
    await stmtInsertReset.run({
      id: `rst_${Date.now()}_${crypto.randomInt(100, 999)}`,
      merchant_id: m ? m.id : null,
      email,
      phone,
      requested_at: new Date().toISOString()
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.put("/api/merchant/profile", requireRole("merchant"), async (req, res, next) => {
  try {
    const id = String(req.authSubjectId || "");
    const current = await stmtMerchantById.get(id);
    if (!current) return res.status(404).json({ error: "Merchant not found" });

    const b = req.body || {};
    const payout = b.payoutAccount || {};
    const nextStoreName = String(b.name || b.storeName || current.store_name).trim();
    const nextEmail = String(b.email || current.email).trim().toLowerCase();
    const nextPhone = cleanPhone(b.phone || current.phone);

    await stmtUpdateMerchantProfile.run({
      id,
      store_name: nextStoreName,
      email: nextEmail,
      phone: nextPhone,
      payout_method: String(payout.method || current.payout_method || "Bank Transfer").trim(),
      bank_name: String(payout.bankName || current.bank_name || "").trim(),
      account_holder: String(payout.accountName || current.account_holder || "").trim(),
      account_number: String(payout.accountNumber || current.account_number || "").trim()
    });

    const updated = await stmtMerchantById.get(id);
    res.json({ ok: true, merchant: formatMerchantPublic(updated) });
  } catch (err) {
    next(err);
  }
});

app.get("/api/merchant/products", requireRole("merchant"), async (req, res, next) => {
  try {
    const rows = (await stmtProductsByMerchant.all(String(req.authSubjectId || ""))).map(hydrateProduct);
    res.json({ ok: true, products: rows });
  } catch (err) {
    next(err);
  }
});

app.post("/api/merchant/products", requireRole("merchant"), async (req, res, next) => {
  try {
    const merchantId = String(req.authSubjectId || "");
    const b = req.body || {};
    const id = `p_${Date.now()}_${crypto.randomInt(100, 999)}`;
    const now = new Date().toISOString();
    const productObj = { ...b, id, merchantId, updatedAt: now };

    await stmtUpsertProduct.run({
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
  } catch (err) {
    next(err);
  }
});

app.put("/api/merchant/products/:id", requireRole("merchant"), async (req, res, next) => {
  try {
    const merchantId = String(req.authSubjectId || "");
    const id = String(req.params.id || "").trim();
    const existing = await stmtProductById.get(id);
    if (!existing || existing.merchant_id !== merchantId) {
      return res.status(404).json({ error: "Product not found" });
    }
    const b = req.body || {};
    const now = new Date().toISOString();
    const productObj = { ...hydrateProduct(existing), ...b, id, merchantId, updatedAt: now };

    await stmtUpsertProduct.run({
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
  } catch (err) {
    next(err);
  }
});

app.delete("/api/merchant/products/:id", requireRole("merchant"), async (req, res, next) => {
  try {
    const merchantId = String(req.authSubjectId || "");
    const id = String(req.params.id || "").trim();
    const result = await stmtDeleteProduct.run(id, merchantId);
    if (result.changes === 0) return res.status(404).json({ error: "Product not found" });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.get("/api/merchant/riders", requireRole("merchant"), async (req, res, next) => {
  try {
    res.json({ ok: true, riders: await stmtAllRiders.all() });
  } catch (err) {
    next(err);
  }
});

app.get("/api/admin/merchants", requireRole("admin"), async (req, res, next) => {
  try {
    res.json({ ok: true, merchants: await stmtAllMerchants.all() });
  } catch (err) {
    next(err);
  }
});

app.patch("/api/admin/merchants/:id/approve", requireRole("admin"), async (req, res, next) => {
  try {
    const id = String(req.params.id || "").trim();
    if (!(await stmtMerchantById.get(id))) return res.status(404).json({ error: "Merchant not found" });
    await stmtApproveMerchant.run(new Date().toISOString(), id);
    res.json({ ok: true, id, status: "approved" });
  } catch (err) {
    next(err);
  }
});

app.patch("/api/admin/merchants/:id/reject", requireRole("admin"), async (req, res, next) => {
  try {
    const id = String(req.params.id || "").trim();
    if (!(await stmtMerchantById.get(id))) return res.status(404).json({ error: "Merchant not found" });
    const reason = String((req.body && req.body.reason) || "Rejected by admin").trim();
    await stmtRejectMerchant.run(reason, id);
    res.json({ ok: true, id, status: "rejected", reason });
  } catch (err) {
    next(err);
  }
});

app.get("/api/admin/riders", requireRole("admin"), async (req, res, next) => {
  try {
    res.json({ ok: true, riders: await stmtAllRiders.all() });
  } catch (err) {
    next(err);
  }
});

app.post("/api/admin/riders", requireRole("admin"), async (req, res) => {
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
    await stmtInsertRider.run({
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
    if (err && (err.code === "23505" || String(err.code || "").includes("UNIQUE"))) {
      return res.status(409).json({ error: "Rider phone number already exists." });
    }
    console.error("POST /api/admin/riders error:", err);
    return res.status(500).json({ error: err.message || "Failed to add rider." });
  }
});

app.patch("/api/admin/riders/:id", requireRole("admin"), async (req, res, next) => {
  try {
    const id = String(req.params.id || "").trim();
    if (!(await stmtRiderById.get(id))) return res.status(404).json({ error: "Rider not found." });
    const active = req.body?.active ? 1 : 0;
    await stmtUpdateRiderActive.run(active, id);
    res.json({ ok: true, id, active: Boolean(active) });
  } catch (err) {
    next(err);
  }
});

// --- Rider Auth & Orders ---
app.post("/api/auth/rider/login", async (req, res, next) => {
  try {
    const phone = cleanPhone((req.body && req.body.phone) || "");
    const pin = String((req.body && req.body.pin) || "").trim();
    const rider = await stmtRiderByPhone.get(phone);
    if (!rider || !rider.active || !verifyPassword(pin, rider.pin_hash)) {
      return res.status(401).json({ error: "Invalid rider phone or PIN" });
    }
    const session = await createSession("rider", rider.id, 12);
    res.json({
      ok: true,
      role: "rider",
      token: session.token,
      expiresAt: session.expiresAt,
      rider: { id: rider.id, name: rider.name, phone: rider.phone, active: Boolean(rider.active) }
    });
  } catch (err) {
    next(err);
  }
});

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

async function hydrateOrderWith(row, txPrepare = prepare) {
  if (!row) return null;
  const base = safeParseRaw(row.raw_json);
  const historyRows = await txPrepare(`
    SELECT id, status, note, created_at AS at
    FROM order_status_history
    WHERE order_id = ?
    ORDER BY id ASC
  `).all(row.id);

  const disputeRows = await txPrepare(`
    SELECT id, decision, fault, fail_reason AS "failReason",
           has_proof_photo AS "hasProofPhoto", created_at AS at
    FROM disputes
    WHERE order_id = ?
    ORDER BY id ASC
  `).all(row.id);

  const history = historyRows.map((h) => ({
    status: h.status,
    note: h.note,
    at: h.at
  }));
  const disputes = disputeRows.map((d) => ({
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

async function hydrateOrder(row) {
  return hydrateOrderWith(row, prepare);
}

async function saveOrderRecordWith(orderObj, isNew, txPrepare = prepare) {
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

  if (isNew) await txPrepare(stmtInsertOrder.sql || `
    INSERT INTO orders (
      id, status, delivery_status, merchant_handover_confirmed, merchant_handover_at,
      delivery_note, proof_image, dispute_fault, dispute_resolution, raw_json, updated_at
    ) VALUES (
      @id, @status, @delivery_status, @merchant_handover_confirmed, @merchant_handover_at,
      @delivery_note, @proof_image, @dispute_fault, @dispute_resolution, @raw_json, @updated_at
    )
  `).run(params);
  else await txPrepare(`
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
  `).run(params);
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
app.get("/api/orders/track", async (req, res, next) => {
  try {
    const q = String(req.query.q || "").trim();
    if (!q) return res.status(400).json({ error: "q is required" });

    const upper = q.toUpperCase();
    const phoneDigits = cleanPhone(q);
    const allRows = await stmtAllOrders.all();
    const all = await Promise.all(allRows.map(hydrateOrder));

   const matches = all.filter((o) => {
  if (!o) return false;
  if (upper.startsWith("BATCH-")) {
    return String(o.batchId || o.batch_id || "").toUpperCase() === upper;
  }
  const code = String(o.orderId || o.order_id || o.id || "").trim().toUpperCase();
  if (code === upper) return true;
  const rawPhone = o.customerPhone || o.customer_phone || o.phone || "";
  return phoneDigits.length >= 9 && cleanPhone(rawPhone) === phoneDigits;
});
    res.json({ ok: true, orders: matches });
  } catch (err) {
    next(err);
  }
});

app.get("/api/orders", requireRole("admin", "merchant", "rider"), async (req, res, next) => {
  try {
    const orderId = String(req.query.orderId || "").trim();
    if (!orderId) {
      const rows = await stmtAllOrders.all();
      return res.json(await Promise.all(rows.map(hydrateOrder)));
    }
    if (!isValidOrderId(orderId)) return res.status(400).json({ error: "Invalid orderId format" });
    const row = await stmtOrderByIdLower.get(orderId);
    if (!row) return res.status(404).json({ error: "Order not found" });
    res.json(await hydrateOrder(row));
  } catch (err) {
    next(err);
  }
});

app.get("/api/merchant/orders", requireRole("merchant"), async (req, res, next) => {
  try {
    const merchantId = String(req.authSubjectId || "");
    const myProducts = await stmtProductsByMerchant.all(merchantId);
    const myProductIds = new Set(myProducts.map((p) => String(p.id)));
    const allRows = await stmtAllOrders.all();
    const hydrated = await Promise.all(allRows.map(hydrateOrder));
    const orders = hydrated.filter((o) => {
      if (o.merchantId && String(o.merchantId) === merchantId) return true;
      return o.productId && myProductIds.has(String(o.productId));
    });
    res.json({ ok: true, orders });
  } catch (err) {
    next(err);
  }
});

app.get("/api/rider/orders", requireRole("rider", "admin"), async (req, res, next) => {
  try {
    const allRows = await stmtAllOrders.all();
    const all = await Promise.all(allRows.map(hydrateOrder));
    if (req.authRole === "admin") return res.json({ ok: true, orders: all });
    const riderId = String(req.authSubjectId || "");
    const rider = await stmtRiderById.get(riderId);
    const riderPhone = rider ? cleanPhone(rider.phone) : "";
    const assigned = all.filter((o) => {
      if (o.riderId && String(o.riderId) === riderId) return true;
      if (riderPhone && o.riderPhone && cleanPhone(o.riderPhone) === riderPhone) return true;
      return false;
    });
    res.json({ ok: true, orders: assigned });
  } catch (err) {
    next(err);
  }
});

app.get("/api/orders/:orderId", async (req, res, next) => {
  try {
    const targetId = String(req.params.orderId || "").trim();
    if (!isValidOrderId(targetId)) return res.status(400).json({ error: "Invalid orderId format" });
    const row = await stmtOrderByIdLower.get(targetId);
    if (!row) return res.status(404).json({ error: "Order not found" });
    res.json({ ok: true, order: await hydrateOrder(row) });
  } catch (err) {
    next(err);
  }
});
app.patch("/api/merchant/orders/:orderId/status", requireRole("merchant"), async (req, res, next) => {
  try {
    const orderId = String(req.params.orderId || "").trim();
    const nextStatus = String((req.body && req.body.status) || "").trim().toLowerCase();

    const allowedStatuses = new Set([
      "pending",
      "confirmed",
      "preparing",
      "picked_up",
      "on_the_way",
      "delivered",
      "cancelled"
    ]);

    if (!isValidOrderId(orderId)) {
      return res.status(400).json({ ok: false, error: "Invalid orderId format" });
    }
    if (!allowedStatuses.has(nextStatus)) {
      return res.status(400).json({ ok: false, error: "Invalid order status" });
    }

    const row = await stmtOrderByIdLower.get(orderId);
    if (!row) {
      return res.status(404).json({ ok: false, error: "Order not found" });
    }

    const currentOrder = await hydrateOrder(row);
    const merchantId = String(req.authSubjectId || "");
    const myProducts = await stmtProductsByMerchant.all(merchantId);
    const myProductIds = new Set(myProducts.map((p) => String(p.id)));

    const ownsOrder =
      (currentOrder.merchantId && String(currentOrder.merchantId) === merchantId) ||
      (currentOrder.productId && myProductIds.has(String(currentOrder.productId)));

    if (!ownsOrder) {
      return res.status(403).json({ ok: false, error: "Forbidden" });
    }

    const now = new Date().toISOString();
    let rawObj = {};
    try {
      rawObj = row.raw_json ? JSON.parse(row.raw_json) : {};
    } catch (_) {
      rawObj = {};
    }
    rawObj.status = nextStatus;
    rawObj.updatedAt = now;

    await stmtUpdateOrder.run({
      id: row.id,
      status: nextStatus,
      delivery_status: currentOrder.deliveryStatus || row.delivery_status || "",
      merchant_handover_confirmed: row.merchant_handover_confirmed ?? 0,
      merchant_handover_at: row.merchant_handover_at || null,
      delivery_note: currentOrder.deliveryNote || row.delivery_note || "",
      proof_image: currentOrder.proofImage || row.proof_image || null,
      dispute_fault: currentOrder.disputeFault || row.dispute_fault || null,
      dispute_resolution: currentOrder.disputeResolution || row.dispute_resolution || null,
      raw_json: JSON.stringify(rawObj),
      updated_at: now
    });

    const updatedRow = await stmtOrderByIdLower.get(orderId);
    const updatedOrder = await hydrateOrder(updatedRow || row);

    res.json({ ok: true, id: row.id, status: nextStatus, order: updatedOrder });
  } catch (err) {
    next(err);
  }
});
async function createOrderTx(body, idemKey) {
  return runInTransaction(async ({ prepare: txPrepare }) => {
    const rawId = getOrderId(body) || `DP-${crypto.randomInt(1000, 9999)}`;
    const id = isValidOrderId(rawId) ? rawId : `DP-${crypto.randomInt(1000, 9999)}`;
    const existing = await txPrepare(`SELECT * FROM orders WHERE LOWER(id) = LOWER(?)`).get(id);
    if (existing) return hydrateOrderWith(existing, txPrepare);

    const now = new Date().toISOString();
    const orderObj = {
      ...body,
      id,
      orderId: id,
      clientOrderId: idemKey || body.clientOrderId || "",
      status: body.status || "Pending Confirmation",
      updatedAt: now
    };
    await saveOrderRecordWith(orderObj, true, txPrepare);
    await txPrepare(`
      INSERT INTO order_status_history (order_id, status, note, created_at)
      VALUES (@order_id, @status, @note, @created_at)
    `).run({
      order_id: id,
      status: orderObj.status,
      note: "Order created",
      created_at: now
    });
    const inserted = await txPrepare(`SELECT * FROM orders WHERE LOWER(id) = LOWER(?)`).get(id);
    return hydrateOrderWith(inserted, txPrepare);
  });
}

app.post("/api/orders", optionalIdempotency("orders:create", "clientOrderId"), async (req, res, next) => {
  try {
    const body = req.body || {};
    if (!body.productName && !body.customerPhone) {
      return res.status(400).json({ error: "Order details are required" });
    }
    const order = await createOrderTx(body, req.idempotencyKey);
    res.status(201).json({ ok: true, order });
  } catch (err) {
    next(err);
  }
});

async function cancelOrderTx(targetId, reason) {
  return runInTransaction(async ({ prepare: txPrepare }) => {
    const row = await txPrepare(`SELECT * FROM orders WHERE LOWER(id) = LOWER(?)`).get(targetId);
    if (!row) return { error: "Order not found", statusCode: 404 };
    const order = await hydrateOrderWith(row, txPrepare);
    if (order.status === "Delivered") {
      return { error: "Delivered orders cannot be cancelled", statusCode: 409 };
    }
    if (order.status === "Cancelled") return { order };

    const now = new Date().toISOString();
    const cleanReason = String(reason || "Cancelled by customer").trim();
    await txPrepare(`
      INSERT INTO order_status_history (order_id, status, note, created_at)
      VALUES (@order_id, @status, @note, @created_at)
    `).run({
      order_id: order.id,
      status: "Cancelled",
      note: cleanReason,
      created_at: now
    });
    await saveOrderRecordWith(
      { ...order, status: "Cancelled", cancelledAt: now, cancelledBy: "customer", updatedAt: now },
      false,
      txPrepare
    );
    const updatedRow = await txPrepare(`SELECT * FROM orders WHERE LOWER(id) = LOWER(?)`).get(order.id);
    return { order: await hydrateOrderWith(updatedRow, txPrepare) };
  });
}

app.patch("/api/orders/:orderId/cancel", optionalIdempotency("orders:cancel", "clientActionId"), async (req, res, next) => {
  try {
    const targetId = String(req.params.orderId || "").trim();
    if (!isValidOrderId(targetId)) return res.status(400).json({ error: "Invalid orderId format" });
    const result = await cancelOrderTx(targetId, req.body && req.body.reason);
    if (result.error) return res.status(result.statusCode || 400).json({ error: result.error });
    res.json({ ok: true, order: result.order });
  } catch (err) {
    next(err);
  }
});

async function importTx(incoming) {
  return runInTransaction(async ({ prepare: txPrepare }) => {
    let imported = 0;
    for (const item of incoming) {
      if (!item || typeof item !== "object") continue;
      const id = getOrderId(item);
      if (!isValidOrderId(id)) continue;
      const existingRow = await txPrepare(`SELECT * FROM orders WHERE LOWER(id) = LOWER(?)`).get(id);
      const prev = existingRow ? await hydrateOrderWith(existingRow, txPrepare) : {};
      const merged = mergeOrderRecord(prev, item);
      await saveOrderRecordWith(merged, !existingRow, txPrepare);
      imported += 1;
    }
    return imported;
  });
}

app.post("/api/orders/import", requireRole("merchant", "admin"), async (req, res, next) => {
  try {
    const body = req.body || {};
    const incoming = Array.isArray(body.orders)
      ? body.orders
      : (body.order && typeof body.order === "object" ? [body.order] : []);
    if (!incoming.length) return res.status(400).json({ error: "orders array or order object is required" });
    const imported = await importTx(incoming);
    if (!imported) return res.status(400).json({ error: "No valid orders found to import" });
    const allRows = await stmtAllOrders.all();
    res.json({ ok: true, imported, count: allRows.length });
  } catch (err) {
    next(err);
  }
});

async function riderStatusTx(targetId, body) {
  return runInTransaction(async ({ prepare: txPrepare }) => {
    const { status, deliveryStatus, note, proofImage, riderName } = body || {};
    const row = await txPrepare(`SELECT * FROM orders WHERE LOWER(id) = LOWER(?)`).get(targetId);
    const order = row ? await hydrateOrderWith(row, txPrepare) : null;
    if (!order) return null;

    const now = new Date().toISOString();
    const cleanNote = String(note || "").trim();
    await txPrepare(`
      INSERT INTO order_status_history (order_id, status, note, created_at)
      VALUES (@order_id, @status, @note, @created_at)
    `).run({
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
    await saveOrderRecordWith(updated, false, txPrepare);
    const updatedRow = await txPrepare(`SELECT * FROM orders WHERE LOWER(id) = LOWER(?)`).get(order.id);
    return { order: await hydrateOrderWith(updatedRow, txPrepare) };
  });
}

app.post(
  "/api/orders/:orderId/rider-status",
  requireRole("rider", "admin"),
  optionalIdempotency("rider:status", "clientActionId"),
  async (req, res, next) => {
    try {
      const targetId = String(req.params.orderId || "").trim();
      if (!isValidOrderId(targetId)) return res.status(400).json({ error: "Invalid orderId format" });
      const body = req.body || {};
      const status = String(body.status || "").trim();
      if (!status) return res.status(400).json({ error: "status is required" });
      const result = await riderStatusTx(targetId, { ...body, status });
      if (!result) return res.status(404).json({ error: "Order not found" });
      res.json({ ok: true, order: result.order });
    } catch (err) {
      next(err);
    }
  }
);

app.post("/api/merchant/orders/:orderId/prepare", requireRole("merchant", "admin"), async (req, res, next) => {
  try {
    const targetId = String(req.params.orderId || "").trim();
    if (!isValidOrderId(targetId)) return res.status(400).json({ error: "Invalid orderId format" });
    const result = await riderStatusTx(targetId, {
      status: "Preparing by Merchant",
      deliveryStatus: "preparing",
      note: "Marked preparing by merchant"
    });
    if (!result) return res.status(404).json({ error: "Order not found" });
    res.json({ ok: true, order: result.order });
  } catch (err) {
    next(err);
  }
});

async function assignOrderRider(targetId, body = {}) {
  const row = await stmtOrderByIdLower.get(targetId);
  const order = row ? await hydrateOrder(row) : null;
  if (!order) return null;

  const riderId = String(body.riderId || body.rider_id || "").trim();
  const rider = riderId ? await stmtRiderById.get(riderId) : null;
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

  await saveOrderRecordWith(updated, false, prepare);
  await stmtInsertHistory.run({
    order_id: order.id,
    status: isUnassign ? "Rider Unassigned" : "Rider Assigned",
    note: isUnassign ? "Removed rider assignment" : `Assigned to ${updated.riderName || updated.riderPhone || riderId}`,
    created_at: now
  });

  const updatedRow = await stmtOrderByIdLower.get(order.id);
  return hydrateOrder(updatedRow);
}

app.post("/api/admin/orders/assign-rider", requireRole("admin"), async (req, res, next) => {
  try {
    const body = req.body || {};
    const targetId = String(body.orderId || body.order_id || "").trim();
    if (!isValidOrderId(targetId)) return res.status(400).json({ error: "Invalid orderId format" });
    const order = await assignOrderRider(targetId, body);
    if (!order) return res.status(404).json({ error: "Order not found" });
    res.json({ ok: true, id: order.id, order });
  } catch (err) {
    next(err);
  }
});

app.post("/api/admin/orders/:orderId/assign", requireRole("admin"), async (req, res, next) => {
  try {
    const targetId = String(req.params.orderId || "").trim();
    if (!isValidOrderId(targetId)) return res.status(400).json({ error: "Invalid orderId format" });
    const order = await assignOrderRider(targetId, req.body || {});
    if (!order) return res.status(404).json({ error: "Order not found" });
    res.json({ ok: true, id: order.id, order });
  } catch (err) {
    next(err);
  }
});

app.post("/api/admin/orders/:orderId/payout", requireRole("admin"), async (req, res, next) => {
  try {
    const targetId = String(req.params.orderId || "").trim();
    if (!isValidOrderId(targetId)) return res.status(400).json({ error: "Invalid orderId format" });

    const row = await stmtOrderByIdLower.get(targetId);
    const order = row ? await hydrateOrder(row) : null;
    if (!order) return res.status(404).json({ error: "Order not found" });

    const now = new Date().toISOString();
    const payoutStatus = String((req.body && req.body.payoutStatus) || "settled").trim();

    await saveOrderRecordWith({
      ...order,
      payoutStatus,
      paidAt: now,
      updatedAt: now
    }, false, prepare);

    await stmtInsertHistory.run({
      order_id: order.id,
      status: "Paid / Settled",
      note: `Marked paid (${payoutStatus}) by admin`,
      created_at: now
    });

    res.json({ ok: true, id: order.id, payoutStatus });
  } catch (err) {
    next(err);
  }
});

async function disputeTx(targetId, body) {
  return runInTransaction(async ({ prepare: txPrepare }) => {
    const { decision, fault, allowWithoutProof } = body || {};
    const row = await txPrepare(`SELECT * FROM orders WHERE LOWER(id) = LOWER(?)`).get(targetId);
    const order = row ? await hydrateOrderWith(row, txPrepare) : null;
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

    await txPrepare(`
      INSERT INTO disputes (order_id, decision, fault, fail_reason, has_proof_photo, created_at)
      VALUES (@order_id, @decision, @fault, @fail_reason, @has_proof_photo, @created_at)
    `).run({
      order_id: order.id,
      decision: String(decision),
      fault: cleanFault,
      fail_reason: order.deliveryNote || "",
      has_proof_photo: hasProofPhoto ? 1 : 0,
      created_at: now
    });

    await saveOrderRecordWith(
      { ...order, disputeFault: cleanFault, disputeResolution: resolution, updatedAt: now },
      false,
      txPrepare
    );
    const updatedRow = await txPrepare(`SELECT * FROM orders WHERE LOWER(id) = LOWER(?)`).get(order.id);
    return { order: await hydrateOrderWith(updatedRow, txPrepare) };
  });
}

app.post("/api/orders/:orderId/dispute", requireRole("admin"), async (req, res, next) => {
  try {
    const targetId = String(req.params.orderId || "").trim();
    if (!isValidOrderId(targetId)) return res.status(400).json({ error: "Invalid orderId format" });
    const body = req.body || {};
    const decision = String(body.decision || "").trim();
    const fault = String(body.fault || "").trim();
    if (!ALLOWED_DECISIONS.has(decision)) return res.status(400).json({ error: "Invalid decision value" });
    if (decision !== "Rejected" && (!fault || fault.toLowerCase() === "none")) {
      return res.status(400).json({ error: "fault is required for approval" });
    }
    const result = await disputeTx(targetId, { ...body, decision, fault });
    if (result.error) {
      const payload = { error: result.error };
      if (result.requiresConfirmation) payload.requiresConfirmation = true;
      return res.status(result.statusCode || 400).json(payload);
    }
    res.json({ ok: true, order: result.order });
  } catch (err) {
    next(err);
  }
});

async function handoverTx(targetId, body) {
  return runInTransaction(async ({ prepare: txPrepare }) => {
    const { merchantName, note } = body || {};
    const row = await txPrepare(`SELECT * FROM orders WHERE LOWER(id) = LOWER(?)`).get(targetId);
    const order = row ? await hydrateOrderWith(row, txPrepare) : null;
    if (!order) return null;

    const now = new Date().toISOString();
    const cleanNote = String(note || "Handover verified by merchant").trim();
    await txPrepare(`
      INSERT INTO order_status_history (order_id, status, note, created_at)
      VALUES (@order_id, @status, @note, @created_at)
    `).run({
      order_id: order.id,
      status: "Handover Confirmed",
      note: merchantName ? `${cleanNote} (${String(merchantName).trim()})` : cleanNote,
      created_at: now
    });

    await saveOrderRecordWith(
      { ...order, merchantHandoverConfirmed: true, merchantHandoverAt: now, updatedAt: now },
      false,
      txPrepare
    );
    const updatedRow = await txPrepare(`SELECT * FROM orders WHERE LOWER(id) = LOWER(?)`).get(order.id);
    return { order: await hydrateOrderWith(updatedRow, txPrepare) };
  });
}

app.post(
  "/api/orders/:orderId/handover",
  requireRole("merchant", "rider", "admin"),
  optionalIdempotency("merchant:handover", "clientActionId"),
  async (req, res, next) => {
    try {
      const targetId = String(req.params.orderId || "").trim();
      if (!isValidOrderId(targetId)) return res.status(400).json({ error: "Invalid orderId format" });
      const result = await handoverTx(targetId, req.body || {});
      if (!result) return res.status(404).json({ error: "Order not found" });
      res.json({ ok: true, order: result.order });
    } catch (err) {
      next(err);
    }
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

async function start() {
  await initDb();
  await ensureInitialAdmin();
  await ensureDefaultRider();
  app.listen(PORT, () => {
    console.log(`DropPay API running on port ${PORT} (PostgreSQL)`);
  });
}

start().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});