const CF_DOWN = "https://speed.cloudflare.com/__down";
const CF_UP = "https://speed.cloudflare.com/__up";
const CF_META = "https://speed.cloudflare.com/meta";
const STORAGE_KEY = "netprobe_apex_history_v5";
const LIFETIME_KEY = "netprobe_apex_lifetime_bytes";
const RECORDS_KEY = "netprobe_apex_records_v5";
const LAST_RUN_KEY = "netprobe_apex_last_run_v5";
const THEME_KEY = "netprobe_apex_theme_v5";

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

function setStatus(text) {
  $("live-status").textContent = text;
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

function updateLifetimeBurned(addedBytes = 0) {
  let total = Number(localStorage.getItem(LIFETIME_KEY) || "0");
  if (addedBytes > 0) {
    total += addedBytes;
    localStorage.setItem(LIFETIME_KEY, String(total));
  }
  $("lifetime-burned").textContent = `Total Burned: ${formatBytes(total)}`;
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
// TABS
// ==========================================
document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    $(`tab-${btn.dataset.tab}`).classList.add("active");
  });
});

// ==========================================
// CHARTS (SPEED, WASTER & PING)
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

// ==========================================
// SPEED TEST ENGINE + DELTA COMPARE + AUTO-REPEAT
// ==========================================
let speedTestMode = "quick";
let speedAbort = null;
let lastTestedDlMbps = 0;
let lastResultSummary = null;
let autoRepeatTimer = null;
let autoCountdownTimer = null;
let nextAutoRunAt = 0;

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
    const mins = Number(btn.dataset.mins);

    if (autoRepeatTimer) clearInterval(autoRepeatTimer);
    if (autoCountdownTimer) clearInterval(autoCountdownTimer);
    autoRepeatTimer = null;
    autoCountdownTimer = null;
    $("auto-countdown").textContent = "";

    if (mins > 0) {
      const intervalMs = mins * 60 * 1000;
      nextAutoRunAt = Date.now() + intervalMs;
      autoCountdownTimer = setInterval(() => {
        const rem = Math.max(0, Math.ceil((nextAutoRunAt - Date.now()) / 1000));
        const m = Math.floor(rem / 60);
        const s = rem % 60;
        $("auto-countdown").textContent = `Next in ${m}:${String(s).padStart(2, "0")}`;
      }, 1000);

      autoRepeatTimer = setInterval(() => {
        nextAutoRunAt = Date.now() + intervalMs;
        if (!speedAbort) runSpeedTest();
      }, intervalMs);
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

  $("score-rank").textContent = `${rank} (${finalScore}/100)`;
  $("score-tip").textContent = tip;

  const badges = [];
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
  if (dlMbps >= 25) {
    el4k.textContent = "Ready (4K HDR)";
    el4k.className = "green";
  } else if (dlMbps >= 8) {
    el4k.textContent = "1080p HD Only";
    el4k.className = "amber";
  } else {
    el4k.textContent = "Low (480p)";
    el4k.className = "red";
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

  const elDown = $("ready-downloads").querySelector("strong");
  if (dlMbps >= 100) {
    elDown.textContent = "Ultra Fast";
    elDown.className = "accent";
  } else if (dlMbps >= 30) {
    elDown.textContent = "Fast";
    elDown.className = "green";
  } else {
    elDown.textContent = "Moderate / Slow";
    elDown.className = "amber";
  }
}

async function runSpeedTest() {
  if (speedAbort) return;
  speedAbort = new AbortController();
  const signal = speedAbort.signal;

  const isDeep = speedTestMode === "deep";
  const dlDurationMs = isDeep ? 12000 : 6500;
  const ulDurationMs = isDeep ? 9000 : 5500;
  const spotLabel = $("spot-tag-input").value.trim() || "Default";

  $("btn-start-speed").classList.add("hidden");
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

  try {
    setStatus("Testing Ping...");
    $("test-sub").textContent = "Step 1/3: Measuring ping, jitter & packet loss...";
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

    setStatus("Testing Download...");
    $("test-sub").textContent = isDeep
      ? "Step 2/3: Deep 12s stress test (checking ISP throttling)..."
      : "Step 2/3: Measuring download speed & lag under load...";

    let dlBytes = 0;
    let lastSampleBytes = 0;
    let lastSampleTime = performance.now();
    const dlStart = performance.now();
    const dlCtrl = new AbortController();
    const dlTimer = setTimeout(() => dlCtrl.abort(), dlDurationMs);
    signal.addEventListener("abort", () => dlCtrl.abort());

    const loadedPings = [];
    const loadedPingLoop = async () => {
      while (!dlCtrl.signal.aborted) {
        try {
          const t0 = performance.now();
          await fetch(`${CF_DOWN}?bytes=0&lp=${Date.now()}`, {
            cache: "no-store",
            signal: dlCtrl.signal,
          });
          loadedPings.push(performance.now() - t0);
          const avgLp = loadedPings.reduce((a, b) => a + b, 0) / loadedPings.length;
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
      loadedPingLoop(),
    ]);
    clearTimeout(dlTimer);
    clearInterval(dlChartTicker);

    if (signal.aborted) return;
    const dlSec = Math.max((performance.now() - dlStart) / 1000, 0.1);
    const finalDlMbps = (dlBytes * 8) / (dlSec * 1_000_000);
    if (finalDlMbps > peakDl) peakDl = finalDlMbps;
    $("val-dl").textContent = finalDlMbps.toFixed(2);
    $("unit-dl").textContent = `Mbps (${(finalDlMbps / 8).toFixed(2)} MB/s) • Peak: ${peakDl.toFixed(0)}`;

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

    const finalLoadedPing = loadedPings.length
      ? Math.round(loadedPings.reduce((a, b) => a + b, 0) / loadedPings.length)
      : finalPing;
    const bloatDelta = Math.max(0, finalLoadedPing - finalPing);
    let grade = "A+ (Zero Lag)";
    if (bloatDelta > 150) grade = "D (Heavy Lag)";
    else if (bloatDelta > 75) grade = "C (Moderate Lag)";
    else if (bloatDelta > 30) grade = "B (Good)";
    else if (bloatDelta > 10) grade = "A (Great)";
    $("val-bufferbloat").textContent = `Lag Grade: ${grade}`;

    setStatus("Testing Upload...");
    $("test-sub").textContent = "Step 3/3: Measuring upload speed...";
    const uploadChunk = new Uint8Array(1024 * 1024);
    let ulBytes = 0;
    let lastUlBytes = 0;
    let lastUlTime = performance.now();
    const ulStart = performance.now();
    let ulDone = false;
    const ulTimer = setTimeout(() => {
      ulDone = true;
    }, ulDurationMs);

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
          }
        } catch {
          break;
        }
      }
    };

    await Promise.all([ulWorker(), ulWorker(), ulWorker(), ulWorker()]);
    clearTimeout(ulTimer);
    clearInterval(ulChartTicker);

    if (signal.aborted) return;
    const ulSec = Math.max((performance.now() - ulStart) / 1000, 0.1);
    const finalUlMbps = (ulBytes * 8) / (ulSec * 1_000_000);
    if (finalUlMbps > peakUl) peakUl = finalUlMbps;
    $("val-ul").textContent = finalUlMbps.toFixed(2);
    $("unit-ul").textContent = `Mbps (${(finalUlMbps / 8).toFixed(2)} MB/s) • Peak: ${peakUl.toFixed(0)}`;

    const totalMoved = dlBytes + ulBytes;
    $("val-test-data").textContent = `Data Used: ${formatBytes(totalMoved)}`;

    lastTestedDlMbps = finalDlMbps;
    computeConnectionScore(finalDlMbps, finalUlMbps, finalPing, finalLoadedPing, finalLossPct);
    updateReadiness(finalDlMbps, finalUlMbps, finalPing, finalLoadedPing, finalLossPct);
    updateEtas(finalDlMbps);
    updatePersonalRecords(finalDlMbps, finalUlMbps, finalPing);
    showDeltas(finalDlMbps, finalUlMbps, finalPing);

    lastResultSummary = {
      dl: finalDlMbps.toFixed(2),
      ul: finalUlMbps.toFixed(2),
      ping: finalPing,
      loadedPing: finalLoadedPing,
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

    addHistory({
      category: "SPEED",
      type: isDeep ? "Deep Test" : "Speed Test",
      spot: spotLabel,
      dl: `${finalDlMbps.toFixed(2)} Mbps`,
      ul: `${finalUlMbps.toFixed(2)} Mbps`,
      ping: `${finalPing} ms`,
      data: formatBytes(totalMoved),
    });
  } catch {
    setStatus("Stopped");
  } finally {
    speedAbort = null;
    $("btn-start-speed").classList.remove("hidden");
    $("btn-stop-speed").classList.add("hidden");
  }
}

