type LogLevel = "info" | "warn" | "error";
type LogMeta = Record<string, unknown>;

/** Пишет одну JSON-строку на событие (так логи удобно читать в Render). Секреты сюда не передавать. */
function write(level: LogLevel, message: string, meta?: LogMeta): void {
  const line = JSON.stringify({ time: new Date().toISOString(), level, message, ...meta });

  if (level === "error") {
    console.error(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  info: (message: string, meta?: LogMeta) => write("info", message, meta),
  warn: (message: string, meta?: LogMeta) => write("warn", message, meta),
  error: (message: string, meta?: LogMeta) => write("error", message, meta),
};
