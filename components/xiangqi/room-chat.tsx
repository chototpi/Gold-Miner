"use client"

import { useState, type FormEvent } from "react"
import useSWR from "swr"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { api } from "@/lib/xiangqi/api"

interface ChatMessage {
  id: string
  playerId: string
  isMine: boolean
  playerName: string
  message: string
  createdAt: number
}

interface ChatResponse {
  messages: ChatMessage[]
}

export function RoomChat({ gameId }: { gameId: string }) {
  const path = `/api/rooms/${gameId}/chat`
  const { data, error, mutate } = useSWR<ChatResponse>(path, (url: string) => api<ChatResponse>(url), {
    refreshInterval: 2000,
    refreshWhenHidden: false,
    revalidateOnFocus: true,
    shouldRetryOnError: false,
  })
  const [draft, setDraft] = useState("")
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const messages = data?.messages ?? []

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const message = draft.trim()
    if (!message || sending || message.length > 500) return
    setSending(true)
    setSendError(null)
    try {
      await api(path, { message })
      setDraft("")
      await mutate()
    } catch {
      setSendError("Message could not be sent. Please try again.")
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="flex min-w-0 flex-col gap-2 rounded-md border border-border bg-card/70 p-3" aria-label="Room chat">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-lg">Room chat</h2>
        <span className="text-xs text-muted-foreground">Messages are deleted when the room closes</span>
      </div>
      <div className="flex max-h-64 min-h-24 flex-col gap-2 overflow-y-auto rounded-md bg-background/60 p-2" aria-live="polite">
        {error && !data ? (
          <p className="py-4 text-center text-sm text-muted-foreground">Couldn't load chat. Retrying...</p>
        ) : messages.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">No messages yet. Say hello!</p>
        ) : (
          messages.map((item) => (
            <div key={item.id} className={item.isMine ? "ml-6 self-end text-right" : "mr-6 self-start"}>
              <p className="mb-0.5 text-xs text-muted-foreground">
                {item.isMine ? "You" : item.playerName}
                {" · "}
                {new Date(item.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </p>
              <p className="whitespace-pre-wrap break-words rounded-lg bg-secondary px-3 py-2 text-left text-sm text-secondary-foreground">
                {item.message}
              </p>
            </div>
          ))
        )}
      </div>
      <form className="flex gap-2" onSubmit={submit}>
        <Input
          value={draft}
          onChange={(event) => setDraft(event.target.value.slice(0, 500))}
          placeholder="Write a message..."
          maxLength={500}
          autoComplete="off"
          aria-label="Chat message"
          disabled={sending}
        />
        <Button type="submit" disabled={sending || !draft.trim()}>
          Send
        </Button>
      </form>
      {sendError && <p role="alert" className="text-xs text-destructive">{sendError}</p>}
      <p className="text-right text-xs text-muted-foreground">{draft.length}/500</p>
    </section>
  )
}
