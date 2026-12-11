"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { api, type ClientGame } from "@/lib/chess/api"

interface WaitingRoomProps {
  game: ClientGame
  offline: boolean
  onCancel: () => void
}

export function WaitingRoom({ game, offline, onCancel }: WaitingRoomProps) {
  const [copied, setCopied] = useState(false)
  const isRandom = game.mode === "random"
  const minutes = Math.round(game.timeMs / 60_000)

  async function cancel() {
    await api("/api/games", { action: "cancel", gameId: game.id }).catch(() => {})
    onCancel()
  }

  async function copy() {
    if (!game.code) return
    try {
      await navigator.clipboard.writeText(game.code)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  async function share() {
    if (!game.code) return
    const text = `Vào chơi cờ vua với mình trên Chess Master Online! Mã phòng: ${game.code}`
    if (navigator.share) await navigator.share({ text }).catch(() => {})
    else await copy()
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center gap-6 px-4 text-center">
      <div className="flex flex-col items-center gap-2">
        <span className="size-10 animate-spin rounded-full border-4 border-secondary border-t-primary" aria-hidden="true" />
        <h1 className="font-display text-3xl font-bold">
          {isRandom ? "Đang tìm đối thủ..." : "Đang chờ đối thủ vào phòng"}
        </h1>
        <p className="text-muted-foreground">Thời gian mỗi bên: {minutes} phút</p>
      </div>

      {!isRandom && game.code && (
        <div className="flex w-full flex-col gap-3 rounded-lg border border-primary/60 bg-card p-5">
          <p className="text-sm text-muted-foreground">Gửi mã phòng này cho bạn bè</p>
          <p className="font-display text-5xl font-bold tracking-[0.25em] text-primary" aria-label={`Mã phòng ${game.code.split("").join(" ")}`}>
            {game.code}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={copy}>
              {copied ? "Đã sao chép" : "Sao chép mã"}
            </Button>
            <Button onClick={share}>Chia sẻ</Button>
          </div>
        </div>
      )}

      {offline && (
        <p role="status" className="text-sm text-destructive-foreground">
          Mất kết nối, đang thử lại...
        </p>
      )}

      <Button variant="ghost" onClick={cancel}>
        Hủy và về sảnh
      </Button>
    </main>
  )
}
