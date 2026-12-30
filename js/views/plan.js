// Plan za mesec: očekivani prihodi, troškovi i štednja.
import { ico } from '../icons.js?v=20261230201704';
import * as S from '../store.js?v=20261230201704';
import { summarize } from '../calc.js?v=20261230201704';
import { esc, fmt, fmtNum, monthLabel, addMonths, digitsOnly, MONTH_GEN , dayLabel } from '../util.js?v=20261230201704';
import { openSheet, toast, confirmSheet, moneyInput } from '../ui.js?v=20261230201704';
import { isPayable, canPay, paidTx, payItem, PAY_LABELS } from '../pay.js?v=20261230201704';
import { openEntrySheet } from './entry.js?v=20261230201704';
import { moneyNow, bindMoneyNow } from './accounts.js?v=20261230201704';
import { openQuickEntry } from './quick.js?v=20261230201704';
import { monthPhase } from '../calc.js?v=20261230201704';

// Sekcija kao padajući meni: naslov sa zbirom uvek vidljiv; zatvorene sekcije se trajno pamte.
const SEC_KEY = 'budzet_sec_closed';
const closedSecs = () => { try { return new Set(JSON.parse(localStorage.getItem(SEC_KEY) || '["tools"]')); } catch { return new Set(['tools']); } };
function sec(id, title, right, body) {
  return `<details class="sec" data-sec="${id}" ${closedSecs().has(id) ? '' : 'open'}>
    <summary class="section-head sec-head"><h3>${title}</h3><span class="sec-right">${right}<i class="chev sec-chev">›</i></span></summary>
    ${body}
  </details>`;
}

