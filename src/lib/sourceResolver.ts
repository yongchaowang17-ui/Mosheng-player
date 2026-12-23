import { loadLxSource, type LxSourceSpec } from "./lxSourceRuntime";

export type SourceKind = "local" | "cache" | "remote";

export type ResolveSourceOptions = {
  quality?: string;
  isRefresh?: boolean;
  timeoutMs?: number;
};

export type ResolvableTrack = {
  id: string;
  audioUrl?: string;
  cacheUrl?: string;
  remoteUrl?: string;
  sourceId?: string;
  musicInfo?: Record<string, unknown>;
};

export type SourceCandidate = {
  url: string;
  kind?: SourceKind;
  crossOrigin?: "anonymous" | null;
  expiresAt?: number;
  gainOffset?: number;
  quality?: string;
};

export type ResolvedAudioSource = SourceCandidate & {
  url: string;
  kind: SourceKind;
  crossOrigin: "anonymous" | null;
  sourceId: string;
  fromCache: boolean;
};

export interface SourceProvider {
  readonly id: string;
  readonly kind: SourceKind;
  readonly priority: number;
  resolve(
    track: ResolvableTrack,
    options: ResolveSourceOptions,
    signal: AbortSignal,
  ): Promise<SourceCandidate>;
}

export type SourceKernelEvent =
  | { type: "cacheHit"; trackId: string; sourceId: string }
  | { type: "resolved"; trackId: string; source: ResolvedAudioSource }
  | { type: "failed"; trackId: string; error: unknown };

const ALLOWED_PROTOCOLS = new Set(["http:", "https:", "file:", "blob:", "asset:", "data:", "tauri:"]);

function abortError(): DOMException {
  return new DOMException("Aborted", "AbortError");
}

function cacheKey(trackId: string, quality: string, sourceId: string): string {
  return `${trackId}:${quality}:${sourceId}`;
}

function validateUrl(url: string): void {
  if (!url.trim()) throw new Error("音源 URL 为空");
  const parsed = new URL(url, window.location.href);
  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    throw new Error(`不支持的音源协议: ${parsed.protocol}`);
  }
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<T> {
  if (timeoutMs <= 0) return promise;
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("音源解析超时")), timeoutMs);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(abortError());
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

export class LocalSourceProvider implements SourceProvider {
  readonly id = "local";
  readonly kind = "local" as const;
  readonly priority = 100;

  async resolve(track: ResolvableTrack): Promise<SourceCandidate> {
    if (!track.audioUrl) throw new Error(`没有本地音源: ${track.id}`);
    return { url: track.audioUrl, kind: "local", crossOrigin: null };
  }
}

export class CacheSourceProvider implements SourceProvider {
  readonly id = "cache";
  readonly kind = "cache" as const;
  readonly priority = 80;

  async resolve(track: ResolvableTrack): Promise<SourceCandidate> {
    if (!track.cacheUrl) throw new Error(`没有缓存音源: ${track.id}`);
    return { url: track.cacheUrl, kind: "cache", crossOrigin: null };
  }
}

export class RemoteSourceProvider implements SourceProvider {
  readonly id: string;
  readonly kind = "remote" as const;
  readonly priority: number;

  constructor(
    id: string,
    priority: number,
    private readonly fetchUrl: (
      track: ResolvableTrack,
      options: ResolveSourceOptions,
      signal: AbortSignal,
    ) => Promise<string>,
  ) {
    this.id = id;
    this.priority = priority;
  }

  async resolve(
    track: ResolvableTrack,
    options: ResolveSourceOptions,
    signal: AbortSignal,
  ): Promise<SourceCandidate> {
    const url = await this.fetchUrl(track, options, signal);
    return {
      url,
      kind: "remote",
      crossOrigin: "anonymous",
      expiresAt: Date.now() + 10 * 60 * 1000,
      quality: options.quality,
    };
  }
}

export class ScriptSourceProvider implements SourceProvider {
  readonly id: string;
  readonly kind = "remote" as const;
  readonly priority: number;

  constructor(
    private readonly spec: LxSourceSpec,
    priority: number,
  ) {
    this.id = spec.id;
    this.priority = priority;
  }

  async resolve(
    track: ResolvableTrack,
    options: ResolveSourceOptions,
  ): Promise<SourceCandidate> {
    if (!track.sourceId || !track.musicInfo) {
      throw new Error(`曲目缺少音源 ID: ${track.id}`);
    }
    const runtime = await loadLxSource(this.spec);
    const url = await runtime.requestMusicUrl(
      track.sourceId,
      track.musicInfo,
      options.quality ?? "128k",
    );
    return {
      url,
      kind: "remote",
      crossOrigin: "anonymous",
      expiresAt: Date.now() + 10 * 60 * 1000,
      quality: options.quality,
    };
  }
}

type CacheEntry = {
  source: ResolvedAudioSource;
  expiresAt: number;
};

export class SourceKernel {
  private readonly providers: SourceProvider[];
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, Promise<ResolvedAudioSource>>();
  private readonly listeners = new Set<(event: SourceKernelEvent) => void>();
  private readonly preferredRemoteByPlatform = new Map<string, string>();
  private readonly failedRemoteUntil = new Map<string, number>();

