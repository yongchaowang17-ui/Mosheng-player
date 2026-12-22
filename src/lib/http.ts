import { fetch as tauriFetch } from "@tauri-apps/plugin-http";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function isPageResource(input: RequestInfo | URL): boolean {
  if (typeof window === "undefined") return false;
  const value =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  try {
    const target = new URL(value, window.location.href);
    // Tauri may expose an opaque origin (origin === "null") for its custom
    // protocol, so compare protocol/host instead of relying on origin.
    return (
      target.protocol === window.location.protocol &&
      target.host === window.location.host
    );
  } catch {
    return false;
  }
}

export async function request(
  input: RequestInfo | URL,
  init?: RequestInit & { connectTimeout?: number },
): Promise<Response> {
  // The Rust HTTP client only accepts network URLs. Bundled frontend assets
  // must stay in the Webview, where same-origin requests work under tauri://.
  if (isTauriRuntime() && !isPageResource(input)) {
    return tauriFetch(input, init);
  }
  return fetch(input, init);
}
