import { Button } from "@/components/ui/button"
import { REASON_TEXT, type ClientGame } from "@/lib/chess/api"

interface ResultPanelProps {
  game: ClientGame
  busy: boolean
  onRematch: () => void
  onDeclineRematch: () => void
  onLeave: () => void
  onClose: () => void
}

export function ResultPanel({ game, busy, onRematch, onDeclineRematch, onLeave, onClose }: ResultPanelProps) {
  const draw = game.result === "1/2-1/2"
  const won = (game.result === "1-0") === (game.seat === "w")
  const title = draw ? "Hòa cờ" : won ? "Bạn đã thắng!" : "Bạn đã thua"
  const opponentSeat = game.seat === "w" ? "b" : "w"
  const theyWantRematch = game.rematchOfferBy === opponentSeat
  const iWantRematch = game.rematchOfferBy === game.seat

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-background/80 p-4 sm:items-center">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="result-title"
        className="flex w-full max-w-sm flex-col gap-4 rounded-lg border border-primary bg-card p-6 text-center shadow-xl"
      >
        <div>
          <h2 id="result-title" className="font-display text-4xl font-bold text-primary">
            {title}
          </h2>
          <p className="mt-1 text-muted-foreground">{game.reason ? REASON_TEXT[game.reason] : ""}</p>
        </div>

        {theyWantRematch && (
          <p className="rounded-md bg-secondary px-3 py-2 text-sm">Đối thủ muốn chơi ván mới</p>
        )}

        <div className="flex flex-col gap-2">
          {iWantRematch ? (
            <Button disabled>Đang chờ đối thủ đồng ý...</Button>
          ) : (
            <Button onClick={onRematch} disabled={busy}>
              {theyWantRematch ? "Chấp nhận ván mới" : "Chơi ván mới"}
            </Button>
          )}
          {theyWantRematch && (
            <Button variant="secondary" onClick={onDeclineRematch} disabled={busy}>
              Từ chối
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            Xem lại bàn cờ
          </Button>
          <Button variant="ghost" onClick={onLeave}>
            Về sảnh
          </Button>
        </div>
      </div>
    </div>
  )
}
