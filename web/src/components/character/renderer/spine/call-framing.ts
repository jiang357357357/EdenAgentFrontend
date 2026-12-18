import type { SpineBounds } from './spine-layout.ts'

type Point = { worldX: number; worldY: number }
type Rig = { findBone(name: string): Point | null }

// Sample the authored pose once. Tracking the moving eyes every frame would move
// the entire background during a blink, a head turn or a pointer interaction.
export function callFocus(rig: Rig, bounds: SpineBounds) {
  const left = rig.findBone('Eye_L'), right = rig.findBone('Eye_R')
  const anchor = rig.findBone('Touch_Eye') ?? rig.findBone('Touch_Eye_Key')
  const eyes = left && right ? {
    worldX: (left.worldX + right.worldX) / 2, worldY: (left.worldY + right.worldY) / 2,
  } : anchor ?? rig.findBone('Head_Rot')
  if (!eyes || !Number.isFinite(eyes.worldX) || !Number.isFinite(eyes.worldY)) return
  const crown = rig.findBone('Touch_Point') ?? rig.findBone('Touch_Point_Key')
  const base = anchor ?? eyes
  const tilt = crown ? Math.atan2(crown.worldX - base.worldX, base.worldY - crown.worldY) : 0
  // A reclining subject near an outer edge needs the camera tilted back towards
  // the scene or the close-up exposes a blank strip behind the head.
  const edge = (eyes.worldX - bounds.x) / bounds.width - .5
  const outward = Math.abs(edge) > .36 && Math.abs(edge) < .6 && edge * tilt > 0
  const turn = outward ? tilt * 2 : Math.sign(tilt) * Math.max(0, Math.abs(tilt) - Math.PI / 6)
  const rotation = -Math.max(-Math.PI / 2, Math.min(Math.PI / 2, turn))
  const span = left && right ? Math.hypot(left.worldX - right.worldX, left.worldY - right.worldY) : 0
  return { x: eyes.worldX, y: eyes.worldY, span, rotation }
}

export function frameCall(focus: NonNullable<ReturnType<typeof callFocus>>, bounds: SpineBounds,
  width: number, height: number, preview = false) {
  // The settings banner keeps its caption on the left even in small windows.
  const narrow = !preview && (width <= 760 || width < height)
  const span = focus.span > 0 ? focus.span : bounds.height * .085
  const scale = Math.max(width / bounds.width, height / bounds.height,
    Math.min(height * .19 / span, width * (narrow ? .29 : .14) / span, height * 3.4 / bounds.height))
  const { x, y, rotation } = focus
  const cos = Math.cos(rotation), sin = Math.sin(rotation)
  return {
    scale, rotation,
    x: width * (narrow ? .53 : .714) - scale * (x * cos - y * sin),
    y: height * (narrow ? .33 : .436) - scale * (x * sin + y * cos),
  }
}
