/**
 * Xiangqi (Chinese chess) rules engine.
 *
 * Board: 9 files x 10 ranks, 90 squares, sq = row * 9 + col, row 0 = Black's back rank (top of the screen).
 * Pieces (FEN letters): K general, A advisor, B elephant, N horse, R chariot, C cannon, P soldier.
 * Uppercase = Red (moves first, color "w"), lowercase = Black (color "b").
 */

export type Color = "w" | "b"

export const COLS = 9
export const ROWS = 10
export const SQUARES = COLS * ROWS

export interface Position {
  board: string[]
  turn: Color
  /** plies since the last capture (60-move rule = 120 plies) */
  halfmove: number
  fullmove: number
}

export interface Move {
  from: number
  to: number
  piece: string
  captured: string
}

export type GameResult = "1-0" | "0-1" | "1/2-1/2"
export type EndReason =
  | "checkmate"
  | "stalemate"
  | "insufficient"
  | "fifty"
  | "repetition"
  | "resign"
  | "timeout"
  | "agreement"
  | "left"

export interface Outcome {
  result: GameResult
  reason: EndReason
}

export const START_FEN = "rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1"

const ORTH = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
]
const DIAG = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
]
const HORSE = [
  [-2, -1],
  [-2, 1],
  [-1, -2],
  [-1, 2],
  [1, -2],
  [1, 2],
  [2, -1],
  [2, 1],
]

export const colorOf = (piece: string): Color => (piece === piece.toUpperCase() ? "w" : "b")
export const rowOf = (sq: number) => Math.floor(sq / COLS)
export const colOf = (sq: number) => sq % COLS
/** e.g. "e0" = Red general's starting square (files a-i from Red's left, ranks 0-9 from Red's side) */
export const sqName = (sq: number) => "abcdefghi"[colOf(sq)] + (9 - rowOf(sq))
export const nameToSq = (name: string) => (9 - Number(name[1])) * COLS + "abcdefghi".indexOf(name[0])

const inBoard = (r: number, c: number) => r >= 0 && r < ROWS && c >= 0 && c < COLS
const inPalace = (color: Color, r: number, c: number) =>
  c >= 3 && c <= 5 && (color === "w" ? r >= 7 && r <= 9 : r >= 0 && r <= 2)
/** soldiers (and only soldiers) gain sideways moves once they cross the river */
const crossedRiver = (color: Color, r: number) => (color === "w" ? r <= 4 : r >= 5)

export function fromFen(fen: string): Position {
  const [placement, turn = "w", , , half = "0", full = "1"] = fen.trim().split(/\s+/)
  const board: string[] = []
  for (const rank of placement.split("/")) {
    for (const ch of rank) {
      if (/\d/.test(ch)) for (let i = 0; i < Number(ch); i++) board.push("")
      else board.push(ch)
    }
  }
  return { board, turn: turn === "b" ? "b" : "w", halfmove: Number(half) || 0, fullmove: Number(full) || 1 }
}

export function toFen(pos: Position): string {
  const ranks: string[] = []
  for (let r = 0; r < ROWS; r++) {
    let out = ""
    let empty = 0
    for (let c = 0; c < COLS; c++) {
      const p = pos.board[r * COLS + c]
      if (!p) empty++
      else {
        if (empty) out += empty
        empty = 0
        out += p
      }
    }
    if (empty) out += empty
    ranks.push(out)
  }
  return `${ranks.join("/")} ${pos.turn} - - ${pos.halfmove} ${pos.fullmove}`
}

