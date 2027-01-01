const { Pool } = require("pg");

const connectionString = String(process.env.DATABASE_URL || "").trim();
if (!connectionString) {
  throw new Error("DATABASE_URL environment variable is required for PostgreSQL.");
}

const pool = new Pool({
  connectionString,
  ssl: { rejectUnauthorized: false },
});

function compilePg(sql) {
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

  return { text: out, names };
}

function bindParams(names, args) {
  if (args.length === 1 && args[0] && typeof args[0] === "object" && !Array.isArray(args[0])) {
    const obj = args[0];
    return names.map((n) => (n ? obj[n] : undefined));
  }
  return args;
}

function toPgSql(sql) {
  return compilePg(sql).text;
}

async function query(sql, params = []) {
  const compiled = compilePg(sql);
  return pool.query(compiled.text, params);
}

function prepare(sql) {
  const compiled = compilePg(sql);
  return {
    async get(...args) {
      const res = await pool.query(compiled.text, bindParams(compiled.names, args));
      return res.rows[0];
    },
    async all(...args) {
      const res = await pool.query(compiled.text, bindParams(compiled.names, args));
      return res.rows;
    },
    async run(...args) {
      const res = await pool.query(compiled.text, bindParams(compiled.names, args));
      return { changes: res.rowCount, rowCount: res.rowCount };
    },
  };
}

async function ensureColumn(table, column, definition) {
  const res = await pool.query(
    `
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = $1
        AND column_name = $2
    `,
    [table, column]
  );

  if (res.rowCount === 0) {
    await pool.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${column} ${definition}`);
  }
}

async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS admins (
      id SERIAL PRIMARY KEY,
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
      price DOUBLE PRECISION NOT NULL DEFAULT 0,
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

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'pending',
      delivery_status TEXT DEFAULT '',
      merchant_handover_confirmed INTEGER NOT NULL DEFAULT 0,
      merchant_handover_at TEXT,
      delivery_note TEXT DEFAULT '',
      proof_image TEXT DEFAULT '',
      dispute_fault TEXT,
      dispute_resolution TEXT,
      raw_json TEXT DEFAULT '{}',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS order_status_history (
      id SERIAL PRIMARY KEY,
      order_id TEXT NOT NULL,
      status TEXT NOT NULL,
      note TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS disputes (
      id SERIAL PRIMARY KEY,
      order_id TEXT NOT NULL,
      decision TEXT NOT NULL,
      fault TEXT NOT NULL,
      fail_reason TEXT DEFAULT '',
      has_proof_photo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );
  `);

  await ensureColumn("merchants", "must_change_password", "INTEGER NOT NULL DEFAULT 0");
  await ensureColumn("merchants", "pending_edit_json", "TEXT");
}

module.exports = {
  pool,
  query,
  prepare,
  toPgSql,
  initDb,
};