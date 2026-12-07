const STORAGE_KEY_AGENTS = 'agent_disk_scout_checked_agents';

const state = {
  catalog: [],
  checkedAgents: new Set(),
  scan: null,
  activeView: 'overview',
  cleanupCat: 'all',
  cleanupSafety: 'all',
  cleanupAgent: 'all',
  cleanupSearch: '',
  traceAgent: 'all',
  traceSearch: '',
  selectedPaths: new Set(),
  selectedAgentId: null,
  scanning: false,
};

const $ = (id) => document.getElementById(id);

function fmtBytes(bytes) {
  const b = Number(bytes) || 0;
  if (b >= 1024 ** 3) return `${(b / 1024 ** 3).toFixed(2)} GB`;
  if (b >= 1024 ** 2) return `${(b / 1024 ** 2).toFixed(2)} MB`;
  if (b >= 1024) return `${(b / 1024).toFixed(2)} KB`;
  return `${Math.round(b)} B`;
}

function fmtDate(ms) {
  if (!ms) return '-';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '-';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

let toastTimer = null;
function showToast(text, actionLabel, onAction) {
  $('toastText').textContent = text;
  const btn = $('toastAction');
  if (actionLabel && onAction) {
    btn.textContent = actionLabel;
    btn.classList.remove('hidden');
    btn.onclick = () => {
      onAction();
      $('toast').classList.add('hidden');
    };
  } else {
    btn.classList.add('hidden');
    btn.onclick = null;
  }
  $('toast').classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.add('hidden'), 5500);
}

async function fetchJsonWithRetry(url, { retries = 3, timeoutMs = 4500 } = {}) {
  let lastErr = null;
  for (let attempt = 0; attempt < retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { cache: 'no-store', signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt < retries - 1) {
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      }
    }
  }
  throw lastErr;
}

function updateMiniDrive(drive) {
  const txt = $('miniDriveText');
  if (!drive || !drive.totalBytes) {
    txt.innerHTML = '暂未读取到 C 盘容量 · <button type="button" class="btn-link" style="padding:0;font-size:12px" id="btnRetryDrive">点此重试</button>';
    const retryBtn = $('btnRetryDrive');
    if (retryBtn) retryBtn.onclick = loadDriveStatus;
    return;
  }
  const fill = $('miniDriveFill');
  fill.style.width = `${Math.min(100, drive.usedPercent)}%`;
  fill.classList.remove('warn', 'danger');
  if (drive.usedPercent >= 88) fill.classList.add('danger');
  else if (drive.usedPercent >= 75) fill.classList.add('warn');
  txt.textContent = `已用 ${fmtBytes(drive.usedBytes)} / ${fmtBytes(drive.totalBytes)} (${drive.usedPercent}%) · 可用 ${fmtBytes(drive.freeBytes)}`;
}

async function loadDriveStatus() {
  $('miniDriveText').textContent = '正在读取磁盘信息...';
  try {
    const h = await fetchJsonWithRetry('/api/health', { retries: 3, timeoutMs: 4500 });
    updateMiniDrive(h.drive);
  } catch {
    updateMiniDrive(null);
  }
}

function switchView(viewName) {
  state.activeView = viewName;
  document.querySelectorAll('.nav-item').forEach((el) => {
    el.classList.toggle('active', el.dataset.view === viewName);
  });
  if (!state.scan) {
    $('welcomeState').classList.remove('hidden');
    document.querySelectorAll('.view').forEach((v) => v.classList.add('hidden'));
    return;
  }
  $('welcomeState').classList.add('hidden');
  document.querySelectorAll('.view').forEach((v) => {
    v.classList.toggle('hidden', v.id !== `view-${viewName}`);
  });
}

function saveCheckedAgents() {
  try {
    localStorage.setItem(STORAGE_KEY_AGENTS, JSON.stringify(Array.from(state.checkedAgents)));
  } catch {}
}

