import { MessageSquare } from "lucide-react"
import { useState } from "react"
import { resolveCoreAssetUrl } from "../../lib/auth"
import { cn } from "../../lib/utils"
import type { Session } from "../../types"

type AvatarSession = Pick<Session, "participants" | "avatarUrl"> & Partial<Pick<Session, "messages">>

export function SessionAvatar({ session, active }: { session: AvatarSession; active: boolean }) {
  const participant = [...(session.participants ?? [])].sort((left, right) => (left.position ?? 0) - (right.position ?? 0))
    .find(item => item.avatarUrl)
  const source = participant?.avatarUrl ?? session.avatarUrl
    ?? [...(session.messages ?? [])].reverse().find(message => message.role === "assistant" && message.speaker?.avatarUrl)?.speaker?.avatarUrl
  const url = resolveCoreAssetUrl(source)
  const name = participant?.characterName || participant?.actorName
  const [failed, setFailed] = useState<string | null>(null)
  return <span className="relative flex h-[4.2vh] w-[4.2vh] shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-card" title={name}>
    {url && url !== failed ? <img src={url} alt={name ? `${name}的头像` : ""} className="h-full w-full object-cover object-top" loading="lazy" onError={() => setFailed(url)} />
      : <MessageSquare aria-hidden="true" className={cn("h-[2.6vh] min-h-4 w-[2.6vh] min-w-4", active && "text-accent")} />}
  </span>
}