/** Is `color`'s general attacked (including the "flying general" face-to-face rule)? */
export function isInCheckBoard(board: string[], color: Color): boolean {
  const ksq = board.indexOf(color === "w" ? "K" : "k")
  if (ksq < 0) return true
  const kr = rowOf(ksq)
  const kc = colOf(ksq)
  const enemy = (p: string, type: string) => p === (color === "w" ? type.toLowerCase() : type.toUpperCase())

  // chariots, cannons and the opposing general along files and ranks
  for (const [dr, dc] of ORTH) {
    let r = kr + dr
    let c = kc + dc
    let screens = 0
    while (inBoard(r, c)) {
      const p = board[r * COLS + c]
      if (p) {
        if (screens === 0) {
          if (enemy(p, "R")) return true
          if (dc === 0 && enemy(p, "K")) return true
          screens = 1
        } else {
          if (enemy(p, "C")) return true
          break
        }
      }
      r += dr
      c += dc
    }
  }

  // horses (the leg next to the horse must be empty)
  for (const [dr, dc] of HORSE) {
    const hr = kr + dr
    const hc = kc + dc
    if (!inBoard(hr, hc) || !enemy(board[hr * COLS + hc], "N")) continue
    const legR = hr + (Math.abs(dr) === 2 ? -dr / 2 : 0)
    const legC = hc + (Math.abs(dc) === 2 ? -dc / 2 : 0)
    if (!board[legR * COLS + legC]) return true
  }

  // soldiers: one step forward, or sideways after crossing the river
  const enemyColor: Color = color === "w" ? "b" : "w"
  const fwd = enemyColor === "w" ? -1 : 1
  const behind = kr - fwd
  if (inBoard(behind, kc) && enemy(board[behind * COLS + kc], "P")) return true
  for (const dc of [-1, 1]) {
    const c = kc + dc
    if (inBoard(kr, c) && enemy(board[kr * COLS + c], "P") && crossedRiver(enemyColor, kr)) return true
  }
  return false
}

export const isInCheck = (pos: Position, color: Color = pos.turn) => isInCheckBoard(pos.board, color)

function pseudoMoves(board: string[], color: Color): Move[] {
  const moves: Move[] = []
  const add = (from: number, r: number, c: number) => {
    const to = r * COLS + c
    const target = board[to]
    if (target && colorOf(target) === color) return
    moves.push({ from, to, piece: board[from], captured: target })
  }

  for (let sq = 0; sq < SQUARES; sq++) {
    const p = board[sq]
    if (!p || colorOf(p) !== color) continue
    const r = rowOf(sq)
    const c = colOf(sq)
    switch (p.toLowerCase()) {
      case "k":
        for (const [dr, dc] of ORTH) if (inPalace(color, r + dr, c + dc)) add(sq, r + dr, c + dc)
        break
      case "a":
        for (const [dr, dc] of DIAG) if (inPalace(color, r + dr, c + dc)) add(sq, r + dr, c + dc)
        break
      case "b":
        for (const [dr, dc] of DIAG) {
          const nr = r + 2 * dr
          const nc = c + 2 * dc
          if (!inBoard(nr, nc)) continue
          if (color === "w" ? nr < 5 : nr > 4) continue // cannot cross the river
          if (board[(r + dr) * COLS + c + dc]) continue // blocked elephant eye
          add(sq, nr, nc)
        }
        break
      case "n":
        for (const [dr, dc] of HORSE) {
          const nr = r + dr
          const nc = c + dc
          if (!inBoard(nr, nc)) continue
          const legR = r + (Math.abs(dr) === 2 ? dr / 2 : 0)
          const legC = c + (Math.abs(dc) === 2 ? dc / 2 : 0)
          if (board[legR * COLS + legC]) continue // hobbled horse
          add(sq, nr, nc)
        }
        break
      case "r":
        for (const [dr, dc] of ORTH) {
          let nr = r + dr
          let nc = c + dc
          while (inBoard(nr, nc)) {
            const target = board[nr * COLS + nc]
            if (target) {
              if (colorOf(target) !== color) add(sq, nr, nc)
              break
            }
            add(sq, nr, nc)
            nr += dr
            nc += dc
          }
        }
        break
      case "c":
        for (const [dr, dc] of ORTH) {
          let nr = r + dr
          let nc = c + dc
          while (inBoard(nr, nc) && !board[nr * COLS + nc]) {
            add(sq, nr, nc)
            nr += dr
            nc += dc
          }
          // jump exactly one screen piece to capture
          nr += dr
          nc += dc
          while (inBoard(nr, nc)) {
            const target = board[nr * COLS + nc]
            if (target) {
              if (colorOf(target) !== color) add(sq, nr, nc)
              break
            }
            nr += dr
            nc += dc
          }
        }
        break
      case "p": {
        const fwd = color === "w" ? -1 : 1
        if (inBoard(r + fwd, c)) add(sq, r + fwd, c)
        if (crossedRiver(color, r)) {
          if (inBoard(r, c - 1)) add(sq, r, c - 1)
          if (inBoard(r, c + 1)) add(sq, r, c + 1)
        }
        break
      }
    }
  }
  return moves
}

