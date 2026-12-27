import CryptoJS from "crypto-js";
import AES from "crypto-js/aes";
import ECB from "crypto-js/mode-ecb";
import Pkcs7 from "crypto-js/pad-pkcs7";
import MD5 from "crypto-js/md5";
import Base64 from "crypto-js/enc-base64";
import Hex from "crypto-js/enc-hex";
import Utf8 from "crypto-js/enc-utf8";
import { request as httpRequest } from "./http";

export type LxScriptInfo = {
  name: string;
  description: string;
  version: string;
  author: string;
  homepage: string;
};

export type LxSourceSpec = {
  id: string;
  name: string;
  script?: string;
  scriptUrl?: string;
};

const runtimeLoads = new Map<string, Promise<LxSourceRuntime>>();

type LxRequestOptions = {
  method?: string;
  timeout?: number;
  response_timeout?: number;
  headers?: Record<string, string>;
  body?: unknown;
  form?: Record<string, unknown>;
  formData?: FormData;
};

type LxResponse = {
  statusCode: number;
  statusMessage: string;
  headers: Record<string, string>;
  bytes: number;
  raw: string;
  body: unknown;
};

type LxRequestHandler = (params: {
  source: string;
  action: string;
  info: Record<string, unknown>;
}) => Promise<unknown>;

const EVENT_NAMES = {
  request: "request",
  inited: "inited",
  updateAlert: "updateAlert",
} as const;

export function parseLxScriptInfo(script: string): LxScriptInfo {
  const header = /^\/\*[\s\S]*?\*\//.exec(script)?.[0] ?? "";
  const read = (key: string) =>
    new RegExp(`^\\s*\\*\\s*@${key}\\s+(.+)$`, "m")
      .exec(header)?.[1]
      .trim() ?? "";

  return {
    name: read("name") || "未命名音源",
    description: read("description"),
    version: read("version"),
    author: read("author"),
    homepage: read("homepage"),
  };
}

function toUint8Array(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (Array.isArray(value)) return Uint8Array.from(value);
  if (typeof value === "string") return new TextEncoder().encode(value);
  return new Uint8Array();
}

function wordArrayToBytes(wordArray: CryptoJS.lib.WordArray): Uint8Array {
  const words = wordArray.words;
  const bytes = new Uint8Array(wordArray.sigBytes);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = (words[index >> 2] >>> (24 - (index % 4) * 8)) & 0xff;
  }
  return bytes;
}

function bytesToWordArray(value: unknown): CryptoJS.lib.WordArray {
  const bytes = toUint8Array(value);
  const words: number[] = [];
  for (let index = 0; index < bytes.length; index += 1) {
    words[index >> 2] =
      (words[index >> 2] ?? 0) | (bytes[index] << (24 - (index % 4) * 8));
  }
  return CryptoJS.lib.WordArray.create(words, bytes.length);
}

function decodeBuffer(value: unknown, format?: string): string {
  const bytes = toUint8Array(value);
  if (format === "hex") return Hex.stringify(bytesToWordArray(bytes));
  if (format === "base64") return Base64.stringify(bytesToWordArray(bytes));
  return Utf8.stringify(bytesToWordArray(bytes));
}

function encodeBuffer(value: string, format?: string): Uint8Array {
  if (format === "hex") return wordArrayToBytes(Hex.parse(value));
  if (format === "base64") return wordArrayToBytes(Base64.parse(value));
  return wordArrayToBytes(Utf8.parse(value));
}

function buildBody(options: LxRequestOptions): BodyInit | undefined {
  if (options.body != null) {
    if (typeof options.body === "string") return options.body;
    if (options.body instanceof Uint8Array) return options.body as BodyInit;
    if (options.body instanceof ArrayBuffer) return options.body;
    return JSON.stringify(options.body);
  }
  if (options.form) return new URLSearchParams(
    Object.entries(options.form).map(([key, value]) => [key, String(value)]),
  ).toString();
  if (options.formData) return options.formData;
  return undefined;
}

