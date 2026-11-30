
import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import db from "../db";

const router = Router();

const memorySchema = z.object({
  customerId: z.string().uuid().nullable().optional(),
  memoryType: z.enum([
    "conversation",
    "customer_preference",
    "business_commitment",
    "important_event"
  ]),
  summary: z.string().trim().min(5).max(2000),
  source: z.enum(["voice", "manual"]).default("voice")
});

// Save a confirmed business memory.
router.post("/", (req, res) => {
  const parsed = memorySchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      error: "Invalid memory details",
      details: parsed.error.flatten()
    });
  }

  const {
    customerId,
    memoryType,
    summary,
    source
  } = parsed.data;

  if (customerId) {
    const customer = db.prepare(
      "SELECT id FROM customers WHERE id = ?"
    ).get(customerId);

    if (!customer) {
      return res.status(404).json({
        error: "Customer not found"
      });
    }
  }

  const id = randomUUID();

  const saveMemory = db.transaction(() => {
    db.prepare(`
      INSERT INTO business_memories (
        id, customer_id, memory_type,
        summary, source, confirmed
      )
      VALUES (?, ?, ?, ?, ?, 1)
    `).run(
      id,
      customerId ?? null,
      memoryType,
      summary,
      source
    );

    db.prepare(`
      INSERT INTO audit_logs (
        id, action, entity_type, entity_id, details
      )
      VALUES (?, 'MEMORY_CREATED', 'business_memory', ?, ?)
    `).run(
      randomUUID(),
      id,
      JSON.stringify({ memoryType, customerId })
    );
  });

  saveMemory();

  return res.status(201).json({
    message: "Business memory saved",
    memory: {
      id,
      customerId: customerId ?? null,
      memoryType,
      summary,
      source,
      confirmed: true
    }
  });
});

// Search business memories by keyword or customer.
router.get("/", (req, res) => {
  const search = String(req.query.search || "").trim();
  const customerId = String(req.query.customerId || "").trim();

  const memories = db.prepare(`
    SELECT
      m.id,
      m.customer_id AS customerId,
      c.name AS customerName,
      m.memory_type AS memoryType,
      m.summary,
      m.source,
      m.created_at AS createdAt
    FROM business_memories m
    LEFT JOIN customers c ON c.id = m.customer_id
    WHERE m.confirmed = 1
      AND (? = '' OR
        m.summary LIKE ? OR
        c.name LIKE ?)
      AND (? = '' OR m.customer_id = ?)
    ORDER BY m.created_at DESC
    LIMIT 50
  `).all(
    search,
    `%${search}%`,
    `%${search}%`,
    customerId,
    customerId
  );

  res.json({ memories });
});

export default router;
