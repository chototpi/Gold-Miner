import {
  SQUARES,
  applyMove,
  evaluate,
  findLegalMove,
  fromFen,
  moveToSan,
  positionKey,
  toFen,
} from "@/lib/xiangqi/engine"
import { requirePlayer } from "@/lib/server/auth"
import { withTx } from "@/lib/server/db"
import { finishGame, lockGame, saveGame, seatOf, settleClock, toView, touchSeat } from "@/lib/server/games"
import { HttpError, json, readBody, route } from "@/lib/server/http"
import { roomFlags } from "@/lib/server/rooms"

const isSquare = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < SQUARES

export const POST = route(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const player = await requirePlayer(req)
  const { id } = await ctx.params
  const body = await readBody(req)
  const { from, to } = body
  if (!isSquare(from) || !isSquare(to)) throw new HttpError(400, "INVALID_MOVE")
  const now = Date.now()

  const view = await withTx(async (db) => {
    const g = await lockGame(db, id)
    const seat = seatOf(g, player.id)
    if (await settleClock(db, g, now)) {
      touchSeat(g, seat, now)
      await saveGame(db, g)
      return toView(g, seat, now, await roomFlags(db, g, seat, player.id))
    }
    if (g.status !== "active") throw new HttpError(409, "GAME_NOT_ACTIVE")

    const position = fromFen(g.fen)
    if (position.turn !== seat) throw new HttpError(409, "NOT_YOUR_TURN")

    const move = findLegalMove(position, from, to)
    if (!move) throw new HttpError(400, "ILLEGAL_MOVE")

    const remaining = (seat === "w" ? g.redMs : g.blackMs) - (now - g.turnStartedAt)
    if (seat === "w") g.redMs = remaining
    else g.blackMs = remaining

    const san = moveToSan(position, move)
    const next = applyMove(position, move)
    const key = positionKey(next)
    g.reps[key] = (g.reps[key] ?? 0) + 1
    g.fen = toFen(next)
    g.moves = [...g.moves, { san, from: move.from, to: move.to }]
    g.turnStartedAt = now
    g.drawOfferBy = null
    touchSeat(g, seat, now)

    const outcome = evaluate(next, g.reps)
    if (outcome) await finishGame(db, g, outcome, now)
    await saveGame(db, g)
    return toView(g, seat, now, await roomFlags(db, g, seat, player.id))
  })
  return json(view)
})
