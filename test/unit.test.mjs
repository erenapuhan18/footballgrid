import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateNick, sameNick, suggestNick, isProfane } from '../server/nickname.js';
import { makeCode, normalizeCode, CODE_ALPHABET } from '../server/codes.js';
import { fold, locative } from '../server/text.js';
import { FootballDB } from '../server/db.js';
import { makeGrid, MODES, trivial } from '../server/grid.js';
import { Game, gameShape, linesFor } from '../server/game.js';
import { DuelGame, duelPool, scoreGuesses } from '../server/duel.js';
import { KimBuGame, buildClueBank } from '../server/kimbu.js';
import { writeFixtureDb, sleep } from './helpers.mjs';

const db = new FootballDB(writeFixtureDb(3));

/* ───────── takma ad */

test('takma ad: uzunluk, Türkçe harfler, boşluk temizliği', () => {
  assert.equal(validateNick('Er').ok, false);
  assert.equal(validateNick('Eren').ok, true);
  for (const n of ['Şahin', 'Çağrı Öztürk', 'Işıl', 'Gökhan_10', 'İlkay G.']) assert.equal(validateNick(n).ok, true, n);
  assert.equal(validateNick('ErenErenErenEren1').ok, false, '17 karakter');
  assert.equal(validateNick('Eren<b>').ok, false);
  assert.equal(validateNick('  Eren    Can ').nick, 'Eren Can');
});

test('takma ad: spam ve bağlantı süzgeci', () => {
  for (const n of ['12345', 'aaaaaa', 'Erennnnn', 'abababab', 'www.site.com', 'discord gg', 'admin']) {
    assert.equal(validateNick(n).ok, false, n);
  }
});

test('takma ad: küfür süzgeci yakalar ama masum adları geçirir', () => {
  for (const n of ['amk', 'orospu', 'SİKTİR', 's1kt1r', 'o.r.o.s.p.u', 'Piç Kurusu', 'fuck you', 'yavşak']) {
    assert.equal(isProfane(n), true, n);
  }
  for (const n of ['Işık', 'Sıkıntı', 'Götze', 'Namık', 'Hassan', 'Kasımpaşa', 'Amine', 'Sikkim']) {
    assert.equal(isProfane(n), false, n);
  }
});

test('takma ad: aynı ad karşılaştırması ve öneri', () => {
  assert.equal(sameNick('Eren', 'EREN'), true);
  assert.equal(sameNick('Şahin', 'sahin'), true);
  assert.equal(sameNick('Eren', 'Eren_'), true);
  assert.equal(sameNick('Eren', 'Erenn'), false);
  assert.equal(suggestNick('Eren', ['Eren']), 'Eren123');
  assert.equal(suggestNick('Eren', ['Eren', 'Eren123']), 'Eren2');
  assert.ok([...suggestNick('Abdurrahmanxyzq', ['Abdurrahmanxyzq'])].length <= 16);
});

/* ───────── oda kodu */

test('oda kodu: 5 karakter, Türkçe harf yok, çakışınca 6', () => {
  for (let i = 0; i < 300; i++) {
    const c = makeCode(() => false);
    assert.equal(c.length, 5);
    assert.ok([...c].every((ch) => CODE_ALPHABET.includes(ch)), c);
  }
  assert.equal(makeCode((c) => c.length === 5).length, 6);
  assert.ok(!/[ÇĞİÖŞÜ01OI]/.test(CODE_ALPHABET));
});

test('oda kodu: büyük/küçük harf ve yazım farkları', () => {
  assert.equal(normalizeCode('7k4p9'), '7K4P9');
  assert.equal(normalizeCode(' a8f2x '), 'A8F2X');
  assert.equal(normalizeCode('q92-lm'), 'Q92LM');
  assert.equal(normalizeCode('qı2lm'), 'QI2LM');
  assert.equal(normalizeCode('ab'), null);
  assert.equal(normalizeCode('1234567'), null);
  assert.equal(normalizeCode('ŞŞŞŞŞ'), null);
});

/* ───────── metin */

test('Türkçe katlama ve bulunma eki', () => {
  assert.equal(fold('İSTANBUL Şükrü'), 'istanbul sukru');
  assert.equal(fold('IŞIK'), 'isik');
  const cases = {
    'Real Madrid': "Real Madrid'de", Beşiktaş: "Beşiktaş'ta", Galatasaray: "Galatasaray'da", Fenerbahçe: "Fenerbahçe'de",
    PSG: "PSG'de", 'Schalke 04': "Schalke 04'te", Juventus: "Juventus'ta", 'Serie A': "Serie A'da", 'Ligue 1': "Ligue 1'de",
    Liverpool: "Liverpool'da", MLS: "MLS'de", 'Premier Lig': "Premier Lig'de", Ajax: "Ajax'ta",
  };
  for (const [k, v] of Object.entries(cases)) assert.equal(locative(k), v);
});

/* ───────── veritabanı ve ızgara */

