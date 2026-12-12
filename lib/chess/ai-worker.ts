import { chooseMove, type Level } from "./ai"
import { fromFen, type Promotion } from "./engine"

// Web Worker entry: keeps the UI responsive while the engine thinks.
interface Request {
  id: number
  fen: string
  level: Level
}
interface Response {
  id: number
  move: { from: number; to: number; promotion?: Promotion } | null
}

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<Request>) => void) | null
  postMessage: (message: Response) => void
}

scope.onmessage = (event) => {
  const { id, fen, level } = event.data
  const move = chooseMove(fromFen(fen), level)
  scope.postMessage({ id, move: move ? { from: move.from, to: move.to, promotion: move.promotion } : null })
}
