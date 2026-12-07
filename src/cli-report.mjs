import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runFullScan, formatBytes } from './scanner.mjs';
import { generateHtmlReport, generateMarkdownReport } from './report.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPORTS_DIR = path.resolve(__dirname, '..', 'reports');

const scan = await runFullScan({
  onProgress: (p) => {
    if (p.percent === 100 || p.stage) {
      process.stdout.write(`\r[${String(p.percent).padStart(3)}%] ${p.stage.padEnd(40)}`);
    }
  },
});
console.log('\n');

await fs.mkdir(REPORTS_DIR, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const htmlPath = path.join(REPORTS_DIR, `Agent-Disk-Cleanup-Report-${stamp}.html`);
const mdPath = path.join(REPORTS_DIR, `Agent-Disk-Cleanup-Report-${stamp}.md`);

await fs.writeFile(htmlPath, generateHtmlReport(scan), 'utf8');
await fs.writeFile(mdPath, generateMarkdownReport(scan), 'utf8');

console.log(`=== Live Scan Summary (${(scan.durationMs / 1000).toFixed(2)}s) ===`);
console.log(`C: Drive: ${formatBytes(scan.drive.usedBytes)} / ${formatBytes(scan.drive.totalBytes)} (${scan.drive.usedPercent}%), Free: ${formatBytes(scan.drive.freeBytes)}`);
console.log(`Detected Agents: ${scan.summary.detectedAgentsCount} | Total Traces: ${scan.summary.traceCount} | Total Agent Size: ${formatBytes(scan.summary.totalAgentBytes)}`);
console.log(`Reclaimable: ${formatBytes(scan.summary.reclaimableBytes)} (Safe: ${formatBytes(scan.summary.safeReclaimableBytes)}, Review: ${formatBytes(scan.summary.reviewReclaimableBytes)}, Bloat DBs: ${formatBytes(scan.summary.cautionBloatBytes)})`);
console.log('\nAgents Breakdown:');
for (const a of scan.agents) {
  console.log(`  - ${a.name.padEnd(32)} Total: ${formatBytes(a.totalBytes).padStart(10)} | Reclaimable: ${formatBytes(a.reclaimableBytes).padStart(10)} (${a.traceCount} traces)`);
}
console.log(`\nTop 10 Cleanable Items (${scan.cleanables.length} total):`);
for (const c of scan.cleanables.slice(0, 10)) {
  console.log(`  [${c.categoryLabel}/${c.safetyLabel}] ${formatBytes(c.bytes).padStart(10)} | ${c.path}`);
}
console.log(`\nReports generated:\n  HTML: ${htmlPath}\n  MD:   ${mdPath}`);
