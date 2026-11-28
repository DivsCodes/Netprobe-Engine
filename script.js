const CF_DOWN = "https://speed.cloudflare.com/__down";
const CF_UP = "https://speed.cloudflare.com/__up";
const CF_META = "https://speed.cloudflare.com/meta";
const STORAGE_KEY = "netprobe_apex_history_v9";
const LIFETIME_KEY = "netprobe_apex_lifetime_bytes";
const TODAY_KEY = "netprobe_apex_today_burn_v9";
const RECORDS_KEY = "netprobe_apex_records_v9";
const LAST_RUN_KEY = "netprobe_apex_last_run_v9";
const THEME_KEY = "netprobe_apex_theme_v9";
const OUTAGES_KEY = "netprobe_apex_outages_v9";
const PLAN_SPEED_KEY = "netprobe_apex_plan_mbps_v9";
const BASE_TITLE = "NetProbe Apex — Free Speed Test, ISP Plan Check & 2X Turbo Data Waster";

const THEMES = {
  cyan: "#22d3ee",
  green: "#34d399",
  purple: "#c084fc",
  amber: "#fbbf24",
};

const $ = (id) => document.getElementById(id);

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return "0.00 MB";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, i)).toFixed(2)} ${units[i]}`;
}

function formatDuration(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return "—";
  if (sec < 60) return `${Math.ceil(sec)} sec`;
  const mins = Math.floor(sec / 60);
  const remSec = Math.ceil(sec % 60);
  if (mins < 60) return `${mins}m ${remSec}s`;
  const hrs = Math.floor(mins / 60);
  const remMin = mins % 60;
  return `${hrs}h ${remMin}m`;
}

function getTimeSlotLabel() {
  const hr = new Date().getHours();
  if (hr >= 6 && hr < 12) return "Morning (6a–12p)";
  if (hr >= 12 && hr < 18) return "Afternoon (12p–6p)";
  if (hr >= 18) return "Evening (6p–12a)";
  return "Night (12a–6a)";
}

function setStatus(text, tabPrefix = "") {
  $("live-status").textContent = text;
  document.title = tabPrefix ? `${tabPrefix} • NetProbe Apex` : BASE_TITLE;
}

// ==========================================
// BACKGROUND WORKER TICKER (PREVENTS TAB SLEEP THROTTLING)
// ==========================================
function createBackgroundTicker(intervalMs, callback) {
  try {
    const code = `setInterval(() => postMessage("tick"), ${intervalMs});`;
    const blob = new Blob([code], { type: "application/javascript" });
    const url = URL.createObjectURL(blob);
    const worker = new Worker(url);
    worker.onmessage = callback;
    return () => {
      worker.terminate();
      URL.revokeObjectURL(url);
    };
  } catch {
    const id = setInterval(callback, intervalMs);
    return () => clearInterval(id);
  }
}

// ==========================================
// THEME SWITCHER
// ==========================================
let currentAccent = THEMES.cyan;

function applyTheme(name) {
  const hex = THEMES[name] || THEMES.cyan;
  currentAccent = hex;
  document.documentElement.style.setProperty("--accent", hex);
  localStorage.setItem(THEME_KEY, name);
  document.querySelectorAll(".theme-dot").forEach((d) => {
    d.classList.toggle("active", d.dataset.theme === name);
  });
  drawSpeedChart();
  drawTrendChart();
}

document.querySelectorAll(".theme-dot").forEach((dot) => {
  dot.addEventListener("click", () => applyTheme(dot.dataset.theme));
});

// ==========================================
// ALERTS & NOTIFICATIONS
// ==========================================
function playTone(freq = 820, duration = 0.25) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(0.11, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration + 0.02);
  } catch {
    // Audio blocked
  }
}

function sendBrowserAlert(title, body) {
  if (!$("chk-sound")?.checked) return;
  playTone(880, 0.35);
  if ("Notification" in window && Notification.permission === "granted") {
    try {
      new Notification(title, { body });
    } catch {
      // Ignore
    }
  }
}

function updateBurnTotals(addedBytes = 0) {
  const todayStr = new Date().toISOString().slice(0, 10);
  let todayData = { date: todayStr, bytes: 0 };
  try {
    const parsed = JSON.parse(localStorage.getItem(TODAY_KEY) || "{}");
    if (parsed.date === todayStr && typeof parsed.bytes === "number") {
      todayData = parsed;
    }
  } catch {
    // Default
  }

  let total = Number(localStorage.getItem(LIFETIME_KEY) || "0");
  if (addedBytes > 0) {
    total += addedBytes;
    todayData.bytes += addedBytes;
    localStorage.setItem(LIFETIME_KEY, String(total));
    localStorage.setItem(TODAY_KEY, JSON.stringify(todayData));
  }

  $("today-burned").textContent = `Today: ${formatBytes(todayData.bytes)}`;
  $("lifetime-burned").textContent = `All-Time: ${formatBytes(total)}`;
}

function updatePersonalRecords(dlMbps = 0, ulMbps = 0, pingMs = 0) {
  let rec = { dl: 0, ul: 0, ping: 0 };
  try {
    rec = { ...rec, ...JSON.parse(localStorage.getItem(RECORDS_KEY) || "{}") };
  } catch {
    // Default
  }
  let changed = false;
  if (dlMbps > rec.dl) {
    rec.dl = dlMbps;
    changed = true;
  }
  if (ulMbps > rec.ul) {
    rec.ul = ulMbps;
    changed = true;
  }
  if (pingMs > 0 && (rec.ping === 0 || pingMs < rec.ping)) {
    rec.ping = pingMs;
    changed = true;
  }
  if (changed) {
    localStorage.setItem(RECORDS_KEY, JSON.stringify(rec));
  }
  $("rec-dl").textContent = rec.dl > 0 ? `${rec.dl.toFixed(2)} Mbps` : "—";
  $("rec-ul").textContent = rec.ul > 0 ? `${rec.ul.toFixed(2)} Mbps` : "—";
  $("rec-ping").textContent = rec.ping > 0 ? `${rec.ping} ms` : "—";
}

$("btn-reset-records").addEventListener("click", () => {
  localStorage.removeItem(RECORDS_KEY);
  updatePersonalRecords(0, 0, 0);
});

// ==========================================
// AUTOMATIC OFFLINE / OUTAGE LOGGER
// ==========================================
let offlineStartedAt = navigator.onLine ? null : Date.now();

function getOutages() {
  try {
    return JSON.parse(localStorage.getItem(OUTAGES_KEY) || "[]");
  } catch {
    return [];
  }
}

function renderOutages() {
  const list = getOutages();
  const box = $("outage-list");
  if (!list.length) {
    box.innerHTML =
      '<div class="empty-sm">No internet drops detected. Connection is online.</div>';
    return;
  }
  box.innerHTML = list
    .map(
      (o) => `
      <div class="outage-item">
        <span><strong>Internet Dropped:</strong> ${o.droppedAt} &rarr; Restored ${o.restoredAt}</span>
        <strong class="red">Offline for ${o.duration}</strong>
      </div>`
    )
    .join("");
}

window.addEventListener("offline", () => {
  offlineStartedAt = Date.now();
  setStatus("OFFLINE (No Internet)", "OFFLINE");
});

window.addEventListener("online", () => {
  setStatus("Back Online");
  if (offlineStartedAt) {
    const downSec = Math.max(1, Math.round((Date.now() - offlineStartedAt) / 1000));
    const list = getOutages();
    list.unshift({
      droppedAt: new Date(offlineStartedAt).toLocaleTimeString(),
      restoredAt: new Date().toLocaleTimeString(),
      duration: formatDuration(downSec),
    });
    localStorage.setItem(OUTAGES_KEY, JSON.stringify(list.slice(0, 30)));
    offlineStartedAt = null;
    renderOutages();
renderRecentDomains();
  }
});

$("btn-clear-outages").addEventListener("click", () => {
  localStorage.removeItem(OUTAGES_KEY);
  renderOutages();
renderRecentDomains();
});

// ==========================================
// TABS & KEYBOARD SHORTCUTS
// ==========================================
let activeTabName = "speed";

function switchTab(tabName) {
  activeTabName = tabName;
  document.querySelectorAll(".tab").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tabName);
  });
  document.querySelectorAll(".tab-panel").forEach((p) => {
    p.classList.toggle("active", p.id === `tab-${tabName}`);
  });
}

document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});

document.addEventListener("keydown", (e) => {
  const tag = document.activeElement?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

  if (e.key === "1") switchTab("speed");
  else if (e.key === "2") switchTab("waster");
  else if (e.key === "3") switchTab("info");
  else if (e.code === "Space") {
    e.preventDefault();
    if (activeTabName === "speed") {
      if (speedAbort) $("btn-stop-speed").click();
      else runSpeedTest();
    } else if (activeTabName === "waster") {
      if (wasteAbort) $("btn-stop-waste").click();
      else startWaster();
    }
  }
});

// ==========================================
// CHARTS (SPEED, WASTER, PING & TREND)
// ==========================================
const dlPoints = [];
const ulPoints = [];
const wastePoints = [];

function drawLineChart(canvasId, seriesList) {
  const canvas = $(canvasId);
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  ctx.strokeStyle = "#1f1f27";
  ctx.lineWidth = 1;
  for (let i = 1; i <= 3; i++) {
    const y = (h / 4) * i;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  const allVals = seriesList.flatMap((s) => s.data);
  if (allVals.length < 2) return;
  const maxVal = Math.max(...allVals, 5);

  for (const series of seriesList) {
    if (series.data.length < 2) continue;
    ctx.strokeStyle = series.color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    series.data.forEach((val, idx) => {
      const x = (idx / Math.max(series.data.length - 1, 1)) * w;
      const y = h - (val / maxVal) * (h - 18) - 9;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }
}

function drawSpeedChart() {
  drawLineChart("speed-chart", [
    { data: dlPoints, color: currentAccent },
    { data: ulPoints, color: "#34d399" },
  ]);
}

function drawWasteChart() {
  drawLineChart("waste-chart", [{ data: wastePoints, color: "#fb7185" }]);
}

function drawTrendChart() {
  const speedRuns = getHistory()
    .filter((i) => (i.category || "SPEED") === "SPEED" && i.dlNum > 0)
    .slice(0, 20)
    .reverse();

  const dlSeries = speedRuns.map((r) => Number(r.dlNum || 0));
  const ulSeries = speedRuns.map((r) => Number(r.ulNum || 0));
  drawLineChart("trend-chart", [
    { data: dlSeries, color: currentAccent },
    { data: ulSeries, color: "#34d399" },
  ]);
  $("trend-summary").textContent =
    speedRuns.length >= 2
      ? `Showing last ${speedRuns.length} speed tests`
      : "Run 2+ speed tests to see your speed trend";
}

// ==========================================
// SPEED TEST ENGINE + 3S PING CHECK + PLAN VERIFIER
// ==========================================
let detectedIspShort = "Unknown ISP";
let speedTestMode = "quick"; // "quick" | "deep" | "dual"
let speedAbort = null;
let lastTestedDlMbps = 0;
let lastResultSummary = null;

const savedPlanMbps = localStorage.getItem(PLAN_SPEED_KEY);
if (savedPlanMbps) $("plan-speed-input").value = savedPlanMbps;
$("plan-speed-input").addEventListener("input", (e) => {
  localStorage.setItem(PLAN_SPEED_KEY, e.target.value);
});

let repeatMode = "off";
let autoRepeatTimer = null;
let autoCountdownTimer = null;
let loopNextTimeout = null;
let nextAutoRunAt = 0;

let sessionRuns = 0;
let sessionDlSum = 0;
let sessionUlSum = 0;
let sessionPingSum = 0;

function resetSessionStats() {
  sessionRuns = 0;
  sessionDlSum = 0;
  sessionUlSum = 0;
  sessionPingSum = 0;
  $("loop-stats-bar").classList.add("hidden");
}

function recordSessionRun(dl, ul, ping) {
  if (repeatMode === "off") return;
  sessionRuns++;
  sessionDlSum += dl;
  sessionUlSum += ul;
  sessionPingSum += ping;

  $("loop-stats-bar").classList.remove("hidden");
  $("loop-run-count").textContent = `Loop Runs: ${sessionRuns}`;
  $("loop-avg-dl").textContent = `Avg Down: ${(sessionDlSum / sessionRuns).toFixed(2)} Mbps`;
  $("loop-avg-ul").textContent = `Avg Up: ${(sessionUlSum / sessionRuns).toFixed(2)} Mbps`;
  $("loop-avg-ping").textContent = `Avg Ping: ${Math.round(sessionPingSum / sessionRuns)} ms`;
}

function clearAllRepeatTimers() {
  if (autoRepeatTimer) clearInterval(autoRepeatTimer);
  if (autoCountdownTimer) clearInterval(autoCountdownTimer);
  if (loopNextTimeout) clearTimeout(loopNextTimeout);
  autoRepeatTimer = null;
  autoCountdownTimer = null;
  loopNextTimeout = null;
  $("auto-countdown").textContent = "";
}

document.querySelectorAll(".smode-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".smode-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    speedTestMode = btn.dataset.smode;
  });
});

document.querySelectorAll(".auto-pill").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".auto-pill").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    repeatMode = btn.dataset.mode;

    clearAllRepeatTimers();
    resetSessionStats();

    if (repeatMode === "off") return;

    if (repeatMode === "loop") {
      $("auto-countdown").textContent = "Continuous Loop Active";
      if (!speedAbort) runSpeedTest();
      return;
    }

    const mins = Number(repeatMode);
    if (mins > 0) {
      const intervalMs = mins * 60 * 1000;
      nextAutoRunAt = Date.now() + intervalMs;

      autoCountdownTimer = setInterval(() => {
        if (speedAbort) {
          $("auto-countdown").textContent = "Running...";
          return;
        }
        const rem = Math.max(0, Math.ceil((nextAutoRunAt - Date.now()) / 1000));
        const m = Math.floor(rem / 60);
        const s = rem % 60;
        $("auto-countdown").textContent = `Next in ${m}:${String(s).padStart(2, "0")}`;
      }, 1000);

      autoRepeatTimer = setInterval(() => {
        nextAutoRunAt = Date.now() + intervalMs;
        if (!speedAbort) runSpeedTest();
      }, intervalMs);

      if (!speedAbort) runSpeedTest();
    }
  });
});

function showDeltas(dl, ul, ping) {
  let prev = null;
  try {
    prev = JSON.parse(localStorage.getItem(LAST_RUN_KEY) || "null");
  } catch {
    prev = null;
  }

  localStorage.setItem(LAST_RUN_KEY, JSON.stringify({ dl, ul, ping }));
  if (!prev) return;

  const dDl = dl - prev.dl;
  const dUl = ul - prev.ul;
  const dPing = ping - prev.ping;

  $("delta-dl").textContent = `${dDl >= 0 ? "+" : ""}${dDl.toFixed(2)} Mbps vs last`;
  $("delta-dl").className = `delta ${dDl >= 0 ? "green" : "red"}`;

  $("delta-ul").textContent = `${dUl >= 0 ? "+" : ""}${dUl.toFixed(2)} Mbps vs last`;
  $("delta-ul").className = `delta ${dUl >= 0 ? "green" : "red"}`;

  $("delta-ping").textContent = `${dPing >= 0 ? "+" : ""}${dPing} ms vs last`;
  $("delta-ping").className = `delta ${dPing <= 0 ? "green" : "amber"}`;
}

function computeConnectionScore(dlMbps, ulMbps, ping, loadedPing, lossPct) {
  let score = 0;
  score += Math.min(40, (dlMbps / 150) * 40);
  score += Math.min(20, (ulMbps / 50) * 20);
  if (ping <= 20) score += 20;
  else if (ping <= 50) score += 16;
  else if (ping <= 100) score += 10;
  else score += 4;
  const bloat = Math.max(0, loadedPing - ping);
  if (bloat <= 20) score += 10;
  else if (bloat <= 60) score += 7;
  else if (bloat <= 120) score += 4;
  if (lossPct === 0) score += 10;
  else if (lossPct <= 2) score += 5;

  const finalScore = Math.max(5, Math.min(100, Math.round(score)));
  $("score-num").textContent = finalScore;

  let rank = "S-Tier Ultra Fiber / 5G";
  let tip = "Top-tier speed and low latency for 4K streaming, cloud gaming, and huge downloads.";
  if (finalScore < 45) {
    rank = "D-Tier Basic Connection";
    tip = "Good for browsing and HD video, but heavy downloads or competitive gaming may lag.";
  } else if (finalScore < 65) {
    rank = "C-Tier Everyday Internet";
    tip = "Handles 1080p streaming and video calls well; expect moderate wait times on large games.";
  } else if (finalScore < 82) {
    rank = "B-Tier Fast Connection";
    tip = "Great for 4K streaming, smooth video calls, and low-ping multiplayer gaming.";
  } else if (finalScore < 93) {
    rank = "A-Tier High-Speed Internet";
    tip = "Fast downloads, crisp uploads, and steady latency under heavy load.";
  }

  const planTarget = Number($("plan-speed-input").value);
  if (planTarget > 0) {
    const pct = Math.round((dlMbps / planTarget) * 100);
    tip = `Plan Delivery: ${pct}% of your ${planTarget} Mbps plan (${dlMbps.toFixed(1)} / ${planTarget} Mbps).`;
  }

  $("score-rank").textContent = `${rank} (${finalScore}/100)`;
  $("score-tip").textContent = tip;

  const badges = [];
  if (planTarget > 0) {
    const pct = Math.round((dlMbps / planTarget) * 100);
    badges.push(`${pct}% of ${planTarget} Mbps Plan`);
  }
  if (dlMbps >= 25) badges.push("4K HDR Ready");
  if (ping <= 45 && lossPct === 0) badges.push("Low-Lag Gamer");
  if (ulMbps >= 15) badges.push("Creator Upload");
  if (lossPct === 0) badges.push("0% Packet Loss");
  $("score-badges").innerHTML = badges
    .map((b) => `<span class="s-badge">${b}</span>`)
    .join("");
}

function updateEtas(dlMbps) {
  if (!dlMbps || dlMbps <= 0) return;
  const megabitsPerGb = 1024 * 8;
  $("eta-1gb").textContent = formatDuration(megabitsPerGb / dlMbps);
  $("eta-10gb").textContent = formatDuration((megabitsPerGb * 10) / dlMbps);
  $("eta-50gb").textContent = formatDuration((megabitsPerGb * 50) / dlMbps);

  const customGb = Number($("custom-eta-gb").value);
  if (customGb > 0) {
    $("eta-custom-label").textContent = `${customGb} GB File`;
    $("eta-custom").textContent = formatDuration((megabitsPerGb * customGb) / dlMbps);
  }
}

$("btn-calc-eta").addEventListener("click", () => {
  if (lastTestedDlMbps > 0) updateEtas(lastTestedDlMbps);
});

function updateReadiness(dlMbps, ulMbps, ping, loadedPing, lossPct) {
  const el4k = $("ready-4k").querySelector("strong");
  if (dlMbps >= 35) {
    el4k.textContent = "4K 60fps HDR";
    el4k.className = "green";
  } else if (dlMbps >= 16) {
    el4k.textContent = "1440p 60fps QHD";
    el4k.className = "accent";
  } else if (dlMbps >= 8) {
    el4k.textContent = "1080p Full HD";
    el4k.className = "amber";
  } else {
    el4k.textContent = "720p / 480p";
    el4k.className = "red";
  }

  const elStreams = $("ready-streams").querySelector("strong");
  const count4k = Math.floor(dlMbps / 25);
  if (count4k >= 1) {
    elStreams.textContent = `Up to ${count4k}x 4K Streams`;
    elStreams.className = "green";
  } else {
    const countHd = Math.max(1, Math.floor(dlMbps / 5));
    elStreams.textContent = `Up to ${countHd}x 1080p Streams`;
    elStreams.className = "amber";
  }

  const elGame = $("ready-gaming").querySelector("strong");
  if (ping <= 45 && lossPct === 0 && loadedPing <= 115) {
    elGame.textContent = "Pro / Low Lag";
    elGame.className = "green";
  } else if (ping <= 95 && lossPct <= 5) {
    elGame.textContent = "Playable";
    elGame.className = "amber";
  } else {
    elGame.textContent = "High Lag Risk";
    elGame.className = "red";
  }

  const elCalls = $("ready-calls").querySelector("strong");
  if (dlMbps >= 5 && ulMbps >= 3 && lossPct === 0) {
    elCalls.textContent = "Crystal Clear HD";
    elCalls.className = "green";
  } else {
    elCalls.textContent = "May Freeze";
    elCalls.className = "amber";
  }
}

// ==========================================
// ROOM, ISP & TIME-OF-DAY LEADERBOARD + HEAD-TO-HEAD
// ==========================================
let leaderboardGroupBy = "spot"; // "spot" | "isp" | "time"

document.querySelectorAll(".g-pill").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".g-pill").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    leaderboardGroupBy = btn.dataset.group;
    renderSpotComparison();
  });
});

function renderSpotComparison() {
  const all = getHistory().filter((item) => (item.category || "SPEED") === "SPEED" && item.dlNum > 0);
  const grid = $("spot-cards-grid");
  if (!all.length) {
    grid.innerHTML =
      '<div class="empty-sm">Run speed tests to compare rooms, providers, or morning vs night speeds.</div>';
    $("spot-best-label").textContent = "Compare rooms, Wi-Fi vs 5G, or peak hours";
    return;
  }

  const map = new Map();
  for (const item of all) {
    let rawKey = item.spot || "Default";
    if (leaderboardGroupBy === "isp") {
      rawKey = item.isp || detectedIspShort || "Unknown ISP";
    } else if (leaderboardGroupBy === "time") {
      rawKey = item.timeSlot || "Daytime";
    }
    const key = rawKey.trim() || "Default";
    if (!map.has(key)) {
      map.set(key, { name: key, count: 0, dlSum: 0, ulSum: 0, pingSum: 0 });
    }
    const rec = map.get(key);
    rec.count++;
    rec.dlSum += Number(item.dlNum || 0);
    rec.ulSum += Number(item.ulNum || 0);
    rec.pingSum += Number(item.pingNum || 0);
  }

  const groups = Array.from(map.values())
    .map((s) => ({
      ...s,
      avgDl: s.dlSum / s.count,
      avgUl: s.ulSum / s.count,
      avgPing: Math.round(s.pingSum / s.count),
    }))
    .sort((a, b) => b.avgDl - a.avgDl);

  const best = groups[0];
  $("spot-best-label").textContent = `Fastest: ${best.name} (${best.avgDl.toFixed(1)} Mbps)`;

  grid.innerHTML = groups
    .slice(0, 6)
    .map(
      (s, idx) => `
      <div class="spot-card ${idx === 0 && groups.length > 1 ? "winner" : ""}">
        <div class="spot-card-top">
          <strong title="${s.name}">${s.name}</strong>
          <span class="${idx === 0 && groups.length > 1 ? "accent" : ""}">${s.count} run${s.count > 1 ? "s" : ""}</span>
        </div>
        <div class="spot-card-metrics">
          <span>&darr; <strong class="accent">${s.avgDl.toFixed(1)}</strong> Mbps</span>
          <span>&uarr; <strong class="green">${s.avgUl.toFixed(1)}</strong> Mbps</span>
          <span>Ping <strong>${s.avgPing}</strong> ms</span>
        </div>
      </div>`
    )
    .join("");
}

function renderHeadToHead() {
  const runs = getHistory().filter((item) => (item.category || "SPEED") === "SPEED" && item.dlNum > 0);
  const selA = $("h2h-select-a");
  const selB = $("h2h-select-b");
  const out = $("h2h-result");

  if (runs.length < 2) {
    selA.innerHTML = "<option>Need 2+ tests</option>";
    selB.innerHTML = "<option>Need 2+ tests</option>";
    out.innerHTML =
      '<div class="empty-sm">Run at least 2 speed tests to compare them head-to-head.</div>';
    return;
  }

  const prevA = selA.value;
  const prevB = selB.value;

  const optionsHtml = runs
    .slice(0, 25)
    .map(
      (r, idx) =>
        `<option value="${idx}">${r.time} • ${r.spot || "Default"} (${r.dl})</option>`
    )
    .join("");

  selA.innerHTML = optionsHtml;
  selB.innerHTML = optionsHtml;

  selA.value = prevA !== "" && Number(prevA) < runs.length ? prevA : "0";
  selB.value = prevB !== "" && Number(prevB) < runs.length ? prevB : "1";

  const updateDiff = () => {
    const a = runs[Number(selA.value)] || runs[0];
    const b = runs[Number(selB.value)] || runs[1];
    const dDl = a.dlNum - b.dlNum;
    const dUl = a.ulNum - b.ulNum;
    const dPing = a.pingNum - b.pingNum;
    const winner = dDl >= 0 ? `${a.spot || "Run A"} (${a.time})` : `${b.spot || "Run B"} (${b.time})`;

    out.innerHTML = `
      <div class="h2h-box">
        <span>Download Diff</span>
        <strong class="${dDl >= 0 ? "green" : "red"}">${dDl >= 0 ? "+" : ""}${dDl.toFixed(2)} Mbps</strong>
      </div>
      <div class="h2h-box">
        <span>Upload Diff</span>
        <strong class="${dUl >= 0 ? "green" : "red"}">${dUl >= 0 ? "+" : ""}${dUl.toFixed(2)} Mbps</strong>
      </div>
      <div class="h2h-box">
        <span>Ping Diff</span>
        <strong class="${dPing <= 0 ? "green" : "amber"}">${dPing >= 0 ? "+" : ""}${dPing} ms</strong>
      </div>
      <div class="h2h-box">
        <span>Faster Run</span>
        <strong class="accent">${winner}</strong>
      </div>`;
  };

  selA.onchange = updateDiff;
  selB.onchange = updateDiff;
  updateDiff();
}

// ==========================================
// QUICK 3-SECOND PING & JITTER CHECK (<5 KB)
// ==========================================
$("btn-ping-only").addEventListener("click", async () => {
  if (speedAbort) return;
  speedAbort = new AbortController();
  const signal = speedAbort.signal;

  $("btn-start-speed").classList.add("hidden");
  $("btn-ping-only").classList.add("hidden");
  $("btn-stop-speed").classList.remove("hidden");
  setStatus("Quick Ping Check...", "Ping Check");
  $("test-sub").textContent = "Running 3-second gaming ping & jitter check (uses <5 KB)...";

  const pings = [];
  let lost = 0;
  const probes = 10;

  try {
    for (let i = 0; i < probes; i++) {
      if (signal.aborted) break;
      const t0 = performance.now();
      try {
        await fetch(`${CF_DOWN}?bytes=0&qp=${Date.now()}-${i}`, {
          cache: "no-store",
          signal,
        });
        pings.push(performance.now() - t0);
        const avg = Math.round(pings.reduce((a, b) => a + b, 0) / pings.length);
        $("val-ping").textContent = `${avg} ms`;
        if (pings.length > 1) {
          let diff = 0;
          for (let j = 1; j < pings.length; j++) diff += Math.abs(pings[j] - pings[j - 1]);
          $("val-jitter").textContent = `Jitter: ${(diff / (pings.length - 1)).toFixed(1)} ms`;
        }
      } catch {
        if (signal.aborted) break;
        lost++;
      }
      $("val-loss").textContent = `${Math.round((lost / (i + 1)) * 100)}%`;
      await new Promise((r) => setTimeout(r, 180));
    }

    if (!signal.aborted && pings.length) {
      const avgPing = Math.round(pings.reduce((a, b) => a + b, 0) / pings.length);
      updatePersonalRecords(0, 0, avgPing);
      $("val-test-data").textContent = "Data Used: < 0.01 MB";
      setStatus("Ping Check Done");
      $("test-sub").textContent = `Ping check complete: ${avgPing} ms average.`;
    }
  } finally {
    speedAbort = null;
    $("btn-start-speed").classList.remove("hidden");
    $("btn-ping-only").classList.remove("hidden");
    $("btn-stop-speed").classList.add("hidden");
  }
});

async function runSpeedTest() {
  if (speedAbort) return;
  speedAbort = new AbortController();
  const signal = speedAbort.signal;

  const isDeep = speedTestMode === "deep";
  const isDual = speedTestMode === "dual";
  const dlDurationMs = isDeep ? 12000 : isDual ? 8500 : 6500;
  const ulDurationMs = isDeep ? 9000 : isDual ? 8500 : 5500;
  const spotLabel = $("spot-tag-input").value.trim() || "Default";

  $("btn-start-speed").classList.add("hidden");
  $("btn-ping-only").classList.add("hidden");
  $("btn-share-card").classList.add("hidden");
  $("btn-copy-result").classList.add("hidden");
  $("btn-stop-speed").classList.remove("hidden");

  dlPoints.length = 0;
  ulPoints.length = 0;
  drawSpeedChart();

  $("score-num").textContent = "...";
  $("score-rank").textContent = "Testing your connection...";
  $("score-badges").innerHTML = "";
  $("val-dl").textContent = "0.00";
  $("unit-dl").textContent = "Mbps (0.00 MB/s) • Peak: 0";
  $("delta-dl").textContent = "";
  $("val-ul").textContent = "0.00";
  $("unit-ul").textContent = "Mbps (0.00 MB/s) • Peak: 0";
  $("delta-ul").textContent = "";
  $("val-ping").textContent = "0 ms";
  $("val-jitter").textContent = "Jitter: 0.0 ms";
  $("delta-ping").textContent = "";
  $("val-loaded-ping").textContent = "0 ms";
  $("val-bufferbloat").textContent = "Testing lag...";
  $("val-throttle").textContent = "Checking...";
  $("val-throttle").className = "value amber";
  $("val-consistency").textContent = "Consistency: --";
  $("val-loss").textContent = "0%";
  $("val-test-data").textContent = "Data Used: 0.00 MB";

  let peakDl = 0;
  let peakUl = 0;
  let completedCleanly = false;

  try {
    setStatus("Testing Ping...", "Testing Ping");
    $("test-sub").textContent = "Step 1: Measuring ping, jitter & packet loss...";
    const pings = [];
    let lostCount = 0;
    const totalProbes = isDeep ? 20 : 12;

    for (let i = 0; i < totalProbes; i++) {
      if (signal.aborted) return;
      const probeCtrl = new AbortController();
      const timeoutId = setTimeout(() => probeCtrl.abort(), 2500);
      signal.addEventListener("abort", () => probeCtrl.abort());

      const t0 = performance.now();
      try {
        await fetch(`${CF_DOWN}?bytes=0&t=${Date.now()}-${i}`, {
          cache: "no-store",
          signal: probeCtrl.signal,
        });
        clearTimeout(timeoutId);
        pings.push(performance.now() - t0);

        const avg = pings.reduce((a, b) => a + b, 0) / pings.length;
        $("val-ping").textContent = `${Math.round(avg)} ms`;

        if (pings.length > 1) {
          let diff = 0;
          for (let j = 1; j < pings.length; j++) diff += Math.abs(pings[j] - pings[j - 1]);
          $("val-jitter").textContent = `Jitter: ${(diff / (pings.length - 1)).toFixed(1)} ms`;
        }
      } catch {
        clearTimeout(timeoutId);
        if (signal.aborted) return;
        lostCount++;
      }

      const lossPct = Math.round((lostCount / (i + 1)) * 100);
      $("val-loss").textContent = `${lossPct}%`;
    }

    const finalPing = pings.length
      ? Math.round(pings.reduce((a, b) => a + b, 0) / pings.length)
      : 0;
    const finalLossPct = Math.round((lostCount / totalProbes) * 100);

    let dlBytes = 0;
    let ulBytes = 0;
    let finalDlMbps = 0;
    let finalUlMbps = 0;
    let avgDlLoaded = finalPing;
    let avgUlLoaded = finalPing;

    const uploadChunk = new Uint8Array(1024 * 1024);

    if (isDual) {
      setStatus("Dual DL + UL Stress...", "Dual Stress");
      $("test-sub").textContent = "Step 2: Testing simultaneous Download + Upload speed & lag...";

      let lastDl = 0;
      let lastUl = 0;
      let lastT = performance.now();
      const startBoth = performance.now();
      const dualCtrl = new AbortController();
      const dualTimer = setTimeout(() => dualCtrl.abort(), dlDurationMs);
      signal.addEventListener("abort", () => dualCtrl.abort());

      const dualLoadedPings = [];
      const dualPingLoop = async () => {
        while (!dualCtrl.signal.aborted) {
          try {
            const t0 = performance.now();
            await fetch(`${CF_DOWN}?bytes=0&dlp=${Date.now()}`, {
              cache: "no-store",
              signal: dualCtrl.signal,
            });
            dualLoadedPings.push(performance.now() - t0);
            const avgLp = dualLoadedPings.reduce((a, b) => a + b, 0) / dualLoadedPings.length;
            $("val-loaded-ping").textContent = `${Math.round(avgLp)} ms`;
          } catch {
            break;
          }
          await new Promise((r) => setTimeout(r, 300));
        }
      };

      const dualChartTicker = setInterval(() => {
        const now = performance.now();
        const dt = Math.max((now - lastT) / 1000, 0.05);
        const instDl = ((dlBytes - lastDl) * 8) / (dt * 1_000_000);
        const instUl = ((ulBytes - lastUl) * 8) / (dt * 1_000_000);
        lastDl = dlBytes;
        lastUl = ulBytes;
        lastT = now;
        if (instDl > peakDl) peakDl = instDl;
        if (instUl > peakUl) peakUl = instUl;
        dlPoints.push(instDl);
        ulPoints.push(instUl);
        drawSpeedChart();
      }, 250);

      const dlW = async (id) => {
        while (!dualCtrl.signal.aborted) {
          try {
            const res = await fetch(
              `${CF_DOWN}?bytes=35000000&w=${id}&t=${Date.now()}-${Math.random()}`,
              { cache: "no-store", signal: dualCtrl.signal }
            );
            const reader = res.body.getReader();
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value) {
                dlBytes += value.byteLength;
                const sec = Math.max((performance.now() - startBoth) / 1000, 0.05);
                const mbps = (dlBytes * 8) / (sec * 1_000_000);
                $("val-dl").textContent = mbps.toFixed(2);
                $("unit-dl").textContent = `Mbps (${(mbps / 8).toFixed(2)} MB/s) • Peak: ${peakDl.toFixed(0)}`;
                $("val-test-data").textContent = `Data Used: ${formatBytes(dlBytes + ulBytes)}`;
              }
            }
          } catch {
            break;
          }
        }
      };

      const ulW = async () => {
        while (!dualCtrl.signal.aborted) {
          try {
            const res = await fetch(`${CF_UP}?t=${Date.now()}-${Math.random()}`, {
              method: "POST",
              body: uploadChunk,
              signal: dualCtrl.signal,
            });
            if (res.ok) {
              ulBytes += uploadChunk.byteLength;
              const sec = Math.max((performance.now() - startBoth) / 1000, 0.05);
              const mbps = (ulBytes * 8) / (sec * 1_000_000);
              $("val-ul").textContent = mbps.toFixed(2);
              $("unit-ul").textContent = `Mbps (${(mbps / 8).toFixed(2)} MB/s) • Peak: ${peakUl.toFixed(0)}`;
              $("val-test-data").textContent = `Data Used: ${formatBytes(dlBytes + ulBytes)}`;
            }
          } catch {
            break;
          }
        }
      };

      await Promise.all([
        dlW(1),
        dlW(2),
        dlW(3),
        dlW(4),
        dlW(5),
        dlW(6),
        ulW(),
        ulW(),
        ulW(),
        dualPingLoop(),
      ]);
      clearTimeout(dualTimer);
      clearInterval(dualChartTicker);

      if (signal.aborted) return;
      const totalBothSec = Math.max((performance.now() - startBoth) / 1000, 0.1);
      finalDlMbps = (dlBytes * 8) / (totalBothSec * 1_000_000);
      finalUlMbps = (ulBytes * 8) / (totalBothSec * 1_000_000);
      avgDlLoaded = dualLoadedPings.length
        ? Math.round(dualLoadedPings.reduce((a, b) => a + b, 0) / dualLoadedPings.length)
        : finalPing;
      avgUlLoaded = avgDlLoaded;
    } else {
      setStatus("Testing Download...", "Download Test");
      $("test-sub").textContent = isDeep
        ? "Step 2/3: Deep 12s stress test (checking ISP throttling)..."
        : "Step 2/3: Measuring download speed & lag under load...";

      let lastSampleBytes = 0;
      let lastSampleTime = performance.now();
      const dlStart = performance.now();
      const dlCtrl = new AbortController();
      const dlTimer = setTimeout(() => dlCtrl.abort(), dlDurationMs);
      signal.addEventListener("abort", () => dlCtrl.abort());

      const dlLoadedPings = [];
      const dlLoadedLoop = async () => {
        while (!dlCtrl.signal.aborted) {
          try {
            const t0 = performance.now();
            await fetch(`${CF_DOWN}?bytes=0&lp=${Date.now()}`, {
              cache: "no-store",
              signal: dlCtrl.signal,
            });
            dlLoadedPings.push(performance.now() - t0);
            const avgLp = dlLoadedPings.reduce((a, b) => a + b, 0) / dlLoadedPings.length;
            $("val-loaded-ping").textContent = `${Math.round(avgLp)} ms`;
          } catch {
            break;
          }
          await new Promise((r) => setTimeout(r, 300));
        }
      };

      const dlChartTicker = setInterval(() => {
        const now = performance.now();
        const dt = Math.max((now - lastSampleTime) / 1000, 0.05);
        const instantMbps = ((dlBytes - lastSampleBytes) * 8) / (dt * 1_000_000);
        lastSampleBytes = dlBytes;
        lastSampleTime = now;
        if (instantMbps > peakDl) peakDl = instantMbps;
        dlPoints.push(instantMbps);
        drawSpeedChart();
      }, 250);

      const dlWorker = async (id) => {
        while (!dlCtrl.signal.aborted) {
          try {
            const res = await fetch(
              `${CF_DOWN}?bytes=35000000&w=${id}&t=${Date.now()}-${Math.random()}`,
              { cache: "no-store", signal: dlCtrl.signal }
            );
            const reader = res.body.getReader();
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value) {
                dlBytes += value.byteLength;
                const sec = Math.max((performance.now() - dlStart) / 1000, 0.05);
                const mbps = (dlBytes * 8) / (sec * 1_000_000);
                $("val-dl").textContent = mbps.toFixed(2);
                $("unit-dl").textContent = `Mbps (${(mbps / 8).toFixed(2)} MB/s) • Peak: ${peakDl.toFixed(0)}`;
                $("val-test-data").textContent = `Data Used: ${formatBytes(dlBytes)}`;
                document.title = `↓ ${mbps.toFixed(1)} Mbps • NetProbe Apex`;
              }
            }
          } catch {
            break;
          }
        }
      };

      await Promise.all([
        dlWorker(1),
        dlWorker(2),
        dlWorker(3),
        dlWorker(4),
        dlWorker(5),
        dlWorker(6),
        dlWorker(7),
        dlWorker(8),
        dlLoadedLoop(),
      ]);
      clearTimeout(dlTimer);
      clearInterval(dlChartTicker);

      if (signal.aborted) return;
      const dlSec = Math.max((performance.now() - dlStart) / 1000, 0.1);
      finalDlMbps = (dlBytes * 8) / (dlSec * 1_000_000);
      if (finalDlMbps > peakDl) peakDl = finalDlMbps;
      avgDlLoaded = dlLoadedPings.length
        ? Math.round(dlLoadedPings.reduce((a, b) => a + b, 0) / dlLoadedPings.length)
        : finalPing;

      setStatus("Testing Upload...", "Upload Test");
      $("test-sub").textContent = "Step 3/3: Measuring upload speed & upload lag...";
      let lastUlBytes = 0;
      let lastUlTime = performance.now();
      const ulStart = performance.now();
      let ulDone = false;
      const ulTimer = setTimeout(() => {
        ulDone = true;
      }, ulDurationMs);

      const ulLoadedPings = [];
      const ulLoadedLoop = async () => {
        while (!ulDone && !signal.aborted) {
          try {
            const t0 = performance.now();
            await fetch(`${CF_DOWN}?bytes=0&ulp=${Date.now()}`, {
              cache: "no-store",
              signal,
            });
            ulLoadedPings.push(performance.now() - t0);
          } catch {
            break;
          }
          await new Promise((r) => setTimeout(r, 350));
        }
      };

      const ulChartTicker = setInterval(() => {
        const now = performance.now();
        const dt = Math.max((now - lastUlTime) / 1000, 0.05);
        const instantMbps = ((ulBytes - lastUlBytes) * 8) / (dt * 1_000_000);
        lastUlBytes = ulBytes;
        lastUlTime = now;
        if (instantMbps > peakUl) peakUl = instantMbps;
        ulPoints.push(instantMbps);
        drawSpeedChart();
      }, 250);

      const ulWorker = async () => {
        while (!ulDone && !signal.aborted) {
          try {
            const res = await fetch(`${CF_UP}?t=${Date.now()}-${Math.random()}`, {
              method: "POST",
              body: uploadChunk,
              signal,
            });
            if (res.ok) {
              ulBytes += uploadChunk.byteLength;
              const sec = Math.max((performance.now() - ulStart) / 1000, 0.05);
              const mbps = (ulBytes * 8) / (sec * 1_000_000);
              $("val-ul").textContent = mbps.toFixed(2);
              $("unit-ul").textContent = `Mbps (${(mbps / 8).toFixed(2)} MB/s) • Peak: ${peakUl.toFixed(0)}`;
              $("val-test-data").textContent = `Data Used: ${formatBytes(dlBytes + ulBytes)}`;
              document.title = `↑ ${mbps.toFixed(1)} Mbps • NetProbe Apex`;
            }
          } catch {
            break;
          }
        }
      };

      await Promise.all([ulWorker(), ulWorker(), ulWorker(), ulWorker(), ulLoadedLoop()]);
      clearTimeout(ulTimer);
      clearInterval(ulChartTicker);

      if (signal.aborted) return;
      const ulSec = Math.max((performance.now() - ulStart) / 1000, 0.1);
      finalUlMbps = (ulBytes * 8) / (ulSec * 1_000_000);
      if (finalUlMbps > peakUl) peakUl = finalUlMbps;
      avgUlLoaded = ulLoadedPings.length
        ? Math.round(ulLoadedPings.reduce((a, b) => a + b, 0) / ulLoadedPings.length)
        : avgDlLoaded;
    }

    $("val-dl").textContent = finalDlMbps.toFixed(2);
    $("unit-dl").textContent = `Mbps (${(finalDlMbps / 8).toFixed(2)} MB/s) • Peak: ${peakDl.toFixed(0)}`;
    $("val-ul").textContent = finalUlMbps.toFixed(2);
    $("unit-ul").textContent = `Mbps (${(finalUlMbps / 8).toFixed(2)} MB/s) • Peak: ${peakUl.toFixed(0)}`;

    let throttleLabel = "No Throttling";
    let throttleClass = "value green";
    let consistencyPct = 95;
    if (dlPoints.length >= 8) {
      const valid = dlPoints.slice(2);
      const half = Math.floor(valid.length / 2);
      const earlyAvg = valid.slice(0, half).reduce((a, b) => a + b, 0) / half;
      const lateAvg = valid.slice(half).reduce((a, b) => a + b, 0) / (valid.length - half);
      const mean = valid.reduce((a, b) => a + b, 0) / valid.length;
      const variance =
        valid.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / valid.length;
      const stdDev = Math.sqrt(variance);
      consistencyPct = Math.max(10, Math.min(100, Math.round(100 - (stdDev / Math.max(mean, 1)) * 100)));

      if (earlyAvg > 15 && lateAvg < earlyAvg * 0.65) {
        throttleLabel = "Throttling Detected!";
        throttleClass = "value red";
      } else if (earlyAvg > 15 && lateAvg < earlyAvg * 0.82) {
        throttleLabel = "Slight Drop";
        throttleClass = "value amber";
      }
    }
    $("val-throttle").textContent = throttleLabel;
    $("val-throttle").className = throttleClass;
    $("val-consistency").textContent = `Consistency: ${consistencyPct}%`;

    const worstLoadedPing = Math.max(avgDlLoaded, avgUlLoaded);
    const bloatDelta = Math.max(0, worstLoadedPing - finalPing);
    let grade = "A+ (Zero Lag)";
    if (bloatDelta > 150) grade = "D (Heavy Lag)";
    else if (bloatDelta > 75) grade = "C (Moderate Lag)";
    else if (bloatDelta > 30) grade = "B (Good)";
    else if (bloatDelta > 10) grade = "A (Great)";

    $("val-loaded-ping").textContent = `${worstLoadedPing} ms`;
    $("val-bufferbloat").textContent = isDual
      ? `${grade} (Simultaneous Load)`
      : `${grade} (DL ${avgDlLoaded} / UL ${avgUlLoaded})`;

    const totalMoved = dlBytes + ulBytes;
    $("val-test-data").textContent = `Data Used: ${formatBytes(totalMoved)}`;

    lastTestedDlMbps = finalDlMbps;
    computeConnectionScore(finalDlMbps, finalUlMbps, finalPing, worstLoadedPing, finalLossPct);
    updateReadiness(finalDlMbps, finalUlMbps, finalPing, worstLoadedPing, finalLossPct);
    updateEtas(finalDlMbps);
    updatePersonalRecords(finalDlMbps, finalUlMbps, finalPing);
    showDeltas(finalDlMbps, finalUlMbps, finalPing);
    recordSessionRun(finalDlMbps, finalUlMbps, finalPing);

    lastResultSummary = {
      dl: finalDlMbps.toFixed(2),
      ul: finalUlMbps.toFixed(2),
      ping: finalPing,
      loadedPing: worstLoadedPing,
      loss: finalLossPct,
      throttle: throttleLabel,
      spot: spotLabel,
      score: $("score-num").textContent,
      isp: $("info-isp").textContent,
      date: new Date().toLocaleString(),
    };

    $("btn-share-card").classList.remove("hidden");
    $("btn-copy-result").classList.remove("hidden");

    setStatus("Test Complete");
    $("test-sub").textContent = "All speed & quality checks complete.";

    const testTypeName = isDual ? "Dual DL+UL" : isDeep ? "Deep Test" : "Speed Test";
    addHistory({
      category: "SPEED",
      type: testTypeName,
      spot: spotLabel,
      isp: detectedIspShort,
      timeSlot: getTimeSlotLabel(),
      dl: `${finalDlMbps.toFixed(2)} Mbps`,
      ul: `${finalUlMbps.toFixed(2)} Mbps`,
      ping: `${finalPing} ms`,
      data: formatBytes(totalMoved),
      dlNum: finalDlMbps,
      ulNum: finalUlMbps,
      pingNum: finalPing,
    });
    renderSpotComparison();
    renderHeadToHead();
    drawTrendChart();
    completedCleanly = true;
  } catch {
    setStatus("Stopped");
  } finally {
    speedAbort = null;
    $("btn-start-speed").classList.remove("hidden");
    $("btn-ping-only").classList.remove("hidden");
    $("btn-stop-speed").classList.add("hidden");

    if (completedCleanly && repeatMode === "loop") {
      $("auto-countdown").textContent = "Looping in 2s...";
      loopNextTimeout = setTimeout(() => {
        if (repeatMode === "loop" && !speedAbort) {
          $("auto-countdown").textContent = "Continuous Loop Active";
          runSpeedTest();
        }
      }, 2000);
    }
  }
}

$("btn-start-speed").addEventListener("click", runSpeedTest);
$("btn-stop-speed").addEventListener("click", () => {
  if (speedAbort) speedAbort.abort();
  speedAbort = null;
  if (repeatMode === "loop") {
    repeatMode = "off";
    clearAllRepeatTimers();
    document.querySelectorAll(".auto-pill").forEach((b) => b.classList.remove("active"));
    document.querySelector('.auto-pill[data-mode="off"]').classList.add("active");
  }
  setStatus("Stopped");
  $("test-sub").textContent = "Speed test stopped.";
  $("btn-start-speed").classList.remove("hidden");
  $("btn-ping-only").classList.remove("hidden");
  $("btn-stop-speed").classList.add("hidden");
});

$("btn-copy-result").addEventListener("click", async () => {
  if (!lastResultSummary) return;
  const text = `NetProbe Apex [${lastResultSummary.spot}] — Score: ${lastResultSummary.score}/100 (${lastResultSummary.isp})
