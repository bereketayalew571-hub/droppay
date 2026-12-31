if (process.env.SEED_DEMO !== "true") {
  console.log("Demo seeding disabled.");
  process.exit(0);
}
const fs = require("fs");
const path = require("path");
const db = require("./db");

const candidates = [
  path.join(__dirname, "data", "orders.json"),
  path.join(__dirname, "data", "orders.backup.json"),
  path.join(__dirname, "..", "data", "orders.json"),
  path.join(__dirname, "..", "data", "orders.backup.json"),
];

const sourcePath = candidates.find((p) => fs.existsSync(p));
if (!sourcePath) {
  console.log("No orders JSON file found to seed. Skipping.");
  process.exit(0);
}

const raw = JSON.parse(fs.readFileSync(sourcePath, "utf8"));
const orders = Array.isArray(raw) ? raw : Array.isArray(raw.orders) ? raw.orders : [];

const insertOrder = db.prepare(`
  INSERT OR IGNORE INTO orders (
    id, status, merchant_handover_confirmed, merchant_handover_at,
    delivery_note, proof_image, dispute_fault, dispute_resolution, updated_at
  ) VALUES (
    @id, @status, @merchant_handover_confirmed, @merchant_handover_at,
    @delivery_note, @proof_image, @dispute_fault, @dispute_resolution, @updated_at
  )
`);

const insertHistory = db.prepare(`
  INSERT INTO order_status_history (order_id, status, note, created_at)
  VALUES (@order_id, @status, @note, @created_at)
`);

const insertDispute = db.prepare(`
  INSERT INTO disputes (
    order_id, decision, fault, fail_reason, has_proof_photo, created_at
  ) VALUES (
    @order_id, @decision, @fault, @fail_reason, @has_proof_photo, @created_at
  )
`);

const seedAll = db.transaction((items) => {
  let orderCount = 0;
  let historyCount = 0;
  let disputeCount = 0;

  for (const o of items) {
    const id = String(o.id || o.orderId || "").trim();
    if (!id) continue;

    const now = new Date().toISOString();
    const disputes = Array.isArray(o.disputes) ? o.disputes : [];
    const lastDispute = disputes[disputes.length - 1] || {};

    const info = insertOrder.run({
      id,
      status: o.status || "pending",
      merchant_handover_confirmed: o.merchantHandoverConfirmed ? 1 : 0,
      merchant_handover_at: o.merchantHandoverAt || null,
      delivery_note: o.deliveryNote || "",
      proof_image: o.proofImage || "",
      dispute_fault: o.disputeFault || lastDispute.fault || null,
      dispute_resolution: o.disputeResolution || lastDispute.decision || null,
      updated_at: o.updatedAt || now,
    });

    if (info.changes > 0) orderCount++;

    const history = Array.isArray(o.statusHistory) ? o.statusHistory : [];
    for (const h of history) {
      insertHistory.run({
        order_id: id,
        status: h.status || o.status || "pending",
        note: h.note || "",
        created_at: h.createdAt || h.timestamp || now,
      });
      historyCount++;
    }

    for (const d of disputes) {
      insertDispute.run({
        order_id: id,
        decision: d.decision || "pending",
        fault: d.fault || "unknown",
        fail_reason: d.failReason || d.reason || "",
        has_proof_photo: d.hasProofPhoto ? 1 : 0,
        created_at: d.createdAt || now,
      });
      disputeCount++;
    }
  }

  return { orderCount, historyCount, disputeCount };
});

const result = seedAll(orders);
console.log(`Seeded from ${path.basename(sourcePath)}:`, result);