function hashScript(script: string): string {
  let hash = 2166136261;
  for (let i = 0; i < script.length; i += 1) {
    hash ^= script.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${script.length}:${(hash >>> 0).toString(36)}`;
}

function createScopedGlobal(host: unknown): typeof globalThis {
  const scoped: typeof globalThis = new Proxy(globalThis, {
    get(target, prop) {
      if (prop === "lx") return host;
      if (prop === "globalThis") return scoped;
      const value = Reflect.get(target, prop, target);
      // 仅对无 prototype 的原生宿主方法（如 setTimeout / fetch / atob）绑定 target，
      // 保留构造器与内置对象（Object / Promise / URL / Uint8Array 等）的静态属性与原型链。
      if (typeof value === "function" && !("prototype" in value)) {
        return value.bind(target);
      }
      return value;
    },
    has(target, prop) {
      if (prop === "lx") return true;
      return Reflect.has(target, prop);
    },
  });
  return scoped;
}

export async function loadLxSource(spec: LxSourceSpec): Promise<LxSourceRuntime> {
  if (!spec.script && !spec.scriptUrl) throw new Error("音源脚本地址为空");
  const cacheKey = `${spec.id}:${spec.scriptUrl ?? `inline:${hashScript(spec.script ?? "")}`}`;
  const cached = runtimeLoads.get(cacheKey);
  if (cached) return cached;

  const task = (async () => {
    let script: string;
    try {
      script = spec.script ?? await loadScriptText(spec.scriptUrl!);
    } catch (error) {
      throw new Error(
        `音源脚本加载失败（${spec.name || spec.id}）: ${errorMessage(error)}`,
        { cause: error },
      );
    }

    const runtime = new LxSourceRuntime(spec, script);
    try {
      await runtime.initialize();
      return runtime;
    } catch (error) {
      throw new Error(
        `音源脚本初始化失败（${runtime.info.name || spec.name || spec.id}）: ${errorMessage(error)}`,
        { cause: error },
      );
    }
  })();

  runtimeLoads.set(cacheKey, task);
  try {
    return await task;
  } catch (error) {
    runtimeLoads.delete(cacheKey);
    throw error;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function loadScriptText(scriptUrl: string): Promise<string> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await httpRequest(scriptUrl, { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const script = await response.text();
    if (!script.trim()) throw new Error("脚本内容为空");
    return script;
  } catch (error) {
    if (controller.signal.aborted) throw new Error("请求超时（10 秒）");
    throw error;
  } finally {
    window.clearTimeout(timer);
  }
}

export class LxSourceRuntime {
  readonly info: LxScriptInfo;
  readonly sources: Record<string, Record<string, unknown>> = {};
  private requestHandler: LxRequestHandler | null = null;
  private initialized = false;
  private readyResolvers: Array<() => void> = [];

  constructor(
    private readonly spec: LxSourceSpec,
    readonly script: string,
  ) {
    this.info = parseLxScriptInfo(script);
  }

  private notifyHandlerRegistered(): void {
    if (!this.readyResolvers.length) return;
    const resolvers = this.readyResolvers.splice(0, this.readyResolvers.length);
    for (const resolve of resolvers) resolve();
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;
    const host = this.createHost();
    const scopedGlobal = createScopedGlobal(host);
    // 将专属 host 注入脚本的词法作用域（lx 与 globalThis），避免多脚本并发初始化踩踏全局，
    // 并确保脚本在后续异步回调（如 musicUrl 内访问 globalThis.lx.utils）时始终有效。
    const execute = new Function("lx", "globalThis", this.script);
    execute(host, scopedGlobal);

    if (!this.requestHandler) {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 3000);
        this.readyResolvers.push(() => {
          window.clearTimeout(timer);
          resolve();
        });
      });
    }
    if (!this.requestHandler) {
      throw new Error("音源未注册 request 处理器，请确认脚本已调用 lx.on()");
    }
    this.initialized = true;
  }

  async requestMusicUrl(
    source: string,
    musicInfo: Record<string, unknown>,
    quality: string,
    signal?: AbortSignal,
  ): Promise<string> {
    if (!this.requestHandler) throw new Error("音源尚未初始化");
    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    const callPromise = this.requestHandler({
      source,
      action: "musicUrl",
      info: { musicInfo, type: quality },
    });
    const result = signal
      ? await new Promise<unknown>((resolve, reject) => {
          const onAbort = () => reject(new DOMException("Aborted", "AbortError"));
          signal.addEventListener("abort", onAbort, { once: true });
          callPromise.then(
            (value) => {
              signal.removeEventListener("abort", onAbort);
              resolve(value);
            },
            (error) => {
              signal.removeEventListener("abort", onAbort);
              reject(error);
            },
          );
        })
      : await callPromise;
    if (typeof result !== "string" || !/^https?:\/\//.test(result)) {
      throw new Error("音源未返回有效的播放 URL");
    }
    return result;
  }

  private createHost() {
    const runtime = this;
    return {
      EVENT_NAMES,
      version: "2.0.0",
      env: "desktop",
      currentScriptInfo: {
        ...this.info,
        rawScript: this.script,
      },
      utils: {
        buffer: {
          from: (value: unknown, format?: string) => encodeBuffer(
            typeof value === "string" ? value : decodeBuffer(value),
            format,
          ),
          bufToString: (value: unknown, format?: string) => decodeBuffer(value, format),
        },
        crypto: {
          md5: (value: string) => MD5(value).toString(),
          aesEncrypt: (value: unknown, mode: string, key: unknown, iv?: unknown) => {
            const keyWords = bytesToWordArray(key);
            const ivWords = iv == null ? undefined : bytesToWordArray(iv);
            const encrypted = AES.encrypt(bytesToWordArray(value), keyWords, {
              mode: mode.includes("ecb") ? ECB : CryptoJS.mode.CBC,
              padding: Pkcs7,
              iv: ivWords,
            });
            return wordArrayToBytes(encrypted.ciphertext);
          },
          randomBytes: (size: number) => {
            const bytes = new Uint8Array(size);
            crypto.getRandomValues(bytes);
            return bytes;
          },
          rsaEncrypt: () => {
            throw new Error("当前宿主未提供 RSA 加密");
          },
        },
      },
      request(
        url: string,
        options: LxRequestOptions,
        callback: (error: Error | null, response?: LxResponse | null, body?: unknown) => void,
      ) {
        const controller = new AbortController();
        const timeout = options.response_timeout ?? options.timeout ?? 10_000;
        const timer = window.setTimeout(() => controller.abort(), Math.min(timeout, 12_000));
        void httpRequest(url, {
          method: (options.method ?? "get").toUpperCase(),
          headers: options.headers,
          body: buildBody(options),
          signal: controller.signal,
        })
          .then(async (response) => {
            const raw = await response.text();
            let body: unknown = raw;
            try {
              body = JSON.parse(raw);
            } catch {
              // Keep text responses as-is.
            }
            const headers: Record<string, string> = {};
            response.headers.forEach((value, key) => {
              headers[key.toLowerCase()] = value;
            });
            const result: LxResponse = {
              statusCode: response.status,
              statusMessage: response.statusText,
              headers,
              bytes: raw.length,
              raw,
              body,
            };
            callback(null, result, body);
          })
          .catch((error: unknown) => {
            callback(error instanceof Error ? error : new Error(String(error)), null, null);
          })
          .finally(() => window.clearTimeout(timer));
        return () => controller.abort();
      },
      on(eventName: string, handler: LxRequestHandler) {
        if (eventName !== EVENT_NAMES.request) {
          return Promise.reject(new Error(`不支持的事件: ${eventName}`));
        }
        runtime.requestHandler = handler;
        runtime.notifyHandlerRegistered();
        return Promise.resolve();
      },
      send(eventName: string, data: Record<string, unknown>) {
        if (eventName === EVENT_NAMES.inited) {
          const sources = (data.sources ?? {}) as Record<string, Record<string, unknown>>;
          Object.assign(runtime.sources, sources);
          return Promise.resolve();
        }
        if (eventName === EVENT_NAMES.updateAlert) return Promise.resolve();
        return Promise.reject(new Error(`不支持的事件: ${eventName}`));
      },
    };
  }
}
