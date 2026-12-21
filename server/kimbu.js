/* FOOTBALLGRID — Kim Bu? (Futbolcu Cluedo) oyun motoru.
   Sistem rastgele tanınmış bir yıldız seçer. Her oyuncunun kendi soru kotası (6/8/10) vardır;
   soruların cevaplarını yalnızca soran oyuncu görür.
   Sırası gelen ister bir soru açar ister tahmin yapar; tahmin hakkı sınırsızdır, yanlışta elenme yok, sıra geçer. */

import { EventEmitter } from 'node:events';
import { duelPool } from './duel.js';

export const KIMBU_REVEAL_MS = 4500;
export const KIMBU_ROUNDS = 3;
export const KIMBU_QUOTA = 8;

const EU_NATS = new Set([
  'tr', 'fr', 'es', 'de', 'it', 'pt', 'nl', 'en', 'be', 'hr', 'rs', 'dk', 'se', 'pl', 'cz', 'gr',
  'no', 'at', 'ch', 'ru', 'ua', 'ie', 'sc', 'wa', 'ba', 'ge', 'hu', 'ro', 'bg', 'sk', 'si', 'al',
  'is', 'fi', 'me', 'mk', 'xk', 'az',
]);
const SA_NATS = new Set(['br', 'ar', 'uy', 'co', 'cl', 'py', 'pe', 'ec', 've']);
const AF_NATS = new Set(['sn', 'ng', 'ci', 'cm', 'ma', 'gh', 'eg', 'dz', 'ml', 'tn', 'ga', 'cd', 'gn']);

function shuffle(a, rng) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function rotate(a, offset) {
  if (!a.length) return a;
  const k = ((offset % a.length) + a.length) % a.length;
  return [...a.slice(k), ...a.slice(0, k)];
}

/** Veritabanındaki kesin alanlardan oluşan geniş evet/hayır soru havuzu.
 *  Her turda hocalar, kulüpler, takım arkadaşları, kupalar ve kariyer soruları çeşitlendirilerek seçilir. */
