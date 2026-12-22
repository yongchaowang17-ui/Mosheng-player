import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import httpProxy from "http-proxy";
import https from "node:https";
import { createHash } from "node:crypto";
import type { ServerResponse } from "node:http";

function miguProxyPlugin() {
  return {
    name: "mosheng-migu-proxy",
    configureServer(server: import("vite").ViteDevServer) {
      server.middlewares.use("/__proxy/mg", (req, res) => {
        try {
          const requestUrl = new URL(req.url ?? "/", "http://localhost");
          const path = requestUrl.pathname.replace(/^\/__proxy\/mg/, "");
          const text = requestUrl.searchParams.get("text") ?? "";
          const time = Date.now().toString();
          const deviceId = "963B7AA0D21511ED807EE5846EC87D20";
          const sign = createHash("md5")
            .update(
              `${text}6cdc72a439cef99a3418d2a78aa28c73yyapp2d16148780a1dcc7408e06336b98cfd50${deviceId}${time}`,
            )
            .digest("hex");
          const target = new URL(`https://jadeite.migu.cn${path}${requestUrl.search}`);
          const upstream = https.get(
            target,
            {
              headers: {
                uiVersion: "A_music_3.6.1",
                deviceId,
                timestamp: time,
                sign,
                channel: "0146921",
                "User-Agent": "Mozilla/5.0",
              },
            },
            (response) => {
              res.writeHead(response.statusCode ?? 502, response.headers as Record<string, string | string[] | number | undefined>);
              response.pipe(res);
            },
          );
          upstream.on("error", () => {
            if (!res.headersSent) res.writeHead(502);
            res.end("Migu proxy error");
          });
        } catch {
          res.writeHead(400);
          res.end("Invalid Migu target");
        }
      });
    },
  };
}

function lyricProxyPlugin() {
  return {
    name: "mosheng-lyric-proxy",
    configureServer(server: import("vite").ViteDevServer) {
      server.middlewares.use("/__proxy/kuwo-lyric", (req, res) => {
        try {
          const requestUrl = new URL(req.url ?? "/", "http://localhost");
          const target = new URL(`https://m.kuwo.cn${requestUrl.pathname}${requestUrl.search}`);
          const upstream = https.get(
            target,
            { headers: { "User-Agent": "node", "Accept-Encoding": "identity" } },
            (response) => {
            res.writeHead(response.statusCode ?? 502, response.headers as Record<string, string | string[] | number | undefined>);
            response.pipe(res);
            },
          );
          upstream.on("error", () => {
            if (!res.headersSent) res.writeHead(502);
            res.end("Lyric proxy error");
          });
        } catch {
          res.writeHead(400);
          res.end("Invalid lyric target");
        }
      });
    },
  };
}

function audioProxyPlugin() {
  const proxy = httpProxy.createProxyServer({});
  proxy.on("error", (_error, _req, rawRes) => {
    const res = rawRes as ServerResponse;
    if (!res.headersSent) {
      res.writeHead(502, { "Content-Type": "text/plain; charset=utf-8" });
    }
    res.end("Audio proxy error");
  });

  return {
    name: "mosheng-audio-proxy",
    configureServer(server: import("vite").ViteDevServer) {
      server.middlewares.use("/__proxy/audio", (req, res) => {
        try {
          const requestUrl = new URL(req.url ?? "/", "http://localhost");
          const targetValue = requestUrl.searchParams.get("target");
          if (!targetValue) {
            res.writeHead(400).end("Missing target");
            return;
          }
          const target = new URL(targetValue);
          if (!["http:", "https:"].includes(target.protocol)) {
            res.writeHead(400).end("Unsupported protocol");
            return;
          }
          req.url = `${target.pathname}${target.search}`;
          proxy.web(req, res, { target: target.origin, changeOrigin: true });
        } catch {
          res.writeHead(400).end("Invalid audio target");
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), lyricProxyPlugin(), miguProxyPlugin(), audioProxyPlugin()],
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/__proxy/kuwo": {
        target: "https://search.kuwo.cn",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/__proxy\/kuwo/, ""),
      },
      "/__proxy/kugou": {
        target: "https://songsearch.kugou.com",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/__proxy\/kugou/, ""),
      },
      "/__proxy/kugou-krc": {
        target: "https://krcs.kugou.com",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/__proxy\/kugou-krc/, ""),
      },
      "/__proxy/kugou-lyric": {
        target: "https://lyrics.kugou.com",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/__proxy\/kugou-lyric/, ""),
      },
      "/__proxy/qq": {
        target: "https://c.y.qq.com",
        changeOrigin: true,
        headers: { Referer: "https://y.qq.com/" },
        rewrite: (path) => path.replace(/^\/__proxy\/qq/, ""),
      },
      "/__proxy/wy": {
        target: "https://music.163.com",
        changeOrigin: true,
        headers: { Referer: "https://music.163.com/" },
        rewrite: (path) => path.replace(/^\/__proxy\/wy/, ""),
      },
    },
  },
});