  constructor(
    providers: SourceProvider[],
    private readonly options: {
      timeoutMs?: number;
      cacheTtlMs?: number;
      now?: () => number;
    } = {},
  ) {
    this.providers = [...providers].sort((a, b) => b.priority - a.priority);
  }

  subscribe(listener: (event: SourceKernelEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: SourceKernelEvent): void {
    this.listeners.forEach((listener) => listener(event));
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }

  private normalize(provider: SourceProvider, candidate: SourceCandidate): ResolvedAudioSource {
    validateUrl(candidate.url);
    return {
      ...candidate,
      url: candidate.url,
      kind: candidate.kind ?? provider.kind,
      crossOrigin: candidate.crossOrigin ?? (provider.kind === "remote" ? "anonymous" : null),
      sourceId: provider.id,
      fromCache: false,
    };
  }

  private getCached(key: string): ResolvedAudioSource | null {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= this.now()) {
      this.cache.delete(key);
      return null;
    }
    return { ...entry.source, fromCache: true };
  }

  private setCached(key: string, source: ResolvedAudioSource): void {
    const ttl = this.options.cacheTtlMs ?? 10 * 60 * 1000;
    const expiresAt = source.expiresAt ?? this.now() + ttl;
    if (expiresAt > this.now()) {
      this.cache.set(key, { source, expiresAt });
    }
  }

  async resolve(
    track: ResolvableTrack,
    options: ResolveSourceOptions = {},
    signal: AbortSignal = new AbortController().signal,
  ): Promise<ResolvedAudioSource> {
    const quality = options.quality ?? "default";
    const key = cacheKey(track.id, quality, this.providers.map((provider) => provider.id).join("|"));

    if (!options.isRefresh) {
      const cached = this.getCached(key);
      if (cached) {
        this.emit({ type: "cacheHit", trackId: track.id, sourceId: cached.sourceId });
        return cached;
      }
    }

    const existing = this.inFlight.get(key);
    if (existing && !options.isRefresh) return existing;

    const controller = new AbortController();
    const onAbort = () => controller.abort(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });

    const task = this.resolveUncached(track, options, controller.signal, quality, key)
      .finally(() => {
        signal.removeEventListener("abort", onAbort);
        this.inFlight.delete(key);
      });
    this.inFlight.set(key, task);
    return task;
  }

  private orderedProviders(track: ResolvableTrack): SourceProvider[] {
    const platformKey = track.sourceId ?? "default";
    const preferredId = this.preferredRemoteByPlatform.get(platformKey);
    const now = this.now();
    return [...this.providers].sort((a, b) => {
      if (a.kind !== "remote" || b.kind !== "remote") {
        return b.priority - a.priority;
      }
      const aPreferred = a.id === preferredId ? 1 : 0;
      const bPreferred = b.id === preferredId ? 1 : 0;
      if (aPreferred !== bPreferred) return bPreferred - aPreferred;
      const aFailed = (this.failedRemoteUntil.get(`${platformKey}:${a.id}`) ?? 0) > now ? 1 : 0;
      const bFailed = (this.failedRemoteUntil.get(`${platformKey}:${b.id}`) ?? 0) > now ? 1 : 0;
      if (aFailed !== bFailed) return aFailed - bFailed;
      return b.priority - a.priority;
    });
  }

  private async resolveUncached(
    track: ResolvableTrack,
    options: ResolveSourceOptions,
    signal: AbortSignal,
    quality: string,
    key: string,
  ): Promise<ResolvedAudioSource> {
    const errors: unknown[] = [];
    const timeoutMs = options.timeoutMs ?? this.options.timeoutMs ?? 8000;
    const platformKey = track.sourceId ?? "default";

    for (const provider of this.orderedProviders(track)) {
      if (signal.aborted) throw abortError();
      try {
        const candidate = await withTimeout(
          provider.resolve(track, { ...options, quality }, signal),
          timeoutMs,
          signal,
        );
        const source = this.normalize(provider, candidate);
        if (provider.kind === "remote") {
          this.preferredRemoteByPlatform.set(platformKey, provider.id);
          this.failedRemoteUntil.delete(`${platformKey}:${provider.id}`);
        }
        this.setCached(key, source);
        this.emit({ type: "resolved", trackId: track.id, source });
        return source;
      } catch (error) {
        if (signal.aborted) throw abortError();
        if (provider.kind === "remote") {
          // 最近失败的音源降权 90 秒，避免每次切歌重复卡在失效源上
          this.failedRemoteUntil.set(`${platformKey}:${provider.id}`, this.now() + 90_000);
          if (this.preferredRemoteByPlatform.get(platformKey) === provider.id) {
            this.preferredRemoteByPlatform.delete(platformKey);
          }
        }
        errors.push(error);
      }
    }

    const details = errors
      .map((error) => (error instanceof Error ? error.message : String(error)))
      .filter(Boolean)
      .join("；");
    const error = new AggregateError(
      errors,
      `所有音源均失败: ${track.id}${details ? `（${details}）` : ""}`,
    );
    this.emit({ type: "failed", trackId: track.id, error });
    throw error;
  }

  invalidate(trackId?: string): void {
    if (!trackId) {
      this.cache.clear();
      return;
    }
    for (const key of this.cache.keys()) {
      if (key.startsWith(`${trackId}:`)) this.cache.delete(key);
    }
  }
}
