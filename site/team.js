// Team (PRD create-studio-team-seats §9.8), the window the Team row on the membership card opens: an owner customer's
// seats, invites and members. A team member's own lines (the owner on the card, the banner when they have no seat) are
// in web/shared/team-lines.js.
// The routes are worker/team.js's, all owner only: GET /api/team, POST /api/team/invite, POST
// /api/team/invites/:id/regenerate|delete, PUT /api/team/members/:id/limit, POST /api/team/members/:id/remove|restore,
// POST and DELETE /api/team/seats. The markup reuses Admin's invite, invite link and people table (theme.css).
import { api } from './api.js';
import { loadFailed } from './reveal.js';

const $ = (id) => document.getElementById(id);
const money = (n) => `$${(Number(n) || 0).toFixed(2)}`;
const shortDate = (iso) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const longDay = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });

export class Team {
  // onUpgrade: a Starter's Upgrade button (app.js closes the Team window and opens the Pro offer).
  constructor({ onUpgrade } = {}) {
    this.view = null;
    this.busy = false;
    $('team-upgrade').addEventListener('click', (e) => { e.preventDefault(); onUpgrade?.(); });
    $('team-invite-go').addEventListener('click', () => this.invite());
    for (const id of ['team-invite-email', 'team-invite-name']) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.invite(); } });
    $('team-invite-copy').addEventListener('click', async (e) => {
      try { await navigator.clipboard.writeText($('team-invite-link').value); e.target.textContent = 'Copied'; setTimeout(() => { e.target.textContent = 'Copy'; }, 1200); } catch {}
    });
    $('team-add-seat').addEventListener('click', () => this.addSeat());
    $('team-remove-seat').addEventListener('click', () => this.removeSeat());
  }

  // The window's one message line: a result in the calm box (ok), a refusal in the error box (theme.css .modal .msg). The
  // seat buttons report here, not in the toast, which is drawn behind this window (F14).
  msg(text, ok = false) { const el = $('team-msg'); el.textContent = text || ''; el.classList.toggle('ok', ok); }

  // Read on every open of the Team window, so the seats and spend are this moment's.
  async load() {
    try { this.view = await api('GET', '/api/team'); } catch (e) { this.loadErr = true; loadFailed($('team-msg'), e.message, () => this.load()); return; }
    // Only a failed load's own message is cleared here: a seat button's answer stays after the reload it triggers.
    if (this.loadErr) { this.loadErr = false; this.msg(''); }
    this.draw();
  }

  draw() {
    const v = this.view;
    if (!v) return;
    const members = v.members || [];
    const invites = v.invites || [];
    const pro = v.pro !== false;
    const seats = v.seats || { free: 1, paid: 0, allowed: 1, canceling: 0 };
    // A seat is taken by an active member or by an invite not used yet (worker/team.js refuses a new invite then).
    // An invite that has expired holds no seat (worker/team.js shows it marked expired), so it is not counted.
    const used = members.filter((m) => m.status === 'active').length + invites.filter((i) => !i.expired).length;
    const full = used >= seats.allowed;
    // One element per sentence, so each is translated whole (the translator matches a text node against a whole line).
    const sentences = [`Seats: ${used} of ${seats.allowed} used. A link nobody has used yet also holds a seat.`];
    if (seats.canceling > 0) sentences.push(seats.canceling === 1 ? '1 seat ends when the time you paid for runs out.' : `${seats.canceling} seats end when the time you paid for runs out.`);
    if (full) sentences.push('Every seat is taken. Add a seat or remove someone to invite more.');
    if (!pro) $('team-seats').textContent = 'Team members are part of Pro.';
    else $('team-seats').replaceChildren(...sentences.flatMap((t, i) => { const sp = document.createElement('span'); sp.textContent = t; return i ? [' ', sp] : [sp]; }));
    $('team-starter').hidden = pro;
    $('team-seat-actions').hidden = !pro;
    $('team-add-seat').hidden = !(pro && v.can_add_seat !== false);
    $('team-remove-seat').hidden = !(pro && seats.paid > (seats.canceling || 0));
    $('team-invite').hidden = !pro || full;
    $('team-invite-rows').replaceChildren(...invites.map((i) => this.inviteRow(i)));
    $('team-invites-wrap').hidden = !invites.length;
    $('team-member-rows').replaceChildren(...members.map((m) => this.memberRow(m)));
    $('team-members-wrap').hidden = !members.length;
    for (const id of ['team-add-seat', 'team-remove-seat']) $(id).disabled = this.busy;
  }

  showLink(link, note) {
    $('team-invite-link').value = link;
    $('team-invite-note').textContent = note;
    $('team-invite-result').hidden = false;
  }

  async invite() {
    this.msg('');
    try {
      const r = await api('POST', '/api/team/invite', { email: $('team-invite-email').value.trim(), name: $('team-invite-name').value.trim() });
      this.showLink(r.url || r.link, 'Send this link yourself. It works once, for 7 days.');
      $('team-invite-email').value = '';
      $('team-invite-name').value = '';
      await this.load();
    } catch (e) { this.msg(e.message); }
  }

  // Admin's invite row, without the day it was made: who it's for, when it expires, Regenerate and Delete.
  inviteRow(inv) {
    const tr = document.createElement('tr');
    tr.innerHTML = '<td class="email"></td><td></td><td></td>';
    const [who, expires, actions] = tr.children;
    const named = [inv.name, inv.email].filter(Boolean).join(' · ');
    if (named) who.setAttribute('translate', 'no');
    who.textContent = named || 'Anyone with the link';
    if (inv.expired) { expires.textContent = 'Expired'; expires.className = 'muted'; } else expires.textContent = shortDate(inv.expires_at);
    const note = document.createElement('span');
    note.className = 'row-msg';
    const regen = document.createElement('button');
    regen.type = 'button'; regen.className = 'pill-btn ghost'; regen.textContent = 'Regenerate';
    regen.addEventListener('click', async () => {
      if (!confirm('Make a new link for this invite? The old link stops working right away. If you already sent it, send the new one.')) return;
      this.msg(''); note.textContent = '';
      try {
        const r = await api('POST', `/api/team/invites/${inv.id}/regenerate`);
        this.showLink(r.url || r.link, 'New link made. The old link no longer works. This one works once, for 7 days.');
        await this.load();
      } catch (e) { note.textContent = e.message; }
    });
    const del = document.createElement('button');
    del.type = 'button'; del.className = 'pill-btn ghost danger'; del.textContent = 'Delete';
    del.addEventListener('click', async () => {
      if (!confirm('Delete this invite? Its link stops working right away.')) return;
      this.msg(''); note.textContent = '';
      try { await api('POST', `/api/team/invites/${inv.id}/delete`); await this.load(); } catch (e) { note.textContent = e.message; }
    });
    actions.append(regen, del, note);
    return tr;
  }

  // Admin's person row: the email, this month's spend, a monthly limit in dollars (empty is no limit), and Remove or
  // Give access back. The email stays on one line, cut with an ellipsis when long (its title has it whole), and a member
  // beyond the paid seats says No seat under it (theme.css).
  memberRow(m) {
    const tr = document.createElement('tr');
    tr.innerHTML = '<td class="email"><span translate="no"></span></td><td></td><td></td><td></td>';
    const [email, spent, limit, actions] = tr.children;
    const active = m.status === 'active';
    if (!active) tr.className = 'off';
    email.firstElementChild.textContent = m.email;
    email.firstElementChild.title = m.email;
    if (active && m.in_seat === false) {
      // Why they cannot make anything, and the one thing that fixes it: a missing seat is fixed by the owner adding a
      // seat; any other reason (paused, not paid, not Pro) is fixed by the plan, never by a seat.
      const no = document.createElement('span');
      no.className = 'muted';
      no.textContent = !m.seat_reason || m.seat_reason === 'no_seat'
        ? 'No seat. They cannot make anything until you add a seat or remove someone.'
        : 'On hold. They cannot make anything until your plan is paid and running.';
      email.append(' ', no);
    }
    // Phones show each person as a small card with the header row hidden, so each cell names itself (theme.css .lbl).
    const lbl = (t) => { const l = document.createElement('span'); l.className = 'lbl'; l.textContent = t; return l; };
    spent.append(lbl('Spent this month'), money(m.spent_usd));
    limit.innerHTML = '<span class="lbl"></span><div class="limit"><input class="field" type="number" min="0" step="1" placeholder="No limit" aria-label="Monthly limit in dollars"><button type="button" class="pill-btn ghost">Save</button><span class="row-msg"></span></div>';
    limit.querySelector('.lbl').textContent = 'Monthly limit';
    const input = limit.querySelector('input');
    const note = limit.querySelector('.row-msg');
    input.addEventListener('input', () => { note.textContent = ''; }); // "Saved" is only true until the number changes
    const rowNote = document.createElement('span');
    rowNote.className = 'row-msg';
    input.value = m.limit_usd == null ? '' : String(m.limit_usd);
    limit.querySelector('button').addEventListener('click', async () => {
      note.textContent = '';
      try {
        const r = await api('PUT', `/api/team/members/${m.id}/limit`, { usd: input.value === '' ? null : Number(input.value) });
        const usd = r && 'limit_usd' in r ? r.limit_usd : r?.member && 'limit_usd' in r.member ? r.member.limit_usd : undefined;
        if (usd !== undefined) input.value = usd == null ? '' : String(usd);
        note.textContent = 'Saved';
      } catch (e) { note.textContent = e.message; }
    });
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = active ? 'pill-btn ghost danger' : 'pill-btn ghost';
    btn.textContent = active ? 'Remove' : 'Give access back';
    btn.addEventListener('click', async () => {
      if (active && !confirm(`Remove ${m.email}? They lose access right away.`)) return;
      this.msg(''); rowNote.textContent = '';
      try { await api('POST', `/api/team/members/${m.id}/${active ? 'remove' : 'restore'}`); await this.load(); } catch (e) { rowNote.textContent = e.message; }
    });
    actions.append(btn, rowNote);
    return tr;
  }

  // One click on the card on the owner's plan. The request id is made once for each time the question is asked, so a
  // second click or a retry of the same yes can never charge twice (worker/team.js uses it as Whop's Idempotency-Key).
  async addSeat() {
    if (this.busy) return;
    const requestId = crypto.randomUUID();
    if (!confirm('Add a seat for $10 a month? We charge the card on your plan now and every month until you remove it.')) return;
    this.msg('');
    this.busy = true; this.draw();
    $('team-checkout').hidden = true;
    try {
      const r = await api('POST', '/api/team/seats', { request_id: requestId });
      if (r.redirect_url) { location.href = r.redirect_url; return; } // the bank's check, then back to /app#team
      if (r.checkout_url) this.checkout(r.checkout_url);
      // pending: Whop is still taking the payment, and its webhook counts the seat once it is paid (worker/team.js).
      else this.msg(r.pending ? 'Your payment is still going through. In 1 minute, close this window and open Team again to see your new seat. No need to click Add a seat again.' : 'Seat added.', true);
    } catch (e) {
      if (e.data?.checkout_url) this.checkout(e.data.checkout_url);
      this.msg(e.message);
    }
    this.busy = false;
    await this.load();
  }

  // The saved card was declined or there is none: Whop's checkout for the seat, opened now, and the same line as a
  // link in case the browser blocked the new tab.
  checkout(url) {
    const a = $('team-checkout').querySelector('a');
    a.href = url;
    $('team-checkout').hidden = false;
    window.open(url, '_blank', 'noopener');
  }

  async removeSeat() {
    if (this.busy) return;
    if (!confirm('Remove a seat? It keeps working until the time you paid for runs out. Then it ends and the person on it loses access.')) return;
    this.msg('');
    this.busy = true; this.draw();
    try {
      const r = await api('DELETE', '/api/team/seats');
      this.msg(r.ends_at ? `That seat ends on ${longDay(r.ends_at)}.` : 'Saved', true);
    } catch (e) { this.msg(e.message); }
    this.busy = false;
    await this.load();
  }
}
