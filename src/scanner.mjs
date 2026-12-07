import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { getAgentCatalog, getIdeExtensionRoots, getSystemScanPaths } from './agents.mjs';

const execFileAsync = promisify(execFile);

const CACHE_DIR_NAMES = new Set([
  'cache', '.cache', 'cache_data', 'code cache', 'gpucache',
  'dawngraphitecache', 'dawnwebgpucache', 'shadercache', 'blob_storage',
  'cacheddata', 'cachedextensions', 'cachedextensionvsixs', 'cachedprofilesdata',
  'go-build', 'libsycl_cache', 'node-gyp', 'generated_images',
  'primary-download', 'cursor-updater', 'pending', 'pip-cache', 'uv-cache',
  'service worker', 'partitions',
]);

const TEMP_DIR_NAMES = new Set([
  '.tmp', 'tmp', 'temp', 'tempstate', 'crashpad', 'logs', 'log',
  'pdf_review_temp', 'crashes', 'crashdumps', 'minidump',
]);

const OUTDATED_DIR_PATTERNS = [
  /\.previous-/i,
  /-stage$/i,
  /-poc$/i,
  /^\.plugin-appserver$/i,
  /^codex-windows-runtime-framework-/i,
];

const OUTDATED_FILE_PATTERNS = [
  /\.bak$/i,
  /\.old$/i,
  /\.before-/i,
  /\.dmp$/i,
  /\.tmp$/i,
];

const STALE_DAYS_THRESHOLD = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export function formatBytes(bytes) {
  const b = Number(bytes) || 0;
  if (b >= 1024 ** 3) return `${(b / 1024 ** 3).toFixed(2)} GB`;
  if (b >= 1024 ** 2) return `${(b / 1024 ** 2).toFixed(2)} MB`;
  if (b >= 1024) return `${(b / 1024).toFixed(2)} KB`;
  return `${Math.round(b)} B`;
}

let cachedDriveInfo = null;
let cachedDriveAt = 0;

export async function getCDriveInfo(options = {}) {
  const now = Date.now();
  if (!options.fresh && cachedDriveInfo && now - cachedDriveAt < 8000) {
    return cachedDriveInfo;
  }

  // Method 1: Native Node fs.statfs (instant, <1ms on most Windows systems)
  try {
    const st = await fs.statfs('C:\\');
    const totalBytes = Number(st.bsize) * Number(st.blocks);
    const freeBytes = Number(st.bsize) * Number(st.bavail);
    if (totalBytes > 0) {
      const usedBytes = Math.max(0, totalBytes - freeBytes);
      const usedPercent = Number(((usedBytes / totalBytes) * 100).toFixed(1));
      cachedDriveInfo = { drive: 'C:', totalBytes, usedBytes, freeBytes, usedPercent };
      cachedDriveAt = now;
      return cachedDriveInfo;
    }
  } catch {}

  // Method 2: Fallback to .NET DriveInfo via PowerShell (strict 3.5s timeout)
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        "$d=[System.IO.DriveInfo]::new('C'); Write-Output ($d.TotalSize.ToString()+','+$d.AvailableFreeSpace.ToString())",
      ],
      { timeout: 3500, windowsHide: true }
    );
    const parts = (stdout || '').trim().split(',');
    const totalBytes = Number(parts[0]) || 0;
    const freeBytes = Number(parts[1]) || 0;
    if (totalBytes > 0) {
      const usedBytes = Math.max(0, totalBytes - freeBytes);
      const usedPercent = Number(((usedBytes / totalBytes) * 100).toFixed(1));
      cachedDriveInfo = { drive: 'C:', totalBytes, usedBytes, freeBytes, usedPercent };
      cachedDriveAt = now;
      return cachedDriveInfo;
    }
  } catch {}

  return cachedDriveInfo || { drive: 'C:', totalBytes: 0, usedBytes: 0, freeBytes: 0, usedPercent: 0, error: true };
}