function loadCheckedAgents(catalog) {
  const allIds = catalog.map((a) => a.id);
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_AGENTS) || 'null');
    if (Array.isArray(saved)) {
      const valid = saved.filter((id) => allIds.includes(id));
      state.checkedAgents = new Set(valid);
      return;
    }
  } catch {}
  state.checkedAgents = new Set(allIds);
}

function renderAgentSelectors() {
  const total = state.catalog.length;
  const count = state.checkedAgents.size;
  const hasKw = $('customKeywords').value.trim().length >= 2;
  const countText = `已选 ${count} / ${total}`;

  if ($('homeSelectedCount')) $('homeSelectedCount').textContent = countText;
  if ($('overviewSelectedCount')) $('overviewSelectedCount').textContent = countText;

  const canStart = !state.scanning && (count > 0 || hasKw);
  $('btnScan').disabled = !canStart;
  $('btnWelcomeScan').disabled = !canStart;
  if ($('btnOvRescan')) $('btnOvRescan').disabled = !canStart;
  if ($('btnWelcomeScanText')) {
    $('btnWelcomeScanText').textContent =
      count === total ? '立即扫描全部智能体' : count > 0 ? `立即扫描所选 ${count} 类智能体` : hasKw ? '按自定义关键词扫描' : '请先勾选至少一个智能体';
  }

  // Welcome page detailed 3-column checkbox grid
  const grid = $('homeAgentCheckGrid');
  if (grid) {
    grid.innerHTML = state.catalog
      .map((a) => {
        const checked = state.checkedAgents.has(a.id);
        return `
          <label class="agent-check-tile ${checked ? 'checked' : ''}">
            <input type="checkbox" class="agent-sel-chk" data-agent-id="${esc(a.id)}" ${checked ? 'checked' : ''} />
            <div class="act-body">
              <div class="act-name"><span class="dot" style="background:${esc(a.color)}"></span><span>${esc(a.name)}</span></div>
              <div class="act-desc">${esc(a.description)}</div>
            </div>
          </label>`;
      })
      .join('');
    grid.querySelectorAll('.agent-sel-chk').forEach((chk) => {
      chk.onchange = () => toggleAgentChecked(chk.dataset.agentId, chk.checked);
    });
  }

  // Overview page compact pill checkboxes
  const pills = $('overviewAgentChips');
  if (pills) {
    pills.innerHTML = state.catalog
      .map((a) => {
        const checked = state.checkedAgents.has(a.id);
        return `
          <label class="agent-pill-chk ${checked ? 'checked' : ''}" title="${esc(a.description)}">
            <input type="checkbox" class="agent-sel-chk" data-agent-id="${esc(a.id)}" ${checked ? 'checked' : ''} />
            <span class="dot" style="background:${esc(a.color)}"></span>
            <span>${esc(a.shortName || a.name)}</span>
          </label>`;
      })
      .join('');
    pills.querySelectorAll('.agent-sel-chk').forEach((chk) => {
      chk.onchange = () => toggleAgentChecked(chk.dataset.agentId, chk.checked);
    });
  }
}

function toggleAgentChecked(agentId, isChecked) {
  if (isChecked) state.checkedAgents.add(agentId);
  else state.checkedAgents.delete(agentId);
  saveCheckedAgents();
  renderAgentSelectors();
}

function selectAllAgents() {
  state.checkedAgents = new Set(state.catalog.map((a) => a.id));
  saveCheckedAgents();
  renderAgentSelectors();
}

function invertAgents() {
  const next = new Set();
  for (const a of state.catalog) {
    if (!state.checkedAgents.has(a.id)) next.add(a.id);
  }
  state.checkedAgents = next;
  saveCheckedAgents();
  renderAgentSelectors();
}

function clearAgents() {
  state.checkedAgents.clear();
  saveCheckedAgents();
  renderAgentSelectors();
}

