import { randomUUID } from "node:crypto"
import { query, withTx } from "./db"
import {
  assertNoActiveGame,
  deleteWaitingGames,
  finishGame,
  insertGame,
  mapGame,
  purgeStaleWaitingGames,
  saveGame,
  seatPlayer,
  type GameRow,
  type RoomFlags,
} from "./games"
import { HttpError } from "./http"
import type { Queryable } from "./types"
import type { Color } from "@/lib/chess/engine"

/**
 * Open (public) rooms
 *
 * A room has up to two occupants and a pointer (game_id) to its current game row.
 *  - one occupant            -> listed on the lobby so anyone can join
 *  - two occupants           -> hidden from the lobby
 *  - an occupant leaves      -> room is listed again (the remaining player waits for a new opponent)
 *  - both occupants are gone -> the room is deleted
 * Occupants are "present" while their client keeps polling the game (heartbeat in p1_seen / p2_seen).
 */

/** An occupant seen within this window counts as present (used for listing and joining). */
export const ROOM_PRESENT_WINDOW_MS = 15_000
/** An occupant unseen this long is treated as having left (unless a live game is running). */
export const ROOM_EVICT_AFTER_MS = 60_000

export interface RoomRow {
  id: string
  timeMs: number
  gameId: string
  p1Id: string | null
  p1Name: string | null
  p1Seen: number
  p2Id: string | null
  p2Name: string | null
  p2Seen: number
  createdAt: number
}

export interface OpenRoom {
  id: string
  hostName: string
  timeMs: number
  createdAt: number
}

function mapRoom(r: Record<string, unknown>): RoomRow {
  return {
    id: String(r.id),
    timeMs: Number(r.time_ms),
    gameId: String(r.game_id),
    p1Id: (r.p1_id as string | null) ?? null,
    p1Name: (r.p1_name as string | null) ?? null,
    p1Seen: Number(r.p1_seen),
    p2Id: (r.p2_id as string | null) ?? null,
    p2Name: (r.p2_name as string | null) ?? null,
    p2Seen: Number(r.p2_seen),
    createdAt: Number(r.created_at),
  }
}

function occupantsOf(room: RoomRow) {
  const list: { slot: 1 | 2; id: string; name: string; seen: number }[] = []
  if (room.p1Id) list.push({ slot: 1, id: room.p1Id, name: room.p1Name ?? "Player", seen: room.p1Seen })
  if (room.p2Id) list.push({ slot: 2, id: room.p2Id, name: room.p2Name ?? "Player", seen: room.p2Seen })
  return list
}

/**
 * Housekeeping. Runs as separate autocommit statements (not inside a transaction) so it never holds
 * room and game locks at the same time.
 *  1. occupants unseen for a long time leave their room (not while a game is being played: the clock decides)
 *  2. rooms without occupants (or without a game row) are deleted, together with their waiting game
 */
export async function sweepRooms(now: number) {
  const cutoff = now - ROOM_EVICT_AFTER_MS
  for (const n of [1, 2]) {
    await query(
      `WITH evicted AS (
         UPDATE chess_rooms r SET p${n}_id = NULL, p${n}_name = NULL, p${n}_seen = 0
         WHERE r.p${n}_id IS NOT NULL AND r.p${n}_seen < $1
           AND NOT EXISTS (SELECT 1 FROM chess_games g WHERE g.id = r.game_id AND g.status = 'active')
         RETURNING r.id
       )
       DELETE FROM chess_room_messages WHERE room_id IN (SELECT id FROM evicted)`,
      [cutoff],
    )
  }
  const { rows } = await query(
    `DELETE FROM chess_rooms r
     WHERE (r.p1_id IS NULL AND r.p2_id IS NULL)
        OR NOT EXISTS (SELECT 1 FROM chess_games g WHERE g.id = r.game_id)
     RETURNING r.game_id`,
  )
  if (rows.length > 0) {
    await query(`DELETE FROM chess_games WHERE status = 'waiting' AND id = ANY($1::text[])`, [
      rows.map((r) => String(r.game_id)),
    ])
  }
}

/** Heartbeat: marks the player as present in their room. */
export async function touchRoom(db: Queryable, playerId: string, now: number) {
  await db.query("UPDATE chess_rooms SET p1_seen = $2 WHERE p1_id = $1", [playerId, now])
  await db.query("UPDATE chess_rooms SET p2_seen = $2 WHERE p2_id = $1", [playerId, now])
}

