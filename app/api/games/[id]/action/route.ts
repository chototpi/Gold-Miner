import type { Color } from "@/lib/chess/engine"
import { requirePlayer } from "@/lib/server/auth"
import { withTx } from "@/lib/server/db"
import {
  finishGame,
  insertGame,
  lockGame,
  saveGame,
  seatOf,
  settleClock,
  toView,
  touchSeat,
} from "@/lib/server/games"
import { HttpError, json, readBody, route } from "@/lib/server/http"
import { roomFlags } from "@/lib/server/rooms"

export const POST = route(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const player = await requirePlayer(req)
  const { id } = await ctx.params
  const body = await readBody(req)
  const type = String(body.type ?? "")
  const now = Date.now()

  const view = await withTx(async (db) => {
    const g = await lockGame(db, id)
    const seat = seatOf(g, player.id)
    const opponent: Color = seat === "w" ? "b" : "w"
    touchSeat(g, seat, now)

    if (await settleClock(db, g, now)) {
      await saveGame(db, g)
      return toView(g, seat, now, await roomFlags(db, g, seat, player.id))
    }

    const requireActive = () => {
      if (g.status !== "active") throw new HttpError(409, "GAME_NOT_ACTIVE")
    }

    switch (type) {
      case "resign":
        requireActive()
        await finishGame(db, g, { result: seat === "w" ? "0-1" : "1-0", reason: "resign" }, now)
        break
      case "offer-draw":
        requireActive()
        if (g.drawOfferBy === opponent) {
          await finishGame(db, g, { result: "1/2-1/2", reason: "agreement" }, now)
        } else {
          g.drawOfferBy = seat
        }
        break
      case "accept-draw":
        requireActive()
        if (g.drawOfferBy !== opponent) throw new HttpError(409, "NO_DRAW_OFFER")
        await finishGame(db, g, { result: "1/2-1/2", reason: "agreement" }, now)
        break
      case "decline-draw":
      case "cancel-draw":
        requireActive()
        if (g.drawOfferBy) g.drawOfferBy = null
        break
      case "rematch": {
        if (g.status !== "finished" || g.rematchGameId) throw new HttpError(409, "NO_REMATCH")
        if (g.rematchOfferBy === opponent && g.whiteId && g.blackId) {
          const next = await insertGame(db, {
            mode: "rematch",
            status: "active",
            timeMs: g.timeMs,
            white: { id: g.blackId, name: g.blackName ?? "" },
            black: { id: g.whiteId, name: g.whiteName ?? "" },
            code: null,
            now,
          })
          g.rematchGameId = next.id
          // the open room (if any) continues with the rematch game
          await db.query("UPDATE chess_rooms SET game_id = $2 WHERE game_id = $1", [g.id, next.id])
          g.rematchOfferBy = null
        } else {
          g.rematchOfferBy = seat
        }
        break
      }
      case "decline-rematch":
        if (g.rematchOfferBy === opponent) g.rematchOfferBy = null
        break
      default:
        throw new HttpError(400, "UNKNOWN_ACTION")
    }

    await saveGame(db, g)
    return toView(g, seat, now, await roomFlags(db, g, seat, player.id))
  })
  return json(view)
})
