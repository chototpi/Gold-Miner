import { NextResponse } from "next/server"

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    public extra?: Record<string, unknown>,
  ) {
    super(code)
  }
}

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } })
}

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json()
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

type Handler<C> = (req: Request, ctx: C) => Promise<Response>

export function route<C = unknown>(handler: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    try {
      return await handler(req, ctx)
    } catch (error) {
      if (error instanceof HttpError) {
        return json({ error: error.code, ...error.extra }, error.status)
      }
      if (error instanceof Error && error.message === "DB_NOT_CONFIGURED") {
        return json({ error: "DB_NOT_CONFIGURED" }, 503)
      }
      console.error("[xiangqi] request failed:", error)
      return json({ error: "SERVER_ERROR" }, 500)
    }
  }
}
