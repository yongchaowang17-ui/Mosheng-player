# 墨声 Mosheng Agent 指南

## 项目概览

墨声是基于 Tauri 2、React、TypeScript、Tailwind CSS 的本地优先桌面音乐播放器。

- 前端入口：`src/main.tsx`
- 应用壳与视图切换：`src/App.tsx`
- 全局播放状态：`src/state/player.tsx`
- Tauri 后端：`src-tauri/`
- 音源脚本：`plugins/`（独立于安装包，用户在设置中导入）

## 常用命令

```bash
pnpm install
pnpm dev
pnpm build
pnpm tauri dev
pnpm tauri build
```

开发页面默认地址：`http://localhost:5173/`

除非用户明确要求构建或打包，否则只使用 `pnpm dev` 做开发和 UI 验证，不要运行 `pnpm build` 或 `pnpm tauri build`。

## 核心链路

### 音源脚本

- `src/data/sourceScripts.ts`：内置脚本配置。
- `src/lib/lxSourceRuntime.ts`：加载、缓存、初始化 LX 音源脚本。
- `src/lib/sourceResolver.ts`：按优先级解析本地、缓存、远端和脚本音源。
- `plugins/*.js`：独立音源脚本文件，不进入前端 `dist/` 或安装包。

同源/本地脚本在 Tauri 中必须走 Webview 原生 `fetch`；远程 HTTP 资源走 `@tauri-apps/plugin-http`。Tauri HTTP scope 位于 `src-tauri/capabilities/default.json`，包含 `http://*` 和 `https://*`。

### 搜索与分页

- `src/lib/searchKernel.ts`：酷我、酷狗、QQ、网易、咪咕搜索 Provider。
- `src/features/library/hooks/useOnlineLibrary.ts`：当前平台搜索、分页、去重、自动加载状态。
- `src/features/library/components/OnlineLibraryView.tsx`：在线曲库视图。

在线曲库使用底部 `IntersectionObserver` 哨兵自动加载下一页，不显示“加载更多”按钮。切换平台或搜索词时必须回到第一页。

### UI 约定

- 保持现有深色主题、系统字体和半透明材质。
- 平台切换使用 Apple 风格右侧抽屉：圆角、列表选中勾选、“完成”关闭。
- “在线曲库”标题本身是平台抽屉入口。
- 有搜索词时折叠大标题，打开抽屉时恢复完整标题，清空搜索后恢复原样。
- 全局搜索只在资料库、在线曲库、歌手页和本地曲库显示；正在播放、详情、设置、音源平台隐藏。
- 768px 是主要响应式断点；窄屏优先保证播放控件、抽屉和搜索框不重叠。

## 验证要求

修改 UI 后至少检查：

1. 390px、800px、1440px 视口。
2. 搜索框显示/隐藏页面范围。
3. 平台抽屉打开、切换、关闭。
4. 搜索后标题折叠与恢复。
5. 自动分页、平台切换后回到第一页。
6. 浏览器控制台无新增错误。

当前项目没有自动化测试脚本，运行时验证以开发页面和 TypeScript/Vite 构建结果为准。

## 应用安装

正式应用只保留：

`/Applications/墨声 Mosheng.app`

不要在工作区额外保留可运行的 `.app` 副本；`src-tauri/target/release/bundle/` 只作为构建产物处理。
