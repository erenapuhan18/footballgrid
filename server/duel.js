/* FOOTBALLGRID — Tahmin Düellosu motoru.
   Rastgele tanınmış bir futbolcu seçilir; 5 soruluk turda her oyuncu kendi tahminini gizlice gönderir.
   Süre dolunca veya herkes gönderince gerçek değer açılır ve yakınlığa göre adil puan verilir. */

import { EventEmitter } from 'node:events';

export const REVEAL_MS = 4200;

function shuffle(a, rng) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Çok bilinmedik ve çok eski oyuncuları dışarıda bırakan havuz. */
export function duelPool(db) {
  const modern = db.players.filter((p) => p.sl >= 45 && p.by >= 1980 && p.ht > 0 && p.st?.length >= 2);
  if (modern.length >= 20) return modern;
  const mid = db.players.filter((p) => p.sl >= 15 && p.by >= 1970 && p.ht > 0 && p.st?.length >= 1);
  if (mid.length >= 5) return mid;
  return db.players.filter((p) => p.by > 0);
}

/** Seçilen futbolcu için mevcut verilerden soru listesi üretir. */
export function buildQuestions(db, p, rng = Math.random) {
  const year = new Date().getFullYear();
  const stints = p.st || [];
  const qs = [];

  if (p.by > 0) {
    qs.push({
      id: 'age',
      prompt: 'Şu an kaç yaşında?',
      unit: 'yaş',
      min: 16,
      max: 55,
      scale: 12,
      actual: year - p.by,
    });
  }
  if (p.ht > 0) {
    qs.push({
      id: 'height',
      prompt: 'Boyu kaç cm?',
      unit: 'cm',
      min: 155,
      max: 210,
      scale: 16,
      actual: p.ht,
    });
  }
  if (stints.length > 0) {
    qs.push({
      id: 'stints',
      prompt: 'Kariyerinde kaç farklı kulüp/dönemde oynadı?',
      unit: 'dönem',
      min: 1,
      max: 25,
      scale: 7,
      actual: stints.length,
    });
    const longest = Math.max(...stints.map(([, f, t]) => Math.max(1, (t || year) - f + 1)));
    qs.push({
      id: 'longest',
      prompt: 'Tek kulüpte aralıksız en uzun kaç yıl kaldı?',
      unit: 'yıl',
      min: 1,
      max: 25,
      scale: 8,
      actual: longest,
    });
    const debut = stints[0]?.[1] && p.by ? stints[0][1] - p.by : 0;
    if (debut >= 15 && debut <= 26) {
      qs.push({
        id: 'debut',
        prompt: 'İlk profesyonel kulübüne kaç yaşında girdi?',
        unit: 'yaş',
        min: 15,
        max: 28,
        scale: 6,
        actual: debut,
      });
    }
  }
  if (p.leagues?.length > 0) {
    qs.push({
      id: 'leagues',
      prompt: 'Kayıtlı kaç farklı ligde forma giydi?',
      unit: 'lig',
      min: 1,
      max: 12,
      scale: 4,
      actual: p.leagues.length,
    });
  }
  if (p.cups?.length > 0) {
    qs.push({
      id: 'cups',
      prompt: 'Büyük kupa/lig şampiyonluklarından kaç farklısını kazandı?',
      unit: 'kupa',
      min: 0,
      max: 15,
      scale: 5,
      actual: p.cups.length,
    });
  }
  if (p.mgrs?.length > 0) {
    qs.push({
      id: 'mgrs',
      prompt: 'Sistemdeki ünlü teknik direktörlerden kaçıyla çalıştı?',
      unit: 'hoca',
      min: 0,
      max: 15,
      scale: 5,
      actual: p.mgrs.length,
    });
  }

  // En temel 3 soru başta, kalanlar karıştırılıp toplam 5 soruya tamamlanır
  const core = qs.filter((q) => q.id === 'age' || q.id === 'height' || q.id === 'stints');
  const extra = shuffle(qs.filter((q) => q.id !== 'age' && q.id !== 'height' && q.id !== 'stints'), rng);
  return [...core, ...extra].slice(0, 5);
}

