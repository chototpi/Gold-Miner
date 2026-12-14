"use client"

import useSWR from "swr"
import { openSession } from "@/lib/xiangqi/api"

export function useXiangqiSession() {
  return useSWR("xiangqi-session", openSession, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    shouldRetryOnError: true,
    errorRetryInterval: 3000,
  })
}
