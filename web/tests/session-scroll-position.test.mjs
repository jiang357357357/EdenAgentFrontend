import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { latestConversationContent } from "../src/pages/chat/use-conversation-follow.ts"

const chatPageSource = readFileSync(new URL("../src/pages/chat/ChatConversation.tsx", import.meta.url), "utf8") + readFileSync(new URL("../src/pages/chat/use-conversation-window.ts", import.meta.url), "utf8")
const followSource = readFileSync(new URL("../src/pages/chat/use-conversation-follow.ts", import.meta.url), "utf8")

test("session switches anchor at the bottom without inheriting smooth scrolling", () => {
  assert.doesNotMatch(chatPageSource, /overflow-y-auto scroll-smooth/)
  assert.match(followSource, /element\.scrollTop = element\.scrollHeight/)
})

test("tool execution, thinking and status changes do not advance the conversation", () => {
  const reply = { id: "a", role: "assistant", content: "正在处理" }
  const text = latestConversationContent([reply])
  const tool = { id: "t", role: "assistant", content: "", toolCalls: [{ id: "c", status: "running" }] }
  assert.equal(latestConversationContent([tool]), undefined)
  assert.deepEqual(latestConversationContent([reply, tool]), text)
  assert.deepEqual(latestConversationContent([{ ...reply, thinking: "分析", runtimeTrace: "步骤",
    isStreaming: true, toolCalls: [{ id: "c", status: "completed", output: "返回值" }] }]), text)
  assert.notDeepEqual(latestConversationContent([{ ...reply, content: "正在处理第二步" }]), text)
  assert.notDeepEqual(latestConversationContent([reply, { ...tool, content: "处理完成" }]), text)
})

test("conversation updates include new turns, media and errors even without text", () => {
  const reply = { id: "a", role: "assistant", content: "" }
  for (const update of [{ images: ["a.png"] }, { files: [{ url: "a.txt" }] },
    { segments: [{ type: "sticker" }] }, { error: { message: "失败" } }]) {
    assert.equal(latestConversationContent([{ ...reply, ...update }])?.id, "a")
  }
  const before = { ...reply, content: "你好" }
  assert.notDeepEqual(latestConversationContent([before]), latestConversationContent([before, { ...before, id: "b" }]))
})

test("chat history keeps ten complete conversation turns and moves five turns at a time", () => {
  assert.match(chatPageSource, /VISIBLE_CONVERSATION_TURNS = 10/)
  assert.match(chatPageSource, /CONVERSATION_TURN_STEP = 5/)
  assert.match(chatPageSource, /message\.role === "user"/)
  assert.match(chatPageSource, /messages\.slice\(visibleMessageStart, visibleMessageEnd\)/)
  assert.match(chatPageSource, /moveConversationWindow\("older"\)/)
  assert.match(chatPageSource, /moveConversationWindow\("newer"\)/)
})
