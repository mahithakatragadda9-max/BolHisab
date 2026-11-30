
import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import db from "../db";

const router = Router();

const paymentSchema = z.object({
  transactionId: z.string().uuid(),
  amount: z.number().finite().positive(),
  paymentMethod: z.enum(["cash", "upi", "bank"]).default("cash")
});

// Record a payment against a specific sale.
router.post("/", (req, res) => {
  const parsed = paymentSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      error: "Invalid payment details",
      details: parsed.error.flatten()
    });
  }

  const { transactionId, amount, paymentMethod } = parsed.data;

  try {
    const recordPayment = db.transaction(() => {
      const sale = db.prepare(`
        SELECT id, customer_id, total_amount, transaction_type
        FROM transactions
        WHERE id = ?
      `).get(transactionId) as {
        id: string;
        customer_id: string;
        total_amount: number;
        transaction_type: string;
      } | undefined;

      if (!sale || sale.transaction_type !== "sale") {
        throw new Error("Sale not found");
      }

      const result = db.prepare(`
        SELECT COALESCE(SUM(amount), 0) AS total
        FROM payments
        WHERE transaction_id = ?
      `).get(transactionId) as { total: number };

      const outstanding = Math.round(
        (sale.total_amount - result.total) * 100
      ) / 100;

      if (amount > outstanding) {
        throw new Error(
          `Payment exceeds outstanding balance of ₹${outstanding}`
        );
      }

      db.prepare(`
        INSERT INTO payments (
          id, customer_id, transaction_id, amount, payment_method
        )
        VALUES (?, ?, ?, ?, ?)
      `).run(
        randomUUID(),
        sale.customer_id,
        transactionId,
        amount,
        paymentMethod
      );

      const newPaid = result.total + amount;
      const newBalance = Math.round(
        (sale.total_amount - newPaid) * 100
      ) / 100;

      const status =
        newBalance === 0 ? "paid" :
        "partial";

      db.prepare(`
        UPDATE transactions
        SET payment_status = ?
        WHERE id = ?
      `).run(status, transactionId);

      db.prepare(`
        INSERT INTO audit_logs (
          id, action, entity_type, entity_id, details
        )
        VALUES (?, 'PAYMENT_RECEIVED', 'transaction', ?, ?)
      `).run(
        randomUUID(),
        transactionId,
        JSON.stringify({ amount, paymentMethod, newBalance })
      );

      return { newPaid, newBalance, status };
    });

    const result = recordPayment();

    return res.status(201).json({
      message: "Payment recorded successfully",
      transactionId,
      amountReceived: amount,
      totalPaid: result.newPaid,
      outstanding: result.newBalance,
      paymentStatus: result.status
    });
  } catch (error) {
    const message = error instanceof Error
      ? error.message
      : "Payment could not be recorded";

    return res.status(400).json({ error: message });
  }
});

export default router;
