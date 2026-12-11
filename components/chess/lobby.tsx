"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { HistoryPanel } from "@/components/chess/history-panel"
import { ApiError, TIME_OPTIONS, api, errorText, type PlayerInfo } from "@/lib/chess/api"
import { cn } from "@/lib/utils"

interface LobbyProps {
  player: PlayerInfo
  onEnterGame: (id: string) => void
}

export function Lobby({ player, onEnterGame }: LobbyProps) {
  const [tab, setTab] = useState<"play" | "history">("play")
  const [minutes, setMinutes] = useState(10)
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function start(body: Record<string, unknown>) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const { gameId } = await api<{ gameId: string }>("/api/games", body)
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
        <h1 className="font-display text-4xl font-bold tracking-wide text-primary text-balance">Chess Master Online</h1>
        <p className="text-sm text-muted-foreground">Cờ vua trực tuyến cho hai người chơi</p>
      </header>

      <section className="grid grid-cols-4 items-center gap-2 rounded-lg border border-border bg-card/70 p-3 text-center" aria-label="Thành tích">
        <div className="col-span-4 truncate text-left font-semibold">{player.name}</div>
        <Stat label="Thắng" value={player.wins} />
        <Stat label="Thua" value={player.losses} />
        <Stat label="Hòa" value={player.draws} />
        <Stat label="Tổng" value={total} />
      </section>

      <div role="tablist" aria-label="Chức năng" className="grid grid-cols-2 rounded-md bg-secondary p-1">
        {(
          [
            ["play", "Chơi"],
            ["history", "Lịch sử"],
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
      ) : (
        <div className="flex flex-col gap-5">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-semibold text-muted-foreground">Thời gian mỗi bên</legend>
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
            <Button size="lg" disabled={busy} onClick={() => start({ action: "random", timeMinutes: minutes })}>
              Tìm đối thủ ngẫu nhiên
            </Button>
            <Button size="lg" variant="secondary" disabled={busy} onClick={() => start({ action: "create", timeMinutes: minutes })}>
              Tạo phòng mời bạn bè
            </Button>
          </div>

          <form
            className="flex flex-col gap-2 rounded-lg border border-border bg-card/70 p-3"
            onSubmit={(event) => {
              event.preventDefault()
              if (code.length >= 4) void start({ action: "join", code })
            }}
          >
            <label htmlFor="room-code" className="text-sm font-semibold text-muted-foreground">
              Đã có mã phòng?
            </label>
            <div className="flex gap-2">
              <input
                id="room-code"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8))}
                placeholder="VD: K7M2QX"
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                inputMode="text"
                className="min-w-0 flex-1 rounded-md border border-input bg-background px-3 py-2 text-center font-display text-xl font-bold tracking-widest text-foreground placeholder:text-base placeholder:font-normal placeholder:tracking-normal placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring"
              />
              <Button type="submit" disabled={busy || code.length < 4}>
                Vào phòng
              </Button>
            </div>
          </form>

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
