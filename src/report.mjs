import { formatBytes } from './scanner.mjs';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtDate(ms) {
  if (!ms) return '-';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '-';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function generateMarkdownReport(scan) {
  const lines = [];
  lines.push('# 智能体 C 盘空间与可清理分析报告');
  lines.push('');
  lines.push(`- **扫描时间**：${new Date(scan.scannedAt).toLocaleString('zh-CN')}`);
  lines.push(`- **主机 / 用户**：${scan.hostname} / ${scan.username}`);
  lines.push(`- **扫描耗时**：${(scan.durationMs / 1000).toFixed(2)} 秒`);
  lines.push(
    `- **C 盘概览**：总容量 ${formatBytes(scan.drive.totalBytes)}｜已用 ${formatBytes(scan.drive.usedBytes)} (${scan.drive.usedPercent}%)｜剩余 ${formatBytes(scan.drive.freeBytes)}`
  );
  lines.push(`- **智能体总占用**：**${formatBytes(scan.summary.totalAgentBytes)}**（命中 ${scan.summary.detectedAgentsCount} 类智能体，${scan.summary.traceCount} 处目录/文件）`);
  lines.push(
    `- **建议可清理空间**：**${formatBytes(scan.summary.reclaimableBytes)}**（安全可清 ${formatBytes(scan.summary.safeReclaimableBytes)}｜建议核查 ${formatBytes(scan.summary.reviewReclaimableBytes)}｜另检测到膨胀数据库 ${formatBytes(scan.summary.cautionBloatBytes)}）`
  );
  lines.push('');

  lines.push('## 一、按智能体空间汇总');
  lines.push('');
  lines.push('| 智能体 | 总占用空间 | 可清理空间 | 文件数 | 痕迹数 |');
  lines.push('| :--- | ---: | ---: | ---: | ---: |');
  for (const a of scan.agents) {
    lines.push(`| ${a.name} | ${formatBytes(a.totalBytes)} | ${formatBytes(a.reclaimableBytes)} | ${a.files.toLocaleString()} | ${a.traceCount} |`);
  }
  lines.push('');

  lines.push('## 二、可清理目录与文件清单（过时 / 缓存 / 临时 / 膨胀库）');
  lines.push('');
  lines.push('| 类型 | 建议级别 | 智能体 | 占用空间 | 最后修改 | 路径 | 清理说明 |');
  lines.push('| :--- | :--- | :--- | ---: | :---: | :--- | :--- |');
  for (const c of scan.cleanables) {
    lines.push(
      `| ${c.categoryLabel} | ${c.safetyLabel} | ${c.agentName} | ${formatBytes(c.bytes)} | ${fmtDate(c.mtimeMs)} | \`${c.path}\` | ${c.reason} |`
    );
  }
  lines.push('');

  lines.push('## 三、全部智能体 C 盘痕迹明细');
  lines.push('');
  lines.push('| 智能体 | 角色 | 占用空间 | 文件数 | 最后修改 | 路径 |');
  lines.push('| :--- | :--- | ---: | ---: | :---: | :--- |');
  for (const t of scan.traces) {
    lines.push(
      `| ${t.agentName} | ${t.roleLabel} | ${formatBytes(t.bytes)} | ${t.files.toLocaleString()} | ${fmtDate(t.mtimeMs)} | \`${t.path}\` |`
    );
  }
  lines.push('');
  return lines.join('\n');
}

export function generateHtmlReport(scan) {
  const cleanRows = scan.cleanables
    .map(
      (c) => `
      <tr>
        <td><span class="chip chip-${escapeHtml(c.category)}">${escapeHtml(c.categoryLabel)}</span></td>
        <td><span class="safety safety-${escapeHtml(c.safety)}">${escapeHtml(c.safetyLabel)}</span></td>
        <td>${escapeHtml(c.agentName)}</td>
        <td class="num"><strong>${escapeHtml(formatBytes(c.bytes))}</strong></td>
        <td class="mono">${escapeHtml(c.path)}</td>
        <td>${escapeHtml(c.reason)}</td>
      </tr>`
    )
    .join('');

  const agentRows = scan.agents
    .map(
      (a) => `
      <tr>
        <td><span class="dot" style="background:${escapeHtml(a.color)}"></span>${escapeHtml(a.name)}</td>
        <td class="num"><strong>${escapeHtml(formatBytes(a.totalBytes))}</strong></td>
        <td class="num green">${escapeHtml(formatBytes(a.reclaimableBytes))}</td>
        <td class="num">${a.files.toLocaleString()}</td>
        <td class="num">${a.traceCount}</td>
      </tr>`
    )
    .join('');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>智能体 C 盘空间与可清理分析报告</title>
<style>
  body { font-family: 'Google Sans', 'Segoe UI', 'Microsoft YaHei UI', sans-serif; background: #f8f9fa; color: #202124; margin: 0; padding: 32px 24px; line-height: 1.55; }
  .wrap { max-width: 1180px; margin: 0 auto; }
  .header { background: #fff; border: 1px solid #dadce0; border-radius: 16px; padding: 24px 28px; margin-bottom: 20px; border-top: 4px solid #4285f4; }
  h1 { margin: 0 0 8px; font-size: 24px; font-weight: 600; }
  .meta { color: #5f6368; font-size: 13px; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin-bottom: 24px; }
  .kpi { background: #fff; border: 1px solid #dadce0; border-radius: 14px; padding: 18px 20px; }
  .kpi-label { font-size: 12px; color: #5f6368; margin-bottom: 6px; }
  .kpi-val { font-size: 26px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .card { background: #fff; border: 1px solid #dadce0; border-radius: 16px; padding: 20px 24px; margin-bottom: 20px; overflow-x: auto; }
  h2 { margin: 0 0 14px; font-size: 17px; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th { text-align: left; color: #5f6368; font-weight: 500; border-bottom: 1px solid #e8eaed; padding: 10px 10px; white-space: nowrap; }
  td { border-bottom: 1px solid #f1f3f4; padding: 10px 10px; vertical-align: top; }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .green { color: #1e8e3e; font-weight: 600; }
  .mono { font-family: Consolas, monospace; font-size: 12px; word-break: break-all; color: #3c4043; }
  .dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 8px; }
  .chip { display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: 12px; font-weight: 500; white-space: nowrap; }
  .chip-cache { background: #e6f4ea; color: #137333; }
  .chip-temp { background: #e8f0fe; color: #1967d2; }
  .chip-outdated { background: #fef7e0; color: #b06000; }
  .chip-bloat_db { background: #fce8e6; color: #c5221f; }
  .safety { font-size: 12px; font-weight: 500; white-space: nowrap; }
  .safety-safe { color: #1e8e3e; }
  .safety-review { color: #e37400; }
  .safety-caution { color: #d93025; }
  @media (max-width: 820px) { .kpis { grid-template-columns: repeat(2, 1fr); } }
</style>
</head>
<body>
<div class="wrap">
  <div class="header">
    <h1>Agent Disk Scout · 智能体 C 盘可清理分析报告</h1>
    <div class="meta">扫描时间：${escapeHtml(new Date(scan.scannedAt).toLocaleString('zh-CN'))} ｜ 主机：${escapeHtml(scan.hostname)} ｜ C 盘：总计 ${escapeHtml(formatBytes(scan.drive.totalBytes))}，已用 ${scan.drive.usedPercent}%，剩余 ${escapeHtml(formatBytes(scan.drive.freeBytes))}</div>
  </div>
  <div class="kpis">
    <div class="kpi"><div class="kpi-label">智能体总占用</div><div class="kpi-val" style="color:#1a73e8">${escapeHtml(formatBytes(scan.summary.totalAgentBytes))}</div></div>
    <div class="kpi"><div class="kpi-label">建议可清理空间</div><div class="kpi-val" style="color:#1e8e3e">${escapeHtml(formatBytes(scan.summary.reclaimableBytes))}</div></div>
    <div class="kpi"><div class="kpi-label">安全可清（缓存/临时/过时）</div><div class="kpi-val" style="color:#f9ab00">${escapeHtml(formatBytes(scan.summary.safeReclaimableBytes))}</div></div>
    <div class="kpi"><div class="kpi-label">膨胀数据库提醒</div><div class="kpi-val" style="color:#d93025">${escapeHtml(formatBytes(scan.summary.cautionBloatBytes))}</div></div>
  </div>
  <div class="card">
    <h2>按智能体空间占用分布</h2>
    <table>
      <thead><tr><th>智能体</th><th class="num">总占用</th><th class="num">可清理空间</th><th class="num">文件数</th><th class="num">痕迹数</th></tr></thead>
      <tbody>${agentRows}</tbody>
    </table>
  </div>
  <div class="card">
    <h2>可清理目录与文件明细（${scan.cleanables.length} 项）</h2>
    <table>
      <thead><tr><th>类别</th><th>级别</th><th>智能体</th><th class="num">大小</th><th>路径</th><th>清理说明</th></tr></thead>
      <tbody>${cleanRows}</tbody>
    </table>
  </div>
</div>
</body>
</html>`;
}
