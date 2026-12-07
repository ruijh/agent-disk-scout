import http from 'node:http';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { runFullScan, getCDriveInfo } from './scanner.mjs';
import { getAgentCatalog } from './agents.mjs';
import { openInExplorer, cleanPaths } from './cleaner.mjs';
import { generateHtmlReport, generateMarkdownReport } from './report.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const USER_DATA_DIR = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
  'AgentDiskScout'
);
const REPORTS_DIR = path.join(USER_DATA_DIR, 'reports');
const APP_PROFILE_DIR = path.join(USER_DATA_DIR, 'app-profile');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

let latestScan = null;
let isScanning = false;

function parseArgs(argv) {
  const args = { port: 0, noWindow: false };
  for (const a of argv) {
    if (a === '--no-window') args.noWindow = true;
    if (a.startsWith('--port=')) args.port = Number(a.slice('--port='.length)) || 0;
  }
  return args;
}

const MAX_JSON_BODY_BYTES = 1024 * 1024; // 1 MB

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_JSON_BODY_BYTES) {
      throw new Error('Request body too large');
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  return raw ? JSON.parse(raw) : {};
}

function isAllowedLocalHost(hostHeader) {
  if (!hostHeader) return false;
  return /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(hostHeader.trim());
}

function isAllowedOrigin(originHeader, hostHeader) {
  if (!originHeader) return true; // Non-browser / same-origin requests without Origin header
  try {
    const u = new URL(originHeader);
    if (u.protocol !== 'http:') return false;
    return u.host.toLowerCase() === String(hostHeader || '').trim().toLowerCase();
  } catch {
    return false;
  }
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function findDesktopBrowser() {
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ];
  for (const c of candidates) {
    if (fsSync.existsSync(c)) return c;
  }
  return null;
}

