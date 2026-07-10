// ══════════════════════════════════════════════
//  CAP Theorem — Web Dashboard Frontend
// ══════════════════════════════════════════════

const API = '';  // same origin

// ── State ─────────────────────────────────────
let mode       = 'CP';          // 'CP' | 'AP'
let clusterState = { cp: null, ap: null };
let lastReadAll  = null;

// ── SSE connection ────────────────────────────
const evtSource = new EventSource('/api/events');
evtSource.addEventListener('init',   e => { clusterState = JSON.parse(e.data); renderAll(); });
evtSource.addEventListener('update', e => { clusterState = JSON.parse(e.data); renderAll(); });
evtSource.onerror = () => { /* auto-reconnect */ };

// ── Mode switch ───────────────────────────────
function setMode(m) {
  mode = m;
  document.getElementById('btn-cp').classList.toggle('active', m === 'CP');
  document.getElementById('btn-ap').classList.toggle('active', m === 'AP');
  updateCAPBadge();
  renderAll();
  addLog('scenario', `Switched to ${m} mode`);
}

function updateCAPBadge() {
  const pillC = document.getElementById('pill-c');
  const pillA = document.getElementById('pill-a');
  const stC   = document.getElementById('status-c');
  const stA   = document.getElementById('status-a');
  if (mode === 'CP') {
    pillC.className = 'cap-pill active-cap';   stC.textContent = 'GUARANTEED';
    pillA.className = 'cap-pill inactive-cap'; stA.textContent = 'SACRIFICED';
  } else {
    pillA.className = 'cap-pill active-cap';   stA.textContent = 'GUARANTEED';
    pillC.className = 'cap-pill inactive-cap'; stC.textContent = 'SACRIFICED';
  }
}

// ── Render all ────────────────────────────────
function renderAll() {
  const state = mode === 'CP' ? clusterState.cp : clusterState.ap;
  if (!state) return;
  renderClusterSVG(state);
  renderNodeDataList(state);
  renderNodeButtons(state);
  renderNodeSelect(state);
  document.getElementById('cluster-summary').textContent =
    `${state.totalNodes} nodes · leader: ${state.leaderId || 'none'} · quorum: ${state.quorumSize}`;
}

