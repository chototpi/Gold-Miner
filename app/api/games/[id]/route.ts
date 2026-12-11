import { requirePlayer } from "@/lib/server/auth"
import { withTx } from "@/lib/server/db"
import { lockGame, saveGame, seatOf, settleClock, toView, touchSeat } from "@/lib/server/games"
import { json, route } from "@/lib/server/http"

export const GET = route(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const player = await requirePlayer(req)
  const { id } = await ctx.params
  const now = Date.now()
  const view = await withTx(async (db) => {
    const g = await lockGame(db, id)
    const seat = seatOf(g, player.id)
    const settled = await settleClock(db, g, now)
    const lastSeen = seat === "w" ? g.whiteSeen : g.blackSeen
    if (settled || now - lastSeen > 2_500) {
      touchSeat(g, seat, now)
      await saveGame(db, g)
    }
    return toView(g, seat, now)
  })
  return json(view)
})