export function buildClueBank(db, pool = null, rng = Math.random) {
  const cat = (key) => db.catByKey.get(key);
  const posCat = (name) => (db.byType?.pos || []).find((c) => c?.name === name);
  const natCheck = (set) => {
    const idxs = new Set([...set].map((code) => cat(`nat:${code}`)?.idx).filter((x) => x !== undefined));
    return (p) => p.nats.some((n) => idxs.has(n));
  };
  const hasCat = (c) => (c ? (p) => db.matches(p, c) : () => false);
  const pick = (arr, n) => shuffle([...arr], rng).slice(0, n);

  const eu = natCheck(EU_NATS);
  const sa = natCheck(SA_NATS);
  const af = natCheck(AF_NATS);
  const bigChampCats = ['cup:eng', 'cup:esp', 'cup:ita', 'cup:ger', 'cup:tr1'].map(cat).filter(Boolean);

  // Temel çerçeve (Lig, Kıta, Mevki)
  const leagues = [
    { id: 'eng', group: 'Lig', q: "Premier Lig'de oynadı mı?", yes: "Premier Lig'de oynadı", no: "Premier Lig'de oynamadı", test: hasCat(cat('lg:eng')) },
    { id: 'esp', group: 'Lig', q: "La Liga'da oynadı mı?", yes: "La Liga'da oynadı", no: "La Liga'da oynamadı", test: hasCat(cat('lg:esp')) },
    { id: 'ita', group: 'Lig', q: "Serie A'da oynadı mı?", yes: "Serie A'da oynadı", no: "Serie A'da oynamadı", test: hasCat(cat('lg:ita')) },
    { id: 'ger', group: 'Lig', q: "Bundesliga'da oynadı mı?", yes: "Bundesliga'da oynadı", no: "Bundesliga'da oynamadı", test: hasCat(cat('lg:ger')) },
    { id: 'fra', group: 'Lig', q: "Ligue 1'de oynadı mı?", yes: "Ligue 1'de oynadı", no: "Ligue 1'de oynamadı", test: hasCat(cat('lg:fra')) },
    { id: 'tr1', group: 'Lig', q: "Süper Lig'de oynadı mı?", yes: "Süper Lig'de oynadı", no: "Süper Lig'de oynamadı", test: hasCat(cat('lg:tr1')) },
    { id: 'por', group: 'Lig', q: "Portekiz Ligi'nde oynadı mı?", yes: "Portekiz'de oynadı", no: "Portekiz'de oynamadı", test: hasCat(cat('lg:por')) },
    { id: 'ned', group: 'Lig', q: "Eredivisie'de oynadı mı?", yes: "Hollanda'da oynadı", no: "Hollanda'da oynamadı", test: hasCat(cat('lg:ned')) },
  ];

  const continents = [
    { id: 'eu', group: 'Kıta', q: 'Avrupa ülkesi uyruklu mu?', yes: 'Avrupalı', no: 'Avrupalı değil', test: eu },
    { id: 'sa', group: 'Kıta', q: 'Güney Amerikalı mı?', yes: 'Güney Amerikalı', no: 'Güney Amerikalı değil', test: sa },
    { id: 'af', group: 'Kıta', q: 'Afrikalı mı?', yes: 'Afrikalı', no: 'Afrikalı değil', test: af },
  ];

  const positions = [
    { id: 'gk', group: 'Mevki', q: 'Kaleci mi?', yes: 'Kaleci', no: 'Kaleci değil', test: hasCat(posCat('Kaleci')) },
    { id: 'df', group: 'Mevki', q: 'Defans oyuncusu mu?', yes: 'Defans', no: 'Defans değil', test: hasCat(posCat('Defans')) },
    { id: 'mf', group: 'Mevki', q: 'Orta saha oyuncusu mu?', yes: 'Orta saha', no: 'Orta saha değil', test: hasCat(posCat('Orta saha')) },
    { id: 'fw', group: 'Mevki', q: 'Forvet / hücum oyuncusu mu?', yes: 'Forvet', no: 'Forvet değil', test: hasCat(posCat('Forvet')) },
  ];

  const euroCat = cat('cup:euro');
  const copaCat = cat('cup:copa');
  // Kupalar & Özel Başarılar (her tur farklı 5 tanesi seçilir)
  const cupPool = [
    { id: 'ucl', group: 'Kupa', q: 'Şampiyonlar Ligi kazandı mı?', yes: 'ŞL kazandı', no: 'ŞL kazanmadı', test: hasCat(cat('cup:ucl')) },
    { id: 'uel', group: 'Kupa', q: 'UEFA Kupası / Avrupa Ligi kazandı mı?', yes: 'UEL kazandı', no: 'UEL kazanmadı', test: hasCat(cat('cup:uel')) },
    { id: 'wc', group: 'Kupa', q: 'Dünya Kupası kazandı mı?', yes: 'Dünya Kupası kazandı', no: 'Dünya Kupası kazanmadı', test: hasCat(cat('cup:wc')) },
    { id: 'euro', group: 'Kupa', q: 'EURO veya Copa América kazandı mı?', yes: 'EURO / Copa kazandı', no: 'EURO / Copa kazanmadı', test: (p) => (!!euroCat && db.matches(p, euroCat)) || (!!copaCat && db.matches(p, copaCat)) },
    { id: 'champ', group: 'Kupa', q: 'Büyük liglerin birinde şampiyon oldu mu?', yes: 'Lig şampiyonu oldu', no: 'Büyük lig şampiyonluğu yok', test: (p) => bigChampCats.some((c) => db.matches(p, c)) },
    { id: 'uclfinal', group: 'Kupa', q: 'Şampiyonlar Ligi finali oynadı mı?', yes: 'ŞL finali oynadı', no: 'ŞL finali oynamadı', test: hasCat(cat('wild:uclfinal')) },
    { id: 'wcfinal', group: 'Kupa', q: 'Dünya Kupası finali oynadı mı?', yes: 'DK finali oynadı', no: 'DK finali oynamadı', test: hasCat(cat('wild:wcfinal')) },
    { id: 'treble', group: 'Kupa', q: 'Üçlü (Treble) kazandı mı?', yes: 'Treble kazandı', no: 'Treble kazanmadı', test: hasCat(cat('wild:treble')) },
  ];

  // Kariyer & Fizik (her tur farklı 6 tanesi seçilir)
  const careerPool = [
    { id: 'active', group: 'Kariyer', q: 'Hâlâ aktif futbol oynuyor mu?', yes: 'Aktif oyuncu', no: 'Emekli', test: (p) => (p.st || []).some((s) => s[2] === 0) },
    { id: 'y1990', group: 'Kariyer', q: '1990 veya sonrasında mı doğdu?', yes: '1990+ doğumlu', no: '1990 öncesi doğumlu', test: (p) => p.by >= 1990 },
    { id: 'y1995', group: 'Kariyer', q: '1995 veya sonrasında mı doğdu?', yes: '1995+ doğumlu', no: '1995 öncesi doğumlu', test: (p) => p.by >= 1995 },
    { id: 'y2000', group: 'Kariyer', q: '2000 veya sonrasında mı doğdu?', yes: '2000+ doğumlu', no: '2000 öncesi doğumlu', test: (p) => p.by >= 2000 },
    { id: 'pre1986', group: 'Kariyer', q: '1985 veya öncesinde mi doğdu?', yes: '1985 ve öncesi doğumlu', no: '1986+ doğumlu', test: (p) => p.by <= 1985 },
    { id: 'h182', group: 'Kariyer', q: 'Boyu 1,82 m veya üstü mü?', yes: '1,82 m+', no: '1,82 m altı', test: (p) => p.ht >= 182 },
    { id: 'h185', group: 'Kariyer', q: 'Boyu 1,85 m veya üstü mü?', yes: '1,85 m+', no: '1,85 m altı', test: (p) => p.ht >= 185 },
    { id: 'h176', group: 'Kariyer', q: 'Boyu 1,76 m veya altı mı?', yes: '1,76 m ve altı', no: '1,76 m üstü', test: (p) => p.ht > 0 && p.ht <= 176 },
    { id: 'clubs5', group: 'Kariyer', q: 'Kariyerinde 5+ kulüpte oynadı mı?', yes: '5+ kulüp', no: '5 kulüpten az', test: (p) => (p.clubs?.length || 0) >= 5 },
    { id: 'clubs7', group: 'Kariyer', q: 'Kariyerinde 7+ kulüpte oynadı mı?', yes: '7+ kulüp', no: '7 kulüpten az', test: (p) => (p.clubs?.length || 0) >= 7 },
    { id: 'big3', group: 'Kariyer', q: "5 büyük ligin en az 3'ünde oynadı mı?", yes: '3+ büyük lig', no: '3 büyük ligden az', test: hasCat(cat('wild:big3')) },
    { id: 'dualnat', group: 'Kariyer', q: 'Birden fazla uyruğu var mı?', yes: 'Çifte vatandaş', no: 'Tek uyruk', test: (p) => (p.nats?.length || 0) >= 2 },
  ];

  // Teknik Direktörler (13 hoca arasından her tur rastgele 4 farklı hoca!)
  const mgrPool = (db.byType?.mgr || []).filter(Boolean).map((c) => ({
    id: `mgr_${c.idx}`,
    group: 'Hoca',
    q: `${c.name} ile çalıştı mı?`,
    yes: `${c.name} ile çalıştı`,
    no: `${c.name} ile çalışmadı`,
    test: hasCat(c),
  }));

  // Popüler Kulüpler (her tur rastgele 4 farklı kulüp)
  const topClubs = ['gs', 'fb', 'bjk', 'rma', 'bar', 'mun', 'che', 'liv', 'ars', 'mci', 'fcb', 'int', 'mil', 'juv', 'psg', 'atm', 'bvb', 'ajx'];
  const clubPool = topClubs
    .map((k) => cat(`club:${k}`))
    .filter(Boolean)
    .map((c) => ({
      id: `club_${c.idx}`,
      group: 'Kulüp',
      q: `${c.loc || c.name} oynadı mı?`,
      yes: `${c.loc || c.name} oynadı`,
      no: `${c.loc || c.name} oynamadı`,
      test: hasCat(c),
    }));

  // Yıldız Takım Arkadaşları (her tur rastgele 3 farklı yıldız)
  const matePool = (db.byType?.mate || [])
    .filter((c) => c && c.tier === 'k')
    .slice(0, 28)
    .map((c) => ({
      id: `mate_${c.idx}`,
      group: 'Takım Arkadaşı',
      q: `${c.name} ile aynı takımda oynadı mı?`,
      yes: `${c.name} ile oynadı`,
      no: `${c.name} ile oynamadı`,
      test: hasCat(c),
    }));

  // Havuzda hem evet hem hayır cevabı yeterince çıkan soruları seç
  const valid = (arr) => {
    if (!pool?.length || pool.length < 30) return arr;
    const min = Math.min(20, Math.floor(pool.length * 0.05));
    return arr.filter((q) => {
      const y = pool.filter((p) => q.test(p)).length;
      return y >= min && pool.length - y >= min;
    });
  };

  return [
    ...leagues.slice(0, 6),
    ...pick(valid(leagues.slice(6)), 1),
    ...continents,
    ...positions,
    ...pick(valid(cupPool), 5),
    ...pick(valid(careerPool), 6),
    ...pick(valid(mgrPool), 4),
    ...pick(valid(clubPool), 4),
    ...pick(valid(matePool), 3),
  ];
}

