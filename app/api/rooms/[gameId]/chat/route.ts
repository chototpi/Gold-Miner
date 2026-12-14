import { requirePlayer } from "@/lib/server/auth"
import { query } from "@/lib/server/db"
import { HttpError, json, readBody, route } from "@/lib/server/http"

type ChatContext = { params: Promise<{ gameId: string }> }

async function getRoomId(gameId: string, playerId: string) {
  const { rows } = await query(
    `SELECT id FROM chess_rooms
     WHERE game_id = $1 AND (p1_id = $2 OR p2_id = $2)
     LIMIT 1`,
    [gameId, playerId],
  )
  if (!rows[0]) throw new HttpError(404, "ROOM_NOT_FOUND")
  return String(rows[0].id)
}

export const GET = route(async (req, ctx: ChatContext) => {
  const player = await requirePlayer(req)
  const { gameId } = await ctx.params
  const roomId = await getRoomId(gameId, player.id)
  const { rows } = await query(
    `SELECT id, player_id, player_name, message, created_at
     FROM chess_room_messages
     WHERE room_id = $1
     ORDER BY id DESC
     LIMIT 100`,
    [roomId],
  )
  return json({
    messages: rows.reverse().map((row) => ({
      id: String(row.id),
      playerId: String(row.player_id),
      isMine: String(row.player_id) === player.id,
      playerName: String(row.player_name),
      message: String(row.message),
      createdAt: Number(row.created_at),
    })),
  })
})

export const POST = route(async (req, ctx: ChatContext) => {
  const player = await requirePlayer(req)
  const { gameId } = await ctx.params
  const roomId = await getRoomId(gameId, player.id)
  const body = await readBody(req)
  const message = typeof body.message === "string" ? body.message.trim() : ""
  if (!message) throw new HttpError(400, "EMPTY_MESSAGE")
  if (message.length > 500) throw new HttpError(400, "MESSAGE_TOO_LONG")

  const { rows } = await query(
    `INSERT INTO chess_room_messages (room_id, player_id, player_name, message, created_at)
     SELECT id, $2, $3, $4, $5
     FROM chess_rooms
     WHERE id = $1 AND (p1_id = $2 OR p2_id = $2)
     RETURNING id, player_id, player_name, message, created_at`,
    [roomId, player.id, player.name, message, Date.now()],
  )
  if (!rows[0]) throw new HttpError(404, "ROOM_NOT_FOUND")
  const row = rows[0]
  return json({
    message: {
      id: String(row.id),
      playerId: String(row.player_id),
      playerName: String(row.player_name),
      message: String(row.message),
      createdAt: Number(row.created_at),
    },
  }, 201)
})
