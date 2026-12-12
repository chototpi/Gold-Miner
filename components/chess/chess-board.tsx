"use client"

import { useMemo, useState } from "react"
import {
  PIECE_NAMES,
  colorOf,
  fromFen,
  legalMoves,
  sqName,
  type Color,
  type Promotion,
} from "@/lib/chess/engine"
import { cn } from "@/lib/utils"

// Use the solid glyph set for both sides so the shapes are identical,
// differing only in color: white = ivory + dark brown outline, black = black + gold outline.
const SOLID: Record<string, string> = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" }
const GLYPH: Record<Color, Record<string, string>> = {
  w: SOLID,
  b: SOLID,
}
const PROMOTION_CHOICES: Promotion[] = ["q", "r", "b", "n"]

// Pawns are drawn as SVG: many devices render the ♟ character as an emoji (always black),
// which made white and black pawns look identical.
function PawnIcon({ color }: { color: Color }) {
  const fill = color === "w" ? "#fffcf0" : "#141418"
  const stroke = color === "w" ? "#1e1208" : "#f0c85a"
  const shapes = (
    <>
      <circle cx="22.5" cy="12.5" r="6" />
      <rect x="15.5" y="19" width="14" height="3.5" rx="1.75" />
      <path d="M18.5 22 C18 28 16 31 14.5 35 L30.5 35 C29 31 27 28 26.5 22 Z" />
      <rect x="11.5" y="34.5" width="22" height="5" rx="2" />
    </>
  )
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 45 45"
      className="relative z-10 size-[7.28cqw] select-none drop-shadow-[0_1px_1px_rgba(0,0,0,0.5)]"
    >
      <g fill={stroke} stroke={stroke} strokeWidth="3.4" strokeLinejoin="round">
        {shapes}
      </g>
      <g fill={fill}>{shapes}</g>
    </svg>
  )
}

interface ChessBoardProps {
  fen: string
  seat: Color
  lastMove: { from: number; to: number } | null
  inCheck: boolean
  canMove: boolean
  onMove: (from: number, to: number, promotion?: Promotion) => void
}

export function ChessBoard({ fen, seat, lastMove, inCheck, canMove, onMove }: ChessBoardProps) {
  const position = useMemo(() => fromFen(fen), [fen])
  const legal = useMemo(() => legalMoves(position), [position])
  const [selection, setSelection] = useState<{ fen: string; square: number } | null>(null)
  const [promotion, setPromotion] = useState<{ fen: string; from: number; to: number } | null>(null)

  const selected = selection?.fen === fen ? selection.square : null
  const pendingPromotion = promotion?.fen === fen ? promotion : null
  const targets = useMemo(() => {
    const map = new Map<number, boolean>()
    if (selected == null) return map
    for (const m of legal) if (m.from === selected) map.set(m.to, m.captured !== "")
    return map
  }, [legal, selected])

  const kingSquare = inCheck ? position.board.indexOf(position.turn === "w" ? "K" : "k") : -1
  const flipped = seat === "b"

  function handleSquare(square: number) {
    if (!canMove) return
    if (selected != null && targets.has(square)) {
      const needsPromotion = legal.some((m) => m.from === selected && m.to === square && m.promotion)
      if (needsPromotion) setPromotion({ fen, from: selected, to: square })
      else onMove(selected, square)
      setSelection(null)
      return
    }
    const piece = position.board[square]
    if (piece && colorOf(piece) === seat && position.turn === seat) {
      setSelection(selected === square ? null : { fen, square })
    } else {
      setSelection(null)
    }
  }

  return (
    <div className="relative w-full rounded-md bg-board-frame p-2 shadow-[0_10px_30px_-8px_rgba(0,0,0,0.6)] sm:p-3">
      <div className="@container grid aspect-square w-full grid-cols-8 [grid-template-rows:repeat(8,minmax(0,1fr))] overflow-hidden rounded-sm" role="grid" aria-label="Chess board">
        {Array.from({ length: 64 }, (_, i) => {
          const square = flipped ? 63 - i : i
          const row = square >> 3
          const col = square & 7
          const dark = (row + col) % 2 === 1
          const piece = position.board[square]
          const isTarget = targets.has(square)
          const isCapture = targets.get(square) === true
          const isLast = lastMove && (lastMove.from === square || lastMove.to === square)
          const showFile = (flipped ? row === 0 : row === 7)
          const showRank = (flipped ? col === 7 : col === 0)
          const label = piece
            ? `${sqName(square)}, ${colorOf(piece) === "w" ? "white" : "black"} ${PIECE_NAMES[piece.toLowerCase()]}`
            : sqName(square)
          return (
            <button
              key={square}
              type="button"
              role="gridcell"
              aria-label={label}
              aria-selected={selected === square}
              onClick={() => handleSquare(square)}
              className={cn(
                "relative flex h-full w-full min-h-0 min-w-0 aspect-square items-center justify-center overflow-hidden p-0",
                dark ? "bg-square-dark" : "bg-square-light",
                isLast && "after:absolute after:inset-0 after:bg-highlight/45",
                selected === square && "bg-highlight/80",
                kingSquare === square && "bg-check",
              )}
            >
              {showRank && (
                <span className={cn("absolute left-0.5 top-0 text-[2.6cqw] font-bold leading-none", dark ? "text-square-light" : "text-square-dark")}>
                  {8 - row}
                </span>
              )}
              {showFile && (
                <span className={cn("absolute bottom-0 right-0.5 text-[2.6cqw] font-bold leading-none", dark ? "text-square-light" : "text-square-dark")}>
                  {"abcdefgh"[col]}
                </span>
              )}
              {piece && (
                piece.toLowerCase() === "p" ? (
                  <PawnIcon color={colorOf(piece)} />
                ) : (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "relative z-10 select-none leading-none text-[10.4cqw]",
                      colorOf(piece) === "w" ? "piece-light" : "piece-dark",
                    )}
                  >
                    {GLYPH[colorOf(piece)][piece.toLowerCase()]}
                    {"\uFE0E"}
                  </span>
                )
              )}
              {isTarget && !isCapture && (
                <span className="absolute z-20 size-[3.4cqw] rounded-full bg-primary/70" aria-hidden="true" />
              )}
              {isTarget && isCapture && (
                <span className="absolute inset-[6%] z-20 rounded-full border-[0.6cqw] border-primary/80" aria-hidden="true" />
              )}
            </button>
          )
        })}
      </div>

      {pendingPromotion && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Choose promotion piece"
          className="absolute inset-0 z-30 flex items-center justify-center rounded-md bg-background/80 p-4"
        >
          <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-card p-4">
            <p className="font-display text-xl text-foreground">Promote to</p>
            <div className="flex gap-2">
              {PROMOTION_CHOICES.map((choice) => (
                <button
                  key={choice}
                  type="button"
                  aria-label={PIECE_NAMES[choice]}
                  onClick={() => {
                    onMove(pendingPromotion.from, pendingPromotion.to, choice)
                    setPromotion(null)
                  }}
                  className="flex size-14 items-center justify-center rounded-md bg-square-light hover:bg-highlight"
                >
                  <span className={cn("text-4xl leading-none", seat === "w" ? "piece-light" : "piece-dark")}>
                    {GLYPH[seat][choice]}
                    {"\uFE0E"}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
