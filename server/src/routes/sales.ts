
import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import db from "../db";

const router = Router();
const saleSchema = z.object({
    confirmed: z.literal(true),
    customerId: z.string().uuid(),
    items: z.array(
        z.object({
            productId: z.string().uuid(),
            quantity: z.number().finite().positive()
        })
    ).min(1),
    amountPaid: z.number().finite().nonnegative().default(0),
    paymentMethod: z.enum(["cash", "upi", "bank"]).default("cash"),
    language: z.enum([
        "English",
        "Hindi",
        "Telugu",
        "Kannada",
        "Mixed",
        "Unknown"
    ]).default("English"),
    notes: z.string().trim().max(500).optional()
});

interface Product {
    id: string;
    name: string;
    selling_price: number;
    cost_price: number | null;
    stock_quantity: number;
}

router.post("/", (req, res) => {
    const parsed = saleSchema.safeParse(req.body);

    if (!parsed.success) {
        return res.status(400).json({
            error: "Invalid sale details",
            details: parsed.error.flatten()
        });
    }

    const {
        customerId,
        items,
        amountPaid,
        paymentMethod,
        language,
        notes
    } = parsed.data;

    const customer = db.prepare(
        "SELECT id, name FROM customers WHERE id = ?"
    ).get(customerId) as { id: string; name: string } | undefined;

    if (!customer) {
        return res.status(404).json({ error: "Customer not found" });
    }
    type SaleItem = {
        productId: string;
        quantity: number;
        productName: string;
        unitPrice: number;
        unitCost: number | null;
        lineTotal: number;
    };

    const saleItems: SaleItem[] = [];


    let totalAmount = 0;

    // Validate every product and calculate the bill.
    for (const item of items) {
        const product = db.prepare(`
      SELECT id, name, selling_price, cost_price, stock_quantity
      FROM products
      WHERE id = ?
    `).get(item.productId) as Product | undefined;

        if (!product) {
            return res.status(404).json({
                error: `Product not found: ${item.productId}`
            });
        }

        if (product.stock_quantity < item.quantity) {
            return res.status(400).json({
                error: `Insufficient stock for ${product.name}`,
                available: product.stock_quantity,
                requested: item.quantity
            });
        }

        const lineTotal = Math.round(
            product.selling_price * item.quantity * 100
        ) / 100;

        totalAmount += lineTotal;

        saleItems.push({
            ...item,
            productName: product.name,
            unitPrice: product.selling_price,
            unitCost: product.cost_price,
            lineTotal
        });
    }

    totalAmount = Math.round(totalAmount * 100) / 100;

    if (amountPaid > totalAmount) {
        return res.status(400).json({
            error: "Payment cannot exceed the sale amount",
            totalAmount,
            amountPaid
        });
    }

    const balanceDue = Math.round(
        (totalAmount - amountPaid) * 100
    ) / 100;

    const paymentStatus =
        balanceDue === 0 ? "paid" :
            amountPaid > 0 ? "partial" : "credit";

    const saleId = randomUUID();

    try {
        // All financial and stock changes succeed together or roll back.
        const saveSale = db.transaction(() => {
            db.prepare(`
        INSERT INTO transactions (
          id, customer_id, transaction_type,
          total_amount, payment_status, notes
        )
        VALUES (?, ?, 'sale', ?, ?, ?)
      `).run(
                saleId,
                customerId,
                totalAmount,
                paymentStatus,
                notes ?? null
            );

            for (const item of saleItems) {
                db.prepare(`
          INSERT INTO transaction_items (
            id, transaction_id, product_id,
            quantity, unit_price, unit_cost
          )
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(
                    randomUUID(),
                    saleId,
                    item.productId,
                    item.quantity,
                    item.unitPrice,
                    item.unitCost
                );

                const update = db.prepare(`
          UPDATE products
          SET stock_quantity = stock_quantity - ?
          WHERE id = ? AND stock_quantity >= ?
        `).run(
                    item.quantity,
                    item.productId,
                    item.quantity
                );

                if (update.changes !== 1) {
                    throw new Error(
                        `Stock update failed for ${item.productName}`
                    );
                }
            }

            if (amountPaid > 0) {
                db.prepare(`
          INSERT INTO payments (
            id, customer_id, transaction_id,
            amount, payment_method
          )
          VALUES (?, ?, ?, ?, ?)
        `).run(
                    randomUUID(),
                    customerId,
                    saleId,
                    amountPaid,
                    paymentMethod
                );
            }

            db.prepare(`
        INSERT INTO audit_logs (
          id, action, entity_type, entity_id, details
        )
        VALUES (?, 'SALE_CREATED', 'transaction', ?, ?)
      `).run(
                randomUUID(),
                saleId,
                JSON.stringify({
                    customerId,
                    totalAmount,
                    amountPaid,
                    balanceDue
                })
            );
        });

        saveSale();

        const spokenResponse =
            language === "Hindi"
                ? `${customer.name} की बिक्री दर्ज हो गई। कुल ${totalAmount} रुपये। ${amountPaid} रुपये मिले। ${balanceDue} रुपये बाकी हैं।`
                : language === "Telugu"
                    ? `${customer.name} అమ్మకం నమోదు అయింది. మొత్తం ${totalAmount} రూపాయలు. ${amountPaid} రూపాయలు అందాయి. ${balanceDue} రూపాయలు బాకీ ఉన్నాయి.`
                    : language === "Kannada"
                        ? `${customer.name} ಅವರ ಮಾರಾಟ ದಾಖಲಾಗಿದೆ. ಒಟ್ಟು ${totalAmount} ರೂಪಾಯಿ. ${amountPaid} ರೂಪಾಯಿ ಸ್ವೀಕರಿಸಲಾಗಿದೆ. ${balanceDue} ರೂಪಾಯಿ ಬಾಕಿ ಇದೆ.`
                        : `${customer.name}'s sale has been saved. Total ${totalAmount} rupees. ${amountPaid} received. ${balanceDue} remaining.`;

        return res.status(201).json({
            message: "Sale recorded successfully",
            language,
            spokenResponse,
            sale: {
                id: saleId,
                customer: customer.name,
                items: saleItems,
                totalAmount,
                amountPaid,
                balanceDue,
                paymentStatus
            }
        });
    } catch (error) {
        console.error("Sale creation failed:", error);

        return res.status(500).json({
            error: "Sale could not be recorded. No changes were saved."
        });
    }
});

export default router;
