"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { ChessBoard } from "@/components/chess/chess-board"
import { PlayerBar } from "@/components/chess/player-bar"
import { REASON_TEXT } from "@/lib/chess/api"
import { chooseMove, LEVELS, type Level } from "@/lib/chess/ai"
import {
  START_FEN,
  applyMove,
  evaluate,
  findLegalMove,
  fromFen,
  isInCheck,
  legalMoves,
  moveToSan,
  positionKey,
  toFen,
  type Color,
  type Outcome,
  type Position,
  type Promotion,
} from "@/lib/chess/engine"
import { cn } from "@/lib/utils"

interface ComputerGameProps {
  level: Level
  /** the human player's color */
  color: Color
  onLeave: () => void
}

interface Snapshot {
  pos: Position
  fen: string
  lastMove: { from: number; to: number } | null
  sans: string[]
  reps: Record<string, number>
  outcome: Outcome | null
}

interface EngineMove {
  from: number
  to: number
  promotion?: Promotion
}

function initialSnapshot(): Snapshot {
  const pos = fromFen(START_FEN)
  return { pos, fen: START_FEN, lastMove: null, sans: [], reps: { [positionKey(pos)]: 1 }, outcome: null }
}

function step(prev: Snapshot, from: number, to: number, promotion?: Promotion): Snapshot | null {
  const legal = legalMoves(prev.pos)
  const move = findLegalMove(prev.pos, from, to, promotion)
  if (!move) return null
  const pos = applyMove(prev.pos, move)
  const key = positionKey(pos)
  const reps = { ...prev.reps, [key]: (prev.reps[key] ?? 0) + 1 }
  return {
    pos,
    fen: toFen(pos),
    lastMove: { from, to },
    sans: [...prev.sans, moveToSan(prev.pos, move, legal)],
    reps,
    outcome: evaluate(pos, reps),
  }
}

