// A Logger that keeps every warning, so tests can assert what was (and wasn't) logged.
import type { Logger } from "../../log";

export function recordingLogger() {
  const warnings: { message: string; fields?: Record<string, unknown> }[] = [];
  const logger: Logger & { warnings: typeof warnings } = {
    warnings,
    warn(message, fields) {
      warnings.push({ message, fields });
    },
  };
  return logger;
}
