// The Muse app (chat with Raven, Brian's assistant) and the Siri
// button's no-video call with Raven. Replies are generated live by the
// chatWithRaven server action; desktop commands (play music, send
// mail/messages, Clock timers/alarms, open apps, voice) run for real
// on this desktop first.

import {
useCallback,
useEffect,
useRef,
useState,
type CSSProperties,
type FormEvent,
type ReactNode,
} from "react";
import {
AudioLines,
Check,
Keyboard,
Link2,
Mail,
Mic,
MicOff,
Music2,
Phone,
PhoneOff,
Play,
RefreshCw,
Send,
Trash2,
Volume2,
VolumeX,
X,
} from "lucide-react";
import { api } from "./api";
import { actionFields } from "./shims";
import {
APPS,
CLOCK_KEY,
SiriOrb,
dispatchAppCommand,
parseClockStore,
useAppCommand,
writeClockStore,
type AppId,
type AppProps,
type OS,
} from "./os";

const FIELDS = actionFields();

export interface ChatMessage {
  role: "user" | "raven";
  content: string;
}

// Siri-style orb: the Muse app and Raven call wear Siri's colorful
// swirling sphere, so Muse looks like the Siri app throughout.
export function RavenAvatar({ size = 44, pulse = false }: { size?: number; pulse?: boolean }) {
  return <SiriOrb size={size} pulse={pulse} />;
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

// ---------------- Raven's voice ----------------
// What Raven sounds like on the Siri call: pick any voice this device
// offers, plus pitch/speed presets. Saved per account, so each person
// on this desktop hears Raven their way. ("Change your voice to
// deeper" works too — see runDesktopCommand.)

export interface VoicePrefs {
  voiceURI: string; // "" = device default
  pitch: number; // 0.5–1.8
  rate: number; // 0.6–1.4
  preset: string;
}

export const VOICE_KEY = "app.raven.voice.v1";

export const VOICE_PRESETS: Array<{
  name: string;
  pitch: number;
  rate: number;
}> = [
  { name: "Default", pitch: 1, rate: 1.02 },
  { name: "Deep", pitch: 0.55, rate: 0.94 },
  { name: "Warm", pitch: 0.8, rate: 0.96 },
  { name: "Bright", pitch: 1.45, rate: 1.06 },
  { name: "Calm", pitch: 0.85, rate: 0.86 },
  { name: "Energetic", pitch: 1.15, rate: 1.2 },
  { name: "Robot", pitch: 0.3, rate: 0.88 },
];

export function loadVoicePrefs(os: OS): VoicePrefs {
  const fallback: VoicePrefs = {
    voiceURI: "",
    pitch: 1,
    rate: 1.02,
    preset: "Default",
  };
  try {
    const raw = os.settings[VOICE_KEY];
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<VoicePrefs>;
    return {
      voiceURI: typeof parsed.voiceURI === "string" ? parsed.voiceURI : "",
      pitch:
        typeof parsed.pitch === "number"
          ? Math.min(1.8, Math.max(0.3, parsed.pitch))
          : 1,
      rate:
        typeof parsed.rate === "number"
          ? Math.min(1.5, Math.max(0.5, parsed.rate))
          : 1.02,
      preset: typeof parsed.preset === "string" ? parsed.preset : "Custom",
    };
  } catch {
    return fallback;
  }
}

export function saveVoicePrefs(os: OS, prefs: VoicePrefs): void {
  os.setSetting(VOICE_KEY, JSON.stringify(prefs));
}

function deviceVoices(): SpeechSynthesisVoice[] {
  if (!("speechSynthesis" in window)) return [];
  const all = window.speechSynthesis.getVoices();
  // English voices first, then the rest, each A–Z.
  return [...all].sort((a, b) => {
    const ae = a.lang.toLowerCase().startsWith("en") ? 0 : 1;
    const be = b.lang.toLowerCase().startsWith("en") ? 0 : 1;
    return ae - be || a.name.localeCompare(b.name);
  });
}

/**
 * Speaks `text` in Raven's chosen voice. Returns false if no speech.
 * `onDone` is guaranteed to fire exactly once: some browsers silently
 * drop an utterance (autoplay policy, no voices, Chrome's paused-
 * synthesis bug) and never fire onend/onerror, which used to leave the
 * Siri call stuck "speaking" and never start listening. A watchdog
 * sized to the text length covers that, and resume() nudges Chrome
 * out of its long-utterance pause.
 */
export function speakAsRaven(
  text: string,
  prefs: VoicePrefs,
  onDone?: () => void,
): boolean {
  if (!("speechSynthesis" in window)) {
    onDone?.();
    return false;
  }
  let resume: ReturnType<typeof setInterval> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    if (resume !== undefined) clearInterval(resume);
    if (watchdog !== undefined) clearTimeout(watchdog);
    onDone?.();
  };
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    const voice = deviceVoices().find((v) => v.voiceURI === prefs.voiceURI);
    if (voice) utter.voice = voice;
    utter.pitch = prefs.pitch;
    utter.rate = prefs.rate;
    utter.onend = finish;
    utter.onerror = finish;
    window.speechSynthesis.speak(utter);
    resume = setInterval(() => {
      try {
        window.speechSynthesis.resume();
      } catch {
        /* no speech */
      }
    }, 4000);
    const estimateMs = Math.min(
      60000,
      2000 + (text.length * 110) / Math.max(0.5, prefs.rate),
    );
    watchdog = setTimeout(finish, estimateMs);
    return true;
  } catch {
    finish();
    return false;
  }
}

