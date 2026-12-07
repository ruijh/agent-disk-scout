# Agent Disk Scout · 智能体 C 盘空间管家

一款零外部依赖、采用 **Google Material Design 3 品牌风格** 的轻量级 Windows 桌面工具，用于快速扫描各类 AI 智能体在 C 盘留下的程序目录、MSIX 运行时、缓存、临时日志与膨胀数据库，输出结构化的**可清理分析报告**，并支持一键安全清理至 Windows 回收站。

## 核心特性

- **多智能体精准识别与首页自由勾选**：
  - 内置 9 大类智能体特征库：**OpenAI Codex、Antigravity / Gemini、Claude Code / Desktop、Cursor AI IDE、Windsurf / Codeium、Trae / Kiro / OpenCode / ZCode、WorkBuddy / CodeBuddy、VS Code / Copilot 扩展、本地 LLM（Ollama / LM Studio / HuggingFace / ModelScope）**；
  - 支持在首页与概览页自由勾选/反选要扫描的智能体（自动记忆偏好），也支持输入自定义关键词扩展扫描。
- **深度 Windows C 盘检测**：
  - 并发批量遍历 NTFS 目录，快速统计空间占用与文件数；
  - 自动检测 `WindowsApps` MSIX 安装包与旧版运行时残留、`AppData\Local\Packages` 容器缓存、`Temp` 临时残留、WER 崩溃报告；
  - 使用 Node.js 24 内置 `node:sqlite` 只读检测大体积 SQLite 数据库空闲页碎片与内嵌生图膨胀。
- **可清理报告与安全分级**：
  - 自动将可清理项目分类为 **缓存文件**、**临时/日志**、**过时/冗余**、**膨胀数据库**，标明 **安全可清 / 建议核查 / 谨慎压缩** 级别与明文清理说明；
  - 支持一键导出独立 **HTML（Google 风格可打印）**、**Markdown**、**JSON** 三种报告。
- **安全与轻量设计**：
  - **零第三方 npm 依赖**，使用本机 Edge / Chrome `--app` 无边框独立窗口运行，关闭窗口自动退出本地服务；
  - 本地服务仅监听 `127.0.0.1` 并强制校验 `Host` / `Origin` 防 CSRF；
  - 清理默认**移至 Windows 回收站**，内置系统关键目录防误删保护（详见 [SECURITY.md](SECURITY.md)）。

## 快速使用

### 方式一：直接安装 Windows 安装包（推荐普通用户）
前往项目的 **GitHub Releases** 页面下载最新版 `AgentDiskScout-Setup-x.x.x.exe`（内置便携 Node.js 运行时，目标电脑无需预装 Node.js）：
1. 双击运行安装向导（默认安装至 `%LocalAppData%\Programs\AgentDiskScout`，免管理员权限）；
2. 从桌面或开始菜单启动 **智能体 C 盘空间管家**；
3. 需要卸载时，直接在 **Windows 设置 → 应用 → 已安装的应用** 中一键干净卸载。

### 方式二：从源码运行（开发者）
环境要求：**Windows 10/11** + **Node.js >= 22**（推荐 Node.js 24，支持内置 `node:sqlite`）+ Edge 或 Chrome。

```powershell
# 启动独立桌面窗口
npm start

# 或仅启动本地服务（在浏览器中打开控制台输出的地址）
npm run serve

# 命令行直接生成 HTML + Markdown 扫描报告
npm run report

# 运行自动化测试
npm test
```

## 构建可分发 Windows 安装包

本机安装 [Inno Setup 6](https://jrsoftware.org/isinfo.php)（`winget install -e --id JRSoftware.InnoSetup --scope user`）后，直接运行：

```powershell
npm run build:installer
```

脚本会自动完成：
1. 通过 `build/make-icon.ps1` 生成多分辨率 Google 四色 `.ico` 图标；
2. 调用 Windows 内置 `csc.exe` 编译无黑框原生启动器 `AgentDiskScout.exe`；
3. 打包便携 `node.exe` 运行时并通过 Inno Setup 编译出 `dist/AgentDiskScout-Setup-1.0.1.exe` 与 SHA256 校验值。

## 项目结构

```text
agent-disk-scout/
├── src/
│   ├── agents.mjs            # AI 智能体目录与特征库
│   ├── scanner.mjs           # 并发 C 盘扫描、MSIX 检测与 SQLite 膨胀分析
│   ├── cleaner.mjs           # 回收站安全清理、防误删护栏与资源管理器定位
│   ├── report.mjs            # HTML / Markdown 可清理报告生成器
│   ├── server.mjs            # 本地 HTTP/SSE 服务与桌面 App 窗口管理
│   └── cli-report.mjs        # 命令行扫描与报告导出入口
├── public/                   # Google Material 3 风格前端界面（零构建依赖）
├── build/                    # 图标生成脚本、C# 启动器与安装包构建脚本
├── installer/                # Inno Setup (.iss) 安装/卸载配置
├── tests/                    # Node 内置测试套件 (node --test)
└── .github/workflows/ci.yml  # GitHub Actions Windows CI
```

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
