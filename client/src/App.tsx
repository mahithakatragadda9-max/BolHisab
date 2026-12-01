
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  LayoutDashboard,
  Users,
  ReceiptText,
  Package,
  Settings,
  Search,
  Bell,
  Wallet,
  TrendingUp,
  Clock3,
  ArrowDownRight,
  Mic,
  Sparkles,
  ChevronRight,
  Plus,
  Send,
  X,
  LoaderCircle,
  AudioLines
} from "lucide-react";
import ManagementPages, {
  type ManagementPage,
} from "./ManagementPages";
import "./App.css";
import { translate, type DashboardLanguage } from "./translations";
import AiraLive from "./components/AiraLive";
import { API_BASE, apiUrl } from "./api";



type PreviewItem = {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
};

type SalePreview = {
  customerId: string;
  customerName: string;
  items: PreviewItem[];
  amountPaid: number;
  paymentMethod: "cash" | "upi" | "bank";
  totalAmount: number;
  balanceDue: number;
  paymentStatus: string;
};



type DashboardData = {
  customers: number;
  transactions: number;
  todaySales: number;
  outstandingCredit: number;
  paymentsReceived: number;
  recentTransactions: {
    id: string;
    customerName: string;
    type: string;
    amount: number;
    status: string;
    createdAt: string;
  }[];
};

const formatINR = (amount: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0
  }).format(amount);

const formatTransactionTime = (dateString: string) => {
  const date = new Date(`${dateString.replace(" ", "T")}Z`);

  if (Number.isNaN(date.getTime())) {
    return dateString;
  }

  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true
  });
};