export function VoiceSettings({
  os,
  variant = "window",
  onClose,
}: {
  os: OS;
  variant?: "window" | "call";
  onClose?: () => void;
}) {
  const prefs = loadVoicePrefs(os);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() =>
    deviceVoices(),
  );
  const first = os.userName.split(" ")[0] || os.userName;
  const dark = variant === "call";

  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    const update = () => setVoices(deviceVoices());
    update();
    window.speechSynthesis.addEventListener("voiceschanged", update);
    return () =>
      window.speechSynthesis.removeEventListener("voiceschanged", update);
  }, []);

  const update = (next: VoicePrefs) => saveVoicePrefs(os, next);
  const preview = () =>
    speakAsRaven(
      `Hi ${first}, I'm Raven. This is how I'll sound on our calls.`,
      prefs,
    );

  const labelCls = dark
    ? "text-[12px] font-semibold text-white/70"
    : "text-[12px] font-semibold text-[var(--win-dim)]";
  const chip = (active: boolean) =>
    `rounded-full px-3 py-1.5 text-[12.5px] font-medium transition active:scale-95 ${
      active
        ? "bg-[var(--accent)] text-white"
        : dark
          ? "bg-white/18 text-white hover:bg-white/28"
          : "bg-black/8 hover:bg-black/13 dark:bg-white/10 dark:hover:bg-white/16"
    }`;

  return (
    <div
      className={
        dark
          ? "w-full rounded-2xl bg-black/25 px-4 py-3.5 text-left text-white"
          : "border-b border-[var(--win-border)] px-4 py-3.5"
      }
      aria-label="Raven voice settings"
    >
      <div className="flex items-center gap-2">
        <AudioLines size={16} aria-hidden />
        <p className="flex-1 text-[14px] font-semibold">Raven's voice</p>
        <button
          type="button"
          onClick={preview}
          className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-semibold transition active:scale-95 ${
            dark
              ? "bg-white text-black"
              : "bg-[var(--accent)] text-white hover:brightness-110"
          }`}
        >
          <Play size={13} fill="currentColor" /> Preview
        </button>
        {onClose && (
          <button
            type="button"
            aria-label="Close voice settings"
            onClick={onClose}
            className={`flex h-7 w-7 items-center justify-center rounded-full ${
              dark ? "bg-white/18 text-white" : "mac-btn"
            }`}
          >
            <X size={14} />
          </button>
        )}
      </div>

      <p className={`${labelCls} mt-3`}>Style</p>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {VOICE_PRESETS.map((preset) => (
          <button
            key={preset.name}
            type="button"
            aria-pressed={prefs.preset === preset.name}
            className={chip(prefs.preset === preset.name)}
            onClick={() => {
              const next = {
                ...prefs,
                pitch: preset.pitch,
                rate: preset.rate,
                preset: preset.name,
              };
              update(next);
              speakAsRaven(
                `Hi ${first}, I'm Raven. How's this voice?`,
                next,
              );
            }}
          >
            {preset.name}
          </button>
        ))}
      </div>

      <p className={`${labelCls} mt-3.5`}>Voice on this device</p>
      {voices.length > 0 ? (
        <select
          aria-label="Raven voice"
          value={prefs.voiceURI}
          onChange={(e) => {
            const next = { ...prefs, voiceURI: e.target.value };
            update(next);
            speakAsRaven(`Hi ${first}, I'm Raven. How's this voice?`, next);
          }}
          className={`mt-1.5 h-9 w-full rounded-lg px-2 text-[13px] outline-none ${
            dark
              ? "bg-white/18 text-white [&>option]:text-black"
              : "bg-black/8 dark:bg-white/10"
          }`}
        >
          <option value="">Device default voice</option>
          {voices.map((v) => (
            <option key={v.voiceURI} value={v.voiceURI}>
              {v.name} ({v.lang})
            </option>
          ))}
        </select>
      ) : (
        <p
          className={`mt-1 text-[12.5px] leading-relaxed ${dark ? "text-white/70" : "text-[var(--win-dim)]"}`}
        >
          This browser isn't offering any voices to pick from — the style,
          pitch, and speed below still change how Raven sounds.
        </p>
      )}

      <div className="mt-3.5 grid grid-cols-2 gap-4">
        <label className="block">
          <span className={labelCls}>
            Pitch · {prefs.pitch < 0.8 ? "deep" : prefs.pitch > 1.25 ? "high" : "natural"}
          </span>
          <input
            aria-label="Raven voice pitch"
            type="range"
            min={0.3}
            max={1.8}
            step={0.05}
            value={prefs.pitch}
            onChange={(e) =>
              update({
                ...prefs,
                pitch: Number(e.target.value),
                preset: "Custom",
              })
            }
            className="mac-slider-thin w-full"
            style={
              {
                "--fill": `${((prefs.pitch - 0.3) / 1.5) * 100}%`,
              } as CSSProperties
            }
          />
        </label>
        <label className="block">
          <span className={labelCls}>
            Speed · {prefs.rate < 0.9 ? "slow" : prefs.rate > 1.12 ? "fast" : "natural"}
          </span>
          <input
            aria-label="Raven voice speed"
            type="range"
            min={0.5}
            max={1.5}
            step={0.02}
            value={prefs.rate}
            onChange={(e) =>
              update({
                ...prefs,
                rate: Number(e.target.value),
                preset: "Custom",
              })
            }
            className="mac-slider-thin w-full"
            style={
              {
                "--fill": `${((prefs.rate - 0.5) / 1) * 100}%`,
              } as CSSProperties
            }
          />
        </label>
      </div>
      <p
        className={`mt-2 text-[11.5px] leading-snug ${dark ? "text-white/55" : "text-[var(--win-dim)]"}`}
      >
        Saved for your account. Raven uses this voice on Siri calls — or
        just say “change your voice to deeper”.
      </p>
    </div>
  );
}

// Desktop commands Raven can really carry out here: open apps, play
// music in Spotify, send mail/messages (local stores in the space;
// prefilled compose + explicit Send click in standalone bridge mode),
// run Clock (timer/alarm/stopwatch), reminders, appearance, voice.
// Returns the spoken/shown reply (and whether to close the call), or
// null to ask Raven the model.

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  fifteen: 15, twenty: 20, thirty: 30, forty: 40, fortyfive: 45,
  fifty: 50, sixty: 60, ninety: 90,
};

function parseDurationSec(text: string): number | null {
  const cleaned = text
    .toLowerCase()
    .replace(/forty[-\s]five/g, "fortyfive")
    .replace(/half an hour/g, "30 minutes")
    .replace(/an hour/g, "1 hour");
  let total = 0;
  let found = false;
  const re =
    /(\d+(?:\.\d+)?|[a-z]+)\s*(hours?|hrs?|minutes?|mins?|seconds?|secs?)\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(cleaned)) !== null) {
    const rawNum = m[1] ?? "";
    const num = /^\d/.test(rawNum)
      ? parseFloat(rawNum)
      : NUMBER_WORDS[rawNum];
    if (num === undefined || Number.isNaN(num)) continue;
    const unit = m[2] ?? "";
    total += unit.startsWith("h")
      ? num * 3600
      : unit.startsWith("m")
        ? num * 60
        : num;
    found = true;
  }
  if (!found) {
    const bare = cleaned.match(/\b(\d{1,3})\b/);
    if (bare) return parseInt(bare[1] ?? "0", 10) * 60; // "timer for 10" = 10 min
    return null;
  }
  return Math.round(total);
}

function fmtDuration(totalSec: number): string {
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const parts: string[] = [];
  if (h) parts.push(`${h} hour${h === 1 ? "" : "s"}`);
  if (m) parts.push(`${m} minute${m === 1 ? "" : "s"}`);
  if (s && !h) parts.push(`${s} second${s === 1 ? "" : "s"}`);
  return parts.join(" ") || "0 seconds";
}

/** "7", "7:30", "7 am", "7:30 pm", "noon", "midnight" -> "HH:MM". */
function parseClockTime(text: string): string | null {
  const t = text.toLowerCase().trim();
  if (t.includes("noon")) return "12:00";
  if (t.includes("midnight")) return "00:00";
  const m = t.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?/);
  if (!m) return null;
  let hour = parseInt(m[1] ?? "0", 10);
  const minute = parseInt(m[2] ?? "0", 10);
  const meridiem = m[3];
  if (hour > 23 || minute > 59) return null;
  if (meridiem?.startsWith("p") && hour < 12) hour += 12;
  if (meridiem?.startsWith("a") && hour === 12) hour = 0;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function fmtAlarmTime(hhmm: string): string {
  const [h = 0, min = 0] = hhmm.split(":").map(Number);
  const d = new Date();
  d.setHours(h, min, 0, 0);
  return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

const stripQuotes = (s: string) =>
  s.trim().replace(/^["“”']+|["“”']+$/g, "").trim();

const titleCaseName = (s: string) =>
  s
    .trim()
    .split(/\s+/)
    .map((w) => (w.includes("@") ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");

/** Finds a contact's email by name from the Contacts store, if saved. */
function contactEmail(os: OS, name: string): string | null {
  try {
    const raw = os.settings["app.contacts.v1"];
    if (!raw) return null;
    const store = JSON.parse(raw) as {
      contacts?: Array<{ first: string; last: string; email: string }>;
    };
    const wanted = name.toLowerCase();
    const hit = (store.contacts ?? []).find((c) => {
      const full = `${c.first} ${c.last}`.trim().toLowerCase();
      return (
        c.email &&
        (full === wanted ||
          c.first.toLowerCase() === wanted ||
          full.includes(wanted))
      );
    });
    return hit?.email ?? null;
  } catch {
    return null;
  }
}

interface MailStoreMsg {
  id: string;
  box: "inbox" | "drafts" | "sent" | "trash";
  to: string;
  subject: string;
  body: string;
  date: string;
  read: boolean;
  starred: boolean;
}

function readJsonSetting<T>(os: OS, key: string, fallback: T): T {
  try {
    const raw = os.settings[key];
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

const CITY_TIMEZONES: Record<string, string> = {
  fairbanks: "America/Anchorage",
  anchorage: "America/Anchorage",
  "new york": "America/New_York",
  chicago: "America/Chicago",
  denver: "America/Denver",
  "los angeles": "America/Los_Angeles",
  seattle: "America/Los_Angeles",
  london: "Europe/London",
  paris: "Europe/Paris",
  tokyo: "Asia/Tokyo",
  sydney: "Australia/Sydney",
  honolulu: "Pacific/Honolulu",
  hawaii: "Pacific/Honolulu",
};

export function runDesktopCommand(
  raw: string,
  os: OS,
  openApp: (app: AppId, opts?: { path?: string; pane?: string }) => void,
): { reply: string; closeAfter?: boolean } | null {
  const q = raw.trim();
  const lower = q.toLowerCase().replace(/[.!]+$/, "");
  const openSoon = (app: AppId) => setTimeout(() => openApp(app), 450);

  // ---- what can you do ----
  if (
    /^(what can you do|help|what do you do)$/.test(lower) ||
    lower.includes("what can you do")
  ) {
    return {
      reply:
        "I can run this desktop: play music (“Play Taylor Swift”, “pause”, “next song”), " +
        "send mail and messages (“Message Sam saying I'm on my way”), work the Clock " +
        "(“Set a timer for 10 minutes”, “Wake me at 7 AM”, “Start the stopwatch”), " +
        "open apps, set reminders, check the weather, and change my voice " +
        "(“Change your voice to deeper”). Try one.",
    };
  }

  // ---- Raven's voice ----
  const voiceMatch = lower.match(
    /(?:change|set|make) your voice(?: to)?\s+(.+)$|speak\s+(deeper|higher|faster|slower|calmer|brighter)$|voice settings$/,
  );
  if (voiceMatch || lower === "change your voice") {
    const wanted = (voiceMatch?.[1] ?? voiceMatch?.[2] ?? "").trim();
    const prefs = loadVoicePrefs(os);
    const preset = VOICE_PRESETS.find(
      (p) =>
        p.name.toLowerCase() === wanted ||
        (wanted === "deeper" && p.name === "Deep") ||
        (wanted === "higher" && p.name === "Bright") ||
        (wanted === "calmer" && p.name === "Calm") ||
        (wanted === "brighter" && p.name === "Bright") ||
        (wanted === "normal" && p.name === "Default"),
    );
    if (preset) {
      saveVoicePrefs(os, {
        ...prefs,
        pitch: preset.pitch,
        rate: preset.rate,
        preset: preset.name,
      });
      return {
        reply: `Done — my voice is set to ${preset.name}. You can fine-tune it in the Muse app's voice settings.`,
      };
    }
    if (wanted === "faster" || wanted === "slower") {
      const rate = Math.min(
        1.5,
        Math.max(0.5, prefs.rate + (wanted === "faster" ? 0.15 : -0.15)),
      );
      saveVoicePrefs(os, { ...prefs, rate, preset: "Custom" });
      return { reply: `OK, I'll speak ${wanted} from now on.` };
    }
    // No style named: open the picker in the Muse app.
    dispatchAppCommand(os, { app: "muse", action: "voiceSettings" });
    openSoon("muse");
    return {
      reply:
        "Here's my voice settings — pick a style or a device voice and tap Preview to hear it.",
      closeAfter: true,
    };
  }

  // ---- Clock: timer ----
  if (/(cancel|stop|clear|delete).*(timer)|timer.*(cancel|stop)/.test(lower)) {
    const store = parseClockStore(os.settings[CLOCK_KEY]);
    if (!store.timer) return { reply: "There's no timer running." };
    writeClockStore(os, { ...store, timer: null });
    return { reply: "Timer cancelled." };
  }
  if (/how (long|much time).*(timer|left)|timer.*(left|remaining)/.test(lower)) {
    const store = parseClockStore(os.settings[CLOCK_KEY]);
    if (!store.timer) return { reply: "There's no timer running." };
    const left = Math.max(0, Math.ceil((store.timer.endsAt - Date.now()) / 1000));
    return { reply: `${fmtDuration(left)} left on the timer.` };
  }
  if (/^(set |start )?(a )?timer$/.test(lower)) {
    return { reply: "How long? Try “Set a timer for 10 minutes.”" };
  }
  const timerMatch = lower.match(
    /^(?:set |start )?(?:a )?timer(?: for)?\s+(.+)$/,
  );
  if (timerMatch) {
    const rest = timerMatch[1] ?? "";
    const labelMatch = rest.match(/^(.*?)\s+(?:called|named|for the)\s+(.+)$/);
    const durationText = labelMatch ? (labelMatch[1] ?? rest) : rest;
    const totalSec = parseDurationSec(durationText);
    if (!totalSec || totalSec <= 0) {
      return {
        reply: "How long should the timer be? Try “Set a timer for 10 minutes.”",
      };
    }
    const store = parseClockStore(os.settings[CLOCK_KEY]);
    writeClockStore(os, {
      ...store,
      timer: {
        endsAt: Date.now() + totalSec * 1000,
        totalSec,
        label: labelMatch ? stripQuotes(labelMatch[2] ?? "") : "",
      },
    });
    dispatchAppCommand(os, { app: "clock", action: "showTab", tab: "timer" });
    openSoon("clock");
    return {
      reply: `Timer set for ${fmtDuration(totalSec)}. It'll ring here even if you close Clock.`,
      closeAfter: true,
    };
  }

  // ---- Clock: alarm ----
  if (/(cancel|delete|remove|turn off).*(alarm)/.test(lower)) {
    const store = parseClockStore(os.settings[CLOCK_KEY]);
    if (store.alarms.length === 0) return { reply: "You have no alarms set." };
    const timeText = lower.match(/(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/)?.[1];
    const target = timeText ? parseClockTime(timeText) : null;
    const kept = target
      ? store.alarms.filter((a) => a.time !== target)
      : store.alarms.slice(0, -1);
    if (kept.length === store.alarms.length)
      return { reply: "I couldn't find that alarm." };
    writeClockStore(os, { ...store, alarms: kept });
    return {
      reply: target
        ? `Alarm for ${fmtAlarmTime(target)} deleted.`
        : "Deleted your most recent alarm.",
    };
  }
  const alarmMatch = lower.match(
    /(?:set (?:an? )?alarm(?: for)?|wake me(?: up)?(?: at)?|alarm(?: for)?)\s+(.+)$/,
  );
  if (alarmMatch && /(alarm|wake me)/.test(lower)) {
    const rest = alarmMatch[1] ?? "";
    const labelMatch = rest.match(/^(.*?)\s+(?:called|named|label(?:led)?)\s+(.+)$/);
    const timeText = labelMatch ? (labelMatch[1] ?? rest) : rest;
    const time = parseClockTime(timeText);
    if (!time) {
      return { reply: "What time should the alarm be? Try “Wake me at 7 AM.”" };
    }
    const store = parseClockStore(os.settings[CLOCK_KEY]);
    const label = labelMatch ? stripQuotes(labelMatch[2] ?? "") : "Alarm";
    writeClockStore(os, {
      ...store,
      alarms: [
        ...store.alarms.filter((a) => a.time !== time),
        { id: `${Date.now()}`, time, label, enabled: true },
      ],
    });
    dispatchAppCommand(os, { app: "clock", action: "showTab", tab: "alarms" });
    openSoon("clock");
    return {
      reply: `Alarm set for ${fmtAlarmTime(time)}. It rings while Mac-and-chOS is open.`,
      closeAfter: true,
    };
  }
  if (/what alarms|my alarms|list alarms/.test(lower)) {
    const store = parseClockStore(os.settings[CLOCK_KEY]);
    const on = store.alarms.filter((a) => a.enabled);
    if (on.length === 0) return { reply: "You have no alarms turned on." };
    return {
      reply: `Your alarms: ${on
        .map((a) => `${fmtAlarmTime(a.time)}${a.label && a.label !== "Alarm" ? ` (${a.label})` : ""}`)
        .join(", ")}.`,
    };
  }

  // ---- Clock: stopwatch ----
  if (/(start|stop|pause|reset|lap).*(stopwatch)|stopwatch/.test(lower)) {
    const store = parseClockStore(os.settings[CLOCK_KEY]);
    const sw = store.stopwatch;
    const elapsed = sw.elapsedMs + (sw.startedAt ? Date.now() - sw.startedAt : 0);
    let reply: string;
    if (/^(open|show)/.test(lower)) {
      reply = "Here's the stopwatch.";
    } else if (lower.includes("lap") && sw.startedAt) {
      writeClockStore(os, {
        ...store,
        stopwatch: { ...sw, laps: [elapsed, ...sw.laps] },
      });
      reply = `Lap ${sw.laps.length + 1}: ${fmtDuration(Math.round(elapsed / 1000))}.`;
    } else if (/\b(stop|pause|halt)\b/.test(lower)) {
      if (!sw.startedAt) return { reply: "The stopwatch isn't running." };
      writeClockStore(os, {
        ...store,
        stopwatch: { ...sw, startedAt: null, elapsedMs: elapsed },
      });
      reply = `Stopwatch stopped at ${fmtDuration(Math.round(elapsed / 1000))}.`;
    } else if (lower.includes("reset")) {
      writeClockStore(os, {
        ...store,
        stopwatch: { startedAt: null, elapsedMs: 0, laps: [] },
      });
      reply = "Stopwatch reset.";
    } else {
      if (sw.startedAt) return { reply: "The stopwatch is already running." };
      writeClockStore(os, {
        ...store,
        stopwatch: { ...sw, startedAt: Date.now() },
      });
      reply = "Stopwatch started.";
    }
    dispatchAppCommand(os, {
      app: "clock",
      action: "showTab",
      tab: "stopwatch",
    });
    openSoon("clock");
    return { reply, closeAfter: true };
  }

  // ---- Email ----
  const emailMatch = q.match(
    /^(?:send|write|compose|draft)?\s*(?:an?\s+)?(?:e-?mail|message via mail)\s+to\s+(.+)$/i,
  ) ?? q.match(/^e-?mail\s+(.+)$/i);
  if (emailMatch) {
    let rest = (emailMatch[1] ?? "").trim();
    let subject = "";
    let body = "";
    const subjectMatch = rest.match(
      /^(.+?)\s+(?:about|with subject|subject:?)\s+(.+?)(?:\s+saying\s+|\s*:\s*)(.+)$/i,
    );
    const sayingMatch = rest.match(/^(.+?)\s+(?:saying|that says|with the message)\s+(.+)$/i);
    const colonMatch = rest.match(/^(.+?)\s*:\s*(.+)$/);
    let toRaw = rest;
    if (subjectMatch) {
      toRaw = subjectMatch[1] ?? "";
      subject = stripQuotes(subjectMatch[2] ?? "");
      body = stripQuotes(subjectMatch[3] ?? "");
    } else if (sayingMatch) {
      toRaw = sayingMatch[1] ?? "";
      body = stripQuotes(sayingMatch[2] ?? "");
    } else if (colonMatch && !rest.includes("@")) {
      toRaw = colonMatch[1] ?? "";
      body = stripQuotes(colonMatch[2] ?? "");
    } else if (colonMatch) {
      // "email sam@example.com: hello" — colon after the address
      const addr = rest.match(/^(\S+@\S+)\s*:\s*(.+)$/);
      if (addr) {
        toRaw = addr[1] ?? "";
        body = stripQuotes(addr[2] ?? "");
      }
    }
    toRaw = toRaw.trim().replace(/\s+saying$/, "");
    const to = toRaw.includes("@")
      ? toRaw.replace(/[<>]/g, "")
      : (contactEmail(os, toRaw) ?? titleCaseName(toRaw));
    const draftOnly = /^(write|compose|draft)\b/i.test(q) || !body;
    if (!subject && body) {
      subject = body.length > 48 ? `${body.slice(0, 45)}…` : body;
    }

    // On Brian's account, Mail is his real Gmail once connected (the
    // server records that in gmail.meta.v1, visible in his settings).
    const gmailConnected =
      os.isOwner &&
      readJsonSetting<{ connected?: boolean }>(os, "gmail.meta.v1", {})
        .connected === true;
    if (os.mailBridge || gmailConnected || draftOnly || !to.includes("@")) {
      // Real sending (Gmail or standalone) or an unfinished draft: fill
      // the compose window; the Send click stays the user's.
      dispatchAppCommand(os, {
        app: "mail",
        action: "compose",
        to,
        subject,
        body,
      });
      openSoon("mail");
      return {
        reply: !to.includes("@")
          ? `I opened Mail with a draft to ${to} — add their email address, check it over, and hit Send.`
          : gmailConnected
            ? `Ready in Mail, addressed to ${to}. Hit Send and it goes out through your Gmail — Muse may ask you to approve it.`
            : os.mailBridge
              ? `Ready in Mail, addressed to ${to}. Hit Send and it goes through Mail on your Mac.`
              : `Draft ready in Mail to ${to} — add what you'd like to say and hit Send.`,
        closeAfter: true,
      };
    }
    // Local mode: complete it in the Mail store and show Sent.
    const store = readJsonSetting<{ messages: MailStoreMsg[] }>(
      os,
      "app.mail.v1",
      { messages: [] },
    );
    const msg: MailStoreMsg = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      box: "sent",
      to,
      subject,
      body,
      date: new Date().toISOString(),
      read: true,
      starred: false,
    };
    os.setSetting(
      "app.mail.v1",
      JSON.stringify({ messages: [msg, ...store.messages] }).slice(0, 115000),
    );
    dispatchAppCommand(os, { app: "mail", action: "showSent", messageId: msg.id });
    openSoon("mail");
    return {
      reply: os.isOwner
        ? `Done — your email to ${to} is in Mail's Sent, but Gmail isn't connected yet, so it stayed on this desktop. Connect Gmail in Mail and Send will deliver for real.`
        : `Done — your email to ${to} is in Mail's Sent. On this account Mail is local-only, so it stays on this desktop.`,
      closeAfter: true,
    };
  }
  if (/^(open|check|show)( my)? (e-?mail|inbox)$/.test(lower) || lower === "check my email") {
    dispatchAppCommand(os, { app: "mail", action: "showBox", tab: "inbox" });
    openSoon("mail");
    return { reply: "Here's your Mail inbox.", closeAfter: true };
  }

  // ---- Messages ----
  const messageMatch =
    q.match(
      /^(?:send\s+)?(?:an?\s+)?(?:i-?message|text|message)\s+(?:to\s+)?(.+)$/i,
    ) ?? q.match(/^text\s+(.+)$/i);
  if (messageMatch && !/^(message|text)$/.test(lower)) {
    const rest = (messageMatch[1] ?? "").trim();
    const saying = rest.match(/^(.+?)\s+(?:saying|that says|with the message)\s+(.+)$/i);
    const colon = rest.match(/^(.+?)\s*:\s*(.+)$/);
    let nameRaw = rest;
    let text = "";
    if (saying) {
      nameRaw = saying[1] ?? "";
      text = stripQuotes(saying[2] ?? "");
    } else if (colon) {
      nameRaw = colon[1] ?? "";
      text = stripQuotes(colon[2] ?? "");
    }
    const name = titleCaseName(nameRaw.replace(/\s+saying$/, ""));
    if (!name) return { reply: "Who should I message?" };

    // iMessage sign-in comes first, like a real Mac: Apple Account
    // email + phone number, no password.
    const identity = readJsonSetting<{ appleEmail?: string; phone?: string } | null>(
      os,
      "app.messages.identity.v1",
      null,
    );
    if (!identity?.phone) {
      openSoon("messages");
      return {
        reply:
          "Sign in to iMessage first — Messages is open with the sign-in screen. It asks for your Apple Account email and phone number, no password.",
        closeAfter: true,
      };
    }

    if (os.messagesBridge) {
      // Real iMessage: prefill the thread; Send click stays the user's.
      dispatchAppCommand(os, {
        app: "messages",
        action: "openThread",
        name,
        draft: text,
      });
      openSoon("messages");
      return {
        reply: text
          ? `Ready in Messages for ${name} — hit Send and it goes through Messages on your Mac.`
          : `Opened your conversation with ${name} in Messages.`,
        closeAfter: true,
      };
    }
    if (text) {
      // Local mode: add it to the thread and show it, honestly labeled.
      const store = readJsonSetting<{
        threads: Array<{
          id: string;
          name: string;
          messages: Array<{
            id: string;
            text: string;
            date: string;
            via?: "local" | "imessage";
            failed?: boolean;
          }>;
        }>;
      }>(os, "app.messages.v1", { threads: [] });
      const existing = store.threads.find(
        (t) => t.name.toLowerCase() === name.toLowerCase(),
      );
      const entry = {
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        text,
        date: new Date().toISOString(),
        via: "local" as const,
      };
      const threads = existing
        ? store.threads.map((t) =>
            t.id === existing.id
              ? { ...t, messages: [...t.messages, entry] }
              : t,
          )
        : [
            {
              id: `${Date.now().toString(36)}-t`,
              name,
              messages: [entry],
            },
            ...store.threads,
          ];
      os.setSetting(
        "app.messages.v1",
        JSON.stringify({ threads }).slice(0, 115000),
      );
      dispatchAppCommand(os, { app: "messages", action: "openThread", name });
      openSoon("messages");
      return {
        reply: `Done — your message to ${name} is in Messages. In this space Messages is local-only, so it isn't sent to anyone; the standalone app on your Mac sends real iMessages.`,
        closeAfter: true,
      };
    }
    dispatchAppCommand(os, { app: "messages", action: "openThread", name });
    openSoon("messages");
    return { reply: `Opened your conversation with ${name}.`, closeAfter: true };
  }

  // ---- Music transport ----
  if (/^(pause|stop)( the)?( music| song| spotify)?$/.test(lower)) {
    dispatchAppCommand(os, { app: "spotify", action: "pause" });
    return { reply: "Paused." };
  }
  if (/^(resume|unpause|keep playing|play)$/.test(lower)) {
    dispatchAppCommand(os, { app: "spotify", action: "resume" });
    openSoon("spotify");
    return { reply: "Playing.", closeAfter: true };
  }
  if (/^(next|skip)( song| track)?$/.test(lower)) {
    dispatchAppCommand(os, { app: "spotify", action: "next" });
    return { reply: "Next song." };
  }
  if (/^(previous|last|back)( song| track)?$/.test(lower) || lower === "go back") {
    dispatchAppCommand(os, { app: "spotify", action: "previous" });
    return { reply: "Going back." };
  }
  if (/^(shuffle|turn shuffle (on|off)|toggle shuffle)$/.test(lower)) {
    dispatchAppCommand(os, { app: "spotify", action: "shuffle" });
    return { reply: "Shuffle toggled in Spotify." };
  }
  if (/what('s| is) (playing|this song)/.test(lower)) {
    const nowPlaying = readJsonSetting<{
      title: string;
      artist: string;
      playing: boolean;
    } | null>(os, "app.spotify.nowPlaying", null);
    if (!nowPlaying?.title)
      return { reply: "Nothing's playing in Spotify right now. Want me to put something on?" };
    return {
      reply: `${nowPlaying.playing ? "Now playing" : "Paused on"} “${nowPlaying.title}” by ${nowPlaying.artist}.`,
    };
  }
  const volumeMatch = lower.match(
    /(?:set )?(?:the )?volume(?: to)?\s+(\d{1,3})|volume (up|down)|turn it (up|down)/,
  );
  if (volumeMatch) {
    const current = Number(os.settings["volume"] ?? 70);
    const next = volumeMatch[1]
      ? Math.min(100, Math.max(0, parseInt(volumeMatch[1], 10)))
      : Math.min(
          100,
          Math.max(0, current + ((volumeMatch[2] ?? volumeMatch[3]) === "up" ? 15 : -15)),
        );
    os.setSetting("volume", String(next));
    return { reply: `Volume ${next}%.` };
  }

  // ---- Play music ----
  const playMatch = q.match(
    /^(?:shuffle\s+play|play|put on|listen to)\s+(.+)$/i,
  );
  if (playMatch) {
    let query = stripQuotes(playMatch[1] ?? "")
      .replace(/\s+on spotify$/i, "")
      .replace(/^some\s+/i, "")
      .replace(/^music by\s+/i, "")
      .replace(/^the song\s+/i, "")
      .trim();
    const shuffle = /^shuffle/i.test(q) || /\bshuffled?\b/i.test(query);
    query = query.replace(/\s+shuffled?$/i, "").trim();
    const qLower = query.toLowerCase();

    const appToPlay = APPS.find(
      (a) => a.name.toLowerCase() === qLower || a.id === qLower.replace(/\s+/g, ""),
    );
    if (appToPlay && appToPlay.id !== "spotify") {
      openSoon(appToPlay.id);
      return { reply: `Opening ${appToPlay.name}.`, closeAfter: true };
    }
    if (/^(music|something|anything)$/.test(qLower) || !query) {
      dispatchAppCommand(os, { app: "spotify", action: "playSomething" });
      openSoon("spotify");
      return { reply: "Putting some music on in Spotify.", closeAfter: true };
    }
    if (/^(my )?liked songs?$/.test(qLower)) {
      dispatchAppCommand(os, {
        app: "spotify",
        action: "playLiked",
        shuffle: true,
      });
      openSoon("spotify");
      return { reply: "Shuffling your Liked Songs.", closeAfter: true };
    }
    const playlistMatch = query.match(/^(?:my\s+)?(.+?)\s+playlist$/i) ??
      query.match(/^playlist\s+(.+)$/i);
    if (playlistMatch) {
      const name = (playlistMatch[1] ?? "").trim();
      dispatchAppCommand(os, {
        app: "spotify",
        action: "playPlaylist",
        query: name,
        shuffle,
      });
      openSoon("spotify");
      return { reply: `Playing your ${name} playlist.`, closeAfter: true };
    }
    dispatchAppCommand(os, {
      app: "spotify",
      action: "play",
      query,
      shuffle,
    });
    openSoon("spotify");
    return { reply: `Playing ${query} in Spotify.`, closeAfter: true };
  }
  const searchMusic = q.match(
    /^(?:search|find)(?: spotify)? for\s+(.+)$/i,
  );
  if (searchMusic && /spotify|music|song/.test(lower)) {
    const query = stripQuotes(searchMusic[1] ?? "");
    dispatchAppCommand(os, { app: "spotify", action: "search", query });
    openSoon("spotify");
    return { reply: `Searching Spotify for ${query}.`, closeAfter: true };
  }

  // ---- Open an app ----
  const openMatch = lower.match(/^(?:open|launch|start)\s+(.+)$/);
  if (openMatch) {
    const name = (openMatch[1] ?? "").replace(/\s+app$/, "").replace(/[.!]$/, "");
    if (name === "spotify" || name === "music") {
      openSoon("spotify");
      return { reply: "Opening Spotify.", closeAfter: true };
    }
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
      openSoon(app.id);
      return { reply: `Opening ${app.name}.`, closeAfter: true };
    }
    return { reply: `I couldn't find an app called “${name}” on this desktop.` };
  }
  if (lower.includes("weather")) {
    openSoon("weather");
    return { reply: "Here's the weather for Fairbanks.", closeAfter: true };
  }
  const cityTime = lower.match(/what time is it in\s+(.+)$/);
  if (cityTime) {
    const city = (cityTime[1] ?? "").trim();
    const tz = CITY_TIMEZONES[city];
    if (tz) {
      return {
        reply: `In ${titleCaseName(city)} it's ${new Date().toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" })}.`,
      };
    }
    dispatchAppCommand(os, { app: "clock", action: "showTab", tab: "world" });
    openSoon("clock");
    return { reply: "Here's the World Clock.", closeAfter: true };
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
  const [showVoice, setShowVoice] = useState(false);

  // "Change your voice" with no style named opens the picker here.
  useAppCommand(os, "muse", (cmd) => {
    if (cmd.action === "voiceSettings") setShowVoice(true);
  });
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
          aria-label="Raven voice settings"
          aria-pressed={showVoice}
          title="Change Raven's voice"
          onClick={() => setShowVoice((v) => !v)}
          className="mac-btn flex h-9 w-9 items-center justify-center rounded-full"
        >
          <AudioLines size={16} />
        </button>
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

      {showVoice && (
        <VoiceSettings os={os} onClose={() => setShowVoice(false)} />
      )}

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {messages.length === 0 && (
          <div className="mx-auto max-w-md pt-6 text-center">
            <div className="flex justify-center">
              <RavenAvatar size={72} />
            </div>
            <h2 className="mt-4 text-[20px] font-bold">Hi {first}, I'm Raven.</h2>
            <p className="mt-2 leading-relaxed text-[var(--win-dim)]">
              Ask me anything, or tell me to run this desktop — play music,
              send mail and messages, set timers and alarms, open apps.
              From in here I can't read your real email, calendar, or files;
              for that, ask me in the main Muse chat.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {[
                "Play Taylor Swift",
                "Set a timer for 5 minutes",
                "What's the weather?",
                "Change your voice",
                "What can you do?",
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
//
// Voice-first: the call listens continuously and recovers on its own.
// The old flow ran one non-continuous recognition and dumped Brian into
// "type to Raven" on the first error — and "no-speech" fires after a
// few seconds of silence, so pausing to think ended the call's voice
// for good. Now no-speech/aborted/network errors and recognition
// ending just restart listening; only a real microphone block (or a
// browser with no speech recognition at all) stops voice, and then a
// big Tap to talk button retries from a direct tap. The keyboard only
// opens when Brian taps Type (or voice is truly unavailable).

type CallStatus =
  | "calling"
  | "listening"
  | "thinking"
  | "speaking"
  | "muted"
  | "blocked";

interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult:
    | ((e: {
        resultIndex: number;
        results: ArrayLike<
          ArrayLike<{ transcript: string }> & { isFinal: boolean }
        >;
      }) => void)
    | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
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

// ---------------- Link Raven: the connectors tab ----------------
//
// Just the connectors Raven is linked through, with their real status
// in this desktop: Gmail (Mail) and Spotify, both Brian's account
// only. Connecting happens in Muse — the Connect button opens the
// real Muse connector page; this tab never asks for a password.

type ConnectorStatus = Awaited<ReturnType<typeof api.getConnectorStatus>>;

function LinkRavenPanel({
  os,
  openApp,
  onClose,
}: {
  os: OS;
  openApp: (app: AppId, opts?: { path?: string; pane?: string }) => void;
  onClose: () => void;
}) {
  const [status, setStatus] = useState<ConnectorStatus | null>(null);
  const [error, setError] = useState("");
  const [syncing, setSyncing] = useState(false);

  const load = useCallback(async () => {
    try {
      setStatus(await api.getConnectorStatus({ token: os.sessionToken }));
      setError("");
    } catch {
      setError("Couldn't check connector status — try Refresh.");
    }
  }, [os.sessionToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const refresh = async () => {
    setSyncing(true);
    try {
      await Promise.allSettled([
        api.refreshGmailMail({ token: os.sessionToken }),
        api.refreshSpotifyLibrary({ token: os.sessionToken }),
      ]);
      await load();
      // The syncs run in the background; check once more shortly.
      setTimeout(() => void load(), 6000);
    } finally {
      setSyncing(false);
    }
  };

  const open = (app: AppId) => {
    onClose();
    openApp(app);
  };

  const synced = status?.gmail.syncedAt
    ? new Date(status.gmail.syncedAt).toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "";

  const rows: Array<{
    name: string;
    icon: ReactNode;
    tile: string;
    detail: string;
    linked: boolean | null;
    action: ReactNode;
  }> = [
    {
      name: "Gmail",
      icon: <Mail size={19} />,
      tile: "bg-[#ea4335]",
      linked: status ? status.isOwner && status.gmail.connected : null,
      detail: !status
        ? "Checking…"
        : !status.isOwner
          ? "Brian's account only — Mail here stays local"
          : status.gmail.connected
            ? `Linked${status.gmail.email ? ` as ${status.gmail.email}` : ""} — Mail is your real inbox${synced ? ` · synced ${synced}` : ""}`
            : "Not linked yet — connect it and Mail becomes your real Gmail",
      action:
        status?.isOwner && !status.gmail.connected ? (
          <a
            href="https://agent.meta.ai/connectors/connect/gmail"
            target="_blank"
            rel="noreferrer"
            aria-label="Connect Gmail"
            className="shrink-0 rounded-full bg-white px-3.5 py-1.5 text-[12.5px] font-semibold text-black transition active:scale-95"
          >
            Connect
          </a>
        ) : (
          <button
            type="button"
            aria-label="Open Mail"
            onClick={() => open("mail")}
            className="shrink-0 rounded-full bg-white/20 px-3.5 py-1.5 text-[12.5px] font-semibold text-white transition hover:bg-white/30 active:scale-95"
          >
            Open Mail
          </button>
        ),
    },
    {
      name: "Spotify",
      icon: <Music2 size={19} />,
      tile: "bg-[#1db954]",
      linked: status ? status.isOwner && status.spotify.linked : null,
      detail: !status
        ? "Checking…"
        : !status.isOwner
          ? "Brian's account only — your own likes and playlists stay here"
          : status.spotify.linked
            ? `Linked — ${status.spotify.playlists} playlists · ${status.spotify.liked} Liked Songs in the Spotify app`
            : "Not linked yet — open Spotify and refresh to sync your library",
      action: (
        <button
          type="button"
          aria-label="Open Spotify"
          onClick={() => open("spotify")}
          className="shrink-0 rounded-full bg-white/20 px-3.5 py-1.5 text-[12.5px] font-semibold text-white transition hover:bg-white/30 active:scale-95"
        >
          Open Spotify
        </button>
      ),
    },
  ];

  return (
    <div
      className="mt-4 max-h-[44dvh] w-full overflow-y-auto text-left"
      aria-label="Link Raven connectors"
    >
      <div className="flex items-center justify-between px-1">
        <p className="text-[12px] font-semibold uppercase tracking-wide text-white/60">
          Connectors
        </p>
        <button
          type="button"
          aria-label="Refresh connector status"
          onClick={() => void refresh()}
          disabled={syncing}
          className="flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[11.5px] font-medium text-white transition hover:bg-white/25 active:scale-95 disabled:opacity-50"
        >
          <RefreshCw size={12} className={syncing ? "animate-spin" : ""} />
          {syncing ? "Syncing…" : "Refresh"}
        </button>
      </div>
      <div className="mt-2 overflow-hidden rounded-2xl bg-black/25">
        {rows.map((row, i) => (
          <div
            key={row.name}
            className={`flex items-center gap-3 px-3.5 py-3 ${i > 0 ? "border-t border-white/10" : ""}`}
          >
            <span
              aria-hidden
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] text-white ${row.tile}`}
            >
              {row.icon}
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-[14px] font-semibold leading-tight">
                {row.name}
                {row.linked && (
                  <span className="flex items-center gap-0.5 rounded-full bg-[#30d158]/25 px-1.5 py-px text-[10.5px] font-semibold text-[#7ee2a0]">
                    <Check size={11} /> Linked
                  </span>
                )}
              </p>
              <p className="mt-0.5 text-[12px] leading-snug text-white/65">
                {row.detail}
              </p>
            </div>
            {row.action}
          </div>
        ))}
      </div>
      {error && (
        <p role="alert" className="mt-2 px-1 text-[12px] font-medium text-[#ff9f0a]">
          {error}
        </p>
      )}
      <p className="mt-3 px-1 text-[12px] leading-snug text-white/55">
        {status?.isOwner
          ? "Other connectors are linked and managed in Muse — Raven uses them in your main chat. Inside this desktop, Gmail and Spotify are the linked ones shown here."
          : "Connectors are linked in Muse, not inside this desktop — Raven uses them in your main Muse chat."}
      </p>
    </div>
  );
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
  const [showVoice, setShowVoice] = useState(false);
  // Siri app tabs: the call itself, and Link Raven (the connectors tab).
  const [tab, setTab] = useState<"call" | "link">("call");
  // Raven speaks in the voice chosen in voice settings (per account).
  const voicePrefsRef = useRef(loadVoicePrefs(os));
  voicePrefsRef.current = loadVoicePrefs(os);

  const endedRef = useRef(false);
  const mutedRef = useRef(false);
  const speakerRef = useRef(true);
  const recRef = useRef<RecognitionLike | null>(null);
  const transcriptRef = useRef<ChatMessage[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const handleUtteranceRef = useRef<(text: string) => Promise<void>>(
    async () => undefined,
  );
  // Voice-loop bookkeeping. wantListen = the call should be hearing
  // Brian; handling = Raven is thinking/speaking, so recognition is
  // paused (it would hear Raven through the speakers otherwise).
  const wantListenRef = useRef(false);
  const handlingRef = useRef(false);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const instantEndsRef = useRef(0);
  const networkErrorsRef = useRef(0);
  // Invalidates a pending speak() callback when Brian barges in.
  const speakGenRef = useRef(0);

  useEffect(() => {
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [transcript, interim, status]);

  const stopRecognition = useCallback(() => {
    if (restartTimerRef.current !== null) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    try {
      recRef.current?.stop();
    } catch {
      /* already stopped */
    }
    recRef.current = null;
  }, []);

  const blockVoice = useCallback(
    (note: string, openKeyboard: boolean) => {
      wantListenRef.current = false;
      stopRecognition();
      setInterim("");
      setStatus("blocked");
      setVoiceNote(note);
      if (openKeyboard) setShowKeyboard(true);
    },
    [stopRecognition],
  );

  const startRecognitionRef = useRef<() => void>(() => undefined);

  const scheduleRestart = useCallback((delayMs: number) => {
    if (restartTimerRef.current !== null) {
      clearTimeout(restartTimerRef.current);
    }
    restartTimerRef.current = setTimeout(() => {
      restartTimerRef.current = null;
      startRecognitionRef.current();
    }, delayMs);
  }, []);

  const startRecognition = useCallback(() => {
    if (
      endedRef.current ||
      mutedRef.current ||
      handlingRef.current ||
      !wantListenRef.current ||
      recRef.current
    ) {
      return;
    }
    const Ctor = recognitionCtor();
    if (!Ctor) {
      blockVoice(
        "This browser doesn't offer voice input, so Raven can't hear you here. Type below — or open Mac-and-chOS in Chrome or Safari, where the call listens.",
        true,
      );
      return;
    }
    let rec: RecognitionLike;
    try {
      rec = new Ctor();
    } catch {
      blockVoice(
        "Voice input couldn't start. Use the Tap to talk button to try again, or type below.",
        false,
      );
      return;
    }
    rec.lang = "en-US";
    rec.interimResults = true;
    rec.continuous = true;
    const startedAt = Date.now();
    let heardResult = false;
    let processed = 0;
    rec.onresult = (e) => {
      heardResult = true;
      instantEndsRef.current = 0;
      networkErrorsRef.current = 0;
      let interimText = "";
      let finalText = "";
      for (let i = processed; i < e.results.length; i++) {
        const result = e.results[i];
        if (!result) continue;
        const text = result[0]?.transcript ?? "";
        if (result.isFinal) {
          finalText += text;
          processed = i + 1;
        } else {
          interimText += text;
        }
      }
      if (finalText.trim()) {
        setInterim("");
        void handleUtteranceRef.current(finalText.trim());
      } else {
        setInterim(interimText);
      }
    };
    rec.onerror = (e) => {
      const code = e.error;
      if (code === "no-speech" || code === "aborted") {
        // Silence or a restart — normal. onend restarts listening;
        // the call stays a call.
        setInterim("");
        return;
      }
      if (
        code === "not-allowed" ||
        code === "service-not-allowed" ||
        code === "audio-capture"
      ) {
        blockVoice(
          "Raven can't use the microphone — permission is off for this site or app. Allow microphone access, then use the Tap to talk button. Typing works too (tap Type).",
          false,
        );
        return;
      }
      if (code === "network") {
        networkErrorsRef.current += 1;
        if (networkErrorsRef.current > 6) {
          blockVoice(
            "Voice input keeps losing its connection. Use the Tap to talk button to try again, or type below.",
            false,
          );
        }
        // Otherwise onend restarts listening.
        return;
      }
      // Anything else: let onend restart listening.
    };
    rec.onend = () => {
      if (recRef.current === rec) recRef.current = null;
      if (
        endedRef.current ||
        mutedRef.current ||
        handlingRef.current ||
        !wantListenRef.current
      ) {
        return;
      }
      // Guard against a recognition that dies instantly over and over
      // (broken mic service) spinning in a tight restart loop.
      if (!heardResult && Date.now() - startedAt < 700) {
        instantEndsRef.current += 1;
        if (instantEndsRef.current >= 12) {
          blockVoice(
            "The microphone keeps stopping. Check microphone permission for this site or app, then use the Tap to talk button — or type below.",
            false,
          );
          return;
        }
      } else {
        instantEndsRef.current = 0;
      }
      scheduleRestart(300);
    };
    recRef.current = rec;
    try {
      rec.start();
    } catch {
      if (recRef.current === rec) recRef.current = null;
      scheduleRestart(600);
    }
  }, [blockVoice, scheduleRestart]);
  startRecognitionRef.current = startRecognition;

  const startListening = useCallback(() => {
    if (endedRef.current || mutedRef.current) return;
    wantListenRef.current = true;
    if (handlingRef.current) return;
    setStatus("listening");
    startRecognition();
  }, [startRecognition]);

  // Speaks, then runs `after` exactly once — even if the browser drops
  // the utterance (speakAsRaven's watchdog) or the speaker is off.
  const speak = useCallback((text: string, after?: () => void) => {
    const gen = ++speakGenRef.current;
    const runAfter = () => {
      if (endedRef.current || gen !== speakGenRef.current) return;
      after?.();
    };
    if (!speakerRef.current || !("speechSynthesis" in window)) {
      runAfter();
      return;
    }
    setStatus("speaking");
    speakAsRaven(text, voicePrefsRef.current, runAfter);
  }, []);

  const endCall = useCallback(() => {
    endedRef.current = true;
    wantListenRef.current = false;
    speakGenRef.current += 1;
    stopRecognition();
    try {
      window.speechSynthesis?.cancel();
    } catch {
      /* no speech */
    }
    onClose();
  }, [onClose, stopRecognition]);

  const handleUtterance = useCallback(
    async (text: string) => {
      if (endedRef.current || handlingRef.current) return;
      handlingRef.current = true;
      stopRecognition();
      setInterim("");
      const withUser: ChatMessage[] = [
        ...transcriptRef.current,
        { role: "user", content: text },
      ];
      transcriptRef.current = withUser;
      setTranscript(withUser);

      const finishTurn = (reply: string, closeAfter: boolean) => {
        const next: ChatMessage[] = [
          ...withUser,
          { role: "raven", content: reply },
        ];
        transcriptRef.current = next;
        setTranscript(next);
        speak(reply, () => {
          handlingRef.current = false;
          if (closeAfter) endCall();
          else startListening();
        });
      };

      const command = runDesktopCommand(text, os, openApp);
      if (command) {
        finishTurn(command.reply, Boolean(command.closeAfter));
        return;
      }
      setStatus("thinking");
      try {
        const reply = await askRaven(os, "call", withUser);
        if (endedRef.current) return;
        finishTurn(reply, false);
      } catch {
        if (endedRef.current) return;
        finishTurn(
          "I couldn't reach Raven just now. Check your connection and say that again.",
          false,
        );
      }
    },
    [endCall, openApp, os, speak, startListening, stopRecognition],
  );
  handleUtteranceRef.current = handleUtterance;

  // Greet, then listen. Listening is guaranteed to start: speak()'s
  // callback fires even if the browser swallows the greeting.
  const greetedRef = useRef(false);
  useEffect(() => {
    if (greetedRef.current) return;
    greetedRef.current = true;
    const greeting = `Hi ${first}, it's Raven. What can I do for you?`;
    transcriptRef.current = [{ role: "raven", content: greeting }];
    setTranscript(transcriptRef.current);
    handlingRef.current = true;
    const t = setTimeout(() => {
      speak(greeting, () => {
        handlingRef.current = false;
        startListening();
      });
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () => () => {
      endedRef.current = true;
      wantListenRef.current = false;
      speakGenRef.current += 1;
      stopRecognition();
      try {
        window.speechSynthesis?.cancel();
      } catch {
        /* no speech */
      }
    },
    [stopRecognition],
  );

  // Direct tap: the user gesture browsers want for microphone and
  // speech. Also barges in while Raven is talking.
  const tapToTalk = useCallback(() => {
    if (endedRef.current) return;
    speakGenRef.current += 1;
    try {
      window.speechSynthesis?.cancel();
    } catch {
      /* no speech */
    }
    handlingRef.current = false;
    instantEndsRef.current = 0;
    networkErrorsRef.current = 0;
    setVoiceNote("");
    if (mutedRef.current) {
      mutedRef.current = false;
      setMuted(false);
    }
    startListening();
  }, [startListening]);

  const toggleMute = () => {
    if (status === "blocked") {
      tapToTalk();
      return;
    }
    const next = !muted;
    setMuted(next);
    mutedRef.current = next;
    if (next) {
      wantListenRef.current = false;
      stopRecognition();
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
      // Cancelling fires the utterance callback, which restarts
      // listening; if Raven wasn't speaking, nothing else changes.
    }
  };

  const statusText =
    status === "calling"
      ? "Calling Raven…"
      : status === "listening"
        ? "Listening — just talk"
        : status === "thinking"
          ? "Raven is thinking…"
          : status === "speaking"
            ? "Raven is speaking…"
            : status === "muted"
              ? "You're muted"
              : "Raven can't hear you";
  const timer = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const active = status === "listening" || status === "speaking";

  const controlBtn =
    "flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-full text-white shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.3),0_8px_24px_rgba(0,0,0,0.4)] backdrop-blur-xl transition active:scale-95";

  return (
    <div
      className="absolute inset-0 z-[185] flex items-center justify-center bg-black/45 p-3 backdrop-blur-md"
      role="dialog"
      aria-label="Siri call with Raven"
    >
      <div className="mac-glass flex max-h-full w-[min(420px,94vw)] flex-col items-center rounded-[28px] px-6 pb-6 pt-8 text-white">
        <button
          type="button"
          aria-label="Tap to talk to Raven"
          title="Tap to talk"
          onClick={tapToTalk}
          className="rounded-full transition active:scale-95"
        >
          <RavenAvatar size={104} pulse={status === "calling"} />
        </button>
        <h2 className="mt-4 text-[24px] font-bold">Raven</h2>
        <p className="mt-0.5 text-[13px] text-white/70">
          Muse call · no video · {timer}
        </p>
        <p role="status" className="mt-2 text-[14px] font-medium text-white/90">
          {statusText}
        </p>

        {/* Tabs: Call | Link Raven (connectors) */}
        <div
          role="tablist"
          aria-label="Siri tabs"
          className="mt-4 flex w-full rounded-full bg-black/30 p-1"
        >
          {(
            [
              { id: "call", label: "Call", icon: <Phone size={14} /> },
              { id: "link", label: "Link Raven", icon: <Link2 size={14} /> },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              aria-label={t.id === "link" ? "Link Raven tab" : "Call tab"}
              onClick={() => setTab(t.id)}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-full py-1.5 text-[13px] font-semibold transition active:scale-95 ${
                tab === t.id
                  ? "bg-white text-black shadow-[0_2px_10px_rgba(0,0,0,0.35)]"
                  : "text-white/75 hover:text-white"
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>

        {tab === "link" ? (
          <LinkRavenPanel os={os} openApp={openApp} onClose={endCall} />
        ) : (
          <>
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

        {showVoice ? (
          <div className="mt-4 max-h-72 w-full overflow-y-auto">
            <VoiceSettings
              os={os}
              variant="call"
              onClose={() => setShowVoice(false)}
            />
          </div>
        ) : (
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
        )}

        {status === "blocked" && !showVoice && (
          <button
            type="button"
            aria-label="Tap to talk"
            onClick={tapToTalk}
            className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-white text-[15px] font-semibold text-black shadow-[0_8px_24px_rgba(0,0,0,0.4)] transition active:scale-95"
          >
            <Mic size={19} /> Tap to talk
          </button>
        )}

        {showKeyboard && !showVoice && (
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

          </>
        )}

        <div className="mt-6 flex items-center gap-3 sm:gap-5">
          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              aria-label={
                status === "blocked"
                  ? "Tap to talk"
                  : muted
                    ? "Unmute"
                    : "Mute"
              }
              aria-pressed={muted}
              onClick={toggleMute}
              className={`${controlBtn} ${muted || status === "blocked" ? "bg-white text-black" : "bg-white/20 hover:bg-white/30"}`}
            >
              {muted ? <MicOff size={22} /> : <Mic size={22} />}
            </button>
            <span className="text-[11px] text-white/75">
              {status === "blocked" ? "Talk" : muted ? "Unmute" : "Mute"}
            </span>
          </div>
          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              aria-label="End call"
              onClick={endCall}
              className={`${controlBtn} !h-14 !w-14 sm:!h-16 sm:!w-16 bg-[#ff3b30] hover:bg-[#ff5147]`}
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
          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              aria-label={showVoice ? "Hide voice settings" : "Change Raven's voice"}
              aria-pressed={showVoice}
              onClick={() => setShowVoice((v) => !v)}
              className={`${controlBtn} ${showVoice ? "bg-white text-black" : "bg-white/20 hover:bg-white/30"}`}
            >
              <AudioLines size={22} />
            </button>
            <span className="text-[11px] text-white/75">Voice</span>
          </div>
        </div>
        <p className="mt-5 text-center text-[11.5px] leading-snug text-white/55">
          {tab === "link"
            ? "Link Raven is just the connectors tab — what's linked, and where to connect more. The call keeps running; tap Call to go back."
            : "Audio only — no camera. Just talk: “Play Taylor Swift”, “Set a timer for 10 minutes”, “Message Sam saying I'm on my way”. Tap Raven anytime to interrupt."}
        </p>
      </div>
    </div>
  );
}
