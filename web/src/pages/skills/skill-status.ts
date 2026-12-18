import type { InstalledSkill } from '../../lib/skill-client'

const channelNames = { app: '应用内', qq: 'QQ', douyin: '抖音', internal: '内部' }

export function channelLabel(channels: NonNullable<InstalledSkill['channels']>) {
  return `仅${channels.map(channel => channelNames[channel]).join('、')}会话`
}

export function skillStatus(skill: InstalledSkill) {
  if (!skill.enabled) return { label: '已停用', tone: 'neutral' }
  if (skill.scopeMismatch === 'channel' && skill.channels?.length) {
    return { label: channelLabel(skill.channels), tone: 'neutral' }
  }
  if (skill.scopeMismatch) {
    const profile = skill.profiles?.length === 1 ? skill.profiles[0] : undefined
    const label = profile === 'self_awake' ? '仅自主唤醒' : profile === 'subagent' ? '仅子智能体' : '当前会话不适用'
    return { label, tone: 'neutral' }
  }
  return skill.available ? { label: '已启用', tone: 'success' } : { label: '不可用', tone: 'error' }
}
