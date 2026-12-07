import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { formatBytes, measurePath, getCDriveInfo, runFullScan } from '../src/scanner.mjs';
import { generateMarkdownReport, generateHtmlReport } from '../src/report.mjs';
import { cleanPaths } from '../src/cleaner.mjs';
import { createAppServer } from '../src/server.mjs';

test('formatBytes formats sizes cleanly', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.00 KB');
  assert.equal(formatBytes(5 * 1024 * 1024), '5.00 MB');
  assert.equal(formatBytes(2.5 * 1024 ** 3), '2.50 GB');
});

test('measurePath accurately calculates nested file bytes and counts', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ads-test-'));
  try {
    await fs.mkdir(path.join(tmpDir, 'sub'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'a.txt'), 'hello world'); // 11 bytes
    await fs.writeFile(path.join(tmpDir, 'sub', 'b.bin'), Buffer.alloc(4096));
    const st = await measurePath(tmpDir);
    assert.equal(st.exists, true);
    assert.equal(st.isDir, true);
    assert.equal(st.files, 2);
    assert.equal(st.dirs, 1);
    assert.equal(st.bytes, 4107);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('getCDriveInfo returns valid drive metrics', async () => {
  const info = await getCDriveInfo();
  assert.equal(info.drive, 'C:');
  assert.ok(info.totalBytes > 0);
  assert.ok(info.usedPercent >= 0 && info.usedPercent <= 100);
});

test('report generators output structured Markdown and HTML cleanup reports', () => {
  const mockScan = {
    scannedAt: '2026-12-07T03:00:00.000Z',
    durationMs: 2450,
    hostname: 'TEST-PC',
    username: 'tester',
    drive: { drive: 'C:', totalBytes: 300 * 1024 ** 3, usedBytes: 220 * 1024 ** 3, freeBytes: 80 * 1024 ** 3, usedPercent: 73.3 },
    summary: {
      totalAgentBytes: 12 * 1024 ** 3,
      agentPercentOfDrive: 4.0,
      reclaimableBytes: 3 * 1024 ** 3,
      safeReclaimableBytes: 2 * 1024 ** 3,
      reviewReclaimableBytes: 1 * 1024 ** 3,
      cautionBloatBytes: 500 * 1024 ** 2,
      traceCount: 4,
      cleanableCount: 2,
      detectedAgentsCount: 1,
    },
    agents: [
      { id: 'codex', name: 'OpenAI Codex', color: '#4285F4', totalBytes: 12 * 1024 ** 3, reclaimableBytes: 3 * 1024 ** 3, files: 1200, traceCount: 4 },
    ],
    traces: [
      { agentName: 'OpenAI Codex', roleLabel: '核心数据目录', bytes: 12 * 1024 ** 3, files: 1200, mtimeMs: Date.now(), path: 'C:\\Users\\tester\\.codex' },
    ],
    cleanables: [
      {
        category: 'cache',
        categoryLabel: '缓存文件',
        safety: 'safe',
        safetyLabel: '安全可清',
        agentName: 'OpenAI Codex',
        bytes: 2 * 1024 ** 3,
        mtimeMs: Date.now(),
        path: 'C:\\Users\\tester\\.codex\\generated_images',
        reason: '生图缓存可清理',
      },
      {
        category: 'outdated',
        categoryLabel: '过时/冗余',
        safety: 'review',
        safetyLabel: '建议核查',
        agentName: 'OpenAI Codex',
        bytes: 1 * 1024 ** 3,
        mtimeMs: Date.now(),
        path: 'C:\\Users\\tester\\.cache\\codex-runtimes\\previous',
        reason: '旧版运行时残留',
      },
    ],
  };

  const md = generateMarkdownReport(mockScan);
  assert.match(md, /智能体 C 盘空间与可清理分析报告/);
  assert.match(md, /OpenAI Codex/);
  assert.match(md, /缓存文件/);
  assert.match(md, /过时\/冗余/);

  const html = generateHtmlReport(mockScan);
  assert.match(html, /<!doctype html>/i);
  assert.match(html, /Agent Disk Scout/);
  assert.match(html, /generated_images/);
});

test('cleanPaths blocks protected Windows system and user root directories', async () => {
  const res = await cleanPaths(
    [
      'C:\\Windows',
      'C:\\Program Files\\WindowsApps',
      'C:\\Users',
      os.homedir(),
      path.join(os.homedir(), 'AppData', 'Local'),
    ],
    { permanent: true }
  );
  assert.equal(res.deletedCount, 0);
  assert.equal(res.failedCount, 5);
  for (const r of res.results) {
    assert.equal(r.ok, false);
    assert.match(r.error, /保护/);
  }
});

test('runFullScan respects empty agentIds selection cleanly', async () => {
  const res = await runFullScan({ agentIds: [] });
  assert.equal(res.agents.length, 0);
  assert.equal(res.traces.length, 0);
  assert.equal(res.summary.totalAgentBytes, 0);
});

test('HTTP server serves Google-styled UI, agents catalog, and health API', async () => {
  const server = createAppServer({ autoShutdown: false });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    const hRes = await fetch(`${base}/api/health`);
    assert.equal(hRes.status, 200);
    const health = await hRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.drive.drive, 'C:');

    const agRes = await fetch(`${base}/api/agents`);
    assert.equal(agRes.status, 200);
    const agData = await agRes.json();
    assert.equal(agData.ok, true);
    assert.ok(Array.isArray(agData.agents) && agData.agents.length >= 9);
    assert.ok(agData.agents.some((a) => a.id === 'codex'));

    const idxRes = await fetch(`${base}/`);
    assert.equal(idxRes.status, 200);
    const html = await idxRes.text();
    assert.match(html, /Agent Disk Scout/);
    assert.match(html, /homeAgentCheckGrid/);

    const cssRes = await fetch(`${base}/styles.css`);
    assert.equal(cssRes.status, 200);
    const jsRes = await fetch(`${base}/app.js`);
    assert.equal(jsRes.status, 200);

    // Security: block cross-origin POST requests (CSRF protection)
    const csrfRes = await fetch(`${base}/api/clean`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ paths: ['C:\\Windows'] }),
    });
    assert.equal(csrfRes.status, 403);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