export function renderPlan(el, ctx) {
  const key = ctx.month;
  const sum = summarize(key);
  const plan = sum.plan;
  const prevKey = addMonths(key, -1);
  const left = sum.balancePlan;

  // Dva spiska: prihodi i rashodi. Plaćeno/primljeno ide na dno, prigušeno.
  const isPaid = (p) => canPay(key) && isPayable(p) && !!paidTx(key, p);
  const byAmount = (a, b) => isPaid(a) - isPaid(b) || b.amount - a.amount;
  const incomes = plan.filter((p) => S.cat(p.categoryId).kind === 'income').sort(byAmount);
  const outs = plan.filter((p) => S.cat(p.categoryId).kind !== 'income').sort(byAmount);
  const hasSaving = outs.some((p) => S.cat(p.categoryId).kind === 'saving');
  const section = (id, title, items, color, add, addLabel) => sec(id, title, `<b class="${color}">${fmtNum(sumOf(items))}</b>`, `
      <section class="card list">
        ${items.map((p) => itemRow(p, key)).join('')}
        <button class="add-line" data-add="${add}">+ ${addLabel}</button>
      </section>`);

  const misplaced = findMisplacedPocket(plan);
  el.innerHTML = `
    ${misplaced.length ? `<div class="hint hint-warn fix-banner">
      <div>🧔👩 <b>Džeparac je u kategoriji „${esc(S.cat(misplaced[0].item.categoryId).name)}“.</b> Da bi se pravilno računao (po osobi, dnevni limit), treba da bude u kategoriji Džeparac.</div>
      <div class="fix-list">${misplaced.map((m) => `<span>${esc(m.item.name)} → ${esc(S.cat(m.to).name)}</span>`).join('')}</div>
      <button class="btn btn-primary btn-sm" id="fix-pocket">Prebaci</button>
    </div>` : ''}
    ${!plan.length ? '<div class="hint plan-intro">📋 <b>Plan</b> je koliko očekujete da <b>zaradite</b> i <b>potrošite</b> ovog meseca. Dodajte plate, račune, hranu, gorivo... Stvarne troškove kasnije unosite preko dugmeta <b>+</b>.</div>' : ''}
    ${monthPhase(key) === 'past' ? '' : moneyNow()}
    ${plan.length ? `<section class="card plan-left">
      <span>${left < 0 ? 'Plan je u minusu' : 'Ostaje kad se sve plati'}</span>
      <b class="${left < 0 ? 't-red' : ''}">${fmt(Math.abs(left))}</b>
    </section>` : ''}

    ${!plan.length && S.hasPlan(prevKey) ? `<button class="btn btn-primary btn-block" id="copy-prev">Kopiraj plan iz ${MONTH_GEN[Number(prevKey.slice(5)) - 1]}</button>` : ''}

    ${section('income', 'Prihodi', incomes, 't-green', 'income', 'Dodaj prihod')}
    ${section('rashodi', hasSaving ? 'Rashodi i štednja' : 'Rashodi', outs, 't-red', 'out', 'Dodaj rashod')}

    ${sec('tools', 'Kopiranje plana', '', `<section class="card list">
      ${S.hasPlan(prevKey) && plan.length ? `<button class="tool-row" id="copy-prev2">📋 Zameni plan planom iz ${MONTH_GEN[Number(prevKey.slice(5)) - 1]}</button>` : ''}
      ${plan.length ? `<button class="tool-row" id="copy-fwd">⏭️ Kopiraj ovaj plan na sve mesece do kraja ${S.forwardYear(key)}.</button>` : ''}
    </section>`)}
  `;

  el.querySelectorAll('[data-item]').forEach((r) => (r.onclick = () => {
    const item = plan.find((p) => p.id === r.dataset.item);
    if (item) openPlanItemActions(key, item);
  }));
  el.querySelector('#fix-pocket')?.addEventListener('click', async () => {
    let moved = 0;
    for (const m of misplaced) moved += await S.moveLineToCategory(key, m.item.line, m.item.categoryId, m.to, m.item.name);
    toast(`✅ Džeparac prebačen${moved ? ` · i ${moved} ${moved === 1 ? 'unos' : 'unosa'}` : ''}`, 'ok', 3500);
  });
  el.querySelectorAll('.sec').forEach((d) => d.addEventListener('toggle', () => {
    const set = closedSecs();
    d.open ? set.delete(d.dataset.sec) : set.add(d.dataset.sec);
    try { localStorage.setItem(SEC_KEY, JSON.stringify([...set])); } catch {}
  }));
  el.querySelectorAll('[data-quick]').forEach((b) => (b.onclick = (e) => {
    e.stopPropagation();
    const item = plan.find((p) => p.id === b.dataset.quick);
    if (item) openQuickEntry({ categoryId: item.categoryId, name: item.name, key });
  }));
  bindMoneyNow(el);
  // Dodir na iznos: pravo na izmenu plana.
  el.querySelectorAll('[data-amt]').forEach((b) => (b.onclick = (e) => {
    e.stopPropagation();
    const item = plan.find((p) => p.id === b.dataset.amt);
    if (item) openPlanItemSheet(key, item);
  }));
  el.querySelectorAll('[data-pay]').forEach((b) => (b.onclick = (e) => {
    e.stopPropagation();
    const item = plan.find((p) => p.id === b.dataset.pay);
    if (item) payItem(key, item, b);
  }));
  el.querySelectorAll('[data-paid]').forEach((b) => (b.onclick = (e) => {
    e.stopPropagation();
    const item = plan.find((p) => p.id === b.dataset.paid);
    if (item) openPlanItemActions(key, item);
  }));
  el.querySelectorAll('[data-add]').forEach((b) => (b.onclick = () => openPlanItemSheet(key, null, b.dataset.add)));

  const copyPrev = async (replace) => {
    if (replace && !(await confirmSheet({ title: 'Zameni plan?', text: `Trenutni plan za ${esc(monthLabel(key).toLowerCase())} biće zamenjen planom iz ${MONTH_GEN[Number(prevKey.slice(5)) - 1]}.`, ok: 'Zameni' }))) return;
    await S.copyPlan(prevKey, key);
    toast('Plan kopiran', 'ok');
  };
  el.querySelector('#copy-prev')?.addEventListener('click', () => copyPrev(false));
  el.querySelector('#copy-prev2')?.addEventListener('click', () => copyPrev(true));
  el.querySelector('#copy-fwd')?.addEventListener('click', async () => {
    const ok = await confirmSheet({
      title: `Kopiraj do kraja ${S.forwardYear(key)}.?`,
      text: `Plan za sve mesece posle ${MONTH_GEN[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}. do kraja ${S.forwardYear(key)}. biće zamenjen ovim planom. Stvarni unosi se ne diraju.`,
      ok: 'Kopiraj',
    });
    if (!ok) return;
    await S.copyPlanToRestOfYear(key);
    toast(`Plan kopiran do decembra ${S.forwardYear(key)}.`, 'ok');
  });
}