/** Room-related flags for a game view (see toView). */
export async function roomFlags(db: Queryable, g: GameRow, seat: Color, playerId: string): Promise<RoomFlags> {
  const { rows } = await db.query("SELECT p1_id, p2_id FROM chess_rooms WHERE game_id = $1 LIMIT 1", [g.id])
  if (!rows[0]) return { inRoom: false, opponentLeft: false }
  const ids = [rows[0].p1_id, rows[0].p2_id].filter(Boolean) as string[]
  const inRoom = ids.includes(playerId)
  const opponentId = seat === "w" ? g.blackId : g.whiteId
  return {
    inRoom,
    opponentLeft: inRoom && g.status === "finished" && Boolean(opponentId) && !ids.includes(opponentId as string),
  }
}

/**
 * Removes the player from their open room. Locks the game row first, then the room row
 * (the same order every other code path uses) to avoid deadlocks.
 *  - game in progress  -> the leaver forfeits
 *  - room becomes empty -> room (and its waiting game) is deleted
 *  - otherwise          -> the remaining player stays and the room is listed again
 */
export async function leaveRoomTx(db: Queryable, playerId: string, now: number) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { rows: peek } = await db.query(
      "SELECT game_id FROM chess_rooms WHERE p1_id = $1 OR p2_id = $1 LIMIT 1",
      [playerId],
    )
    if (!peek[0]) return
    const gameId = String(peek[0].game_id)
    const { rows: gameRows } = await db.query("SELECT * FROM chess_games WHERE id = $1 FOR UPDATE", [gameId])
    const { rows: roomRows } = await db.query(
      "SELECT * FROM chess_rooms WHERE p1_id = $1 OR p2_id = $1 LIMIT 1 FOR UPDATE",
      [playerId],
    )
    if (!roomRows[0]) return
    const room = mapRoom(roomRows[0])
    if (room.gameId !== gameId) continue // the room moved to another game meanwhile; lock that one instead
    const g = gameRows[0] ? mapGame(gameRows[0]) : null

    if (g && g.status === "active" && (g.whiteId === playerId || g.blackId === playerId)) {
      const mySeat: Color = g.whiteId === playerId ? "w" : "b"
      await finishGame(db, g, { result: mySeat === "w" ? "0-1" : "1-0", reason: "left" }, now)
      await saveGame(db, g)
    }

    const slot = room.p1Id === playerId ? 1 : 2
    const otherId = slot === 1 ? room.p2Id : room.p1Id
    if (!otherId) {
      await db.query("DELETE FROM chess_rooms WHERE id = $1", [room.id])
      if (g && g.status === "waiting") await db.query("DELETE FROM chess_games WHERE id = $1", [g.id])
    } else {
      // A room starts a fresh conversation whenever either occupant leaves.
      await db.query("DELETE FROM chess_room_messages WHERE room_id = $1", [room.id])
      await db.query(`UPDATE chess_rooms SET p${slot}_id = NULL, p${slot}_name = NULL, p${slot}_seen = 0 WHERE id = $1`, [
        room.id,
      ])
    }
    return
  }
}

export const leaveRoom = (playerId: string, now: number) => withTx((db) => leaveRoomTx(db, playerId, now))

/** Before creating/joining: refuse while a game is running, then leave any previous room. */
async function leaveOtherRoom(playerId: string, now: number, keepRoomId?: string) {
  await withTx(async (db) => {
    await assertNoActiveGame(db, playerId)
    const { rows } = await db.query("SELECT id FROM chess_rooms WHERE p1_id = $1 OR p2_id = $1 LIMIT 1", [playerId])
    if (rows[0] && String(rows[0].id) !== keepRoomId) await leaveRoomTx(db, playerId, now)
  })
}

