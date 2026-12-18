const { contextBridge, ipcRenderer, webFrame } = require("electron")

function convertFileSrc(filePath) {
  return ipcRenderer.sendSync("eden-agent:convert-file-src", filePath)
}

function workbenchZoomPercent() {
  return Math.round(webFrame.getZoomFactor() * 100)
}

contextBridge.exposeInMainWorld("edenAgentDesktop", {
  desktopControlWindow: true,
  customMainTitlebar: process.argv.includes("--eden-custom-main-titlebar"),
  workbenchZoom: process.argv.includes("--eden-workbench-window") ? {
    read: workbenchZoomPercent,
    adjust(action) {
      if (action !== "in" && action !== "out" && action !== "reset") throw new TypeError("Invalid workbench zoom action")
      const percent = action === "reset" ? 100 : Math.max(60, Math.min(200, workbenchZoomPercent() + (action === "in" ? 10 : -10)))
      webFrame.setZoomFactor(percent / 100)
      return workbenchZoomPercent()
    },
  } : undefined,
  rendererReady() {
    ipcRenderer.send("eden-agent:renderer-ready")
  },
  getAgentCapability(origin) {
    return ipcRenderer.invoke("eden-agent:capability", origin)
  },
  invoke(command, args) {
    return ipcRenderer.invoke("eden-agent:invoke", command, args ?? {})
  },
  onViewMode(callback) {
    const handler = (_event, mode) => callback(mode)
    ipcRenderer.on("eden-agent-view-mode", handler)
    return () => ipcRenderer.removeListener("eden-agent-view-mode", handler)
  },
  onPetSettings(callback) {
    const handler = (_event, settings) => callback(settings)
    ipcRenderer.on("eden-agent-pet-settings", handler)
    return () => ipcRenderer.removeListener("eden-agent-pet-settings", handler)
  },
  onPetBubbleCollapsed(callback) {
    const handler = (_event, collapsed) => callback(Boolean(collapsed))
    ipcRenderer.on("eden-agent-pet-bubble-collapsed", handler)
    return () => ipcRenderer.removeListener("eden-agent-pet-bubble-collapsed", handler)
  },
  onGlobalPetPointer(callback) {
    const handler = (_event, pointer) => callback(pointer)
    ipcRenderer.on("eden-agent-global-pet-pointer", handler)
    return () => ipcRenderer.removeListener("eden-agent-global-pet-pointer", handler)
  },
  onPetIconPlacement(callback) {
    const handler = (_event, placement) => callback(placement)
    ipcRenderer.on("eden-agent-pet-icon-placement", handler)
    return () => ipcRenderer.removeListener("eden-agent-pet-icon-placement", handler)
  },
  onPetCharacterViewport(callback) {
    const handler = (_event, viewport) => callback(viewport)
    ipcRenderer.on("eden-agent-pet-character-viewport", handler)
    return () => ipcRenderer.removeListener("eden-agent-pet-character-viewport", handler)
  },
  onDesktopEnvironment(callback) {
    const handler = (_event, environment) => callback(environment)
    ipcRenderer.on("eden-agent-desktop-environment", handler)
    return () => ipcRenderer.removeListener("eden-agent-desktop-environment", handler)
  },
  onOpenSettings(callback) {
    const handler = () => callback()
    ipcRenderer.on("eden-agent-open-settings", handler)
    return () => ipcRenderer.removeListener("eden-agent-open-settings", handler)
  },
  onWorkbenchBrowser(callback) {
    const handler = (_event, data) => callback(data)
    ipcRenderer.on("eden-agent-workbench-browser", handler)
    return () => ipcRenderer.removeListener("eden-agent-workbench-browser", handler)
  },
  onMainWindowVisibility(callback) {
    const handler = (_event, visible) => callback(visible === true)
    ipcRenderer.on("eden-agent-main-window-visibility", handler)
    ipcRenderer.send("eden-agent:main-window-visibility-subscribe")
    return () => ipcRenderer.removeListener("eden-agent-main-window-visibility", handler)
  },
  onAuthState(callback) {
    const handler = (_event, state) => callback(state)
    ipcRenderer.on("eden-agent-auth-state", handler)
    return () => ipcRenderer.removeListener("eden-agent-auth-state", handler)
  },
  onSpeechPlaybackControl(callback) {
    const handler = (_event, control) => callback(control)
    ipcRenderer.on("eden-agent-speech-playback-control", handler)
    return () => ipcRenderer.removeListener("eden-agent-speech-playback-control", handler)
  },
  convertFileSrc,
})
