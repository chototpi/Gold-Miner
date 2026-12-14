"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { LEVELS, type Level } from "@/lib/xiangqi/ai"
import type { Color } from "@/lib/xiangqi/engine"
import { HistoryPanel } from "@/components/xiangqi/history-panel"
import { ApiError, TIME_OPTIONS, api, errorText, type OpenRoom, type PlayerInfo } from "@/lib/xiangqi/api"
import { useOpenRooms } from "@/hooks/use-open-rooms"
import { cn } from "@/lib/utils"

interface LobbyProps {
  player: PlayerInfo
  onEnterGame: (id: string) => void
  onPlayComputer: (level: Level, color: Color) => void
}

export function Lobby({ player, onEnterGame, onPlayComputer }: LobbyProps) {
  const [tab, setTab] = useState<"play" | "history">("play")
  const [minutes, setMinutes] = useState(10)
  const [code, setCode] = useState("")
  const [mode, setMode] = useState<"pvp" | "computer" | null>(null)
  const [level, setLevel] = useState<Level>("medium")
  const [colorChoice, setColorChoice] = useState<Color | "random">("random")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function start(body: Record<string, unknown>, path = "/api/games") {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const { gameId } = await api<{ gameId: string }>(path, body)
      onEnterGame(gameId)
    } catch (e) {
      if (e instanceof ApiError && e.code === "ALREADY_IN_GAME" && typeof e.data.gameId === "string") {
        onEnterGame(e.data.gameId)
        return
      }
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  const total = player.wins + player.losses + player.draws

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-5 px-4 pb-10 pt-6">
      <header className="flex flex-col items-center gap-1 text-center">
        <span className="piece-light text-5xl leading-none" aria-hidden="true">
          {"♞\uFE0E"}
        </span>
        <h1 className="font-display text-4xl font-bold tracking-wide text-primary text-balance">Xiangqi Master Online</h1>
        <p className="text-sm text-muted-foreground">Online Chinese chess for two players</p>
      </header>

      <section className="grid grid-cols-4 items-center gap-2 rounded-lg border border-border bg-card/70 p-3 text-center" aria-label="Stats">
        <div className="col-span-4 truncate text-left font-semibold">{player.name}</div>
        <Stat label="Wins" value={player.wins} />
        <Stat label="Losses" value={player.losses} />
        <Stat label="Draws" value={player.draws} />
        <Stat label="Total" value={total} />
      </section>

      <div role="tablist" aria-label="Menu" className="grid grid-cols-2 rounded-md bg-secondary p-1">
        {(
          [
            ["play", "Play"],
            ["history", "History"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={cn(
              "rounded py-2 font-semibold transition-colors",
              tab === id ? "bg-primary text-primary-foreground" : "text-secondary-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "history" ? (
        <HistoryPanel />
      ) : mode === null ? (
        <div className="flex flex-col gap-3" role="group" aria-label="Choose game mode">
          <button
            type="button"
            onClick={() => setMode("pvp")}
            className="flex flex-col items-start gap-1 rounded-lg border border-border bg-card/70 p-4 text-left transition-colors hover:border-primary focus-visible:border-primary"
          >
            <span className="font-display text-2xl font-bold text-primary">Pioneer vs Pioneer</span>
            <span className="text-sm text-muted-foreground">
              Play online against another player: open rooms, a random opponent or a private room code.
            </span>
          </button>
          <button
            type="button"
            onClick={() => setMode("computer")}
            className="flex flex-col items-start gap-1 rounded-lg border border-border bg-card/70 p-4 text-left transition-colors hover:border-primary focus-visible:border-primary"
          >
            <span className="font-display text-2xl font-bold text-primary">Pioneer vs Computer</span>
            <span className="text-sm text-muted-foreground">
              Practice offline against the computer. Choose a difficulty and your color.
            </span>
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="flex items-center gap-3">
            <Button size="sm" variant="secondary" onClick={() => setMode(null)}>
              Back
            </Button>
            <h2 className="font-display text-xl font-bold text-primary">
              {mode === "pvp" ? "Pioneer vs Pioneer" : "Pioneer vs Computer"}
            </h2>
          </div>
          {mode === "pvp" ? (
            <>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-semibold text-muted-foreground">Time per side</legend>
            <div className="grid grid-cols-5 gap-2">
              {TIME_OPTIONS.map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={minutes === m}
                  onClick={() => setMinutes(m)}
                  className={cn(
                    "rounded-md border py-2 text-sm font-semibold",
                    minutes === m
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card/70 text-foreground",
                  )}
                >
                  {m}&apos;
                </button>
              ))}
            </div>
          </fieldset>

          <div className="flex flex-col gap-2">
            <Button size="lg" disabled={busy} onClick={() => start({ action: "create", timeMinutes: minutes }, "/api/rooms")}>
              Create open room
            </Button>
            <Button size="lg" variant="secondary" disabled={busy} onClick={() => start({ action: "random", timeMinutes: minutes })}>
              Find random opponent
            </Button>
            <Button size="lg" variant="secondary" disabled={busy} onClick={() => start({ action: "create", timeMinutes: minutes })}>
              Create private room (with code)
            </Button>
          </div>

          <OpenRooms busy={busy} onJoin={(roomId) => start({ action: "join", roomId }, "/api/rooms")} />

          <form
            className="flex flex-col gap-2 rounded-lg border border-border bg-card/70 p-3"
            onSubmit={(event) => {
              event.preventDefault()
              if (code.length >= 4) void start({ action: "join", code })
            }}
          >
            <label htmlFor="room-code" className="text-sm font-semibold text-muted-foreground">
              Have a room code?
            </label>
            <div className="flex gap-2">
              <input
                id="room-code"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8))}
                placeholder="e.g. K7M2QX"
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                inputMode="text"
                className="min-w-0 flex-1 rounded-md border border-input bg-background px-3 py-2 text-center font-display text-xl font-bold tracking-widest text-foreground placeholder:text-base placeholder:font-normal placeholder:tracking-normal placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring"
              />
              <Button type="submit" disabled={busy || code.length < 4}>
                Join room
              </Button>
            </div>
          </form>
            </>
          ) : (
            <>
          <section className="flex flex-col gap-3 rounded-lg border border-border bg-card/70 p-3" aria-label="Play vs computer">
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Difficulty">
              {LEVELS.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  aria-pressed={level === l.id}
                  onClick={() => setLevel(l.id)}
                  className={cn(
                    "rounded-md border py-2 text-sm font-semibold",
                    level === l.id
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card/70 text-foreground",
                  )}
                >
                  {l.label}
                </button>
              ))}
            </div>
            <p className="-mt-1 text-xs text-muted-foreground">{LEVELS.find((l) => l.id === level)?.hint}</p>
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Your color">
              {(
                [
                  ["w", "Red"],
                  ["b", "Black"],
                  ["random", "Random"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={colorChoice === id}
                  onClick={() => setColorChoice(id)}
                  className={cn(
                    "rounded-md border py-2 text-sm font-semibold",
                    colorChoice === id
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card/70 text-foreground",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <Button
              size="lg"
              variant="secondary"
              onClick={() => onPlayComputer(level, colorChoice === "random" ? (Math.random() < 0.5 ? "w" : "b") : colorChoice)}
            >
              Start game vs computer
            </Button>
          </section>
            </>
          )}

          {error && (
            <p role="alert" className="rounded-md bg-destructive/20 px-3 py-2 text-center text-sm">
              {error}
            </p>
          )}
        </div>
      )}
    </main>
  )
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <p className="font-display text-2xl font-bold tabular-nums leading-none text-primary">{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  )
}

function OpenRooms({ busy, onJoin }: { busy: boolean; onJoin: (roomId: string) => void }) {
  const { data, error } = useOpenRooms()
  const rooms: OpenRoom[] = data?.rooms ?? []

  return (
    <section className="flex flex-col gap-2" aria-label="Open rooms">
      <h2 className="text-sm font-semibold text-muted-foreground">Open rooms</h2>
      {rooms.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground">
          {error && !data ? "Couldn't load rooms. Retrying..." : "No open rooms right now. Create one and wait for a player!"}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {rooms.map((room) => (
            <li
              key={room.id}
              className="flex items-center gap-3 rounded-lg border border-border bg-card/70 px-3 py-2.5"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{room.hostName}</p>
                <p className="text-xs text-muted-foreground">{Math.round(room.timeMs / 60_000)} min per side</p>
              </div>
              <Button size="sm" disabled={busy} onClick={() => onJoin(room.id)}>
                Join
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