export async function listOpenRooms(playerId: string, now: number): Promise<OpenRoom[]> {
  await sweepRooms(now)
  const { rows } = await query(
    `SELECT r.* FROM chess_rooms r
     JOIN chess_games g ON g.id = r.game_id
     WHERE g.status <> 'active'
       AND r.p1_id IS DISTINCT FROM $2 AND r.p2_id IS DISTINCT FROM $2
       AND ((r.p1_id IS NOT NULL AND r.p1_seen > $1)::int + (r.p2_id IS NOT NULL AND r.p2_seen > $1)::int) = 1
     ORDER BY r.created_at DESC
     LIMIT 50`,
    [now - ROOM_PRESENT_WINDOW_MS, playerId],
  )
  return rows.map((row) => {
    const room = mapRoom(row)
    const host = occupantsOf(room).find((o) => now - o.seen < ROOM_PRESENT_WINDOW_MS)
    return { id: room.id, hostName: host?.name ?? "Player", timeMs: room.timeMs, createdAt: room.createdAt }
  })
}

export async function createRoom(player: { id: string; name: string }, minutes: number, now: number): Promise<string> {
  await sweepRooms(now)
  await leaveOtherRoom(player.id, now)
  return withTx(async (db) => {
    await assertNoActiveGame(db, player.id)
    await purgeStaleWaitingGames(db, now)
    await deleteWaitingGames(db, player.id)
    const host = { id: player.id, name: player.name }
    const hostIsWhite = Math.random() < 0.5
    const game = await insertGame(db, {
      mode: "room",
      status: "waiting",
      timeMs: minutes * 60_000,
      white: hostIsWhite ? host : null,
      black: hostIsWhite ? null : host,
      code: null,
      now,
    })
    await db.query(
      `INSERT INTO chess_rooms (id, time_ms, game_id, p1_id, p1_name, p1_seen, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $6)`,
      [randomUUID(), minutes * 60_000, game.id, player.id, player.name, now],
    )
    return game.id
  })
}

export async function joinRoom(player: { id: string; name: string }, roomId: string, now: number): Promise<string> {
  await sweepRooms(now)
  await leaveOtherRoom(player.id, now, roomId)
  return withTx(async (db) => {
    const { rows: peek } = await db.query("SELECT game_id FROM chess_rooms WHERE id = $1", [roomId])
    if (!peek[0]) throw new HttpError(404, "ROOM_NOT_FOUND")
    const { rows: gameRows } = await db.query("SELECT * FROM chess_games WHERE id = $1 FOR UPDATE", [
      String(peek[0].game_id),
    ])
    const { rows: roomRows } = await db.query("SELECT * FROM chess_rooms WHERE id = $1 FOR UPDATE", [roomId])
    if (!roomRows[0] || !gameRows[0]) throw new HttpError(404, "ROOM_NOT_FOUND")
    const room = mapRoom(roomRows[0])
    const g = mapGame(gameRows[0])
    if (room.gameId !== g.id) throw new HttpError(409, "ROOM_FULL")

    if (room.p1Id === player.id || room.p2Id === player.id) return g.id // already inside
    if (g.status === "active") throw new HttpError(409, "ROOM_FULL")

    const present = occupantsOf(room).filter((o) => now - o.seen < ROOM_PRESENT_WINDOW_MS)
    if (present.length === 0) throw new HttpError(404, "ROOM_NOT_FOUND")
    if (present.length > 1) throw new HttpError(409, "ROOM_FULL")
    const host = present[0]

    let gameId: string
    if (g.status === "waiting") {
      // fresh room: the host is already seated in the waiting game
      seatPlayer(g, player, now)
      await saveGame(db, g)
      gameId = g.id
    } else {
      // the previous game is over and the other player left: start a new game in the same room.
      // The remaining player is moved over through the finished game's rematch pointer.
      const hostIsWhite = Math.random() < 0.5
      const hostSeat = { id: host.id, name: host.name }
      const me = { id: player.id, name: player.name }
      const next = await insertGame(db, {
        mode: "room",
        status: "active",
        timeMs: room.timeMs,
        white: hostIsWhite ? hostSeat : me,
        black: hostIsWhite ? me : hostSeat,
        code: null,
        now,
      })
      g.rematchGameId = next.id
      g.rematchOfferBy = null
      await saveGame(db, g)
      gameId = next.id
    }

    const slot = host.slot === 1 ? 2 : 1
    await db.query(
      `UPDATE chess_rooms SET p${slot}_id = $2, p${slot}_name = $3, p${slot}_seen = $4, game_id = $5 WHERE id = $1`,
      [room.id, player.id, player.name, now, gameId],
    )
    return gameId
  })
}