Download: ${lastResultSummary.dl} Mbps | Upload: ${lastResultSummary.ul} Mbps
Ping: ${lastResultSummary.ping} ms (Loaded: ${lastResultSummary.loadedPing} ms) | Loss: ${lastResultSummary.loss}% | ${lastResultSummary.throttle}`;
  try {
    await navigator.clipboard.writeText(text);
    const btn = $("btn-copy-result");
    btn.textContent = "Copied!";
    setTimeout(() => (btn.textContent = "Copy Result"), 1800);
  } catch {
    // Ignore
  }
});

$("btn-share-card").addEventListener("click", () => {
  if (!lastResultSummary) return;
  const c = document.createElement("canvas");
  c.width = 720;
  c.height = 380;
  const ctx = c.getContext("2d");

  ctx.fillStyle = "#09090b";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = "#24242c";
  ctx.lineWidth = 4;
  ctx.strokeRect(12, 12, c.width - 24, c.height - 24);

  ctx.fillStyle = currentAccent;
  ctx.font = "bold 16px sans-serif";
  ctx.fillText(`NETPROBE APEX • SCORE: ${lastResultSummary.score}/100 (${lastResultSummary.spot})`, 36, 54);

  ctx.fillStyle = "#9494a3";
  ctx.font = "14px sans-serif";
  ctx.fillText(`${lastResultSummary.isp}  •  ${lastResultSummary.date}`, 36, 80);

  ctx.fillStyle = "#9494a3";
  ctx.font = "bold 14px sans-serif";
  ctx.fillText("DOWNLOAD", 36, 140);
  ctx.fillStyle = currentAccent;
  ctx.font = "bold 54px sans-serif";
  ctx.fillText(`${lastResultSummary.dl} Mbps`, 36, 198);

  ctx.fillStyle = "#9494a3";
  ctx.font = "bold 14px sans-serif";
  ctx.fillText("UPLOAD", 380, 140);
  ctx.fillStyle = "#34d399";
  ctx.font = "bold 54px sans-serif";
  ctx.fillText(`${lastResultSummary.ul} Mbps`, 380, 198);

  ctx.fillStyle = "#f4f4f6";
  ctx.font = "bold 19px sans-serif";
  ctx.fillText(`Ping: ${lastResultSummary.ping} ms`, 36, 282);
  ctx.fillText(`Loaded: ${lastResultSummary.loadedPing} ms`, 220, 282);
  ctx.fillText(`Loss: ${lastResultSummary.loss}%`, 425, 282);
  ctx.fillText(lastResultSummary.throttle, 545, 282);

  ctx.fillStyle = "#52525b";
  ctx.font = "13px sans-serif";
  ctx.fillText("Generated by NetProbe Apex", 36, 342);

  const link = document.createElement("a");
  link.download = `netprobe-apex-${Date.now()}.png`;
  link.href = c.toDataURL("image/png");
  link.click();
});

// ==========================================
// 2X TURBO DATA WASTER + BACKGROUND WORKER + GB/HR PACE
// ==========================================
let wasteMode = "size";
let targetWasteMb = 1024;
let targetWasteMin = 1;
let targetClockStr = "23:55";
let burnDirection = "both";
const BURN_DOWN_HOSTS = [
  "https://speed.cloudflare.com/__down",
  "https://mensura.cdn-apple.com/api/v1/gm/large",
];
let speedCapMbSec = 0;
let wasteAbort = null;
let wastePaused = false;
let autoPausedForLag = false;
let wakeLockSentinel = null;
let activeTargetBytes = Infinity;

function computeClockDurationMs(hhmm) {
  const [hh, mm] = hhmm.split(":").map(Number);
  if (Number.isNaN(hh) || Number.isNaN(mm)) return 60 * 1000;
  const now = new Date();
  const target = new Date();
  target.setHours(hh, mm, 0, 0);
  if (target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1);
  }
  return Math.max(5000, target.getTime() - now.getTime());
}

$("btn-pause-waste").addEventListener("click", () => {
  if (!wasteAbort) return;
  wastePaused = !wastePaused;
  autoPausedForLag = false;
  $("btn-pause-waste").textContent = wastePaused ? "Resume" : "Pause";
  setStatus(wastePaused ? "Paused" : "Burning Data...", wastePaused ? "Paused" : "Burning");
});

$("btn-add-1gb").addEventListener("click", () => {
  if (wasteMode === "size" && activeTargetBytes !== Infinity) {
    targetWasteMb += 1024;
    activeTargetBytes = targetWasteMb * 1024 * 1024;
    $("waste-target-label").textContent = `Target: ${formatBytes(activeTargetBytes)}`;
  }
});

$("btn-set-leftover").addEventListener("click", () => {
  const totalGb = Number($("plan-total-gb").value);
  const usedGb = Number($("plan-used-gb").value || "0");
  if (totalGb > 0 && totalGb > usedGb) {
    const leftoverMb = Math.max(1, Math.round((totalGb - usedGb) * 1024));
    document.querySelectorAll(".mode-btn").forEach((b) => b.classList.remove("active"));
    document.querySelector('.mode-btn[data-wmode="size"]').classList.add("active");
    wasteMode = "size";
    $("wmode-size").classList.remove("hidden");
    $("wmode-timer").classList.add("hidden");
    $("wmode-clock").classList.add("hidden");

    document.querySelectorAll(".preset").forEach((b) => b.classList.remove("active"));
    targetWasteMb = leftoverMb;
    $("custom-mb").value = leftoverMb;
    $("waste-target-label").textContent = `Leftover Target: ${formatBytes(leftoverMb * 1024 * 1024)}`;
  }
});

document.querySelectorAll(".mode-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".mode-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    wasteMode = btn.dataset.wmode;
    $("wmode-size").classList.toggle("hidden", wasteMode !== "size");
    $("wmode-timer").classList.toggle("hidden", wasteMode !== "timer");
    $("wmode-clock").classList.toggle("hidden", wasteMode !== "clock");

    if (wasteMode === "size") {
      $("waste-target-label").textContent =
        targetWasteMb === 0 ? "Target: Unlimited" : `Target: ${formatBytes(targetWasteMb * 1024 * 1024)}`;
    } else if (wasteMode === "timer") {
      $("waste-target-label").textContent = `Timer: ${targetWasteMin} min(s)`;
    } else {
      $("waste-target-label").textContent = `Stops at ${targetClockStr}`;
    }
  });
});

document.querySelectorAll(".preset").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".preset").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    targetWasteMb = Number(btn.dataset.mb);
    $("waste-target-label").textContent =
      targetWasteMb === 0 ? "Target: Unlimited" : `Target: ${formatBytes(targetWasteMb * 1024 * 1024)}`;
  });
});

$("btn-apply-mb").addEventListener("click", () => {
  const val = Number($("custom-mb").value);
  if (val > 0) {
    document.querySelectorAll(".preset").forEach((b) => b.classList.remove("active"));
    targetWasteMb = val;
    $("waste-target-label").textContent = `Target: ${formatBytes(targetWasteMb * 1024 * 1024)}`;
  }
});

document.querySelectorAll(".t-preset").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".t-preset").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    targetWasteMin = Number(btn.dataset.min);
    $("waste-target-label").textContent = `Timer: ${targetWasteMin} min(s)`;
  });
});

$("btn-apply-min").addEventListener("click", () => {
  const val = Number($("custom-min").value);
  if (val > 0) {
    document.querySelectorAll(".t-preset").forEach((b) => b.classList.remove("active"));
    targetWasteMin = val;
    $("waste-target-label").textContent = `Timer: ${targetWasteMin} min(s)`;
  }
});

document.querySelectorAll(".c-preset").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".c-preset").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    targetClockStr = btn.dataset.clock;
    $("target-clock-input").value = targetClockStr;
    $("waste-target-label").textContent = `Stops at ${targetClockStr}`;
  });
});

$("btn-apply-clock").addEventListener("click", () => {
  const val = $("target-clock-input").value;
  if (val) {
    document.querySelectorAll(".c-preset").forEach((b) => b.classList.remove("active"));
    targetClockStr = val;
    $("waste-target-label").textContent = `Stops at ${targetClockStr}`;
  }
});

document.querySelectorAll(".dir-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".dir-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    burnDirection = btn.dataset.dir;
  });
});

document.querySelectorAll(".cap-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".cap-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    $("custom-cap-input").value = "";
    speedCapMbSec = Number(btn.dataset.cap);
  });
});

$("custom-cap-input").addEventListener("input", (e) => {
  const val = Number(e.target.value);
  if (val > 0) {
    document.querySelectorAll(".cap-btn").forEach((b) => b.classList.remove("active"));
    speedCapMbSec = val;
  } else {
    document.querySelector('.cap-btn[data-cap="0"]').classList.add("active");
    speedCapMbSec = 0;
  }
});

$("thread-slider").addEventListener("input", (e) => {
  $("thread-label").textContent = `${e.target.value} Streams`;
});

async function requestWakeLock() {
  if (!$("chk-wakelock").checked) return;
  try {
    if ("wakeLock" in navigator) {
      wakeLockSentinel = await navigator.wakeLock.request("screen");
    }
  } catch {
    // Unsupported
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && wasteAbort && $("chk-wakelock")?.checked) {
    requestWakeLock();
  }
});

async function releaseWakeLock() {
  try {
    if (wakeLockSentinel) {
      await wakeLockSentinel.release();
      wakeLockSentinel = null;
    }
  } catch {
    // Ignore
  }
}

async function startWaster() {
  if (wasteAbort) return;

  if ($("chk-sound")?.checked && "Notification" in window && Notification.permission === "default") {
    Notification.requestPermission().catch(() => {});
  }

  wasteAbort = new AbortController();
  wastePaused = false;
  autoPausedForLag = false;
  const signal = wasteAbort.signal;

  activeTargetBytes =
    wasteMode === "size" && targetWasteMb > 0 ? targetWasteMb * 1024 * 1024 : Infinity;

  let targetMs = Infinity;
  if (wasteMode === "timer") {
    targetMs = targetWasteMin * 60 * 1000;
  } else if (wasteMode === "clock") {
    targetMs = computeClockDurationMs(targetClockStr);
  }

  $("btn-start-waste").classList.add("hidden");
  $("btn-stop-waste").classList.remove("hidden");
  $("btn-pause-waste").classList.remove("hidden");
  $("btn-pause-waste").textContent = "Pause";
  if (wasteMode === "size" && activeTargetBytes !== Infinity) {
    $("btn-add-1gb").classList.remove("hidden");
  }
  setStatus(burnDirection === "both" ? "2X Burning (Down+Up)..." : "Burning Data...", "Burning Data");
  await requestWakeLock();

  wastePoints.length = 0;
  drawWasteChart();

  const threads = Number($("thread-slider").value) || 32;
  let burnedDown = 0;
  let burnedUp = 0;
  let lastTotalBytes = 0;
  let lastTime = performance.now();
  let peakMbSec = 0;
  let stoppedForBattery = false;
  const start = performance.now();

  let timerStop = null;
  if (targetMs !== Infinity) {
    timerStop = setTimeout(() => {
      if (wasteAbort) wasteAbort.abort();
    }, targetMs);
  }

  const safetyGuardTimer = setInterval(async () => {
    if ($("chk-bat-guard")?.checked && "getBattery" in navigator) {
      try {
        const bat = await navigator.getBattery();
        if (!bat.charging && bat.level <= 0.15) {
          stoppedForBattery = true;
          if (wasteAbort) wasteAbort.abort();
          return;
        }
      } catch {
        // Ignore
      }
    }

    if ($("chk-lag-guard")?.checked && !signal.aborted) {
      try {
        const t0 = performance.now();
        await fetch(`${CF_DOWN}?bytes=0&lg=${Date.now()}`, { cache: "no-store", signal });
        const rtt = performance.now() - t0;
        if (rtt > 150 && !wastePaused) {
          wastePaused = true;
          autoPausedForLag = true;
          $("btn-pause-waste").textContent = "Resume";
          setStatus(`Auto-Paused (Ping ${Math.round(rtt)}ms)`, "Lag Paused");
        } else if (rtt <= 120 && autoPausedForLag) {
          wastePaused = false;
          autoPausedForLag = false;
          $("btn-pause-waste").textContent = "Pause";
          setStatus("Resumed Burning...", "Burning Data");
        }
      } catch {
        // Ignore
      }
    }
  }, 2500);

  // Web Worker ticker stays accurate even when switching browser tabs
  const stopUiTicker = createBackgroundTicker(250, () => {
    const totalBurned = burnedDown + burnedUp;
    const now = performance.now();
    const elapsedMs = now - start;
    const sec = Math.max(elapsedMs / 1000, 0.05);
    const dt = Math.max((now - lastTime) / 1000, 0.05);

    const instantMbSec = wastePaused ? 0 : (totalBurned - lastTotalBytes) / (dt * 1024 * 1024);
    if (instantMbSec > peakMbSec) peakMbSec = instantMbSec;
    lastTotalBytes = totalBurned;
    lastTime = now;

    wastePoints.push(instantMbSec);
    if (wastePoints.length > 60) wastePoints.shift();
    drawWasteChart();

    const avgBytesPerSec = totalBurned / sec;
    const mbps = (avgBytesPerSec * 8) / 1_000_000;
    const gbPerHour = (avgBytesPerSec * 3600) / (1024 * 1024 * 1024);

    $("waste-total").textContent = formatBytes(totalBurned);
    $("waste-speed").textContent = wastePaused
      ? "PAUSED"
      : `${(avgBytesPerSec / (1024 * 1024)).toFixed(2)} MB/s`;
    $("waste-mbps").textContent = `${mbps.toFixed(2)} Mbps • ~${gbPerHour.toFixed(1)} GB/hr`;
    $("waste-time").textContent = formatDuration(sec);

    if (burnDirection === "both") {
      $("waste-target-label").textContent = `Down: ${formatBytes(burnedDown)} • Up: ${formatBytes(burnedUp)}`;
    }

    if (wasteMode === "timer" || wasteMode === "clock") {
      const pct = Math.min(100, (elapsedMs / targetMs) * 100);
      const remSec = Math.max(0, (targetMs - elapsedMs) / 1000);
      $("waste-bar").style.width = `${pct}%`;
      $("waste-pct").textContent = `${Math.floor(pct)}%`;
      $("waste-eta").textContent = `Left: ${formatDuration(remSec)}`;
      document.title = `[${Math.floor(pct)}%] ${formatBytes(totalBurned)} • NetProbe Apex`;
    } else if (activeTargetBytes !== Infinity) {
      const pct = Math.min(100, (totalBurned / activeTargetBytes) * 100);
      const remBytes = Math.max(0, activeTargetBytes - totalBurned);
      const eta = avgBytesPerSec > 0 ? remBytes / avgBytesPerSec : 0;
      $("waste-bar").style.width = `${pct}%`;
      $("waste-pct").textContent = `${Math.floor(pct)}%`;
      $("waste-eta").textContent = `ETA: ${formatDuration(eta)}`;
      if (eta > 0 && Number.isFinite(eta)) {
        const doneAt = new Date(Date.now() + eta * 1000);
        $("waste-est-line").textContent = `Est. Finish: ~${doneAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })} (${formatDuration(eta)} left)`;
      }
      document.title = `[${Math.floor(pct)}%] ${formatBytes(totalBurned)} • NetProbe Apex`;
    } else {
      $("waste-bar").style.width = "100%";
      $("waste-pct").textContent = "∞";
      $("waste-eta").textContent = "Unlimited Mode";
      document.title = `${formatBytes(totalBurned)} Burned • NetProbe Apex`;
    }
  });

  const downWorker = async (id) => {
    while (!signal.aborted && burnedDown + burnedUp < activeTargetBytes) {
      if (wastePaused) {
        await new Promise((r) => setTimeout(r, 120));
        continue;
      }
      try {
        if (speedCapMbSec > 0) {
          const elapsedSec = Math.max((performance.now() - start) / 1000, 0.05);
          const allowedBytes = speedCapMbSec * 1024 * 1024 * elapsedSec;
          if (burnedDown + burnedUp > allowedBytes) {
            await new Promise((r) => setTimeout(r, 80));
            continue;
          }
        }

        const remaining = activeTargetBytes - (burnedDown + burnedUp);
        const maxChunk = speedCapMbSec > 0 ? 5_000_000 : 100_000_000;
        const chunkBytes =
          activeTargetBytes === Infinity ? maxChunk : Math.min(maxChunk, Math.max(1_000_000, remaining));

        // Rotate across multi-CDN origins (Cloudflare + Apple CDN) to bypass per-host browser socket caps
        const useApple = id % 3 === 0 && speedCapMbSec === 0 && chunkBytes >= 25_000_000;
        const targetUrl = useApple
          ? `https://mensura.cdn-apple.com/api/v1/gm/large?w=${id}&t=${Date.now()}-${Math.random()}`
          : `${CF_DOWN}?bytes=${chunkBytes}&burn=${id}&t=${Date.now()}-${Math.random()}`;

        const res = await fetch(targetUrl, {
          cache: "no-store",
          priority: "high",
          signal,
        });
        if (!res.ok || !res.body) {
          await new Promise((r) => setTimeout(r, 150));
          continue;
        }
        const reader = res.body.getReader();
        while (!signal.aborted && burnedDown + burnedUp < activeTargetBytes) {
          if (wastePaused) {
            await new Promise((r) => setTimeout(r, 120));
            continue;
          }
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            burnedDown += value.byteLength;
            if (burnedDown + burnedUp >= activeTargetBytes) {
              wasteAbort.abort();
              break;
            }
            if (speedCapMbSec > 0) {
              const elapsedSec = Math.max((performance.now() - start) / 1000, 0.05);
              const allowedBytes = speedCapMbSec * 1024 * 1024 * elapsedSec;
              if (burnedDown + burnedUp > allowedBytes) {
                await new Promise((r) => setTimeout(r, 80));
              }
            }
          }
        }
      } catch {
        if (signal.aborted) break;
        await new Promise((r) => setTimeout(r, 150));
      }
    }
  };

  const upPayload = new Uint8Array(8 * 1024 * 1024); // 8 MB upload bursts
  const upWorker = async () => {
    while (!signal.aborted && burnedDown + burnedUp < activeTargetBytes) {
      if (wastePaused) {
        await new Promise((r) => setTimeout(r, 120));
        continue;
      }
      try {
        if (speedCapMbSec > 0) {
          const elapsedSec = Math.max((performance.now() - start) / 1000, 0.05);
          const allowedBytes = speedCapMbSec * 1024 * 1024 * elapsedSec;
          if (burnedDown + burnedUp > allowedBytes) {
            await new Promise((r) => setTimeout(r, 80));
            continue;
          }
        }
        const res = await fetch(`${CF_UP}?burn=1&t=${Date.now()}-${Math.random()}`, {
          method: "POST",
          body: upPayload,
          priority: "high",
          signal,
        });
        if (res.ok) {
          burnedUp += upPayload.byteLength;
          if (burnedDown + burnedUp >= activeTargetBytes) {
            wasteAbort.abort();
            break;
          }
        } else {
          await new Promise((r) => setTimeout(r, 150));
        }
      } catch {
        if (signal.aborted) break;
        await new Promise((r) => setTimeout(r, 150));
      }
    }
  };

  const allWorkers = Array.from({ length: threads }, (_, i) => downWorker(i + 1));
  if (burnDirection === "both") {
    const upThreads = Math.max(4, Math.min(12, Math.floor(threads / 2)));
    for (let i = 0; i < upThreads; i++) {
      allWorkers.push(upWorker());
    }
  }

  await Promise.all(allWorkers);
  stopUiTicker();
  clearInterval(safetyGuardTimer);
  if (timerStop) clearTimeout(timerStop);
  await releaseWakeLock();

  const totalBurned = burnedDown + burnedUp;
  const totalSec = Math.max((performance.now() - start) / 1000, 0.1);
  const avgMbps = (totalBurned * 8) / (totalSec * 1_000_000);
  $("waste-total").textContent = formatBytes(totalBurned);
  if (wasteMode === "timer" || wasteMode === "clock" || activeTargetBytes !== Infinity) {
    $("waste-bar").style.width = "100%";
    $("waste-pct").textContent = "100%";
  }

  setStatus(stoppedForBattery ? "Stopped (<15% Battery)" : "Done");
  sendBrowserAlert(
    "NetProbe Apex — Data Burn Finished",
    `Wasted ${formatBytes(totalBurned)} in ${formatDuration(totalSec)}.`
  );

  $("btn-start-waste").classList.remove("hidden");
  $("btn-stop-waste").classList.add("hidden");
  $("btn-pause-waste").classList.add("hidden");
  $("btn-add-1gb").classList.add("hidden");
  wasteAbort = null;
  wastePaused = false;

  if (totalBurned > 0) {
    updateBurnTotals(totalBurned);
    addHistory({
      category: "WASTER",
      type: burnDirection === "both" ? "2X Waster" : "Data Waster",
      spot: burnDirection === "both" ? "Down + Up" : "Download",
      isp: detectedIspShort,
      dl: `${avgMbps.toFixed(2)} Mbps`,
      ul: burnDirection === "both" ? formatBytes(burnedUp) : "—",
      ping: "—",
      data: formatBytes(totalBurned),
    });
  }
}

