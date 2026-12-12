"use client"

import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { ChessBoard } from "@/components/chess/chess-board"
import { PlayerBar } from "@/components/chess/player-bar"
import { WaitingRoom } from "@/components/chess/waiting-room"
import { ResultPanel } from "@/components/chess/result-panel"
import { RoomChat } from "@/components/chess/room-chat"
import { useChessGame, useGameClock } from "@/hooks/use-chess-game"
import { api, errorText, type GameView } from "@/lib/chess/api"
import type { Promotion } from "@/lib/chess/engine"
import { cn } from "@/lib/utils"

interface GameScreenProps {
  gameId: string
  onLeave: () => void
  onSwitchGame: (id: string) => void
}

export function GameScreen({ gameId, onLeave, onSwitchGame }: GameScreenProps) {
  const { data: game, error, mutate, applyView } = useChessGame(gameId)
  const clock = useGameClock(game)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmResign, setConfirmResign] = useState(false)
  const [confirmLeave, setConfirmLeave] = useState(false)
  const [dismissedResult, setDismissedResult] = useState(false)
  const flagChecked = useRef(false)

  const rematchGameId = game?.rematchGameId
  useEffect(() => {
    if (rematchGameId) onSwitchGame(rematchGameId)
  }, [rematchGameId, onSwitchGame])

  const mySeat = game?.seat
  const myClock = mySeat === "w" ? clock.white : clock.black
  const opponentClock = mySeat === "w" ? clock.black : clock.white
  const expired = game?.status === "active" && (clock.white <= 0 || clock.black <= 0)
  useEffect(() => {
    if (expired && !flagChecked.current) {
      flagChecked.current = true
      void mutate()
    }
    if (!expired) flagChecked.current = false
  }, [expired, mutate])

  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => setNotice(null), 3500)
    return () => clearTimeout(id)
  }, [notice])

  useEffect(() => {
    if (!confirmResign) return
    const id = setTimeout(() => setConfirmResign(false), 3000)
    return () => clearTimeout(id)
  }, [confirmResign])

  useEffect(() => {
    if (!confirmLeave) return
    const id = setTimeout(() => setConfirmLeave(false), 3000)
    return () => clearTimeout(id)
  }, [confirmLeave])

  // Leaving an open room tells the server (forfeits a running game, frees the seat, deletes an empty room).
  async function leaveRoomAndExit() {
    if (game?.inRoom) await api("/api/rooms", { action: "leave" }).catch(() => {})
    onLeave()
  }

  async function send<T extends GameView>(path: string, body: Record<string, unknown>) {
    if (busy) return
    setBusy(true)
    try {
      applyView(await api<T>(path, body))
    } catch (e) {
      setNotice(errorText(e))
      void mutate()
    } finally {
      setBusy(false)
    }
  }

  const doMove = (from: number, to: number, promotion?: Promotion) =>
    send(`/api/games/${gameId}/move`, { from, to, promotion })
  const doAction = (type: string) => send(`/api/games/${gameId}/action`, { type })

  if (!game) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6 text-muted-foreground">
        {error ? "Couldn't load the game. Retrying..." : "Loading game..."}
        {error && (
          <Button variant="secondary" className="ml-3" onClick={onLeave}>
            Back to lobby
          </Button>
        )}
      </div>
    )
  }

  // Open rooms go straight to the board while waiting for a second player;
  // random / private-code games keep the dedicated waiting screen.
  if (game.status === "waiting" && game.mode !== "room") {
    return <WaitingRoom game={game} offline={Boolean(error)} onCancel={onLeave} />
  }

  const seat = game.seat
  const opponentSeat = seat === "w" ? "b" : "w"
  const active = game.status === "active"
  // In an open room, the previous match is finished but the remaining player
  // stays in the room and waits for a new opponent.
  const roomWaiting = game.mode === "room" && game.opponentLeft && game.status === "finished"
  const waiting = game.status === "waiting" || roomWaiting
  const finished = game.status === "finished" && !roomWaiting
  const myName = (seat === "w" ? game.whiteName : game.blackName) ?? "You"
  const opponentName = roomWaiting
    ? "Waiting for opponent..."
    : (seat === "w" ? game.blackName : game.whiteName) ?? (waiting ? "Waiting for opponent..." : "Opponent")
  const myTurn = active && game.turn === seat
  const offlineSelf = Boolean(error)
  const theyOfferedDraw = active && game.drawOfferBy === opponentSeat
  const iOfferedDraw = active && game.drawOfferBy === seat

  const statusText = waiting
    ? "Waiting for a player to join your room..."
    : !active
    ? game.opponentLeft
      ? "Opponent left. Waiting for a new player..."
      : "Game over"
    : game.inCheck
      ? myTurn
        ? "You're in check!"
        : "Opponent is in check"
      : myTurn
        ? "Your turn"
        : "Waiting for opponent to move"

  const movePairs: { n: number; white: string; black?: string }[] = []
  for (let i = 0; i < game.moves.length; i += 2) {
    movePairs.push({ n: i / 2 + 1, white: game.moves[i].san, black: game.moves[i + 1]?.san })
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-2 px-3 pb-6 pt-3 lg:max-w-5xl lg:flex-row lg:items-start lg:gap-6">
      <section className="flex flex-1 flex-col gap-2" aria-label="Chess board">
        {(offlineSelf || (!game.opponentOnline && active)) && (
          <p role="status" className="rounded-md bg-destructive/20 px-3 py-1.5 text-center text-sm text-foreground">
            {offlineSelf
              ? "You're disconnected. Reconnecting automatically..."
              : "Opponent is disconnected. The game continues and the clock keeps running."}
          </p>
        )}
        {notice && (
          <p role="alert" className="rounded-md bg-accent px-3 py-1.5 text-center text-sm text-accent-foreground">
            {notice}
          </p>
        )}

        {theyOfferedDraw && (
          <div className="flex items-center justify-between gap-2 rounded-md border border-primary bg-card px-3 py-2">
            <span className="text-sm">Opponent offers a draw</span>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => doAction("accept-draw")} disabled={busy}>
                Accept
              </Button>
              <Button size="sm" variant="secondary" onClick={() => doAction("decline-draw")} disabled={busy}>
                Decline
              </Button>
            </div>
          </div>
        )}

        {active ? (
          <div className="grid grid-cols-2 gap-2">
            {iOfferedDraw ? (
              <Button variant="secondary" onClick={() => doAction("cancel-draw")} disabled={busy}>
                Cancel draw offer
              </Button>
            ) : (
              <Button variant="secondary" onClick={() => doAction("offer-draw")} disabled={busy || theyOfferedDraw}>
                Offer draw
              </Button>
            )}
            <Button
              variant={confirmResign ? "destructive" : "secondary"}
              disabled={busy}
              onClick={() => {
                if (confirmResign) {
                  setConfirmResign(false)
                  void doAction("resign")
                } else setConfirmResign(true)
              }}
            >
              {confirmResign ? "Confirm resignation" : "Resign"}
            </Button>
            {game.inRoom && (
              <Button
                className="col-span-2"
                variant={confirmLeave ? "destructive" : "ghost"}
                disabled={busy}
                onClick={() => {
                  if (confirmLeave) void leaveRoomAndExit()
                  else setConfirmLeave(true)
                }}
              >
                {confirmLeave ? "Confirm leave (you forfeit the game)" : "Leave room"}
              </Button>
            )}
          </div>
        ) : waiting ? (
          <Button variant="secondary" onClick={leaveRoomAndExit}>
            Close room and back to lobby
          </Button>
        ) : (
          dismissedResult && (
            <div className="grid grid-cols-2 gap-2">
              <Button onClick={() => setDismissedResult(false)}>View result</Button>
              <Button variant="secondary" onClick={leaveRoomAndExit}>
                {game.inRoom ? "Leave room" : "Back to lobby"}
              </Button>
            </div>
          )
        )}

        <PlayerBar
          name={opponentName}
          color={opponentSeat}
          remainingMs={opponentClock}
          isTurn={active && game.turn === opponentSeat}
          online={game.opponentOnline}
        />
        <ChessBoard
          fen={game.fen}
          seat={seat}
          lastMove={game.lastMove}
          inCheck={game.inCheck}
          canMove={myTurn && !busy}
          onMove={doMove}
        />
        <PlayerBar
          name={myName}
          color={seat}
          remainingMs={myClock}
          isTurn={myTurn}
          online={!offlineSelf}
          isYou
        />

        <p
          aria-live="polite"
          className={cn(
            "text-center font-display text-xl",
            game.inCheck && myTurn ? "text-destructive-foreground" : "text-foreground",
          )}
        >
          {statusText}
        </p>

        {game.mode === "room" && game.inRoom && <RoomChat gameId={gameId} />}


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

      {finished && !dismissedResult && (
        <ResultPanel
          game={game}
          busy={busy}
          onRematch={() => doAction("rematch")}
          onDeclineRematch={() => doAction("decline-rematch")}
          onLeave={leaveRoomAndExit}
          onClose={() => setDismissedResult(true)}
        />
      )}
    </main>
  )
}
