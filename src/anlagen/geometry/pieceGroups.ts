// The pieces of a shape grouped by the kind of element they come from (IfcAnnotation, IfcPipeSegment ...); the loose parts of a cut shape have no kind and go together at the end.
import type { Piece } from './mesh.ts'

export interface PieceGroup {
  // The IFC class of the elements, or null for pieces that do not come from an element
  kind: string | null
  pieces: Piece[]
}

export function groupPieces(pieces: readonly Piece[]): PieceGroup[] {
  const groups = new Map<string | null, Piece[]>()
  for (const piece of pieces) {
    const key = piece.kind ?? null
    const list = groups.get(key)
    if (list) list.push(piece)
    else groups.set(key, [piece])
  }
  const named = [...groups].filter(([kind]) => kind !== null).map(([kind, list]) => ({ kind, pieces: list }))
  const loose = groups.get(null)
  return loose ? [...named, { kind: null, pieces: loose }] : named
}

// What to call a piece inside its group: the class is the group's title, so «IfcPump · Pump» is just «Pump»
export function pieceName(piece: Piece): string {
  const prefix = piece.kind ? `${piece.kind} · ` : ''
  return prefix && piece.label.startsWith(prefix) ? piece.label.slice(prefix.length) : piece.label
}
