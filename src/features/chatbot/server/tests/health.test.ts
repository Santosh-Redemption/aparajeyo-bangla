import { expect, test } from "vitest";
import { ChatHealthResponseSchema } from "../../contract/schemas";
import { inMemoryAlerts } from "../alerts/fake";
import { createChatApp } from "../app";
import { inMemoryFoodSearch } from "../food/fake";
import { inMemoryNewsSearch } from "../news/fake";
import { fixtureLlm } from "../llm/fake";
import smalltalkHi from "./fixtures/llm/smalltalk_hi.json";

test("GET /health answers 200 with the contract's liveness body and no-store caching", async () => {
  const app = createChatApp({ llm: fixtureLlm(smalltalkHi), food: inMemoryFoodSearch(), alerts: inMemoryAlerts(), news: inMemoryNewsSearch() });

  const res = await app.request("/health");

  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("no-store");
  const body = ChatHealthResponseSchema.parse(await res.json());
  expect(body.service).toBe("rag_chatbot");
});
