import { useEffect, useState, type CSSProperties } from "react"
import { ArrowUp, BatteryMedium, Clock3, Menu, Volume2, Wifi } from "lucide-react"
import { resolveDesktopFileUrl, type DesktopEnvironmentPreview } from "../../lib/desktop-window"
import { cn } from "../../lib/utils"

export function PetInputPreview({ opacity, height, fontScale }: { opacity: number; height: number; fontScale: number }) {
  const fontRatio = Math.max(70, Math.min(140, fontScale)) / 100
  return (
    <div
      className="relative flex flex-col overflow-hidden rounded-[6cqh] border border-highlight/15 text-text shadow-sm backdrop-blur-md"
      style={{
        height: `${Math.max(28, Math.min(50, height + 16))}cqh`,
        backgroundColor: `color-mix(in srgb, var(--color-overlay) ${Math.max(30, Math.min(100, opacity))}%, transparent)`,
      }}
      aria-label="桌宠快捷输入框预览"
    >
      <div className="min-h-0 flex-1 px-[6cqh] py-[5cqh]" style={{ fontSize: `${2 * fontRatio}cqh` }}>
        <p className="text-text">今天需要我做什么？</p>
        <p className="mt-[4cqh] rounded-[3cqh] bg-accent-dim px-[4cqh] py-[2cqh] text-right text-text">
          继续优化桌宠交互
        </p>
      </div>
      <div className="flex h-[24%] items-center gap-[3cqh] border-t border-highlight/12 px-[5cqh]">
        <span className="min-w-0 flex-1 text-text-muted" style={{ fontSize: `${2 * fontRatio}cqh` }}>输入消息…</span>
        <span className="flex aspect-square h-[62%] items-center justify-center rounded-full bg-accent text-on-accent">
          <ArrowUp className="h-[52%] w-[52%]" />
        </span>
      </div>
    </div>
  )
}

export function wallpaperStyle(environment: DesktopEnvironmentPreview | null): CSSProperties {
  const fileUrl = resolveDesktopFileUrl(environment?.wallpaper.filePath)
  const mode = environment?.wallpaper.mode ?? "zoom"
  const style: CSSProperties = {
    backgroundColor: environment?.wallpaper.primaryColor || "var(--color-overlay)",
    backgroundImage: fileUrl ? `url("${fileUrl}")` : undefined,
    backgroundPosition: "center",
    backgroundRepeat: "no-repeat",
    backgroundSize: "cover",
  }
  if (mode === "scaled") style.backgroundSize = "contain"
  if (mode === "stretched") style.backgroundSize = "100% 100%"
  if (mode === "centered") style.backgroundSize = "auto"
  if (mode === "wallpaper") {
    style.backgroundRepeat = "repeat"
    style.backgroundSize = "auto"
  }
  return style
}

export function DesktopPanelPreview({ environment }: { environment: DesktopEnvironmentPreview }) {
  const [now, setNow] = useState(() => new Date())
  const panel = environment.panel

  useEffect(() => {
    if (!panel) return
    const delay = 60_000 - (Date.now() % 60_000)
    let interval: number | undefined
    const timer = window.setTimeout(() => {
      setNow(new Date())
      interval = window.setInterval(() => setNow(new Date()), 60_000)
    }, delay)
    return () => {
      window.clearTimeout(timer)
      if (interval !== undefined) window.clearInterval(interval)
    }
  }, [panel])

  if (!panel) return null
  const vertical = panel.position === "left" || panel.position === "right"
  const displaySize = vertical ? environment.displayBounds.width : environment.displayBounds.height
  const thickness = `${(panel.height / Math.max(1, displaySize)) * 100}%`
  const configured = panel.applets.join(" ")
  const positionStyle: CSSProperties = vertical
    ? { top: 0, bottom: 0, width: thickness, [panel.position]: 0 }
    : { left: 0, right: 0, height: thickness, [panel.position]: 0 }
  const time = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false }).format(now)

  return (
    <div
      className={cn(
        "absolute z-30 flex items-center justify-between bg-overlay/88 px-[0.7%] text-text shadow-[0_-0.1cqh_1cqh_color-mix(in_srgb,var(--color-scrim)_28%,transparent)] backdrop-blur-sm",
        vertical && "flex-col px-0 py-[0.7%]",
        panel.autoHide && "opacity-65",
      )}
      style={positionStyle}
      aria-label={`Cinnamon ${panel.position} panel preview`}
    >
      <div className={cn("flex h-full items-center gap-[0.55cqh]", vertical && "h-auto w-full flex-col")}>
        {configured.includes("menu@cinnamon.org") ? <Menu className="h-[52%] w-auto min-w-0" /> : null}
        {configured.includes("grouped-window-list@cinnamon.org") ? (
          <div className={cn("h-[58%] w-[12%] rounded-sm bg-highlight/12", vertical && "h-[8%] w-[58%]")} />
        ) : null}
      </div>
      <div className={cn("flex h-full items-center gap-[0.65cqh]", vertical && "h-auto w-full flex-col")}>
        {configured.includes("network@cinnamon.org") ? <Wifi className="h-[42%] w-auto" /> : null}
        {configured.includes("sound@cinnamon.org") ? <Volume2 className="h-[42%] w-auto" /> : null}
        {configured.includes("power@cinnamon.org") ? <BatteryMedium className="h-[42%] w-auto" /> : null}
        {configured.includes("calendar@cinnamon.org") ? (
          <span className="flex items-center gap-[0.25cqh] text-[clamp(0.375rem,1.15cqh,0.75rem)] tabular-nums">
            <Clock3 className="h-[1.45cqh] w-[1.45cqh]" />
            {time}
          </span>
        ) : null}
      </div>
    </div>
  )
}
