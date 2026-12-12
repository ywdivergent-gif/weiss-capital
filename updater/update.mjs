// Market-data job for the Weiss Capital web app.
//
// A web page cannot call Yahoo Finance, Nasdaq or the economic-calendar feed
// directly, so this job (run by GitHub Actions, see .github/workflows) fetches
// them and publishes one file, market.json, on the "market-data" branch. The app
// reads that file. The fetching logic mirrors what the desktop app did in
// electron/main.cjs, so the numbers and shapes are the same.
//
// It runs as one long job: every minute in U.S. market hours, every 5 minutes in
// extended hours, every 30 minutes otherwise, and stops a little before the
// 6-hour Actions limit so the next scheduled run can take over.
import fs from 'node:fs';

const REPO = process.env.GITHUB_REPOSITORY;
const TOKEN = process.env.GITHUB_TOKEN;
const BRANCH = 'market-data';
const RUN_FOR_MS = Number(process.env.RUN_FOR_MINUTES || 340) * 60 * 1000;
const ONCE = process.argv.includes('--once');
const DRY = process.argv.includes('--dry-run');
const UA = { 'user-agent': 'Mozilla/5.0 Weiss Capital Web' };
const symbols = [...new Set(JSON.parse(fs.readFileSync(new URL('./symbols.json', import.meta.url), 'utf8')).symbols.map((s) => String(s).trim().toUpperCase()).filter(Boolean))];

const YAHOO_SYMBOL_MAP = { 'ES.F': 'ES=F', 'CL.F': 'CL=F', 'GC.F': 'GC=F', BTCUSD: 'BTC-USD', EURUSD: 'EURUSD=X', USDILS: 'ILS=X' };
const number = (value) => { if (value == null || value === '' || value === 'N/D') return null; const n = Number(String(value).replace(/,/g, '')); return Number.isFinite(n) ? n : null; };
const lastFinite = (values = []) => { for (let i = values.length - 1; i >= 0; i -= 1) { const v = number(values[i]); if (v != null) return v; } return null; };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function yahooQuote(symbol) {
  const response = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(YAHOO_SYMBOL_MAP[symbol] ?? symbol)}?range=1d&interval=1m`, { headers: { accept: 'application/json,*/*', ...UA }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) return null;
  const result = (await response.json())?.chart?.result?.[0];
  const meta = result?.meta; if (!meta) return null;
  const quote = result?.indicators?.quote?.[0] ?? {}; const timestamps = result?.timestamp ?? [];
  const mark = number(meta.regularMarketPrice) ?? lastFinite(quote.close) ?? number(meta.previousClose) ?? number(meta.chartPreviousClose);
  if (mark == null) return null;
  const quoteTime = meta.regularMarketTime ?? timestamps[timestamps.length - 1] ?? null;
  const quoteDate = quoteTime ? new Date(quoteTime * 1000) : null;
  return {
    symbol, mark, close: mark,
    previousClose: number(meta.chartPreviousClose ?? meta.previousClose),
    open: number(meta.regularMarketDayOpen) ?? lastFinite(quote.open),
    high: number(meta.regularMarketDayHigh) ?? lastFinite(quote.high),
    low: number(meta.regularMarketDayLow) ?? lastFinite(quote.low),
    volume: number(meta.regularMarketVolume) ?? lastFinite(quote.volume),
    date: quoteDate ? quoteDate.toISOString().slice(0, 10) : null,
    time: quoteDate ? quoteDate.toISOString().slice(11, 19) : null,
    source: 'Yahoo Finance live chart',
  };
}

async function allQuotes(previous) {
  const quotes = {}; const queue = [...symbols];
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (queue.length) {
      const symbol = queue.shift();
      try { const quote = await yahooQuote(symbol); if (quote) quotes[symbol] = quote; } catch { /* keep the last good quote below */ }
      if (!quotes[symbol] && previous?.[symbol]) quotes[symbol] = previous[symbol];
    }
  }));
  return quotes;
}

// ── Earnings this week (Nasdaq) ─────────────────────────────────────────────
const NASDAQ_HEADERS = { accept: 'application/json', origin: 'https://www.nasdaq.com', referer: 'https://www.nasdaq.com/', ...UA };
const etPart = (date, options) => date.toLocaleDateString('en-CA', { ...options, timeZone: 'America/New_York' });
const isoDate = (date) => `${etPart(date, { year: 'numeric' })}-${etPart(date, { month: '2-digit' })}-${etPart(date, { day: '2-digit' })}`;
function startOfTradingWeek(reference = new Date()) { const start = new Date(reference); const sinceMonday = (start.getDay() + 6) % 7; start.setHours(0, 0, 0, 0); start.setDate(start.getDate() - sinceMonday); return start; }
function dateRange(a, b) {
  const part = (d, o) => d.toLocaleDateString('en-US', { ...o, timeZone: 'America/New_York' });
  const [am, bm] = [part(a, { month: 'short' }), part(b, { month: 'short' })];
  return am === bm ? `${am} ${part(a, { day: 'numeric' })}-${part(b, { day: 'numeric' })}, ${part(b, { year: 'numeric' })}` : `${am} ${part(a, { day: 'numeric' })} - ${bm} ${part(b, { day: 'numeric' })}, ${part(b, { year: 'numeric' })}`;
}
async function earningsWeek() {
  const weekStart = startOfTradingWeek();
  const dates = Array.from({ length: 5 }, (_, i) => { const d = new Date(weekStart); d.setDate(weekStart.getDate() + i); return d; });
  const entries = [];
  for (const date of dates) {
    const response = await fetch(`https://api.nasdaq.com/api/calendar/earnings?date=${isoDate(date)}`, { headers: NASDAQ_HEADERS, signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`Nasdaq earnings request failed (${response.status})`);
    const rows = (await response.json())?.data?.rows ?? [];
    const cap = (row) => Number(String(row.marketCap ?? '').replace(/[^0-9.-]/g, '')) || 0;
    entries.push({
      isoDate: isoDate(date),
      date: date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'America/New_York' }),
      companies: rows.sort((a, b) => cap(b) - cap(a)).slice(0, 4).map((row) => ({ name: `${row.name.trim()} (${row.symbol})`, timing: row.time === 'time-pre-market' ? 'before open' : row.time === 'time-after-hours' ? 'after close' : 'time tba' })),
    });
  }
  return { entries, rangeLabel: dateRange(dates[0], dates[4]), asOf: isoDate(new Date()) };
}

