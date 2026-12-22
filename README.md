<div align="center">

# 墨声 Mosheng

**一款本地优先、Apple Music 风格交互、支持水墨主题与多平台音源扩展的跨平台音乐播放器**

[![Release](https://img.shields.io/github/v/release/yongchaowang17-ui/Mosheng-player?style=flat-square&color=fa586a)](https://github.com/yongchaowang17-ui/Mosheng-player/releases/latest)
[![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20Android-222228?style=flat-square)](https://github.com/yongchaowang17-ui/Mosheng-player/releases)
[![Tauri](https://img.shields.io/badge/Tauri-2.0-24C8DB?style=flat-square&logo=tauri&logoColor=white)](https://tauri.app/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![Rust](https://img.shields.io/badge/Rust-Native%20Audio-orange?style=flat-square&logo=rust&logoColor=white)](https://www.rust-lang.org/)

[下载地址](https://github.com/yongchaowang17-ui/Mosheng-player/releases) · [更新日志](https://github.com/yongchaowang17-ui/Mosheng-player/releases/tag/v0.1.3) · [问题反馈](https://github.com/yongchaowang17-ui/Mosheng-player/issues)

</div>

---

## ✨ 核心特性

- **🎧 全端原生 Rust 音频引擎**
  - **macOS / Windows / Linux / Android** 统一运行原生 Rust 音频内核（`symphonia` 解码 + `cpal/oboe` 音频输出 + `player_load_asset` 零拷贝读取内置音频），支持 10 段均衡器、低音增强、混响、声场展宽、响度与变速变调 DSP，后台播放流畅不卡顿，完整支持 **Android 15/16（如澎湃 OS 4.0）16KB 内存页对齐**。
  - 支持在设置中切换 **标准 128k / 高品 320k / 无损 FLAC / Hi-Res** 音质，并实时统计系统缓存、应用数据与已下载歌曲的真实磁盘占用（不设 2GB 缓存上限，支持一键清理）。
- **🌐 五平台在线曲库与实时歌词**
  - 支持 **网易云（默认）、QQ、酷狗、酷我、咪咕** 五平台搜索、自动无限分页、专辑封面补全、实时滚动歌词（点击歌词跳转进度）以及全量/随机播放。
- **🔌 LX 兼容音源脚本管理**
  - 支持单文件 / 多选 `.js` / 文件夹 / 拖拽批量导入、去重合并、批量连通性检测与一键启停；音源脚本与安装包解耦。
- **⬇️ 音乐下载**
  - 支持在曲库列表、详情页和正在播放页将歌曲直接下载至本机音乐目录。
- **🎨 水墨美学与 Apple Music 风格交互**
  - 内置 7 套配色主题（含「宣纸水墨」浅色主题与动态侧边栏配色）和 3 款原创内置图标（**水墨 / 经典 / 简约**）。
  - **移动端专属体验**：`< 768px` 自动切换为随专辑变色的液态玻璃双胶囊悬浮底栏与迷你播放条、玻璃圆角待播抽屉、Apple Music 风格逐行渐变跟随歌词、小米澎湃 OS 超级岛/挖孔安全区与 `MediaSession` 联动，以及「我的」听歌足迹（累计听歌时长、累计听歌首数、我喜欢与自建歌单）。
  - **桌面端快捷键**：完整适配 macOS Apple Music 快捷键操作。

---

## 📦 安装下载

前往 [GitHub Releases](https://github.com/yongchaowang17-ui/Mosheng-player/releases) 下载对应平台安装包：

| 平台 | 文件格式 | 说明 |
| --- | --- | --- |
| **macOS (Apple Silicon)** | `.dmg` | 拖入 `/Applications/墨声 Mosheng.app` 即可 |
| **Windows** | `.exe` (NSIS) / `.msi` | 中文安装向导，开箱即用 |
| **Linux** | `.deb` / `.AppImage` | 适配主流发行版 |
| **Android (ARM64)** | `Mosheng-android-arm64-signed.apk` | 已 16KB 对齐并完成 v1/v2/v3 签名，适配澎湃 OS 4.0 / Android 15–16 |
| **音源脚本包** | `Mosheng-sources.zip` | 解压后在应用内导入 |

---

## 🔌 音源脚本说明

正式安装包默认**不内置**第三方音源脚本，在线播放需要导入 LX Music（洛雪音乐）兼容的 `.js` 音源脚本，你有两种方式获取：

- **方式一（推荐）**：自行寻找并下载任意 LX 兼容的 `.js` 音源脚本（可按需准备多个脚本实现多源自动回退）。
- **方式二（开箱即用）**：直接使用本仓库 `plugins/official.js`（官方直连音源）或 Release 中附带的 `Mosheng-sources.zip`。

导入步骤：
1. 打开墨声 → **设置 → 音源脚本管理**。
2. 支持直接**单选 / 多选 `.js` 文件、选择整个文件夹或拖拽**批量导入，导入后可一键检测音源可用性。

---

## ⌨️ 常用快捷键（桌面端）

| 快捷键 | 功能 | 快捷键 | 功能 |
| --- | --- | --- | --- |
| `Space` | 播放 / 暂停 | `⌘K` / `⌘F` | 聚焦全局搜索 |
| `⌘←` / `⌘→` | 上一首 / 下一首 | `⌘1` – `⌘5` | 切换主视图 |
| `←` / `→` | 快退 / 快进 5 秒 | `⌘,` | 打开设置 |
| `⌘↑` / `⌘↓` | 增大 / 减小音量 | `⌘L` / `L` | 喜欢 / 取消喜欢 |
| `⌘⇧M` / `M` | 静音切换 | `⌘S` / `⌘R` | 切换播放模式 |
| `⌘U` | 打开播放队列 | `⌘E` | 打开均衡器与音效 |

---

## 🛠️ 本地开发与构建

### 1. 前端与桌面端

需要 Node.js 20+、`pnpm` 以及 Rust 工具链：

```bash
pnpm install
pnpm dev          # 启动前端开发服务（http://localhost:5173/）
pnpm tauri dev    # 启动 Tauri 桌面端调试窗口
pnpm tauri build  # 构建当前平台桌面安装包
```

### 2. Android 本地打包与调试

前置依赖：
- Android Studio / Android SDK（`~/Library/Android/sdk`）
- Android NDK `27.2.12479018`
- Rust ARM64 目标：`rustup target add aarch64-linux-android`

```bash
export ANDROID_HOME="$HOME/Library/Android/sdk"
export NDK_HOME="$ANDROID_HOME/ndk/27.2.12479018"
export ANDROID_NDK_HOME="$NDK_HOME"
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"

# 首次初始化 Android 工程
pnpm tauri android init --skip-targets-install --ci

# 编译 ARM64 Release APK（自动静态链接 C++ ABI 并满足 16KB 页对齐）
pnpm tauri android build --apk --target aarch64 --ci
```

产物位于 `src-tauri/gen/android/app/build/outputs/apk/universal/release/`，使用 `zipalign -P 16 -f 4` 对齐并用 `apksigner` 签名后即可安装到真机或模拟器。

---

## 📁 目录结构

```text
├── src/                      # React + TypeScript 前端源码
│   ├── components/           # 通用组件（侧边栏/悬浮导航、迷你播放条、搜索框等）
│   ├── features/             # 业务模块（主页、在线/本地曲库、播放器、设置）
│   ├── lib/                  # 音频引擎、五平台搜索、歌词解析、下载与外观系统
│   └── state/                # 全局播放状态管理
├── src-tauri/                # Tauri 2 Rust 后端与原生音频引擎
│   ├── src/player/           # symphonia 解码、HLS、cpal 输出与 DSP
│   └── build.rs              # Android 16KB 页对齐与 C++ ABI 静态链接配置
├── plugins/                  # 独立 LX 兼容音源脚本目录（不打入安装包）
├── .github/workflows/        # GitHub Actions 多端自动构建与发布流水线
└── AGENTS.md                 # 面向开发者与 AI Agent 的架构及约定文档
```

---

## 🚀 自动构建与发布

推送 `v*` 标签（例如 `git tag v0.1.2 && git push origin v0.1.2`）即可触发 `.github/workflows/release.yml`，自动完成 Windows、Linux、Android 三端打包、16KB 页对齐与符号校验，并将所有安装包与 `Mosheng-sources.zip` 上传至对应的 GitHub Release。
