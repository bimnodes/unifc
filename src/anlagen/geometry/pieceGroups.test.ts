import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Mesh, Piece } from './mesh.ts'
import { groupPieces, pieceName } from './pieceGroups.ts'

const mesh: Mesh = { positions: new Float32Array(0), indices: new Uint32Array(0) }
const piece = (id: number, label: string, kind?: string): Piece => ({ id, label, mesh, ...(kind ? { kind } : {}) })

test('pieces are grouped by kind, in the order the kinds first appear, loose pieces last', () => {
  const groups = groupPieces([piece(1, 'Teil 1'), piece(2, 'IfcAnnotation · Text A', 'IfcAnnotation'), piece(3, 'IfcPipeSegment · P', 'IfcPipeSegment'), piece(4, 'IfcAnnotation · Text B', 'IfcAnnotation')])
  assert.deepEqual(groups.map(group => [group.kind, group.pieces.map(item => item.id)]), [
    ['IfcAnnotation', [2, 4]],
    ['IfcPipeSegment', [3]],
    [null, [1]],
  ])
})

test('no pieces, no groups', () => {
  assert.deepEqual(groupPieces([]), [])
})

test('inside its group a piece is shown without its class', () => {
  assert.equal(pieceName(piece(1, 'IfcPump · Pump 1', 'IfcPump')), 'Pump 1')
  assert.equal(pieceName(piece(2, 'IfcPump', 'IfcPump')), 'IfcPump')
  assert.equal(pieceName(piece(3, 'Teil 3')), 'Teil 3')
})
