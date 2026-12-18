import type { Plugin } from "prettier"
import { format } from "prettier/standalone"
import * as babel from "prettier/plugins/babel"
import * as estree from "prettier/plugins/estree"
import * as html from "prettier/plugins/html"
import * as postcss from "prettier/plugins/postcss"

const parsers: Record<string, string> = { javascript: "babel", typescript: "babel-ts" }

self.onmessage = async ({ data }: MessageEvent<{ source: string; language: string; jsonc: boolean }>) => {
  const { source, language, jsonc } = data
  try {
    const formatted = await format(source, {
      parser: jsonc ? "jsonc" : parsers[language] ?? language,
      plugins: [babel, estree as Plugin, html, postcss],
      endOfLine: source.includes("\r\n") ? "crlf" : "lf",
      printWidth: 80,
      tabWidth: 2,
    })
    // Keep the original if the result would exceed the workspace editor's save limit.
    const value = source.endsWith("\n") ? formatted : formatted.trimEnd()
    self.postMessage(new TextEncoder().encode(value).byteLength <= 1024 * 1024 ? value : undefined)
  } catch {
    self.postMessage(undefined)
  }
}