const sumOf = (arr) => arr.reduce((s, p) => s + Number(p.amount), 0);

const dayNote = (p) => (p.day ? (S.cat(p.categoryId).kind === 'income' ? `stiže ${p.day}.` : `rok ${p.day}.`) : '');

// Red: kružić (plati / unesi), naziv, iznos. Sve ostalo je u meniju stavke, na dodir.
function itemRow(p, key) {
  const c = S.cat(p.categoryId);
  let mark = '', paid = null, note = dayNote(p);
  if (canPay(key)) {
    if (isPayable(p)) {
      paid = paidTx(key, p);
      const L = PAY_LABELS[c.kind];
      if (paid) note = L.done.toLowerCase();
      mark = paid
        ? `<button class="mark on" data-paid="${p.id}" aria-label="${L.done}: ${esc(p.name)}">✓</button>`
        : `<button class="mark" data-pay="${p.id}" aria-label="${L.act}: ${esc(p.name)}"></button>`;
    } else if (monthPhase(key) === 'future') mark = '<span class="mark-gap"></span>';
    else mark = `<button class="mark mark-add" data-quick="${p.id}" aria-label="Unesi trošak: ${esc(p.name)}">+</button>`;
  }
  return `<div class="plan-item ${paid ? 'is-paid' : ''}" role="button" tabindex="0" data-item="${p.id}">
    ${mark}
    <span class="pi-name">${esc(p.name)}${note ? `<small>${note}</small>` : ''}</span>
    <button class="pi-amt" data-amt="${p.id}" aria-label="Izmeni iznos: ${esc(p.name)}">${fmtNum(p.amount)}</button>
  </div>`;
}

