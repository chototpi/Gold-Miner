"use client"

import { useEffect, useMemo, useState } from "react"
import useSWR from "swr"
import { api, type ClientGame, type GameView } from "@/lib/chess/api"

const fetchGame = async (path: string): Promise<ClientGame> => {
  const view = await api<GameView>(path)
  return { ...view, fetchedAt: Date.now() }
}

export function useChessGame(gameId: string) {
  const swr = useSWR(`/api/games/${gameId}`, fetchGame, {
    refreshInterval: 500,
    dedupingInterval: 250,
    refreshWhenHidden: false,
    revalidateOnFocus: true,
    revalidateOnReconnect: true,
    shouldRetryOnError: false,
    keepPreviousData: true,
  })
  const { mutate } = swr
  const applyView = (view: GameView) => mutate({ ...view, fetchedAt: Date.now() }, { revalidate: false })
  return { ...swr, applyView }
}

export function useGameClock(game: ClientGame | undefined) {
  const running = game?.status === "active"
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!running) return
    const id = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(id)
  }, [running])

  return useMemo(() => {
    if (!game) return { white: 0, black: 0 }
    const serverNow = game.serverNow + (Math.max(now, game.fetchedAt) - game.fetchedAt)
    const elapsed = running ? Math.max(0, serverNow - game.turnStartedAt) : 0
    return {
      white: Math.max(0, game.whiteMs - (game.turn === "w" ? elapsed : 0)),
      black: Math.max(0, game.blackMs - (game.turn === "b" ? elapsed : 0)),
    }
  }, [game, now, running])
}
