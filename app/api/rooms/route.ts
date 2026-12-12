import { requirePlayer } from "@/lib/server/auth"
import { parseMinutes } from "@/lib/server/games"
import { HttpError, json, readBody, route } from "@/lib/server/http"
import { createRoom, joinRoom, leaveRoom, listOpenRooms } from "@/lib/server/rooms"

// GET  /api/rooms  -> open rooms that are waiting for a second player
export const GET = route(async (req) => {
  const player = await requirePlayer(req)
  return json({ rooms: await listOpenRooms(player.id, Date.now()) })
})

// POST /api/rooms  { action: "create", timeMinutes } | { action: "join", roomId } | { action: "leave" }
export const POST = route(async (req) => {
  const player = await requirePlayer(req)
  const body = await readBody(req)
  const now = Date.now()

  switch (body.action) {
    case "create": {
      const gameId = await createRoom(player, parseMinutes(body.timeMinutes), now)
      return json({ gameId })
    }
    case "join": {
      const roomId = typeof body.roomId === "string" ? body.roomId : ""
      if (!/^[0-9a-f-]{36}$/.test(roomId)) throw new HttpError(404, "ROOM_NOT_FOUND")
      const gameId = await joinRoom(player, roomId, now)
      return json({ gameId })
    }
    case "leave": {
      await leaveRoom(player.id, now)
      return json({ ok: true })
    }
    default:
      throw new HttpError(400, "UNKNOWN_ACTION")
  }
})