function startScan() {
  if (state.scanning) return;
  const kwRaw = $('customKeywords').value.trim();
  if (state.checkedAgents.size === 0 && kwRaw.length < 2) {
    showToast('请至少勾选一个智能体，或在顶部输入自定义关键词');
    return;
  }
  state.scanning = true;
  state.selectedPaths.clear();
  $('btnScan').disabled = true;
  $('btnScanText').textContent = '扫描中...';
  $('btnWelcomeScan').disabled = true;
  if ($('btnOvRescan')) $('btnOvRescan').disabled = true;
  $('progressBanner').classList.remove('hidden');
  $('progressStage').textContent = '正在准备扫描所选智能体目录...';
  $('progressBar').style.width = '5%';
  $('progressLiveMeta').textContent = '';

  const kw = encodeURIComponent(kwRaw);
  const agentsParam = encodeURIComponent(Array.from(state.checkedAgents).join(','));
  const es = new EventSource(`/api/scan/stream?agents=${agentsParam}&keywords=${kw}`);

  es.addEventListener('progress', (ev) => {
    const p = JSON.parse(ev.data);
    $('progressStage').textContent = p.stage || '扫描中...';
    $('progressBar').style.width = `${Math.max(4, Math.min(100, p.percent || 0))}%`;
    if (p.foundTraces !== undefined) {
      $('progressLiveMeta').textContent = `已发现 ${p.foundTraces} 处痕迹 · 占用 ${fmtBytes(p.totalBytes)} · 可清理 ${fmtBytes(p.reclaimableBytes)}`;
    }
  });

  es.addEventListener('complete', (ev) => {
    es.close();
    state.scanning = false;
    $('btnScanText').textContent = '重新扫描 C 盘';
    $('btnExportMenu').disabled = false;
    setTimeout(() => $('progressBanner').classList.add('hidden'), 600);

    state.scan = JSON.parse(ev.data);
    renderAgentSelectors();
    renderAll();
    switchView(state.activeView || 'overview');
    showToast(`扫描完成，耗时 ${(state.scan.durationMs / 1000).toFixed(1)} 秒，发现 ${fmtBytes(state.scan.summary.reclaimableBytes)} 可清理空间`);
  });

  es.addEventListener('error', (ev) => {
    es.close();
    state.scanning = false;
    $('btnScanText').textContent = '扫描 C 盘';
    $('progressBanner').classList.add('hidden');
    renderAgentSelectors();
    let msg = '扫描连接中断，请重试';
    try {
      if (ev.data) msg = JSON.parse(ev.data).message || msg;
    } catch {}
    showToast(msg);
  });
}

function renderAll() {
  const s = state.scan;
  if (!s) return;

  updateMiniDrive(s.drive);

  // Badges
  const bClean = $('badgeCleanable');
  bClean.textContent = s.cleanables.length;
  bClean.classList.remove('hidden');
  const bAgents = $('badgeAgents');
  bAgents.textContent = s.agents.length;
  bAgents.classList.remove('hidden');
  const bTraces = $('badgeTraces');
  bTraces.textContent = s.traces.length;
  bTraces.classList.remove('hidden');

  // Populate agent dropdown filters
  const opts = ['<option value="all">全部智能体</option>']
    .concat(s.agents.map((a) => `<option value="${esc(a.id)}">${esc(a.name)} (${fmtBytes(a.totalBytes)})</option>`))
    .join('');
  $('cleanupAgentFilter').innerHTML = opts;
  $('traceAgentFilter').innerHTML = opts;

  renderOverview();
  renderCleanupTable();
  renderAgentCards();
  renderTracesTable();
}

