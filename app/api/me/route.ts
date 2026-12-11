import { mapPlayer, requirePlayer } from "@/lib/server/auth"
import { query } from "@/lib/server/db"
import { findResumableGameId } from "@/lib/server/games"
import { json, route } from "@/lib/server/http"

export const GET = route(async (req) => {
  const session = await requirePlayer(req)
  const { rows } = await query("SELECT * FROM chess_players WHERE id = $1", [session.id])
  const player = rows[0] ? mapPlayer(rows[0]) : session
  const activeGameId = await findResumableGameId({ query }, player.id, Date.now())
  return json({ player, activeGameId })
})
