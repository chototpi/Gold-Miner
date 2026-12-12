import { randomBytes, randomUUID } from "node:crypto"
import {
  START_FEN,
  fromFen,
  hasMatingMaterial,
  isInCheck,
  positionKey,
  type Color,
  type EndReason,
  type GameResult,
  type Outcome,
} from "@/lib/chess/engine"
import type { Queryable } from "./types"
import { HttpError } from "./http"

export const TIME_OPTIONS_MINUTES = [3, 5, 10, 15, 30]
export const ONLINE_WINDOW_MS = 10_000
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"

export interface StoredMove {
  san: string
  from: number
  to: number
  promotion?: string
}

export interface GameRow {
  id: string
  code: string | null
  mode: "private" | "random" | "rematch" | "room"
  status: "waiting" | "active" | "finished"
  whiteId: string | null
  blackId: string | null
  whiteName: string | null
  blackName: string | null
  fen: string
  moves: StoredMove[]
  reps: Record<string, number>
  timeMs: number
  whiteMs: number
  blackMs: number
  turnStartedAt: number
  result: GameResult | null
  reason: EndReason | null
  drawOfferBy: Color | null
  rematchOfferBy: Color | null
  rematchGameId: string | null
  whiteSeen: number
  blackSeen: number
  createdAt: number
  finishedAt: number | null
}

export function mapGame(r: Record<string, unknown>): GameRow {
  return {
    id: String(r.id),
    code: (r.code as string | null) ?? null,
    mode: r.mode as GameRow["mode"],
    status: r.status as GameRow["status"],
    whiteId: (r.white_id as string | null) ?? null,
    blackId: (r.black_id as string | null) ?? null,
    whiteName: (r.white_name as string | null) ?? null,
    blackName: (r.black_name as string | null) ?? null,
    fen: String(r.fen),
    moves: (r.moves as StoredMove[]) ?? [],
    reps: (r.reps as Record<string, number>) ?? {},
    timeMs: Number(r.time_ms),
    whiteMs: Number(r.white_ms),
    blackMs: Number(r.black_ms),
    turnStartedAt: Number(r.turn_started_at),
    result: (r.result as GameResult | null) ?? null,
    reason: (r.reason as EndReason | null) ?? null,
    drawOfferBy: (r.draw_offer_by as Color | null) ?? null,
    rematchOfferBy: (r.rematch_offer_by as Color | null) ?? null,
    rematchGameId: (r.rematch_game_id as string | null) ?? null,
    whiteSeen: Number(r.white_seen),
    blackSeen: Number(r.black_seen),
    createdAt: Number(r.created_at),
    finishedAt: r.finished_at == null ? null : Number(r.finished_at),
  }
}