$("btn-start-waste").addEventListener("click", startWaster);
$("btn-stop-waste").addEventListener("click", () => {
  if (wasteAbort) wasteAbort.abort();
});

// ==========================================
// GLOBAL GAMING REGION PING TESTER
// ==========================================
async function pingGlobalRegions() {
  const regions = [
    { key: "mumbai", label: "India (Mumbai)", url: "https://dynamodb.ap-south-1.amazonaws.com" },
    { key: "singapore", label: "SE Asia (Singapore)", url: "https://dynamodb.ap-southeast-1.amazonaws.com" },
    { key: "tokyo", label: "East Asia (Tokyo)", url: "https://dynamodb.ap-northeast-1.amazonaws.com" },
    { key: "frankfurt", label: "Europe (Frankfurt)", url: "https://dynamodb.eu-central-1.amazonaws.com" },
    { key: "useast", label: "US East (Virginia)", url: "https://dynamodb.us-east-1.amazonaws.com" },
    { key: "sydney", label: "Australia (Sydney)", url: "https://dynamodb.ap-southeast-2.amazonaws.com" },
  ];

  $("best-region-pill").textContent = "Best Region: Testing...";
  regions.forEach((r) => {
    $(`reg-${r.key}`).textContent = "...";
    $(`reg-${r.key}`).className = "reg-ping";
    $(`reg-box-${r.key}`).classList.remove("best");
  });

  const results = await Promise.all(
    regions.map(async (r) => {
      try {
        await fetch(`${r.url}/?w=${Date.now()}`, { mode: "no-cors", cache: "no-store" });
        const t0 = performance.now();
        await fetch(`${r.url}/?p=${Date.now()}`, { mode: "no-cors", cache: "no-store" });
        const ms = Math.round(performance.now() - t0);
        $(`reg-${r.key}`).textContent = `${ms} ms`;
        $(`reg-${r.key}`).className = ms < 75 ? "reg-ping green" : ms < 165 ? "reg-ping amber" : "reg-ping red";
        return { ...r, ms };
      } catch {
        $(`reg-${r.key}`).textContent = "Timeout";
        $(`reg-${r.key}`).className = "reg-ping red";
        return { ...r, ms: Infinity };
      }
    })
  );

  const best = results.reduce((a, b) => (b.ms < a.ms ? b : a), { ms: Infinity, label: "None", key: "" });
  if (best.ms !== Infinity) {
    $("best-region-pill").textContent = `Best Region: ${best.label} (${best.ms} ms)`;
    $(`reg-box-${best.key}`)?.classList.add("best");
  } else {
    $("best-region-pill").textContent = "Best Region: Unavailable";
  }
}

