import { createHash, randomBytes } from "node:crypto"
import type { Queryable } from "./types"
import { query } from "./db"
import { HttpError } from "./http"

export interface Player {
  id: string
  name: string
  wins: number
  losses: number
  draws: number
  isPi: boolean
}

export function mapPlayer(row: Record<string, unknown>): Player {
  return {
    id: String(row.id),
    name: String(row.name),
    wins: Number(row.wins),
    losses: Number(row.losses),
    draws: Number(row.draws),
    isPi: row.pi_uid != null,
  }
}

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex")
export const newToken = () => randomBytes(32).toString("base64url")

export async function createSession(db: Queryable, playerId: string): Promise<string> {
  const token = newToken()
  await db.query("INSERT INTO chess_sessions (token_hash, player_id, created_at) VALUES ($1, $2, $3)", [
    hashToken(token),
    playerId,
    Date.now(),
  ])
  return token
}

export async function playerFromToken(token: string): Promise<Player | null> {
  if (token.length < 20 || token.length > 200) return null
  const { rows } = await query(
    `SELECT p.* FROM chess_sessions s JOIN chess_players p ON p.id = s.player_id WHERE s.token_hash = $1`,
    [hashToken(token)],
  )
  return rows[0] ? mapPlayer(rows[0]) : null
}

export async function requirePlayer(req: Request): Promise<Player> {
  const header = req.headers.get("authorization") ?? ""
  const token = header.startsWith("Bearer ") ? header.slice(7) : ""
  const player = token ? await playerFromToken(token) : null
  if (!player) throw new HttpError(401, "UNAUTHORIZED")
  return player
}
