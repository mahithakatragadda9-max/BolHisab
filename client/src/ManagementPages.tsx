
import { useEffect, useState } from "react";
import { translate, type DashboardLanguage } from "./translations";

export type ManagementPage =
    | "overview"
    | "customers"
    | "ledger"
    | "inventory"
    | "settings";

import { API_BASE } from "./api";

type Customer = {
    id: string;
    name: string;
    phone: string | null;
    notes?: string | null;
    created_at?: string;
};

type Product = {
    id: string;
    name: string;
    unit: string;
    sellingPrice: number;
    costPrice: number | null;
    stockQuantity: number;
};

type LedgerTransaction = {
    id: string;
    totalAmount: number;
    paymentStatus: string;
    notes: string | null;
    createdAt: string;
    amountPaid: number;
};

type LedgerData = {
    customer: {
        id: string;
        name: string;
        phone: string | null;
    };
    summary: {
        totalSales: number;
        totalPayments: number;
        outstanding: number;
    };
    transactions: LedgerTransaction[];
};

async function apiRequest<T>(
    path: string,
    options?: RequestInit
): Promise<T> {
    const response = await fetch(`${API_BASE}${path}`, {
        ...options,
        headers: {
            ...(options?.body ? { "Content-Type": "application/json" } : {}),
            ...options?.headers,
        },
    });

    const data: unknown = await response.json().catch(() => ({}));

    if (!response.ok) {
        const message =
            typeof data === "object" &&
                data !== null &&
                "error" in data &&
                typeof data.error === "string"
                ? data.error
                : `Request failed (${response.status})`;

        throw new Error(message);
    }

    return data as T;
}

function money(value: number) {
    return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 2,
    }).format(value);
}

