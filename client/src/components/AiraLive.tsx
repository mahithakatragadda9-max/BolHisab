import { useEffect, useRef, useState } from "react";
import { GoogleGenAI, Modality } from "@google/genai";
import { ArrowLeft, Mic, Phone, PhoneOff, Volume2 } from "lucide-react";
import "./AiraLive.css";
import { apiUrl } from "../api";

type Props = { onBack: () => void };

function downsampleTo16k(input: Float32Array, inputRate: number): Int16Array {
  if (inputRate === 16000) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) out[i] = Math.max(-1, Math.min(1, input[i])) * 0x7fff;
    return out;
  }
  const ratio = inputRate / 16000;
  const length = Math.floor(input.length / ratio);
  const output = new Int16Array(length);
  for (let i = 0; i < length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(Math.floor((i + 1) * ratio), input.length);
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    const sample = sum / Math.max(1, end - start);
    output[i] = Math.max(-1, Math.min(1, sample)) * 0x7fff;
  }
  return output;
}

function toBase64(bytes: Int16Array): string {
  const view = new Uint8Array(bytes.buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < view.length; i += chunk) {
    binary += String.fromCharCode(...view.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export default function AiraLive({ onBack }: Props) {
  const [status, setStatus] = useState("Ready when you are");
  const [connected, setConnected] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [transcript, setTranscript] = useState<string[]>([]);
  const sessionRef = useRef<any>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextPlayTimeRef = useRef(0);
  const outputContextRef = useRef<AudioContext | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => () => {
    mountedRef.current = false;
    void stopSession();
  }, []);

  async function stopSession() {
    try { processorRef.current?.disconnect(); } catch { /* already disconnected */ }
    try { sourceRef.current?.disconnect(); } catch { /* already disconnected */ }
    streamRef.current?.getTracks().forEach(track => track.stop());
    try { sessionRef.current?.close(); } catch { /* already closed */ }
    try { await audioContextRef.current?.close(); } catch { /* already closed */ }
    try { await outputContextRef.current?.close(); } catch { /* already closed */ }
    sessionRef.current = null;
    streamRef.current = null;
    audioContextRef.current = null;
    outputContextRef.current = null;
    processorRef.current = null;
    sourceRef.current = null;
    if (mountedRef.current) {
      setConnected(false);
      setSpeaking(false);
      setStatus("Call ended");
    }
  }

  async function startSession() {
    try {
      setStatus("Connecting to AIRA...");
      const tokenResponse = await fetch(apiUrl("/api/assistant/live-token"), { method: "POST" });
      const tokenData = await tokenResponse.json();
      if (!tokenResponse.ok || !tokenData.success || !tokenData.token) {
        throw new Error(tokenData.error || "Could not get a secure live token.");
      }

      const ai = new GoogleGenAI({ apiKey: tokenData.token, httpOptions: { apiVersion: "v1alpha" } });
      const outputContext = new AudioContext({ sampleRate: 24000 });
      outputContextRef.current = outputContext;
      nextPlayTimeRef.current = outputContext.currentTime;

      const session = await ai.live.connect({
        model: "gemini-2.5-flash-native-audio-preview-12-2025",
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: `You are AIRA, the multilingual business assistant for BolHisab.
Understand Telugu, Hindi, Kannada, English and mixed speech.
Always reply in the language the user speaks.
For questions about customer balances, sales, payments, purchase history or inventory, call lookup_business_data.
Use only the returned database answer. Never invent business figures.
If a customer name or product is unclear, ask a clarification question.
You can only read business data. Never create, update or delete transactions.`,
        },
        callbacks: {
          onmessage: async (message: any) => {
            const content = message.serverContent;
            // Handle AIRA's read-only business data requests.
            const functionCalls = message.toolCall?.functionCalls || [];

            if (functionCalls.length > 0) {
              const functionResponses = [];

              for (const call of functionCalls) {
                if (call.name !== "lookup_business_data") {
                  functionResponses.push({
                    id: call.id,
                    name: call.name,
                    response: { error: "Unknown business function." }
                  });
                  continue;
                }

                try {
                  const question = String(call.args?.text || "").trim();

                  if (!question) {
                    throw new Error("Business question is empty.");
                  }

                  const response = await fetch(apiUrl("/api/assistant/business-query"),
                    {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        text: question,
                        language: "auto"
                      })
                    }
                  );

                  const result = await response.json();

                  functionResponses.push({
                    id: call.id,
                    name: call.name,
                    response: response.ok
                      ? { answer: result.answer || "I couldn't find that information." }
                      : { error: result.error || "Business lookup failed." }
                  });
                } catch (error) {
                  functionResponses.push({
                    id: call.id,
                    name: call.name,
                    response: {
                      error: error instanceof Error
                        ? error.message
                        : "Business lookup failed."
                    }
                  });
                }
              }

              sessionRef.current?.sendToolResponse({
                functionResponses
              });

              return;
            }
            if (content?.inputTranscription?.text) setTranscript(old => [...old.slice(-7), `You: ${content.inputTranscription.text}`]);
            if (content?.outputTranscription?.text) setTranscript(old => [...old.slice(-7), `AIRA: ${content.outputTranscription.text}`]);
            if (content?.interrupted) {
              nextPlayTimeRef.current = outputContext.currentTime;
              setSpeaking(false);
            }
            const parts = content?.modelTurn?.parts || [];
            for (const part of parts) {
              if (!part.inlineData?.data) continue;
              const binary = atob(part.inlineData.data);
              const bytes = new Uint8Array(binary.length);
              for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
              const pcm = new Int16Array(bytes.buffer);
              const buffer = outputContext.createBuffer(1, pcm.length, 24000);
              const channel = buffer.getChannelData(0);
              for (let i = 0; i < pcm.length; i++) channel[i] = pcm[i] / 32768;
              const source = outputContext.createBufferSource();
              source.buffer = buffer;
              source.connect(outputContext.destination);
              const startAt = Math.max(outputContext.currentTime, nextPlayTimeRef.current);
              source.start(startAt);
              nextPlayTimeRef.current = startAt + buffer.duration;
              setSpeaking(true);
              source.onended = () => setSpeaking(false);
            }
          },
          onerror: (event: any) => setStatus(`Connection error: ${event?.message || "please try again"}`),
          onclose: () => { if (mountedRef.current) { setConnected(false); setStatus("Connection closed"); } },
        }
      });
      sessionRef.current = session;

      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      streamRef.current = stream;
      const inputContext = new AudioContext();
      audioContextRef.current = inputContext;
      const source = inputContext.createMediaStreamSource(stream);
      sourceRef.current = source;
      const processor = inputContext.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;
      processor.onaudioprocess = event => {
        if (!sessionRef.current) return;
        const samples = downsampleTo16k(event.inputBuffer.getChannelData(0), inputContext.sampleRate);
        sessionRef.current.sendRealtimeInput({ audio: { data: toBase64(samples), mimeType: "audio/pcm;rate=16000" } });
      };
      source.connect(processor);
      processor.connect(inputContext.destination);
      setConnected(true);
      setStatus('Listening — say “Hey AIRA” or ask your question');
      session.sendRealtimeInput({ text: "Greet me briefly as AIRA in the language I use. Then listen." });
    } catch (error) {
      console.error("AIRA Live failed:", error);
      await stopSession();
      setStatus(error instanceof Error ? error.message : "Could not start AIRA. Check microphone permission and Gemini Live access.");
    }
  }

  return (
    <div className="aira-live-page">
      <header className="aira-live-header">
        <button className="aira-back" onClick={onBack}><ArrowLeft size={18} /> Back to BolHisab</button>
        <span className="aira-live-brand">BOLHISAB <b>/ AIRA LIVE</b></span>
        <span className={`aira-status ${connected ? "online" : ""}`}>{connected ? "LIVE" : "OFFLINE"}</span>
      </header>
      <main className="aira-live-main">
        <div className={`aira-orb ${connected ? "active" : ""} ${speaking ? "speaking" : ""}`}><div className="aira-orb-core"><Volume2 size={34} /></div></div>
        <p className="aira-kicker">YOUR BUSINESS COMPANION</p>
        <h1>Hi, I'm AIRA.</h1>
        <p className="aira-status-text">{status}</p>
        <div className="aira-live-actions">
          {!connected ? <button className="aira-start" onClick={startSession}><Phone size={18} /> Start live conversation</button> : <button className="aira-stop" onClick={() => void stopSession()}><PhoneOff size={18} /> End conversation</button>}
        </div>
        <p className="aira-hint"><Mic size={14} /> Speak naturally in Telugu, Hindi, Kannada, English or mixed language.</p>
        <section className="aira-transcript"><div className="aira-transcript-title">LIVE CONVERSATION</div>{transcript.length ? transcript.map((line, index) => <p key={`${index}-${line}`}>{line}</p>) : <span>Your conversation will appear here.</span>}</section>
        <p className="aira-note">Keep this page open while talking. Microphone access is used only during an active conversation.</p>
      </main>
    </div>
  );
}
