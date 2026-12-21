/* Kim Bu? (Futbolcu Cluedo) ekranı: soru sorup havuzu daraltma ve gizli yıldızı yakalama. */

import { h, put, toast, modal, playerCard, flag } from './ui.js';

const REASON = {
  done: 'Tüm turlar tamamlandı.',
  forfeit: 'Rakip maçtan ayrıldı.',
};

function debounce(fn, ms) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

export function KimBuScreen(ctx) {
  const { net, S } = ctx;
  let room = S.room;
  let g = room.game;
  const me = () => S.pid;

  let raf = 0;
  let items = [];
  let active = -1;
  let seq = 0;
  let submitting = false;
  let lastRoundNo = 0;
  let lastHintCount = 0;

  const player = (pid) => g.players.find((p) => p.pid === pid);

  const roundLabel = h('span', { class: 'gturn' });
  const header = h('div', { class: 'gbar' },
    h('button', { class: 'icon-btn', title: 'Maçtan çık', 'aria-label': 'Maçtan çık', on: { click: confirmLeave } }, '✕'),
    h('span', { class: 'gcode' }, 'ODA ', h('b', {}, room.code)),
    h('span', { class: 'gmode' }, 'Kim Bu?'),
    roundLabel);

  const board = h('div', { class: 'board' });
  const btxt = h('span', { class: 'btxt' });
  const secs = h('span', { class: 'secs' });
  const fill = h('div', { class: 'tfill' });
  const banner = h('div', { class: 'banner', role: 'status' }, btxt, secs, h('div', { class: 'tbar' }, fill));

  /* ── Bilinenler panosu (yalnızca senin soruların) */
  const quotaBadge = h('span', { class: 'kb-cands' });
  const candBadge = h('span', { class: 'kb-cands' });
  const askedBox = h('div', { class: 'kb-asked' });
  const giveUpBtn = h('button', { class: 'btn small ghost kb-giveup', hidden: true, on: { click: toggleGiveUp } }, '🏳️ Turu bitir');
  const clueBoard = h('div', { class: 'card kb-board' },
    h('div', { class: 'kb-top' }, h('span', { class: 'label' }, 'SENİN İPUÇLARIN'), h('div', { class: 'kb-badges' }, quotaBadge, candBadge)),
    askedBox,
    giveUpBtn);

  /* ── Tur sonu kartı */
  const revealBox = h('div', { class: 'card kb-reveal', hidden: true });

  /* ── Sıra sende paneli: Tahmin Et + Soru Sor */
  const input = h('input', {
    class: 'input', type: 'text', placeholder: 'Gizli futbolcuyu tahmin et…', autocomplete: 'off', autocapitalize: 'words',
    spellcheck: 'false', enterkeyhint: 'search', 'aria-label': 'Futbolcu adı', role: 'combobox',
    'aria-autocomplete': 'list', 'aria-controls': 'kb-sugg', 'aria-expanded': 'false',
  });
  const list = h('ul', { class: 'sugg', id: 'kb-sugg', role: 'listbox' });
  const clueList = h('div', { class: 'kb-groups' });
  const askWrapTitle = h('span', { class: 'label' }, 'VEYA BİR SORU SOR (GİZLİ CEVAP)');
  const askWrap = h('div', { class: 'kb-ask-wrap' }, askWrapTitle, clueList);
  const actionBox = h('div', { class: 'card kb-actions', hidden: true },
    h('div', { class: 'kb-guess-wrap' },
      h('div', { class: 'kb-head' }, h('span', { class: 'label' }, 'YAKALA (TAHMİN ET)'), h('small', { class: 'hint' }, 'Tahmin hakkı sınırsız — yanlışta sıra geçer')),
      input, list),
    askWrap);

  const feed = h('ul', { class: 'feed', 'aria-live': 'polite' });
  const results = h('div', { class: 'results', hidden: true });

  const el = h('section', { class: 'screen game kimbu' }, header, board, banner, clueBoard, revealBox, actionBox, feed, results);

  /* ── Arama */
  const runSearch = debounce(async () => {
    const q = input.value.trim();
    const mine = ++seq;
    if (q.length < 2) return renderSugg([]);
    try {
      const r = await net.request('search', { q });
      if (mine === seq) renderSugg(r.items);
    } catch {
      /* bağlantı yoksa boş */
    }
  }, 110);

  input.addEventListener('input', runSearch);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!items.length) return;
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      paintActive();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const it = items[active] || items[0];
      if (it) submitGuess(it);
    }
  });

  function renderSugg(arr) {
    items = arr;
    active = arr.length ? 0 : -1;
    input.setAttribute('aria-expanded', arr.length ? 'true' : 'false');
    if (!arr.length) {
      if (input.value.trim().length >= 2) list.replaceChildren(h('li', { class: 'none' }, 'Bu isimde futbolcu bulunamadı.'));
      else list.replaceChildren();
      return paintActive();
    }
    list.replaceChildren(...arr.map((it, i) =>
      h('li', { role: 'option', id: `kbs-${i}`, on: { mousedown: (e) => e.preventDefault(), click: () => submitGuess(it) } },
        h('span', { class: 'nm' }, it.name),
        it.alias ? h('span', { class: 'al' }, it.alias) : null,
        it.flag ? h('span', { class: 'sugflag' }, flag(it.flag, 16)) : null)));
    paintActive();
  }

  function paintActive() {
    [...list.children].forEach((li, i) => li.classList.toggle('active', i === active));
  }

  async function askClue(idx) {
    if (submitting || g.over || g.phase !== 'play') return;
    submitting = true;
    try {
      await net.request('game/select', { cell: idx });
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      submitting = false;
    }
  }

  async function submitGuess(it) {
    if (submitting || g.over || g.phase !== 'play') return;
    submitting = true;
    try {
      const r = await net.request('game/answer', { cell: 0, fid: it.id });
      if (r.correct) toast(`🎯 Doğru! ${it.name} (+${r.pts} puan)`, 'ok', 2800);
      else toast(`✗ ${it.name} değildi — sıra geçti`, 'error', 2600);
      input.value = '';
      renderSugg([]);
      input.blur();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      submitting = false;
    }
  }

  async function toggleGiveUp() {
    if (g.over || g.phase !== 'play') return;
    try {
      await net.request('game/pass');
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  async function openCard(fid) {
    try {
      const r = await net.request('player/card', { fid });
      modal(r.card.name, playerCard(r.card));
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  function confirmLeave() {
    if (g.over) return ctx.leave();
    modal('MAÇTAN ÇIK?', h('p', {}, 'Maç sürerken çıkarsan hükmen kaybedersin.'), {
      actions: [
        (close) => h('button', { class: 'btn small', on: { click: close } }, 'VAZGEÇ'),
        (close) => h('button', { class: 'btn primary small', on: { click: () => { close(); ctx.leave({ forfeit: true }); } } }, 'ÇIK'),
      ],
    });
  }

  function feedText(e) {
    switch (e.kind) {
      case 'clue': return `🔍 ${e.nick} bir soru sordu`;
      case 'found': return `🎯 ${e.nick} bildi: ${e.name} (+${e.pts})`;
      case 'miss': return `❌ ${e.nick} tahmin yaptı · tutmadı`;
      case 'giveup': return `🏳️ ${e.nick} turu bitirmeye onay verdi`;
      case 'timeout': return `⏱ ${e.nick}: süre doldu`;
      case 'left': return `🚪 ${e.nick} maçtan ayrıldı`;
      default: return '';
    }
  }

  function renderClues() {
    const groups = new Map();
    for (const c of g.clues || []) {
      if (!groups.has(c.group)) groups.set(c.group, []);
      groups.get(c.group).push(c);
    }
    clueList.replaceChildren(...[...groups.entries()].map(([grp, arr]) =>
      h('div', { class: 'kb-grp' },
        h('span', { class: 'kb-grp-name' }, grp),
        h('div', { class: 'kb-grp-btns' }, ...arr.map((c) =>
          h('button', {
            class: `kb-q${c.asked ? ' asked' : ''}`,
            disabled: c.asked,
            on: { click: () => askClue(c.idx) },
          }, c.q))))));
  }

  function renderResults() {
    const r = g.result;
    const my = me();
    const rec = ctx.recordFor(room);
    const key = `${room.round}|${room.status}|${room.hostPid}|${rec ? rec.delta : '-'}`;
    if (results._key === key) return;
    results._key = key;

    const isHost = room.hostPid === my;
    const won = r.winners.includes(my);
    const winner = r.winners.length === 1 ? r.standings.find((p) => p.pid === r.winners[0]) : null;
    const title = r.draw ? 'Berabere' : won ? 'Kazandın!' : `${winner?.nick ?? ''} kazandı`;
    const row = [];
    if (room.quick) row.push(h('button', { class: 'btn', on: { click: () => ctx.requeue(room.settings.capacity) } }, 'YENİ RAKİP BUL'));
    row.push(h('button', { class: 'btn', on: { click: () => ctx.leave() } }, 'ANA SAYFA'));

    put(results,
      h('div', { class: `rhead${won && !r.draw ? ' win' : ''}` }, h('h2', {}, title), h('p', {}, REASON[r.reason] || '')),
      h('ol', { class: 'standings' }, ...r.standings.map((p) =>
        h('li', { dataset: { color: p.color } },
          h('span', { class: 'rk' }, `${p.rank}.`),
          h('span', { class: 'dot' }),
          h('span', { class: 'nick' }, p.nick, p.pid === my ? ' (sen)' : '', p.bot ? ' 🤖' : ''),
          h('span', { class: 'st' }, `${p.points} puan · ${p.found} isabet${p.left ? ' · ayrıldı' : ''}`)))),
      rec
        ? h('p', { class: 'elo' }, 'Kim Bu ELO ', h('b', {}, String(rec.stats.elo)), ' ', h('span', { class: rec.delta >= 0 ? 'up' : 'down' }, `${rec.delta >= 0 ? '+' : ''}${rec.delta}`))
        : null,
      h('div', { class: 'duel-summary' }, ...(r.history || []).map((item) => {
        const w = item.winner ? player(item.winner)?.nick : null;
        return h('button', { class: 'duel-sum-item kb-sum-btn', on: { click: () => openCard(item.target.id) } },
          h('div', { class: 'duel-sum-q' }, `${item.roundNo}. Tur: `, h('b', {}, item.target.name)),
          h('div', { class: 'duel-sum-a' }, w ? `${w} ${item.askedCount} soruda bildi (+${item.pts} puan)` : 'Kimse bilemedi'));
      })),
      room.status === 'finished'
        ? isHost
          ? h('button', { class: 'btn primary big', on: { click: () => net.request('room/start').catch((e) => toast(e.message, 'error')) } }, 'RÖVANŞ')
          : h('p', { class: 'waiting' }, "Host'un rövanşı başlatması bekleniyor", h('span', { class: 'dots' }, '...'))
        : null,
      h('div', { class: row.length === 2 ? 'row2' : 'row1' }, row));
    results.hidden = false;
  }

  function update(next) {
    room = next;
    g = next.game;
    if (!g) return;
    const my = me();
    const meP = player(my);
    const t = g.turn;
    const playing = !g.over && g.phase === 'play' && !!t && t.pid === my;

    if (g.roundNo !== lastRoundNo) {
      lastRoundNo = g.roundNo;
      lastHintCount = 0;
      input.value = '';
      renderSugg([]);
    }
    const hints = g.myHints || [];
    if (hints.length > lastHintCount) {
      lastHintCount = hints.length;
      toast(`💡 Ekstra ipucu açıldı: ${hints[hints.length - 1].text}`, 'info', 3500);
    }

    roundLabel.textContent = g.over ? 'MAÇ BİTTİ' : `TUR ${g.roundNo}/${g.totalRounds}`;

    board.replaceChildren(...g.order.map(player).filter(Boolean).map((p) =>
      h('div', {
        class: `pchip${!g.over && t?.pid === p.pid ? ' turn' : ''}${p.left ? ' left' : ''}${p.online ? '' : ' off'}${p.pid === my ? ' me' : ''}`,
        dataset: { color: p.color },
      },
        h('span', { class: 'dot' }),
        h('span', { class: 'nick' }, p.nick),
        p.bot ? h('span', { class: 'bot', 'aria-label': 'bot' }, '🤖') : null,
        g.phase === 'play' ? h('span', { class: 'you', title: 'Kalan soru hakkı' }, `🔍${p.quotaLeft}`) : null,
        h('span', { class: 'cnt' }, String(p.points)))));

    const cur = t ? player(t.pid) : null;
    banner.dataset.color = cur?.color || meP?.color || '';
    banner.classList.toggle('mine', playing);
    if (g.over) btxt.textContent = 'Kim Bu? tamamlandı.';
    else if (g.phase === 'reveal') btxt.textContent = 'Tur sonucu açıldı! Yeni yıldız geliyor…';
    else if (playing) btxt.textContent = g.myQuotaLeft > 0 ? 'Sıra sende! Gizli soru sor ya da tahmin yap.' : 'Soru hakkın bitti — sıra sende, tahmin yap!';
    else if (cur) btxt.replaceChildren(h('b', {}, cur.nick), ' soru soruyor veya tahmin yapıyor…');

    quotaBadge.textContent = `Soru hakkın: ${g.myQuotaLeft}/${g.quota}`;
    candBadge.textContent = `Olası: ${g.myCandidatesCount}/${g.poolSize}`;
    if (g.myAsked?.length || hints.length) {
      askedBox.replaceChildren(
        ...hints.map((x) => h('span', { class: 'kb-chip auto' }, '💡 ', x.text)),
        ...(g.myAsked || []).map((a) => h('span', { class: `kb-chip ${a.yes ? 'yes' : 'no'}` }, a.yes ? '✓ ' : '✗ ', a.text)),
      );
    } else {
      askedBox.replaceChildren(h('p', { class: 'hint' }, `Henüz soru sormadın — ${Math.ceil(g.quota / 2)}. soruda mevki/yıl, son 2 hakta uyruk/kulüp ipucu açılır!`));
    }

    const canVote = !g.over && g.phase === 'play' && !!meP && !meP.left;
    giveUpBtn.hidden = !canVote;
    if (canVote) {
      const votes = g.giveUpVotes || [];
      const voted = votes.includes(my);
      const need = g.giveUpNeed || 1;
      giveUpBtn.classList.toggle('voted', voted);
      giveUpBtn.textContent = voted
        ? `🏳️ Onay verdin (${votes.length}/${need}) · İptal et`
        : votes.length
          ? `🏳️ Turu bitir (${votes.length}/${need} onay)`
          : need > 1 ? `🏳️ Bilemedik · Turu bitir (0/${need})` : '🏳️ Bilemedim · Turu bitir';
    }

    if (g.phase === 'reveal' && g.lastRound && !g.over) {
      const lr = g.lastRound;
      const w = lr.winner ? player(lr.winner) : null;
      put(revealBox,
        h('span', { class: 'label' }, `${lr.roundNo}. TUR SONUCU`),
        h('div', { class: 'duel-name' }, lr.target.name),
        h('p', { class: 'hint' }, w ? `🎯 ${w.nick} ${lr.askedCount} soruda bildi (+${lr.pts} puan)` : 'Kimse bilemedi!'),
        h('button', { class: 'btn small ghost', on: { click: () => openCard(lr.target.id) } }, 'Oyuncu Kartını Gör'));
      revealBox.hidden = false;
    } else {
      revealBox.hidden = true;
    }

    if (playing) {
      if (g.myQuotaLeft > 0) {
        askWrapTitle.textContent = `VEYA BİR SORU SOR (${g.myQuotaLeft} HAK KALDI · GİZLİ CEVAP)`;
        renderClues();
        clueList.hidden = false;
      } else {
        askWrapTitle.textContent = 'SORU HAKKIN BİTTİ — YUKARIDAN TAHMİN YAP';
        clueList.hidden = true;
      }
      actionBox.hidden = false;
    } else {
      actionBox.hidden = true;
    }

    const last = (g.log || []).slice(-3).reverse();
    feed.replaceChildren(...last.map((e) => h('li', { dataset: { color: e.color || '' } }, feedText(e))));

    if (g.over && g.result) renderResults();
    else results.hidden = true;
  }

  function frame() {
    raf = requestAnimationFrame(frame);
    const endsAt = g.over ? null : g.phase === 'reveal' ? g.revealEndsAt : g.turn?.endsAt;
    if (!endsAt) {
      if (secs._v !== null) {
        secs._v = null;
        secs.textContent = '';
        fill.style.transform = 'scaleX(0)';
        banner.classList.remove('urgent');
      }
      return;
    }
    const left = Math.max(0, endsAt - net.now());
    const total = g.phase === 'reveal' ? 4500 : g.turnMs;
    fill.style.transform = `scaleX(${Math.min(1, left / total)})`;
    const label2 = `${Math.ceil(left / 1000)} sn`;
    if (secs._v !== label2) {
      secs._v = label2;
      secs.textContent = label2;
      banner.classList.toggle('urgent', g.phase === 'play' && left <= 5000);
    }
  }
  raf = requestAnimationFrame(frame);

  return {
    el,
    update,
    onLog: () => {},
    destroy: () => cancelAnimationFrame(raf),
  };
}
