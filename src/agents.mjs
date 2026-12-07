import os from 'node:os';
import path from 'node:path';

/**
 * AI Agent Signature Catalog for Windows C: Drive.
 * Each agent defines known root directories, AppX/WindowsApps prefixes,
 * IDE extension prefixes, npm global package names, and cleanup rules.
 */
export function getAgentCatalog() {
  const home = os.homedir();
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const programData = process.env.PROGRAMDATA || 'C:\\ProgramData';
  const tempDir = path.join(localAppData, 'Temp');

  return [
    {
      id: 'codex',
      name: 'OpenAI Codex',
      shortName: 'Codex',
      color: '#4285F4',
      description: 'OpenAI Codex Desktop / CLI 运行时、会话历史、生图缓存与工作区',
      paths: [
        { path: path.join(home, '.codex'), role: 'data', inspectChildren: true },
        { path: path.join(home, '.cache', 'codex-runtimes'), role: 'runtime_cache', inspectChildren: true },
        { path: path.join(home, 'Documents', 'Codex'), role: 'workspace', inspectChildren: true },
        { path: path.join(localAppData, 'OpenAI', 'Codex'), role: 'local_runtime', inspectChildren: true },
        { path: path.join(appData, 'npm', 'node_modules', '@openai', 'codex'), role: 'cli', inspectChildren: false },
      ],
      packagePrefixes: ['OpenAI.Codex'],
      appxRegex: /codex/i,
      tempRegex: /^codex[-_.]/i,
      werRegex: /codex/i,
      ideExtRegex: /^(openai\.chatgpt|.*codex)/i,
    },
    {
      id: 'antigravity',
      name: 'Antigravity / Gemini',
      shortName: 'Antigravity',
      color: '#34A853',
      description: 'Google Antigravity IDE、Gemini CLI 数据、脑区归档与日志缓存',
      paths: [
        { path: path.join(home, '.gemini'), role: 'data', inspectChildren: true },
        { path: path.join(home, '.antigravity'), role: 'data', inspectChildren: true },
        { path: path.join(appData, 'Antigravity'), role: 'app_data', inspectChildren: true },
        { path: path.join(localAppData, 'Antigravity'), role: 'app_data', inspectChildren: true },
        { path: path.join(localAppData, 'Programs', 'Antigravity'), role: 'program', inspectChildren: false },
        { path: path.join(appData, 'npm', 'node_modules', '@google', 'gemini-cli'), role: 'cli', inspectChildren: false },
      ],
      packagePrefixes: [],
      appxRegex: /antigravity|gemini/i,
      tempRegex: /^(antigravity|gemini)[-_]/i,
      werRegex: /antigravity/i,
      ideExtRegex: /^google\.gemini/i,
    },
    {
      id: 'claude',
      name: 'Claude Code / Desktop',
      shortName: 'Claude',
      color: '#EA4335',
      description: 'Anthropic Claude Desktop 客户端与 Claude Code CLI 缓存与会话',
      paths: [
        { path: path.join(home, '.claude'), role: 'data', inspectChildren: true },
        { path: path.join(home, '.claude.json'), role: 'config', inspectChildren: false },
        { path: path.join(appData, 'Claude'), role: 'app_data', inspectChildren: true },
        { path: path.join(localAppData, 'AnthropicClaude'), role: 'program', inspectChildren: true },
        { path: path.join(localAppData, 'claude-cli-nodejs'), role: 'cache', inspectChildren: true },
        { path: path.join(appData, 'npm', 'node_modules', '@anthropic-ai', 'claude-code'), role: 'cli', inspectChildren: false },
      ],
      packagePrefixes: ['Claude_'],
      appxRegex: /claude/i,
      tempRegex: /^claude[-_]/i,
      werRegex: /claude/i,
      ideExtRegex: /^(anthropic\.claude|saoudrizwan\.claude-dev|rooveterinaryinc\.roo-cline)/i,
    },
    {
      id: 'cursor',
      name: 'Cursor AI IDE',
      shortName: 'Cursor',
      color: '#FBBC04',
      description: 'Cursor 编辑器程序、扩展、Electron 缓存与索引数据库',
      paths: [
        { path: path.join(home, '.cursor'), role: 'data', inspectChildren: true },
        { path: path.join(appData, 'Cursor'), role: 'app_data', inspectChildren: true },
        { path: path.join(localAppData, 'Programs', 'cursor'), role: 'program', inspectChildren: false },
        { path: path.join(localAppData, 'cursor-updater'), role: 'updater_cache', inspectChildren: true },
      ],
      packagePrefixes: [],
      appxRegex: /^cursor$/i,
      tempRegex: /^cursor[-_]/i,
      werRegex: /cursor\.exe/i,
      ideExtRegex: /^anysphere\./i,
    },
    {
      id: 'windsurf',
      name: 'Windsurf / Codeium',
      shortName: 'Windsurf',
      color: '#00ACC1',
      description: 'Windsurf IDE 与 Codeium 补全引擎缓存、语言服务与日志',
      paths: [
        { path: path.join(home, '.codeium'), role: 'data', inspectChildren: true },
        { path: path.join(home, '.windsurf'), role: 'data', inspectChildren: true },
        { path: path.join(appData, 'Windsurf'), role: 'app_data', inspectChildren: true },
        { path: path.join(localAppData, 'Programs', 'Windsurf'), role: 'program', inspectChildren: false },
      ],
      packagePrefixes: [],
      appxRegex: /windsurf|codeium/i,
      tempRegex: /^(windsurf|codeium)[-_]/i,
      werRegex: /windsurf|codeium/i,
      ideExtRegex: /^codeium\./i,
    },
    {
      id: 'trae_kiro_others',
      name: 'Trae / Kiro / OpenCode / ZCode',
      shortName: 'Trae & 其他',
      color: '#9334E6',
      description: 'Trae、Kiro、OpenCode、Aider、Continue、ZCode 等编程智能体',
      paths: [
        { path: path.join(home, '.trae'), role: 'data', inspectChildren: true },
        { path: path.join(appData, 'Trae'), role: 'app_data', inspectChildren: true },
        { path: path.join(localAppData, 'Programs', 'Trae'), role: 'program', inspectChildren: false },
        { path: path.join(home, '.kiro'), role: 'data', inspectChildren: true },
        { path: path.join(appData, 'Kiro'), role: 'app_data', inspectChildren: true },
        { path: path.join(home, '.opencode'), role: 'data', inspectChildren: true },
        { path: path.join(localAppData, 'opencode'), role: 'app_data', inspectChildren: true },
        { path: path.join(home, '.continue'), role: 'data', inspectChildren: true },
        { path: path.join(home, '.zcode'), role: 'data', inspectChildren: true },
        { path: path.join(home, '.aider'), role: 'data', inspectChildren: true },
        { path: path.join(home, '.openclaw'), role: 'data', inspectChildren: true },
      ],
      packagePrefixes: [],
      appxRegex: /trae|kiro|opencode/i,
      tempRegex: /^(trae|kiro|opencode|zcode)[-_]/i,
      werRegex: /trae|kiro|opencode/i,
      ideExtRegex: /^(continue\.continue|marscode|trae|kiro)/i,
    },
    {
      id: 'workbuddy',
      name: 'WorkBuddy / CodeBuddy',
      shortName: 'WorkBuddy',
      color: '#F29900',
      description: 'WorkBuddy / CodeBuddy 桌面端程序、多版本目录与工作区产物',
      paths: [
        { path: path.join(home, 'WorkBuddy'), role: 'workspace', inspectChildren: true },
        { path: path.join(home, '.codebuddy'), role: 'data', inspectChildren: true },
        { path: path.join(appData, 'WorkBuddy'), role: 'app_data', inspectChildren: true },
        { path: path.join(localAppData, 'WorkBuddy'), role: 'app_data', inspectChildren: true },
        { path: path.join(localAppData, 'Programs', 'WorkBuddy'), role: 'program', inspectChildren: true },
      ],
      packagePrefixes: [],
      appxRegex: /workbuddy|codebuddy/i,
      tempRegex: /^(workbuddy|codebuddy)[-_]/i,
      werRegex: /workbuddy|codebuddy/i,
      ideExtRegex: /^(tencent\.coding-copilot|.*codebuddy)/i,
    },
    {
      id: 'copilot_ide',
      name: 'VS Code / Copilot AI 扩展',
      shortName: 'Copilot & 扩展',
      color: '#1E8E3E',
      description: 'VS Code / Insiders 中的 Copilot 及 AI 助手扩展与全局存储缓存',
      paths: [
        { path: path.join(appData, 'Code', 'User', 'globalStorage', 'github.copilot-chat'), role: 'ext_storage', inspectChildren: true },
        { path: path.join(appData, 'Code', 'User', 'globalStorage', 'saoudrizwan.claude-dev'), role: 'ext_storage', inspectChildren: true },
        { path: path.join(appData, 'Code', 'User', 'globalStorage', 'rooveterinaryinc.roo-cline'), role: 'ext_storage', inspectChildren: true },
      ],
      packagePrefixes: [],
      appxRegex: null,
      tempRegex: null,
      werRegex: null,
      ideExtRegex: /^github\.copilot/i,
    },
    {
      id: 'local_llm',
      name: '本地模型与推理缓存',
      shortName: '本地 LLM',
      color: '#5F6368',
      description: 'Ollama、LM Studio、HuggingFace / ModelScope 本地模型与下载缓存',
      paths: [
        { path: path.join(home, '.ollama'), role: 'models', inspectChildren: true },
        { path: path.join(localAppData, 'Ollama'), role: 'app_data', inspectChildren: true },
        { path: path.join(localAppData, 'Programs', 'Ollama'), role: 'program', inspectChildren: false },
        { path: path.join(home, '.lmstudio'), role: 'models', inspectChildren: true },
        { path: path.join(home, '.cache', 'lm-studio'), role: 'cache', inspectChildren: true },
        { path: path.join(home, '.cache', 'huggingface'), role: 'cache', inspectChildren: true },
        { path: path.join(home, '.cache', 'modelscope'), role: 'cache', inspectChildren: true },
      ],
      packagePrefixes: [],
      appxRegex: /ollama|lmstudio/i,
      tempRegex: /^(ollama|lmstudio)[-_]/i,
      werRegex: /ollama/i,
      ideExtRegex: null,
    },
  ];
}

export function getIdeExtensionRoots() {
  const home = os.homedir();
  return [
    path.join(home, '.vscode', 'extensions'),
    path.join(home, '.vscode-insiders', 'extensions'),
    path.join(home, '.cursor', 'extensions'),
    path.join(home, '.windsurf', 'extensions'),
    path.join(home, '.antigravity', 'extensions'),
    path.join(home, '.trae', 'extensions'),
    path.join(home, '.kiro', 'extensions'),
  ];
}

export function getSystemScanPaths() {
  const home = os.homedir();
  const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const programData = process.env.PROGRAMDATA || 'C:\\ProgramData';
  return {
    packagesRoot: path.join(localAppData, 'Packages'),
    tempRoot: path.join(localAppData, 'Temp'),
    werRoot: path.join(programData, 'Microsoft', 'Windows', 'WER', 'ReportArchive'),
  };
}
