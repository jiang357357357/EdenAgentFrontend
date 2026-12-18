export {}

declare global {
  interface Window {
    edenAgentDesktop?: {
      desktopControlWindow?: boolean
      customMainTitlebar?: boolean
      workbenchZoom?: { read(): number; adjust(action: "in" | "out" | "reset"): number }
      rendererReady?(): void
      getAgentCapability?(origin?: "mon" | "local"): Promise<{ token: string; baseUrl?: string; origin?: "mon" | "local"; workspaceId?: string }>
      invoke<T = unknown>(command: string, args?: Record<string, unknown>): Promise<T>
      onViewMode?(callback: (mode: "chatWithCharacter" | "character") => void): () => void
      onPetSettings?(callback: (settings: Record<string, unknown>) => void): () => void
      onPetBubbleCollapsed?(callback: (collapsed: boolean) => void): () => void
      onGlobalPetPointer?(callback: (pointer: import("./lib/desktop-window").DesktopPetPointerInput) => void): () => void
      onPetIconPlacement?(
        callback: (placement: Partial<import("./lib/desktop-window").PetIconPlacement>) => void,
      ): () => void
      onPetCharacterViewport?(
        callback: (viewport: Partial<import("./lib/desktop-window").PetCharacterViewport>) => void,
      ): () => void
      onDesktopEnvironment?(callback: (environment: Record<string, unknown>) => void): () => void
      onOpenSettings?(callback: () => void): () => void
      onWorkbenchBrowser?(callback: (event: import("./components/workbench/workbench-browser").BrowserEvent) => void): () => void
      onMainWindowVisibility?(callback: (visible: boolean) => void): () => void
      onAuthState?(callback: (state: {
        type: "authenticated" | "unauthenticated"
        token?: string
        response?: {
          valid: boolean
          user: import("./lib/auth").AuthUser
          token_info?: { expires_at?: string }
        }
      }) => void): () => void
      onSpeechPlaybackControl?(callback: (control: {
        type: "stop"
        leaseId: string
        reason?: string
        replacementIntent?: import("./lib/desktop-window").DesktopSpeechIntent
        replacementSurface?: import("./lib/desktop-window").DesktopSpeechSurface
      }) => void): () => void
      convertFileSrc?(filePath: string): string
    }
  }
}
