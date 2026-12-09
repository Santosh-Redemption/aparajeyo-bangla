// Parses a text/event-stream body into { event, data } pairs in wire order.
// Comment lines (": ping") are skipped; data is JSON per the Chatbot API contract §3.
export interface ParsedEvent {
  event: string;
  data: unknown;
}

export async function readSse(res: Response): Promise<ParsedEvent[]> {
  const text = await res.text();
  const events: ParsedEvent[] = [];
  for (const block of text.split(/\r?\n\r?\n/)) {
    let event = "message";
    const data: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith(":")) continue;
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
    }
    if (data.length > 0) events.push({ event, data: JSON.parse(data.join("\n")) });
  }
  return events;
}
