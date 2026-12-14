import { formatClock } from "@/lib/xiangqi/api"
import { cn } from "@/lib/utils"

interface PlayerBarProps {
  name: string
  color: "w" | "b"
  remainingMs: number
  isTurn: boolean
  online: boolean
  isYou?: boolean
  /** hide the clock (games without a time limit) */
  hideClock?: boolean
}

export function PlayerBar({ name, color, remainingMs, isTurn, online, isYou, hideClock }: PlayerBarProps) {
  const low = !hideClock && remainingMs < 30_000
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 rounded-md border px-3 py-2 transition-colors",
        isTurn ? "border-primary bg-card" : "border-border bg-card/60",
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        <span
          aria-hidden="true"
          className={cn(
            "size-4 shrink-0 rounded-full border border-border",
            color === "w" ? "bg-[#c0281f]" : "bg-piece-dark",
          )}
        />
        <span className="sr-only">{color === "w" ? "Red" : "Black"}</span>
        <span className="truncate font-semibold text-foreground">
          {name}
          {isYou && <span className="ml-1 text-sm font-normal text-muted-foreground">(you)</span>}
        </span>
        <span
          className={cn("size-2 shrink-0 rounded-full", online ? "bg-online" : "bg-muted-foreground/50")}
          role="img"
          aria-label={online ? "Online" : "Disconnected"}
        />
      </div>
      {!hideClock && (
        <span
          className={cn(
            "rounded px-2 py-0.5 font-display text-2xl font-bold tabular-nums leading-none",
            isTurn ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground",
            isTurn && low && "animate-pulse bg-destructive text-destructive-foreground",
          )}
          aria-label={`Time remaining ${formatClock(remainingMs)}`}
        >
          {formatClock(remainingMs)}
        </span>
      )}
    </div>
  )
}