// ── SVG Cluster Topology ──────────────────────
function renderClusterSVG(state) {
  const canvas = document.getElementById('cluster-canvas');
  const W = canvas.clientWidth  || 400;
  const H = canvas.clientHeight || 300;
  const cx = W / 2, cy = H / 2;
  const r  = Math.min(W, H) * 0.35;

  const nodeIds  = Object.keys(state.nodes);
  const n        = nodeIds.length;
  const nodeR    = 32;

  // Compute positions in a circle
  const positions = {};
  nodeIds.forEach((id, i) => {
    const angle = (2 * Math.PI * i / n) - Math.PI / 2;
    positions[id] = { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) };
  });

  const partitionedPairs = new Set(
    (state.partitions || []).map(p => [p.between[0], p.between[1]].sort().join('-'))
  );

  // Build SVG
  let lines = '';
  for (let i = 0; i < nodeIds.length; i++) {
    for (let j = i + 1; j < nodeIds.length; j++) {
      const a = nodeIds[i], b = nodeIds[j];
      const key = [a, b].sort().join('-');
      const broken = partitionedPairs.has(key) ||
        state.nodes[a].status !== 'online' ||
        state.nodes[b].status !== 'online';
      const pa = positions[a], pb = positions[b];
      lines += `<line x1="${pa.x}" y1="${pa.y}" x2="${pb.x}" y2="${pb.y}"
        stroke="${broken ? '#ef4444' : '#2a3347'}"
        stroke-width="${broken ? '1.5' : '1'}"
        stroke-dasharray="${broken ? '5,4' : 'none'}"
        opacity="${broken ? '0.6' : '0.4'}"/>`;
    }
  }

  let nodes = '';
  nodeIds.forEach(id => {
    const nd  = state.nodes[id];
    const pos = positions[id];
    const color = nd.status === 'online'
      ? (id === state.leaderId ? '#6366f1' : '#22c55e')
      : nd.status === 'partitioned' ? '#f59e0b' : '#ef4444';

    const keyCount = Object.keys(nd.data || {}).length;

    nodes += `
      <g class="node-circle" onclick="handleNodeClick('${id}')"
         data-id="${id}" data-status="${nd.status}">
        <circle class="node-bg" cx="${pos.x}" cy="${pos.y}" r="${nodeR}"
          fill="${color}22" stroke="${color}" stroke-width="2"/>
        ${id === state.leaderId ? `<circle cx="${pos.x}" cy="${pos.y}" r="${nodeR + 5}" fill="none" stroke="#6366f1" stroke-width="1" stroke-dasharray="4,3" opacity=".6"/>` : ''}
        <text x="${pos.x}" y="${pos.y - 6}" text-anchor="middle" fill="${color}"
          font-size="11" font-weight="700" font-family="Segoe UI,sans-serif">${id}</text>
        <text x="${pos.x}" y="${pos.y + 8}" text-anchor="middle" fill="${color}99"
          font-size="9" font-family="Segoe UI,sans-serif">${nd.region}</text>
        <text x="${pos.x}" y="${pos.y + 20}" text-anchor="middle" fill="${color}88"
          font-size="9" font-family="Segoe UI,sans-serif">${keyCount} key${keyCount !== 1 ? 's' : ''}</text>
        <title>${id} | ${nd.status} | region: ${nd.region} | ${keyCount} keys | click to partition/heal</title>
      </g>`;
  });

  canvas.innerHTML = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
    ${lines}${nodes}
  </svg>`;
}

// ── Node click: toggle partition / heal ───────
function handleNodeClick(nodeId) {
  const state = mode === 'CP' ? clusterState.cp : clusterState.ap;
  if (!state) return;
  const nd = state.nodes[nodeId];
  if (!nd) return;

  if (nd.status === 'online') {
    doPartitionNode(nodeId);
  } else {
    doHealNode(nodeId);
  }
}

// ── Node Data Cards ───────────────────────────
function renderNodeDataList(state) {
  const container = document.getElementById('node-data-list');

  // Check consistency across nodes
  const allValues = {};
  for (const [id, nd] of Object.entries(state.nodes)) {
    for (const [k, v] of Object.entries(nd.data || {})) {
      if (!allValues[k]) allValues[k] = new Set();
      allValues[k].add(v.value);
    }
  }
  const hasDivergence = Object.values(allValues).some(s => s.size > 1);
  const badge = document.getElementById('consistency-badge');
  if (hasDivergence) {
    badge.textContent = 'DIVERGED'; badge.className = 'badge badge-error';
  } else {
    badge.textContent = 'CONSISTENT'; badge.className = 'badge badge-ok';
  }

  container.innerHTML = Object.entries(state.nodes).map(([id, nd]) => {
    const color  = nd.status === 'online'
      ? (id === state.leaderId ? 'leader' : 'online')
      : nd.status;
    const entries = Object.entries(nd.data || {});
    const dataHtml = entries.length > 0
      ? entries.map(([k, v]) => {
          const isDiverged = allValues[k] && allValues[k].size > 1;
          return `<div class="data-entry">
            <span class="data-key">${esc(k)}</span>
            <span class="data-value" style="${isDiverged ? 'color:#f59e0b' : ''}">${esc(String(v.value))}</span>
            <span class="data-ver">v${esc(v.version || '?')}</span>
          </div>`;
        }).join('')
      : '<div class="no-data">no data</div>';

    return `<div class="node-card ${hasDivergence ? 'diverged' : ''} ${nd.status === 'offline' ? 'offline' : ''} fade-in">
      <div class="node-card-header">
        <span class="node-card-dot ${nd.status === 'online' && id === state.leaderId ? 'leader' : nd.status}"
          style="${nd.status==='online'&&id===state.leaderId?'background:#6366f1':''}"></span>
        <span class="node-card-name">${esc(id)}</span>
        ${id === state.leaderId ? '<span style="font-size:9px;color:#6366f1;font-weight:700">LEADER</span>' : ''}
        <span class="node-card-region">${esc(nd.region)}</span>
        <span class="node-card-status status-${nd.status}">${nd.status.toUpperCase()}</span>
      </div>
      <div class="node-data-entries">${dataHtml}</div>
    </div>`;
  }).join('');
}

// ── Node Action Buttons ───────────────────────
function renderNodeButtons(state) {
  const container = document.getElementById('node-action-buttons');
  container.innerHTML = Object.entries(state.nodes).map(([id, nd]) => {
    const action = nd.status === 'online' ? 'Partition' : 'Heal';
    const icon   = nd.status === 'online' ? '[P]' : '[H]';
    return `<button class="node-btn ${nd.status}" onclick="${nd.status==='online' ? 'doPartitionNode' : 'doHealNode'}('${id}')">
      <span class="node-status-dot"></span>${id} — ${icon} ${action}
    </button>`;
  }).join('');
}

// ── Node Select ───────────────────────────────
function renderNodeSelect(state) {
  const sel = document.getElementById('read-node');
  const cur = sel.value;
  sel.innerHTML = '<option value="">-- Any node --</option>' +
    Object.keys(state.nodes).map(id =>
      `<option value="${id}" ${cur === id ? 'selected' : ''}>${id} (${state.nodes[id].region})</option>`
    ).join('');
}

// ── API helpers ───────────────────────────────
async function apiPost(path, body = {}) {
  const r = await fetch(API + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return r.json();
}
async function apiGet(path) {
  const r = await fetch(API + path);
  return r.json();
}

function showResult(data) {
  const box = document.getElementById('result-box');
  box.textContent = JSON.stringify(data, null, 2);
  box.classList.remove('flash');
  void box.offsetWidth;
  box.classList.add('flash');
}

// ── Operations ────────────────────────────────
async function doWrite() {
  const key   = document.getElementById('write-key').value.trim();
  const value = document.getElementById('write-value').value.trim();
  const level = document.getElementById('write-level').value || 'QUORUM';
  if (!key || !value) return alert('Key and value are required');

  let res;
  if (mode === 'CP') {
    res = await apiPost('/api/cp/write', { key, value });
  } else {
    res = await apiPost('/api/ap/write', { key, value });
  }

  showResult(res);
  const ok = res.success !== false && !res.error;
  addLog('write', `WRITE [${mode}] ${key}=${value}  ${ok ? '<span class="log-ok">SUCCESS</span>' : '<span class="log-fail">REJECTED: ' + (res.error || '?') + '</span>'}`); 

  // Pull fresh state
  await refreshState();
}

async function doRead() {
  const key    = document.getElementById('read-key').value.trim();
  const nodeId = document.getElementById('read-node').value;
  if (!key) return alert('Key is required');

  let res;
  if (mode === 'CP') {
    res = await apiGet(`/api/cp/read/${encodeURIComponent(key)}`);
  } else {
    const url = nodeId ? `/api/ap/read/${encodeURIComponent(key)}?nodeId=${nodeId}` : `/api/ap/read/${encodeURIComponent(key)}`;
    res = await apiGet(url);
  }
  showResult(res);
  const val = res.data?.value ?? 'null';
  addLog('read', `READ [${mode}] ${key} from ${nodeId || 'leader'}  <span class="log-ok">${esc(String(val))}</span>`);
}

async function doReadAll() {
  const key = document.getElementById('read-key').value.trim();
  if (!key) return alert('Key is required');

  const res = await apiGet(`/api/${mode.toLowerCase()}/read-all/${encodeURIComponent(key)}`);
  showResult(res);
  lastReadAll = res;

  const tag = res.diverged
    ? '<span style="color:#f59e0b">DIVERGED</span>'
    : '<span class="log-ok">CONSISTENT</span>';
  addLog('read', `READ-ALL [${mode}] ${key} → ${tag}`);

  // Show divergence in node cards
  await refreshState();
}

async function doPartitionNode(nodeId) {
  const res = await apiPost(`/api/${mode.toLowerCase()}/partition/${nodeId}`);
  showResult(res);
  addLog('partition', `PARTITION ${nodeId} isolated from cluster`);
  await refreshState();
}

async function doHealNode(nodeId) {
  const res = await apiPost(`/api/${mode.toLowerCase()}/heal/${nodeId}`);
  showResult(res);
  addLog('heal', `HEAL ${nodeId} rejoined cluster`);
  await refreshState();
}

async function doPartitionAll() {
  // Partition node-4 and node-5 (keep quorum in CP, break it for drama in AP)
  await apiPost('/api/cp/partition/node-4');
  await apiPost('/api/ap/partition/node-4');
  addLog('partition', 'Partitioned node-4 and node-5 from main cluster');
  await apiPost('/api/cp/partition/node-5');
  await apiPost('/api/ap/partition/node-5');
  await refreshState();
}

async function doHealAll() {
  await apiPost('/api/cp/reset');
  await apiPost('/api/ap/reset');
  addLog('heal', 'All partitions healed — cluster reset');
  await refreshState();
}

// ── Scenarios ─────────────────────────────────
async function runScenario(name) {
  addLog('scenario', `Running scenario: <b>${name}</b>...`);
  let res;
  switch (name) {
    case 'cp-demo': {
      res = await apiGet('/api/cp/demo');
      showResult(res);
      addLog('scenario', `CP Demo: ${res.steps?.length || 0} steps — see "Last Response"`);
      await refreshState();
      break;
    }
    case 'ap-demo': {
      res = await apiGet('/api/ap/demo');
      showResult(res);
      const diverged = res.steps?.some(s => s.diverged);
      addLog('scenario', `AP Demo: data ${diverged ? '<span style="color:#f59e0b">DIVERGED</span>' : 'ok'}`);
      await refreshState();
      break;
    }
    case 'split-brain': {
      res = await apiGet('/api/partition/scenario/split-brain');
      showResult(res);
      addLog('scenario', 'Split-Brain: two groups elected different leaders');
      await refreshState();
      break;
    }
    case 'cascading': {
      res = await apiGet('/api/partition/scenario/cascading');
      showResult(res);
      const quorumLost = res.timeline?.find(t => !t.quorumMet);
      addLog('scenario', `Cascading failure: quorum lost at ${quorumLost?.t || '?'}`);
      await refreshState();
      break;
    }
    case 'vc-demo': {
      res = await apiGet('/api/vector-clock/demo');
      showResult(res);
      renderVectorClocks(res);
      addLog('scenario', 'Vector Clock demo complete — see panel below');
      break;
    }
    case 'reset': {
      await apiPost('/api/stats/reset-all');
      addLog('scenario', 'All systems reset to initial state');
      clearLog();
      await refreshState();
      break;
    }
  }
}

// ── Vector Clock render ───────────────────────
function renderVectorClocks(demoData) {
  const container = document.getElementById('vc-display');
  if (!demoData || !demoData.steps) return;

  // Gather final clocks from last step
  const lastStep = demoData.steps[demoData.steps.length - 1];
  if (!lastStep || !lastStep.finalClocks) {
    container.innerHTML = `<pre style="font-size:10px;color:#94a3b8;padding:8px">${JSON.stringify(demoData.steps?.slice(-3), null, 2)}</pre>`;
    return;
  }

  container.innerHTML = Object.entries(lastStep.finalClocks).map(([node, clock]) => {
    const entries = Object.entries(clock).map(([k, v]) =>
      `<div class="vc-entry"><span class="vc-key">${esc(k)}: </span><span class="vc-val">${v}</span></div>`
    ).join('');
    return `<div class="vc-node-row">
      <div class="vc-node-name">${esc(node)}</div>
      <div class="vc-clocks">${entries}</div>
    </div>`;
  }).join('');
}

// ── Refresh cluster state ─────────────────────
async function refreshState() {
  try {
    const [cp, ap] = await Promise.all([
      apiGet('/api/cp').then(r => r.cluster),
      apiGet('/api/ap').then(r => r.cluster),
    ]);
    if (cp) clusterState.cp = cp;
    if (ap) clusterState.ap = ap;
    renderAll();
  } catch (_) {}
}

// ── Log ───────────────────────────────────────
function addLog(type, msg) {
  const log = document.getElementById('op-log');
  const now = new Date().toLocaleTimeString('id-ID');
  const entry = document.createElement('div');
  entry.className = 'log-entry fade-in';
  entry.innerHTML = `<span class="log-time">${now}</span>
    <span class="log-badge ${type}">${type.toUpperCase()}</span>
    <span class="log-msg">${msg}</span>`;
  log.prepend(entry);
  // Keep max 50 entries
  while (log.children.length > 50) log.removeChild(log.lastChild);
}

function clearLog() {
  document.getElementById('op-log').innerHTML = '';
}

function esc(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

// ── Window resize: re-render SVG ──────────────
window.addEventListener('resize', () => {
  const state = mode === 'CP' ? clusterState.cp : clusterState.ap;
  if (state) renderClusterSVG(state);
});

// ── Init ──────────────────────────────────────
(async () => {
  updateCAPBadge();
  await refreshState();
  addLog('scenario', 'Dashboard ready. Click a node to partition/heal it, or run a scenario.');
})();
