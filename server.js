import "dotenv/config";
import express from "express";
import fetch from "node-fetch";
import { XMLParser } from "fast-xml-parser";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

const SHOWS = [
  {
    id: "enterprising-investor",
    name: "Enterprising Investor",
    libsynId: "56828",
    rssUrl: "https://feeds.libsyn.com/56828/rss",
    color: "#4476FF",
  },
  {
    id: "sustainability-story",
    name: "The Sustainability Story",
    libsynId: "361235",
    rssUrl: "https://feeds.libsyn.com/361235/rss",
    color: "#00BBFF",
  },
  {
    id: "financial-thought-exchange",
    name: "Financial Thought Exchange",
    libsynId: "545057",
    rssUrl: "https://feeds.libsyn.com/545057/rss1",
    color: "#7A46FF",
  },
  {
    id: "my-charter-story",
    name: "My Charter Story",
    libsynId: "57873",
    rssUrl: "https://feeds.libsyn.com/57873/rss",
    color: "#F5CA27",
  },
  {
    id: "faj-podcast",
    name: "Financial Analysts Journal Podcast",
    libsynId: "226034",
    rssUrl: "https://feeds.libsyn.com/226034/rss",
    color: "#EA792D",
  },
  {
    id: "cfa-society-chicago",
    name: "CFA Society Chicago",
    libsynId: "241046",
    rssUrl: "https://feeds.libsyn.com/241046/rss",
    color: "#9DDCE0",
  },
  {
    id: "cfa-dfw-charterholder-chatter",
    name: "CFA DFW Charterholder Chatter",
    libsynId: "392987",
    rssUrl: "https://feeds.libsyn.com/392987/rss",
    color: "#50037F",
  },
  {
    id: "compound-insights",
    name: "Compound Insights",
    libsynId: "200660",
    rssUrl: "https://feeds.libsyn.com/200660/rss",
    color: "#BFBFBF",
  },
];

// Simple in-memory cache: { url -> { data, fetchedAt } }
const cache = new Map();
const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  isArray: (name) => name === "item",
});

async function fetchWithCache(url) {
  const cached = cache.get(url);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.data;
  }
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  const text = await res.text();
  cache.set(url, { data: text, fetchedAt: Date.now() });
  return text;
}

function durationToSeconds(duration) {
  if (!duration) return 0;
  const str = String(duration).trim();
  const parts = str.split(":").map(Number);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return Number(str) || 0;
}

function formatDuration(secs) {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

async function parseShow(show) {
  const xml = await fetchWithCache(show.rssUrl);
  const parsed = parser.parse(xml);
  const channel = parsed?.rss?.channel;
  if (!channel) throw new Error(`No channel found for ${show.name}`);

  const items = Array.isArray(channel.item) ? channel.item : [];
  const episodes = items.map((item) => {
    const pubDate = item.pubDate ? new Date(item.pubDate) : null;
    const durationRaw = item["itunes:duration"];
    const secs = durationToSeconds(durationRaw);
    return {
      title: item.title || "Untitled",
      pubDate: pubDate ? pubDate.toISOString() : null,
      pubDateMs: pubDate ? pubDate.getTime() : 0,
      duration: formatDuration(secs),
      durationSecs: secs,
      link: item.link || item["enclosure"]?.["@_url"] || null,
    };
  });

  // Sort newest first
  episodes.sort((a, b) => b.pubDateMs - a.pubDateMs);

  const totalDurationSecs = episodes.reduce((sum, e) => sum + e.durationSecs, 0);
  const avgDurationSecs = episodes.length > 0 ? Math.round(totalDurationSecs / episodes.length) : 0;

  // Episodes by month (last 24 months)
  const byMonth = {};
  for (const ep of episodes) {
    if (!ep.pubDate) continue;
    const key = ep.pubDate.slice(0, 7); // "YYYY-MM"
    byMonth[key] = (byMonth[key] || 0) + 1;
  }

  return {
    id: show.id,
    name: show.name,
    libsynId: show.libsynId,
    color: show.color,
    image: channel["itunes:image"]?.["@_href"] || channel.image?.url || null,
    description: channel["itunes:summary"] || channel.description || "",
    totalEpisodes: episodes.length,
    latestEpisode: episodes[0] || null,
    avgDuration: formatDuration(avgDurationSecs),
    avgDurationSecs,
    episodes,
    byMonth,
  };
}

app.use(express.static(join(__dirname, "public")));

app.get("/api/shows", async (req, res) => {
  const results = await Promise.all(
    SHOWS.map((show) =>
      parseShow(show).catch((err) => {
        console.error(`Error fetching ${show.name}:`, err.message);
        return { ...show, error: err.message, totalEpisodes: 0, episodes: [], byMonth: {} };
      })
    )
  );
  res.json({ shows: results, cachedAt: new Date().toISOString() });
});

app.get("/api/shows/:id", async (req, res) => {
  const show = SHOWS.find((s) => s.id === req.params.id);
  if (!show) return res.status(404).json({ error: "Show not found" });
  try {
    const result = await parseShow(show);
    res.json(result);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`Podcast Dashboard running at http://localhost:${PORT}`);
});
