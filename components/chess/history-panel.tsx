"use client"

import useSWR from "swr"
import { api, REASON_TEXT, type HistoryEntry } from "@/lib/chess/api"
import { cn } from "@/lib/utils"

const OUTCOME = {
  win: { label: "Thắng", className: "bg-online text-primary-foreground" },
  loss: { label: "Thua", className: "bg-destructive text-destructive-foreground" },
  draw: { label: "Hòa", className: "bg-secondary text-secondary-foreground" },
} as const

export function HistoryPanel() {
  const { data, error, isLoading } = useSWR("history", () => api<{ games: HistoryEntry[] }>("/api/history"), {
    revalidateOnFocus: true,
  })

  if (isLoading) return <p className="py-8 text-center text-muted-foreground">Đang tải lịch sử...</p>
  if (error) return <p className="py-8 text-center text-muted-foreground">Không tải được lịch sử trận đấu.</p>
  if (!data || data.games.length === 0) {
    return <p className="py-8 text-center text-muted-foreground">Bạn chưa có trận đấu nào. Hãy chơi ván đầu tiên!</p>
  }

  return (
    <ul className="flex flex-col gap-2">
      {data.games.map((game) => {
        const outcome = OUTCOME[game.outcome]
        return (
          <li key={game.id} className="flex items-center gap-3 rounded-md border border-border bg-card/70 px-3 py-2.5">
            <span className={cn("w-14 shrink-0 rounded px-2 py-1 text-center text-sm font-bold", outcome.className)}>
              {outcome.label}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">
                vs {game.opponent}
                <span className="ml-2 text-sm font-normal text-muted-foreground">
                  {game.seat === "w" ? "quân trắng" : "quân đen"}
                </span>
              </p>
              <p className="truncate text-sm text-muted-foreground">
                {game.reason ? REASON_TEXT[game.reason] : ""} · {Math.ceil(game.moves.length / 2)} nước ·{" "}
                {Math.round(game.timeMs / 60_000)} phút
              </p>
            </div>
            {game.finishedAt && (
              <time className="shrink-0 text-xs text-muted-foreground" dateTime={new Date(game.finishedAt).toISOString()}>
                {new Date(game.finishedAt).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" })}
              </time>
            )}
          </li>
        )
      })}
    </ul>
  )
}
