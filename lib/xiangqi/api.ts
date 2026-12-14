import type { GameView } from "@/lib/server/games"

export type { GameView }
export type ClientGame = GameView & { fetchedAt: number }

export interface PlayerInfo {
  id: string
  name: string
  wins: number
  losses: number
  draws: number
  isPi: boolean
}

export interface SessionInfo {
  token: string
  player: PlayerInfo
  activeGameId: string | null
}

export interface OpenRoom {
  id: string
  hostName: string
  timeMs: number
  createdAt: number
}

export interface HistoryEntry {
  id: string
  seat: "w" | "b"
  outcome: "win" | "loss" | "draw"
  reason: string | null
  opponent: string
  timeMs: number
  finishedAt: number | null
  moves: string[]
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public data: Record<string, unknown> = {},
  ) {
    super(code)
  }
}

let authToken: string | null = null
let initialSession: SessionInfo | null = null
export const setAuthToken = (token: string | null) => { authToken = token }
export const setInitialSession = (session: SessionInfo) => { initialSession = session }

export async function api<T>(path: string, body?: Record<string, unknown>): Promise<T> {
  const response = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  })
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok) throw new ApiError(response.status, String(data.error ?? "SERVER_ERROR"), data)
  return data as T
}

const ERROR_TEXT: Record<string, string> = {
  UNAUTHORIZED: "Your session expired, reconnecting.",
  ROOM_NOT_FOUND: "Room not found or no longer available.",
  ROOM_FULL: "This room is already full.",
  INVALID_CODE: "Invalid room code.",
  ALREADY_IN_GAME: "You already have a game in progress.",
  ILLEGAL_MOVE: "Illegal move.",
  NOT_YOUR_TURN: "It's not your turn.",
  GAME_NOT_ACTIVE: "The game has ended.",
  NO_DRAW_OFFER: "Your opponent hasn't offered a draw.",
  DB_NOT_CONFIGURED: "The server isn't connected to a database.",
  PI_AUTH_FAILED: "Couldn't authenticate your Pi account.",
  PI_API_UNAVAILABLE: "Pi Network is temporarily unavailable. Please try again later.",
}

export const errorText = (error: unknown) =>
  error instanceof ApiError ? (ERROR_TEXT[error.code] ?? "Something went wrong, please try again.") : "Network connection lost."

export const REASON_TEXT: Record<string, string> = {
  checkmate: "Checkmate",
  stalemate: "No legal moves",
  insufficient: "No attacking pieces left",
  fifty: "60 moves without a capture",
  repetition: "Threefold repetition",
  resign: "Resignation",
  timeout: "Timeout",
  agreement: "Draw by agreement",
  left: "Player left the room",
}

export const TIME_OPTIONS = [3, 5, 10, 15, 30]

export function formatClock(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
}

type PiGlobal = { authenticate?: (scopes: string[], onIncomplete: (payment: unknown) => void) => Promise<{ accessToken?: string }> }

function getPiAccessToken(): Promise<string | null> {
  const pi = (window as unknown as { Pi?: PiGlobal }).Pi
  if (!pi?.authenticate) return Promise.resolve(null)
  const attempt = pi
    .authenticate(["username"], () => {})
    .then((auth) => auth?.accessToken ?? null)
    .catch(() => null)
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000))
  return Promise.race([attempt, timeout])
}

const GUEST_KEY = "xiangqi.guest-token"

export async function openSession(): Promise<SessionInfo> {
  if (initialSession) { const session = initialSession; initialSession = null; return session }
  const piAccessToken = await getPiAccessToken()
  const guestToken = piAccessToken ? undefined : (sessionStorage.getItem(GUEST_KEY) ?? undefined)
  const session = await api<SessionInfo>("/api/session", { piAccessToken, guestToken })
  setAuthToken(session.token)
  if (!piAccessToken) sessionStorage.setItem(GUEST_KEY, session.token)
  return session
}
