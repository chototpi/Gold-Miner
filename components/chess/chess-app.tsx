"use client"

import { useCallback, useState } from "react"
import { useSWRConfig } from "swr"
import { Button } from "@/components/ui/button"
import { GameScreen } from "@/components/chess/game-screen"
import { Lobby } from "@/components/chess/lobby"
import { useChessSession } from "@/hooks/use-chess-session"
import { ApiError } from "@/lib/chess/api"

export function ChessApp() {
  const { data: session, error, mutate } = useChessSession()
  const { mutate: mutateGlobal } = useSWRConfig()
  // undefined = follow the server's resumable game, "" = player chose the lobby
  const [chosenGame, setChosenGame] = useState<string | undefined>(undefined)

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
            Máy chủ chưa được kết nối cơ sở dữ liệu. Vui lòng kết nối Neon trong phần cài đặt rồi tải lại trang.
          </p>
        ) : error ? (
          <>
            <p className="text-muted-foreground">Không thể kết nối máy chủ. Đang thử lại...</p>
            <Button onClick={() => mutate()}>Thử lại ngay</Button>
          </>
        ) : (
          <p className="text-muted-foreground">Đang kết nối...</p>
        )}
      </main>
    )
  }

  const currentGame = chosenGame === undefined ? session.activeGameId : chosenGame || null

  if (currentGame) {
    return <GameScreen key={currentGame} gameId={currentGame} onLeave={leave} onSwitchGame={setChosenGame} />
  }

  return <Lobby player={session.player} onEnterGame={setChosenGame} />
}
