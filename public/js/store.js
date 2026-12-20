/* Cihazda kalan her şey: geçici kimlik, son takma ad ve hesapsız istatistikler.
   Hiçbir kişisel bilgi yok. İleride hesap sistemine geçilirse `stats` bu arayüzü
   koruyan uzak bir depo ile değiştirilebilir (load/save/record). */

// Aynı tarayıcıda birden çok oyuncu denemek için: ?p=2 → ayrı anahtarlar
const slot = new URLSearchParams(location.search).get('p');
const SUFFIX = slot && /^\d{1,2}$/.test(slot) ? '.' + slot : '';
const K = {
  session: 'fg.session.v1' + SUFFIX,
  profile: 'fg.profile.v1' + SUFFIX,
  stats: 'fg.stats.v1' + SUFFIX,
  duelStats: 'fg.duelStats.v1' + SUFFIX,
  kimbuStats: 'fg.kimbuStats.v1' + SUFFIX,
};

const statsKey = (bucket) => (bucket === 'duel' ? K.duelStats : bucket === 'kimbu' ? K.kimbuStats : K.stats);

function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? null;
  } catch {
    return null;
  }
}
function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* gizli sekme / depolama kapalı: oturum yalnızca bu sayfa açıkken yaşar */
  }
}

const EMPTY = {
  matches: 0, wins: 0, losses: 0, draws: 0, correct: 0, wrong: 0, elo: 1000,
  curStreak: 0, bestStreak: 0, cleanWins: 0, fastestWinMs: null, bestPoints: 0, bestRarity: 0,
  recorded: [],
};

export const store = {
  session: () => read(K.session),
  setSession: (s) => write(K.session, s),

  nick: () => read(K.profile)?.nick || '',
  setNick: (nick) => write(K.profile, { ...(read(K.profile) || {}), nick }),

  stats: (bucket = 'grid') => ({ ...EMPTY, ...(read(statsKey(bucket)) || {}) }),
  resetStats: () => {
    write(K.stats, { ...EMPTY });
    write(K.duelStats, { ...EMPTY });
    write(K.kimbuStats, { ...EMPTY });
  },

  /** Maç sürerken çıkan oyuncu hükmen kaybeder. */
  forfeit(id, bucket = 'grid') {
    const key = statsKey(bucket);
    const s = store.stats(bucket);
    if (s.recorded.includes(id)) return;
    s.matches += 1;
    s.losses += 1;
    s.curStreak = 0;
    s.elo = Math.max(100, s.elo - 12);
    s.recorded = [...s.recorded.slice(-40), id];
    write(key, s);
  },

  /** Maç sonucunu bir kez işler. Döner: { outcome, delta, stats } ya da zaten işlendiyse null. */
  record(id, result, myPid, elos, bucket = 'grid') {
    const key = statsKey(bucket);
    const s = store.stats(bucket);
    if (s.recorded.includes(id)) return null;
    const me = result.standings.find((x) => x.pid === myPid);
    if (!me) return null;
    const won = result.winners.includes(myPid);
    // Kazanan yoksa (3'lemede kimse üçleyemedi) herkes için beraberlik
    const outcome = !result.draw && won ? 'win' : result.draw && (won || !result.winners.length) ? 'draw' : 'loss';

    // Elo: her rakibe karşı sıralamaya göre 1 / 0.5 / 0; çok kişilide K bölünür.
    const opps = result.standings.filter((x) => x.pid !== myPid);
    const k = 32 / Math.max(1, opps.length);
    let delta = 0;
    for (const o of opps) {
      const oe = elos[o.pid] ?? 1000;
      const expected = 1 / (1 + 10 ** ((oe - s.elo) / 400));
      const score = me.rank < o.rank ? 1 : me.rank === o.rank ? 0.5 : 0;
      delta += k * (o.bot ? 0.5 : 1) * (score - expected);
    }
    delta = Math.round(delta);

    s.matches += 1;
    if (outcome === 'win') {
      s.wins += 1;
      s.curStreak = (s.curStreak || 0) + 1;
      s.bestStreak = Math.max(s.bestStreak || 0, s.curStreak);
      if ((me.wrong || 0) === 0 && ((me.correct || 0) > 0 || (me.points || 0) > 0)) s.cleanWins = (s.cleanWins || 0) + 1;
      if (result.durationMs > 0 && (!s.fastestWinMs || result.durationMs < s.fastestWinMs)) s.fastestWinMs = result.durationMs;
    } else if (outcome === 'draw') {
      s.draws += 1;
    } else {
      s.losses += 1;
      s.curStreak = 0;
    }
    if ((me.points || 0) > (s.bestPoints || 0)) s.bestPoints = me.points;
    if (result.rarest && result.rarest.pid === myPid && result.rarest.rarity > (s.bestRarity || 0)) s.bestRarity = result.rarest.rarity;
    s.correct += me.correct || 0;
    s.wrong += me.wrong || 0;
    s.elo = Math.max(100, s.elo + delta);
    s.recorded = [...s.recorded.slice(-40), id];
    write(key, s);
    return { outcome, delta, stats: s };
  },
};
