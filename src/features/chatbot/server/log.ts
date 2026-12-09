// Structured logging. Never log a Question, History, Answer, raw IP or raw Visitor ID (ADR-0008).

export interface Logger {
  warn(message: string, fields?: Record<string, unknown>): void;
}

/** One JSON line per entry on stderr, which Render collects. */
export const consoleLogger: Logger = {
  warn(message, fields) {
    console.warn(JSON.stringify({ level: "warn", time: new Date().toISOString(), msg: message, ...fields }));
  },
};

/** The error's name and message only: never its stack's arguments or a command's key. */
export function errorFields(err: unknown): { error: string } {
  return { error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) };
}
