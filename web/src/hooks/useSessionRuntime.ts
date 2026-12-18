import { filterChatEvents } from '../lib/chat-event-filter';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  abortSession as abortSessionRaw,
  compactSession as compactSessionRaw,
  createSessionRaw,
  deleteSession as deleteSessionRaw,
  deleteMessage as deleteMessageRaw,
  readMessageReply,
    getPermissionMode,
    getRuntimeModelConfig,
  getSubagentThreadDetails as getSubagentThreadDetailsRaw,
  followupSubagent as followupSubagentRaw,
  interruptSubagent as interruptSubagentRaw,
  listPermissionsRaw,
  listCameraCaptureRequests,
  listQuestionsRaw,
  listScreenCaptureRequests,
  listMessagesRaw,
  listSessionsRaw,
  readSessionRaw,
  isBackgroundSession,
  rejectQuestion,
  renameSession as renameSessionRaw,
  setSessionArchived as setSessionArchivedRaw,
  setSessionPinned as setSessionPinnedRaw,
  moveSessionToProject as moveSessionToProjectRaw,
  replyPermission,
  replyQuestion,
  sendPromptAsync,
  setPermissionMode as setPermissionModeRaw,
  updateSessionParticipants as updateSessionParticipantsRaw,
  subscribeEvents,
} from '../lib/agent-client';
import type { ApiEvent, ApiSession, PendingCameraCapture, PendingScreenCapture } from '../lib/agent-client';
import {
  acceptLocalUserMessage,
  applyRuntimeEvent,
  failLocalUserMessage,
  hydratePendingPermissions,
  hydratePendingQuestions,
  hydrateSessionList,
  invalidateInactiveSessions,
  hydrateSessionMessages,
  prependSessionMessages,
  pushLocalUserMessage,
  initialRuntimeState,
  resetRuntime,
  removeSession,
  runtimeReducer,
  setActiveSession,
  setSessionStatus,
  setConnectionState,
  setConnectionError,
  setLoadingOlderMessages,
} from '../lib/session-reducer';
import { selectActiveSession, selectPendingPermissions, selectPendingQuestions, selectSessionStatus } from '../lib/session-selectors';
import { createSessionSummarySelector } from '../lib/session-summary-selector';
import { sessionProjectEvent } from '../lib/session-project-state';
import { useSessionHistoryMaintenance } from './useSessionHistoryMaintenance';
import type { PermissionMode, PromptAttachment } from '../types';
import { handleScreenCaptureRequest } from '../lib/screen-capture';
import { handleCameraCaptureRequest } from '../lib/camera-capture';
import { ConnectionFeedback, initialConnectionFeedback } from '../lib/connection-feedback';
import { getRuntimeOriginRevision, getStoredRuntimeOrigin } from '../lib/runtime-origin';
import { useSessionConnectionFeedback } from './useSessionConnectionFeedback';
import { forgetSessionChannel } from '../lib/rpc-transport';
import { PendingQuestionSync } from '../lib/pending-question-sync';
import { coalesceSessionSnapshot } from '../lib/session-snapshot-requests';
import type { DesktopVoiceTurn } from '../lib/agent-voice-call';

type RefreshGuard = () => boolean;
const authenticationError = /authentication_expired|not_authenticated|core_authentication_expired|Mon authentication rejected/i;

interface UseSessionRuntimeOptions {
  onEvent?: (event: ApiEvent) => void;
  defaultParticipantID?: number | string;
  initialSessionID?: string;
  manageGlobalRequests?: boolean;
  autoSelectFirst?: boolean;
  sessionOnly?: boolean;
}

async function refreshModelWhenIdle(sessionID: string) {
  try { await getRuntimeModelConfig(sessionID); }
  catch (error) {
    // Reading the catalogue can rebind models. A busy session keeps its binding.
    if (!(error instanceof Error && error.message === 'Wait for the session to become idle before configuration')) throw error;
  }
}