function renderOverview() {
  const s = state.scan;
  $('scanMetaLine').textContent = `最近扫描：${new Date(s.scannedAt).toLocaleString('zh-CN')} ｜ 耗时 ${(s.durationMs / 1000).toFixed(2)} 秒 ｜ 主机：${s.hostname}`;

  $('kpiTotalAgent').textContent = fmtBytes(s.summary.totalAgentBytes);
  $('kpiTotalSub').textContent = `占 C 盘总容量 ${s.summary.agentPercentOfDrive}%`;

  $('kpiReclaimable').textContent = fmtBytes(s.summary.reclaimableBytes);
  $('kpiReclaimableSub').textContent = `安全可清 ${fmtBytes(s.summary.safeReclaimableBytes)} · 建议核查 ${fmtBytes(s.summary.reviewReclaimableBytes)}`;

  $('kpiCounts').textContent = `${s.summary.detectedAgentsCount} / ${s.summary.traceCount}`;
  $('kpiCountsSub').textContent = `类智能体 · ${s.summary.cleanableCount} 项可清理提示`;

  $('kpiDriveFree').textContent = fmtBytes(s.drive.freeBytes);
  $('kpiDriveSub').textContent = `总容量 ${fmtBytes(s.drive.totalBytes)} · 已用 ${s.drive.usedPercent}%`;

  // Segmented bar
  const total = Math.max(1, s.drive.totalBytes);
  const reclaim = s.summary.reclaimableBytes;
  const bloat = s.summary.cautionBloatBytes;
  const agentCore = Math.max(0, s.summary.totalAgentBytes - reclaim - bloat);
  const otherUsed = Math.max(0, s.drive.usedBytes - s.summary.totalAgentBytes);
  const free = s.drive.freeBytes;

  $('storageBarSummary').textContent = `C 盘已用 ${fmtBytes(s.drive.usedBytes)} / ${fmtBytes(s.drive.totalBytes)}，智能体占 ${fmtBytes(s.summary.totalAgentBytes)}`;
  const pct = (v) => `${((v / total) * 100).toFixed(2)}%`;
  $('driveSegmentedBar').innerHTML = `
    <div class="seg-slice" style="width:${pct(otherUsed)};background:#dadce0" title="系统与其他：${fmtBytes(otherUsed)}"></div>
    <div class="seg-slice" style="width:${pct(agentCore)};background:#4285f4" title="智能体核心与工作区：${fmtBytes(agentCore)}"></div>
    <div class="seg-slice" style="width:${pct(reclaim)};background:#34a853" title="建议可清理：${fmtBytes(reclaim)}"></div>
    <div class="seg-slice" style="width:${pct(bloat)};background:#ea4335" title="膨胀数据库：${fmtBytes(bloat)}"></div>
    <div class="seg-slice" style="width:${pct(free)};background:transparent" title="剩余可用：${fmtBytes(free)}"></div>
  `;

  // Donut Chart (SVG)
  const totalAgent = Math.max(1, s.summary.totalAgentBytes);
  const radius = 66;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  const arcs = s.agents
    .map((a) => {
      const frac = a.totalBytes / totalAgent;
      const len = frac * circumference;
      const arc = `<circle cx="88" cy="88" r="${radius}" fill="none" stroke="${esc(a.color)}" stroke-width="20" stroke-dasharray="${len.toFixed(2)} ${circumference.toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 88 88)"><title>${esc(a.name)}: ${fmtBytes(a.totalBytes)}</title></circle>`;
      offset += len;
      return arc;
    })
    .join('');

  $('agentDonut').innerHTML = `
    <svg width="176" height="176" viewBox="0 0 176 176">
      <circle cx="88" cy="88" r="${radius}" fill="none" stroke="#f1f3f4" stroke-width="20" />
      ${arcs}
    </svg>
    <div class="donut-center">
      <strong>${fmtBytes(s.summary.totalAgentBytes)}</strong>
      <span>智能体总计</span>
    </div>
  `;

  $('agentLegend').innerHTML = s.agents
    .slice(0, 7)
    .map(
      (a) => `
      <button class="legend-row-btn" data-jump-agent="${esc(a.id)}">
        <span class="dot" style="background:${esc(a.color)}"></span>
        <span class="lname">${esc(a.name)}</span>
        <span class="lsize">${fmtBytes(a.totalBytes)}</span>
      </button>`
    )
    .join('');

  $('agentLegend').querySelectorAll('[data-jump-agent]').forEach((btn) => {
    btn.onclick = () => {
      state.selectedAgentId = btn.dataset.jumpAgent;
      switchView('agents');
      renderAgentCards();
    };
  });

  // Category Breakdown Bars
  const cats = Object.entries(s.categorySummary);
  const maxCatBytes = Math.max(1, ...cats.map(([, v]) => v.bytes));
  $('categoryBars').innerHTML = cats
    .map(([key, v]) => {
      const w = v.bytes > 0 ? Math.max(3, (v.bytes / maxCatBytes) * 100) : 0;
      return `
        <div class="cat-row" data-jump-cat="${key}">
          <div class="cat-top">
            <span><span class="dot" style="background:${v.color};margin-right:8px"></span>${esc(v.label)}（${v.count} 项）</span>
            <strong>${fmtBytes(v.bytes)}</strong>
          </div>
          <div class="cat-track">
            <div class="cat-fill" style="width:${w.toFixed(1)}%;background:${v.color}"></div>
          </div>
        </div>`;
    })
    .join('');

  $('categoryBars').querySelectorAll('[data-jump-cat]').forEach((row) => {
    row.onclick = () => {
      state.cleanupCat = row.dataset.jumpCat;
      document.querySelectorAll('#categoryFilterChips .chip').forEach((c) => {
        c.classList.toggle('active', c.dataset.cat === state.cleanupCat);
      });
      switchView('cleanup');
      renderCleanupTable();
    };
  });
}