$("btn-ping-regions").addEventListener("click", pingGlobalRegions);

// ==========================================
// 8-SERVICE LIVE PING GRID
// ==========================================
async function pingAllServices() {
  const services = [
    { id: "srv-cf", url: "https://speed.cloudflare.com/__down?bytes=0" },
    { id: "srv-google", url: "https://www.google.com/generate_204" },
    { id: "srv-yt", url: "https://www.youtube.com/generate_204" },
    { id: "srv-ig", url: "https://www.instagram.com/favicon.ico" },
    { id: "srv-wa", url: "https://web.whatsapp.com/favicon.ico" },
    { id: "srv-discord", url: "https://discord.com/api/v10/gateway" },
    { id: "srv-steam", url: "https://store.steampowered.com/favicon.ico" },
    { id: "srv-gh", url: "https://api.github.com" },
  ];

  await Promise.all(
    services.map(async (s) => {
      $(s.id).textContent = "...";
      $(s.id).className = "";
      const t0 = performance.now();
      try {
        await fetch(`${s.url}${s.url.includes("?") ? "&" : "?"}t=${Date.now()}`, {
          mode: "no-cors",
          cache: "no-store",
        });
        const ms = Math.round(performance.now() - t0);
        $(s.id).textContent = `${ms} ms`;
        $(s.id).className = ms < 70 ? "green" : ms < 160 ? "amber" : "red";
      } catch {
        $(s.id).textContent = "Down / Blocked";
        $(s.id).className = "red";
      }
    })
  );
}

