import { invoke } from "@tauri-apps/api/core";

export function scanMusicDirectory(directory: string): Promise<string[]> {
  return invoke<string[]>("scan_music_directory", { directory });
}