function getFilteredCleanables() {
  if (!state.scan) return [];
  const q = state.cleanupSearch.trim().toLowerCase();
  return state.scan.cleanables.filter((c) => {
    if (state.cleanupCat !== 'all' && c.category !== state.cleanupCat) return false;
    if (state.cleanupSafety !== 'all' && c.safety !== state.cleanupSafety) return false;
    if (state.cleanupAgent !== 'all' && c.agentId !== state.cleanupAgent) return false;
    if (q && !c.path.toLowerCase().includes(q) && !c.reason.toLowerCase().includes(q) && !c.agentName.toLowerCase().includes(q)) {
      return false;
    }
    return true;
  });
}

function updateSelectionButton() {
  if (!state.scan) return;
  let bytes = 0;
  let count = 0;
  for (const item of state.scan.cleanables) {
    if (state.selectedPaths.has(item.path)) {
      bytes += item.bytes;
      count++;
    }
  }
  const btn = $('btnDeleteSelected');
  btn.disabled = count === 0;
  $('btnDeleteText').textContent = count > 0 ? `移至回收站 (${count} 项 · ${fmtBytes(bytes)})` : '移至回收站 (0 B)';
}

function renderCleanupTable() {
  const rows = getFilteredCleanables();
  const tbody = $('cleanupTableBody');
  if (rows.length === 0) {
    tbody.innerHTML = '';
    $('cleanupEmpty').classList.remove('hidden');
    updateSelectionButton();
    return;
  }
  $('cleanupEmpty').classList.add('hidden');

  tbody.innerHTML = rows
    .map((c) => {
      const checked = state.selectedPaths.has(c.path) ? 'checked' : '';
      const disabled = c.canDelete ? '' : 'disabled title="此项建议使用应用内置工具或命令行处理，不直接删除"';
      return `
        <tr>
          <td><input type="checkbox" class="row-chk" data-path="${esc(c.path)}" ${checked} ${disabled} /></td>
          <td><span class="badge badge-${esc(c.category)}">${esc(c.categoryLabel)}</span></td>
          <td><span class="safety-tag safety-${esc(c.safety)}">${esc(c.safetyLabel)}</span></td>
          <td><span class="dot" style="background:${esc(c.agentColor)};margin-right:6px"></span>${esc(c.agentName)}</td>
          <td class="num"><strong>${fmtBytes(c.bytes)}</strong></td>
          <td>
            <div class="path-main">${esc(c.path)}</div>
            <div class="path-reason">${esc(c.reason)}${c.mtimeMs ? ` · 最后修改 ${fmtDate(c.mtimeMs)}` : ''}</div>
          </td>
          <td><button class="btn-xs" data-open="${esc(c.path)}">定位</button></td>
        </tr>`;
    })
    .join('');

  tbody.querySelectorAll('.row-chk').forEach((chk) => {
    chk.onchange = () => {
      if (chk.checked) state.selectedPaths.add(chk.dataset.path);
      else state.selectedPaths.delete(chk.dataset.path);
      updateSelectionButton();
    };
  });

  tbody.querySelectorAll('[data-open]').forEach((btn) => {
    btn.onclick = () => openPath(btn.dataset.open);
  });

  updateSelectionButton();
}