export async function measurePath(targetPath, options = {}) {
  const maxEntries = options.maxEntries || 500000;
  const cache = options.cache || null;
  const cacheKey = targetPath.toLowerCase();
  if (cache && cache.has(cacheKey)) return cache.get(cacheKey);

  let bytes = 0;
  let files = 0;
  let dirs = 0;
  let denied = 0;
  let latestMtimeMs = 0;

  let rootStat;
  try {
    rootStat = await fs.lstat(targetPath);
  } catch {
    return { exists: false, isDir: false, bytes: 0, files: 0, dirs: 0, denied: 1, latestMtimeMs: 0 };
  }

  latestMtimeMs = rootStat.mtimeMs || 0;
  if (rootStat.isSymbolicLink()) {
    return { exists: true, isDir: false, isSymlink: true, bytes: 0, files: 0, dirs: 0, denied: 0, latestMtimeMs };
  }
  if (!rootStat.isDirectory()) {
    const res = { exists: true, isDir: false, bytes: rootStat.size || 0, files: 1, dirs: 0, denied: 0, latestMtimeMs };
    if (cache) cache.set(cacheKey, res);
    return res;
  }

  // Concurrent directory walker with worker pool (much faster on Windows NTFS)
  const queue = [targetPath];
  let visited = 0;
  const CONCURRENCY = 24;

  async function processDir(curr) {
    let entries;
    try {
      entries = await fs.readdir(curr, { withFileTypes: true });
    } catch {
      denied++;
      return;
    }

    const filePaths = [];
    for (const entry of entries) {
      visited++;
      if (visited > maxEntries) break;
      if (entry.isSymbolicLink()) continue;
      const full = path.join(curr, entry.name);
      if (entry.isDirectory()) {
        dirs++;
        queue.push(full);
      } else if (entry.isFile()) {
        filePaths.push(full);
      }
    }

    // Batch stat files concurrently in chunks of 32
    for (let i = 0; i < filePaths.length; i += 32) {
      const slice = filePaths.slice(i, i + 32);
      const stats = await Promise.all(
        slice.map((fp) => fs.stat(fp).catch(() => null))
      );
      for (const st of stats) {
        if (!st) {
          denied++;
        } else {
          bytes += st.size || 0;
          files++;
          if (st.mtimeMs > latestMtimeMs) latestMtimeMs = st.mtimeMs;
        }
      }
    }
  }

  while (queue.length > 0 && visited < maxEntries) {
    const batch = queue.splice(0, CONCURRENCY);
    await Promise.all(batch.map((d) => processDir(d)));
  }

  const res = { exists: true, isDir: true, bytes, files, dirs, denied, latestMtimeMs };
  if (cache) cache.set(cacheKey, res);
  return res;
}

async function queryAppxPackages() {
  try {
    const psCmd =
      "Get-AppxPackage | Where-Object { $_.Name -match 'codex|openai|claude|cursor|windsurf|antigravity|gemini|trae|kiro|workbuddy|ollama' } | Select-Object Name, PackageFullName, Version, InstallLocation | ConvertTo-Json -Compress";
    const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', psCmd], {
      timeout: 8000,
      windowsHide: true,
      maxBuffer: 4 * 1024 * 1024,
    });
    const trimmed = (stdout || '').trim();
    if (!trimmed) return [];
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}