export function openPlanItemSheet(key, item, kind = null, presetCat = null) {
  const group = !item && !presetCat ? kind : null;
  kind = item ? S.cat(item.categoryId).kind : presetCat ? S.cat(presetCat).kind : kind === 'out' || kind === 'var' ? 'expense' : kind;
  let cats = S.categoriesOf(kind);
  if (group === 'out') cats = [...S.categoriesOf('expense').filter((c) => c.fixed), ...S.categoriesOf('saving'), ...S.categoriesOf('expense').filter((c) => !c.fixed)];
  if (group === 'var') cats = S.categoriesOf('expense').filter((c) => !c.fixed);
  if (item && kind !== 'income') cats = [...S.categoriesOf('expense'), ...S.categoriesOf('saving')];
  const v = {
    name: item?.name || '',
    categoryId: item?.categoryId || presetCat || cats[0]?.id,
    amount: item ? String(Math.round(item.amount)) : '',
    owner: item?.owner || 'zaj',
  };

  openSheet({
    title: item ? '✏️ Izmena plana' : group === 'out' ? 'Novi rashod' : group === 'var' ? 'Novi varijabilni rashod' : `Nova stavka plana — ${S.KINDS[kind].label.toLowerCase()}`,
    body: `
      <div class="hint hint-warn plan-edit-hint">Menjaš koliko je <b>planirano</b> za mesec — ovo <b>nije unos troška</b>.
        ${item && kind === 'expense' ? '<button class="link" id="p-to-entry">Hteo si da uneseš trošak? →</button>' : ''}</div>
      <div class="field-label">Naziv</div>
      <input class="input" id="p-name" maxlength="40" placeholder="${kind === 'income' ? 'npr. Plata Đ' : kind === 'saving' ? 'npr. Mesečna štednja' : 'npr. Struja, Kredit, Namirnice'}">

      <div class="field-label">Iznos</div>
      <label class="amount-field amount-sm"><input id="p-amount" inputmode="numeric" placeholder="0"><span>RSD</span></label>

      <div class="field-label">Kategorija</div>
      <select class="input" id="p-cat">
        ${cats.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}
      </select>

      <div class="field-label">Čije je</div>
      <div class="seg seg-3" id="p-owner">
        ${S.OWNERS.map((o) => `<button data-v="${o.id}">${esc(o.name)}</button>`).join('')}
      </div>

      <div id="p-day-box">
        <div class="field-label" id="p-day-label">Dan u mesecu <span class="muted">(opciono)</span></div>
        <div class="day-row"><input class="input day-input" id="p-day" inputmode="numeric" maxlength="2" placeholder="npr. 5"><span class="muted small" id="p-day-hint"></span></div>
      </div>

      <label class="check"><input type="checkbox" id="p-fwd" ${item ? '' : 'checked'}>
        <span>${item ? 'Primeni izmenu i na naredne mesece' : 'Dodaj i u naredne mesece'} do kraja ${S.forwardYear(key)}.</span></label>

      <div class="btn-row sticky-actions">
        ${item ? '<button class="btn btn-ghost btn-danger-text" id="p-del">Obriši</button>' : ''}
        <button class="btn btn-primary" id="p-save">Sačuvaj</button>
      </div>`,
    onMount(el, close) {
      const $ = (s) => el.querySelector(s);
      $('#p-name').value = v.name;
      $('#p-cat').value = v.categoryId;
      const amt = $('#p-amount');
      amt.value = v.amount ? fmtNum(v.amount) : '';
      moneyInput(amt, (d) => (v.amount = d), 10);
      // Dan u mesecu: za prihode "kad stiže", za račune/rate/štednju "rok plaćanja"; ostalo bez dana.
      const paintDay = () => {
        const c = S.cat($('#p-cat').value);
        const show = c.kind === 'income' || c.kind === 'saving' || c.fixed;
        $('#p-day-box').hidden = !show;
        $('#p-day-label').innerHTML = (c.kind === 'income' ? 'Dan kad stiže' : 'Rok plaćanja (dan u mesecu)') + ' <span class="muted">(opciono)</span>';
        $('#p-day-hint').textContent = c.kind === 'income' ? 'npr. plata stiže svakog 5.' : 'npr. struja do 15.';
      };
      $('#p-day').value = item?.day || '';
      $('#p-cat').addEventListener('change', paintDay);
      paintDay();
      const paintOwner = () => el.querySelectorAll('#p-owner button').forEach((b) => b.classList.toggle('on', b.dataset.v === v.owner));
      el.querySelectorAll('#p-owner button').forEach((b) => (b.onclick = () => { v.owner = b.dataset.v; paintOwner(); }));
      paintOwner();
      if (!item) setTimeout(() => $('#p-name').focus(), 280);

      $('#p-to-entry')?.addEventListener('click', () => { close(); setTimeout(() => openQuickEntry({ categoryId: item.categoryId, name: item.name, key }), 220); });
      $('#p-save').onclick = async () => {
        const name = $('#p-name').value.trim() || S.cat($('#p-cat').value).name;
        const amount = Number(v.amount);
        if (!amount) { toast('Upiši iznos', 'warn'); amt.focus(); return; }
        const applyForward = !!$('#p-fwd')?.checked;
        const snap = S.plansSnapshot();
        const dayRaw = Number(($('#p-day')?.value || '').replace(/\D/g, ''));
        const day = dayRaw >= 1 && dayRaw <= 31 ? dayRaw : null;
        await S.savePlanItem(key, { ...(item ? { id: item.id } : {}), name, amount, categoryId: $('#p-cat').value, owner: v.owner, day }, { applyForward });
        if (item && !applyForward && (item.day || null) !== day) await S.setLineDay(key, item.line, day);
        const what = item && Number(item.amount) !== amount ? `${esc(name)}: ${fmtNum(item.amount)} → <b>${fmtNum(amount)}</b>` : `${esc(name)} · ${fmtNum(amount)}`;
        toast(`Plan ${item ? 'izmenjen' : 'dopunjen'}: ${what}${applyForward ? '<br><small>i za naredne mesece</small>' : ''}`, 'ok', 6000,
          { label: 'Poništi', onClick: async () => { await S.restorePlans(snap); toast('Izmena plana poništena', 'ok'); } });
        close();
      };
      $('#p-del')?.addEventListener('click', async () => {
        const applyForward = !!$('#p-fwd')?.checked;
        const ok = await confirmSheet({ title: 'Obriši stavku?', text: `${esc(item.name)}${applyForward ? ' — i iz narednih meseci' : ''}`, ok: 'Obriši', danger: true });
        if (!ok) return;
        const snap = S.plansSnapshot();
        await S.deletePlanItem(key, item.id, { applyForward });
        toast(`Iz plana obrisano: ${esc(item.name)}`, 'ok', 6000, { label: 'Poništi', onClick: async () => { await S.restorePlans(snap); toast('Brisanje poništeno', 'ok'); } });
        close();
      });
    },
  });
}

