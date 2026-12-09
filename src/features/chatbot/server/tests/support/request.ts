// A valid ChatRequest (Chatbot API contract §2.1); tests override single fields.
export function chatBody(overrides: Record<string, unknown> = {}) {
  return {
    question: "hi",
    history: [],
    context: { lang: "en", selected_district_pcode: null, lens: "map" },
    visitor_id: "v_test_visitor_0001",
    ...overrides,
  };
}

export function postChat(app: { request: (path: string, init: RequestInit) => Response | Promise<Response> }, body: unknown) {
  return app.request("/api/v1/chat", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "text/event-stream" },
    body: JSON.stringify(body),
  });
}
