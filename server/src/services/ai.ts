
import { z } from "zod";

const extractionSchema = z.object({
    intent: z.enum([
        "record_sale",
        "record_payment",
        "customer_balance",
        "customer_history",
        "save_memory",
        "unknown"
    ]),
    language: z.enum([
        "Hindi",
        "English",
        "Telugu",
        "Kannada",
        "Mixed",
        "Unknown"
    ]),
    customerName: z.string().nullable(),
    items: z.array(
        z.object({
            productName: z.string(),
            quantity: z.number().positive(),
            unit: z.enum([
                "kg",
                "g",
                "litre",
                "ml",
                "piece",
                "packet",
                "dozen"
            ]).nullable()
        })
    ),
    amountPaid: z.number().nonnegative().nullable(),
    paymentMethod: z.enum(["cash", "upi", "bank"]).nullable(),
    memorySummary: z.string().nullable(),
    needsClarification: z.boolean(),
    clarificationQuestion: z.string().nullable(),
    spokenResponse: z.string()
});

export type BusinessIntent = z.infer<typeof extractionSchema>;

const model =
    process.env.GEMINI_MODEL || "gemini-3.8-flash";

export async function understandBusinessText(
    text: string,
    preferredLanguage: string = "auto"
): Promise<{
    mode: "gemini" | "fallback";
    result: BusinessIntent;
}> {
    const input = text.trim();

    if (!input) {
        throw new Error("EMPTY_INPUT");
    }

    // Honest fallback when no API key is configured.
    if (!process.env.GEMINI_API_KEY) {
        return {
            mode: "fallback",
            result: {
                intent: "unknown",
                language: "Unknown",
                customerName: null,
                items: [],
                amountPaid: null,
                paymentMethod: null,
                memorySummary: null,
                needsClarification: true,
                clarificationQuestion:
                    "AI is not configured. Please configure a Gemini API key.",
                spokenResponse:
                    "The AI assistant is currently unavailable."
            }

        };
    }
    const { GoogleGenAI, Type } = await import("@google/genai");
    const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY
    });

    let response: Awaited<
        ReturnType<typeof ai.models.generateContent>
    > | undefined;

    const maxAttempts = 3;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            response = await ai.models.generateContent({
                model,
                contents: input,
                config: {
                    systemInstruction: `
                You are BolHisab, a business assistant for Indian kirana shops.

Understand natural English, Hindi, Telugu and Kannada.
Support code-switching and mixed-language sentences.
LANGUAGE RULES:
1. Preferred response language: ${preferredLanguage}.
2. If preferred language is English, respond in English.
3. If Hindi, respond in Hindi using Devanagari script.
4. If Telugu, respond in Telugu script.
5. If Kannada, respond in Kannada script.
6. If auto, detect the actual language of the input and respond in that language.
7. Never respond in Hindi when the input is English.
8. The language field must match the language of spokenResponse.
9. For mixed-language input under auto, use the dominant language.

Extract the shopkeeper's intent into the required JSON structure.

Rules:
1. Never invent customer names, products, quantities or amounts.
2. A payment promise is NOT a payment received.
3. Only actual money received is a payment.
4. An order request is not automatically a completed sale.
5. Do not assume missing quantities or amounts.
6. Ask for clarification when important information is missing.
7. Use customer_balance for balance questions.
8. Use customer_history for past purchase or conversation questions.
9. Use save_memory for relevant business information.
10. Do not execute financial operations.
11. Never say a transaction was recorded, saved, completed or successful. The AI only understands requests; the backend executes transactions separately.
12. Preserve the meaning of Hindi and mixed-language expressions.
13. For financial actions, spokenResponse must briefly summarize the proposed action and ask for confirmation before execution.
14. Understand English, Hindi, Telugu and Kannada,
including sentences that mix these languages.
15. Normalize all extracted product units into these
canonical English values:
kg, g, litre, ml, piece, packet, dozen.
16. Never return a regional-language unit name.
Always return its canonical unit.
17. Preserve the numerical quantity exactly as spoken.
Do not silently convert 500 grams into 0.5 kg.
18. If the unit is missing or ambiguous, return null
and request clarification.
                `,
                    responseMimeType: "application/json",
                    responseJsonSchema: {
                        type: Type.OBJECT,
                        properties: {
                            intent: {
                                type: Type.STRING,
                                enum: [
                                    "record_sale",
                                    "record_payment",
                                    "customer_balance",
                                    "customer_history",
                                    "save_memory",
                                    "unknown"
                                ]
                            },
                            language: {
                                type: Type.STRING,
                                enum: [
                                    "Hindi",
                                    "English",
                                    "Telugu",
                                    "Kannada",
                                    "Mixed",
                                    "Unknown"
                                ]
                            },
                            customerName: {
                                type: Type.STRING,
                                nullable: true
                            },
                            items: {
                                type: Type.ARRAY,
                                items: {
                                    type: Type.OBJECT,
                                    properties: {
                                        productName: { type: Type.STRING },
                                        quantity: { type: Type.NUMBER },
                                        unit: {
                                            type: Type.STRING,
                                            nullable: true,
                                            enum: [
                                                "kg",
                                                "g",
                                                "litre",
                                                "ml",
                                                "piece",
                                                "packet",
                                                "dozen"
                                            ],
                                            description:
                                                "Canonical unit only: kg, g, litre, ml, piece, packet, dozen. Return null if the unit is not stated or is ambiguous."
                                        }
                                    },
                                    required: ["productName", "quantity", "unit"]
                                }
                            },
                            amountPaid: {
                                type: Type.NUMBER,
                                nullable: true
                            },
                            paymentMethod: {
                                type: Type.STRING,
                                nullable: true,
                                enum: ["cash", "upi", "bank"]
                            },
                            memorySummary: {
                                type: Type.STRING,
                                nullable: true
                            },
                            needsClarification: { type: Type.BOOLEAN },
                            clarificationQuestion: {
                                type: Type.STRING,
                                nullable: true
                            },
                            spokenResponse: { type: Type.STRING }
                        },
                        required: [
                            "intent",
                            "language",
                            "customerName",
                            "items",
                            "amountPaid",
                            "paymentMethod",
                            "memorySummary",
                            "needsClarification",
                            "clarificationQuestion",
                            "spokenResponse"
                        ]

                    }
                }
            });

            break;
        } catch (error) {
            const apiError = error as {
                status?: number;
                code?: number;
            };

            const status = apiError.status ?? apiError.code;

            const retryable = [429, 500, 502, 503, 504].includes(
                Number(status)
            );

            if (!retryable || attempt === maxAttempts) {
                throw error;
            }

            const delay = 1000 * Math.pow(2, attempt - 1);

            console.warn(
                `Gemini request failed (${status}). Retrying in ${delay}ms. Attempt ${attempt}/${maxAttempts}.`
            );

            await new Promise(resolve => setTimeout(resolve, delay));
        }
    }
    if (!response) {
        throw new Error("GEMINI_REQUEST_FAILED");
    }

    if (!response.text) {
        throw new Error("EMPTY_AI_RESPONSE");
    }

    const parsed = JSON.parse(response.text);
    const validated = extractionSchema.parse(parsed);

    return {
        mode: "gemini",
        result: validated
    };
}

