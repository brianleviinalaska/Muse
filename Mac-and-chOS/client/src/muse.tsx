// The Muse app (chat with Raven, Brian's assistant) and the Siri
// button's no-video call with Raven. Replies are generated live by the
// chatWithRaven server action; desktop commands (open an app, set a
// reminder, Dark Mode, lock) run for real on this desktop first.

import {
useCallback,
useEffect,
useRef,
useState,
type FormEvent,
} from "react";
import {
Keyboard,
Mic,
MicOff,
Phone,
PhoneOff,
Send,
Trash2,
Volume2,
VolumeX,
} from "lucide-react";
import { api } from "./api";
import { actionFields } from "./shims";
import { APPS, type AppId, type AppProps, type OS } from "./os";

const FIELDS = actionFields();

export interface ChatMessage {
  role: "user" | "raven";
  content: string;
}

// Siri-style orb: the Muse app and Raven call wear Siri's colorful
// swirling sphere, so Muse looks like the Siri app throughout.
export function RavenAvatar({ size = 44, pulse = false }: { size?: number; pulse?: boolean }) {
  return (
    <span
      aria-hidden
      className={`relative block shrink-0 rounded-full shadow-[0_10px_28px_rgba(0,0,0,0.45),inset_0_2px_6px_rgba(255,255,255,0.75),inset_0_-6px_14px_rgba(0,0,0,0.35)] ring-1 ring-white/35 ${
        pulse ? "animate-pulse" : ""
      }`}
      style={{
        width: size,
        height: size,
        background:
          "radial-gradient(circle at 32% 28%, rgba(255,255,255,0.95) 0%, rgba(255,255,255,0) 42%), conic-gradient(from 210deg, #ff6482, #bf5af2, #0a84ff, #64d2ff, #30d158, #ffd60a, #ff6482)",
      }}
    />
  );
}

async function askRaven(
  os: OS,
  mode: "chat" | "call",
  messages: ChatMessage[],
): Promise<string> {
  const res = await api.chatWithRaven({
    token: os.sessionToken,
    mode,
    messages: messages.slice(-24),
  });
  return res.reply;
}

