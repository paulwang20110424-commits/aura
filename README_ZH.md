<div align="center">
  <img src="src-tauri/icons/128x128@2x.png" width="96" height="96" alt="AURA" />
  <h1>AURA</h1>
  <h3>全天候原生桌面 AI 智能助手</h3>
  <p>
    实时可打断语音、摄像头与屏幕视觉、原生电脑操控、自主 Agent、<br />
    本地 SQLite 记忆与 MCP 插件生态，全部装进一个桌面应用。<br />
    数据只存在你自己的电脑上。
  </p>

  <p>
    <a href="https://github.com/paulwang20110424-commits/aura/releases/latest/download/AURA_1.2.0_x64-setup.exe">
      <img src="https://img.shields.io/badge/下载-WINDOWS-1f2937?style=for-the-badge&logo=windows11&logoColor=white" alt="下载 Windows" />
    </a>
    &nbsp;
    <a href="https://github.com/paulwang20110424-commits/aura/releases/latest/download/AURA_1.2.0_aarch64.dmg">
      <img src="https://img.shields.io/badge/下载-MACOS%20(ARM64)-1f2937?style=for-the-badge&logo=apple&logoColor=white" alt="下载 macOS Apple Silicon" />
    </a>
    &nbsp;
    <a href="https://github.com/paulwang20110424-commits/aura/releases/latest/download/AURA_1.2.0_x64.dmg">
      <img src="https://img.shields.io/badge/下载-MACOS%20(INTEL)-1f2937?style=for-the-badge&logo=apple&logoColor=white" alt="下载 macOS Intel" />
    </a>
    &nbsp;
    <a href="https://github.com/paulwang20110424-commits/aura/releases/latest/download/AURA_1.2.0_amd64.AppImage">
      <img src="https://img.shields.io/badge/下载-LINUX-1f2937?style=for-the-badge&logo=linux&logoColor=white" alt="下载 Linux" />
    </a>
  </p>

  <p>
    <a href="https://github.com/paulwang20110424-commits/aura/releases/latest">
      <img src="https://img.shields.io/github/v/release/paulwang20110424-commits/aura?include_prereleases&style=flat-square&color=e05d44" alt="最新版本" />
    </a>
    <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-4b5563?style=flat-square" alt="支持平台" />
    <img src="https://img.shields.io/badge/license-MIT%20%2F%20Apache--2.0-374151?style=flat-square" alt="开源协议" />
    <a href="https://github.com/paulwang20110424-commits/aura/stargazers">
      <img src="https://img.shields.io/github/stars/paulwang20110424-commits/aura?style=social" alt="GitHub Stars" />
    </a>
  </p>

  <p>
    <strong>中文</strong> · <a href="./README.md">English</a>
  </p>
</div>

---

## 下载与安装