let logSeq = 0;

export class KimBuGame extends EventEmitter {
  constructor({ db, turnTime = 30, rounds = KIMBU_ROUNDS, quota = KIMBU_QUOTA, startOffset = null, players, rng = Math.random }) {
    super();
    this.db = db;
    this.mode = 'kimbu';
    this.turnMs = Math.min(Math.max(turnTime, 15), 60) * 1000;
    this.totalRounds = Math.min(5, Math.max(1, Number(rounds) || KIMBU_ROUNDS));
    this.quota = Math.min(10, Math.max(6, Number(quota) || KIMBU_QUOTA));
    this.maxRoundTurns = players.length * (this.quota + 6);
    this.rng = rng;

    this.pool = duelPool(db);
    this.clues = buildClueBank(db, this.pool, rng);
    this.order = Number.isInteger(startOffset)
      ? rotate(players.map((p) => p.pid), startOffset)
      : shuffle(players.map((p) => p.pid), rng);
    this.players = new Map(
      players.map((p) => [
        p.pid,
        {
          pid: p.pid, nick: p.nick, color: p.color, bot: !!p.bot, level: p.level || null,
          left: false, online: true, points: 0, found: 0, wrong: 0,
          asked: [], hints: [], candidates: [], wrongFids: new Set(), quotaLeft: this.quota,
        },
      ]),
    );

    this.roundNo = 0;
    this.roundTurnNo = 0;
    this.usedTargets = new Set();
    this.giveUpVotes = new Set();
    this.target = null;
    this.phase = 'idle'; // 'play' | 'reveal' | 'over'
    this.turnIdx = -1;
    this.turnNo = 0;
    this.turn = null;
    this.revealEndsAt = null;
    this.lastRound = null;
    this.history = [];
    this.log = [];
    this.over = false;
    this.result = null;
    this.timer = null;
  }

