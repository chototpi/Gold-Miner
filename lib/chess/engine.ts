export type Color = "w" | "b"
export type Promotion = "q" | "r" | "b" | "n"
export type MoveKind = "normal" | "double" | "ep" | "castle-k" | "castle-q"

export interface Position {
  board: string[]
  turn: Color
  castling: string
  ep: number
  halfmove: number
  fullmove: number
}

export interface Move {
  from: number
  to: number
  piece: string
  captured: string
  promotion?: Promotion
  kind: MoveKind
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

export const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"

const KNIGHT = [
  [-2, -1],
  [-2, 1],
  [-1, -2],
  [-1, 2],
  [1, -2],
  [1, 2],
  [2, -1],
  [2, 1],
]
const KING = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, -1],
  [1, 0],
  [1, 1],
]
const DIAG = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
]
const ORTH = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
]
const PROMOTIONS: Promotion[] = ["q", "r", "b", "n"]

export const colorOf = (piece: string): Color => (piece === piece.toUpperCase() ? "w" : "b")
export const sqName = (sq: number) => "abcdefgh"[sq & 7] + (8 - (sq >> 3))
export const nameToSq = (name: string) => (8 - Number(name[1])) * 8 + "abcdefgh".indexOf(name[0])
const inside = (r: number, c: number) => r >= 0 && r < 8 && c >= 0 && c < 8

export function fromFen(fen: string): Position {
  const [placement, turn, castling, ep, half, full] = fen.split(" ")
  const board: string[] = []
  for (const ch of placement) {
    if (ch === "/") continue
    if (/\d/.test(ch)) for (let i = 0; i < Number(ch); i++) board.push("")
    else board.push(ch)
  }
  return {
    board,
    turn: turn === "b" ? "b" : "w",
    castling: castling === "-" ? "" : castling,
    ep: ep === "-" ? -1 : nameToSq(ep),
    halfmove: Number(half) || 0,
    fullmove: Number(full) || 1,
  }
}

export function toFen(pos: Position): string {
  const rows: string[] = []
  for (let r = 0; r < 8; r++) {
    let row = ""
    let empty = 0
    for (let c = 0; c < 8; c++) {
      const p = pos.board[r * 8 + c]
      if (!p) empty++
      else {
        if (empty) row += empty
        empty = 0
        row += p
      }
    }
    if (empty) row += empty
    rows.push(row)
  }
  return `${rows.join("/")} ${pos.turn} ${pos.castling || "-"} ${pos.ep < 0 ? "-" : sqName(pos.ep)} ${pos.halfmove} ${pos.fullmove}`
}

export function isAttacked(board: string[], sq: number, by: Color): boolean {
  const r = sq >> 3
  const c = sq & 7
  const mine = (ch: string) => (by === "w" ? ch : ch.toLowerCase())
  const pr = by === "w" ? r + 1 : r - 1
  for (const dc of [-1, 1]) {
    if (inside(pr, c + dc) && board[pr * 8 + c + dc] === mine("P")) return true
  }
  for (const [dr, dc] of KNIGHT) {
    if (inside(r + dr, c + dc) && board[(r + dr) * 8 + c + dc] === mine("N")) return true
  }
  for (const [dr, dc] of KING) {
    if (inside(r + dr, c + dc) && board[(r + dr) * 8 + c + dc] === mine("K")) return true
  }
  const slide = (dirs: number[][], a: string, b: string) => {
    for (const [dr, dc] of dirs) {
      let nr = r + dr
      let nc = c + dc
      while (inside(nr, nc)) {
        const p = board[nr * 8 + nc]
        if (p) {
          if (p === mine(a) || p === mine(b)) return true
          break
        }
        nr += dr
        nc += dc
      }
    }
    return false
  }
  return slide(ORTH, "R", "Q") || slide(DIAG, "B", "Q")
}

export function isInCheck(pos: Position, color: Color = pos.turn): boolean {
  const king = pos.board.indexOf(color === "w" ? "K" : "k")
  if (king < 0) return false
  return isAttacked(pos.board, king, color === "w" ? "b" : "w")
}

