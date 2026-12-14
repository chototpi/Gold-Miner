import { applyMove, colOf, isInCheck, legalMoves, rowOf, type Move, type Position } from "./engine"

/**
 * Small alpha-beta Xiangqi engine used for "Pioneer vs Computer".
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
  medium: { maxDepth: 3, timeMs: 1200, noise: 6 },
  hard: { maxDepth: 6, timeMs: 3000, noise: 2 },
}

const MATE = 100_000
const VALUE: Record<string, number> = { k: 0, a: 200, b: 200, n: 400, c: 450, r: 900, p: 100 }

/** Extra value for pieces by position (from the owner's point of view). */
function positional(type: string, r: number, c: number, red: boolean): number {
  const advance = red ? 9 - r : r // 0 = own back rank, 9 = enemy back rank
  const center = 4 - Math.abs(c - 4) // 0 at the edge, 4 on the central file
  switch (type) {
    case "p":
      // soldiers are worth much more once across the river and close to the palace
      return (advance >= 5 ? 100 + (advance - 5) * 12 + center * 6 : 0)
    case "n":
      return center * 7 + Math.min(advance, 7) * 3
    case "c":
      return center * 5 + (advance >= 2 && advance <= 7 ? 12 : 0)
    case "r":
      return Math.min(advance, 8) * 4 + center * 2
    case "a":
    case "b":
      return 0
    default:
      return 0
  }
}

/** Static evaluation in centipawns from the point of view of the side to move. */
function evaluate(pos: Position, noise: number): number {
  let score = 0
  for (let sq = 0; sq < pos.board.length; sq++) {
    const p = pos.board[sq]
    if (!p) continue
    const type = p.toLowerCase()
    const red = p === p.toUpperCase()
    const v = VALUE[type] + positional(type, rowOf(sq), colOf(sq), red)
    score += red ? v : -v
  }
  const stm = pos.turn === "w" ? score : -score
  return noise ? stm + Math.floor(Math.random() * noise) : stm
}

function orderMoves(moves: Move[]): Move[] {
  const keyed = moves.map((m) => {
    let k = 0
    if (m.captured) k += 10 * VALUE[m.captured.toLowerCase()] - VALUE[m.piece.toLowerCase()] / 10 + 1000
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
  const captures = legalMoves(pos).filter((m) => m.captured)
  for (const m of orderMoves(captures)) {
    const score = -quiesce(applyMove(pos, m), -beta, -alpha, qdepth - 1, ctx)
    if (score >= beta) return score
    if (score > alpha) alpha = score
  }
  return alpha
}

function negamax(pos: Position, depth: number, alpha: number, beta: number, ply: number, ctx: Ctx): number {
  tick(ctx)
  if (pos.halfmove >= 120) return 0
  if (depth <= 0) {
    if (ply < 14 && isInCheck(pos)) depth = 1 // do not stop the search in the middle of a check
    else return quiesce(pos, alpha, beta, 4, ctx)
  }
  const moves = legalMoves(pos)
  // in Xiangqi having no legal move is a loss (checkmate or stalemate)
  if (moves.length === 0) return -MATE + ply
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
      if (alpha > MATE - 100) break // forced win found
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