/** Adil puanlama: yakınlık (0-100) + en yakın sıra bonusu (+20 / +10) + tam isabet (+30). */
export function scoreGuesses(q, guesses) {
  const entries = guesses.map((g) => ({
    pid: g.pid,
    guess: g.guess,
    diff: g.guess === null ? Infinity : Math.abs(g.guess - q.actual),
  }));
  const validDiffs = entries.filter((e) => Number.isFinite(e.diff)).map((e) => e.diff).sort((a, b) => a - b);
  const bestDiff = validDiffs[0] ?? Infinity;
  const secondDiff = validDiffs.find((d) => d > bestDiff) ?? Infinity;

  return entries.map((e) => {
    if (!Number.isFinite(e.diff)) return { pid: e.pid, guess: null, diff: null, pts: 0, exact: false, best: false };
    const prox = Math.max(0, Math.round(100 * (1 - e.diff / q.scale)));
    const exact = e.diff === 0;
    const best = e.diff === bestDiff && e.diff <= q.scale;
    const second = !best && e.diff === secondDiff && e.diff <= q.scale;
    const pts = prox + (exact ? 30 : 0) + (best ? 20 : second ? 10 : 0);
    return { pid: e.pid, guess: e.guess, diff: e.diff, pts, exact, best };
  });
}

export class DuelGame extends EventEmitter {
  constructor({ db, turnTime = 30, players, rng = Math.random }) {
    super();
    this.db = db;
    this.mode = 'tahmin';
    this.questionMs = Math.min(Math.max(turnTime, 15), 45) * 1000;
    this.rng = rng;

    const pool = duelPool(db);
    this.target = pool[Math.floor(rng() * pool.length)];
    this.questions = buildQuestions(db, this.target, rng);
    this.players = new Map(
      players.map((p) => [
        p.pid,
        {
          pid: p.pid, nick: p.nick, color: p.color, bot: !!p.bot, level: p.level || null,
          left: false, online: true, points: 0, exacts: 0, answered: 0,
        },
      ]),
    );
    this.qIdx = -1;
    this.phase = 'idle'; // 'guess' | 'reveal' | 'over'
    this.endsAt = null;
    this.guesses = new Map(); // pid -> number
    this.history = [];
    this.over = false;
    this.result = null;
    this.timer = null;
  }

  active() {
    return [...this.players.values()].filter((p) => !p.left);
  }

  changed() {
    this.emit('change');
  }

  start() {
    this.startedAt = Date.now();
    this.nextQuestion();
  }

  nextQuestion() {
    clearTimeout(this.timer);
    this.timer = null;
    if (this.over) return;
    if (this.active().length < 2) return this.end('forfeit');
    this.qIdx++;
    if (this.qIdx >= this.questions.length) return this.end('done');

    this.phase = 'guess';
    this.guesses.clear();
    this.endsAt = Date.now() + this.questionMs;
    const idx = this.qIdx;
    this.timer = setTimeout(() => this.reveal(idx), this.questionMs);
    this.emit('question', { qIdx: idx, question: this.questions[idx] });
    this.changed();
  }

  answer(pid, qIdx, value) {
    if (this.over || this.phase !== 'guess') return { ok: false, error: 'Şu an tahmin zamanı değil.' };
    if (qIdx !== this.qIdx) return { ok: false, error: 'Bu soru kapandı.' };
    const p = this.players.get(pid);
    if (!p || p.left) return { ok: false, error: 'Bu maçta değilsin.' };
    if (this.guesses.has(pid)) return { ok: false, error: 'Bu soruya zaten tahmin gönderdin.' };

    const q = this.questions[this.qIdx];
    if (!Number.isInteger(value) || value < q.min || value > q.max) {
      return { ok: false, error: `${q.min} ile ${q.max} arasında bir tam sayı yaz.` };
    }

    this.guesses.set(pid, value);
    // Aktif tüm oyuncular (botlar dahil) gönderdiyse süreyi beklemeden aç
    if (this.active().every((x) => this.guesses.has(x.pid))) {
      this.reveal(this.qIdx);
    } else {
      this.changed();
    }
    return { ok: true };
  }

