import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Game, type Difficulty, type HudState } from "./game";
import { api } from "./api";

const INITIAL_HUD: HudState = {
  phase: "title", runId: 0, shield: 100, health: 100, ammo: 32, reserve: 192,
  weapon: "rifle", grenades: 4, wave: 1, enemiesLeft: 0, kills: 0, score: 0,
  objective: "Clear the valley", message: "", reloading: false, scoped: false, crouching: false,
  hitmarkSeq: 0, hitmarkKill: false, damage: 0, lowShield: false, radar: [], timeSec: 0,
};

const DIFFICULTIES: { id: Difficulty; label: string; blurb: string }[] = [
  { id: "easy", label: "Easy", blurb: "A stroll on the ring" },
  { id: "normal", label: "Normal", blurb: "The intended fight" },
  { id: "heroic", label: "Heroic", blurb: "They shoot straighter" },
  { id: "legendary", label: "Legendary", blurb: "Good luck, Spartan" },
];

function fmtTime(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [hud, setHud] = useState<HudState>(INITIAL_HUD);
  const [difficulty, setDifficulty] = useState<Difficulty>("normal");
  const [muted, setMuted] = useState(false);
  const [hitmark, setHitmark] = useState(false);
  const [joy, setJoy] = useState({ x: 0, y: 0 });
  const joyPointer = useRef<number | null>(null);
  const submittedRun = useRef(0);
  const queryClient = useQueryClient();

  const stats = useQuery({ queryKey: ["stats"], queryFn: () => api.getStats({}) });
  const submit = useMutation({
    mutationFn: (args: { score: number; kills: number; wave: number; victory: boolean }) => api.submitRun(args),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["stats"] }),
    onError: () => {},
  });

  useEffect(() => {
    if (!containerRef.current) return;
    const game = new Game(containerRef.current, setHud);
    gameRef.current = game;
    return () => {
      game.dispose();
      gameRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (hud.hitmarkSeq === 0) return;
    setHitmark(true);
    const t = window.setTimeout(() => setHitmark(false), 150);
    return () => window.clearTimeout(t);
  }, [hud.hitmarkSeq]);

  useEffect(() => {
    if ((hud.phase === "dead" || hud.phase === "victory") && hud.runId > 0 && submittedRun.current !== hud.runId) {
      submittedRun.current = hud.runId;
      submit.mutate({ score: hud.score, kills: hud.kills, wave: hud.wave, victory: hud.phase === "victory" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hud.phase, hud.runId]);

  const start = useCallback(() => {
    const g = gameRef.current;
    if (!g) return;
    g.setDifficulty(difficulty);
    g.start();
  }, [difficulty]);
  const startRef = useRef(start);
  startRef.current = start;
  useEffect(() => {
    // controller A / Start (and Enter) deploy from title / restart after a run
    if (gameRef.current) gameRef.current.onRequestStart = () => startRef.current();
  }, []);

  const playing = hud.phase === "playing";
  const inGame = playing || hud.phase === "paused" || hud.phase === "dead" || hud.phase === "victory";

  const joyHandlers = {
    onPointerDown: (ev: React.PointerEvent<HTMLDivElement>) => {
      joyPointer.current = ev.pointerId;
      ev.currentTarget.setPointerCapture(ev.pointerId);
      moveJoy(ev);
    },
    onPointerMove: (ev: React.PointerEvent<HTMLDivElement>) => {
      if (joyPointer.current === ev.pointerId) moveJoy(ev);
    },
    onPointerUp: (ev: React.PointerEvent<HTMLDivElement>) => endJoy(ev),
    onPointerCancel: (ev: React.PointerEvent<HTMLDivElement>) => endJoy(ev),
  };
  function moveJoy(ev: React.PointerEvent<HTMLDivElement>) {
    const rect = ev.currentTarget.getBoundingClientRect();
    let dx = ev.clientX - (rect.left + rect.width / 2);
    let dy = ev.clientY - (rect.top + rect.height / 2);
    const max = rect.width / 2 - 14;
    const len = Math.hypot(dx, dy);
    if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
    setJoy({ x: dx, y: dy });
    gameRef.current?.setJoystick(dx / max, dy / max);
  }
  function endJoy(ev: React.PointerEvent<HTMLDivElement>) {
    if (joyPointer.current !== ev.pointerId) return;
    joyPointer.current = null;
    setJoy({ x: 0, y: 0 });
    gameRef.current?.setJoystick(0, 0);
  }

  const holdFire = {
    onPointerDown: (ev: React.PointerEvent) => { ev.preventDefault(); gameRef.current?.setFiring(true); },
    onPointerUp: () => gameRef.current?.setFiring(false),
    onPointerLeave: () => gameRef.current?.setFiring(false),
    onPointerCancel: () => gameRef.current?.setFiring(false),
    onContextMenu: (ev: React.MouseEvent) => ev.preventDefault(),
  };

  return (
    <div className="relative h-[100dvh] w-full select-none overflow-hidden bg-black text-white" onContextMenu={(e) => e.preventDefault()}>
      <div ref={containerRef} className="absolute inset-0" aria-label="Halo CE-style game view" role="img" />

      {/* damage vignette */}
      <div
        className="pointer-events-none absolute inset-0 transition-opacity duration-150"
        style={{ opacity: hud.damage, boxShadow: "inset 0 0 120px 40px rgba(200,30,20,0.55)" }}
      />
      {hud.lowShield && (
        <div className="pointer-events-none absolute inset-0 animate-pulse" style={{ boxShadow: "inset 0 0 90px 24px rgba(232,163,61,0.4)" }} />
      )}

      {/* scope overlay */}
      {hud.scoped && playing && (
        <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(circle at center, transparent 31vmin, rgba(0,0,0,0.94) 33vmin)" }}>
          <div className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-cyan-200/50" />
          <div className="absolute left-0 top-1/2 h-px w-full -translate-y-1/2 bg-cyan-200/50" />
        </div>
      )}

      {inGame && (
        <div className="pointer-events-none absolute inset-0">
          {/* shield + health, top center */}
          <div className="absolute left-1/2 top-[max(0.75rem,env(safe-area-inset-top))] w-[min(430px,52vw)] -translate-x-1/2">
            <div className="shield-bar h-[18px] border border-cyan-200/70 bg-black/35 p-[2px]">
              <div
                className={`h-full transition-[width] duration-150 ${hud.shield <= 0 ? "bg-red-500" : "bg-cyan-300"}`}
                style={{ width: `${hud.shield}%`, opacity: 0.92 }}
              />
            </div>
            <div className="mx-auto mt-1 flex w-[72%] gap-[3px]">
              {Array.from({ length: 10 }).map((_, i) => (
                <div key={i} className={`h-[7px] flex-1 -skew-x-[24deg] border border-white/40 ${hud.health > i * 10 ? (hud.health <= 30 ? "bg-red-400" : "bg-emerald-300/90") : "bg-black/40"}`} />
              ))}
            </div>
          </div>

          {/* objective */}
          <div className="hud-shadow absolute left-3 top-[4.4rem] max-w-[42vw] sm:top-[max(0.75rem,env(safe-area-inset-top))]">
            <div className="font-display text-[11px] tracking-[0.18em] text-cyan-200">OBJECTIVE</div>
            <div className="font-display text-sm leading-tight sm:text-base">{hud.objective}</div>
            <div className="mt-1 font-mono text-xs text-white/85">
              Wave {hud.wave}/4 · {hud.enemiesLeft} hostile{hud.enemiesLeft === 1 ? "" : "s"} left
            </div>
          </div>

          {/* score + pause/mute */}
          <div className="absolute right-3 top-[4.4rem] text-right sm:top-[max(0.75rem,env(safe-area-inset-top))]">
            <div className="hud-shadow font-mono text-lg leading-none">{hud.score.toLocaleString()}</div>
            <div className="hud-shadow font-mono text-[11px] text-white/85">{hud.kills} kills · {fmtTime(hud.timeSec)}</div>
            <div className="pointer-events-auto mt-2 flex justify-end gap-2">
              <button
                type="button"
                aria-label={muted ? "Unmute sound" : "Mute sound"}
                className="flex h-10 w-10 items-center justify-center border border-cyan-200/50 bg-black/45 text-base text-cyan-100 backdrop-blur-sm"
                onClick={() => { const m = !muted; setMuted(m); gameRef.current?.setMuted(m); }}
              >
                {muted ? "✕" : "♪"}
              </button>
              <button
                type="button"
                aria-label="Pause game"
                className="flex h-10 w-10 items-center justify-center border border-cyan-200/50 bg-black/45 text-sm font-bold text-cyan-100 backdrop-blur-sm"
                onClick={() => gameRef.current?.togglePause()}
              >
                ❚❚
              </button>
            </div>
          </div>

          {/* center message */}
          {hud.message && (
            <div className="hud-shadow absolute left-1/2 top-[24%] w-full -translate-x-1/2 text-center">
              <span className="font-display text-2xl tracking-[0.22em] text-cyan-100 sm:text-4xl">{hud.message}</span>
            </div>
          )}

          {/* crosshair */}
          {playing && (
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
              <div className="relative h-10 w-10">
                <span className="absolute left-1/2 top-0 h-[11px] w-[2px] -translate-x-1/2 bg-cyan-200 shadow-[0_0_4px_rgba(0,0,0,0.9)]" />
                <span className="absolute bottom-0 left-1/2 h-[11px] w-[2px] -translate-x-1/2 bg-cyan-200 shadow-[0_0_4px_rgba(0,0,0,0.9)]" />
                <span className="absolute left-0 top-1/2 h-[2px] w-[11px] -translate-y-1/2 bg-cyan-200 shadow-[0_0_4px_rgba(0,0,0,0.9)]" />
                <span className="absolute right-0 top-1/2 h-[2px] w-[11px] -translate-y-1/2 bg-cyan-200 shadow-[0_0_4px_rgba(0,0,0,0.9)]" />
                <span className="absolute left-1/2 top-1/2 h-[3px] w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-cyan-100" />
                {hitmark && (
                  <span className={`absolute inset-0 flex items-center justify-center text-2xl font-bold ${hud.hitmarkKill ? "text-red-400" : "text-white"}`}>×</span>
                )}
              </div>
            </div>
          )}

          {/* motion tracker */}
          <div className="absolute bottom-[214px] left-3 h-[104px] w-[104px] overflow-hidden rounded-full border border-cyan-200/60 bg-[#0a1c22]/55 backdrop-blur-[2px]">
            <div className="radar-sweep absolute inset-0 rounded-full" />
            <div className="absolute left-1/2 top-0 h-full w-px bg-cyan-200/25" />
            <div className="absolute left-0 top-1/2 h-px w-full bg-cyan-200/25" />
            <div className="absolute left-1/2 top-1/2 h-[26px] w-[26px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-cyan-200/25" />
            <div className="absolute left-1/2 top-1/2 h-0 w-0 -translate-x-1/2 -translate-y-[70%] border-x-[5px] border-b-[9px] border-x-transparent border-b-cyan-100" />
            {hud.radar.map((d, i) => (
              <span
                key={i}
                className={`absolute h-[7px] w-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full ${d.kind === "elite" || d.kind === "gold" ? "bg-amber-400" : "bg-red-500"}`}
                style={{ left: `${50 + d.x * 46}%`, top: `${50 + d.y * 46}%` }}
              />
            ))}
          </div>

          {/* ammo */}
          <div className="hud-shadow absolute bottom-[246px] right-4 text-right">
            <div className="font-display text-[11px] tracking-[0.2em] text-cyan-200">
              {hud.weapon === "rifle" ? "MA5 ASSAULT RIFLE" : "M6 PISTOL"}
            </div>
            <div className="font-mono leading-none">
              <span className={`text-5xl font-bold ${hud.ammo === 0 ? "text-red-400" : ""}`}>{hud.ammo}</span>
              <span className="text-xl text-white/75"> / {hud.reserve}</span>
            </div>
            <div className="mt-1 flex items-center justify-end gap-1" aria-label={`${hud.grenades} frag grenades`}>
              {Array.from({ length: Math.max(hud.grenades, 0) }).map((_, i) => (
                <span key={i} className="inline-block h-[13px] w-[10px] rounded-[45%] border border-lime-200/70 bg-[#3f4a35]" />
              ))}
              <span className="ml-1 font-mono text-xs text-white/85">FRAG ×{hud.grenades}</span>
            </div>
            {hud.reloading && <div className="font-display mt-1 text-xs tracking-[0.2em] text-amber-300">RELOADING</div>}
            {!hud.reloading && hud.ammo === 0 && hud.reserve > 0 && (
              <div className="font-display mt-1 animate-pulse text-xs tracking-[0.2em] text-amber-300">PRESS R / TAP X</div>
            )}
          </div>
        </div>
      )}

      {/* touch controls — classic Halo layout: LT grenade / RT fire,
          ABXY diamond (A jump, B melee, X reload, Y swap), LS crouch, RS zoom */}
      {playing && (
        <>
          <div className="absolute bottom-[max(1.1rem,env(safe-area-inset-bottom))] left-4 flex flex-col items-start gap-2">
            <div className="flex gap-2">
              <button
                type="button"
                aria-label="Throw grenade (LT)"
                className="font-display flex h-11 touch-none items-center gap-1.5 rounded-full border border-lime-200/60 bg-black/35 px-3.5 text-xs tracking-[0.14em] text-lime-100 backdrop-blur-[2px] active:bg-lime-400/35"
                onPointerDown={(ev) => { ev.preventDefault(); gameRef.current?.throwGrenade(); }}
              >
                LT <span aria-hidden="true">◉</span>
              </button>
              <button
                type="button"
                aria-label="Crouch (LS)"
                aria-pressed={hud.crouching}
                className={`font-display flex h-11 touch-none items-center gap-1.5 rounded-full border px-3.5 text-xs tracking-[0.14em] backdrop-blur-[2px] ${
                  hud.crouching
                    ? "border-cyan-200 bg-cyan-400/40 text-white"
                    : "border-cyan-200/55 bg-black/35 text-cyan-100 active:bg-cyan-400/35"
                }`}
                onPointerDown={(ev) => { ev.preventDefault(); gameRef.current?.setCrouch(!hud.crouching); }}
              >
                LS <span aria-hidden="true">↓</span>
              </button>
            </div>
            <div
              aria-label="Move joystick"
              role="button"
              className="relative h-[132px] w-[132px] touch-none rounded-full border border-cyan-200/45 bg-black/25 backdrop-blur-[2px]"
              {...joyHandlers}
            >
              <div
                className="absolute left-1/2 top-1/2 h-[56px] w-[56px] rounded-full border border-cyan-100/70 bg-cyan-100/20"
                style={{ transform: `translate(calc(-50% + ${joy.x}px), calc(-50% + ${joy.y}px))` }}
              />
            </div>
          </div>

          <div className="absolute bottom-[max(1.1rem,env(safe-area-inset-bottom))] right-4 flex flex-col items-end gap-2">
            <button
              type="button"
              aria-label="Fire (RT)"
              className="font-display flex h-14 w-[150px] touch-none items-center justify-center gap-2 rounded-full border-2 border-red-300/70 bg-red-500/25 text-sm tracking-[0.2em] text-red-100 backdrop-blur-[2px] active:bg-red-500/45"
              {...holdFire}
            >
              RT · FIRE
            </button>
            <div className="relative h-[150px] w-[150px]">
              <DiamondButton label="Swap weapon (Y)" letter="Y" action="SWAP" className="left-1/2 top-0 -translate-x-1/2" onPress={() => gameRef.current?.swapWeapon()} />
              <DiamondButton label="Reload (X)" letter="X" action="RELOAD" className="left-0 top-1/2 -translate-y-1/2" onPress={() => gameRef.current?.reload()} />
              <DiamondButton label="Melee (B)" letter="B" action="MELEE" className="right-0 top-1/2 -translate-y-1/2" onPress={() => gameRef.current?.melee()} />
              <DiamondButton label="Jump (A)" letter="A" action="JUMP" className="bottom-0 left-1/2 -translate-x-1/2" onPress={() => gameRef.current?.jump()} />
              {hud.weapon === "pistol" && (
                <button
                  type="button"
                  aria-label="Zoom (RS)"
                  aria-pressed={hud.scoped}
                  className={`font-display absolute left-1/2 top-1/2 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 touch-none items-center justify-center rounded-full border text-[10px] tracking-wider backdrop-blur-[2px] ${
                    hud.scoped
                      ? "border-cyan-200 bg-cyan-400/40 text-white"
                      : "border-cyan-200/55 bg-black/35 text-cyan-100 active:bg-cyan-400/35"
                  }`}
                  onPointerDown={(ev) => { ev.preventDefault(); gameRef.current?.toggleScope(); }}
                >
                  RS ◎
                </button>
              )}
            </div>
          </div>
        </>
      )}

      {/* title */}
      {hud.phase === "title" && (
        <div className="absolute inset-0 flex items-end bg-gradient-to-t from-black/75 via-black/15 to-transparent sm:items-center">
          <div className="w-full max-w-xl px-5 pb-[max(1.4rem,env(safe-area-inset-bottom))] pt-10 sm:pl-10">
            <div className="font-display text-xs tracking-[0.34em] text-cyan-200">RINGWORLD VALLEY · FAN TRIBUTE</div>
            <h1 className="font-display mt-1 text-6xl leading-none tracking-wide drop-shadow-[0_3px_10px_rgba(0,0,0,0.8)] sm:text-7xl">
              HALO <span className="text-cyan-300">CE</span>
            </h1>
            <p className="hud-shadow mt-3 max-w-md text-[15px] leading-snug text-white/92">
              You crashed in a valley on the ring. Four waves of Covenant are coming over the ridge.
              Your shield recharges — your health doesn't. Hold the valley, Spartan.
            </p>
            <div className="mt-4 grid max-w-md grid-cols-4 gap-1.5" role="group" aria-label="Difficulty">
              {DIFFICULTIES.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  aria-pressed={difficulty === d.id}
                  onClick={() => setDifficulty(d.id)}
                  className={`border px-1 py-2 text-center backdrop-blur-sm transition-colors ${
                    difficulty === d.id
                      ? "border-cyan-300 bg-cyan-400/25 text-white"
                      : "border-white/35 bg-black/40 text-white/80"
                  }`}
                >
                  <span className="font-display block text-[13px] tracking-wider">{d.label}</span>
                </button>
              ))}
            </div>
            <div className="hud-shadow mt-1.5 text-xs text-cyan-100/90">
              {DIFFICULTIES.find((d) => d.id === difficulty)?.blurb}
            </div>
            <button
              type="button"
              onClick={start}
              className="font-display mt-4 w-full max-w-md border border-cyan-200 bg-cyan-500/30 px-6 py-4 text-xl tracking-[0.3em] text-white backdrop-blur-sm transition-colors hover:bg-cyan-400/40 active:bg-cyan-400/50"
            >
              ▶ DEPLOY
            </button>
            <div className="hud-shadow mt-3 max-w-md text-xs leading-relaxed text-white/85">
              <span className="font-display tracking-[0.18em] text-cyan-200">CLASSIC HALO CONTROLS</span>
              <br />
              Controller: LT grenade · RT fire · A jump · B melee · X reload · Y swap weapon · LS-click crouch · RS-click zoom.
              <br />
              Keys/mouse: WASD + mouse, left-click fire, middle-click/G grenade, Space jump, F melee, R reload, Q/wheel swap, Ctrl crouch, right-click zoom.
              <br />
              Touch: left stick move, drag to look, LT/RT triggers and the ABXY diamond.
            </div>
            {stats.data && stats.data.runs > 0 && (
              <div className="hud-shadow mt-2 font-mono text-xs text-cyan-100/90">
                Best score {stats.data.bestScore.toLocaleString()} · best {stats.data.bestKills} kills · {stats.data.victories} victor{stats.data.victories === 1 ? "y" : "ies"} in {stats.data.runs} run{stats.data.runs === 1 ? "" : "s"}
              </div>
            )}
          </div>
        </div>
      )}

      {/* pause */}
      {hud.phase === "paused" && (
        <OverlayPanel title="PAUSED">
          <MenuButton label="Resume" onClick={() => gameRef.current?.togglePause()} primary />
          <MenuButton label="Restart mission" onClick={start} />
          <MenuButton label="Quit to title" onClick={() => gameRef.current?.quitToTitle()} />
        </OverlayPanel>
      )}

      {/* death / victory */}
      {(hud.phase === "dead" || hud.phase === "victory") && (
        <OverlayPanel title={hud.phase === "victory" ? "VALLEY SECURED" : "YOU DIED"}>
          <p className="text-center text-sm text-white/85">
            {hud.phase === "victory"
              ? "The ring is quiet again. For now."
              : `The Covenant overran the valley on wave ${hud.wave}.`}
          </p>
          <div className="grid grid-cols-3 gap-3 text-center">
            <Stat label="Score" value={hud.score.toLocaleString()} />
            <Stat label="Kills" value={String(hud.kills)} />
            <Stat label="Time" value={fmtTime(hud.timeSec)} />
          </div>
          {stats.data && stats.data.runs > 0 && (
            <p className="text-center font-mono text-xs text-cyan-100/90">
              Best score {Math.max(stats.data.bestScore, hud.score).toLocaleString()}
            </p>
          )}
          <MenuButton label="Play again" onClick={start} primary />
          <MenuButton label="Back to title" onClick={() => gameRef.current?.quitToTitle()} />
        </OverlayPanel>
      )}
    </div>
  );
}

function DiamondButton({ label, letter, action, className, onPress }: {
  label: string; letter: string; action: string; className: string; onPress: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      className={`absolute flex h-[52px] w-[52px] touch-none flex-col items-center justify-center rounded-full border border-cyan-200/55 bg-black/35 text-cyan-100 backdrop-blur-[2px] active:bg-cyan-400/35 ${className}`}
      onPointerDown={(ev) => { ev.preventDefault(); onPress(); }}
    >
      <span className="font-display text-lg leading-none">{letter}</span>
      <span className="font-display mt-0.5 text-[7px] tracking-[0.14em] text-cyan-200/85">{action}</span>
    </button>
  );
}

function OverlayPanel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-black/55 px-4 backdrop-blur-[2px]">
      <div className="w-full max-w-sm border border-cyan-200/40 bg-[#0d1a20]/90 p-6">
        <h2 className="font-display text-center text-3xl tracking-[0.24em] text-cyan-100">{title}</h2>
        <div className="mt-5 flex flex-col gap-2.5">{children}</div>
      </div>
    </div>
  );
}

function MenuButton({ label, onClick, primary = false }: { label: string; onClick: () => void; primary?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`font-display w-full border px-4 py-3 text-base tracking-[0.22em] transition-colors ${
        primary
          ? "border-cyan-200 bg-cyan-500/30 text-white hover:bg-cyan-400/40"
          : "border-white/35 bg-black/30 text-white/90 hover:bg-white/10"
      }`}
    >
      {label}
    </button>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="font-mono text-2xl">{value}</div>
      <div className="font-display text-[10px] tracking-[0.2em] text-cyan-200">{label}</div>
    </div>
  );
}
