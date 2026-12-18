import { PluginUiProvider } from './components/plugin-ui/PluginUiProvider'
import { useAutoScrollPreference } from "./lib/use-auto-scroll-preference"
import { useBackgroundPreference } from "./lib/use-background-preference"
import { useAppearancePreference } from "./lib/use-appearance-preference"
import { DesktopReminders } from "./components/notifications/DesktopReminders"
import { DesktopControlBar } from "./components/desktop/DesktopControlBar"
import { useState, useRef, useEffect, useCallback, useMemo } from "react"
import { X } from "lucide-react"
import { PanelDialog } from "./components/feedback/PanelDialog"
import { AnimatePresence, motion } from "motion/react"
import { QuestionDecisionOverlay } from "./components/requests"
import { setDesktopQuestionWindowVisible } from "./lib/desktop-window"
import { reportPerformanceDiagnostic } from "./lib/desktop-window"
import { QuestionWindowStatus } from "./components/requests/QuestionWindowStatus"
import { useQuestionWindowVisibility } from "./hooks/useQuestionWindowVisibility"
import { PetSurfaceErrorBoundary } from "./components/desktop-pet"
import { ChatPage } from "./pages/chat"
import { AllSessionsPage } from "./pages/all-sessions"
import { CharacterPage } from "./pages/character"
import { AssistantSwitcherPage } from "./pages/assistant-switcher"
import type { ChatParticipantSelection } from "./components/workbench/application-pages"
import { useApplicationPageNavigation } from "./components/workbench/use-application-page-navigation"
import { ApplicationPageLayout } from "./components/workbench/ApplicationPageLayout"
import { MainWindowControls } from "./components/layout/MainWindowControls"
import { LoginPage } from "./pages/login"
import { StartupEntrance } from "./pages/startup/StartupEntrance"
import { OriginSelectionPage } from "./pages/origin"
import { MemoPage } from "./pages/memo"
import { SelfAwakePage } from "./pages/self-awake"
import { SettingsPage } from "./pages/settings"
import { SkillPage } from "./pages/skills"
import { ConnectorPage } from "./pages/connectors"
import { PluginPage } from "./pages/plugins"
import { ConfigurationPage } from "./pages/configuration"
import { SharedWorkspacePage } from "./pages/shared-workspace/SharedWorkspacePage"
import type { SharedWorkspaceScope } from "./components/shared-workspace/use-shared-workspace"
import { useSessionRuntime } from "./hooks/useSessionRuntime"
import {
  AUTH_PROFILE_CHANGED_EVENT,
  AUTH_USER_STORAGE_KEY,
  clearAuth,
  fetchAssistant,
  fetchAssistants,
  fetchCurrentAssistant,
  fetchUserProfile,
  getAuthMode,
  getErrorMessage,
  getStoredToken,
  getStoredTokenExpiresAt,
  getStoredUser,
  getDevAccount,
  isAuthExpiredError,
  isStoredTokenExpired,
  loginWithCore,
  logoutWithCore,
  mergeUserProfile,
  preserveCachedUserProfile,
  saveAuth,
  verifyTokenWithCore,
  type ActiveCharacterAction,
  type AuthUser,
  type CoreAssistant,
  type DevAccount,
} from "./lib/auth"
import {
  assistantFromParticipantSnapshot,
  hasAssistantDetail,
  resolveConversationAssistant,
} from "./lib/assistant-detail"
import type { MessageData, PromptAttachment } from "./types"
import {
  getLocalRuntimeConfig,
  listenDesktopOpenSettings,
  resizeDesktopWindow,
  setDesktopWindowAppearance,
  startDesktopWindowDrag,
  type LocalCharacterConfig,
} from "./lib/desktop-window"
import { getToolStatus, type CharacterActionChangedEvent, type ToolStatus } from "./lib/agent-client"
import {
  getStoredRuntimeOrigin,
  saveRuntimeOrigin,
  clearRuntimeOrigin,
  type RuntimeOrigin,
  LOCAL_CHARACTER_ID,
  RUNTIME_ORIGIN_STORAGE_KEY,
} from "./lib/runtime-origin"
import { getStoredLocalCharacter, localCharacterAssistant, saveStoredLocalCharacter } from "./lib/local-character"
import type { CharacterConfigurationView, ConfigurationNavigation } from './lib/character-navigation'

type AppPage =
  | "chat"
  | "allSessions"
  | "selfAwake"
  | "memo"
  | "shared-workspace"
  | "skills"
  | "plugins"
  | "connectors"
  | "configuration"
  | "settings"
  | "assistant-switcher"
  | "pet"
  | "pet-character"
  | "pet-bubble"
  | "pet-icon"
  | "question"

function initialPageFromLocation(): AppPage {
  const page = new URLSearchParams(window.location.search).get("page")
  if (
    page === "settings" ||
    page === "allSessions" ||
    page === "skills" ||
    page === "plugins" ||
    page === "connectors" ||
    page === "configuration" ||
    page === "assistant-switcher" ||
    page === "pet" ||
    page === "pet-character" ||
    page === "pet-bubble" ||
    page === "pet-icon" ||
    page === "question"
  )
    return page
  return "chat"
}

const STARTUP_ENTERED_ORIGIN_KEY = "agent.startup_entered_origin"