test('veritabanı: sayım ile cevap listesi tutarlı, arama Türkçe katlıyor', () => {
  const [a, b] = [db.catByKey.get('club:aas'), db.catByKey.get('nat:br')];
  assert.equal(db.answers(a, b, 100000).length, db.count(a, b));
  assert.ok(db.answers(a, b, 5).every((p) => db.matches(p, a) && db.matches(p, b)));
  assert.ok(db.search('yilmaz').length > 0 && db.search('yilmaz').every((x) => /Yılmaz/.test(x.name)));
  assert.ok(db.search('sahin').some((x) => x.name.includes('Şahin')));
  assert.deepEqual(db.search('a'), []);
  assert.equal(db.failText(db.catByKey.get('nat:br')), 'Brezilya uyruklu değil');
});

test('veritabanı: kupa, menajer ve joker kategorileri', () => {
  const cup = db.catByKey.get('cup:ucl');
  const mgr = db.catByKey.get('mgr:QM1');
  const wild = db.catByKey.get('wild:y2000');
  assert.ok(cup && mgr && wild);
  assert.ok(db.count(cup, cup) > 0 && db.count(mgr, mgr) > 0 && db.count(wild, wild) > 0);
  assert.ok(db.answers(wild, wild, 1000).every((p) => p.by >= 2000));
  assert.equal(db.failText(cup), 'Şampiyonlar Ligi kazanmadı');
  assert.equal(db.failText(mgr), 'Fatih Örnek ile çalışmadı');
  assert.equal(db.publicCat(mgr).desc, 'Fatih Örnek ile çalışmış');
  assert.equal(db.publicCat(cup).short, 'ŞL');
  // Başlıklar ne istendiğini açıkça söyler
  assert.deepEqual(db.publicCat(mgr).head, ['Fatih Örnek', 'ile çalıştı']);
  assert.deepEqual(db.publicCat(cup).head, ['Şampiyonlar Ligi', 'kazandı']);
  assert.deepEqual(db.publicCat(db.catByKey.get('lg:l1')).head, ["Örnek Lig'de", 'oynadı']);
  assert.deepEqual(db.publicCat(db.catByKey.get('nat:br')).head, ['Brezilya', 'uyruklu']);
  assert.deepEqual(db.publicCat(db.catByKey.get('club:aas')).head, ['Aslanspor', '']);
});

test('veritabanı: Türkiye jokerleri ve oyuncu kartı', () => {
  const abroad = db.catByKey.get('wild:trabroad');
  assert.ok(abroad && db.catByKey.get('wild:derby') && db.catByKey.get('wild:trforeign'));
  assert.deepEqual(db.publicCat(abroad).head, ['Yurt dışında oynamış', 'Türk']);
  const tr = db.catByKey.get('nat:tr').idx;
  const trClubs = db.cats.filter((c) => c.type === 'club' && c.nation === 'tr').map((c) => c.idx);
  const list = db.answers(abroad, abroad, 10000);
  assert.ok(list.length > 0);
  assert.ok(list.every((p) => p.nats.includes(tr) && p.clubs.some((ci) => !trClubs.includes(ci))));
  const card = db.card(list[0].i);
  assert.equal(card.name, list[0].name);
  assert.ok(card.clubs.length >= 1 && card.clubs.every((c) => c.name && c.colors));
  assert.ok(card.nats.some((n) => n.name === 'Türkiye'));
  assert.ok(card.wild.includes('Yurt dışında oynamış Türk'));
  assert.equal(db.card(10 ** 9), null);
});

test('ızgara: her modda çözülebilir, bariz hücre yok, tür dağılımı dengeli', () => {
  const types = new Set();
  for (const [mode, size] of [['klasik', 3], ['klasik', 4], ['hizli', 3], ['uzman', 3], ['uzman', 4]]) {
    for (let k = 0; k < 20; k++) {
      const { rows, cols } = makeGrid(db, mode, size);
      assert.equal(rows.length, size);
      assert.equal(cols.length, size);
      const all = [...rows, ...cols];
      assert.equal(new Set(all.map((c) => c.key)).size, size * 2, 'tekrar eden başlık');
      // "full takım" olmasın: başlıkların yarısından azı kulüp, ama her eksende en az bir kulüp
      const clubs = all.filter((c) => c.type === 'club').length;
      assert.ok(clubs >= 2 && clubs <= size + 1, `${mode}: kulüp dağılımı (${clubs}/${size * 2})`);
      assert.ok(rows.some((r) => r.type === 'club'), `${mode}: satırlarda kulüp yok`);
      assert.ok(cols.some((c) => c.type === 'club'), `${mode}: sütunlarda kulüp yok`);
      if (mode !== 'uzman') assert.ok(all.some((c) => c.type === 'nat'), `${mode}: ülke başlığı yok`);
      const known = db.knownLimit(MODES[mode].knownSl);
      for (const r of rows) {
        for (const c of cols) {
          types.add(r.type);
          types.add(c.type);
          assert.ok(db.count(r, c, known) >= MODES[mode].minAnswers, `${mode} ${r.name}×${c.name}`);
          const [club, nat] = r.type === 'club' && c.type === 'nat' ? [r, c] : c.type === 'club' && r.type === 'nat' ? [c, r] : [null, null];
          if (club) assert.notEqual(club.nation, nat.natKey, 'kulüp × kendi ülkesi');
        }
      }
    }
  }
  for (const t of ['club', 'nat', 'cup', 'mgr', 'wild', 'ht']) assert.ok(types.has(t), 'başlıklarda tür yok: ' + t);
});

