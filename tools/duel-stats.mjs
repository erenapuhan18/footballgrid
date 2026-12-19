/* Tahmin Düellosu için ekstra istatistikler → server/data/duel-stats.json
   1) Wikidata'dan (kilo P2067, ödül sayısı P166, forma no P1618) ve enwiki başlığı
   2) İngilizce Wikipedia Infobox'tan kulüp maç/gol ve milli takım maç/gol sayıları. */

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FootballDB } from '../server/db.js';
import { duelPool } from '../server/duel.js';
import { sparql, values, chunk, Q } from './wd.mjs';

const DB_FILE = fileURLToPath(new URL('../server/data/db.json', import.meta.url));
const OUT_FILE = fileURLToPath(new URL('../server/data/duel-stats.json', import.meta.url));

const UA = 'FootballGrid/1.0 (https://github.com/erenapuhan18/footballgrid)';

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

function parseNum(raw) {
  if (!raw) return null;
  const cleaned = String(raw).replace(/<!--[\s\S]*?-->/g, '').replace(/\{\{[^}]*\}\}/g, '').replace(/<[^>]+>/g, '').replace(/,/g, '').trim();
  const m = cleaned.match(/^(\d+)/);
  return m ? Number(m[1]) : null;
}

function parseInfobox(text) {
  if (!text) return {};
  const fields = {};
  for (const line of text.split('\n')) {
    const m = line.match(/^\|\s*([a-zA-Z0-9_]+)\s*=\s*(.+)$/);
    if (m) fields[m[1].toLowerCase()] = m[2].trim();
  }

  let clubCaps = parseNum(fields.totalcaps);
  let clubGoals = parseNum(fields.totalgoals);
  if (clubCaps === null) {
    let sumC = 0;
    let sumG = 0;
    let found = false;
    for (let i = 1; i <= 25; i++) {
      const c = parseNum(fields[`caps${i}`]);
      if (c !== null) {
        sumC += c;
        sumG += parseNum(fields[`goals${i}`]) || 0;
        found = true;
      }
    }
    if (found) {
      clubCaps = sumC;
      clubGoals = sumG;
    }
  }

  // Milli takım: en çok maça çıkılan satır (genelde A milli takım)
  let natCaps = null;
  let natGoals = null;
  for (let i = 1; i <= 10; i++) {
    const c = parseNum(fields[`national_caps${i}`] ?? fields[`nationalcaps${i}`]);
    if (c !== null && (natCaps === null || c > natCaps)) {
      natCaps = c;
      natGoals = parseNum(fields[`national_goals${i}`] ?? fields[`nationalgoals${i}`]) ?? 0;
    }
  }

  const out = {};
  if (clubCaps !== null && clubCaps >= 10 && clubCaps <= 1300) out.caps = clubCaps;
  if (clubGoals !== null && clubGoals >= 0 && clubGoals <= 1100) out.goals = clubGoals;
  if (natCaps !== null && natCaps >= 1 && natCaps <= 250) {
    out.natCaps = natCaps;
    if (natGoals !== null && natGoals >= 0 && natGoals <= 160) out.natGoals = natGoals;
  }
  return out;
}

const db = new FootballDB(DB_FILE);
const pool = duelPool(db);
const qids = pool.map((p) => p.qid).filter((q) => /^Q\d+$/.test(q));
console.log(`Havuz: ${pool.length} oyuncu (${qids.length} QID)`);

const stats = {};
const ensure = (q) => (stats[q] ||= {});

// 1. Wikidata: kilo (P2067), ödül sayısı (P166)
for (const part of chunk(qids, 400)) {
  const rows = await sparql(
    `SELECT ?p (SAMPLE(?kg) AS ?w) (COUNT(DISTINCT ?aw) AS ?awards) WHERE {
       VALUES ?p { ${values(part)} }
       OPTIONAL { ?p p:P2067/psn:P2067/wikibase:quantityAmount ?kg . }
       OPTIONAL { ?p wdt:P166 ?aw . }
     } GROUP BY ?p`,
  );
  for (const r of rows) {
    const q = Q(r.p);
    const kg = r.w ? Math.round(Number(r.w)) : 0;
    if (kg >= 50 && kg <= 115) ensure(q).kg = kg;
    const aw = Number(r.awards || 0);
    if (aw > 0) ensure(q).awards = aw;
  }
}
console.log(`Wikidata tamam: ${Object.values(stats).filter((x) => x.kg).length} kilo, ${Object.values(stats).filter((x) => x.awards).length} ödül`);

// 2. enwiki başlıkları (50'şer QID)
const titleToQid = new Map();
for (const part of chunk(qids, 50)) {
  const data = await fetchJson(
    `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${part.join('|')}&props=sitelinks&sitefilter=enwiki&format=json`,
  );
  for (const [q, ent] of Object.entries(data.entities || {})) {
    const title = ent.sitelinks?.enwiki?.title;
    if (title) titleToQid.set(title, q);
  }
}
console.log(`enwiki başlığı bulunan: ${titleToQid.size}`);

// 3. Wikipedia infobox çekimi (50'şer başlık)
const titles = [...titleToQid.keys()];
let done = 0;
for (const part of chunk(titles, 50)) {
  const qs = new URLSearchParams({
    action: 'query',
    prop: 'revisions',
    rvprop: 'content',
    rvslots: 'main',
    rvsection: '0',
    redirects: '1',
    format: 'json',
    titles: part.join('|'),
  });
  const data = await fetchJson(`https://en.wikipedia.org/w/api.php?${qs}`);
  const norm = new Map();
  for (const r of [...(data.query?.normalized || []), ...(data.query?.redirects || [])]) {
    norm.set(r.to, r.from);
  }
  for (const page of Object.values(data.query?.pages || {})) {
    if (page.missing) continue;
    const orig = norm.get(page.title) || page.title;
    const q = titleToQid.get(orig) || titleToQid.get(page.title);
    if (!q) continue;
    const txt = page.revisions?.[0]?.slots?.main?.['*'] || '';
    const parsed = parseInfobox(txt);
    Object.assign(ensure(q), parsed);
  }
  done += part.length;
  process.stdout.write(`\r  Wikipedia: ${done}/${titles.length}`);
}

const vals = Object.values(stats);
console.log(`\nÖzet (${vals.length} oyuncu):`);
console.log(`  Kulüp maçı (caps): ${vals.filter((x) => x.caps !== undefined).length}`);
console.log(`  Kulüp golü (goals): ${vals.filter((x) => x.goals !== undefined).length}`);
console.log(`  Milli maç (natCaps): ${vals.filter((x) => x.natCaps !== undefined).length}`);
console.log(`  Milli gol (natGoals): ${vals.filter((x) => x.natGoals !== undefined).length}`);
console.log(`  Kilo (kg): ${vals.filter((x) => x.kg !== undefined).length}`);
console.log(`  Ödül sayısı (awards): ${vals.filter((x) => x.awards !== undefined).length}`);

writeFileSync(OUT_FILE, JSON.stringify(stats));
console.log(`Yazıldı: ${OUT_FILE} (${Math.round(Buffer.byteLength(JSON.stringify(stats)) / 1024)} KB)`);
