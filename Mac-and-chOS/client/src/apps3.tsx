// Mail, Messages, Contacts, and Reminders — plus shared helpers for the
// rest of the default-app set (apps4/apps5). App data persists as JSON in
// desktop settings, so it survives reloads like everything else here.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
Archive,
CalendarDays,
CircleAlert,
Flag,
Inbox,
Mail as MailIcon,
MessageCircle,
Paperclip,
PenSquare,
Plus,
RefreshCw,
Reply,
Search,
Send,
Star,
Trash2,
UserPlus,
} from "lucide-react";
import { OWNER_EMAIL, useAppCommand, type AppProps, type OS } from "./os";
import { isLocalStandalone } from "./devices";
import { ToolbarBtn } from "./apps1";
import { api } from "./api";
import { actionFields } from "./shims";

const FIELDS = actionFields();

// ---------- shared helpers ----------

export const uid = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function useStored<T>(
  os: OS,
  key: string,
  initial: T,
): [T, (next: T | ((prev: T) => T)) => void] {
  const raw = os.settings[key];
  const value = useMemo<T>(() => {
    if (!raw) return initial;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return initial;
    }
    // initial is a literal at each call site; raw is the real dependency
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raw]);
  const set = (next: T | ((prev: T) => T)) => {
    const resolved =
      typeof next === "function" ? (next as (p: T) => T)(value) : next;
    os.setSetting(key, JSON.stringify(resolved).slice(0, 115000));
  };
  return [value, set];
}

const AVATAR_COLORS = [
  "#5a7d6a", "#7d6a5a", "#5a6a7d", "#6a5a7d", "#7d5a62",
  "#4f7d7a", "#8a7a4a", "#5d7d4f", "#7a4f5d", "#4a6a8a",
];

export function Avatar({
  name,
  size = 36,
}: {
  name: string;
  size?: number;
}) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("") || "?";
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const bg = AVATAR_COLORS[hash % AVATAR_COLORS.length];
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-full font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]"
      style={{
        width: size,
        height: size,
        background: `linear-gradient(160deg, ${bg}, ${bg}cc)`,
        fontSize: size * 0.38,
      }}
    >
      {initials}
    </span>
  );
}

export function SearchBox({
  label,
  value,
  onChange,
  placeholder = "Search",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="relative block">
      <Search
        size={13}
        className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--win-dim)]"
      />
      <input
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="mac-searchfield h-[28px] w-full pl-8 pr-2 text-[13px] placeholder:text-[var(--win-dim)]"
      />
    </label>
  );
}

export function SidebarLabel({ children }: { children: ReactNode }) {
  return (
    <p className="px-2 pb-1 pt-3 text-[11px] font-semibold text-[var(--win-dim)] first:pt-1">
      {children}
    </p>
  );
}

export function SidebarRow({
  active,
  onClick,
  icon,
  label,
  badge,
}: {
  active?: boolean;
  onClick: () => void;
  icon: ReactNode;
  label: string;
  badge?: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex h-[28px] w-full items-center gap-2 rounded-[6px] px-2 text-left text-[13px] ${
        active
          ? "bg-black/11 font-medium dark:bg-white/16"
          : "hover:bg-black/5 dark:hover:bg-white/6"
      }`}
    >
      <span className={active ? "text-[var(--accent)]" : "text-[var(--win-dim)]"}>
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {badge !== undefined && badge > 0 && (
        <span className="rounded-full bg-black/12 px-1.5 text-[11px] font-medium tabular-nums dark:bg-white/18">
          {badge}
        </span>
      )}
    </button>
  );
}

export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: ReactNode;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 px-8 text-center text-[var(--win-dim)]">
      <span className="opacity-45">{icon}</span>
      <p className="text-[15px] font-semibold text-[var(--win-text)]">{title}</p>
      {body && <p className="max-w-sm text-[12.5px] leading-relaxed">{body}</p>}
      {action}
    </div>
  );
}

export const fmtWhen = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay
    ? d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
    : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
};

/** Apple catalog (iTunes Search API) through the server proxy. */
export async function catalog<T>(path: string): Promise<T[]> {
  try {
    const res = await api.musicCatalog({ path });
    if (!res.ok) return [];
    const parsed = JSON.parse(res.body) as { results?: T[] };
    return parsed.results ?? [];
  } catch {
    return [];
  }
}

export const catalogSearch = (term: string, entity: string, limit = 24) =>
  `search?term=${encodeURIComponent(term).replace(/%20/g, "+")}&entity=${entity}&limit=${limit}&country=US`;

// ---------- Mail ----------

interface MailMsg {
  id: string;
  box: "inbox" | "drafts" | "sent" | "trash";
  to: string;
  subject: string;
  body: string;
  date: string;
  read: boolean;
  starred: boolean;
  // Gmail messages (Brian's real mailbox, owner account only), or
  // "external": mail read from the real Mail app on Brian's Mac by the
  // standalone server (received and sent outside Mac-and-chOS).
  source?: "local" | "gmail" | "external";
  from?: string;
  cc?: string;
  snippet?: string;
  attachments?: string[];
  // Compose-only: replying to this Gmail message id, and the recipient
  // the reply started with (editing To turns it into a new email).
  replyToId?: string;
  originalTo?: string;
}

const GMAIL_CONNECT_URL = "https://agent.meta.ai/connectors/connect/gmail";

const emailOf = (header: string) => {
  const m = header.match(/<([^>]+)>/);
  return (m?.[1] ?? header).trim();
};
const nameOfHeader = (header: string) =>
  header.replace(/<[^>]*>/, "").replace(/"/g, "").trim() || emailOf(header);

// ---- Standalone history bridges ----
// In the Muse space there is no access to Brian's Apple ID or his
// Mac's Mail/Messages stores, so received iMessages and (outside the
// Gmail sync) received mail cannot appear there. The standalone
// server on his Mac can read them and serves:
//   GET ./api/mail-history ->
//     { available: true, account?: string, messages: [{ id, box:
//       "inbox"|"sent"|"drafts"|"trash", from, to, cc, subject, body,
//       snippet, date (ISO), unread, starred, attachments: [names] }] }
//   GET ./api/messages-history ->
//     { available: true, threads: [{ id, name, handle, messages:
//       [{ id, text, date (ISO), fromMe: boolean }] }] }
//     (the server reads ~/Library/Messages/chat.db; macOS may require
//     Full Disk Access for the terminal/server process — it should
//     answer { available: false, error: "…" } then, and that reason
//     is shown in the app instead of a silent empty list.)
// Probed only on localhost top-level pages, like every other bridge.
interface BridgeHistory<T> {
  available: boolean;
  error: string;
  account: string;
  items: T[];
  fetchedAt: number;
}

async function fetchBridgeHistory<T>(
  endpoint: string,
  listKey: string,
  token = "",
): Promise<BridgeHistory<T> | null> {
  if (!isLocalStandalone()) return null;
  try {
    const res = await fetch(endpoint, {
      headers: {
        Accept: "application/json",
        ...(token ? { "x-mac-and-chos-token": token } : {}),
      },
    });
    if (!res.ok)
      return {
        available: false,
        error: `The Mac-and-chOS server answered ${res.status} for ${endpoint} — received history couldn't be read. Tap Refresh to retry.`,
        account: "", items: [], fetchedAt: Date.now(),
      };
    const data = (await res.json()) as Record<string, unknown>;
    const rows = Array.isArray(data[listKey]) ? (data[listKey] as T[]) : [];
    return {
      available: data.available !== false,
      error: typeof data.error === "string" ? data.error : "",
      account: typeof data.account === "string" ? data.account : "",
      items: rows,
      fetchedAt: Date.now(),
    };
  } catch (e) {
    return {
      available: false,
      error: `Couldn't reach the Mac-and-chOS server for received history (${e instanceof Error ? e.message : "network error"}). Tap Refresh to retry.`,
      account: "", items: [], fetchedAt: Date.now(),
    };
  }
}

const asRecord = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" ? (v as Record<string, unknown>) : {};
const asStr = (v: unknown): string => (typeof v === "string" ? v : "");