const businessQuerySchema = z.object({
    intent: z.enum([
        "customer_balance",
        "customer_history",
        "product_stock",
        "low_stock",
        "today_sales",
        "today_payments",
        "unknown"
    ]),
    language: z.enum([
        "Hindi",
        "English",
        "Telugu",
        "Kannada",
        "Mixed",
        "Unknown"
    ]),
    customerName: z.string().nullable(),
    productName: z.string().nullable(),
    clarificationQuestion: z.string().nullable()
});

export type BusinessQueryIntent = z.infer<
    typeof businessQuerySchema
>;

export async function understandBusinessQuery(
    text: string,
    preferredLanguage: string = "auto"
): Promise<BusinessQueryIntent> {
    const input = text.trim();

    if (!input) {
        throw new Error("EMPTY_INPUT");
    }

    if (!process.env.GEMINI_API_KEY) {
        throw new Error("AI_NOT_CONFIGURED");
    }

    const { GoogleGenAI, Type } = await import("@google/genai");

    const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY
    });

    const response = await ai.models.generateContent({
        model,
        contents: input,
        config: {
            systemInstruction: `
You are BolHisab's business-query intent classifier.

Understand English, Hindi, Telugu, Kannada and mixed-language speech.

Preferred language: ${preferredLanguage}.

Identify exactly one intent:

- customer_balance: outstanding amount owed by a customer.
- customer_history: previous sales or purchase history of a customer.
- product_stock: current stock of a specific product.
- low_stock: products with low or zero stock.
- today_sales: total sales for today.
- today_payments: total payments received today.
- unknown: unrelated or unclear business question.

Rules:
1. Extract customer and product names exactly as spoken.
2. Never invent names or entities.
3. Return null when a name is not mentioned.
4. Do not calculate balances or invent financial values.
5. Do not generate SQL or execute actions.
6. Ask for clarification if the question is ambiguous.
7. Detect the actual language of the input.
8. Return only structured JSON.
            `,
            responseMimeType: "application/json",
            responseJsonSchema: {
                type: Type.OBJECT,
                properties: {
                    intent: {
                        type: Type.STRING,
                        enum: [
                            "customer_balance",
                            "customer_history",
                            "product_stock",
                            "low_stock",
                            "today_sales",
                            "today_payments",
                            "unknown"
                        ]
                    },
                    language: {
                        type: Type.STRING,
                        enum: [
                            "Hindi",
                            "English",
                            "Telugu",
                            "Kannada",
                            "Mixed",
                            "Unknown"
                        ]
                    },
                    customerName: {
                        type: Type.STRING,
                        nullable: true
                    },
                    productName: {
                        type: Type.STRING,
                        nullable: true
                    },
                    clarificationQuestion: {
                        type: Type.STRING,
                        nullable: true
                    }
                },
                required: [
                    "intent",
                    "language",
                    "customerName",
                    "productName",
                    "clarificationQuestion"
                ]
            }
        }
    });

    if (!response.text) {
        throw new Error("EMPTY_AI_RESPONSE");
    }

    return businessQuerySchema.parse(
        JSON.parse(response.text)
    );
}