test('veritabanı: boy başlıkları eşiği tutar, boyu bilinmeyen cevap olmaz', () => {
  const over = db.catByKey.get('ht:h190');
  const under = db.catByKey.get('ht:h170');
  assert.ok(over && under);
  assert.deepEqual(db.headOf(over), ['1,90 m ve üstü', 'boyunda']);
  assert.equal(db.headOf(under)[0], '1,70 m ve altı');
  const tall = db.answers(over, over, 400);
  assert.ok(tall.length > 10);
  assert.ok(tall.every((p) => p.ht >= 190), 'eşiğin altında cevap');
  assert.ok(db.answers(under, under, 400).every((p) => p.ht > 0 && p.ht <= 170));
  // boyu bilinmeyen futbolcu hiçbir boy başlığına uymaz ve sebebi dürüst yazılır
  const noHt = db.players.find((p) => !p.ht);
  assert.ok(noHt, 'boyu eksik futbolcu yok (fixture)');
  assert.ok(db.cats.filter((c) => c.type === 'ht').every((c) => !db.matches(noHt, c)));
  assert.equal(db.failText(over, noHt), 'boyu verimizde yok');
  assert.equal(db.failText(over, tall[0]), "1,90 m'den kısa");
  assert.equal(db.card(tall[0].i).ht, tall[0].ht);
  assert.equal(db.publicCat(over).cm, 190);
  assert.equal(db.publicCat(over).over, true);
});

test('ızgara: bedava hücreler engellenir — özel şart kendi kupasıyla eşleşmez', () => {
  const wild = (k) => ({ type: 'wild', wildKey: k, key: 'wild:' + k });
  const cup = (k) => ({ type: 'cup', cupKey: k, key: 'cup:' + k });
  const lg = (k) => ({ type: 'lg', lgKey: k, key: 'lg:' + k });
  // "3+ ŞL kazandı × ŞL kazandı" ya da "ŞL finali oynadı × ŞL kazandı" bilgi sormaz
  for (const [w, c] of [['ucl3', 'ucl'], ['uclfinal', 'ucl'], ['treble', 'ucl'], ['uclwc', 'ucl'], ['uclwc', 'wc'],
    ['wcfinal', 'wc'], ['lt3esp', 'esp'], ['lt3eng', 'eng'], ['lt3ita', 'ita'], ['lt3ger', 'ger'], ['lt3tr1', 'tr1']]) {
    assert.ok(trivial(wild(w), cup(c)), `${w} × ${c} bariz sayılmadı`);
    assert.ok(trivial(cup(c), wild(w)), `${c} × ${w} (ters sıra) bariz sayılmadı`);
  }
  // finalde gol atmak kupayı getirmez; başka kupalarla da çakışma yok
  for (const [w, c] of [['uclfinalgoal', 'ucl'], ['wcfinalgoal', 'wc'], ['ucl3', 'esp'], ['treble', 'wc'], ['big3', 'ucl']]) {
    assert.ok(!trivial(wild(w), cup(c)), `${w} × ${c} boşuna bariz sayıldı`);
  }
  assert.ok(trivial(lg('eng'), cup('eng')) && !trivial(lg('eng'), cup('esp')));
});

test('ızgara: kapatılan kriter türleri çıkmaz, hepsi kapalıyken yalnız kulüp kalır', () => {
  for (let k = 0; k < 20; k++) {
    const only = makeGrid(db, 'klasik', 3, { cats: ['nat'] });
    for (const c of [...only.rows, ...only.cols]) assert.ok(c.type === 'club' || c.type === 'nat', 'kapalı tür: ' + c.type);
    const ht = makeGrid(db, 'klasik', 3, { cats: ['ht'] });
    assert.ok([...ht.rows, ...ht.cols].some((c) => c.type === 'ht'), 'yalnız boy açıkken boy başlığı yok');
    const bare = makeGrid(db, 'klasik', 3, { cats: [] });
    for (const c of [...bare.rows, ...bare.cols]) assert.equal(c.type, 'club');
  }
});

