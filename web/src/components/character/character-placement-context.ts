import { createContext, type CSSProperties } from 'react'

export type CharacterPlacement = { x: number; y: number; scale: number; rotationDegrees: number }
export const characterRotationLimit = 180

export function characterPlacementStyle({ x, y, scale, rotationDegrees }: CharacterPlacement): CSSProperties {
  return {
    transform: `translate(${x * 100}%, ${y * 100}%) rotate(${rotationDegrees}deg) scale(${scale})`,
    transformOrigin: 'center',
  }
}
// A fixed canvas renders the full scene before the panel clips its outer edges.
export const CharacterPlacementContext = createContext<CharacterPlacement | null>(null)