$("btn-ping-sites").addEventListener("click", pingAllServices);

// ==========================================
// INTERNET, GAMING NAT TYPE, REFRESH RATE & DNS RACE
// ==========================================
function measureScreenHz() {
  let frames = 0;
  const start = performance.now();
  function step(now) {
    frames++;
    if (now - start < 900) {
      requestAnimationFrame(step);
    } else {
      const rawHz = (frames * 1000) / (now - start);
      const common = [60, 75, 90, 120, 144, 165, 240];
      const snapped = common.reduce((a, b) => (Math.abs(b - rawHz) < Math.abs(a - rawHz) ? b : a));
      $("info-hz").textContent = `${snapped} Hz (${window.screen.width}x${window.screen.height})`;
    }
  }
  requestAnimationFrame(step);
}

async function loadNetworkInfo() {
  $("info-ipv4").textContent = "Checking...";
  $("info-ipv6").textContent = "Checking...";
  $("info-nat").textContent = "Checking...";

  const isHttps = window.location.protocol === "https:";
  $("info-sec").textContent = isHttps ? "HTTPS Encrypted • Online" : "Local / HTTP";
  $("info-sec").className = isHttps ? "green" : "amber";

  fetch("https://api.ipify.org?format=json", { cache: "no-store" })
    .then((r) => r.json())
    .then((d) => {
      $("info-ipv4").textContent = d.ip || "Not detected";
    })
    .catch(() => {
      $("info-ipv4").textContent = "Unavailable";
    });

  fetch("https://api6.ipify.org?format=json", { cache: "no-store" })
    .then((r) => r.json())
    .then((d) => {
      $("info-ipv6").textContent = d.ip && d.ip.includes(":") ? d.ip : "IPv4 Only (No IPv6)";
      $("info-ipv6").className = d.ip && d.ip.includes(":") ? "green" : "";
    })
    .catch(() => {
      $("info-ipv6").textContent = "IPv4 Only (No IPv6)";
    });

  try {
    const res = await fetch(`${CF_META}?t=${Date.now()}`, { cache: "no-store" });
    const data = await res.json();
    if ($("info-ipv4").textContent === "Checking..." && data.clientIp) {
      $("info-ipv4").textContent = data.clientIp;
    }
    if (data.asOrganization) {
      detectedIspShort = data.asOrganization;
      $("info-isp").textContent = `${data.asOrganization} (AS${data.asn || "?"})`;
    } else {
      $("info-isp").textContent = "Unknown";
    }
    $("info-city").textContent = [data.city, data.region].filter(Boolean).join(", ") || "Unknown";
    $("info-country").textContent =
      [data.country, data.postalCode].filter(Boolean).join(" • ") || "Unknown";
    $("info-colo").textContent = data.colo ? `${data.colo} Edge Server` : "Cloudflare Edge";

    const deviceTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    if (data.timezone && deviceTz) {
      if (data.timezone === deviceTz) {
        $("info-vpn").textContent = `Direct Connection (${deviceTz})`;
        $("info-vpn").className = "green";
      } else {
        $("info-vpn").textContent = `Possible VPN/Proxy (IP: ${data.timezone} vs Device: ${deviceTz})`;
        $("info-vpn").className = "amber";
      }
    } else {
      $("info-vpn").textContent = deviceTz || "Standard";
    }
  } catch {
    $("info-isp").textContent = "Blocked by adblocker";
  }

  const ua = navigator.userAgent;
  let browser = "Browser";
  if (ua.includes("Edg/")) browser = "Edge";
  else if (ua.includes("Chrome/")) browser = "Chrome";
  else if (ua.includes("Firefox/")) browser = "Firefox";
  else if (ua.includes("Safari/")) browser = "Safari";

  const cores = navigator.hardwareConcurrency ? `${navigator.hardwareConcurrency} Cores` : "";
  const ram = navigator.deviceMemory ? `${navigator.deviceMemory}GB RAM` : "";
  let hwText = [browser, cores, ram].filter(Boolean).join(" • ");

  if ("getBattery" in navigator) {
    try {
      const bat = await navigator.getBattery();
      const pct = Math.round(bat.level * 100);
      hwText += ` • ${pct}%${bat.charging ? " ⚡" : ""}`;
    } catch {
      // Ignore
    }
  }
  $("info-hw").textContent = hwText;

  // WebRTC STUN check for Local IP + Gaming NAT Type
  try {
    const pc = new RTCPeerConnection({
      iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" },
      ],
    });
    pc.createDataChannel("x");
    const foundIps = new Set();
    const mappedPorts = new Set();
    let hasSrflx = false;

    pc.onicecandidate = (e) => {
      if (!e.candidate) {
        pc.close();
        if (foundIps.size === 0) $("info-local-ip").textContent = "Hidden by browser";
        if (!hasSrflx) {
          $("info-nat").textContent = "Strict / Firewall Blocked";
          $("info-nat").className = "red";
        } else if (mappedPorts.size <= 1) {
          $("info-nat").textContent = "Open / Moderate NAT (Good for Gaming)";
          $("info-nat").className = "green";
        } else {
          $("info-nat").textContent = "Strict / Symmetric NAT (CGNAT)";
          $("info-nat").className = "amber";
        }
        return;
      }
      const cand = e.candidate.candidate;
      if (cand.includes("typ srflx")) {
        hasSrflx = true;
        const parts = cand.split(" ");
        if (parts[5]) mappedPorts.add(parts[5]);
      } else if (cand.includes("typ host")) {
        const m = cand.match(/([0-9]{1,3}(\.[0-9]{1,3}){3})/);
        if (m && !foundIps.has(m[1])) {
          foundIps.add(m[1]);
          $("info-local-ip").textContent = Array.from(foundIps).join(", ");
        }
      }
    };
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
  } catch {
    $("info-local-ip").textContent = "Hidden";
    $("info-nat").textContent = "Unavailable";
  }
}