test('ızgara: tür içinde eşit şans — tek bir kulüp başlıkları kapatmaz', () => {
  const freq = new Map();
  const N = 240;
  for (let i = 0; i < N; i++) for (const c of Object.values(makeGrid(db, 'klasik', 3)).flat()) {
    if (c.type === 'club') freq.set(c.key, (freq.get(c.key) || 0) + 1);
  }
  const clubs = db.cats.filter((c) => c.type === 'club' && c.tier === 'k');
  for (const c of clubs) assert.ok(freq.get(c.key) > 0, 'hiç çıkmayan kulüp: ' + c.name);
  const hits = [...freq.values()].sort((a, b) => a - b);
  assert.ok(hits.at(-1) <= hits[0] * 4, `kulüp dağılımı çok çarpık: ${JSON.stringify([...freq])}`);
});

test('arama: benzer isimlerde en tanınmış üstte, tam kelime kelime başından önce gelir', () => {
  const sl = (x) => db.players[x.id].sl;
  for (const q of ['yilmaz', 'demir', 'silva']) {
    const hits = db.search(q, 8);
    assert.ok(hits.length > 1, q);
    // sorgu tam bir kelimeyse hepsi aynı kademede — sıralama tanınmışlıktan aşağı olmalı
    for (let i = 1; i < hits.length; i++) assert.ok(sl(hits[i - 1]) >= sl(hits[i]), `${q}: ${hits[i - 1].name} < ${hits[i].name}`);
  }
  // "kaya" tam kelimesi, "kay" kelime başı: tam eşleşenler listenin başında durur
  const pre = db.search('kay', 8);
  const exact = pre.filter((x) => /(^|\s)Kaya(\s|$)/.test(x.name));
  if (exact.length) assert.equal(pre.indexOf(exact[0]), 0, 'tam kelime eşleşmesi üstte değil');
});

/* ───────── maç motoru */

function newGame(mode = 'klasik', n = 2, turnTime = 30, win, opts = {}) {
  const players = ['A', 'B', 'C', 'D'].slice(0, n).map((pid, i) => ({ pid, nick: pid, color: ['blue', 'red', 'green', 'yellow'][i], bot: false }));
  const g = new Game({ db, mode, turnTime, win, players, grid: makeGrid(db, mode, gameShape(mode, n, win).size), rng: () => 0.1, ...opts });
  g.start();
  return g;
}
const answerFor = (g, cell) => {
  const [r, c] = g.catsOf(cell);
  return db.answers(r, c, 50, g.used)[0];
};
const wrongFor = (g, cell) => {
  const [r] = g.catsOf(cell);
  return db.players.find((p) => !db.matches(p, r) && !g.used.has(p.i));
};
/** Oyuncu hedef hücreleri sırayla kapar, diğerleri pas geçer. */
function playFor(g, pid, targets) {
  const todo = [...targets];
  while (!g.over && todo.length) {
    if (g.turn.pid === pid) {
      const cell = todo.shift();
      g.answer(pid, cell, answerFor(g, cell).i);
    } else g.pass(g.turn.pid);
  }
}
/** İlk satırda iki sütuna birden uyan bir futbolcu (tekrar kullanım testi için). */
function sharedPlayer(g) {
  for (let c1 = 0; c1 < g.size; c1++) {
    for (let c2 = c1 + 1; c2 < g.size; c2++) {
      const p = db.players.find((x) => db.matches(x, g.rows[0]) && db.matches(x, g.cols[c1]) && db.matches(x, g.cols[c2]));
      if (p) return [c1, c2, p];
    }
  }
  return null;
}

test('maç şekli: oyuncu sayısı, mod ve kazanma kuralına göre', () => {
  assert.deepEqual(gameShape('klasik', 2), { size: 3, maxTurns: 16, lineWin: true, pointWin: false, steal: false });
  assert.equal(gameShape('klasik', 2, 'points').lineWin, false, 'nadirlik puanında 3leme aranmaz');
  assert.equal(gameShape('klasik', 2, 'points').pointWin, true);
  assert.equal(gameShape('klasik', 3).size, 4);
  assert.equal(gameShape('klasik', 3, 'line3').lineWin, true);
  assert.equal(gameShape('klasik', 3, 'most').lineWin, false);
  assert.equal(gameShape('klasik', 4).size, 5);
  assert.equal(gameShape('klasik', 4).maxTurns, 40);
  assert.equal(gameShape('hizli', 4).size, 3);
  assert.equal(gameShape('uzman', 2).steal, true);
  assert.equal(linesFor(3, 3).length, 8);
  assert.equal(linesFor(4, 3).length, 24);
});

test('maç: doğru cevap hücreyi boyar, yanlış sırayı geçirir, kullanılan futbolcu reddedilir', () => {
  const g = newGame();
  const first = g.turn.pid;
  const second = g.order.find((p) => p !== first);
  assert.equal(g.answer(second, 0, 0).error, 'Sıra sende değil.');
  const p = answerFor(g, 0);
  assert.deepEqual(g.answer(first, 0, p.i), { ok: true, correct: true });
  assert.equal(g.cells[0].owner, first);
  assert.equal(g.turn.pid, second);
  assert.match(g.answer(second, 1, p.i).error, /zaten kullanıldı/);
  assert.equal(g.turn.pid, second, 'kullanılmış futbolcu sırayı yakmaz');
  assert.equal(g.answer(second, 0, answerFor(g, 0).i).error, 'Bu hücre dolu.');
  const w = g.answer(second, 1, wrongFor(g, 1).i);
  assert.equal(w.correct, false);
  assert.ok(w.reasons.length >= 1);
  assert.equal(g.turn.pid, first);
  g.dispose();
});