  reveal(idx) {
    if (this.over || this.phase !== 'guess' || this.qIdx !== idx) return;
    clearTimeout(this.timer);
    this.timer = null;
    this.phase = 'reveal';

    const q = this.questions[idx];
    const rows = scoreGuesses(
      q,
      this.active().map((p) => ({ pid: p.pid, guess: this.guesses.has(p.pid) ? this.guesses.get(p.pid) : null })),
    );
    for (const r of rows) {
      const p = this.players.get(r.pid);
      if (!p) continue;
      p.points += r.pts;
      if (r.exact) p.exacts++;
      if (r.guess !== null) p.answered++;
    }
    this.history.push({ qIdx: idx, prompt: q.prompt, unit: q.unit, actual: q.actual, rows });
    this.endsAt = Date.now() + REVEAL_MS;
    this.timer = setTimeout(() => this.nextQuestion(), REVEAL_MS);
    this.changed();
  }

  setOnline(pid, online) {
    const p = this.players.get(pid);
    if (!p || p.online === online) return;
    p.online = online;
    this.changed();
  }

  leave(pid) {
    const p = this.players.get(pid);
    if (!p || p.left || this.over) return;
    p.left = true;
    if (this.active().length < 2) return this.end('forfeit');
    if (this.phase === 'guess' && this.active().every((x) => this.guesses.has(x.pid))) {
      this.reveal(this.qIdx);
    } else {
      this.changed();
    }
  }

  end(reason) {
    if (this.over) return;
    clearTimeout(this.timer);
    this.timer = null;
    this.over = true;
    this.phase = 'over';
    this.endsAt = null;

    const active = this.active();
    let winners;
    if (reason === 'forfeit') {
      winners = active.map((p) => p.pid);
    } else {
      const best = Math.max(0, ...active.map((p) => p.points));
      winners = best === 0 ? [] : active.filter((p) => p.points === best).map((p) => p.pid);
    }

    const all = [...this.players.values()];
    const score = (p) => (winners.includes(p.pid) ? 100000 : 0) + (p.left ? -50000 : 0) + p.points * 10 + p.exacts;
    all.sort((a, b) => score(b) - score(a));
    let rank = 0;
    let prev = null;
    const standings = all.map((p, i) => {
      const s = score(p);
      if (s !== prev) rank = i + 1;
      prev = s;
      return {
        pid: p.pid, nick: p.nick, color: p.color, bot: p.bot, left: p.left,
        points: p.points, exacts: p.exacts, correct: p.exacts, wrong: Math.max(0, p.answered - p.exacts), rank,
      };
    });

    this.result = {
      reason,
      winners,
      draw: winners.length !== 1,
      standings,
      history: this.history,
      targetId: this.target.i,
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

  snapshot() {
    const q = this.questions[this.qIdx];
    const pos = (this.db.byType?.pos || []).filter((c) => c && this.db.matches(this.target, c)).map((c) => c.name);
    const nats = this.target.nats.map((idx) => {
      const c = this.db.cats.find((x) => x.type === 'nat' && x.idx === idx);
      return c ? { name: c.name, flag: c.flag || null } : null;
    }).filter(Boolean);

    return {
      mode: this.mode,
      phase: this.phase,
      qIdx: this.qIdx,
      totalQ: this.questions.length,
      questionMs: this.questionMs,
      endsAt: this.endsAt,
      target: {
        id: this.target.i,
        name: this.target.name,
        nats,
        pos,
      },
      question: q ? { idx: this.qIdx, prompt: q.prompt, unit: q.unit, min: q.min, max: q.max } : null,
      lastReveal: this.phase === 'reveal' ? this.history[this.history.length - 1] : null,
      submitted: [...this.guesses.keys()],
      players: [...this.players.values()].map((p) => ({
        pid: p.pid, nick: p.nick, color: p.color, bot: p.bot, left: p.left, online: p.online,
        points: p.points, exacts: p.exacts,
      })),
      over: this.over,
      result: this.result,
    };
  }
}
