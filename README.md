# 墨声 Mosheng

基于 Tauri 2、React、TypeScript 和 Tailwind CSS 的本地优先桌面音乐播放器原型。

## 开发

```bash
pnpm install
pnpm dev
```

Tauri 桌面窗口需要本机安装 Rust 工具链后运行：

```bash
pnpm tauri dev
```

## 音源

安装包不内置音源脚本。安装后请打开“设置 → 添加音源 → 导入音源脚本”，选择 `plugins/` 目录中的 LX 兼容脚本。
