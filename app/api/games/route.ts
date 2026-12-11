import type { Player } from "@/lib/server/auth"
import { requirePlayer } from "@/lib/server/auth"
import { withTx } from "@/lib/server/db"
import {
  deleteWaitingGames,
  generateCode,
  insertGame,
  lockGame,
  mapGame,
  parseMinutes,
  purgeStaleWaitingGames,
  saveGame,
  seatOf,
  touchSeat,
  type GameRow,
} from "@/lib/server/games"
import { HttpError, json, readBody, route } from "@/lib/server/http"
import type { Queryable } from "@/lib/server/types"

async function assertNoActiveGame(db: Queryable, playerId: string) {
  const { rows } = await db.query(
    `SELECT id FROM chess_games WHERE status = 'active' AND (white_id = $1 OR black_id = $1) LIMIT 1`,
    [playerId],
  )
  if (rows[0]) throw new HttpError(409, "ALREADY_IN_GAME", { gameId: String(rows[0].id) })
}

function seatPlayer(g: GameRow, player: Player, now: number) {
  if (!g.whiteId) {
    g.whiteId = player.id
    g.whiteName = player.name
  } else {
    g.blackId = player.id
    g.blackName = player.name
  }
  g.status = "active"
  g.turnStartedAt = now
  touchSeat(g, seatOf(g, player.id), now)
}

async function createWaitingGame(
  db: Queryable,
  player: Player,
  mode: "private" | "random",
  minutes: number,
  now: number,
) {
  const host = { id: player.id, name: player.name }
  const hostIsWhite = Math.random() < 0.5
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      await db.query("SAVEPOINT create_room")
      const game = await insertGame(db, {
        mode,
        status: "waiting",
        timeMs: minutes * 60_000,
        white: hostIsWhite ? host : null,
        black: hostIsWhite ? null : host,
        code: mode === "private" ? generateCode() : null,
        now,
      })
      await db.query("RELEASE SAVEPOINT create_room")
      return game
    } catch (error) {
      await db.query("ROLLBACK TO SAVEPOINT create_room")
      if ((error as { code?: string }).code !== "23505") throw error
    }
  }
  throw new HttpError(500, "CODE_GENERATION_FAILED")
}

export const POST = route(async (req) => {
  const player = await requirePlayer(req)
  const body = await readBody(req)
  const action = body.action
  const now = Date.now()

  if (action === "create") {
    const minutes = parseMinutes(body.timeMinutes)
    const game = await withTx(async (db) => {
      await purgeStaleWaitingGames(db, now)
      await assertNoActiveGame(db, player.id)
      await deleteWaitingGames(db, player.id)
      return createWaitingGame(db, player, "private", minutes, now)
    })
    return json({ gameId: game.id })
  }

  if (action === "join") {
    const code = typeof body.code === "string" ? body.code.trim().toUpperCase().slice(0, 12) : ""
    if (!/^[A-Z0-9]{4,12}$/.test(code)) throw new HttpError(400, "INVALID_CODE")
    const gameId = await withTx(async (db) => {
      const { rows } = await db.query("SELECT id FROM chess_games WHERE code = $1", [code])
      if (!rows[0]) throw new HttpError(404, "ROOM_NOT_FOUND")
      const g = await lockGame(db, String(rows[0].id))
      if (g.whiteId === player.id || g.blackId === player.id) return g.id
      if (g.status !== "waiting" || (g.whiteId && g.blackId)) throw new HttpError(409, "ROOM_FULL")
      await assertNoActiveGame(db, player.id)
      await deleteWaitingGames(db, player.id)
      seatPlayer(g, player, now)
      await saveGame(db, g)
      return g.id
    })
    return json({ gameId })
  }

  if (action === "random") {
    const minutes = parseMinutes(body.timeMinutes)
    const gameId = await withTx(async (db) => {
      await purgeStaleWaitingGames(db, now)
      await assertNoActiveGame(db, player.id)
      const { rows: mine } = await db.query(
        `SELECT id FROM chess_games WHERE status = 'waiting' AND mode = 'random' AND time_ms = $2
           AND (white_id = $1 OR black_id = $1) LIMIT 1`,
        [player.id, minutes * 60_000],
      )
      if (mine[0]) return String(mine[0].id)
      await deleteWaitingGames(db, player.id)
      const { rows } = await db.query(
        `SELECT * FROM chess_games
         WHERE status = 'waiting' AND mode = 'random' AND time_ms = $1
           AND COALESCE(white_id, black_id) <> $2
           AND GREATEST(white_seen, black_seen) > $3
         ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED`,
        [minutes * 60_000, player.id, now - 8_000],
      )
      if (rows[0]) {
        const g = mapGame(rows[0])
        seatPlayer(g, player, now)
        await saveGame(db, g)
        return g.id
      }
      return (await createWaitingGame(db, player, "random", minutes, now)).id
    })
    return json({ gameId })
  }

  if (action === "cancel") {
    const gameId = typeof body.gameId === "string" ? body.gameId : ""
    await withTx(async (db) => {
      const g = await lockGame(db, gameId)
      seatOf(g, player.id)
      if (g.status === "waiting") await db.query("DELETE FROM chess_games WHERE id = $1", [g.id])
    })
    return json({ ok: true })
  }

  throw new HttpError(400, "UNKNOWN_ACTION")
})
