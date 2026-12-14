"use client"

import { useCallback, useState } from "react"
import { useSWRConfig } from "swr"
import { Button } from "@/components/ui/button"
import { ComputerGame } from "@/components/xiangqi/computer-game"
import { GameScreen } from "@/components/xiangqi/game-screen"
import { Lobby } from "@/components/xiangqi/lobby"
import { useXiangqiSession } from "@/hooks/use-xiangqi-session"
import { ApiError } from "@/lib/xiangqi/api"
import type { Level } from "@/lib/xiangqi/ai"
import type { Color } from "@/lib/xiangqi/engine"

export function XiangqiApp() {
  const { data: session, error, mutate } = useXiangqiSession()
  const { mutate: mutateGlobal } = useSWRConfig()
  // undefined = follow the server's resumable game, "" = player chose the lobby
  const [chosenGame, setChosenGame] = useState<string | undefined>(undefined)
  // local game against the computer (never touches the server)
  const [computer, setComputer] = useState<{ level: Level; color: Color } | null>(null)

  const leave = useCallback(() => {
    setChosenGame("")
    void mutateGlobal("history")
    void mutate()
  }, [mutate, mutateGlobal])

  if (!session) {
    const notConfigured = error instanceof ApiError && error.code === "DB_NOT_CONFIGURED"
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        <span className="piece-light text-6xl leading-none" aria-hidden="true">
          {"♞\uFE0E"}
        </span>
        {notConfigured ? (
          <p className="max-w-xs text-muted-foreground">
            The server isn't connected to a database yet. Please connect Neon in the settings, then reload the page.
          </p>
        ) : error ? (
          <>
            <p className="text-muted-foreground">Can't reach the server. Retrying...</p>
            <Button onClick={() => mutate()}>Retry now</Button>
          </>
        ) : (
          <p className="text-muted-foreground">Connecting...</p>
        )}
      </main>
    )
  }

  if (computer) {
    return <ComputerGame level={computer.level} color={computer.color} onLeave={() => setComputer(null)} />
  }

  const currentGame = chosenGame === undefined ? session.activeGameId : chosenGame || null

  if (currentGame) {
    return <GameScreen key={currentGame} gameId={currentGame} onLeave={leave} onSwitchGame={setChosenGame} />
  }

  return <Lobby
      player={session.player}
      onEnterGame={setChosenGame}
      onPlayComputer={(level, color) => setComputer({ level, color })}
    />
}
