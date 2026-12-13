export interface Logger {
  info(context: Record<string, unknown>, message: string): void;
  warn(context: Record<string, unknown>, message: string): void;
  error(context: Record<string, unknown>, message: string): void;
}

export const consoleLogger: Logger = {
  info(context, message) {
    console.info(JSON.stringify({ level: "info", service: "weather-api", message, ...context }));
  },
  warn(context, message) {
    console.warn(JSON.stringify({ level: "warn", service: "weather-api", message, ...context }));
  },
  error(context, message) {
    console.error(JSON.stringify({ level: "error", service: "weather-api", message, ...context }));
  },
};

export const silentLogger: Logger = {
  info() {},
  warn() {},
  error() {},
};
