# 墨声 Mosheng 架构与命令指南

## 架构

墨声基于 **Tauri 2 + React 19 + TypeScript + Tailwind CSS v4 + Rust**，支持 macOS、Windows、Linux 与 Android。

- **前端壳与状态**：`src/main.tsx`（入口）、`src/App.tsx`（视图切换与全局快捷键）、`src/state/player.tsx`（全局播放状态与队列）。
- **原生音频内核**：`src/lib/audioEngine.ts`
  - 全端 Tauri（macOS / Windows / Linux / Android）：`TauriAudioEngine` → Rust 原生引擎（`src-tauri/src/player/`：`symphonia` 解码、`hls.rs`、`cpal/oboe` 懒初始化输出与 DSP），内置资源经 `player_load_asset` 零拷贝读取；纯 Web 预览回退 `BrowserAudioEngine`。
- **音源、搜索与偏好**：
  - `src/lib/lxSourceRuntime.ts`、`src/lib/sourceResolver.ts`：LX 兼容脚本加载与多源回退解析（`plugins/*.js` 独立于安装包）。
  - `src/lib/searchKernel.ts`、`src/lib/lyrics.ts`：网易（默认）/ QQ / 酷狗 / 酷我 / 咪咕搜索、封面与歌词解析。
  - `src/lib/playbackPrefs.ts`、`src/lib/listeningStats.ts`、`src/lib/downloader.ts`：音质偏好、累计听歌统计与音乐下载。
- **界面模块**：
  - `src/components/`：侧边栏与移动端随专辑变色液态玻璃导航栏（`Sidebar.tsx`）、胶囊迷你播放条（`FloatingPlayer.tsx`）、全局搜索（`GlobalSearch.tsx`）、提示条（`Toast.tsx`）。
  - `src/features/`：`home`、`library`（含 `ProfileView` 我的页）、`player`（`FlowView`、`LyricsPanel`、`EqualizerPanel`）、`settings`（`AppearancePanel`、`SourceManager`、`CachePanel`、`AboutPanel`）。
  - 响应式断点 `768px`：桌面端左侧栏，移动端液态玻璃双胶囊底栏与圆角抽屉。
- **Tauri 后端与构建**：
  - `src-tauri/src/commands/player.rs`：`player_load`、`player_load_asset`、`player_load_bytes` 与播放控制命令。
  - `src-tauri/src/lib.rs`：`download_track_to_music`、`get_storage_usage`、`clear_app_cache`。
  - `src-tauri/build.rs`：Android 目标注入 16KB 页对齐与 C++ ABI 静态链接（`-static-libstdc++`、`c++_static`、`c++abi`）。
  - `.github/workflows/release.yml`：Windows / Linux / Android 自动构建、图标同步、16KB 与符号校验及 Release 发布。

## 命令

### 日常开发

```bash
pnpm install
pnpm dev          # Web 开发与 UI 验证：http://localhost:5173/
pnpm tauri dev    # 启动桌面端调试窗口
```

除非明确要求构建或打包，否则只使用 `pnpm dev` 验证前端与 UI。

### 桌面构建与类型检查

```bash
pnpm exec tsc --noEmit -p tsconfig.app.json
pnpm exec tsc --noEmit -p tsconfig.node.json
pnpm build
pnpm tauri build
```

正式 macOS 应用仅保留在 `/Applications/墨声 Mosheng.app`，不在工作区保留 `.app` 副本。

### Android 本地打包与调试

```bash
export ANDROID_HOME="$HOME/Library/Android/sdk"
export NDK_HOME="$ANDROID_HOME/ndk/27.2.12479018"
export ANDROID_NDK_HOME="$NDK_HOME"
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"

pnpm tauri android init --skip-targets-install --ci
pnpm tauri android build --apk --target aarch64 --ci
```

未签名 APK 位于 `src-tauri/gen/android/app/build/outputs/apk/universal/release/`，需经 `zipalign -P 16 -f 4` 与 `apksigner`（v1/v2/v3）签名后安装到模拟器或真机。
