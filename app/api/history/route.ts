import { requirePlayer } from "@/lib/server/auth"
import { query } from "@/lib/server/db"
import { mapGame } from "@/lib/server/games"
import { json, route } from "@/lib/server/http"

export const GET = route(async (req) => {
  const player = await requirePlayer(req)
  const { rows } = await query(
    `SELECT * FROM xq_games
     WHERE status = 'finished' AND (red_id = $1 OR black_id = $1)
     ORDER BY finished_at DESC LIMIT 30`,
    [player.id],
  )
  const games = rows.map((row) => {
    const g = mapGame(row)
    const seat = g.redId === player.id ? "w" : "b"
    const outcome =
      g.result === "1/2-1/2" ? "draw" : (g.result === "1-0") === (seat === "w") ? "win" : "loss"
    return {
      id: g.id,
      seat,
      outcome,
      reason: g.reason,
      opponent: (seat === "w" ? g.blackName : g.redName) ?? "Opponent",
      timeMs: g.timeMs,
      finishedAt: g.finishedAt,
      moves: g.moves.map((m) => m.san),
    }
  })
  return json({ games })
})