export function createAppServer({ autoShutdown = false } = {}) {
  const server = http.createServer(async (req, res) => {
    try {
      // Guard against DNS rebinding and cross-origin CSRF requests
      const hostHeader = req.headers.host || '';
      if (!isAllowedLocalHost(hostHeader)) {
        return sendJson(res, 403, { ok: false, error: 'Forbidden host' });
      }
      if (req.method !== 'GET' && req.method !== 'HEAD' && !isAllowedOrigin(req.headers.origin, hostHeader)) {
        return sendJson(res, 403, { ok: false, error: 'Forbidden cross-origin request' });
      }

      const url = new URL(req.url, 'http://127.0.0.1');
      const pathname = url.pathname;

      if (pathname === '/api/health' && req.method === 'GET') {
        const drive = await getCDriveInfo();
        return sendJson(res, 200, { ok: true, isScanning, hasResult: Boolean(latestScan), drive });
      }

      if (pathname === '/api/agents' && req.method === 'GET') {
        const agents = getAgentCatalog().map(({ id, name, shortName, color, description }) => ({
          id,
          name,
          shortName,
          color,
          description,
        }));
        return sendJson(res, 200, { ok: true, agents });
      }

      if (pathname === '/api/scan/latest' && req.method === 'GET') {
        return sendJson(res, 200, { ok: true, scan: latestScan });
      }

      if (pathname === '/api/scan/stream' && req.method === 'GET') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });

        const sendEvent = (event, data) => {
          if (!res.writableEnded) {
            res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
          }
        };

        if (isScanning) {
          sendEvent('error', { message: '已有扫描任务正在运行中，请稍候。' });
          return res.end();
        }

        const kwParam = url.searchParams.get('keywords') || '';
        const customKeywords = kwParam
          .split(/[,，\s]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        const hasAgentsParam = url.searchParams.has('agents');
        const agentsParam = url.searchParams.get('agents') || '';
        const agentIds = hasAgentsParam
          ? agentsParam
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : null;

        isScanning = true;
        try {
          const result = await runFullScan({
            agentIds,
            customKeywords,
            onProgress: (p) => sendEvent('progress', p),
          });
          latestScan = result;
          sendEvent('complete', result);
        } catch (err) {
          sendEvent('error', { message: err.message || '扫描发生异常' });
        } finally {
          isScanning = false;
          res.end();
        }
        return;
      }

      if (pathname === '/api/scan' && req.method === 'POST') {
        if (isScanning) return sendJson(res, 409, { ok: false, error: '扫描正在进行中' });
        const body = await readJsonBody(req);
        isScanning = true;
        try {
          const result = await runFullScan({
            agentIds: Array.isArray(body.agentIds) ? body.agentIds : null,
            customKeywords: body.customKeywords || [],
          });
          latestScan = result;
          return sendJson(res, 200, { ok: true, scan: result });
        } finally {
          isScanning = false;
        }
      }

      if (pathname === '/api/open' && req.method === 'POST') {
        const body = await readJsonBody(req);
        if (!body.path) return sendJson(res, 400, { ok: false, error: '缺少 path 参数' });
        const r = await openInExplorer(body.path);
        return sendJson(res, r.ok ? 200 : 400, r);
      }

      if (pathname === '/api/clean' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const paths = Array.isArray(body.paths) ? body.paths : [];
        if (paths.length === 0) return sendJson(res, 400, { ok: false, error: '未选择任何清理项' });
        const result = await cleanPaths(paths, { permanent: Boolean(body.permanent) });
        const drive = await getCDriveInfo({ fresh: true });
        return sendJson(res, 200, { ok: true, ...result, drive });
      }

      if (pathname === '/api/export' && req.method === 'POST') {
        if (!latestScan) return sendJson(res, 400, { ok: false, error: '请先完成一次扫描再导出报告' });
        const body = await readJsonBody(req);
        const format = ['html', 'md', 'json'].includes(body.format) ? body.format : 'html';
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const ext = format === 'md' ? 'md' : format;
        const filename = `Agent-Disk-Cleanup-Report-${stamp}.${ext}`;

        let content;
        if (format === 'html') content = generateHtmlReport(latestScan);
        else if (format === 'md') content = generateMarkdownReport(latestScan);
        else content = JSON.stringify(latestScan, null, 2);

        const targetDir = body.saveToDesktop ? path.join(os.homedir(), 'Desktop') : REPORTS_DIR;
        await fs.mkdir(targetDir, { recursive: true });
        const filePath = path.join(targetDir, filename);
        await fs.writeFile(filePath, content, 'utf8');

        return sendJson(res, 200, { ok: true, filePath, filename, format });
      }

      if (pathname === '/api/shutdown' && req.method === 'POST') {
        sendJson(res, 200, { ok: true });
        if (autoShutdown) {
          setTimeout(() => process.exit(0), 250);
        }
        return;
      }

      // Static files from public/
      const safeRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const fullStatic = path.resolve(PUBLIC_DIR, safeRel);
      const publicPrefix = PUBLIC_DIR.endsWith(path.sep) ? PUBLIC_DIR : PUBLIC_DIR + path.sep;
      if (fullStatic !== PUBLIC_DIR && !fullStatic.startsWith(publicPrefix)) {
        res.writeHead(403);
        return res.end('Forbidden');
      }

      try {
        const data = await fs.readFile(fullStatic);
        const ext = path.extname(fullStatic).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'no-cache',
        });
        return res.end(data);
      } catch {
        res.writeHead(404);
        return res.end('Not Found');
      }
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: err.message || 'Internal Server Error' });
    }
  });

  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const args = parseArgs(process.argv.slice(2));
  const server = createAppServer({ autoShutdown: !args.noWindow });

  server.listen(args.port, '127.0.0.1', () => {
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : args.port;
    const appUrl = `http://127.0.0.1:${port}`;
    console.log(`Agent Disk Scout running at ${appUrl}`);

    // Pre-warm C: drive info cache immediately so the UI loads instantaneously
    getCDriveInfo({ fresh: true }).catch(() => {});

    if (!args.noWindow) {
      const browser = findDesktopBrowser();
      if (browser) {
        fsSync.mkdirSync(APP_PROFILE_DIR, { recursive: true });
        const child = spawn(
          browser,
          [
            `--app=${appUrl}`,
            '--window-size=1320,860',
            '--disable-extensions',
            '--no-first-run',
            '--no-default-browser-check',
            '--proxy-bypass-list=127.0.0.1;localhost',
            `--user-data-dir=${APP_PROFILE_DIR}`,
          ],
          { detached: false, stdio: 'ignore' }
        );
        child.on('exit', () => {
          setTimeout(() => {
            server.close(() => process.exit(0));
          }, 500);
        });
      } else {
        spawn('cmd.exe', ['/c', 'start', '', appUrl], { detached: true, stdio: 'ignore' }).unref();
      }
    }
  });
}
