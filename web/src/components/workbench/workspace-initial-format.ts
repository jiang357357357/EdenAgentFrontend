import LayoutWorker from "./workspace-layout.worker?worker"

/** The worker only sees text and the language. Never load configuration or plugins from the opened project. */
export function formatOnOpen(source: string, language: string, filename: string, done: (value?: string) => void) {
  let worker: Worker | undefined
  let active = true
  const timeout = window.setTimeout(() => finish(), 5000)
  function cancel() {
    active = false
    window.clearTimeout(timeout)
    worker?.terminate()
  }
  function finish(value?: string) {
    if (!active) return
    cancel()
    done(value)
  }
  try {
    worker = new LayoutWorker()
    worker.onmessage = event => finish(event.data)
    worker.onerror = () => finish()
    worker.postMessage({ source, language, jsonc: /\.jsonc$/i.test(filename) })
  } catch {
    finish()
  }
  return cancel
}
