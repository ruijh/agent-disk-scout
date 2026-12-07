import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { measurePath } from './scanner.mjs';

const execFileAsync = promisify(execFile);

const FORBIDDEN_PREFIXES = [
  'c:\\windows',
  'c:\\program files',
  'c:\\program files (x86)',
  'c:\\system volume information',
  'c:\\$recycle.bin',
];

const FORBIDDEN_EXACT = () => {
  const home = os.homedir().toLowerCase();
  const appData = (process.env.APPDATA || path.join(home, 'AppData', 'Roaming')).toLowerCase();
  const localAppData = (process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')).toLowerCase();
  return new Set([
    'c:\\',
    'c:\\users',
    'c:\\programdata',
    home,
    path.join(home, 'appdata'),
    appData,
    localAppData,
    path.join(localAppData, 'packages'),
    path.join(localAppData, 'programs'),
    path.join(localAppData, 'temp'),
    path.join(home, 'documents'),
    path.join(home, 'desktop'),
    path.join(home, 'downloads'),
  ]);
};

function isPathAllowedForDeletion(targetPath) {
  const resolved = path.resolve(targetPath);
  const lower = resolved.toLowerCase();
  if (!lower.startsWith('c:\\')) return false;
  if (lower.length < 10) return false;
  for (const fp of FORBIDDEN_PREFIXES) {
    if (lower === fp || lower.startsWith(fp + '\\')) return false;
  }
  if (FORBIDDEN_EXACT().has(lower)) {
    return false;
  }
  return true;
}

/**
 * Open a file or directory in Windows File Explorer.
 */
export async function openInExplorer(targetPath) {
  const resolved = path.resolve(targetPath);
  try {
    const st = await fs.lstat(resolved);
    if (st.isDirectory()) {
      await execFileAsync('explorer.exe', [resolved], { windowsHide: false }).catch(() => {});
    } else {
      await execFileAsync('explorer.exe', [`/select,${resolved}`], { windowsHide: false }).catch(() => {});
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/**
 * Safely delete selected paths (moving to Windows Recycle Bin by default).
 */
export async function cleanPaths(targetPaths = [], options = {}) {
  const useRecycleBin = options.permanent !== true;
  const results = [];
  let totalFreedBytes = 0;

  for (const rawPath of targetPaths) {
    const resolved = path.resolve(String(rawPath));
    if (!isPathAllowedForDeletion(resolved)) {
      results.push({ path: resolved, ok: false, freedBytes: 0, error: '路径受系统保护，拒绝删除' });
      continue;
    }

    const before = await measurePath(resolved);
    if (!before.exists) {
      results.push({ path: resolved, ok: false, freedBytes: 0, error: '路径不存在或已删除' });
      continue;
    }

    try {
      if (useRecycleBin) {
        const escaped = resolved.replace(/'/g, "''");
        const psScript = `
          Add-Type -AssemblyName Microsoft.VisualBasic
          $p = '${escaped}'
          if (Test-Path -LiteralPath $p -PathType Container) {
            [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($p, 'OnlyErrorDialogs', 'SendToRecycleBin')
          } elseif (Test-Path -LiteralPath $p -PathType Leaf) {
            [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p, 'OnlyErrorDialogs', 'SendToRecycleBin')
          }
        `;
        await execFileAsync('powershell.exe', ['-NoProfile', '-Command', psScript], {
          timeout: 120000,
          windowsHide: true,
        });
      } else {
        await fs.rm(resolved, { recursive: true, force: true });
      }

      const after = await measurePath(resolved);
      const freed = Math.max(0, before.bytes - (after.exists ? after.bytes : 0));
      totalFreedBytes += freed;
      results.push({
        path: resolved,
        ok: !after.exists,
        freedBytes: freed,
        method: useRecycleBin ? 'recycle_bin' : 'permanent',
        error: after.exists ? '部分文件可能正被占用' : null,
      });
    } catch (err) {
      const after = await measurePath(resolved);
      const freed = Math.max(0, before.bytes - (after.exists ? after.bytes : 0));
      totalFreedBytes += freed;
      results.push({
        path: resolved,
        ok: false,
        freedBytes: freed,
        error: err.stderr?.trim() || err.message || '删除失败（文件可能正在使用或缺少权限）',
      });
    }
  }

  return {
    totalFreedBytes,
    deletedCount: results.filter((r) => r.ok).length,
    failedCount: results.filter((r) => !r.ok).length,
    results,
  };
}