export const generateCode = () =>
  Array.from(randomBytes(6), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("")

export function parseMinutes(value: unknown): number {
  const minutes = Number(value)
  if (!TIME_OPTIONS_MINUTES.includes(minutes)) throw new HttpError(400, "INVALID_TIME_CONTROL")
  return minutes
}

export async function insertGame(
  db: Queryable,
  input: {
    mode: GameRow["mode"]
    status: GameRow["status"]
    timeMs: number
    white: { id: string; name: string } | null
    black: { id: string; name: string } | null
    code: string | null
    now: number
  },
): Promise<GameRow> {
  const startKey = positionKey(fromFen(START_FEN))
  const { rows } = await db.query(
    `INSERT INTO chess_games
      (id, code, mode, status, white_id, black_id, white_name, black_name, fen, moves, reps,
       time_ms, white_ms, black_ms, turn_started_at, white_seen, black_seen, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'[]'::jsonb,$10::jsonb,$11,$11,$11,$12,$13,$13,$13)
     RETURNING *`,
    [
      randomUUID(),
      input.code,
      input.mode,
      input.status,
      input.white?.id ?? null,
      input.black?.id ?? null,
      input.white?.name ?? null,
      input.black?.name ?? null,
      START_FEN,
      JSON.stringify({ [startKey]: 1 }),
      input.timeMs,
      input.status === "active" ? input.now : 0,
      input.now,
    ],
  )
  return mapGame(rows[0])
}

export async function lockGame(db: Queryable, id: string): Promise<GameRow> {
  const { rows } = await db.query("SELECT * FROM chess_games WHERE id = $1 FOR UPDATE", [id])
  if (!rows[0]) throw new HttpError(404, "GAME_NOT_FOUND")
  return mapGame(rows[0])
}

export function seatOf(g: GameRow, playerId: string): Color {
  if (g.whiteId === playerId) return "w"
  if (g.blackId === playerId) return "b"
  throw new HttpError(403, "NOT_A_PLAYER")
}

export async function saveGame(db: Queryable, g: GameRow) {
  await db.query(
    `UPDATE chess_games SET
       status=$2, white_id=$3, black_id=$4, white_name=$5, black_name=$6, fen=$7,
       moves=$8::jsonb, reps=$9::jsonb, white_ms=$10, black_ms=$11, turn_started_at=$12,
       result=$13, reason=$14, draw_offer_by=$15, rematch_offer_by=$16, rematch_game_id=$17,
       white_seen=$18, black_seen=$19, finished_at=$20
     WHERE id=$1`,
    [
      g.id,
      g.status,
      g.whiteId,
      g.blackId,
      g.whiteName,
      g.blackName,
      g.fen,
      JSON.stringify(g.moves),
      JSON.stringify(g.reps),
      g.whiteMs,
      g.blackMs,
      g.turnStartedAt,
      g.result,
      g.reason,
      g.drawOfferBy,
      g.rematchOfferBy,
      g.rematchGameId,
      g.whiteSeen,
      g.blackSeen,
      g.finishedAt,
    ],
  )
}

export async function finishGame(db: Queryable, g: GameRow, outcome: Outcome, now: number) {
  if (g.status === "finished") return
  g.status = "finished"
  g.result = outcome.result
  g.reason = outcome.reason
  g.finishedAt = now
  g.drawOfferBy = null
  if (!g.whiteId || !g.blackId) return
  if (outcome.result === "1/2-1/2") {
    await db.query("UPDATE chess_players SET draws = draws + 1 WHERE id = ANY($1::text[])", [[g.whiteId, g.blackId]])
  } else {
    const winner = outcome.result === "1-0" ? g.whiteId : g.blackId
    const loser = outcome.result === "1-0" ? g.blackId : g.whiteId
    await db.query("UPDATE chess_players SET wins = wins + 1 WHERE id = $1", [winner])
    await db.query("UPDATE chess_players SET losses = losses + 1 WHERE id = $1", [loser])
  }
}

/** Applies a flag fall if the side to move has run out of time. Returns true when the row changed. */
export async function settleClock(db: Queryable, g: GameRow, now: number): Promise<boolean> {
  if (g.status !== "active") return false
  const turn = g.fen.split(" ")[1] as Color
  const remaining = (turn === "w" ? g.whiteMs : g.blackMs) - (now - g.turnStartedAt)
  if (remaining > 0) return false
  if (turn === "w") g.whiteMs = 0
  else g.blackMs = 0
  const winner: Color = turn === "w" ? "b" : "w"
  const canWin = hasMatingMaterial(fromFen(g.fen).board, winner)
  await finishGame(
    db,
    g,
    canWin
      ? { result: winner === "w" ? "1-0" : "0-1", reason: "timeout" }
      : { result: "1/2-1/2", reason: "insufficient" },
    now,
  )
  return true
}

export function touchSeat(g: GameRow, seat: Color, now: number) {
  if (seat === "w") g.whiteSeen = now
  else g.blackSeen = now
}

export interface RoomFlags {
  /** the player currently occupies the open room this game belongs to */
  inRoom: boolean
  /** game of an open room whose other occupant has left */
  opponentLeft: boolean
}

export function toView(
  g: GameRow,
  seat: Color,
  now: number,
  room: RoomFlags = { inRoom: false, opponentLeft: false },
) {
  const opponentSeen = seat === "w" ? g.blackSeen : g.whiteSeen
  const opponentSeated = seat === "w" ? g.blackId : g.whiteId
  const position = fromFen(g.fen)
  const last = g.moves[g.moves.length - 1]
  return {
    id: g.id,
    code: g.code,
    mode: g.mode,
    status: g.status,
    seat,
    fen: g.fen,
    turn: position.turn,
    moves: g.moves,
    lastMove: last ? { from: last.from, to: last.to } : null,
    whiteName: g.whiteName,
    blackName: g.blackName,
    timeMs: g.timeMs,
    whiteMs: g.whiteMs,
    blackMs: g.blackMs,
    turnStartedAt: g.turnStartedAt,
    serverNow: now,
    result: g.result,
    reason: g.reason,
    drawOfferBy: g.drawOfferBy,
    rematchOfferBy: g.rematchOfferBy,
    rematchGameId: g.rematchGameId,
    opponentOnline: Boolean(opponentSeated) && now - opponentSeen < ONLINE_WINDOW_MS,
    inCheck: g.status === "active" && isInCheck(position),
    inRoom: room.inRoom,
    opponentLeft: room.opponentLeft,
  }
}

export type GameView = ReturnType<typeof toView>

export async function findResumableGameId(db: Queryable, playerId: string, now: number): Promise<string | null> {
  const { rows } = await db.query(
    `SELECT id FROM chess_games
     WHERE (white_id = $1 OR black_id = $1)
       AND (
         status = 'active'
         OR (status = 'waiting' AND GREATEST(white_seen, black_seen) > $2)
         OR (status = 'finished' AND EXISTS (
           SELECT 1 FROM chess_rooms r WHERE r.game_id = chess_games.id AND (r.p1_id = $1 OR r.p2_id = $1)
         ))
       )
     ORDER BY created_at DESC LIMIT 1`,
    [playerId, now - 60_000],
  )
  return rows[0] ? String(rows[0].id) : null
}

export async function deleteWaitingGames(db: Queryable, playerId: string) {
  await db.query(
    `DELETE FROM chess_games WHERE status = 'waiting' AND (white_id = $1 OR black_id = $1)`,
    [playerId],
  )
}

export async function purgeStaleWaitingGames(db: Queryable, now: number) {
  await db.query(`DELETE FROM chess_games WHERE status = 'waiting' AND GREATEST(white_seen, black_seen) < $1`, [
    now - 10 * 60_000,
  ])
}

export async function assertNoActiveGame(db: Queryable, playerId: string) {
  const { rows } = await db.query(
    `SELECT id FROM chess_games WHERE status = 'active' AND (white_id = $1 OR black_id = $1) LIMIT 1`,
    [playerId],
  )
  if (rows[0]) throw new HttpError(409, "ALREADY_IN_GAME", { gameId: String(rows[0].id) })
}

/** Seats the player in the free seat of a waiting game and starts it. */
export function seatPlayer(g: GameRow, player: { id: string; name: string }, now: number) {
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