async function inspectSqliteBloat(filePath, fileSize) {
  if (fileSize < 50 * 1024 * 1024) return null;
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(filePath, { readOnly: true });
    try {
      const pageSize = db.prepare('PRAGMA page_size').get()?.page_size || 4096;
      const freelistCount = db.prepare('PRAGMA freelist_count').get()?.freelist_count || 0;
      const freelistBytes = pageSize * freelistCount;
      let extraNote = '';
      if (path.basename(filePath).toLowerCase().startsWith('thread_history')) {
        const tbl = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='thread_items'").get();
        if (tbl) {
          const hasImg = db
            .prepare("SELECT 1 AS found FROM thread_items WHERE item_type = 'imageGeneration' LIMIT 1")
            .get();
          if (hasImg) {
            extraNote = '含内嵌生图历史记录，建议清理生图项后 VACUUM 瘦身';
          }
        }
      }
      return { freelistBytes, extraNote };
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

async function readTextSafe(filePath) {
  try {
    return (await fs.readFile(filePath, 'utf8')).trim();
  } catch {
    return '';
  }
}

/**
 * Classify a child directory or file inside an agent root to find cleanable
 * cache, temp, outdated, or bloated DB items.
 */
async function collectCleanableItems(rootPath, agent, role, context = {}) {
  const cleanables = [];
  const seen = new Set();

  function addCleanable(item) {
    const key = item.path.toLowerCase();
    if (seen.has(key)) return;
    if (item.bytes < 64 * 1024 && item.category !== 'outdated') return; // Skip tiny <64KB noise except outdated markers
    seen.add(key);
    cleanables.push(item);
  }

  // Special check: Codex legacy non-MSIX runtime when selected-framework points to WindowsApps
  if (role === 'runtime_cache' && agent.id === 'codex') {
    const sfPath = path.join(rootPath, 'codex-primary-runtime', 'selected-framework');
    const selectedFramework = await readTextSafe(sfPath);
    if (selectedFramework && /WindowsApps/i.test(selectedFramework)) {
      const legacyDeps = path.join(rootPath, 'codex-primary-runtime', 'dependencies');
      const st = await measurePath(legacyDeps);
      if (st.exists && st.bytes > 1024 * 1024) {
        addCleanable({
          id: `cln-${cleanables.length}-${Date.now()}`,
          agentId: agent.id,
          agentName: agent.name,
          agentColor: agent.color,
          path: legacyDeps,
          name: 'codex-primary-runtime\\dependencies',
          isDir: true,
          bytes: st.bytes,
          files: st.files,
          mtimeMs: st.latestMtimeMs,
          category: 'outdated',
          categoryLabel: '过时/冗余',
          safety: 'safe',
          safetyLabel: '安全可清',
          canDelete: true,
          reason: '当前已切换至 WindowsApps MSIX 运行时，此旧版解压依赖目录已不再使用',
        });
      }
    }
  }

  // Walk up to depth 3 inside rootPath to discover cache, temp, outdated, and large DBs
  const queue = [{ dir: rootPath, depth: 0 }];
  const now = Date.now();

  while (queue.length > 0) {
    const { dir, depth } = queue.shift();
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    // Detect multiple version folders inside a `versions` directory
    const baseDirName = path.basename(dir).toLowerCase();
    if (baseDirName === 'versions' && entries.length >= 2) {
      const verDirs = [];
      for (const e of entries) {
        if (!e.isDirectory() || e.isSymbolicLink()) continue;
        const full = path.join(dir, e.name);
        const st = await measurePath(full);
        verDirs.push({ name: e.name, path: full, ...st });
      }
      if (verDirs.length >= 2) {
        verDirs.sort((a, b) => b.latestMtimeMs - a.latestMtimeMs);
        for (let i = 1; i < verDirs.length; i++) {
          const oldV = verDirs[i];
          if (oldV.bytes >= 5 * 1024 * 1024) {
            addCleanable({
              agentId: agent.id,
              agentName: agent.name,
              agentColor: agent.color,
              path: oldV.path,
              name: `versions\\${oldV.name}`,
              isDir: true,
              bytes: oldV.bytes,
              files: oldV.files,
              mtimeMs: oldV.latestMtimeMs,
              category: 'outdated',
              categoryLabel: '过时/冗余',
              safety: 'review',
              safetyLabel: '建议核查',
              canDelete: true,
              reason: `多版本目录中的旧版本残留（最新为 ${verDirs[0].name}）`,
            });
          }
        }
        continue;
      }
    }

    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      const lowerName = entry.name.toLowerCase();

      if (entry.isDirectory()) {
        // Skip node_modules recursion
        if (lowerName === 'node_modules' || lowerName === '.git') continue;

        // 1. Outdated dir pattern
        if (OUTDATED_DIR_PATTERNS.some((re) => re.test(entry.name))) {
          const st = await measurePath(full);
          if (st.bytes > 0) {
            addCleanable({
              agentId: agent.id,
              agentName: agent.name,
              agentColor: agent.color,
              path: full,
              name: path.relative(rootPath, full) || entry.name,
              isDir: true,
              bytes: st.bytes,
              files: st.files,
              mtimeMs: st.latestMtimeMs,
              category: 'outdated',
              categoryLabel: '过时/冗余',
              safety: 'safe',
              safetyLabel: '安全可清',
              canDelete: true,
              reason: '历史回滚副本、旧版服务端或阶段性测试构建残留目录',
            });
          }
          continue;
        }

        // 2. Cache dir
        if (CACHE_DIR_NAMES.has(lowerName) && lowerName !== 'partitions') {
          const st = await measurePath(full);
          if (st.bytes >= 512 * 1024) {
            const isGenImg = lowerName === 'generated_images';
            addCleanable({
              agentId: agent.id,
              agentName: agent.name,
              agentColor: agent.color,
              path: full,
              name: path.relative(rootPath, full) || entry.name,
              isDir: true,
              bytes: st.bytes,
              files: st.files,
              mtimeMs: st.latestMtimeMs,
              category: 'cache',
              categoryLabel: '缓存文件',
              safety: isGenImg ? 'review' : 'safe',
              safetyLabel: isGenImg ? '建议核查' : '安全可清',
              canDelete: true,
              reason: isGenImg
                ? 'AI 生图本地缓存目录（确认成品图已另存到工作目录后可安全清空）'
                : '运行缓存 / 浏览器渲染缓存 / 构建或下载缓存，删除后应用会自动重建',
            });
          }
          continue;
        }

        // 3. Temp / Log dir
        if (TEMP_DIR_NAMES.has(lowerName)) {
          const st = await measurePath(full);
          if (st.bytes >= 256 * 1024) {
            addCleanable({
              agentId: agent.id,
              agentName: agent.name,
              agentColor: agent.color,
              path: full,
              name: path.relative(rootPath, full) || entry.name,
              isDir: true,
              bytes: st.bytes,
              files: st.files,
              mtimeMs: st.latestMtimeMs,
              category: 'temp',
              categoryLabel: '临时/日志',
              safety: 'safe',
              safetyLabel: '安全可清',
              canDelete: true,
              reason: '临时工作文件、崩溃转储或运行日志目录，可安全清理',
            });
          }
          continue;
        }

        // 4. Large session archive directories (e.g. .codex/sessions, .gemini/antigravity/brain)
        if (lowerName === 'sessions' && depth === 0) {
          const st = await measurePath(full);
          if (st.bytes >= 100 * 1024 * 1024) {
            // Find individual giant session files >= 50 MB
            await collectLargeSessionFiles(full, rootPath, agent, addCleanable);
          }
          continue;
        }

        // Recurse deeper for container dirs (LocalCache, Local, Roaming, partitions, etc.)
        const maxDepth = role === 'msix_package_data' || role === 'app_data' ? 3 : 2;
        if (depth < maxDepth) {
          queue.push({ dir: full, depth: depth + 1 });
        }
      } else if (entry.isFile()) {
        let st;
        try {
          st = await fs.stat(full);
        } catch {
          continue;
        }
        const sz = st.size || 0;

        // Large SQLite / VSCDB database bloat inspection
        if (/\.(sqlite|sqlite3|db|vscdb)$/i.test(entry.name) && sz >= 50 * 1024 * 1024) {
          const bloat = await inspectSqliteBloat(full, sz);
          const isLogDb = /^logs_/i.test(entry.name);
          let reason = isLogDb
            ? '体积较大的本地日志数据库，关闭对应智能体后可清理或重建'
            : '大体积本地历史/状态数据库（建议通过导出/压缩 VACUUM 瘦身，勿直接删除）';
          if (bloat?.extraNote) {
            reason = `大体积历史数据库：${bloat.extraNote}；关闭应用后可精简并 VACUUM 回收空间`;
          } else if (bloat && bloat.freelistBytes > 20 * 1024 * 1024) {
            reason = `数据库含 ${formatBytes(bloat.freelistBytes)} 空闲页碎片，可执行 VACUUM 压缩回收`;
          }
          addCleanable({
            agentId: agent.id,
            agentName: agent.name,
            agentColor: agent.color,
            path: full,
            name: path.relative(rootPath, full) || entry.name,
            isDir: false,
            bytes: sz,
            files: 1,
            mtimeMs: st.mtimeMs,
            category: 'bloat_db',
            categoryLabel: '膨胀数据库',
            safety: 'caution',
            safetyLabel: '谨慎/需压缩',
            canDelete: isLogDb,
            reason,
          });
          continue;
        }

        // Outdated backup / dump / temp files >= 5 MB
        if (OUTDATED_FILE_PATTERNS.some((re) => re.test(entry.name)) && sz >= 5 * 1024 * 1024) {
          addCleanable({
            agentId: agent.id,
            agentName: agent.name,
            agentColor: agent.color,
            path: full,
            name: path.relative(rootPath, full) || entry.name,
            isDir: false,
            bytes: sz,
            files: 1,
            mtimeMs: st.mtimeMs,
            category: 'outdated',
            categoryLabel: '过时/冗余',
            safety: 'safe',
            safetyLabel: '安全可清',
            canDelete: true,
            reason: '备份快照、转储或临时后缀文件（.bak / .old / .before-* / .dmp / .tmp）',
          });
          continue;
        }

        // Large log files >= 20 MB
        if (/\.log$/i.test(entry.name) && sz >= 20 * 1024 * 1024) {
          addCleanable({
            agentId: agent.id,
            agentName: agent.name,
            agentColor: agent.color,
            path: full,
            name: path.relative(rootPath, full) || entry.name,
            isDir: false,
            bytes: sz,
            files: 1,
            mtimeMs: st.mtimeMs,
            category: 'temp',
            categoryLabel: '临时/日志',
            safety: 'safe',
            safetyLabel: '安全可清',
            canDelete: true,
            reason: '大体积文本日志文件，清理后不影响主程序功能',
          });
          continue;
        }

        // Large stale archive/json dumps in workspace > 100 MB & > 30 days
        if (
          role === 'workspace' &&
          sz >= 100 * 1024 * 1024 &&
          now - st.mtimeMs > STALE_DAYS_THRESHOLD * DAY_MS &&
          /\.(json|jsonl|zst|zip|log)$/i.test(entry.name)
        ) {
          addCleanable({
            agentId: agent.id,
            agentName: agent.name,
            agentColor: agent.color,
            path: full,
            name: path.relative(rootPath, full) || entry.name,
            isDir: false,
            bytes: sz,
            files: 1,
            mtimeMs: st.mtimeMs,
            category: 'outdated',
            categoryLabel: '过时/冗余',
            safety: 'review',
            safetyLabel: '建议核查',
            canDelete: true,
            reason: `超过 ${STALE_DAYS_THRESHOLD} 天未修改的超大工作区文件（${formatBytes(sz)}），建议核查是否可归档或删除`,
          });
        }
      }
    }
  }

  return cleanables;
}

async function collectLargeSessionFiles(sessionsRoot, agentRoot, agent, addCleanable) {
  const stack = [sessionsRoot];
  while (stack.length > 0) {
    const curr = stack.pop();
    let entries;
    try {
      entries = await fs.readdir(curr, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      const full = path.join(curr, e.name);
      if (e.isDirectory()) {
        stack.push(full);
      } else if (e.isFile()) {
        try {
          const st = await fs.stat(full);
          if (st.size >= 50 * 1024 * 1024) {
            addCleanable({
              agentId: agent.id,
              agentName: agent.name,
              agentColor: agent.color,
              path: full,
              name: path.relative(agentRoot, full),
              isDir: false,
              bytes: st.size,
              files: 1,
              mtimeMs: st.mtimeMs,
              category: 'outdated',
              categoryLabel: '过时/冗余',
              safety: 'review',
              safetyLabel: '建议核查',
              canDelete: true,
              reason: `单条超大历史会话日志（${formatBytes(st.size)}，通常含大量内嵌图片/工具输出），不需要回看该对话时可清理`,
            });
          }
        } catch {}
      }
    }
  }
}

/**
 * Run a full scan of C: drive for AI agent traces, disk usage, and cleanup candidates.
 */
export async function runFullScan(options = {}) {
  const startedAt = Date.now();
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
  const customKeywords = (options.customKeywords || [])
    .map((k) => String(k).trim())
    .filter((k) => k.length >= 2);
  const selectedIds = Array.isArray(options.agentIds)
    ? new Set(options.agentIds.map((id) => String(id).trim()).filter(Boolean))
    : null;

  onProgress({ stage: '正在读取 C 盘空间概览...', percent: 3 });
  const driveInfo = await getCDriveInfo({ fresh: true });

  let catalog = getAgentCatalog();
  if (selectedIds !== null) {
    catalog = catalog.filter((a) => selectedIds.has(a.id));
  }
  if (customKeywords.length > 0) {
    const home = os.homedir();
    const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    const customPaths = [];
    for (const kw of customKeywords) {
      customPaths.push(
        { path: path.join(home, `.${kw}`), role: 'data', inspectChildren: true },
        { path: path.join(home, kw), role: 'workspace', inspectChildren: true },
        { path: path.join(appData, kw), role: 'app_data', inspectChildren: true },
        { path: path.join(localAppData, kw), role: 'app_data', inspectChildren: true },
        { path: path.join(home, 'Documents', kw), role: 'workspace', inspectChildren: true }
      );
    }
    catalog.push({
      id: 'custom',
      name: `自定义关键词 (${customKeywords.join(', ')})`,
      shortName: '自定义',
      color: '#5F6368',
      description: '用户自定义的智能体目录关键词匹配项',
      paths: customPaths,
      packagePrefixes: [],
      appxRegex: null,
      tempRegex: null,
      werRegex: null,
      ideExtRegex: null,
    });
  }

  const sysPaths = getSystemScanPaths();
  const ideRoots = getIdeExtensionRoots();

  const needAppx = catalog.some((a) => Boolean(a.appxRegex));
  const needPackages = catalog.some((a) => a.packagePrefixes && a.packagePrefixes.length > 0);
  const needTemp = catalog.some((a) => Boolean(a.tempRegex));
  const needWer = catalog.some((a) => Boolean(a.werRegex));
  const needIdeExt = catalog.some((a) => Boolean(a.ideExtRegex));

  onProgress({ stage: needAppx ? '正在检测 WindowsApps / MSIX 智能体安装包...' : '正在准备扫描目录...', percent: 8 });
  const appxPackages = needAppx ? await queryAppxPackages() : [];

  // Pre-list Packages, Temp, WER, and IDE extension directories only when needed
  const [pkgEntries, tempEntries, werEntries] = await Promise.all([
    needPackages ? fs.readdir(sysPaths.packagesRoot, { withFileTypes: true }).catch(() => []) : [],
    needTemp ? fs.readdir(sysPaths.tempRoot, { withFileTypes: true }).catch(() => []) : [],
    needWer ? fs.readdir(sysPaths.werRoot, { withFileTypes: true }).catch(() => []) : [],
  ]);

  const ideExtLists = needIdeExt
    ? await Promise.all(
        ideRoots.map(async (root) => ({
          root,
          entries: await fs.readdir(root, { withFileTypes: true }).catch(() => []),
        }))
      )
    : [];

  // Check Codex active MSIX framework pointer if present
  const codexSelectedFramework = await readTextSafe(
    path.join(os.homedir(), '.cache', 'codex-runtimes', 'codex-primary-runtime', 'selected-framework')
  );

  const traces = [];
  const cleanables = [];
  const seenTracePaths = new Set();
  const seenCleanablePaths = new Set();
  const agentStatsMap = new Map();

  let runningTotalBytes = 0;
  let runningReclaimableBytes = 0;

  function registerTrace(agent, trace) {
    const key = trace.path.toLowerCase();
    if (seenTracePaths.has(key)) return;
    seenTracePaths.add(key);
    traces.push(trace);
    runningTotalBytes += trace.bytes;
    const st = agentStatsMap.get(agent.id);
    st.totalBytes += trace.bytes;
    st.files += trace.files;
    st.traceCount += 1;
  }

  function registerCleanable(item) {
    const key = item.path.toLowerCase();
    if (seenCleanablePaths.has(key)) return;
    seenCleanablePaths.add(key);
    const id = `item-${cleanables.length + 1}`;
    const fullItem = { ...item, id };
    cleanables.push(fullItem);
    if (fullItem.safety !== 'caution' || fullItem.canDelete) {
      runningReclaimableBytes += fullItem.bytes;
      const st = agentStatsMap.get(item.agentId);
      if (st) {
        st.reclaimableBytes += fullItem.bytes;
        st.cleanableCount += 1;
      }
    } else {
      const st = agentStatsMap.get(item.agentId);
      if (st) st.cleanableCount += 1;
    }
  }

  for (let idx = 0; idx < catalog.length; idx++) {
    const agent = catalog[idx];
    agentStatsMap.set(agent.id, {
      id: agent.id,
      name: agent.name,
      shortName: agent.shortName,
      color: agent.color,
      description: agent.description,
      totalBytes: 0,
      reclaimableBytes: 0,
      files: 0,
      traceCount: 0,
      cleanableCount: 0,
    });

    const pct = Math.round(12 + (idx / catalog.length) * 80);
    onProgress({
      stage: `正在扫描 ${agent.name}...`,
      percent: pct,
      currentAgent: agent.name,
      foundTraces: traces.length,
      totalBytes: runningTotalBytes,
      reclaimableBytes: runningReclaimableBytes,
    });

    // 1. Known paths
    for (const pDef of agent.paths) {
      const st = await measurePath(pDef.path);
      if (!st.exists) continue;
      registerTrace(agent, {
        id: `trace-${traces.length + 1}`,
        agentId: agent.id,
        agentName: agent.name,
        agentColor: agent.color,
        path: pDef.path,
        role: pDef.role,
        roleLabel: mapRoleLabel(pDef.role),
        isDir: st.isDir,
        bytes: st.bytes,
        files: st.files,
        dirs: st.dirs,
        denied: st.denied,
        mtimeMs: st.latestMtimeMs,
      });

      // Whole-directory cleanup markers
      if (pDef.role === 'updater_cache' || pDef.role === 'outdated_test') {
        if (st.bytes >= 256 * 1024) {
          registerCleanable({
            agentId: agent.id,
            agentName: agent.name,
            agentColor: agent.color,
            path: pDef.path,
            name: path.basename(pDef.path),
            isDir: st.isDir,
            bytes: st.bytes,
            files: st.files,
            mtimeMs: st.latestMtimeMs,
            category: pDef.role === 'updater_cache' ? 'cache' : 'outdated',
            categoryLabel: pDef.role === 'updater_cache' ? '缓存文件' : '过时/冗余',
            safety: 'safe',
            safetyLabel: '安全可清',
            canDelete: true,
            reason:
              pDef.role === 'updater_cache'
                ? '客户端自动更新下载缓存目录，更新完成后可安全清理'
                : '历史测试/候选隔离目录，不再使用时可安全清理',
          });
        }
      } else if (st.isDir && pDef.inspectChildren && st.bytes > 0) {
        const items = await collectCleanableItems(pDef.path, agent, pDef.role);
        for (const it of items) registerCleanable(it);
      }
    }

    // 2. AppData\Local\Packages (MSIX container data)
    for (const pe of pkgEntries) {
      if (!pe.isDirectory()) continue;
      if (agent.packagePrefixes.some((pref) => pe.name.toLowerCase().startsWith(pref.toLowerCase()))) {
        const full = path.join(sysPaths.packagesRoot, pe.name);
        const st = await measurePath(full);
        if (st.exists && st.bytes > 0) {
          registerTrace(agent, {
            id: `trace-${traces.length + 1}`,
            agentId: agent.id,
            agentName: agent.name,
            agentColor: agent.color,
            path: full,
            role: 'msix_package_data',
            roleLabel: 'MSIX 应用数据',
            isDir: true,
            bytes: st.bytes,
            files: st.files,
            dirs: st.dirs,
            denied: st.denied,
            mtimeMs: st.latestMtimeMs,
          });
          const items = await collectCleanableItems(full, agent, 'msix_package_data');
          for (const it of items) registerCleanable(it);
        }
      }
    }

    // 3. WindowsApps / AppX installed packages
    if (agent.appxRegex) {
      const matchedPkgs = appxPackages.filter((p) => agent.appxRegex.test(p.Name || ''));
      // Group runtime packages to detect outdated versions
      const runtimePkgs = matchedPkgs.filter((p) => /PrimaryRuntime/i.test(p.Name || ''));
      for (const pkg of matchedPkgs) {
        if (!pkg.InstallLocation) continue;
        const st = await measurePath(pkg.InstallLocation);
        if (!st.exists) continue;
        registerTrace(agent, {
          id: `trace-${traces.length + 1}`,
          agentId: agent.id,
          agentName: agent.name,
          agentColor: agent.color,
          path: pkg.InstallLocation,
          role: 'msix_program',
          roleLabel: `MSIX 安装包 (v${pkg.Version || '?'})`,
          isDir: true,
          bytes: st.bytes,
          files: st.files,
          dirs: st.dirs,
          denied: st.denied,
          mtimeMs: st.latestMtimeMs,
        });

        // Flag outdated MSIX runtime if multiple exist and this one is not selected
        if (
          runtimePkgs.length > 1 &&
          /PrimaryRuntime/i.test(pkg.Name || '') &&
          codexSelectedFramework &&
          pkg.InstallLocation.toLowerCase() !== codexSelectedFramework.toLowerCase()
        ) {
          registerCleanable({
            agentId: agent.id,
            agentName: agent.name,
            agentColor: agent.color,
            path: pkg.InstallLocation,
            name: `${pkg.Name} (v${pkg.Version})`,
            isDir: true,
            bytes: st.bytes,
            files: st.files,
            mtimeMs: st.latestMtimeMs,
            category: 'outdated',
            categoryLabel: '过时/冗余',
            safety: 'caution',
            safetyLabel: '需命令行卸载',
            canDelete: false,
            appxFullName: pkg.PackageFullName,
            reason: `旧版 MSIX 运行时包（当前生效为 ${path.basename(codexSelectedFramework)}），关闭应用后可用 Remove-AppxPackage 卸载`,
          });
        }
      }
    }

    // 4. IDE AI Extensions
    if (agent.ideExtRegex) {
      for (const ide of ideExtLists) {
        for (const e of ide.entries) {
          if (!e.isDirectory()) continue;
          if (agent.ideExtRegex.test(e.name)) {
            const full = path.join(ide.root, e.name);
            const st = await measurePath(full);
            if (st.exists && st.bytes > 0) {
              registerTrace(agent, {
                id: `trace-${traces.length + 1}`,
                agentId: agent.id,
                agentName: agent.name,
                agentColor: agent.color,
                path: full,
                role: 'ide_extension',
                roleLabel: 'IDE 插件',
                isDir: true,
                bytes: st.bytes,
                files: st.files,
                dirs: st.dirs,
                denied: st.denied,
                mtimeMs: st.latestMtimeMs,
              });
            }
          }
        }
      }
    }

    // 5. Temp folder traces
    if (agent.tempRegex) {
      let tempGroupBytes = 0;
      let tempGroupCount = 0;
      const tempMatches = [];
      for (const te of tempEntries) {
        if (!agent.tempRegex.test(te.name)) continue;
        const full = path.join(sysPaths.tempRoot, te.name);
        const st = await measurePath(full);
        if (!st.exists) continue;
        tempGroupBytes += st.bytes;
        tempGroupCount += st.files;
        tempMatches.push({ path: full, name: te.name, isDir: st.isDir, bytes: st.bytes, files: st.files, mtimeMs: st.latestMtimeMs });
      }
      for (const tm of tempMatches) {
        if (tm.bytes >= 128 * 1024) {
          registerTrace(agent, {
            id: `trace-${traces.length + 1}`,
            agentId: agent.id,
            agentName: agent.name,
            agentColor: agent.color,
            path: tm.path,
            role: 'temp_trace',
            roleLabel: '系统 Temp 残留',
            isDir: tm.isDir,
            bytes: tm.bytes,
            files: tm.files,
            dirs: 0,
            denied: 0,
            mtimeMs: tm.mtimeMs,
          });
          registerCleanable({
            agentId: agent.id,
            agentName: agent.name,
            agentColor: agent.color,
            path: tm.path,
            name: `Temp\\${tm.name}`,
            isDir: tm.isDir,
            bytes: tm.bytes,
            files: tm.files,
            mtimeMs: tm.mtimeMs,
            category: 'temp',
            categoryLabel: '临时/日志',
            safety: 'safe',
            safetyLabel: '安全可清',
            canDelete: true,
            reason: 'Windows Temp 目录中的智能体临时/剪贴板缓存文件，可安全清理',
          });
        }
      }
    }

    // 6. Windows Error Reporting (WER) crash reports
    if (agent.werRegex) {
      for (const we of werEntries) {
        if (!agent.werRegex.test(we.name)) continue;
        const full = path.join(sysPaths.werRoot, we.name);
        const st = await measurePath(full);
        if (!st.exists) continue;
        registerTrace(agent, {
          id: `trace-${traces.length + 1}`,
          agentId: agent.id,
          agentName: agent.name,
          agentColor: agent.color,
          path: full,
          role: 'wer_crash',
          roleLabel: '崩溃报告',
          isDir: st.isDir,
          bytes: st.bytes,
          files: st.files,
          dirs: st.dirs,
          denied: st.denied,
          mtimeMs: st.latestMtimeMs,
        });
        if (st.bytes > 0) {
          registerCleanable({
            agentId: agent.id,
            agentName: agent.name,
            agentColor: agent.color,
            path: full,
            name: `WER\\${we.name.slice(0, 48)}`,
            isDir: st.isDir,
            bytes: st.bytes,
            files: st.files,
            mtimeMs: st.latestMtimeMs,
            category: 'temp',
            categoryLabel: '临时/日志',
            safety: 'safe',
            safetyLabel: '安全可清',
            canDelete: true,
            reason: 'Windows 应用程序崩溃/无响应归档报告，可安全删除',
          });
        }
      }
    }
  }

  onProgress({ stage: '正在生成可清理分析报告...', percent: 96 });

  traces.sort((a, b) => b.bytes - a.bytes);
  cleanables.sort((a, b) => b.bytes - a.bytes);

  const agents = Array.from(agentStatsMap.values())
    .filter((a) => a.traceCount > 0)
    .sort((a, b) => b.totalBytes - a.totalBytes);

  // Category totals (non-overlapping by path)
  const categorySummary = {
    cache: { label: '缓存文件', bytes: 0, count: 0, color: '#34A853' },
    temp: { label: '临时/日志', bytes: 0, count: 0, color: '#4285F4' },
    outdated: { label: '过时/冗余', bytes: 0, count: 0, color: '#FBBC04' },
    bloat_db: { label: '膨胀数据库', bytes: 0, count: 0, color: '#EA4335' },
  };
  let safeReclaimableBytes = 0;
  let reviewReclaimableBytes = 0;
  let cautionBloatBytes = 0;

  for (const item of cleanables) {
    if (categorySummary[item.category]) {
      categorySummary[item.category].bytes += item.bytes;
      categorySummary[item.category].count += 1;
    }
    if (item.safety === 'safe') safeReclaimableBytes += item.bytes;
    else if (item.safety === 'review') reviewReclaimableBytes += item.bytes;
    else cautionBloatBytes += item.bytes;
  }

  const durationMs = Date.now() - startedAt;
  onProgress({ stage: '扫描完成', percent: 100 });

  return {
    scannedAt: new Date().toISOString(),
    durationMs,
    hostname: os.hostname(),
    username: os.userInfo().username,
    drive: driveInfo,
    summary: {
      totalAgentBytes: runningTotalBytes,
      agentPercentOfDrive: driveInfo.totalBytes > 0 ? Number(((runningTotalBytes / driveInfo.totalBytes) * 100).toFixed(2)) : 0,
      reclaimableBytes: safeReclaimableBytes + reviewReclaimableBytes,
      safeReclaimableBytes,
      reviewReclaimableBytes,
      cautionBloatBytes,
      traceCount: traces.length,
      cleanableCount: cleanables.length,
      detectedAgentsCount: agents.length,
    },
    categorySummary,
    agents,
    traces,
    cleanables,
  };
}

function mapRoleLabel(role) {
  const map = {
    data: '核心数据目录',
    app_data: '应用数据目录',
    runtime_cache: '运行时缓存',
    local_runtime: '本地运行时',
    workspace: '工作区项目',
    program: '主程序安装目录',
    cli: '全局 CLI 包',
    skill_env: 'Skill 虚拟环境',
    updater_cache: '更新下载缓存',
    outdated_test: '测试/候选目录',
    ext_storage: '扩展存储',
    models: '本地模型目录',
    cache: '缓存目录',
    config: '配置文件',
  };
  return map[role] || '智能体痕迹';
}