  active() {
    return [...this.players.values()].filter((p) => !p.left);
  }

  pushLog(entry) {
    const p = this.players.get(entry.pid);
    const e = { id: ++logSeq, at: Date.now(), nick: p?.nick, color: p?.color, ...entry };
    this.log.push(e);
    if (this.log.length > 30) this.log.shift();
    this.emit('log', e);
  }

  changed() {
    this.emit('change');
  }

  start() {
    this.startedAt = Date.now();
    this.startRound();
  }

  startRound() {
    clearTimeout(this.timer);
    this.timer = null;
    if (this.over) return;
    if (this.active().length < 2) return this.end('forfeit');
    if (this.roundNo >= this.totalRounds) return this.end('done');

    this.roundNo++;
    this.roundTurnNo = 0;
    this.giveUpVotes.clear();
    this.turnIdx = ((this.roundNo - 1) % this.order.length) - 1; // her turda ilk başlayan oyuncu adil olarak döner
    this.clues = buildClueBank(this.db, this.pool, this.rng); // her turda farklı hoca, kulüp, takım arkadaşı ve kariyer soruları
    const avail = this.pool.filter((p) => !this.usedTargets.has(p.i));
    const pickPool = avail.length ? avail : this.pool;
    this.target = pickPool[Math.floor(this.rng() * pickPool.length)];
    this.usedTargets.add(this.target.i);

    for (const p of this.players.values()) {
      p.asked = [];
      p.hints = [];
      p.candidates = [...this.pool];
      p.wrongFids = new Set();
      p.quotaLeft = this.quota;
    }

    // Yarı kotada (mevki + doğum yılı) ve son 2 hak kalınca (uyruk + kulüp) açılacak kilit ipuçları
    const t = this.target;
    const posNames = (this.db.byType?.pos || []).filter((c) => c && this.db.matches(t, c)).map((c) => c.name);
    const s1Text = [posNames.join(' / ') || null, t.by ? `${t.by} doğumlu` : null].filter(Boolean).join(' · ');
    const natCat = (this.db.byType?.nat || []).find((c) => c && c.idx === t.nats?.[0]);
    const clubCats = (t.clubs || []).map((ci) => (this.db.byType?.club || []).find((c) => c && c.idx === ci)).filter(Boolean);
    const knownClubs = clubCats.filter((c) => c.tier === 'k');
    const cPool = knownClubs.length ? knownClubs : clubCats;
    const clubCat = cPool.length ? cPool[Math.floor(this.rng() * cPool.length)] : null;
    const s2Text = [natCat?.name, clubCat ? `${clubCat.loc || clubCat.name} oynadı` : null].filter(Boolean).join(' · ');
    this.roundHints = {
      s1: s1Text ? { text: s1Text, filter: (p) => (!t.pos || (p.pos & t.pos) !== 0) && (!t.by || p.by === t.by) } : null,
      s2: s2Text ? { text: s2Text, filter: (p) => (!natCat || p.nats.includes(natCat.idx)) && (!clubCat || p.clubs.includes(clubCat.idx)) } : null,
    };
    this.lastRound = null;
    this.revealEndsAt = null;
    this.phase = 'play';
    this.advance();
  }