// ── U.S. economic events this week (Forex Factory feed) ─────────────────────
async function economicEvents() {
  const response = await fetch('https://nfs.faireconomy.media/ff_calendar_thisweek.json', { headers: NASDAQ_HEADERS, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`Economic calendar request failed (${response.status})`);
  return (await response.json())
    .filter((event) => event.country === 'USD' && (event.impact === 'Medium' || event.impact === 'High'))
    .sort((a, b) => new Date(a.date) - new Date(b.date))
    .map((event) => ({ title: event.title, date: event.date, impact: event.impact, actual: event.actual ?? '', forecast: event.forecast ?? '', previous: event.previous ?? '' }));
}

// ── Publishing: one file on its own branch, always a single commit ──────────
async function gh(path, method = 'GET', body) {
  const response = await fetch(`https://api.github.com/repos/${REPO}${path}`, { method, headers: { authorization: `Bearer ${TOKEN}`, accept: 'application/vnd.github+json', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (!response.ok) { const error = new Error(`GitHub ${method} ${path}: ${response.status} ${(await response.text()).slice(0, 200)}`); error.status = response.status; throw error; }
  return response.json();
}
async function publish(text) {
  const blob = await gh('/git/blobs', 'POST', { content: text, encoding: 'utf-8' });
  const tree = await gh('/git/trees', 'POST', { tree: [{ path: 'market.json', mode: '100644', type: 'blob', sha: blob.sha }] });
  const commit = await gh('/git/commits', 'POST', { message: 'Market data', tree: tree.sha, parents: [] });
  try { await gh(`/git/refs/heads/${BRANCH}`, 'PATCH', { sha: commit.sha, force: true }); }
  catch (error) { if (error.status !== 422 && error.status !== 404) throw error; await gh('/git/refs', 'POST', { ref: `refs/heads/${BRANCH}`, sha: commit.sha }); }
}

function cadenceMs(now = new Date()) {
  const et = new Date(now.toLocaleString('en-US', { timeZone: 'America/New_York' }));
  const day = et.getDay(); const minutes = et.getHours() * 60 + et.getMinutes();
  if (day === 0 || day === 6) return 30 * 60000;
  if (minutes >= 570 && minutes < 965) return 60000;        // 9:30–16:05 ET
  if (minutes >= 240 && minutes < 1200) return 5 * 60000;   // 4:00–20:00 ET
  return 30 * 60000;
}

const started = Date.now();
let quotes = null; let earnings = null; let events = null; let earningsAt = 0; let eventsAt = 0; let lastBody = ''; let lastPublish = 0;
for (;;) {
  const cycle = Date.now();
  try {
    quotes = await allQuotes(quotes);
    if (cycle - eventsAt > 60 * 60000) { try { events = await economicEvents(); eventsAt = cycle; } catch (error) { console.warn(error.message); eventsAt = cycle - 50 * 60000; } }
    if (cycle - earningsAt > 6 * 60 * 60000) { try { earnings = await earningsWeek(); earningsAt = cycle; } catch (error) { console.warn(error.message); earningsAt = cycle - 5 * 60 * 60000; } }
    const body = JSON.stringify({ quotes, earningsWeek: earnings, economicEvents: events ?? [] });
    const got = Object.keys(quotes).length;
    if (!got) throw new Error('No quotes could be fetched.');
    if (body !== lastBody || cycle - lastPublish > 25 * 60000) {
      const text = JSON.stringify({ asOf: new Date().toISOString(), symbols, quotes, earningsWeek: earnings, economicEvents: events ?? [] });
      if (DRY) console.log(text.slice(0, 600)); else await publish(text);
      lastBody = body; lastPublish = cycle;
      console.log(`${new Date().toISOString()} published ${got}/${symbols.length} quotes, ${events?.length ?? 0} events, earnings ${earnings ? 'ok' : 'none'}`);
    }
  } catch (error) { console.warn(`${new Date().toISOString()} cycle failed: ${error.message}`); }
  if (ONCE) break;
  const wait = cadenceMs();
  if (Date.now() - started + wait > RUN_FOR_MS) break;
  await sleep(Math.max(5000, wait - (Date.now() - cycle)));
}