export default function App() {
  const [authStatus, setAuthStatus] = useState<"checking" | "authenticated" | "unauthenticated">("checking")
  const [authError, setAuthError] = useState<string | undefined>()
  const [isAuthenticating, setIsAuthenticating] = useState(false)
  const [currentUser, setCurrentUser] = useState(() => getStoredUser())
  const [runtimeOrigin, setRuntimeOriginState] = useState<RuntimeOrigin | null>(() => getStoredRuntimeOrigin())
  const [localCharacter, setLocalCharacter] = useState(() => getStoredLocalCharacter())
  const localAssistant = useMemo(() => localCharacterAssistant(localCharacter), [localCharacter])
  const initialPage = initialPageFromLocation()
  const isSettingsWindow = initialPage === "settings"
  const isQuestionWindow = initialPage === "question"
  const isPetWindow =
    initialPage === "pet" ||
    initialPage === "pet-character" ||
    initialPage === "pet-bubble" ||
    initialPage === "pet-icon"
  const petSurface =
    initialPage === "pet-character"
      ? "character"
      : initialPage === "pet-bubble"
        ? "bubble"
        : initialPage === "pet-icon"
          ? "icon"
          : "combined"
  const isAuxiliaryWindow = isSettingsWindow || isQuestionWindow || isPetWindow
  const [enteredOrigin, setEnteredOrigin] = useState(() =>
    isAuxiliaryWindow ? null : window.sessionStorage.getItem(STARTUP_ENTERED_ORIGIN_KEY),
  )
  const entranceFinished = runtimeOrigin !== null && enteredOrigin === runtimeOrigin
  const runtimeReady = authStatus === "authenticated" && (isAuxiliaryWindow || runtimeOrigin !== null)
  const { page: activePage, navigate: setActivePage, contentRef: pageContentRef, motion: pageMotion } = useApplicationPageNavigation<AppPage>(initialPage)
  const [configurationNavigation, setConfigurationNavigation] = useState<ConfigurationNavigation>()
  const [allSessionsRefresh, setAllSessionsRefresh] = useState(0)
  const [sharedWorkspaceScope, setSharedWorkspaceScope] = useState<SharedWorkspaceScope | null>(null)
  const [sharedWorkspaceRevision, setSharedWorkspaceRevision] = useState(0)
  const [assistantSwitcherMode, setAssistantSwitcherMode] = useState<"duty" | "session">("duty")
  const [modeContentVisible, setModeContentVisible] = useState(true)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyView, setHistoryView] = useState<"messages" | "sessions">("messages")
  const [previewImage, setPreviewImage] = useState<{ src: string; alt: string } | undefined>()
  const [currentAssistant, setCurrentAssistant] = useState<CoreAssistant | null>(null)
  const [availableAssistants, setAvailableAssistants] = useState<CoreAssistant[]>([])
  const [currentAssistantError, setCurrentAssistantError] = useState<string | undefined>()
  const [activeCharacterAction, setActiveCharacterAction] = useState<ActiveCharacterAction | undefined>()
  const {
    enabled: autoScrollEnabled,
    ready: autoScrollReady,
    error: autoScrollError,
    change: setAutoScrollEnabled,
  } = useAutoScrollPreference(runtimeOrigin, runtimeReady, currentUser?.id)
  const {
    value: backgroundPreference,
    imageUrl: backgroundImageUrl,
    ready: backgroundReady,
    uploading: backgroundUploading,
    saving: backgroundSaving,
    error: backgroundError,
    change: setBackgroundPreference,
    selectImage: selectBackgroundImage,
  } = useBackgroundPreference(runtimeOrigin, runtimeReady, currentUser?.id)
  const {
    value: appearancePreference,
    ready: appearanceReady,
    saving: appearanceSaving,
    error: appearanceError,
    change: setAppearancePreference,
  } = useAppearancePreference(runtimeOrigin, runtimeReady, currentUser?.id)
  const [toolStatus, setToolStatus] = useState<ToolStatus | undefined>()
  const authProbeInFlightRef = useRef(false)
  const modeResizeTimerRef = useRef<number | undefined>(undefined)
  const modeSwitchTokenRef = useRef(0)
  const handleRuntimeEvent = useCallback((event: { type: string; properties?: unknown }) => {
    if (event.type === "workspace.changed") {
      window.dispatchEvent(new CustomEvent("edenagent:workspace-changed", { detail: event.properties }))
      return
    }
    if (event.type === "workspace.switch_failed") {
      window.dispatchEvent(new CustomEvent("edenagent:workspace-switch-failed", { detail: event.properties }))
      return
    }
    if (event.type === "tools.changed") {
      window.dispatchEvent(new CustomEvent("edenagent:skills-changed", { detail: event.properties }))
      return
    }
    if (event.type !== "character.action.changed") return
    const properties = event.properties as CharacterActionChangedEvent["properties"] | undefined
    if (!properties) return

    setActiveCharacterAction((current) => ({
      ...current,
      characterID: properties.characterID ?? current?.characterID,
      characterName: properties.characterName ?? current?.characterName,
      action: properties.action ?? current?.action,
      group: properties.group ?? current?.group,
      imageUrl: properties.imageUrl ?? current?.imageUrl,
      reason: properties.reason,
      source: properties.source,
      motion: properties.motion,
      effect: properties.effect,
      intensity: properties.intensity,
      effectAnchor: properties.effectAnchor,
      performanceID: properties.performanceID ?? `${properties.time ?? Date.now()}`,
      time: properties.time,
    }))
  }, [])
  const {
    activeSession,
    activeSessionId,
    activeSessionError,
    abortSession: abortRuntimeSession,
    compactSession: compactRuntimeSession,
    connectionError,
    connectionFeedback,
    dismissConnectionFeedback,
    retryConnectionSync,
    runtimeError,
    createSession: createRuntimeSession,
    deleteSession: deleteRuntimeSession,
    deleteMessage: deleteRuntimeMessage,
    readReplyText,
    renameSession: renameRuntimeSession,
    setSessionArchived: setRuntimeSessionArchived,
    setSessionPinned: setRuntimeSessionPinned,
    moveSessionToProject: moveRuntimeSessionToProject,
    draftParticipantIDs,
    dismissQuestion,
    followupSubagent,
    getSubagentThreadDetails,
    isThinking,
    interruptSubagent,
    loadOlderMessages,
    setHistoryBrowsing,
    pendingPermissions,
    allPendingPermissions,
    pendingQuestions,
    allPendingQuestions,
    questionsLoading,
    questionSyncError,
    refreshQuestions,
    permissionMode,
    reset: resetSessionRuntime,
    respondPermission,
    answerQuestion,
    selectSession: selectRuntimeSession,
    sendMessage: sendRuntimeMessage,
    sessions,
    updatePermissionMode,
    updateSessionParticipants,
  } = useSessionRuntime(runtimeReady, {
    onEvent: handleRuntimeEvent,
    defaultParticipantID: currentAssistant?.id,
    autoSelectFirst: isAuxiliaryWindow,
  })

  const latestSessionId = sessions[0]?.id
  useEffect(() => {
    if (!isPetWindow || !latestSessionId || latestSessionId === activeSessionId) return
    selectRuntimeSession(latestSessionId)
  }, [activeSessionId, isPetWindow, latestSessionId, selectRuntimeSession])

  const reportAuthError = (stage: string, error: unknown, fallback: string) => {
    const message = getErrorMessage(error, fallback)
    console.error(`[Auth] ${stage} failed`, error)
    return isAuthExpiredError(error) ? "登录已失效，请重新登录。" : message
  }

  function resetRuntimeState() {
    modeSwitchTokenRef.current += 1
    if (modeResizeTimerRef.current) {
      window.clearTimeout(modeResizeTimerRef.current)
      modeResizeTimerRef.current = undefined
    }
    setModeContentVisible(true)
    setActiveCharacterAction(undefined)
    resetSessionRuntime()
    setCurrentAssistant(null)
    setAvailableAssistants([])
    setCurrentAssistantError(undefined)
    setActivePage("chat", false)
    setHistoryOpen(false)
    setHistoryView("messages")
    document.documentElement.classList.remove("character-transparent")
  }

  useEffect(() => {
    const synchronizeRuntimeOrigin = () => {
      const nextOrigin = getStoredRuntimeOrigin()
      if (nextOrigin === runtimeOrigin) return
      if (!isAuxiliaryWindow) {
        window.sessionStorage.removeItem(STARTUP_ENTERED_ORIGIN_KEY)
        setEnteredOrigin(null)
      }
      resetRuntimeState()
      setRuntimeOriginState(nextOrigin)
      setAuthError(undefined)
      setAuthStatus(nextOrigin === "local" ? "authenticated" : "checking")
    }
    const synchronizeAccount = () => {
      if (runtimeOrigin !== "mon") return
      resetRuntimeState()
      setCurrentUser(null)
      setAuthStatus(getStoredToken() ? "checking" : "unauthenticated")
    }
    const synchronizeUserProfile = () => {
      if (getStoredRuntimeOrigin() !== "mon" || !getStoredToken()) return
      const user = getStoredUser()
      if (user) setCurrentUser(current => current?.id === user.id ? user : current)
    }
    const handleStorage = (event: StorageEvent) => {
      if (event.key === "agent.auth_token" || event.key === null) synchronizeAccount()
      if (event.key === RUNTIME_ORIGIN_STORAGE_KEY || event.key === null) synchronizeRuntimeOrigin()
      if (event.key === AUTH_USER_STORAGE_KEY) synchronizeUserProfile()
    }
    window.addEventListener("edenagent:account-changed", synchronizeAccount)
    window.addEventListener(AUTH_PROFILE_CHANGED_EVENT, synchronizeUserProfile)
    window.addEventListener("storage", handleStorage)
    window.addEventListener("edenagent:runtime-origin-changed", synchronizeRuntimeOrigin)
    synchronizeUserProfile()
    return () => {
      window.removeEventListener("edenagent:account-changed", synchronizeAccount)
      window.removeEventListener(AUTH_PROFILE_CHANGED_EVENT, synchronizeUserProfile)
      window.removeEventListener("storage", handleStorage)
      window.removeEventListener("edenagent:runtime-origin-changed", synchronizeRuntimeOrigin)
    }
  }, [isAuxiliaryWindow, runtimeOrigin])

  function returnToLogin(message?: string) {
    clearAuth({ preserveRuntimeOrigin: true })
    setCurrentUser(null)
    resetRuntimeState()
    setAuthError(message)
    setAuthStatus("unauthenticated")
  }

  async function verifyAuthStillValid(reason: string) {
    const token = getStoredToken()
    if (!token) {
      returnToLogin("登录已失效，请重新登录。")
      return false
    }

    if (authProbeInFlightRef.current) return true
    authProbeInFlightRef.current = true
    try {
      await verifyTokenWithCore(token)
      return getStoredToken() === token
    } catch (error) {
      if (getStoredToken() !== token) return true
      if (isAuthExpiredError(error)) {
        returnToLogin("登录已失效，请重新登录。")
        return false
      }
      console.warn(`[Auth] token probe skipped after ${reason}`, error)
      return true
    } finally {
      authProbeInFlightRef.current = false
    }
  }

  const activeMessages = activeSession?.messages ?? []
  const assistantDisplayName = currentAssistant?.name || currentAssistant?.character?.name || "角色"
  const lastUserMessageIndex = activeMessages.reduce(
    (lastIndex, message, index) => (message.role === "user" ? index : lastIndex),
    -1,
  )
  const activeReplyMessage = activeMessages
    .slice(Math.max(lastUserMessageIndex + 1, 0))
    .reverse()
    .find((message) => message.role === "assistant")
  const dialogSegments = useMemo(() => (activePage === "pet" || isPetWindow) ? activeMessages.flatMap((message) => {
    const speaker =
      message.role === "user"
        ? "你"
        : message.speaker?.actorName || message.speaker?.characterName || assistantDisplayName
    const segments: Array<{
      speaker: string
      text?: string
      speechSegmentId?: string
      speechMessageId?: string
      images?: string[]
      runtimeTrace?: string
      thinking?: string
      tool?: NonNullable<MessageData["toolCalls"]>[number]
    }> = []

    if (message.segments?.length) {
      for (const segment of message.segments) {
        if (segment.type === "text") {
          segments.push({
            speaker,
            text: segment.content,
            speechSegmentId: segment.id,
            speechMessageId: message.id,
          })
        } else if (segment.type === "image") {
          segments.push({ speaker, images: [segment.url] })
        } else if (segment.type === "runtimeTrace") {
          segments.push({ speaker, runtimeTrace: segment.content })
        } else if (segment.type === "thinking") {
          segments.push({ speaker, thinking: segment.content })
        } else if (segment.type === "tool") {
          segments.push({ speaker, tool: segment.tool })
        }
      }
      return segments
    }

    if (message.images?.length) {
      segments.push({
        speaker,
        images: message.images,
      })
    }

    if (message.runtimeTrace) {
      segments.push({
        speaker,
        runtimeTrace: message.runtimeTrace,
      })
    }

    if (message.thinking) {
      segments.push({
        speaker,
        thinking: message.thinking,
      })
    }

    if (message.toolCalls?.length) {
      for (const tool of message.toolCalls) {
        segments.push({
          speaker,
          tool,
        })
      }
    }

    if (message.content) {
      segments.push({
        speaker,
        text: message.content,
        speechSegmentId: `${message.id}:content`,
        speechMessageId: message.id,
      })
    }

    return segments
  }) : [], [activePage, isPetWindow, activeMessages, assistantDisplayName])
  const activePendingPermissions = pendingPermissions.filter(
    (request) => !activeSessionId || request.sessionID === activeSessionId,
  )
  const activePendingQuestions = pendingQuestions.filter(
    (request) => !activeSessionId || request.sessionID === activeSessionId,
  )

  useQuestionWindowVisibility(allPendingQuestions, !isAuxiliaryWindow, runtimeReady)
  useEffect(() => {
    if (!isQuestionWindow) return
    void reportPerformanceDiagnostic('question-window', { pending: allPendingQuestions.length,
      loading: questionsLoading, syncFailed: Boolean(questionSyncError), hidden: document.hidden })
  }, [isQuestionWindow, allPendingQuestions.length, questionsLoading, questionSyncError])

  useEffect(() => {
    let cancelled = false

    async function bootstrapAuth() {
      if (runtimeOrigin === null) {
        setCurrentUser(null)
        setAuthError(undefined)
        setAuthStatus("checking")
        return
      }

      if (runtimeOrigin === "local") {
        setCurrentUser(null)
        setAuthError(undefined)
        setAuthStatus("authenticated")
        return
      }

      const mode = getAuthMode()
      console.log("[bootstrapAuth] authMode:", mode)

      const token = getStoredToken()
      console.log("[bootstrapAuth] stored token:", token ? "exists" : "none")

      if (token) {
        try {
          console.log("[bootstrapAuth] verifying token...")
          const response = await verifyTokenWithCore(token)
          if (cancelled) return
          if (getStoredToken() !== token) return
          console.log("[bootstrapAuth] token valid, user:", response.user.username)
          setCurrentUser(response.user)
          setAuthError(undefined)
          setAuthStatus("authenticated")
          return
        } catch (error) {
          console.log("[bootstrapAuth] token invalid:", error)
          if (cancelled) return
          if (getStoredToken() !== token) return
          if (!isAuthExpiredError(error)) {
            setAuthError(reportAuthError("verify-token", error, "暂时无法验证登录状态，请稍后重试。"))
            setAuthStatus("unauthenticated")
            return
          }
          clearAuth({ preserveRuntimeOrigin: true })
          setCurrentUser(null)
          if (cancelled) return
          setAuthError(reportAuthError("verify-token", error, "登录已失效。"))
        }
      }

      if (mode === "production") {
        console.log("[bootstrapAuth] production mode without a reusable token")
        if (!cancelled) setAuthStatus("unauthenticated")
        return
      }

      console.log("[bootstrapAuth] trying dev account login...")
      let devAccount: DevAccount | null = null
      try {
        devAccount = await getDevAccount()
        console.log("[bootstrapAuth] getDevAccount result:", devAccount)
      } catch (error) {
        console.error("[bootstrapAuth] getDevAccount error:", error)
      }

      if (devAccount && !cancelled) {
        try {
          console.log("[bootstrapAuth] logging in with dev account:", devAccount.username)
          const loginOrReuse = async () => {
            const sharedToken = getStoredToken()
            if (sharedToken) {
              try {
                return await verifyTokenWithCore(sharedToken)
              } catch {
                clearAuth({ preserveRuntimeOrigin: true })
              }
            }
            return loginWithCore(devAccount.username, devAccount.password)
          }
          const response = navigator.locks
            ? await navigator.locks.request("eden-agent-bootstrap-auth", loginOrReuse)
            : await loginOrReuse()
          if (cancelled) return
          console.log("[bootstrapAuth] dev login success, user:", response.user.username)
          setCurrentUser(response.user)
          setAuthError(undefined)
          setAuthStatus("authenticated")
          return
        } catch (error) {
          console.error("[bootstrapAuth] dev login failed:", error)
        }
      }

      console.log("[bootstrapAuth] no dev account, showing LoginPage")
      if (!cancelled) setAuthStatus("unauthenticated")
    }

    void bootstrapAuth()
    return () => {
      cancelled = true
    }
  }, [runtimeOrigin])

  useEffect(() => {
    let authEvent = 0
    const unsubscribe = window.edenAgentDesktop?.onAuthState?.((state) => {
      const event = ++authEvent
      if (runtimeOrigin === "local") return
      if (state.type === "authenticated" && state.token && state.response?.user) {
        const { token, response } = state
        const identity = response.user
        const user = preserveCachedUserProfile(token, identity)
        const publishUser = (nextUser: AuthUser) => {
          saveAuth({ token, user: nextUser, expiresAt: response.token_info?.expires_at })
          setCurrentUser(nextUser)
        }
        publishUser(user)
        setRuntimeOriginState(getStoredRuntimeOrigin())
        setAuthError(undefined)
        setAuthStatus("authenticated")
        // The desktop notification may carry the Core token verification response, which omits the profile.
        void fetchUserProfile(token).catch(() => null).then((profile) => {
          if (authEvent !== event || getStoredToken() !== token || getStoredRuntimeOrigin() === "local" || profile?.id !== identity.id) return
          publishUser(mergeUserProfile(user, profile))
        })
        return
      }
      clearAuth({ preserveRuntimeOrigin: true })
      setCurrentUser(null)
      setAuthStatus("unauthenticated")
    })
    return () => { authEvent += 1; unsubscribe?.() }
  }, [runtimeOrigin])

  useEffect(() => {
    if (isSettingsWindow || isPetWindow || isQuestionWindow) return
    void resizeDesktopWindow(entranceFinished && authStatus === "authenticated" ? "chatWithCharacter" : "login")
    if (authStatus !== "authenticated") return
    void setDesktopWindowAppearance("chatWithCharacter")
  }, [authStatus, entranceFinished, isPetWindow, isQuestionWindow, isSettingsWindow])

  useEffect(() => {
    if (runtimeOrigin !== "local") return
    let cancelled = false
    void getLocalRuntimeConfig()
      .then((runtimeConfig) => {
        if (cancelled) return
        const character = saveStoredLocalCharacter(runtimeConfig.character)
        setLocalCharacter(character)
      })
      .catch((error) => console.warn("[Local character] configuration unavailable", error))
    return () => {
      cancelled = true
    }
  }, [runtimeOrigin])

  useEffect(() => {
    if (!runtimeReady) {
      setCurrentAssistant(null)
      setCurrentAssistantError(undefined)
      return
    }

    if (runtimeOrigin === "local") {
      setCurrentAssistant(localAssistant)
      setAvailableAssistants([localAssistant])
      setCurrentAssistantError(undefined)
      return
    }

    const token = getStoredToken()
    if (!token) {
      setCurrentAssistant(null)
      setCurrentAssistantError("未找到登录 token。")
      return
    }

    let cancelled = false

    async function loadCurrentAssistant() {
      try {
        const [assistant, assistants] = await Promise.all([
          fetchCurrentAssistant(token),
          fetchAssistants(token, { summary: true }),
        ])
        if (cancelled) return
        setCurrentAssistant(assistant)
        setAvailableAssistants(assistants)
        setCurrentAssistantError(undefined)
      } catch (error) {
        if (cancelled) return
        if (isAuthExpiredError(error)) {
          returnToLogin("登录已失效，请重新登录。")
          return
        }
        const message = getErrorMessage(error, "未找到当前角色或默认角色。")
        console.warn("[Assistant] load current assistant failed", error)
        setCurrentAssistant(null)
        setAvailableAssistants([])
        setCurrentAssistantError(message)
      }
    }

    void loadCurrentAssistant()
    return () => {
      cancelled = true
    }
  }, [localAssistant, runtimeOrigin, runtimeReady, currentUser?.id])

  useEffect(() => {
    if (runtimeOrigin !== "mon" || authStatus !== "authenticated") return

    const expiresAt = getStoredTokenExpiresAt()
    const delay = expiresAt ? Math.max(250, Math.min(expiresAt - Date.now() + 250, 2_147_483_647)) : 60_000

    const timeout = window.setTimeout(() => {
      void verifyAuthStillValid("token-expiry")
    }, delay)
    const interval = window.setInterval(() => {
      if (isStoredTokenExpired(0)) {
        void verifyAuthStillValid("token-interval")
      }
    }, 60_000)

    return () => {
      window.clearTimeout(timeout)
      window.clearInterval(interval)
    }
  }, [authStatus, currentUser?.id, runtimeOrigin])

  useEffect(() => {
    if (!runtimeReady) {
      setToolStatus(undefined)
      return
    }

    let cancelled = false
    const load = async () => {
      try {
        const status = await getToolStatus()
        if (!cancelled) setToolStatus(status)
      } catch (error) {
        if (!cancelled) {
          setToolStatus({
            search: {
              status: "offline",
              provider: "duckduckgo",
              mode: "embedded",
              label: "DuckDuckGo",
              message: error instanceof Error ? error.message : String(error),
            },
            tools: {
              search: "web_search",
              fetch: "web_fetch",
            },
          })
        }
      }
    }

    void load()
    const timer = window.setInterval(() => void load(), 30000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [runtimeReady])

  useEffect(() => {
    if (isSettingsWindow || isPetWindow) return
    if (authStatus !== "authenticated") return
    let cleanupOpenSettings: (() => void) | undefined
    let disposed = false

    void listenDesktopOpenSettings(() => {
      setActivePage("settings")
    }).then((dispose) => {
      if (disposed) {
        dispose?.()
        return
      }
      cleanupOpenSettings = dispose
    })

    return () => {
      disposed = true
      cleanupOpenSettings?.()
    }
  }, [authStatus, isPetWindow, isSettingsWindow])

  useEffect(() => {
    return () => {
      if (modeResizeTimerRef.current) {
        window.clearTimeout(modeResizeTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    setActiveCharacterAction(undefined)
  }, [currentAssistant?.character?.id])

  useEffect(() => {
    if (runtimeOrigin !== "mon" || authStatus !== "authenticated") return
    const text = `${connectionError ?? ""} ${activeSessionError ?? ""}`
    if (/authentication_expired|not_authenticated|core_authentication_expired/i.test(text)) {
      returnToLogin("登录已失效，请重新登录。")
      return
    }
    if (connectionError) {
      void verifyAuthStillValid("connection-error")
    }
  }, [activeSessionError, authStatus, connectionError, runtimeOrigin])

  const handleLogin = async (username: string, password: string) => {
    if (!username || !password) {
      setAuthError("请输入用户名和密码。")
      return
    }

    setIsAuthenticating(true)
    setAuthError(undefined)

    try {
      // Desktop authentication can publish and load the assistant before the profile request finishes.
      // Clear the previous login state before starting that flow, never after it completes.
      resetSessionRuntime()
      setCurrentAssistant(null)
      setCurrentAssistantError(undefined)
      const response = await loginWithCore(username, password)
      setCurrentUser(response.user)
      setAuthStatus("authenticated")
    } catch (error) {
      setAuthStatus("unauthenticated")
      setAuthError(reportAuthError("login", error, "登录失败"))
    } finally {
      setIsAuthenticating(false)
    }
  }

  const handleLogout = async () => {
    const token = getStoredToken()
    try {
      if (runtimeOrigin === "mon") {
        await logoutWithCore(token)
      } else {
        clearAuth()
      }
    } catch (error) {
      console.warn("[Auth] logout request failed after local logout", error)
      clearAuth()
    } finally {
      setCurrentUser(null)
      setRuntimeOriginState(null)
      resetRuntimeState()
      setAuthError(undefined)
      setAuthStatus("unauthenticated")
    }
  }

  const handleRuntimeOriginSelect = (origin: RuntimeOrigin) => {
    saveRuntimeOrigin(origin)
    setRuntimeOriginState(origin)
    setAuthError(undefined)
    setAuthStatus(origin === "local" ? "authenticated" : "checking")
  }

  const handleEnterWorkbench = () => {
    if (runtimeOrigin === null || authStatus !== "authenticated") return
    window.sessionStorage.setItem(STARTUP_ENTERED_ORIGIN_KEY, runtimeOrigin)
    setEnteredOrigin(runtimeOrigin)
  }

  const handleOpenConfiguration = () => {
    setConfigurationNavigation(previous => ({ view: 'model', revision: (previous?.revision ?? 0) + 1 }))
    setActivePage("configuration")
  }
  const openLocalConfiguration = runtimeOrigin === "local" ? handleOpenConfiguration : undefined
  const handleOpenCharacterConfiguration = (view: CharacterConfigurationView) => {
    setConfigurationNavigation(previous => ({ view, revision: (previous?.revision ?? 0) + 1 }))
    setActivePage('configuration')
  }

  const handleChangeRuntimeOrigin = () => {
    clearRuntimeOrigin()
    setRuntimeOriginState(null)
    resetRuntimeState()
    setAuthError(undefined)
  }

  const handleLocalCharacterSaved = async (character: LocalCharacterConfig) => {
    const normalized = saveStoredLocalCharacter(character)
    setLocalCharacter(normalized)
    if (runtimeOrigin === "local" && activeSessionId) {
      await updateSessionParticipants([LOCAL_CHARACTER_ID])
    }
  }

  const handleSendMessage = async (...input: Parameters<typeof sendRuntimeMessage>) => {
    try {
      await sendRuntimeMessage(...input)
    } catch (error) {
      console.error("[Runtime] send message failed", error)
      throw error
    }
  }

  const handleNewSession = async () => {
    try {
      await createRuntimeSession()
    } catch (error) {
      console.error("[Runtime] create session failed", error)
    }
  }

  const handleDeleteSession = async (sessionID: string) => {
    try {
      await deleteRuntimeSession(sessionID)
    } catch (error) {
      console.error("[Runtime] delete session failed", error)
      throw new Error(getErrorMessage(error, "删除会话失败。"))
    }
  }

  const handleRenameSession = async (sessionID: string, title: string) => {
    try {
      await renameRuntimeSession(sessionID, title)
    } catch (error) {
      console.error("[Runtime] rename session failed", error)
      throw new Error(getErrorMessage(error, "重命名会话失败。"))
    }
  }

  const conversationCharacterId = draftParticipantIDs[0] ?? activeSession?.participants?.[0]?.characterID
  const conversationAssistant =
    (activeSession?.participants?.length && conversationCharacterId == null
      ? null : resolveConversationAssistant(currentAssistant, availableAssistants, conversationCharacterId)) ??
    assistantFromParticipantSnapshot(activeSession?.participants?.[0])

  useEffect(() => {
    if (authStatus !== "authenticated" || !conversationCharacterId) return
    if (hasAssistantDetail(conversationAssistant)) return
    const token = getStoredToken()
    const characterId = Number(conversationCharacterId)
    if (!token || !Number.isFinite(characterId)) return

    let cancelled = false
    void fetchAssistant(token, characterId)
      .then((assistant) => {
        if (cancelled) return
        setAvailableAssistants((items) => items.map((item) => (item.id === assistant.id ? assistant : item)))
      })
      .catch((error) => {
        if (!cancelled) console.warn("[Assistant] load conversation assistant detail failed", error)
      })
    return () => {
      cancelled = true
    }
  }, [authStatus, conversationAssistant, conversationCharacterId])

  const handleCompactSession = async (instructions?: string) => {
    await compactRuntimeSession(instructions)
  }

  const handleAbortSession = async () => {
    try {
      await abortRuntimeSession()
    } catch (error) {
      console.error("[Runtime] abort session failed", error)
    }
  }

  const handlePermissionReply = async (requestID: string, reply: "once" | "always" | "reject", message?: string) => {
    await respondPermission(requestID, reply, message)
  }

  const handleQuestionReply = async (requestID: string, answers: string[][], supplementary?: string[]) => {
    await answerQuestion(requestID, answers, supplementary)
  }

  const handleQuestionReject = async (requestID: string) => {
    await dismissQuestion(requestID)
  }

  if (runtimeOrigin === null) {
    if (isAuxiliaryWindow) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-bg px-6 text-center text-text-muted">
          请在 Eden Agent 主窗口选择运行方式，此窗口会自动同步状态。
        </div>
      )
    }
    return (
      <AnimatePresence mode="wait">
        <OriginSelectionPage key="runtime-origin" onSelect={handleRuntimeOriginSelect} />
      </AnimatePresence>
    )
  }

  if (!isAuxiliaryWindow && !entranceFinished) {
    return <StartupEntrance origin={runtimeOrigin} authStatus={authStatus} isSubmitting={isAuthenticating}
      error={authError} userName={currentUser?.display_name || currentUser?.username}
      onChooseOrigin={handleRuntimeOriginSelect} onContinue={handleEnterWorkbench}
      onLogin={async (username, password) => {
        if (runtimeOrigin !== "mon") handleRuntimeOriginSelect("mon")
        await handleLogin(username, password)
      }} />
  }

  if (authStatus === "checking") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg text-text">
        <MainWindowControls floating />
        <div className="flex flex-col items-center gap-3">
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-accent/30 border-t-accent" />
          <p className="text-sm text-text-muted">正在准备登录...</p>
        </div>
      </div>
    )
  }

  if (authStatus !== "authenticated") {
    if (isSettingsWindow || isPetWindow || isQuestionWindow) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-bg px-6 text-center text-text-muted">
          请在 Eden Agent 主窗口完成登录，此窗口会自动同步登录状态。
        </div>
      )
    }
    return <LoginPage onLogin={handleLogin} isSubmitting={isAuthenticating} error={authError} />
  }

  const openDutyRoster = () => {
    setAssistantSwitcherMode("duty")
    setActivePage("assistant-switcher")
  }
  const renderApplicationPage = (pageId: string, documentSessionId?: string, chat?: ChatParticipantSelection) => pageId === "allSessions" ? (
          <AllSessionsPage
            key={runtimeOrigin}
            origin={runtimeOrigin ?? "mon"}
            onArchive={setRuntimeSessionArchived}
            onBack={() => setActivePage("chat")}
            onPreviewImage={(src, alt = "图片预览") => setPreviewImage({ src, alt })}
            userAvatarUrl={currentUser?.avatar_url}
            userName={currentUser?.display_name?.trim() || currentUser?.username}
            assistants={availableAssistants}
            refreshRequest={allSessionsRefresh}
          />
        ) : pageId === "selfAwake" ? (
          <SelfAwakePage
            key={runtimeOrigin}
            currentUser={currentUser}
            assistant={currentAssistant}
            toolStatus={toolStatus}
            onBack={() => setActivePage("chat")}
          />
        ) : pageId === "memo" ? (
          <MemoPage onBack={() => setActivePage("chat")} roleSessionId={documentSessionId ?? activeSessionId} />
        ) : pageId === "shared-workspace" && sharedWorkspaceScope ? (
          <SharedWorkspacePage key={`${runtimeOrigin}:${sharedWorkspaceScope.sessionId}`}
            scope={sharedWorkspaceScope} scopeVersion={sharedWorkspaceRevision} onBack={() => setActivePage("chat")} onDirectoryChanged={scope => {
              setSharedWorkspaceScope(scope)
              setSharedWorkspaceRevision(value => value + 1)
            }} />
        ) : pageId === "skills" ? (
          <SkillPage sessionId={(documentSessionId ?? activeSessionId) || undefined} onBack={() => setActivePage(isSettingsWindow ? "settings" : "chat")} />
        ) : pageId === "plugins" ? (
          <PluginPage key={runtimeOrigin} onBack={() => setActivePage(isSettingsWindow ? "settings" : "chat")} />
        ) : pageId === "connectors" ? (
          <ConnectorPage onBack={() => setActivePage("chat")} />
        ) : pageId === "configuration" ? (
          <ConfigurationPage
            navigation={configurationNavigation}
            onBack={() => setActivePage("chat")}
            onChangeOrigin={handleChangeRuntimeOrigin}
            onCharacterSaved={handleLocalCharacterSaved}
          />
        ) : pageId === "assistant-switcher" ? (
          <AssistantSwitcherPage
            key={`${runtimeOrigin}:${chat?.documentId ?? (isSettingsWindow ? activeSessionId : "")}:${assistantSwitcherMode}`}
            currentAssistant={assistantSwitcherMode === "duty" ? currentAssistant : conversationAssistant}
            mode={assistantSwitcherMode}
            sessionLabel={chat?.title ?? (isSettingsWindow ? activeSession?.title : undefined)}
            sessionParticipantIDs={chat?.participantIDs ?? (isSettingsWindow
              ? activeSession?.participants?.map((participant) => participant.characterID) : undefined)}
            onParticipantsChanged={chat?.updateParticipants ?? (isSettingsWindow && activeSession ? updateSessionParticipants : undefined)}
            onAssistantChanged={(assistant) => {
              setCurrentAssistant(assistant)
              setCurrentAssistantError(undefined)
              setActiveCharacterAction(undefined)
            }}
            onBack={() => setActivePage(isSettingsWindow ? "settings" : "chat")}
          />
        ) : pageId === "settings" ? (
          <SettingsPage
            account={String(currentUser?.id ?? 'local')}
            sessions={sessions}
            activeSessionId={activeSessionId}
            assistant={conversationAssistant}
            assistantError={currentAssistantError}
            activeCharacterAction={activeCharacterAction}
            onBack={isSettingsWindow ? undefined : () => setActivePage("chat")}
            onOpenAssistantSwitcher={() => {
              setAssistantSwitcherMode("session")
              setActivePage("assistant-switcher")
            }}
            onOpenSkills={() => setActivePage("skills")}
            onOpenPlugins={() => setActivePage("plugins")}
          />
        ) : null

  return (
    <PluginUiProvider key={`ui:${runtimeOrigin}:${currentUser?.id ?? 'local'}`} origin={runtimeOrigin ?? 'mon'}
      sessionId={activeSessionId || undefined} enabled={Boolean(runtimeOrigin) && !isAuxiliaryWindow}>
      {!isAuxiliaryWindow && !window.edenAgentDesktop && (
        <DesktopReminders key={runtimeOrigin} origin={runtimeOrigin} />
      )}
      {!isAuxiliaryWindow && runtimeOrigin && <DesktopControlBar key={`desktop:${runtimeOrigin}:${currentUser?.id ?? 'local'}`} />}
      <motion.div
        animate={{
          opacity: modeContentVisible ? 1 : 0,
        }}
        transition={{ duration: modeContentVisible ? 0.22 : 0.18, ease: [0.16, 1, 0.3, 1] }}
        className="fixed inset-0"
      >
        {!isAuxiliaryWindow && activePage === "pet" && <MainWindowControls floating />}
        {isQuestionWindow ? (
          <div className="fixed inset-0 bg-bg">
            {allPendingQuestions[0] ? (
              <QuestionDecisionOverlay
                key={allPendingQuestions[0].id}
                request={allPendingQuestions[0]}
                onReply={handleQuestionReply}
                onReject={handleQuestionReject}
                fillWindow
              />
            ) : <QuestionWindowStatus loading={questionsLoading} error={questionSyncError}
              onRefresh={() => void refreshQuestions().catch(() => {})} />}
          </div>
        ) : isPetWindow || activePage === "pet" ? (
          <PetSurfaceErrorBoundary surface={petSurface}>
            <CharacterPage
              surface={petSurface}
              isThinking={isThinking}
              activeSession={activeSession}
              activeReplyMessage={activeReplyMessage}
              activePendingPermissions={activePendingPermissions}
              activePendingQuestions={activePendingQuestions}
              historyOpen={historyOpen}
              historyView={historyView}
              sessions={sessions}
              activeSessionId={activeSessionId}
              dialogSegments={dialogSegments}
              onSetHistoryOpen={setHistoryOpen}
              onSetHistoryView={setHistoryView}
              onSelectSession={selectRuntimeSession}
              onSendMessage={handleSendMessage}
              onCompact={handleCompactSession}
              onAbort={handleAbortSession}
              onPermissionReply={handlePermissionReply}
              permissionMode={permissionMode}
              onPermissionModeChange={updatePermissionMode}
              onQuestionReply={handleQuestionReply}
              onQuestionReject={handleQuestionReject}
              onStartWindowDrag={startDesktopWindowDrag}
              assistant={conversationAssistant}
              assistantError={currentAssistantError}
              activeCharacterAction={activeCharacterAction}
              onPreviewImage={(src, alt) => setPreviewImage({ src, alt: alt ?? "图片预览" })}
            />
          </PetSurfaceErrorBoundary>
        ) : isSettingsWindow ? (
          <ApplicationPageLayout fillWindow page={{ id: activePage, contentRef: pageContentRef, motion: pageMotion,
            render: renderApplicationPage, onChange: page => setActivePage(page as AppPage) }} />
        ) : (
          <ChatPage
            applicationPage={{ id: activePage, contentRef: pageContentRef, motion: pageMotion, render: renderApplicationPage, onChange: page => setActivePage(page as AppPage) }}
            sessions={sessions}
            activeSessionId={activeSessionId}
            activeSession={activeSession}
            defaultParticipantID={currentAssistant?.id}
            currentUser={currentUser}
            assistant={conversationAssistant}
            assistantError={currentAssistantError}
            activeCharacterAction={activeCharacterAction}
            isThinking={isThinking}
            connectionFeedback={connectionFeedback}
            onDismissConnectionFeedback={dismissConnectionFeedback}
            onRetryConnectionSync={retryConnectionSync}
            runtimeError={runtimeError}
            preferenceError={[...new Set([autoScrollError, backgroundError, appearanceError].filter(Boolean))].join("；") || undefined}
            activePendingPermissions={allPendingPermissions}
            activePendingQuestions={allPendingQuestions}
            onQuestionReply={handleQuestionReply}
            onQuestionReject={handleQuestionReject}
            onOpenQuestionWindow={window.edenAgentDesktop ? () => setDesktopQuestionWindowVisible(true) : undefined}
            autoScrollEnabled={autoScrollEnabled}
            autoScrollReady={autoScrollReady}
            onAutoScrollChange={setAutoScrollEnabled}
            backgroundPreference={backgroundPreference}
            backgroundImageUrl={backgroundImageUrl}
            backgroundReady={backgroundReady}
            backgroundUploading={backgroundUploading}
            backgroundSaving={backgroundSaving}
            appearanceSettingError={appearanceError || backgroundError}
            onBackgroundChange={setBackgroundPreference}
            onBackgroundImageSelect={selectBackgroundImage}
            appearancePreference={appearancePreference}
            appearanceReady={appearanceReady}
            appearanceSaving={appearanceSaving}
            onAppearanceChange={setAppearancePreference}
            onLoadOlderMessages={loadOlderMessages}
            onHistoryBrowsingChange={setHistoryBrowsing}
            onSelectSession={selectRuntimeSession}
            onDeleteSession={handleDeleteSession}
            onDeleteMessage={deleteRuntimeMessage}
            onReadReplyText={readReplyText}
            onRenameSession={handleRenameSession}
            onArchiveSession={setRuntimeSessionArchived}
            onPinSession={setRuntimeSessionPinned}
            onMoveSessionToProject={moveRuntimeSessionToProject}
            onNewSession={handleNewSession}
            onSendMessage={handleSendMessage}
            onCompact={handleCompactSession}
            onAbort={handleAbortSession}
            onFollowupSubagent={followupSubagent}
            onGetSubagentDetails={getSubagentThreadDetails}
            onInterruptSubagent={interruptSubagent}
            onPermissionReply={handlePermissionReply}
            permissionMode={permissionMode}
            onPermissionModeChange={updatePermissionMode}
            onPreviewImage={(src, alt) => setPreviewImage({ src, alt: alt ?? "图片预览" })}
            onLogout={handleLogout}
            onOpenAssistantSwitcher={openDutyRoster}
            onOpenSessionAssistantSwitcher={() => {
              setAssistantSwitcherMode("session")
              setActivePage("assistant-switcher")
            }}
            onOpenSettings={() => {
              setActivePage("settings")
            }}
            onOpenPlugins={() => setActivePage("plugins")}
            onOpenSelfAwake={() => {
              setActivePage("selfAwake")
            }}
            onOpenAllSessions={() => {
              if (activePage === "allSessions") setAllSessionsRefresh(value => value + 1)
              setActivePage("allSessions")
            }}
            onOpenMemo={() => {
              setActivePage("memo")
            }}
            onOpenSkills={() => {
              setActivePage("skills")
            }}
            onOpenConnectors={() => {
              setActivePage("connectors")
            }}
            onOpenConfiguration={openLocalConfiguration}
            onOpenCharacterConfiguration={handleOpenCharacterConfiguration}
            onOpenSharedWorkspace={scope => {
              setSharedWorkspaceScope(scope)
              setActivePage("shared-workspace")
            }}
          />
        )}
      </motion.div>
      {previewImage && <PanelDialog title="图片预览" className="image-preview" layout="custom" onClose={() => setPreviewImage(undefined)}>
        <button type="button" className="preview-close" aria-label="关闭图片预览" onClick={() => setPreviewImage(undefined)}>
          <X size={18} />
        </button>
        <img src={previewImage.src} alt={previewImage.alt} draggable={false} />
      </PanelDialog>}
    </PluginUiProvider>
  )
}
