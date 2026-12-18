import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultCharacterPlacement, readCharacterPlacement, writeCharacterPlacement } from '../src/components/character/character-placement-storage.ts'
const storage = () => {
  const values = new Map()
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
}
test('latest adjustment is readable immediately on reopening without waiting for a timer', () => {
  const disk = storage(), key = 'eden-character-placement:mon:21'
  writeCharacterPlacement(disk, key, {x:.2,y:-.1,scale:.65,rotationDegrees:-15})
  const latest = {x:.3,y:-.2,scale:.7,rotationDegrees:24}
  writeCharacterPlacement(disk, key, latest)
  assert.deepEqual(readCharacterPlacement(disk,key), latest)
  assert.deepEqual(readCharacterPlacement(disk,'eden-character-placement:local:21'), defaultCharacterPlacement)
  assert.deepEqual(readCharacterPlacement(disk,key), latest)
})
test('storage failures are surfaced rather than reporting saved placement', () => {
  assert.throws(() => writeCharacterPlacement({getItem:()=>null,setItem:()=>{}}, 'key',defaultCharacterPlacement), /could not be saved/)
  assert.throws(() => writeCharacterPlacement({getItem:()=>null,setItem:()=>{throw new Error('quota')}}, 'key',defaultCharacterPlacement), /quota/)
})
test('existing keys restore and reset replaces the stored placement', () => {
  const disk=storage(), key='eden-character-placement:mon:21'
  disk.setItem(key,JSON.stringify({x:.4,y:.1,scale:.62}))
  assert.deepEqual(readCharacterPlacement(disk,key), {x:.4,y:.1,scale:.62,rotationDegrees:0})
  disk.setItem(key,JSON.stringify({x:.4,y:.1,scale:.62,rotationDegrees:-220}))
  assert.equal(readCharacterPlacement(disk,key).rotationDegrees,-180)
  writeCharacterPlacement(disk,key,defaultCharacterPlacement)
  assert.deepEqual(readCharacterPlacement(disk,key),defaultCharacterPlacement)
})
