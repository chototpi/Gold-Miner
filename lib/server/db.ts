import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg"

const globals = globalThis as unknown as { __chessPool?: Pool; __chessSchema?: Promise<void> }

export function getPool(): Pool {
  if (!globals.__chessPool) {
    if (!process.env.DATABASE_URL) throw new Error("DB_NOT_CONFIGURED")
    globals.__chessPool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 })
  }
  return globals.__chessPool
}

// Schema overview
// chess_players  one row per player (Pi account or guest) with win/loss/draw totals
// chess_sessions hashed bearer tokens, many per player so several devices can sign in
// chess_rooms    open (public) rooms: up to two occupants + a pointer to the room's current game
// chess_games    one row per match: seats, FEN, SAN move list, repetition counts,
//                both clocks, draw/rematch offers, result and last-seen heartbeats
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS chess_players (
    id text PRIMARY KEY,
    pi_uid text UNIQUE,
    name text NOT NULL,
    wins int NOT NULL DEFAULT 0,
    losses int NOT NULL DEFAULT 0,
    draws int NOT NULL DEFAULT 0,
    created_at bigint NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS chess_sessions (
    token_hash text PRIMARY KEY,
    player_id text NOT NULL,
    created_at bigint NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS chess_sessions_player_idx ON chess_sessions (player_id)`,
  `CREATE TABLE IF NOT EXISTS chess_games (
    id text PRIMARY KEY,
    code text UNIQUE,
    mode text NOT NULL,
    status text NOT NULL,
    white_id text,
    black_id text,
    white_name text,
    black_name text,
    fen text NOT NULL,
    moves jsonb NOT NULL DEFAULT '[]'::jsonb,
    reps jsonb NOT NULL DEFAULT '{}'::jsonb,
    time_ms bigint NOT NULL,
    white_ms bigint NOT NULL,
    black_ms bigint NOT NULL,
    turn_started_at bigint NOT NULL DEFAULT 0,
    result text,
    reason text,
    draw_offer_by text,
    rematch_offer_by text,
    rematch_game_id text,
    white_seen bigint NOT NULL DEFAULT 0,
    black_seen bigint NOT NULL DEFAULT 0,
    created_at bigint NOT NULL,
    finished_at bigint
  )`,
  `CREATE INDEX IF NOT EXISTS chess_games_white_idx ON chess_games (white_id, status)`,
  `CREATE INDEX IF NOT EXISTS chess_games_black_idx ON chess_games (black_id, status)`,
  `CREATE INDEX IF NOT EXISTS chess_games_queue_idx ON chess_games (status, mode, time_ms)`,
  `CREATE TABLE IF NOT EXISTS chess_rooms (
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
  `CREATE INDEX IF NOT EXISTS chess_rooms_game_idx ON chess_rooms (game_id)`,
  `CREATE INDEX IF NOT EXISTS chess_rooms_p1_idx ON chess_rooms (p1_id)`,
  `CREATE INDEX IF NOT EXISTS chess_rooms_p2_idx ON chess_rooms (p2_id)`,
  `CREATE TABLE IF NOT EXISTS chess_room_messages (
    id bigserial PRIMARY KEY,
    room_id text NOT NULL REFERENCES chess_rooms(id) ON DELETE CASCADE,
    player_id text NOT NULL,
    player_name text NOT NULL,
    message text NOT NULL CHECK (char_length(message) <= 500),
    created_at bigint NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS chess_room_messages_room_idx ON chess_room_messages (room_id, id)`,
]

export function ensureSchema(): Promise<void> {
  if (!globals.__chessSchema) {
    globals.__chessSchema = (async () => {
      const pool = getPool()
      for (const statement of SCHEMA) await pool.query(statement)
    })().catch((error) => {
      globals.__chessSchema = undefined
      throw error
    })
  }
  return globals.__chessSchema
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
