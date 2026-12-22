import { isTauriRuntime, request } from "./http";
import MD5 from "crypto-js/md5";

export type SearchResult = {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: string;
  durationSeconds: number;
  source: string;
  sourceId: string;
  artistId?: string;
  imageUrl?: string;
  musicInfo: Record<string, unknown>;
};

export interface SearchProvider {
  readonly id: string;
  readonly priority: number;
  search(query: string, signal: AbortSignal, page?: number): Promise<SearchResult[]>;
}

function formatDuration(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
}

function normalizeKuwoImage(raw: unknown): string | undefined {
  const value = String(raw ?? "").trim();
  if (!value) return undefined;
  if (/^https?:\/\//i.test(value)) return value.replace(/^http:\/\//i, "https://");
  if (value.startsWith("//")) return `https:${value}`;
  if (value.startsWith("/")) return `https://img2.kuwo.cn${value}`;
  // 酷我短路径通常是 "120/s3s94/..."（专辑封面）或 "324/s4s75/..."（MV 封面）
  const upgraded = value.replace(/^120\//, "500/");
  return `https://img2.kuwo.cn/star/albumcover/${upgraded}`;
}

function normalizeKugouImage(raw: unknown): string | undefined {
  const value = String(raw ?? "").trim();
  if (!value) return undefined;
  const sized = value.replace("{size}", "400").replace(/^http:\/\//i, "https://");
  return sized.startsWith("//") ? `https:${sized}` : sized;
}

function normalizeMiguUrl(raw: unknown): string | undefined {
  const value = String(raw ?? "").trim();
  if (!value) return undefined;
  if (/^https?:\/\//i.test(value)) return value.replace(/^http:\/\//i, "https://");
  if (value.startsWith("//")) return `https:${value}`;
  if (value.startsWith("/")) return `https://d.musicapp.migu.cn${value}`;
  return `https://d.musicapp.migu.cn/${value}`;
}

function normalizeMiguImage(raw: unknown): string | undefined {
  return normalizeMiguUrl(raw);
}

async function readJson(response: Response): Promise<any> {
  if (!response.ok) throw new Error(`搜索接口返回 ${response.status}`);
  return response.json();
}

export class KuwoSearchProvider implements SearchProvider {
  readonly id = "kw";
  readonly priority = 100;

  async search(query: string, signal: AbortSignal, page = 1): Promise<SearchResult[]> {
    const baseUrl = isTauriRuntime()
      ? "https://search.kuwo.cn"
      : `${window.location.origin}/__proxy/kuwo`;
    const url = new URL(`${baseUrl}/r.s`);
    url.searchParams.set("client", "kt");
    url.searchParams.set("all", query);
    url.searchParams.set("pn", String(Math.max(0, page - 1)));
    url.searchParams.set("rn", "50");
    url.searchParams.set("uid", "794762570");
    url.searchParams.set("ver", "kwplayer_ar_9.2.2.1");
    url.searchParams.set("vipver", "1");
    url.searchParams.set("show_copyright_off", "1");
    url.searchParams.set("newver", "1");
    url.searchParams.set("ft", "music");
    url.searchParams.set("cluster", "0");
    url.searchParams.set("strategy", "2012");
    url.searchParams.set("encoding", "utf8");
    url.searchParams.set("rformat", "json");
    url.searchParams.set("vermerge", "1");
    url.searchParams.set("mobi", "1");
    url.searchParams.set("issubtitle", "1");

    const data = await readJson(await request(url, { signal }));
    const list = Array.isArray(data?.abslist) ? data.abslist : [];
    return list.map((item: any): SearchResult => {
      const durationSeconds = Number(item.DURATION) || 0;
      const id = String(item.MUSICRID ?? item.MUSIC_ID ?? `${item.SONGNAME}-${item.ARTIST}`);
      return {
        id: `kw:${id}`,
        title: String(item.SONGNAME ?? item.NAME ?? ""),
        artist: String(item.ARTIST ?? item.FARTIST ?? ""),
        album: String(item.ALBUM ?? ""),
        duration: formatDuration(durationSeconds),
        durationSeconds,
        source: "酷我音乐",
        sourceId: "kw",
        artistId: String(item.ARTISTID ?? ""),
        imageUrl: normalizeKuwoImage(
          item.hts_MVPIC ?? item.MVPIC ?? item.web_albumpic_short,
        ),
        musicInfo: {
          songmid: id.replace(/^MUSIC_/, ""),
          albumId: String(item.ALBUMID ?? ""),
        },
      };
    });
  }
}

export class KugouSearchProvider implements SearchProvider {
  readonly id = "kg";
  readonly priority = 90;

  async search(query: string, signal: AbortSignal, page = 1): Promise<SearchResult[]> {
    const baseUrl = isTauriRuntime()
      ? "https://songsearch.kugou.com"
      : `${window.location.origin}/__proxy/kugou`;
    const url = new URL(`${baseUrl}/song_search_v2`);
    url.searchParams.set("platform", "AndroidFilter");
    url.searchParams.set("iscorrection", "1");
    url.searchParams.set("keyword", query);
    url.searchParams.set("hifiquality", "0");
    url.searchParams.set("pagesize", "50");
    url.searchParams.set("PrivilegeFilter", "0");
    url.searchParams.set("page", String(page));

    const data = await readJson(await request(url, { signal }));
    const list = Array.isArray(data?.data?.lists) ? data.data.lists : [];
    return list.map((item: any): SearchResult => {
      const durationSeconds = Number(item.Duration) || 0;
      const id = String(item.FileHash ?? item.SongID ?? item.ID);
      return {
        id: `kg:${id}`,
        title: String(item.SongName ?? item.OriSongName ?? ""),
        artist: String(item.SingerName ?? ""),
        album: String(item.AlbumName ?? ""),
        duration: formatDuration(durationSeconds),
        durationSeconds,
        source: "酷狗音乐",
        sourceId: "kg",
        artistId: String(item.SingerId?.[0] ?? ""),
        imageUrl: normalizeKugouImage(
          item.Image ?? item.AlbumImage ?? item.trans_param?.union_cover,
        ),
        musicInfo: {
          hash: id,
          albumId: String(item.AlbumID ?? ""),
          duration: durationSeconds,
        },
      };
    });
  }
}

export class QqSearchProvider implements SearchProvider {
  readonly id = "tx";
  readonly priority = 80;

  async search(query: string, signal: AbortSignal, page = 1): Promise<SearchResult[]> {
    const baseUrl = isTauriRuntime()
      ? "https://c.y.qq.com"
      : `${window.location.origin}/__proxy/qq`;
    const url = new URL(`${baseUrl}/soso/fcgi-bin/client_search_cp`);
    url.searchParams.set("w", query);
    url.searchParams.set("p", String(page));
    url.searchParams.set("n", "50");
    url.searchParams.set("format", "json");

    const data = await readJson(await request(url, { signal }));
    const list = Array.isArray(data?.data?.song?.list) ? data.data.song.list : [];
    return list.map((item: any): SearchResult => {
      const durationSeconds = Number(item.interval) || 0;
      const id = String(item.songmid ?? item.songid ?? `${item.songname}-${item.singer?.[0]?.name ?? ""}`);
      const albumMid = String(item.albummid ?? "");
      return {
        id: `tx:${id}`,
        title: String(item.songname ?? ""),
        artist: Array.isArray(item.singer) ? item.singer.map((singer: any) => singer.name).filter(Boolean).join("/") : "",
        album: String(item.albumname ?? ""),
        duration: formatDuration(durationSeconds),
        durationSeconds,
        source: "QQ 音乐",
        sourceId: "tx",
        artistId: String(item.singer?.[0]?.id ?? ""),
        imageUrl: albumMid ? `https://y.gtimg.cn/music/photo_new/T002R500x500M000${albumMid}.jpg` : undefined,
        musicInfo: {
          songmid: id,
          strMediaMid: String(item.media_mid ?? ""),
          albumId: String(item.albumid ?? ""),
        },
      };
    });
  }
}

export class NeteaseSearchProvider implements SearchProvider {
  readonly id = "wy";
  readonly priority = 70;

  async search(query: string, signal: AbortSignal, page = 1): Promise<SearchResult[]> {
    const baseUrl = isTauriRuntime()
      ? "https://music.163.com"
      : `${window.location.origin}/__proxy/wy`;
    const url = new URL(`${baseUrl}/api/cloudsearch/pc`);
    url.searchParams.set("s", query);
    url.searchParams.set("type", "1");
    url.searchParams.set("limit", "50");
    url.searchParams.set("offset", String((page - 1) * 50));

    const headers = isTauriRuntime()
      ? { "User-Agent": "Mozilla/5.0", Referer: "https://music.163.com/" }
      : undefined;
    const data = await readJson(await request(url, { signal, headers }));
    const list = Array.isArray(data?.result?.songs) ? data.result.songs : [];
    return list.map((item: any): SearchResult => {
      const rawDuration = Number(item.dt ?? item.duration) || 0;
      const durationSeconds = Math.floor(rawDuration / 1000);
      const artists = Array.isArray(item.ar)
        ? item.ar
        : Array.isArray(item.artists)
          ? item.artists
          : [];
      const album = item.al ?? item.album ?? {};
      const id = String(item.id ?? `${item.name}-${artists[0]?.name ?? ""}`);
      const picUrl = String(album?.picUrl ?? "").replace(/^http:\/\//i, "https://");
      return {
        id: `wy:${id}`,
        title: String(item.name ?? ""),
        artist: artists.map((artist: any) => artist.name).filter(Boolean).join("/"),
        album: String(album?.name ?? ""),
        duration: formatDuration(durationSeconds),
        durationSeconds,
        source: "网易云音乐",
        sourceId: "wy",
        artistId: String(artists[0]?.id ?? ""),
        imageUrl: picUrl || undefined,
        musicInfo: {
          songmid: id,
        },
      };
    });
  }
}

export class MiguSearchProvider implements SearchProvider {
  readonly id = "mg";
  readonly priority = 60;

  async search(query: string, signal: AbortSignal, page = 1): Promise<SearchResult[]> {
    const baseUrl = isTauriRuntime()
      ? "https://jadeite.migu.cn"
      : `${window.location.origin}/__proxy/mg`;
    const url = new URL(`${baseUrl}/music_search/v3/search/searchAll`);
    url.searchParams.set("isCorrect", "0");
    url.searchParams.set("isCopyright", "1");
    url.searchParams.set(
      "searchSwitch",
      '{"song":1,"album":0,"singer":0,"tagSong":1,"mvSong":0,"bestShow":1,"songlist":0,"lyricSong":0}',
    );
    url.searchParams.set("pageSize", "50");
    url.searchParams.set("text", query);
    url.searchParams.set("pageNo", String(page));
    url.searchParams.set("sort", "0");
    url.searchParams.set("sid", "USS");

    const time = Date.now().toString();
    const deviceId = "963B7AA0D21511ED807EE5846EC87D20";
    const sign = MD5(
      `${query}6cdc72a439cef99a3418d2a78aa28c73yyapp2d16148780a1dcc7408e06336b98cfd50${deviceId}${time}`,
    ).toString();
    const headers = isTauriRuntime()
      ? {
          uiVersion: "A_music_3.6.1",
          deviceId,
          timestamp: time,
          sign,
          channel: "0146921",
          "User-Agent": "Mozilla/5.0",
        }
      : undefined;

    const data = await readJson(await request(url, { signal, headers }));
    const resultList =
      data?.songResultData?.resultList ??
      data?.result?.songResultData?.resultList ??
      [];
    const list = resultList.flat?.() ?? [];
    const seen = new Set<string>();
    return list
      .filter((item: any) => {
        const id = String(item?.songId ?? "");
        if (!id || seen.has(id)) return false;
        seen.add(id);
        return true;
      })
      .map((item: any): SearchResult => {
        const durationSeconds = Math.floor((Number(item.duration) || 0) / 1000);
        const id = String(item.songId);
        const singers = Array.isArray(item.singerList)
          ? item.singerList.map((singer: any) => singer.name ?? singer).filter(Boolean)
          : [];
        const rawImage = String(item.img3 ?? item.img2 ?? item.img1 ?? "").trim();
        return {
          id: `mg:${id}`,
          title: String(item.songName ?? item.name ?? ""),
          artist: singers.join("/"),
          album: String(item.album ?? ""),
          duration: formatDuration(durationSeconds),
          durationSeconds,
          source: "咪咕音乐",
          sourceId: "mg",
          artistId: String(item.singerList?.[0]?.id ?? ""),
          imageUrl: normalizeMiguImage(rawImage),
          musicInfo: {
            songmid: id,
            copyrightId: String(item.copyrightId ?? ""),
            albumId: String(item.albumId ?? ""),
            lrcUrl: normalizeMiguUrl(item.lrcUrl ?? item.mrcUrl ?? item.trcUrl),
          },
        };
      });
  }
}

export class SearchKernel {
  private readonly providers: SearchProvider[];
  private readonly cache = new Map<string, SearchResult[]>();
  private readonly inFlight = new Map<string, Promise<SearchResult[]>>();

  constructor(
    providers: SearchProvider[] = [
      new KuwoSearchProvider(),
      new KugouSearchProvider(),
      new QqSearchProvider(),
      new NeteaseSearchProvider(),
      new MiguSearchProvider(),
    ],
  ) {
    this.providers = [...providers].sort((a, b) => b.priority - a.priority);
  }

  async search(query: string, signal: AbortSignal, timeoutMs = 8000): Promise<SearchResult[]> {
    const key = query.trim().toLowerCase();
    if (!key) return [];
    const cached = this.cache.get(key);
    if (cached) return cached;

    const existing = this.inFlight.get(key);
    if (existing) return existing;

    const task = this.resolve(query, signal, timeoutMs)
      .then((results) => {
        this.cache.set(key, results);
        return results;
      })
      .finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, task);
    return task;
  }

  private async resolve(query: string, signal: AbortSignal, timeoutMs: number): Promise<SearchResult[]> {
    const errors: unknown[] = [];
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    const settled = await Promise.allSettled(
      this.providers.map(async (provider) => {
        const timeout = new Promise<never>((_, reject) => {
          const timer = window.setTimeout(() => reject(new Error("搜索超时")), timeoutMs);
          signal.addEventListener(
            "abort",
            () => {
              window.clearTimeout(timer);
              reject(new DOMException("Aborted", "AbortError"));
            },
            { once: true },
          );
        });
        return Promise.race([provider.search(query, signal), timeout]);
      }),
    );

    const seen = new Set<string>();
    const results: SearchResult[] = [];
    for (const item of settled) {
      if (item.status === "fulfilled") {
        for (const result of item.value) {
          if (!seen.has(result.id)) {
            seen.add(result.id);
            results.push(result);
          }
        }
      } else if (!signal.aborted) {
        errors.push(item.reason);
      }
    }
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    if (!results.length && errors.length) throw new AggregateError(errors, "所有搜索源均失败");
    return results;
  }

  invalidate(): void {
    this.cache.clear();
  }
}