test('maç: 2 kişide yan yana üç hücre kazanır', () => {
  const g = newGame();
  const a = g.turn.pid;
  playFor(g, a, [0, 1, 2]);
  assert.equal(g.over, true);
  assert.equal(g.result.reason, 'line');
  assert.deepEqual(g.result.winners, [a]);
  assert.deepEqual(g.result.winLine, [0, 1, 2]);
  assert.equal(g.result.standings[0].pid, a);
  assert.ok(g.result.answers.every((x) => Array.isArray(x.alts) && x.total >= 1));
  assert.ok(g.result.answers.every((x) => x.alts.every((alt) => Number.isInteger(alt.id) && alt.name)));
  g.dispose();
});

test("maç: 3 kişide 3'leme — 4×4'te yan yana 3 hücre (yatay ve çapraz) kazanır", () => {
  for (const cells of [[5, 6, 7], [0, 5, 10], [3, 6, 9]]) {
    const g = newGame('klasik', 3, 30, 'line3');
    assert.equal(g.size, 4);
    const a = g.turn.pid;
    playFor(g, a, cells);
    assert.equal(g.over, true, cells.join(','));
    assert.equal(g.result.reason, 'line');
    assert.deepEqual(g.result.winners, [a]);
    assert.deepEqual([...g.result.winLine].sort((x, y) => x - y), cells);
    g.dispose();
  }
});

test("maç: 'en çok hücre' kuralında üçlü dizi maçı bitirmez", () => {
  const g = newGame('klasik', 3, 30, 'most');
  const a = g.turn.pid;
  playFor(g, a, [0, 1, 2]);
  assert.equal(g.over, false);
  while (!g.over) g.pass(g.turn.pid);
  assert.equal(g.result.reason, 'turns');
  assert.deepEqual(g.result.winners, [a]);
  g.dispose();
});

test('maç: aynı anda modu — sıra yok, ilk doğru bilen kapar, yanlışa 3 sn ceza, süre bitince üçleyen yoksa berabere', async () => {
  const g = newGame('klasik', 2, 30, undefined, { style: 'race', matchTime: 0.3 });
  const [a, b] = g.order;
  assert.equal(g.turn, null);
  assert.ok(g.deadline > Date.now());
  assert.equal(g.answer(b, 0, answerFor(g, 0).i).correct, true, 'sırası olmayan da cevap verebilir');
  assert.equal(g.answer(a, 0, answerFor(g, 0).i).error, 'Bu hücre dolu.');
  const w = g.answer(a, 1, wrongFor(g, 1).i);
  assert.equal(w.correct, false);
  assert.equal(w.penalty, 3);
  assert.match(g.answer(a, 2, answerFor(g, 2).i).error, /ceza/);
  assert.equal(g.pass(a).ok, false);
  await sleep(400);
  assert.equal(g.over, true);
  assert.equal(g.result.reason, 'time');
  // 2 kişide kural 3'leme: üçleyen yoksa hücre sayısına bakılmaz, maç berabere biter
  assert.deepEqual(g.result.winners, []);
  assert.equal(g.result.draw, true);
  assert.equal(g.cellsOf(b), 1);
  g.dispose();
});

test('maç: "aynı futbolcu" ayarı — kapalıyken reddedilir, açıkken başka hücrede kabul edilir', () => {
  for (const reuse of [false, true]) {
    let g = null;
    let found = null;
    for (let k = 0; k < 40 && !found; k++) {
      g?.dispose();
      g = newGame('klasik', 2, 30, undefined, { reuse });
      found = sharedPlayer(g);
    }
    assert.ok(found, 'iki hücreye uyan futbolcu bulunamadı');
    const [c1, c2, p] = found;
    const a = g.turn.pid;
    const b = g.order.find((x) => x !== a);
    assert.equal(g.answer(a, c1, p.i).correct, true);
    const r = g.answer(b, c2, p.i);
    if (reuse) assert.equal(r.correct, true, 'tekrar kullanım açık');
    else assert.match(r.error, /zaten kullanıldı/);
    g.dispose();
  }
});

test('maç: ipucu — maç başına bir kez, sırayı yakmaz, kapalıysa verilmez', () => {
  const g = newGame('klasik', 2, 30, undefined, { hints: true });
  const a = g.turn.pid;
  const r = g.hint(a, 0);
  assert.equal(r.ok, true);
  assert.ok(Array.isArray(r.hint.nats) && Array.isArray(r.hint.pos), 'ipucu: uyruk ve mevki listesi');
  assert.ok(r.hint.age === null || r.hint.age > 0, 'ipucu: yaş');
  assert.equal(g.hint(a, 0).error, 'İpucu hakkını bu maçta kullandın.');
  assert.equal(g.turn.pid, a, 'ipucu sırayı yakmaz');
  assert.equal(g.log.at(-1).kind, 'hint');
  g.dispose();
  const off = newGame('klasik', 2, 30, undefined, { hints: false });
  assert.equal(off.hint(off.turn.pid, 0).error, 'Bu odada ipucu kapalı.');
  off.dispose();
});