  advance() {
    clearTimeout(this.timer);
    this.timer = null;
    if (this.over || this.phase !== 'play') return;
    if (this.active().length < 2) return this.end('forfeit');
    if (this.roundTurnNo >= this.maxRoundTurns) return this.finishRound(null, 0);

    for (let k = 0; k < this.order.length; k++) {
      this.turnIdx = (this.turnIdx + 1) % this.order.length;
      const pid = this.order[this.turnIdx];
      const p = this.players.get(pid);
      if (p && !p.left) break;
    }

    this.turnNo++;
    this.roundTurnNo++;
    const pid = this.order[this.turnIdx];
    const p = this.players.get(pid);
    const ms = p.online ? this.turnMs : Math.min(this.turnMs, 5000);
    this.turn = { pid, no: this.turnNo, endsAt: Date.now() + ms };
    const no = this.turnNo;
    this.timer = setTimeout(() => this.timeout(no), ms);
    this.emit('turn', this.turn);
    this.changed();
  }

  timeout(no) {
    if (this.over || this.phase !== 'play' || !this.turn || this.turn.no !== no) return;
    this.pushLog({ kind: 'timeout', pid: this.turn.pid });
    this.advance();
  }

  checkTurn(pid) {
    if (this.over) return 'Maç bitti.';
    if (this.phase !== 'play') return 'Yeni tur başlamasını bekle.';
    if (!this.turn || this.turn.pid !== pid) return 'Sıra sende değil.';
    return null;
  }