点击下方链接直接下载对应系统安装包，或前往 **[GitHub Releases](https://github.com/paulwang20110424-commits/aura/releases/latest)** 查看全部资产（校验文件 [SHA256SUMS.txt](https://github.com/paulwang20110424-commits/aura/releases/latest/download/SHA256SUMS.txt)）：

| 平台 | 架构 | 安装包格式 | 直接下载 |
| ---- | ---- | ---------- | -------- |
| **macOS 12.3+** | Apple Silicon (`arm64`) | `.dmg` | [AURA_1.2.0_aarch64.dmg](https://github.com/paulwang20110424-commits/aura/releases/latest/download/AURA_1.2.0_aarch64.dmg) |
| **macOS 12.3+** | Intel (`x86_64`) | `.dmg` | [AURA_1.2.0_x64.dmg](https://github.com/paulwang20110424-commits/aura/releases/latest/download/AURA_1.2.0_x64.dmg) |
| **Windows 10/11** | `x64` | NSIS `.exe` | [AURA_1.2.0_x64-setup.exe](https://github.com/paulwang20110424-commits/aura/releases/latest/download/AURA_1.2.0_x64-setup.exe) |
| **Windows 10/11** | `x64` | WiX `.msi` | [AURA_1.2.0_x64_en-US.msi](https://github.com/paulwang20110424-commits/aura/releases/latest/download/AURA_1.2.0_x64_en-US.msi) |
| **Linux** | `x64` | `.AppImage` | [AURA_1.2.0_amd64.AppImage](https://github.com/paulwang20110424-commits/aura/releases/latest/download/AURA_1.2.0_amd64.AppImage) |
| **Linux (Debian/Ubuntu)** | `x64` | `.deb` | [AURA_1.2.0_amd64.deb](https://github.com/paulwang20110424-commits/aura/releases/latest/download/AURA_1.2.0_amd64.deb) |
| **Linux (Fedora/RHEL)** | `x64` | `.rpm` | [AURA-1.2.0-1.x86_64.rpm](https://github.com/paulwang20110424-commits/aura/releases/latest/download/AURA-1.2.0-1.x86_64.rpm) |

> **原生桌面软件，非网页：** AURA 基于 **Tauri 2 + Rust + React 19 + TypeScript + Vite + Tailwind CSS + shadcn/ui** 构建，安装后直接作为独立桌面应用启动，无需浏览器或开发服务器。

## 核心能力（Phases 1–11）

- **Phase 1 — 原生桌面底座**：双窗口架构（Studio 主窗口 + 透明置顶悬浮球）、macOS Dock/菜单栏与 Windows/Linux 系统托盘、全局快捷键、开机自启、单实例锁与原子设置存储。
- **Phase 2 — 通用 Model Hub（`aura-providers`）**：支持 OpenAI / Anthropic / Gemini / Ollama 本地 / 自定义 HTTP 接口，7 类模型路由、系统钥匙串安全存储（`keyring`）、SSRF 防护与用量统计。
- **Phase 3 — 实时语音引擎（`aura-audio`）**：基于 `cpal` 的全双工音频 I/O、自适应 VAD、85 Hz 高通滤波与真正基于 Generation ID 的即时打断（Barge-In）。
- **Phase 4 — 实时视觉引擎（`aura-vision`）**：本地摄像头枚举、授权屏幕截图、自适应帧采样与变化检测、8 种视觉理解任务以及常驻采集隐私指示器。
- **Phase 5 — 原生电脑操控（`aura-automation`）**：`OBSERVE → PLAN → ACT → VERIFY → CONTINUE` 闭环、跨平台驱动适配器、可选 Playwright 浏览器工作进程、6 类高危操作强制审批与全局紧急停止。
- **Phase 6 — 手机伴侣（`aura-companion` + `mobile/`）**：React Native（Expo）原生伴侣端，ECDSA P-256 指纹固定 `wss://` 扫码配对与自适应摄像头流转发。
- **Phase 7 — 自主 Agent 引擎（`aura-agents`）**：中央编排器、6 类专业子 Agent、简单任务直连免编排、实时语音打断与检查点恢复。
- **Phase 8 — 本地持久记忆（`aura-memory`）**：SQLite WAL + FTS5 + 256 维本地语义向量混合检索、隐私守卫过滤敏感信息、去重摘要与导入导出。
- **Phase 9 — MCP 与插件生态（`aura-mcp`）**：`stdio`（清空环境 + 敏感词脱敏）与 Streamable HTTP 客户端、Schema 校验、权限审批与零依赖 `@aura-assistant/plugin-sdk` + 示例插件。
- **Phase 10 — 生产级发布工程**：macOS Hardened Runtime 权限配置、收紧 CSP、最小权限能力拆分、统一优雅停机与 SQLite WAL 检查点、前端按需分包、安全审计与完整开源文档。
- **Phase 11 — 全天候桌面常驻**：悬浮球尺寸（220 / 276 / 332px）与位置预设/自定义坐标、5 组全局激活快捷键、**硬件级全局麦克风总开关**、低功耗唤醒待机预门控、快捷截图/快捷任务与持久化任务通知中心。

## 安全与隐私

- **绝不明文存密钥**：API Key 与 MCP Token 仅保存在系统凭证库（macOS Keychain / Windows Credential Manager / Linux Secret Service）。
- **硬件级麦克风开关**：全局关闭麦克风时立即释放音频流并拒绝一切采集请求，并在标题栏与悬浮球实时显示状态。
- **本地优先数据**：`settings.json` 与 `memory.sqlite3` 在 Unix 下强制 `0600` 权限，关闭应用时自动执行 WAL Checkpoint。
- 详见 [SECURITY.md](./SECURITY.md) 与 [docs/SECURITY_AUDIT.md](./docs/SECURITY_AUDIT.md)。

## 本地开发与构建

```bash
npm install
npm run typecheck
npm test
npm run build
npm run tauri:dev
```

完整安装说明、开发指南、API 文档与发版验证清单请参阅：
- [INSTALL.md](./INSTALL.md) · [ARCHITECTURE.md](./ARCHITECTURE.md) · [CONTRIBUTING.md](./CONTRIBUTING.md) · [CHANGELOG.md](./CHANGELOG.md)
- [docs/DEVELOPER_GUIDE.md](./docs/DEVELOPER_GUIDE.md) · [docs/API_REFERENCE.md](./docs/API_REFERENCE.md) · [docs/PLUGIN_DEVELOPMENT.md](./docs/PLUGIN_DEVELOPMENT.md) · [docs/RELEASE_VALIDATION_CHECKLIST.md](./docs/RELEASE_VALIDATION_CHECKLIST.md)

## 发布验证状态说明

当前仓库已完成 Phases 1–11 代码与 CI 发布工作流准备；实际安装包将在推送 `v*` 标签后由 GitHub Actions 云端自动构建。正式投入生产使用前，请务必按 [docs/RELEASE_VALIDATION_CHECKLIST.md](./docs/RELEASE_VALIDATION_CHECKLIST.md) 在干净的目标系统上完成实机安装与权限测试。

## 开源协议

本项目采用 **MIT**（[LICENSE-MIT](./LICENSE-MIT)）与 **Apache-2.0**（[LICENSE-APACHE](./LICENSE-APACHE)）双协议开源。第三方依赖说明见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