function App() {

  const [language, setLanguage] = useState("auto");
  const [showAiraLive, setShowAiraLive] = useState(false);
  const [dashboardLanguage, setDashboardLanguage] = useState<DashboardLanguage>(() =>
    (localStorage.getItem("bolhisab-dashboard-language") as DashboardLanguage) || "en"
  );
  const t = (value: string) => translate(dashboardLanguage, value);

  useEffect(() => {
    localStorage.setItem("bolhisab-dashboard-language", dashboardLanguage);
  }, [dashboardLanguage]);
  const [activePage, setActivePage] =
    useState<ManagementPage>("overview");
  const [inputText, setInputText] = useState("");
  const [listening, setListening] = useState(false);
  const [detectedLanguage, setDetectedLanguage] = useState("English");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<SalePreview | null>(null);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [dashboardError, setDashboardError] = useState("");

  const loadDashboard = useCallback(async () => {
    try {
      const response = await fetch(`${API_BASE}/api/dashboard`);

      if (!response.ok) {
        throw new Error("Could not load dashboard data.");
      }

      const data: DashboardData = await response.json();
      setDashboard(data);
      setDashboardError("");
    } catch {
      setDashboardError(
        "Dashboard data unavailable. Check your backend connection."
      );
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);


  async function speak(message: string, language: string): Promise<void> {
    if (!message.trim()) return;

    try {
      const response = await fetch(apiUrl("/api/assistant/speak"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, language }),
      });

      const data = await response.json();

      if (!response.ok || !data.success || !data.audioBase64) {
        throw new Error(data.error || "Gemini TTS unavailable");
      }

      const binary = atob(data.audioBase64);
      const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
      const audioBlob = new Blob([bytes], {
        type: data.mimeType || "audio/wav",
      });

      const audioUrl = URL.createObjectURL(audioBlob);
      const audio = new Audio(audioUrl);

      audio.onended = () => URL.revokeObjectURL(audioUrl);
      audio.onerror = () => URL.revokeObjectURL(audioUrl);

      await audio.play();
      return;

    } catch (error) {
      console.warn("Gemini TTS unavailable. Using browser voice.", error);
    }

    if (!("speechSynthesis" in window)) return;

    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(message);

    const languageMap: Record<string, string> = {
      English: "en-IN",
      Hindi: "hi-IN",
      Telugu: "te-IN",
      Kannada: "kn-IN",
      Mixed: "en-IN",
      Unknown: "en-IN",
      auto: "en-IN",
    };

    utterance.lang = languageMap[language] || "en-IN";

    const voices = window.speechSynthesis.getVoices();
    const matchingVoice = voices.find(
      voice => voice.lang.toLowerCase() === utterance.lang.toLowerCase()
    );

    if (matchingVoice) {
      utterance.voice = matchingVoice;
    }

    utterance.rate = 0.9;
    window.speechSynthesis.speak(utterance);
  }


  const stopListening = () => {
    const recorder = mediaRecorderRef.current;

    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
      setFeedback("Recording stopped. Transcribing your voice...");
    }
  };

  const startListening = async () => {
    try {
      setError("");
      setFeedback("Starting microphone...");
      setInputText("");
      audioChunksRef.current = [];

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Microphone recording is not supported.");
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });

      mediaStreamRef.current = stream;

      const mimeType = MediaRecorder.isTypeSupported(
        "audio/webm;codecs=opus"
      )
        ? "audio/webm;codecs=opus"
        : "audio/webm";

      const recorder = new MediaRecorder(stream, { mimeType });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onerror = () => {
        setError("Recording failed. Please try again.");
        setListening(false);
      };

      recorder.onstop = async () => {
        try {
          setFeedback("Transcribing your complete recording...");

          const audioBlob = new Blob(audioChunksRef.current, {
            type: recorder.mimeType || "audio/webm",
          });

          if (audioBlob.size === 0) {
            throw new Error("No audio recorded. Please try again.");
          }

          const response = await fetch(
            `${API_BASE}/api/assistant/transcribe?language=${encodeURIComponent(language)}`,
            {
              method: "POST",
              headers: {
                "Content-Type": audioBlob.type,
              },
              body: audioBlob,
            }
          );

          const data = await response.json();

          if (!response.ok || !data.success) {
            throw new Error(
              data.error || "Voice transcription failed."
            );
          }

          setInputText(data.transcript);
          setFeedback(
            "Voice transcribed successfully. Review it and click Understand request."
          );

        } catch (err) {
          setError(
            err instanceof Error
              ? err.message
              : "Could not transcribe your recording."
          );
          setFeedback("");
        } finally {
          mediaStreamRef.current?.getTracks().forEach((track) => {
            track.stop();
          });

          mediaStreamRef.current = null;
          mediaRecorderRef.current = null;
          audioChunksRef.current = [];
          setListening(false);
        }
      };

      recorder.start();
      setListening(true);
      setFeedback("Recording... Speak your complete sentence, then tap Stop.");

    } catch (err) {
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
      mediaRecorderRef.current = null;
      setListening(false);

      setError(
        err instanceof Error
          ? err.message
          : "Could not start recording."
      );
    }
  };



  const preparePreview = async (requestText: string = inputText) => {
    if (!requestText.trim() || busy) return;

    const commandText = requestText.toLowerCase();
    const mentionsDashboard = /dashboard|interface|డాష్.?బోర్డ్|डैश.?बोर्ड|ಡ್ಯಾಶ್.?ಬೋರ್ಡ್/.test(commandText);
    const asksToChange = /change|switch| మార్చు|మార్చండి|बदल|बदलो|ಬದಲಿಸು|ಬದಲಿಸಿ/.test(commandText);
    const requestedDashboardLanguage: DashboardLanguage | null =
      /తెలుగు|telugu/.test(commandText) ? "te" :
      /हिंदी|hindi/.test(commandText) ? "hi" :
      /ಕನ್ನಡ|kannada/.test(commandText) ? "kn" :
      /english|ఇంగ్లీష్|अंग्रेज़ी|ಇಂಗ್ಲಿಷ್/.test(commandText) ? "en" : null;

    if (mentionsDashboard && (asksToChange || requestedDashboardLanguage) && requestedDashboardLanguage) {
      setDashboardLanguage(requestedDashboardLanguage);
      setFeedback({
        en: "Dashboard language changed to English.",
        te: "డాష్‌బోర్డ్ భాష తెలుగులోకి మార్చబడింది.",
        hi: "डैशबोर्ड की भाषा हिंदी में बदल दी गई है।",
        kn: "ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ ಭಾಷೆಯನ್ನು ಕನ್ನಡಕ್ಕೆ ಬದಲಾಯಿಸಲಾಗಿದೆ."
      }[requestedDashboardLanguage]);
      setInputText("");
      return;
    }

    setBusy(true);
    setError("");
    setFeedback("Understanding your request...");
    setPreview(null);

    const selectedLanguage =
      ({
        auto: "auto",
        "en-IN": "English",
        "hi-IN": "Hindi",
        "te-IN": "Telugu",
        "kn-IN": "Kannada",
      } as Record<string, string>)[language] || "auto";

    const payload = {
      text: requestText.trim(),
      language: selectedLanguage,
    };

    try {
      // Step 1: Identify the primary intent.
      const intentResponse = await fetch(
        `${API_BASE}/api/assistant/understand`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );

      const intentData = await intentResponse.json();

      if (!intentResponse.ok || !intentData.success) {
        throw new Error(
          intentData.error || "Could not understand your request."
        );
      }

      const intent = intentData.intent;
      const detected = intentData.language || "English";

      setDetectedLanguage(detected);

      // Step 2: Handle sales separately.
      if (intent === "record_sale") {
        if (intentData.needsClarification) {
          const question =
            intentData.clarificationQuestion ||
            intentData.spokenResponse ||
            "Please provide the missing sale details.";

          setFeedback(question);
          await speak(question, detected);
          return;
        }

        const response = await fetch(
          `${API_BASE}/api/assistant/preview-sale`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          }
        );

        const data = await response.json();

        if (!response.ok || !data.success) {
          throw new Error(
            data.error ||
            data.question ||
            "Could not prepare the sale."
          );
        }

        setPreview(data.preview);
        setFeedback("Please review the transaction before saving.");

        await speak(
          data.spokenResponse || intentData.spokenResponse,
          data.language || detected
        );
        return;
      }

      // Step 3: Handle existing business questions.
      const supportedQueries = [
        "customer_balance",
        "customer_history",
      ];

      if (supportedQueries.includes(intent)) {
        const response = await fetch(
          `${API_BASE}/api/assistant/business-query`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          }
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(
            data.error || "Could not answer your question."
          );
        }

        const answer =
          data.answer ||
          "I couldn't find an answer.";

        setDetectedLanguage(data.language || detected);
        setFeedback(answer);
        await speak(answer, data.language || detected);
        return;
      }

      // Step 4: Payments are not recorded without identifying a sale.
      if (intent === "record_payment") {
        const message =
          "I understood this as a payment. Please identify the original sale before recording the payment.";

        setFeedback(message);
        await speak(message, detected);
        return;
      }

      // Step 5: Other intents need clarification for now.
      const clarification =
        intentData.clarificationQuestion ||
        intentData.spokenResponse ||
        "I couldn't understand that request. Please try again.";

      setFeedback(clarification);
      await speak(clarification, detected);

    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong."
      );
      setFeedback("");
    } finally {
      setBusy(false);
    }
  };

  const confirmSale = async () => {
    if (!preview || busy) return;

    setBusy(true);
    setError("");
    setFeedback("Saving the confirmed transaction...");

    try {
      const response = await fetch(`${API_BASE}/api/sales`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmed: true,
          customerId: preview.customerId,

          items: preview.items.map((item) => ({
            productId: item.productId,
            quantity: item.quantity
          })),
          amountPaid: preview.amountPaid,
          paymentMethod: preview.paymentMethod,
          language: detectedLanguage,
          notes: "Recorded through BolHisab voice assistant"
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Sale could not be saved.");
      }

      const savedSale = data.sale;

      const successMessage =
        `Sale saved successfully for ${savedSale.customer}. ` +
        `Total ${savedSale.totalAmount} rupees. ` +
        `Outstanding balance ${savedSale.balanceDue} rupees.`;

      setPreview(null);
      setInputText("");
      setFeedback(successMessage);

      speak(data.spokenResponse || successMessage, data.language || language);
      // Refresh dashboard from the database after successful sale.
      await loadDashboard();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Sale could not be saved."
      );
      setFeedback("");
    } finally {
      setBusy(false);
    }
  };

  const cancelPreview = () => {
    setPreview(null);
    setFeedback("Transaction cancelled. Nothing was saved.");
    setError("");
  };

  if (showAiraLive) {
    return <AiraLive onBack={() => setShowAiraLive(false)} />;
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">B</div>
          <div>
            <h2>BolHisab</h2>
            <span>{t("INTELLIGENT BUSINESS")}</span>
          </div>
        </div>

        <div className="nav-label">{t("WORKSPACE")}</div>

        <nav className="navigation">
          <a
            className={`nav-item ${activePage === "overview" ? "active" : ""}`}
            href="#overview"
            onClick={(e) => {
              e.preventDefault();
              setActivePage("overview");
            }}
          >
            <LayoutDashboard size={19} /> {t("Overview")}
          </a>

          <a
            className={`nav-item ${activePage === "customers" ? "active" : ""}`}
            href="#customers"
            onClick={(e) => {
              e.preventDefault();
              setActivePage("customers");
            }}
          >
            <Users size={19} /> {t("Customers")}
          </a>

          <a
            className={`nav-item ${activePage === "ledger" ? "active" : ""}`}
            href="#ledger"
            onClick={(e) => {
              e.preventDefault();
              setActivePage("ledger");
            }}
          >
            <ReceiptText size={19} /> {t("Credit ledger")}
          </a>

          <a
            className={`nav-item ${activePage === "inventory" ? "active" : ""}`}
            href="#inventory"
            onClick={(e) => {
              e.preventDefault();
              setActivePage("inventory");
            }}
          >
            <Package size={19} /> {t("Inventory")}
          </a>

          <button
            className="nav-item"
            type="button"
            onClick={() => setShowAiraLive(true)}
            style={{ width: "100%", border: 0, background: "transparent", textAlign: "left", cursor: "pointer" }}
          >
            <AudioLines size={19} /> AIRA Live
          </button>
        </nav>
        <div className="sidebar-bottom">
          <a
            className={`nav-item ${activePage === "settings" ? "active" : ""}`}
            href="#settings"
            onClick={(e) => {
              e.preventDefault();
              setActivePage("settings");
            }}
          >
            <Settings size={19} /> {t("Settings")}
          </a>

          <div className="profile">
            <div className="avatar">MK</div>
            <div>
              <strong>{t("Store Owner")}</strong>
              <span>{t("Administrator")}</span>
            </div>
          </div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">
            Workspace / <strong>
              {activePage === "overview"
                ? t("Overview")
                : activePage === "ledger"
                  ? t("Credit ledger")
                  : activePage.charAt(0).toUpperCase() + activePage.slice(1)}
            </strong>
          </div>

          <div className="top-actions">
            <select
              aria-label={t("Dashboard language")}
              className="assistant-language-select"
              value={dashboardLanguage}
              onChange={(event) => setDashboardLanguage(event.target.value as DashboardLanguage)}
            >
              <option value="en">English</option>
              <option value="te">తెలుగు</option>
              <option value="hi">हिन्दी</option>
              <option value="kn">ಕನ್ನಡ</option>
            </select>
            <div className="search-box">
              <Search size={17} />
              <span>{t("Search records...")}</span>
            </div>

            <button className="icon-button" aria-label={t("Notifications")}>
              <Bell size={19} />
            </button>

            <div className="avatar">MK</div>
          </div>
        </header>

        {activePage === "overview" ? (
          <section className="page-content" id="overview">
            <div className="page-heading">
              <div>
                <div className="eyebrow">MONDAY, NOVEMBER 30, 2026</div>
                <h1>{t("Good morning, Store Owner")}</h1>
                <p>{t("Manage your store through a simple conversation.")}</p>
              </div>

              <button
                className="primary-button"
                onClick={() =>
                  document.getElementById("voice-input")?.focus()
                }
              >
                <Plus size={17} /> {t("New transaction")}
              </button>
            </div>

            {dashboardError && (
              <p className="assistant-error">{dashboardError}</p>
            )}

            <div className="stats-grid">
              <div className="stat-card">
                <div className="stat-top">
                  <span>{t("Today's sales")}</span>
                  <Wallet size={19} />
                </div>
                <h2>
                  {dashboard
                    ? formatINR(dashboard.todaySales)
                    : "Loading..."}
                </h2>
                <div className="stat-foot positive">
                  <TrendingUp size={15} /> Live · Today's sales
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-top">
                  <span>{t("Outstanding credit")}</span>
                  <Clock3 size={19} />
                </div>
                <h2>
                  {dashboard
                    ? formatINR(dashboard.outstandingCredit)
                    : "Loading..."}
                </h2>
                <div className="stat-foot">
                  Live · Customer dues
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-top">
                  <span>{t("Payments received")}</span>
                  <ArrowDownRight size={19} />
                </div>
                <h2>
                  {dashboard
                    ? formatINR(dashboard.paymentsReceived)
                    : "Loading..."}
                </h2>
                <div className="stat-foot positive">
                  Live · Today's collections
                </div>
              </div>

              <div className="stat-card">
                <div className="stat-top">
                  <span>{t("Active customers")}</span>
                  <Users size={19} />
                </div>
                <h2>
                  {dashboard ? dashboard.customers : "Loading..."}
                </h2>
                <div className="stat-foot">
                  Live · Customer records
                </div>
              </div>
            </div>

            <section className="voice-panel">
              <div className="voice-copy">
                <div className="voice-tag">
                  <Sparkles size={14} /> YOUR AI BUSINESS ASSISTANT
                </div>

                <h2>
                  Manage your business
                  <br />
                  through conversation.
                </h2>

                <p>
                  Speak in English, Hindi, Telugu or Kannada. The assistant can automatically detect your language. Review the bill before confirming it.
                  Review the bill before confirming it.
                </p>

                <div className="assistant-controls">
                  <div className="assistant-language-row">
                    <label htmlFor="assistant-language">
                      Language
                    </label>

                    <select
                      id="assistant-language"
                      className="assistant-language-select"
                      value={language}
                      onChange={(event) =>
                        setLanguage(event.target.value)
                      }
                    >
                      <option value="auto">{t("Auto-detect")}</option>
                      <option value="en-IN">{t("English")}</option>
                      <option value="hi-IN">हिन्दी</option>
                      <option value="te-IN">తెలుగు</option>
                      <option value="kn-IN">ಕನ್ನಡ</option>
                    </select>
                  </div>

                  <div className="assistant-input-row">
                    <input
                      id="voice-input"
                      className="assistant-text-input"
                      value={inputText}
                      onChange={(event) =>
                        setInputText(event.target.value)
                      }
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          void preparePreview();
                        }
                      }}
                      placeholder={
                        language === "hi-IN"
                          ? "अपनी बात यहाँ लिखें..."
                          : "E.g. Ramesh took 2 kg rice and paid ₹50..."
                      }
                      disabled={busy}
                    />

                    <button
                      className={`assistant-mic-button ${listening ? "listening" : ""
                        }`}
                      onClick={
                        listening ? stopListening : startListening
                      }
                      aria-label={
                        listening
                          ? "Stop listening"
                          : "Start microphone"
                      }
                      title={
                        listening
                          ? "Stop listening"
                          : "Start microphone"
                      }
                      disabled={busy}
                    >
                      {listening ? (
                        <X size={20} />
                      ) : (
                        <Mic size={20} />
                      )}
                    </button>
                  </div>

                  <div className="assistant-actions">
                    <button
                      className="assistant-action-button primary"
                      onClick={() => void preparePreview()}
                      disabled={busy || !inputText.trim()}
                    >
                      {busy ? (
                        <LoaderCircle size={15} />
                      ) : (
                        <Send size={15} />
                      )}
                      Understand request
                    </button>
                  </div>

                  {feedback && (
                    <div className="assistant-feedback" role="status">
                      {feedback}
                    </div>
                  )}

                  {error && (
                    <div className="assistant-error" role="alert">
                      {error}
                    </div>
                  )}
                </div>
              </div>

              <div className="voice-visual">
                <div className="voice-orbit orbit-one"></div>
                <div className="voice-orbit orbit-two"></div>
                <div className="mic-circle">
                  <Mic size={34} />
                </div>
                <span>{t("VOICE ASSISTANT")}</span>
              </div>
            </section>

            {preview && (
              <section className="preview-card">
                <div className="preview-heading">
                  <h3>{t("Review transaction")}</h3>
                  <span className="preview-badge">
                    Confirmation required
                  </span>
                </div>

                <p className="preview-customer">
                  Customer: <strong>{preview.customerName}</strong>
                </p>

                <div className="table-container">
                  <table className="preview-table">
                    <thead>
                      <tr>
                        <th>{t("PRODUCT")}</th>
                        <th>{t("QUANTITY")}</th>
                        <th>{t("PRICE")}</th>
                        <th>{t("AMOUNT")}</th>
                      </tr>
                    </thead>

                    <tbody>
                      {preview.items.map((item, index) => (
                        <tr key={`${item.productId}-${index}`}>
                          <td>{item.productName}</td>
                          <td>{item.quantity}</td>
                          <td>₹{item.unitPrice.toFixed(2)}</td>
                          <td>₹{item.lineTotal.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="preview-summary">
                  <div className="preview-summary-row total">
                    <span>{t("Sale total")}</span>
                    <strong>
                      ₹{preview.totalAmount.toFixed(2)}
                    </strong>
                  </div>

                  <div className="preview-summary-row">
                    <span>
                      Payment received ({preview.paymentMethod})
                    </span>
                    <strong>
                      ₹{preview.amountPaid.toFixed(2)}
                    </strong>
                  </div>

                  <div className="preview-summary-row due">
                    <span>{t("Outstanding balance")}</span>
                    <strong>
                      ₹{preview.balanceDue.toFixed(2)}
                    </strong>
                  </div>
                </div>

                <div className="preview-confirm-actions">
                  <button
                    className="preview-cancel"
                    onClick={cancelPreview}
                    disabled={busy}
                  >
                    Cancel
                  </button>

                  <button
                    className="preview-confirm"
                    onClick={() => void confirmSale()}
                    disabled={busy}
                  >
                    {busy ? "Saving..." : "Confirm & Save"}
                  </button>
                </div>
              </section>
            )}

            <section className="transactions-section">
              <div className="section-heading">
                <div>
                  <h2>{t("Recent transactions")}</h2>
                  <p>{t("Latest records from your database")}</p>
                </div>

                <a
                  href="#ledger"
                  onClick={(e) => {
                    e.preventDefault();
                    setActivePage("ledger");
                  }}
                >
                  View all <ChevronRight size={16} />
                </a>
              </div>

              <div className="table-container">
                <table>
                  <thead>
                    <tr>
                      <th>{t("CUSTOMER")}</th>
                      <th>{t("TRANSACTION")}</th>
                      <th>{t("AMOUNT")}</th>
                      <th>{t("TIME")}</th>
                      <th>{t("STATUS")}</th>
                    </tr>
                  </thead>

                  <tbody>
                    {!dashboard && (
                      <tr>
                        <td colSpan={5}>{t("Loading transactions...")}</td>
                      </tr>
                    )}

                    {dashboard &&
                      dashboard.recentTransactions.length === 0 && (
                        <tr>
                          <td colSpan={5}>{t("No transactions recorded yet.")}</td>
                        </tr>
                      )}

                    {dashboard?.recentTransactions.map((transaction) => {
                      const statusLabel =
                        transaction.status === "paid"
                          ? "Paid"
                          : transaction.status === "partial"
                            ? "Partial"
                            : "Credit";

                      const statusClass =
                        transaction.status === "paid"
                          ? "completed"
                          : "pending";

                      return (
                        <tr key={transaction.id}>
                          <td>
                            <strong>{transaction.customerName}</strong>
                          </td>
                          <td>
                            {transaction.type === "sale"
                              ? "Sale"
                              : transaction.type}
                          </td>
                          <td className="amount">
                            {formatINR(transaction.amount)}
                          </td>
                          <td>
                            {formatTransactionTime(
                              transaction.createdAt
                            )}
                          </td>
                          <td>
                            <span className={`status ${statusClass}`}>
                              {statusLabel}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </section>
        ) : (
          <ManagementPages page={activePage} language={dashboardLanguage} />
        )}
      </main>
    </div>
  );
}

export default App;
