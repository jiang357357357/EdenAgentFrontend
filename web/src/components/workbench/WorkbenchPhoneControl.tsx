import { Mic, MicOff, Phone, PhoneCall, PhoneOff } from 'lucide-react'
import type { WorkbenchPhone } from './workbench-phone'

export function WorkbenchPhoneControl({ phone }: { phone?: WorkbenchPhone }) {
  const compact = phone?.compact
  const active = phone?.state === 'connected' || phone?.state === 'dialing'
  const title = !phone ? '请先打开一个会话' : phone.unavailable || (phone.state === 'idle' ? '拨打电话' : '打开通话界面')
  return <div role="group" aria-label="通话控制" className={compact ? 'workbench-phone-compact' : 'workbench-phone-group'}>
    <button type="button" className="workbench-command workbench-phone" data-call-state={phone?.state}
      aria-label={compact ? '展开通话' : '电话'} title={title} aria-haspopup="dialog"
      disabled={!phone || Boolean(phone.unavailable)} onClick={phone?.open}>
      {active ? <PhoneCall size={16}/> : <Phone size={16}/>}<span>{compact?.elapsed ?? '电话'}</span>
    </button>
    {compact && <>
      <button type="button" className="workbench-icon" title={compact.muted ? '取消静音' : '静音'}
        aria-label={compact.muted ? '取消静音' : '静音'} aria-pressed={compact.muted}
        disabled={compact.muteDisabled} onClick={compact.toggleMute}>
        {compact.muted ? <MicOff/> : <Mic/>}
      </button>
      <button type="button" className="workbench-icon" aria-label="挂断" title="挂断" onClick={compact.hangUp}><PhoneOff/></button>
    </>}
  </div>
}