export function applyMove(pos: Position, m: Move): Position {
  const board = pos.board.slice()
  board[m.to] = m.piece
  board[m.from] = ""
  return {
    board,
    turn: pos.turn === "w" ? "b" : "w",
    halfmove: m.captured ? 0 : pos.halfmove + 1,
    fullmove: pos.turn === "b" ? pos.fullmove + 1 : pos.fullmove,
  }
}

export function legalMoves(pos: Position): Move[] {
  const color = pos.turn
  return pseudoMoves(pos.board, color).filter((m) => {
    const board = pos.board.slice()
    board[m.to] = m.piece
    board[m.from] = ""
    return !isInCheckBoard(board, color)
  })
}

export function findLegalMove(pos: Position, from: number, to: number): Move | null {
  return legalMoves(pos).find((m) => m.from === from && m.to === to) ?? null
}

const NOTATION_LETTER: Record<string, string> = { K: "K", A: "A", B: "E", N: "H", R: "R", C: "C", P: "P" }

/**
 * WXF-style notation, e.g. "C2=5" (cannon on file 2 moves horizontally to file 5),
 * "H2+3" (horse advances to file 3), "R1+4" (chariot advances 4 ranks), "+R=4" (front chariot ...).
 * Files are numbered 1-9 from each player's right to left.
 */
export function moveToSan(pos: Position, m: Move): string {
  const color = colorOf(m.piece)
  const type = m.piece.toUpperCase()
  const letter = NOTATION_LETTER[type]
  const fileNo = (col: number) => (color === "w" ? 9 - col : col + 1)
  const fr = rowOf(m.from)
  const fc = colOf(m.from)
  const tr = rowOf(m.to)
  const tc = colOf(m.to)

  // other identical pieces on the same file make the starting file ambiguous
  const sameFile: number[] = []
  for (let r = 0; r < ROWS; r++) if (pos.board[r * COLS + fc] === m.piece) sameFile.push(r)
  let prefix = letter + fileNo(fc)
  if (sameFile.length > 1) {
    const ordered = color === "w" ? [...sameFile].sort((a, b) => a - b) : [...sameFile].sort((a, b) => b - a) // front first
    const idx = ordered.indexOf(fr)
    const mark = idx === 0 ? "+" : idx === ordered.length - 1 ? "-" : String(idx + 1)
    prefix = mark + letter
  }

  if (tr === fr) return `${prefix}=${fileNo(tc)}`
  const advance = color === "w" ? tr < fr : tr > fr
  const sign = advance ? "+" : "-"
  const straight = type === "N" || type === "A" || type === "B" ? fileNo(tc) : Math.abs(tr - fr)
  return `${prefix}${sign}${straight}`
}

export function hasMatingMaterial(board: string[], color: Color): boolean {
  return board.some((p) => p && colorOf(p) === color && "rncp".includes(p.toLowerCase()))
}

export const insufficientMaterial = (board: string[]) =>
  !hasMatingMaterial(board, "w") && !hasMatingMaterial(board, "b")

export function positionKey(pos: Position): string {
  return `${pos.board.map((p) => p || ".").join("")} ${pos.turn}`
}

/**
 * Game result for the side to move, or null while the game goes on.
 * Xiangqi rules: a player with no legal move LOSES (checkmate or stalemate).
 * Draws: threefold repetition, 60 moves without a capture, or no attacking material left.
 */
export function evaluate(pos: Position, repetitions: Record<string, number>): Outcome | null {
  if (legalMoves(pos).length === 0) {
    return { result: pos.turn === "w" ? "0-1" : "1-0", reason: isInCheck(pos) ? "checkmate" : "stalemate" }
  }
  if (insufficientMaterial(pos.board)) return { result: "1/2-1/2", reason: "insufficient" }
  if ((repetitions[positionKey(pos)] ?? 0) >= 3) return { result: "1/2-1/2", reason: "repetition" }
  if (pos.halfmove >= 120) return { result: "1/2-1/2", reason: "fifty" }
  return null
}

export const PIECE_NAMES: Record<string, string> = {
  k: "general",
  a: "advisor",
  b: "elephant",
  n: "horse",
  r: "chariot",
  c: "cannon",
  p: "soldier",
}

/** Traditional Chinese characters for the discs: Red / Black */
export const PIECE_CHARS: Record<string, string> = {
  K: "帥",
  A: "仕",
  B: "相",
  N: "傌",
  R: "俥",
  C: "炮",
  P: "兵",
  k: "將",
  a: "士",
  b: "象",
  n: "馬",
  r: "車",
  c: "砲",
  p: "卒",
}
