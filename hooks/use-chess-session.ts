"use client"

import useSWR from "swr"
import { openSession } from "@/lib/chess/api"

export function useChessSession() {
  return useSWR("chess-session", openSession, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    shouldRetryOnError: true,
    errorRetryInterval: 3000,
  })
}
