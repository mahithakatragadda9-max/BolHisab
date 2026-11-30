
import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import db from "../db";

const router = Router();

// Validate customer information before saving.
const customerSchema = z.object({
  name: z.string().trim().min(1).max(100),
  phone: z.string().trim().max(20).optional(),
  notes: z.string().trim().max(500).optional()
});

router.get("/:id/ledger", (req, res) => {
  const customerId = req.params.id;

  const customer = db.prepare(`
    SELECT id, name, phone
    FROM customers
    WHERE id = ?
  `).get(customerId) as {
    id: string;
    name: string;
    phone: string | null;
  } | undefined;

  if (!customer) {
    return res.status(404).json({
      error: "Customer not found"
    });
  }

  const summary = db.prepare(`
    SELECT
      COALESCE(SUM(t.total_amount), 0) AS totalSales,
      COALESCE((
        SELECT SUM(p.amount)
        FROM payments p
        WHERE p.customer_id = ?
      ), 0) AS totalPayments
    FROM transactions t
    WHERE t.customer_id = ?
      AND t.transaction_type = 'sale'
  `).get(customerId, customerId) as {
    totalSales: number;
    totalPayments: number;
  };

  const transactions = db.prepare(`
    SELECT
      t.id,
      t.total_amount AS totalAmount,
      t.payment_status AS paymentStatus,
      t.notes,
      t.created_at AS createdAt,
      COALESCE(SUM(p.amount), 0) AS amountPaid
    FROM transactions t
    LEFT JOIN payments p ON p.transaction_id = t.id
    WHERE t.customer_id = ?
      AND t.transaction_type = 'sale'
    GROUP BY t.id
    ORDER BY t.created_at DESC
  `).all(customerId);

  const outstanding = Math.round(
    (summary.totalSales - summary.totalPayments) * 100
  ) / 100;

  return res.json({
    customer,
    summary: {
      totalSales: summary.totalSales,
      totalPayments: summary.totalPayments,
      outstanding
    },
    transactions
  });
});

// GET /api/customers
// Retrieve customers, optionally searching by name or phone.
router.get("/", (req, res) => {
  const search = String(req.query.search || "").trim();

  const customers = db.prepare(`
    SELECT id, name, phone, notes, created_at
    FROM customers
    WHERE name LIKE ? OR COALESCE(phone, '') LIKE ?
    ORDER BY name COLLATE NOCASE
    LIMIT 100
  `).all(`%${search}%`, `%${search}%`);

  res.json({ customers });
});

// POST /api/customers
// Register a new customer.
router.post("/", (req, res) => {
  const parsed = customerSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      error: "Invalid customer details",
      details: parsed.error.flatten()
    });
  }

  const { name, phone, notes } = parsed.data;
  const id = randomUUID();

  db.prepare(`
    INSERT INTO customers (id, name, phone, notes)
    VALUES (?, ?, ?, ?)
  `).run(id, name, phone ?? null, notes ?? null);

  const customer = db.prepare(`
    SELECT id, name, phone, notes, created_at
    FROM customers
    WHERE id = ?
  `).get(id);

  return res.status(201).json({
    message: "Customer registered successfully",
    customer
  });
});

// GET /api/customers/:id
// Retrieve one customer's profile.
router.get("/:id", (req, res) => {
  const customer = db.prepare(`
    SELECT id, name, phone, notes, created_at
    FROM customers
    WHERE id = ?
  `).get(req.params.id);

  if (!customer) {
    return res.status(404).json({
      error: "Customer not found"
    });
  }

  res.json({ customer });
});

export default router;
