import type { CSSProperties } from "react"
import type { LucideIcon } from "lucide-react"

interface SwitchProps {
  label: string
  icon?: LucideIcon
  value: boolean
  disabled?: boolean
  title?: string
  onChange: (value: boolean) => void
}

export function ToggleRow({ label, icon: Icon, value, disabled, title, onChange }: SwitchProps) {
  return (
    <label className="settings-row settings-switch" title={title}>
      <span>{Icon && <Icon aria-hidden />}{label}</span>
      <input type="checkbox" role="switch" aria-checked={value} checked={value} disabled={disabled}
        onChange={event => onChange(event.currentTarget.checked)} />
    </label>
  )
}

interface RangeProps {
  label: string
  value: number
  min: number
  max: number
  disabled?: boolean
  onChange: (value: number) => void
}

export function RangeControl({ label, value, min, max, disabled, onChange }: RangeProps) {
  const progress = (value - min) / (max - min) * 100
  return (
    <label className="settings-row settings-slider">
      <span>{label}</span>
      <input type="range" className="settings-range desktop-no-drag" aria-label={label}
        min={min} max={max} value={value} disabled={disabled} aria-valuetext={value + "%"}
        style={{ "--range-progress": progress + "%" } as CSSProperties}
        onChange={event => onChange(event.currentTarget.valueAsNumber)} />
      <output aria-hidden>{value}%</output>
    </label>
  )
}

interface ChoicesProps<T extends string> {
  label: string
  icon: LucideIcon
  value: T
  options: readonly { value: T; label: string; icon?: LucideIcon }[]
  onChange: (value: T) => void
}

export function ChoiceRow<T extends string>({ label, icon: Icon, value, options, onChange }: ChoicesProps<T>) {
  return (
    <div className="settings-row settings-choice">
      <span><Icon aria-hidden />{label}</span>
      <div role="radiogroup" aria-label={label} className="settings-options">
        {options.map(({ value: option, label: title, icon: Glyph }, index) => (
          <button key={option} type="button" role="radio" aria-checked={value === option}
            tabIndex={value === option ? 0 : -1} onClick={() => onChange(option)}
            onKeyDown={event => {
              const delta = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
              if (!delta) return
              event.preventDefault()
              const next = (index + delta + options.length) % options.length
              event.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus()
              onChange(options[next].value)
            }}>
            {Glyph && <Glyph aria-hidden />}{title}
          </button>
        ))}
      </div>
    </div>
  )
}