export function ComputerGame({ level, color, onLeave }: ComputerGameProps) {
  const [history, setHistory] = useState<Snapshot[]>(() => [initialSnapshot()])
  const [resigned, setResigned] = useState(false)
  const [confirmResign, setConfirmResign] = useState(false)
  const [thinking, setThinking] = useState(false)
  const [dismissedResult, setDismissedResult] = useState(false)
  const workerRef = useRef<Worker | null>(null)
  const requestId = useRef(0)

  const opponent: Color = color === "w" ? "b" : "w"
  const cur = history[history.length - 1]
  const outcome: Outcome | null = resigned
    ? { result: color === "w" ? "0-1" : "1-0", reason: "resign" }
    : cur.outcome
  const over = outcome !== null
  const myTurn = !over && cur.pos.turn === color
  const computerTurn = !over && cur.pos.turn === opponent
  const levelLabel = LEVELS.find((l) => l.id === level)?.label ?? level

  // Search runs in a Web Worker so the board stays responsive; falls back to the main thread if unavailable.
  useEffect(() => {
    try {
      workerRef.current = new Worker(new URL("../../lib/chess/ai-worker.ts", import.meta.url), { type: "module" })
    } catch {
      workerRef.current = null
    }
    return () => {
      workerRef.current?.terminate()
      workerRef.current = null
    }
  }, [])

  const askEngine = useCallback(
    (fen: string): Promise<EngineMove | null> => {
      const runLocal = () => {
        const m = chooseMove(fromFen(fen), level)
        return m ? { from: m.from, to: m.to, promotion: m.promotion } : null
      }
      const worker = workerRef.current
      if (!worker) return new Promise((resolve) => setTimeout(() => resolve(runLocal()), 30))
      return new Promise((resolve) => {
        const id = ++requestId.current
        const cleanup = () => {
          worker.removeEventListener("message", onMessage)
          worker.removeEventListener("error", onError)
        }
        const onMessage = (event: MessageEvent<{ id: number; move: EngineMove | null }>) => {
          if (event.data.id !== id) return
          cleanup()
          resolve(event.data.move)
        }
        const onError = () => {
          cleanup()
          resolve(runLocal())
        }
        worker.addEventListener("message", onMessage)
        worker.addEventListener("error", onError)
        worker.postMessage({ id, fen, level })
      })
    },
    [level],
  )

  // The computer answers whenever it is its turn.
  const plies = history.length
  useEffect(() => {
    if (!computerTurn) return
    let cancelled = false
    setThinking(true)
    const timer = setTimeout(async () => {
      const move = await askEngine(cur.fen)
      if (cancelled) return
      setThinking(false)
      if (!move) return
      setHistory((h) => {
        if (h.length !== plies) return h
        const next = step(h[h.length - 1], move.from, move.to, move.promotion)
        return next ? [...h, next] : h
      })
    }, 350)
    return () => {
      cancelled = true
      clearTimeout(timer)
      setThinking(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [computerTurn, plies, askEngine])

  useEffect(() => {
    if (!confirmResign) return
    const id = setTimeout(() => setConfirmResign(false), 3000)
    return () => clearTimeout(id)
  }, [confirmResign])

  function onMove(from: number, to: number, promotion?: Promotion) {
    if (!myTurn) return
    setHistory((h) => {
      const next = step(h[h.length - 1], from, to, promotion)
      return next ? [...h, next] : h
    })
  }

  // Undo takes back the computer's reply and your move (or just your move if the game ended on it).
  const baseLength = color === "w" ? 1 : 2
  const canUndo = history.length > baseLength && !thinking && !resigned
  function undo() {
    if (!canUndo) return
    setDismissedResult(false)
    setHistory((h) => {
      const trimmed = h.slice(0, -1)
      if (trimmed.length > baseLength && trimmed[trimmed.length - 1].pos.turn !== color) trimmed.pop()
      return trimmed.length >= baseLength ? trimmed : h
    })
  }

  function restart() {
    setHistory([initialSnapshot()])
    setResigned(false)
    setConfirmResign(false)
    setDismissedResult(false)
  }

  const inCheck = !over && isInCheck(cur.pos)
  const title = outcome
    ? outcome.result === "1/2-1/2"
      ? "Draw"
      : (outcome.result === "1-0") === (color === "w")
        ? "You won!"
        : "You lost"
    : ""

  const statusText = over
    ? "Game over"
    : thinking || computerTurn
      ? "Computer is thinking..."
      : inCheck
        ? "You're in check!"
        : "Your turn"

  const movePairs: { n: number; white: string; black?: string }[] = []
  for (let i = 0; i < cur.sans.length; i += 2) movePairs.push({ n: i / 2 + 1, white: cur.sans[i], black: cur.sans[i + 1] })

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-2 px-3 pb-6 pt-3 lg:max-w-5xl lg:flex-row lg:items-start lg:gap-6">
      <section className="flex flex-1 flex-col gap-2" aria-label="Chess board">
        <PlayerBar
          name={`Computer (${levelLabel})`}
          color={opponent}
          remainingMs={0}
          hideClock
          isTurn={computerTurn}
          online
        />
        <ChessBoard
          fen={cur.fen}
          seat={color}
          lastMove={cur.lastMove}
          inCheck={inCheck}
          canMove={myTurn}
          onMove={onMove}
        />
        <PlayerBar name="You" color={color} remainingMs={0} hideClock isTurn={myTurn} online isYou />

        <p
          aria-live="polite"
          className={cn(
            "text-center font-display text-xl",
            inCheck && myTurn ? "text-destructive-foreground" : "text-foreground",
          )}
        >
          {statusText}
        </p>

        {!over ? (
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={undo} disabled={!canUndo}>
              Undo
            </Button>
            <Button
              variant={confirmResign ? "destructive" : "secondary"}
              onClick={() => {
                if (confirmResign) {
                  setConfirmResign(false)
                  setResigned(true)
                } else setConfirmResign(true)
              }}
            >
              {confirmResign ? "Confirm resignation" : "Resign"}
            </Button>
            <Button className="col-span-2" variant="ghost" onClick={onLeave}>
              Back to lobby
            </Button>
          </div>
        ) : (
          dismissedResult && (
            <div className="grid grid-cols-2 gap-2">
              <Button onClick={restart}>Play again</Button>
              <Button variant="secondary" onClick={undo} disabled={!canUndo}>
                Undo
              </Button>
              <Button className="col-span-2" variant="ghost" onClick={onLeave}>
                Back to lobby
              </Button>
            </div>
          )
        )}
      </section>

      <aside className="rounded-md border border-border bg-card/70 p-3 lg:w-64" aria-label="Move history">
        <h2 className="mb-2 font-display text-lg">Moves</h2>
        {movePairs.length === 0 ? (
          <p className="text-sm text-muted-foreground">No moves yet.</p>
        ) : (
          <ol className="grid max-h-28 grid-cols-[auto_1fr_1fr] gap-x-3 gap-y-0.5 overflow-y-auto text-sm tabular-nums lg:max-h-[28rem]">
            {movePairs.map((p) => (
              <li key={p.n} className="contents">
                <span className="text-muted-foreground">{p.n}.</span>
                <span>{p.white}</span>
                <span>{p.black ?? ""}</span>
              </li>
            ))}
          </ol>
        )}
      </aside>

      {over && !dismissedResult && outcome && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-background/80 p-4 sm:items-center">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="computer-result-title"
            className="flex w-full max-w-sm flex-col gap-4 rounded-lg border border-primary bg-card p-6 text-center shadow-xl"
          >
            <div>
              <h2 id="computer-result-title" className="font-display text-4xl font-bold text-primary">
                {title}
              </h2>
              <p className="mt-1 text-muted-foreground">{REASON_TEXT[outcome.reason]}</p>
            </div>
            <div className="flex flex-col gap-2">
              <Button onClick={restart}>Play again</Button>
              <Button variant="secondary" onClick={() => setDismissedResult(true)}>
                Review board
              </Button>
              <Button variant="ghost" onClick={onLeave}>
                Back to lobby
              </Button>
            </div>
          </div>
        </div>
      )}
    </main>
  )
}
