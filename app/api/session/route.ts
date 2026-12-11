import { randomInt, randomUUID } from "node:crypto"
import { createSession, hashToken, mapPlayer, type Player } from "@/lib/server/auth"
import { query, withTx } from "@/lib/server/db"
import { findResumableGameId } from "@/lib/server/games"
import { HttpError, json, readBody, route } from "@/lib/server/http"

async function verifyPiToken(accessToken: string): Promise<{ uid: string; username: string }> {
  if (accessToken.length < 20 || accessToken.length > 4096) {
    throw new HttpError(401, "PI_AUTH_FAILED")
  }
  let response: Response
  try {
    response = await fetch("https://api.minepi.com/v2/me", {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    })
  } catch {
    throw new HttpError(503, "PI_API_UNAVAILABLE")
  }
  if (response.status === 401 || response.status === 403) {
    throw new HttpError(401, "PI_AUTH_FAILED")
  }
  if (!response.ok) throw new HttpError(503, "PI_API_UNAVAILABLE")
  const data = (await response.json().catch(() => null)) as { uid?: string; username?: string } | null
  if (!data?.uid) throw new HttpError(401, "PI_AUTH_FAILED")
  return { uid: String(data.uid), username: String(data.username ?? "Pi").slice(0, 24) }
}

export const POST = route(async (req) => {
  const body = await readBody(req)
  const now = Date.now()
  let player: Player
  let token: string

  if (typeof body.piAccessToken === "string" && body.piAccessToken) {
    const pi = await verifyPiToken(body.piAccessToken)
    const result = await withTx(async (db) => {
      const { rows } = await db.query(
        `INSERT INTO chess_players (id, pi_uid, name, created_at) VALUES ($1, $2, $3, $4)
         ON CONFLICT (pi_uid) DO UPDATE SET name = EXCLUDED.name RETURNING *`,
        [randomUUID(), pi.uid, pi.username, now],
      )
      const mapped = mapPlayer(rows[0])
      return { mapped, token: await createSession(db, mapped.id) }
    })
    player = result.mapped
    token = result.token
  } else {
    const guestToken = typeof body.guestToken === "string" ? body.guestToken : ""
    const existing = guestToken
      ? await query(
          `SELECT p.* FROM chess_sessions s JOIN chess_players p ON p.id = s.player_id
           WHERE s.token_hash = $1 AND p.pi_uid IS NULL`,
          [hashToken(guestToken)],
        )
      : null
    if (existing?.rows[0]) {
      player = mapPlayer(existing.rows[0])
      token = guestToken
    } else {
      const result = await withTx(async (db) => {
        const { rows } = await db.query(
          `INSERT INTO chess_players (id, name, created_at) VALUES ($1, $2, $3) RETURNING *`,
          [randomUUID(), `Khách ${randomInt(1000, 10000)}`, now],
        )
        const mapped = mapPlayer(rows[0])
        return { mapped, token: await createSession(db, mapped.id) }
      })
      player = result.mapped
      token = result.token
    }
  }

  const activeGameId = await withTx((db) => findResumableGameId(db, player.id, now))
  return json({ token, player, activeGameId })
})