export function useSessionRuntime(enabled = true, options: UseSessionRuntimeOptions = {}) {
  const [state, dispatch] = useReducer(runtimeReducer, { ...initialRuntimeState, activeSessionId: options.initialSessionID || undefined });
  const [permissionMode, setPermissionModeState] = useState<PermissionMode>('restricted');
  const [draftParticipantIDs, setDraftParticipantIDs] = useState<Array<number | string>>([]);
  const [modelErrors, setModelErrors] = useState<Record<string, string>>({});
  const [connectionFeedback, setConnectionFeedback] = useState(initialConnectionFeedback);
  const feedbackRevisionRef = useRef(initialConnectionFeedback.revision);
  const connectionFeedbackController = useMemo(() => new ConnectionFeedback((next) => {
    feedbackRevisionRef.current = next.revision;
    setConnectionFeedback(next);
  }), []);
  const activeSessionIdRef = useRef<string | undefined>(state.activeSessionId);
  const draftCreationRef = useRef<{ epoch: number; selection: number; request: ReturnType<typeof createSessionRaw> } | undefined>(undefined);
  const cachedSessionIdsRef = useRef<string[]>([]);
  cachedSessionIdsRef.current = Object.keys(state.sessions);
  const eventErrorTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const sendingSessionIdsRef = useRef(new Set<string>());
  const preparingSessionIdsRef = useRef(new Map<string, object>());
  const hydratingSessionIdsRef = useRef(new Map<string, object>());
  const olderPageRequestsRef = useRef(new Map<string, object>());
  const historySelectionRevisionRef = useRef(0);
  const deletedSessionIdsRef = useRef(new Set<string>());
  const onEventRef = useRef(options.onEvent);
  const projectNotifications = useRef({ revision: -1, sessions: new Map<string, bigint>() });
  const notifyRuntimeEvent = useCallback((event: ApiEvent) => {
    const project = sessionProjectEvent(event);
    if (project) {
      const scope = getRuntimeOriginRevision();
      if (projectNotifications.current.revision !== scope)
        projectNotifications.current = { revision: scope, sessions: new Map() };
      const seen = projectNotifications.current.sessions;
      const revision = BigInt(project.projectRevision);
      if (revision <= (seen.get(project.sessionID) ?? -1n)) return;
      seen.set(project.sessionID, revision);
    }
    onEventRef.current?.(event);
  }, []);
  const defaultParticipantID = options.defaultParticipantID;

  const scopeRef = useRef({ enabled, epoch: 0, originRevision: getRuntimeOriginRevision() });
  const mountedRef = useRef(true);
  const originRevision = getRuntimeOriginRevision();
  if (scopeRef.current.enabled !== enabled || scopeRef.current.originRevision !== originRevision) {
    scopeRef.current = { enabled, epoch: scopeRef.current.epoch + 1, originRevision };
  }
  const scopeEpoch = scopeRef.current.epoch;
  const questionSync = useMemo(() => new PendingQuestionSync(), [scopeEpoch]);
  const [questionsLoading, setQuestionsLoading] = useState(false);
  const [questionSyncError, setQuestionSyncError] = useState<string>();
  const isRuntimeReady = useCallback(() => mountedRef.current && scopeRef.current.enabled
    && scopeRef.current.originRevision === getRuntimeOriginRevision(), [enabled, scopeEpoch]);
  const captureRefreshGuard = useCallback((revision = feedbackRevisionRef.current): RefreshGuard => {
    const { epoch, originRevision: origin } = scopeRef.current;
    return () => mountedRef.current && scopeRef.current.enabled && scopeRef.current.epoch === epoch
      && getRuntimeOriginRevision() === origin && connectionFeedbackController.isCurrent(revision);
  }, [connectionFeedbackController]);
  useSessionHistoryMaintenance(state, enabled, scopeEpoch, dispatch, captureRefreshGuard);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; scopeRef.current.epoch += 1; };
  }, []);

  useEffect(() => {
    activeSessionIdRef.current = state.activeSessionId;
  }, [state.activeSessionId]);

  useEffect(() => {
    onEventRef.current = options.onEvent;
  }, [options.onEvent]);

  useEffect(() => {
    if (activeSessionIdRef.current || defaultParticipantID === undefined || defaultParticipantID === null) return;
    setDraftParticipantIDs((current) => current.length ? current : [defaultParticipantID]);
  }, [defaultParticipantID]);

  useEffect(() => {
    for (const [sessionID, session] of Object.entries(state.sessions)) {
      if (session.status === 'idle') {
        sendingSessionIdsRef.current.delete(sessionID);
      } else {
        sendingSessionIdsRef.current.add(sessionID);
      }
    }
  }, [state.sessions]);

  const selectedRuntimeSession = state.activeSessionId ? state.sessions[state.activeSessionId] : undefined;
  useEffect(() => {
    const session = selectedRuntimeSession;
    if (!isRuntimeReady() || !session?.hydrated || session.status !== 'busy') return;
    const latestTurn = Object.values(session.turnTimings ?? {}).at(-1);
    if (latestTurn?.startedAt !== undefined && latestTurn.completedAt === undefined) return;
    if (Object.values(session.messages).some(message => message.localOnly && message.deliveryState === 'sending')) return;

    // A snapshot may have been taken during an idle action, which has no turn-completion event.
    const inScope = captureRefreshGuard();
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const reconcile = async () => {
      try {
        const snapshot = await readSessionRaw(session.id);
        if (disposed || !inScope()) return;
        if (snapshot.runtimeStatus === 'idle') {
          dispatch(setSessionStatus(session.id, 'idle', session));
          return;
        }
      } catch {
        // Channel recovery handles connection errors. Read again when the channel is available.
      }
      if (!disposed && inScope()) timer = setTimeout(reconcile, 2_500);
    };
    timer = setTimeout(reconcile, 1_000);
    return () => { disposed = true; clearTimeout(timer); };
  }, [captureRefreshGuard, isRuntimeReady, selectedRuntimeSession]);

  useEffect(() => {
    connectionFeedbackController.reset(enabled);
    setQuestionsLoading(false);
    setQuestionSyncError(undefined);
    if (enabled) return;
    setModelErrors({});
    dispatch(resetRuntime());
  }, [enabled, scopeEpoch, connectionFeedbackController]);

  const refreshSessions = useCallback(async (current: RefreshGuard = captureRefreshGuard()) => {
    if (!current()) return [];
    const visibleSessions = (rows: ApiSession[]) => rows.filter((session) => !deletedSessionIdsRef.current.has(session.id)
      && (!options.sessionOnly || session.id === activeSessionIdRef.current));
    const sessions = visibleSessions(await listSessionsRaw(page => {
      if (current()) dispatch(hydrateSessionList(visibleSessions(page), options.autoSelectFirst !== false));
    }));
    if (!current()) return [];
    const visible = new Set(sessions.map((session) => session.id));
    dispatch(hydrateSessionList(sessions, options.autoSelectFirst !== false));
    const hidden = await Promise.all(cachedSessionIdsRef.current.filter((id) => !visible.has(id))
      .map(async (id) => await isBackgroundSession(id) ? id : undefined));
    if (!current()) return [];
    for (const id of hidden) {
      if (!id) continue;
      dispatch(removeSession(id));
      if (activeSessionIdRef.current === id) activeSessionIdRef.current = undefined;
    }
    return visibleSessions(sessions);
  }, [captureRefreshGuard, options.autoSelectFirst, options.sessionOnly]);

  const refreshSessionMessages = useCallback(async (sessionID?: string, current: RefreshGuard = captureRefreshGuard()) => {
    if (!sessionID || !current()) return;
    const page = await listMessagesRaw(sessionID);
    if (!current() || deletedSessionIdsRef.current.has(sessionID)) return;
    dispatch(hydrateSessionMessages(sessionID, page));
  }, [captureRefreshGuard]);

  const refreshQuestions = useCallback(async (current: RefreshGuard = captureRefreshGuard()) => {
    if (!current()) return;
    const snapshot = questionSync.begin();
    setQuestionsLoading(true);
    try {
      const questions = await listQuestionsRaw(options.sessionOnly ? activeSessionIdRef.current : undefined);
      if (!current()) return;
      const merged = questionSync.finish(snapshot, questions);
      if (merged) dispatch(hydratePendingQuestions(merged.filter(item => !deletedSessionIdsRef.current.has(item.sessionID)
        && (!options.sessionOnly || item.sessionID === activeSessionIdRef.current))));
      if (questionSync.isLatest(snapshot)) setQuestionSyncError(undefined);
    } catch (error) {
      if (current() && questionSync.isLatest(snapshot)) setQuestionSyncError(error instanceof Error ? error.message : String(error));
      throw error;
    } finally {
      questionSync.cancel(snapshot);
      if (current() && questionSync.isLatest(snapshot)) setQuestionsLoading(false);
    }
  }, [captureRefreshGuard, questionSync, options.sessionOnly]);

  const channels = useSessionConnectionFeedback(enabled, scopeEpoch, state.activeSessionId, async (sessionID, live) => {
    const epoch = scopeRef.current.epoch;
    const current = () => live() && isRuntimeReady() && scopeRef.current.epoch === epoch && !deletedSessionIdsRef.current.has(sessionID)
      && (!options.sessionOnly || activeSessionIdRef.current === sessionID);
    await Promise.all([refreshQuestions(current), (async () => {
      const [session, page] = await Promise.all([readSessionRaw(sessionID), listMessagesRaw(sessionID)]);
      if (!current() || await isBackgroundSession(sessionID) || !current()) return;
      dispatch(hydrateSessionList([session], options.autoSelectFirst !== false));
      dispatch(hydrateSessionMessages(sessionID, page));
    })()]);
  }, options.sessionOnly);

  const refreshSessionModel = useCallback(async (sessionID: string, current: RefreshGuard = captureRefreshGuard(), propagateAuthentication = false) => {
    if (!current()) return;
    try {
      await coalesceSessionSnapshot(JSON.stringify(['session.model', sessionID]), () => refreshModelWhenIdle(sessionID));
      if (!current() || deletedSessionIdsRef.current.has(sessionID)) return;
      setModelErrors((current) => {
        if (!current[sessionID]) return current;
        const next = { ...current };
        delete next[sessionID];
        return next;
      });
    } catch (error) {
      if (!current() || deletedSessionIdsRef.current.has(sessionID)) return;
      const message = error instanceof Error ? error.message : String(error);
      if (authenticationError.test(message)) {
        dispatch(setConnectionError(message));
        if (propagateAuthentication) throw error;
        return;
      }
      setModelErrors((current) => current[sessionID] === message ? current : { ...current, [sessionID]: message });
    }
  }, [captureRefreshGuard]);

  const refreshBlockers = useCallback(async (current: RefreshGuard = captureRefreshGuard()) => {
    if (!current()) return;
    const requests: Promise<unknown>[] = [
      refreshQuestions(current),
      getPermissionMode().then(response => { if (current()) setPermissionModeState(response.mode); }),
    ];
    if (options.manageGlobalRequests !== false) requests.push(
      listPermissionsRaw().then(permissions => { if (current()) dispatch(hydratePendingPermissions(permissions.filter(item => !deletedSessionIdsRef.current.has(item.sessionID)))); }),
      listScreenCaptureRequests().then(requests => { if (current()) for (const request of requests) if (!deletedSessionIdsRef.current.has(request.sessionID)) void handleScreenCaptureRequest(request); }),
      listCameraCaptureRequests().then(requests => { if (current()) for (const request of requests) if (!deletedSessionIdsRef.current.has(request.sessionID)) void handleCameraCaptureRequest(request); }),
    );
    const results = await Promise.allSettled(requests);
    const errors = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
    if (errors.length) throw (errors.find(result => authenticationError.test(String(result.reason))) ?? errors[0])!.reason;
  }, [captureRefreshGuard, refreshQuestions, options.manageGlobalRequests]);

  useEffect(() => {
    if (!isRuntimeReady() || !state.activeSessionId) return;
    void refreshSessionModel(state.activeSessionId);
  }, [isRuntimeReady, refreshSessionModel, state.activeSessionId]);

  const activeSessionHydrated = state.activeSessionId
    ? Boolean(state.sessions[state.activeSessionId]?.hydrated)
    : false;

  useEffect(() => {
    if (!isRuntimeReady()) return;
    const sessionID = state.activeSessionId;
    if (!sessionID) return;
    if (activeSessionHydrated || hydratingSessionIdsRef.current.has(sessionID)) return;

    let cancelled = false;
    const inScope = captureRefreshGuard();
    const current = () => !cancelled && inScope();
    const operation = {};
    hydratingSessionIdsRef.current.set(sessionID, operation);

    async function hydrate() {
      try {
        const page = await listMessagesRaw(sessionID);
        if (!current() || deletedSessionIdsRef.current.has(sessionID)) return;
        dispatch(hydrateSessionMessages(sessionID, page));
      } catch (error) {
        if (!current() || deletedSessionIdsRef.current.has(sessionID)) return;
        dispatch(setConnectionError(error instanceof Error ? error.message : String(error)));
      } finally {
        if (hydratingSessionIdsRef.current.get(sessionID) === operation) hydratingSessionIdsRef.current.delete(sessionID);
      }
    }

    void hydrate();
    return () => {
      cancelled = true;
      if (hydratingSessionIdsRef.current.get(sessionID) === operation) hydratingSessionIdsRef.current.delete(sessionID);
    };
  }, [activeSessionHydrated, captureRefreshGuard, isRuntimeReady, state.activeSessionId]);

  const synchronizeConnection = useCallback(async (revision: number, initialConnection = false) => {
    const current = captureRefreshGuard(revision);
    if (!current()) return;
    try {
      const restoreHistory = async () => {
        const sessions = await refreshSessions(current);
        while (current()) {
          const selectedSessionID = activeSessionIdRef.current;
          const sessionID = selectedSessionID ?? (options.autoSelectFirst === false ? undefined : sessions[0]?.id);
          if (sessionID) {
            await refreshSessionMessages(sessionID, current);
            if (!current()) return;
            // Model rebinding has its own error state and must not delay reading durable history.
            void refreshSessionModel(sessionID, current);
          }
          if (activeSessionIdRef.current !== selectedSessionID && activeSessionIdRef.current !== sessionID) continue;
          return;
        }
      };
      // Approval synchronization still gates restored feedback, but not the first message paint.
      await Promise.all([restoreHistory(), refreshBlockers(current)]);
      if (current()) connectionFeedbackController.synchronized(revision);
    } catch (error) {
      if (!current()) return;
      const reason = error instanceof Error ? error.message : String(error);
      connectionFeedbackController.synchronized(revision, reason);
      if (initialConnection || authenticationError.test(reason)) dispatch(setConnectionError(reason));
    }
  }, [captureRefreshGuard, connectionFeedbackController, refreshBlockers, refreshSessionMessages, refreshSessionModel, refreshSessions]);

  const retryConnectionSync = useCallback(() => {
    if (!isRuntimeReady()) return;
    dispatch(setConnectionError(undefined));
    void synchronizeConnection(connectionFeedbackController.synchronizing());
  }, [connectionFeedbackController, isRuntimeReady, synchronizeConnection]);
  const dismissConnectionFeedback = useCallback(() => connectionFeedbackController.dismiss(), [connectionFeedbackController]);

  useEffect(() => {
    if (!isRuntimeReady()) return;
    let disposed = false;
    let cleanup: (() => void) | undefined;
    const epoch = scopeRef.current.epoch;
    const currentScope = () => !disposed && isRuntimeReady() && scopeRef.current.epoch === epoch;

    void subscribeEvents({
      onOpen: () => {
        if (!currentScope()) return;
        if (eventErrorTimerRef.current) {
          clearTimeout(eventErrorTimerRef.current);
          eventErrorTimerRef.current = undefined;
        }
        dispatch(setConnectionState('connected'));
        dispatch(setConnectionError(undefined));
        const opened = connectionFeedbackController.opened();
        // The active session is refreshed now; other cached sessions must load
        // a fresh snapshot when selected after missed stream notifications.
        if (opened.recovering) dispatch(invalidateInactiveSessions());
        void synchronizeConnection(opened.revision, !opened.recovering);
      },
      onError: (error) => {
        if (!currentScope()) return;
        connectionFeedbackController.disconnected(error);
        dispatch(setConnectionState('disconnected'));
        if (eventErrorTimerRef.current) {
          clearTimeout(eventErrorTimerRef.current);
        }
        eventErrorTimerRef.current = setTimeout(() => {
          eventErrorTimerRef.current = undefined;
          if (!currentScope()) return;
          dispatch(setConnectionError(error));
        }, 2000);
      },
      onEvent: filterChatEvents(isBackgroundSession, (event) => {
        if (!currentScope()) return;
        const properties = event.properties as { sessionID?: string; info?: { id?: string; sessionID?: string }; part?: { sessionID?: string } };
        const eventSessionID = properties.sessionID ?? properties.part?.sessionID ?? properties.info?.sessionID
          ?? (/^session\.(created|updated)$/.test(event.type) ? properties.info?.id : undefined);
        if (options.sessionOnly && eventSessionID && eventSessionID !== activeSessionIdRef.current) return;
        if (event.type === 'session.deleted' && eventSessionID) { deletedSessionIdsRef.current.add(eventSessionID); forgetSessionChannel(eventSessionID); }
        else if (eventSessionID && deletedSessionIdsRef.current.has(eventSessionID)) return;
        questionSync.event(event);
        notifyRuntimeEvent(event);
        if (event.type === 'screen_capture.requested' && options.manageGlobalRequests !== false) {
          const request = event.properties as Partial<PendingScreenCapture> | undefined;
          if (request && typeof request.id === 'string') {
            void handleScreenCaptureRequest(request as PendingScreenCapture);
          }
        }
        if (event.type === 'camera_capture.requested' && options.manageGlobalRequests !== false) {
          const request = event.properties as Partial<PendingCameraCapture> | undefined;
          if (request && typeof request.id === 'string') {
            void handleCameraCaptureRequest(request as PendingCameraCapture);
          }
        }
        if (event.type === 'permission.mode') {
          const nextPermissionMode = event.properties.mode;
          if (nextPermissionMode === 'restricted' || nextPermissionMode === 'full_access' || nextPermissionMode === 'takeover') {
            setPermissionModeState(nextPermissionMode);
          }
        }
        dispatch(applyRuntimeEvent(event));
      }),
    })
      .then((dispose) => {
        if (!currentScope()) {
          dispose();
          return;
        }
        cleanup = dispose;
      })
      .catch((error) => {
        if (!currentScope()) return;
        const reason = error instanceof Error ? error.message : String(error);
        connectionFeedbackController.disconnected(reason);
        dispatch(setConnectionError(reason));
      });

    return () => {
      disposed = true;
      if (eventErrorTimerRef.current) {
        clearTimeout(eventErrorTimerRef.current);
        eventErrorTimerRef.current = undefined;
      }
      cleanup?.();
    };
  }, [connectionFeedbackController, isRuntimeReady, synchronizeConnection, questionSync, options.sessionOnly, notifyRuntimeEvent]);

  const createSession = useCallback(async () => {
    if (!isRuntimeReady()) throw new Error('Eden Agent runtime is not authenticated');
    activeSessionIdRef.current = undefined;
    historySelectionRevisionRef.current++;
    setDraftParticipantIDs(defaultParticipantID === undefined || defaultParticipantID === null ? [] : [defaultParticipantID]);
    dispatch(setActiveSession(undefined));
  }, [defaultParticipantID, isRuntimeReady]);

  const chooseSession = useCallback((sessionID?: string) => {
    historySelectionRevisionRef.current++;
    activeSessionIdRef.current = sessionID;
    setDraftParticipantIDs(sessionID || defaultParticipantID === undefined || defaultParticipantID === null
      ? []
      : [defaultParticipantID]);
    dispatch(setActiveSession(sessionID));
  }, [defaultParticipantID]);

  const prepareSessionForSend = useCallback(async (sessionID: string) => {
    if ((getStoredRuntimeOrigin() ?? 'mon') !== 'mon') return;
    const { epoch, originRevision } = scopeRef.current;
    const current = () => isRuntimeReady() && scopeRef.current.epoch === epoch && getRuntimeOriginRevision() === originRevision;
    const participantIDs = draftParticipantIDs.length ? [...draftParticipantIDs]
      : defaultParticipantID === undefined || defaultParticipantID === null ? [] : [defaultParticipantID];
    try {
      const session = await readSessionRaw(sessionID);
      if (!current()) throw new Error('账号或世界已切换，请重新发送');
      if (session.participants?.length) return;
      if (!participantIDs.length) throw new Error('请先为此会话选择角色，再发送消息。');
      // This existing API persists participants and resolves their model before returning.
      const prepared = await updateSessionParticipantsRaw(sessionID, participantIDs);
      if (!current()) throw new Error('账号或世界已切换，请核对原会话，勿自动重试');
      dispatch(hydrateSessionList([prepared], options.autoSelectFirst !== false));
      setModelErrors(values => { const next = { ...values }; delete next[sessionID]; return next; });
    } catch (error) {
      if (current()) setModelErrors(values => ({ ...values, [sessionID]: error instanceof Error ? error.message : String(error) }));
      throw error;
    }
  }, [defaultParticipantID, draftParticipantIDs, isRuntimeReady]);

  const materializeDraftSession = useCallback(async () => {
    if (!isRuntimeReady()) throw new Error('Eden Agent runtime is not authenticated');
    const { epoch } = scopeRef.current;
    const selection = historySelectionRevisionRef.current;
    const pending = draftCreationRef.current;
    if (pending?.epoch === epoch && pending.selection === selection) return pending.request;
    const participantIDs = draftParticipantIDs.length ? draftParticipantIDs : defaultParticipantID == null ? [] : [defaultParticipantID];
    const request = createSessionRaw(participantIDs).then(session => {
      if (!isRuntimeReady() || scopeRef.current.epoch !== epoch || historySelectionRevisionRef.current !== selection) {
        throw new Error('当前会话已切换，请重新操作');
      }
      activeSessionIdRef.current = session.id;
      setDraftParticipantIDs([]);
      dispatch(hydrateSessionList([session], options.autoSelectFirst !== false));
      dispatch(setActiveSession(session.id));
      return session;
    });
    draftCreationRef.current = { epoch, selection, request };
    try { return await request; }
    finally { if (draftCreationRef.current?.request === request) draftCreationRef.current = undefined; }
  }, [defaultParticipantID, draftParticipantIDs, isRuntimeReady, options.autoSelectFirst]);

  const prepareDraftVoiceCall = useCallback(async () => {
    const origin = getStoredRuntimeOrigin() ?? 'mon';
    const selected = activeSessionIdRef.current;
    if (!selected && origin === 'mon' && !draftParticipantIDs.length && defaultParticipantID == null) {
      throw new Error('请先选择通话角色');
    }
    const session = selected ? await readSessionRaw(selected) : await materializeDraftSession();
    if (!isRuntimeReady() || activeSessionIdRef.current !== session.id) throw new Error('当前会话已切换，请重新拨打');
    const configId = session.participants?.[0]?.sttConfigID ?? (origin === 'local' ? 0 : undefined);
    if (typeof configId !== 'number') throw new Error('当前角色尚未配置语音识别');
    return { sessionId: session.id, configId };
  }, [defaultParticipantID, draftParticipantIDs, isRuntimeReady, materializeDraftSession]);

  const sendMessage = useCallback(
    async (content: string, attachments: PromptAttachment[], voice?: DesktopVoiceTurn, mode?: 'followUp') => {
      let sessionID = activeSessionIdRef.current;
      if (!isRuntimeReady()) {
        throw new Error('Eden Agent runtime is not authenticated');
      }
      if (voice && voice.sessionId !== sessionID) throw new Error('通话会话已切换，请重新拨打');
      const fromDraft = !sessionID;
      if (!sessionID) sessionID = (await materializeDraftSession()).id;
      if (mode || sendingSessionIdsRef.current.has(sessionID)) {
        if (voice) throw new Error('请等当前回复结束后再说');
        if (attachments.length > 0) {
          throw new Error('运行中的后续消息暂不支持附件，请等待当前回合结束。');
        }
        if (!content.trim()) return;
        await sendPromptAsync(sessionID, content, []);
        return;
      }

      if (!fromDraft) {
        if (preparingSessionIdsRef.current.has(sessionID)) throw new Error('此会话正在准备角色和模型，请稍后再发送。');
        const preparation = {};
        const { epoch, originRevision } = scopeRef.current;
        preparingSessionIdsRef.current.set(sessionID, preparation);
        try {
          await prepareSessionForSend(sessionID);
          if (!isRuntimeReady() || scopeRef.current.epoch !== epoch || getRuntimeOriginRevision() !== originRevision) {
            throw new Error('账号或世界已切换，请重新发送');
          }
        } finally {
          if (preparingSessionIdsRef.current.get(sessionID) === preparation) preparingSessionIdsRef.current.delete(sessionID);
        }
      }
      sendingSessionIdsRef.current.add(sessionID);
      const optimisticMessage = pushLocalUserMessage(sessionID, content, attachments);
      dispatch(optimisticMessage);
      try {
        const accepted = await sendPromptAsync(sessionID, content, attachments, voice);
        if (!deletedSessionIdsRef.current.has(sessionID)) dispatch(acceptLocalUserMessage(sessionID, optimisticMessage.messageID, accepted.turnId));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        sendingSessionIdsRef.current.delete(sessionID);
        if (!deletedSessionIdsRef.current.has(sessionID)) {
          dispatch(failLocalUserMessage(sessionID, optimisticMessage.messageID, message));
          dispatch(setConnectionError(message));
        }
        throw error;
      }
    },
    [isRuntimeReady, materializeDraftSession, prepareSessionForSend],
  );

  const compactSession = useCallback(async (instructions?: string) => {
    const sessionID = activeSessionIdRef.current;
    if (!isRuntimeReady()) {
      throw new Error('Eden Agent runtime is not authenticated');
    }
    if (!sessionID) {
      throw new Error('当前没有可压缩的会话。');
    }
    if (sendingSessionIdsRef.current.has(sessionID)) {
      throw new Error('智能体正在处理当前任务，请稍后再压缩。');
    }

    sendingSessionIdsRef.current.add(sessionID);
    dispatch(setSessionStatus(sessionID, 'busy'));
    dispatch(setConnectionError(undefined));
    try {
      await compactSessionRaw(sessionID, instructions);
    } catch (error) {
      sendingSessionIdsRef.current.delete(sessionID);
      if (!deletedSessionIdsRef.current.has(sessionID)) {
        dispatch(setSessionStatus(sessionID, 'idle'));
        dispatch(setConnectionError(error instanceof Error ? error.message : String(error)));
      }
      throw error;
    }
  }, [isRuntimeReady]);

  const abortSession = useCallback(async () => {
    const sessionID = activeSessionIdRef.current;
    if (!isRuntimeReady()) {
      throw new Error('Eden Agent runtime is not authenticated');
    }
    if (!sessionID) {
      throw new Error('当前没有可中止的会话。');
    }

    dispatch(setConnectionError(undefined));
    dispatch(setSessionStatus(sessionID, 'stopping'));
    try {
      const result = await abortSessionRaw(sessionID);
      if (!result.aborted) {
        if (!deletedSessionIdsRef.current.has(sessionID)) dispatch(setSessionStatus(sessionID, 'idle'));
        sendingSessionIdsRef.current.delete(sessionID);
      }
      try { await refreshSessions(); }
      catch { /* The event stream can still reconcile the stop result. */ }
      return result;
    } catch (error) {
      try {
        await refreshSessions();
      } catch {
        // Preserve the abort error; the event stream can still reconcile state.
      }
      dispatch(setConnectionError(error instanceof Error ? error.message : String(error)));
      throw error;
    }
  }, [isRuntimeReady, refreshSessions]);

  const updateSessionParticipants = useCallback(async (characterIds: Array<number | string>) => {
    const sessionID = activeSessionIdRef.current;
    if (!isRuntimeReady()) throw new Error('Eden Agent runtime is not authenticated');
    if (!sessionID) {
      if (draftCreationRef.current) throw new Error('新会话正在创建，请稍后再保存参与者。');
      setDraftParticipantIDs([...characterIds]);
      return undefined;
    }
    if (sendingSessionIdsRef.current.has(sessionID)) {
      throw new Error('智能体正在处理当前任务，请等待本轮结束后再调整会话角色。');
    }
    const session = await updateSessionParticipantsRaw(sessionID, characterIds);
    dispatch(hydrateSessionList([session], options.autoSelectFirst !== false));
    setModelErrors((current) => {
      if (!current[sessionID]) return current;
      const next = { ...current };
      delete next[sessionID];
      return next;
    });
    return session;
  }, [isRuntimeReady]);

  const deleteSession = useCallback(async (sessionID: string) => {
    if (!isRuntimeReady()) throw new Error('Eden Agent runtime is not authenticated');
    await deleteSessionRaw(sessionID);
    deletedSessionIdsRef.current.add(sessionID);
    setModelErrors((current) => {
      if (!current[sessionID]) return current;
      const next = { ...current };
      delete next[sessionID];
      return next;
    });
    const nextSessionID = state.sessionOrder.find((id) => id !== sessionID && !deletedSessionIdsRef.current.has(id));
    sendingSessionIdsRef.current.delete(sessionID);
    hydratingSessionIdsRef.current.delete(sessionID);
    if (activeSessionIdRef.current === sessionID) {
      activeSessionIdRef.current = nextSessionID;
      if (!nextSessionID) {
        setDraftParticipantIDs(defaultParticipantID === undefined || defaultParticipantID === null ? [] : [defaultParticipantID]);
      }
    }
    dispatch(removeSession(sessionID));
  }, [defaultParticipantID, isRuntimeReady, state.sessionOrder]);

  const deleteMessage = useCallback(async (sessionID: string, messageID: string) => {
    if (!isRuntimeReady()) throw new Error('Eden Agent runtime is not authenticated');
    const { epoch, originRevision } = scopeRef.current;
    const result = await deleteMessageRaw(sessionID, messageID);
    if (!isRuntimeReady() || scopeRef.current.epoch !== epoch || getRuntimeOriginRevision() !== originRevision) {
      throw new Error('账号或执行环境已切换。');
    }
    for (const id of result.messageIds ?? [messageID]) {
      dispatch(applyRuntimeEvent({ type: 'message.removed', properties: { sessionID, messageID: id, deleted: true } }));
    }
  }, [isRuntimeReady]);

  const readReplyText = useCallback(async (sessionID: string, messageID: string) => {
    if (!isRuntimeReady()) throw new Error('Eden Agent runtime is not authenticated');
    const { epoch, originRevision } = scopeRef.current;
    const result = await readMessageReply(sessionID, messageID);
    if (!isRuntimeReady() || scopeRef.current.epoch !== epoch || getRuntimeOriginRevision() !== originRevision) {
      throw new Error('账号或执行环境已切换。');
    }
    return result.text;
  }, [isRuntimeReady]);

  const renameSession = useCallback(async (sessionID: string, title: string) => {
    if (!isRuntimeReady()) throw new Error('Eden Agent runtime is not authenticated');
    const normalized = title.trim();
    if (!normalized) throw new Error('会话标题不能为空。');
    const session = await renameSessionRaw(sessionID, normalized);
    dispatch(hydrateSessionList([session], options.autoSelectFirst !== false));
    return session;
  }, [isRuntimeReady]);

  const setSessionArchived = useCallback(async (sessionID: string, archived: boolean) => {
    if (!isRuntimeReady()) throw new Error('Eden Agent runtime is not authenticated');
    const { epoch, originRevision } = scopeRef.current;
    const session = await setSessionArchivedRaw(sessionID, archived);
    if (!isRuntimeReady() || scopeRef.current.epoch !== epoch || getRuntimeOriginRevision() !== originRevision)
      throw new Error('账号或执行环境已切换。');
    dispatch(hydrateSessionList([session], options.autoSelectFirst !== false));
  }, [isRuntimeReady]);

  const setSessionPinned = useCallback(async (sessionID: string, pinned: boolean) => {
    if (!isRuntimeReady()) throw new Error('Eden Agent runtime is not authenticated');
    const { epoch, originRevision } = scopeRef.current;
    const session = await setSessionPinnedRaw(sessionID, pinned);
    if (!isRuntimeReady() || scopeRef.current.epoch !== epoch || getRuntimeOriginRevision() !== originRevision)
      throw new Error('账号或执行环境已切换。');
    dispatch(hydrateSessionList([session], options.autoSelectFirst !== false));
  }, [isRuntimeReady]);

  const moveSessionToProject = useCallback(async (sessionID: string, expectedProjectId: string | null, projectId: string | null) => {
    if (!isRuntimeReady()) throw new Error('当前执行环境尚未连接');
    if (sendingSessionIdsRef.current.has(sessionID) || preparingSessionIdsRef.current.has(sessionID))
      throw new Error('会话正在发送消息，请等本轮结束后再移动');
    const { epoch, originRevision } = scopeRef.current;
    const current = () => isRuntimeReady() && scopeRef.current.epoch === epoch && getRuntimeOriginRevision() === originRevision;
    try {
      const result = await moveSessionToProjectRaw(sessionID, expectedProjectId, projectId);
      if (!current() || deletedSessionIdsRef.current.has(sessionID)) throw new Error('会话或执行环境已切换');
      if (result.changed) {
        const event = { type: 'workspace.changed', properties: { ...result, sessionID, path: result.currentPath } };
        dispatch(applyRuntimeEvent(event));
        notifyRuntimeEvent(event);
      }
    } catch (error) {
      if (current() && !deletedSessionIdsRef.current.has(sessionID)) void readSessionRaw(sessionID).then(session => {
        if (current() && !deletedSessionIdsRef.current.has(sessionID)) dispatch(hydrateSessionList([session], false));
      }, () => {});
      throw error;
    }
  }, [isRuntimeReady, notifyRuntimeEvent]);

  const interruptSubagent = useCallback(async (target: string) => {
    const sessionID = activeSessionIdRef.current;
    if (!sessionID || !isRuntimeReady()) throw new Error('当前没有可操作的会话。');
    return interruptSubagentRaw(sessionID, target);
  }, [isRuntimeReady]);

  const getSubagentThreadDetails = useCallback(async (target: string) => {
    const sessionID = activeSessionIdRef.current;
    if (!sessionID || !isRuntimeReady()) throw new Error('当前没有可操作的会话。');
    return getSubagentThreadDetailsRaw(sessionID, target);
  }, [isRuntimeReady]);

  const followupSubagent = useCallback(async (target: string, message: string) => {
    const sessionID = activeSessionIdRef.current;
    if (!sessionID || !isRuntimeReady()) throw new Error('当前没有可操作的会话。');
    return followupSubagentRaw(sessionID, target, message);
  }, [isRuntimeReady]);

  const respondPermission = useCallback(async (requestID: string, reply: 'once' | 'always' | 'reject', message?: string) => {
    await replyPermission(requestID, reply, message);
  }, []);

  const updatePermissionMode = useCallback(async (mode: PermissionMode) => {
    const response = await setPermissionModeRaw(mode);
    setPermissionModeState(response.mode);
  }, []);

  const loadOlderMessages = useCallback(async () => {
    const sessionID = activeSessionIdRef.current;
    if (!sessionID || !isRuntimeReady()) return;
    const session = state.sessions[sessionID];
    if (!session?.hasMoreMessages || !session.messageCursor || session.loadingOlderMessages || olderPageRequestsRef.current.has(sessionID)) return;
    const current = captureRefreshGuard();
    const operation = {};
    const selectionRevision = historySelectionRevisionRef.current;
    olderPageRequestsRef.current.set(sessionID, operation);
    dispatch(setLoadingOlderMessages(sessionID, true));
    try {
      const page = await listMessagesRaw(sessionID, session.messageCursor);
      if (!current() || historySelectionRevisionRef.current !== selectionRevision
        || activeSessionIdRef.current !== sessionID || deletedSessionIdsRef.current.has(sessionID)) return;
      dispatch(prependSessionMessages(sessionID, page));
    } catch (error) {
      if (current() && !deletedSessionIdsRef.current.has(sessionID)) dispatch(setLoadingOlderMessages(sessionID, false));
      throw error;
    } finally {
      if (olderPageRequestsRef.current.get(sessionID) === operation) olderPageRequestsRef.current.delete(sessionID);
      if (current() && !deletedSessionIdsRef.current.has(sessionID)) dispatch(setLoadingOlderMessages(sessionID, false));
    }
  }, [captureRefreshGuard, isRuntimeReady, state.sessions]);

  const answerQuestion = useCallback(async (requestID: string, answers: string[][], supplementary?: string[]) => {
    const current = captureRefreshGuard();
    await replyQuestion(requestID, answers, supplementary);
    if (current()) { questionSync.resolved(requestID); dispatch({ type: 'resolveQuestion', requestID }); }
  }, [captureRefreshGuard, questionSync]);

  const dismissQuestion = useCallback(async (requestID: string) => {
    const current = captureRefreshGuard();
    await rejectQuestion(requestID);
    if (current()) { questionSync.resolved(requestID); dispatch({ type: 'resolveQuestion', requestID }); }
  }, [captureRefreshGuard, questionSync]);

  const summarizeSessions = useMemo(() => createSessionSummarySelector(), [scopeEpoch]);
  const sessions = useMemo(() => summarizeSessions(state), [state, summarizeSessions]);
  const activeSession = useMemo(() => selectActiveSession(state), [state]);
  const pendingPermissions = useMemo(() => selectPendingPermissions(state, state.activeSessionId), [state]);
  const pendingQuestions = useMemo(() => selectPendingQuestions(state, state.activeSessionId), [state]);
  const allPendingQuestions = useMemo(() => selectPendingQuestions(state), [state]);
  const isThinking = selectSessionStatus(state, state.activeSessionId) !== 'idle';
  const activeSessionError = state.activeSessionId ? state.sessions[state.activeSessionId]?.error : undefined;
  const activeModelError = state.activeSessionId ? modelErrors[state.activeSessionId] : undefined;
  const setHistoryBrowsing = useCallback((browsing: boolean) => {
    const sessionID = activeSessionIdRef.current;
    if (sessionID) dispatch({ type: 'historyBrowsing', sessionID, browsing });
  }, []);

  return {
    activeSession,
    activeSessionId: state.activeSessionId ?? '',
    activeSessionError,
    abortSession,
    answerQuestion,
    connectionState: channels.feedback ? (channels.feedback.phase === 'reconnecting' ? 'disconnected' : 'connected') : state.connectionState,
    connectionFeedback: channels.feedback ?? connectionFeedback,
    sessionConnectionStates: channels.states,
    dismissConnectionFeedback: channels.feedback ? channels.dismiss : dismissConnectionFeedback,
    retryConnectionSync: channels.feedback ? channels.retry : retryConnectionSync,
    connectionError: channels.feedback ? channels.feedback.reason : state.connectionState !== 'connected' ? state.connectionError : undefined,
    runtimeError: channels.feedback ? activeModelError : state.connectionState === 'connected' ? activeModelError ?? state.connectionError : undefined,
    compactSession,
    createSession,
    prepareDraftVoiceCall,
    deleteSession,
    deleteMessage,
    readReplyText,
    renameSession,
    setSessionArchived,
    setSessionPinned,
    moveSessionToProject,
    draftParticipantIDs,
    dismissQuestion,
    followupSubagent,
    getSubagentThreadDetails,
    isThinking,
    interruptSubagent,
    pendingPermissions,
    allPendingPermissions: selectPendingPermissions(state),
    pendingQuestions,
    allPendingQuestions,
    questionsLoading,
    questionSyncError,
    refreshQuestions,
    permissionMode,
    respondPermission,
    reset: () => {
      scopeRef.current.epoch += 1;
      connectionFeedbackController.reset(scopeRef.current.enabled);
      activeSessionIdRef.current = undefined;
      cachedSessionIdsRef.current = [];
      sendingSessionIdsRef.current.clear();
      preparingSessionIdsRef.current.clear();
      hydratingSessionIdsRef.current.clear();
      deletedSessionIdsRef.current.clear();
      setDraftParticipantIDs(defaultParticipantID === undefined || defaultParticipantID === null ? [] : [defaultParticipantID]);
      setModelErrors({});
      dispatch(resetRuntime());
    },
    selectSession: chooseSession,
    sendMessage,
    sessions,
    updatePermissionMode,
    loadOlderMessages,
    setHistoryBrowsing,
    updateSessionParticipants,
  };
}