$("btn-start-speed").addEventListener("click", runSpeedTest);
$("btn-stop-speed").addEventListener("click", () => {
  if (speedAbort) speedAbort.abort();
  speedAbort = null;
  setStatus("Stopped");
  $("test-sub").textContent = "Speed test stopped.";
  $("btn-start-speed").classList.remove("hidden");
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
// 2X TURBO DATA WASTER + BATTERY GUARD + +1GB BOOST
// ==========================================
let wasteMode = "size";
let targetWasteMb = 1024;
let targetWasteMin = 1;
let burnDirection = "down";
let speedCapMbSec = 0;
let wasteAbort = null;
let wakeLockSentinel = null;
let activeTargetBytes = Infinity;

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
    if (wasteMode === "size") {
      $("wmode-size").classList.remove("hidden");
      $("wmode-timer").classList.add("hidden");
      $("waste-target-label").textContent =
        targetWasteMb === 0 ? "Target: Unlimited" : `Target: ${formatBytes(targetWasteMb * 1024 * 1024)}`;
    } else {
      $("wmode-size").classList.add("hidden");
      $("wmode-timer").classList.remove("hidden");
      $("waste-target-label").textContent = `Timer: ${targetWasteMin} min(s)`;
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
    speedCapMbSec = Number(btn.dataset.cap);
  });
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
  const signal = wasteAbort.signal;

  activeTargetBytes =
    wasteMode === "size" && targetWasteMb > 0 ? targetWasteMb * 1024 * 1024 : Infinity;
  const targetMs = wasteMode === "timer" ? targetWasteMin * 60 * 1000 : Infinity;

  $("btn-start-waste").classList.add("hidden");
  $("btn-stop-waste").classList.remove("hidden");
  if (wasteMode === "size" && activeTargetBytes !== Infinity) {
    $("btn-add-1gb").classList.remove("hidden");
  }
  setStatus(burnDirection === "both" ? "2X Burning (Down+Up)..." : "Burning Data...");
  await requestWakeLock();

  wastePoints.length = 0;
  drawWasteChart();

  const threads = Number($("thread-slider").value) || 16;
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

  // Low-battery safety check every 10 seconds
  const batteryCheckTimer = setInterval(async () => {
    if (!$("chk-bat-guard")?.checked) return;
    if ("getBattery" in navigator) {
      try {
        const bat = await navigator.getBattery();
        if (!bat.charging && bat.level <= 0.15) {
          stoppedForBattery = true;
          if (wasteAbort) wasteAbort.abort();
        }
      } catch {
        // Ignore
      }
    }
  }, 10000);

  const uiTimer = setInterval(() => {
    const totalBurned = burnedDown + burnedUp;
    const now = performance.now();
    const elapsedMs = now - start;
    const sec = Math.max(elapsedMs / 1000, 0.05);
    const dt = Math.max((now - lastTime) / 1000, 0.05);

    const instantMbSec = (totalBurned - lastTotalBytes) / (dt * 1024 * 1024);
    if (instantMbSec > peakMbSec) peakMbSec = instantMbSec;
    lastTotalBytes = totalBurned;
    lastTime = now;

    wastePoints.push(instantMbSec);
    if (wastePoints.length > 60) wastePoints.shift();
    drawWasteChart();

    const avgBytesPerSec = totalBurned / sec;
    const mbps = (avgBytesPerSec * 8) / 1_000_000;

    $("waste-total").textContent = formatBytes(totalBurned);
    $("waste-speed").textContent = `${(avgBytesPerSec / (1024 * 1024)).toFixed(2)} MB/s`;
    $("waste-mbps").textContent = `${mbps.toFixed(2)} Mbps • Peak: ${peakMbSec.toFixed(1)} MB/s`;
    $("waste-time").textContent = formatDuration(sec);

    if (burnDirection === "both") {
      $("waste-target-label").textContent = `Down: ${formatBytes(burnedDown)} • Up: ${formatBytes(burnedUp)}`;
    }

    if (wasteMode === "timer") {
      const pct = Math.min(100, (elapsedMs / targetMs) * 100);
      const remSec = Math.max(0, (targetMs - elapsedMs) / 1000);
      $("waste-bar").style.width = `${pct}%`;
      $("waste-pct").textContent = `${Math.floor(pct)}%`;
      $("waste-eta").textContent = `Left: ${formatDuration(remSec)}`;
    } else if (activeTargetBytes !== Infinity) {
      const pct = Math.min(100, (totalBurned / activeTargetBytes) * 100);
      const remBytes = Math.max(0, activeTargetBytes - totalBurned);
      const eta = avgBytesPerSec > 0 ? remBytes / avgBytesPerSec : 0;
      $("waste-bar").style.width = `${pct}%`;
      $("waste-pct").textContent = `${Math.floor(pct)}%`;
      $("waste-eta").textContent = `ETA: ${formatDuration(eta)}`;
    } else {
      $("waste-bar").style.width = "100%";
      $("waste-pct").textContent = "∞";
      $("waste-eta").textContent = "Unlimited Mode";
    }
  }, 250);

  const downWorker = async (id) => {
    while (!signal.aborted && burnedDown + burnedUp < activeTargetBytes) {
      try {
        if (speedCapMbSec > 0) {
          const elapsedSec = Math.max((performance.now() - start) / 1000, 0.05);
          const allowedBytes = speedCapMbSec * 1024 * 1024 * elapsedSec;
          if (burnedDown + burnedUp > allowedBytes) {
            await new Promise((r) => setTimeout(r, 120));
            continue;
          }
        }

        const remaining = activeTargetBytes - (burnedDown + burnedUp);
        const maxChunk = speedCapMbSec > 0 ? 5_000_000 : 65_000_000;
        const chunkBytes =
          activeTargetBytes === Infinity ? maxChunk : Math.min(maxChunk, Math.max(1_000_000, remaining));

        const res = await fetch(
          `${CF_DOWN}?bytes=${chunkBytes}&burn=${id}&t=${Date.now()}-${Math.random()}`,
          { cache: "no-store", signal }
        );
        const reader = res.body.getReader();
        while (!signal.aborted && burnedDown + burnedUp < activeTargetBytes) {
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
                await new Promise((r) => setTimeout(r, 100));
              }
            }
          }
        }
      } catch {
        break;
      }
    }
  };

  const upPayload = new Uint8Array(2 * 1024 * 1024);
  const upWorker = async () => {
    while (!signal.aborted && burnedDown + burnedUp < activeTargetBytes) {
      try {
        if (speedCapMbSec > 0) {
          const elapsedSec = Math.max((performance.now() - start) / 1000, 0.05);
          const allowedBytes = speedCapMbSec * 1024 * 1024 * elapsedSec;
          if (burnedDown + burnedUp > allowedBytes) {
            await new Promise((r) => setTimeout(r, 120));
            continue;
          }
        }
        const res = await fetch(`${CF_UP}?burn=1&t=${Date.now()}-${Math.random()}`, {
          method: "POST",
          body: upPayload,
          signal,
        });
        if (res.ok) {
          burnedUp += upPayload.byteLength;
          if (burnedDown + burnedUp >= activeTargetBytes) {
            wasteAbort.abort();
            break;
          }
        } else {
          await new Promise((r) => setTimeout(r, 300));
        }
      } catch {
        break;
      }
    }
  };

  const allWorkers = Array.from({ length: threads }, (_, i) => downWorker(i + 1));
  if (burnDirection === "both") {
    const upThreads = Math.max(2, Math.min(6, Math.floor(threads / 2)));
    for (let i = 0; i < upThreads; i++) {
      allWorkers.push(upWorker());
    }
  }

  await Promise.all(allWorkers);
  clearInterval(uiTimer);
  clearInterval(batteryCheckTimer);
  if (timerStop) clearTimeout(timerStop);
  await releaseWakeLock();

  const totalBurned = burnedDown + burnedUp;
  const totalSec = Math.max((performance.now() - start) / 1000, 0.1);
  const avgMbps = (totalBurned * 8) / (totalSec * 1_000_000);
  $("waste-total").textContent = formatBytes(totalBurned);
  if (wasteMode === "timer" || activeTargetBytes !== Infinity) {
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
  $("btn-add-1gb").classList.add("hidden");
  wasteAbort = null;

  if (totalBurned > 0) {
    updateLifetimeBurned(totalBurned);
    addHistory({
      category: "WASTER",
      type: burnDirection === "both" ? "2X Waster" : "Data Waster",
      spot: burnDirection === "both" ? "Down + Up" : "Download",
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
// INTERNET, REFRESH RATE HZ, DNS RACE & FULL DOMAIN INSPECTOR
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
    $("info-isp").textContent = data.asOrganization
      ? `${data.asOrganization} (AS${data.asn || "?"})`
      : "Unknown";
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

  try {
    const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
    pc.createDataChannel("x");
    const found = new Set();
    pc.onicecandidate = (e) => {
      if (!e.candidate) {
        pc.close();
        if (found.size === 0) $("info-local-ip").textContent = "Hidden by browser";
        return;
      }
      const m = e.candidate.candidate.match(/([0-9]{1,3}(\.[0-9]{1,3}){3})/);
      if (m && !found.has(m[1])) {
        found.add(m[1]);
        $("info-local-ip").textContent = Array.from(found).join(", ");
      }
    };
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
  } catch {
    $("info-local-ip").textContent = "Hidden";
  }
}

async function runDnsAndServerChecks() {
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

  const quickPing = async (url) => {
    const t0 = performance.now();
    try {
      await fetch(`${url}?t=${Date.now()}`, { mode: "no-cors", cache: "no-store" });
      return `${Math.round(performance.now() - t0)} ms`;
    } catch {
      return "Timeout";
    }
  };

  $("ping-gy").textContent = "Pinging...";
  $("ping-gd").textContent = "Pinging...";
  const [pG, pY, pGh, pD] = await Promise.all([
    quickPing("https://www.google.com/generate_204"),
    quickPing("https://www.youtube.com/generate_204"),
    quickPing("https://api.github.com"),
    quickPing("https://discord.com/api/v10/gateway"),
  ]);
  $("ping-gy").textContent = `${pG} / ${pY}`;
  $("ping-gd").textContent = `${pGh} / ${pD}`;
}

let lastInspectedIps = "";

$("btn-check-domain").addEventListener("click", async () => {
  let raw = $("custom-domain-input").value.trim().toLowerCase();
  if (!raw) return;
  raw = raw.replace(/^https?:\/\//, "").split("/")[0].split("?")[0];

  $("domain-result-box").classList.remove("hidden");
  $("btn-copy-ips").classList.add("hidden");
  $("dom-name").textContent = raw;
  $("dom-ping").textContent = "Pinging...";
  $("dom-ips").textContent = "Checking...";
  $("dom-ipv6").textContent = "Checking...";
  $("dom-mx-ns").textContent = "Checking...";

  const t0 = performance.now();
  fetch(`https://${raw}/?t=${Date.now()}`, { mode: "no-cors", cache: "no-store" })
    .then(() => {
      const ms = Math.round(performance.now() - t0);
      $("dom-ping").textContent = `${ms} ms`;
      $("dom-ping").className = ms < 80 ? "green" : ms < 180 ? "amber" : "red";
    })
    .catch(() => {
      $("dom-ping").textContent = "Unreachable / Blocked";
      $("dom-ping").className = "red";
    });

  const queryDns = async (type) => {
    try {
      const res = await fetch(
        `https://dns.google/resolve?name=${encodeURIComponent(raw)}&type=${type}`
      );
      const data = await res.json();
      return Array.isArray(data.Answer) ? data.Answer : [];
    } catch {
      return [];
    }
  };

  const [ansA, ansAAAA, ansMX, ansNS] = await Promise.all([
    queryDns("A"),
    queryDns("AAAA"),
    queryDns("MX"),
    queryDns("NS"),
  ]);

  const ipv4List = ansA.filter((a) => a.type === 1).map((a) => a.data);
  const ipv6List = ansAAAA.filter((a) => a.type === 28).map((a) => a.data);
  const mxList = ansMX.filter((a) => a.type === 15).map((a) => a.data.split(" ").pop());
  const nsList = ansNS.filter((a) => a.type === 2).map((a) => a.data);

  $("dom-ips").textContent = ipv4List.length ? ipv4List.join(", ") : "None found";
  $("dom-ipv6").textContent = ipv6List.length ? ipv6List.join(", ") : "None";
  const mxNsParts = [];
  if (mxList.length) mxNsParts.push(`MX: ${mxList[0]}`);
  if (nsList.length) mxNsParts.push(`NS: ${nsList[0]}`);
  $("dom-mx-ns").textContent = mxNsParts.length ? mxNsParts.join(" • ") : "—";

  lastInspectedIps = [...ipv4List, ...ipv6List].join(", ");
  if (lastInspectedIps) {
    $("btn-copy-ips").classList.remove("hidden");
  }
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
// LIVE CONTINUOUS PING MONITOR + LAG ALARM
// ==========================================
let monitorInterval = null;
const livePingHistory = [];
let spikeCount = 0;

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

  const tick = async () => {
    const t0 = performance.now();
    try {
      await fetch(`${CF_DOWN}?bytes=0&mon=${Date.now()}`, { cache: "no-store" });
      const ms = Math.round(performance.now() - t0);
      $("live-ping-val").textContent = `${ms} ms`;
      livePingHistory.push(ms);
      if (livePingHistory.length > 50) livePingHistory.shift();

      const minP = Math.min(...livePingHistory);
      const maxP = Math.max(...livePingHistory);
      const avgP = Math.round(
        livePingHistory.reduce((a, b) => a + b, 0) / livePingHistory.length
      );
      if (ms > Math.max(180, avgP + 55) && livePingHistory.length > 3) {
        spikeCount++;
        if ($("chk-drop-alarm")?.checked) playTone(440, 0.18);
      }
      $("monitor-stats").textContent = `Min: ${minP} ms • Avg: ${avgP} ms • Max: ${maxP} ms • Lag Spikes: ${spikeCount}`;
      drawPingChart();
    } catch {
      $("live-ping-val").textContent = "DROP!";
      if ($("chk-drop-alarm")?.checked) playTone(320, 0.3);
    }
  };

  tick();
  monitorInterval = setInterval(tick, 1000);
});

// ==========================================
// BROWSER HISTORY WITH FILTER, CSV & JSON BACKUP
// ==========================================
let historyFilter = "ALL";

document.querySelectorAll(".f-pill").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".f-pill").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    historyFilter = btn.dataset.filter;
    renderHistory();
  });
});

