
import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import db from "../db";

const router = Router();

const productSchema = z.object({
  name: z.string().trim().min(1).max(100),
  unit: z.string().trim().min(1).max(20),
  sellingPrice: z.number().finite().nonnegative(),
  costPrice: z.number().finite().nonnegative().optional(),
  stockQuantity: z.number().finite().nonnegative().default(0)
});

// List and search products.
router.get("/", (req, res) => {
  const search = String(req.query.search || "").trim();

  const products = db.prepare(`
    SELECT
      id,
      name,
      unit,
      selling_price AS sellingPrice,
      cost_price AS costPrice,
      stock_quantity AS stockQuantity
    FROM products
    WHERE name LIKE ?
    ORDER BY name COLLATE NOCASE
    LIMIT 100
  `).all(`%${search}%`);

  res.json({ products });
});

// Register a product.
router.post("/", (req, res) => {
  const parsed = productSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      error: "Invalid product details",
      details: parsed.error.flatten()
    });
  }

  const {
    name,
    unit,
    sellingPrice,
    costPrice,
    stockQuantity
  } = parsed.data;

  const existing = db.prepare(`
    SELECT id FROM products WHERE name = ? COLLATE NOCASE
  `).get(name);

  if (existing) {
    return res.status(409).json({
      error: "Product already exists"
    });
  }

  const id = randomUUID();

  db.prepare(`
    INSERT INTO products (
      id, name, unit, selling_price,
      cost_price, stock_quantity
    )
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    id,
    name,
    unit,
    sellingPrice,
    costPrice ?? null,
    stockQuantity
  );

  const product = db.prepare(`
    SELECT
      id, name, unit,
      selling_price AS sellingPrice,
      cost_price AS costPrice,
      stock_quantity AS stockQuantity
    FROM products
    WHERE id = ?
  `).get(id);

  return res.status(201).json({
    message: "Product registered successfully",
    product
  });
});

export default router;