test('maç: nadirlik puanı — az bilinen cevap çok puan, kazanan puana göre', () => {
  const g = newGame('klasik', 2, 30, 'points');
  assert.equal(g.pointWin, true);
  assert.equal(g.lineWin, false, 'nadirlik puanında üçleme aranmaz');
  const a = g.turn.pid;
  const b = g.order.find((x) => x !== a);
  const pick = (cell, last) => {
    const [r, c] = g.catsOf(cell);
    const list = db.answers(r, c, 999, g.used);
    return last ? list.at(-1) : list[0];
  };
  assert.equal(g.answer(a, 0, pick(0, true).i).correct, true); // en az tanınmış cevap
  assert.equal(g.answer(b, 1, pick(1, false).i).correct, true); // en tanınmış cevap
  const pts = (pid) => g.players.get(pid).stats.points;
  assert.ok(pts(a) > pts(b), `nadir cevap daha çok puan: ${pts(a)} > ${pts(b)}`);
  assert.ok(pts(b) >= 10 && pts(a) <= 100);
  while (!g.over) g.pass(g.turn.pid);
  assert.deepEqual(g.result.winners, [a], 'hücre sayısı eşitken puan kazandırır');
  g.dispose();
});

test('maç: hamle sınırı dolunca en çok hücre kapan kazanır', () => {
  const g = newGame('klasik', 3);
  const first = g.turn.pid;
  g.answer(first, 5, answerFor(g, 5).i);
  while (!g.over) g.pass(g.turn.pid);
  assert.equal(g.result.reason, 'turns');
  assert.equal(g.turnNo, g.maxTurns);
  assert.deepEqual(g.result.winners, [first]);
  g.dispose();
});

test('maç: süre dolunca sıra geçer', async () => {
  const g = newGame('klasik', 2, 0.06);
  const first = g.turn.pid;
  await sleep(120);
  assert.notEqual(g.turn.pid, first);
  assert.equal(g.log.at(-1).kind, 'timeout');
  g.dispose();
});

test('maç: rakip ayrılırsa kalan kazanır', () => {
  const g = newGame();
  const a = g.turn.pid;
  const b = g.order.find((p) => p !== a);
  g.leave(b);
  assert.equal(g.over, true);
  assert.equal(g.result.reason, 'forfeit');
  assert.deepEqual(g.result.winners, [a]);
  g.dispose();
});

test('maç: Uzman modda hücre çalınır ve kilitlenir', () => {
  const g = newGame('uzman');
  const a = g.turn.pid;
  const b = g.order.find((p) => p !== a);
  g.answer(a, 4, answerFor(g, 4).i);
  const steal = g.answer(b, 4, answerFor(g, 4).i);
  assert.equal(steal.correct, true);
  assert.equal(g.cells[4].owner, b);
  assert.equal(g.cells[4].locked, true);
  assert.equal(g.answer(a, 4, answerFor(g, 4)?.i ?? 0).error, 'Bu hücre kilitli, çalınamaz.');
  g.dispose();
});

test('tahmin düellosu: adil puanlama ve oyun akışı', () => {
  const q = { actual: 180, scale: 16, min: 155, max: 210 };
  const scored = scoreGuesses(q, [
    { pid: 'p1', guess: 180 },
    { pid: 'p2', guess: 182 },
    { pid: 'p3', guess: 205 },
    { pid: 'p4', guess: null },
  ]);
  assert.equal(scored[0].pts, 150); // 100 yakınlık + 30 tam isabet + 20 en yakın
  assert.equal(scored[1].pts, 98);  // round(100*(1-2/16))=88 + 10 ikinci en yakın
  assert.equal(scored[2].pts, 0);
  assert.equal(scored[3].pts, 0);

  assert.ok(duelPool(db).length > 0);
  const d = new DuelGame({
    db,
    players: [
      { pid: 'a', nick: 'A', color: 'blue' },
      { pid: 'b', nick: 'B', color: 'red' },
    ],
  });
  try {
    d.start();
    assert.equal(d.phase, 'guess');
    const q0 = d.questions[0];
    assert.equal(d.answer('a', 0, q0.actual).ok, true);
    assert.match(d.answer('a', 0, q0.actual).error, /zaten tahmin/);
    const altGuess = q0.actual + 1 <= q0.max ? q0.actual + 1 : q0.actual - 1;
    assert.equal(d.answer('b', 0, altGuess).ok, true);
    assert.equal(d.phase, 'reveal');
    assert.ok(d.players.get('a').points > d.players.get('b').points);
  } finally {
    d.dispose();
  }
});

