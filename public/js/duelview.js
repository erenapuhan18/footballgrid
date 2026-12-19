/* Tahmin Düellosu ekranı: rastgele tanınmış futbolcu hakkında 5 soruluk yakınlık düellosu. */

import { h, put, toast, modal, playerCard, flag } from './ui.js';

const REASON = {
  done: 'Tüm sorular tamamlandı.',
  forfeit: 'Rakip maçtan ayrıldı.',
};

export function DuelScreen(ctx) {
  const { net, S } = ctx;
  let room = S.room;
  let g = room.game;
  const me = () => S.pid;

  let lastQ = -1;
  let sending = false;
  let raf = 0;

  const player = (pid) => g.players.find((p) => p.pid === pid);

  const qCounter = h('span', { class: 'gturn' });
  const header = h('div', { class: 'gbar' },
    h('button', { class: 'icon-btn', title: 'Maçtan çık', 'aria-label': 'Maçtan çık', on: { click: confirmLeave } }, '✕'),
    h('span', { class: 'gcode' }, 'ODA ', h('b', {}, room.code)),
    h('span', { class: 'gmode' }, 'Tahmin Düellosu'),
    qCounter);

  const board = h('div', { class: 'board' });
  const btxt = h('span', { class: 'btxt' });
  const secs = h('span', { class: 'secs' });
  const fill = h('div', { class: 'tfill' });
  const banner = h('div', { class: 'banner', role: 'status' }, btxt, secs, h('div', { class: 'tbar' }, fill));

  /* ── hedef futbolcu kartı */
  const targetCard = h('div', { class: 'card duel-target' });

  /* ── soru ve tahmin girişi */
  const qPrompt = h('h2', { class: 'duel-prompt' });
  const qRange = h('p', { class: 'hint' });
  const numInput = h('input', {
    class: 'input duel-input', type: 'number', inputmode: 'numeric', placeholder: 'Tahminin…',
  });
  const unitTag = h('span', { class: 'duel-unit' });
  const sendBtn = h('button', { class: 'btn primary', on: { click: submitGuess } }, 'GÖNDER');
  const waitMsg = h('p', { class: 'duel-wait', hidden: true });
  const guessBox = h('div', { class: 'card duel-guess', hidden: true },
    qPrompt, qRange,
    h('div', { class: 'duel-form' }, numInput, unitTag, sendBtn),
    waitMsg);

  numInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitGuess();
    }
  });

  /* ── soru sonu açılış ekranı */
  const revealBox = h('div', { class: 'card duel-reveal', hidden: true });
  const results = h('div', { class: 'results', hidden: true });

  const el = h('section', { class: 'screen game duel' }, header, board, banner, targetCard, guessBox, revealBox, results);

  async function submitGuess() {
    if (sending || g.over || g.phase !== 'guess') return;
    const q = g.question;
    if (!q) return;
    const raw = numInput.value.trim();
    if (!raw) return toast('Bir sayı yaz.', 'error', 1500);
    const val = Number(raw);
    if (!Number.isInteger(val) || val < q.min || val > q.max) {
      return toast(`${q.min} ile ${q.max} arasında bir tam sayı yaz.`, 'error', 2000);
    }
    sending = true;
    try {
      await net.request('game/answer', { cell: q.idx, fid: val });
      numInput.blur();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      sending = false;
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

  async function openTargetCard() {
    try {
      const r = await net.request('player/card', { fid: g.target.id });
      modal(r.card.name, playerCard(r.card));
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  function renderReveal(rev) {
    put(revealBox,
      h('p', { class: 'label' }, rev.prompt),
      h('div', { class: 'duel-actual' }, h('b', {}, String(rev.actual)), ' ', h('span', {}, rev.unit)),
      h('ul', { class: 'duel-rows' }, ...rev.rows.map((r) => {
        const p = player(r.pid);
        return h('li', { class: r.exact ? 'exact' : r.best ? 'best' : '', dataset: { color: p?.color || '' } },
          h('span', { class: 'dot' }),
          h('span', { class: 'nick' }, p?.nick || ''),
          h('span', { class: 'dg' }, r.guess === null ? '—' : `${r.guess} ${rev.unit}`),
          h('span', { class: 'dp' }, r.exact ? `🎯 +${r.pts}` : `+${r.pts}`));
      })));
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
          h('span', { class: 'st' }, `${p.points} puan · ${p.exacts} tam isabet${p.left ? ' · ayrıldı' : ''}`)))),
      rec
        ? h('p', { class: 'elo' }, 'Düello ELO ', h('b', {}, String(rec.stats.elo)), ' ', h('span', { class: rec.delta >= 0 ? 'up' : 'down' }, `${rec.delta >= 0 ? '+' : ''}${rec.delta}`))
        : null,
      h('button', { class: 'btn small ghost', on: { click: openTargetCard } }, `${g.target.name} — Oyuncu Kartını Gör`),
      h('div', { class: 'duel-summary' }, ...(r.history || []).map((item) =>
        h('div', { class: 'duel-sum-item' },
          h('div', { class: 'duel-sum-q' }, item.prompt, h('b', {}, ` ${item.actual} ${item.unit}`)),
          h('div', { class: 'duel-sum-a' }, item.rows.map((x) => `${player(x.pid)?.nick || ''}: ${x.guess ?? '—'} (+${x.pts})`).join(' · '))))),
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
    const submitted = (g.submitted || []).includes(my);

    if (g.qIdx !== lastQ) {
      lastQ = g.qIdx;
      numInput.value = '';
      if (g.phase === 'guess' && !submitted) setTimeout(() => numInput.focus(), 50);
    }

    qCounter.textContent = g.over ? 'MAÇ BİTTİ' : `SORU ${Math.max(1, g.qIdx + 1)}/${g.totalQ}`;

    board.replaceChildren(...g.players.map((p) =>
      h('div', {
        class: `pchip${p.left ? ' left' : ''}${p.online ? '' : ' off'}${p.pid === my ? ' me' : ''}`,
        dataset: { color: p.color },
      },
        h('span', { class: 'dot' }),
        h('span', { class: 'nick' }, p.nick),
        p.bot ? h('span', { class: 'bot', 'aria-label': 'bot' }, '🤖') : null,
        (g.submitted || []).includes(p.pid) && g.phase === 'guess' ? h('span', { class: 'you' }, '✓') : null,
        h('span', { class: 'cnt' }, String(p.points)))));

    banner.dataset.color = meP?.color || '';
    banner.classList.toggle('mine', g.phase === 'guess' && !submitted && !!meP && !meP.left);
    if (g.over) btxt.textContent = 'Tahmin Düellosu bitti.';
    else if (g.phase === 'reveal') btxt.textContent = 'Gerçek değer açıldı! Sıradaki soru geliyor…';
    else if (submitted) btxt.textContent = 'Tahminin gönderildi — diğer oyuncular bekleniyor…';
    else btxt.textContent = 'Tahminini yaz! En yakın olan en çok puanı alır.';

    // Hedef futbolcu
    put(targetCard,
      h('span', { class: 'label' }, 'HEDEF FUTBOLCU'),
      h('div', { class: 'duel-name' }, g.target.name),
      h('div', { class: 'duel-meta' },
        ...(g.target.nats || []).map((n) => h('span', { class: 'duel-tag' }, n.flag ? flag(n.flag, 16) : null, n.name)),
        ...(g.target.pos || []).map((pos) => h('span', { class: 'duel-tag' }, pos))));

    if (g.phase === 'guess' && g.question && !g.over) {
      qPrompt.textContent = g.question.prompt;
      qRange.textContent = `Aralık: ${g.question.min} – ${g.question.max} ${g.question.unit}`;
      numInput.min = String(g.question.min);
      numInput.max = String(g.question.max);
      unitTag.textContent = g.question.unit;
      const canSend = !!meP && !meP.left && !submitted;
      numInput.disabled = !canSend;
      sendBtn.disabled = !canSend;
      waitMsg.hidden = !submitted;
      waitMsg.textContent = 'Tahminin kilitlendi. Diğerleri bekleniyor…';
      guessBox.hidden = false;
      revealBox.hidden = true;
    } else if (g.phase === 'reveal' && g.lastReveal && !g.over) {
      guessBox.hidden = true;
      revealBox.hidden = false;
      renderReveal(g.lastReveal);
    } else {
      guessBox.hidden = true;
      revealBox.hidden = true;
    }

    if (g.over && g.result) renderResults();
    else results.hidden = true;
  }

  function frame() {
    raf = requestAnimationFrame(frame);
    const endsAt = g.over ? null : g.endsAt;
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
    const total = g.phase === 'reveal' ? 4200 : g.questionMs;
    fill.style.transform = `scaleX(${Math.min(1, left / total)})`;
    const label2 = `${Math.ceil(left / 1000)} sn`;
    if (secs._v !== label2) {
      secs._v = label2;
      secs.textContent = label2;
      banner.classList.toggle('urgent', g.phase === 'guess' && left <= 5000);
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