async function runDnsRace() {
  $("dns-cf").textContent = "Testing...";
  $("dns-google").textContent = "Testing...";
  $("dns-winner").textContent = "Checking...";

  let cfMs = Infinity;
  let ggMs = Infinity;

  try {
    const t0 = performance.now();
    await fetch(`https://cloudflare-dns.com/dns-query?name=example.com&type=A&t=${Date.now()}`, {
      headers: { Accept: "application/dns-json" },
      cache: "no-store",
    });
    cfMs = Math.round(performance.now() - t0);
    $("dns-cf").textContent = `${cfMs} ms`;
    $("dns-cf").className = cfMs < 50 ? "green" : "amber";
  } catch {
    $("dns-cf").textContent = "Blocked";
  }

  try {
    const t0 = performance.now();
    await fetch(`https://dns.google/resolve?name=example.com&type=A&t=${Date.now()}`, {
      cache: "no-store",
    });
    ggMs = Math.round(performance.now() - t0);
    $("dns-google").textContent = `${ggMs} ms`;
    $("dns-google").className = ggMs < 50 ? "green" : "amber";
  } catch {
    $("dns-google").textContent = "Blocked";
  }

  if (cfMs !== Infinity || ggMs !== Infinity) {
    if (cfMs <= ggMs) {
      $("dns-winner").textContent = `Cloudflare 1.1.1.1 (${cfMs} ms)`;
    } else {
      $("dns-winner").textContent = `Google 8.8.8.8 (${ggMs} ms)`;
    }
  } else {
    $("dns-winner").textContent = "Unavailable";
  }
}

