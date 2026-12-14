"use client"

import { useMemo, useState } from "react"
import {
  COLS,
  PIECE_CHARS,
  PIECE_NAMES,
  ROWS,
  SQUARES,
  colOf,
  colorOf,
  fromFen,
  legalMoves,
  rowOf,
  sqName,
  type Color,
} from "@/lib/xiangqi/engine"

// The whole board is one SVG (viewBox 900 x 1000): intersections are 100 units apart, so it scales to any screen.
const GAP = 100
const PAD = 50
const WIDTH = (COLS - 1) * GAP + 2 * PAD
const HEIGHT = (ROWS - 1) * GAP + 2 * PAD
const PIECE_R = 44

const LINE = "#5b3a1a"
const CJK_FONT =
  '"Noto Serif CJK TC","Noto Serif TC","Songti TC","PMingLiU","STSong","SimSun","Noto Serif CJK SC","Noto Sans CJK TC",serif'

const px = (col: number) => PAD + col * GAP
const py = (row: number) => PAD + row * GAP

/** Corner marks around soldier / cannon points (skipped on the side that falls off the board). */
function Tick({ col, row }: { col: number; row: number }) {
  const cx = px(col)
  const cy = py(row)
  const parts: string[] = []
  for (const sx of [-1, 1]) {
    if ((col === 0 && sx < 0) || (col === COLS - 1 && sx > 0)) continue
    for (const sy of [-1, 1]) parts.push(`M${cx + sx * 9} ${cy + sy * 24}L${cx + sx * 9} ${cy + sy * 9}L${cx + sx * 24} ${cy + sy * 9}`)
  }
  return <path d={parts.join("")} fill="none" stroke={LINE} strokeWidth={3} />
}

const TICKS: [number, number][] = [
  [1, 2],
  [7, 2],
  [1, 7],
  [7, 7],
  ...[0, 2, 4, 6, 8].flatMap((c) => [
    [c, 3],
    [c, 6],
  ]),
] as [number, number][]

const BoardArt = (
  <g>
    <rect x={0} y={0} width={WIDTH} height={HEIGHT} fill="#e9c98f" />
    <rect x={0} y={0} width={WIDTH} height={HEIGHT} fill="url(#grain)" />
    <g stroke={LINE} strokeWidth={3} fill="none" strokeLinecap="square">
      <rect x={px(0) - 12} y={py(0) - 12} width={8 * GAP + 24} height={9 * GAP + 24} strokeWidth={6} />
      {Array.from({ length: ROWS }, (_, r) => (
        <line key={`h${r}`} x1={px(0)} y1={py(r)} x2={px(8)} y2={py(r)} />
      ))}
      {Array.from({ length: COLS }, (_, c) =>
        c === 0 || c === COLS - 1 ? (
          <line key={`v${c}`} x1={px(c)} y1={py(0)} x2={px(c)} y2={py(9)} />
        ) : (
          <g key={`v${c}`}>
            <line x1={px(c)} y1={py(0)} x2={px(c)} y2={py(4)} />
            <line x1={px(c)} y1={py(5)} x2={px(c)} y2={py(9)} />
          </g>
        ),
      )}
      {/* palaces */}
      <line x1={px(3)} y1={py(0)} x2={px(5)} y2={py(2)} />
      <line x1={px(5)} y1={py(0)} x2={px(3)} y2={py(2)} />
      <line x1={px(3)} y1={py(7)} x2={px(5)} y2={py(9)} />
      <line x1={px(5)} y1={py(7)} x2={px(3)} y2={py(9)} />
    </g>
    {TICKS.map(([c, r]) => (
      <Tick key={`t${c}-${r}`} col={c} row={r} />
    ))}
    <g fill={LINE} fontFamily={CJK_FONT} fontSize={46} fontWeight={700} textAnchor="middle" opacity={0.85}>
      <text x={px(2)} y={py(4.5) + 16}>
        楚 河
      </text>
      <text x={px(6)} y={py(4.5) + 16}>
        漢 界
      </text>
    </g>
  </g>
)

function Piece({ piece, check }: { piece: string; check: boolean }) {
  const red = colorOf(piece) === "w"
  return (
    <g filter="url(#shadow)">
      {check && <circle r={PIECE_R + 10} fill="rgba(220,38,38,0.45)" className="animate-pulse" />}
      <circle r={PIECE_R} fill={red ? "url(#discRed)" : "url(#discBlack)"} stroke={red ? "#8c1d18" : "#f0c85a"} strokeWidth={4} />
      <circle r={PIECE_R - 8} fill="none" stroke={red ? "#b3261e" : "#f0c85a"} strokeWidth={2} opacity={red ? 0.9 : 0.75} />
      <text
        y={2}
        dy="0.35em"
        textAnchor="middle"
        fontFamily={CJK_FONT}
        fontSize={46}
        fontWeight={700}
        fill={red ? "#c0281f" : "#f6e7b8"}
      >
        {PIECE_CHARS[piece]}
      </text>
    </g>
  )
}