function renderAgentCards() {
  const s = state.scan;
  if (!s) return;
  const grid = $('agentCardsGrid');
  grid.innerHTML = s.agents
    .map(
      (a) => `
      <div class="agent-card ${state.selectedAgentId === a.id ? 'selected' : ''}" style="--accent:${esc(a.color)}" data-agent="${esc(a.id)}">
        <div class="ac-head">
          <div class="ac-name"><span class="dot" style="background:${esc(a.color)}"></span>${esc(a.name)}</div>
          <div class="ac-size">${fmtBytes(a.totalBytes)}</div>
        </div>
        <div class="ac-desc">${esc(a.description)}</div>
        <div class="ac-foot">
          <span>痕迹：${a.traceCount} 处（${a.files.toLocaleString()} 文件）</span>
          <span class="text-green">可清：${fmtBytes(a.reclaimableBytes)}</span>
        </div>
      </div>`
    )
    .join('');

  grid.querySelectorAll('.agent-card').forEach((card) => {
    card.onclick = () => {
      state.selectedAgentId = card.dataset.agent;
      renderAgentCards();
    };
  });

  const panel = $('agentDetailPanel');
  if (!state.selectedAgentId) {
    panel.classList.add('hidden');
    return;
  }
  const agent = s.agents.find((a) => a.id === state.selectedAgentId);
  if (!agent) {
    panel.classList.add('hidden');
    return;
  }
  const agentTraces = s.traces.filter((t) => t.agentId === agent.id);
  $('agentDetailTitle').textContent = `${agent.name} · 目录与文件明细`;
  $('agentDetailSub').textContent = `总占用 ${fmtBytes(agent.totalBytes)} · 建议可清理 ${fmtBytes(agent.reclaimableBytes)} · 共 ${agentTraces.length} 处痕迹`;
  $('agentDetailBody').innerHTML = agentTraces
    .map(
      (t) => `
      <tr>
        <td><span class="badge badge-role">${esc(t.roleLabel)}</span></td>
        <td class="num"><strong>${fmtBytes(t.bytes)}</strong></td>
        <td class="num">${t.files.toLocaleString()}</td>
        <td>${fmtDate(t.mtimeMs)}</td>
        <td><div class="path-main">${esc(t.path)}</div></td>
        <td><button class="btn-xs" data-open="${esc(t.path)}">定位</button></td>
      </tr>`
    )
    .join('');

  $('agentDetailBody').querySelectorAll('[data-open]').forEach((btn) => {
    btn.onclick = () => openPath(btn.dataset.open);
  });
  panel.classList.remove('hidden');
}

