import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg"

const globals = globalThis as unknown as { __xqPool?: Pool; __xqSchema?: Promise<void> }

export function getPool(): Pool {
  if (!globals.__xqPool) {
    if (!process.env.DATABASE_URL) throw new Error("DB_NOT_CONFIGURED")
    globals.__xqPool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 })
  }
  return globals.__xqPool
}

// Schema overview
// xq_players  one row per player (Pi account or guest) with win/loss/draw totals
// xq_sessions hashed bearer tokens, many per player so several devices can sign in
// xq_rooms    open (public) rooms: up to two occupants + a pointer to the room's current game
// xq_games    one row per match: seats, FEN, SAN move list, repetition counts,
//                both clocks, draw/rematch offers, result and last-seen heartbeats
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS xq_players (
    id text PRIMARY KEY,
    pi_uid text UNIQUE,
    name text NOT NULL,
    wins int NOT NULL DEFAULT 0,
    losses int NOT NULL DEFAULT 0,
    draws int NOT NULL DEFAULT 0,
    created_at bigint NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS xq_sessions (
    token_hash text PRIMARY KEY,
    player_id text NOT NULL,
    created_at bigint NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS xq_sessions_player_idx ON xq_sessions (player_id)`,
  `CREATE TABLE IF NOT EXISTS xq_games (
    id text PRIMARY KEY,
    code text UNIQUE,
    mode text NOT NULL,
    status text NOT NULL,
    red_id text,
    black_id text,
    red_name text,
    black_name text,
    fen text NOT NULL,
    moves jsonb NOT NULL DEFAULT '[]'::jsonb,
    reps jsonb NOT NULL DEFAULT '{}'::jsonb,
    time_ms bigint NOT NULL,
    red_ms bigint NOT NULL,
    black_ms bigint NOT NULL,
    turn_started_at bigint NOT NULL DEFAULT 0,
    result text,
    reason text,
    draw_offer_by text,
    rematch_offer_by text,
    rematch_game_id text,
    red_seen bigint NOT NULL DEFAULT 0,
    black_seen bigint NOT NULL DEFAULT 0,
    created_at bigint NOT NULL,
    finished_at bigint
  )`,
  `CREATE INDEX IF NOT EXISTS xq_games_red_idx ON xq_games (red_id, status)`,
  `CREATE INDEX IF NOT EXISTS xq_games_black_idx ON xq_games (black_id, status)`,
  `CREATE INDEX IF NOT EXISTS xq_games_queue_idx ON xq_games (status, mode, time_ms)`,
  `CREATE TABLE IF NOT EXISTS xq_rooms (
    id text PRIMARY KEY,
    time_ms bigint NOT NULL,
    game_id text NOT NULL,
    p1_id text,
    p1_name text,
    p1_seen bigint NOT NULL DEFAULT 0,
    p2_id text,
    p2_name text,
    p2_seen bigint NOT NULL DEFAULT 0,
    created_at bigint NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS xq_rooms_game_idx ON xq_rooms (game_id)`,
  `CREATE INDEX IF NOT EXISTS xq_rooms_p1_idx ON xq_rooms (p1_id)`,
  `CREATE INDEX IF NOT EXISTS xq_rooms_p2_idx ON xq_rooms (p2_id)`,
  `CREATE TABLE IF NOT EXISTS xq_room_messages (
    id bigserial PRIMARY KEY,
    room_id text NOT NULL REFERENCES xq_rooms(id) ON DELETE CASCADE,
    player_id text NOT NULL,
    player_name text NOT NULL,
    message text NOT NULL CHECK (char_length(message) <= 500),
    created_at bigint NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS xq_room_messages_room_idx ON xq_room_messages (room_id, id)`,
]

export function ensureSchema(): Promise<void> {
  if (!globals.__xqSchema) {
    globals.__xqSchema = (async () => {
      const pool = getPool()
      for (const statement of SCHEMA) await pool.query(statement)
    })().catch((error) => {
      globals.__xqSchema = undefined
      throw error
    })
  }
  return globals.__xqSchema
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<QueryResult<T>> {
  await ensureSchema()
  return getPool().query<T>(text, params)
}

export async function withTx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  await ensureSchema()
  const client = await getPool().connect()
  try {
    await client.query("BEGIN")
    const result = await fn(client)
    await client.query("COMMIT")
    return result
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {})
    throw error
  } finally {
    client.release()
  }
}