  /** Kendi kotasından 1 soru sorar; cevabı yalnızca soran oyuncu görür ve sıra geçer. */
  select(pid, qIdx) {
    const err = this.checkTurn(pid);
    if (err) return { ok: false, error: err };
    const me = this.players.get(pid);
    if (me.quotaLeft <= 0) return { ok: false, error: 'Soru hakkın bitti — tahmin yap!' };
    const clue = Number.isInteger(qIdx) ? this.clues[qIdx] : null;
    if (!clue) return { ok: false, error: 'Geçersiz soru.' };
    if (me.asked.some((a) => a.qIdx === qIdx)) return { ok: false, error: 'Bu soruyu zaten sordun.' };

    const yes = !!clue.test(this.target);
    me.quotaLeft--;
    me.candidates = me.candidates.filter((p) => !!clue.test(p) === yes && !me.wrongFids.has(p.i));
    const entry = {
      qIdx,
      id: clue.id,
      q: clue.q,
      yes,
      text: yes ? clue.yes : clue.no,
      remaining: me.candidates.length,
    };
    me.asked.push(entry);

    // Aşama 1: yarı kotaya gelince (mevki + doğum yılı)
    if (this.roundHints?.s1 && me.asked.length >= Math.ceil(this.quota / 2) && !me.hints.some((h) => h.stage === 1)) {
      me.hints.push({ stage: 1, text: this.roundHints.s1.text });
      me.candidates = me.candidates.filter(this.roundHints.s1.filter);
    }
    // Aşama 2: son 2 hak kalınca (uyruk + kulüp)
    if (this.roundHints?.s2 && me.quotaLeft <= 2 && !me.hints.some((h) => h.stage === 2)) {
      me.hints.push({ stage: 2, text: this.roundHints.s2.text });
      me.candidates = me.candidates.filter(this.roundHints.s2.filter);
    }
    entry.remaining = me.candidates.length;

    this.pushLog({ kind: 'clue', pid });
    this.advance();
    return { ok: true, clue: entry };
  }

  /** Gizli futbolcuyu tahmin eder. Yanlışsa elenmez, sıra geçer. */
  answer(pid, _cell, fid) {
    const err = this.checkTurn(pid);
    if (err) return { ok: false, error: err };
    const player = Number.isInteger(fid) ? this.db.players[fid] : null;
    if (!player) return { ok: false, error: 'Futbolcu bulunamadı, listeden seç.' };

    const me = this.players.get(pid);
    if (me.wrongFids.has(fid)) return { ok: false, error: `${player.name} isimini zaten denedin.` };

    if (fid === this.target.i) {
      const pts = Math.max(30, 130 - me.asked.length * 9);
      me.points += pts;
      me.found++;
      this.pushLog({ kind: 'found', pid, name: player.name, pts });
      this.finishRound(pid, pts);
      return { ok: true, correct: true, pts };
    }

    me.wrong++;
    me.wrongFids.add(fid);
    me.candidates = me.candidates.filter((p) => p.i !== fid);
    this.pushLog({ kind: 'miss', pid });
    this.advance();
    return { ok: true, correct: false, reasons: [`${player.name} değildi — sıra rakibe geçti.`] };
  }

  /** Turu bitirme (pes etme) oyu verir / geri alır; tüm aktif oyuncular onaylayınca tur açılır. */
  pass(pid) {
    if (this.over || this.phase !== 'play') return { ok: false, error: 'Şu an aktif bir tur yok.' };
    const p = this.players.get(pid);
    if (!p || p.left || p.bot) return { ok: false, error: 'Bu maçta değilsin.' };

    if (this.giveUpVotes.has(pid)) {
      this.giveUpVotes.delete(pid);
      this.changed();
      return { ok: true, voted: false };
    }

    this.giveUpVotes.add(pid);
    this.pushLog({ kind: 'giveup', pid });
    const humans = this.active().filter((x) => !x.bot);
    if (humans.length > 0 && humans.every((x) => this.giveUpVotes.has(x.pid))) {
      this.finishRound(null, 0);
      return { ok: true, voted: true, ended: true };
    }
    this.changed();
    return { ok: true, voted: true, ended: false };
  }

  finishRound(winnerPid, pts = 0) {
    clearTimeout(this.timer);
    this.timer = null;
    this.phase = 'reveal';
    this.turn = null;
    const w = winnerPid ? this.players.get(winnerPid) : null;
    const summary = {
      roundNo: this.roundNo,
      winner: winnerPid,
      pts,
      askedCount: w ? w.asked.length : this.quota,
      target: { id: this.target.i, name: this.target.name },
    };
    this.lastRound = summary;
    this.history.push(summary);
    this.revealEndsAt = Date.now() + KIMBU_REVEAL_MS;
    this.timer = setTimeout(() => this.startRound(), KIMBU_REVEAL_MS);
    this.changed();
  }