export async function resolveCustomerName(
    spokenName: string,
    candidateNames: string[]
): Promise<string | null> {
    if (!spokenName.trim() || candidateNames.length === 0) {
        return null;
    }

    const { GoogleGenAI, Type } = await import("@google/genai");

    if (!process.env.GEMINI_API_KEY) {
        return null;
    }

    const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY
    });

    const response = await ai.models.generateContent({
        model,
        contents: JSON.stringify({
            spokenName,
            registeredCustomers: candidateNames
        }),
        config: {
            systemInstruction: `
You are a customer-name matching assistant for BolHisab.

The shopkeeper may speak Hindi, Telugu, Kannada,
English, or a mixture of these languages.

Your task is to match a spoken customer name
to an existing registered customer name.

Rules:
1. Match names by pronunciation and transliteration.
2. Hindi or Telugu script may represent an English-stored name.
3. Never invent a customer.
4. Return only a name from registeredCustomers.
5. If multiple names sound similar, return null.
6. If uncertain, return null.
7. Do not match based on unrelated semantic similarity.
      `,
            responseMimeType: "application/json",
            responseJsonSchema: {
                type: Type.OBJECT,
                properties: {
                    matchedName: {
                        type: Type.STRING,
                        nullable: true
                    }
                },
                required: ["matchedName"]
            }
        }
    });

    if (!response.text) {
        return null;
    }

    const result = JSON.parse(response.text);

    if (
        typeof result.matchedName !== "string" ||
        !candidateNames.includes(result.matchedName)
    ) {
        return null;
    }

    return result.matchedName;
}