test('maç: en nadir cevap, 2v2 takım modu ve ani ölüm', () => {
  // 2v2 takım modu: ilk 2 oyuncu Mavi (A), son 2 Kırmızı (B)
  const grid = makeGrid(db, 'klasik', 5, { rng: () => 0.3 });
  const tGame = new Game({
    db, mode: 'klasik', teams: true, grid,
    players: [
      { pid: 'a1', nick: 'A1', color: 'blue' },
      { pid: 'a2', nick: 'A2', color: 'red' },
      { pid: 'b1', nick: 'B1', color: 'green' },
      { pid: 'b2', nick: 'B2', color: 'yellow' },
    ],
  });
  tGame.start();
  assert.equal(tGame.teamMode, true);
  assert.equal(tGame.players.get('a2').color, 'blue');
  assert.equal(tGame.players.get('b1').color, 'red');
  tGame.end('turns');
  tGame.dispose();

  // Ani ölüm + en nadir cevap: 3 kişide 1, 2, 3 gibi tek lider varsa ani ölüm oynanmaz, 3 bilen kazanır
  const gSingle = new Game({
    db, mode: 'klasik', suddenDeath: true,
    grid: makeGrid(db, 'klasik', 4, { rng: () => 0.2 }),
    players: [
      { pid: 'p1', nick: 'P1', color: 'blue' },
      { pid: 'p2', nick: 'P2', color: 'red' },
      { pid: 'p3', nick: 'P3', color: 'green' },
    ],
  });
  gSingle.start();
  gSingle.cells[0].owner = 'p3';
  gSingle.end('turns');
  assert.equal(gSingle.over, true);
  assert.equal(gSingle.sd, null);
  assert.deepEqual(gSingle.result.winners, ['p3']);
  gSingle.dispose();

  // 3 kişide 4,5,5 (veya 1,2,2) gibi en çok bilenler eşitse YALNIZCA onlar ani ölüm oynar;
  // kimse bilemezse de yine en çok bilenler kazanır
  const gTie = new Game({
    db, mode: 'klasik', suddenDeath: true,
    grid: makeGrid(db, 'klasik', 4, { rng: () => 0.2 }),
    players: [
      { pid: 'p1', nick: 'P1', color: 'blue' },
      { pid: 'p2', nick: 'P2', color: 'red' },
      { pid: 'p3', nick: 'P3', color: 'green' },
    ],
  });
  gTie.start();
  gTie.cells[0].owner = 'p1';
  gTie.cells[1].owner = 'p2';
  gTie.cells[2].owner = 'p2';
  gTie.cells[3].owner = 'p3';
  gTie.cells[4].owner = 'p3';
  gTie.end('turns');
  assert.equal(gTie.over, false);
  assert.deepEqual(gTie.sd.contenders.sort(), ['p2', 'p3']);
  gTie.end('sudden_timeout');
  assert.equal(gTie.over, true);
  assert.deepEqual(gTie.result.winners.sort(), ['p2', 'p3']);
  gTie.dispose();

  // 2 kişide eşitlikte ani ölüm hücresi bilinince kazanan belirlenir + en nadir cevap
  const g2 = new Game({
    db, mode: 'hizli', suddenDeath: true,
    grid: makeGrid(db, 'hizli', 3, { rng: () => 0.2 }),
    players: [
      { pid: 'p1', nick: 'P1', color: 'blue' },
      { pid: 'p2', nick: 'P2', color: 'red' },
    ],
  });
  g2.start();
  const c0 = answerFor(g2, 0);
  g2.answer(g2.turn.pid, 0, c0.i);
  const c1 = answerFor(g2, 1);
  g2.answer(g2.turn.pid, 1, c1.i);
  g2.end('turns'); // 1-1 eşit -> ani ölüme geçer
  assert.equal(g2.over, false);
  assert.ok(g2.sd && Number.isInteger(g2.sd.cell));
  const sdAns = answerFor(g2, g2.sd.cell);
  g2.answer('p2', g2.sd.cell, sdAns.i);
  assert.equal(g2.over, true);
  assert.equal(g2.result.reason, 'sudden');
  assert.deepEqual(g2.result.winners, ['p2']);
  assert.ok(g2.result.rarest && g2.result.rarest.name);
  g2.dispose();
});