const Defs = (
  <defs>
    <radialGradient id="discRed" cx="40%" cy="35%" r="75%">
      <stop offset="0" stopColor="#fffaf0" />
      <stop offset="1" stopColor="#ecd3a0" />
    </radialGradient>
    <radialGradient id="discBlack" cx="40%" cy="35%" r="75%">
      <stop offset="0" stopColor="#4a4a54" />
      <stop offset="1" stopColor="#101014" />
    </radialGradient>
    <linearGradient id="grain" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stopColor="#ffffff" stopOpacity="0.18" />
      <stop offset="0.5" stopColor="#000000" stopOpacity="0" />
      <stop offset="1" stopColor="#000000" stopOpacity="0.1" />
    </linearGradient>
    <filter id="shadow" x="-30%" y="-30%" width="160%" height="170%">
      <feGaussianBlur in="SourceAlpha" stdDeviation="3" />
      <feOffset dx="0" dy="4" result="blur" />
      <feComponentTransfer>
        <feFuncA type="linear" slope="0.5" />
      </feComponentTransfer>
      <feMerge>
        <feMergeNode />
        <feMergeNode in="SourceGraphic" />
      </feMerge>
    </filter>
  </defs>
)

interface XiangqiBoardProps {
  fen: string
  /** the viewer's side: Black sees the board turned around */
  seat: Color
  lastMove: { from: number; to: number } | null
  inCheck: boolean
  canMove: boolean
  onMove: (from: number, to: number) => void
}

export function XiangqiBoard({ fen, seat, lastMove, inCheck, canMove, onMove }: XiangqiBoardProps) {
  const position = useMemo(() => fromFen(fen), [fen])
  const legal = useMemo(() => legalMoves(position), [position])
  const [selection, setSelection] = useState<{ fen: string; square: number } | null>(null)

  const selected = selection?.fen === fen ? selection.square : null
  const targets = useMemo(() => {
    const map = new Map<number, boolean>()
    if (selected == null) return map
    for (const m of legal) if (m.from === selected) map.set(m.to, m.captured !== "")
    return map
  }, [legal, selected])
  const movable = useMemo(() => new Set(legal.map((m) => m.from)), [legal])

  const kingSquare = inCheck ? position.board.indexOf(position.turn === "w" ? "K" : "k") : -1
  const flipped = seat === "b"
  // screen position of a square (Black sees the board rotated by 180 degrees)
  const place = (sq: number) => {
    const s = flipped ? SQUARES - 1 - sq : sq
    return { x: px(colOf(s)), y: py(rowOf(s)) }
  }

  function handleSquare(square: number) {
    if (!canMove) return
    if (selected != null && targets.has(square)) {
      onMove(selected, square)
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

  const squares = Array.from({ length: SQUARES }, (_, sq) => sq)

  return (
    <div className="relative w-full rounded-md bg-board-frame p-2 shadow-[0_10px_30px_-8px_rgba(0,0,0,0.6)] sm:p-3">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="block h-auto w-full select-none rounded-sm"
        role="group"
        aria-label="Xiangqi board"
      >
        {Defs}
        {BoardArt}

        {/* last move */}
        {lastMove &&
          [lastMove.from, lastMove.to].map((sq) => {
            const { x, y } = place(sq)
            return <rect key={`last${sq}`} x={x - 47} y={y - 47} width={94} height={94} rx={16} fill="rgba(240,190,60,0.38)" />
          })}

        {/* selected piece */}
        {selected != null &&
          (() => {
            const { x, y } = place(selected)
            return <rect x={x - 47} y={y - 47} width={94} height={94} rx={16} fill="rgba(80,170,90,0.35)" stroke="#2f8f46" strokeWidth={4} />
          })()}

        {/* pieces */}
        {squares.map((sq) => {
          const piece = position.board[sq]
          if (!piece) return null
          const { x, y } = place(sq)
          return (
            <g key={`p${sq}`} transform={`translate(${x} ${y})`}>
              <Piece piece={piece} check={sq === kingSquare} />
            </g>
          )
        })}

        {/* legal destinations */}
        {Array.from(targets, ([sq, capture]) => {
          const { x, y } = place(sq)
          return capture ? (
            <circle key={`tg${sq}`} cx={x} cy={y} r={PIECE_R + 4} fill="none" stroke="#d32f2f" strokeWidth={7} pointerEvents="none" />
          ) : (
            <circle key={`tg${sq}`} cx={x} cy={y} r={14} fill="rgba(25,120,55,0.8)" pointerEvents="none" />
          )
        })}

        {/* touch targets */}
        {squares.map((sq) => {
          const { x, y } = place(sq)
          const piece = position.board[sq]
          const label = piece
            ? `${sqName(sq)}, ${colorOf(piece) === "w" ? "red" : "black"} ${PIECE_NAMES[piece.toLowerCase()]}`
            : sqName(sq)
          const interactive = canMove && (targets.has(sq) || (piece && colorOf(piece) === seat && movable.has(sq)))
          return (
            <rect
              key={`hit${sq}`}
              x={x - GAP / 2}
              y={y - GAP / 2}
              width={GAP}
              height={GAP}
              fill="transparent"
              role="button"
              aria-label={label}
              aria-pressed={sq === selected}
              tabIndex={interactive ? 0 : -1}
              className={interactive ? "cursor-pointer outline-none focus-visible:stroke-primary focus-visible:stroke-[6]" : undefined}
              onClick={() => handleSquare(sq)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault()
                  handleSquare(sq)
                }
              }}
            />
          )
        })}
      </svg>
    </div>
  )
}