$("btn-retest-dns").addEventListener("click", runDnsRace);

const RECENT_DOM_KEY = "netprobe_apex_recent_doms_v10";
let lastInspectedIps = "";

function saveRecentDomain(dom) {
  let list = [];
  try {
    list = JSON.parse(localStorage.getItem(RECENT_DOM_KEY) || "[]");
  } catch {
    list = [];
  }
  list = [dom, ...list.filter((d) => d !== dom)].slice(0, 8);
  localStorage.setItem(RECENT_DOM_KEY, JSON.stringify(list));
  renderRecentDomains();
}

function renderRecentDomains() {
  let list = [];
  try {
    list = JSON.parse(localStorage.getItem(RECENT_DOM_KEY) || "[]");
  } catch {
    list = [];
  }
  const box = $("recent-dom-chips");
  if (!list.length) {
    box.classList.add("hidden");
    return;
  }
  box.classList.remove("hidden");
  box.innerHTML =
    '<span class="sub">Recent:</span>' +
    list
      .map((d) => `<button type="button" class="r-dom-tag" data-rdom="${d}">${d}</button>`)
      .join("");

  box.querySelectorAll(".r-dom-tag").forEach((el) => {
    el.addEventListener("click", () => inspectDomain(el.dataset.rdom));
  });
}

async function pingSingleHostSamples(host, count = 5) {
  const samples = [];
  for (let i = 0; i < count; i++) {
    const t0 = performance.now();
    try {
      await fetch(`https://${host}/?p=${Date.now()}-${i}`, {
        mode: "no-cors",
        cache: "no-store",
      });
      samples.push(Math.round(performance.now() - t0));
    } catch {
      // Skip failed probe
    }
    if (i < count - 1) await new Promise((r) => setTimeout(r, 120));
  }
  if (!samples.length) return null;
  const min = Math.min(...samples);
  const max = Math.max(...samples);
  const avg = Math.round(samples.reduce((a, b) => a + b, 0) / samples.length);
  let diffSum = 0;
  for (let i = 1; i < samples.length; i++) diffSum += Math.abs(samples[i] - samples[i - 1]);
  const jitter = samples.length > 1 ? (diffSum / (samples.length - 1)).toFixed(1) : "0.0";
  return { min, avg, max, jitter, count: samples.length };
}

