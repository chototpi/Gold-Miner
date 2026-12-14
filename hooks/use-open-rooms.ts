"use client"

import useSWR from "swr"
import { api, type OpenRoom } from "@/lib/xiangqi/api"

/** Open rooms waiting for a second player. Polls every few seconds while mounted. */
export function useOpenRooms() {
  return useSWR("open-rooms", () => api<{ rooms: OpenRoom[] }>("/api/rooms"), {
    refreshInterval: 3000,
    refreshWhenHidden: false,
    revalidateOnFocus: true,
    keepPreviousData: true,
  })
}