function getHistory() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  } catch {
    return [];
  }
}

function renderHistory() {
  const allItems = getHistory();
  const items =
    historyFilter === "ALL"
      ? allItems
      : allItems.filter((item) => (item.category || "SPEED") === historyFilter);

  const tbody = $("history-body");
  if (!items.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty">No matching logs yet.</td></tr>';
    return;
  }

  tbody.innerHTML = items
    .map(
      (item) => `
      <tr>
        <td>${item.time}</td>
        <td><strong>${item.type}</strong></td>
        <td>${item.spot || "Default"}</td>
        <td class="accent">${item.dl}</td>
        <td class="green">${item.ul}</td>
        <td>${item.ping}</td>
        <td>${item.data}</td>
      </tr>`
    )
    .join("");
}

function addHistory(entry) {
  const items = getHistory();
  const now = new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  items.unshift({ time: now, ...entry });
  localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, 80)));
  renderHistory();
}

$("btn-export-csv").addEventListener("click", () => {
  const items = getHistory();
  if (!items.length) return;
  const rows = [
    ["Time", "Type", "Location/Mode", "Download", "Upload", "Ping", "Data Used"],
    ...items.map((i) => [i.time, i.type, i.spot || "Default", i.dl, i.ul, i.ping, i.data]),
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
      updateLifetimeBurned(0);
      updatePersonalRecords(0, 0, 0);
      renderHistory();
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
});

$("btn-refresh-info").addEventListener("click", loadNetworkInfo);
$("btn-ping-sites").addEventListener("click", runDnsAndServerChecks);

// Boot
applyTheme(localStorage.getItem(THEME_KEY) || "cyan");
updateLifetimeBurned(0);
updatePersonalRecords();
measureScreenHz();
loadNetworkInfo();
runDnsAndServerChecks();
pingGlobalRegions();
renderHistory();
drawSpeedChart();
drawWasteChart();
drawPingChart();
