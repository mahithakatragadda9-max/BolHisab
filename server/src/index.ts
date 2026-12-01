
import express from "express";
import cors from "cors";
import db from "./db";
import customerRoutes from "./routes/customers";
import productRoutes from "./routes/products";
import salesRoutes from "./routes/sales";
import paymentRoutes from "./routes/payments";
import memoryRoutes from "./routes/memories";
import "dotenv/config";
import assistantRoutes from "./routes/assistant";
const app = express();
const PORT = Number(process.env.PORT) || 4000;

app.use(cors({
  origin: ["http://localhost:5173", "http://localhost:3000", "https://client-nine-pink-69.vercel.app"]
}));
app.use(express.json({ limit: "1mb" }));
app.use("/api/customers", customerRoutes);
app.use("/api/products", productRoutes);
app.use("/api/sales", salesRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/memories", memoryRoutes);
app.use("/api/assistant", assistantRoutes);
// Health check
app.get("/api/health", (_req, res) => {
  res.json({
    status: "healthy",
    application: "BolHisab",
    database: "connected",
    timestamp: new Date().toISOString()
  });
});

// Database overview

// Live dashboard data from SQLite
app.get("/api/dashboard", (_req, res) => {
  const customers = db.prepare(`
    SELECT COUNT(*) AS count FROM customers
  `).get() as { count: number };

  const transactions = db.prepare(`
    SELECT COUNT(*) AS count
    FROM transactions
    WHERE transaction_type = 'sale'
  `).get() as { count: number };

  const todaySales = db.prepare(`
    SELECT COALESCE(SUM(total_amount), 0) AS total
    FROM transactions
    WHERE transaction_type = 'sale'
    AND date(created_at, '+5 hours', '+30 minutes')
        = date('now', '+5 hours', '+30 minutes')
  `).get() as { total: number };

  const payments = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS total
    FROM payments
    WHERE date(created_at, '+5 hours', '+30 minutes')
        = date('now', '+5 hours', '+30 minutes')
  `).get() as { total: number };

  const outstanding = db.prepare(`
    SELECT COALESCE(
      SUM(t.total_amount - COALESCE(p.total_paid, 0)), 0
    ) AS total
    FROM transactions t
    LEFT JOIN (
      SELECT transaction_id, SUM(amount) AS total_paid
      FROM payments
      WHERE transaction_id IS NOT NULL
      GROUP BY transaction_id
    ) p ON p.transaction_id = t.id
    WHERE t.transaction_type = 'sale'
  `).get() as { total: number };

  const recentTransactions = db.prepare(`
    SELECT
      t.id,
      c.name AS customerName,
      t.transaction_type AS type,
      t.total_amount AS amount,
      t.payment_status AS status,
      t.created_at AS createdAt
    FROM transactions t
    JOIN customers c ON c.id = t.customer_id
    ORDER BY t.created_at DESC
    LIMIT 5
  `).all();

  res.json({
    customers: customers.count,
    transactions: transactions.count,
    todaySales: todaySales.total,
    outstandingCredit: outstanding.total,
    paymentsReceived: payments.total,
    recentTransactions
  });
});


app.listen(PORT, () => {
  console.log(`BolHisab API running at http://localhost:${PORT}`);
});