function renderTracesTable() {
  const s = state.scan;
  if (!s) return;
  const q = state.traceSearch.trim().toLowerCase();
  const list = s.traces.filter((t) => {
    if (state.traceAgent !== 'all' && t.agentId !== state.traceAgent) return false;
    if (q && !t.path.toLowerCase().includes(q) && !t.roleLabel.toLowerCase().includes(q) && !t.agentName.toLowerCase().includes(q)) {
      return false;
    }
    return true;
  });

  const sumBytes = list.reduce((acc, t) => acc + t.bytes, 0);
  $('traceCountSummary').textContent = `显示 ${list.length} / ${s.traces.length} 项 · 合计 ${fmtBytes(sumBytes)}`;

  $('tracesTableBody').innerHTML = list
    .map(
      (t) => `
      <tr>
        <td><span class="dot" style="background:${esc(t.agentColor)};margin-right:6px"></span>${esc(t.agentName)}</td>
        <td><span class="badge badge-role">${esc(t.roleLabel)}</span></td>
        <td class="num"><strong>${fmtBytes(t.bytes)}</strong></td>
        <td class="num">${t.files.toLocaleString()}</td>
        <td>${fmtDate(t.mtimeMs)}</td>
        <td><div class="path-main">${esc(t.path)}</div></td>
        <td><button class="btn-xs" data-open="${esc(t.path)}">定位</button></td>
      </tr>`
    )
    .join('');

  $('tracesTableBody').querySelectorAll('[data-open]').forEach((btn) => {
    btn.onclick = () => openPath(btn.dataset.open);
  });
}

async function openPath(targetPath) {
  try {
    await fetch('/api/open', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: targetPath }),
    });
  } catch {
    showToast('无法打开资源管理器');
  }
}

async function exportReport(format) {
  $('exportMenu').classList.add('hidden');
  try {
    const res = await fetch('/api/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        format,
        saveToDesktop: $('chkSaveDesktop').checked,
      }),
    });
    const data = await res.json();
    if (!data.ok) {
      showToast(data.error || '导出失败');
      return;
    }
    showToast(`报告已导出：${data.filename}`, '定位文件', () => openPath(data.filePath));
  } catch {
    showToast('导出报告请求失败');
  }
}

function openDeleteModal() {
  const paths = Array.from(state.selectedPaths);
  if (paths.length === 0) return;
  const items = state.scan.cleanables.filter((c) => state.selectedPaths.has(c.path));
  const totalBytes = items.reduce((a, b) => a + b.bytes, 0);
  $('modalSummary').textContent = `共选中 ${items.length} 项，预计释放 ${fmtBytes(totalBytes)}`;
  $('modalPathList').innerHTML = items.map((i) => `<div>• [${fmtBytes(i.bytes)}] ${esc(i.path)}</div>`).join('');
  $('confirmModal').classList.remove('hidden');
}

async function executeCleanup() {
  const paths = Array.from(state.selectedPaths);
  $('btnModalConfirm').disabled = true;
  $('btnModalConfirm').textContent = '清理中...';
  try {
    const res = await fetch('/api/clean', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paths, permanent: false }),
    });
    const data = await res.json();
    $('confirmModal').classList.add('hidden');
    if (data.drive) updateMiniDrive(data.drive);
    const msg = `清理完成：成功 ${data.deletedCount} 项，释放 ${fmtBytes(data.totalFreedBytes)}${data.failedCount ? `（${data.failedCount} 项因占用或权限跳过）` : ''}`;
    showToast(msg, '重新扫描刷新', () => startScan());
    state.selectedPaths.clear();
    // Remove succeeded paths from local UI state immediately
    const okSet = new Set((data.results || []).filter((r) => r.ok).map((r) => r.path.toLowerCase()));
    if (state.scan) {
      state.scan.cleanables = state.scan.cleanables.filter((c) => !okSet.has(c.path.toLowerCase()));
      renderCleanupTable();
    }
  } catch {
    showToast('清理执行异常，请重试');
  } finally {
    $('btnModalConfirm').disabled = false;
    $('btnModalConfirm').textContent = '确认移至回收站';
  }
}

// Event Wiring
document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.onclick = () => switchView(btn.dataset.view);
});

