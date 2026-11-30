
import { Router, raw } from "express";
import { z } from "zod";
import {
    transcribeAudio,
    understandBusinessText,
    understandBusinessQuery,
    generateSpeech,
    resolveCustomerName,
    resolveProductName
} from "../services/ai";
import db from "../db";

const router = Router();

router.post(
    "/transcribe",
    raw({ type: "audio/*", limit: "10mb" }),
    async (req, res) => {
        try {
            if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
                return res.status(400).json({
                    success: false,
                    error: "No audio received. Please record again."
                });
            }

            const contentType = req.headers["content-type"];

            const mimeType =
                typeof contentType === "string"
                    ? contentType.split(";")[0].trim()
                    : "";

            if (!mimeType.startsWith("audio/")) {
                return res.status(415).json({
                    success: false,
                    error: "Unsupported audio format."
                });
            }

            const requestedLanguage = String(
                req.query.language || "auto"
            );

            const supportedLanguages = [
                "auto",
                "en-IN",
                "hi-IN",
                "te-IN",
                "kn-IN"
            ];

            if (!supportedLanguages.includes(requestedLanguage)) {
                return res.status(400).json({
                    success: false,
                    error: "Unsupported language selection."
                });
            }

            const transcript = await transcribeAudio(
                req.body,
                mimeType,
                requestedLanguage
            );

            return res.json({
                success: true,
                transcript
            });

        } catch (error) {
            console.error("Audio transcription failed:", error);

            return res.status(503).json({
                success: false,
                error: "Could not transcribe audio. Please try again."
            });
        }
    }
);
router.post("/speak", async (req, res) => {
    try {
        const { message, language } = req.body;

        if (
            typeof message !== "string" ||
            !message.trim() ||
            typeof language !== "string"
        ) {
            return res.status(400).json({
                success: false,
                error: "Message and language are required."
            });
        }

        const supportedLanguages = [
            "English",
            "Hindi",
            "Telugu",
            "Kannada",
            "Mixed",
            "Unknown",
            "en-IN",
            "hi-IN",
            "te-IN",
            "kn-IN",
            "auto"
        ];

        if (!supportedLanguages.includes(language)) {
            return res.status(400).json({
                success: false,
                error: "Unsupported speech language."
            });
        }

        const speech = await generateSpeech(message, language);

        return res.json({
            success: true,
            audioBase64: speech.audioBase64,
            mimeType: speech.mimeType
        });

    } catch (error) {
        console.error("Speech generation failed:", error);

        return res.status(503).json({
            success: false,
            error: "Could not generate speech. Please try again."
        });
    }
});

const requestSchema = z.object({
    text: z.string().trim().min(1).max(3000),
    language: z.enum([
        "auto",
        "English",
        "Hindi",
        "Telugu",
        "Kannada"
    ]).default("auto")
});

type Customer = {
    id: string;
    name: string;
};

type Product = {
    id: string;
    name: string;
    unit: string;
    selling_price: number;
    stock_quantity: number;
};

router.post("/understand", async (req, res) => {
    const parsed = requestSchema.safeParse(req.body);

    if (!parsed.success) {
        return res.status(400).json({
            success: false,
            error: "Invalid assistant request"
        });
    }

    try {
        const response = await understandBusinessText(
            parsed.data.text,
            parsed.data.language
        );

        return res.json({
            success: true,
            mode: response.mode,
            ...response.result
        });
    } catch (error) {
        console.error("AI understanding failed:", error);

        return res.status(503).json({
            success: false,
            error: "Unable to understand the request. Please try again."
        });
    }
});

