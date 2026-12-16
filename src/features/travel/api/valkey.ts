import { createConnection, type Socket } from "node:net";
import type { TravelCache } from "./cache";
import type { RateLimitDecision, TravelRateLimiter } from "./ratelimit";

type RespScalar = string | number | null;
export type RespValue = RespScalar | readonly RespValue[];

interface ParsedFrame {
  readonly kind: "value" | "error";
  readonly value?: RespValue;
  readonly error?: Error;
  readonly nextOffset: number;
}

interface PendingCommand {
  readonly frame: Buffer;
  readonly resolve: (value: RespValue) => void;
  readonly reject: (err: Error) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

export interface RespClientOptions {
  readonly connectTimeoutMs?: number;
  readonly commandTimeoutMs?: number;
}

export interface RespClient {
  ping(): Promise<string>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  setNx(key: string, value: string): Promise<boolean>;
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<number>;
  ttl(key: string): Promise<number>;
  del(...keys: string[]): Promise<number>;
  quit(): Promise<void>;
}

const DEFAULT_CONNECT_TIMEOUT_MS = 1500;
const DEFAULT_COMMAND_TIMEOUT_MS = 1000;
const CRLF = Buffer.from("\r\n", "ascii");

function logValkeyWarning(op: string, err: unknown): void {
  const detail = err instanceof Error ? err.message : String(err);
  console.warn(`[travel-valkey] ${op} failed; degrading gracefully:`, detail);
}

function encodeRespCommand(args: readonly string[]): Buffer {
  const parts: Buffer[] = [Buffer.from(`*${args.length}\r\n`, "ascii")];
  for (const arg of args) {
    const payload = Buffer.from(arg, "utf8");
    parts.push(Buffer.from(`$${payload.length}\r\n`, "ascii"));
    parts.push(payload);
    parts.push(CRLF);
  }
  return Buffer.concat(parts);
}

function parseRespFrame(buf: Buffer, offset: number): ParsedFrame | null {
  if (offset >= buf.length) return null;

  const prefix = buf[offset];
  const lineEnd = buf.indexOf(CRLF, offset + 1);
  if (lineEnd === -1) return null;

  if (prefix === 0x2b /* '+' */) {
    return {
      kind: "value",
      value: buf.subarray(offset + 1, lineEnd).toString("utf8"),
      nextOffset: lineEnd + 2,
    };
  }

  if (prefix === 0x2d /* '-' */) {
    return {
      kind: "error",
      error: new Error(buf.subarray(offset + 1, lineEnd).toString("utf8")),
      nextOffset: lineEnd + 2,
    };
  }

  if (prefix === 0x3a /* ':' */) {
    const rawInt = buf.subarray(offset + 1, lineEnd).toString("ascii");
    const parsedInt = Number.parseInt(rawInt, 10);
    if (!Number.isFinite(parsedInt)) {
      return {
        kind: "error",
        error: new Error(`Invalid RESP2 integer frame: ${rawInt}`),
        nextOffset: lineEnd + 2,
      };
    }
    return {
      kind: "value",
      value: parsedInt,
      nextOffset: lineEnd + 2,
    };
  }

  if (prefix === 0x24 /* '$' */) {
    const rawLen = buf.subarray(offset + 1, lineEnd).toString("ascii");
    const byteLen = Number.parseInt(rawLen, 10);
    if (byteLen === -1) {
      return {
        kind: "value",
        value: null,
        nextOffset: lineEnd + 2,
      };
    }
    if (!Number.isInteger(byteLen) || byteLen < 0) {
      return {
        kind: "error",
        error: new Error(`Invalid RESP2 bulk length: ${rawLen}`),
        nextOffset: lineEnd + 2,
      };
    }
    const dataStart = lineEnd + 2;
    const frameEnd = dataStart + byteLen + 2;
    if (buf.length < frameEnd) return null;
    return {
      kind: "value",
      value: buf.subarray(dataStart, dataStart + byteLen).toString("utf8"),
      nextOffset: frameEnd,
    };
  }

  if (prefix === 0x2a /* '*' */) {
    const rawCount = buf.subarray(offset + 1, lineEnd).toString("ascii");
    const count = Number.parseInt(rawCount, 10);
    if (count === -1) {
      return {
        kind: "value",
        value: null,
        nextOffset: lineEnd + 2,
      };
    }
    if (!Number.isInteger(count) || count < 0) {
      return {
        kind: "error",
        error: new Error(`Invalid RESP2 array count: ${rawCount}`),
        nextOffset: lineEnd + 2,
      };
    }
    const items: RespValue[] = [];
    let cursor = lineEnd + 2;
    for (let i = 0; i < count; i += 1) {
      const child = parseRespFrame(buf, cursor);
      if (child === null) return null;
      if (child.kind === "error") {
        return child;
      }
      items.push(child.value ?? null);
      cursor = child.nextOffset;
    }
    return {
      kind: "value",
      value: items,
      nextOffset: cursor,
    };
  }

  return {
    kind: "error",
    error: new Error(`Unsupported RESP2 frame prefix byte: ${String(prefix)}`),
    nextOffset: lineEnd + 2,
  };
}

interface ParsedValkeyTarget {
  readonly host: string;
  readonly port: number;
  readonly username: string | null;
  readonly password: string | null;
  readonly dbIndex: number | null;
}

function parseValkeyUrl(valkeyUrl: string): ParsedValkeyTarget {
  let parsed: URL;
  try {
    parsed = new URL(valkeyUrl);
  } catch {
    throw new Error(`Invalid Valkey URL: ${valkeyUrl}`);
  }
  if (parsed.protocol !== "valkey:") {
    throw new Error(`Valkey URL must use valkey:// protocol, received ${parsed.protocol}`);
  }

  const host = parsed.hostname || "127.0.0.1";
  const port = parsed.port === "" ? 6379 : Number(parsed.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid Valkey port in URL: ${parsed.port}`);
  }

  const username = parsed.username !== "" ? decodeURIComponent(parsed.username) : null;
  const password = parsed.password !== "" ? decodeURIComponent(parsed.password) : null;

  let dbIndex: number | null = null;
  const trimmedPath = parsed.pathname.replace(/^\/+/, "");
  if (trimmedPath !== "") {
    if (!/^[0-9]+$/.test(trimmedPath)) {
      throw new Error(`Invalid Valkey database index path: ${parsed.pathname}`);
    }
    const n = Number.parseInt(trimmedPath, 10);
    if (n > 0) dbIndex = n;
  }

  return { host, port, username, password, dbIndex };
}

/**
 * Lightweight zero-dependency RESP2 TCP client over `node:net` for Valkey 8.1+.
 * Queues commands sequentially on a managed socket and enforces connect/command timeouts.
 */
export function createRespClient(
  valkeyUrl: string,
  options: RespClientOptions = {},
): RespClient {
  const target = parseValkeyUrl(valkeyUrl);
  const connectTimeoutMs = options.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS;
  const commandTimeoutMs = options.commandTimeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS;

  let socket: Socket | null = null;
  let connectPromise: Promise<Socket> | null = null;
  let closed = false;
  let readBuffer: Buffer = Buffer.alloc(0);
  const queue: PendingCommand[] = [];

  function failAllPending(err: Error): void {
    while (queue.length > 0) {
      const next = queue.shift();
      if (next) {
        clearTimeout(next.timer);
        next.reject(err);
      }
    }
    readBuffer = Buffer.alloc(0);
  }

  function resetSocket(err?: Error): void {
    const active = socket;
    socket = null;
    connectPromise = null;
    if (active) {
      active.removeAllListeners();
      active.destroy();
    }
    if (err) {
      failAllPending(err);
    } else if (queue.length > 0) {
      failAllPending(new Error("Valkey socket closed while commands were in flight"));
    }
  }

  function drainReadBuffer(): void {
    while (queue.length > 0 && readBuffer.length > 0) {
      const parsed = parseRespFrame(readBuffer, 0);
      if (parsed === null) break;

      readBuffer =
        parsed.nextOffset >= readBuffer.length
          ? Buffer.alloc(0)
          : Buffer.from(readBuffer.subarray(parsed.nextOffset));

      const pending = queue.shift();
      if (!pending) break;
      clearTimeout(pending.timer);

      if (parsed.kind === "error") {
        pending.reject(parsed.error ?? new Error("Unknown Valkey RESP2 error"));
      } else {
        pending.resolve(parsed.value ?? null);
      }
    }
  }

  function sendOnSocket(activeSocket: Socket, args: readonly string[]): Promise<RespValue> {
    return new Promise((resolve, reject) => {
      const frame = encodeRespCommand(args);
      const timer = setTimeout(() => {
        const err = new Error(`Valkey command ${args[0] ?? ""} timed out after ${commandTimeoutMs}ms`);
        resetSocket(err);
      }, commandTimeoutMs);

      queue.push({ frame, resolve, reject, timer });
      activeSocket.write(frame);
    });
  }

  async function ensureConnected(): Promise<Socket> {
    if (closed) {
      throw new Error("Valkey client has already been closed");
    }
    if (socket && !socket.destroyed && socket.writable) {
      return socket;
    }
    if (connectPromise) {
      return await connectPromise;
    }

    connectPromise = new Promise<Socket>((resolve, reject) => {
      const nextSocket = createConnection({
        host: target.host,
        port: target.port,
      });

      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          nextSocket.destroy();
          connectPromise = null;
          reject(new Error(`Valkey connection to ${target.host}:${target.port} timed out`));
        }
      }, connectTimeoutMs);

      nextSocket.once("error", (err) => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          connectPromise = null;
          nextSocket.destroy();
          reject(err);
          return;
        }
        resetSocket(err);
      });

      nextSocket.once("connect", () => {
        clearTimeout(timer);
        if (settled) {
          nextSocket.destroy();
          return;
        }
        settled = true;
        socket = nextSocket;
        connectPromise = null;

        nextSocket.on("data", (chunk: Buffer) => {
          readBuffer = readBuffer.length === 0 ? chunk : Buffer.concat([readBuffer, chunk]);
          drainReadBuffer();
        });

        nextSocket.on("close", () => {
          if (socket === nextSocket) {
            resetSocket();
          }
        });

        void (async () => {
          try {
            if (target.password !== null) {
              const authArgs =
                target.username !== null
                  ? ["AUTH", target.username, target.password]
                  : ["AUTH", target.password];
              await sendOnSocket(nextSocket, authArgs);
            }
            if (target.dbIndex !== null) {
              await sendOnSocket(nextSocket, ["SELECT", String(target.dbIndex)]);
            }
            resolve(nextSocket);
          } catch (handshakeErr) {
            const err =
              handshakeErr instanceof Error
                ? handshakeErr
                : new Error(String(handshakeErr));
            resetSocket(err);
            reject(err);
          }
        })();
      });
    });

    return await connectPromise;
  }

  async function exec(args: readonly string[]): Promise<RespValue> {
    const activeSocket = await ensureConnected();
    return await sendOnSocket(activeSocket, args);
  }

  return {
    async ping(): Promise<string> {
      const res = await exec(["PING"]);
      if (typeof res !== "string") {
        throw new Error(`Unexpected Valkey PING response: ${String(res)}`);
      }
      return res;
    },

    async get(key: string): Promise<string | null> {
      const res = await exec(["GET", key]);
      if (res === null || typeof res === "string") {
        return res;
      }
      throw new Error(`Unexpected Valkey GET response type: ${typeof res}`);
    },

    async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
      const args =
        ttlSeconds !== undefined
          ? ["SET", key, value, "EX", String(Math.max(1, Math.floor(ttlSeconds)))]
          : ["SET", key, value];
      const res = await exec(args);
      if (res !== "OK") {
        throw new Error(`Unexpected Valkey SET response: ${String(res)}`);
      }
    },

    async setNx(key: string, value: string): Promise<boolean> {
      const res = await exec(["SET", key, value, "NX"]);
      return res === "OK";
    },

    async incr(key: string): Promise<number> {
      const res = await exec(["INCR", key]);
      if (typeof res !== "number") {
        throw new Error(`Unexpected Valkey INCR response: ${String(res)}`);
      }
      return res;
    },

    async expire(key: string, seconds: number): Promise<number> {
      const res = await exec(["EXPIRE", key, String(Math.max(1, Math.floor(seconds)))]);
      if (typeof res !== "number") {
        throw new Error(`Unexpected Valkey EXPIRE response: ${String(res)}`);
      }
      return res;
    },

    async ttl(key: string): Promise<number> {
      const res = await exec(["TTL", key]);
      if (typeof res !== "number") {
        throw new Error(`Unexpected Valkey TTL response: ${String(res)}`);
      }
      return res;
    },

    async del(...keys: string[]): Promise<number> {
      if (keys.length === 0) return 0;
      const res = await exec(["DEL", ...keys]);
      if (typeof res !== "number") {
        throw new Error(`Unexpected Valkey DEL response: ${String(res)}`);
      }
      return res;
    },

    async quit(): Promise<void> {
      if (closed) return;
      closed = true;
      try {
        if (socket && !socket.destroyed && socket.writable) {
          await sendOnSocket(socket, ["QUIT"]).catch(() => {});
        }
      } finally {
        resetSocket();
      }
    },
  };
}

export interface ValkeyCacheOptions {
  readonly keyPrefix?: string;
  readonly epochMemoMs?: number;
}

const DEFAULT_EPOCH_MEMO_MS = 1000;

/**
 * Valkey-backed `TravelCache` using `${keyPrefix}travel:epoch` for instant
 * bulk cache invalidation across Travel API replicas.
 */
export function createValkeyTravelCache(
  client: RespClient,
  options: ValkeyCacheOptions = {},
): TravelCache {
  const keyPrefix = options.keyPrefix ?? "";
  const epochMemoMs = options.epochMemoMs ?? DEFAULT_EPOCH_MEMO_MS;
  const epochKey = `${keyPrefix}travel:epoch`;

  let memoEpoch: number | null = null;
  let memoExpiresAtMs = 0;

  return {
    async get(key: string): Promise<string | null> {
      try {
        return await client.get(`${keyPrefix}${key}`);
      } catch (err) {
        logValkeyWarning("cache.get", err);
        return null;
      }
    },

    async set(key: string, value: string, ttlSeconds: number): Promise<void> {
      try {
        if (ttlSeconds <= 0) {
          await client.del(`${keyPrefix}${key}`);
          return;
        }
        await client.set(`${keyPrefix}${key}`, value, ttlSeconds);
      } catch (err) {
        logValkeyWarning("cache.set", err);
      }
    },

    async getEpoch(): Promise<number> {
      const nowMs = Date.now();
      if (epochMemoMs > 0 && memoEpoch !== null && nowMs < memoExpiresAtMs) {
        return memoEpoch;
      }

      try {
        const raw = await client.get(epochKey);
        let epoch = 1;
        if (raw === null) {
          await client.setNx(epochKey, "1");
          const afterInit = await client.get(epochKey);
          const parsed = afterInit !== null ? Number.parseInt(afterInit, 10) : 1;
          epoch = Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
        } else {
          const parsed = Number.parseInt(raw, 10);
          epoch = Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
        }

        if (epochMemoMs > 0) {
          memoEpoch = epoch;
          memoExpiresAtMs = nowMs + epochMemoMs;
        }
        return epoch;
      } catch (err) {
        logValkeyWarning("cache.getEpoch", err);
        return memoEpoch ?? 1;
      }
    },

    async bumpEpoch(): Promise<number> {
      await client.setNx(epochKey, "1");
      const next = await client.incr(epochKey);
      if (epochMemoMs > 0) {
        memoEpoch = next;
        memoExpiresAtMs = Date.now() + epochMemoMs;
      } else {
        memoEpoch = null;
        memoExpiresAtMs = 0;
      }
      return next;
    },
  };
}

export interface ValkeyRateLimiterOptions {
  readonly keyPrefix?: string;
}

/**
 * Distributed fixed-window `TravelRateLimiter` backed by Valkey `INCR` + `EXPIRE` + `TTL`.
 */
export function createValkeyRateLimiter(
  client: RespClient,
  options: ValkeyRateLimiterOptions = {},
): TravelRateLimiter {
  const keyPrefix = options.keyPrefix ?? "";

  return {
    async consume(
      key: string,
      limit: number,
      windowSeconds: number,
    ): Promise<RateLimitDecision> {
      if (!Number.isInteger(limit) || limit < 1) {
        throw new RangeError("Rate limit must be an integer >= 1");
      }
      if (!Number.isInteger(windowSeconds) || windowSeconds < 1) {
        throw new RangeError("Rate limit windowSeconds must be an integer >= 1");
      }

      const prefixedKey = `${keyPrefix}ratelimit:${key}`;
      try {
        const count = await client.incr(prefixedKey);
        if (count === 1) {
          await client.expire(prefixedKey, windowSeconds);
        }

        let remainingTtl = await client.ttl(prefixedKey);
        if (remainingTtl === -1) {
          await client.expire(prefixedKey, windowSeconds);
          remainingTtl = windowSeconds;
        } else if (remainingTtl < 0) {
          remainingTtl = windowSeconds;
        }

        const allowed = count <= limit;
        return {
          allowed,
          remaining: Math.max(0, limit - count),
          retryAfterSeconds: allowed ? 0 : Math.max(1, remainingTtl),
        };
      } catch (err) {
        logValkeyWarning("ratelimit.consume", err);
        return {
          allowed: true,
          remaining: limit,
          retryAfterSeconds: 0,
        };
      }
    },
  };
}
