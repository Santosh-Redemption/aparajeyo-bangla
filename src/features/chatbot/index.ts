// Client-safe public surface of the chatbot feature. Never import server/ from here (ADR-0003).
export * from "./contract/schemas";
export { ChatPanel, type ChatPanelProps } from "./ui/ChatPanel";
export { useChatDeepLink, type Navigate } from "./ui/useChatDeepLink";
export type { ChatErrorCode, ChatStreamEvent } from "./ui/chatClient";
export type { ChatMessage, AssistantMessage, UserMessage } from "./ui/useChatStream";
