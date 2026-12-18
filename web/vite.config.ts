import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { defineConfig, searchForWorkspaceRoot, type Plugin } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { legacyFramePlugin } from './legacy-frame-plugin.mjs'
import { loadMonConfig } from "../../Script/Project/monconfig.mjs"

const currentDir = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)
const monacoRoot = path.resolve(path.dirname(require.resolve("monaco-editor")), "../..")

function editorNotices(): Plugin {
  return {
    name: "editor-notices",
    apply: "build",
    async generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "licenses/prettier/LICENSE.txt",
        source: await readFile(path.join(path.dirname(require.resolve("prettier/standalone")), "LICENSE")),
      })
      for (const [sourceName, outputName] of [["LICENSE", "LICENSE.txt"], ["ThirdPartyNotices.txt", "ThirdPartyNotices.txt"]]) {
        this.emitFile({
          type: "asset",
          fileName: `licenses/monaco-editor/${outputName}`,
          source: await readFile(path.join(monacoRoot, sourceName)),
        })
      }
    },
  }
}

const monConfig = loadMonConfig(currentDir)
const coreConfig = loadMonConfig(path.resolve(currentDir, "../../../Core"))
const serverHost = monConfig.get("server", "HOST", "0.0.0.0") ?? "0.0.0.0"
const webPort = monConfig.number("server", "WEB_PORT", 40091)
const coreHostRaw = process.env.CORE_SERVER_HOST ?? coreConfig.get("server", "HOST", "127.0.0.1") ?? "127.0.0.1"
const coreHost = coreHostRaw === "0.0.0.0" ? "127.0.0.1" : coreHostRaw
const corePort = Number(process.env.CORE_SERVER_PORT ?? coreConfig.number("server", "PORT", 40011))
const coreBaseUrl = `http://${coreHost}:${corePort}`

const authMode = process.env.EDEN_AGENT_AUTH_MODE ?? monConfig.get("auth", "MODE", "production") ?? "production"

export default defineConfig({
  base: "./",
  define: {
    __MON_AUTH_MODE__: JSON.stringify(authMode),
  },
  plugins: [react(), tailwindcss(), legacyFramePlugin(), editorNotices()],
  worker: { format: 'es' },
  optimizeDeps: {
    include: ["prettier/standalone", "prettier/plugins/babel", "prettier/plugins/estree", "prettier/plugins/html", "prettier/plugins/postcss"],
  },
  server: {
    host: serverHost,
    port: webPort,
    strictPort: true,
    fs: { allow: [searchForWorkspaceRoot(currentDir), monacoRoot] },
    proxy: {
      "/core-api": {
        target: coreBaseUrl,
        changeOrigin: true,
        ws: true,
        rewrite: (path) => path.replace(/^\/core-api/, ""),
      },
    },
  },
  build: {
    outDir: "dist",
    rollupOptions: { input: { index: path.resolve(currentDir,'index.html'), extensionWindow: path.resolve(currentDir,'extension-window.html') } },
  },
})
