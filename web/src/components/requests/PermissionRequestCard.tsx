import { useId, useMemo, useState } from 'react';
import { Check, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import type { PendingPermission } from '../../types';
import { cn } from '../../lib/utils';
import { NoticeCard, noticeActionClass, noticeSurface } from '../feedback';

interface PermissionRequestCardProps {
  request: PendingPermission;
  onReply: (requestID: string, reply: 'once' | 'always' | 'reject', message?: string) => Promise<void>;
  tone?: 'default' | 'overlay';
}

function stringify(value: unknown) {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

const skillActions = new Map([
  ['create_skill', '创建技能'], ['update_skill', '更新技能'], ['create_tool', '创建工具'], ['update_tool', '更新工具'],
  ['enable', '启用'], ['disable', '停用'], ['uninstall', '卸载'], ['test_tool', '复测工具'],
])
const scopeNames = new Map([['project', '当前项目'], ['session', '当前会话'], ['role', '当前角色'], ['channel', '当前渠道'], ['user', '当前用户']])

function reviewSkill(request: PendingPermission) {
  const local = request.permission.startsWith('shell.skill.')
  if (!local && request.permission !== 'skill.write') return
  const info = request.metadata ?? {}
  const action = skillActions.get(String(info.action)) ?? (local ? '运行自建工具' : '保存技能')
  const label = request.permission === 'shell.skill.author' ? action + '并运行测试' : action
  const scope = scopeNames.get(String(info.scope))
  const tools = Array.isArray(info.tools) ? info.tools : []
  const files = Array.isArray(info.files) ? info.files : []
  const details = [info.content, ...tools.map(item => [item.name, item.code, stringify(item.tests)].join('\n')),
    ...files.map(file => [file.path, file.content].join('\n')), stringify(info.arguments)].filter(Boolean).join('\n\n')
  return { label, scope, local, details }
}

export function PermissionRequestCard({ request, onReply, tone = 'default' }: PermissionRequestCardProps) {
  const titleId = useId();
  const [submitting, setSubmitting] = useState<'once' | 'always' | 'reject' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const desktop = request.permission === 'desktop.control';
  const review = useMemo(() => reviewSkill(request), [request])
  const permissionLabel = desktop ? '操作本机桌面' : review?.label ?? request.permission;
  const canAlwaysAllow = !desktop && request.always.length > 0;
  const metadata = useMemo(() => {
    const entries = Object.entries(request.metadata ?? {});
    if (entries.length === 0) return '';
    return entries.map(([key, value]) => `${key}: ${stringify(value)}`).join('\n\n');
  }, [request.metadata]);
  const patternSummary = request.patterns.length > 0 ? request.patterns.join(', ') : '当前工具调用';
  const agentPath = typeof request.metadata?.agentPath === 'string' ? request.metadata.agentPath : '';
  const targetPath = typeof request.metadata?.path === 'string' ? request.metadata.path : '';
  const reason = typeof request.metadata?.reason === 'string' ? request.metadata.reason
    : desktop && typeof request.metadata?.scope === 'string' ? request.metadata.scope : '';
  const requestSummary = [
    `权限: ${permissionLabel}`,
    `范围: ${patternSummary}`,
    !desktop && request.tool?.callID ? `工具调用: ${request.tool.callID}` : '',
    desktop ? reason : review ? review.scope : metadata ? `参数:\n${metadata}` : '',
    canAlwaysAllow ? `记住范围: ${request.always.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  async function handleReply(reply: 'once' | 'always' | 'reject') {
    setSubmitting(reply);
    setError(null);
    try {
      await onReply(request.id, reply);
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : String(nextError));
    } finally {
      setSubmitting(null);
    }
  }

  return (
    <div
      role="group"
      aria-labelledby={titleId}
      title={requestSummary}
      className={cn(
        noticeSurface({ tone: 'warning', variant: tone }),
        'eden-permission max-w-full overflow-hidden p-4',
      )}
    >
      <div className="flex min-w-0 items-start gap-3">
        <div
          className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-warning/10 text-warning"
        >
          <ShieldAlert className="h-4 w-4" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] uppercase tracking-[0.15em] text-warning">权限请求</span>
            {!desktop && request.tool?.callID && <span className="text-xs text-text-muted">工具调用：{request.tool.callID}</span>}
          </div>
          <div id={titleId} className="mt-1 text-base font-medium text-text">{permissionLabel}</div>

          <div className={cn('mt-3 rounded-xl border px-3 py-3 text-xs', tone === 'overlay' ? 'border-highlight/10 bg-highlight/5 text-text' : 'border-border bg-bg text-text-muted')}>
            <div className="grid gap-2 sm:grid-cols-[5rem_minmax(0,1fr)]">
              <span>操作范围</span><span className="break-all font-mono text-current">{patternSummary}</span>
              {review?.scope && <><span>适用范围</span><span>{review.scope}</span></>}
              {agentPath && <><span>执行智能体</span><span className="break-all font-mono text-current">{agentPath}</span></>}
              {targetPath && <><span>目标路径</span><span className="break-all font-mono text-current">{targetPath}</span></>}
              {reason && <><span>请求原因</span><span className="leading-relaxed text-current">{reason}</span></>}
            </div>
            {review?.local && <p className="mt-2 text-warning">代码将以当前系统账号在本机运行，可访问文件和网络。</p>}
            {review?.details && <details className="mt-2">
              <summary className="cursor-pointer">{review.local ? '查看代码和参数' : '查看内容'}</summary>
              <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap break-all font-mono">{review.details}</pre>
            </details>}
          </div>

          {error && (
            <NoticeCard tone="error" title="权限答复失败" description={error} variant={tone} className="mt-3" />
          )}

          <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => void handleReply('reject')}
            disabled={submitting !== null}
            aria-busy={submitting === 'reject'}
            className={cn(noticeActionClass, 'mr-auto hover:border-danger/30 hover:text-danger')}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            {submitting === 'reject' ? '处理中' : '拒绝'}
          </button>
          <button
            type="button"
            onClick={() => void handleReply('once')}
            disabled={submitting !== null}
            aria-busy={submitting === 'once'}
            className={cn(
              noticeActionClass,
              'border-accent bg-accent text-on-accent hover:border-accent-hover hover:bg-accent-hover',
            )}
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            {submitting === 'once' ? '处理中' : desktop ? '允许本任务' : '本次允许'}
          </button>
          {canAlwaysAllow && (
            <button
              type="button"
              onClick={() => void handleReply('always')}
              disabled={submitting !== null}
              aria-busy={submitting === 'always'}
              className={cn(
                noticeActionClass,
                'hover:border-accent/40 hover:text-accent',
              )}
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              {submitting === 'always' ? '处理中' : '始终允许'}
            </button>
          )}
          </div>
        </div>
      </div>
    </div>
  );
}
