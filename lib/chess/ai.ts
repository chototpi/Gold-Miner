import { applyMove, isInCheck, legalMoves, type Move, type Position } from "./engine"

/**
 * Small alpha-beta chess engine used for "play vs computer".
 * Pure functions on the shared engine types, so it runs the same in a Web Worker or on the main thread.
 */

export type Level = "easy" | "medium" | "hard"

export const LEVELS: { id: Level; label: string; hint: string }[] = [
  { id: "easy", label: "Easy", hint: "Makes mistakes" },
  { id: "medium", label: "Medium", hint: "Solid club player" },
  { id: "hard", label: "Hard", hint: "Thinks several moves ahead" },
]

interface LevelConfig {
  maxDepth: number
  timeMs: number
  /** random jitter (centipawns) added to leaf evaluations so games do not repeat */
  noise: number
}

const CONFIG: Record<Exclude<Level, "easy">, LevelConfig> = {
  medium: { maxDepth: 3, timeMs: 1200, noise: 8 },
  hard: { maxDepth: 5, timeMs: 3000, noise: 3 },
}

const MATE = 100_000
const VALUE: Record<string, number> = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 }

// Piece-square tables from White's point of view (index 0 = a8, like the engine's squares).
// Black uses the vertically mirrored square (sq ^ 56).
const PST: Record<string, number[]> = {
  p: [
    0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0,
  ],
  n: [
    -50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15,
    20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50,
  ],
  b: [
    -20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10,
    5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10,
    -10, -10, -10, -10, -10, -20,
  ],
  r: [
    0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0,
    0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0,
  ],
  q: [
    -20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0,
    -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10,
    -10, -20,
  ],
  k: [
    -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40,
    -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20,
    -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20,
  ],
}
const KING_END = [
  -50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30,
  -10, 30, 40, 40, 30, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -30, 0, 0,
  0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50,
]

/** Static evaluation in centipawns from the point of view of the side to move. */
function evaluate(pos: Position, noise: number): number {
  let material = 0
  for (const p of pos.board) {
    if (p && p.toLowerCase() !== "k" && p.toLowerCase() !== "p") material += VALUE[p.toLowerCase()]
  }
  const endgame = material < 2600

  let score = 0
  for (let sq = 0; sq < 64; sq++) {
    const p = pos.board[sq]
    if (!p) continue
    const type = p.toLowerCase()
    const white = p === p.toUpperCase()
    const idx = white ? sq : sq ^ 56
    const table = type === "k" && endgame ? KING_END : PST[type]
    const v = VALUE[type] + table[idx]
    score += white ? v : -v
  }
  const stm = pos.turn === "w" ? score : -score
  return noise ? stm + Math.floor(Math.random() * noise) : stm
}

function orderMoves(moves: Move[]): Move[] {
  const keyed = moves.map((m) => {
    let k = 0
    if (m.captured) k += 10 * VALUE[m.captured.toLowerCase()] - VALUE[m.piece.toLowerCase()] / 10 + 1000
    if (m.promotion) k += 800
    return { m, k }
  })
  keyed.sort((a, b) => b.k - a.k)
  return keyed.map((x) => x.m)
}

class TimeUp extends Error {}

interface Ctx {
  noise: number
  deadline: number
  nodes: number
  checkTime: boolean
}

function tick(ctx: Ctx) {
  if (++ctx.nodes % 256 === 0 && ctx.checkTime && Date.now() > ctx.deadline) throw new TimeUp()
}

function quiesce(pos: Position, alpha: number, beta: number, qdepth: number, ctx: Ctx): number {
  tick(ctx)
  const stand = evaluate(pos, ctx.noise)
  if (qdepth <= 0) return stand
  if (stand >= beta) return stand
  if (stand > alpha) alpha = stand
  const tactical = legalMoves(pos).filter((m) => m.captured || m.promotion)
  for (const m of orderMoves(tactical)) {
    const score = -quiesce(applyMove(pos, m), -beta, -alpha, qdepth - 1, ctx)
    if (score >= beta) return score
    if (score > alpha) alpha = score
  }
  return alpha
}

function negamax(pos: Position, depth: number, alpha: number, beta: number, ply: number, ctx: Ctx): number {
  tick(ctx)
  if (pos.halfmove >= 100) return 0
  if (depth <= 0) {
    if (ply < 12 && isInCheck(pos)) depth = 1 // do not stop the search in the middle of a check
    else return quiesce(pos, alpha, beta, 6, ctx)
  }
  const moves = legalMoves(pos)
  if (moves.length === 0) return isInCheck(pos) ? -MATE + ply : 0
  let best = -Infinity
  for (const m of orderMoves(moves)) {
    const score = -negamax(applyMove(pos, m), depth - 1, -beta, -alpha, ply + 1, ctx)
    if (score > best) best = score
    if (score > alpha) alpha = score
    if (alpha >= beta) break
  }
  return best
}

/** Picks the computer's move for the side to move. Returns null when there is no legal move. */
export function chooseMove(pos: Position, level: Level): Move | null {
  const root = legalMoves(pos)
  if (root.length === 0) return null
  if (root.length === 1) return root[0]

  if (level === "easy") return chooseEasy(pos, root)

  const cfg = CONFIG[level]
  const ctx: Ctx = { noise: cfg.noise, deadline: Date.now() + cfg.timeMs, nodes: 0, checkTime: false }
  let ordered = orderMoves(root)
  let best = ordered[0]

  for (let depth = 1; depth <= cfg.maxDepth; depth++) {
    ctx.checkTime = depth > 1 // always finish the first iteration so there is a legal answer
    let iterBest: Move | null = null
    let alpha = -Infinity
    try {
      for (const m of ordered) {
        const score = -negamax(applyMove(pos, m), depth - 1, -Infinity, -alpha, 1, ctx)
        if (score > alpha) {
          alpha = score
          iterBest = m
        }
      }
    } catch (e) {
      if (e instanceof TimeUp) break
      throw e
    }
    if (iterBest) {
      best = iterBest
      ordered = [iterBest, ...ordered.filter((m) => m !== iterBest)]
      if (alpha > MATE - 100) break // forced mate found
    }
    if (Date.now() > ctx.deadline) break
  }
  return best
}

/** Easy: looks one move ahead, often plays a "good enough" or even random move. */
function chooseEasy(pos: Position, root: Move[]): Move {
  if (Math.random() < 0.25) return root[Math.floor(Math.random() * root.length)]
  const ctx: Ctx = { noise: 0, deadline: Infinity, nodes: 0, checkTime: false }
  const scored = root.map((m) => ({ m, score: -negamax(applyMove(pos, m), 0, -Infinity, Infinity, 1, ctx) }))
  const top = Math.max(...scored.map((s) => s.score))
  const decent = scored.filter((s) => s.score >= top - 90)
  return decent[Math.floor(Math.random() * decent.length)].m
}