export async function resolveProductName(
    spokenProductName: string,
    candidateProducts: string[]
): Promise<string | null> {
    if (!spokenProductName.trim() || candidateProducts.length === 0) {
        return null;
    }

    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
        return null;
    }

    const { GoogleGenAI, Type } = await import("@google/genai");

    const ai = new GoogleGenAI({ apiKey });

    const response = await ai.models.generateContent({
        model,
        contents: JSON.stringify({
            spokenProductName,
            availableInventoryProducts: candidateProducts
        }),
        config: {
            systemInstruction: `
You are a multilingual inventory product matching assistant for BolHisab.

The shopkeeper may speak English, Hindi, Telugu, Kannada,
or mix multiple languages in one sentence.

Your task is to identify which registered inventory product
matches the spoken product name.

Rules:
1. Understand the meaning of the spoken product name.
2. Recognize translations, common regional names and transliterations.
3. Match only products present in availableInventoryProducts.
4. Never invent a product.
5. Do not match unrelated products.
6. If multiple products could match, return null.
7. If uncertain, return null.
8. Return the exact registered product name, preserving its spelling.
`,
            responseMimeType: "application/json",
            responseJsonSchema: {
                type: Type.OBJECT,
                properties: {
                    matchedProduct: {
                        type: Type.STRING,
                        nullable: true
                    }
                },
                required: ["matchedProduct"]
            }
        }
    });

    if (!response.text) {
        return null;
    }

    try {
        const result = JSON.parse(response.text);

        if (typeof result.matchedProduct !== "string") {
            return null;
        }

        const matched = candidateProducts.find(
            product =>
                product.toLowerCase() ===
                result.matchedProduct.trim().toLowerCase()
        );

        return matched || null;
    } catch {
        return null;
    }
}

export async function transcribeAudio(
    audio: Buffer,
    mimeType: string,
    language: string = "auto"
): Promise<string> {
    if (!audio || audio.length === 0) {
        throw new Error("Audio file is empty.");
    }

    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
        throw new Error("Gemini API key is not configured.");
    }

    const { GoogleGenAI } = await import("@google/genai");
    const ai = new GoogleGenAI({
        apiKey,
        apiVersion: "v1beta"
    });

    // Upload the recorded audio to Google's Files API.
    const audioBlob = new Blob(
        [new Uint8Array(audio)],
        { type: mimeType }
    );

    const uploadedFile = await ai.files.upload({
        file: audioBlob,
        config: {
            mimeType,
            displayName: "bolhisab-voice-recording"
        }
    });

    if (!uploadedFile.uri || !uploadedFile.mimeType) {
        throw new Error("Audio upload did not return a valid file URI.");
    }

    // Use Gemini 3.5 Transcribe through the Interactions API.
    const interaction = await ai.interactions.create({
        model: "gemini-3.5-transcribe",
        input: [
            {
                type: "audio",
                uri: uploadedFile.uri,
                mime_type: uploadedFile.mimeType
            }
        ],
        generation_config: {
            transcription_config: {
                language_codes:
                    language === "auto" ? ["en-IN", "hi-IN", "te-IN", "kn-IN"] : [language]
            }
        }
    });

    const transcript = interaction.output_text?.trim();

    if (!transcript) {
        throw new Error("Gemini returned an empty transcription.");
    }

    return transcript;
}
export async function generateSpeech(
    message: string,
    language: string
): Promise<{ audioBase64: string; mimeType: string }> {
    if (!message.trim()) {
        throw new Error("EMPTY_SPEECH_TEXT");
    }

    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
        throw new Error("Gemini API key is not configured.");
    }

    const { GoogleGenAI } = await import("@google/genai");

    const ai = new GoogleGenAI({
        apiKey,
        apiVersion: "v1beta"
    });

    const languageNames: Record<string, string> = {
        English: "English",
        Hindi: "Hindi",
        Telugu: "Telugu",
        Kannada: "Kannada",
        Mixed: "Mixed language",
        Unknown: "the language of the supplied text",
        "en-IN": "English",
        "hi-IN": "Hindi",
        "te-IN": "Telugu",
        "kn-IN": "Kannada",
        auto: "the language of the supplied text"
    };

    const targetLanguage =
        languageNames[language] || "the language of the supplied text";

    const interaction = await ai.interactions.create({
        model: "gemini-3.8-flash-tts",
        input: [{
            type: "user_input",
            content: [{
                type: "text",
                text: message,
                annotations: [{
                    type: "speech_metadata",
                    style: `Natural, clear, friendly Indian ${targetLanguage} speech.`
                }]
            }]
        }],
        response_format: {
            type: "audio"
        },
        generation_config: {
            speech_config: [
                { voice: "Kore" }
            ]
        }
    });

    const audioBase64 = interaction.output_audio?.data;

    if (!audioBase64) {
        throw new Error("GEMINI_TTS_RETURNED_NO_AUDIO");
    }

    return {
        audioBase64,
        mimeType: interaction.output_audio?.mime_type || "audio/wav"
    };
}