function CustomersPage({ language }: { language: DashboardLanguage }) {
    const t = (value: string) => translate(language, value);
    const [customers, setCustomers] = useState<Customer[]>([]);
    const [search, setSearch] = useState("");
    const [name, setName] = useState("");
    const [phone, setPhone] = useState("");
    const [notes, setNotes] = useState("");
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");

    async function loadCustomers() {
        setLoading(true);
        setError("");

        try {
            const data = await apiRequest<{ customers: Customer[] }>(
                `/api/customers?search=${encodeURIComponent(search)}`
            );
            setCustomers(data.customers);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Could not load customers.");
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        void loadCustomers();
    }, [search]);

    async function addCustomer(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();

        if (!name.trim()) return;

        setSaving(true);
        setError("");
        setSuccess("");

        try {
            await apiRequest("/api/customers", {
                method: "POST",
                body: JSON.stringify({
                    name: name.trim(),
                    ...(phone.trim() ? { phone: phone.trim() } : {}),
                    ...(notes.trim() ? { notes: notes.trim() } : {}),
                }),
            });

            setName("");
            setPhone("");
            setNotes("");
            setSuccess("Customer added successfully.");
            await loadCustomers();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Could not add customer.");
        } finally {
            setSaving(false);
        }
    }

    return (
        <section className="manage-page">
            <div className="manage-heading">
                <div>
                    <span className="manage-eyebrow">{t("CUSTOMER MANAGEMENT")}</span>
                    <h1>{t("Customers")}</h1>
                    <p>{t("Register and search your shop customers.")}</p>
                </div>
                <span className="manage-count">{customers.length} customers</span>
            </div>

            <div className="manage-grid">
                <form className="manage-card" onSubmit={addCustomer}>
                    <h2>{t("Add customer")}</h2>
                    <p>{t("Save a customer profile in your business records.")}</p>

                    <label htmlFor="customer-name">{t("Customer name *")}</label>
                    <input
                        id="customer-name"
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        placeholder="E.g. Ramesh"
                        maxLength={100}
                        required
                    />

                    <label htmlFor="customer-phone">{t("Phone number")}</label>
                    <input
                        id="customer-phone"
                        value={phone}
                        onChange={(event) => setPhone(event.target.value)}
                        placeholder="Optional phone number"
                        maxLength={20}
                    />

                    <label htmlFor="customer-notes">{t("Notes")}</label>
                    <textarea
                        id="customer-notes"
                        value={notes}
                        onChange={(event) => setNotes(event.target.value)}
                        placeholder="Optional customer notes"
                        maxLength={500}
                        rows={3}
                    />

                    <button className="manage-primary" type="submit" disabled={saving}>
                        {saving ? "Saving..." : "Add customer"}
                    </button>
                </form>

                <div className="manage-card">
                    <h2>{t("Customer directory")}</h2>
                    <p>{t("Search by customer name or phone number.")}</p>

                    <input
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder="Search customers..."
                        aria-label="Search customers"
                    />

                    {loading ? (
                        <p className="manage-muted">{t("Loading customers...")}</p>
                    ) : customers.length === 0 ? (
                        <p className="manage-empty">{t("No customers found. Add your first customer.")}</p>
                    ) : (
                        <div className="manage-list">
                            {customers.map((customer) => (
                                <div className="manage-list-item" key={customer.id}>
                                    <div className="manage-avatar">
                                        {customer.name.charAt(0).toUpperCase()}
                                    </div>
                                    <div className="manage-list-main">
                                        <strong>{customer.name}</strong>
                                        <span>{customer.phone || "No phone number"}</span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {error && <p className="manage-error">{error}</p>}
            {success && <p className="manage-success">{success}</p>}
        </section>
    );
}

function InventoryPage({ language }: { language: DashboardLanguage }) {
    const t = (value: string) => translate(language, value);
    const [products, setProducts] = useState<Product[]>([]);
    const [search, setSearch] = useState("");
    const [name, setName] = useState("");
    const [unit, setUnit] = useState("kg");
    const [sellingPrice, setSellingPrice] = useState("");
    const [costPrice, setCostPrice] = useState("");
    const [stockQuantity, setStockQuantity] = useState("");
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");

    async function loadProducts() {
        setLoading(true);
        setError("");

        try {
            const data = await apiRequest<{ products: Product[] }>(
                `/api/products?search=${encodeURIComponent(search)}`
            );
            setProducts(data.products);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Could not load inventory.");
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        void loadProducts();
    }, [search]);

    async function addProduct(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();

        const price = Number(sellingPrice);
        const cost = costPrice.trim() ? Number(costPrice) : undefined;
        const stock = Number(stockQuantity);

        if (
            !name.trim() ||
            !unit.trim() ||
            !Number.isFinite(price) ||
            price < 0 ||
            (cost !== undefined && (!Number.isFinite(cost) || cost < 0)) ||
            !Number.isFinite(stock) ||
            stock < 0
        ) {
            setError("Enter valid product details and non-negative amounts.");
            return;
        }

        setSaving(true);
        setError("");
        setSuccess("");

        try {
            await apiRequest("/api/products", {
                method: "POST",
                body: JSON.stringify({
                    name: name.trim(),
                    unit: unit.trim(),
                    sellingPrice: price,
                    ...(cost !== undefined ? { costPrice: cost } : {}),
                    stockQuantity: stock,
                }),
            });

            setName("");
            setUnit("kg");
            setSellingPrice("");
            setCostPrice("");
            setStockQuantity("");
            setSuccess("Product added successfully.");
            await loadProducts();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Could not add product.");
        } finally {
            setSaving(false);
        }
    }

    return (
        <section className="manage-page">
            <div className="manage-heading">
                <div>
                    <span className="manage-eyebrow">{t("STOCK MANAGEMENT")}</span>
                    <h1>{t("Inventory")}</h1>
                    <p>{t("Maintain product prices and available stock.")}</p>
                </div>
                <span className="manage-count">{products.length} products</span>
            </div>

            <div className="manage-grid">
                <form className="manage-card" onSubmit={addProduct}>
                    <h2>{t("Add product")}</h2>
                    <p>{t("Enter the product details used for sale calculations.")}</p>

                    <label htmlFor="product-name">{t("Product name *")}</label>
                    <input
                        id="product-name"
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        placeholder="E.g. Rice"
                        maxLength={100}
                        required
                    />

                    <label htmlFor="product-unit">{t("Unit *")}</label>
                    <select
                        id="product-unit"
                        value={unit}
                        onChange={(event) => setUnit(event.target.value)}
                    >
                        <option value="kg">{t("Kilogram (kg)")}</option>
                        <option value="g">{t("Gram (g)")}</option>
                        <option value="litre">{t("Litre")}</option>
                        <option value="piece">{t("Piece")}</option>
                        <option value="packet">{t("Packet")}</option>
                        <option value="dozen">{t("Dozen")}</option>
                    </select>

                    <label htmlFor="selling-price">{t("Selling price (₹) *")}</label>
                    <input
                        id="selling-price"
                        type="number"
                        min="0"
                        step="0.01"
                        value={sellingPrice}
                        onChange={(event) => setSellingPrice(event.target.value)}
                        required
                    />

                    <label htmlFor="cost-price">{t("Cost price (₹)")}</label>
                    <input
                        id="cost-price"
                        type="number"
                        min="0"
                        step="0.01"
                        value={costPrice}
                        onChange={(event) => setCostPrice(event.target.value)}
                        placeholder="Optional"
                    />

                    <label htmlFor="stock-quantity">{t("Opening stock *")}</label>
                    <input
                        id="stock-quantity"
                        type="number"
                        min="0"
                        step="0.01"
                        value={stockQuantity}
                        onChange={(event) => setStockQuantity(event.target.value)}
                        required
                    />

                    <button className="manage-primary" type="submit" disabled={saving}>
                        {saving ? "Saving..." : "Add product"}
                    </button>
                </form>

                <div className="manage-card">
                    <h2>{t("Product inventory")}</h2>
                    <p>{t("Search products and check available stock.")}</p>

                    <input
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder="Search products..."
                        aria-label="Search products"
                    />

                    {loading ? (
                        <p className="manage-muted">{t("Loading products...")}</p>
                    ) : products.length === 0 ? (
                        <p className="manage-empty">{t("No products found. Add your first product.")}</p>
                    ) : (
                        <div className="manage-list">
                            {products.map((product) => (
                                <div className="manage-product-item" key={product.id}>
                                    <div>
                                        <strong>{product.name}</strong>
                                        <span>
                                            {money(product.sellingPrice)} / {product.unit}
                                        </span>
                                    </div>
                                    <div className="manage-stock">
                                        <strong>{product.stockQuantity}</strong>
                                        <span>{product.unit} in stock</span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {error && <p className="manage-error">{error}</p>}
            {success && <p className="manage-success">{success}</p>}
        </section>
    );
}

function LedgerPage({ language }: { language: DashboardLanguage }) {
    const t = (value: string) => translate(language, value);
    const [customers, setCustomers] = useState<Customer[]>([]);
    const [customerId, setCustomerId] = useState("");
    const [ledger, setLedger] = useState<LedgerData | null>(null);
    const [transactionId, setTransactionId] = useState("");
    const [amount, setAmount] = useState("");
    const [paymentMethod, setPaymentMethod] = useState("cash");
    const [loadingCustomers, setLoadingCustomers] = useState(true);
    const [loadingLedger, setLoadingLedger] = useState(false);
    const [savingPayment, setSavingPayment] = useState(false);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");

    useEffect(() => {
        async function loadCustomers() {
            try {
                const data = await apiRequest<{ customers: Customer[] }>("/api/customers");
                setCustomers(data.customers);
                if (data.customers.length > 0) {
                    setCustomerId(data.customers[0].id);
                }
            } catch (err) {
                setError(err instanceof Error ? err.message : "Could not load customers.");
            } finally {
                setLoadingCustomers(false);
            }
        }

        void loadCustomers();
    }, []);

    useEffect(() => {
        if (!customerId) {
            setLedger(null);
            return;
        }

        let cancelled = false;

        async function loadLedger() {
            setLoadingLedger(true);
            setError("");
            setSuccess("");

            try {
                const data = await apiRequest<LedgerData>(
                    `/api/customers/${encodeURIComponent(customerId)}/ledger`
                );

                if (!cancelled) {
                    setLedger(data);
                    setTransactionId(data.transactions[0]?.id || "");
                }
            } catch (err) {
                if (!cancelled) {
                    setError(err instanceof Error ? err.message : "Could not load ledger.");
                    setLedger(null);
                }
            } finally {
                if (!cancelled) setLoadingLedger(false);
            }
        }

        void loadLedger();

        return () => {
            cancelled = true;
        };
    }, [customerId]);

    async function recordPayment(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();

        const paymentAmount = Number(amount);

        if (!transactionId || !Number.isFinite(paymentAmount) || paymentAmount <= 0) {
            setError("Choose a sale and enter a valid payment amount.");
            return;
        }

        setSavingPayment(true);
        setError("");
        setSuccess("");

        try {
            const result = await apiRequest<{
                message: string;
                amountReceived: number;
                outstanding: number;
            }>("/api/payments", {
                method: "POST",
                body: JSON.stringify({
                    transactionId,
                    amount: paymentAmount,
                    paymentMethod,
                }),
            });

            setAmount("");
            setSuccess(
                `Payment of ${money(result.amountReceived)} recorded. Remaining sale balance: ${money(result.outstanding)}.`
            );

            const updated = await apiRequest<LedgerData>(
                `/api/customers/${encodeURIComponent(customerId)}/ledger`
            );
            setLedger(updated);
            setTransactionId(
                updated.transactions.find((item) => item.id === transactionId)?.id ||
                updated.transactions[0]?.id ||
                ""
            );
        } catch (err) {
            setError(err instanceof Error ? err.message : "Could not record payment.");
        } finally {
            setSavingPayment(false);
        }
    }

    const selectedSale = ledger?.transactions.find(
        (item) => item.id === transactionId
    );
    const selectedOutstanding = selectedSale
        ? Math.max(0, selectedSale.totalAmount - selectedSale.amountPaid)
        : 0;

    return (
        <section className="manage-page">
            <div className="manage-heading">
                <div>
                    <span className="manage-eyebrow">{t("PAYMENTS & CUSTOMER DUES")}</span>
                    <h1>{t("Credit ledger")}</h1>
                    <p>{t("Review customer balances and record payments against sales.")}</p>
                </div>
            </div>

            <div className="manage-card ledger-selector">
                <label htmlFor="ledger-customer">{t("Select customer")}</label>
                <select
                    id="ledger-customer"
                    value={customerId}
                    onChange={(event) => setCustomerId(event.target.value)}
                    disabled={loadingCustomers || customers.length === 0}
                >
                    {customers.length === 0 && <option value="">{t("No customers available")}</option>}
                    {customers.map((customer) => (
                        <option key={customer.id} value={customer.id}>
                            {customer.name} {customer.phone ? `— ${customer.phone}` : ""}
                        </option>
                    ))}
                </select>
            </div>

            {loadingCustomers || loadingLedger ? (
                <div className="manage-card">
                    <p className="manage-muted">{t("Loading customer ledger...")}</p>
                </div>
            ) : ledger ? (
                <>
                    <div className="ledger-summary-grid">
                        <div className="manage-card ledger-stat">
                            <span>{t("Total sales")}</span>
                            <strong>{money(ledger.summary.totalSales)}</strong>
                        </div>
                        <div className="manage-card ledger-stat">
                            <span>{t("Total payments")}</span>
                            <strong>{money(ledger.summary.totalPayments)}</strong>
                        </div>
                        <div className="manage-card ledger-stat">
                            <span>{t("Outstanding")}</span>
                            <strong>{money(ledger.summary.outstanding)}</strong>
                        </div>
                    </div>

                    <div className="manage-grid">
                        <div className="manage-card">
                            <h2>{t("Sale history")}</h2>
                            <p>Transactions for {ledger.customer.name}.</p>

                            {ledger.transactions.length === 0 ? (
                                <p className="manage-empty">{t("No sales recorded for this customer.")}</p>
                            ) : (
                                <div className="manage-list">
                                    {ledger.transactions.map((sale) => (
                                        <div className="manage-product-item" key={sale.id}>
                                            <div>
                                                <strong>{money(sale.totalAmount)}</strong>
                                                <span>
                                                    {new Date(`${sale.createdAt.replace(" ", "T")}Z`).toLocaleString("en-IN")}
                                                </span>
                                                <span>
                                                    Paid {money(sale.amountPaid)} · {sale.paymentStatus}
                                                </span>
                                            </div>
                                            <div className="manage-stock">
                                                <strong>
                                                    {money(Math.max(0, sale.totalAmount - sale.amountPaid))}
                                                </strong>
                                                <span>{t("Balance")}</span>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        <form className="manage-card" onSubmit={recordPayment}>
                            <h2>{t("Record payment")}</h2>
                            <p>{t("Record money actually received from this customer.")}</p>

                            <label htmlFor="ledger-sale">{t("Sale transaction")}</label>
                            <select
                                id="ledger-sale"
                                value={transactionId}
                                onChange={(event) => setTransactionId(event.target.value)}
                                disabled={ledger.transactions.length === 0}
                            >
                                {ledger.transactions.length === 0 && (
                                    <option value="">{t("No sales available")}</option>
                                )}
                                {ledger.transactions.map((sale) => {
                                    const saleDate = new Date(
                                        `${sale.createdAt.replace(" ", "T")}Z`
                                    );

                                    const formattedDate = saleDate.toLocaleString("en-IN", {
                                        day: "2-digit",
                                        month: "short",
                                        hour: "2-digit",
                                        minute: "2-digit",
                                        hour12: true,
                                    });

                                    return (
                                        <option key={sale.id} value={sale.id}>
                                            {money(sale.totalAmount)} — {formattedDate} — Balance{" "}
                                            {money(Math.max(0, sale.totalAmount - sale.amountPaid))}
                                        </option>
                                    );
                                })}
                            </select>

                            <div className="manage-balance-note">
                                Outstanding on selected sale: <strong>{money(selectedOutstanding)}</strong>
                            </div>

                            <label htmlFor="payment-amount">{t("Amount received (₹)")}</label>
                            <input
                                id="payment-amount"
                                type="number"
                                min="0.01"
                                max={selectedOutstanding}
                                step="0.01"
                                value={amount}
                                onChange={(event) => setAmount(event.target.value)}
                                placeholder="Enter amount received"
                                disabled={!selectedSale || selectedOutstanding <= 0}
                                required
                            />

                            <label htmlFor="payment-method">{t("Payment method")}</label>
                            <select
                                id="payment-method"
                                value={paymentMethod}
                                onChange={(event) => setPaymentMethod(event.target.value)}
                            >
                                <option value="cash">{t("Cash")}</option>
                                <option value="upi">{t("UPI")}</option>
                                <option value="bank">{t("Bank transfer")}</option>
                            </select>

                            <button
                                className="manage-primary"
                                type="submit"
                                disabled={
                                    savingPayment ||
                                    !selectedSale ||
                                    selectedOutstanding <= 0
                                }
                            >
                                {savingPayment ? "Recording..." : "Record payment"}
                            </button>
                        </form>
                    </div>
                </>
            ) : (
                <div className="manage-card">
                    <p className="manage-empty">
                        Add a customer and record a sale before using the credit ledger.
                    </p>
                </div>
            )}

            {error && <p className="manage-error">{error}</p>}
            {success && <p className="manage-success">{success}</p>}
        </section>
    );
}

function SettingsPage({ language }: { language: DashboardLanguage }) {
    const t = (value: string) => translate(language, value);
    return (
        <section className="manage-page">
            <div className="manage-heading">
                <div>
                    <span className="manage-eyebrow">{t("WORKSPACE")}</span>
                    <h1>{t("Settings")}</h1>
                    <p>{t("BolHisab application information.")}</p>
                </div>
            </div>
            <div className="manage-card">
                <h2>{t("Application")}</h2>
                <p>{t("BolHisab — Voice-first bookkeeping for small retailers.")}</p>
                <p className="manage-muted">
                    The current prototype supports English and Hindi voice input,
                    transaction previews, explicit sale confirmation and SQLite
                    bookkeeping.
                </p>
            </div>
        </section>
    );
}

export default function ManagementPages({
    page,
    language,
}: {
    page: ManagementPage;
    language: DashboardLanguage;
}) {
    if (page === "customers") return <CustomersPage language={language} />;
    if (page === "inventory") return <InventoryPage language={language} />;
    if (page === "ledger") return <LedgerPage language={language} />;
    if (page === "settings") return <SettingsPage language={language} />;

    return null;
}
