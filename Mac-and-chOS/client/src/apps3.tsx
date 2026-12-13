// Mail, Messages, Contacts, and Reminders — plus shared helpers for the
// rest of the default-app set (apps4/apps5). App data persists as JSON in
// desktop settings, so it survives reloads like everything else here.

import { useMemo, useState, type ReactNode } from "react";
import {
Archive,
CalendarDays,
CircleAlert,
Flag,
Inbox,
Mail as MailIcon,
MessageCircle,
PenSquare,
Plus,
Reply,
Search,
Send,
Star,
Trash2,
UserPlus,
} from "lucide-react";
import { useAppCommand, type AppProps, type OS } from "./os";
import { ToolbarBtn } from "./apps1";
import { api } from "./api";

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
}

export function MailApp({ os }: AppProps) {
  const [store, setStore] = useStored<{ messages: MailMsg[] }>(os, "app.mail.v1", {
    messages: [],
  });
  const [box, setBox] = useState<MailMsg["box"]>("inbox");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [compose, setCompose] = useState<MailMsg | null>(null);
  const [sending, setSending] = useState(false);
  // True only in standalone mode on Brian's Mac, where the local server
  // can send through the real Mail app. In the Muse space Mail is
  // local-only and Send only saves to Sent here.
  const bridge = os.mailBridge;

  // Raven: "send an email to…" opens a filled compose here (bridge
  // mode, so the real send still needs the Send click), or lands in
  // Sent in local mode and shows it.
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

  const messages = store.messages;
  const inBox = messages
    .filter((m) => m.box === box)
    .filter(
      (m) =>
        !query ||
        `${m.to} ${m.subject} ${m.body}`.toLowerCase().includes(query.toLowerCase()),
    )
    .sort((a, b) => b.date.localeCompare(a.date));
  const selected = messages.find((m) => m.id === selectedId) ?? inBox[0] ?? null;
  const unread = messages.filter((m) => m.box === "inbox" && !m.read).length;

  const update = (id: string, patch: Partial<MailMsg>) =>
    setStore((s) => ({
      messages: s.messages.map((m) => (m.id === id ? { ...m, ...patch } : m)),
    }));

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

  const boxes: Array<{ id: MailMsg["box"]; label: string; icon: ReactNode }> = [
    { id: "inbox", label: "Inbox", icon: <Inbox size={16} strokeWidth={1.9} /> },
    { id: "drafts", label: "Drafts", icon: <PenSquare size={16} strokeWidth={1.9} /> },
    { id: "sent", label: "Sent", icon: <Send size={16} strokeWidth={1.9} /> },
    { id: "trash", label: "Trash", icon: <Trash2 size={16} strokeWidth={1.9} /> },
  ];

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
        <SidebarLabel>On My Mac</SidebarLabel>
        <p className="px-2 text-[11.5px] leading-relaxed text-[var(--win-dim)]">
          {os.userName}
          <br />
          {os.accountEmail}
        </p>
        <p className="px-2 pt-1 text-[11.5px] leading-relaxed text-[var(--win-dim)]">
          {bridge
            ? "Connected to Mail on this Mac — Send delivers through the real Mail app."
            : "Local only — this mailbox lives in Mac-and-chOS and Send only saves here. Use “Send with Mail app” in a message to send for real from your device."}
        </p>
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
              {box === "inbox"
                ? "No mail here yet. Compose a message to get started."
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
                if (!m.read) update(m.id, { read: true });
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
                  {m.to || "(No recipient)"}
                </span>
                <span className="shrink-0 text-[11px] opacity-65">{fmtWhen(m.date)}</span>
              </span>
              <span className="block truncate font-medium">
                {m.subject || "(No subject)"}
              </span>
              <span className="block truncate text-[12px] opacity-65">
                {m.body.split("\n")[0] || "No preview"}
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
              <a
                className="mac-btn px-3 py-[4px] font-medium"
                href={`mailto:${encodeURIComponent(compose.to)}?subject=${encodeURIComponent(compose.subject)}&body=${encodeURIComponent(compose.body)}`}
              >
                Send with Mail app
              </a>
              <button
                type="button"
                aria-label={bridge ? "Send email via Mail on this Mac" : "Save to Sent in Mac-and-chOS"}
                className="mac-btn mac-btn-primary px-3.5 py-[4px] font-semibold disabled:opacity-50"
                disabled={sending}
                onClick={() => (bridge ? void sendViaBridge() : saveCompose("sent"))}
              >
                {sending ? "Sending…" : "Send"}
              </button>
            </div>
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
                    aria-label={label}
                    value={compose[field]}
                    placeholder={ph}
                    onChange={(e) => setCompose({ ...compose, [field]: e.target.value })}
                    className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-[var(--win-dim)]"
                  />
                </label>
              ))}
            </div>
            <textarea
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
                onClick={() =>
                  setCompose({
                    id: uid(),
                    box: "drafts",
                    to: selected.to,
                    subject: selected.subject.startsWith("Re:")
                      ? selected.subject
                      : `Re: ${selected.subject}`,
                    body: `\n\n— On ${new Date(selected.date).toLocaleString()}, ${selected.to} wrote:\n${selected.body.split("\n").map((l) => `> ${l}`).join("\n")}`,
                    date: new Date().toISOString(),
                    read: true,
                    starred: false,
                  })
                }
              >
                <Reply size={16} strokeWidth={1.9} />
              </ToolbarBtn>
              <ToolbarBtn
                label={selected.starred ? "Unstar" : "Star"}
                onClick={() => update(selected.id, { starred: !selected.starred })}
              >
                <Star size={16} strokeWidth={1.9} fill={selected.starred ? "#ff9f0a" : "none"} className={selected.starred ? "text-[#ff9f0a]" : ""} />
              </ToolbarBtn>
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
              {selected.box === "drafts" && (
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
                <Avatar name={selected.to || "?"} size={38} />
                <div className="min-w-0">
                  <p className="truncate font-semibold">{selected.to || "(No recipient)"}</p>
                  <p className="text-[12px] text-[var(--win-dim)]">
                    {new Date(selected.date).toLocaleString("en-US", {
                      weekday: "short", month: "short", day: "numeric",
                      hour: "numeric", minute: "2-digit",
                    })}
                  </p>
                </div>
              </div>
              <p className="whitespace-pre-wrap text-[14px] leading-relaxed">
                {selected.body || "(No message body)"}
              </p>
            </div>
          </>
        ) : (
          <EmptyState
            icon={<MailIcon size={52} strokeWidth={1.2} />}
            title="No message selected"
            body="Pick a message on the left, or compose a new one."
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
  messages: Array<{
    id: string;
    text: string;
    date: string;
    // "local" = saved in Mac-and-chOS only, never sent to anyone.
    // "imessage" = handed to the real Messages app on Brian's Mac via
    // the standalone bridge. failed = the bridge reported an error.
    via?: "local" | "imessage";
    failed?: boolean;
  }>;
}

export function MessagesApp({ os }: AppProps) {
  const [store, setStore] = useStored<{ threads: Thread[] }>(os, "app.messages.v1", {
    threads: [],
  });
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

  const threads = [...store.threads].sort((a, b) => {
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
    const result = await os.sendIMessage(active.name, text);
    setSending(false);
    appendMessage(active.id, text, "imessage", !result.ok);
    if (result.ok) {
      setDraft("");
      os.notify("Messages", `Sent to ${active.name} via Messages on this Mac.`);
    } else {
      os.notify(
        "Messages",
        `Couldn't send to ${active.name}: ${result.error ?? "unknown error"}`,
      );
    }
  };

  return (
    <div className="flex h-full text-[13px] text-[var(--win-text)]">
      <div className="flex w-[272px] shrink-0 flex-col border-r border-[var(--win-border)] max-sm:w-[46%]">
        <p
          role="status"
          className="border-b border-[var(--win-border)] px-3 py-2 text-[11.5px] leading-snug text-[var(--win-dim)]"
        >
          {bridge
            ? `Connected to Messages on this Mac as ${os.userName} — sending only. Replies stay in the real Messages app.`
            : `Local only — messages stay in Mac-and-chOS and are not sent to anyone. Signed in to Mac-and-chOS as ${os.userName} (${os.accountEmail}). Real iMessage needs the standalone version on your Mac.`}
        </p>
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
              No conversations yet.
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
                    ? "iMessage via Messages on this Mac"
                    : "Local only · not sent to anyone"}
                </p>
              </div>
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
                <div key={m.id} className="flex flex-col items-end">
                  <span
                    className={`max-w-[72%] whitespace-pre-wrap rounded-[18px] rounded-br-[5px] px-3.5 py-2 text-[14px] leading-snug text-white shadow-sm ${
                      m.failed ? "bg-[#b03a2e]" : "bg-[#0b93f6]"
                    }`}
                  >
                    {m.text}
                  </span>
                  {i === active.messages.length - 1 && (
                    <span className="mt-1 pr-1 text-[11px] text-[var(--win-dim)]">
                      {m.failed
                        ? `Not sent · ${fmtWhen(m.date)}`
                        : m.via === "imessage"
                          ? `Sent via Messages on this Mac · ${fmtWhen(m.date)}`
                          : `Saved in Mac-and-chOS · not sent · ${fmtWhen(m.date)}`}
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
                ? "Connected to Messages on this Mac. Start a conversation with a phone number or email, then use the Send button — replies stay in the real Messages app."
                : "Conversations here are local to Mac-and-chOS — they are not sent to anyone. A browser space can't reach your Apple ID; real iMessage sending works in the standalone version on your Mac."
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