$('btnScan').onclick = startScan;
$('btnWelcomeScan').onclick = startScan;
$('btnOvRescan').onclick = startScan;
$('btnHomeSelectAll').onclick = selectAllAgents;
$('btnHomeInvert').onclick = invertAgents;
$('btnHomeClear').onclick = clearAgents;
$('btnOvSelectAll').onclick = selectAllAgents;
$('btnOvInvert').onclick = invertAgents;
$('btnOvClear').onclick = clearAgents;
$('customKeywords').oninput = renderAgentSelectors;
$('btnJumpCleanup').onclick = () => switchView('cleanup');
$('btnCloseAgentDetail').onclick = () => {
  state.selectedAgentId = null;
  $('agentDetailPanel').classList.add('hidden');
  renderAgentCards();
};

$('btnExportMenu').onclick = (e) => {
  e.stopPropagation();
  $('exportMenu').classList.toggle('hidden');
};
document.addEventListener('click', (e) => {
  if (!e.target.closest('.export-dropdown')) $('exportMenu').classList.add('hidden');
});
document.querySelectorAll('[data-export]').forEach((btn) => {
  btn.onclick = () => exportReport(btn.dataset.export);
});

document.querySelectorAll('#categoryFilterChips .chip').forEach((chip) => {
  chip.onclick = () => {
    state.cleanupCat = chip.dataset.cat;
    document.querySelectorAll('#categoryFilterChips .chip').forEach((c) => c.classList.remove('active'));
    chip.classList.add('active');
    renderCleanupTable();
  };
});

$('safetyFilter').onchange = (e) => {
  state.cleanupSafety = e.target.value;
  renderCleanupTable();
};
$('cleanupAgentFilter').onchange = (e) => {
  state.cleanupAgent = e.target.value;
  renderCleanupTable();
};
$('cleanupSearch').oninput = (e) => {
  state.cleanupSearch = e.target.value;
  renderCleanupTable();
};

$('traceAgentFilter').onchange = (e) => {
  state.traceAgent = e.target.value;
  renderTracesTable();
};
$('traceSearch').oninput = (e) => {
  state.traceSearch = e.target.value;
  renderTracesTable();
};

$('btnSelectSafe').onclick = () => {
  if (!state.scan) return;
  for (const c of getFilteredCleanables()) {
    if (c.safety === 'safe' && c.canDelete) state.selectedPaths.add(c.path);
  }
  renderCleanupTable();
};
$('btnClearSelect').onclick = () => {
  state.selectedPaths.clear();
  $('chkSelectAllVisible').checked = false;
  renderCleanupTable();
};
$('chkSelectAllVisible').onchange = (e) => {
  for (const c of getFilteredCleanables()) {
    if (!c.canDelete) continue;
    if (e.target.checked) state.selectedPaths.add(c.path);
    else state.selectedPaths.delete(c.path);
  }
  renderCleanupTable();
};

$('btnDeleteSelected').onclick = openDeleteModal;
$('btnModalCancel').onclick = () => $('confirmModal').classList.add('hidden');
$('btnModalConfirm').onclick = executeCleanup;

// Init: load agent catalog, C: drive status, and cached scan independently
(async function init() {
  // 1. Load agent list first so home checkboxes render immediately
  fetchJsonWithRetry('/api/agents', { retries: 3, timeoutMs: 4000 })
    .then((ag) => {
      if (ag && ag.agents) {
        state.catalog = ag.agents;
        loadCheckedAgents(state.catalog);
        renderAgentSelectors();
      }
    })
    .catch(() => {
      showToast('加载智能体列表失败，请刷新页面重试');
    });

  // 2. Load C: drive status independently with retry & error UI
  loadDriveStatus();

  // 3. Load any cached scan result
  fetchJsonWithRetry('/api/scan/latest', { retries: 2, timeoutMs: 4000 })
    .then((latest) => {
      if (latest && latest.scan) {
        state.scan = latest.scan;
        $('btnExportMenu').disabled = false;
        renderAll();
        switchView('overview');
      }
    })
    .catch(() => {});
})();
