import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"
import { DesktopPetStage } from "../../components/desktop-pet"
import type { ActiveCharacterAction, CoreAssistant } from "../../lib/auth"
import {
  clampDesktopPetPosition, getDesktopEnvironmentPreview, listenDesktopEnvironment,
  MIN_PET_CHARACTER_HEIGHT, type DesktopEnvironmentPreview,
} from "../../lib/desktop-window"
import { cn } from "../../lib/utils"
import { DesktopPanelPreview, PetInputPreview, wallpaperStyle } from "./DesktopPreviewParts"
import type { PetControls } from "./usePetSettings"

export interface PetPreviewProps extends PetControls {
  assistant?: CoreAssistant | null
  assistantError?: string
  activeCharacterAction?: ActiveCharacterAction
}

export function DesktopPositionPreview({ assistant, assistantError, activeCharacterAction, settings, patchSettings }: PetPreviewProps) {
  const [desktopEnvironment, setDesktopEnvironment] = useState<DesktopEnvironmentPreview | null>(null)
  const [previewDragging, setPreviewDragging] = useState(false)
  const previewSurfaceRef = useRef<HTMLDivElement | null>(null)
  const previewDragRef = useRef<{
    pointerId: number
    startClientX: number
    startClientY: number
    startWindowX: number
    startWindowY: number
    surfaceWidth: number
    surfaceHeight: number
  } | null>(null)
  const characterName = assistant?.character?.name || assistant?.name || "默认角色"
  const { showInput, petScale, inputOpacity, dock, windowX, windowY, inputHeight, inputFontScale } = settings

  useEffect(() => {
    let disposed = false
    let unsubscribe: (() => void) | undefined
    void getDesktopEnvironmentPreview().then((nextEnvironment) => {
      if (!disposed) setDesktopEnvironment(nextEnvironment)
    })
    void listenDesktopEnvironment((nextEnvironment) => {
      if (!disposed) setDesktopEnvironment(nextEnvironment)
    }).then((cleanup) => {
      unsubscribe = cleanup
      if (disposed) cleanup?.()
    })
    return () => {
      disposed = true
      unsubscribe?.()
    }
  }, [])

  const previewInputRatio = showInput ? Math.max(0.28, Math.min(0.5, (inputHeight + 16) / 100)) : 0
  const previewGapRatio = showInput ? 0.04 : 0
  const fallbackPreviewWindowHeight =
    (0.5 * (petScale / 100) * 100) / Math.max(0.12, 1 - previewInputRatio - previewGapRatio)
  const calculatedDesktopPetHeight = desktopEnvironment
    ? Math.round(
        Math.max(MIN_PET_CHARACTER_HEIGHT, desktopEnvironment.workArea.height * 0.5 * (petScale / 100)) /
          Math.max(0.12, 1 - previewInputRatio - previewGapRatio),
      )
    : 0
  const calculatedDesktopPetWidth = Math.round(calculatedDesktopPetHeight * (7 / 16))
  const baseDesktopPetHeight = desktopEnvironment
    ? Math.round(
        Math.max(MIN_PET_CHARACTER_HEIGHT, desktopEnvironment.workArea.height * 0.5) /
          Math.max(0.12, 1 - previewInputRatio - previewGapRatio),
      )
    : 0
  const baseDesktopPetWidth = Math.round(baseDesktopPetHeight * (7 / 16))
  const previewPetScale = baseDesktopPetHeight > 0 ? calculatedDesktopPetHeight / baseDesktopPetHeight : 1
  const previewWindowHeight = Math.min(96, Math.max(36, fallbackPreviewWindowHeight))
  const desktopAspectRatio =
    desktopEnvironment && desktopEnvironment.displayBounds.height > 0
      ? desktopEnvironment.displayBounds.width / desktopEnvironment.displayBounds.height
      : undefined
  const workArea = desktopEnvironment?.workArea
  const displayBounds = desktopEnvironment?.displayBounds
  const fallbackPetX = workArea
    ? dock === "left"
      ? workArea.x + 16
      : dock === "right"
        ? workArea.x + workArea.width - calculatedDesktopPetWidth - 16
        : workArea.x + Math.round((workArea.width - calculatedDesktopPetWidth) / 2)
    : 0
  const fallbackPetY = workArea ? workArea.y + workArea.height - calculatedDesktopPetHeight - 16 : 0
  const requestedPetX = windowX ?? fallbackPetX
  const requestedPetY = windowY ?? fallbackPetY
  const boundedPetPosition = workArea
    ? clampDesktopPetPosition(
        { x: requestedPetX, y: requestedPetY },
        { width: calculatedDesktopPetWidth, height: calculatedDesktopPetHeight },
        workArea,
      )
    : { x: requestedPetX, y: requestedPetY }
  const previewPetX = boundedPetPosition.x
  const previewPetY = boundedPetPosition.y
  const petPreviewPlacement =
    displayBounds && displayBounds.width > 0 && displayBounds.height > 0
      ? {
          left: `${((previewPetX - displayBounds.x) / displayBounds.width) * 100}%`,
          top: `${((previewPetY - displayBounds.y) / displayBounds.height) * 100}%`,
          width: `${(baseDesktopPetWidth / displayBounds.width) * 100}%`,
          height: `${(baseDesktopPetHeight / displayBounds.height) * 100}%`,
        }
      : undefined

  const startPreviewPetDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!displayBounds || displayBounds.width <= 0 || displayBounds.height <= 0) return
    const surfaceBounds = previewSurfaceRef.current?.getBoundingClientRect()
    if (!surfaceBounds || surfaceBounds.width <= 0 || surfaceBounds.height <= 0) return

    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    previewDragRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startWindowX: previewPetX,
      startWindowY: previewPetY,
      surfaceWidth: surfaceBounds.width,
      surfaceHeight: surfaceBounds.height,
    }
    setPreviewDragging(true)
  }

  const movePreviewPet = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = previewDragRef.current
    if (!drag || drag.pointerId !== event.pointerId || !displayBounds) return

    event.preventDefault()
    const desktopDeltaX = ((event.clientX - drag.startClientX) / drag.surfaceWidth) * displayBounds.width
    const desktopDeltaY = ((event.clientY - drag.startClientY) / drag.surfaceHeight) * displayBounds.height
    const position = clampDesktopPetPosition(
      {
        x: Math.round(drag.startWindowX + desktopDeltaX),
        y: Math.round(drag.startWindowY + desktopDeltaY),
      },
      { width: calculatedDesktopPetWidth, height: calculatedDesktopPetHeight },
      workArea ?? displayBounds,
    )
    patchSettings({ windowX: Math.round(position.x), windowY: Math.round(position.y) })
  }

  const finishPreviewPetDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = previewDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    previewDragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    setPreviewDragging(false)
  }

  return (
    <div className="settings-position">
      <div
        ref={previewSurfaceRef}
        className="relative flex w-full shrink-0 items-start justify-center overflow-hidden rounded-lg border border-accent/25 bg-bg"
        style={{ aspectRatio: desktopAspectRatio ?? 16 / 9, maxWidth: `calc((100cqh - 185px) * ${desktopAspectRatio ?? 16 / 9})` }}
      >
        {desktopEnvironment && desktopAspectRatio ? (
          <div className="relative h-full w-full overflow-hidden bg-overlay shadow-sm [container-type:size]">
            <div className="absolute inset-0" style={wallpaperStyle(desktopEnvironment)} aria-label="当前桌面壁纸" />
            {petPreviewPlacement ? (
              <div
                className={cn(
                  "absolute z-20 touch-none select-none overflow-hidden will-change-transform",
                  previewDragging ? "cursor-grabbing" : "cursor-grab",
                )}
                style={{
                  ...petPreviewPlacement,
                  transform: `scale(${previewPetScale})`,
                  transformOrigin: "top left",
                }}
                aria-label={`${characterName}实时桌宠预览`}
                title="拖动调整桌宠位置"
                onPointerDown={startPreviewPetDrag}
                onPointerMove={movePreviewPet}
                onPointerUp={finishPreviewPetDrag}
                onPointerCancel={finishPreviewPetDrag}
                onLostPointerCapture={finishPreviewPetDrag}
                onDragStart={(event) => event.preventDefault()}
              >
                <DesktopPetStage
                  assistant={assistant}
                  assistantError={assistantError}
                  activeCharacterAction={activeCharacterAction}
                  settings={settings}
                  inputCollapsed={false}
                  inputContent={<PetInputPreview opacity={inputOpacity} height={inputHeight} fontScale={inputFontScale} />}
                  preview
                />
              </div>
            ) : null}
            <DesktopPanelPreview environment={desktopEnvironment} />
          </div>
        ) : (
          <div
            className="absolute bottom-[2%] left-1/2 -translate-x-1/2 overflow-hidden transition-[height,opacity] duration-200"
            style={{
              height: `${previewWindowHeight}%`,
              aspectRatio: 7 / 16,
            }}
          >
            <DesktopPetStage
              assistant={assistant}
              assistantError={assistantError}
              activeCharacterAction={activeCharacterAction}
              settings={settings}
              inputCollapsed={false}
              inputContent={<PetInputPreview opacity={inputOpacity} height={inputHeight} fontScale={inputFontScale} />}
              preview
            />
          </div>
        )}
      </div>
      <div className="grid w-full grid-cols-2 gap-3">
        {([
          ["当前位置 X", windowX, "windowX"],
          ["当前位置 Y", windowY, "windowY"],
        ] as const).map(([label, value, key]) => (
          <label key={key} className="grid min-w-0 gap-1 text-sm text-text-muted">
            {label}
            <input
              type="number"
              value={value ?? ""}
              placeholder="自动"
              onChange={(event) => {
                const raw = event.target.value.trim()
                const next = Number(raw)
                patchSettings({ [key]: raw === "" || !Number.isFinite(next) ? null : next })
              }}
              className="h-9 w-full min-w-0 rounded-lg border border-border bg-bg px-[6%] text-text outline-none focus:border-accent"
            />
          </label>
        ))}
      </div>
    </div>
  )
}