  setOnline(pid, online) {
    const p = this.players.get(pid);
    if (!p || p.online === online) return;
    p.online = online;
    if (!online && this.phase === 'play' && this.turn?.pid === pid && this.turn.endsAt - Date.now() > 5000) {
      clearTimeout(this.timer);
      this.turn.endsAt = Date.now() + 5000;
      const no = this.turn.no;
      this.timer = setTimeout(() => this.timeout(no), 5000);
    }
    this.changed();
  }

  leave(pid) {
    const p = this.players.get(pid);
    if (!p || p.left || this.over) return;
    p.left = true;
    this.giveUpVotes.delete(pid);
    this.pushLog({ kind: 'left', pid });
    if (this.active().length < 2) return this.end('forfeit');
    if (this.phase === 'play') {
      const humans = this.active().filter((x) => !x.bot);
      if (humans.length > 0 && humans.every((x) => this.giveUpVotes.has(x.pid))) return this.finishRound(null, 0);
      if (this.turn?.pid === pid) return this.advance();
    }
    this.changed();
  }

  end(reason) {
    if (this.over) return;
    clearTimeout(this.timer);
    this.timer = null;
    this.over = true;
    this.phase = 'over';
    this.turn = null;
    this.revealEndsAt = null;

    const active = this.active();
    let winners;
    if (reason === 'forfeit') {
      winners = active.map((p) => p.pid);
    } else {
      const best = Math.max(0, ...active.map((p) => p.points));
      winners = best === 0 ? [] : active.filter((p) => p.points === best).map((p) => p.pid);
    }

    const all = [...this.players.values()];
    const score = (p) => (winners.includes(p.pid) ? 100000 : 0) + (p.left ? -50000 : 0) + p.points * 10 + p.found;
    all.sort((a, b) => score(b) - score(a));
    let rank = 0;
    let prev = null;
    const standings = all.map((p, i) => {
      const s = score(p);
      if (s !== prev) rank = i + 1;
      prev = s;
      return {
        pid: p.pid, nick: p.nick, color: p.color, bot: p.bot, left: p.left,
        points: p.points, found: p.found, correct: p.found, wrong: p.wrong, rank,
      };
    });

    this.result = {
      reason,
      winners,
      draw: winners.length !== 1,
      standings,
      history: this.history,
      durationMs: Date.now() - (this.startedAt || Date.now()),
    };
    this.emit('end', this.result);
    this.changed();
  }

  dispose() {
    clearTimeout(this.timer);
    this.timer = null;
    this.removeAllListeners();
  }

  snapshot(forPid = null) {
    const me = forPid ? this.players.get(forPid) : null;
    const askedSet = new Set((me?.asked || []).map((a) => a.qIdx));
    return {
      mode: this.mode,
      phase: this.phase,
      roundNo: this.roundNo,
      totalRounds: this.totalRounds,
      quota: this.quota,
      turnMs: this.turnMs,
      turn: this.turn && { pid: this.turn.pid, no: this.turn.no, endsAt: this.turn.endsAt },
      revealEndsAt: this.revealEndsAt,
      lastRound: this.lastRound,
      myCandidatesCount: me ? me.candidates.length : this.pool.length,
      myQuotaLeft: me ? me.quotaLeft : 0,
      poolSize: this.pool.length,
      myAsked: me ? me.asked : [],
      myHints: me ? me.hints : [],
      clues: this.clues.map((c, idx) => ({ idx, group: c.group, q: c.q, asked: askedSet.has(idx) })),
      giveUpVotes: [...this.giveUpVotes],
      giveUpNeed: this.active().filter((x) => !x.bot).length,
      order: this.order,
      players: [...this.players.values()].map((p) => ({
        pid: p.pid, nick: p.nick, color: p.color, bot: p.bot, level: p.level, left: p.left, online: p.online,
        points: p.points, found: p.found, wrong: p.wrong, quotaLeft: p.quotaLeft, askedCount: p.asked.length,
      })),
      log: this.log.slice(-6),
      over: this.over,
      result: this.result,
    };
  }
}