// Desktop commands Raven can really carry out here. Returns the spoken/
// shown reply (and whether to close the call), or null to ask Raven.
export function runDesktopCommand(
  raw: string,
  os: OS,
  openApp: (app: AppId, opts?: { path?: string; pane?: string }) => void,
): { reply: string; closeAfter?: boolean } | null {
  const q = raw.trim();
  const lower = q.toLowerCase();

  const openMatch = lower.match(/^(?:open|launch|start)\s+(.+)$/);
  if (openMatch) {
    const name = (openMatch[1] ?? "").replace(/\s+app$/, "").replace(/[.!]$/, "");
    const app = APPS.find(
      (a) =>
        a.name.toLowerCase() === name ||
        a.id === name.replace(/\s+/g, "") ||
        a.name.toLowerCase().includes(name),
    );
    const mirrored = !app
      ? os.mirroredApps.find(
          (a) =>
            a.name.toLowerCase() === name ||
            a.name.toLowerCase().includes(name),
        )
      : undefined;
    if (mirrored) {
      setTimeout(() => os.openMirroredApp(mirrored), 450);
      return { reply: `Opening ${mirrored.name}, mirrored from your Mac.`, closeAfter: true };
    }
    if (app) {
      setTimeout(() => openApp(app.id), 450);
      return { reply: `Opening ${app.name}.`, closeAfter: true };
    }
    return { reply: `I couldn't find an app called “${name}” on this desktop.` };
  }
  if (lower.includes("weather")) {
    setTimeout(() => openApp("weather"), 450);
    return { reply: "Here's the weather for Fairbanks.", closeAfter: true };
  }
  if (lower.includes("what time") || lower === "time") {
    return {
      reply: `It's ${new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}.`,
    };
  }
  if (lower.includes("what day") || lower.includes("today's date")) {
    return {
      reply: `Today is ${new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}.`,
    };
  }
  const remind = lower.match(/remind me to\s+(.+)/);
  if (remind) {
    const title = (remind[1] ?? "").replace(/\.$/, "");
    try {
      const rawStore = os.settings["app.reminders.v1"];
      const store = rawStore
        ? (JSON.parse(rawStore) as { lists: unknown[]; items: unknown[] })
        : {
            lists: [{ id: "reminders", name: "Reminders", color: "#ff9f0a" }],
            items: [],
          };
      store.items = [
        ...(store.items as unknown[]),
        {
          id: `${Date.now()}`,
          listId: "reminders",
          title: title.charAt(0).toUpperCase() + title.slice(1),
          notes: "Added by Raven",
          due: new Date().toISOString().slice(0, 10),
          flagged: false,
          done: false,
          created: new Date().toISOString(),
        },
      ];
      os.setSetting("app.reminders.v1", JSON.stringify(store));
      return { reply: `OK, I'll remind you to ${title}. It's in Reminders, due today.` };
    } catch {
      return { reply: "I couldn't save that reminder." };
    }
  }
  if (lower.includes("dark mode")) {
    os.setSetting("appearance", "dark");
    return { reply: "Dark Mode is on." };
  }
  if (lower.includes("light mode")) {
    os.setSetting("appearance", "light");
    return { reply: "Light Mode is on." };
  }
  if (lower.includes("lock")) {
    setTimeout(() => os.lockScreen(), 600);
    return { reply: "Locking your Mac.", closeAfter: true };
  }
  if (/^(play|put on)\b/.test(lower) || lower.includes("open spotify")) {
    setTimeout(() => openApp("spotify"), 450);
    return { reply: "Opening Spotify.", closeAfter: true };
  }
  return null;
}

// ---------------- Muse app ----------------

const CHAT_KEY = "app.muse.v1";

function loadChat(os: OS): ChatMessage[] {
  try {
    const raw = os.settings[CHAT_KEY];
    if (!raw) return [];
    const rows = JSON.parse(raw) as ChatMessage[];
    return Array.isArray(rows)
      ? rows.filter(
          (m) =>
            m &&
            (m.role === "user" || m.role === "raven") &&
            typeof m.content === "string",
        )
      : [];
  } catch {
    return [];
  }
}