function pseudoMoves(pos: Position): Move[] {
  const { board, turn: us } = pos
  const them: Color = us === "w" ? "b" : "w"
  const moves: Move[] = []

  const push = (from: number, to: number, kind: MoveKind = "normal", promotion?: Promotion) => {
    const captured = kind === "ep" ? (us === "w" ? "p" : "P") : board[to]
    moves.push({ from, to, piece: board[from], captured, kind, promotion })
  }

  for (let sq = 0; sq < 64; sq++) {
    const piece = board[sq]
    if (!piece || colorOf(piece) !== us) continue
    const type = piece.toLowerCase()
    const r = sq >> 3
    const c = sq & 7

    if (type === "p") {
      const dir = us === "w" ? -1 : 1
      const startRow = us === "w" ? 6 : 1
      const promoRow = us === "w" ? 0 : 7
      const nr = r + dir
      if (nr < 0 || nr > 7) continue
      const addPawn = (to: number, kind: MoveKind) => {
        if (nr === promoRow) for (const p of PROMOTIONS) push(sq, to, kind, p)
        else push(sq, to, kind)
      }
      if (!board[nr * 8 + c]) {
        addPawn(nr * 8 + c, "normal")
        if (r === startRow && !board[(r + 2 * dir) * 8 + c]) push(sq, (r + 2 * dir) * 8 + c, "double")
      }
      for (const dc of [-1, 1]) {
        const nc = c + dc
        if (nc < 0 || nc > 7) continue
        const to = nr * 8 + nc
        if (board[to] && colorOf(board[to]) === them) addPawn(to, "normal")
        else if (!board[to] && to === pos.ep) push(sq, to, "ep")
      }
      continue
    }

    if (type === "n" || type === "k") {
      for (const [dr, dc] of type === "n" ? KNIGHT : KING) {
        const nr = r + dr
        const nc = c + dc
        if (!inside(nr, nc)) continue
        const to = nr * 8 + nc
        if (!board[to] || colorOf(board[to]) === them) push(sq, to)
      }
      continue
    }

    const dirs = type === "b" ? DIAG : type === "r" ? ORTH : [...DIAG, ...ORTH]
    for (const [dr, dc] of dirs) {
      let nr = r + dr
      let nc = c + dc
      while (inside(nr, nc)) {
        const to = nr * 8 + nc
        if (board[to]) {
          if (colorOf(board[to]) === them) push(sq, to)
          break
        }
        push(sq, to)
        nr += dr
        nc += dc
      }
    }
  }

  const rank = us === "w" ? 56 : 0
  const king = us === "w" ? "K" : "k"
  const rook = us === "w" ? "R" : "r"
  const kingSq = rank + 4
  if (board[kingSq] === king && !isAttacked(board, kingSq, them)) {
    const canK = pos.castling.includes(us === "w" ? "K" : "k")
    const canQ = pos.castling.includes(us === "w" ? "Q" : "q")
    if (
      canK &&
      !board[rank + 5] &&
      !board[rank + 6] &&
      board[rank + 7] === rook &&
      !isAttacked(board, rank + 5, them) &&
      !isAttacked(board, rank + 6, them)
    ) {
      push(kingSq, rank + 6, "castle-k")
    }
    if (
      canQ &&
      !board[rank + 3] &&
      !board[rank + 2] &&
      !board[rank + 1] &&
      board[rank] === rook &&
      !isAttacked(board, rank + 3, them) &&
      !isAttacked(board, rank + 2, them)
    ) {
      push(kingSq, rank + 2, "castle-q")
    }
  }

  return moves
}

export function applyMove(pos: Position, m: Move): Position {
  const board = pos.board.slice()
  const us = pos.turn
  const piece = board[m.from]
  board[m.from] = ""
  if (m.kind === "ep") board[(m.from >> 3) * 8 + (m.to & 7)] = ""
  board[m.to] = m.promotion ? (us === "w" ? m.promotion.toUpperCase() : m.promotion) : piece
  if (m.kind === "castle-k") {
    board[m.to - 1] = board[m.to + 1]
    board[m.to + 1] = ""
  } else if (m.kind === "castle-q") {
    board[m.to + 1] = board[m.to - 2]
    board[m.to - 2] = ""
  }

  let castling = pos.castling
  const strip = (chars: string) => {
    for (const ch of chars) castling = castling.replace(ch, "")
  }
  if (piece === "K") strip("KQ")
  if (piece === "k") strip("kq")
  for (const sq of [m.from, m.to]) {
    if (sq === 63) strip("K")
    if (sq === 56) strip("Q")
    if (sq === 7) strip("k")
    if (sq === 0) strip("q")
  }

  return {
    board,
    turn: us === "w" ? "b" : "w",
    castling,
    ep: m.kind === "double" ? (m.from + m.to) / 2 : -1,
    halfmove: piece.toLowerCase() === "p" || m.captured ? 0 : pos.halfmove + 1,
    fullmove: pos.fullmove + (us === "b" ? 1 : 0),
  }
}