async function inspectDomain(domainInput) {
  let raw = domainInput.trim().toLowerCase();
  if (!raw) return;
  raw = raw.split(",")[0].replace(/^https?:\/\//, "").split("/")[0].split("?")[0];
  if (!raw) return;

  $("custom-domain-input").value = raw;
  $("batch-results-box").classList.add("hidden");
  $("domain-result-box").classList.remove("hidden");
  $("btn-copy-ips").classList.add("hidden");

  $("dom-name").textContent = raw;
  $("dom-ping").textContent = "Pinging (5x)...";
  $("dom-dns-ms").textContent = "Resolving...";
  $("dom-ips").textContent = "Checking...";
  $("dom-ipv6").textContent = "Checking...";
  $("dom-mx").textContent = "Checking...";
  $("dom-ns").textContent = "Checking...";
  $("dom-txt").textContent = "Checking...";

  saveRecentDomain(raw);

  // Run multi-ping and DNS lookup in parallel
  const pingPromise = pingSingleHostSamples(raw, 5).then((stats) => {
    if (!stats) {
      $("dom-ping").textContent = "Unreachable / Blocked";
      $("dom-ping").className = "red";
    } else {
      $("dom-ping").textContent = `Avg ${stats.avg} ms (Min ${stats.min} / Max ${stats.max} • Jitter ${stats.jitter} ms)`;
      $("dom-ping").className = stats.avg < 80 ? "green" : stats.avg < 180 ? "amber" : "red";
    }
  });

  const resolverBase = $("dns-resolver-select").value;
  const isCf = resolverBase.includes("cloudflare");

  const queryDns = async (type) => {
    const t0 = performance.now();
    try {
      const url = `${resolverBase}?name=${encodeURIComponent(raw)}&type=${type}`;
      const res = await fetch(url, {
        headers: isCf ? { Accept: "application/dns-json" } : {},
        cache: "no-store",
      });
      const data = await res.json();
      const ms = Math.round(performance.now() - t0);
      return { answers: Array.isArray(data.Answer) ? data.Answer : [], ms };
    } catch {
      return { answers: [], ms: -1 };
    }
  };

  const [resA, resAAAA, resMX, resNS, resTXT] = await Promise.all([
    queryDns("A"),
    queryDns("AAAA"),
    queryDns("MX"),
    queryDns("NS"),
    queryDns("TXT"),
  ]);

  const validMs = [resA.ms, resAAAA.ms, resMX.ms, resNS.ms].filter((m) => m > 0);
  const avgDnsMs = validMs.length
    ? Math.round(validMs.reduce((a, b) => a + b, 0) / validMs.length)
    : 0;
  $("dom-dns-ms").textContent = avgDnsMs > 0 ? `${avgDnsMs} ms (${isCf ? "Cloudflare" : "Google"})` : "Blocked";

  const ipv4List = resA.answers.filter((a) => a.type === 1).map((a) => a.data);
  const ipv6List = resAAAA.answers.filter((a) => a.type === 28).map((a) => a.data);
  const mxList = resMX.answers
    .filter((a) => a.type === 15)
    .map((a) => a.data.replace(/^[0-9]+\s+/, ""));
  const nsList = resNS.answers.filter((a) => a.type === 2).map((a) => a.data);
  const txtList = resTXT.answers
    .filter((a) => a.type === 16)
    .map((a) => a.data.replace(/^"|"$/g, ""));

  $("dom-ips").textContent = ipv4List.length ? ipv4List.join(", ") : "None found";
  $("dom-ipv6").textContent = ipv6List.length ? ipv6List.join(", ") : "None";
  $("dom-mx").textContent = mxList.length ? mxList.slice(0, 3).join(", ") : "None";
  $("dom-ns").textContent = nsList.length ? nsList.slice(0, 3).join(", ") : "None";
  $("dom-txt").textContent = txtList.length ? txtList[0].slice(0, 90) : "None";

  lastInspectedIps = [...ipv4List, ...ipv6List].join(", ");
  if (lastInspectedIps) {
    $("btn-copy-ips").classList.remove("hidden");
  }

  await pingPromise;
}

$("btn-batch-ping").addEventListener("click", async () => {
  const rawInput = $("custom-domain-input").value.trim();
  const list = (rawInput || "google.com, youtube.com, github.com, jio.com, cloudflare.com")
    .split(",")
    .map((s) => s.trim().toLowerCase().replace(/^https?:\/\//, "").split("/")[0])
    .filter(Boolean)
    .slice(0, 8);

  if (!list.length) return;
  $("domain-result-box").classList.add("hidden");
  const box = $("batch-results-box");
  box.classList.remove("hidden");
  box.innerHTML = list
    .map(
      (d) =>
        `<div class="batch-row"><strong>${d}</strong><span class="sub" id="bping-${d.replace(/[^a-z0-9]/g, "_")}">Pinging...</span></div>`
    )
    .join("");

  await Promise.all(
    list.map(async (d) => {
      const el = $(`bping-${d.replace(/[^a-z0-9]/g, "_")}`);
      const stats = await pingSingleHostSamples(d, 3);
      if (!el) return;
      if (!stats) {
        el.textContent = "Timeout / Blocked";
        el.className = "red";
      } else {
        el.textContent = `Avg ${stats.avg} ms (${stats.min}–${stats.max} ms • Jitter ${stats.jitter} ms)`;
        el.className = stats.avg < 80 ? "green" : stats.avg < 180 ? "amber" : "red";
      }
    })
  );
});

$("btn-check-domain").addEventListener("click", () => {
  inspectDomain($("custom-domain-input").value);
});

$("custom-domain-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    if ($("custom-domain-input").value.includes(",")) {
      $("btn-batch-ping").click();
    } else {
      inspectDomain($("custom-domain-input").value);
    }
  }
});

document.querySelectorAll(".q-dom").forEach((btn) => {
  btn.addEventListener("click", () => inspectDomain(btn.dataset.dom));
});

$("btn-copy-ips").addEventListener("click", async () => {
  if (!lastInspectedIps) return;
  try {
    await navigator.clipboard.writeText(lastInspectedIps);
    $("btn-copy-ips").textContent = "Copied!";
    setTimeout(() => ($("btn-copy-ips").textContent = "Copy IPs"), 1600);
  } catch {
    // Ignore
  }
});

// ==========================================
// LIVE CONTINUOUS PING MONITOR + TARGET PICKER
// ==========================================
let monitorInterval = null;
const livePingHistory = [];
let spikeCount = 0;
let monitorTotalSent = 0;
let monitorDrops = 0;

function drawPingChart() {
  drawLineChart("ping-chart", [{ data: livePingHistory, color: "#c084fc" }]);
}

$("btn-toggle-monitor").addEventListener("click", () => {
  if (monitorInterval) {
    clearInterval(monitorInterval);
    monitorInterval = null;
    $("btn-toggle-monitor").textContent = "Start Live Monitor";
    $("live-ping-val").textContent = "-- ms";
    return;
  }

  $("btn-toggle-monitor").textContent = "Stop Monitor";
  livePingHistory.length = 0;
  spikeCount = 0;
  monitorTotalSent = 0;
  monitorDrops = 0;

  const tick = async () => {
    monitorTotalSent++;
    const baseUrl = $("monitor-target-select").value;
    const sep = baseUrl.includes("?") ? "&" : "?";
    const t0 = performance.now();
    try {
      await fetch(`${baseUrl}${sep}mon=${Date.now()}`, {
        mode: "no-cors",
        cache: "no-store",
      });
      const ms = Math.round(performance.now() - t0);
      $("live-ping-val").textContent = `${ms} ms`;
      livePingHistory.push(ms);
      if (livePingHistory.length > 50) livePingHistory.shift();

      const minP = Math.min(...livePingHistory);
      const maxP = Math.max(...livePingHistory);
      const avgP = Math.round(
        livePingHistory.reduce((a, b) => a + b, 0) / livePingHistory.length
      );
      let jitter = 0;
      if (livePingHistory.length > 1) {
        let diff = 0;
        for (let i = 1; i < livePingHistory.length; i++) {
          diff += Math.abs(livePingHistory[i] - livePingHistory[i - 1]);
        }
        jitter = (diff / (livePingHistory.length - 1)).toFixed(1);
      }
      const lossPct = Math.round((monitorDrops / monitorTotalSent) * 100);

      if (ms > Math.max(180, avgP + 55) && livePingHistory.length > 3) {
        spikeCount++;
        if ($("chk-drop-alarm")?.checked) playTone(440, 0.18);
      }
      $("monitor-stats").textContent = `Min: ${minP} ms • Avg: ${avgP} ms • Max: ${maxP} ms • Jitter: ${jitter} ms • Loss: ${lossPct}% • Spikes: ${spikeCount}`;
      drawPingChart();
    } catch {
      monitorDrops++;
      $("live-ping-val").textContent = "DROP!";
      if ($("chk-drop-alarm")?.checked) playTone(320, 0.3);
    }
  };

  tick();
  monitorInterval = setInterval(tick, 1000);
});

// ==========================================
// BROWSER HISTORY WITH FILTER, SEARCH, SINGLE DELETE & BACKUP
// ==========================================
let historyFilter = "ALL";
let historySearchQuery = "";

document.querySelectorAll(".f-pill").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".f-pill").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    historyFilter = btn.dataset.filter;
    renderHistory();
  });
});

$("history-search").addEventListener("input", (e) => {
  historySearchQuery = e.target.value.trim().toLowerCase();
  renderHistory();
});

function getHistory() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  } catch {
    return [];
  }
}

function deleteHistoryItem(id) {
  const updated = getHistory().filter((item) => item.id !== id);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  renderHistory();
  renderSpotComparison();
  renderHeadToHead();
  drawTrendChart();
}

function renderHistory() {
  const allItems = getHistory();
  const items = allItems.filter((item) => {
    const catMatch =
      historyFilter === "ALL" || (item.category || "SPEED") === historyFilter;
    if (!catMatch) return false;
    if (!historySearchQuery) return true;
    const hay = `${item.type} ${item.spot || ""} ${item.isp || ""} ${item.time}`.toLowerCase();
    return hay.includes(historySearchQuery);
  });

  const tbody = $("history-body");
  if (!items.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="empty">No matching logs yet.</td></tr>';
    return;
  }

  tbody.innerHTML = items
    .map(
      (item) => `
      <tr>
        <td>${item.time}</td>
        <td><strong>${item.type}</strong></td>
        <td>${item.spot || "Default"}${item.isp ? ` <span class="sub">(${item.isp})</span>` : ""}</td>
        <td class="accent">${item.dl}</td>
        <td class="green">${item.ul}</td>
        <td>${item.ping}</td>
        <td>${item.data}</td>
        <td><button type="button" class="del-row-btn" data-id="${item.id}" title="Delete row">&times;</button></td>
      </tr>`
    )
    .join("");

  tbody.querySelectorAll(".del-row-btn").forEach((btn) => {
    btn.addEventListener("click", () => deleteHistoryItem(btn.dataset.id));
  });
}

function addHistory(entry) {
  const items = getHistory();
  const now = new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  items.unshift({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    time: now,
    ...entry,
  });
  localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, 80)));
  renderHistory();
}

$("btn-export-csv").addEventListener("click", () => {
  const items = getHistory();
  if (!items.length) return;
  const rows = [
    ["Time", "Type", "Room/Mode", "ISP", "Download", "Upload", "Ping", "Data Used"],
    ...items.map((i) => [
      i.time,
      i.type,
      i.spot || "Default",
      i.isp || "",
      i.dl,
      i.ul,
      i.ping,
      i.data,
    ]),
  ];
  const csv = rows.map((r) => r.map((v) => `"${v}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `netprobe-apex-${Date.now()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
});

$("btn-export-json").addEventListener("click", () => {
  const backup = {
    history: getHistory(),
    lifetimeBytes: Number(localStorage.getItem(LIFETIME_KEY) || "0"),
    records: JSON.parse(localStorage.getItem(RECORDS_KEY) || "{}"),
    outages: getOutages(),
  };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `netprobe-backup-${Date.now()}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

$("btn-import-json").addEventListener("click", () => {
  $("import-json-file").click();
});

$("import-json-file").addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result));
      if (Array.isArray(parsed.history)) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed.history.slice(0, 80)));
      }
      if (typeof parsed.lifetimeBytes === "number") {
        localStorage.setItem(LIFETIME_KEY, String(parsed.lifetimeBytes));
      }
      if (parsed.records && typeof parsed.records === "object") {
        localStorage.setItem(RECORDS_KEY, JSON.stringify(parsed.records));
      }
      if (Array.isArray(parsed.outages)) {
        localStorage.setItem(OUTAGES_KEY, JSON.stringify(parsed.outages.slice(0, 30)));
      }
      updateBurnTotals(0);
      updatePersonalRecords(0, 0, 0);
      renderHistory();
      renderSpotComparison();
      renderHeadToHead();
      renderOutages();
renderRecentDomains();
      drawTrendChart();
      setStatus("Backup Restored");
    } catch {
      setStatus("Invalid Backup File");
    }
  };
  reader.readAsText(file);
});

$("btn-clear-history").addEventListener("click", () => {
  localStorage.removeItem(STORAGE_KEY);
  renderHistory();
  renderSpotComparison();
  renderHeadToHead();
  drawTrendChart();
});

$("btn-refresh-info").addEventListener("click", loadNetworkInfo);

// Boot
applyTheme(localStorage.getItem(THEME_KEY) || "cyan");
updateBurnTotals(0);
updatePersonalRecords();
measureScreenHz();
loadNetworkInfo();
runDnsRace();
pingAllServices();
pingGlobalRegions();
renderHistory();
renderSpotComparison();
renderHeadToHead();
renderOutages();
renderRecentDomains();
drawSpeedChart();
drawWasteChart();
drawPingChart();
drawTrendChart();