// Preview a sale. This endpoint NEVER writes to the database.
router.post("/preview-sale", async (req, res) => {
    const parsed = requestSchema.safeParse(req.body);

    if (!parsed.success) {
        return res.status(400).json({
            success: false,
            error: "Invalid assistant request"
        });
    }

    try {
        const response = await understandBusinessText(
            parsed.data.text,
            parsed.data.language
        );

        const intent = response.result;

        if (
            intent.intent !== "record_sale" ||
            intent.needsClarification ||
            !intent.customerName ||
            intent.items.length === 0 ||
            intent.amountPaid === null
        ) {
            return res.status(422).json({
                success: false,
                needsClarification: true,
                question:
                    intent.clarificationQuestion ||
                    "Please provide the customer, products, quantities and amount actually received."
            });
        }

        const extractedCustomerName = intent.customerName
            .normalize("NFC")
            .trim();

        // First try exact matching.
        let customer = db.prepare(`
    SELECT id, name
    FROM customers
    WHERE LOWER(TRIM(name)) = LOWER(TRIM(?))
`).get(extractedCustomerName) as Customer | undefined;

        // If exact matching fails, resolve multilingual name.
        if (!customer) {
            const registeredCustomers = db.prepare(`
        SELECT id, name FROM customers
    `).all() as Customer[];

            const matchedName = await resolveCustomerName(
                extractedCustomerName,
                registeredCustomers.map(c => c.name)
            );

            if (matchedName) {
                customer = registeredCustomers.find(
                    c => c.name === matchedName
                );
            }
        }



        // Never proceed without a verified customer.
        if (!customer) {
            return res.status(422).json({
                success: false,
                needsClarification: true,
                error: `Could not confidently identify customer "${intent.customerName}". Please select or confirm the customer.`
            });
        }


        const saleItems: {
            productId: string;
            productName: string;
            quantity: number;
            unitPrice: number;
            lineTotal: number;
        }[] = [];

        let totalAmount = 0;

        for (const item of intent.items) {

            const inventoryProducts = db.prepare(`
    SELECT id, name, unit, selling_price, stock_quantity
    FROM products
    ORDER BY name COLLATE NOCASE
`).all() as Product[];

            // First try exact matching.
            let product = inventoryProducts.find(
                candidate =>
                    candidate.name.normalize("NFC").trim().toLowerCase() ===
                    item.productName.normalize("NFC").trim().toLowerCase()
            );

            // If exact matching fails, resolve multilingual product name.
            if (!product) {
                const matchedProductName = await resolveProductName(
                    item.productName,
                    inventoryProducts.map(p => p.name)
                );

                if (matchedProductName) {
                    product = inventoryProducts.find(
                        p => p.name === matchedProductName
                    );
                }
            }

            if (!product) {
                return res.status(404).json({
                    success: false,
                    needsClarification: true,
                    error: `Could not confidently identify "${item.productName}" in inventory. Please confirm the product.`
                });
            }

            const normalizeUnit = (unit: string): string => {
                const normalized = unit.trim().toLowerCase();

                const aliases: Record<string, string> = {
                    kilograms: "kg",
                    kilogram: "kg",
                    grams: "g",
                    gram: "g",
                    liters: "litre",
                    litres: "litre",
                    liter: "litre",
                    milliliters: "ml",
                    millilitres: "ml",
                    pieces: "piece",
                    packets: "packet"
                };

                return aliases[normalized] || normalized;
            };

            const spokenUnit = item.unit
                ? normalizeUnit(item.unit)
                : null;

            const inventoryUnit = normalizeUnit(product.unit);

            if (spokenUnit && spokenUnit !== inventoryUnit) {
                return res.status(422).json({
                    success: false,
                    needsClarification: true,
                    error: `The spoken unit "${spokenUnit}" does not match the inventory unit "${inventoryUnit}" for ${product.name}. Please confirm the quantity and unit.`
                });
            }

            if (!spokenUnit) {
                return res.status(422).json({
                    success: false,
                    needsClarification: true,
                    error: `Please confirm the unit for ${product.name}.`
                });
            }

            const existing = saleItems.find(
                entry => entry.productId === product.id
            );

            if (existing) {
                existing.quantity += item.quantity;
                existing.lineTotal = Math.round(
                    existing.quantity * existing.unitPrice * 100
                ) / 100;
            } else {
                saleItems.push({
                    productId: product.id,
                    productName: product.name,
                    quantity: item.quantity,
                    unitPrice: product.selling_price,
                    lineTotal: Math.round(
                        item.quantity * product.selling_price * 100
                    ) / 100
                });
            }

            totalAmount +=
                product.selling_price * item.quantity;
        }

        totalAmount = Math.round(totalAmount * 100) / 100;

        for (const item of saleItems) {
            const product = db.prepare(`
        SELECT stock_quantity
        FROM products
        WHERE id = ?
      `).get(item.productId) as { stock_quantity: number };

            if (product.stock_quantity < item.quantity) {
                return res.status(422).json({
                    success: false,
                    error: `Insufficient stock for ${item.productName}`,
                    available: product.stock_quantity,
                    requested: item.quantity
                });
            }
        }

        const amountPaid = intent.amountPaid;

        if (amountPaid > totalAmount) {
            return res.status(422).json({
                success: false,
                error: "Received payment cannot exceed the sale total."
            });
        }

        const balanceDue = Math.round(
            (totalAmount - amountPaid) * 100
        ) / 100;

        return res.json({
            success: true,
            mode: response.mode,
            language: intent.language,
            spokenResponse: intent.spokenResponse,
            requiresConfirmation: true,
            preview: {
                customerId: customer.id,
                customerName: customer.name,
                items: saleItems,
                amountPaid,
                paymentMethod: intent.paymentMethod || "cash",
                totalAmount,
                balanceDue,
                paymentStatus:
                    balanceDue === 0
                        ? "paid"
                        : amountPaid > 0
                            ? "partial"
                            : "credit"
            }
        });

    } catch (error) {
        console.error("Sale preview failed:", error);

        return res.status(503).json({
            success: false,
            error: "Could not prepare the transaction preview."
        });
    }
});
function formatBalanceAnswer(
    customerName: string,
    balance: number,
    language: string
): string {
    const amount = new Intl.NumberFormat("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    }).format(balance);

    switch (language) {
        case "Telugu":
            return `${customerName} కి రావాల్సిన బాకీ మొత్తం ₹${amount}.`;

        case "Hindi":
            return `${customerName} का बकाया ₹${amount} है।`;

        case "Kannada":
            return `${customerName} ಅವರ ಬಾಕಿ ಮೊತ್ತ ₹${amount}.`;

        default:
            return `${customerName} has an outstanding balance of ₹${amount}.`;
    }
}
// Answer business questions using verified database records.
router.post("/business-query", async (req, res) => {
    const parsed = requestSchema.safeParse(req.body);

    if (!parsed.success) {
        return res.status(400).json({
            success: false,
            error: "Invalid assistant request"
        });
    }

    try {
        const intent = await understandBusinessQuery(
            parsed.data.text,
            parsed.data.language
        );

        if (intent.clarificationQuestion) {
            return res.json({
                success: true,
                needsClarification: true,
                answer: intent.clarificationQuestion
            });
        }

        let answer = "";

        if (intent.intent === "customer_balance") {
            if (!intent.customerName) {
                return res.json({
                    success: true,
                    needsClarification: true,
                    answer: "Which customer's balance would you like to know?"
                });
            }

            const customers = db.prepare(`
                SELECT id, name FROM customers
            `).all() as Customer[];

            let customer = customers.find(
                c => c.name.trim().toLowerCase() ===
                    intent.customerName!.trim().toLowerCase()
            );

            if (!customer) {
                const matchedName = await resolveCustomerName(
                    intent.customerName,
                    customers.map(c => c.name)
                );

                customer = customers.find(c => c.name === matchedName);
            }

            if (!customer) {
                return res.status(404).json({
                    success: false,
                    answer: "I couldn't identify that customer."
                });
            }

            const balance = db.prepare(`
                SELECT
                    COALESCE((
                        SELECT SUM(total_amount)
                        FROM transactions
                        WHERE customer_id = ?
                        AND transaction_type = 'sale'
                    ), 0)
                    -
                    COALESCE((
                        SELECT SUM(amount)
                        FROM payments
                        WHERE customer_id = ?
                    ), 0) AS balance
            `).get(customer.id, customer.id) as { balance: number };

            answer = formatBalanceAnswer(
                customer.name,
                Number(balance.balance),
                intent.language
            );
        }

        else if (intent.intent === "product_stock") {
            if (!intent.productName) {
                return res.json({
                    success: true,
                    needsClarification: true,
                    answer: "Which product's stock would you like to check?"
                });
            }

            const products = db.prepare(`
                SELECT id, name, unit, stock_quantity
                FROM products
            `).all() as Product[];

            let product = products.find(
                p => p.name.trim().toLowerCase() ===
                    intent.productName!.trim().toLowerCase()
            );

            if (!product) {
                const matchedName = await resolveProductName(
                    intent.productName,
                    products.map(p => p.name)
                );

                product = products.find(p => p.name === matchedName);
            }

            if (!product) {
                return res.status(404).json({
                    success: false,
                    answer: "I couldn't identify that product in your inventory."
                });
            }

            answer = `${product.name}: ${product.stock_quantity} ${product.unit} available in stock.`;
        }

        else if (intent.intent === "today_sales") {
            const result = db.prepare(`
                SELECT COALESCE(SUM(total_amount), 0) AS total
                FROM transactions
                WHERE transaction_type = 'sale'
                AND date(created_at, '+5 hours', '+30 minutes')
                    = date('now', '+5 hours', '+30 minutes')
            `).get() as { total: number };

            answer = `Today's total sales are ₹${Number(result.total.toFixed(2))}.`;
        }

        else if (intent.intent === "today_payments") {
            const result = db.prepare(`
                SELECT COALESCE(SUM(amount), 0) AS total
                FROM payments
                WHERE date(created_at, '+5 hours', '+30 minutes')
                    = date('now', '+5 hours', '+30 minutes')
            `).get() as { total: number };

            answer = `Today's payments received are ₹${Number(result.total.toFixed(2))}.`;
        }

        else if (intent.intent === "low_stock") {
            const products = db.prepare(`
                SELECT name, stock_quantity, unit
                FROM products
                WHERE stock_quantity <= 5
                ORDER BY stock_quantity ASC
            `).all() as {
                name: string;
                stock_quantity: number;
                unit: string;
            }[];

            answer = products.length
                ? `Products with 5 or fewer units remaining: ${products.map(p =>
                    `${p.name}: ${p.stock_quantity} ${p.unit}`
                ).join(", ")
                }.`
                : "No products currently have 5 or fewer units in stock.";
        }

        else if (intent.intent === "customer_history") {
            if (!intent.customerName) {
                return res.json({
                    success: true,
                    needsClarification: true,
                    answer: "Whose purchase history would you like to know?"
                });
            }

            const customers = db.prepare(`
        SELECT id, name FROM customers
    `).all() as Customer[];

            let customer = customers.find(
                c => c.name.trim().toLowerCase() ===
                    intent.customerName!.trim().toLowerCase()
            );

            if (!customer) {
                const matchedName = await resolveCustomerName(
                    intent.customerName,
                    customers.map(c => c.name)
                );

                customer = customers.find(c => c.name === matchedName);
            }

            if (!customer) {
                return res.status(404).json({
                    success: false,
                    answer: "I couldn't identify that customer."
                });
            }

            const history = db.prepare(`
        SELECT
            t.id,
            t.total_amount,
            t.payment_status,
            t.created_at,
            GROUP_CONCAT(
                p.name || ' (' || ti.quantity || ' ' || p.unit || ')',
                ', '
            ) AS items,
            COALESCE((
                SELECT SUM(pay.amount)
                FROM payments pay
                WHERE pay.transaction_id = t.id
            ), 0) AS amount_paid
        FROM transactions t
        LEFT JOIN transaction_items ti
            ON ti.transaction_id = t.id
        LEFT JOIN products p
            ON p.id = ti.product_id
        WHERE t.customer_id = ?
          AND t.transaction_type = 'sale'
        GROUP BY t.id
        ORDER BY t.created_at DESC
        LIMIT 10
    `).all(customer.id) as {
                id: string;
                total_amount: number;
                payment_status: string;
                created_at: string;
                items: string | null;
                amount_paid: number;
            }[];

            if (history.length === 0) {
                answer = `${customer.name} has no recorded purchases yet.`;
            } else {
                answer = `${customer.name}'s recent purchases: ` +
                    history.map((sale, index) =>
                        `Purchase ${index + 1}: ${sale.items || "No item details"}, total ₹${sale.total_amount}, paid ₹${sale.amount_paid}, status ${sale.payment_status}`
                    ).join(". ");
            }
        }
        else {
            return res.json({
                success: true,
                answer: "I couldn't understand that business question. Please try again."
            });
        }

        return res.json({
            success: true,
            intent: intent.intent,
            language: intent.language,
            answer
        });

    } catch (error) {
        console.error("Business query failed:", error);

        return res.status(503).json({
            success: false,
            error: "Unable to answer the business question right now."
        });
    }
});
// Add this route inside the EXISTING server/src/routes/assistant.ts file.
// Do not replace the file or change the existing routes.

router.post("/live-token", async (_req, res) => {
    try {
        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey) {
            return res.status(503).json({ success: false, error: "Gemini API key is not configured." });
        }

        const { GoogleGenAI, Modality, Type } = await import("@google/genai");
        const ai = new GoogleGenAI({ apiKey, apiVersion: "v1alpha" });
        const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
        const token = await ai.authTokens.create({
            config: {
                uses: 1,
                expireTime: expiresAt.toISOString(),
                newSessionExpireTime: new Date(Date.now() + 60 * 1000).toISOString(),
                liveConnectConstraints: {
                    model: "models/gemini-2.5-flash-native-audio-preview-12-2025",
                    config: {
                        responseModalities: [Modality.AUDIO],
                        tools: [
                            {
                                functionDeclarations: [
                                    {
                                        name: "lookup_business_data",
                                        description:
                                            "Look up verified BolHisab business information, including customer balances, customer purchase history, today's sales, today's payments, product stock and low-stock products. Use this whenever the user asks a business-data question. Never guess.",
                                        parameters: {
                                            type: Type.OBJECT,
                                            properties: {
                                                text: {
                                                    type: Type.STRING,
                                                    description: "The user's original business question."
                                                }
                                            },
                                            required: ["text"]
                                        }
                                    }
                                ]
                            }
                        ],
                        systemInstruction: {
                            parts: [{
                                text: `You are AIRA, the multilingual business assistant inside BolHisab.
Understand Telugu, Hindi, Kannada, English and mixed speech.
Reply naturally in the language used by the shopkeeper.
For questions about customer balances, sales, payments, purchase history or inventory, ALWAYS call lookup_business_data.
Speak only using the verified information returned by the tool.
If information is missing, ask a clarification question.
Never invent business figures.
You have READ-ONLY business access. Never create, update or delete transactions.`
                            }]
                        }
                    }
                }
            }
        });

        if (!token.name) {
            return res.status(502).json({ success: false, error: "Gemini did not return a live session token." });
        }
        return res.json({ success: true, token: token.name });
    } catch (error) {
        console.error("AIRA live token error:", error);
        return res.status(503).json({ success: false, error: "Could not start AIRA Live. Check Gemini Live API access and quota." });
    }
});

export default router;