export function legalMoves(pos: Position): Move[] {
  const us = pos.turn
  return pseudoMoves(pos).filter((m) => !isInCheck(applyMove(pos, m), us))
}

export function findLegalMove(pos: Position, from: number, to: number, promotion?: Promotion): Move | null {
  const candidates = legalMoves(pos).filter((m) => m.from === from && m.to === to)
  if (candidates.length === 0) return null
  if (candidates[0].promotion) return candidates.find((m) => m.promotion === promotion) ?? null
  return candidates[0]
}

export function moveToSan(pos: Position, m: Move, legal: Move[] = legalMoves(pos)): string {
  let san: string
  const type = m.piece.toLowerCase()
  if (m.kind === "castle-k") san = "O-O"
  else if (m.kind === "castle-q") san = "O-O-O"
  else {
    const capture = m.captured !== ""
    const dest = sqName(m.to)
    if (type === "p") {
      san = (capture ? sqName(m.from)[0] + "x" : "") + dest
      if (m.promotion) san += "=" + m.promotion.toUpperCase()
    } else {
      const others = legal.filter((o) => o.piece === m.piece && o.to === m.to && o.from !== m.from)
      let hint = ""
      if (others.length) {
        const sameFile = others.some((o) => (o.from & 7) === (m.from & 7))
        const sameRank = others.some((o) => o.from >> 3 === m.from >> 3)
        if (!sameFile) hint = sqName(m.from)[0]
        else if (!sameRank) hint = sqName(m.from)[1]
        else hint = sqName(m.from)
      }
      san = type.toUpperCase() + hint + (capture ? "x" : "") + dest
    }
  }
  const after = applyMove(pos, m)
  if (isInCheck(after)) san += legalMoves(after).length === 0 ? "#" : "+"
  return san
}

export function hasMatingMaterial(board: string[], color: Color): boolean {
  let minors = 0
  for (const p of board) {
    if (!p || colorOf(p) !== color) continue
    const t = p.toLowerCase()
    if (t === "p" || t === "r" || t === "q") return true
    if (t === "n" || t === "b") minors++
  }
  return minors >= 2
}

export function insufficientMaterial(board: string[]): boolean {
  const pieces: { type: string; square: number }[] = []
  for (let i = 0; i < 64; i++) {
    const p = board[i]
    if (p && p.toLowerCase() !== "k") pieces.push({ type: p.toLowerCase(), square: i })
  }
  if (pieces.length === 0) return true
  if (pieces.length === 1) return pieces[0].type === "n" || pieces[0].type === "b"
  if (pieces.every((p) => p.type === "b")) {
    const shade = (sq: number) => ((sq >> 3) + (sq & 7)) % 2
    return pieces.every((p) => shade(p.square) === shade(pieces[0].square))
  }
  return false
}

export function positionKey(pos: Position): string {
  const fen = toFen(pos).split(" ")
  const ep = pos.ep >= 0 && legalMoves(pos).some((m) => m.kind === "ep") ? fen[3] : "-"
  return `${fen[0]} ${fen[1]} ${fen[2]} ${ep}`
}

export function evaluate(pos: Position, repetitions: Record<string, number>): Outcome | null {
  const moves = legalMoves(pos)
  if (moves.length === 0) {
    if (isInCheck(pos)) return { result: pos.turn === "w" ? "0-1" : "1-0", reason: "checkmate" }
    return { result: "1/2-1/2", reason: "stalemate" }
  }
  if (insufficientMaterial(pos.board)) return { result: "1/2-1/2", reason: "insufficient" }
  if ((repetitions[positionKey(pos)] ?? 0) >= 3) return { result: "1/2-1/2", reason: "repetition" }
  if (pos.halfmove >= 100) return { result: "1/2-1/2", reason: "fifty" }
  return null
}

export const PIECE_NAMES: Record<string, string> = {
  p: "pawn",
  n: "knight",
  b: "bishop",
  r: "rook",
  q: "queen",
  k: "king",
}