test('kim bu: gizli soru kotası, kişisel ipucu, sınırsız tahmin ve doğruda kazanma', () => {
  assert.ok(buildClueBank(db).length >= 20);
  const k = new KimBuGame({
    db, rounds: 1, quota: 6,
    players: [
      { pid: 'p1', nick: 'P1', color: 'blue' },
      { pid: 'p2', nick: 'P2', color: 'red' },
    ],
  });
  try {
    k.start();
    assert.equal(k.phase, 'play');
    const first = k.turn.pid;
    const second = k.order.find((x) => x !== first);

    // İlk oyuncu soru sorar → kotası 5'e düşer, yalnız kendi snapshot'ında görünür, sıra geçer
    const s = k.select(first, 0);
    assert.equal(s.ok, true);
    assert.equal(k.snapshot(first).myQuotaLeft, 5);
    assert.equal(k.snapshot(first).myAsked.length, 1);
    assert.equal(k.snapshot(second).myAsked.length, 0);
    assert.equal(k.snapshot(second).myQuotaLeft, 6);
    assert.equal(k.turn.pid, second);

    // İkinci oyuncu yanlış tahmin yapar → elenmez, sıra ilk oyuncuya geçer, sonraki turda yine oynayabilir
    const wrongCand = k.pool.find((p) => p.i !== k.target.i);
    const w = k.answer(second, 0, wrongCand.i);
    assert.equal(w.ok, true);
    assert.equal(w.correct, false);
    assert.equal(k.turn.pid, first);

    // İlk oyuncu 2. soruyu sorar → sıra ikinciye geçer
    assert.equal(k.select(first, 1).ok, true);
    assert.equal(k.turn.pid, second);

    // İlk oyuncu 3. soruyu (6 hakta yarı kota) ve 4. soruyu (son 2 hak) sorunca kendi kilit ipuçları açılır (baş harf açılmaz)
    const wrongCand2 = k.pool.find((p) => p.i !== k.target.i && p.i !== wrongCand.i);
    assert.equal(k.answer(second, 0, wrongCand2.i).ok, true);
    assert.equal(k.select(first, 2).ok, true);
    assert.equal(k.snapshot(first).myHints.length, 1);
    assert.equal(k.snapshot(second).myHints.length, 0);

    const wrongCand3 = k.pool.find((p) => p.i !== k.target.i && p.i !== wrongCand.i && p.i !== wrongCand2.i);
    assert.equal(k.answer(second, 0, wrongCand3.i).ok, true);
    assert.equal(k.select(first, 3).ok, true);
    assert.equal(k.snapshot(first).myHints.length, 2);
    assert.equal(k.snapshot(second).myHints.length, 0);

    const wrongCand4 = k.pool.find((p) => p.i !== k.target.i && p.i !== wrongCand.i && p.i !== wrongCand2.i && p.i !== wrongCand3.i);
    assert.equal(k.answer(second, 0, wrongCand4.i).ok, true);
    assert.equal(k.select(first, 4).ok, true);
    assert.equal(k.snapshot(first).myHints.length, 2); // 3. aşama yok, hâlâ 2 ipucu!

    const wrongCand5 = k.pool.find((p) => p.i !== k.target.i && p.i !== wrongCand.i && p.i !== wrongCand2.i && p.i !== wrongCand3.i && p.i !== wrongCand4.i);
    assert.equal(k.answer(second, 0, wrongCand5.i).ok, true);
    assert.equal(k.select(first, 5).ok, true);
    assert.equal(k.snapshot(first).myHints.length, 2); // kota bitince de 2 ipucu!

    // İkinci oyuncu bu kez doğru tahmin yapar → raundu kazanır (soru sormadığı için tam 130 puan)
    const win = k.answer(second, 0, k.target.i);
    assert.equal(win.ok, true);
    assert.equal(win.correct, true);
    assert.equal(win.pts, 130);
    assert.equal(k.phase, 'reveal');
    k.end('done');
    assert.equal(k.over, true);
    assert.deepEqual(k.result.winners, [second]);
  } finally {
    k.dispose();
  }
});

test('adil sıra dönüşü: maçlar ve turlar arasında ilk başlayan oyuncu döner', () => {
  const g0 = newGame('klasik', 2, 30, undefined, { startOffset: 0 });
  const g1 = newGame('klasik', 2, 30, undefined, { startOffset: 1 });
  assert.notEqual(g0.turn.pid, g1.turn.pid);
  g0.dispose();
  g1.dispose();

  const kb = new KimBuGame({
    db, rounds: 3, quota: 6, startOffset: 0,
    players: [
      { pid: 'p1', nick: 'P1', color: 'blue' },
      { pid: 'p2', nick: 'P2', color: 'red' },
    ],
  });
  kb.start();
  assert.equal(kb.turn.pid, 'p1');
  kb.answer('p1', 0, kb.target.i); // 1. turu p1 bitirir -> normalde sonraki tur kimin sırası olursa olsun 2. turu p2 başlatmalı
  kb.startRound();
  assert.equal(kb.turn.pid, 'p2');

  // Turu bitir oyu: 1/2 onayda tur bitmez, 2/2 onayda hedef açılıp reveal'a geçer
  assert.deepEqual(kb.pass('p1'), { ok: true, voted: true, ended: false });
  assert.equal(kb.phase, 'play');
  assert.deepEqual(kb.pass('p2'), { ok: true, voted: true, ended: true });
  assert.equal(kb.phase, 'reveal');
  assert.equal(kb.lastRound.winner, null);
  kb.dispose();
});