// Dodir na stavku plana: jasan izbor između UNOSA troška i IZMENE plana.
export function openPlanItemActions(key, item) {
  const c = S.cat(item.categoryId);
  const payable = isPayable(item);
  const future = payable ? !canPay(key) : monthPhase(key) === 'future';
  const paid = payable ? paidTx(key, item) : null;
  const r = summarize(key).cats.find((x) => x.cat.id === c.id) || { plan: 0, actual: 0 };
  const L = PAY_LABELS[c.kind];
  let primary = '';
  if (!future) {
    if (!payable) primary = `<button class="btn btn-primary" id="a-quick">+ Unesi trošak</button>`;
    else if (paid) primary = `<div class="hint hint-good">✓ ${L.done} ${fmtNum(paid.amount)} RSD · ${dayLabel(paid.date)}</div>
      <button class="btn btn-ghost btn-danger-text" id="a-undo">↩ Poništi plaćanje (greškom označeno)</button>
      <button class="btn btn-ghost" id="a-paid">Izmeni iznos ili datum plaćanja</button>`;
    else primary = `<button class="btn btn-primary" id="a-pay">${L.act} ${fmtNum(item.amount)} RSD</button>`;
  }
  openSheet({
    title: item.name,
    body: `
      <div class="cd-head">
        <span class="cat-ico" style="--c:${c.color}">${ico(c)}</span>
        <div class="grow">
          <div class="cd-big">${fmt(item.amount)}</div>
          <div class="cd-sub">planirano · ${esc(c.name)}${!payable && r.plan ? ` · potrošeno ${fmtNum(r.actual)} od ${fmtNum(r.plan)}` : ''}</div>
        </div>
      </div>
      <div class="dd-actions">
        ${primary}
        ${future ? '<p class="muted small center">Budući mesec — trošak se unosi kad mesec počne.</p>' : ''}
        <button class="btn btn-ghost" id="a-edit">✏️ Izmeni plan (iznos, naziv)</button>
      </div>`,
    onMount(el, close) {
      const then = (fn) => () => { close(); setTimeout(fn, 220); };
      el.querySelector('#a-quick')?.addEventListener('click', then(() => openQuickEntry({ categoryId: item.categoryId, name: item.name, key })));
      el.querySelector('#a-pay')?.addEventListener('click', () => { close(); payItem(key, item); });
      el.querySelector('#a-paid')?.addEventListener('click', then(() => openEntrySheet({ tx: paid })));
      el.querySelector('#a-undo')?.addEventListener('click', async () => {
        const ok = await confirmSheet({ title: 'Poništi plaćanje?', text: `${esc(item.name)} · ${fmtNum(paid.amount)} RSD biće obrisano iz unosa, a stavka se vraća u „Za plaćanje“.`, ok: 'Poništi', danger: true });
        if (!ok) return;
        await S.deleteTransaction(paid.id);
        close();
        toast(`↩ Plaćanje poništeno: ${esc(item.name)}`, 'ok');
      });
      el.querySelector('#a-edit').onclick = then(() => openPlanItemSheet(key, item));
    },
  });
}

// Stavke plana koje se zovu "džeparac", a nisu u kategoriji Džeparac.
function findMisplacedPocket(plan) {
  const norm = (x) => String(x || '').toLowerCase().replace(/đ/g, 'dj').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const ids = new Set(S.getState().categories.map((c) => c.id));
  return plan
    .filter((p) => /dzeparac/.test(norm(p.name)) && !String(p.categoryId).startsWith('licno-'))
    .map((p) => {
      const n = norm(p.name);
      const who = p.owner === 'm' || /maksijan/.test(n) ? 'm' : p.owner === 'dj' || /djordj|djole/.test(n) ? 'dj' : null;
      return who && ids.has('licno-' + who) ? { item: p, to: 'licno-' + who } : null;
    })
    .filter(Boolean);
}
