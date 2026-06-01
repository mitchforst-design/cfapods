/* ── State ── */
let allShows = [];
let allEpisodes = []; // flat, sorted newest first
let filteredEpisodes = [];
let visibleCount = 50;
let activityChart = null;

/* ── Boot ── */
document.addEventListener("DOMContentLoaded", () => {
  loadData();
  document.getElementById("refresh-btn").addEventListener("click", () => loadData(true));
  document.getElementById("show-filter").addEventListener("change", applyFilters);
  document.getElementById("episode-search").addEventListener("input", applyFilters);
  document.getElementById("load-more-btn")?.addEventListener("click", renderMoreEpisodes);
});

async function loadData(force = false) {
  setView("loading");
  try {
    const url = force ? `/api/shows?bust=${Date.now()}` : "/api/shows";
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Server returned ${res.status}`);
    const { shows, cachedAt } = await res.json();
    allShows = shows;

    // Flatten all episodes with show metadata
    allEpisodes = shows.flatMap((show) =>
      show.episodes.map((ep) => ({ ...ep, showId: show.id, showName: show.name, showColor: show.color }))
    );
    allEpisodes.sort((a, b) => b.pubDateMs - a.pubDateMs);

    document.getElementById("last-updated").textContent =
      "Updated " + new Date(cachedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

    populateSummary();
    populateShowGrid();
    populateShowFilter();
    applyFilters();
    renderActivityChart();
    setView("dashboard");
  } catch (err) {
    document.getElementById("error-msg").textContent = err.message;
    setView("error");
  }
}

function setView(view) {
  document.getElementById("loading").classList.toggle("hidden", view !== "loading");
  document.getElementById("error").classList.toggle("hidden", view !== "error");
  document.getElementById("dashboard").classList.toggle("hidden", view !== "dashboard");
}

/* ── Summary strip ── */
function populateSummary() {
  const totalEpisodes = allShows.reduce((s, sh) => s + sh.totalEpisodes, 0);
  const totalSecs = allEpisodes.reduce((s, ep) => s + ep.durationSecs, 0);
  const avgSecs = totalEpisodes > 0 ? Math.round(totalSecs / totalEpisodes) : 0;
  const hours = Math.round(totalSecs / 3600);

  const latestDate = allEpisodes[0]?.pubDate
    ? new Date(allEpisodes[0].pubDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
    : "—";

  document.getElementById("total-shows").textContent = allShows.length;
  document.getElementById("total-episodes").textContent = totalEpisodes.toLocaleString();
  document.getElementById("total-hours").textContent = hours.toLocaleString();
  document.getElementById("avg-duration").textContent = formatDuration(avgSecs);
  document.getElementById("latest-episode-date").textContent = latestDate;
}

/* ── Show cards ── */
function populateShowGrid() {
  const grid = document.getElementById("show-grid");
  grid.innerHTML = "";

  for (const show of allShows) {
    const latest = show.latestEpisode;
    const latestStr = latest?.pubDate
      ? new Date(latest.pubDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
      : "—";

    // Episodes in last 90 days
    const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
    const recent = show.episodes.filter((e) => e.pubDateMs > cutoff).length;

    const card = document.createElement("div");
    card.className = "show-card";
    card.style.borderTopColor = show.color;
    card.addEventListener("click", () => {
      document.getElementById("show-filter").value = show.id;
      applyFilters();
      document.getElementById("episodes-section").scrollIntoView({ behavior: "smooth" });
    });

    const thumbHtml = show.image
      ? `<img class="show-thumb" src="${show.image}" alt="${show.name}" loading="lazy" />`
      : `<div class="show-thumb-placeholder">🎙</div>`;

    card.innerHTML = `
      <div class="show-card-inner">
        <div class="show-thumb-row">
          ${thumbHtml}
          <div>
            <div class="show-name">${show.name}</div>
            <div class="show-desc">${show.description}</div>
          </div>
        </div>
        <div class="show-stats">
          <div class="stat-item">
            <div class="stat-value">${show.totalEpisodes}</div>
            <div class="stat-label">Episodes</div>
          </div>
          <div class="stat-item">
            <div class="stat-value">${show.avgDuration}</div>
            <div class="stat-label">Avg Length</div>
          </div>
          <div class="stat-item">
            <div class="stat-value">${recent}</div>
            <div class="stat-label">Last 90 days</div>
          </div>
        </div>
        <div class="show-latest">
          Latest: <strong>${latest ? truncate(latest.title, 60) : "—"}</strong><br/>
          <span>${latestStr}</span>
        </div>
      </div>`;

    grid.appendChild(card);
  }
}

/* ── Activity chart ── */
function renderActivityChart() {
  const ctx = document.getElementById("activity-chart").getContext("2d");

  // Build last 24 months labels
  const months = [];
  const now = new Date();
  for (let i = 23; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  }

  const datasets = allShows.map((show) => ({
    label: show.name,
    data: months.map((m) => show.byMonth[m] || 0),
    backgroundColor: show.color + "CC",
    borderColor: show.color,
    borderWidth: 1,
    borderRadius: 3,
  }));

  const labels = months.map((m) => {
    const [y, mo] = m.split("-");
    return new Date(Number(y), Number(mo) - 1, 1).toLocaleDateString("en-US", { month: "short", year: "2-digit" });
  });

  if (activityChart) activityChart.destroy();

  activityChart = new Chart(ctx, {
    type: "bar",
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: true,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: {
          position: "bottom",
          labels: { font: { size: 11 }, boxWidth: 12, padding: 16 },
        },
        tooltip: {
          callbacks: {
            label: (ctx) => ` ${ctx.dataset.label}: ${ctx.parsed.y} episode${ctx.parsed.y !== 1 ? "s" : ""}`,
          },
        },
      },
      scales: {
        x: {
          stacked: true,
          grid: { display: false },
          ticks: { font: { size: 10 }, maxRotation: 45 },
        },
        y: {
          stacked: true,
          beginAtZero: true,
          ticks: { stepSize: 1, font: { size: 11 } },
          grid: { color: "#E2E6EF" },
        },
      },
    },
  });
}

/* ── Episode filter / table ── */
function populateShowFilter() {
  const sel = document.getElementById("show-filter");
  // Remove old options except "all"
  while (sel.options.length > 1) sel.remove(1);
  for (const show of allShows) {
    const opt = document.createElement("option");
    opt.value = show.id;
    opt.textContent = show.name;
    sel.appendChild(opt);
  }
}

function applyFilters() {
  const showId = document.getElementById("show-filter").value;
  const query = document.getElementById("episode-search").value.toLowerCase().trim();

  filteredEpisodes = allEpisodes.filter((ep) => {
    if (showId !== "all" && ep.showId !== showId) return false;
    if (query && !ep.title.toLowerCase().includes(query)) return false;
    return true;
  });

  visibleCount = 50;
  renderEpisodeTable();
}

function renderEpisodeTable() {
  const tbody = document.getElementById("episode-tbody");
  tbody.innerHTML = "";

  const slice = filteredEpisodes.slice(0, visibleCount);

  for (const ep of slice) {
    const dateStr = ep.pubDate
      ? new Date(ep.pubDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
      : "—";

    const listenBtn = ep.link
      ? `<a class="listen-btn" href="${ep.link}" target="_blank" rel="noopener noreferrer">Listen ↗</a>`
      : `<span class="listen-btn listen-btn--disabled">—</span>`;

    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>
        <div class="ep-title">${ep.title}</div>
      </td>
      <td>
        <span class="ep-show-badge" style="background:${ep.showColor}">${ep.showName}</span>
      </td>
      <td class="ep-date">${dateStr}</td>
      <td class="ep-duration">${ep.duration || "—"}</td>
      <td class="ep-listen">${listenBtn}</td>`;
    tbody.appendChild(tr);
  }

  const loadMoreWrap = document.getElementById("load-more-wrap");
  if (filteredEpisodes.length > visibleCount) {
    loadMoreWrap.classList.remove("hidden");
    document.getElementById("load-more-btn").textContent =
      `Load more (${filteredEpisodes.length - visibleCount} remaining)`;
  } else {
    loadMoreWrap.classList.add("hidden");
  }
}

function renderMoreEpisodes() {
  visibleCount += 50;
  renderEpisodeTable();
}

/* ── Helpers ── */
function formatDuration(secs) {
  if (!secs) return "—";
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function truncate(str, n) {
  return str.length > n ? str.slice(0, n) + "…" : str;
}