export function MuseApp({ os }: AppProps) {
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadChat(os));
  const [draft, setDraft] = useState("");
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const first = os.userName.split(" ")[0] || os.userName;

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages, thinking]);

  const save = (next: ChatMessage[]) =>
    os.setSetting(CHAT_KEY, JSON.stringify(next.slice(-100)));

  const send = async (raw: string) => {
    const text = raw.trim();
    if (!text || thinking) return;
    setError("");
    const withUser: ChatMessage[] = [...messages, { role: "user", content: text }];
    setMessages(withUser);
    save(withUser);
    setDraft("");

    const command = runDesktopCommand(text, os, os.openApp);
    if (command) {
      const next: ChatMessage[] = [
        ...withUser,
        { role: "raven", content: command.reply },
      ];
      setMessages(next);
      save(next);
      return;
    }
    setThinking(true);
    try {
      const reply = await askRaven(os, "chat", withUser);
      const next: ChatMessage[] = [...withUser, { role: "raven", content: reply }];
      setMessages(next);
      save(next);
    } catch {
      setError(
        "I couldn't reach Raven just now — check your connection and try again.",
      );
    } finally {
      setThinking(false);
    }
  };

  const clear = () => {
    setMessages([]);
    save([]);
    setError("");
  };

  return (
    <div className="flex h-full flex-col text-[13.5px] text-[var(--win-text)]">
      <div className="mac-toolbar flex items-center gap-3 px-4 py-2.5">
        <RavenAvatar size={40} />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold leading-tight">Raven</p>
          <p className="truncate text-[12px] text-[var(--win-dim)]">
            Muse · signed in as {os.userName} ({os.accountEmail})
          </p>
        </div>
        <button
          type="button"
          aria-label="Call Raven"
          title="Call Raven (no video)"
          onClick={() => os.openCall()}
          className="mac-btn flex h-9 w-9 items-center justify-center rounded-full"
        >
          <Phone size={16} />
        </button>
        <button
          type="button"
          aria-label="Clear chat"
          title="Clear chat"
          onClick={clear}
          className="mac-btn flex h-9 w-9 items-center justify-center rounded-full"
        >
          <Trash2 size={16} />
        </button>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {messages.length === 0 && (
          <div className="mx-auto max-w-md pt-6 text-center">
            <div className="flex justify-center">
              <RavenAvatar size={72} />
            </div>
            <h2 className="mt-4 text-[20px] font-bold">Hi {first}, I'm Raven.</h2>
            <p className="mt-2 leading-relaxed text-[var(--win-dim)]">
              Ask me anything, or tell me to do something on this desktop —
              “Open Chess”, “Remind me to stretch”, “Turn on Dark Mode”.
              From in here I can't read your email, calendar, or files;
              for that, ask me in the main Muse chat.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {[
                "Open Chess",
                "What's the weather?",
                "Remind me to stretch",
                "Tell me something interesting",
              ].map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  className="mac-btn px-3 py-1.5 text-[12.5px] font-medium"
                  onClick={() => void send(suggestion)}
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="mx-auto flex max-w-2xl flex-col gap-3">
          {messages.map((m, i) =>
            m.role === "user" ? (
              <div key={i} className="flex justify-end">
                <p className="max-w-[80%] whitespace-pre-wrap rounded-[18px] rounded-br-md bg-[var(--accent)] px-3.5 py-2 leading-relaxed text-white">
                  {m.content}
                </p>
              </div>
            ) : (
              <div key={i} className="flex items-end gap-2">
                <RavenAvatar size={26} />
                <p className="max-w-[80%] whitespace-pre-wrap rounded-[18px] rounded-bl-md bg-black/[0.07] px-3.5 py-2 leading-relaxed dark:bg-white/[0.1]">
                  {m.content}
                </p>
              </div>
            ),
          )}
          {thinking && (
            <div className="flex items-end gap-2" role="status" aria-label="Raven is thinking">
              <RavenAvatar size={26} pulse />
              <p className="rounded-[18px] rounded-bl-md bg-black/[0.07] px-3.5 py-2 text-[var(--win-dim)] dark:bg-white/[0.1]">
                Raven is thinking…
              </p>
            </div>
          )}
          {error && (
            <p role="alert" className="text-center text-[12.5px] font-medium text-[#ff453a]">
              {error}
            </p>
          )}
        </div>
      </div>

      <form
        className="flex items-end gap-2 px-4 pb-4 pt-1"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void send(draft);
        }}
      >
        <textarea
          {...FIELDS.chatWithRaven.messages.content}
          aria-label="Message Raven"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send(draft);
            }
          }}
          placeholder="Message Raven…"
          rows={1}
          className="mac-searchfield max-h-32 min-h-[38px] min-w-0 flex-1 resize-none px-3.5 py-2 leading-relaxed placeholder:text-[var(--win-dim)]"
        />
        <button
          type="submit"
          aria-label="Send message"
          disabled={thinking || !draft.trim()}
          className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-white transition hover:brightness-110 active:scale-95 disabled:opacity-40"
        >
          <Send size={16} />
        </button>
      </form>
    </div>
  );
}

// ---------------- Siri: no-video call with Raven ----------------

type CallStatus =
  | "calling"
  | "listening"
  | "thinking"
  | "speaking"
  | "muted"
  | "typing";

interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult:
    | ((e: {
        results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
      }) => void)
    | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function recognitionCtor(): (new () => RecognitionLike) | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => RecognitionLike;
    webkitSpeechRecognition?: new () => RecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function RavenCall({
  os,
  onClose,
  openApp,
}: {
  os: OS;
  onClose: () => void;
  openApp: (app: AppId, opts?: { path?: string; pane?: string }) => void;
}) {
  const first = os.userName.split(" ")[0] || os.userName;
  const [status, setStatus] = useState<CallStatus>("calling");
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(true);
  const [showKeyboard, setShowKeyboard] = useState(false);
  const [typed, setTyped] = useState("");
  const [interim, setInterim] = useState("");
  const [seconds, setSeconds] = useState(0);
  const [transcript, setTranscript] = useState<ChatMessage[]>([]);
  const [voiceNote, setVoiceNote] = useState("");

  const endedRef = useRef(false);
  const mutedRef = useRef(false);
  const speakerRef = useRef(true);
  const recRef = useRef<RecognitionLike | null>(null);
  const transcriptRef = useRef<ChatMessage[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const handleUtteranceRef = useRef<(text: string) => Promise<void>>(
    async () => undefined,
  );

  useEffect(() => {
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [transcript, interim, status]);

  const stopListening = useCallback(() => {
    try {
      recRef.current?.stop();
    } catch {
      /* already stopped */
    }
    recRef.current = null;
  }, []);

  const startListening = useCallback(() => {
    if (endedRef.current || mutedRef.current) return;
    const Ctor = recognitionCtor();
    if (!Ctor) {
      setStatus("typing");
      setShowKeyboard(true);
      setVoiceNote(
        "Voice input isn't available in this browser — type to Raven below.",
      );
      return;
    }
    stopListening();
    try {
      const rec = new Ctor();
      rec.lang = "en-US";
      rec.interimResults = true;
      rec.continuous = false;
      rec.onresult = (e) => {
        let text = "";
        let final = false;
        for (let i = 0; i < e.results.length; i++) {
          const result = e.results[i];
          if (!result) continue;
          text += result[0]?.transcript ?? "";
          if (result.isFinal) final = true;
        }
        setInterim(text);
        if (final && text.trim()) {
          setInterim("");
          void handleUtteranceRef.current(text.trim());
        }
      };
      rec.onerror = () => {
        if (endedRef.current || mutedRef.current) return;
        setStatus("typing");
        setShowKeyboard(true);
        setVoiceNote(
          "I couldn't hear that — microphone permission may be off. Type below, or tap the mic to try again.",
        );
      };
      rec.onend = () => {
        if (recRef.current === rec) recRef.current = null;
      };
      recRef.current = rec;
      setStatus("listening");
      rec.start();
    } catch {
      setStatus("typing");
      setShowKeyboard(true);
      setVoiceNote("Voice input couldn't start — type to Raven below.");
    }
  }, [stopListening]);

  const speak = useCallback(
    (text: string, after?: () => void) => {
      if (!speakerRef.current || !("speechSynthesis" in window)) {
        after?.();
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.rate = 1.02;
        setStatus("speaking");
        utter.onend = () => {
          if (!endedRef.current) after?.();
        };
        utter.onerror = () => {
          if (!endedRef.current) after?.();
        };
        window.speechSynthesis.speak(utter);
      } catch {
        after?.();
      }
    },
    [],
  );

  const endCall = useCallback(() => {
    endedRef.current = true;
    stopListening();
    try {
      window.speechSynthesis?.cancel();
    } catch {
      /* no speech */
    }
    onClose();
  }, [onClose, stopListening]);

  const handleUtterance = useCallback(
    async (text: string) => {
      if (endedRef.current) return;
      stopListening();
      const withUser: ChatMessage[] = [
        ...transcriptRef.current,
        { role: "user", content: text },
      ];
      transcriptRef.current = withUser;
      setTranscript(withUser);

      const command = runDesktopCommand(text, os, openApp);
      if (command) {
        const next: ChatMessage[] = [
          ...withUser,
          { role: "raven", content: command.reply },
        ];
        transcriptRef.current = next;
        setTranscript(next);
        speak(command.reply, () => {
          if (command.closeAfter) endCall();
          else startListening();
        });
        if (!speakerRef.current) {
          if (command.closeAfter) setTimeout(endCall, 700);
          else startListening();
        }
        return;
      }
      setStatus("thinking");
      try {
        const reply = await askRaven(os, "call", withUser);
        if (endedRef.current) return;
        const next: ChatMessage[] = [
          ...withUser,
          { role: "raven", content: reply },
        ];
        transcriptRef.current = next;
        setTranscript(next);
        speak(reply, () => startListening());
        if (!speakerRef.current) startListening();
      } catch {
        if (endedRef.current) return;
        const reply =
          "I couldn't reach Raven just now. Check your connection and try again.";
        const next: ChatMessage[] = [
          ...withUser,
          { role: "raven", content: reply },
        ];
        transcriptRef.current = next;
        setTranscript(next);
        setStatus("typing");
        setShowKeyboard(true);
      }
    },
    [endCall, openApp, os, speak, startListening, stopListening],
  );
  handleUtteranceRef.current = handleUtterance;

  // Greet, then listen. The click that opened the call is the user
  // gesture browsers require for speech.
  const greetedRef = useRef(false);
  useEffect(() => {
    if (greetedRef.current) return;
    greetedRef.current = true;
    const greeting = `Hi ${first}, it's Raven. What can I do for you?`;
    transcriptRef.current = [{ role: "raven", content: greeting }];
    setTranscript(transcriptRef.current);
    const t = setTimeout(() => {
      speak(greeting, () => startListening());
      if (!speakerRef.current) startListening();
    }, 650);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () => () => {
      endedRef.current = true;
      stopListening();
      try {
        window.speechSynthesis?.cancel();
      } catch {
        /* no speech */
      }
    },
    [stopListening],
  );

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    mutedRef.current = next;
    if (next) {
      stopListening();
      setInterim("");
      setStatus("muted");
    } else {
      startListening();
    }
  };

  const toggleSpeaker = () => {
    const next = !speaker;
    setSpeaker(next);
    speakerRef.current = next;
    if (!next) {
      try {
        window.speechSynthesis?.cancel();
      } catch {
        /* no speech */
      }
      if (status === "speaking") startListening();
    }
  };

  const statusText =
    status === "calling"
      ? "Calling Raven…"
      : status === "listening"
        ? "Listening…"
        : status === "thinking"
          ? "Raven is thinking…"
          : status === "speaking"
            ? "Raven is speaking…"
            : status === "muted"
              ? "You're muted"
              : "Type to Raven";
  const timer = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const active = status === "listening" || status === "speaking";

  const controlBtn =
    "flex h-14 w-14 items-center justify-center rounded-full text-white shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.3),0_8px_24px_rgba(0,0,0,0.4)] backdrop-blur-xl transition active:scale-95";

  return (
    <div
      className="absolute inset-0 z-[185] flex items-center justify-center bg-black/45 p-3 backdrop-blur-md"
      role="dialog"
      aria-label="Siri call with Raven"
    >
      <div className="mac-glass flex max-h-full w-[min(420px,94vw)] flex-col items-center rounded-[28px] px-6 pb-6 pt-8 text-white">
        <RavenAvatar size={104} pulse={status === "calling"} />
        <h2 className="mt-4 text-[24px] font-bold">Raven</h2>
        <p className="mt-0.5 text-[13px] text-white/70">
          Muse call · no video · {timer}
        </p>
        <p role="status" className="mt-2 text-[14px] font-medium text-white/90">
          {statusText}
        </p>

        {/* Waveform */}
        <div aria-hidden className="mt-4 flex h-8 items-center gap-[3px]">
          {Array.from({ length: 24 }).map((_, i) => (
            <span
              key={i}
              className={`w-[3px] rounded-full bg-white/85 ${active ? "mac-wave" : ""}`}
              style={{
                height: active ? undefined : 4,
                animationDelay: `${(i % 8) * 90}ms`,
              }}
            />
          ))}
        </div>

        <div
          ref={scrollRef}
          className="mt-4 max-h-44 min-h-[64px] w-full overflow-y-auto rounded-2xl bg-black/25 px-3.5 py-3 text-[13.5px] leading-relaxed"
          aria-label="Call transcript"
        >
          {transcript.map((m, i) => (
            <p key={i} className="mb-1.5 last:mb-0">
              <span className="font-semibold text-white/60">
                {m.role === "raven" ? "Raven: " : "You: "}
              </span>
              {m.content}
            </p>
          ))}
          {interim && (
            <p className="mb-0 text-white/70">
              <span className="font-semibold text-white/60">You: </span>
              {interim}…
            </p>
          )}
          {voiceNote && <p className="mt-1.5 text-[12.5px] text-white/70">{voiceNote}</p>}
        </div>

        {showKeyboard && (
          <form
            className="mt-3 flex w-full gap-2"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              const text = typed.trim();
              if (!text) return;
              setTyped("");
              void handleUtterance(text);
            }}
          >
            <input
              {...FIELDS.chatWithRaven.messages.content}
              aria-label="Type to Raven"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="Type to Raven…"
              className="h-[38px] min-w-0 flex-1 rounded-full bg-white/20 px-4 text-[14px] text-white placeholder-white/60 shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.3)] outline-none backdrop-blur-xl focus:bg-white/28"
            />
            <button
              type="submit"
              aria-label="Send to Raven"
              className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full bg-white text-black transition active:scale-95"
            >
              <Send size={16} />
            </button>
          </form>
        )}

        <div className="mt-6 flex items-center gap-5">
          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              aria-label={muted ? "Unmute" : "Mute"}
              aria-pressed={muted}
              onClick={toggleMute}
              className={`${controlBtn} ${muted ? "bg-white text-black" : "bg-white/20 hover:bg-white/30"}`}
            >
              {muted ? <MicOff size={22} /> : <Mic size={22} />}
            </button>
            <span className="text-[11px] text-white/75">{muted ? "Unmute" : "Mute"}</span>
          </div>
          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              aria-label="End call"
              onClick={endCall}
              className={`${controlBtn} !h-16 !w-16 bg-[#ff3b30] hover:bg-[#ff5147]`}
            >
              <PhoneOff size={26} />
            </button>
            <span className="text-[11px] text-white/75">End</span>
          </div>
          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              aria-label={speaker ? "Speaker off" : "Speaker on"}
              aria-pressed={speaker}
              onClick={toggleSpeaker}
              className={`${controlBtn} ${speaker ? "bg-white/20 hover:bg-white/30" : "bg-white text-black"}`}
            >
              {speaker ? <Volume2 size={22} /> : <VolumeX size={22} />}
            </button>
            <span className="text-[11px] text-white/75">Speaker</span>
          </div>
          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              aria-label={showKeyboard ? "Hide keyboard" : "Type instead"}
              aria-pressed={showKeyboard}
              onClick={() => setShowKeyboard((v) => !v)}
              className={`${controlBtn} ${showKeyboard ? "bg-white text-black" : "bg-white/20 hover:bg-white/30"}`}
            >
              <Keyboard size={22} />
            </button>
            <span className="text-[11px] text-white/75">Type</span>
          </div>
        </div>
        <p className="mt-5 text-center text-[11.5px] leading-snug text-white/55">
          Audio only — no camera. Try “Open Chess”, “What's the weather?”,
          or just talk.
        </p>
      </div>
    </div>
  );
}