export function MailApp({ os }: AppProps) {
  const [store, setStore] = useStored<{ messages: MailMsg[] }>(os, "app.mail.v1", {
    messages: [],
  });
  // Local read/star marks for Gmail messages (reading here does not
  // change anything in Gmail itself).
  const [overlay, setOverlay] = useStored<{ read: string[]; starred: string[] }>(
    os,
    "app.mail.gmailOverlay.v1",
    { read: [], starred: [] },
  );
  const [box, setBox] = useState<MailMsg["box"]>("inbox");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [compose, setCompose] = useState<MailMsg | null>(null);
  const [composeError, setComposeError] = useState("");
  const [sending, setSending] = useState(false);
  // True only in standalone mode on Brian's Mac, where the local server
  // can send through the real Mail app.
  const bridge = os.mailBridge;
  // Brian's real Gmail, on his account only, in the Muse space. Other
  // accounts keep a local mailbox and never see his Gmail.
  const gmailEnabled = os.isOwner;
  const gmailQuery = useQuery({
    queryKey: ["gmail-mail", os.accountEmail],
    queryFn: () => api.getGmailMail({ token: os.sessionToken }),
    enabled: gmailEnabled,
    // Poll fast while a sync/send runs; keep polling every minute
    // while Mail is open so mail received or sent outside Mac-and-chOS
    // shows up without reopening the app.
    refetchInterval: (q) =>
      q.state.data?.status.running || q.state.data?.sendStatus.running
        ? 4000
        : 60000,
  });
  const gmail = gmailQuery.data;
  const gmailConnected = Boolean(gmail?.connected);
  const gmailSyncing = Boolean(gmail?.status.running);
  const [refreshing, setRefreshing] = useState(false);

  const refreshGmail = async () => {
    if (refreshing || gmailSyncing) return;
    setRefreshing(true);
    try {
      if (os.standalone) {
        // Standalone: re-read the bundled Gmail copy and Mail on this Mac.
        await gmailQuery.refetch();
        await refreshExternalMail();
        return;
      }
      await api.refreshGmailMail({ token: os.sessionToken });
      await gmailQuery.refetch();
    } catch {
      os.notify("Mail", "Couldn't start the Gmail sync just now.");
    } finally {
      setRefreshing(false);
    }
  };

  // Mail received or sent outside Mac-and-chOS must show up here:
  // sync on open when the copy is more than a couple of minutes old,
  // and keep checking every minute while Mail stays open (the query
  // poll above brings the fresh copy in when the sync lands). The
  // attempt timestamp keeps a failed start from retrying in a loop.
  const autoSyncAtRef = useRef(0);
  useEffect(() => {
    if (!gmailEnabled || os.standalone) return;
    const check = () => {
      if (!gmail || gmailSyncing) return;
      if (Date.now() - autoSyncAtRef.current < 90000) return;
      const syncedAt = gmail.syncedAt ? Date.parse(gmail.syncedAt) : 0;
      const staleMs = gmailConnected ? 3 * 60 * 1000 : 5 * 60 * 1000;
      if (!syncedAt || Date.now() - syncedAt > staleMs) {
        autoSyncAtRef.current = Date.now();
        void refreshGmail();
      }
    };
    check();
    const t = setInterval(check, 60000);
    return () => clearInterval(t);
    // refreshGmail reads current state; gmail/gmailSyncing are the triggers
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gmailEnabled, gmail, gmailConnected, gmailSyncing]);

  // Standalone on Brian's Mac: the local server can read the real
  // Mail app's mailbox (received + sent outside Mac-and-chOS) and
  // serves it at ./api/mail-history. Polled while Mail is open.
  const [externalMail, setExternalMail] =
    useState<BridgeHistory<unknown> | null>(null);
  const [externalRefreshing, setExternalRefreshing] = useState(false);
  const refreshExternalMail = async () => {
    if (!os.standalone) return;
    setExternalRefreshing(true);
    try {
      const res = await fetchBridgeHistory<unknown>(
        "./api/mail-history",
        "messages",
        os.sessionToken,
      );
      if (res) setExternalMail(res);
    } finally {
      setExternalRefreshing(false);
    }
  };
  useEffect(() => {
    if (!os.standalone) return;
    void refreshExternalMail();
    const t = setInterval(() => void refreshExternalMail(), 30000);
    return () => clearInterval(t);
    // refreshExternalMail is recreated per render; standalone is the gate
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [os.standalone]);

  // A Gmail send finishes in the background (Brian may approve a card);
  // when its result lands, close the compose and pull the fresh Sent.
  const sendStartedRef = useRef(0);
  useEffect(() => {
    const sendState = gmail?.sendState;
    if (!sendState || !sendStartedRef.current) return;
    if (Date.parse(sendState.at) < sendStartedRef.current) return;
    if (sendState.state === "sent") {
      sendStartedRef.current = 0;
      setSending(false);
      setCompose(null);
      setBox("sent");
      setSelectedId(null);
      os.notify("Mail", `Sent to ${sendState.to} via Gmail.`);
      void refreshGmail();
    } else if (sendState.state === "failed") {
      sendStartedRef.current = 0;
      setSending(false);
      os.notify("Mail", `Couldn't send: ${sendState.error || "unknown error"}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gmail?.sendState]);

  // Raven: "send an email to…" opens a filled compose here so the real
  // send (Gmail or the Mac bridge) still needs the Send click, or lands
  // in Sent in local mode and shows it.
  useAppCommand(os, "mail", (cmd) => {
    if (cmd.action === "compose") {
      setCompose({
        id: uid(),
        box: "drafts",
        to: cmd.to ?? "",
        subject: cmd.subject ?? "",
        body: cmd.body ?? "",
        date: new Date().toISOString(),
        read: true,
        starred: false,
      });
    } else if (cmd.action === "showSent") {
      setCompose(null);
      setBox("sent");
      setSelectedId(cmd.messageId ?? null);
    } else if (cmd.action === "showBox" && cmd.tab) {
      setCompose(null);
      setBox(cmd.tab as MailMsg["box"]);
      setSelectedId(null);
    }
  });

  const gmailMessages: MailMsg[] = (gmailConnected ? (gmail?.messages ?? []) : []).flatMap(
    (m) => {
      const labels = m.labels.map((l) => l.toUpperCase());
      const boxes: MailMsg["box"][] = [];
      if (labels.includes("INBOX")) boxes.push("inbox");
      if (labels.includes("SENT")) boxes.push("sent");
      if (labels.includes("DRAFT")) boxes.push("drafts");
      if (labels.includes("TRASH")) boxes.push("trash");
      // Sent mail must never vanish because a sync dropped the SENT
      // label: mail from Brian's own address that isn't in the inbox
      // (a self-sent copy keeps both boxes above) is Sent.
      const ownAddress = (gmail?.email || os.accountEmail).toLowerCase();
      if (
        boxes.length === 0 &&
        ownAddress &&
        emailOf(m.from).toLowerCase() === ownAddress
      )
        boxes.push("sent");
      if (boxes.length === 0) boxes.push("inbox");
      return boxes.map((box) => ({
      id: `gmail:${m.id}:${box}`,
      box,
      to: m.to,
      from: m.from,
      cc: m.cc,
      subject: m.subject,
      body: m.body,
      snippet: m.snippet,
      attachments: m.attachments,
      date: m.date,
      read: !m.unread || overlay.read.includes(m.id),
      starred: m.starred || overlay.starred.includes(m.id),
      source: "gmail" as const,
      }));
    },
  );
  const externalMessages: MailMsg[] = (
    externalMail?.available ? externalMail.items : []
  ).map((row) => {
    const m = asRecord(row);
    const id = asStr(m.id) || uid();
    const boxRaw = asStr(m.box).toLowerCase();
    // Same guard for Mail-on-this-Mac rows: an unlabelled row from
    // Brian's own address is sent mail, not inbox mail.
    const inferredBox: MailMsg["box"] =
      emailOf(asStr(m.from)).toLowerCase() === os.accountEmail.toLowerCase()
        ? "sent"
        : "inbox";
    return {
      id: `external:${id}`,
      box: (["inbox", "drafts", "sent", "trash"].includes(boxRaw)
        ? boxRaw
        : inferredBox) as MailMsg["box"],
      to: asStr(m.to),
      from: asStr(m.from),
      cc: asStr(m.cc),
      subject: asStr(m.subject),
      body: asStr(m.body),
      snippet: asStr(m.snippet),
      attachments: Array.isArray(m.attachments)
        ? m.attachments.filter((a): a is string => typeof a === "string")
        : [],
      date: asStr(m.date) || new Date().toISOString(),
      read: m.unread !== true || overlay.read.includes(id),
      starred: m.starred === true || overlay.starred.includes(id),
      source: "external" as const,
    };
  });
  // Dedupe Gmail vs Mail-on-this-Mac (and duplicates within the Mac
  // read, where a unified mailbox and an account mailbox can both
  // return the same message) by box + the other party + subject +
  // minute. For sent mail the other party is the recipient — keying
  // on the sender would collapse every sent message from Brian with
  // the same subject in the same minute, and never match Gmail's
  // copy against Mail's when their sender formats differ.
  const mailKey = (m: MailMsg) =>
    `${m.box}|${emailOf(
      m.box === "sent" || m.box === "drafts" ? m.to : m.from || m.to,
    ).toLowerCase()}|${m.subject.trim().toLowerCase()}|${m.date.slice(0, 16)}`;
  const seenMailKeys = new Set(gmailMessages.map(mailKey));
  const dedupedExternal = externalMessages.filter((m) => {
    const key = mailKey(m);
    if (seenMailKeys.has(key)) return false;
    seenMailKeys.add(key);
    return true;
  });
  const externalCounts = {
    inbox: dedupedExternal.filter((m) => m.box === "inbox").length,
    sent: dedupedExternal.filter((m) => m.box === "sent").length,
  };
  const messages = [...gmailMessages, ...dedupedExternal, ...store.messages];
  const inBox = messages
    .filter((m) => m.box === box)
    .filter(
      (m) =>
        !query ||
        `${m.from ?? ""} ${m.to} ${m.subject} ${m.body}`
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .sort((a, b) => b.date.localeCompare(a.date));
  const selected = messages.find((m) => m.id === selectedId) ?? inBox[0] ?? null;
  const unread = messages.filter((m) => m.box === "inbox" && !m.read).length;

  const update = (id: string, patch: Partial<MailMsg>) =>
    setStore((s) => ({
      messages: s.messages.map((m) => (m.id === id ? { ...m, ...patch } : m)),
    }));

  const markRead = (m: MailMsg) => {
    if (m.read) return;
    if (m.source === "gmail" || m.source === "external") {
      const gid = m.id.slice(m.id.indexOf(":") + 1);
      setOverlay((o) => ({ ...o, read: [...o.read, gid].slice(-500) }));
    } else {
      update(m.id, { read: true });
    }
  };

  const toggleStar = (m: MailMsg) => {
    if (m.source === "gmail" || m.source === "external") {
      const gid = m.id.slice(m.id.indexOf(":") + 1);
      setOverlay((o) => ({
        ...o,
        starred: o.starred.includes(gid)
          ? o.starred.filter((x) => x !== gid)
          : [...o.starred, gid].slice(-500),
      }));
    } else {
      update(m.id, { starred: !m.starred });
    }
  };

  const saveCompose = (target: "drafts" | "sent", quiet = false) => {
    if (!compose) return;
    const msg: MailMsg = {
      ...compose,
      box: target,
      date: new Date().toISOString(),
      read: true,
    };
    setStore((s) => ({
      messages: [
        msg,
        ...s.messages.filter((m) => m.id !== compose.id),
      ],
    }));
    setCompose(null);
    setBox(target);
    setSelectedId(msg.id);
    if (!quiet)
      os.notify(
        "Mail",
        target === "sent" ? "Saved to Sent on this Mac." : "Draft saved.",
      );
  };

  // Bridge mode: one real email per explicit Send click. No queue, no
  // retry, no auto-send; failure keeps the compose window open.
  const sendViaBridge = async () => {
    if (!compose || sending) return;
    if (!compose.to.trim()) {
      os.notify("Mail", "Add a recipient before sending.");
      return;
    }
    setSending(true);
    const result = await os.sendMail(compose.to.trim(), compose.subject, compose.body);
    setSending(false);
    if (result.ok) {
      saveCompose("sent", true);
      os.notify("Mail", `Sent to ${compose.to.trim()} via Mail on this Mac.`);
    } else {
      os.notify("Mail", `Couldn't send: ${result.error ?? "unknown error"}`);
    }
  };

  // Gmail mode: one real email per explicit Send click, sent through
  // Brian's connected Gmail. An approval card may ask him to confirm;
  // the result lands via the send-state poll above.
  const sendViaGmail = async () => {
    if (!compose || sending) return;
    if (!compose.to.trim() || !compose.to.includes("@")) {
      setComposeError("Add a recipient email address before sending.");
      return;
    }
    setComposeError("");
    setSending(true);
    sendStartedRef.current = Date.now();
    try {
      await api.sendGmailMail({
        token: os.sessionToken,
        to: compose.to.trim(),
        subject: compose.subject,
        body: compose.body,
        replyToId:
          compose.replyToId && compose.to.trim() === compose.originalTo
            ? compose.replyToId
            : "",
      });
      await gmailQuery.refetch();
      os.notify(
        "Mail",
        "Sending via Gmail — if Muse asks you to approve, approve to send.",
      );
    } catch (e) {
      sendStartedRef.current = 0;
      setSending(false);
      os.notify(
        "Mail",
        e instanceof Error ? e.message : "Couldn't start the Gmail send.",
      );
    }
  };

  const boxes: Array<{ id: MailMsg["box"]; label: string; icon: ReactNode }> = [
    { id: "inbox", label: "Inbox", icon: <Inbox size={16} strokeWidth={1.9} /> },
    { id: "drafts", label: "Drafts", icon: <PenSquare size={16} strokeWidth={1.9} /> },
    { id: "sent", label: "Sent", icon: <Send size={16} strokeWidth={1.9} /> },
    { id: "trash", label: "Trash", icon: <Trash2 size={16} strokeWidth={1.9} /> },
  ];

  const listName = (m: MailMsg) =>
    m.box === "inbox" || m.box === "trash"
      ? nameOfHeader(m.from || m.to || "(No sender)")
      : m.to || "(No recipient)";

  return (
    <div className="flex h-full text-[13px] text-[var(--win-text)]">
      <aside className="mac-sidebar flex w-[190px] shrink-0 flex-col border-r border-[var(--win-border)] px-2.5 py-3 max-sm:w-24 max-sm:px-1.5">
        <SidebarLabel>Favorites</SidebarLabel>
        {boxes.map((b) => (
          <SidebarRow
            key={b.id}
            active={box === b.id && !compose}
            onClick={() => {
              setBox(b.id);
              setCompose(null);
              setSelectedId(null);
            }}
            icon={b.icon}
            label={b.label}
            badge={b.id === "inbox" ? unread : undefined}
          />
        ))}
        {gmailEnabled ? (
          <>
            <SidebarLabel>Gmail</SidebarLabel>
            {gmailConnected ? (
              <>
                <p className="break-all px-2 text-[11.5px] leading-relaxed text-[var(--win-dim)]">
                  {gmail?.email || os.accountEmail}
                  <br />
                  {gmailSyncing
                    ? "Syncing your Gmail…"
                    : gmail?.syncedAt
                      ? `${os.standalone ? "Gmail copy synced" : "Updated"} ${fmtWhen(gmail.syncedAt)} · ${gmail.counts?.inbox ?? 0} in Inbox · ${gmail.counts?.sent ?? 0} Sent · ${gmail.counts?.total ?? gmailMessages.length} total`
                      : "Connected"}
                  {os.standalone && externalMail?.available
                    ? <><br />{`Plus Mail on this Mac${externalMail.account ? ` (${externalMail.account})` : ""}: ${externalCounts.inbox} received · ${externalCounts.sent} sent, checked ${fmtWhen(new Date(externalMail.fetchedAt).toISOString())}.`}</>
                    : os.standalone && externalMail && !externalMail.available
                      ? <><br /><span className="text-[#ff453a]">{externalMail.error}</span></>
                      : null}
                  {!gmailSyncing && gmail?.status.error ? (
                    <>
                      <br />
                      <span className="text-[#ff453a]">
                        Last sync hit a problem — tap Refresh to retry.
                      </span>
                    </>
                  ) : null}
                </p>
                <button
                  type="button"
                  className="mac-btn mx-2 mt-2 flex items-center justify-center gap-1.5 px-2 py-[4px] font-medium disabled:opacity-50"
                  disabled={refreshing || gmailSyncing}
                  onClick={() => void refreshGmail()}
                >
                  <RefreshCw size={13} strokeWidth={2} />
                  {gmailSyncing ? "Syncing…" : "Refresh"}
                </button>
              </>
            ) : (
              <>
                <p className="px-2 text-[11.5px] leading-relaxed text-[var(--win-dim)]">
                  {gmailQuery.isError
                    ? `Couldn't load your Gmail copy (${gmailQuery.error instanceof Error ? gmailQuery.error.message : "unknown error"}). Tap Refresh to retry — your mail is still in Gmail.`
                    : gmailSyncing
                      ? "Checking your Gmail connection…"
                      : gmail?.error
                        ? gmail.error
                        : os.standalone
                          ? "No Gmail copy is bundled in this standalone copy yet, so Mail shows Mail on this Mac below. A fresh ZIP from Muse includes your Gmail inbox."
                          : "Your real Gmail isn't connected yet, so this mailbox is local only."}
                </p>
                <a
                  className="mac-btn mac-btn-primary mx-2 mt-2 block px-2 py-[4px] text-center font-semibold"
                  href={GMAIL_CONNECT_URL}
                  target="_blank"
                  rel="noreferrer"
                >
                  Connect Gmail
                </a>
                <button
                  type="button"
                  className="mac-btn mx-2 mt-1.5 flex items-center justify-center gap-1.5 px-2 py-[4px] font-medium disabled:opacity-50"
                  disabled={refreshing || gmailSyncing}
                  onClick={() => void refreshGmail()}
                >
                  <RefreshCw size={13} strokeWidth={2} />
                  I've connected — refresh
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <SidebarLabel>On My Mac</SidebarLabel>
            <p className="px-2 text-[11.5px] leading-relaxed text-[var(--win-dim)]">
              {os.userName}
              <br />
              {os.accountEmail}
            </p>
            {!os.isOwner && (
              <p className="px-2 pt-1 text-[11.5px] leading-relaxed text-[var(--win-dim)]">
                Signed in as {os.userName} — Brian's Gmail and Messages
                only show on the Brianleviinalaska account, so this
                mailbox is local only.
              </p>
            )}
            <p className="px-2 pt-1 text-[11.5px] leading-relaxed text-[var(--win-dim)]">
              {os.standalone && externalMail?.available
                ? `Showing mail from Mail on this Mac${externalMail.account ? ` (${externalMail.account})` : ""} — ${externalCounts.inbox} received · ${externalCounts.sent} sent, updated ${fmtWhen(new Date(externalMail.fetchedAt).toISOString())}. Send delivers through the real Mail app.`
                : os.standalone && externalMail && !externalMail.available
                  ? externalMail.error ||
                    "Mail on this Mac couldn't be read here yet, so this mailbox is local only. Send still delivers through the real Mail app."
                  : bridge
                    ? "Connected to Mail on this Mac — Send delivers through the real Mail app."
                    : "Local only — this mailbox lives in Mac-and-chOS and Send only saves here. Use “Send with Mail app” in a message to send for real from your device."}
            </p>
            {os.standalone && (
              <button
                type="button"
                className="mac-btn mx-2 mt-2 flex items-center justify-center gap-1.5 px-2 py-[4px] font-medium disabled:opacity-50"
                disabled={externalRefreshing}
                onClick={() => void refreshExternalMail()}
              >
                <RefreshCw size={13} strokeWidth={2} />
                {externalRefreshing ? "Refreshing…" : "Refresh"}
              </button>
            )}
          </>
        )}
      </aside>

      <div className="flex w-[280px] shrink-0 flex-col border-r border-[var(--win-border)] max-sm:w-[40%]">
        <div className="mac-toolbar flex items-center gap-1 px-2 py-[5px]">
          <ToolbarBtn
            label="Compose new message"
            onClick={() =>
              setCompose({
                id: uid(),
                box: "drafts",
                to: "",
                subject: "",
                body: "",
                date: new Date().toISOString(),
                read: true,
                starred: false,
              })
            }
          >
            <PenSquare size={16} strokeWidth={1.9} />
          </ToolbarBtn>
          {os.standalone && (
            <ToolbarBtn
              label="Refresh mail from this Mac"
              onClick={() => void refreshExternalMail()}
            >
              <RefreshCw
                size={15}
                strokeWidth={1.9}
                className={externalRefreshing ? "animate-spin" : ""}
              />
            </ToolbarBtn>
          )}
          {gmailEnabled && (
            <ToolbarBtn
              label="Refresh Gmail"
              onClick={() => void refreshGmail()}
            >
              <RefreshCw
                size={15}
                strokeWidth={1.9}
                className={gmailSyncing ? "animate-spin" : ""}
              />
            </ToolbarBtn>
          )}
          <span className="flex-1 truncate px-1 font-semibold capitalize">{box}</span>
          <span className="text-[11px] text-[var(--win-dim)]">
            {inBox.length} message{inBox.length === 1 ? "" : "s"}
          </span>
        </div>
        <div className="px-2.5 py-2">
          <SearchBox label="Search mail" value={query} onChange={setQuery} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {inBox.length === 0 && (
            <p className="px-2 py-6 text-center text-[var(--win-dim)]">
              {gmailEnabled && !gmailConnected && !gmailSyncing
                ? "Connect Gmail on the left to see your real inbox here."
                : gmailSyncing && gmailMessages.length === 0
                  ? "Syncing your Gmail…"
                  : box === "inbox"
                    ? gmailConnected
                      ? `No mail in your Gmail inbox (${gmail?.counts?.total ?? 0} synced total — tap Refresh).`
                      : os.standalone && externalMail && !externalMail.available
                        ? "Received mail couldn't be read yet — see the note on the left, then tap Refresh."
                        : "No mail here yet. Compose a message to get started."
                    : box === "sent"
                      ? `No sent mail in this copy yet (${gmail?.counts?.sent ?? 0} in Gmail · ${externalCounts.sent} from Mail on this Mac — tap Refresh).`
                      : `No messages in ${box}.`}
            </p>
          )}
          {inBox.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                setSelectedId(m.id);
                setCompose(null);
                markRead(m);
              }}
              className={`mb-0.5 w-full rounded-[9px] px-3 py-2.5 text-left ${
                selected?.id === m.id && !compose
                  ? "bg-[var(--accent)] text-white"
                  : "hover:bg-black/5 dark:hover:bg-white/5"
              }`}
            >
              <span className="flex items-baseline gap-1.5">
                {!m.read && (
                  <span className="h-2 w-2 shrink-0 translate-y-[-1px] rounded-full bg-[#0a84ff]" aria-label="Unread" />
                )}
                <span className="min-w-0 flex-1 truncate font-semibold">
                  {listName(m)}
                </span>
                {m.attachments && m.attachments.length > 0 && (
                  <Paperclip size={12} strokeWidth={2} className="shrink-0 opacity-65" aria-label="Has attachments" />
                )}
                <span className="shrink-0 text-[11px] opacity-65">{fmtWhen(m.date)}</span>
              </span>
              <span className="block truncate font-medium">
                {m.subject || "(No subject)"}
              </span>
              <span className="block truncate text-[12px] opacity-65">
                {m.snippet || m.body.split("\n")[0] || "No preview"}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        {compose ? (
          <>
            <div className="mac-toolbar flex items-center gap-1.5 px-3 py-[6px]">
              <span className="flex-1 font-semibold">New Message</span>
              <button type="button" className="mac-btn px-3 py-[4px] font-medium" onClick={() => saveCompose("drafts")}>
                Save Draft
              </button>
              {!gmailConnected && (
                <a
                  className="mac-btn px-3 py-[4px] font-medium"
                  href={`mailto:${encodeURIComponent(compose.to)}?subject=${encodeURIComponent(compose.subject)}&body=${encodeURIComponent(compose.body)}`}
                >
                  Send with Mail app
                </a>
              )}
              <button
                type="button"
                aria-label={
                  gmailConnected
                    ? "Send email via Gmail"
                    : bridge
                      ? "Send email via Mail on this Mac"
                      : "Save to Sent in Mac-and-chOS"
                }
                className="mac-btn mac-btn-primary px-3.5 py-[4px] font-semibold disabled:opacity-50"
                disabled={sending}
                onClick={() =>
                  gmailConnected
                    ? void sendViaGmail()
                    : bridge
                      ? void sendViaBridge()
                      : saveCompose("sent")
                }
              >
                {sending ? "Sending…" : "Send"}
              </button>
            </div>
            {gmailConnected && (
              <p className="px-4 pt-2 text-[11.5px] text-[var(--win-dim)]">
                From {gmail?.email || os.accountEmail} via Gmail
                {sending ? " — approve the card if Muse asks." : ""}
              </p>
            )}
            <div className="flex flex-col gap-0 px-4 pt-2">
              {(
                [
                  ["To", "to", "name@example.com"],
                  ["Subject", "subject", ""],
                ] as const
              ).map(([label, field, ph]) => (
                <label key={field} className="flex items-center gap-2 border-b border-[var(--win-border)] py-2">
                  <span className="w-16 shrink-0 text-[var(--win-dim)]">{label}:</span>
                  <input
                    {...(field === "to"
                      ? FIELDS.sendGmailMail.to
                      : FIELDS.sendGmailMail.subject)}
                    aria-label={label}
                    value={compose[field]}
                    placeholder={ph}
                    onChange={(e) => setCompose({ ...compose, [field]: e.target.value })}
                    className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-[var(--win-dim)]"
                  />
                </label>
              ))}
            </div>
            {composeError && (
              <p role="alert" className="px-4 pt-2 text-[12px] font-medium text-[#ff453a]">
                {composeError}
              </p>
            )}
            <textarea
              {...FIELDS.sendGmailMail.body}
              aria-label="Message body"
              value={compose.body}
              onChange={(e) => setCompose({ ...compose, body: e.target.value })}
              placeholder="Write your message…"
              className="min-h-0 flex-1 resize-none bg-transparent px-4 py-3 text-[14px] leading-relaxed outline-none"
            />
          </>
        ) : selected ? (
          <>
            <div className="mac-toolbar flex items-center gap-1 px-2 py-[5px]">
              <ToolbarBtn
                label="Reply"
                onClick={() => {
                  const replyTo =
                    selected.box === "inbox" || selected.box === "trash"
                      ? emailOf(selected.from || selected.to)
                      : selected.to;
                  setCompose({
                    id: uid(),
                    box: "drafts",
                    to: replyTo,
                    subject: selected.subject.startsWith("Re:")
                      ? selected.subject
                      : `Re: ${selected.subject}`,
                    body: `\n\n— On ${new Date(selected.date).toLocaleString()}, ${nameOfHeader(selected.from || selected.to)} wrote:\n${selected.body.split("\n").map((l) => `> ${l}`).join("\n")}`,
                    date: new Date().toISOString(),
                    read: true,
                    starred: false,
                    replyToId:
                      selected.source === "gmail"
                        ? selected.id.slice("gmail:".length).replace(/:(inbox|sent|drafts|trash)$/, "")
                        : undefined,
                    originalTo: replyTo,
                  });
                }}
              >
                <Reply size={16} strokeWidth={1.9} />
              </ToolbarBtn>
              <ToolbarBtn
                label={selected.starred ? "Unstar" : "Star"}
                onClick={() => toggleStar(selected)}
              >
                <Star size={16} strokeWidth={1.9} fill={selected.starred ? "#ff9f0a" : "none"} className={selected.starred ? "text-[#ff9f0a]" : ""} />
              </ToolbarBtn>
              {selected.source !== "gmail" && selected.source !== "external" && (
                <ToolbarBtn
                  label={selected.box === "trash" ? "Delete permanently" : "Move to Trash"}
                  onClick={() => {
                    if (selected.box === "trash") {
                      setStore((s) => ({ messages: s.messages.filter((m) => m.id !== selected.id) }));
                      setSelectedId(null);
                    } else {
                      update(selected.id, { box: "trash" });
                    }
                  }}
                >
                  <Trash2 size={16} strokeWidth={1.9} />
                </ToolbarBtn>
              )}
              {selected.box === "drafts" && selected.source !== "gmail" && (
                <button
                  type="button"
                  className="mac-btn ml-1 px-3 py-[4px] font-medium"
                  onClick={() => setCompose(selected)}
                >
                  Continue writing
                </button>
              )}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              <h2 className="text-[19px] font-bold leading-snug">
                {selected.subject || "(No subject)"}
              </h2>
              <div className="mb-4 mt-3 flex items-center gap-2.5 border-b border-[var(--win-border)] pb-3">
                <Avatar name={listName(selected)} size={38} />
                <div className="min-w-0">
                  <p className="truncate font-semibold">
                    {selected.from
                      ? nameOfHeader(selected.from)
                      : selected.to || "(No recipient)"}
                  </p>
                  <p className="truncate text-[12px] text-[var(--win-dim)]">
                    {selected.from && `From ${emailOf(selected.from)} · `}
                    {selected.to && `To ${selected.to} · `}
                    {new Date(selected.date).toLocaleString("en-US", {
                      weekday: "short", month: "short", day: "numeric",
                      hour: "numeric", minute: "2-digit",
                    })}
                  </p>
                </div>
              </div>
              <p className="whitespace-pre-wrap text-[14px] leading-relaxed">
                {selected.body || selected.snippet || "(No message body)"}
              </p>
              {selected.attachments && selected.attachments.length > 0 && (
                <div className="mt-5 border-t border-[var(--win-border)] pt-3">
                  <p className="mb-1.5 text-[12px] font-semibold text-[var(--win-dim)]">
                    Attachments
                  </p>
                  {selected.attachments.map((name) => (
                    <p key={name} className="flex items-center gap-1.5 py-0.5 text-[13px]">
                      <Paperclip size={13} strokeWidth={2} className="text-[var(--win-dim)]" />
                      <span className="truncate">{name}</span>
                    </p>
                  ))}
                  <p className="pt-1 text-[11.5px] text-[var(--win-dim)]">
                    {selected.source === "external"
                      ? "Attachment files stay in Mail on this Mac — open Mail to download them."
                      : "Attachment files stay in Gmail — open Gmail to download them."}
                  </p>
                </div>
              )}
            </div>
          </>
        ) : (
          <EmptyState
            icon={<MailIcon size={52} strokeWidth={1.2} />}
            title={
              gmailEnabled && !gmailConnected
                ? "Connect your Gmail"
                : "No message selected"
            }
            body={
              gmailEnabled && !gmailConnected
                ? "Connect Gmail and your real inbox, sent mail, drafts, and trash show up here — and Send delivers through Gmail."
                : "Pick a message on the left, or compose a new one."
            }
            action={
              gmailEnabled && !gmailConnected ? (
                <a
                  className="mac-btn mac-btn-primary px-4 py-[5px] font-semibold"
                  href={GMAIL_CONNECT_URL}
                  target="_blank"
                  rel="noreferrer"
                >
                  Connect Gmail
                </a>
              ) : undefined
            }
          />
        )}
      </div>
    </div>
  );
}

// ---------- Messages ----------

interface Thread {
  id: string;
  name: string;
  // Real conversation read from Messages on Brian's Mac by the
  // standalone server (received + sent outside Mac-and-chOS). External
  // threads are merged in for display and never persisted locally;
  // `handle` is the phone/email the bridge sends to.
  external?: boolean;
  handle?: string;
  messages: Array<{
    id: string;
    text: string;
    date: string;
    // "local" = saved in Mac-and-chOS only, never sent to anyone.
    // "imessage" = handed to the real Messages app on Brian's Mac via
    // the standalone bridge. failed = the bridge reported an error.
    via?: "local" | "imessage";
    failed?: boolean;
    // Incoming message from the other person (external history).
    fromThem?: boolean;
    external?: boolean;
  }>;
}

// The iMessage identity for this Mac-and-chOS account: the Apple
// Account email and phone number the person entered at sign-in. That
// is all that is stored — never an Apple Account password, which is
// never asked for. Mac-and-chOS cannot sign into Apple directly; the
// identity labels who messages are from, and in standalone mode the
// real Messages app on the Mac (already signed in there) does the
// sending. Settings > Messages shows / changes / signs out of it.
export interface IMessageIdentity {
  appleEmail: string;
  phone: string;
  signedInAt: string;
}
export const IMESSAGE_IDENTITY_KEY = "app.messages.identity.v1";

export function MessagesApp({ os }: AppProps) {
  const [store, setStore] = useStored<{ threads: Thread[] }>(os, "app.messages.v1", {
    threads: [],
  });
  const [identity, setIdentity] = useStored<IMessageIdentity | null>(
    os,
    IMESSAGE_IDENTITY_KEY,
    null,
  );
  const [appleEmail, setAppleEmail] = useState(os.isOwner ? OWNER_EMAIL : "");
  const [phone, setPhone] = useState("");
  const [signInError, setSignInError] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [newName, setNewName] = useState("");
  const [query, setQuery] = useState("");
  const [sending, setSending] = useState(false);
  // True only in standalone mode on Brian's Mac, where the local server
  // can send through the real Messages app. In the Muse space this is
  // always false: no Apple ID access, so nothing here reaches anyone.
  const bridge = os.messagesBridge;

  // Raven: "message Sam saying…" selects (or starts) that thread here;
  // in bridge mode the text is prefilled so the real iMessage still
  // needs the explicit Send click.
  useAppCommand(os, "messages", (cmd) => {
    if (cmd.action !== "openThread" || !cmd.name) return;
    const name = cmd.name;
    const existing = store.threads.find(
      (t) => t.name.toLowerCase() === name.toLowerCase(),
    );
    if (existing) {
      setActiveId(existing.id);
    } else {
      const t: Thread = { id: uid(), name, messages: [] };
      setStore((s) => ({ threads: [t, ...s.threads] }));
      setActiveId(t.id);
    }
    if (cmd.draft !== undefined) setDraft(cmd.draft);
  });

  // Standalone on Brian's Mac: real conversations (received and sent
  // outside Mac-and-chOS) from ./api/messages-history, polled while
  // Messages is open so new iMessages appear here.
  const [history, setHistory] = useState<BridgeHistory<unknown> | null>(null);
  const [historyRefreshing, setHistoryRefreshing] = useState(false);
  const refreshHistory = async () => {
    if (!os.standalone) return;
    setHistoryRefreshing(true);
    try {
      const res = await fetchBridgeHistory<unknown>(
        "./api/messages-history",
        "threads",
        os.sessionToken,
      );
      if (res) setHistory(res);
    } finally {
      setHistoryRefreshing(false);
    }
  };
  useEffect(() => {
    if (!os.standalone) return;
    void refreshHistory();
    const t = setInterval(() => void refreshHistory(), 15000);
    return () => clearInterval(t);
    // refreshHistory is recreated per render; standalone is the gate
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [os.standalone]);

  // One person, one conversation: chat.db keeps a separate chat row
  // per service/handle form (iMessage vs SMS, phone vs email), so
  // received messages can land in one row and Brian's sent messages
  // in another. Merge external threads by normalized participant —
  // phone digits (last 10) or lowercased email/name — so a thread
  // always shows both sides, never only the received half.
  const participantKey = (raw: string) => {
    const value = raw.trim().toLowerCase();
    if (value.includes("@")) return `mail:${value}`;
    const digits = value.replace(/\D/g, "");
    if (digits.length >= 7) return `tel:${digits.slice(-10)}`;
    return `name:${value}`;
  };
  const threadKey = (t: Thread) =>
    (t.handle || t.name)
      .split(",")
      .map((h) => participantKey(h))
      .sort()
      .join("|");
  const externalByKey = new Map<string, Thread>();
  for (const row of history?.available ? history.items : []) {
    const t = asRecord(row);
    const handle = asStr(t.handle);
    const name = asStr(t.name) || handle;
    if (!name) continue;
    const msgs = (Array.isArray(t.messages) ? t.messages : [])
      .map((mr) => {
        const m = asRecord(mr);
        const text = asStr(m.text);
        if (!text) return null;
        return {
          id: `ext:${asStr(m.id) || uid()}`,
          text,
          date: asStr(m.date) || new Date().toISOString(),
          // Accept every truthy shape the bridge might send for
          // "Brian sent this" — a strict === true turned sent
          // bubbles into received ones if the server sent 1/"1".
          fromThem: !(m.fromMe === true || m.fromMe === 1 || m.fromMe === "1"),
          external: true,
        };
      })
      .filter((m): m is NonNullable<typeof m> => m !== null);
    const thread: Thread = {
      id: `external:${asStr(t.id) || handle || name}`,
      name,
      handle: handle || name,
      external: true,
      messages: msgs,
    };
    const key = threadKey(thread);
    const existing = externalByKey.get(key);
    if (!existing) {
      externalByKey.set(key, thread);
    } else {
      const seen = new Set(
        existing.messages.map(
          (m) => `${m.id}|${m.fromThem ? "in" : "out"}|${m.date}|${m.text}`,
        ),
      );
      for (const m of msgs) {
        const k = `${m.id}|${m.fromThem ? "in" : "out"}|${m.date}|${m.text}`;
        if (!seen.has(k)) {
          seen.add(k);
          existing.messages.push(m);
        }
      }
      // Prefer a human name over a raw handle, and keep a handle
      // the bridge can send to.
      if (existing.name === existing.handle && name !== handle)
        existing.name = name;
      if (!existing.handle && handle) existing.handle = handle;
    }
  }
  const externalThreads: Thread[] = [...externalByKey.values()].map((t) => ({
    ...t,
    messages: [...t.messages].sort((a, b) => a.date.localeCompare(b.date)),
  }));
  const externalReceived = externalThreads.reduce(
    (n, t) => n + t.messages.filter((m) => m.fromThem).length,
    0,
  );
  const externalSent = externalThreads.reduce(
    (n, t) => n + t.messages.filter((m) => !m.fromThem).length,
    0,
  );

  // Merge: a local thread with the same name/handle absorbs the real
  // history (deduping the copy of a bridge-sent message once the real
  // conversation includes it); other real threads list alongside.
  const sameThread = (a: Thread, b: Thread) =>
    a.name.toLowerCase() === b.name.toLowerCase() ||
    threadKey(a) === threadKey(b) ||
    participantKey(a.name) === participantKey(b.handle || b.name);
  const mergedThreads: Thread[] = store.threads.map((local) => {
    const ext = externalThreads.find((e) => sameThread(e, local));
    if (!ext) return local;
    const localOnly = local.messages.filter(
      (m) =>
        !ext.messages.some(
          (em) =>
            em.text === m.text &&
            !em.fromThem &&
            Math.abs(Date.parse(em.date) - Date.parse(m.date)) < 180000,
        ),
    );
    return {
      ...local,
      handle: ext.handle,
      messages: [...ext.messages, ...localOnly].sort((a, b) =>
        a.date.localeCompare(b.date),
      ),
    };
  });
  for (const ext of externalThreads) {
    const absorbed = store.threads.some((local) => sameThread(ext, local));
    if (!absorbed) mergedThreads.push(ext);
  }

  const threads = [...mergedThreads].sort((a, b) => {
    const la = a.messages[a.messages.length - 1]?.date ?? "";
    const lb = b.messages[b.messages.length - 1]?.date ?? "";
    return lb.localeCompare(la);
  });
  const active = threads.find((t) => t.id === activeId) ?? threads[0] ?? null;

  const startThread = () => {
    const name = newName.trim();
    if (!name) return;
    const existing = store.threads.find(
      (t) => t.name.toLowerCase() === name.toLowerCase(),
    );
    if (existing) {
      setActiveId(existing.id);
    } else {
      const t: Thread = { id: uid(), name, messages: [] };
      setStore((s) => ({ threads: [t, ...s.threads] }));
      setActiveId(t.id);
    }
    setNewName("");
  };

  const appendMessage = (
    threadId: string,
    text: string,
    via: "local" | "imessage",
    failed = false,
  ) =>
    setStore((s) => ({
      threads: s.threads.map((t) =>
        t.id === threadId
          ? {
              ...t,
              messages: [
                ...t.messages,
                { id: uid(), text, date: new Date().toISOString(), via, failed },
              ],
            }
          : t,
      ),
    }));

  // Local mode: the message is only saved in Mac-and-chOS.
  const sendLocal = () => {
    const text = draft.trim();
    if (!text || !active) return;
    appendMessage(active.id, text, "local");
    setDraft("");
  };

  // Bridge mode: one real iMessage per explicit Send click. No queue,
  // no retry, no auto-send; the server's success/failure is shown.
  const sendViaBridge = async () => {
    const text = draft.trim();
    if (!text || !active || sending) return;
    setSending(true);
    const result = await os.sendIMessage(active.handle || active.name, text);
    setSending(false);
    if (active.external) {
      // Keep a local copy in a same-named thread until the real
      // conversation history includes it (merge dedupes it then).
      const local: Thread = {
        id: uid(),
        name: active.name,
        messages: [
          {
            id: uid(),
            text,
            date: new Date().toISOString(),
            via: "imessage",
            failed: !result.ok,
          },
        ],
      };
      setStore((s) => ({ threads: [local, ...s.threads] }));
      setActiveId(local.id);
    } else {
      appendMessage(active.id, text, "imessage", !result.ok);
    }
    if (result.ok) {
      setDraft("");
      os.notify("Messages", `Sent to ${active.name} via Messages on this Mac.`);
      setTimeout(() => void refreshHistory(), 2500);
    } else {
      os.notify(
        "Messages",
        `Couldn't send to ${active.name}: ${result.error ?? "unknown error"}`,
      );
    }
  };

  // The identity form must never hide received conversations: it only
  // opens when explicitly requested. Without a saved identity the app
  // still shows real history (standalone) / local threads (space).
  const [showIdentityForm, setShowIdentityForm] = useState(false);
  const effectiveIdentity: IMessageIdentity = identity ?? {
    appleEmail: os.accountEmail,
    phone: os.userName,
    signedInAt: "",
  };
  if (!identity && showIdentityForm) {
    const signIn = () => {
      const email = appleEmail.trim();
      const number = phone.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        setSignInError("Enter your Apple Account email address.");
        return;
      }
      if (number.replace(/\D/g, "").length < 7) {
        setSignInError("Enter your phone number.");
        return;
      }
      setSignInError("");
      setShowIdentityForm(false);
      setIdentity({
        appleEmail: email,
        phone: number,
        signedInAt: new Date().toISOString(),
      });
      os.notify("Messages", `Signed in to iMessage as ${number}.`);
    };
    return (
      <div className="flex h-full items-center justify-center overflow-y-auto px-6 py-8 text-[13px] text-[var(--win-text)]">
        <form
          className="w-full max-w-[340px] text-center"
          onSubmit={(e) => {
            e.preventDefault();
            signIn();
          }}
        >
          <span className="mx-auto mb-4 flex h-[72px] w-[72px] items-center justify-center rounded-[18px] bg-gradient-to-b from-[#5be584] to-[#12b76a] text-white shadow-lg">
            <MessageCircle size={40} strokeWidth={1.8} fill="currentColor" />
          </span>
          <h2 className="text-[22px] font-bold">iMessage</h2>
          <p className="mt-1.5 leading-relaxed text-[var(--win-dim)]">
            Sign in with your Apple Account email and phone number so
            people can reach you at both.
          </p>
          <div className="mt-5 flex flex-col gap-2.5 text-left">
            <label className="block">
              <span className="mb-1 block px-1 font-medium">Apple Account</span>
              <input
                aria-label="Apple Account email"
                type="email"
                autoComplete="email"
                value={appleEmail}
                onChange={(e) => setAppleEmail(e.target.value)}
                placeholder="name@icloud.com"
                className="mac-searchfield h-[34px] w-full px-3 text-[14px] placeholder:text-[var(--win-dim)]"
              />
            </label>
            <label className="block">
              <span className="mb-1 block px-1 font-medium">Phone number</span>
              <input
                aria-label="Phone number"
                type="tel"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="(907) 555-0123"
                className="mac-searchfield h-[34px] w-full px-3 text-[14px] placeholder:text-[var(--win-dim)]"
              />
            </label>
          </div>
          {signInError && (
            <p role="alert" className="mt-3 text-left text-[12px] font-medium text-[#ff453a]">
              {signInError}
            </p>
          )}
          <button
            type="submit"
            className="mac-btn mac-btn-primary mt-5 h-[34px] w-full text-[14px] font-semibold"
          >
            Sign In
          </button>
          <p className="mt-4 text-left text-[11.5px] leading-relaxed text-[var(--win-dim)]">
            No password needed — and never enter your Apple Account
            password here. Mac-and-chOS can't sign into Apple directly,
            so this only saves your email and phone number as your
            iMessage identity on this account.{" "}
            {bridge
              ? "Sending goes through the real Messages app on this Mac, which is already signed in to your Apple Account there."
              : "In this space messages stay local to Mac-and-chOS and aren't sent to anyone; the standalone version on your Mac sends real iMessages through Messages there, already signed in to your Apple Account."}
          </p>
        </form>
      </div>
    );
  }

  return (
    <div className="flex h-full text-[13px] text-[var(--win-text)]">
      <div className="flex w-[272px] shrink-0 flex-col border-r border-[var(--win-border)] max-sm:w-[46%]">
        <div className="border-b border-[var(--win-border)] px-3 py-2">
          <p role="status" className="text-[11.5px] leading-snug text-[var(--win-dim)]">
            {!os.isOwner && os.standalone
              ? `Signed in as ${os.userName} — Brian's iMessages only show on the Brianleviinalaska account.`
              : os.standalone && history?.available
              ? `Connected to Messages on this Mac — ${externalThreads.length} conversations, ${externalReceived} received · ${externalSent} sent by you. Updated ${fmtWhen(new Date(history.fetchedAt).toISOString())}.`
              : os.standalone && history && !history.available
                ? history.error ||
                  "Sending works through Messages on this Mac, but reading your conversations here isn't available yet — received messages stay in the real Messages app for now."
                : bridge
                  ? `Connected to Messages on this Mac — sending as ${effectiveIdentity.phone} (${effectiveIdentity.appleEmail}).`
                  : `Signed in to iMessage as ${effectiveIdentity.phone} · ${effectiveIdentity.appleEmail}. Local only in this space — messages stay in Mac-and-chOS and are not sent to anyone, and received iMessages can't be read here. The standalone version on your Mac shows your real conversations.`}
          </p>
          {os.standalone && (
            <button
              type="button"
              aria-label="Refresh conversations from this Mac"
              disabled={historyRefreshing}
              className="mt-1 mr-3 text-[11.5px] font-medium text-[var(--accent)] hover:underline disabled:opacity-50"
              onClick={() => void refreshHistory()}
            >
              {historyRefreshing ? "Refreshing…" : "Refresh conversations"}
            </button>
          )}
          {!identity && (
            <button
              type="button"
              aria-label="Set iMessage identity"
              className="mt-1 mr-3 text-[11.5px] font-medium text-[var(--accent)] hover:underline"
              onClick={() => setShowIdentityForm(true)}
            >
              Set iMessage identity
            </button>
          )}
          <button
            type="button"
            aria-label="Sign out of iMessage"
            className="mt-1 text-[11.5px] font-medium text-[var(--accent)] hover:underline"
            onClick={() => {
              setIdentity(null);
              setAppleEmail(os.isOwner ? OWNER_EMAIL : "");
              setPhone("");
            }}
          >
            Sign Out
          </button>
        </div>
        <div className="mac-toolbar px-2.5 py-2">
          <SearchBox label="Search conversations" value={query} onChange={setQuery} />
        </div>
        <div className="flex gap-1.5 border-b border-[var(--win-border)] px-2.5 py-2">
          <input
            aria-label="New conversation name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && startThread()}
            placeholder={bridge ? "Phone, email, or name…" : "New conversation with…"}
            className="mac-searchfield h-[28px] min-w-0 flex-1 px-2.5 placeholder:text-[var(--win-dim)]"
          />
          <button
            type="button"
            aria-label="Start conversation"
            onClick={startThread}
            className="mac-btn mac-btn-primary flex h-[28px] w-[32px] shrink-0 items-center justify-center"
          >
            <PenSquare size={15} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-1.5">
          {threads
            .filter((t) => t.name.toLowerCase().includes(query.toLowerCase()))
            .map((t) => {
              const last = t.messages[t.messages.length - 1];
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveId(t.id)}
                  className={`flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left ${
                    active?.id === t.id
                      ? "bg-[var(--accent)] text-white"
                      : "hover:bg-black/5 dark:hover:bg-white/5"
                  }`}
                >
                  <Avatar name={t.name} size={40} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate font-semibold">{t.name}</span>
                      {last && (
                        <span className="shrink-0 text-[11px] opacity-65">
                          {fmtWhen(last.date)}
                        </span>
                      )}
                    </span>
                    <span className="block truncate text-[12px] opacity-70">
                      {last ? last.text : "No messages yet"}
                    </span>
                  </span>
                </button>
              );
            })}
          {threads.length === 0 && (
            <p className="px-2 py-6 text-center leading-relaxed text-[var(--win-dim)]">
              {os.standalone && history && !history.available
                ? "Received conversations couldn't be read yet — see the note above, then tap Refresh conversations."
                : os.standalone && history?.available
                  ? "Messages on this Mac returned no conversations. Tap Refresh conversations to check again."
                  : "No conversations yet."}
              <br />
              Start one above.
            </p>
          )}
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        {active ? (
          <>
            <div className="mac-toolbar flex items-center gap-2.5 px-4 py-2">
              <Avatar name={active.name} size={34} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold leading-tight">{active.name}</p>
                <p className="text-[11px] text-[var(--win-dim)]">
                  {bridge
                    ? `iMessage from ${effectiveIdentity.phone} via Messages on this Mac`
                    : `From ${effectiveIdentity.phone} · local only, not sent`}
                </p>
              </div>
              {!active.external && (
                <ToolbarBtn
                  label="Delete conversation"
                  onClick={() => {
                    setStore((s) => ({
                      threads: s.threads.filter((t) => t.id !== active.id),
                    }));
                    setActiveId(null);
                  }}
                >
                  <Trash2 size={16} strokeWidth={1.9} />
                </ToolbarBtn>
              )}
            </div>
            <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-4 py-3">
              {active.messages.length === 0 && (
                <p className="py-8 text-center text-[var(--win-dim)]">
                  {bridge
                    ? `Send an iMessage to ${active.name} with the Send button.`
                    : `Say hello to ${active.name} — it stays in Mac-and-chOS.`}
                </p>
              )}
              {active.messages.map((m, i) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${m.fromThem ? "items-start" : "items-end"}`}
                >
                  <span
                    className={`max-w-[72%] whitespace-pre-wrap px-3.5 py-2 text-[14px] leading-snug shadow-sm ${
                      m.fromThem
                        ? "rounded-[18px] rounded-bl-[5px] bg-black/8 text-[var(--win-text)] dark:bg-white/14"
                        : `rounded-[18px] rounded-br-[5px] text-white ${
                            m.failed ? "bg-[#b03a2e]" : "bg-[#0b93f6]"
                          }`
                    }`}
                  >
                    {m.text}
                  </span>
                  {i === active.messages.length - 1 && !m.external && (
                    <span className="mt-1 pr-1 text-[11px] text-[var(--win-dim)]">
                      {m.failed
                        ? `Not sent · ${fmtWhen(m.date)}`
                        : m.via === "imessage"
                          ? `Sent via Messages on this Mac · ${fmtWhen(m.date)}`
                          : `Saved in Mac-and-chOS · not sent · ${fmtWhen(m.date)}`}
                    </span>
                  )}
                  {i === active.messages.length - 1 && m.external && (
                    <span className="mt-1 px-1 text-[11px] text-[var(--win-dim)]">
                      {fmtWhen(m.date)}
                    </span>
                  )}
                </div>
              ))}
            </div>
            <div className="flex items-end gap-2 px-3 pb-3 pt-1">
              <input
                aria-label={`Message ${active.name}`}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  // Real sending requires the explicit Send click below;
                  // Enter only sends in local-only mode.
                  if (e.key === "Enter" && !bridge) sendLocal();
                }}
                placeholder={bridge ? "iMessage" : "Message (local only)"}
                className="h-[34px] min-w-0 flex-1 rounded-full border border-[var(--win-border)] bg-transparent px-4 text-[14px] outline-none placeholder:text-[var(--win-dim)] focus:border-[var(--accent)]"
              />
              <button
                type="button"
                aria-label={
                  bridge
                    ? `Send iMessage to ${active.name} via Messages on this Mac`
                    : "Save message in Mac-and-chOS"
                }
                onClick={() => (bridge ? void sendViaBridge() : sendLocal())}
                disabled={!draft.trim() || sending}
                className="flex h-[32px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#0b93f6] px-3 text-[12.5px] font-semibold text-white transition hover:brightness-110 disabled:opacity-35"
              >
                <Send size={15} className="-translate-x-px translate-y-px" />
                {bridge ? (sending ? "Sending…" : "Send") : null}
              </button>
            </div>
          </>
        ) : (
          <EmptyState
            icon={<MessageCircle size={52} strokeWidth={1.2} />}
            title="No conversation selected"
            body={
              bridge
                ? `Signed in as ${effectiveIdentity.phone} (${effectiveIdentity.appleEmail}). Start a conversation with a phone number or email, then use the Send button — it goes through Messages on this Mac, and your real conversations sync here.`
                : `Signed in as ${effectiveIdentity.phone} (${effectiveIdentity.appleEmail}). Conversations here are local to Mac-and-chOS — they are not sent to anyone. Mac-and-chOS can't sign into Apple directly; real iMessage conversations show in the standalone version on your Mac.`
            }
          />
        )}
      </div>
    </div>
  );
}

// ---------- Contacts ----------

interface Contact {
  id: string;
  first: string;
  last: string;
  phone: string;
  email: string;
  address: string;
  company: string;
  notes: string;
}

const contactName = (c: Contact) =>
  `${c.first} ${c.last}`.trim() || c.company || "No name";

export function ContactsApp({ os }: AppProps) {
  const [store, setStore] = useStored<{ contacts: Contact[] }>(os, "app.contacts.v1", {
    contacts: [
      {
        id: "me",
        first: os.userName,
        last: "",
        phone: "",
        email: os.accountEmail,
        address: os.isOwner ? "Fairbanks, Alaska" : "",
        company: "",
        notes: "My card",
      },
    ],
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Contact | null>(null);

  const contacts = [...store.contacts]
    .filter((c) =>
      contactName(c).toLowerCase().includes(query.toLowerCase()),
    )
    .sort((a, b) => contactName(a).localeCompare(contactName(b)));
  const selected =
    contacts.find((c) => c.id === selectedId) ?? contacts[0] ?? null;

  const save = (c: Contact) => {
    setStore((s) => ({
      contacts: s.contacts.some((x) => x.id === c.id)
        ? s.contacts.map((x) => (x.id === c.id ? c : x))
        : [...s.contacts, c],
    }));
    setSelectedId(c.id);
    setEditing(null);
  };

  const exportVCard = (c: Contact) => {
    const vcard = [
      "BEGIN:VCARD",
      "VERSION:3.0",
      `N:${c.last};${c.first}`,
      `FN:${contactName(c)}`,
      c.phone ? `TEL:${c.phone}` : "",
      c.email ? `EMAIL:${c.email}` : "",
      c.address ? `ADR:;;${c.address}` : "",
      c.company ? `ORG:${c.company}` : "",
      "END:VCARD",
    ]
      .filter(Boolean)
      .join("\n");
    const url = URL.createObjectURL(
      new Blob([vcard], { type: "text/vcard" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `${contactName(c)}.vcf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const field = (
    label: string,
    key: keyof Contact,
    type = "text",
  ) =>
    editing && (
      <label className="flex items-center gap-3 border-b border-[var(--win-border)] py-2">
        <span className="w-20 shrink-0 text-right text-[var(--win-dim)]">{label}</span>
        <input
          aria-label={label}
          type={type}
          value={editing[key]}
          onChange={(e) => setEditing({ ...editing, [key]: e.target.value })}
          className="min-w-0 flex-1 bg-transparent outline-none"
        />
      </label>
    );

  return (
    <div className="flex h-full text-[13px] text-[var(--win-text)]">
      <div className="flex w-[262px] shrink-0 flex-col border-r border-[var(--win-border)] max-sm:w-[46%]">
        <div className="mac-toolbar flex items-center gap-1 px-2 py-[5px]">
          <span className="flex-1 px-1 font-semibold">All Contacts</span>
          <ToolbarBtn
            label="Add contact"
            onClick={() =>
              setEditing({
                id: uid(), first: "", last: "", phone: "", email: "",
                address: "", company: "", notes: "",
              })
            }
          >
            <UserPlus size={16} strokeWidth={1.9} />
          </ToolbarBtn>
        </div>
        <div className="px-2.5 py-2">
          <SearchBox label="Search contacts" value={query} onChange={setQuery} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {contacts.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setSelectedId(c.id);
                setEditing(null);
              }}
              className={`flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left ${
                selected?.id === c.id && !editing
                  ? "bg-[var(--accent)] text-white"
                  : "hover:bg-black/5 dark:hover:bg-white/5"
              }`}
            >
              <Avatar name={contactName(c)} size={34} />
              <span className="min-w-0">
                <span className="block truncate font-medium">{contactName(c)}</span>
                {(c.phone || c.email) && (
                  <span className="block truncate text-[11.5px] opacity-65">
                    {c.phone || c.email}
                  </span>
                )}
              </span>
            </button>
          ))}
          {contacts.length === 0 && (
            <p className="px-2 py-6 text-center text-[var(--win-dim)]">No contacts</p>
          )}
        </div>
        <p className="border-t border-[var(--win-border)] px-3 py-1.5 text-[11px] text-[var(--win-dim)]">
          {store.contacts.length} card{store.contacts.length === 1 ? "" : "s"}
        </p>
      </div>

      <div className="min-w-0 flex-1 overflow-y-auto">
        {editing ? (
          <div className="mx-auto max-w-md px-6 py-6">
            <div className="mb-4 flex flex-col items-center gap-2">
              <Avatar name={contactName(editing)} size={84} />
              <p className="text-[17px] font-bold">{contactName(editing)}</p>
            </div>
            {field("first name", "first")}
            {field("last name", "last")}
            {field("company", "company")}
            {field("phone", "phone", "tel")}
            {field("email", "email", "email")}
            {field("address", "address")}
            {field("notes", "notes")}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="mac-btn px-4 py-[5px] font-medium" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="mac-btn mac-btn-primary px-4 py-[5px] font-semibold"
                onClick={() => save(editing)}
              >
                Done
              </button>
            </div>
          </div>
        ) : selected ? (
          <div className="mx-auto max-w-md px-6 py-6">
            <div className="mb-5 flex flex-col items-center gap-2 text-center">
              <Avatar name={contactName(selected)} size={92} />
              <p className="text-[21px] font-bold leading-tight">
                {contactName(selected)}
              </p>
              {selected.company && (
                <p className="text-[var(--win-dim)]">{selected.company}</p>
              )}
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  className="mac-btn flex items-center gap-1.5 px-3.5 py-[5px] font-medium"
                  onClick={() => os.openApp("messages")}
                >
                  <MessageCircle size={14} /> Message
                </button>
                <button
                  type="button"
                  className="mac-btn flex items-center gap-1.5 px-3.5 py-[5px] font-medium"
                  onClick={() => os.openApp("mail")}
                >
                  <MailIcon size={14} /> Mail
                </button>
              </div>
            </div>
            {(
              [
                ["phone", selected.phone],
                ["email", selected.email],
                ["address", selected.address],
                ["notes", selected.notes],
              ] as const
            )
              .filter(([, v]) => v)
              .map(([label, v]) => (
                <div key={label} className="flex gap-3 border-b border-[var(--win-border)] py-2.5">
                  <span className="w-20 shrink-0 text-right text-[var(--win-dim)]">{label}</span>
                  <span className="min-w-0 flex-1 break-words">{v}</span>
                </div>
              ))}
            <div className="mt-6 flex flex-wrap gap-2">
              <button type="button" className="mac-btn px-4 py-[5px] font-medium" onClick={() => setEditing(selected)}>
                Edit
              </button>
              <button type="button" className="mac-btn px-4 py-[5px] font-medium" onClick={() => exportVCard(selected)}>
                Export vCard
              </button>
              <button
                type="button"
                className="mac-btn px-4 py-[5px] font-medium text-[#ff453a]"
                onClick={() => {
                  setStore((s) => ({
                    contacts: s.contacts.filter((c) => c.id !== selected.id),
                  }));
                  setSelectedId(null);
                }}
              >
                Delete Card
              </button>
            </div>
          </div>
        ) : (
          <EmptyState
            icon={<UserPlus size={52} strokeWidth={1.2} />}
            title="No contact selected"
            body="Add a contact with the + button."
          />
        )}
      </div>
    </div>
  );
}

// ---------- Reminders ----------

export interface ReminderItem {
  id: string;
  listId: string;
  title: string;
  notes: string;
  due: string;
  flagged: boolean;
  done: boolean;
  created: string;
}
interface ReminderList {
  id: string;
  name: string;
  color: string;
}

export function RemindersApp({ os }: AppProps) {
  const [store, setStore] = useStored<{
    lists: ReminderList[];
    items: ReminderItem[];
  }>(os, "app.reminders.v1", {
    lists: [
      { id: "reminders", name: "Reminders", color: "#ff9f0a" },
      { id: "personal", name: "Personal", color: "#0a84ff" },
      { id: "work", name: "Work", color: "#34c759" },
    ],
    items: [],
  });
  const [view, setView] = useState<string>("today");
  const [newTitle, setNewTitle] = useState("");
  const [newList, setNewList] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  const todayStr = new Date().toISOString().slice(0, 10);
  const open = store.items.filter((i) => !i.done);
  const counts = {
    today: open.filter((i) => i.due && i.due <= todayStr).length,
    scheduled: open.filter((i) => i.due).length,
    flagged: open.filter((i) => i.flagged).length,
    all: open.length,
  };

  const visible = store.items
    .filter((i) => {
      if (query) return i.title.toLowerCase().includes(query.toLowerCase());
      if (view === "today") return i.due && i.due <= todayStr;
      if (view === "scheduled") return Boolean(i.due);
      if (view === "flagged") return i.flagged;
      if (view === "all") return true;
      if (view === "completed") return i.done;
      return i.listId === view;
    })
    .sort((a, b) =>
      a.done === b.done
        ? (a.due || "9999").localeCompare(b.due || "9999") ||
          a.created.localeCompare(b.created)
        : a.done
          ? 1
          : -1,
    );

  const viewTitle =
    view === "today" ? "Today"
    : view === "scheduled" ? "Scheduled"
    : view === "flagged" ? "Flagged"
    : view === "all" ? "All"
    : view === "completed" ? "Completed"
    : store.lists.find((l) => l.id === view)?.name ?? "Reminders";

  const addItem = () => {
    const title = newTitle.trim();
    if (!title) return;
    const listId = store.lists.some((l) => l.id === view)
      ? view
      : (store.lists[0]?.id ?? "reminders");
    setStore((s) => ({
      ...s,
      items: [
        ...s.items,
        {
          id: uid(),
          listId,
          title,
          notes: "",
          due: view === "today" ? todayStr : "",
          flagged: view === "flagged",
          done: false,
          created: new Date().toISOString(),
        },
      ],
    }));
    setNewTitle("");
  };

  const update = (id: string, patch: Partial<ReminderItem>) =>
    setStore((s) => ({
      ...s,
      items: s.items.map((i) => (i.id === id ? { ...i, ...patch } : i)),
    }));

  const smart: Array<{ id: string; label: string; icon: ReactNode; color: string; count: number }> = [
    { id: "today", label: "Today", icon: <CalendarDays size={15} />, color: "#0a84ff", count: counts.today },
    { id: "scheduled", label: "Scheduled", icon: <CalendarDays size={15} />, color: "#ff453a", count: counts.scheduled },
    { id: "flagged", label: "Flagged", icon: <Flag size={15} />, color: "#ff9f0a", count: counts.flagged },
    { id: "all", label: "All", icon: <Archive size={15} />, color: "#636366", count: counts.all },
  ];

  return (
    <div className="flex h-full text-[13px] text-[var(--win-text)]">
      <aside className="mac-sidebar flex w-[220px] shrink-0 flex-col border-r border-[var(--win-border)] px-2.5 py-3 max-sm:w-32 max-sm:px-1.5">
        <div className="grid grid-cols-2 gap-2">
          {smart.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setView(s.id)}
              aria-pressed={view === s.id}
              className={`rounded-[11px] p-2.5 text-left ${
                view === s.id
                  ? "bg-[var(--accent)] text-white"
                  : "bg-black/6 hover:bg-black/9 dark:bg-white/8 dark:hover:bg-white/12"
              }`}
            >
              <span
                className="mb-1.5 flex h-7 w-7 items-center justify-center rounded-full text-white"
                style={{ background: s.color }}
              >
                {s.icon}
              </span>
              <span className="block text-[19px] font-bold leading-none">{s.count}</span>
              <span className="mt-0.5 block text-[12px] font-medium opacity-80">{s.label}</span>
            </button>
          ))}
        </div>
        <SidebarLabel>My Lists</SidebarLabel>
        {store.lists.map((l) => (
          <SidebarRow
            key={l.id}
            active={view === l.id}
            onClick={() => setView(l.id)}
            icon={
              <span
                className="flex h-[22px] w-[22px] items-center justify-center rounded-full text-white"
                style={{ background: l.color }}
              >
                <span className="block h-2 w-2 rounded-full border-2 border-white" />
              </span>
            }
            label={l.name}
            badge={open.filter((i) => i.listId === l.id).length}
          />
        ))}
        <SidebarRow
          active={view === "completed"}
          onClick={() => setView("completed")}
          icon={<CircleAlert size={16} strokeWidth={1.9} />}
          label="Completed"
          badge={store.items.filter((i) => i.done).length}
        />
        <div className="mt-auto flex gap-1.5 pt-3">
          <input
            aria-label="New list name"
            value={newList}
            onChange={(e) => setNewList(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || !newList.trim()) return;
              const colors = ["#ff9f0a", "#0a84ff", "#34c759", "#bf5af2", "#ff6482", "#64d2ff"];
              const list: ReminderList = {
                id: uid(),
                name: newList.trim(),
                color: colors[store.lists.length % colors.length] ?? "#ff9f0a",
              };
              setStore((s) => ({ ...s, lists: [...s.lists, list] }));
              setNewList("");
              setView(list.id);
            }}
            placeholder="Add List…"
            className="mac-searchfield h-[28px] min-w-0 flex-1 px-2.5 placeholder:text-[var(--win-dim)]"
          />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="mac-toolbar flex items-center gap-2 px-4 py-2">
          <h2 className="flex-1 text-[19px] font-bold" style={{ color: "var(--accent)" }}>
            {viewTitle}
          </h2>
          <div className="w-44 max-sm:hidden">
            <SearchBox label="Search reminders" value={query} onChange={setQuery} />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
          {visible.length === 0 && (
            <p className="py-10 text-center text-[var(--win-dim)]">
              {view === "today"
                ? "Nothing due today. Enjoy the quiet."
                : "No reminders here."}
            </p>
          )}
          {visible.map((item) => (
            <div key={item.id} className="border-b border-[var(--win-border)] py-2">
              <div className="flex items-start gap-2.5">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={item.done}
                  aria-label={`Complete ${item.title}`}
                  onClick={() => update(item.id, { done: !item.done })}
                  className={`mt-px flex h-[21px] w-[21px] shrink-0 items-center justify-center rounded-full border-2 transition ${
                    item.done
                      ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                      : "border-[#c7c7cc] hover:border-[var(--accent)] dark:border-[#48484a]"
                  }`}
                >
                  {item.done && <span className="text-[11px] font-bold">✓</span>}
                </button>
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left"
                  onClick={() => setEditingId(editingId === item.id ? null : item.id)}
                >
                  <span className={`block text-[14px] ${item.done ? "text-[var(--win-dim)] line-through" : ""}`}>
                    {item.title}
                    {item.flagged && (
                      <Flag size={12} className="mb-0.5 ml-1.5 inline text-[#ff9f0a]" fill="#ff9f0a" />
                    )}
                  </span>
                  {(item.notes || item.due) && (
                    <span className="block text-[12px] text-[var(--win-dim)]">
                      {item.due &&
                        new Date(`${item.due}T00:00:00`).toLocaleDateString("en-US", {
                          weekday: "short", month: "short", day: "numeric",
                        })}
                      {item.due && item.notes ? " · " : ""}
                      {item.notes}
                    </span>
                  )}
                </button>
                <ToolbarBtn
                  label={`Delete ${item.title}`}
                  onClick={() =>
                    setStore((s) => ({ ...s, items: s.items.filter((i) => i.id !== item.id) }))
                  }
                >
                  <Trash2 size={15} strokeWidth={1.9} />
                </ToolbarBtn>
              </div>
              {editingId === item.id && (
                <div className="ml-8 mt-2 flex flex-wrap items-center gap-2 pb-1">
                  <input
                    aria-label="Reminder notes"
                    value={item.notes}
                    placeholder="Notes"
                    onChange={(e) => update(item.id, { notes: e.target.value })}
                    className="mac-searchfield h-[28px] w-52 px-2.5 placeholder:text-[var(--win-dim)]"
                  />
                  <input
                    aria-label="Due date"
                    type="date"
                    value={item.due}
                    onChange={(e) => update(item.id, { due: e.target.value })}
                    className="mac-searchfield h-[28px] px-2"
                  />
                  <button
                    type="button"
                    aria-pressed={item.flagged}
                    className="mac-btn flex items-center gap-1 px-2.5 py-[4px] font-medium"
                    onClick={() => update(item.id, { flagged: !item.flagged })}
                  >
                    <Flag size={13} fill={item.flagged ? "#ff9f0a" : "none"} className="text-[#ff9f0a]" />
                    Flag
                  </button>
                  <select
                    aria-label="List"
                    value={item.listId}
                    onChange={(e) => update(item.id, { listId: e.target.value })}
                    className="mac-searchfield h-[28px] px-2"
                  >
                    {store.lists.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="flex items-center gap-2 border-t border-[var(--win-border)] px-4 py-2.5">
          <Plus size={16} className="shrink-0 text-[var(--win-dim)]" />
          <input
            aria-label="New reminder"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addItem()}
            placeholder="New Reminder"
            className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-[var(--win-dim)]"
          />
          <button
            type="button"
            onClick={addItem}
            disabled={!newTitle.trim()}
            className="mac-btn mac-btn-primary px-3.5 py-[4px] font-semibold disabled:opacity-40"
          >
            Add
          </button>
        </div>
      </div>
    </div>
  );
}

