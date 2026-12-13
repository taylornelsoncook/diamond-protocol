import { h, fill, toast, copyText, money, date, ago, badge, btn, busy, field, input, select, panel, tagChip, dayText } from './ui.js';
import { initEngage, clientPanels, rankingsPanel, readinessPanel, teamPanel, viewEducation } from './engage-coach.js';
import { initPrograms, viewPrograms, viewProgram, viewProgramImport, viewProgramDictate, viewProgramBoard, viewWorkoutTemplate, workoutRow } from './programs-coach.js';
import { gamesBlock } from './games-ui.js';
import { dataSummary } from './dataimport-ui.js';
import { wearablesBlock, wearableReturnNotice } from './wearables-ui.js';
import { scheduleFields, calendarPanel, defaultDays } from './training-days.js';
import { startupForm, summaryText, OUTCOME_TEXT } from './startup-ui.js';
import { maxesBlock, volumeBlock, exerciseMaxesBlock } from './maxes-ui.js';
import { vbtBlock, vbtImportPanel, vbtWaitingPanel } from './vbt-ui.js';
import { ovrImportPanel } from './ovr-ui.js';
import { formChecksBlock } from './formchecks-ui.js';
import { viewSprintCoach, clientSprintPanel } from './sprint-ui.js';
import { viewMonthlyReports } from './monthly-coach.js';
import { viewMaxReport } from './maxreport-ui.js';
import { timelineBlock } from './timeline-ui.js';
import { feedBlock } from './feed-ui.js';
import { groupsPanel, viewGroup } from './groups-ui.js';
wearableReturnNotice();
import { initAdmin, viewIntegrations, viewSettings, viewAccount, forgotForm, renderReset, passwordField } from './admin-coach.js';
import { initCrm, viewLeads, viewLead, viewTasks, viewLeadReports, viewLeadImport, viewLeadSettings, todayTasksPanel, contactHistoryPanel, leadNav, STAGES as LEAD_STAGE_LIST } from './crm-coach.js';

// ---------- API ----------
async function api(method, path, body) {
  const res = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith('/auth/login')) { state.user = null; render(); }
  if (!res.ok) { const e = new Error(data.error?.message || 'Something went wrong. Try again.'); e.code = data.error?.code; e.details = data.error?.details; throw e; }
  return data;
}
const metric = (label, value, note, tone) => h('div', { class: 'dp-metric' }, h('div', { class: 'dp-metric-label' }, label), h('div', { class: `dp-metric-value${tone ? ' dp-metric-value--' + tone : ''}` }, value), h('div', { class: 'dp-metric-note' }, note));
const get = (p) => api('GET', p), post = (p, b = {}) => api('POST', p, b), patch = (p, b) => api('PATCH', p, b), del = (p, b) => api('DELETE', p, b), put = (p, b) => api('PUT', p, b);

const phoneText = (p) => (/^\+1\d{10}$/.test(p ?? '') ? `(${p.slice(2, 5)}) ${p.slice(5, 8)}-${p.slice(8)}` : p);
const state = { user: null, testMode: false, payments: {} };
const root = document.getElementById('root');
const ALL_NAV = [['today', 'Today'], ['schedule', 'Schedule'], ['sell', 'Point of sale'], ['clients', 'Clients'], ['leads', 'Leads'], ['teams', 'Teams'], ['testing', 'Testing'], ['sprint', 'Mobile Coach'], ['billing', 'Billing'], ['programs', 'Programs'], ['education', 'Education'], ['integrations', 'API & integrations'], ['settings', 'Settings']];
// Menus follow the role; the server enforces the same rules on every request.
const NAV_FOR = { owner: null, coach: ['today', 'schedule', 'sell', 'clients', 'leads', 'testing', 'sprint', 'programs', 'education', 'settings'], front_desk: ['today', 'schedule', 'sell', 'clients', 'leads', 'testing', 'programs', 'education', 'settings'] };   // front desk: programs read-only; staff see only the exercise library in Settings
let NAV = ALL_NAV;
const isOwner = () => state.user?.role === 'owner';
initEngage({ api, render, header, role: () => state.user?.role });
initPrograms({ api, render, header, role: () => state.user?.role, pulseTile: (...a) => pulseTile(...a) });
initAdmin({ api, render, header, pulseTile: (...a) => pulseTile(...a), download: (p) => download(p), me: () => state.user, saveAnyway: (send) => saveAnyway(send) });
initCrm({ api, render, header, pulseTile: (...a) => pulseTile(...a), download: (p) => download(p), me: () => state.user });

// ---------- Shell ----------
async function boot() {
  try { const me = await get('/auth/me'); state.user = me.user; state.roles = me.roles; state.testMode = me.test_mode; state.payments = me.payments || {}; document.documentElement.dataset.help = me.help_text === 'on' ? 'on' : 'off'; } catch { state.user = null; }
  NAV = state.user ? ALL_NAV.filter(([k]) => !NAV_FOR[state.user.role] || NAV_FOR[state.user.role].includes(k)) : ALL_NAV;
  render();
}
// A page with unsaved changes (a client's profile) sets leaveGuard; moving to another page asks first.
let leaveGuard = null, lastHash = location.hash, returning = false;
window.addEventListener('hashchange', () => {
  if (returning) { returning = false; return; }
  if (takeResetToken()) { lastHash = ''; return render(); }     // a reset link opened in a tab that was already on this site
  const msg = leaveGuard?.check(location.hash);
  if (msg) {
    if (!confirm(msg)) { returning = true; location.hash = lastHash; return; }
    leaveGuard.discard();
  }
  lastHash = location.hash;
  render();
});
window.addEventListener('beforeunload', (e) => { if (leaveGuard?.check(null)) { e.preventDefault(); e.returnValue = ''; } });

// An emailed "forgot password" link opens /#reset=<secret>. The secret is taken out of the address at once (it never
// reaches the server's logs or another page's referrer) and the reset page opens, even on a signed-in device.
let resetToken = null;
function takeResetToken() {
  if (!location.hash.startsWith('#reset=')) return false;
  resetToken = location.hash.slice(7); history.replaceState(null, '', '/');
  return true;
}
takeResetToken();
function render() {
  clearInterval(todayTimer);                          // Today sets its one-minute refresh again when it's open
  leaveGuard = null;                                  // the view sets it again if it has unsaved changes
  if (resetToken) { const t = resetToken; resetToken = null; return renderReset(root, t, async () => { state.user = null; await boot(); }); }
  if (!state.user) { profileDrafts.clear(); forgetSale(); return renderLogin(); }   // signed out: the next person never sees these edits or the open sale
  if (state.user.must_change_password) return renderPasswordChange(true);
  if (/^#\/staff(?=[/?]|$)/.test(location.hash)) {           // Staff & security is now Settings: old links and bookmarks still land
    const q = new URLSearchParams(location.hash.split('?')[1] ?? '');
    if (!q.has('tab')) q.set('tab', q.has('log') ? 'activity' : 'staff');
    history.replaceState(null, '', `#/settings?${q}`);
  }
  const [section, id] = location.hash.replace(/^#\/?/, '').split('?')[0].split('/');
  const current = section === 'account' ? 'account' : NAV.some(([k]) => k === section) ? section : 'today';
  const main = h('main', { class: 'main', id: 'main' });
  const shell = h('div', { class: 'shell' },
    h('nav', { class: 'dp-nav', 'aria-label': 'Main' },
      h('div', { class: 'dp-nav-brand' },
        h('img', { class: 'dp-nav-mark', src: '/brand/mark.png', alt: '' }),
        h('div', { class: 'dp-nav-word' }, 'DIAMOND', h('span', null, 'PROTOCOL')),
        h('div', { class: 'dp-nav-tag' }, 'Built under pressure')),
      h('div', { class: 'dp-nav-list' }, NAV.map(([k, label]) => h('a', { href: `#/${k}`, class: 'dp-nav-item', style: 'text-decoration:none', 'aria-current': k === current ? 'page' : null, onClick: () => shell.classList.remove('nav-open') }, label))),
      h('div', { style: 'margin-top:auto' }, state.payments.live ? null : h('div', { class: 'test-banner' }, state.payments.provider === 'stripe' ? 'Stripe test mode. No real money moves.' : 'Test mode. No real cards are charged.'),
        h('div', { class: 'small muted', style: 'margin-top:12px;padding:0 4px' }, `${state.user.name} · ${{ owner: 'Owner', coach: 'Coach', front_desk: 'Front desk' }[state.user.role] ?? ''}`),
        h('div', { class: 'row small muted', style: 'padding:0 4px' }, h('span', { class: 'grow' }),
          h('a', { class: 'dp-btn dp-btn--ghost', href: '#/account', 'aria-current': current === 'account' ? 'page' : null, onClick: () => shell.classList.remove('nav-open') }, 'Account'),
          btn('Sign out', async (e) => busy(e.currentTarget, async () => { await post('/auth/logout'); state.user = null; location.hash = ''; render(); }), 'ghost')))),
    main);
  fill(root, shell);
  const views = { account: viewAccount, settings: viewSettings, today: viewToday, schedule: id === 'setup' ? viewScheduleSetup : id === 'open-gym' ? viewOpenGym : id ? viewSession : viewSchedule, sell: id === 'setup' ? viewSetup : id === 'inventory' ? viewInventory : viewSell, clients: id ? viewClient : viewClients, leads: id === 'campaigns' ? viewCampaigns : id === 'tasks' ? viewTasks : id === 'reports' ? viewLeadReports : id === 'import' ? viewLeadImport : id === 'settings' ? viewLeadSettings : id ? viewLead : viewLeads, teams: id === 'new' ? viewNewTeam : id === 'groups' ? (m) => viewGroup(m, location.hash.replace(/^#\/?/, '').split('?')[0].split('/')[2], { api, header, role: state.user.role }) : id ? viewTeam : viewTeams, testing: id === 'new' ? viewNewTesting : id === 'maxes' ? (m) => viewMaxReport(m, { api, header, role: state.user.role }) : id === 'upload' ? viewUpload : id === 'queue' ? viewQueue : id === 'library' ? viewLibrary : id === 'connections' ? viewConnections : id ? viewTestingDay : viewTesting, billing: viewBilling, sprint: (m, sid) => viewSprintCoach(m, sid, { api, header, role: state.user.role }), programs: id === 'import' ? viewProgramImport : id === 'dictate' ? viewProgramDictate : id === 'board' ? viewProgramBoard : id === 'templates' ? viewWorkoutTemplate : id === 'monthly' ? (m) => viewMonthlyReports(m, { api, header }) : id ? viewProgram : viewPrograms, education: viewEducation, integrations: viewIntegrations };
  main.append(h('p', { class: 'muted' }, 'Loading…'));
  views[current](main, id).catch((e) => fill(main, header('Something went wrong', e.message)));
}

function header(title, subtitle, action) {
  const menu = h('button', { type: 'button', class: 'dp-btn dp-btn--secondary menu-btn', 'aria-label': 'Open menu', onClick: () => document.querySelector('.shell').classList.toggle('nav-open') }, 'Menu');
  // On a phone the Menu button sits beside the title and the page's buttons line up in two even columns underneath
  // (styles.css .dp-header-actions), instead of wrapping unevenly to the right.
  return h('header', { class: 'dp-header' },
    h('div', { class: 'dp-header-text' }, h('h1', { class: 'dp-header-title' }, title), subtitle ? h('p', { class: 'dp-header-sub' }, subtitle) : null),
    menu, action ? h('div', { class: 'dp-header-actions row' }, action) : null);
}
const addClientBtn = () => btn('Add client', () => { location.hash = '#/clients/new'; });

function renderLogin() {
  const email = input({ type: 'email', autocomplete: 'username', required: true });
  const pwf = passwordField('Password', { autocomplete: 'current-password', required: true }), pw = pwf.input;
  const err = h('div', { class: 'dp-error', role: 'alert' });
  const submit = btn('Sign in', null, 'primary', { type: 'submit', class: 'dp-btn dp-btn--primary dp-btn--block' });
  const form = h('form', { class: 'dp-panel login-card', onSubmit: (e) => {
    e.preventDefault(); err.textContent = '';
    busy(submit, async () => {
      try { const r = await post('/auth/login', { email: email.value, password: pw.value }); state.user = r.user; await boot(); }
      catch (x) { err.textContent = x.message; }
    });
  } },
    h('img', { src: '/brand/logo.png', alt: 'Diamond Protocol. Built under pressure.' }),
    h('div', { class: 'dp-label', style: 'text-align:center' }, 'Diamond Protocol-Coach'),
    field('Email', email), pwf.el, err, submit,
    btn('Forgot your password?', () => forgotForm(root, email.value, () => renderLogin()), 'ghost'));
  fill(root, h('div', { class: 'login' }, form));
  email.focus();
}

// ---------- Today ----------
const EVENT_TEXT = {
  'client.created': (d) => `${d.client_name} joined`,
  'client.updated': (d) => `${d.client_name}'s details were updated`,
  'client.archived': (d) => `${d.client_name} was archived${d.by ? ` by ${d.by}` : ''}${d.bookings_canceled ? ` (${d.bookings_canceled} ${d.bookings_canceled === 1 ? 'booking' : 'bookings'} canceled)` : ''}`,
  'client.restored': (d) => `${d.client_name} was brought back from the archive`,
  'subscription.created': (d) => `${d.client_name} started ${d.plan_name}${d.status === 'trialing' ? ' (free trial)' : ''}`,
  'subscription.updated': (d) => d.previous_plan_name ? `${d.client_name} moved to ${d.plan_name}` : `${d.client_name}'s membership is now ${d.status.replace('_', ' ')}`,
  'invoice.paid': (d) => `Payment of ${money(d.amount_cents)} received from ${d.client_name}`,
  'invoice.payment_failed': (d) => `Payment of ${money(d.amount_cents)} failed for ${d.client_name}${d.final ? '. Membership canceled.' : ''}`,
  'invoice.paid_twice': (d) => `A late card approval for ${d.client_name} (${money(d.amount_cents)}) came after the invoice was ${d.reason === 'void' ? 'voided' : 'already paid'}: ${d.refunded ? 'refunded automatically' : 'refund it in Stripe'}`,
  'program.assigned': (d) => `${d.client_name} started ${d.program_name}`,
  'workout.completed': (d) => `${d.client_name} finished ${d.workout_title} (${d.exercises_logged} of ${d.exercises_total} exercises${d.sets ? `, ${d.sets} ${d.sets === 1 ? 'set' : 'sets'}` : ''}${d.effort ? `, effort ${d.effort}/10` : ''})${d.bests?.length ? `. New best: ${d.bests.map((b) => `${b.name} ${b.weight} lb`).join(', ')}` : ''}`,
  'sale.completed': (d) => `${d.client_name} paid${d.amount_cents == null ? '' : ` ${money(d.amount_cents)}`} at ${d.location_name} (${METHOD_LABEL[d.method]})${d.sessions_added ? `, ${d.sessions_added} sessions added` : ''}`,
  'sale.failed': (d) => `${METHOD_LABEL[d.method]} payment${d.amount_cents == null ? '' : ` of ${money(d.amount_cents)}`} from ${d.client_name} didn't go through`,
  'prepaid.changed': (d) => `${d.client_name ?? 'A client'}'s prepaid balance ${d.delta_cents > 0 ? 'went up' : 'went down'}${d.delta_cents == null ? '' : ` by ${money(Math.abs(d.delta_cents))}`} (${{ deposit: 'funds added', sale: 'a sale', refund: 'a refund', adjust: 'adjusted by the owner' }[d.kind] ?? d.kind})${d.balance_cents == null ? '' : `, now ${money(d.balance_cents)}`}`,
  'sale.refunded': (d) => `Refunded ${money(d.amount_cents)} to ${d.client_name}`,
  'stock.changed': (d) => `${d.product_name}${d.size ? ` (${d.size})` : ''}: ${{ received: `${d.delta} arrived`, count: 'counted', adjust: `${d.delta > 0 ? '+' : ''}${d.delta} adjusted` }[d.reason]}, ${d.on_hand} on hand`,
  'session.checked_in': (d) => `${d.client_name} checked in${d.location_name ? ` at ${d.location_name}` : ''}${d.covered_by === 'credit' ? ' (used a session)' : ''}`,
  'purchase.completed': (d) => `${d.client_name} got ${d.title} from the online store`,
  'spots.offered': (d) => d.trial ? `Trial offer for ${d.session_name}${d.price_cents != null ? ` at ${d.price_cents === 0 ? 'no charge' : money(d.price_cents)}` : ''} sent to ${d.families} ${d.families === 1 ? 'family' : 'families'}` : `Open spots in ${d.session_name} offered to ${d.families} ${d.families === 1 ? 'family' : 'families'}`,
  'booking.created': (d) => `${d.client_name} booked ${d.session_name}${d.from_waitlist ? ' from the waitlist' : ''}${d.trial_offer ? ` from a trial offer${d.price_cents != null ? ` (${d.price_cents === 0 ? 'free' : money(d.price_cents)})` : ''}` : ''}${d.coverage === 'unpaid' ? ' (unpaid)' : ''}`,
  'booking.waitlisted': (d) => `${d.client_name} joined the waitlist for ${d.session_name}`,
  'booking.canceled': (d) => `${d.client_name} canceled ${d.session_name}${d.late ? ' (late)' : ''}`,
  'session.canceled': (d) => `${d.name} canceled${d.reason ? `: ${d.reason}` : ''}`,
  'enrollment.created': (d) => `${d.client_name} ${d.registration ? 'registered for' : 'took a standing spot in'} ${d.series_name}`,
  'family.waiver_signed': (d) => `${d.guardian_name} signed the waiver`,
  'team_contract.created': (d) => `New team contract: ${d.org_name} ${d.team_name}, ${money(d.monthly_cents)}/month`,
  'team_invoice.created': (d) => `Invoice ${d.number} to ${d.org_name}: ${money(d.amount_cents)}, due ${date(d.due_on)}`,
  'team_invoice.paid': (d) => `${d.org_name} paid invoice ${d.number} (${money(d.amount_cents)}, ${d.method})`,
  'team_invoice.overdue': (d) => `Invoice ${d.number} to ${d.org_name} is past due`,
  'team_invoice.voided': (d) => `Invoice ${d.number} voided`,
  'team_invoice.paid_twice': (d) => `Invoice ${d.number} was paid online after it was already ${d.status === 'void' ? 'voided' : 'paid'}: ${money(d.amount_cents)} to refund or credit`,
  'results.recorded': (d) => `${d.count} test ${d.count === 1 ? 'result' : 'results'} recorded for ${d.athletes} ${d.athletes === 1 ? 'athlete' : 'athletes'}${d.source && d.source !== 'manual' ? ` (${d.source.replace(/^(csv|api):/, '')})` : ''}`,
  'performance.pr': (d) => `New PR: ${d.athlete_name}, ${d.test_name} ${fmtResult(d.value, d.unit, 2)}${d.side ? ` (${d.side === 'L' ? 'left' : 'right'})` : ''}`,
  'testing.shared': (d) => `${d.name} shared with families${d.families_notified ? ` (${d.families_notified} emailed)` : ''}`,
  'family.signed_up': (d) => `New family signed up: ${d.parent_name} with ${d.athletes.map((a) => a.name).join(', ')}`,
  'family.deletion_requested': (d) => `${d.requested_by} asked for the ${d.family_name}'s data to be deleted`,
  'family.deleted': (d) => `A family's data was deleted (${d.athletes} ${d.athletes === 1 ? 'athlete' : 'athletes'})`,
  'clients.imported': (d) => `${d.athletes} clients imported${d.filename ? ` from ${d.filename}` : ''}`,
  'queue.linked': (d) => `${d.count} waiting ${d.count === 1 ? 'result' : 'results'} linked to ${d.athlete_name} (${d.athlete_id})${d.remembered ? ', device remembered' : ''}`,
  'integration.synced': (d) => `${d.results} results synced from ${d.provider === 'hawkin' ? 'Hawkin Dynamics' : d.provider}`,
  'badge.awarded': (d) => `${d.client_name} earned the ${d.badge_name} badge`,
  'course.completed': (d) => `${d.client_name} finished the course ${d.course_title}`,
  'lead.created': (d) => `${d.parent_name ?? 'A family'} asked about training${d.athlete_name ? ` for ${d.athlete_name}` : ''}`,
  'lead.updated': (d) => (d.status ? `A lead moved to ${String(d.status ?? '').replace('_', ' ')}` : d.coach_name ? `A lead was given to ${d.coach_name}` : 'A lead was taken back from its coach'),
  'lead.stage_changed': (d) => `A lead moved from ${String(d.from ?? '').replace('_', ' ')} to ${String(d.to ?? '').replace('_', ' ')}${d.auto && d.reason ? ` (${d.reason.toLowerCase()})` : ''}`,
  'lead.converted': () => 'A lead became a client',
  'leads.imported': (d) => `${d.count} ${d.count === 1 ? 'lead' : 'leads'} imported`,
  'pay_link.created': (d) => `Pay link made${d.amount_cents == null ? '' : ` for ${money(d.amount_cents)}`}`,
  'pay_link.paid': (d) => `Pay link paid${d.amount_cents == null ? '' : `: ${money(d.amount_cents)}`}`,
  'progress_note.approved': () => 'A progress note for parents was approved',
  'session.messaged': (d) => `${d.by} emailed ${d.families} ${d.families === 1 ? 'family' : 'families'} about ${d.session_name}`,
  'client.card_updated': (d) => d.card_last4 ? `${d.client_name} saved a card ending ${d.card_last4}` : `${d.client_name}'s saved card was removed`
};
const METHOD_LABEL = { tap_to_pay: 'Tap to Pay', reader: 'Front-desk reader', card_on_file: 'Card on file', cash: 'Cash', online: 'Pay link', balance: 'Prepaid balance' };

// Today keeps a little state between its one-minute refreshes: the check-in search, the activity filter and how much of
// the feed is showing. A refresh asked for while one is running runs once more afterwards, so two quick check-ins in a
// row both show.
const todayUi = { q: '', filter: '', shown: 20, running: null, queued: false };
let todayTimer = null;
function refreshToday(main) {
  if (todayUi.running) { todayUi.queued = true; return todayUi.running; }
  todayUi.running = keepPlace(() => viewToday(main)).catch(() => {}).finally(() => {
    todayUi.running = null;
    if (todayUi.queued) { todayUi.queued = false; refreshToday(main); }
  });
  return todayUi.running;
}
const ACTIVITY_FILTERS = { '': 'Everything', checkins: 'Check-ins', bookings: 'Bookings', training: 'Training', testing: 'Testing', clients: 'Clients', money: 'Money' };

async function viewToday(main) {
  const staff = state.user.role !== 'front_desk';
  const mineSpots = state.user.role === 'coach' && hashQuery().get('mine') === '1';     // coaches: "My classes only" on the open-spots list
  const [d, rev, board, spots, team, feed] = await Promise.all([get('/v1/dashboard'), isOwner() ? get('/v1/reports/revenue') : null, get('/v1/today'),
    staff ? get(`/v1/open-spots${mineSpots ? '?coach_id=me' : ''}`).catch(() => null) : null, isOwner() ? get('/v1/coach-summary').catch(() => null) : null,
    get(`/v1/activity?limit=${todayUi.shown}${todayUi.filter ? `&filter=${todayUi.filter}` : ''}`).catch(() => ({ data: [], next: null, filters: [] }))]);
  tzName = board.timezone;
  const refresh = () => refreshToday(main);
  const first = (n) => n.split(' ')[0];

  // Today's sessions: On now / Next / Done, coach, how many are checked in; tomorrow in one line.
  const tm = board.tomorrow;
  const agendaPanel = panel('Today\'s sessions', { subtitle: board.sessions.length ? `${board.sessions.reduce((t, x) => t + x.booked_count, 0)} athletes booked · ${board.sessions.reduce((t, x) => t + x.attended_count, 0)} checked in` : null, action: h('a', { class: 'dp-btn dp-btn--secondary', href: '#/schedule' }, 'Full schedule') },
    board.sessions.length ? board.sessions.map((x) => sessionRow(x, { showState: true, state: x.state })) : h('p', { class: 'muted' }, 'Nothing on the schedule today.'),
    h('p', { class: 'small muted', style: 'margin:12px 0 0' }, tm.sessions ? `Tomorrow: ${nplural(tm.sessions, 'session')}, first at ${timeOf(tm.first_at)}, ${tm.booked} booked.` : 'Tomorrow: nothing scheduled.'));

  // Check in: everyone booked today, still to arrive first. Search by name or Athlete ID; Enter checks in the only match.
  const search = input({ type: 'search', placeholder: 'Name or Athlete ID', 'aria-label': 'Find someone to check in', value: todayUi.q, 'data-focus': 'checkin-search', autocomplete: 'off' });
  const rows = h('div', { class: 'stack-tight' });
  const flagBadge = (text, tone = 'warn', title) => h('span', { class: `dp-badge dp-badge--${tone}`, title }, text);
  const checkIn = async (a, button) => {
    await busy(button, async () => {
      await post(`/v1/bookings/${a.booking_id}/attendance`, { status: 'attended' });
      todayUi.q = '';
      undoToast(`${a.name} checked in for ${a.session_name}.`, async () => { try { await post(`/v1/bookings/${a.booking_id}/attendance`, { status: a.status === 'no_show' ? 'no_show' : 'booked' }); toast(`${first(a.name)} is no longer checked in.`); } catch (e) { toast(e.message, 'warn'); } refresh(); });
      await refresh();
      document.querySelector('[data-focus="checkin-search"]')?.focus({ preventScroll: true });
    });
  };
  const arrivalRow = (a) => {
    const here = a.status === 'attended', over = !here && a.state === 'done';
    return h('div', { class: 'list-item', style: 'flex-wrap:wrap' },
      h('button', { type: 'button', class: 'dp-ex-log', style: 'min-width:92px', 'data-focus': `ck-${a.booking_id}`, 'aria-pressed': String(here), 'aria-label': `${here ? 'Undo check-in for' : 'Check in'} ${a.name}`,
        onClick: (e) => here ? busy(e.currentTarget, async () => { await post(`/v1/bookings/${a.booking_id}/attendance`, { status: 'booked' }); toast(`${first(a.name)} is no longer checked in.`); await refresh(); }) : checkIn(a, e.currentTarget) }, here ? 'Here' : 'Check in'),
      h('div', { class: 'grow stack-tight', style: 'min-width:180px' },
        h('a', { href: `#/clients/${a.client_id}`, class: 'strong', style: 'color:var(--steel)' }, a.name),
        h('span', { class: 'small muted' }, `${timeOf(a.starts_at)} ${a.session_name}${a.athlete_id ? ` · ${a.athlete_id}` : ''}`),
        over ? h('span', { class: 'small muted' }, a.status === 'no_show' ? 'Marked no-show.' : 'Session over, not checked in.') : null,
        a.medical ? h('span', { class: 'small warn-text' }, `Medical: ${a.medical}`) : null),
      h('div', { class: 'row wrap', style: 'gap:6px' },
        a.birthday ? flagBadge('Birthday', 'good') : null, a.no_waiver ? flagBadge('No waiver') : null, a.unpaid ? flagBadge('Unpaid') : null,
        a.flags.length ? flagBadge('Rough check-in', 'warn', a.flags.join(', ')) : null));
  };
  const drawArrivals = () => {
    const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = board.arrivals.filter((a) => words.every((w) => `${a.name} ${a.athlete_id ?? ''}`.toLowerCase().includes(w)));
    fill(rows, list.length ? list.slice(0, words.length ? 50 : 40).map(arrivalRow) : h('p', { class: 'muted', style: 'margin:0' }, words.length ? `Nobody booked today matches "${search.value.trim()}".` : 'Nobody is booked today.'),
      list.length > 40 && !words.length ? h('p', { class: 'small muted', style: 'margin:0' }, `${list.length - 40} more. Search to find them.`) : null);
  };
  search.addEventListener('input', () => { todayUi.q = search.value; drawArrivals(); });
  search.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return;
    const list = board.arrivals.filter((a) => a.status !== 'attended' && words.every((w) => `${a.name} ${a.athlete_id ?? ''}`.toLowerCase().includes(w)));
    if (list.length === 1) return checkIn(list[0], null);
    toast(list.length ? `${list.length} people match. Tap the right one.` : board.arrivals.some((a) => words.every((w) => `${a.name} ${a.athlete_id ?? ''}`.toLowerCase().includes(w))) ? 'Already checked in.' : `Nobody booked today matches "${search.value.trim()}".`, 'warn');
  });
  drawArrivals();
  const hereCount = board.arrivals.filter((a) => a.status === 'attended').length;
  const checkinPanelEl = board.arrivals.length ? panel(`Check in · ${hereCount} of ${board.arrivals.length} here`, { subtitle: 'Still to arrive first. Tap Check in, or type a name and press Enter. Tap Here to undo.' }, search, rows) : null;

  // Needs your attention: money items (owner), unpaid bookings to collect at the door, rough check-ins, and the rest.
  const attention = d.attention.map((a) => {
    const link = h('a', { href: `#/clients/${a.client_id}`, class: 'strong', style: 'color:var(--steel)' }, a.name);
    if (a.kind === 'payment_failed') return h('div', { class: 'list-item' },
      h('div', { class: 'grow stack-tight' }, link, h('span', { class: 'small muted' }, `${money(a.amount_cents)} for ${a.plan_name} declined ${a.attempts}×. ${a.next_retry_at ? 'Auto-retry ' + date(a.next_retry_at) + '.' : 'No more automatic retries: ask the family to update their card.'}`)),
      btn('Retry charge', (e) => {
        if (!confirm(`Charge ${money(a.amount_cents)} for ${a.plan_name} to ${first(a.name)}'s card on file now?`)) return;
        busy(e.currentTarget, async () => {
          const inv = await post(`/v1/invoices/${a.invoice_id}/retry`);
          inv.status === 'paid' ? toast(`Charged ${money(a.amount_cents)}. ${first(a.name)} is paid up.`) : toast(`Declined again. Send ${first(a.name)}'s family a pay link from their client page so they can add a new card.`, 'warn');
          refresh();
        });
      }, 'outline'));
    if (a.kind === 'team_invoice_overdue') return h('div', { class: 'list-item' },
      h('div', { class: 'grow stack-tight' }, h('a', { href: `#/teams/${a.contract_id}`, class: 'strong', style: 'color:var(--steel)' }, `${a.name} · ${a.team_name}`), h('span', { class: 'small muted' }, `Invoice ${a.number} for ${money(a.amount_cents)} was due ${date(a.due_on)}. Reminders go out weekly.`)),
      h('a', { class: 'dp-btn dp-btn--outline', href: `#/teams/${a.contract_id}` }, 'Open team'));
    if (a.kind === 'late_charge') return h('div', { class: 'list-item', style: 'flex-wrap:wrap' },
      h('div', { class: 'grow stack-tight', style: 'min-width:200px' }, link,
        h('span', { class: `small ${a.late_outcome === 'refunded' ? 'muted' : 'warn-text'}` }, a.late_outcome === 'refunded'
          ? `The bank approved a ${money(a.amount_cents)} membership charge after ${a.late_reason}. It was refunded to the card automatically.`
          : `The bank approved a ${money(a.amount_cents)} membership charge after ${a.late_reason}, and the automatic refund didn't work${a.refund_error ? ` (${a.refund_error})` : ''}. Refund payment ${a.ref} in the Stripe dashboard.`)),
      h('div', { class: 'row wrap', style: 'gap:6px' },
        btn('Open invoice', () => invoiceDialog(a.invoice_id), 'ghost'),
        btn('Mark handled', (e) => busy(e.currentTarget, async () => { await post(`/v1/invoices/${a.invoice_id}/charges/${a.charge_id}/handled`); toast('Marked handled.'); refresh(); }), 'outline')));
    if (a.kind === 'deletion_request') return h('div', { class: 'list-item' },
      h('div', { class: 'grow stack-tight' }, h('span', { class: 'strong' }, `${a.family_name} asked for their data to be deleted`), h('span', { class: 'small muted' }, `Requested by ${a.requested_by.split(' <')[0]} ${ago(a.created_at)}.`)),
      h('a', { class: 'dp-btn dp-btn--outline', href: '#/settings?tab=requests' }, 'Review'));
    if (a.kind === 'new_leads') return h('div', { class: 'list-item' },
      h('div', { class: 'grow stack-tight' }, h('span', { class: 'strong' }, a.count === 1 ? `${a.name} asked about training` : `${a.count} families asked about training this week`), h('span', { class: 'small muted' }, 'They got an automatic thank-you with the sign-up link. A personal call or text wins most of them.')),
      h('a', { class: 'dp-btn dp-btn--outline', href: '#/leads' }, 'See leads'));
    if (a.kind === 'monthly_reports') return h('div', { class: 'list-item', style: 'flex-wrap:wrap' },
      h('div', { class: 'grow stack-tight', style: 'min-width:220px' }, h('span', { class: 'strong' }, `${a.count === 1 ? `${a.items[0].name}'s` : a.count} monthly ${a.count === 1 ? 'report is' : 'reports are'} ready to send`),
        h('span', { class: 'small muted' }, `${new Date(`${a.month}-15T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })}: read it, add your line, send it to the parents.`)),
      h('a', { class: 'dp-btn dp-btn--outline', href: `#/programs/monthly?month=${a.month}` }, 'Review'));
    // Many steps waiting: one line per athlete with one-tap answers for all of theirs (version 102).
    if (a.kind === 'progressions' && a.count > 1 && a.athletes?.length) return h('div', { class: 'stack-tight' },
      h('span', { class: 'strong' }, `${a.count} progression steps are waiting for your OK${a.athlete_count > 1 ? `, for ${a.athlete_count} athletes` : ''}`),
      a.athletes.map((x) => h('div', { class: 'list-item', style: 'flex-wrap:wrap' },
        h('div', { class: 'grow stack-tight', style: 'min-width:200px' }, h('span', { class: 'strong' }, `${x.name}: ${x.count} ${x.count === 1 ? 'step' : 'steps'}`), h('span', { class: 'small muted' }, 'Two workouts in a row hit every set at the top of the range.')),
        h('div', { class: 'row wrap', style: 'gap:6px' },
          btn('Approve all', (e) => { if (x.count > 1 && !confirm(`Approve all ${x.count} steps for ${first(x.name)}?`)) return; busy(e.currentTarget, async () => { await post(`/v1/clients/${x.client_id}/progressions/decide-all`, { decision: 'approve' }); toast(`${x.count} ${x.count === 1 ? 'step' : 'steps'} approved for ${first(x.name)}.`); refresh(); }); }, 'outline'),
          btn('Not yet to all', (e) => busy(e.currentTarget, async () => { await post(`/v1/clients/${x.client_id}/progressions/decide-all`, { decision: 'dismiss' }); toast('Dismissed. Two more good workouts bring each one back.'); refresh(); }), 'ghost'),
          h('a', { class: 'dp-btn dp-btn--ghost', href: `#/clients/${x.client_id}?tab=training` }, 'Review')))),
      a.athlete_count > a.athletes.length ? h('span', { class: 'small muted' }, `And ${a.athlete_count - a.athletes.length} more athletes.`) : null,
      h('span', { class: 'small muted' }, 'Too many for one athlete? Turn adaptive programming off on their Training tab.'));
    if (a.kind === 'progressions') return h('div', { class: 'list-item', style: 'flex-wrap:wrap' },
      h('div', { class: 'grow stack-tight', style: 'min-width:220px' }, h('span', { class: 'strong' }, a.count === 1 ? `${a.items[0].name} is ready for ${a.items[0].text} on ${a.items[0].exercise_name}` : `${a.count} progression steps are waiting for your OK`),
        h('span', { class: 'small muted' }, a.count === 1 ? 'Two workouts in a row hit every set at the top of the range.' : a.items.map((x) => `${x.name}: ${x.text} ${x.exercise_name}`).join(' · '))),
      h('div', { class: 'row wrap', style: 'gap:6px' },
        a.count === 1 ? btn('Approve', (e) => busy(e.currentTarget, async () => { await post(`/v1/progressions/${a.items[0].id}/approve`); toast(`${first(a.items[0].name)} steps up ${a.items[0].text} on ${a.items[0].exercise_name}.`); refresh(); }), 'outline') : null,
        a.count === 1 ? btn('Not yet', (e) => busy(e.currentTarget, async () => { await post(`/v1/progressions/${a.items[0].id}/dismiss`); toast('Dismissed. Two more good workouts bring it back.'); refresh(); }), 'ghost') : null,
        a.count === 1 && a.items[0].slot ? slotLink(a.items[0].slot, 'ghost') : null,
        h('a', { class: 'dp-btn dp-btn--outline', href: `#/clients/${a.items[0].client_id}?tab=training` }, a.count === 1 ? 'Open' : 'Review')));
    if (a.kind === 'weekly_notes') return h('div', { class: 'list-item' },
      h('div', { class: 'grow stack-tight' }, h('span', { class: 'strong' }, `${a.count} weekly ${a.count === 1 ? 'note is' : 'notes are'} drafted and waiting`), h('span', { class: 'small muted' }, 'Read each line, change the words, send. Athletes see it on their Workout tab.')),
      h('a', { class: 'dp-btn dp-btn--outline', href: '#/programs' }, 'Review'));
    if (a.kind === 'plan_adjustments') return h('div', { class: 'stack-tight' }, a.items.map((x) => h('div', { class: 'list-item', style: 'flex-wrap:wrap' },
      h('div', { class: 'grow stack-tight', style: 'min-width:220px' }, h('span', { class: 'strong' }, `${x.name}: ${x.kind === 'shift' ? 'a missed week' : x.kind === 'minimum' ? 'a minimum week' : 'ready for the next phase'}`), h('span', { class: 'small muted' }, x.text)),
      h('div', { class: 'row wrap', style: 'gap:6px' },
        btn('Approve', (e) => busy(e.currentTarget, async () => { await post(`/v1/plan-adjustments/${x.id}/approve`); toast(`${first(x.name)}'s plan adjusted.`); refresh(); }), 'outline'),
        btn('Not yet', (e) => busy(e.currentTarget, async () => { await post(`/v1/plan-adjustments/${x.id}/dismiss`); toast('Dismissed.'); refresh(); }), 'ghost'),
        h('a', { class: 'dp-btn dp-btn--ghost', href: `#/clients/${x.client_id}?tab=training` }, 'Open')))));
    if (a.kind === 'startups') return h('div', { class: 'stack-tight' }, a.items.map((x) => h('div', { class: 'list-item', style: 'flex-wrap:wrap' },
      h('div', { class: 'grow stack-tight', style: 'min-width:220px' },
        h('span', { class: 'strong' }, x.outcome === 'assigned' ? `${x.name} started ${x.program_name} on their own` : x.outcome === 'suggested' ? `${x.name} is ready for ${x.program_name}` : `${x.name} needs a program`),
        h('span', { class: 'small muted' }, `${x.by === 'parent' ? 'A parent answered' : 'Answered'} the start-up questions ${ago(x.at).toLowerCase()}: ${x.answers}.${x.outcome === 'no_match' ? ' No start-up rule fits; pick a program on their Training tab or add a rule.' : ''}`)),
      h('div', { class: 'row wrap', style: 'gap:6px' },
        x.outcome === 'suggested' ? btn('Approve', (e) => busy(e.currentTarget, async () => { await post(`/v1/clients/${x.client_id}/training-profile/approve`); toast(`${first(x.name)} is on ${x.program_name}.`); refresh(); }), 'outline') : null,
        x.outcome === 'assigned' ? btn('Got it', (e) => busy(e.currentTarget, async () => { await post(`/v1/clients/${x.client_id}/training-profile/seen`); refresh(); }), 'ghost') : null,
        h('a', { class: 'dp-btn dp-btn--outline', href: `#/clients/${x.client_id}?tab=training` }, x.outcome === 'no_match' ? 'Pick a program' : 'Open')))));
    if (a.kind === 'form_checks') return h('div', { class: 'list-item' },
      h('div', { class: 'grow stack-tight' }, h('span', { class: 'strong' }, a.count === 1 ? `${a.items[0].name} sent a form check (${a.items[0].exercise_name})` : `${a.count} form checks are waiting for an answer`),
        h('span', { class: 'small muted' }, a.count === 1 ? `Sent ${ago(a.items[0].sent_at).toLowerCase()}. Watch it and answer on their client page.` : a.items.map((x) => `${x.name}: ${x.exercise_name}`).join(' · '))),
      h('a', { class: 'dp-btn dp-btn--outline', href: `#/clients/${a.items[0].client_id}?tab=form-checks` }, a.count === 1 ? 'Watch' : 'Start'));
    if (a.kind === 'replies') return h('div', { class: 'list-item' },
      h('div', { class: 'grow stack-tight' }, h('span', { class: 'strong' }, a.count === 1 ? `${a.items[0].author ?? a.items[0].name} wrote back about ${first(a.items[0].name)}` : `${a.count} athletes have new replies`), h('span', { class: 'small muted' }, a.items.map((x) => `${x.name} (${x.count})`).join(' · '))),
      h('a', { class: 'dp-btn dp-btn--outline', href: `#/clients/${a.items[0].client_id}` }, 'Read'));
    if (a.kind === 'low_stock') return h('div', { class: 'list-item' },
      h('div', { class: 'grow stack-tight' }, h('span', { class: 'strong' }, a.count === 1 ? `${a.items[0].name} is running low` : `${a.count} items are running low`), h('span', { class: 'small muted' }, a.items.map((x) => `${x.name}: ${x.on_hand <= 0 ? 'out' : `${x.on_hand} left`}`).join(' · '))),
      h('a', { class: 'dp-btn dp-btn--outline', href: '#/sell/inventory' }, 'Inventory'));
    if (a.kind === 'results_waiting') return h('div', { class: 'list-item' },
      h('div', { class: 'grow stack-tight' }, h('span', { class: 'strong' }, `${a.count} test ${a.count === 1 ? 'result is' : 'results are'} waiting to be linked`), h('span', { class: 'small muted' }, `From ${a.groups} unrecognized ${a.groups === 1 ? 'athlete' : 'athletes'}. They stay out of every profile until ${a.can_link === false ? 'a coach links' : 'you link'} them.`)),
      a.can_link === false ? null : h('a', { class: 'dp-btn dp-btn--outline', href: '#/testing/queue' }, 'Link them'));
    if (a.kind === 'trial_ending') return h('div', { class: 'list-item' },
      h('div', { class: 'grow stack-tight' }, link, h('span', { class: 'small muted' }, `Free trial ends ${date(a.trial_ends_at)}. First charge ${money(a.amount_cents)}.`)),
      h('a', { class: 'dp-btn dp-btn--outline', href: `#/clients/${a.client_id}` }, 'View client'));
    if (a.kind === 'sale_pending') return h('div', { class: 'list-item' },
      h('div', { class: 'grow stack-tight' }, h('span', { class: 'strong' }, a.name), h('span', { class: 'small muted' }, `${a.amount_cents == null ? '' : `${money(a.amount_cents)} `}${METHOD_LABEL[a.method]} payment at ${a.location_name} is still waiting.`)),
      h('a', { class: 'dp-btn dp-btn--outline', href: '#/sell' }, 'Review'));
    return h('div', { class: 'list-item' },
      h('div', { class: 'grow stack-tight' }, link, h('span', { class: 'small muted' }, `No workout logged since ${date(a.last_workout_at)}.`)),
      h('a', { class: 'dp-btn dp-btn--outline', href: `#/clients/${a.client_id}` }, 'Check in'));
  });
  const unpaid = board.sessions.filter((x) => x.unpaid_count && x.state !== 'done').map((x) => h('div', { class: 'list-item' },
    h('div', { class: 'grow stack-tight' }, h('span', { class: 'strong' }, `${nplural(x.unpaid_count, 'unpaid booking')} in ${x.name}`), h('span', { class: 'small muted' }, `${timeOf(x.starts_at)} today. Collect at check-in: card on file, cash or Tap to Pay.`)),
    h('a', { class: 'dp-btn dp-btn--outline', href: `#/schedule/${x.id}` }, 'Open roster')));
  const reviewed = async (f, button) => busy(button, async () => {
    const r = await post('/v1/today/follow-ups', { key: f.key, action: 'reviewed' });
    undoToast(r.message, async () => { await del(`/v1/today/follow-ups/${r.id}`).catch((e) => toast(e.message, 'warn')); refresh(); });
    refresh();
  });
  const flagItems = board.flags.map((f) => h('div', { class: 'list-item', style: 'align-items:flex-start;flex-wrap:wrap' },
    h('div', { class: 'grow stack-tight', style: 'min-width:200px' }, h('a', { href: `#/clients/${f.client_id}`, class: 'strong', style: 'color:var(--steel)' }, `${f.name}: rough check-in ${f.today ? 'today' : 'yesterday'}`),
      h('span', { class: 'small warn-text' }, f.flags.join(' · ')),
      h('span', { class: 'small muted' }, f.session ? `Trains today at ${timeOf(f.session.starts_at)} (${f.session.name}).` : 'Not training here today.'),
      f.note ? h('span', { class: 'small muted' }, `"${f.note}"`) : null),
    staff ? btn('Mark reviewed', (e) => reviewed(f, e.currentTarget), 'ghost', { 'aria-label': `Mark ${f.name}'s check-in as reviewed` }) : h('a', { class: 'dp-btn dp-btn--ghost', href: `#/clients/${f.client_id}` }, 'Open')));
  const allAttention = [...unpaid, ...flagItems, ...attention];

  // Follow-ups (owners and coaches): athletes to check on, with a note, a call or "Reached out" that hides them for a week.
  const followPanel = !board.follow_ups ? null : (() => {
    const snooze = async (r, action, button, note) => busy(button, async () => {
      const out = await post('/v1/today/follow-ups', { key: r.key, action, note });
      undoToast(out.message, async () => { await del(`/v1/today/follow-ups/${out.id}`).catch((e) => toast(e.message, 'warn')); refresh(); });
      refresh();
    });
    const noteDialog = (r) => {
      const msg = textarea(`Hi ${first(r.name)}, we've missed you at training. Everything OK? Book your next session in the app, or reply and let us know how you're doing.`, { maxlength: '2000', style: 'min-height:120px' });
      let sent = false;     // the note went out; a failed "hide" retried from here never sends it twice
      teamDialog(`Send ${first(r.name)} a note`, h('div', { class: 'stack' }, h('p', { class: 'small muted', style: 'margin:0' }, `It shows in ${first(r.name)}'s app and their parents get an email. They come off Today for a week.`), field('Note', msg)),
        [{ label: 'Send note', variant: 'primary', onClick: async () => {
          if (!sent) { await post(`/v1/clients/${r.client_id}/messages`, { body: msg.value }); sent = true; }
          await post('/v1/today/follow-ups', { key: r.key, action: 'noted', note: 'Sent a note' });
          toast(`Note sent to ${first(r.name)}.`); refresh();
        } }, { label: 'Cancel', variant: 'ghost' }]);
      msg.focus();
    };
    const row = (r) => h('div', { class: 'list-item', style: 'flex-wrap:wrap' },
      h('div', { class: 'grow stack-tight', style: 'min-width:200px' }, h('a', { href: `#/clients/${r.client_id}`, class: 'strong', style: 'color:var(--steel)' }, r.name, r.family_name ? h('span', { class: 'small muted' }, ` · ${r.family_name}`) : null), h('span', { class: 'small muted' }, r.reasons.join(' · '))),
      h('div', { class: 'row wrap', style: 'gap:6px' },
        btn('Send a note', () => noteDialog(r), 'outline', { 'aria-label': `Send ${r.name} a note` }),
        r.phone ? h('a', { class: 'dp-btn dp-btn--ghost', href: `tel:${r.phone}`, 'aria-label': `Call ${r.name}'s family` }, 'Call') : null,
        btn('Reached out', (e) => snooze(r, 'reached_out', e.currentTarget), 'ghost', { 'aria-label': `Mark ${r.name} as reached out` })));
    const done = board.followed_up.filter((z) => z.kind === 'risk');
    const doneList = done.length ? h('details', { style: 'margin-top:8px' }, h('summary', { class: 'small', style: 'cursor:pointer;min-height:44px;display:flex;align-items:center' }, `Followed up lately (${done.length})`),
      done.map((z) => h('div', { class: 'list-item' }, h('div', { class: 'grow stack-tight' }, h('span', null, z.name), h('span', { class: 'small muted' }, `${z.label} by ${z.created_by} ${ago(z.created_at).toLowerCase()}${z.note && z.note !== 'Sent a note' ? `: "${z.note}"` : ''}. Back on Today after ${ymd(z.until)}.`)),
        btn('Bring back', (e) => busy(e.currentTarget, async () => { const r = await del(`/v1/today/follow-ups/${z.id}`); toast(r.message); refresh(); }), 'ghost', { 'aria-label': `Bring ${z.name} back to Today` })))) : null;
    if (!board.follow_ups.length && !done.length) return null;
    return panel(`Athletes to check on${board.follow_ups.length ? ` (${board.follow_ups.length})` : ''}`, { subtitle: 'Coming less, nothing booked, or other signs they may be drifting away. A quick note or call usually brings them back.' },
      board.follow_ups.length ? board.follow_ups.map(row) : h('p', { class: 'muted', style: 'margin:0' }, 'Everyone is followed up.'), doneList);
  })();

  const bdays = board.birthdays.length ? panel('Birthdays this week', {}, board.birthdays.map((b) => h('div', { class: 'list-item' },
    h('a', { class: 'grow strong', href: `#/clients/${b.client_id}`, style: 'color:var(--steel)' }, b.name),
    h('span', { class: `small ${b.today ? 'good-text' : 'muted'}` }, `${b.today ? 'Today' : shortDate(b.date)} · turns ${b.turning}`)))) : null;

  // Recent activity: newest first, filters, Show more; the exact time on hover.
  const act = h('div');
  const filters = ['', ...(feed.filters ?? [])];
  const drawActivity = (data, next) => fill(act,
    h('div', { class: 'row wrap tm-views', role: 'group', 'aria-label': 'Show activity', style: 'margin-bottom:8px' }, filters.map((k) => h('button', { type: 'button', class: 'tm-view', 'aria-pressed': String(todayUi.filter === k),
      onClick: async (e) => busy(e.currentTarget, async () => { todayUi.filter = k; todayUi.shown = 20; const f = await get(`/v1/activity?limit=20${k ? `&filter=${k}` : ''}`); drawActivity(f.data, f.next); }) }, ACTIVITY_FILTERS[k] ?? k))),
    data.length ? data.map((ev) => h('div', { class: 'list-item' },
      h('div', { class: 'small muted', style: 'width:92px;flex-shrink:0', title: tzFmt(ev.created_at, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) }, ago(ev.created_at)),
      h('div', { class: 'grow' }, (EVENT_TEXT[ev.type] || (() => ev.type))(ev.data)))) : h('p', { class: 'muted' }, todayUi.filter ? 'Nothing like that yet.' : 'Activity shows up here as clients join, pay and train.'),
    next ? btn('Show more', (e) => busy(e.currentTarget, async () => { const f = await get(`/v1/activity?limit=20&before=${encodeURIComponent(next)}${todayUi.filter ? `&filter=${todayUi.filter}` : ''}`); todayUi.shown = data.length + f.data.length; drawActivity([...data, ...f.data], f.next); }), 'ghost') : null);
  drawActivity(feed.data, feed.next);

  const revPanel = !rev ? null : panel('Revenue by location', { subtitle: `This month. In-person sales plus ${money(rev.memberships_cents)} from ${rev.membership_payments} membership ${rev.membership_payments === 1 ? 'payment' : 'payments'}.`, action: h('a', { class: 'dp-btn dp-btn--secondary', href: '#/sell' }, 'New sale') },
    rev.locations.length ? rev.locations.map((l) => h('div', { class: 'list-item' }, h('span', { class: 'grow' }, l.name), h('span', { class: 'small muted' }, `${l.sales} ${l.sales === 1 ? 'sale' : 'sales'}`), h('span', { style: 'font:600 22px/1 var(--font-display);min-width:96px;text-align:right' }, money(l.cents))))
      : h('p', { class: 'muted' }, 'Add your facility, parks and mobile location in Point of sale setup to track where you earn.'));
  const dateLine = tzFmt(board.now, { weekday: 'long', month: 'long', day: 'numeric' });
  const parentSlot = h('div');
  if (isOwner()) parentRequestsPanel().then((p) => fill(parentSlot, p)).catch(() => {});
  fill(main,
    header('Today', `${dateLine}. ${isOwner() ? 'How the business is doing, and anything that needs a decision.' : `Hi ${first(state.user.name)}. Today's sessions and anything that needs you.`}`, addClientBtn()),
    pulseBlock(d.pulse),
    parentSlot,
    todayTasksPanel(board.tasks, refresh),
    agendaPanel,
    checkinPanelEl,
    h('div', { class: 'grid grid-2' },
      panel(`Needs your attention${allAttention.length ? ` (${allAttention.length})` : ''}`, {}, allAttention.length ? allAttention : h('p', { class: 'muted' }, 'Nothing waiting. Every client is paid up and training.')),
      h('div', { class: 'stack', style: 'gap:24px' }, trainingWeekPanel(board.training), followPanel, bdays, followPanel || bdays ? null : panel('Birthdays this week', {}, h('p', { class: 'muted', style: 'margin:0' }, 'No birthdays this week.')))),
    team ? coachesPanel(team) : null,
    spots ? spotsPanel(spots, { mine: mineSpots }) : null,
    teamFeedPanel(),
    panel('Recent activity', {}, act),
    revPanel);
  // Refresh every minute while Today is open, unless someone is typing or a dialog is open.
  clearInterval(todayTimer);
  todayTimer = setInterval(() => {
    const onToday = !location.hash || /^#\/?today/.test(location.hash);
    if (!onToday) { clearInterval(todayTimer); return; }
    const el = document.activeElement;
    if (document.hidden || document.querySelector('dialog[open]') || (el && ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) && el.dataset.focus !== 'checkin-search')) return;
    refreshToday(main);
  }, 60000);
}

// The small-print summary under Today's header: many numbers, each with one line of detail. Tiles open the screen behind them.
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '–');
function pulseTile(label, value, detail, { tone, href } = {}) {
  const body = [h('div', { class: 'pulse-label' }, label), h('div', { class: `pulse-value${tone ? ' pulse-value--' + tone : ''}` }, value), detail ? h('div', { class: 'pulse-detail' }, detail) : null];
  return href ? h('a', { class: 'pulse-tile', href }, ...body) : h('div', { class: 'pulse-tile' }, ...body);
}
function pulseBlock(p) {
  if (!p) return null;
  const c = p.clients, att = p.attendance.came + p.attendance.missed, tiles = [];
  if (p.money) {
    const mo = p.money, diff = mo.month.total - mo.same_point_last_month;
    tiles.push(
      pulseTile('Collected this month', money(mo.month.total), mo.same_point_last_month || mo.month.total ? `${diff >= 0 ? '+' : '−'}${money(Math.abs(diff))} vs this point last month` : 'Nothing collected yet', { href: '#/billing' }),
      pulseTile('In person today', money(mo.today_cents), `${mo.today_sales} ${mo.today_sales === 1 ? 'sale' : 'sales'}`, { href: '#/sell' }),
      ...mo.locations.slice(0, 4).map((l) => pulseTile(`At ${l.name}`, money(l.cents), `This month · ${l.sales} ${l.sales === 1 ? 'sale' : 'sales'} in person`, { href: '#/sell' })),
      pulseTile('Monthly recurring', money(mo.mrr_cents), `${money(mo.member_mrr_cents)} members · ${money(mo.team_mrr_cents)} teams`, { href: '#/billing' }),
      pulseTile('Average per member', mo.paying_members ? money(Math.round(mo.member_mrr_cents / mo.paying_members)) : '–', `${mo.paying_members} paying ${mo.paying_members === 1 ? 'member' : 'members'}`, { href: '#/clients?status=current' }),
      pulseTile('Average spend per client', money(mo.avg_spend_cents), `This month · ${mo.paying_clients_this_month} ${mo.paying_clients_this_month === 1 ? 'client' : 'clients'} paid`, { href: '#/billing' }));
  }
  tiles.push(
    pulseTile('Active clients', c.active, `${c.trialing} on trial · ${c.new_this_month} added this month`, { href: '#/clients?status=current' }),
    pulseTile('New members', p.new_members.this_month, p.new_members.this_month ? `This month${p.new_members.trialing ? ` · ${p.new_members.trialing} on trial` : ''}` : 'None yet this month', { tone: p.new_members.this_month ? 'good' : null, href: '#/clients?status=current' }),
    pulseTile('Cancellations', c.canceled_this_month, c.canceled_this_month ? `This month · ${pct(c.canceled_this_month, c.active + c.canceled_this_month)} of members` : 'None this month', { tone: c.canceled_this_month ? 'warn' : null, href: '#/clients' }));
  if (p.money) {
    const mo = p.money;
    tiles.push(
      pulseTile('Failed payments', money(mo.failed_cents), mo.failed_invoices ? `${mo.failed_invoices} ${mo.failed_invoices === 1 ? 'charge' : 'charges'} to retry` : 'Everyone is paid up', { tone: mo.failed_invoices ? 'warn' : null, href: '#/billing' }),
      pulseTile('Team invoices open', money(mo.team_open_cents), mo.team_overdue ? `${money(mo.team_overdue_cents)} overdue on ${mo.team_overdue}` : 'Nothing overdue', { tone: mo.team_overdue ? 'warn' : null, href: '#/teams' }));
  }
  tiles.push(
    pulseTile('Sessions today', p.today.sessions, p.today.capacity ? `${p.today.booked} of ${p.today.capacity} spots filled (${pct(p.today.booked, p.today.capacity)})` : 'Nothing scheduled', { href: '#/schedule' }),
    pulseTile('Attendance, 7 days', pct(p.attendance.came, att), att ? `${p.attendance.came} came · ${p.attendance.missed} no-shows` : 'No sessions checked in yet', { tone: att && p.attendance.came / att < 0.8 ? 'warn' : null }),
    pulseTile('Booked, next 7 days', p.bookings_next_7_days, 'Spots booked on the schedule', { href: '#/schedule' }),
    pulseTile('Workouts logged', p.workouts.last_7_days, `Last 7 days · ${p.workouts.athletes} ${p.workouts.athletes === 1 ? 'athlete' : 'athletes'}`, { tone: p.workouts.last_7_days ? 'good' : null, href: '#/programs' }),
    pulseTile('Most active members', p.most_active.length ? p.most_active[0].name.split(' ')[0] : '–', p.most_active.length ? `30 days · ${p.most_active.map((a) => `${a.name.split(' ')[0]} ${a.sessions + a.workouts}`).join(' · ')}` : 'No sessions or workouts in 30 days', { href: p.most_active.length ? `#/clients/${p.most_active[0].client_id}` : '#/clients' }),
    pulseTile(state.user.role === 'coach' ? 'Your leads this month' : 'Leads this month', p.leads.this_month, `${p.leads.won} signed up · ${p.leads.open} still open`, { href: '#/leads' }));
  return h('section', { class: 'pulse', 'aria-label': 'How the business is doing' }, ...tiles);
}


// Every class families book single spots in (group classes, clinics, camp days) with a spot left in the next 7 days,
// whoever leads it. One tap offers the spots to families who fit; owners can also send a "try it for $X" trial offer.
const offerLine = (o) => [
  o.sent - o.trial_sent > 0 ? `${o.sent - o.trial_sent} offered` : null,
  o.trial_sent ? `Trial offer sent${o.trial_price_cents != null ? ` at ${o.trial_price_cents === 0 ? 'no charge' : money(o.trial_price_cents)}` : ''} to ${o.trial_sent} ${o.trial_sent === 1 ? 'family' : 'families'}` : null,
  o.sent ? `${o.opened} opened, ${o.booked} booked` : null].filter(Boolean).join(' · ');
function spotsPanel(spots, { mine = false } = {}) {
  const auto = spots.mode === 'auto';
  let action = null;
  if (isOwner()) {
    action = select([['suggest', 'Send offers when I tap'], ['auto', 'Send offers automatically'], ['off', 'Don\'t send offers']], { value: spots.mode, 'aria-label': 'Open spot offers', style: 'width:auto' });
    action.addEventListener('change', () => busy(action, async () => { await patch('/v1/settings', { open_spot_offers: action.value }); toast(action.value === 'auto' ? 'Offers go out on their own between 10 am and 7 pm.' : action.value === 'off' ? 'Offers are off. Classes with open spots still show here.' : 'Saved.'); render(); }));
  } else if (state.user.role === 'coach') {
    const box = h('input', { type: 'checkbox', checked: mine });
    box.addEventListener('change', () => { location.hash = box.checked ? '#/today?mine=1' : '#/today'; });
    action = h('label', { class: 'row small', style: 'gap:8px;min-height:44px' }, box, h('span', null, 'My classes only'));
  }
  const subtitle = `Every class with a spot left in the next ${spots.days} days, soonest first. ${auto ? 'Offers go out on their own between 10 am and 7 pm for classes and clinics starting within 30 hours; send the rest by hand.' : spots.mode === 'off' ? 'Offers are off, so nothing goes out.' : 'Offer spots to families who fit: regulars first, then members and recent athletes. First to tap the link gets it.'}`;
  const row = (x) => {
    const n = x.offer_count;
    return h('div', { class: 'list-item', style: 'flex-wrap:wrap' },
      h('div', { style: 'width:76px;flex-shrink:0;font:600 17px/1.1 var(--font-display)' }, timeOf(x.starts_at)),
      h('div', { class: 'grow stack-tight', style: 'min-width:200px' },
        h('a', { href: `#/schedule/${x.id}`, class: 'strong', style: 'color:var(--steel)' }, x.name),
        h('span', { class: 'small muted' }, `${x.location_name} · ${x.coach_name ?? 'No coach set'}`),
        h('span', { class: 'small' }, `${x.booked} of ${x.capacity} booked · `, h('span', { class: x.spots_left <= 2 ? 'warn-text' : '' }, `${x.spots_left} ${x.spots_left === 1 ? 'spot' : 'spots'} left`), ` · ${x.families_who_fit} ${x.families_who_fit === 1 ? 'family fits' : 'families fit'}`),
        x.offers.sent ? h('span', { class: 'small muted' }, offerLine(x.offers)) : null,
        x.can_offer ? null : h('span', { class: 'small muted' }, x.offer_note)),
      h('div', { class: 'row wrap', style: 'gap:8px;margin-left:auto;justify-content:flex-end' },
        kindBadge(x.kind),
        x.can_offer ? btn(`Offer to ${n} ${n === 1 ? 'family' : 'families'}`, (e) => busy(e.currentTarget, async () => {
          const r = await post(`/v1/sessions/${x.id}/offer-spots`); toast(`Offered to ${r.sent} ${r.sent === 1 ? 'family' : 'families'}. First to tap gets it.`); render();
        }), 'outline') : null,
        isOwner() && x.can_trial ? btn('Trial offer', () => trialOfferDialog(x), 'ghost', { title: 'Send "try this session for $X"' }) : null));
  };
  const byDay = new Map();
  for (const x of spots.data) { const k = dayOf(x.starts_at); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(x); }
  const body = !spots.data.length ? [h('p', { class: 'muted' }, mine ? 'Your classes are full for the next week, or you don\'t lead any. Untick My classes only to see everyone\'s.' : 'Every class in the next week is full.')]
    : spots.data.length <= 5 ? spots.data.map(row)
      : [...byDay].map(([day, xs]) => h('div', null, h('div', { class: 'dp-label', style: 'margin-top:12px' }, `${day} · ${xs.reduce((t, x) => t + x.spots_left, 0)} open`), ...xs.map(row)));
  return panel(`Classes with open spots${spots.data.length ? ` (${spots.data.length})` : ''}`, { subtitle, action }, ...body);
}

// Owner only: "try this session for $X". Price (the drop-in by default, $0 = free), how many families, and the message.
async function trialOfferDialog(x) {
  const d = document.getElementById('dialog');
  let p;
  try { p = await get(`/v1/sessions/${x.id}/trial-offer`); } catch (e) { return toast(e.message, 'warn'); }
  const dollars = (c) => (c / 100).toFixed(c % 100 ? 2 : 0);
  const price = input({ type: 'number', inputmode: 'decimal', min: '0', max: dollars(p.max_price_cents), step: '0.01', value: dollars(p.default_price_cents) });
  const count = input({ type: 'number', inputmode: 'numeric', min: '1', max: String(Math.min(p.max_families, Math.max(p.families, 1))), value: String(Math.min(p.families, p.max_families)) });
  const msg = h('textarea', { class: 'dp-input', style: 'min-height:96px', maxlength: '1000' }); msg.value = p.message;
  const err = h('div', { class: 'dp-error', role: 'alert' });
  const preview = h('div', { class: 'small', style: 'white-space:pre-wrap;background:var(--bg);border:1px solid var(--line-subtle);border-radius:8px;padding:12px' });
  const cents = () => (price.value === '' ? NaN : Math.round(Number(price.value) * 100));
  const priceWords = (c) => (c === 0 ? 'free' : money(c));
  const ends = tzFmt(p.expires_at, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const update = () => {
    const c = cents(), ok = Number.isInteger(c) && c >= 0 && c <= p.max_price_cents;
    err.textContent = ok ? '' : `Set a price from $0 (free) to ${money(p.max_price_cents)}.`;
    const pr = ok ? priceWords(c) : '…';
    fill(preview, h('div', { class: 'strong' }, `Subject: Try ${p.session.name} ${c === 0 ? 'free' : `for ${pr}`}: ${ends}`), '\n',
      `Hi Maria,\n\n${(msg.value.trim() || p.message).replaceAll('{athlete}', 'Ava').replaceAll('{price}', pr)}\n\n${p.session.spots_left === 1 ? 'There\'s one spot' : `There are ${p.session.spots_left} spots`}, and the first to book gets ${p.session.spots_left === 1 ? 'it' : 'them'}. The offer ends when the session starts. Book in one tap, no sign-in needed:\n[booking link]`);
  };
  for (const el of [price, msg]) el.addEventListener('input', update);
  update();
  const who = `${p.families} ${p.families === 1 ? 'family fits' : 'families fit'}: the right age, and a regular, a member or here in the last 45 days${p.offered_before ? `. ${p.offered_before} of them already had an open-spot offer for this class and haven't booked; their link switches to this price` : ''}. At most 2 offers a family a day.`;
  fill(d, h('form', { class: 'stack', onSubmit: (e) => { e.preventDefault(); err.textContent = ''; busy(e.submitter, async () => {
    try {
      const r = await post(`/v1/sessions/${x.id}/trial-offer`, { price_cents: cents(), max_families: Number(count.value), message: msg.value });
      d.close(); toast(`Trial offer sent to ${r.sent} ${r.sent === 1 ? 'family' : 'families'} at ${r.price_cents === 0 ? 'no charge' : money(r.price_cents)}. First to book gets it.`); render();
    } catch (x2) { err.textContent = x2.message; }
  }); } },
    h('h2', { class: 'week-title', style: 'color:var(--steel);margin:0' }, 'Trial offer'),
    h('p', { class: 'muted', style: 'margin:0' }, `${p.session.name} · ${ends} · ${p.session.location_name}${p.session.coach_name ? ` · ${p.session.coach_name}` : ''} · ${p.session.spots_left} ${p.session.spots_left === 1 ? 'spot' : 'spots'} left`),
    h('div', { class: 'form-grid' },
      field('Price ($)', price, `${p.session.drop_in_cents != null ? `Drop-in is ${money(p.session.drop_in_cents)}.` : `No drop-in price; up to ${money(p.max_price_cents)}.`} 0 makes it free. Charged to the family's card when they book; members whose membership covers the class aren't charged.`),
      field('Send to up to', count, who)),
    p.open_leads_with_email ? h('p', { class: 'small muted', style: 'margin:0' }, `${p.open_leads_with_email} open ${p.open_leads_with_email === 1 ? 'lead' : 'leads'} with an email ${p.open_leads_with_email === 1 ? 'isn\'t' : 'aren\'t'} included: booking from a link needs a family account and a signed waiver. Send them your sign-up link from Leads.`) : null,
    field('Message', msg, '{athlete} becomes the athlete\'s first name and {price} the price. The booking link is added below it. The athlete gets an app notification too.'),
    h('div', { class: 'dp-label' }, 'Preview, for a sample family'), preview,
    h('p', { class: 'small muted', style: 'margin:0' }, `Valid until the session starts (${ends}). First to book gets each spot; after that the link says it's full.`),
    err,
    h('div', { class: 'row wrap' }, btn('Send trial offer', null, 'primary', { type: 'submit' }), btn('Cancel', () => d.close(), 'ghost'))));
  d.addEventListener('close', () => fill(d), { once: true });
  d.showModal();
}

// The team feed (the builder redesign, step 6): posts to everyone, a team or a program; athletes and parents bump and
// comment in the app and the portal; pinned posts show on the weight-room screen. Owners and coaches post and hide
// comments; front desk reads.
function teamFeedPanel() {
  const staff = state.user.role !== 'front_desk';
  const api = { get: (q) => get(`/v1/feed${q}`), post: (p, b) => post(`/v1/feed${p}`, b), del: (p) => del(`/v1/feed${p}`) };
  const block = feedBlock(api, { staff: true, canPost: staff, onPost: (reload) => feedPostDialog(null, reload), onEdit: staff ? (p, reload) => feedPostDialog(p, reload) : null, limit: 8,
    empty: staff ? 'Nothing posted yet. Post a note for everyone, a team or a program: athletes and parents see it in the Athlete app.' : 'Nothing posted yet.' });
  return panel('Team feed', { subtitle: 'Posts to everyone, a team or a program. Athletes and parents fist-bump and comment; a pinned post shows on the weight-room screen until it unpins.' }, block);
}
// The prepaid balance's history: every deposit, sale, refund and adjustment on the family's (or the athlete's) account.
function prepaidHistoryDialog(c) {
  const d = document.getElementById('dialog');
  const KIND = { deposit: 'Funds added', sale: 'Sale', refund: 'Refund', adjust: 'Adjusted by the owner' };
  fill(d, h('div', { class: 'stack' },
    h('h2', { class: 'week-title', style: 'color:var(--steel)' }, `Prepaid balance · ${money(c.prepaid.balance)}`),
    h('p', { class: 'small muted', style: 'margin:0' }, c.prepaid.shared ? 'Shared by everyone in the family. Newest first.' : 'Newest first.'),
    h('div', { class: 'stack-tight' }, ...c.prepaid.entries.map((e) => h('div', { class: 'list-item small' },
      h('span', { class: 'grow' }, `${KIND[e.kind] ?? e.kind}${e.client_name && c.prepaid.shared ? ` · ${e.client_name.split(' ')[0]}` : ''}${e.note ? ` · ${e.note}` : ''}${e.created_by ? ` · ${e.created_by}` : ''} · ${date(e.created_at)}`),
      h('span', { class: e.delta < 0 ? 'warn-text strong' : 'good-text strong', style: 'min-width:80px;text-align:right' }, signedMoney(e.delta))))),
    h('div', { class: 'row' }, h('span', { class: 'grow' }), btn('Close', () => d.close(), 'secondary'))));
  d.addEventListener('close', () => fill(d), { once: true });
  d.showModal();
}
async function feedPostDialog(existing, reload) {
  const d = document.getElementById('dialog');
  const [teams, programs] = await Promise.all([get('/v1/teams'), get('/v1/programs')]);
  const current = existing ? (existing.audience === 'team' ? `team:${existing.contract_id}` : existing.audience === 'program' ? `program:${existing.program_id}` : 'everyone') : 'everyone';
  const audience = select([['everyone', 'Everyone'], ...teams.data.map((t) => [`team:${t.id}`, `Team: ${t.org_name} ${t.name}`]), ...programs.data.map((x) => [`program:${x.id}`, `Program: ${x.name}`])], { value: current, disabled: !!existing, 'aria-label': 'Who sees it' });
  const title = input({ value: existing?.title ?? '', maxlength: '120', placeholder: 'Optional' });
  const body = h('textarea', { class: 'dp-input', rows: '5', maxlength: '2000', placeholder: 'What the team should know. A blank line starts a new paragraph.' }); body.value = existing?.body ?? '';
  const link = input({ type: 'url', value: existing?.link_url ?? '', placeholder: 'https://… (optional)' });
  const pinOptions = [...(existing?.pinned ? [['keep', `Pinned until ${date(existing.pinned_until)}`]] : []), ['0', existing?.pinned ? 'Unpin' : 'Not pinned'], ['1', '1 day'], ['3', '3 days'], ['7', '1 week'], ['14', '2 weeks'], ['30', '30 days'], ['90', '90 days']];
  const pin = select(pinOptions, { value: existing?.pinned ? 'keep' : '0', 'aria-label': 'Pin for' });
  const onScreen = h('input', { type: 'checkbox', checked: existing ? existing.on_screen : true });
  const commentsOpen = h('input', { type: 'checkbox', checked: existing ? existing.comments_open : true });
  const err = h('div', { class: 'dp-error', role: 'alert' });
  const save = async (e) => {
    e.preventDefault(); err.textContent = '';
    const payload = { title: title.value.trim() || null, body: body.value, link_url: link.value.trim() || null, on_screen: onScreen.checked, comments_open: commentsOpen.checked };
    if (pin.value !== 'keep') payload.pin_days = Number(pin.value);
    if (!existing) { const [kind, id] = audience.value.split(':'); payload.audience = kind; if (kind === 'team') payload.contract_id = id; if (kind === 'program') payload.program_id = id; }
    try { if (existing) await patch(`/v1/feed/${existing.id}`, payload); else await post('/v1/feed', payload); d.close(); toast(existing ? 'Post updated.' : 'Posted.'); reload?.(); }
    catch (x) { err.textContent = x.message; }
  };
  const remove = existing ? btn('Remove post', async (e) => { if (!confirm('Remove this post, with its bumps and comments?')) return; await busy(e.currentTarget, async () => { await del(`/v1/feed/${existing.id}`); d.close(); toast('Post removed.'); reload?.(); }); }, 'ghost') : null;
  fill(d, h('form', { class: 'stack', onSubmit: save },
    h('h2', { class: 'week-title', style: 'color:var(--steel)' }, existing ? 'Edit the post' : 'Post to the team feed'),
    field('Who sees it', audience, existing ? 'The audience can\'t change once posted; remove and post again instead.' : 'Everyone = every current athlete and their family. A team = its roster. A program = everyone on it.'),
    field('Title', title), field('Post', body), field('Link', link),
    field('Pin', pin, 'A pinned post stays first in the feed and shows on the weight-room screen until it unpins.'),
    h('div', { class: 'row wrap' }, h('label', { class: 'row small', style: 'gap:8px;min-height:44px' }, onScreen, 'Show on the weight-room screen while pinned'), h('label', { class: 'row small', style: 'gap:8px;min-height:44px' }, commentsOpen, 'Athletes and parents may comment')),
    err,
    h('div', { class: 'row wrap' }, btn(existing ? 'Save' : 'Post', null, 'primary', { type: 'submit' }), remove, btn('Cancel', () => d.close(), 'ghost'))));
  d.addEventListener('close', () => fill(d), { once: true });
  d.showModal();
  body.focus();
}

// Owner only: every active coach at a glance (today, the next 7 days, attendance, days off). Tap a coach for their schedule.
function coachesPanel(t) {
  const shortDay = (iso) => tzFmt(iso, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  const offText = (x) => { const f = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }); return `Off ${f(x.start_date)}${x.end_date !== x.start_date ? `–${f(x.end_date)}` : ''}${x.note ? ` (${x.note})` : ''}`; };
  const row = (c) => {
    const w = c.week, a = c.attendance_7_days, seen = a.came + a.missed, n = c.next_session;
    return h('div', { class: 'list-item', style: 'flex-wrap:wrap;align-items:flex-start' },
      h('div', { class: 'grow stack-tight', style: 'min-width:220px' },
        h('a', { href: `#/schedule?coach=${c.id}`, class: 'strong', style: 'color:var(--steel)' }, c.name, c.role === 'owner' ? h('span', { class: 'small muted' }, ' · Owner') : null),
        h('span', { class: 'small' }, c.today.sessions ? `Today: ${c.today.sessions} ${c.today.sessions === 1 ? 'session' : 'sessions'}, ${c.today.booked} booked` : 'Nothing today',
          n ? h('span', { class: 'muted' }, ` · next ${n.starts_at < new Date(Date.now() + 86400000).toISOString() && dayOf(n.starts_at) === dayOf(new Date().toISOString()) ? timeOf(n.starts_at) : shortDay(n.starts_at)} ${n.name} (${n.booked}/${n.capacity})`) : null),
        h('span', { class: 'small muted' }, [`Next 7 days: ${w.sessions} ${w.sessions === 1 ? 'session' : 'sessions'}`, w.classes ? `classes ${w.fill_pct}% full (${w.class_booked} of ${w.class_spots})` : null,
          `${w.privates_booked} ${w.privates_booked === 1 ? 'private' : 'privates'} booked`, w.evaluations_booked ? `${w.evaluations_booked} ${w.evaluations_booked === 1 ? 'evaluation' : 'evaluations'}` : null].filter(Boolean).join(' · ')),
        h('span', { class: 'small muted' }, seen ? `Last 7 days: ${a.came} came, ${a.missed} no-show${a.missed === 1 ? '' : 's'} (${Math.round((a.came / seen) * 100)}%)` : 'Last 7 days: no check-ins yet')),
      h('div', { class: 'row wrap', style: 'gap:6px' }, ...c.time_off.slice(0, 2).map((x) => h('span', { class: 'dp-badge dp-badge--neutral' }, offText(x))),
        h('a', { class: 'dp-btn dp-btn--ghost', href: `#/schedule?coach=${c.id}` }, 'Schedule')));
  };
  return panel('Coaches', { subtitle: 'Who is leading what. Fill rate counts group classes, clinics and camp days.' },
    t.coaches.map(row),
    t.no_coach.sessions ? h('div', { class: 'list-item' }, h('span', { class: 'grow small warn-text' }, `${t.no_coach.sessions} ${t.no_coach.sessions === 1 ? 'session' : 'sessions'} in the next 7 days ${t.no_coach.sessions === 1 ? 'has' : 'have'} no coach${t.no_coach.next ? `, starting with ${t.no_coach.next.name} ${shortDay(t.no_coach.next.starts_at)}` : ''}.`),
      h('a', { class: 'dp-btn dp-btn--ghost', href: '#/schedule' }, 'Assign')) : null,
    t.facility_time_off.length ? h('p', { class: 'small muted', style: 'margin:8px 0 0' }, `Facility closed: ${t.facility_time_off.map(offText).map((s) => s.replace(/^Off /, '')).join(' · ')}`) : null);
}

// ---------- Group messages (announcement emails) ----------
// Owner only. Email a group: every family, members, lapsed members, families without a membership, families whose
// free trial ended, or leads (by stage). The preview shows who it reaches and who is left out, and why (asked to stop
// emails, no email, archived, asked for deletion).
const GROUPS = [['everyone', 'All families'], ['members', 'Members'], ['lapsed', 'Lapsed members (canceled in the last year)'], ['no_membership', 'Families without a membership'], ['trial_ended', 'Families whose free trial ended without joining'], ['leads', 'Families who asked about training (leads)']];
async function viewCampaigns(main) {
  const [{ data }, settings] = await Promise.all([get('/v1/campaigns'), get('/v1/settings')]);
  let editing = null, reach = null;
  const f = { subject: input({ maxlength: '120', placeholder: 'Summer camp registration is open' }), body: h('textarea', { class: 'dp-input', rows: '10', placeholder: 'Hi {first_name},\n\nSummer camp runs June 9 to 13...' }),
    group: select(GROUPS, { 'aria-label': 'Who it goes to' }), age_min: input({ type: 'number', min: '3', max: '99', inputmode: 'numeric', placeholder: 'Any', style: 'width:90px' }), age_max: input({ type: 'number', min: '3', max: '99', inputmode: 'numeric', placeholder: 'Any', style: 'width:90px' }), sport: input({ placeholder: 'Any sport' }) };
  const stageBoxes = LEAD_STAGE_LIST.map(([k, label]) => [k, h('input', { type: 'checkbox', value: k, checked: k === 'new' || k === 'contacted' }), label]);
  const stagesRow = h('fieldset', { class: 'row wrap', style: 'gap:4px 16px;border:0;padding:0;margin:0' }, h('legend', { class: 'dp-label' }, 'Lead stages'), stageBoxes.map(([, el, label]) => h('label', { class: 'row small', style: 'gap:6px;min-height:44px' }, el, h('span', null, label))));
  const subjectField = field('Subject', f.subject);
  const count = h('p', { class: 'small muted', style: 'margin:0' });
  const audience = () => ({ group: f.group.value, age_min: f.age_min.value || null, age_max: f.age_max.value || null, sport: f.sport.value || undefined,
    ...(f.group.value === 'leads' ? { stages: stageBoxes.filter(([, el]) => el.checked).map(([k]) => k) } : {}) });
  const body = () => ({ channel: 'email', subject: f.subject.value, body: f.body.value, audience: audience() });
  const reachBox = h('div', { class: 'stack-tight' }), err = h('div', { class: 'dp-error', role: 'alert' });
  const sendBtn = btn('Send', (e) => send(e.currentTarget), 'primary');
  const testBtn = btn('Send me a test', (e) => busy(e.currentTarget, async () => { err.textContent = ''; try { const c = await save(); const r = await post(`/v1/campaigns/${c.id}/test`); toast(`Test sent to ${r.sent_to}.`); } catch (x) { err.textContent = x.message; } }), 'secondary');
  const shape = () => {
    stagesRow.hidden = f.group.value !== 'leads';
  };
  let t;
  const refreshReach = () => { shape(); clearTimeout(t); t = setTimeout(async () => {
    try {
      reach = await post('/v1/campaigns/preview', { audience: audience(), channel: 'email' });
      const lo = reach.left_out;
      fill(reachBox, h('p', { class: 'small', style: 'margin:0' }, h('span', { class: 'strong' }, `Goes to ${reach.count} ${reach.count === 1 ? 'person' : 'people'}`), reach.sample.length ? `: ${reach.sample.join(', ')}${reach.count > reach.sample.length ? ' and more' : ''}.` : '.'),
        lo.count ? h('details', null, h('summary', { class: 'small', style: 'cursor:pointer;min-height:44px;display:flex;align-items:center' }, `Left out: ${lo.count} (${Object.entries(lo.reasons).map(([k, n]) => `${n} ${k.toLowerCase()}`).join(', ')})`),
          h('ul', { class: 'small', style: 'margin:0;padding-left:20px' }, lo.people.map((p) => h('li', null, p.lead_id ? h('a', { href: `#/leads/${p.lead_id}` }, p.name) : p.client_id ? h('a', { href: `#/clients/${p.client_id}` }, p.name) : p.name, ` · ${p.reason}`)),
            lo.count > lo.people.length ? h('li', null, `and ${lo.count - lo.people.length} more`) : null)) : null);
      sendBtn.textContent = `Send to ${reach.count}`; sendBtn.disabled = !reach.count;
    } catch (e) { reach = null; fill(reachBox, h('p', { class: 'small warn-text', style: 'margin:0' }, e.message)); sendBtn.disabled = true; }
  }, 250); };
  for (const el of [f.group, f.age_min, f.age_max, f.sport, ...stageBoxes.map(([, el]) => el)]) { el.addEventListener('input', refreshReach); el.addEventListener('change', refreshReach); }
  const save = async () => { editing = editing ? await patch(`/v1/campaigns/${editing.id}`, body()) : await post('/v1/campaigns', body()); return editing; };
  async function send(button) {
    err.textContent = '';
    if (!reach?.count) return;
    if (!confirm(`Send this email "${f.subject.value}" to ${reach.count} ${reach.count === 1 ? 'person' : 'people'} now? This can't be undone.`)) return;
    await busy(button, async () => {
      try { const c = await save(); const r = await post(`/v1/campaigns/${c.id}/send`, { confirm_count: reach.count }); toast(`Sent to ${r.sent} ${r.sent === 1 ? 'person' : 'people'}.`); editing = null; render(); }
      catch (e) { err.textContent = e.message; }
    });
  }
  const load = (c) => {
    editing = c.status === 'draft' && c.channel !== 'text' ? c : null; f.subject.value = c.subject; f.body.value = c.body; f.group.value = c.audience.group;
    f.age_min.value = c.audience.age_min ?? ''; f.age_max.value = c.audience.age_max ?? ''; f.sport.value = c.audience.sport ?? '';
    for (const [k, el] of stageBoxes) el.checked = (c.audience.stages ?? ['new', 'contacted']).includes(k);
    refreshReach(); main.scrollIntoView({ behavior: 'smooth' });
  };
  const compose = panel('New message', { subtitle: 'For news every family should hear: camp registration, a closure, a new class. Receipts and booking emails go out on their own. Write {first_name} for the parent\'s first name. Email links are counted when clicked, and every email ends with your address and a "stop these emails" link.' },
    settings.business_address ? null : h('p', { class: 'warn-text', style: 'margin:0' }, 'Add your mailing address in Schedule → Hours & settings first. US law (CAN-SPAM) requires it at the bottom of announcement emails.'),
    field('Who it goes to', f.group), stagesRow,
    subjectField, field('Message', f.body), count,
    h('div', { class: 'form-grid' }, field('Sport (optional)', f.sport), h('div', { class: 'row wrap', style: 'gap:12px' }, field('Athlete age from', f.age_min), field('to', f.age_max))),
    reachBox, err,
    h('div', { class: 'row wrap', style: 'gap:8px' }, sendBtn, testBtn,
      btn('Save draft', (e) => busy(e.currentTarget, async () => { err.textContent = ''; try { await save(); toast('Draft saved.'); render(); } catch (x) { err.textContent = x.message; } }), 'ghost')));
  const rows = data.map((c) => h('div', { class: 'list-item', style: 'flex-wrap:wrap' },
    h('div', { class: 'grow stack-tight', style: 'min-width:200px' }, h('span', { class: 'strong', style: 'overflow-wrap:anywhere' }, c.subject), h('span', { class: 'small muted' }, `${c.channel === 'text' ? 'Text' : 'Email'} · ${c.audience_text} · ${c.status === 'draft' ? `draft, ${ago(c.created_at)}` : `sent ${date(c.sent_at)}`}`)),
    c.status === 'draft' ? h('span', { class: 'dp-badge dp-badge--neutral' }, 'Draft') : h('span', { class: 'small' }, c.channel === 'text' ? `${c.sent} sent` : `${c.sent} sent · ${c.clicked} clicked${c.stopped ? ` · ${c.stopped} stopped` : ''}`),
    c.status === 'draft' && c.channel !== 'text' ? btn('Edit', () => load(c), 'ghost') : btn('Copy', (e) => busy(e.currentTarget, async () => load(await post(`/v1/campaigns/${c.id}/copy`))), 'ghost'),
    c.status === 'draft' ? btn('Delete', (e) => { if (confirm('Delete this draft?')) busy(e.currentTarget, async () => { await api('DELETE', `/v1/campaigns/${c.id}`); render(); }); }, 'ghost') : null));
  fill(main, header('Group messages', 'Emails to families and leads, narrowed by membership, stage, age and sport.'), leadNav('campaigns'),
    compose, panel('Sent and drafts', {}, rows.length ? rows : h('p', { class: 'muted' }, 'Nothing sent yet.')));
  refreshReach();
}

// ---------- Clients ----------
// "Active" means the same as the Today tile: not archived, paid up or on a free trial. Archived clients only show
// under the Archived filter (or as a hint when a search only finds archived ones).
// Views over the client list, the same as the server's ?status= (clients.js#inView). Archived clients are their own view.
const CLIENT_VIEWS = [['', 'All'], ['current', 'Active'], ['active', 'Paying'], ['trialing', 'Trial'], ['past_due', 'Past due'], ['paused', 'Paused'], ['canceled', 'Canceled'], ['none', 'No plan'], ['team', 'Team only'], ['no_waiver', 'No waiver'], ['to_finish', 'To finish'], ['archived', 'Archived']];
const inClientView = (c, view) => (view === 'archived' ? !!c.archived_at : !c.archived_at && (!view || (view === 'current' ? ['active', 'trialing'].includes(c.status)
  : view === 'team' ? c.teams?.length > 0 && ['none', 'canceled'].includes(c.status) : view === 'no_waiver' ? !!c.flags?.no_waiver : c.status === view)));
// Search: name, Athlete ID, email, family, school, parents; phone numbers on their digits too (clients.js#matches).
const digitsOf = (x) => String(x ?? '').replace(/\D/g, '');
const clientMatches = (c, q) => {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  if ([c.name, c.email, c.athlete_id, c.family?.name, c.school, c.phone, ...(c.parents ?? []).flatMap((p) => [p.name, p.email, p.phone])].filter(Boolean).join(' ').toLowerCase().includes(s)) return true;
  const d = digitsOf(s);
  return /^[\d\s().+-]+$/.test(s) && d.length >= 4 && [c.phone, ...(c.parents ?? []).map((p) => p.phone)].some((p) => digitsOf(p).includes(d));
};
const CLIENT_SORTS = [['name', 'Name'], ['last_seen', 'Longest since seen'], ['newest', 'Newest']];
// How a client trains, picked by staff (clients.js TRAINING_TYPES), shown under the name.
const TRAINING = [['hybrid', 'Hybrid athlete'], ['in_facility', 'In-facility'], ['remote', 'Remote client']];
const trainingLabel = (k) => TRAINING.find(([x]) => x === k)?.[1] ?? null;
const trainingTag = (c) => (c.training_type ? h('span', { class: 'dp-badge dp-badge--neutral' }, trainingLabel(c.training_type)) : null);
const clientsUi = { q: '', view: null, sort: 'name', shown: 100, training: '', tag: '' };
const clientFlags = (c) => [
  c.flags?.medical ? h('span', { class: 'dp-badge dp-badge--warn' }, 'Medical') : null,
  c.flags?.to_finish ? h('span', { class: 'dp-badge dp-badge--warn', title: 'Made from a device upload: add a parent, contact details and the waiver' }, 'To finish') : null,
  c.flags?.no_waiver ? h('span', { class: 'dp-badge dp-badge--neutral' }, 'No waiver') : null,
  c.flags?.no_card && c.family ? h('span', { class: 'dp-badge dp-badge--muted' }, 'No card') : null,
  c.pinned_notes ? h('span', { class: 'dp-badge dp-badge--good' }, c.pinned_notes === 1 ? 'Pinned note' : `${c.pinned_notes} pinned notes`) : null];

async function viewClients(main) {
  let data;
  try { ({ data } = await get('/v1/clients?archived=all')); }
  catch (e) {
    return fill(main, header('Clients', null, addClientBtn()),
      panel('The client list didn\'t load', { subtitle: e.message }, h('div', { class: 'row' }, btn('Try again', (ev) => busy(ev.currentTarget, () => viewClients(main)), 'secondary'))));
  }
  const start = hashQuery().get('status');
  if (start != null && CLIENT_VIEWS.some(([k]) => k === start)) clientsUi.view = start;
  if (clientsUi.view == null) clientsUi.view = '';
  if (hashQuery().get('tag')) clientsUi.tag = hashQuery().get('tag');   // Settings → Profile tags → See them
  const count = (k) => data.filter((c) => inClientView(c, k)).length;
  const q = input({ type: 'search', placeholder: 'Name, athlete ID, email, family or phone', id: 'client-search', 'aria-label': 'Search clients', value: clientsUi.q, autocomplete: 'off' });
  const sort = select(CLIENT_SORTS, { 'aria-label': 'Sort clients', style: 'width:auto;min-width:170px', value: clientsUi.sort });
  const trains = select([['', 'Any training'], ...TRAINING, ['unset', 'Not set']], { 'aria-label': 'How they train', style: 'width:auto;min-width:150px', value: clientsUi.training });
  // Profile tags (Legacy ★ and the like): a filter once anyone on the list has one.
  const tagList = [...new Map(data.flatMap((c) => c.tags ?? []).map((t) => [t.id, t])).values()].sort((a, b) => a.name.localeCompare(b.name));
  if (clientsUi.tag && !tagList.some((t) => t.id === clientsUi.tag)) clientsUi.tag = '';
  const tagSel = tagList.length ? select([['', 'Any tag'], ...tagList.map((t) => [t.id, `${t.symbol} ${t.name}`])], { 'aria-label': 'Profile tag', style: 'width:auto;min-width:130px', value: clientsUi.tag }) : null;
  const views = h('div', { class: 'row wrap tm-views', role: 'group', 'aria-label': 'Which clients' });
  const body = h('tbody');
  const hint = h('p', { class: 'small muted', style: 'margin:0' });
  const more = h('div', { class: 'row' });
  const shownRows = () => {
    const rows = data.filter((c) => clientMatches(c, clientsUi.q) && inClientView(c, clientsUi.view)
      && (!clientsUi.training || (clientsUi.training === 'unset' ? !c.training_type : c.training_type === clientsUi.training))
      && (!clientsUi.tag || (c.tags ?? []).some((t) => t.id === clientsUi.tag)));
    if (clientsUi.sort === 'last_seen') rows.sort((a, b) => (a.last_seen_at ?? '').localeCompare(b.last_seen_at ?? '') || a.name.localeCompare(b.name));
    else if (clientsUi.sort === 'newest') rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
    return rows;
  };
  const open = (c) => { location.hash = `#/clients/${c.id}`; };
  const draw = () => {
    const rows = shownRows(), s = clientsUi.q.trim();
    // Always offer All, Active and Archived; the other views only when someone is in them.
    fill(views, CLIENT_VIEWS.filter(([k]) => ['', 'current', 'archived'].includes(k) || count(k) || clientsUi.view === k).map(([k, label]) =>
      h('button', { type: 'button', class: 'tm-view', 'aria-pressed': String(clientsUi.view === k), onClick: () => { clientsUi.view = k; clientsUi.shown = 100; draw(); } }, label, h('span', { class: 'muted' }, String(count(k))))));
    const hidden = clientsUi.view === 'archived' ? 0 : data.filter((c) => c.archived_at && clientMatches(c, s)).length;
    fill(hint, s && hidden ? [`${hidden} archived ${hidden === 1 ? 'client matches' : 'clients match'} too. `, h('a', { href: '#/clients?status=archived', onClick: (e) => { e.preventDefault(); clientsUi.view = 'archived'; draw(); } }, 'Show archived')] : null);
    fill(body, ...(rows.length ? rows.slice(0, clientsUi.shown).map((c) => h('tr', { class: 'link', tabindex: '0', onClick: () => open(c), onKeydown: (e) => { if (e.key === 'Enter') open(c); } },
      h('td', null, h('div', { class: 'stack-tight' },
        h('span', { class: 'row wrap', style: 'gap:6px' }, h('span', { class: 'strong' }, c.name), ...(c.tags ?? []).map(tagChip), ...clientFlags(c)),
        h('span', { class: 'small muted' }, h('span', { style: 'font-family:var(--font-mono)' }, c.athlete_id ?? ''), [c.family ? c.family.name : c.email, c.grad_year ? `Class of ${c.grad_year}` : null, c.teams?.length ? c.teams.map((t) => t.name).join(', ') : null].filter(Boolean).map((x) => ` · ${x}`).join('')),
        c.training_type ? h('span', null, trainingTag(c)) : null)),
      h('td', null, h('div', { class: 'stack-tight', style: 'align-items:flex-start' }, c.archived_at ? h('span', { class: 'dp-badge dp-badge--muted' }, 'Archived') : badge(c.status), c.subscription?.plan_name ? h('span', { class: 'small muted' }, c.subscription.plan_name) : null)),
      h('td', { class: 'cl-program' }, c.program?.name ?? h('span', { class: 'muted' }, 'None')),
      h('td', { class: 'muted' }, ago(c.last_seen_at))))
      : [h('tr', null, h('td', { colspan: '4', class: 'muted' }, data.length ? (clientsUi.view === 'archived' && !s ? 'No archived clients.' : s ? `No clients match "${s}". Check the spelling, or clear the search.` : 'Nobody in this view.') : 'No clients yet. Add your first one.'))]));
    fill(more, rows.length > clientsUi.shown ? [h('span', { class: 'small muted grow' }, `Showing ${clientsUi.shown} of ${rows.length}.`), btn('Show 100 more', () => { clientsUi.shown += 100; draw(); }, 'secondary')] : null);
  };
  q.addEventListener('input', () => { clientsUi.q = q.value; clientsUi.shown = 100; draw(); });
  // Enter opens the only match of what's typed; Escape clears the search.
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && q.value) { e.preventDefault(); q.value = clientsUi.q = ''; draw(); }
    if (e.key === 'Enter') { const rows = shownRows(); if (rows.length === 1) open(rows[0]); else if (rows.length) toast(`${rows.length} clients match. Keep typing, or pick one.`, 'warn'); }
  });
  sort.addEventListener('change', () => { clientsUi.sort = sort.value; draw(); });
  trains.addEventListener('change', () => { clientsUi.training = trains.value; clientsUi.shown = 100; draw(); });
  tagSel?.addEventListener('change', () => { clientsUi.tag = tagSel.value; clientsUi.shown = 100; draw(); });
  draw();
  const current = count('current'), archived = count('archived');
  const csv = isOwner() ? btn('Download CSV', (e) => busy(e.currentTarget, async () => {
    const p = new URLSearchParams({ sort: clientsUi.sort });
    if (clientsUi.q.trim()) p.set('q', clientsUi.q.trim());
    if (clientsUi.view === 'archived') p.set('archived', 'true'); else if (clientsUi.view) p.set('status', clientsUi.view);
    if (clientsUi.training) p.set('training', clientsUi.training);
    if (clientsUi.tag) p.set('tag', clientsUi.tag);
    await download(`/v1/client-export?${p}`);
  }), 'secondary', { title: 'The clients in this view, with contact details. No amounts.' }) : null;
  fill(main,
    header('Clients', `${current} active · ${data.length - archived} on the list${archived ? ` · ${archived} archived` : ''}.`, h('div', { class: 'row wrap' }, state.user.role !== 'front_desk' ? h('a', { class: 'dp-btn dp-btn--secondary', href: '#/clients/import' }, 'Import') : null, csv, addClientBtn())),
    panel(null, {}, views, h('div', { class: 'row wrap' }, h('div', { class: 'grow', style: 'min-width:200px' }, q), trains, tagSel, sort), hint,
      h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('thead', null, h('tr', null, ['Client', 'Membership', 'Program', 'Last seen'].map((t) => h('th', { class: t === 'Program' ? 'cl-program' : null }, t)))), body)), more));
  if (clientsUi.q) q.focus();
}

// Unsaved profile edits, kept per client while other actions on the page redraw it, and asked about before leaving.
const profileDrafts = new Map();
const telHref = (p) => `tel:${String(p ?? '').replace(/[^\d+]/g, '')}`;
const smsHref = (p) => `sms:${String(p ?? '').replace(/[^\d+]/g, '')}`;
const OUTCOME = { attended: ['Came', 'good'], walk_in: ['Walk-in', 'good'], no_show: ['No-show', 'warn'], late_cancel: ['Late cancel', 'neutral'], in_progress: ['Happening now', 'muted'] };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

async function viewClient(main, id) {
  if (id === 'new') return viewNewClient(main);
  if (id === 'import') return viewImport(main);
  const [c, plans, progs, inv, logs, locs, sales, visits, upcoming, settings, perfData, devLinks, calendar, maxData, volume, barSpeed, exMaxes] = await Promise.all([get(`/v1/clients/${id}`), get('/v1/plans'), get('/v1/programs'), get(`/v1/clients/${id}/invoices`), get(`/v1/clients/${id}/workouts`), get('/v1/locations'), get(`/v1/sales?client_id=${id}`), get(`/v1/check-ins?client_id=${id}`), get(`/v1/clients/${id}/bookings`), get('/v1/settings'), get(`/v1/clients/${id}/performance`), state.user?.role === 'front_desk' ? { data: [] } : get(`/v1/athlete-links?client_id=${id}`), get(`/v1/clients/${id}/training-calendar`), get(`/v1/clients/${id}/maxes`), get(`/v1/clients/${id}/progress`), get(`/v1/clients/${id}/vbt`).catch(() => null), get(`/v1/clients/${id}/exercise-maxes`).catch(() => null)]);   // front desk doesn't link devices
  const [en, testLib, owed, products, badgeLib, notesList, att, famList, outside] = await Promise.all([get(`/v1/clients/${id}/engagement`), get('/v1/tests'), isOwner() ? get(`/v1/clients/${id}/owed`) : null, isOwner() ? get('/v1/products') : null, get('/v1/skill-badges'), get(`/v1/clients/${id}/notes`), get(`/v1/clients/${id}/attendance`), !c.family && state.user.role !== 'front_desk' ? get('/v1/families').catch(() => null) : null, get(`/v1/clients/${id}/outside-data`).catch(() => null)]);
  const eng = clientPanels(c, en, testLib.data, badgeLib.data);
  const [reqList, claimList] = isOwner() ? await Promise.all([get(`/v1/membership-requests?client_id=${id}&status=all`).catch(() => ({ data: [] })), get('/v1/profile-claims').catch(() => ({ data: [] }))]) : [{ data: [] }, { data: [] }];
  const [requestsPanel, mergePanel] = isOwner() ? profilePanels(c, reqList.data, claimList.data) : [null, null];
  tzName = settings.timezone;
  const fam = c.family;
  const sub = c.subscription;
  const first = c.name.split(' ')[0];
  const role = state.user.role;
  const act = (path, msg, body) => (e) => busy(e.currentTarget, async () => { await post(`/v1/clients/${id}/subscription/${path}`, body); toast(msg); render(); });

  const planSel = select(plans.data.map((p) => [p.id, `${p.name}${p.price_cents == null ? '' : `, ${money(p.price_cents)}/mo`}`]), { value: sub?.plan_id, 'aria-label': 'Plan' });
  const membership = panel('Membership', { subtitle: sub ? null : 'No active plan.' },
    sub ? h('dl', { class: 'dl' },
      h('div', null, h('dt', null, 'Status'), h('dd', null, badge(sub.status))),
      h('div', null, h('dt', null, 'Plan'), h('dd', null, sub.plan_name, sub.pending_plan_name ? h('div', { class: 'small muted' }, `Moves to ${sub.pending_plan_name} on ${date(sub.current_period_end)}`) : null)),
      sub.price_cents == null ? null : h('div', null, h('dt', null, 'Monthly'), h('dd', null, money(sub.price_cents),
        sub.locked_price_cents != null ? h('div', { class: 'small muted' }, `Locked price${sub.plan_price_cents > sub.price_cents ? `; ${sub.plan_name} is ${money(sub.plan_price_cents)} for new members` : ''}`) : null)),
      h('div', null, h('dt', null, sub.status === 'trialing' ? 'Trial ends' : 'Next charge'), h('dd', null, ['canceled', 'paused'].includes(sub.status) ? '—' : date(sub.current_period_end)))) : null,
    sub && sub.status !== 'canceled' ? h('div', { class: 'stack' },
      isOwner() ? h('div', { class: 'row wrap' }, btn('Change plan', () => changePlanDialog({ client_id: id, client_name: c.name, ...sub }, plans.data), 'secondary'),
        sub.pending_plan_name ? btn('Cancel change', cancelPlanChange({ client_id: id, client_name: c.name, ...sub }), 'ghost') : null) : null,
      isOwner() ? lockedPrices(c, plans.data) : null,
      h('div', { class: 'row wrap' },
        sub.status === 'paused' ? btn('Resume subscription', act('resume', 'Subscription resumed and charged.'), 'secondary') : btn('Pause subscription', act('pause', 'Subscription paused. No charges and no app access until resumed.'), 'secondary'),
        btn('Cancel subscription', (e) => { if (confirm(`Cancel ${first}'s subscription now? Open invoices will be voided.`)) act('cancel', 'Subscription canceled.')(e); }, 'ghost')))
      : c.archived_at ? null : h('div', { class: 'row' }, h('div', { class: 'grow' }, planSel), btn('Start subscription', () => { const p = plans.data.find((x) => x.id === planSel.value); if (!p) return toast('Choose a plan first.', 'warn'); if (!c.card.on_file) return toast(`${first} has no card on file. Add one under Card & sessions first.`, 'warn'); startMembershipDialog(id, c.name, p, c.card); }, 'secondary')));

  const payments = panel('Payments', {}, inv.data.length ? inv.data.map((i) => h('div', { class: 'list-item' },
    h('div', { class: 'grow stack-tight' }, h('span', null, `${i.amount_cents == null ? '' : `${money(i.amount_cents)} · `}${date(i.period_start)} to ${date(i.period_end)}`), i.last_error && i.status === 'failed' ? h('span', { class: 'small warn-text' }, `${i.last_error} Tried ${i.attempts}×.`) : null),
    badge(i.status),
    i.status === 'failed' ? btn('Retry charge', (e) => busy(e.currentTarget, async () => { const r = await post(`/v1/invoices/${i.id}/retry`); r.status === 'paid' ? toast('Charge retried. Payment succeeded.') : toast('Charge declined again.', 'warn'); render(); }), 'outline') : null))
    : h('p', { class: 'muted' }, sub?.status === 'trialing' ? `No charges yet. The first charge happens when the trial ends on ${date(sub.trial_ends_at)}.` : 'No invoices yet.'));

  const payLinks = owed ? payLinksPanel(id, first, owed, products.data, render) : null;

  const progSel = select([['', 'Choose a program'], ...progs.data.map((p) => [p.id, p.name])], { value: c.program?.id ?? '', 'aria-label': 'Program' });
  // Assigning a program sets its calendar too: the day week 1 starts and the weekdays they train (version 62).
  const schedBox = h('div'); let sched = null;
  const drawSched = () => {
    const p = progs.data.find((x) => x.id === progSel.value);
    if (!p || c.program?.id === p.id) { sched = null; return fill(schedBox); }
    const need = Math.max(1, p.days_per_week || 1);
    sched = scheduleFields({ days: defaultDays(need), need }); fill(schedBox, sched.el);
  };
  progSel.addEventListener('change', drawSched); drawSched();
  // Given free (version 94, owner's ask: "add a workout for free to a person's account"): the app opens for the program with
  // no membership and nothing charged. The tick gives it with the assignment; the line under it shows and takes it back.
  const freeTick = h('input', { type: 'checkbox' });
  const freeRow = role === 'front_desk' ? null : h('label', { class: 'row small', style: 'gap:10px;min-height:36px' }, freeTick, h('span', null, h('span', { class: 'strong' }, 'Give it free'), h('span', { class: 'muted' }, ' · the app opens for this program without a membership; nothing is charged')));
  const freeNow = (c.free_programs ?? []).find((f) => f.program_id === c.program?.id);
  const memberOpen = ['active', 'trialing'].includes(c.subscription?.status);
  const freeLine = role === 'front_desk' || !c.program ? null : h('div', { class: 'row wrap small', style: 'gap:8px;align-items:center' },
    freeNow ? [h('span', { class: 'dp-badge dp-badge--good' }, 'Given free'), h('span', { class: 'muted' }, `by ${freeNow.granted_by} on ${date(freeNow.created_at)}: the app opens for ${c.program.name} without a membership.`),
      btn('Take back', (e) => { if (!confirm(`Take ${c.program.name} back? ${first}'s app closes for it unless a membership opens it. The program stays assigned.`)) return; busy(e.currentTarget, async () => { await del(`/v1/free-programs/${freeNow.id}`); toast('Taken back.'); render(); }); }, 'ghost')]
      : memberOpen ? null : [h('span', { class: 'muted' }, `No membership: the app is closed for ${c.program.name}.`), btn('Give it free', (e) => busy(e.currentTarget, async () => { await post(`/v1/clients/${id}/free-programs`, { program_id: c.program.id }); toast(`${c.program.name} given free: ${first}'s app is open.`); render(); }), 'secondary')]);
  const appUrl = location.origin + c.app_link;
  const appTo = [c.email, ...(fam?.guardians ?? []).map((g) => g.email)].filter(Boolean);
  const training = panel('Training', { subtitle: c.program ? `On ${c.program.name}. ${plural(c.workouts_completed, 'workout')} logged.` : 'No program assigned yet.' },
    role === 'front_desk' ? null : h('div', { class: 'row' }, h('div', { class: 'grow' }, progSel), btn(c.program ? 'Switch program' : 'Assign program', (e) => busy(e.currentTarget, async () => {
      if (!progSel.value) throw new Error('Choose a program first.');
      if (c.program && c.program.id !== progSel.value && !confirm(`Move ${first} off ${c.program.name} and onto ${progSel.selectedOptions[0].textContent}? Their logged workouts stay.`)) return;
      await post(`/v1/programs/${progSel.value}/assign`, { client_id: id, ...(sched ? sched.body() : {}), ...(freeTick.checked ? { free: true } : {}) }); toast(`Program assigned to ${first}${freeTick.checked ? ', free' : ''}.`); render();
    }), 'secondary')),
    role === 'front_desk' ? null : schedBox,
    freeRow, freeLine,
    h('div', { class: 'stack-tight' }, h('span', { class: 'dp-label' }, 'Private app link'), h('span', { class: 'small muted' }, `${first}'s workouts, check-ins and progress. Anyone with the link can open it.`)),
    h('div', { class: 'row wrap' },
      !c.archived_at && appTo.length ? btn('Email app link', (e) => busy(e.currentTarget, async () => { const r = await post(`/v1/clients/${id}/app-link/email`); toast(`App link emailed to ${r.sent_to.join(' and ')}.`); }), 'secondary', { title: `Sends it to ${appTo.join(', ')}` }) : null,
      btn('Copy app link', () => copyText(appUrl, 'App link copied.'), 'outline'),
      h('a', { class: 'dp-btn dp-btn--ghost', href: c.app_link, target: '_blank', rel: 'noopener' }, 'Open app'),
      role === 'front_desk' ? null : btn('Reset link', (e) => { if (confirm('Issue a new link? The current one stops working.')) busy(e.currentTarget, async () => { await post(`/v1/clients/${id}/app-link`); toast('New app link issued.'); render(); }); }, 'ghost')),
    logs.data.length ? h('div', null, logs.data.slice(0, 5).map(workoutRow)) : null,
    startupBlock(id, first, c, role),
    role === 'front_desk' ? null : adaptiveSwitch(id, first, c),
    role === 'front_desk' || !c.program ? null : adaptBlock(id, first),
    role === 'front_desk' ? null : progressionsBlock(id, first));

  // Profile form. Edits are kept in profileDrafts, so a redraw (a note saved, a check-in) doesn't lose them, and
  // leaving the page asks first.
  const draft = profileDrafts.get(id) ?? {};
  const orig = { name: c.name, email: c.email ?? '', phone: c.phone ?? '', sex: c.sex ?? '', athlete_id: c.athlete_id ?? '', birth_date: c.birth_date ?? '', sport: c.sport ?? '', position: c.position ?? '', school: c.school ?? '', grad_year: c.grad_year == null ? '' : String(c.grad_year),
    emergency_name: c.emergency_name ?? '', emergency_phone: c.emergency_phone ?? '', medical_notes: c.medical_notes ?? '', notes: c.notes ?? '', training_type: c.training_type ?? '' };
  const val = (k) => draft[k] ?? orig[k];
  const f = {
    name: input({ value: val('name'), autocomplete: 'off' }), email: input({ type: 'email', value: val('email'), autocomplete: 'off' }), phone: input({ type: 'tel', value: val('phone'), autocomplete: 'off' }),
    sex: select([['', 'Not set'], ['M', 'Male'], ['F', 'Female']], { value: val('sex') }), training_type: select([['', 'Not set'], ...TRAINING], { value: val('training_type') }), athlete_id: input({ value: val('athlete_id'), style: 'font-family:var(--font-mono);text-transform:uppercase', autocomplete: 'off' }),
    birth_date: input({ type: 'date', value: val('birth_date'), max: bizDate() }), sport: input({ value: val('sport') }), position: input({ value: val('position') }), school: input({ value: val('school') }),
    grad_year: input({ type: 'number', inputmode: 'numeric', min: '2000', max: '2060', value: val('grad_year') }),
    emergency_name: input({ value: val('emergency_name') }), emergency_phone: input({ type: 'tel', value: val('emergency_phone') }),
    medical_notes: h('textarea', { class: 'dp-input' }), notes: h('textarea', { class: 'dp-input' })
  };
  f.medical_notes.value = val('medical_notes'); f.notes.value = val('notes');
  const unsaved = h('span', { class: 'dp-badge dp-badge--warn', role: 'status', style: 'display:none' }, 'Unsaved changes');
  const saveBtn = btn('Save changes', null, 'secondary');
  const discardBtn = btn('Discard changes', () => { profileDrafts.delete(id); render(); }, 'ghost', { style: 'display:none' });
  const guard = { check: (next) => (profileDrafts.has(id) && !String(next ?? '').startsWith(`#/clients/${id}`) ? `You have unsaved changes to ${first}'s profile. Leave without saving?` : null), discard: () => profileDrafts.delete(id) };
  leaveGuard = guard;
  const isDirty = () => Object.entries(f).some(([k, el]) => el.value !== orig[k]);
  const syncDirty = () => {
    if (leaveGuard !== guard) return;                 // a late change event from a page that was just left
    const d = Object.fromEntries(Object.entries(f).filter(([k, el]) => el.value !== orig[k]).map(([k, el]) => [k, el.value]));
    if (Object.keys(d).length) profileDrafts.set(id, d); else profileDrafts.delete(id);
    const dirty = !!Object.keys(d).length;
    unsaved.style.display = discardBtn.style.display = dirty ? '' : 'none';
    saveBtn.className = `dp-btn dp-btn--${dirty ? 'primary' : 'secondary'}`;
  };
  for (const el of Object.values(f)) { el.addEventListener('input', syncDirty); el.addEventListener('change', syncDirty); }
  saveBtn.addEventListener('click', (e) => busy(e.currentTarget, async () => {
    if (!isDirty()) return toast('Nothing to save. Change a field first.', 'warn');
    const body = {};
    for (const [k, el] of Object.entries(f)) {
      if (el.value === orig[k]) continue;
      body[k] = k === 'grad_year' ? (el.value ? Number(el.value) : null) : k === 'name' ? el.value : el.value.trim() === '' ? null : el.value;
    }
    await patch(`/v1/clients/${id}`, body);
    profileDrafts.delete(id);
    toast('Changes saved.'); render();
  }));
  const account = panel('Profile', {},
    h('div', { class: 'form-grid' }, field('Full name', f.name), field(fam ? 'Athlete email (optional)' : 'Email', f.email), field(fam ? 'Athlete phone (optional)' : 'Phone', f.phone), field('Birthday', f.birth_date)),
    h('div', { class: 'form-grid' }, field('Athlete ID', f.athlete_id, 'Connects every result, file and device to this athlete.'), field('Sex', f.sex, 'Only used for growth-spurt estimates.'), field('Trains', f.training_type, 'Hybrid: at the facility and on their own with the app. Shown under their name.')),
    h('div', { class: 'form-grid' }, field('Sport', f.sport), field('Position', f.position), field('School', f.school), field('Grad year', f.grad_year)),
    field('Medical notes', f.medical_notes, 'Allergies, injuries, conditions. Parents can update these in the Athlete app.'),
    h('div', { class: 'form-grid' }, field('Emergency contact', f.emergency_name), field('Emergency phone', f.emergency_phone)),
    field('Profile note', f.notes, 'One short note every staff member sees here. For dated notes, use Staff notes.'),
    h('div', { class: 'row wrap' }, saveBtn, discardBtn, unsaved),
    state.testMode ? h('div', { class: 'row wrap small' }, h('span', { class: 'grow muted' }, `Test card: ${c.card_status === 'declining' ? 'declines every charge' : 'charges succeed'}.`),
      btn(c.card_status === 'declining' ? 'Make card succeed' : 'Make card decline', (e) => busy(e.currentTarget, async () => { await patch(`/v1/clients/${id}`, { card_status: c.card_status === 'declining' ? 'ok' : 'declining' }); render(); }), 'ghost')) : null);
  syncDirty();

  const card = c.card.on_file
    ? h('div', { class: 'row wrap' }, h('div', { class: 'grow' }, `${(c.card.brand || 'Card').replace(/^./, (x) => x.toUpperCase())} ending ${c.card.last4 ?? '••••'}`,
          c.card.stale ? h('div', { class: 'small warn-text' }, 'Saved before Stripe was connected, so Stripe can\'t charge it. Press Change card, or send a link, so it can be added again.') : null),
        role === 'front_desk' ? null : btn('Remove card', (e) => { if (confirm('Remove the saved card? Membership renewals will fail until a new card is added.')) busy(e.currentTarget, async () => { await del(`/v1/clients/${id}/card`); toast('Card removed.'); render(); }); }, 'ghost'))
    : h('p', { class: 'muted' }, `No card saved. Save one when ${first} taps to pay, or send a secure link.`);
  const cardNote = state.payments.provider === 'stripe' ? h('p', { class: 'small muted dp-help' }, 'Card numbers are kept by Stripe, never here: this page shows only the brand, the last 4 digits and the expiry. Change card opens Stripe\'s secure page for the card to be typed in at the desk; Copy link sends the same page to the family.') : null;
  // Change card opens Stripe's secure page in a new tab (opened on the click itself, so the browser allows it): the card is typed
  // there, never here, and the page comes back to card-saved.html, which saves it on the client at once.
  const cardActions = h('div', { class: 'row wrap' },
    state.payments.provider === 'stripe' ? btn(c.card.on_file ? 'Change card' : 'Add a card', (e) => {
      const tab = window.open('', '_blank');
      busy(e.currentTarget, async () => {
        try { const { url } = await post(`/v1/clients/${id}/card/setup-link`, { open: true }); if (tab) tab.location = url; else location.href = url; }
        catch (err) { tab?.close(); toast(err.message, 'warn'); }
      });
    }, 'primary') : null,
    state.payments.provider === 'stripe' ? btn(c.card.on_file ? 'Copy link to send' : 'Copy card link for client', (e) => busy(e.currentTarget, async () => {
      const { url } = await post(`/v1/clients/${id}/card/setup-link`);
      await copyText(url, `Secure card link copied. Send it to ${first}.`);
    }), 'outline') : null,
    state.payments.can_simulate && !c.card.on_file ? btn('Add test card', (e) => busy(e.currentTarget, async () => { await post(`/v1/clients/${id}/card/test`); toast('Test card added.'); render(); }), 'ghost') : null);
  const locSel = select(locs.data.map((l) => [l.id, l.name]), { 'aria-label': 'Check-in location', value: (() => { try { return localStorage.getItem('dp_location'); } catch { return null; } })() || locs.data[0]?.id });
  const member = ['active', 'trialing', 'past_due'].includes(c.status);
  const visitWords = c.visits ? (c.visits.limit == null ? `${first} is a member (unlimited group classes). ` : `${first} is a member: ${c.visits.left} of ${c.visits.limit} membership sessions left this month${c.visits.carried ? ` (${c.visits.carried} carried over)` : ''}, ${c.visits.used} used; the count starts again ${date(c.visits.period_end)}. `) : '';
  // Packs expire (owner decision): the soonest lot's date, and what has already expired unused.
  const expiryWords = (type) => { const lot = c.credits.lots?.[type]?.[0]; return lot?.expires_at ? ` (${lot.sessions === c.credits[type] ? 'they' : lot.sessions} expire ${date(lot.expires_at)})` : ''; };
  const expiredWords = ['group', 'private'].filter((t) => c.credits.expired?.[t]).map((t) => `${c.credits.expired[t]} ${t} expired unused`).join(', ');
  const sessionsPanel = panel('Card & sessions', { subtitle: `${member ? visitWords || `${first} is a member (group classes included). ` : ''}${c.credits.group} group${expiryWords('group')} and ${plural(c.credits.private, 'private session')}${expiryWords('private')} left.${expiredWords ? ` ${expiredWords}.` : ''}${c.card.owner === 'family' ? ' Card belongs to the family.' : ''}` },
    card, cardActions, cardNote,
    c.archived_at ? null : locs.data.length ? h('div', { class: 'row' }, h('div', { class: 'grow' }, locSel), btn('Walk-in check-in', (e) => busy(e.currentTarget, async () => {
      // Members and athletes with group credits use a group session; otherwise a private credit.
      const r = await post(`/v1/clients/${id}/check-ins`, { location_id: locSel.value, credit_type: member || c.credits.group > 0 ? 'group' : 'private' });
      toast(r.covered_by === 'membership' ? `${first} checked in.` : `${first} checked in. ${r.credits_left} ${r.credit_type} ${r.credits_left === 1 ? 'session' : 'sessions'} left.`); render();
    }), 'secondary')) : h('p', { class: 'small muted' }, 'Add a location in Point of sale setup to check clients in.'),
    h('div', { class: 'row wrap' }, h('a', { class: `dp-btn dp-btn--${c.archived_at ? 'secondary' : 'primary'}`, href: `#/sell?client=${id}` }, 'Sell to ' + first),
      role === 'front_desk' ? null : btn('Adjust sessions', (e) => {
        const t = prompt('Which kind? Type "group" or "private".', 'group'); if (!t) return;
        const type = t.trim().toLowerCase(); if (!['group', 'private'].includes(type)) return toast('Type group or private.', 'warn');
        const a = prompt(`Add or remove ${type} sessions (e.g. 2 or -1):`, '1'); if (!a) return;
        busy(e.currentTarget, async () => { const r = await post(`/v1/clients/${id}/credits`, { delta: Number(a), credit_type: type, note: 'Coach adjustment' }); toast(`${r.balance} ${type} sessions left.`); render(); });
      }, 'ghost'),
      // Owner decision: what's left of a month's membership sessions is lost unless the owner agrees to carry it over.
      role === 'owner' && c.visits && c.visits.limit != null ? btn('Carry sessions over', (e) => {
        const n = prompt(`How many of ${first}'s membership sessions carry into next month? (${c.visits.left} left this month)`, String(Math.min(c.visits.left || 1, 100) || 1)); if (!n) return;
        const note = prompt('Why? (kept on the record)', '') ?? '';
        busy(e.currentTarget, async () => { const r = await post(`/v1/clients/${id}/visits/carry-over`, { sessions: Number(n), note, period: 'next' }); toast(`${r.sessions} ${r.sessions === 1 ? 'session' : 'sessions'} carried into the month starting ${date(r.period_start)}.`); render(); });
      }, 'ghost') : null),
    // The prepaid balance (owner's ask: a lump sum the family works off; shared by siblings): what's on it, its history, and
    // the owner's hand adjustment. Funds are added at the counter (Add funds under What to sell), paid any way the counter takes money.
    c.prepaid ? h('div', { class: 'row wrap', style: 'gap:8px;align-items:center' },
      h('span', { class: 'grow' }, h('span', { class: 'strong' }, `Prepaid balance: ${money(c.prepaid.balance)}`), h('span', { class: 'small muted' }, c.prepaid.shared ? ' · shared by the family · sessions, packs and class bookings come out of it first' : ' · sessions, packs and class bookings come out of it first')),
      c.archived_at ? null : h('a', { class: 'dp-btn dp-btn--ghost', href: `#/sell?client=${id}` }, 'Add funds'),
      c.prepaid.entries.length ? btn('History', () => prepaidHistoryDialog(c)) : null,
      role === 'owner' ? btn('Adjust', (e) => {
        const a = prompt(`Change ${first}'s prepaid balance by how much? (dollars; a minus takes off; now ${money(c.prepaid.balance)})`, ''); if (!a) return;
        const cents = Math.round(Number(a) * 100); if (!cents) return toast('Enter an amount, like 50 or -25.', 'warn');
        const note = prompt('Why? (kept on the record and shown on the history)', ''); if (!note?.trim()) return toast('Say why, so the family and your books agree.', 'warn');
        busy(e.currentTarget, async () => { const r = await post(`/v1/clients/${id}/prepaid/adjust`, { amount_cents: cents, note: note.trim() }); toast(`Prepaid balance is now ${money(r.balance)}.`); render(); });
      }, 'ghost') : null) : null,
    c.visit_carryovers?.length ? h('div', { class: 'stack-tight' }, ...c.visit_carryovers.slice(0, 3).map((k) => h('div', { class: 'list-item small' },
      h('span', { class: 'grow' }, `${k.sessions} carried into the month starting ${date(k.period_start)}${k.note ? ` · ${k.note}` : ''}${k.by_name ? ` · ${k.by_name}` : ''}`),
      role === 'owner' ? btn('Take back', (e) => busy(e.currentTarget, async () => { await api('DELETE', `/v1/visit-carryovers/${k.id}`); toast('Taken back.'); render(); }), 'ghost', { 'aria-label': `Take back ${k.sessions} carried-over sessions` }) : null))) : null,
    sales.data.length || visits.data.length ? h('div', null,
      ...sales.data.slice(0, 4).map((x) => h('div', { class: 'list-item small' }, h('span', { class: 'grow' }, `${x.description ?? 'Sale'} · ${x.location_name}`), badge(x.status), x.amount_cents == null ? null : h('span', { class: 'muted' }, money(x.amount_cents)))),
      ...visits.data.slice(0, 4).map((k) => h('div', { class: 'list-item small' }, h('span', { class: 'grow' }, `Checked in at ${k.location_name}`), h('span', { class: 'muted' }, ago(k.created_at))))) : null);

  // Family: parents with call, text and email, fix their details, re-send the sign-in email, remove a second parent,
  // record a paper waiver, add a sibling or a parent.
  const guardianRow = (g) => {
    const wrap = h('div', { class: 'list-item', style: 'align-items:flex-start;flex-wrap:wrap' });
    const view = () => fill(wrap,
      h('div', { class: 'grow stack-tight', style: 'min-width:200px' },
        h('span', { class: 'strong' }, g.name, g.is_primary ? h('span', { class: 'small muted' }, ' (primary)') : null, g.relationship ? h('span', { class: 'small muted' }, ` · ${g.relationship}`) : null),
        h('span', { class: 'small muted' }, [g.email, g.phone ? phoneText(g.phone) : null].filter(Boolean).join(' · '))),
      h('div', { class: 'row wrap', style: 'gap:4px' },
        g.phone ? h('a', { class: 'dp-btn dp-btn--ghost', href: telHref(g.phone) }, 'Call') : null,
        g.phone ? h('a', { class: 'dp-btn dp-btn--ghost', href: smsHref(g.phone) }, 'Text') : null,
        h('a', { class: 'dp-btn dp-btn--ghost', href: `mailto:${g.email}` }, 'Email'),
        btn('Edit', edit, 'ghost'),
        btn('Send sign-in email', (e) => busy(e.currentTarget, async () => { const r = await post(`/v1/families/${fam.id}/guardians/${g.id}/welcome`); toast(`Sign-in email sent to ${r.sent_to}.`); }), 'ghost'),
        role !== 'front_desk' && fam.guardians.length > 1 ? btn('Remove', (e) => { if (confirm(`Remove ${g.name} from the ${fam.name}? Their Athlete app sign-in stops working now.`)) busy(e.currentTarget, async () => { await del(`/v1/families/${fam.id}/guardians/${g.id}`); toast(`${g.name} removed.`); render(); }); }, 'ghost') : null));
    const edit = () => {
      const ef = { name: input({ value: g.name, autocomplete: 'off' }), email: input({ type: 'email', value: g.email, autocomplete: 'off' }), phone: input({ type: 'tel', value: g.phone ? phoneText(g.phone) : '', autocomplete: 'off' }) };
      const err = h('div', { class: 'dp-error', role: 'alert' });
      fill(wrap, h('form', { class: 'grow stack', style: 'min-width:200px', onSubmit: (e) => { e.preventDefault(); err.textContent = ''; busy(e.submitter, async () => {
        const body = {};
        if (ef.name.value.trim() !== g.name) body.name = ef.name.value;
        if (ef.email.value.trim().toLowerCase() !== g.email.toLowerCase()) body.email = ef.email.value;
        if (ef.phone.value.replace(/\D/g, '').slice(-10) !== String(g.phone ?? '').replace(/\D/g, '').slice(-10)) body.phone = ef.phone.value.trim() || null;
        if (!Object.keys(body).length) return view();
        try {
          await patch(`/v1/families/${fam.id}/guardians/${g.id}`, body);
          toast(`${ef.name.value.trim().split(' ')[0]}'s details saved.${body.email ? ' Send the sign-in email so they know the new address.' : ''}`);
          render();
        } catch (x) { err.textContent = x.message; }
      }); } },
        h('div', { class: 'form-grid cols-3' }, field('Name', ef.name), field('Email (they sign in with it)', ef.email), field('Phone', ef.phone)), err,
        h('div', { class: 'row' }, btn('Save parent', null, 'secondary', { type: 'submit' }), btn('Cancel', view, 'ghost'))));
      ef.name.focus();
    };
    view();
    return wrap;
  };
  const gName = input({ autocomplete: 'off' }), gEmail = input({ type: 'email', autocomplete: 'off' }), gPhone = input({ type: 'tel', autocomplete: 'off' });
  const sibName = input({ autocomplete: 'off' }), sibBirth = input({ type: 'date', max: bizDate() });
  const addSibling = async (checked = true) => {
    try {
      const x = await post(`/v1/families/${fam.id}/athletes`, { name: sibName.value, birth_date: sibBirth.value || undefined, check_duplicates: checked });
      toast(`${x.name} added to ${fam.name}.`); location.hash = `#/clients/${x.id}`;
    } catch (err) {
      if (err.code !== 'possible_duplicate') throw err;
      const d = err.details.duplicates;
      if (confirm(`${err.message}\n\n${d.map((x) => `${x.name} (${x.athlete_id}${x.archived ? ', archived' : ''})`).join('\n')}\n\nAdd ${sibName.value.trim()} as a new athlete anyway?`)) await addSibling(false);
    }
  };
  const paperBy = input({ autocomplete: 'off', value: fam?.guardians[0]?.name ?? '', 'aria-label': 'Parent who signed' });
  const famData = fam && isOwner() ? h('div', { class: 'row wrap small', style: 'gap:8px' },
    btn('Download family data', (e) => busy(e.currentTarget, () => download(`/v1/families/${fam.id}/export`)), 'ghost'),
    btn('Delete family data', (e) => {
      const typed = prompt(`This deletes the ${fam.name}'s personal information: parents, athletes' profiles, medical notes, test results and cards. Payment records stay for your accounts, with no names. It can't be undone.\n\nType the family name to confirm: ${fam.name}`);
      if (!typed) return;
      busy(e.currentTarget, async () => { await del(`/v1/families/${fam.id}`, { confirm: typed }); toast('Family data deleted.'); location.hash = '#/clients'; });
    }, 'ghost')) : null;
  const openAdd = hashQuery().get('add') === 'sibling';
  const familyPanel = fam ? panel(fam.name, { subtitle: fam.waiver.signed ? `Waiver signed ${date(fam.waiver.signed_at)} by ${fam.waiver.signed_by?.split(' <')[0]}` : 'Waiver not signed yet. Parents sign it in the Athlete app before booking.' },
      ...fam.guardians.map(guardianRow),
      // App notifications (no texts any more): whether a phone gets this athlete's reminders and updates, so staff can ask
      // the family to turn them on (the day-before reminder falls back to email when nobody can get one).
      c.notifications ? h('p', { class: c.notifications.on ? 'small' : 'small warn-text', style: 'margin:0' }, c.notifications.on
        ? `App notifications: on for ${c.name.split(' ')[0]}.`
        : `App notifications: off. No phone gets ${c.name.split(' ')[0]}'s reminders and updates yet; ask the family to open the Athlete app and turn notifications on.`) : null,
      // Photo and video (version 98): what the parent allowed for this athlete; a coach checks it before posting anything.
      h('p', { class: 'small', style: 'margin:0' }, 'Photos and video for ', c.name.split(' ')[0], ': ', h('strong', null, c.media?.summary ?? 'Coaching use only'),
        c.media?.signed ? ` (chosen by ${c.media.signed_by?.split(' <')[0]} ${date(c.media.signed_at)}${c.media.withdrawn_at ? `, public use withdrawn ${date(c.media.withdrawn_at)}` : c.media.current ? '' : ', under earlier wording'})` : c.media?.published ? ' (no release signed yet: coaching use only, nothing public)' : ' (the release isn\'t published yet)'),
      fam.waiver.signed ? null : h('form', { class: 'row wrap', style: 'align-items:flex-end', onSubmit: (e) => { e.preventDefault(); busy(e.submitter, async () => {
        if (!paperBy.value.trim()) throw new Error('Enter the name of the parent who signed.');
        if (!confirm(`Record that ${paperBy.value.trim()} signed the current waiver on paper today? Keep the paper copy.`)) return;
        await post(`/v1/families/${fam.id}/waiver`, { signed_by: paperBy.value }); toast('Paper waiver recorded.'); render();
      }); } }, h('div', { class: 'grow', style: 'min-width:200px' }, field('Signed on paper at the desk by', paperBy)), btn('Record paper waiver', null, 'secondary', { type: 'submit' })),
      fam.siblings.length ? h('p', { class: 'small' }, 'Siblings: ', ...fam.siblings.map((x, i) => [i ? ', ' : '', h('a', { href: `#/clients/${x.id}` }, x.name)])) : null,
      famData,
      // Add a parent or a sibling: two plain buttons (owner's ask), each opening its short form.
      (() => {
        const sibBox = h('div', { hidden: !openAdd }, h('form', { class: 'row wrap', style: 'margin-top:8px', onSubmit: (e) => { e.preventDefault(); busy(e.submitter, async () => { if (!sibName.value.trim()) throw new Error('Enter the sibling\'s full name.'); await addSibling(); }); } },
          h('div', { class: 'grow', style: 'min-width:180px' }, field('Sibling name', sibName)), field('Birthday', sibBirth), h('div', { style: 'align-self:flex-end' }, btn('Add sibling', null, 'secondary', { type: 'submit' }))));
        const parBox = h('div', { hidden: true }, h('form', { class: 'row wrap', style: 'margin-top:8px', onSubmit: (e) => { e.preventDefault(); busy(e.submitter, async () => { await post(`/v1/families/${fam.id}/guardians`, { name: gName.value, email: gEmail.value, phone: gPhone.value || undefined }); toast(`Parent added. ${gName.value.trim().split(' ')[0]} signs in with ${gEmail.value.trim()}.`); render(); }); } },
          h('div', { class: 'grow', style: 'min-width:180px' }, field('Parent name', gName)), field('Email', gEmail), field('Phone', gPhone), h('div', { style: 'align-self:flex-end' }, btn('Add parent', null, 'secondary', { type: 'submit' }))));
        const show = (box, other) => { box.hidden = !box.hidden; other.hidden = true; if (!box.hidden) box.querySelector('input')?.focus(); };
        return h('div', { class: 'stack-tight' },
          h('div', { class: 'row wrap', style: 'gap:8px' }, btn('Add a parent', () => show(parBox, sibBox), 'secondary'), btn('Add a sibling', () => show(sibBox, parBox), 'secondary')),
          parBox, sibBox);
      })())
    : null;

  // No family yet (a team roster athlete, or an adult): add a parent, or put them in a family you already have, so the
  // parents see them in the portal. Owners and coaches only.
  const noFamilyPanel = !fam && famList && !c.archived_at ? (() => {
    const np = { name: input({ autocomplete: 'off' }), email: input({ type: 'email', autocomplete: 'off' }), phone: input({ type: 'tel', autocomplete: 'off' }) };
    const pick = famList.data.length ? select([['', 'Choose a family'], ...famList.data.map((x) => [x.id, `${x.name}${x.guardians ? ` (${x.guardians})` : ''}`])], { 'aria-label': 'Family' }) : null;
    // Add a sibling with no parent yet (owner's ask): a family of the two athletes, a parent can be added later.
    const ns = { name: input({ autocomplete: 'off' }), birth: input({ type: 'date', max: bizDate() }) };
    const addSib = async (checked = true) => {
      try {
        const r = await post(`/v1/clients/${id}/family`, { sibling: { name: ns.name.value, birth_date: ns.birth.value || undefined }, check_duplicates: checked });
        toast(`${r.sibling.name} added as ${first}'s sibling. Add a parent from either profile when you have one.`); location.hash = `#/clients/${r.sibling.id}`;
      } catch (err) {
        if (err.code !== 'possible_duplicate') throw err;
        const d = err.details.duplicates;
        if (confirm(`${err.message}\n\n${d.map((x) => `${x.name} (${x.athlete_id}${x.archived ? ', archived' : ''})`).join('\n')}\n\nAdd ${ns.name.value.trim()} as a new athlete anyway?`)) await addSib(false);
      }
    };
    return panel('Family', { subtitle: `${first} isn't in a family yet. Add a parent so they can sign in to the Athlete app and see ${first}'s results and team news, or a sibling.` },
      h('form', { class: 'row wrap', style: 'align-items:flex-end', onSubmit: (e) => { e.preventDefault(); busy(e.submitter, async () => {
        if (!np.name.value.trim() || !np.email.value.trim()) throw new Error('Enter the parent\'s name and email.');
        await post(`/v1/clients/${id}/family`, { parent: { name: np.name.value, email: np.email.value, phone: np.phone.value || undefined } });
        toast(`Parent added. ${np.name.value.trim().split(' ')[0]} signs in at ${location.origin}/client with ${np.email.value.trim()}.`); render();
      }); } }, h('div', { class: 'grow', style: 'min-width:160px' }, field('Parent name', np.name)), field('Email', np.email), field('Phone', np.phone), btn('Add parent', null, 'secondary', { type: 'submit' })),
      h('form', { class: 'row wrap', style: 'align-items:flex-end', onSubmit: (e) => { e.preventDefault(); busy(e.submitter, async () => { if (!ns.name.value.trim()) throw new Error('Enter the sibling\'s full name.'); await addSib(); }); } },
        h('div', { class: 'grow', style: 'min-width:180px' }, field('Sibling name', ns.name)), field('Birthday', ns.birth), btn('Add sibling', null, 'secondary', { type: 'submit' })),
      pick ? h('form', { class: 'row wrap', style: 'align-items:flex-end', onSubmit: (e) => { e.preventDefault(); busy(e.submitter, async () => {
        if (!pick.value) throw new Error('Choose the family first.');
        const name = pick.selectedOptions[0].textContent;
        if (!confirm(`Put ${first} in ${name}? Its parents will see ${first}'s profile, results and messages in the Athlete app.`)) return;
        await post(`/v1/clients/${id}/family`, { family_id: pick.value }); toast(`${first} is in the family now.`); render();
      }); } }, h('div', { class: 'grow', style: 'min-width:200px' }, field('Or a family you already have', pick)), btn('Put in this family', null, 'ghost', { type: 'submit' })) : null);
  })() : null;

  // Upcoming sessions: book one from here (next two weeks) and cancel (credits back, card payments refunded, waitlist moves up).
  const lateHours = Number(settings.late_cancel_hours ?? 12);
  const cancelBooking = (b) => {
    const late = b.status === 'booked' && Date.parse(b.starts_at) - Date.now() < lateHours * 3600000;
    const done = (r) => { toast(r.late ? r.message : `Canceled.${b.coverage === 'credit' ? ` ${first}'s session credit is back.` : b.coverage === 'paid' ? ' The card payment is refunded.' : ''}`); render(); };
    teamDialog(`Cancel ${first}'s ${b.status === 'waitlisted' ? 'waitlist spot' : 'booking'}?`,
      h('p', null, `${b.session_name}, ${tzFmt(b.starts_at, { weekday: 'long', month: 'short', day: 'numeric' })} at ${timeOf(b.starts_at)}.`,
        late ? ` It starts in less than ${lateHours} hours: a late cancel keeps the session used (credit or payment). You can give it back instead.` : b.coverage === 'credit' ? ' The session credit goes back.' : b.coverage === 'paid' ? ' The card payment is refunded.' : ''),
      late ? [{ label: 'Give the session back', variant: 'secondary', onClick: async () => done(await post(`/v1/bookings/${b.id}/cancel`, { waive: true })) },
        { label: 'Late cancel', variant: 'ghost', onClick: async () => done(await post(`/v1/bookings/${b.id}/cancel`, { waive: false })) }, { label: 'Keep it', variant: 'ghost' }]
        : [{ label: `Cancel ${b.status === 'waitlisted' ? 'waitlist spot' : 'booking'}`, variant: 'secondary', onClick: async () => done(await post(`/v1/bookings/${b.id}/cancel`, { waive: false })) }, { label: 'Keep it', variant: 'ghost' }]);
  };
  const bookDialog = async () => {
    const sched = (await get('/v1/schedule')).data;
    const mine = new Set(upcoming.data.map((b) => b.session_id));
    const options = sched.filter((s) => ['group', 'clinic', 'camp', 'evaluation'].includes(s.kind) && !mine.has(s.id) && Date.parse(s.starts_at) > Date.now());
    const search = input({ type: 'search', placeholder: 'Class, coach or place', 'aria-label': 'Find a session', autocomplete: 'off' });
    const pay = select([['', member || c.credits.group || c.credits.private ? 'Use the membership or a session left, otherwise pay at the session' : 'Pay at the session'], ...(c.card.on_file ? [['card_on_file', 'Charge the card on file for the drop-in']] : [])], { 'aria-label': 'How it\'s paid for' });
    const box = h('div', { class: 'stack-tight', style: 'max-height:50vh;overflow:auto' });
    const book = async (s, e, overrideAge = false) => {
      const b = e.currentTarget; b.disabled = true;
      try {
        const r = await post(`/v1/sessions/${s.id}/bookings`, { client_id: id, pay: pay.value || undefined, override_age: overrideAge || undefined });
        document.getElementById('dialog').close();
        toast(r.status === 'waitlisted' ? `${first} is on the waitlist for ${s.name}. The family is emailed if a spot opens.` : `${first} is booked for ${s.name}.${r.coverage === 'unpaid' ? ' Payment is due at the session.' : ''}`);
        render();
      } catch (x) {
        if (/This session is for ages/.test(x.message) && !overrideAge && confirm(`${x.message}\n\nBook anyway?`)) { b.disabled = false; return book(s, { currentTarget: b }, true); }
        toast(x.message, 'warn');
      } finally { b.disabled = false; }
    };
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      const rows = options.filter((s) => !q || `${s.name} ${s.coach_name ?? ''} ${s.location_name}`.toLowerCase().includes(q));
      fill(box, rows.length ? rows.slice(0, 60).map((s) => {
        const full = s.booked_count >= s.capacity;
        return h('div', { class: 'list-item', style: 'flex-wrap:wrap' },
          h('div', { class: 'grow stack-tight', style: 'min-width:180px' }, h('span', { class: 'strong' }, s.name),
            h('span', { class: 'small muted' }, `${tzFmt(s.starts_at, { weekday: 'short', month: 'short', day: 'numeric' })} ${timeOf(s.starts_at)} · ${s.location_name}${s.coach_name ? ` · ${s.coach_name}` : ''} · ${full ? `full${s.waitlist_count ? `, ${s.waitlist_count} waiting` : ''}` : `${s.capacity - s.booked_count} ${s.capacity - s.booked_count === 1 ? 'spot' : 'spots'} left`}`)),
          btn(full ? 'Join waitlist' : 'Book', (e) => book(s, e), 'secondary'));
      }) : h('p', { class: 'muted' }, options.length ? `No sessions match "${search.value.trim()}".` : 'No classes, clinics, camps or evaluations with room in the next two weeks. Privates are booked from open hours in Schedule.'));
    };
    search.addEventListener('input', draw); draw();
    teamDialog(`Book a session for ${first}`, h('div', { class: 'stack' }, h('p', { class: 'small muted', style: 'margin:0' }, 'The next two weeks. When a session is full, the booking joins the waitlist.'), search, field('How it\'s paid for', pay), box), [{ label: 'Close', variant: 'ghost' }]);
    search.focus();
  };
  const bookingsPanel = panel('Upcoming sessions', { action: c.archived_at ? null : btn('Book a session', (e) => busy(e.currentTarget, bookDialog), 'secondary') },
    upcoming.data.length ? upcoming.data.slice(0, 10).map((b) => h('div', { class: 'list-item small', style: 'flex-wrap:wrap' },
      h('a', { class: 'grow', href: `#/schedule/${b.session_id}`, style: 'color:inherit;min-width:180px' }, `${tzFmt(b.starts_at, { weekday: 'short', month: 'short', day: 'numeric' })} ${timeOf(b.starts_at)} · ${b.session_name}`),
      b.status === 'waitlisted' ? h('span', { class: 'dp-badge dp-badge--neutral' }, 'Waitlist') : coverBadge(b.coverage),
      btn('Cancel', () => cancelBooking(b), 'ghost', { 'aria-label': `Cancel ${b.session_name}` })))
      : h('p', { class: 'muted small' }, 'Nothing booked.'),
    upcoming.data.length > 10 ? h('p', { class: 'small muted' }, `And ${upcoming.data.length - 10} more. See Schedule.`) : null);

  const sum = att.summary;
  const attendancePanel = panel('Attendance', { subtitle: sum.last_visit_at ? `Last here ${ago(sum.last_visit_at).toLowerCase()}.` : 'Not checked in yet.' },
    h('div', { class: 'pulse' },
      pulseTile('Visits', sum.visits_30, 'Last 30 days'), pulseTile('No-shows', sum.no_shows_30, 'Last 30 days', { tone: sum.no_shows_30 ? 'warn' : null }),
      pulseTile('Late cancels', sum.late_cancels_30, 'Last 30 days'), pulseTile('Visits', sum.visits_90, 'Last 90 days')),
    att.recent.length ? h('div', null, att.recent.slice(0, 8).map((r) => h('div', { class: 'list-item small' },
      h('span', { class: 'grow' }, `${tzFmt(r.at, { weekday: 'short', month: 'short', day: 'numeric' })} · ${r.session_name ?? `Checked in at ${r.location_name}`}`),
      h('span', { class: `dp-badge dp-badge--${OUTCOME[r.outcome][1]}` }, OUTCOME[r.outcome][0])))) : null);

  const headline = perfData.data.filter((p) => p.headline && p.better !== 'none');
  const perfPanel = panel('Testing', { subtitle: headline.length ? 'Best result and change since the first test.' : null, action: headline.length ? h('a', { class: 'dp-btn dp-btn--secondary', href: `/report.html?client=${id}`, target: '_blank' }, 'Progress report') : h('a', { class: 'dp-btn dp-btn--secondary', href: '#/testing' }, 'Testing days') },
    headline.length ? headline.slice(0, 12).map((p) => h('div', { class: 'list-item small' },
      h('span', { class: 'grow' }, `${p.test_name}${p.side ? ` (${p.side})` : ''}`),
      h('span', { class: 'strong' }, fmtResult(p.best, p.unit, p.decimals)),
      p.tests_count > 1 ? h('span', { class: p.improved ? 'good-text' : 'muted', style: 'min-width:84px;text-align:right' }, `${p.change > 0 ? '+' : ''}${fmtResult(p.change, p.unit, p.decimals, { delta: true })}`) : h('span', { class: 'muted', style: 'min-width:84px;text-align:right' }, 'first test')))
      : h('p', { class: 'muted small' }, 'No test results yet.'),
    devLinks.data.length ? h('p', { class: 'small muted' }, 'Linked devices: ', devLinks.data.map((l) => `${l.provider} ${l.external_id.replace(/^name:/, 'name ')}`).join(', ')) : null);
  const volumePanel = panel('Training volume', { subtitle: `What ${first} logged: this week against last, twelve weeks of sets, the program's phases and the most-logged exercises.` }, volumeBlock(volume, { who: 'coach', first }));
  // Maxes (owner decision): the lifts a program loads from, on file or estimated from logged sets; the athlete and the family enter their own too.
  const maxesPanel = panel('Maxes', { subtitle: `The weights in ${first}'s program come from these. A max entered here shows to the family at once; with nothing on file the estimate from logged sets stands in.` },
    maxesBlock(maxData, { who: 'coach', first, canEdit: role !== 'front_desk', save: (b) => post(`/v1/clients/${id}/maxes`, b), remove: (rid) => del(`/v1/clients/${id}/maxes/${rid}`), reload: render }),
    // Every exercise's max ("This is my max" in the app, or raised from a logged set by the rep table), with who changed what.
    h('div', { class: 'stack-tight', style: 'margin-top:12px' }, h('span', { class: 'small strong' }, 'Every exercise'),
      exerciseMaxesBlock(exMaxes, { first, canEdit: role !== 'front_desk', save: (b) => post(`/v1/clients/${id}/exercise-maxes`, b), remove: (mid) => del(`/v1/clients/${id}/exercise-maxes/${mid}`), reload: render })));
  // Bar speed from a velocity device (version 81): per exercise, the load-velocity profile and the estimated max it points to.
  const barSpeedPanel = panel('Bar speed', { subtitle: `For every exercise ${first} has done on a velocity device (Output, GymAware, FLEX, Enode, Perch, or any device's CSV): the heaviest weight, the fastest bar speed at that weight, and the estimated one-rep max.`,
    action: role === 'owner' ? h('a', { class: 'dp-btn dp-btn--secondary', href: `#/testing/connections?athlete=${id}` }, 'Import a file') : null },
    vbtBlock(barSpeed, { who: 'coach', first }));
  const age = c.birth_date ? Math.floor((Date.now() - Date.parse(c.birth_date)) / (365.25 * 86400000)) : null;

  // Archive: owners and coaches. Refused with a membership; upcoming bookings are canceled only after a second yes.
  const canArchive = role !== 'front_desk';
  const archive = (e) => {
    if (!confirm(`Archive ${first}? They leave the client list, search and pickers, and get no automatic emails or notifications. Nothing is deleted and you can bring them back any time.`)) return;
    busy(e.currentTarget, async () => {
      try { await post(`/v1/clients/${id}/archive`); }
      catch (err) { if (err.code !== 'confirm_required' || !confirm(`${err.message}\n\nArchive and cancel them?`)) throw err; await post(`/v1/clients/${id}/archive`, { confirm: true }); }
      toast(`${first} is archived. Find them under Clients → Archived.`); render();
    });
  };
  const restore = (e) => busy(e.currentTarget, async () => { await post(`/v1/clients/${id}/restore`); toast(`${first} is back on the client list.`); render(); });
  const pinned = notesList.data.filter((n) => n.pinned);
  // Who to call: the primary parent, or the client themselves.
  const contact = fam?.guardians[0] ?? (c.phone || c.email ? { name: c.name, phone: c.phone, email: c.email } : null);
  const contactRow = contact ? h('div', { class: 'row wrap', style: 'gap:8px' },
    h('span', { class: 'small muted' }, fam ? `${contact.name.split(' ')[0]} (parent):` : 'Contact:'),
    contact.phone ? h('a', { class: 'dp-btn dp-btn--secondary', href: telHref(contact.phone) }, 'Call') : null,
    contact.phone ? h('a', { class: 'dp-btn dp-btn--secondary', href: smsHref(contact.phone) }, 'Text') : null,
    contact.email ? h('a', { class: 'dp-btn dp-btn--secondary', href: `mailto:${contact.email}` }, 'Email') : null,
    c.emergency_phone && !c.medical_notes ? h('a', { class: 'dp-btn dp-btn--ghost', href: telHref(c.emergency_phone) }, `Emergency: ${c.emergency_name ?? 'call'}`) : null) : null;
  const teamsLine = c.teams?.length ? h('p', { class: 'small', style: 'margin:0' }, 'Team: ', ...c.teams.map((t, i) => [i ? ', ' : '', isOwner() ? h('a', { href: `#/teams/${t.id}` }, t.name) : t.name])) : null;
  // Recovery & sleep: the athlete's wearable (WHOOP, Oura) pulls on its own; nothing is brought in by hand (owner decision).
  const wear = outside ? wearablesBlock({ first, canConnect: ['owner', 'coach'].includes(role), list: async () => ({ ...(await get(`/v1/clients/${id}/wearables`)), providers: (await get('/v1/wearables/status')).providers.filter((p) => p.ready) }),
    connect: (p) => post(`/v1/clients/${id}/wearables/${p}/connect`), disconnect: (w) => del(`/v1/wearables/${w}`), sync: ['owner', 'coach'].includes(role) ? (w) => post(`/v1/wearables/${w}/sync`) : null, afterChange: () => render() }) : null;
  const outsidePanel = outside ? h('div', { class: 'stack' }, dataSummary(outside, { title: 'Recovery & sleep', empty: `Nothing on file yet. Connect ${first}'s WHOOP or Oura below (parents can too, from the Athlete app).` }),
    panel('Linked wearables', { subtitle: 'Recovery, sleep, strain and workouts pulled a few times a day from the athlete\'s own account.' }, wear.el)) : null;
  // Form checks (services/formchecks.js): clips the athlete sent from the app; owners and coaches watch and answer here.
  const canAnswer = ['owner', 'coach'].includes(role);
  const fcBlock = canAnswer ? formChecksBlock({ who: 'staff', first, list: () => get(`/v1/form-checks?client_id=${id}`), play: (f, which) => get(`/v1/form-checks/${f}/video?which=${which}`),
    reply: (f, text) => post(`/v1/form-checks/${f}/reply`, { text }), replyVideo: { start: (f, b) => post(`/v1/form-checks/${f}/reply-video`, b), finish: (f) => post(`/v1/form-checks/${f}/reply-video/done`) },
    remove: (f) => del(`/v1/form-checks/${f}`), empty: `${first} hasn't sent a form check yet. In the app, each exercise has a Send a form check button once the private clips bucket is set up (Settings → Backups & jobs).` }) : null;
  // Sprint analysis (services/sprint.js): this athlete's reps, graded; owners and coaches add, mark and send them.
  const sprintPanel = canAnswer ? panel('Mobile Coach', { subtitle: 'Clips of top speed, acceleration and change of direction, with each position graded and the timing.' }, clientSprintPanel(id, { api, onOpen: (sid) => { location.hash = `#/sprint/${sid}`; } })) : null;
  const formChecksPanel = canAnswer ? panel('Form checks', { subtitle: 'Clips sent from the app. Your answer goes to the athlete as a message too; add a clip of your own if it helps.' }, fcBlock.el) : null;
  // The page's sections as tabs. Each panel is built once above; a tab shows only its own panels, so the page stays
  // short and money stays where the roles rules put it (panels the signed-in role can't have are already null).
  // Everything the athlete did, newest first (the builder redesign, step 5): one line each, linking to the tab that holds it.
  const TL_TABS = { workout: 'training', step: 'training', checkin: 'training', result: 'testing', max: 'testing', badge: 'testing', sprint: 'sprint', form_check: 'form-checks', attendance: 'schedule', reading: 'education', purchase: 'membership', bar_speed: 'testing' };
  const timelinePanel = panel('Timeline', { subtitle: `Everything ${first} did, newest first: workouts, results, maxes, bar speed, sprint reps, form checks, check-ins, sessions, badges, reading and steps up.` },
    timelineBlock(get, `/v1/clients/${id}/athlete-timeline`, { linkFor: (it) => (TL_TABS[it.kind] && TABS_HAVE(TL_TABS[it.kind]) ? `#/clients/${id}?tab=${TL_TABS[it.kind]}` : null) }));
  const TABS = [
    ['timeline', 'Timeline', [timelinePanel]],
    ['family', 'Family', [familyPanel ?? noFamilyPanel, requestsPanel, mergePanel]],
    ['membership', 'Membership', [membership, sessionsPanel, payments, payLinks]],
    ['schedule', 'Sessions', [bookingsPanel, attendancePanel]],
    ['training', 'Training', [training, calendarPanel(calendar, { first, canEdit: role !== 'front_desk', deps: { get, post, patch }, reload: render }), gamesPanel(id, first, role !== 'front_desk'), volumePanel, eng.accountability, eng.goals, eng.badges]],
    ['testing', 'Testing', [maxesPanel, barSpeedPanel, perfPanel, eng.targets]],
    ['recovery', 'Recovery & sleep', [outsidePanel]],
    ['form-checks', 'Form checks', [formChecksPanel]],
    ['sprint', 'Mobile Coach', [sprintPanel]],
    ['messages', 'Messages', [eng.messages]],
    ['education', 'Education', [eng.education]],
    ['notes', 'Notes', [staffNotesPanel(id, notesList.data)]],
    ['contact', 'Contact history', [contactHistoryPanel(id, c)]],
    ['profile', 'Profile', [account]]
  ].map(([key, label, panels]) => [key, label, panels.filter(Boolean)]).filter(([, , panels]) => panels.length);
  function TABS_HAVE(key) { return TABS.some(([k]) => k === key); }
  // Older links name a section (Today's "Watch" is ?tab=form-checks, "Open" ?tab=training, the card ?tab=sessions).
  const TAB_ALIASES = { requests: 'family', merge: 'family', sessions: 'membership', upcoming: 'schedule', attendance: 'schedule', outside: 'recovery' };
  const tabBar = h('nav', { class: 'tm-jump', role: 'tablist', 'aria-label': 'Sections' }, TABS.map(([key, label]) => h('button', { type: 'button', role: 'tab', 'aria-selected': 'false', 'data-tab': key }, label)));
  const content = h('div', { class: 'stack', style: 'gap:24px' });
  fill(main,
    header(h('span', { class: 'row wrap', style: 'gap:12px;align-items:center' }, c.name, ...(c.tags ?? []).map(tagChip), idChip(c.athlete_id), trainingTag(c), c.archived_at ? h('span', { class: 'dp-badge dp-badge--muted' }, 'Archived') : null), [age != null ? `Age ${age}` : null, c.grad_year ? `Class of ${c.grad_year}` : null, c.sport, c.position, c.email, `client since ${date(c.created_at)}`].filter(Boolean).join(' · '),
      h('div', { class: 'row' }, isOwner() ? btn('Tags', () => clientTagsDialog(c), 'ghost', { title: 'Add or take off a profile tag like Legacy' }) : null, canArchive && !c.archived_at ? btn('Archive', archive, 'ghost') : null, h('a', { class: 'dp-btn dp-btn--secondary', href: '#/clients' }, 'All clients'))),
    c.archived_at ? h('div', { class: 'dp-panel row wrap', role: 'note', style: 'gap:12px;align-items:center' }, h('span', { class: 'grow' }, `Archived ${date(c.archived_at)}${c.archived_by ? ` by ${c.archived_by}` : ''}. ${first} is hidden from lists and pickers and gets no automatic emails or notifications.`), canArchive ? btn(`Bring ${first} back`, restore, 'primary') : null) : null,
    c.from_import?.needs_finishing ? h('div', { class: 'dp-panel', role: 'note', style: 'border-left:3px solid var(--amber)' }, h('span', { class: 'warn-text' }, `Made from ${c.from_import.source ? `the ${c.from_import.source} upload` : 'a device upload'} on ${new Date(c.from_import.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}, with only the name in the file. Add a parent, contact details and the waiver (Family tab). Until then nobody can sign in and nothing is sent.`)) : null,
    c.payment_locked ? h('div', { class: 'dp-panel', role: 'note', style: 'border-left:3px solid var(--amber)' }, h('span', { class: 'warn-text' }, `Locked out over a declined membership payment${c.payment_locked.amount_cents != null ? ` (${money(c.payment_locked.amount_cents)})` : ''}${c.payment_locked.athletes.length && !c.payment_locked.athletes.includes(c.name) ? ` for ${c.payment_locked.athletes.join(', ')}` : ''}. The family can only update the card and pay in the Athlete app; workouts, booking online and self check-in are paused. You can still book and check them in here.`)) : null,
    c.medical_notes ? h('div', { class: 'test-banner', role: 'note' }, `Medical: ${c.medical_notes}`, c.emergency_name || c.emergency_phone ? [' · Emergency: ', c.emergency_name ?? '', ' ', c.emergency_phone ? h('a', { href: telHref(c.emergency_phone), style: 'color:inherit;text-decoration:underline' }, c.emergency_phone) : null] : null) : null,
    pinned.length ? h('div', { class: 'dp-panel stack-tight', role: 'note', style: 'border-left:3px solid var(--green-bright, #7DBA70)' }, pinned.map((n) => h('div', null, h('span', { class: 'dp-label', style: 'margin:0' }, `Pinned · ${n.author_name} · ${date(n.created_at)}${n.coach_only ? ' · Coach only' : ''}`), h('div', { style: 'white-space:pre-wrap' }, n.body)))) : null,
    contactRow || teamsLine ? h('div', { class: 'stack-tight' }, contactRow, teamsLine) : null,
    tabBar, content);
  // Nothing shows until a section is clicked (owner decision): the bar lists the sections, the chosen one fills the page.
  const openTab = (key, { focus = false } = {}) => {
    const tab = TABS.find(([k]) => k === key);
    for (const b of tabBar.children) b.setAttribute('aria-selected', String(b.dataset.tab === key));
    fill(content, tab ? tab[2] : h('p', { class: 'muted small', style: 'margin:8px 0' }, 'Pick a section above to see it.'));
    const q = hashQuery(); if (tab) q.set('tab', key); else q.delete('tab');
    const qs = q.toString(); history.replaceState(null, '', `#/clients/${id}${qs ? `?${qs}` : ''}`);
    if (focus && key === 'family' && noFamilyPanel == null && fam) sibName.focus();
  };
  for (const b of tabBar.children) b.addEventListener('click', () => openTab(b.dataset.tab));
  const wanted = hashQuery().get('tab');
  const start = openAdd ? 'family' : wanted ? (TAB_ALIASES[wanted] ?? wanted) : null;
  if (start && TABS.some(([k]) => k === start)) openTab(start, { focus: openAdd }); else openTab(null);
}

// Progression steps for one athlete (services/progression.js): suggestions to approve or dismiss, the steps applied
// with Undo, and a step added by hand. Owners and coaches; front desk doesn't see it.
// Today: the roster's training week from the calendar. Who is behind (two planned workouts missed in a row) and the totals.
function trainingWeekPanel(t) {
  if (!t || !t.on_programs) return null;
  return panel('Training this week', { subtitle: `${t.done} of ${t.planned} planned workouts done · ${t.missed} missed · ${t.on_pace} of ${t.on_programs} on pace.`, action: h('a', { class: 'dp-btn dp-btn--ghost', href: '#/programs' }, 'Whole roster') },
    t.behind_athletes.length ? t.behind_athletes.map((a) => h('div', { class: 'list-item' },
      h('div', { class: 'grow stack-tight' }, h('a', { href: `#/clients/${a.id}?tab=training`, class: 'strong', style: 'color:inherit' }, a.name),
        h('span', { class: 'small muted' }, `${a.program_name}${a.teams?.length ? ` · ${a.teams.map((x) => x.name).join(', ')}` : ''} · ${a.week.done} of ${a.week.planned} this week`)),
      h('span', { class: 'dp-badge dp-badge--warn' }, `Missed ${a.missed_streak} in a row`)))
      : h('p', { class: 'muted', style: 'margin:0' }, t.behind ? `${t.behind} behind.` : 'Nobody is behind. Every planned workout so far this week is done or still ahead.'));
}
// The start-up answers (schema 67, services/startup.js): what the athlete (or a parent) said about their goal, experience,
// days, where they train and their gear; which program the rules suggest; a coach can answer or fix them, and place them.
function startupBlock(clientId, first, c, role) {
  const box = h('div', { class: 'stack-tight', style: 'border-top:1px solid var(--line-subtle);padding-top:10px' });
  let editing = false;
  const draw = async () => {
    const d = await get(`/v1/clients/${clientId}/training-profile`);
    const p = d.profile, canEdit = role !== 'front_desk';
    const save = async (form, place) => {
      const prob = form.problem(); if (prob && place) throw new Error(prob);
      const r = await put(`/v1/clients/${clientId}/training-profile`, { ...form.body(), place });
      editing = false;
      if (r.placed?.outcome === 'assigned') { toast(`${first} is on ${r.placed.program.name}.`); render(); return; }
      if (place && r.placed?.outcome === 'no_match') toast('Saved. No rule fits: assign a program above.', 'warn'); else toast('Saved.');
      draw();
    };
    if (editing) {
      const form = startupForm(d.questions, p, { who: 'coach', name: first });
      fill(box, h('span', { class: 'dp-label' }, 'Start-up answers'), form.el, h('div', { class: 'row wrap' },
        btn('Save', (e) => busy(e.currentTarget, () => save(form, false)), 'secondary'),
        c.program ? null : btn('Save and place by the rules', (e) => busy(e.currentTarget, () => save(form, true)), 'primary'),
        btn('Cancel', () => { editing = false; draw(); }, 'ghost')));
      return;
    }
    const match = d.match?.rule;
    fill(box, h('div', { class: 'row wrap', style: 'align-items:center' }, h('span', { class: 'dp-label grow' }, 'Start-up answers'), canEdit ? btn(p ? 'Change answers' : 'Answer for them', () => { editing = true; draw(); }, 'ghost') : null),
      p ? h('div', { class: 'stack-tight' },
        h('span', { class: 'small' }, summaryText(p)),
        p.sport || p.note ? h('span', { class: 'small muted' }, [p.sport ? `Sport: ${p.sport}` : null, p.note ? `“${p.note}”` : null].filter(Boolean).join(' · ')) : null,
        h('span', { class: 'small muted' }, `Answered by ${p.answered_by === 'coach' ? 'a coach' : p.answered_by === 'parent' ? 'a parent' : first} ${ago(p.updated_at ?? p.answered_at).toLowerCase()}.${p.outcome ? ` ${OUTCOME_TEXT[p.outcome]}${p.outcome_program ? ` (${p.outcome_program.name})` : ''}.` : ''}`),
        !c.program ? h('div', { class: 'row wrap', style: 'align-items:center;gap:8px' },
          h('span', { class: 'small' }, match ? `The rules say: ${match.program_name} (${match.name ?? 'rule'}).` : d.match?.reason === 'unanswered' ? 'Goal, experience and days are needed before the rules can place them.' : 'No start-up rule fits these answers. Assign a program above, or add a rule on the Programs page.'),
          match && canEdit ? btn(`Put ${first} on ${match.program_name}`, (e) => busy(e.currentTarget, async () => { await post(`/v1/clients/${clientId}/training-profile/approve`); toast(`${first} is on ${match.program_name}.`); render(); }), 'secondary') : null) : null)
        : h('span', { class: 'small muted' }, `${first} hasn't answered the start-up questions. The app asks on first open with no program; ${canEdit ? 'or answer for them here.' : 'a coach can answer for them.'}`));
  };
  draw().catch((e) => fill(box, h('p', { class: 'small muted' }, e.message)));
  return box;
}
// The adaptive plan (services/adapt.js): what the athlete's calendar calls for (a missed week coming round again, a minimum
// week after misses in a row, the next phase early after two clean weeks), approve or dismiss, undo what was applied.
const ADJ_KIND = { shift: 'Missed week', minimum: 'Minimum week', advance: 'Next phase early' };
// The game-week helper (gameweek.js): the athlete's games, the advice for each day around them, and the workouts that
// land on the wrong day with Move it (the same move as the training calendar's).
function gamesPanel(clientId, first, canEdit) {
  const block = gamesBlock({ first, who: 'coach', canEdit,
    api: { plan: () => get(`/v1/clients/${clientId}/game-plan`), add: (b) => post(`/v1/clients/${clientId}/games`, b), update: (gid, b) => patch(`/v1/clients/${clientId}/games/${gid}`, b), remove: (gid) => del(`/v1/clients/${clientId}/games/${gid}`),
      preview: (b) => post(`/v1/clients/${clientId}/games/preview`, b), import: (b) => post(`/v1/clients/${clientId}/games/import`, b) } });
  return panel('Games and game week', { subtitle: `${first}'s games, races and competitions (added here, in the app or by the family). Every day of the training calendar takes a colour from them: green is the workout as written, yellow one set fewer on every exercise, red half the sets; the exercises, reps and weights never change. The rules are on the Programs page.` }, block.el);
}
// Adaptive programming on or off for this athlete alone (version 102, owner's ask: "turn off adaptive programming ...
// so I won't get 65 notifications to increase reps per set in the warm up"). On by default. Off: no progression steps
// and no adaptive-plan changes are suggested for them, and what's waiting is cleared; approved ones keep their Undo.
function adaptiveSwitch(clientId, first, c) {
  const on = c.adaptive !== false;
  const tick = h('input', { type: 'checkbox', checked: on, 'aria-describedby': `adaptive-hint-${clientId}` });
  tick.addEventListener('change', () => {
    const want = tick.checked;
    if (!want && !confirm(`Turn adaptive programming off for ${first}? No more progression steps or plan changes are suggested for ${first}, and the ones waiting are cleared. Steps already approved stay (each has its own Undo).`)) { tick.checked = true; return; }
    busy(tick, async () => {
      try {
        const r = await patch(`/v1/clients/${clientId}/adaptive`, { on: want });
        const n = (r.cleared?.progressions ?? 0) + (r.cleared?.plan_adjustments ?? 0);
        toast(want ? `Adaptive programming is on for ${first}.` : `Adaptive programming is off for ${first}.${n ? ` ${n} waiting ${n === 1 ? 'suggestion' : 'suggestions'} cleared.` : ''}`);
        render();
      } catch (e) { tick.checked = !want; throw e; }
    });
  });
  return h('div', { class: 'stack-tight', style: 'border-top:1px solid var(--line-subtle);padding-top:10px' },
    h('label', { class: 'row', style: 'gap:8px;align-items:center;min-height:44px;cursor:pointer' }, tick, h('span', { class: 'dp-label' }, 'Adaptive programming')),
    h('span', { class: 'small muted', id: `adaptive-hint-${clientId}` }, on
      ? `On: ${first}'s logged sets suggest progression steps and the calendar can suggest plan changes. Turn it off to stop those suggestions for ${first} only.`
      : `Off for ${first}: no progression steps or plan changes are suggested. The program runs exactly as written, plus any step you add by hand.`));
}
function adaptBlock(clientId, first) {
  const box = h('div', { class: 'stack-tight', style: 'border-top:1px solid var(--line-subtle);padding-top:10px' });
  const draw = async () => {
    const { data, settings } = await get(`/v1/plan-adjustments?client_id=${clientId}`);
    const open = data.filter((p) => p.status === 'suggested'), applied = data.filter((p) => p.status === 'approved').slice(0, 5);
    fill(box, h('div', { class: 'row wrap', style: 'align-items:center' }, h('span', { class: 'dp-label grow' }, 'Adaptive plan'),
        btn('Check now', (e) => busy(e.currentTarget, async () => { const r = await post(`/v1/clients/${clientId}/plan-adjustments/check`); toast(r.data.length ? `${r.data.length} ${r.data.length === 1 ? 'suggestion' : 'suggestions'}.` : 'Nothing to change: the calendar is as it should be.'); draw(); }), 'ghost')),
      h('span', { class: 'small muted' }, `A whole week missed moves the plan forward; ${settings.minimum_streak} misses in a row make the rest of the week a minimum week (half the sets); two clean weeks offer the next phase early. ${settings.mode === 'auto' ? 'Changes are made at once.' : settings.mode === 'off' ? 'Off right now (Settings).' : 'You approve each change.'} The plan itself never changes.`),
      open.map((p) => h('div', { class: 'list-item', style: 'flex-wrap:wrap' },
        h('div', { class: 'grow stack-tight', style: 'min-width:200px' }, h('span', { class: 'strong' }, ADJ_KIND[p.kind]), h('span', { class: 'small muted' }, p.text)),
        h('div', { class: 'row wrap', style: 'gap:6px' }, btn('Approve', (e) => busy(e.currentTarget, async () => { await post(`/v1/plan-adjustments/${p.id}/approve`); toast('Done. The calendar moved.'); render(); }), 'primary'),
          btn('Not yet', (e) => busy(e.currentTarget, async () => { await post(`/v1/plan-adjustments/${p.id}/dismiss`); draw(); }), 'ghost')))),
      applied.length ? h('div', { class: 'stack-tight' }, h('span', { class: 'small strong' }, 'Applied'), applied.map((p) => h('div', { class: 'list-item small' },
        h('span', { class: 'grow' }, `${ADJ_KIND[p.kind]}: ${p.text}`), h('span', { class: 'muted' }, `${p.decided_by ?? 'coach'}, ${ago(p.decided_at).toLowerCase()}`),
        btn('Undo', (e) => { if (!confirm(`Put ${first}'s calendar back as it was before this change?`)) return; busy(e.currentTarget, async () => { await del(`/v1/plan-adjustments/${p.id}`); toast('Undone.'); render(); }); }, 'ghost')))) : null,
      !open.length && !applied.length ? h('span', { class: 'small muted' }, 'Nothing suggested yet.') : null);
  };
  draw().catch((e) => fill(box, h('p', { class: 'small muted' }, e.message)));
  return box;
}
// A link from a suggestion to exactly the exercise it's about in the program builder (owner's ask): the week opens and
// the line (A1, B2) is ringed.
function slotLink(slot, variant = 'ghost') {
  const where = `W${slot.week} D${slot.day}${slot.label ? ` ${slot.label}` : ''}`;
  return h('a', { class: `dp-btn dp-btn--${variant}`, href: `#/programs/${slot.program_id}?week=${slot.week}&ex=${encodeURIComponent(slot.workout_exercise_id)}`, title: `${slot.program_name}: week ${slot.week}, day ${slot.day}${slot.label ? `, ${slot.label}` : ''}`, 'aria-label': `Go to the exercise in ${slot.program_name}, ${where}` }, `Go to ${where}`);
}
function progressionsBlock(clientId, first) {
  const box = h('div', { class: 'stack-tight', style: 'border-top:1px solid var(--line-subtle);padding-top:10px' });
  const draw = async () => {
    const [{ data }, exercises] = await Promise.all([get(`/v1/progressions?client_id=${clientId}`), get('/v1/exercises?limit=2000').catch(() => ({ data: [] }))]);
    const open = data.filter((p) => p.status === 'suggested'), applied = data.filter((p) => p.status === 'approved');
    const exSel = select([['', 'Choose an exercise'], ...(exercises.data ?? exercises).map((e) => [e.id, e.name])], { 'aria-label': 'Exercise' });
    const kind = select([['weight', 'pounds'], ['reps', 'reps a set'], ['sets', 'sets']], { value: 'weight', 'aria-label': 'What to step' });
    const amount = input({ type: 'number', value: '5', step: '1', min: '-100', max: '100', style: 'max-width:90px', 'aria-label': 'How much' });
    fill(box, h('span', { class: 'dp-label' }, 'Progression'),
      h('span', { class: 'small muted' }, `Two workouts in a row hitting every set at the top of the rep range suggest a step for ${first} alone; the plan itself doesn't change. Approved steps show in the app on top of the plan.`),
      open.length > 1 ? h('div', { class: 'row wrap', style: 'gap:6px' },
        btn(`Approve all ${open.length}`, (e) => { if (!confirm(`Approve all ${open.length} steps for ${first}?`)) return; busy(e.currentTarget, async () => { await post(`/v1/clients/${clientId}/progressions/decide-all`, { decision: 'approve' }); toast(`${open.length} steps approved for ${first}.`); draw(); }); }, 'secondary'),
        btn('Not yet to all', (e) => busy(e.currentTarget, async () => { await post(`/v1/clients/${clientId}/progressions/decide-all`, { decision: 'dismiss' }); toast('Dismissed.'); draw(); }), 'ghost')) : null,
      open.map((p) => h('div', { class: 'list-item', style: 'flex-wrap:wrap' },
        h('div', { class: 'grow stack-tight', style: 'min-width:200px' }, h('span', { class: 'strong' }, `${p.exercise_name}: ${p.text}`), h('span', { class: 'small muted' }, `Hit ${p.basis?.target ?? 'the target'} twice${p.basis?.sets?.length ? `, last time ${p.basis.sets.map((s) => (s.weight ? `${s.weight}×${s.reps}` : s.reps)).join(', ')}` : ''}. Suggested ${ago(p.created_at).toLowerCase()}.`)),
        h('div', { class: 'row wrap', style: 'gap:6px' }, btn('Approve', (e) => busy(e.currentTarget, async () => { await post(`/v1/progressions/${p.id}/approve`); toast(`${first} steps up ${p.text} on ${p.exercise_name}.`); draw(); }), 'primary'),
          btn('Not yet', (e) => busy(e.currentTarget, async () => { await post(`/v1/progressions/${p.id}/dismiss`); toast('Dismissed.'); draw(); }), 'ghost'),
          p.slot ? slotLink(p.slot, 'ghost') : null))),
      applied.length ? h('div', { class: 'stack-tight' }, h('span', { class: 'small strong' }, 'Applied'), applied.map((p) => h('div', { class: 'list-item small' },
        h('span', { class: 'grow' }, `${p.exercise_name}: ${p.text}`), h('span', { class: 'muted' }, `${p.decided_by ?? 'coach'}, ${ago(p.decided_at).toLowerCase()}`),
        btn('Undo', (e) => { if (!confirm(`Take the ${p.text} on ${p.exercise_name} back out of ${first}'s workouts?`)) return; busy(e.currentTarget, async () => { await del(`/v1/progressions/${p.id}`); toast('Taken out.'); draw(); }); }, 'ghost')))) : null,
      h('details', null, h('summary', { class: 'small muted', style: 'cursor:pointer;min-height:44px;display:flex;align-items:center' }, 'Add a step by hand'),
        h('div', { class: 'row wrap', style: 'gap:8px;align-items:center' }, exSel, amount, kind, btn('Add', (e) => busy(e.currentTarget, async () => {
          if (!exSel.value) throw new Error('Choose the exercise.');
          await post(`/v1/clients/${clientId}/progressions`, { exercise_id: exSel.value, kind: kind.value, amount: Number(amount.value) }); toast('Added. It shows in the app from now on.'); draw();
        }), 'secondary'))));
  };
  draw().catch((e) => fill(box, h('p', { class: 'small muted' }, e.message)));
  return box;
}

// Staff notes: dated, with the author. Anyone on staff adds; authors change their own; owners delete any and pin any.
// Coach-only notes never reach front desk (the server leaves them out), and front desk can't write them.
function staffNotesPanel(clientId, notes) {
  const role = state.user.role, me = state.user.id;
  const body = h('textarea', { class: 'dp-input', style: 'min-height:72px', 'aria-label': 'New note', placeholder: 'What happened, what to watch for, who to call' });
  const pin = h('input', { type: 'checkbox' }), coachOnly = h('input', { type: 'checkbox' });
  const noteRow = (n) => {
    const mine = n.author_id === me, wrap = h('div', { class: 'list-item', style: 'align-items:flex-start;flex-wrap:wrap' });
    const view = () => fill(wrap,
      h('div', { class: 'grow stack-tight', style: 'min-width:200px' },
        h('span', { class: 'small muted' }, [n.author_name, date(n.created_at), n.updated_at ? 'edited' : null].filter(Boolean).join(' · '), n.pinned ? h('span', { class: 'dp-badge dp-badge--good', style: 'margin-left:8px' }, 'Pinned') : null, n.coach_only ? h('span', { class: 'dp-badge dp-badge--neutral', style: 'margin-left:8px' }, 'Coach only') : null),
        h('div', { style: 'white-space:pre-wrap' }, n.body)),
      h('div', { class: 'row', style: 'gap:4px' },
        mine || role === 'owner' ? btn(n.pinned ? 'Unpin' : 'Pin', (e) => busy(e.currentTarget, async () => { await patch(`/v1/client-notes/${n.id}`, { pinned: !n.pinned }); render(); }), 'ghost') : null,
        mine ? btn('Edit', edit, 'ghost') : null,
        mine || role === 'owner' ? btn('Delete', (e) => { if (confirm('Delete this note?')) busy(e.currentTarget, async () => { await del(`/v1/client-notes/${n.id}`); toast('Note deleted.'); render(); }); }, 'ghost') : null));
    const edit = () => {
      const t = h('textarea', { class: 'dp-input', style: 'min-height:72px', 'aria-label': 'Edit note' }); t.value = n.body;
      const co = h('input', { type: 'checkbox', checked: n.coach_only });
      fill(wrap, h('div', { class: 'grow stack', style: 'min-width:200px' }, t,
        role === 'front_desk' ? null : h('label', { class: 'row small', style: 'gap:8px;min-height:36px' }, co, h('span', null, 'Coach only (front desk won\'t see it)')),
        h('div', { class: 'row' }, btn('Save note', (e) => busy(e.currentTarget, async () => { await patch(`/v1/client-notes/${n.id}`, { body: t.value, ...(role === 'front_desk' ? {} : { coach_only: co.checked }) }); toast('Note saved.'); render(); }), 'primary'), btn('Cancel', view, 'ghost'))));
      t.focus();
    };
    view();
    return wrap;
  };
  return panel('Staff notes', { subtitle: role === 'front_desk' ? 'Notes for everyone on staff. Coaches may also keep notes only they see.' : 'Dated notes for the team. Pinned ones show at the top of this page. Coach-only notes are hidden from front desk.' },
    notes.length ? notes.map(noteRow) : h('p', { class: 'muted small', style: 'margin:0' }, 'No notes yet.'),
    h('form', { class: 'stack', style: 'border-top:1px solid var(--line-subtle);padding-top:12px', onSubmit: (e) => { e.preventDefault(); busy(e.submitter, async () => {
      if (!body.value.trim()) throw new Error('Write the note first.');
      await post(`/v1/clients/${clientId}/notes`, { body: body.value, pinned: pin.checked, ...(role === 'front_desk' ? {} : { coach_only: coachOnly.checked }) });
      toast('Note added.'); render();
    }); } }, body,
      h('div', { class: 'row wrap', style: 'gap:16px' }, h('label', { class: 'row small', style: 'gap:8px;min-height:36px' }, pin, h('span', null, 'Pin to the top')),
        role === 'front_desk' ? null : h('label', { class: 'row small', style: 'gap:8px;min-height:36px' }, coachOnly, h('span', null, 'Coach only'))),
      h('div', null, btn('Add note', null, 'secondary', { type: 'submit' }))));
}

async function viewNewClient(main) {
  const [plans, progs] = await Promise.all([get('/v1/plans'), get('/v1/programs')]);
  const canProgram = state.user.role !== 'front_desk';         // assigning programs is for coaches
  const isAthlete = h('input', { type: 'checkbox', checked: true, id: 'is-athlete' });
  const f = {
    name: input({ autocomplete: 'off', required: true }), email: input({ type: 'email', autocomplete: 'off' }), phone: input({ type: 'tel', autocomplete: 'off' }),
    birth_date: input({ type: 'date', max: bizDate(), min: '1900-01-01' }), sport: input(), position: input(), school: input(), grad_year: input({ type: 'number', inputmode: 'numeric', min: '2000', max: '2060', placeholder: 'e.g. 2030' }),
    athlete_phone: input({ type: 'tel', autocomplete: 'off' }),
    medical_notes: h('textarea', { class: 'dp-input', style: 'min-height:64px', placeholder: 'Allergies, injuries, conditions' }), emergency_name: input({ autocomplete: 'off' }), emergency_phone: input({ type: 'tel', autocomplete: 'off' }),
    pName: input({ autocomplete: 'off' }), pEmail: input({ type: 'email', autocomplete: 'off' }), pPhone: input({ type: 'tel', autocomplete: 'off' })
  };
  const plan = select([['', 'No subscription yet'], ...plans.data.map((p) => [p.id, `${p.name}${p.price_cents == null ? '' : `, ${money(p.price_cents)}/mo`}${p.trial_days ? `, ${p.trial_days}-day trial` : ''}`])], { value: '' });
  const prog = select([['', 'Assign later'], ...progs.data.map((p) => [p.id, p.name])], { value: '' });
  const trains = select([['', 'Not set yet'], ...TRAINING], { value: '' });
  const err = h('div', { class: 'dp-error', role: 'alert' });
  const dupBox = h('div', { 'aria-live': 'polite' });
  const submit = btn('Create account', null, 'primary', { type: 'submit' });
  const parentBox = h('div', { class: 'stack' }, h('div', { class: 'dp-label' }, 'Parent or guardian (pays and signs in to the Athlete app)'),
    h('div', { class: 'form-grid cols-3' }, field('Parent name', f.pName), field('Parent email', f.pEmail), field('Parent phone', f.pPhone)));
  const athleteBox = h('div', { class: 'stack' },
    h('div', { class: 'form-grid cols-4' }, field('Birthday', f.birth_date), field('Sport', f.sport), field('Position (optional)', f.position), field('Grad year (optional)', f.grad_year)),
    h('div', { class: 'form-grid cols-3' }, field('School', f.school), field('Athlete phone (optional)', f.athlete_phone)));
  const emailField = field('Email', f.email), phoneField = field('Phone (optional)', f.phone);
  const health = h('details', null, h('summary', { class: 'small', style: 'cursor:pointer;min-height:44px;display:flex;align-items:center' }, 'Medical notes and emergency contact (optional)'),
    h('div', { class: 'stack', style: 'margin-top:8px' }, field('Medical notes', f.medical_notes, 'Shown to coaches at the top of the profile and on rosters.'),
      h('div', { class: 'form-grid cols-3' }, field('Emergency contact', f.emergency_name), field('Emergency phone', f.emergency_phone))));
  const sync = () => { parentBox.style.display = athleteBox.style.display = isAthlete.checked ? '' : 'none'; emailField.style.display = phoneField.style.display = isAthlete.checked ? 'none' : ''; };
  isAthlete.addEventListener('change', () => { sync(); fill(dupBox); });
  const val = (el) => el.value.trim() || undefined;
  // Only the fields on screen are sent: switching between athlete and adult never leaks the hidden ones.
  const athleteBody = () => ({ name: f.name.value, birth_date: val(f.birth_date), sport: val(f.sport), position: val(f.position), school: val(f.school), grad_year: f.grad_year.value ? Number(f.grad_year.value) : undefined, phone: val(f.athlete_phone) });
  const common = () => ({ training_type: trains.value || undefined, plan_id: plan.value || undefined, program_id: canProgram ? prog.value || undefined : undefined, medical_notes: val(f.medical_notes), emergency_name: val(f.emergency_name), emergency_phone: val(f.emergency_phone) });
  const body = () => (isAthlete.checked ? { ...athleteBody(), ...common(), parent: { name: f.pName.value, email: f.pEmail.value, phone: val(f.pPhone) } } : { name: f.name.value, email: f.email.value, phone: val(f.phone), ...common() });
  const done = (c) => {
    toast(c.family && isAthlete.checked ? `${c.name.split(' ')[0]} added. ${f.pName.value.split(' ')[0] || 'The parent'} can sign in at ${location.origin}/client with ${f.pEmail.value.trim()}.` : `Account created for ${c.name.split(' ')[0]}.`);
    location.hash = `#/clients/${c.id}`;
  };
  const dupLink = (d) => h('a', { href: `#/clients/${d.id}` }, `${d.name} (${d.athlete_id}${d.archived ? ', archived' : ''}${d.family_name ? `, ${d.family_name}` : ''}${d.birth_date ? `, born ${date(`${d.birth_date}T12:00:00`)}` : ''})`);
  const create = async (checked) => {
    err.textContent = ''; fill(dupBox);
    try { done(await post('/v1/clients', { ...body(), check_duplicates: checked })); }
    catch (x) {
      const d = x.details?.duplicates ?? [];
      if (x.code === 'possible_duplicate') {
        const anyway = btn('Create a new account anyway', (e) => busy(e.currentTarget, () => create(false)), 'ghost');
        fill(dupBox, h('div', { class: 'dp-panel stack-tight', role: 'alert', style: 'border-left:3px solid var(--amber)' }, h('span', { class: 'strong' }, x.message), ...d.map((y) => h('div', null, dupLink(y), y.reason === 'phone' ? h('span', { class: 'small muted' }, ' · same phone number') : null)), h('div', { class: 'row' }, anyway)));
      } else if (x.code === 'parent_exists') {
        const fam = x.details.family, kid = d[0];
        const addHere = btn(`Add ${f.name.value.trim().split(' ')[0] || 'the athlete'} to the ${fam.name}`, (e) => busy(e.currentTarget, async () => {
          done(await post(`/v1/families/${fam.id}/athletes`, { ...athleteBody(), ...common(), check_duplicates: true }));
        }), 'secondary');
        fill(dupBox, h('div', { class: 'dp-panel stack-tight', role: 'alert', style: 'border-left:3px solid var(--amber)' }, h('span', { class: 'strong' }, x.message),
          kid ? h('div', null, 'Open ', h('a', { href: `#/clients/${kid.id}?add=sibling` }, `${kid.name} (${kid.athlete_id})`), ' and use Add sibling, or add them here.') : null, h('div', { class: 'row' }, isAthlete.checked ? addHere : null)));
      } else if (x.code === 'duplicate_email') {
        fill(dupBox, h('div', { class: 'dp-panel stack-tight', role: 'alert', style: 'border-left:3px solid var(--amber)' }, h('span', { class: 'strong' }, x.message), ...d.map((y) => h('div', null, 'Open ', dupLink(y)))));
      } else err.textContent = x.message;
    }
  };
  fill(main,
    header('New client', 'Creates the account, the parent login, the plan and the program in one step.', h('a', { class: 'dp-btn dp-btn--secondary', href: '#/clients' }, 'Cancel')),
    h('form', { class: 'dp-panel stack', style: 'max-width:820px', onSubmit: (e) => { e.preventDefault(); busy(submit, () => create(true)); } },
      h('label', { class: 'row', style: 'gap:10px;min-height:44px' }, isAthlete, h('span', null, 'Athlete with a parent who pays')),
      h('div', { class: 'form-grid' }, field('Full name', f.name), emailField, phoneField),
      athleteBox, parentBox, health,
      h('div', { class: 'form-grid' }, field('Subscription plan', plan, 'With a trial, the first charge happens when it ends.'), canProgram ? field('Starting program', prog) : null, field('Trains', trains, 'Hybrid, in the facility or remote. Change it any time.')),
      h('p', { class: 'small muted' }, 'Adding a sibling? Open the brother or sister and use "Add sibling" instead, so the family shares one login and card.'),
      dupBox, err, h('div', { class: 'row' }, submit)));
  sync(); f.name.focus();
}

// ---------- Billing ----------
// ---------- Pay links ----------
const sentText = (l) => (l.emailed ? `Pay link sent by email${l.notified ? ' and to the app' : ''}.` : 'Pay link ready.');
const copyLink = async (url) => { await navigator.clipboard?.writeText(url).catch(() => {}); toast('Pay link copied. Paste it into a text or email.'); };
function payLinkActions(l, render) {
  return h('div', { class: 'row', style: 'gap:8px;flex-wrap:nowrap' },
    btn('Copy', () => copyLink(l.url), 'outline'),
    btn('Send again', (e) => busy(e.currentTarget, async () => { toast(sentText(await post(`/v1/pay-links/${l.id}/send`))); render(); }), 'ghost'),
    btn('Cancel', (e) => busy(e.currentTarget, async () => { await post(`/v1/pay-links/${l.id}/cancel`); toast('Link canceled. It can\'t be paid now.'); render(); }), 'ghost'));
}
function payLinksPanel(clientId, first, owed, products, render) {
  const make = (body, send) => (e) => busy(e.currentTarget, async () => {
    const l = await post('/v1/pay-links', { ...body, send });
    if (send) toast(sentText(l)); else await copyLink(l.url);
    render();
  });
  const kind = select([['custom', 'A set amount'], ...products.filter((p) => p.active !== false).map((p) => [p.id, `${p.name} (${money(p.price_cents)})`])], { 'aria-label': 'What to charge for' });
  const desc = input({ placeholder: 'What it\'s for, e.g. Summer camp deposit', maxlength: '80' }), amount = input({ type: 'number', min: '1', step: '0.01', inputmode: 'decimal', placeholder: 'Amount ($)' });
  const custom = h('div', { class: 'form-grid', style: 'grid-template-columns:2fr 1fr' }, desc, amount);
  kind.addEventListener('change', () => { custom.hidden = kind.value !== 'custom'; });
  const body = () => (kind.value === 'custom' ? { kind: 'custom', client_id: clientId, description: desc.value, amount_cents: Math.round(Number(amount.value) * 100) } : { kind: 'product', client_id: clientId, product_id: kind.value });
  const openFor = (o) => owed.open_links.find((l) => (o.invoice_id && l.invoice_id === o.invoice_id) || (o.booking_id && l.booking_id === o.booking_id));
  return panel('Pay links', { subtitle: `Send ${first}'s family a link to pay by card, no sign-in needed. Emails go to every parent, and the athlete\'s app gets a notification.` },
    owed.data.length ? h('div', { class: 'stack-tight' }, h('div', { class: 'dp-label' }, 'Owed now'), owed.data.map((o) => h('div', { class: 'list-item' },
      h('div', { class: 'grow stack-tight' }, h('span', null, o.description), h('span', { class: 'small muted' }, `${money(o.amount_cents)}${openFor(o)?.sent_at ? ` · link sent ${ago(openFor(o).sent_at)}` : ''}`)),
      btn('Send pay link', make(o, true), 'outline'), btn('Copy link', make(o, false), 'ghost')))) : h('p', { class: 'muted', style: 'margin:0' }, 'Nothing owed right now.'),
    owed.open_links.filter((l) => l.kind === 'product' || l.kind === 'custom').map((l) => h('div', { class: 'list-item' },
      h('div', { class: 'grow stack-tight' }, h('span', null, l.description), h('span', { class: 'small muted' }, `${money(l.amount_cents)} · ${l.sent_at ? `sent ${ago(l.sent_at)}` : 'not sent yet'}`)), payLinkActions(l, render))),
    h('details', null, h('summary', { class: 'small', style: 'cursor:pointer' }, 'Ask for something else'),
      h('div', { class: 'stack', style: 'margin-top:12px' }, kind, custom,
        h('div', { class: 'row wrap' }, btn('Send pay link', (e) => make(body(), true)(e), 'secondary'), btn('Copy link', (e) => make(body(), false)(e), 'ghost')))));
}

// Daily money checks: what the morning check found, newest day first.
function moneyChecksPanel(checks, render) {
  // Owner's ask: a condensed box. The last 7 days as one line each (problems open out); everything else, older days and
  // checking a day by hand, sits in one drop-down menu.
  const tone = { ok: ['All clear', 'good'], problems: ['To look at', 'warn'], error: ['Couldn\'t reach Stripe', 'warn'] };
  const run = (day) => (e) => busy(e.currentTarget, async () => {
    const c = await post('/v1/money-checks/run', { date: day });
    toast(c.status === 'ok' ? `Nothing unusual on ${ymd(c.date)}.` : c.status === 'error' ? c.error : `${c.problems} ${c.problems === 1 ? 'thing' : 'things'} to look at on ${ymd(c.date)}.`, c.status === 'ok' ? 'good' : 'warn'); render();
  });
  const line = (c) => `${c.totals.card_payments} card ${c.totals.card_payments === 1 ? 'payment' : 'payments'}, ${money(c.totals.recorded_cents)}${c.stripe_checked ? ` · Stripe ${money(c.totals.stripe_cents)}` : ''}`;
  const badge = (c) => (c.reviewed_at ? h('span', { class: 'dp-badge dp-badge--muted' }, 'Looked at') : h('span', { class: `dp-badge dp-badge--${tone[c.status][1]}` }, tone[c.status][0]));
  const actions = (c) => (c.status !== 'ok' ? h('div', { class: 'row', style: 'gap:8px;flex-wrap:nowrap' },
    c.reviewed_at ? null : btn('Mark as looked at', (e) => busy(e.currentTarget, async () => { await patch(`/v1/money-checks/${c.id}`, { reviewed: true }); toast('Marked as looked at.'); render(); }), 'outline'),
    btn('Check again', run(c.date), 'ghost')) : null);
  // One line for a clear day; a problem day opens out to its findings and buttons.
  const row = (c) => (c.status === 'ok' && !c.findings.length
    ? h('div', { class: 'row small', style: 'gap:10px;min-height:36px;border-top:1px solid var(--line-subtle)' }, h('span', { class: 'strong', style: 'min-width:92px' }, ymd(c.date)), badge(c), h('span', { class: 'muted grow' }, line(c)))
    : h('details', { class: 'mc-day', open: !c.reviewed_at ? true : null, style: 'border-top:1px solid var(--line-subtle)' },
      h('summary', { class: 'row small', style: 'gap:10px;min-height:36px;cursor:pointer;list-style:none' }, h('span', { class: 'strong', style: 'min-width:92px' }, ymd(c.date)), badge(c), h('span', { class: 'muted grow' }, line(c))),
      h('div', { class: 'stack-tight', style: 'padding:4px 0 10px' },
        c.error ? h('span', { class: 'small' }, `${c.error} Tried ${c.attempts} ${c.attempts === 1 ? 'time' : 'times'}.`) : null,
        c.findings.map((f) => h('div', { class: 'stack-tight' }, h('span', null, f.title), h('span', { class: 'small muted' }, f.detail))),
        c.reviewed_at ? h('span', { class: 'small muted' }, `Marked as looked at by ${c.reviewed_by}, ${ago(c.reviewed_at).toLowerCase()}.`) : null,
        actions(c))));
  const recent = checks.data.slice(0, 7), older = checks.data.slice(7);
  const extra = h('div');
  const pick = input({ type: 'date', 'aria-label': 'Day to check', value: bizDate(-1), style: 'width:170px' });
  const more = select([['', 'More…'], ...older.map((c) => [c.id, `${ymd(c.date)} · ${c.reviewed_at ? 'looked at' : tone[c.status][0]}`]), ['__day', 'Check a day by hand…']], { 'aria-label': 'Older checks and other options', style: 'width:auto' });
  more.addEventListener('change', () => {
    const v = more.value;
    if (!v) return fill(extra);
    if (v === '__day') return fill(extra, h('div', { class: 'row wrap', style: 'gap:8px' }, pick, btn('Check this day', (e) => run(pick.value)(e), 'ghost')));
    const c = older.find((x) => x.id === v);
    fill(extra, c ? row(c) : null);
  });
  return panel('Daily money checks', {
    subtitle: `Each morning the app checks the day before for double charges, refund spikes and payments stuck waiting${checks.stripe_connected ? ', and matches every card payment with Stripe' : '. Matching every card payment with Stripe starts once Stripe is connected'}. Anything it finds is emailed to you.`,
    action: more },
    recent.length ? recent.map(row) : h('p', { class: 'muted', style: 'margin:0' }, 'The first check runs tomorrow morning.'),
    extra);
}

// ---------- Billing (owner only) ----------
// The money summary, failed payments to chase, every invoice (details, refunds, write-offs, export), memberships, plans,
// pay links, money checks and the test-mode billing clock. Filters survive a refresh of the screen after an action.
const billingUi = { view: 'all', kind: '', period: '', q: '', limit: 50, mview: 'live', mplan: '', mq: '' };
// Billing → Refunds: every refund with the athlete and how to reach the family (refunds.js). Starts on this month.
const refundsUi = { from: null, to: '', kind: '', q: '', limit: 100 };
const REFUND_KIND = { membership: 'Membership', sale: 'Sale', paid_twice: 'Paid twice' };
function refundsPanel() {
  if (refundsUi.from == null) refundsUi.from = `${bizDate().slice(0, 8)}01`;
  const from = input({ type: 'date', value: refundsUi.from, 'aria-label': 'Refunded from', style: 'width:auto' }), to = input({ type: 'date', value: refundsUi.to, 'aria-label': 'Refunded to', style: 'width:auto' });
  const kind = select([['', 'Every kind'], ['membership', 'Memberships'], ['sale', 'Sales'], ['paid_twice', 'Paid twice (automatic)']], { value: refundsUi.kind, 'aria-label': 'Kind of refund', style: 'width:auto' });
  const q = input({ type: 'search', placeholder: 'Athlete, email, phone or item', value: refundsUi.q, 'aria-label': 'Search refunds', style: 'flex:1 1 200px' });
  const out = h('div', null, h('p', { class: 'muted small' }, 'Loading…')), sub = h('span');
  const params = () => new URLSearchParams(Object.entries({ from: refundsUi.from, to: refundsUi.to, kind: refundsUi.kind, q: refundsUi.q.trim() }).filter(([, x]) => x));
  const csv = h('a', { class: 'dp-btn dp-btn--ghost', href: `/v1/billing/refunds/export?${params()}`, download: '' }, 'Export CSV');
  async function draw() {
    csv.href = `/v1/billing/refunds/export?${params()}`;
    let r;
    try { r = await get(`/v1/billing/refunds?${params()}&limit=${refundsUi.limit}`); } catch (e) { return fill(out, h('p', { class: 'dp-error' }, e.message)); }
    sub.textContent = r.count ? `${plural(r.count, 'refund')} · ${money(r.total_cents)} back to families.` : 'No refunds in these dates.';
    fill(out, r.data.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table bl-cards' },
      h('thead', null, h('tr', null, ['Refunded', 'Athlete', 'Email', 'Phone', 'For', 'Amount', 'Reason', 'By'].map((x) => h('th', null, x)))),
      h('tbody', null, r.data.map((x) => h('tr', null,
        h('td', { class: 'small', style: 'white-space:nowrap' }, date(x.refunded_at)),
        h('td', null, h('div', { class: 'stack-tight' }, x.client_id ? h('a', { class: 'strong', href: `#/clients/${x.client_id}` }, x.athlete_name) : h('span', { class: 'muted' }, 'No client'),
          x.athlete_id ? h('span', { class: 'small muted', style: 'font-family:var(--font-mono)' }, x.athlete_id) : null)),
        h('td', { class: 'small', style: 'word-break:break-all' }, x.email ? h('a', { href: `mailto:${x.email}` }, x.email) : '—', x.parent_name ? h('div', { class: 'muted' }, `${x.parent_name} (parent)`) : null),
        h('td', { class: 'small', style: 'white-space:nowrap' }, x.phone ? h('a', { href: telHref(x.phone) }, phoneText(x.phone)) : '—'),
        h('td', { class: 'small' }, h('div', null, x.what), h('span', { class: 'muted' }, REFUND_KIND[x.kind])),
        h('td', { class: 'strong', style: 'white-space:nowrap' }, money(x.amount_cents)),
        h('td', { class: 'small muted' }, x.reason ?? ''),
        h('td', { class: 'small muted' }, x.by ?? '')))))) : h('p', { class: 'muted', style: 'margin:0' }, refundsUi.q ? 'No refunds match. Clear the search.' : 'No refunds in these dates.'),
      r.count > r.data.length ? h('div', { style: 'margin-top:8px' }, btn(`Show more (${r.count - r.data.length} older)`, (e) => busy(e.currentTarget, async () => { refundsUi.limit += 100; await draw(); }), 'ghost')) : null);
  }
  const apply = () => { if (from.value && to.value && from.value > to.value) return toast('The start date is after the end date. Swap them.', 'warn'); Object.assign(refundsUi, { from: from.value, to: to.value, kind: kind.value, limit: 100 }); draw(); };
  for (const el of [from, to, kind]) el.addEventListener('change', apply);
  let t = null;
  q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { refundsUi.q = q.value; refundsUi.limit = 100; draw(); }, 350); });
  draw();
  return h('div', { id: 'bl-refunds' }, panel('Refunds', { subtitle: sub, action: csv },
    h('div', { class: 'row wrap', style: 'gap:8px' }, h('label', { class: 'row small', style: 'gap:6px' }, 'From', from), h('label', { class: 'row small', style: 'gap:6px' }, 'To', to), kind, q), out));
}
// Online sales by coach (owner's ask: "who helped you?" on the sales page, to count the sales coaches make through it).
const onlineUi = { period: 'month' };
function onlineSalesPanel() {
  const period = select(BL_PERIODS, { value: onlineUi.period, 'aria-label': 'Paid', style: 'width:auto' });
  const out = h('div', null, h('p', { class: 'muted small' }, 'Loading…')), sub = h('span');
  async function draw() {
    const p = onlineUi.period ? blPeriod(onlineUi.period) : {};
    let r;
    try { r = await get(`/v1/billing/online-sales?${new URLSearchParams(Object.entries(p).filter(([, x]) => x))}`); } catch (e) { return fill(out, h('p', { class: 'dp-error' }, e.message)); }
    sub.textContent = r.totals.orders ? `${plural(r.totals.orders, 'order')} · ${money(r.totals.charged_cents)} · ${r.totals.helped} with a coach's help.` : 'No online orders in these dates.';
    fill(out,
      h('div', { class: 'table-wrap' }, h('table', { class: 'table bl-cards' },
        h('thead', null, h('tr', null, ['Who helped', 'Orders', 'Memberships', 'Packs', 'Charged', 'Their link'].map((x) => h('th', null, x)))),
        h('tbody', null, r.by_helper.map((x) => h('tr', null,
          h('td', { class: x.user_id ? 'strong' : 'muted' }, x.name),
          h('td', { style: 'font:600 20px/1 var(--font-display)' }, String(x.orders)), h('td', null, String(x.memberships)), h('td', null, String(x.packs)),
          h('td', { style: 'white-space:nowrap' }, money(x.charged_cents)),
          h('td', { class: 'bl-acts' }, x.link ? btn('Copy link', () => copyText(x.link, `${x.name}'s sales page link copied. Buyers who use it have ${x.name} picked already.`), 'ghost', { 'aria-label': `Copy ${x.name}'s sales page link` }) : null)))))),
      r.orders.length ? h('div', { class: 'stack-tight', style: 'margin-top:12px' }, h('div', { class: 'dp-label' }, 'Latest orders'),
        h('div', { class: 'table-wrap' }, h('table', { class: 'table bl-cards' },
          h('thead', null, h('tr', null, ['Paid', 'Athlete', 'Bought', 'Charged', 'Who helped'].map((x) => h('th', null, x)))),
          h('tbody', null, r.orders.map((o) => h('tr', null,
            h('td', { class: 'small', style: 'white-space:nowrap' }, date(o.paid_at)),
            h('td', null, o.client_id ? h('a', { class: 'strong', href: `#/clients/${o.client_id}` }, o.athlete_name) : h('span', { class: 'muted' }, 'Removed')),
            h('td', { class: 'small' }, o.item), h('td', { style: 'white-space:nowrap' }, money(o.charged_cents)),
            h('td', { class: o.helped_by ? 'small' : 'small muted' }, o.helped_by ?? 'No one'))))))) : null);
  }
  period.addEventListener('change', () => { onlineUi.period = period.value; draw(); });
  draw();
  return h('div', { id: 'bl-online' }, panel('Online sales by coach', { subtitle: sub, action: period },
    h('p', { class: 'small muted dp-help', style: 'margin:0 0 8px' }, 'Buyers on the sales page answer "Who helped you?" with a coach or No one. Give each coach their own link: it picks them for the buyer.'), out));
}
const BL_STATE = { failed: ['Failed', 'warn'], open: ['Open', 'neutral'], overdue: ['Overdue', 'warn'], paid: ['Paid', 'good'], partially_refunded: ['Part refunded', 'neutral'], refunded: ['Refunded', 'muted'], void: ['Void', 'muted'] };
const blBadge = (st) => h('span', { class: `dp-badge dp-badge--${BL_STATE[st]?.[1] ?? 'muted'}` }, BL_STATE[st]?.[0] ?? st);
const BL_VIEWS = [['all', 'All'], ['failed', 'Failed'], ['unpaid', 'Unpaid'], ['overdue', 'Overdue'], ['paid', 'Paid'], ['refunds', 'Refunds'], ['void', 'Void']];
const BL_PERIODS = [['', 'Any time'], ['month', 'This month'], ['last', 'Last month'], ['90', 'Last 90 days'], ['year', 'This year']];
const MEM_VIEWS = [['live', 'All members'], ['renewing', 'Renewing this week'], ['trialing', 'Free trial'], ['past_due', 'Past due'], ['paused', 'Paused'], ['canceled', 'Canceled lately']];
const HAND_PAY = [['check', 'Check'], ['cash', 'Cash'], ['other', 'Other']];
const cardText = (r) => (r.card_last4 ? `${r.card_brand ? r.card_brand[0].toUpperCase() + r.card_brand.slice(1) : 'Card'} ending ${r.card_last4}` : 'No card on file');
function blPeriod(id) {
  const today = bizDate(), [y, m] = today.split('-').map(Number), pad = (n) => String(n).padStart(2, '0');
  if (id === 'month') return { from: `${y}-${pad(m)}-01`, to: today };
  if (id === 'last') { const ly = m === 1 ? y - 1 : y, lm = m === 1 ? 12 : m - 1; return { from: `${ly}-${pad(lm)}-01`, to: new Date(Date.UTC(ly, lm, 0)).toISOString().slice(0, 10) }; }
  if (id === '90') return { from: bizDate(-90), to: today };
  if (id === 'year') return { from: `${y}-01-01`, to: today };
  return {};
}
function blQuery(extra = {}) {
  const p = new URLSearchParams(), r = blPeriod(billingUi.period);
  if (billingUi.view !== 'all') p.set('view', billingUi.view);
  if (billingUi.kind) p.set('kind', billingUi.kind);
  if (r.from) { p.set('from', r.from); p.set('to', r.to); }
  if (billingUi.q.trim()) p.set('q', billingUi.q.trim());
  for (const [k, val] of Object.entries(extra)) p.set(k, val);
  return p.toString();
}
// What a declined charge is waiting on: tries, card, the next automatic retry, the last reminder.
function declineText(i) {
  const last = i.retries_left <= 1;
  return [`Declined ${plural(i.attempts, 'time')}`, cardText(i), i.next_retry_at ? `next automatic retry ${date(i.next_retry_at)}${last ? ' (the last one)' : ''}` : 'no more automatic retries',
    i.reminded_at ? `card reminder sent ${i.reminded_today ? 'today' : ago(i.reminded_at).toLowerCase()}` : null].filter(Boolean).join(' · ');
}
function retryConfirm(i) {
  return confirm(`Charge ${money(i.amount_cents)} to ${cardText(i).toLowerCase().replace(/^([a-z])/, (c) => c.toUpperCase())} for ${i.client_name} now?${i.retries_left <= 1 ? '\n\nIf it declines, the membership stays past due (a retry you start never cancels it).' : ''}`);
}
async function retryNow(i) {
  if (!retryConfirm(i)) return;
  const r = await post(`/v1/invoices/${i.id}/retry`);
  if (r.status === 'paid') toast(`Charged ${money(r.amount_cents)}.${r.membership_reactivated ? ' The membership is active again.' : ''}`);
  else toast(`The card declined again${r.last_error ? ` (${r.last_error})` : ''}. It retries on its own, or ask the family to update their card.`, 'warn');
  render();
}
async function remindNow(i) {
  const r = await post(`/v1/invoices/${i.id}/remind`);
  toast(`Card reminder emailed to ${r.reminder_to.join(', ')}${r.invoices_in_reminder > 1 ? ` (${r.invoices_in_reminder} charges)` : ''}.`);
  render();
}
function recordHandDialog(i) {
  const method = select(HAND_PAY, { value: 'check' }), ref = input({ autocomplete: 'off', maxlength: '40', inputmode: 'numeric' });
  const refField = field('Check number (optional)', ref);
  method.addEventListener('change', () => { refField.querySelector('label').textContent = method.value === 'check' ? 'Check number (optional)' : 'Reference (optional)'; ref.inputMode = method.value === 'check' ? 'numeric' : 'text'; });
  teamDialog('Record payment', h('div', { class: 'stack' }, h('p', { class: 'muted', style: 'margin:0' }, `${i.client_name} · ${i.description} · ${money(i.amount_cents)}. Mark it paid because it came in another way.`),
    h('div', { class: 'form-grid' }, field('How they paid', method), refField)),
  [{ label: 'Record payment', variant: 'primary', onClick: async () => {
    const r = await post(`/v1/invoices/${i.id}/payments`, { method: method.value, reference: ref.value.trim() || undefined });
    toast(`Marked paid by ${method.value}.${r.membership_reactivated ? ' The membership is active again.' : ''}`); render();
  } }, { label: 'Cancel', variant: 'ghost' }]);
}
function refundDialog(d) {
  const amount = dollarsIn(d.refundable_cents, { min: '0.01', max: (d.refundable_cents / 100).toFixed(2) }), reason = input({ maxlength: '120', placeholder: 'Like Moved away mid-month' });
  const email = h('input', { type: 'checkbox', checked: !!d.email });
  const byCard = !d.paid_method;
  teamDialog('Refund', h('div', { class: 'stack' },
    h('p', { class: 'muted', style: 'margin:0' }, `${d.client_name} · ${d.description} · paid ${money(d.amount_cents)}${d.refunded_cents ? `, ${money(d.refunded_cents)} already refunded` : ''}. ${byCard ? 'It goes back to the card they paid with.' : `They paid by ${d.paid_by.toLowerCase()}, so hand it back yourself; this records it.`} The membership carries on; cancel it separately if they're leaving.`),
    h('div', { class: 'form-grid' }, field('Amount to refund ($)', amount, `Up to ${money(d.refundable_cents)}.`), field('Reason', reason, 'Goes on the receipt.')),
    d.email ? h('label', { class: 'row', style: 'gap:8px' }, email, `Email a receipt to ${d.email}`) : h('p', { class: 'small muted', style: 'margin:0' }, 'There\'s no email on file, so no receipt goes out.')),
  [{ label: 'Refund', variant: 'primary', onClick: async () => {
    const cents = toCents(amount);
    if (!(cents > 0)) throw new Error('Enter the amount to refund.');
    if (cents > d.refundable_cents) throw new Error(`You can refund up to ${money(d.refundable_cents)}.`);
    if (!reason.value.trim()) throw new Error('Say why you\'re refunding. It goes on the receipt.');
    if (!confirm(`Refund ${money(cents)} to ${d.client_name}${byCard ? '\'s card' : ''}? This can't be undone.`)) return false;
    const r = await post(`/v1/invoices/${d.id}/refund`, { amount_cents: cents, reason: reason.value.trim(), email: email.checked });
    toast(`Refunded ${money(r.refunded_now_cents)}.${byCard ? ' It goes back to the card.' : ' Hand it back to the family.'}${r.emailed_to?.length ? ` Receipt emailed to ${r.emailed_to[0]}.` : ''}`); render();
  } }, { label: 'Cancel', variant: 'ghost' }]);
}
function voidDialog(d) {
  const reason = input({ maxlength: '120', placeholder: 'Like Comped the month' });
  teamDialog(d.status === 'failed' ? 'Write off this charge' : 'Void this invoice', h('div', { class: 'stack' },
    h('p', { class: 'muted', style: 'margin:0' }, `${d.client_name} · ${d.description} · ${money(d.amount_cents)}. Nothing more is charged or retried and its pay link stops working.${d.subscription_status === 'past_due' ? ' If this is the only declined charge, the membership is active again.' : ''}`),
    field('Reason (optional)', reason)),
  [{ label: d.status === 'failed' ? 'Write it off' : 'Void invoice', variant: 'primary', onClick: async () => {
    const r = await post(`/v1/invoices/${d.id}/void`, { reason: reason.value.trim() || undefined });
    toast(`${d.status === 'failed' ? 'Written off' : 'Voided'}.${r.membership_reactivated ? ' The membership is active again.' : ''}`); render();
  } }, { label: 'Cancel', variant: 'ghost' }]);
}
// Open another dialog once this one has closed (and been emptied).
const thenOpen = (fn) => () => { document.getElementById('dialog').addEventListener('close', () => setTimeout(fn), { once: true }); };
// Who started a membership charge try (invoice details). The owner's and a parent's retries don't count toward canceling.
const CHARGE_SOURCE = { automatic: 'automatic', new_card: 'automatic, when a new card was saved', owner: 'retry you started (doesn\'t count toward the limit)', parent: 'retry the parent started (doesn\'t count toward the limit)' };
// One membership payment: what happened and what can be done now.
async function invoiceDialog(id) {
  const d = await get(`/v1/invoices/${id}`);
  const kv = (k, val) => (val ? [h('dt', null, k), h('dd', null, val)] : null);
  const period = `${date(d.period_start)} – ${date(d.period_end)}`;
  const acts = [
    d.can.retry ? { label: 'Retry charge', variant: 'secondary', onClick: async () => { await retryNow(d); } } : null,
    d.can.record_payment ? { label: 'Record payment', variant: 'ghost', onClick: thenOpen(() => recordHandDialog(d)) } : null,
    d.can.remind ? { label: 'Card reminder', variant: 'ghost', onClick: async () => { await remindNow(d); } } : null,
    d.can.pay_link ? { label: 'Send pay link', variant: 'ghost', onClick: async () => { const l = await post('/v1/pay-links', { kind: 'invoice', invoice_id: d.id, send: true }); toast(sentText(l)); render(); } } : null,
    d.can.refund ? { label: 'Refund', variant: 'secondary', onClick: thenOpen(() => refundDialog(d)) } : null,
    d.can.void ? { label: d.status === 'failed' ? 'Write off' : 'Void', variant: 'ghost', onClick: thenOpen(() => voidDialog(d)) } : null,
    { label: 'Close', variant: 'ghost' }
  ].filter(Boolean);
  teamDialog(`${d.description} · ${d.client_name}`, h('div', { class: 'stack' },
    h('div', { class: 'row wrap', style: 'gap:12px' }, h('span', { style: 'font:600 32px/1.1 var(--font-display)' }, money(d.amount_cents)), blBadge(d.state),
      d.fee_cents ? h('span', { class: 'small muted' }, `includes a ${money(d.fee_cents)} card processing fee`) : null),
    h('dl', { class: 'dl' },
      kv('Client', h('a', { href: `#/clients/${d.client_id}`, onClick: () => document.getElementById('dialog').close() }, d.client_name)), kv('Period', period), kv('Made', date(d.issued_at)),
      kv('Card', d.card ? `${cardText({ card_brand: d.card.brand, card_last4: d.card.last4 })}${d.card.declining ? ' (declining)' : ''}` : 'No card on file'),
      d.status === 'failed' ? kv('Declines', declineText({ ...d, reminded_today: d.reminded_today })) : null,
      d.last_error && d.status === 'failed' ? kv('Bank said', d.last_error) : null,
      d.paid_at ? kv('Paid', `${date(d.paid_at)} by ${(d.paid_by ?? 'card').toLowerCase()}${d.paid_reference ? ` (${d.paid_reference})` : ''}`) : null,
      d.voided_at ? kv(d.attempts ? 'Written off' : 'Voided', `${date(d.voided_at)}${d.void_reason ? ` · ${d.void_reason}` : ''}`) : null,
      d.refunded_cents ? kv('Refunded', `${money(d.refunded_cents)}${d.refundable_cents ? ` · ${money(d.refundable_cents)} left to refund` : ''}`) : null,
      kv('Email', d.email)),
    d.refunds.length ? h('div', { class: 'stack-tight' }, h('div', { class: 'dp-label' }, 'Refunds'), d.refunds.map((r) => h('div', { class: 'small' },
      `${money(r.amount_cents)} on ${date(r.created_at)}${r.source === 'stripe' ? ' in the Stripe dashboard' : r.by_name ? ` by ${r.by_name}` : ''}${r.reason ? ` · ${r.reason}` : ''}`))) : null,
    d.charges?.length ? h('details', null, h('summary', { class: 'small', style: 'cursor:pointer;min-height:32px' }, `Card charges tried (${d.charges.length})`),
      h('div', { class: 'stack-tight' }, d.charges.map((c) => h('div', { class: 'small' },
        `${date(c.created_at)} · ${CHARGE_SOURCE[c.source] ?? (c.manual ? CHARGE_SOURCE.owner : CHARGE_SOURCE.automatic)} · ${{ succeeded: 'approved', declined: 'declined', pending: 'waiting on the bank', error: 'didn\'t reach the bank' }[c.status] ?? c.status}${c.error && c.status !== 'succeeded' ? ` (${c.error})` : ''}${c.late_outcome === 'refunded' ? ` · approved late after ${c.late_reason}, refunded automatically` : c.late_outcome === 'refund_failed' ? ` · approved late after ${c.late_reason}: refund it in Stripe (${c.ref})` : ''}`)))) : null,
    d.pay_links.length ? h('p', { class: 'small muted', style: 'margin:0' }, `Pay link: ${{ open: 'open', paid: 'paid', settled: 'paid another way', canceled: 'canceled', expired: 'expired' }[d.pay_links[0].status] ?? d.pay_links[0].status}${d.pay_links[0].sent_at ? `, sent ${ago(d.pay_links[0].sent_at).toLowerCase()}` : ''}.`) : null), acts);
}

async function viewBilling(main) {
  const mp = new URLSearchParams();
  if (billingUi.mview !== 'live') mp.set('view', billingUi.mview);
  if (billingUi.mplan) mp.set('plan_id', billingUi.mplan);
  if (billingUi.mq.trim()) mp.set('q', billingUi.mq.trim());
  const [settings, s, att, inv, mem, plans, links, checks] = await Promise.all([get('/v1/settings'), get('/v1/billing/summary'), get('/v1/billing/attention'), get(`/v1/billing/invoices?${blQuery({ limit: billingUi.limit })}`),
    get(`/v1/billing/memberships?${mp}`), get('/v1/plans?include_inactive=true'), get('/v1/pay-links'), get('/v1/money-checks')]);
  if (settings.timezone) tzName = settings.timezone;
  const jumpTo = (id) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  // ---- the four numbers ----
  const tile = (label, value, note, tone, onClick) => h('button', { type: 'button', class: 'dp-metric bl-metric', onClick }, h('span', { class: 'dp-metric-label' }, label),
    h('span', { class: `dp-metric-value${tone ? ` dp-metric-value--${tone}` : ''}` }, value), h('span', { class: 'dp-metric-note' }, note));
  const showInvoices = (patchUi) => { Object.assign(billingUi, { view: 'all', kind: '', period: '', q: '', limit: 50 }, patchUi); render(); setTimeout(() => jumpTo('bl-inv'), 50); };
  const numbers = h('section', { class: 'metrics bl-metrics', 'aria-label': 'Money summary' },
    tile('Monthly recurring', money(s.mrr.total_cents), `${plural(s.mrr.paying_members, 'paying member')}${s.mrr.teams_cents ? ` · ${money(s.mrr.teams_cents)} teams` : ''}`, null, () => jumpTo('bl-mem')),
    tile('Collected this month', money(s.month.collected_cents), `${plural(s.month.payments, 'payment')}${s.month.refunded_cents ? ` · ${money(s.month.refunded_cents)} refunded` : ''}`, 'good', () => showInvoices({ view: 'paid', period: 'month' })),
    tile('Failed payments', String(s.failed.count), s.failed.count ? `${money(s.failed.cents)} at risk${s.failed.no_card ? ` · ${s.failed.no_card} with no card` : ''}` : 'Nothing at risk', s.failed.count ? 'warn' : null, () => jumpTo('bl-att')),
    tile('School invoices open', money(s.school.open_cents), s.school.open_count ? `${plural(s.school.open_count, 'invoice')}${s.school.overdue_count ? ` · ${money(s.school.overdue_cents)} overdue` : ' · none overdue'}` : 'Nothing owed', s.school.overdue_count ? 'warn' : null, () => showInvoices({ view: 'unpaid', kind: 'school' })));
  const monthNote = h('p', { class: 'small muted', style: 'margin:0' }, `Collected this month is the same number as on Today: ${money(s.month.sales_cents)} at the counter and online, ${money(s.month.members_cents)} memberships and ${money(s.month.teams_cents)} schools, after refunds (a refund counts on the day it was made). ${s.upcoming.renewals ? `In the next 7 days, ${plural(s.upcoming.renewals, 'renewal')} for ${money(s.upcoming.cents)}${s.upcoming.trials_ending ? ` (${plural(s.upcoming.trials_ending, 'trial')} ending)` : ''}.` : 'No renewals in the next 7 days.'}`);

  // ---- needs attention ----
  const attN = att.failed.length + att.overdue.length;
  const withCard = att.failed.filter((i) => i.has_card).length;
  const attTools = att.failed.length ? h('div', { class: 'row wrap', style: 'gap:8px' },
    withCard ? btn(withCard === 1 ? 'Retry the declined charge' : `Retry all ${withCard}`, (e) => {
      if (!confirm(`Charge ${withCard === 1 ? 'the declined charge' : `all ${withCard} declined charges`} with a card on file now? A decline here never cancels a membership.`)) return;
      busy(e.currentTarget, async () => {
        const r = await post('/v1/billing/retry-declined');
        toast(r.tried === 1 ? (r.paid ? `Charged ${money(r.paid_cents)}.` : 'The charge declined again.') : r.paid ? `${r.paid} of ${r.tried} went through (${money(r.paid_cents)}).${r.declined ? ` ${r.declined} declined again.` : ''}` : `All ${r.tried} declined again.`, r.declined ? 'warn' : 'good');
        render();
      });
    }, 'outline') : null,
    btn('Email card reminders', (e) => busy(e.currentTarget, async () => {
      const r = await post('/v1/billing/remind-declined');
      toast(r.sent ? `Card reminders emailed to ${plural(r.sent, 'family', 'families')}.${r.skipped_today ? ` ${r.skipped_today} already had one today.` : ''}${r.no_email ? ` ${r.no_email} with no email.` : ''}` : r.skipped_today ? 'Every family already had a reminder today.' : 'No family has an email address to remind.', r.sent ? 'good' : 'warn');
      render();
    }), 'ghost')) : null;
  const attRow = (i) => h('div', { class: 'list-item', style: 'flex-wrap:wrap' },
    h('div', { class: 'grow stack-tight', style: 'min-width:220px' }, h('span', null, h('a', { class: 'strong', href: `#/clients/${i.client_id}`, style: 'color:var(--steel)' }, i.client_name), h('span', { class: 'muted' }, ` · ${i.description}`)),
      h('span', { class: `small ${i.has_card ? 'muted' : 'warn-text'}` }, declineText(i))),
    h('span', { class: 'strong' }, money(i.amount_cents)), blBadge('failed'),
    h('div', { class: 'row wrap', style: 'gap:4px' },
      i.has_card ? btn('Retry', (e) => busy(e.currentTarget, () => retryNow(i)), 'outline', { 'aria-label': `Retry ${i.client_name}'s charge` }) : null,
      i.reminded_today ? null : btn('Remind', (e) => busy(e.currentTarget, () => remindNow(i)), 'ghost', { 'aria-label': `Email ${i.client_name}'s family a card reminder` }),
      btn('Details', (e) => busy(e.currentTarget, () => invoiceDialog(i.id)), 'ghost', { 'aria-label': `Details for ${i.client_name}'s charge` })));
  const overdueRow = (i) => h('div', { class: 'list-item', style: 'flex-wrap:wrap' },
    h('div', { class: 'grow stack-tight', style: 'min-width:220px' }, h('span', null, h('a', { class: 'strong', href: `#/teams/${i.contract_id}`, style: 'color:var(--steel)' }, i.org_name), h('span', { class: 'muted' }, ` · ${i.description}`)),
      h('span', { class: 'small warn-text' }, `${i.number} · ${plural(i.days_past_due, 'day')} past due (due ${ymd(i.due_on)})`)),
    h('span', { class: 'strong' }, money(i.amount_cents)), blBadge('overdue'),
    h('div', { class: 'row wrap', style: 'gap:4px' }, btn('Record payment', () => recordPaymentDialog(i), 'outline', { 'aria-label': `Record payment for ${i.number}` }),
      h('a', { class: 'dp-btn dp-btn--ghost', href: `#/teams/${i.contract_id}` }, 'Team')));
  const lockSel = select([['0', 'Never lock families out'], ['1', 'Lock out after the first decline'], ['2', 'Lock out after the first retry also declines'], ['3', 'Lock out after the second retry also declines'], ['4', 'Lock out after the third retry also declines']], { value: String(settings.payment_lock_tries ?? '4'), 'aria-label': 'When a declined payment locks the family out', style: 'width:auto' });
  lockSel.addEventListener('change', () => busy(lockSel, async () => { await patch('/v1/settings', { payment_lock_tries: Number(lockSel.value) }); toast(lockSel.value === '0' ? 'Families are never locked out.' : 'Saved. Locked families can only update the card and pay until it goes through.'); render(); }));
  const cycleSel = select([['first', 'On the 1st of every month (a start mid-month pays the days left in that month)'], ['anniversary', 'Every month on the day the membership started']], { value: settings.billing_cycle === 'anniversary' ? 'anniversary' : 'first', 'aria-label': 'When memberships renew', style: 'width:auto' });
  cycleSel.addEventListener('change', () => busy(cycleSel, async () => { await patch('/v1/settings', { billing_cycle: cycleSel.value }); toast(cycleSel.value === 'first' ? 'Saved. New memberships are charged for the rest of this month, then on the 1st. Memberships already running move to the 1st at their next renewal.' : 'Saved. Memberships renew a month from the day they started.'); render(); }));
  const cycleRow = h('div', { class: 'row wrap small', style: 'gap:8px;align-items:center' }, h('span', { class: 'muted' }, 'Memberships renew:'), cycleSel);
  // Owner decision: session packs (private training too) expire a year after purchase; 0 = never.
  const packMonths = input({ type: 'number', min: '0', max: '60', step: '1', inputmode: 'numeric', value: String(settings.pack_expiry_months ?? '12'), 'aria-label': 'Months a session pack can be used for', style: 'width:5rem' });
  packMonths.addEventListener('change', () => busy(packMonths, async () => { await patch('/v1/settings', { pack_expiry_months: Number(packMonths.value) || 0 }); toast(Number(packMonths.value) ? `Saved. Packs can be used for ${packMonths.value} months from purchase.` : 'Saved. Packs never expire.'); }));
  const packRow = h('div', { class: 'row wrap small', style: 'gap:8px;align-items:center' }, h('span', { class: 'muted' }, 'Session packs expire after:'), packMonths, h('span', { class: 'muted' }, 'months from purchase (0 = never). A membership\'s monthly sessions never carry over on their own; the owner carries them over on the client page.'));
  const lockRow = h('div', { class: 'row wrap small', style: 'gap:8px;align-items:center' }, h('span', { class: 'muted' }, 'Declined payments:'), lockSel,
    h('span', { class: 'muted' }, 'A locked family can only update the card and pay in the Athlete app; workouts, online booking and self check-in wait until it\'s paid.'));
  // The card processing fee passed to the payer: off by default, the owner's call, with the caution that surcharge rules differ.
  const feePanel = (() => {
    const places = [['memberships', 'Membership charges'], ['counter', 'Card sales at the counter'], ['pay_links', 'Pay links'], ['store', 'Online store']];
    const on = new Set(String(settings.card_fee_on ?? '').split(',').filter(Boolean));
    const boxes = places.map(([k, label]) => { const cb = h('input', { type: 'checkbox', checked: on.has(k), 'aria-label': label }); return { k, el: h('label', { class: 'row', style: 'gap:8px;min-height:44px' }, cb, label), cb }; });
    const pct = input({ type: 'number', min: '0', max: '4', step: '0.1', inputmode: 'decimal', value: String(settings.card_fee_pct ?? '0'), 'aria-label': 'Percent of the payment', style: 'width:6rem' });
    const flat = input({ type: 'number', min: '0', max: '1', step: '0.01', inputmode: 'decimal', value: (Number(settings.card_fee_flat || 0) / 100).toFixed(2), 'aria-label': 'Flat amount in dollars', style: 'width:6rem' });
    const label = input({ value: settings.card_fee_label || 'Card processing fee', maxlength: '40', 'aria-label': 'What the fee is called on receipts' });
    const example = h('p', { class: 'small muted', style: 'margin:0' });
    const say = () => { const p = Number(pct.value) || 0, f = Math.round((Number(flat.value) || 0) * 100); const fee = Math.round(15000 * p / 100) + f; example.textContent = boxes.some((b) => b.cb.checked) && fee ? `On a $150 payment the family pays ${money(15000 + fee)}: $150 plus a ${money(fee)} ${(label.value || 'card processing fee').toLowerCase()}. Cash and check never carry it.` : 'Off: families pay the price and nothing more.'; };
    for (const el of [pct, flat, label, ...boxes.map((b) => b.cb)]) el.addEventListener('input', say); say();
    const save = btn('Save', (e) => busy(e.currentTarget, async () => {
      await patch('/v1/settings', { card_fee_pct: Number(pct.value) || 0, card_fee_flat: Math.round((Number(flat.value) || 0) * 100), card_fee_label: label.value.trim() || null, card_fee_on: boxes.filter((b) => b.cb.checked).map((b) => b.k) });
      toast(boxes.some((b) => b.cb.checked) ? 'Saved. New card payments carry the fee; payments already made or invoiced don\'t change.' : 'Saved. No card fee is added.');
    }), 'primary');
    return panel('Card processing fee', { subtitle: 'Pass some of the card cost on to the payer as its own line on receipts. Off unless you turn it on.' },
      h('div', { class: 'stack' },
        h('div', { class: 'dp-error', role: 'note', style: 'background:var(--amber-deep);color:var(--steel)' }, h('strong', null, 'Check the rules first. '), 'Passing card costs to the payer is regulated: Colorado allows a surcharge of at most 2% (or your actual cost) on credit cards only, never on debit or prepaid cards, and it has to be shown before payment. The app asks Stripe what each card is: a debit or prepaid card on file is never charged the fee, and when the card is only known after it\'s tapped or typed on the pay page, the fee is refunded to it at once and the receipt says so. Keep the percent at 2 or under with no flat amount, or leave this off. Ask your accountant or lawyer before turning it on; it only adds the line here and doesn\'t register a surcharge with your card processor.'),
        h('div', { class: 'row wrap', style: 'gap:8px 24px' }, boxes.map((b) => b.el)),
        h('div', { class: 'row wrap', style: 'gap:8px;align-items:flex-end' }, field('Percent of the payment', pct), field('Plus a flat amount ($)', flat), h('div', { class: 'grow', style: 'min-width:200px' }, field('Called', label))),
        example, h('div', null, save)));
  })();
  const attPanel = h('div', { id: 'bl-att' }, panel('Needs attention', {
    subtitle: attN ? [att.failed.length ? `${plural(att.failed.length, 'declined charge')} (${money(att.failed_cents)})` : null, att.overdue.length ? `${plural(att.overdue.length, 'overdue school invoice')} (${money(att.overdue_cents)})` : null].filter(Boolean).join(' and ') + `. Declined charges retry on their own every ${att.retry_every_days} days, up to ${att.max_attempts} tries; a failed-payment email with a pay link goes out each time.` : null,
    action: attTools },
  attN ? h('div', null, att.failed.map(attRow), att.overdue.map(overdueRow)) : h('p', { class: 'muted', style: 'margin:0' }, 'Nothing needs attention. Every charge went through and no school invoice is overdue.'), cycleRow, packRow, lockRow));

  // ---- invoices ----
  const search = input({ type: 'search', placeholder: 'Name, plan, school or invoice number', 'aria-label': 'Search invoices', value: billingUi.q });
  let t = null;
  search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { billingUi.q = search.value; billingUi.limit = 50; render(); }, 350); });
  const kind = select([['', 'Every kind'], ['membership', 'Memberships'], ['school', 'School invoices']], { 'aria-label': 'Kind of invoice', value: billingUi.kind });
  kind.addEventListener('change', () => { billingUi.kind = kind.value; billingUi.limit = 50; render(); });
  const period = select(BL_PERIODS, { 'aria-label': 'When', value: billingUi.period });
  period.addEventListener('change', () => { billingUi.period = period.value; billingUi.limit = 50; render(); });
  const views = h('div', { class: 'row wrap tm-views', role: 'group', 'aria-label': 'Show invoices' }, BL_VIEWS.map(([k, label]) =>
    h('button', { type: 'button', class: 'tm-view', 'aria-pressed': String(billingUi.view === k), onClick: () => { billingUi.view = k; billingUi.limit = 50; render(); } }, label,
      h('span', { class: ['failed', 'overdue'].includes(k) && inv.counts[k] ? 'warn-text' : 'muted' }, String(inv.counts[k] ?? 0)))));
  const openRow = (i) => (i.kind === 'school' ? () => { location.hash = `#/teams/${i.contract_id}`; } : () => invoiceDialog(i.id).catch((e) => toast(e.message, 'warn')));
  const rows = inv.data.map((i) => h('tr', { class: 'link', tabindex: '0', onClick: openRow(i), onKeydown: (e) => { if (e.key === 'Enter') openRow(i)(); } },
    h('td', { class: 'bl-wide muted' }, i.kind === 'school' ? ymd(i.issued_at) : date(i.issued_at)),
    h('td', null, h('div', { class: 'stack-tight' }, h('span', { class: 'strong' }, i.kind === 'school' ? i.org_name : i.client_name),
      h('span', { class: 'small muted' }, i.kind === 'school' ? `${i.number} · ${i.description}` : i.description))),
    h('td', { class: 'bl-wide muted' }, i.kind === 'school' ? 'School invoice' : 'Membership'),
    h('td', { style: 'white-space:nowrap' }, money(i.amount_cents), i.refunded_cents ? h('div', { class: 'small muted' }, `${money(i.refunded_cents)} refunded`) : null),
    h('td', null, blBadge(i.state))));
  const exportHref = `/v1/billing/invoices/export?${blQuery()}`;
  const invPanel = h('div', { id: 'bl-inv' }, panel('Invoices', { subtitle: 'Membership payments and school invoices, newest first. Counter sales are in Point of sale.', action: h('a', { class: 'dp-btn dp-btn--ghost', href: exportHref, download: '' }, 'Export CSV') },
    views,
    h('div', { class: 'row wrap bl-tools' }, search, kind, period),
    h('p', { class: 'small muted', style: 'margin:0' }, inv.total ? `${plural(inv.total, 'invoice')} · ${money(inv.total_cents)}${inv.refunded_cents ? ` · ${money(inv.refunded_cents)} refunded` : ''}` : ''),
    inv.data.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' }, h('thead', null, h('tr', null, h('th', { class: 'bl-wide' }, 'Date'), h('th', null, 'Who'), h('th', { class: 'bl-wide' }, 'Kind'), h('th', null, 'Amount'), h('th', null, 'Status'))), h('tbody', null, rows)))
      : h('p', { class: 'muted' }, billingUi.q || billingUi.kind || billingUi.period || billingUi.view !== 'all' ? 'Nothing matches. Try another view or clear the search.' : 'No invoices yet. They appear when trials end, memberships renew and schools are billed.'),
    inv.total > inv.data.length ? h('div', { class: 'row', style: 'justify-content:center' }, btn(`Show more (${inv.total - inv.data.length} more)`, () => { billingUi.limit = Math.min(500, billingUi.limit + 100); render(); }, 'ghost')) : null));

  // ---- memberships ----
  const mq = input({ type: 'search', placeholder: 'Athlete, family or Athlete ID', 'aria-label': 'Search memberships', value: billingUi.mq });
  let mt = null;
  mq.addEventListener('input', () => { clearTimeout(mt); mt = setTimeout(() => { billingUi.mq = mq.value; render(); }, 350); });
  const mplan = select([['', 'Every plan'], ...plans.data.map((p) => [p.id, `${p.name}${p.active ? '' : ' (retired)'}`])], { 'aria-label': 'Plan', value: billingUi.mplan });
  mplan.addEventListener('change', () => { billingUi.mplan = mplan.value; render(); });
  const mviews = h('div', { class: 'row wrap tm-views', role: 'group', 'aria-label': 'Show memberships' }, MEM_VIEWS.map(([k, label]) =>
    h('button', { type: 'button', class: 'tm-view', 'aria-pressed': String(billingUi.mview === k), onClick: () => { billingUi.mview = k; render(); } }, label,
      h('span', { class: k === 'past_due' && mem.counts[k] ? 'warn-text' : 'muted' }, String(mem.counts[k] ?? 0)))));
  const livePlans = plans.data.filter((p) => p.active);
  const memAction = (m) => {
    const act = (path, msg, ask) => (e) => { if (ask && !confirm(ask)) return; busy(e.currentTarget, async () => { await post(`/v1/clients/${m.client_id}/subscription/${path}`); toast(msg); render(); }); };
    if (m.status === 'canceled') return null;
    return h('div', { class: 'row', style: 'gap:4px;flex-wrap:nowrap' },
      livePlans.some((p) => p.id !== m.plan_id) ? btn('Change plan', () => changePlanDialog(m, plans.data), 'outline', { 'aria-label': `Change ${m.client_name}'s plan` }) : null,
      m.pending_plan_name ? btn('Cancel change', cancelPlanChange(m), 'ghost', { 'aria-label': `Cancel ${m.client_name}'s move to ${m.pending_plan_name}` }) : null,
      ['active', 'trialing'].includes(m.status) ? btn('Pause', act('pause', 'Paused. Nothing is charged until you resume.'), 'ghost', { 'aria-label': `Pause ${m.client_name}'s membership` }) : null,
      m.status === 'paused' ? btn('Resume', act('resume', 'Resumed. A new month started today.', `Resume ${m.client_name}'s membership? A new month starts today and ${money(m.price_cents)} is charged now.`), 'ghost') : null,
      btn('Cancel', act('cancel', 'Membership canceled.', `Cancel ${m.client_name}'s membership now? Anything unpaid on it is voided.`), 'ghost', { 'aria-label': `Cancel ${m.client_name}'s membership` }));
  };
  const nextText = (m) => (m.status === 'trialing' ? `Trial ends ${date(m.trial_ends_at ?? m.next_charge_at)}` : m.status === 'active' ? `Next charge ${date(m.next_charge_at)}` : m.status === 'past_due' ? `${money(m.failed_cents)} declined` : m.status === 'paused' ? 'Paused' : `Canceled ${date(m.canceled_at)}`);
  const memPanel = h('div', { id: 'bl-mem' }, panel('Memberships', { subtitle: mem.upcoming.count ? `${plural(mem.upcoming.count, 'renewal')} in the next 7 days: ${money(mem.upcoming.cents)}.` : 'No renewals in the next 7 days.' },
    mviews, h('div', { class: 'row wrap bl-tools' }, mq, mplan),
    mem.data.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table bl-cards' }, h('thead', null, h('tr', null, h('th', null, 'Athlete'), h('th', { class: 'bl-wide' }, 'Plan'), h('th', null, 'Next'), h('th', { class: 'bl-wide' }, 'Card'), h('th', null, ''))),
      h('tbody', null, mem.data.map((m) => h('tr', null,
        h('td', null, h('div', { class: 'stack-tight' }, h('a', { class: 'strong', href: `#/clients/${m.client_id}`, style: 'color:var(--steel)' }, m.client_name), h('span', { class: 'small muted bl-narrow' }, `${m.plan_name} · ${money(m.price_cents)}/mo`), h('span', null, badge(m.status)))),
        h('td', { class: 'bl-wide' }, m.plan_name, m.plan_active ? null : h('span', { class: 'small muted' }, ' (retired)'), h('div', { class: 'small muted' }, `${money(m.price_cents)}/mo`), m.pending_plan_name ? h('div', { class: 'small' }, `Moves to ${m.pending_plan_name} at renewal`) : null),
        h('td', { class: m.status === 'past_due' ? 'warn-text' : null }, nextText(m)),
        h('td', { class: `bl-wide ${m.card_last4 ? '' : 'warn-text'}` }, cardText(m)),
        h('td', { class: 'bl-acts' }, memAction(m)))))))
      : h('p', { class: 'muted' }, billingUi.mq || billingUi.mplan ? 'Nobody matches. Clear the search or choose another plan.' : 'Nobody here.')));

  // ---- plans ----
  // A free trial is the owner's choice per plan (owner decision): off unless "Offer a free trial" is ticked.
  const trialField = (days) => {
    const on = h('input', { type: 'checkbox', checked: days > 0 });
    const n = input({ type: 'number', min: '1', max: '90', value: String(days > 0 ? days : 7), inputmode: 'numeric', 'aria-label': 'Free trial days', style: 'width:90px' });
    const box = h('div', { class: 'row', style: 'gap:8px;align-items:center', hidden: !(days > 0) }, n, h('span', { class: 'small muted' }, 'days, then the first charge'));
    on.addEventListener('change', () => { box.hidden = !on.checked; if (on.checked) n.focus(); });
    const el = h('div', { class: 'stack-tight' }, h('label', { class: 'row small', style: 'gap:8px;min-height:44px' }, on, h('span', null, 'Offer a free trial')), box);
    return { el, value: () => (on.checked ? Number(n.value) || 0 : 0) };
  };
  // Sessions a month (owner's ask): the group classes the membership covers each paid month; blank = unlimited. Visits are counted in visits.js.
  const sessionsField = (n) => input({ type: 'number', min: '1', max: '100', value: n == null ? '' : String(n), inputmode: 'numeric', placeholder: 'Unlimited', 'aria-label': 'Sessions a month' });
  const sessionsValue = (el) => (el.value.trim() === '' ? null : Number(el.value));
  // App only (version 103): training in the app with no sessions in person. Apple counts it as a digital good, so the iPhone app leaves it out.
  const appOnlyTick = (on) => { const box = h('input', { type: 'checkbox', checked: !!on }); return { el: h('label', { class: 'row small', style: 'gap:8px;min-height:44px' }, box, h('span', null, 'App only (no sessions in person)')), value: () => box.checked }; };
  const pname = input({ maxlength: '80' }), price = dollarsIn(null, { min: '0' }), trial = trialField(0), sessions = sessionsField(null), appOnly = appOnlyTick(false);
  const addPlan = h('details', { class: 'bl-add' }, h('summary', { class: 'strong', style: 'cursor:pointer;min-height:44px;display:flex;align-items:center' }, 'Add a plan'),
    h('form', { class: 'stack', style: 'margin-top:8px', onSubmit: (e) => { e.preventDefault(); busy(e.submitter, async () => {
      const cents = toCents(price);
      if (!pname.value.trim()) throw new Error('Name the plan.');
      if (!(cents >= 0)) throw new Error('Enter a monthly price.');
      if (trial.value() > 90) throw new Error('A free trial can be up to 90 days.');
      await post('/v1/plans', { name: pname.value.trim(), price_cents: cents, trial_days: trial.value(), sessions_per_month: sessionsValue(sessions), app_only: appOnly.value() }); toast('Plan created.'); render();
    }); } }, h('div', { class: 'form-grid cols-3' }, field('Plan name', pname), field('Monthly price ($)', price), field('Sessions a month', sessions, 'How many group classes the membership covers each month. Blank: unlimited. Each check-in uses one; the count starts again when the month renews.'), field('Free trial', trial.el, 'Off: the first month is charged right away.'), field('App only', appOnly.el, 'Tick for a plan that is training in the app only. The iPhone app doesn\'t sell it (Apple\'s rules on digital goods); the website does.')), h('div', null, btn('Create plan', null, 'secondary', { type: 'submit' }))));
  const editPlan = (p) => {
    const f = { name: input({ maxlength: '80', value: p.name }), price: dollarsIn(p.price_cents, { min: '0' }), trial: trialField(p.trial_days), sessions: sessionsField(p.sessions_per_month), appOnly: appOnlyTick(p.app_only) };
    setupDialog(`Change ${p.name}`, [h('div', { class: 'form-grid cols-3' }, field('Plan name', f.name), field('Monthly price ($)', f.price), field('Sessions a month', f.sessions, 'Blank: unlimited group classes.'), field('Free trial', f.trial.el), field('App only', f.appOnly.el, 'Left out of the iPhone app.'))], 'Save', async () => {
      const cents = toCents(f.price);
      if (!f.name.value.trim() || !(cents >= 0)) throw new Error('Enter a name and a monthly price.');
      if (f.trial.value() > 90) throw new Error('A free trial can be up to 90 days.');
      await patch(`/v1/plans/${p.id}`, { name: f.name.value.trim(), price_cents: cents, trial_days: f.trial.value(), sessions_per_month: sessionsValue(f.sessions), app_only: f.appOnly.value() });
      return cents !== p.price_cents ? `Saved. ${plural(p.subscribers, 'member')} pay the new price from their next charge.` : 'Saved.';
    }, 'A new price applies from each member\'s next charge. Nobody is charged when you save.');
  };
  const planPanel = h('div', { id: 'bl-plans' }, panel('Plans', { subtitle: 'Price changes apply from each member\'s next charge. Nobody is charged when you save.' },
    h('div', { class: 'table-wrap' }, h('table', { class: 'table bl-cards' }, h('thead', null, h('tr', null, h('th', null, 'Plan'), h('th', null, 'Price'), h('th', null, 'Sessions'), h('th', { class: 'bl-wide' }, 'Trial'), h('th', null, 'Members'), h('th', { class: 'bl-wide' }, 'Monthly'), h('th', null, ''))),
      h('tbody', null, plans.data.map((p) => h('tr', null,
        h('td', { class: 'strong' }, p.name, p.app_only ? h('span', { class: 'small muted' }, ' · app only') : null, p.active ? null : h('span', { class: 'small muted' }, ' (retired)')),
        h('td', { style: 'white-space:nowrap' }, `${money(p.price_cents)}/mo`), h('td', null, p.sessions_per_month ? `${p.sessions_per_month} a month` : 'Unlimited'), h('td', { class: 'bl-wide' }, p.trial_days ? `${p.trial_days} days` : 'None'),
        h('td', null, p.subscribers ? h('button', { type: 'button', class: 'dp-btn dp-btn--ghost', 'aria-label': `Show the ${plural(p.subscribers, 'member')} on ${p.name}`, onClick: () => { Object.assign(billingUi, { mview: 'live', mplan: p.id, mq: '' }); render(); setTimeout(() => jumpTo('bl-mem'), 50); } }, String(p.subscribers)) : '0'),
        h('td', { class: 'bl-wide', style: 'font:600 20px/1 var(--font-display)' }, money(p.subscribers * p.price_cents)),
        h('td', { class: 'bl-acts' }, h('div', { class: 'row', style: 'gap:4px;flex-wrap:nowrap;justify-content:flex-end' },
          btn('Change', () => editPlan(p), 'ghost', { 'aria-label': `Change ${p.name}` }),
          btn(p.active ? 'Retire' : 'Offer again', (e) => busy(e.currentTarget, async () => { await patch(`/v1/plans/${p.id}`, { active: !p.active }); toast(p.active ? 'Plan retired. Current members keep it.' : 'Plan offered again.'); render(); }), 'ghost')))))))),
    addPlan,
    // The online sales page (owner's ask): every active plan and session pack, bought without an account (services/buyonline.js).
    (() => {
      const url = `${location.origin}/buy`;
      const onBox = h('input', { type: 'checkbox', checked: settings.buy_online !== 'off', 'aria-label': 'Sell memberships and packs on the online sales page' });
      onBox.addEventListener('change', () => busy(onBox, async () => { await patch('/v1/settings', { buy_online: onBox.checked ? 'on' : 'off' }); settings.buy_online = onBox.checked ? 'on' : 'off'; toast(onBox.checked ? 'The online sales page is open.' : 'The online sales page is closed.'); }));
      return h('div', { class: 'stack-tight', style: 'border-top:1px solid var(--line-subtle);padding-top:12px;margin-top:4px' },
        h('div', { class: 'dp-label' }, 'Online sales page'),
        h('p', { class: 'small muted', style: 'margin:0' }, 'New families buy any plan above or any session pack there, then create their profile. Put the link on your website and social posts.'),
        h('div', { class: 'row wrap', style: 'gap:8px;align-items:center' }, h('code', { class: 'small' }, url),
          btn('Copy', () => copyText(url, 'Sales page link copied.'), 'outline'), h('a', { class: 'dp-btn dp-btn--ghost', href: '/buy', target: '_blank', rel: 'noopener' }, 'View'),
          h('label', { class: 'row small', style: 'gap:8px;min-height:44px' }, onBox, h('span', null, 'Open'))));
    })()));

  // ---- pay links, money checks, test clock ----
  const linksPanel = h('div', { id: 'bl-links' }, panel('Pay links', { subtitle: 'Links a family taps to pay by card without signing in. Make one from a client\'s page; failed membership payments get one automatically.' },
    links.data.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table bl-cards' }, h('thead', null, h('tr', null, ['For', 'Client', 'Amount', 'Sent', 'Status', ''].map((x) => h('th', null, x)))),
      h('tbody', null, links.data.slice(0, 25).map((l) => h('tr', null, h('td', null, l.description), h('td', null, l.client_id ? h('a', { href: `#/clients/${l.client_id}`, style: 'color:var(--steel)' }, l.client_name) : '—'),
        h('td', null, money(l.amount_cents)), h('td', { class: 'muted small' }, l.sent_at ? ago(l.sent_at) : l.created_by === 'Automatic' ? 'With the failed-payment email' : 'Not sent'),
        h('td', null, badge(l.paid_at ? 'paid' : l.status)), h('td', { class: 'bl-acts' }, l.status === 'open' ? payLinkActions(l, render) : null)))))) : h('p', { class: 'muted' }, 'No pay links yet.')));
  const asOf = input({ type: 'date', value: bizDate(8), min: bizDate() });
  const testPanel = state.testMode ? h('div', { id: 'bl-clock' }, panel('Billing clock (test mode)', { subtitle: 'Billing runs hourly on its own. Run it for a future date to see trials convert, renewals charge and retries happen.' },
    h('div', { class: 'row wrap' }, h('div', { style: 'width:200px' }, field('Run as of', asOf)),
      h('div', { style: 'align-self:flex-end' }, btn('Run billing', (e) => busy(e.currentTarget, async () => {
        const r = await post('/v1/billing/run', { as_of: asOf.value });
        toast(`Billing run: ${r.renewed} renewed, ${r.paid} paid, ${r.failed} failed, ${r.retried} retried.`, r.failed ? 'warn' : 'good'); render();
      }), 'secondary'))))) : null;
  const checksPanel = h('div', { id: 'bl-checks' }, moneyChecksPanel(checks, render));

  const jumps = [['bl-att', 'Needs attention', attN], ['bl-inv', 'Invoices'], ['bl-mem', 'Memberships'], ['bl-refunds', 'Refunds'], ['bl-plans', 'Plans'], ['bl-online', 'Online sales'], ['bl-links', 'Pay links'], ['bl-checks', 'Money checks'], state.testMode ? ['bl-clock', 'Billing clock'] : null].filter(Boolean);
  fill(main,
    header('Billing', 'Money in, money owed, and who is on which plan.'),
    numbers, monthNote,
    h('nav', { class: 'tm-jump', 'aria-label': 'Billing sections' }, jumps.map(([id, label, n]) => h('button', { type: 'button', onClick: () => jumpTo(id) }, label, n ? h('span', { class: 'warn-text', style: 'margin-left:6px' }, String(n)) : null))),
    checks.needs_look ? checksPanel : null,
    attPanel, feePanel, invPanel, memPanel, refundsPanel(), planPanel, onlineSalesPanel(), linksPanel,
    checks.needs_look ? null : checksPanel,
    testPanel);
}

// ---------- Programs ----------
// The Programs page and the program builder live in programs-coach.js.

// ---------- Integrations ----------
// ---------- Point of sale ----------
const remember = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } } };
const setupLink = () => h('a', { class: 'dp-btn dp-btn--secondary', href: '#/sell/setup' }, 'Locations, products & readers');

// The sale in progress lives here and in this tab's session storage, so it survives leaving the screen or a reload.
// requestId goes with the charge: pressing Charge twice (or a retry after a dropped connection) can't charge twice.
const newRequestId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const emptySale = () => ({ clientId: '', cart: [], custom: null, discount: null, requestId: newRequestId() });
let saleDraft = null;
function loadSale() {
  if (saleDraft) return saleDraft;
  try { saleDraft = JSON.parse(sessionStorage.getItem('dp_sale')); } catch { saleDraft = null; }
  if (!saleDraft || !Array.isArray(saleDraft.cart)) saleDraft = emptySale();
  return saleDraft;
}
const storeSale = () => { try { sessionStorage.setItem('dp_sale', JSON.stringify(saleDraft)); } catch { /* ignore */ } };
const resetSale = (clientId = '') => { saleDraft = { ...emptySale(), clientId }; storeSale(); return saleDraft; };
const forgetSale = () => { saleDraft = null; try { sessionStorage.removeItem('dp_sale'); } catch { /* ignore */ } };
const signedMoney = (c) => (c < 0 ? `-${money(-c)}` : money(c));
const MEMBER_WORD = { active: 'Member', trialing: 'Free trial', past_due: 'Member, payment past due', paused: 'Membership paused' };
// Where a receipt goes by default: the family's primary parent, or the client's own email.
const receiptAddress = (c) => (c ? (c.family ? c.parents?.[0]?.email : c.email) ?? null : null);

async function viewSell(main) {
  const role = state.user.role, seesTakings = role !== 'coach';
  const [locs, prods, clients, readers, plans, settings, sched, series] = await Promise.all([get('/v1/locations'), get('/v1/products'), get('/v1/clients'), get('/v1/readers'), get('/v1/plans'), get('/v1/settings').catch(() => ({})), get('/v1/schedule').catch(() => ({ data: [] })), get('/v1/class-series').catch(() => ({ data: [] }))]);
  // Classes in the next two weeks with a drop-in price, and camps and clinics sold as a whole (from the class list, so a camp
  // weeks away is on sale now).
  const sellableSession = (x) => x.status === 'scheduled' && x.starts_at > new Date().toISOString() && ['group', 'clinic', 'camp'].includes(x.kind) && x.drop_in_cents != null;
  const sessionList = sched.data.filter(sellableSession);
  const campsOf = () => series.data.filter((x) => x.active && ['camp', 'clinic'].includes(x.kind) && x.registration_cents != null && (!x.end_date || x.end_date >= bizDate()));
  const planList = plans.data.filter((p) => p.active !== false && p.price_cents != null);
  // Owner's ask: everything offered, listed, click to add to the account and buy. The counter shows as soon as there's a
  // place to sell at and anything to sell: a membership plan, a product, a class on the schedule or a camp.
  if (!locs.data.length || (!prods.data.length && !planList.length && !sessionList.length && !campsOf().length)) {
    const missing = !locs.data.length ? 'the places you train (Locations, products & readers)' : 'what you sell: memberships under Billing → Plans, classes and camps on the Schedule, and sessions, packs and gear under Locations, products & readers';
    fill(main, header('Point of sale', 'Take payments at the facility, in the park and at clients\' homes.', setupLink()),
      h('div', { class: 'empty' }, h('p', null, `Add ${missing} to start taking payments.`),
        h('p', { style: 'margin-top:12px' }, h('a', { class: 'dp-btn dp-btn--primary', href: '#/sell/setup' }, 'Set up point of sale'))));
    return;
  }
  const discountMax = role === 'owner' ? 100 : Number(settings.staff_discount_max_pct ?? 0);
  if (settings.timezone) tzName = settings.timezone;
  const cartItem = (key) => { const [pid, vid] = key.split(':'); const p = prods.data.find((x) => x.id === pid); if (!p) return null; const size = vid && (p.variants ?? []).find((x) => x.id === vid && x.active); if (vid && !size) return null; return { p, vid, name: size ? `${p.name} (${size.name})` : p.name }; };
  const sale = loadSale();
  sale.cart = sale.cart.filter(([key]) => cartItem(key));        // anything no longer sold drops off
  if (sale.clientId && !clients.data.some((c) => c.id === sale.clientId)) sale.clientId = '';
  // "Sell to" from a client profile: if someone else's sale is still open, say so before it could be charged to the wrong person.
  const preClient = hashQuery().get('client');
  let clash = null;
  if (preClient && preClient !== sale.clientId && clients.data.some((c) => c.id === preClient)) {
    if (sale.cart.length || sale.custom) clash = preClient; else sale.clientId = preClient;
  }
  storeSale();
  const client = () => clients.data.find((c) => c.id === sale.clientId);
  const firstName = (c) => c.name.split(' ')[0];

  // ----- Where and who -----
  const locSel = select(locs.data.map((l) => [l.id, l.name]), { value: locs.data.some((l) => l.id === remember.get('dp_location')) ? remember.get('dp_location') : locs.data[0].id, 'aria-label': 'Location' });
  locSel.addEventListener('change', () => { remember.set('dp_location', locSel.value); drawSale(); drawTakings(); drawClasses(); });
  const clashBox = h('div');
  const clientBox = h('div', { class: 'stack-tight' });
  const search = input({ type: 'search', placeholder: 'Name, parent, email or phone', 'aria-label': 'Find a client', autocomplete: 'off', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'pos-hits', 'aria-autocomplete': 'list' });
  const hitsBox = h('div', { id: 'pos-hits', role: 'listbox', class: 'pos-hits' });
  let hits = [], active = 0;
  const digits = (x) => String(x ?? '').replace(/\D/g, '');
  const matchClient = (c, q) => {
    const d = digits(q);
    return [c.name, c.email, c.athlete_id, c.family?.name, ...(c.parents ?? []).flatMap((p) => [p.name, p.email])].some((x) => x && x.toLowerCase().includes(q))
      || (d.length >= 4 && [c.phone, ...(c.parents ?? []).map((p) => p.phone)].some((x) => digits(x).includes(d)));
  };
  function drawHits() {
    const q = search.value.trim().toLowerCase();
    hits = q ? clients.data.filter((c) => matchClient(c, q)).slice(0, 8) : [];
    active = Math.min(active, Math.max(hits.length - 1, 0));
    search.setAttribute('aria-expanded', hits.length ? 'true' : 'false');
    fill(hitsBox, q && !hits.length ? h('p', { class: 'small muted', style: 'margin:0' }, 'No client matches. Check the spelling, or sell to a walk-in.')
      : hits.map((c, i) => h('button', { type: 'button', role: 'option', id: `pos-hit-${i}`, 'aria-selected': i === active ? 'true' : 'false', class: 'pos-hit', onClick: () => pickClient(c) },
        h('span', { class: 'strong' }, c.name), h('span', { class: 'small muted' }, [c.family?.name, c.parents?.[0]?.name].filter(Boolean).join(' · ') || c.email || ''))));
    if (hits.length) search.setAttribute('aria-activedescendant', `pos-hit-${active}`); else search.removeAttribute('aria-activedescendant');
  }
  search.addEventListener('input', () => { active = 0; drawHits(); });
  search.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && hits.length) { active = (active + 1) % hits.length; drawHits(); e.preventDefault(); }
    else if (e.key === 'ArrowUp' && hits.length) { active = (active - 1 + hits.length) % hits.length; drawHits(); e.preventDefault(); }
    else if (e.key === 'Enter' && hits[active]) { e.preventDefault(); pickClient(hits[active]); }
    else if (e.key === 'Escape') { search.value = ''; drawHits(); }
  });
  function pickClient(c) { sale.clientId = c?.id ?? ''; search.value = ''; hits = []; receipt.to = null; receipt.on = null; editingReceipt = false; receiptTo.value = ''; changed(); }   // a typed receipt address never carries over to someone else
  function drawClient() {
    const c = client();
    if (!c) return fill(clientBox, search, hitsBox, h('span', { class: 'small muted' }, 'Walk-in unless you choose someone. Packs and memberships need a client.'));
    const sub = c.subscription && c.subscription.status !== 'canceled' ? c.subscription : null;
    fill(clientBox, h('div', { class: 'pos-client' },
      h('div', { class: 'grow stack-tight' },
        h('span', { class: 'strong' }, c.name),
        h('span', { class: 'small muted' }, sub ? `${MEMBER_WORD[sub.status] ?? 'Member'}: ${sub.plan_name}` : 'No membership'),
        h('span', { class: 'small muted' }, `${c.credits.group} group · ${c.credits.private} private ${c.credits.group + c.credits.private === 1 ? 'session' : 'sessions'} left · ${c.has_card ? 'Card on file' : 'No card on file'}`),
        c.prepaid_balance ? h('span', { class: 'small strong' }, `Prepaid balance: ${money(c.prepaid_balance)}`) : null),
      btn('Walk-in instead', () => pickClient(null), 'ghost')));
  }
  function drawClash() {
    if (!clash) return fill(clashBox);
    const other = client(), next = clients.data.find((c) => c.id === clash);
    fill(clashBox, h('div', { class: 'dp-panel', style: 'border-color:var(--amber);gap:8px' },
      h('p', { class: 'warn-text', style: 'margin:0' }, `A sale for ${other ? other.name : 'a walk-in'} is still open. Clear it before selling to ${next.name}, or keep it.`),
      h('div', { class: 'row wrap' },
        btn(`Clear sale and sell to ${firstName(next)}`, () => { resetSale(clash); Object.assign(sale, saleDraft); clash = null; changed(); }, 'secondary'),
        btn(`Keep ${other ? `${firstName(other)}'s` : 'this'} sale`, () => { clash = null; drawClash(); }, 'ghost'))));
  }

  // ----- Products -----
  const inCart = (pid) => sale.cart.reduce((n, [key, q]) => n + (key.split(':')[0] === pid ? q : 0), 0);
  const sizeBox = h('div');
  const addToCart = (key) => { const line = sale.cart.find(([k]) => k === key); if (line) line[1]++; else sale.cart.push([key, 1]); fill(sizeBox); changed(); };
  const left = (n) => (n <= 0 ? h('span', { class: 'small warn-text' }, 'Out of stock') : h('span', { class: `small ${n <= 3 ? 'warn-text' : 'muted'}` }, `${n} left`));
  const pickSize = (p, sizes) => fill(sizeBox, h('div', { class: 'dp-panel', style: 'gap:10px' },
    h('div', { class: 'row' }, h('span', { class: 'grow strong' }, `Which size of ${p.name}?`), btn('Cancel', () => fill(sizeBox), 'ghost')),
    h('div', { class: 'row wrap', style: 'gap:8px' }, sizes.map((x) => h('button', { type: 'button', class: 'dp-btn dp-btn--secondary', style: 'min-height:52px;min-width:72px;flex-direction:column;gap:2px', onClick: () => addToCart(`${p.id}:${x.id}`) },
      h('span', { class: 'strong' }, x.name), p.track_stock ? left(x.on_hand) : null)))));
  const prodSearch = input({ type: 'search', placeholder: 'Find a product', 'aria-label': 'Find a product' });
  prodSearch.addEventListener('input', () => drawProducts());
  // Every option in one organized list (owner's ask): memberships first, then sessions, packs, gear and other, each its own group.
  const PRODUCT_GROUPS = [['session', 'Sessions'], ['pack', 'Session packs'], ['gear', 'Gear'], ['other', 'Other']];
  const PRODUCT_KIND_OF = (p) => (PRODUCT_GROUPS.some(([k]) => k === p.kind) ? p.kind : 'other');
  const productGrid = h('div', { class: 'stack' });
  const productTile = (p) => {
    const sizes = (p.variants ?? []).filter((x) => x.active), n = inCart(p.id);
    return h('button', { type: 'button', class: 'dp-panel pos-tile', 'aria-label': `${p.name}, ${money(p.price_cents)}${n ? `, ${n} in the sale` : ''}`, onClick: () => (sizes.length > 1 ? pickSize(p, sizes) : addToCart(sizes.length ? `${p.id}:${sizes[0].id}` : p.id)) },
      n ? h('span', { class: 'pos-count', 'aria-hidden': 'true' }, n) : null,
      h('span', { class: 'strong' }, p.name), h('span', { class: 'pos-price' }, money(p.price_cents)),
      p.kind === 'pack' ? h('span', { class: 'small muted' }, `${p.sessions} ${p.credit_type} sessions`) : null,
      sizes.length > 1 ? h('span', { class: 'small muted' }, sizes.map((x) => x.name).join(' · ')) : null,
      p.track_stock ? left(p.on_hand) : null);
  };
  function drawProducts() {
    const q = prodSearch.value.trim().toLowerCase();
    const shown = prods.data.filter((p) => !q || p.name.toLowerCase().includes(q));
    const groups = PRODUCT_GROUPS.map(([kind, label]) => [label, shown.filter((p) => (PRODUCT_KIND_OF(p)) === kind)]).filter(([, list]) => list.length);
    fill(productGrid, groups.length ? groups.map(([label, list]) => h('div', { class: 'stack-tight pos-group' },
      h('div', { class: 'dp-label' }, label), h('div', { class: 'pos-tiles' }, list.map(productTile)))) : h('p', { class: 'muted' }, 'No product matches.'));
  }
  async function refreshStock() { if (!prods.data.some((p) => p.track_stock)) return; prods.data = (await get('/v1/products')).data; drawProducts(); }
  const customDesc = input({ placeholder: 'Description', 'aria-label': 'Custom item description', maxlength: '80' }), customAmt = input({ type: 'number', min: '0.01', step: '0.01', inputmode: 'decimal', placeholder: '$', 'aria-label': 'Custom amount in dollars', style: 'width:110px' });
  const customForm = h('form', { class: 'row wrap', onSubmit: (e) => { e.preventDefault(); const cents = Math.round(Number(customAmt.value) * 100); if (!customDesc.value.trim() || !(cents > 0)) return toast('Enter a description and an amount above $0.', 'warn'); sale.custom = { description: customDesc.value.trim(), amount_cents: cents }; customDesc.value = ''; customAmt.value = ''; changed(); } },
    h('div', { class: 'grow', style: 'min-width:160px' }, customDesc), customAmt, btn('Add', null, 'secondary', { type: 'submit' }));
  // Add funds (owner's ask: a lump sum the family works off): a sale of its own that lands on the family's prepaid balance,
  // paid any way but from the balance. Sessions, packs and bookings then come out of it (the Prepaid balance payment method).
  const fundsAmt = input({ type: 'number', min: '1', step: '1', inputmode: 'decimal', placeholder: '$', 'aria-label': 'Amount to add to the prepaid balance, in dollars', style: 'width:110px' });
  const fundsForm = h('form', { class: 'row wrap', onSubmit: (e) => { e.preventDefault(); const cents = Math.round(Number(fundsAmt.value) * 100); if (!client()) return toast('Choose the client whose account the funds go on.', 'warn'); if (!(cents > 0) || cents > 1000000) return toast('Enter an amount from $1 to $10,000.', 'warn'); if (sale.cart.length || (sale.custom && !sale.custom.deposit)) return toast('Add funds as a sale of its own: finish or clear this sale first.', 'warn'); sale.custom = { description: 'Prepaid balance (added to the account)', amount_cents: cents, deposit: true }; fundsAmt.value = ''; changed(); } },
    h('span', { class: 'grow small muted', style: 'min-width:160px' }, 'A lump sum the family works off: sessions, packs and class bookings come out of it first.'), fundsAmt, btn('Add funds', null, 'secondary', { type: 'submit' }));

  // ----- Monthly memberships (renew on the saved card) -----
  // Owner's ask: every option listed before anything is clicked, the "charge now instead of the trial" tick on the page itself,
  // each plan showing what today's charge would be, and one tap (plus a confirm) to charge the card on file.
  const memberBox = h('div');
  const planGrid = h('div', { class: 'pos-tiles' });
  const anyTrial = planList.some((p) => p.trial_days);
  const skipTrial = { value: anyTrial && remember.get('dp_skip_trial') === 'on' };
  const skipBox = h('input', { type: 'checkbox', checked: skipTrial.value, onChange: (e) => { skipTrial.value = e.target.checked; remember.set('dp_skip_trial', skipTrial.value ? 'on' : 'off'); loadQuotes(); } });
  const skipRow = anyTrial ? h('label', { class: 'row small', style: 'gap:10px;min-height:44px' }, skipBox, h('span', null, 'Charge now instead of the free trial (prorated for the days left in this month)')) : null;
  const quotes = {};                                       // plan id → what starting today charges (from the server, with the tick's choice)
  let quoteRun = 0;
  async function loadQuotes() {
    const run = ++quoteRun;
    await Promise.all(planList.map(async (p) => { try { quotes[p.id] = await get(`/v1/plans/${p.id}/quote?skip_trial=${skipTrial.value ? 'true' : 'false'}${client() ? `&client_id=${encodeURIComponent(client().id)}` : ''}`); } catch { quotes[p.id] = null; } }));
    if (run === quoteRun) drawPlans();
  }
  const todayLine = (q) => {
    if (!q) return 'Working out today\'s charge…';
    if (q.trial_days) return `Free until ${date(q.next_charge_on)}, then ${money(q.monthly_cents + (q.monthly_fee_cents || 0))} ${q.cycle === 'first' ? 'on the 1st' : 'a month'}`;
    if (!q.charge_now_cents) return `Nothing today (${q.days} day${q.days === 1 ? '' : 's'} left in the month), then ${money(q.monthly_cents + (q.monthly_fee_cents || 0))} on ${date(q.next_charge_on)}`;
    return `${money(q.charge_now_cents)} today${q.prorated ? ` (${q.days} of ${q.days_in_month} days)` : ''}, then ${money(q.monthly_cents + (q.monthly_fee_cents || 0))} on ${date(q.next_charge_on)}`;
  };
  function drawPlans() {
    const c = client(), sub = c?.subscription && c.subscription.status !== 'canceled' ? c.subscription : null;
    const canChange = !!sub && isOwner() && sub.status !== 'canceled';
    fill(planGrid, planList.map((p) => h('button', { type: 'button', class: 'dp-panel pos-tile', disabled: !!sub && !canChange, title: sub ? `${firstName(c)} already has ${sub.plan_name}${canChange ? '. Click to change the plan.' : ''}` : null,
      onClick: () => (sub ? changePlanDialog({ client_id: c.id, client_name: c.name, ...sub }, planList) : startMembership(p)) },
      h('span', { class: 'strong' }, p.name), h('span', { class: 'pos-price' }, money(p.price_cents), h('span', { class: 'small muted', style: 'font:400 13px var(--font-sans)' }, ' /month')),
      h('span', { class: 'small muted' }, p.sessions_per_month ? `${p.sessions_per_month} group classes a month` : 'Unlimited group classes'),
      h('span', { class: 'small' }, todayLine(quotes[p.id])),
      h('span', { class: 'small muted' }, sub ? (canChange ? `${firstName(c)} has ${sub.plan_name} · Change plan` : `${firstName(c)} already has ${sub.plan_name}`)
        : c ? (c.has_card ? `Tap to charge ${firstName(c)}'s card on file` : `${firstName(c)} has no card on file yet`) : 'Choose who it\'s for first'))));
  }
  function startMembership(p) {
    const c = client();
    if (!c) { toast('Choose who the membership is for first.', 'warn'); search.focus(); return; }
    const first = firstName(c);
    const done = (sub) => { toast(startedText(first, p.name, sub), sub.first_charge && sub.first_charge.status !== 'paid' ? 'warn' : undefined); c.subscription = { id: sub.id, status: sub.status, plan_id: p.id, plan_name: p.name, price_cents: p.price_cents, current_period_end: sub.current_period_end, trial_ends_at: sub.trial_ends_at }; fill(memberBox); drawClient(); drawPlans(); };
    if (c.has_card) {
      // One tap and a confirm: the quote is already on the tile, so nothing is worked out after the click.
      const q = quotes[p.id];
      const what = q ? todayLine(q) : `${money(p.price_cents)} a month`;
      if (!confirm(`Start ${p.name} for ${c.name}?\n${what}.\n${q?.trial_days ? 'Nothing is charged today.' : 'Charged to the card on file now.'}`)) return;
      post(`/v1/clients/${c.id}/subscription`, { plan_id: p.id, skip_trial: skipTrial.value }).then(done).catch((err) => toast(err.message, 'warn'));
      return;
    }
    const needCard = h('div', { class: 'stack' },
      h('p', { class: 'warn-text', style: 'margin:0' }, `${first} has no card on file. Monthly memberships renew on a saved card.`),
      h('div', { class: 'row wrap' },
        btn('Open Stripe\'s card page', (e) => {
          const tab = window.open('', '_blank');
          busy(e.currentTarget, async () => {
            try { const { url } = await post(`/v1/clients/${c.id}/card/setup-link`, { open: true }); if (tab) tab.location = url; else location.href = url; fill(needCard, h('p', { style: 'margin:0' }, 'Add the card on Stripe\'s page in the other tab, then tap the plan again here.')); }
            catch (err) { tab?.close(); toast(err.message, 'warn'); }
          });
        }, 'primary'),
        btn('Get a secure card link', (e) => busy(e.currentTarget, async () => {
          try {
            const { url } = await post(`/v1/clients/${c.id}/card/setup-link`);
            fill(needCard, h('p', { style: 'margin:0' }, 'Send this link to the client or parent. They add their card on Stripe\'s secure page, then you tap the plan here.'), h('input', { class: 'dp-input mono', readonly: true, value: url, onFocus: (ev) => ev.target.select() }));
          } catch (err) { toast(err.message, 'warn'); }
        }), 'outline'),
        state.payments.can_simulate ? btn('Add test card', (e) => busy(e.currentTarget, async () => { await post(`/v1/clients/${c.id}/card/test`); c.has_card = true; drawClient(); drawPlans(); fill(memberBox); toast(`Test card added. Tap ${p.name} to charge it.`); }), 'ghost') : null),
      h('p', { class: 'small muted', style: 'margin:0' }, 'Or charge a first sale by Tap to Pay with "Save this card" ticked, then tap the plan.'));
    fill(memberBox, panel(`Start ${p.name}`, { subtitle: `${c.name} · ${todayLine(quotes[p.id])}.` }, needCard));
    memberBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  loadQuotes();

  // ----- Classes, camps and clinics (owner's ask: everything offered, in the one list) -----
  // Classes are the next two weeks at this location; camps and clinics sold as a whole are listed while they have days to
  // come. A class books the athlete the way the roster does (their membership or a pack session covers it, else it's collected
  // now by the payment method chosen under the sale); a camp registers them for every day and collects the registration the
  // same way. A full class goes to the waitlist and nothing is charged.
  const classGrid = h('div', { class: 'pos-tiles' }), classBox = h('div', { class: 'stack-tight pos-group' });
  const whenShort = (iso) => new Date(iso).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: tzName });
  const dayShort = (ymd) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const campInfo = {};                                     // series id → its upcoming days, read once per camp
  function campDays(x) {
    if (campInfo[x.id] !== undefined) return campInfo[x.id];
    campInfo[x.id] = null;
    get(`/v1/class-series/${x.id}`).then((d) => { campInfo[x.id] = d.upcoming_sessions ?? 0; drawClasses(); }).catch(() => { campInfo[x.id] = 0; });
    return null;
  }
  function drawClasses() {
    const c = client();
    const camps = campsOf().filter((x) => x.location_id === locSel.value && campDays(x) !== 0);
    const here = sessionList.filter((x) => x.location_id === locSel.value);
    if (!camps.length && !here.length) { fill(classBox); return; }
    fill(classBox, h('div', { class: 'dp-label' }, 'Classes, camps & clinics'),
      h('p', { class: 'small muted dp-help', style: 'margin:0' }, 'Classes in the next two weeks here, and camps taking registrations. A membership or pack session covers a class when the athlete has one; otherwise it\'s collected now with the payment method under the sale.'),
      classGrid);
    const who = c ? `Tap to book ${firstName(c)}` : 'Choose who it\'s for first';
    fill(classGrid,
      ...camps.map((x) => {
        const days = campInfo[x.id], left = x.capacity - x.enrolled_count, started = x.start_date < bizDate();
        return h('button', { type: 'button', class: 'dp-panel pos-tile', 'aria-label': `${x.name}, ${x.kind}`, onClick: () => sellCamp(x) },
          h('span', { class: 'strong' }, x.name),
          h('span', { class: 'pos-price' }, x.registration_cents ? money(x.registration_cents) : 'Free'),
          h('span', { class: 'small muted' }, `${x.kind === 'camp' ? 'Camp' : 'Clinic'} · ${days == null ? '…' : `${days} ${days === 1 ? 'day' : 'days'}`} ${started ? 'left' : `from ${dayShort(x.start_date)}`}`),
          h('span', { class: `small ${left <= 0 ? 'warn-text' : 'muted'}` }, left <= 0 ? 'Full' : `${left} ${left === 1 ? 'spot' : 'spots'} left`),
          h('span', { class: 'small muted' }, who));
      }),
      ...here.map((x) => {
        const left = x.capacity - x.booked_count;
        return h('button', { type: 'button', class: 'dp-panel pos-tile', 'aria-label': `${x.name}, ${whenShort(x.starts_at)}`, onClick: () => sellSession(x) },
          h('span', { class: 'strong' }, x.name),
          h('span', { class: 'pos-price' }, money(x.drop_in_cents)),
          h('span', { class: 'small muted' }, whenShort(x.starts_at)),
          h('span', { class: `small ${left <= 0 ? 'warn-text' : 'muted'}` }, left <= 0 ? 'Full · joins the waitlist' : `${left} ${left === 1 ? 'spot' : 'spots'} left`),
          h('span', { class: 'small muted' }, who));
      }));
  }
  const howPaid = () => (method.value === 'cash' ? 'in cash' : method.value === 'balance' ? 'from the prepaid balance' : method.value === 'card_on_file' ? 'from the card on file' : method.value === 'reader' ? 'on the reader' : 'by Tap to Pay');
  // Collect for a booking the roster leaves unpaid, with the method chosen under the sale (the same call as the roster's Collect).
  async function collectFor(bookingId, what) {
    const out = await post(`/v1/bookings/${bookingId}/pay`, { method: method.value, reader_id: method.value === 'reader' ? readerSel.value : undefined });
    if (out.sale.status === 'succeeded') toast(`${what} · ${money(out.sale.amount_cents)} ${method.value === 'cash' ? 'in cash' : 'collected'}.`);
    else if (out.sale.status === 'pending') toast(`${what} · waiting for the ${method.value === 'reader' ? 'reader' : 'tap on your iPhone'}. The booking updates when it's paid.`);
    else toast(`${what}, but the payment didn't go through: ${out.sale.failure_reason}. Collect it from the session page.`, 'warn');
  }
  // Spots, registrations and takings changed: read everything again and redraw.
  async function afterSale() {
    try {
      const [again, ser] = await Promise.all([get('/v1/schedule'), get('/v1/class-series')]);
      sessionList.splice(0, sessionList.length, ...again.data.filter(sellableSession));
      series.data = ser.data;
    } catch { /* keep what we have */ }
    drawClasses(); refreshRecent(); drawTakings(); refreshStock();
  }
  async function sellCamp(x) {
    const c = client();
    if (!c) { toast('Choose who the camp is for first.', 'warn'); search.focus(); return; }
    const first = firstName(c), days = campInfo[x.id];
    if (!confirm(`Register ${c.name} for ${x.name}${days ? ` (${days} ${days === 1 ? 'day' : 'days'})` : ''}?\n${x.registration_cents ? `${money(x.registration_cents)} ${howPaid()}.` : 'Free.'}`)) return;
    try {
      await post(`/v1/class-series/${x.id}/register`, { client_id: c.id });
      const owed = x.registration_cents ? (await get(`/v1/clients/${c.id}/bookings`)).data.find((b) => b.session_name === x.name && b.coverage === 'unpaid') : null;
      if (owed) await collectFor(owed.id, `${first} is registered for ${x.name}`); else toast(`${first} is registered for ${x.name}.`);
    } catch (err) { toast(err.message, 'warn'); }
    afterSale();
  }
  async function sellSession(x) {
    const c = client();
    if (!c) { toast('Choose who the class is for first.', 'warn'); search.focus(); return; }
    const first = firstName(c);
    if (!confirm(`Book ${c.name} into ${x.name}, ${whenShort(x.starts_at)}?\nA membership or pack session covers it if ${first} has one; otherwise ${money(x.drop_in_cents)} ${howPaid()}.`)) return;
    try {
      let b;
      try { b = await post(`/v1/sessions/${x.id}/bookings`, { client_id: c.id }); }
      catch (err) {
        if (/ages? /.test(err.message) && confirm(`${err.message}\nBook ${first} anyway?`)) b = await post(`/v1/sessions/${x.id}/bookings`, { client_id: c.id, override_age: true });
        else throw err;
      }
      const clash = b.clash ? ` ${first} is also booked for ${b.clash.name} at that time.` : '';
      if (b.status === 'waitlisted') toast(`${x.name} is full, so ${first} is on the waitlist. Nothing was charged.${clash}`, 'warn');
      else if (b.coverage === 'membership') toast(`${first} is booked into ${x.name}: covered by their membership.${clash}`);
      else if (b.coverage === 'credit') toast(`${first} is booked into ${x.name}: one ${b.credit_type ?? 'pack'} session used.${clash}`);
      else if (b.coverage === 'unpaid') await collectFor(b.id, `${first} is booked into ${x.name}`);
      else toast(`${first} is booked into ${x.name}.${clash}`);
    } catch (err) { toast(err.message, 'warn'); }
    afterSale();
  }

  // ----- The sale -----
  const subtotal = () => sale.cart.reduce((t, [key, q]) => t + cartItem(key).p.price_cents * q, 0) + (sale.custom?.amount_cents || 0);
  const discountCents = () => { const d = sale.discount; if (!d || !(d.value > 0)) return 0; return d.type === 'percent' ? Math.round(subtotal() * d.value / 100) : d.value; };
  const priceTotal = () => Math.max(subtotal() - discountCents(), 0);
  // The owner's card fee (settings card_fee_*) shows before the charge; the server adds the same amount to the sale.
  const feeOn = String(settings.card_fee_on ?? '').split(',').includes('counter');
  const feeCents = () => (feeOn && !['cash', 'balance'].includes(method.value) && priceTotal() > 0 ? Math.round((priceTotal() * (Number(settings.card_fee_pct) || 0)) / 100) + (Number(settings.card_fee_flat) || 0) : 0);
  const total = () => priceTotal() + feeCents();
  const itemCount = () => sale.cart.reduce((n, [, q]) => n + q, 0) + (sale.custom ? 1 : 0);
  const method = { value: remember.get('dp_method') || 'tap_to_pay' };
  const saveCard = h('input', { type: 'checkbox', checked: true });
  const receipt = { on: null, to: null };           // on: null = the default for this client; to: an address typed at the counter
  const receiptBox = h('input', { type: 'checkbox', onChange: (e) => { receipt.on = e.target.checked; drawSale(); } });
  const receiptTo = input({ type: 'email', placeholder: 'Email for the receipt', 'aria-label': 'Email for the receipt', autocomplete: 'off', onInput: (e) => { receipt.to = e.target.value.trim() || null; } });
  let editingReceipt = false;
  const cashIn = input({ type: 'number', min: '0', step: '0.01', inputmode: 'decimal', placeholder: '$', 'aria-label': 'Cash received in dollars', style: 'width:120px' });
  const changeBox = h('span', { class: 'strong' });
  cashIn.addEventListener('input', () => drawChange());
  const readerSel = select([], { 'aria-label': 'Reader' });
  const cartBox = h('div', { class: 'stack-tight' }), totalsBox = h('div', { class: 'stack-tight' }), methodBox = h('div', { class: 'stack' }), discountBox = h('div'), err = h('div', { class: 'dp-error', role: 'alert' });
  const charge = btn('Charge', () => startSale(), 'primary', { class: 'dp-btn dp-btn--primary dp-btn--block', style: 'min-height:56px;font-size:17px' });
  const progress = h('div'), lastBox = h('div');
  let cleared = null, clearedTimer;
  const salePanel = panel('Sale', {}, cartBox, discountBox, totalsBox, methodBox, err, charge);
  salePanel.id = 'pos-sale';

  function drawCart() {
    fill(cartBox, sale.cart.map(([key, q], i) => {
      const { p, name } = cartItem(key);
      return h('div', { class: 'row pos-line' }, h('span', { class: 'grow' }, name),
        h('button', { type: 'button', class: 'dp-btn dp-btn--ghost pos-qty', 'aria-label': `One fewer ${name}`, onClick: () => { if (q > 1) sale.cart[i][1]--; else sale.cart.splice(i, 1); changed(); } }, '−'),
        h('span', { style: 'min-width:24px;text-align:center', 'aria-label': `${q} of ${name}` }, q),
        h('button', { type: 'button', class: 'dp-btn dp-btn--ghost pos-qty', 'aria-label': `One more ${name}`, onClick: () => { sale.cart[i][1] = Math.min(q + 1, 99); changed(); } }, '+'),
        h('span', { style: 'min-width:72px;text-align:right' }, money(p.price_cents * q)));
    }),
    sale.custom ? h('div', { class: 'row pos-line' }, h('span', { class: 'grow' }, sale.custom.description), btn('Remove', () => { sale.custom = null; changed(); }, 'ghost'), h('span', { style: 'min-width:72px;text-align:right' }, money(sale.custom.amount_cents))) : null,
    !itemCount() ? h('p', { class: 'muted', style: 'margin:0' }, cleared ? '' : 'Tap a product to add it.') : null,
    cleared ? h('div', { class: 'row small', style: 'gap:8px' }, h('span', { class: 'grow muted' }, 'Sale cleared.'), btn('Undo', () => { Object.assign(sale, cleared); cleared = null; clearTimeout(clearedTimer); changed(); }, 'ghost')) : null,
    itemCount() ? h('div', { class: 'row' }, h('span', { class: 'grow' }), btn('Clear sale', () => {
      cleared = JSON.parse(JSON.stringify({ cart: sale.cart, custom: sale.custom, discount: sale.discount }));
      Object.assign(sale, { cart: [], custom: null, discount: null }); clearTimeout(clearedTimer); clearedTimer = setTimeout(() => { cleared = null; drawCart(); }, 10000); changed();
    }, 'ghost')) : null);
  }
  function drawDiscount() {
    if (!itemCount()) return fill(discountBox);
    // Only the owner gives discounts (unless the owner set a limit for staff).
    if (!(discountMax > 0)) return fill(discountBox, h('div', { class: 'row small muted', style: 'gap:8px' }, h('span', { class: 'grow' }, 'Discount'), h('span', null, 'Not available. Ask the owner.')));
    const d = sale.discount;
    if (!d) return fill(discountBox, h('div', { class: 'row' }, btn('Add discount', () => { sale.discount = { type: 'percent', value: 0, reason: '' }; changed(); setTimeout(() => discountBox.querySelector('input')?.focus(), 0); }, 'ghost')));
    const typeBtn = (t, label) => h('button', { type: 'button', class: 'tm-view', 'aria-pressed': d.type === t ? 'true' : 'false', onClick: () => { if (d.type !== t) { d.type = t; d.value = 0; changed(); } } }, label);
    const val = input({ type: 'number', inputmode: 'decimal', min: d.type === 'percent' ? '1' : '0.01', max: d.type === 'percent' ? String(Math.min(discountMax, 99)) : null, step: d.type === 'percent' ? '1' : '0.01',
      value: d.value ? (d.type === 'percent' ? String(d.value) : (d.value / 100).toFixed(2)) : '', 'aria-label': d.type === 'percent' ? 'Discount percent' : 'Discount in dollars', style: 'width:100px' });
    val.addEventListener('input', () => { const n = Number(val.value); d.value = d.type === 'percent' ? Math.floor(n) || 0 : Math.round(n * 100) || 0; storeSale(); drawTotals(); drawDiscountNote(); });
    const why = input({ value: d.reason ?? '', placeholder: 'Why? Like "Sibling discount"', 'aria-label': 'Reason for the discount', maxlength: '80' });
    why.addEventListener('input', () => { d.reason = why.value; storeSale(); drawDiscountNote(); });
    const note = h('p', { class: 'small', style: 'margin:0' });
    function drawDiscountNote() {
      const cents = discountCents(), sub = subtotal();
      const msg = cents >= sub ? `A discount has to leave something to pay (the sale is ${money(sub)}).`
        : role !== 'owner' && (d.type === 'percent' ? d.value > discountMax : cents * 100 > sub * discountMax) ? `You can give up to ${discountMax}% off (${money(Math.floor(sub * discountMax / 100))} here). Ask the owner for more.`
          : cents && !d.reason?.trim() ? 'Add a reason. It shows on the receipt and in the sales list.' : '';
      note.textContent = msg || (role !== 'owner' ? `You can give up to ${discountMax}% off.` : '');
      note.className = `small ${msg ? 'warn-text' : 'muted'}`;
    }
    drawDiscountNote();
    fill(discountBox, h('div', { class: 'stack-tight', style: 'border-top:1px solid var(--line-subtle);padding-top:10px' },
      h('div', { class: 'row wrap', style: 'gap:8px' }, h('span', { class: 'dp-label grow' }, 'Discount'), typeBtn('percent', '% off'), typeBtn('amount', '$ off'), btn('Remove', () => { sale.discount = null; changed(); }, 'ghost')),
      h('div', { class: 'row wrap', style: 'gap:8px' }, val, h('div', { class: 'grow', style: 'min-width:180px' }, why)), note));
  }
  function drawTotals() {
    const cents = discountCents();
    fill(totalsBox, h('div', { class: 'stack-tight', style: 'border-top:1px solid var(--line-subtle);padding-top:12px' },
      cents ? h('div', { class: 'row small muted' }, h('span', { class: 'grow' }, 'Subtotal'), h('span', null, money(subtotal()))) : null,
      cents ? h('div', { class: 'row small muted' }, h('span', { class: 'grow' }, `Discount${sale.discount.type === 'percent' ? ` ${sale.discount.value}%` : ''}`), h('span', null, signedMoney(-cents))) : null,
      feeCents() ? h('div', { class: 'row small muted' }, h('span', { class: 'grow' }, settings.card_fee_label || 'Card processing fee'), h('span', null, money(feeCents()))) : null,
      h('div', { class: 'row' }, h('span', { class: 'grow muted' }, 'Total'), h('span', { style: 'font:600 44px/1 var(--font-display)' }, money(total())))));
    charge.textContent = !total() ? 'Charge' : method.value === 'cash' ? `Record ${money(total())} cash` : method.value === 'balance' ? `Take ${money(total())} from the balance` : `Charge ${money(total())}`;
    charge.disabled = !total() || !!clash;
    drawChange(); drawBar();
  }
  function drawChange() {
    const got = Math.round(Number(cashIn.value) * 100);
    changeBox.textContent = !cashIn.value ? '' : got < total() ? `${money(total() - got)} short` : `Change: ${money(got - total())}`;
    changeBox.className = got < total() && cashIn.value ? 'strong warn-text' : 'strong';
  }
  function drawMethods() {
    const c = client(), loc = locs.data.find((l) => l.id === locSel.value);
    const here = readers.data.filter((r) => r.location_id === loc?.id);
    const keep = readerSel.value;
    fill(readerSel, here.map((r) => h('option', { value: r.id, selected: r.id === keep }, r.label)));
    const options = [
      ['tap_to_pay', 'Tap to Pay on iPhone', loc?.card_ready ? 'Client taps their card or phone on your iPhone.' : `Add an address to ${loc?.name} in setup first.`, !loc?.card_ready],
      ['reader', 'Front-desk reader', here.length ? (here.length === 1 ? `Sends the charge to ${here[0].label}.` : 'Sends the charge to the reader you choose.') : `No reader at ${loc?.name}. Register one in setup.`, !here.length],
      ['card_on_file', 'Card on file', c?.has_card ? 'Charges their saved card now.' : c ? 'No saved card for this client.' : 'Choose a client with a saved card.', !c?.has_card],
      ['cash', 'Cash', 'Record a cash payment.', false],
      // The prepaid balance (a lump sum on the family's account): only when it covers the sale, never for a deposit onto itself.
      ...(c ? [['balance', 'Prepaid balance', sale.custom?.deposit ? 'Funds are added some other way; they can\'t come from the balance.' : c.prepaid_balance ? `${money(c.prepaid_balance)} on the account${c.prepaid_balance < priceTotal() ? `: not enough for this sale (${money(priceTotal())}).` : '.'}` : 'Nothing on the account yet. Add funds below What to sell.', !!sale.custom?.deposit || !(c.prepaid_balance >= priceTotal() && priceTotal() > 0)]] : [])
    ];
    if (options.find(([k]) => k === method.value)?.[3]) method.value = options.find((o) => !o[3])[0];
    const addr = receipt.to ?? receiptAddress(c);
    const receiptOn = receipt.on ?? !!receiptAddress(c);
    receiptBox.checked = receiptOn;
    if (receipt.to && receiptTo.value !== receipt.to) receiptTo.value = receipt.to;
    fill(methodBox, h('div', { class: 'dp-label' }, 'Payment'), ...options.map(([k, label, hint, disabled]) => h('label', { class: 'row', style: `gap:10px;min-height:44px;${disabled ? 'opacity:.5' : 'cursor:pointer'}` },
      h('input', { type: 'radio', name: 'method', value: k, checked: method.value === k, disabled, onChange: () => { method.value = k; remember.set('dp_method', k); drawSale(); } }),
      h('span', { class: 'stack-tight' }, h('span', { class: 'strong' }, label), h('span', { class: 'small muted' }, hint)))),
      method.value === 'reader' && here.length > 1 ? h('div', { style: 'padding-left:28px' }, readerSel) : null,
      method.value === 'cash' ? h('div', { class: 'row wrap', style: 'gap:8px;padding-left:28px' }, h('span', { class: 'small muted' }, 'Cash received'), cashIn, changeBox) : null,
      ['tap_to_pay', 'reader'].includes(method.value) && c ? h('label', { class: 'row small', style: 'gap:10px;min-height:44px' }, saveCard, h('span', null, `Save this card with Stripe for ${firstName(c)}'s future payments: memberships on the 1st, bookings and purchases they agree to (with their OK). ${settings.business_name || 'We'} never store${settings.business_name ? 's' : ''} the card number.`)) : null,
      h('label', { class: 'row small', style: 'gap:10px;min-height:44px' }, receiptBox, h('span', { class: 'grow' }, receiptOn && addr && !editingReceipt ? `Email a receipt to ${addr}` : 'Email a receipt'),
        receiptOn && addr && !editingReceipt ? btn('Change', (e) => { e.preventDefault(); editingReceipt = true; receiptTo.value = addr; drawSale(); setTimeout(() => receiptTo.focus(), 0); }, 'ghost') : null),
      receiptOn && (!addr || editingReceipt) ? h('div', { style: 'padding-left:28px' }, receiptTo) : null);
  }
  function drawBar() {
    const n = itemCount();
    bar.hidden = !n;
    fill(bar, h('span', { class: 'grow strong' }, `${n} ${n === 1 ? 'item' : 'items'} · ${money(total())}`),
      h('a', { class: 'dp-btn dp-btn--outline', href: '#pos-sale', onClick: (e) => { e.preventDefault(); salePanel.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, 'Go to sale'));
  }
  const bar = h('div', { class: 'pos-bar', role: 'region', 'aria-label': 'Sale total' });
  function drawSale() { drawCart(); drawDiscount(); drawMethods(); drawTotals(); }
  function changed() { storeSale(); err.textContent = ''; drawClash(); drawClient(); drawProducts(); drawPlans(); drawClasses(); drawSale(); }

  async function startSale() {
    err.textContent = '';
    const c = client(), d = sale.discount && discountCents() ? sale.discount : null;
    if (d && !d.reason?.trim()) { err.textContent = 'Add a reason for the discount, or remove it.'; return; }
    const receiptOn = receipt.on ?? !!receiptAddress(c);
    const body = { location_id: locSel.value, method: method.value, client_id: sale.clientId || undefined, request_id: sale.requestId,
      items: sale.cart.map(([key, quantity]) => { const [product_id, variant_id] = key.split(':'); return { product_id, variant_id, quantity }; }), custom: sale.custom && !sale.custom.deposit ? sale.custom : undefined, deposit_cents: sale.custom?.deposit ? sale.custom.amount_cents : undefined,
      discount: d ? { type: d.type, value: d.value, reason: d.reason.trim() } : undefined,
      email_receipt: receiptOn, receipt_email: receiptOn && (editingReceipt || !receiptAddress(c)) ? (receipt.to || undefined) : undefined,
      save_card: saveCard.checked && !!sale.clientId, reader_id: method.value === 'reader' ? readerSel.value : undefined };
    await busy(charge, async () => {
      try { follow(await post('/v1/sales', body), body); }
      catch (e) {
        if (e.code) sale.requestId = newRequestId();      // the server answered: nothing was charged, so the next press is a new sale
        storeSale();
        err.textContent = e.code ? e.message : 'The connection dropped. Press Charge again: it won\'t charge twice.';
      }
    });
  }

  let timer;
  function follow(s, body) {
    clearTimeout(timer);
    if (s.status === 'succeeded' || s.status === 'refunded' || s.status === 'partially_refunded') {
      const cashBack = s.method === 'cash' && cashIn.value ? Math.round(Number(cashIn.value) * 100) - s.amount_cents : null;
      toast(`${money(s.amount_cents)} ${s.method === 'cash' ? 'cash recorded' : s.method === 'balance' ? 'taken from the prepaid balance' : 'paid'}${s.card_last4 ? ` with card ending ${s.card_last4}` : ''}.${s.deposit_cents ? ' Added to the prepaid balance.' : ''}${cashBack > 0 ? ` Give ${money(cashBack)} change.` : ''}`);
      if (s.client_id && (s.method === 'balance' || s.deposit_cents)) get(`/v1/clients/${s.client_id}`).then((fresh) => { const i = clients.data.findIndex((x) => x.id === fresh.id); if (i >= 0) clients.data[i] = fresh; drawClient(); drawMethods(); }).catch(() => {});   // the balance changed
      const keepClient = sale.clientId;
      resetSale(keepClient); Object.assign(sale, saleDraft);
      receipt.on = null; receipt.to = null; editingReceipt = false; receiptTo.value = ''; cashIn.value = '';
      fill(progress); showLast(s, body); changed(); refreshRecent(); refreshStock(); drawTakings(); return;
    }
    if (s.status !== 'pending') {
      sale.requestId = newRequestId(); storeSale();
      fill(progress, h('div', { class: 'dp-panel', style: 'border-color:var(--amber)' }, h('p', { class: 'warn-text strong' }, s.status === 'canceled' ? 'Payment canceled.' : `Payment didn't go through. ${s.failure_reason ?? ''}`), h('p', { class: 'small muted' }, 'Nothing was charged. Fix the issue and charge again.')));
      refreshRecent(); return;
    }
    const simulate = state.payments.can_simulate ? h('div', { class: 'row wrap' },
      btn('Simulate approved tap', (e) => busy(e.currentTarget, async () => follow(await post(`/v1/sales/${s.id}/simulate`, { outcome: 'approved' }), body)), 'outline'),
      btn('Simulate decline', (e) => busy(e.currentTarget, async () => follow(await post(`/v1/sales/${s.id}/simulate`, { outcome: 'declined' }), body)), 'ghost')) : null;
    fill(progress, h('div', { class: 'dp-panel', style: 'border-color:var(--green-mid)' },
      h('div', { class: 'week-title', style: 'color:var(--steel)' }, `Waiting for ${money(s.amount_cents)}`),
      h('p', { class: 'muted' }, s.method === 'reader' ? `Ask the client to tap, insert or swipe on ${s.reader_label}.` : 'Open the Diamond Protocol coach app on your iPhone. The payment is waiting there for the client to tap.'),
      simulate,
      h('div', { class: 'row' }, btn('Cancel payment', (e) => busy(e.currentTarget, async () => follow(await post(`/v1/sales/${s.id}/cancel`), body)), 'secondary'))));
    progress.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    timer = setTimeout(async () => { if (!document.body.contains(progress)) return; try { follow(await post(`/v1/sales/${s.id}/sync`), body); } catch { timer = setTimeout(() => follow(s, body), 4000); } }, 3000);
  }

  // The sale just taken: undo it (for 10 minutes, the server decides), email or print the receipt.
  let lastTimer;
  function showLast(s) {
    clearTimeout(lastTimer);
    const until = s.can_undo ? Date.now() + s.undo_seconds_left * 1000 : 0;
    const draw = () => {
      const secs = Math.max(0, Math.round((until - Date.now()) / 1000));
      fill(lastBox, h('div', { class: 'dp-panel', style: 'gap:8px' },
        h('div', { class: 'row wrap' }, h('span', { class: 'grow strong' }, `Last sale: ${s.client_name ?? 'Walk-in'} · ${money(s.amount_cents)}`), badge(s.status)),
        h('p', { class: 'small muted', style: 'margin:0' }, s.receipt_sent_at ? `Receipt emailed to ${s.receipt_email}.` : 'No receipt emailed.'),
        h('div', { class: 'row wrap' },
          secs > 0 ? btn(`Undo sale (${Math.ceil(secs / 60)} min left)`, (e) => undo(s, e.currentTarget), 'outline') : null,
          btn(s.receipt_sent_at ? 'Email receipt again' : 'Email receipt', () => saleDetails(s.id), 'ghost'),
          s.receipt_url ? h('a', { class: 'dp-btn dp-btn--ghost', href: s.receipt_url, target: '_blank', rel: 'noopener' }, 'Print receipt') : null,
          btn('Close', () => { clearTimeout(lastTimer); fill(lastBox); }, 'ghost'))));
      if (secs > 0) lastTimer = setTimeout(() => { if (document.body.contains(lastBox)) draw(); }, Math.min(secs * 1000, 30000));
    };
    // The receipt goes out a moment after the sale; show the address once it has.
    draw();
    if (!s.receipt_sent_at) setTimeout(async () => { try { const fresh = await get(`/v1/sales/${s.id}`); if (fresh.receipt_sent_at && document.body.contains(lastBox) && lastBox.childElementCount) { Object.assign(s, { receipt_sent_at: fresh.receipt_sent_at, receipt_email: fresh.receipt_email }); draw(); } } catch { /* ignore */ } }, 1200);
  }
  async function undo(s, button) {
    if (!confirm(`Undo this sale? ${money(s.amount_cents)} ${s.method === 'cash' ? 'is handed back in cash' : s.method === 'balance' ? 'goes back on the prepaid balance' : s.deposit_cents ? 'comes off the prepaid balance and goes back to the card' : 'goes back to the card'}, and any sessions and stock go back.`)) return;
    await busy(button, async () => {
      await post(`/v1/sales/${s.id}/undo`);
      toast(s.method === 'cash' ? `Sale undone. Hand back ${money(s.amount_cents)} in cash.` : s.method === 'balance' ? `Sale undone. ${money(s.amount_cents)} is back on the prepaid balance.` : `Sale undone. ${money(s.amount_cents)} goes back to the card.`);
      clearTimeout(lastTimer); fill(lastBox); document.getElementById('dialog')?.open && document.getElementById('dialog').close();
      refreshRecent(); refreshStock(); drawTakings(); clients.data = (await get('/v1/clients')).data; changed();
    });
  }

  // A sale's details: items, discount, refunds, receipt; undo, email or print the receipt, and (owners) refund.
  async function saleDetails(id) {
    const d = document.getElementById('dialog');
    let s;
    try { s = await get(`/v1/sales/${id}`); } catch (e) { return toast(e.message, 'warn'); }
    const when = new Date(s.completed_at ?? s.created_at).toLocaleString('en-US', { timeZone: tzName, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const row = (label, cents, cls = '') => h('div', { class: `row ${cls}` }, h('span', { class: 'grow' }, label), h('span', null, signedMoney(cents)));
    const email = input({ type: 'email', value: s.receipt_email ?? receiptAddress(clients.data.find((c) => c.id === s.client_id)) ?? '', placeholder: 'Email address', 'aria-label': 'Email the receipt to' });
    const paid = ['succeeded', 'partially_refunded', 'refunded'].includes(s.status);
    const left = s.amount_cents - s.refunded_cents;
    const refundAmt = input({ type: 'number', min: '0.01', max: (left / 100).toFixed(2), step: '0.01', inputmode: 'decimal', value: (left / 100).toFixed(2), 'aria-label': 'Refund amount in dollars', style: 'width:120px' });
    const refundWhy = input({ placeholder: 'Reason (optional)', 'aria-label': 'Reason for the refund', maxlength: '120' });
    fill(d, h('div', { class: 'stack' },
      h('div', { class: 'row' }, h('h2', { class: 'week-title grow', style: 'color:var(--steel);margin:0' }, `${s.client_name ?? 'Walk-in'} · ${money(s.amount_cents)}`), badge(s.status)),
      h('p', { class: 'small muted', style: 'margin:0' }, [when, s.location_name, `${s.method_label}${s.card_last4 ? ` ••${s.card_last4}` : ''}`, s.created_by_name ? `Taken by ${s.created_by_name}` : null].filter(Boolean).join(' · ')),
      h('div', { class: 'stack-tight' },
        s.items.map((i) => row(`${i.name}${i.quantity > 1 ? ` × ${i.quantity}` : ''}`, i.unit_price_cents * i.quantity)),
        s.discount_cents ? [row('Subtotal', s.subtotal_cents, 'small muted'), row(`Discount (${s.discount_reason})`, -s.discount_cents, 'small muted')] : null,
        s.fee_cents ? row(s.fee_label || 'Card processing fee', s.fee_cents, 'small muted') : null,
        h('div', { class: 'row strong', style: 'border-top:1px solid var(--line-subtle);padding-top:8px' }, h('span', { class: 'grow' }, 'Paid'), h('span', null, money(s.amount_cents))),
        s.refunds.map((r) => row(`${r.fee ? 'Card fee given back' : r.kind === 'undo' ? 'Undone' : 'Refunded'} ${new Date(r.created_at).toLocaleDateString('en-US', { timeZone: tzName, month: 'short', day: 'numeric' })}${r.by_name ? ` by ${r.by_name}` : ''}${r.reason && r.kind !== 'undo' ? ` · ${r.reason}` : ''}`, -r.amount_cents, 'small muted'))),
      s.status === 'failed' && s.failure_reason ? h('p', { class: 'warn-text', style: 'margin:0' }, s.failure_reason) : null,
      paid ? h('div', { class: 'stack-tight' }, h('div', { class: 'dp-label' }, 'Receipt'),
        h('p', { class: 'small muted', style: 'margin:0' }, s.receipt_sent_at ? `Emailed to ${s.receipt_email} ${ago(s.receipt_sent_at).toLowerCase()}.` : 'Not emailed yet.'),
        h('form', { class: 'row wrap', style: 'gap:8px', onSubmit: (e) => { e.preventDefault(); busy(e.submitter, async () => { const r = await post(`/v1/sales/${s.id}/receipt`, { email: email.value.trim() || undefined }); toast(`Receipt sent to ${r.receipt_to}.`); d.close(); refreshRecent(); }); } },
          h('div', { class: 'grow', style: 'min-width:200px' }, email), btn(s.receipt_sent_at ? 'Email again' : 'Email receipt', null, 'secondary', { type: 'submit' }),
          s.receipt_url ? h('a', { class: 'dp-btn dp-btn--ghost', href: s.receipt_url, target: '_blank', rel: 'noopener' }, 'Print') : null)) : null,
      s.can_undo ? h('div', { class: 'row wrap' }, btn('Undo sale', (e) => undo(s, e.currentTarget), 'outline'), h('span', { class: 'small muted' }, `For ${Math.ceil(s.undo_seconds_left / 60)} more min, because you took it.`)) : null,
      isOwner() && ['succeeded', 'partially_refunded'].includes(s.status) ? h('form', { class: 'stack-tight', style: 'border-top:1px solid var(--line-subtle);padding-top:12px', onSubmit: (e) => { e.preventDefault();
        const cents = Math.round(Number(refundAmt.value) * 100);
        if (!(cents > 0) || cents > left) return toast(`Enter an amount from $0.01 to ${money(left)}.`, 'warn');
        if (!confirm(`Refund ${money(cents)}${s.method === 'cash' ? ' in cash' : s.method === 'balance' ? ' back on to the prepaid balance' : s.deposit_cents ? ' to the card (it comes off the prepaid balance)' : ' to the card'}?${cents === left ? ' Unused sessions from a pack come off, and gear goes back on the shelf.' : ''}`)) return;
        busy(e.submitter, async () => { await post(`/v1/sales/${s.id}/refund`, { amount_cents: cents, reason: refundWhy.value.trim() || undefined }); toast(`${money(cents)} refunded.${s.method === 'cash' ? ' Hand back the cash.' : ''}`); d.close(); refreshRecent(); refreshStock(); drawTakings(); });
      } }, h('div', { class: 'dp-label' }, 'Refund'),
        h('div', { class: 'row wrap', style: 'gap:8px' }, refundAmt, h('div', { class: 'grow', style: 'min-width:180px' }, refundWhy), btn('Refund', null, 'secondary', { type: 'submit' })),
        h('span', { class: 'small muted' }, `Up to ${money(left)}.`)) : null,
      s.status === 'pending' ? h('div', { class: 'row' }, btn('Check payment', (e) => busy(e.currentTarget, async () => { const x = await post(`/v1/sales/${s.id}/sync`); d.close(); toast(`Status: ${x.status === 'pending' ? 'still waiting' : x.status}.`); refreshRecent(); }), 'secondary')) : null,
      h('div', { class: 'row' }, btn('Close', () => d.close(), 'ghost'))));
    d.addEventListener('close', () => fill(d), { once: true });
    d.showModal();
  }

  // ----- Today's takings (owners and front desk) -----
  const takingsBox = h('div');
  const takingsScope = { value: remember.get('dp_takings_scope') || 'here' };
  async function drawTakings() {
    if (!seesTakings) return;
    let t;
    try { t = await get(`/v1/sales/takings${takingsScope.value === 'here' ? `?location_id=${encodeURIComponent(locSel.value)}` : ''}`); } catch (e) { return fill(takingsBox, panel('Today', {}, h('p', { class: 'warn-text' }, e.message))); }
    const scopeBtn = (v, label) => h('button', { type: 'button', class: 'tm-view', 'aria-pressed': takingsScope.value === v ? 'true' : 'false', onClick: () => { takingsScope.value = v; remember.set('dp_takings_scope', v); drawTakings(); } }, label);
    const tile = (label, cents, detail) => h('div', { class: 'pulse-tile' }, h('span', { class: 'pulse-label' }, label), h('span', { class: 'pulse-value' }, signedMoney(cents || 0)), detail ? h('span', { class: 'pulse-detail' }, detail) : null);
    const cash = t.by_method.find((m) => m.method === 'cash');
    fill(takingsBox, panel('Today', { subtitle: `${t.location_name ?? 'All locations'} · since midnight · refunds count on the day they're made`, action: h('div', { class: 'row', style: 'gap:6px' }, scopeBtn('here', 'This location'), scopeBtn('all', 'All locations')) },
      h('div', { class: 'pulse' },
        tile('Net', t.net_cents, `${t.sales} ${t.sales === 1 ? 'sale' : 'sales'}`),
        tile('Cash to count', t.cash_cents, cash.refunds ? `${money(cash.taken_cents)} in, ${money(cash.refunded_cents)} handed back` : `${cash.sales} cash ${cash.sales === 1 ? 'sale' : 'sales'}`),
        tile('Cards', t.card_cents),
        tile('Refunds', -t.refunded_cents, `${t.refunds} ${t.refunds === 1 ? 'refund' : 'refunds'}`),
        tile('Discounts', -t.discount_cents, `${t.discounted_sales} ${t.discounted_sales === 1 ? 'sale' : 'sales'}`),
        t.online_cents ? tile('Online', t.online_cents, 'Pay links and the store') : null),
      h('details', null, h('summary', { class: 'small', style: 'cursor:pointer;min-height:32px' }, 'By payment method'),
        h('div', { class: 'stack-tight' }, t.by_method.map((m) => h('div', { class: 'row small' }, h('span', { class: 'grow' }, `${m.label} · ${m.sales} ${m.sales === 1 ? 'sale' : 'sales'}${m.refunds ? `, ${m.refunds} ${m.refunds === 1 ? 'refund' : 'refunds'}` : ''}`), h('span', { class: 'strong' }, signedMoney(m.net_cents))))))));
  }

  // ----- Recent sales -----
  const recent = h('div', { class: 'stack-tight' });
  const recentQ = { days: 1, q: '', location: '' };
  const recentSearch = input({ type: 'search', placeholder: 'Client or item', 'aria-label': 'Search sales', style: 'max-width:240px' });
  let searchTimer;
  recentSearch.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { recentQ.q = recentSearch.value.trim(); refreshRecent(); }, 250); });
  const recentLoc = select([['', 'All locations'], ...locs.data.map((l) => [l.id, l.name])], { 'aria-label': 'Location of sales' });
  recentLoc.addEventListener('change', () => { recentQ.location = recentLoc.value; refreshRecent(); });
  const dayChips = h('div', { class: 'row tm-views' });
  const drawChips = () => fill(dayChips, [[1, 'Today'], [7, '7 days'], [30, '30 days']].map(([n, label]) => h('button', { type: 'button', class: 'tm-view', 'aria-pressed': recentQ.days === n ? 'true' : 'false', onClick: () => { recentQ.days = n; drawChips(); refreshRecent(); } }, label)));
  async function refreshRecent() {
    try {
      const qs = new URLSearchParams({ days: String(recentQ.days), ...(recentQ.q ? { q: recentQ.q } : {}), ...(recentQ.location ? { location_id: recentQ.location } : {}) });
      drawRecent((await get(`/v1/sales?${qs}`)).data);
    } catch (e) { fill(recent, h('p', { class: 'warn-text' }, e.message), btn('Try again', () => refreshRecent(), 'ghost')); }
  }
  function drawRecent(data) {
    const span = recentQ.days === 1 ? 'today' : `in the last ${recentQ.days} days`;
    fill(recent, data.length ? data.map((x) => h('div', { class: 'list-item pos-sale-row' },
      h('button', { type: 'button', class: 'grow stack-tight pos-sale-open', onClick: () => saleDetails(x.id) },
        h('span', { class: 'strong' }, `${x.client_name ?? 'Walk-in'} · ${money(x.amount_cents)}`),
        h('span', { class: 'small muted' }, `${x.description ?? ''}${x.discount_cents ? ` · ${money(x.discount_cents)} off` : ''} · ${x.location_name} · ${x.method_label}${x.card_last4 ? ` ••${x.card_last4}` : ''} · ${ago(x.created_at)}${role !== 'coach' && x.created_by_name ? ` · ${x.created_by_name}` : ''}`),
        x.status === 'failed' && x.failure_reason ? h('span', { class: 'small warn-text' }, x.failure_reason) : null,
        x.refunded_cents && x.status === 'partially_refunded' ? h('span', { class: 'small muted' }, `${money(x.refunded_cents)} refunded`) : null),
      badge(x.status),
      x.can_undo ? btn('Undo', (e) => undo(x, e.currentTarget), 'ghost') : null))
      : h('p', { class: 'muted' }, recentQ.q ? `No sales ${span} match "${recentQ.q}".` : `No sales ${span}${role === 'coach' ? ' that you took' : ''}.`));
  }

  fill(main,
    header('Point of sale', 'Take payments at the facility, in the park and at clients\' homes.', h('div', { class: 'row wrap' }, prods.data.some((p) => p.track_stock) ? h('a', { class: 'dp-btn dp-btn--ghost', href: '#/sell/inventory' }, 'Inventory') : null, setupLink())),
    clashBox,
    h('div', { class: 'split' },
      h('div', { class: 'stack', style: 'gap:24px' },
        panel(null, {}, h('div', { class: 'form-grid' }, field('Where', locSel), h('div', { class: 'dp-field' }, h('span', { class: 'dp-label' }, 'Who'), clientBox))),
        panel('What to sell', { subtitle: 'Everything you can charge for, in one list. Tap a membership to charge the card on file; tap anything else to add it to the sale.', action: prods.data.length > 8 ? prodSearch : null },
          planList.length ? h('div', { class: 'stack-tight pos-group' }, h('div', { class: 'dp-label' }, 'Monthly memberships'), skipRow, planGrid, memberBox) : null,
          classBox, productGrid, sizeBox,
          h('div', { class: 'stack-tight pos-group' }, h('div', { class: 'dp-label' }, 'Custom amount'), customForm),
          h('div', { class: 'stack-tight pos-group' }, h('div', { class: 'dp-label' }, 'Prepaid balance'), fundsForm))),
      h('div', { class: 'stack pos-side', style: 'gap:24px' }, progress, lastBox, salePanel)),
    seesTakings ? takingsBox : null,
    panel('Recent sales', { subtitle: role === 'coach' ? 'Sales you took. Tap one for details and the receipt.' : 'Tap a sale for details, the receipt and refunds.', action: h('div', { class: 'row wrap', style: 'gap:8px' }, dayChips, recentSearch, recentLoc) }, recent),
    bar);
  drawChips(); changed(); refreshRecent(); drawTakings();
}

// ---------- Inventory ----------
const MOVE_TEXT = { sale: 'Sold', refund: 'Refunded, back on the shelf', received: 'Delivery', count: 'Shelf count', adjust: 'Adjusted' };
async function viewInventory(main) {
  const [inv, prods] = await Promise.all([get('/v1/inventory'), get('/v1/products')]);
  const manage = state.user.role !== 'front_desk';
  const ask = (text, fallback = '') => { const a = prompt(text, fallback); if (a === null || a.trim() === '') return null; return a.trim(); };
  const move = (p, x, reason) => (e) => {
    const label = x ? `${p.name} (${x.name})` : p.name;
    const a = ask({ received: `How many ${label} arrived?`, count: `How many ${label} are on the shelf right now?`, adjust: `Add or take off how many ${label}? Use a minus for fewer, like -1.` }[reason]);
    if (a === null) return;
    const note = reason === 'adjust' ? prompt('Why? (Optional, like "Damaged" or "Gave to a coach")') ?? '' : '';
    busy(e.currentTarget, async () => {
      try { const r = await post(`/v1/products/${p.id}/stock`, { reason, variant_id: x?.id, quantity: Number(a), note: note || undefined }); toast(`${label}: ${r.on_hand} on hand.`); render(); }
      catch (err) { toast(err.message, 'warn'); }
    });
  };
  const count = (n, low) => h('span', { class: `dp-badge dp-badge--${n <= 0 || low ? 'warn' : 'good'}`, style: 'min-width:56px;text-align:center' }, n <= 0 ? (n < 0 ? `${n} (recount)` : 'Out') : `${n}`);
  const history = (p) => {
    const box = h('div', { class: 'stack-tight' });
    return h('details', { onToggle: async (e) => { if (!e.target.open || box.childElementCount) return; const { data } = await get(`/v1/products/${p.id}/stock`);
      fill(box, ...(data.length ? data.map((m) => h('div', { class: 'row small', style: 'gap:10px' }, h('span', { class: 'muted', style: 'width:92px;flex-shrink:0' }, ago(m.created_at)), h('span', { class: 'grow' }, `${MOVE_TEXT[m.reason]}${m.size ? ` · ${m.size}` : ''}${m.note ? ` · ${m.note}` : ''}${m.created_by ? ` · ${m.created_by}` : ''}`), h('span', { class: 'strong', style: 'min-width:40px;text-align:right' }, m.delta > 0 ? `+${m.delta}` : `${m.delta}`)))
        : [h('p', { class: 'small muted' }, 'No changes yet.')])); } },
    h('summary', { class: 'small', style: 'cursor:pointer;min-height:32px' }, 'Recent changes'), box);
  };
  const cards = inv.data.map((p) => {
    const sizes = p.variants.filter((x) => x.active);
    const rows = sizes.length ? sizes.map((x) => h('div', { class: 'list-item', style: 'flex-wrap:wrap' }, h('span', { class: 'grow strong', style: 'flex:1 1 110px' }, x.name, x.sku ? h('span', { class: 'small muted' }, ` · ${x.sku}`) : null), count(x.on_hand, x.low),
      btn('Delivery', move(p, x, 'received'), 'outline'), btn('Count', move(p, x, 'count'), 'ghost'), btn('Adjust', move(p, x, 'adjust'), 'ghost'),
      manage ? btn('Stop selling', (e) => { if (confirm(`Stop selling ${p.name} in ${x.name}?`)) busy(e.currentTarget, async () => { await patch(`/v1/products/${p.id}/variants/${x.id}`, { active: false }); render(); }); }, 'ghost') : null))
      : [h('div', { class: 'list-item', style: 'flex-wrap:wrap' }, h('span', { class: 'grow strong' }, 'On hand'), count(p.on_hand, p.low), btn('Delivery', move(p, null, 'received'), 'outline'), btn('Count', move(p, null, 'count'), 'ghost'), btn('Adjust', move(p, null, 'adjust'), 'ghost'))];
    const sizeName = input({ placeholder: 'Like M or Youth L', 'aria-label': `New size for ${p.name}`, style: 'max-width:180px' });
    return panel(p.name, { subtitle: `${p.on_hand} on hand${sizes.length ? ` across ${sizes.length} sizes` : ''} · ${p.low_stock_at == null ? 'No low-stock warning' : `Warns at ${p.low_stock_at} or fewer${sizes.length ? ' in a size' : ''}`}` },
      ...rows,
      p.unsized_on_hand ? h('p', { class: 'small muted' }, `${p.unsized_on_hand} counted before sizes were added. Count each size to set the real numbers.`) : null,
      manage ? h('form', { class: 'row wrap', style: 'gap:8px;border-top:1px solid var(--line-subtle);padding-top:12px', onSubmit: (e) => { e.preventDefault(); busy(e.submitter, async () => {
        try { await post(`/v1/products/${p.id}/variants`, { name: sizeName.value }); toast(`${sizeName.value} added. Record a delivery or count to set how many you have.`); render(); } catch (err) { toast(err.message, 'warn'); }
      }); } }, sizeName, btn('Add size', null, 'secondary', { type: 'submit' }),
        h('span', { class: 'grow' }),
        btn('Low-stock warning', (e) => { const a = prompt(`Warn on Today when ${p.name}${sizes.length ? ' in any size' : ''} is down to how many? Leave blank to turn it off.`, p.low_stock_at ?? ''); if (a === null) return; busy(e.currentTarget, async () => { try { await patch(`/v1/products/${p.id}`, { low_stock_at: a.trim() === '' ? null : Number(a) }); render(); } catch (err) { toast(err.message, 'warn'); } }); }, 'ghost'),
        btn('Stop counting', (e) => { if (confirm(`Stop counting stock for ${p.name}? Its history is kept.`)) busy(e.currentTarget, async () => { await patch(`/v1/products/${p.id}`, { track_stock: false }); render(); }); }, 'ghost')) : null,
      history(p));
  });
  const untracked = prods.data.filter((p) => !p.track_stock && ['gear', 'other'].includes(p.kind));
  const pick = select(untracked.map((p) => [p.id, p.name]), { 'aria-label': 'Product to count' });
  const startPanel = manage && untracked.length ? panel('Count another product', { subtitle: 'For gear you keep on a shelf. Sessions and packs don\'t need counting.' },
    h('div', { class: 'row wrap', style: 'gap:8px' }, pick, btn('Start counting', (e) => busy(e.currentTarget, async () => { await patch(`/v1/products/${pick.value}`, { track_stock: true, low_stock_at: 2 }); toast('Now add its sizes (if any) and record what\'s on the shelf.'); render(); }), 'secondary'))) : null;
  fill(main, header('Inventory', inv.low.length ? `${inv.low.length} running low: ${inv.low.map((x) => x.name).join(', ')}.` : 'What\'s on the shelf. Sales take stock out and full refunds put it back.', h('a', { class: 'dp-btn dp-btn--secondary', href: '#/sell' }, 'Back to point of sale')),
    ...(cards.length ? cards : [h('div', { class: 'empty' }, h('p', null, manage ? 'Nothing is counted yet. Choose a product below to start.' : 'Nothing is counted yet. Ask the owner to turn on stock counting for gear.'))]),
    startPanel);
}

// Setup forms open in the shared dialog. onSave returns a toast message; errors stay in the dialog to fix.
// Settings: fill a legal text box from the drafted wording (GET /v1/legal/drafts, owner). The owner reads it and saves.
// Owner's ask: every box filled from the drafts in one click (the owner still presses Save on each panel).
async function fillAllDrafts(e, boxes) {
  const filled = Object.values(boxes).some((b) => b.value.trim() && !b.value.trim().startsWith('['));
  if (filled && !confirm('Replace the wording in every box with the drafts? Nothing is saved until you press Save on each panel.')) return;
  await busy(e.currentTarget, async () => {
    const d = await get('/v1/legal/drafts');
    for (const [kind, box] of Object.entries(boxes)) { box.value = d[kind]; box.dispatchEvent(new Event('input')); }
    toast('All four boxes are filled. Press Save on the Policies panel and on the terms, privacy and media release panel.');
  });
}
async function useDraft(e, kind, box) {
  if (box.value.trim() && !box.value.trim().startsWith('[') && !confirm('Replace the wording in this box with the draft? Nothing is saved until you press Save.')) return;
  await busy(e.currentTarget, async () => {
    const d = await get('/v1/legal/drafts');
    box.value = d[kind];
    box.dispatchEvent(new Event('input'));
    toast('Draft filled in. Read it, change what the lawyer tells you to, then Save.');
  });
}
// The owner adds a profile tag to one client or takes it off, whatever the tag's dates (profiletags.js setClientTag).
async function clientTagsDialog(c) {
  const { data: tags } = await get('/v1/profile-tags');
  if (!tags.length) { toast('No tags yet. Make one in Settings → Profile tags.', 'warn'); location.hash = '#/settings?tab=tags'; return; }
  const had = new Map((c.tags ?? []).map((t) => [t.id, t]));
  const boxes = tags.map((t) => ({ t, box: h('input', { type: 'checkbox', checked: had.has(t.id) }) }));
  const first = c.name.split(' ')[0];
  setupDialog(`Tags for ${c.name}`, boxes.map(({ t, box }) => h('label', { class: 'row', style: 'gap:10px;min-height:44px;align-items:center' }, box, tagChip(t),
    h('span', { class: 'small muted' }, had.get(t.id)?.how === 'hand' ? 'added by hand' : had.has(t.id) ? 'joined in its dates' : t.ends_on ? `${dayText(t.starts_on)} to ${dayText(t.ends_on)}` : `from ${dayText(t.starts_on)}`))),
  'Save', async () => {
    const changed = boxes.filter(({ t, box }) => box.checked !== had.has(t.id));
    for (const { t, box } of changed) await post(`/v1/clients/${c.id}/tags`, { tag_id: t.id, on: box.checked });
    return changed.length ? `Tags saved for ${first}.` : null;
  }, `A tag goes on everyone who joined in its dates. Tick or untick to change it for ${first} alone.`);
}
function setupDialog(title, fields, saveLabel, onSave, note) {
  const d = document.getElementById('dialog');
  const err = h('div', { class: 'dp-error', role: 'alert' });
  fill(d, h('form', { class: 'stack', onSubmit: (e) => { e.preventDefault(); err.textContent = ''; busy(e.submitter, async () => {
    try { const msg = await onSave(); d.close(); if (msg) toast(msg); render(); } catch (x) { err.textContent = x.message; }
  }); } },
    h('h2', { class: 'week-title', style: 'color:var(--steel);margin:0' }, title), note ? h('p', { class: 'small muted', style: 'margin:0' }, note) : null,
    ...fields, err,
    h('div', { class: 'row wrap' }, btn(saveLabel, null, 'primary', { type: 'submit' }), btn('Cancel', () => d.close(), 'ghost'))));
  d.addEventListener('close', () => fill(d), { once: true });
  d.showModal();
  setTimeout(() => d.querySelector('input,select')?.focus(), 0);
}
// Change a membership's plan (owner): start now, at the end of this membership, or now with the price difference charged
// (billing.js changePlan). m: { client_id, client_name, plan_id, status, current_period_end, pending_plan_id, pending_plan_name }.
// What starting a plan charges and when it renews, from GET /v1/plans/:id/quote (owner decision: a membership started
// mid-month pays the days left in the month, then the full price on the 1st; the anniversary setting keeps a month from the start day).
const longDay = (ymd) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
function quoteText(q) {
  const lock = q.price_lock ? (q.price_lock.new ? ` ${q.price_lock.tag_name ?? 'Locked'} price: ${money(q.price_lock.price_cents)} a month locks for as long as the membership stays active.` : ` Locked price${q.plan_price_cents > q.monthly_cents ? ` (new members pay ${money(q.plan_price_cents)})` : ''}.`) : '';
  return `${quoteMoney(q)}${lock} ${q.sessions_per_month ? `Covers ${q.sessions_per_month} group classes a month; each check-in uses one.` : 'Covers unlimited group classes.'}`;
}
function quoteMoney(q) {
  const fee = q.fee_cents ? ` (includes a ${money(q.fee_cents)} card fee)` : '';
  const monthly = `${money(q.monthly_cents + (q.monthly_fee_cents || 0))} ${q.cycle === 'first' ? 'on the 1st of every month' : 'every month'}`;
  if (q.trial_days) return `Free for ${q.trial_days} day${q.trial_days === 1 ? '' : 's'}. From ${longDay(q.next_charge_on)}, ${q.cycle === 'first' ? `the days left in that month are charged, then ${monthly}` : monthly}.`;
  if (q.cycle !== 'first') return `${money(q.charge_now_cents)} today${fee}, then ${monthly} from ${longDay(q.next_charge_on)}.`;
  if (!q.charge_now_cents) return `Nothing today: only ${q.days} day${q.days === 1 ? '' : 's'} left in this month. Then ${monthly} from ${longDay(q.next_charge_on)}.`;
  return q.prorated ? `${money(q.charge_now_cents)} today for the ${q.days} days left in this month (${q.days} of ${q.days_in_month}, ${longDay(q.period_start)} to ${longDay(q.next_charge_on)})${fee}, then ${monthly} from ${longDay(q.next_charge_on)}.`
    : `${money(q.charge_now_cents)} today for the whole month${fee}, then ${monthly} from ${longDay(q.next_charge_on)}.`;
}
// The toast after a membership starts: what was charged, or why it wasn't.
function startedText(first, planName, sub) {
  const c = sub.first_charge;
  if (!c) return `${first} is on ${planName}. The free trial ends ${date(sub.trial_ends_at)}; the card is charged then.`;
  if (c.status === 'paid') return `${first} is on ${planName}. ${c.amount_cents ? `Charged ${money(c.amount_cents)}` : 'Nothing charged'} for ${c.prorated ? 'the rest of this month' : 'this month'}. Next charge ${date(sub.current_period_end)}.`;
  return `${first} is on ${planName}, but the ${money(c.amount_cents)} charge didn't go through${c.error ? `: ${c.error}` : '.'} Retry it from Billing or fix the card.`;
}
// A plan with a free trial can still be started paid today (owner's ask): the "Charge now" tick re-quotes the prorated amount.
function skipTrialTick(plan, onChange) {
  if (!plan.trial_days) return null;
  const on = h('input', { type: 'checkbox' });
  on.addEventListener('change', () => onChange(on.checked));
  const el = h('label', { class: 'row small', style: 'gap:8px;min-height:44px' }, on, h('span', null, `Charge now instead of the ${plan.trial_days}-day free trial (prorated for the days left in this month)`));
  return { el, value: () => on.checked };
}
function startMembershipDialog(clientId, clientName, plan, card) {
  const first = clientName.split(' ')[0];
  const line = h('p', { style: 'margin:0' }, 'Working out the first charge…');
  const requote = (skip) => get(`/v1/plans/${plan.id}/quote?client_id=${encodeURIComponent(clientId)}${skip ? '&skip_trial=true' : ''}`).then((q) => { line.textContent = quoteText(q); }).catch((e) => { line.textContent = e.message; });
  const skip = skipTrialTick(plan, requote);
  requote(false);
  setupDialog(`Start ${plan.name} for ${first}`, [line, skip?.el,
    h('p', { class: 'small muted', style: 'margin:0' }, card?.on_file ? `Charged to the ${(card.brand || 'card').replace(/^./, (x) => x.toUpperCase())} ending ${card.last4 ?? ''} on file.` : 'There is no card on file: add one first.')],
    'Start membership', async () => {
      const sub = await post(`/v1/clients/${clientId}/subscription`, { plan_id: plan.id, skip_trial: !!skip?.value() });
      const text = startedText(first, plan.name, sub);
      if (sub.first_charge && sub.first_charge.status !== 'paid') { toast(text, 'warn'); return null; }
      return text;
    });
}
// Locked prices (version 97, pricelocks.js; the owner's): the member's live locks with End, and Lock a price by hand.
function lockedPrices(c, plans) {
  const live = (c.price_locks ?? []).filter((l) => !l.ended_at);
  const end = (l) => (e) => { if (confirm(`End ${c.name.split(' ')[0]}'s locked price of ${money(l.price_cents)} on ${l.plan_name}? The next charge on it is at the plan's price.`)) busy(e.currentTarget, async () => { await del(`/v1/clients/${c.id}/price-locks/${l.id}`); toast('Lock ended.'); render(); }); };
  return h('div', { class: 'stack-tight' },
    ...live.map((l) => h('div', { class: 'list-item small', style: 'gap:8px' },
      h('span', { class: 'grow' }, `${l.plan_name} locked at ${money(l.price_cents)}/mo${l.tag_name ? ` (${l.tag_name})` : ''} since ${date(l.created_at)}${l.plan_price_cents > l.price_cents ? ` · now ${money(l.plan_price_cents)}` : ''}`),
      btn('End lock', end(l), 'ghost', { 'aria-label': `End the lock on ${l.plan_name}` }))),
    h('div', { class: 'row wrap' }, btn(live.length ? 'Lock another price' : 'Lock a price', () => lockPriceDialog(c, plans), 'ghost')));
}
function lockPriceDialog(c, plans) {
  const choices = plans.filter((p) => p.active);
  if (!choices.length) return toast('Add a plan under Billing → Plans first.', 'warn');
  const plan = select(choices.map((p) => [p.id, `${p.name} (${money(p.price_cents)}/mo)`]), { value: c.subscription?.plan_id && choices.some((p) => p.id === c.subscription.plan_id) ? c.subscription.plan_id : choices[0].id });
  const price = dollarsIn(choices.find((p) => p.id === plan.value)?.price_cents, { min: '0', required: true });
  plan.addEventListener('change', () => { price.value = ((choices.find((p) => p.id === plan.value)?.price_cents ?? 0) / 100).toFixed(2); });
  setupDialog(`Lock a price for ${c.name.split(' ')[0]}`, [field('Plan', plan), field('Locked monthly price', price, 'Charged on this plan for as long as the membership stays active, unless the plan costs less. Replaces a lock already on it.')], 'Lock price', async () => {
    await post(`/v1/clients/${c.id}/price-locks`, { plan_id: plan.value, price_cents: Math.round(Number(price.value) * 100) });
    return `Price locked at ${money(Math.round(Number(price.value) * 100))}/mo.`;
  });
}
function changePlanDialog(m, plans) {
  const first = m.client_name.split(' ')[0];
  const choices = plans.filter((p) => p.active && p.id !== m.plan_id);
  if (!choices.length) return toast('There is no other plan to move to. Add one under Billing → Plans.', 'warn');
  const plan = select(choices.map((p) => [p.id, `${p.name} (${money(p.price_cents)}/mo)`]), { value: m.pending_plan_id && choices.some((p) => p.id === m.pending_plan_id) ? m.pending_plan_id : choices[0].id });
  const ends = m.status === 'trialing' ? 'when the free trial ends' : `at the renewal on ${date(m.current_period_end)}`;
  const when = select([['now', 'Start now'], ['renewal', `Wait until the end of this membership (${ends})`], ...(m.status === 'active' ? [['difference', 'Start now and charge the difference now']] : [])], { value: 'now' });
  // The server works out the exact difference (what was already paid this month counts); this is the monthly gap.
  const cur = plans.find((p) => p.id === m.plan_id) ?? { name: m.plan_name, price_cents: m.price_cents };   // a retired plan still has its price
  const note = h('p', { class: 'small muted', style: 'margin:0' });
  const explain = () => {
    const p = choices.find((x) => x.id === plan.value), diff = p && cur ? p.price_cents - cur.price_cents : 0;
    note.textContent = when.value === 'now' ? `${first} moves to ${p.name} today. Nothing is charged now; the next renewal charges ${money(p.price_cents)}.`
      : when.value === 'renewal' ? `${first} stays on ${cur?.name ?? 'the current plan'} until ${m.status === 'trialing' ? 'the trial ends' : date(m.current_period_end)}, then moves to ${p.name} and is charged ${money(p.price_cents)}.`
      : diff > 0 ? `${first} moves to ${p.name} today, and the card on file is charged the difference for the days left in this paid month (up to ${money(diff)}, less anything already paid toward them). The renewal on ${date(m.current_period_end)} charges ${money(p.price_cents)}.`
      : `${p.name} costs the same or less, so nothing is charged now. ${first} moves today; the renewal charges ${money(p.price_cents)}.`;
  };
  plan.addEventListener('change', explain); when.addEventListener('change', explain); explain();
  // A member with a locked price (version 97): the lock ends with the move unless kept for their return (the in-season drop).
  const keep = h('input', { type: 'checkbox' });
  const keepRow = m.locked_price_cents != null ? h('label', { class: 'row small', style: 'gap:8px;min-height:44px' }, keep,
    h('span', null, `Keep the locked ${money(m.locked_price_cents)} on ${cur?.name ?? 'this plan'} for when ${first} comes back `, h('span', { class: 'muted' }, '(the in-season drop). Otherwise the lock ends with the move.'))) : null;
  setupDialog(`Change ${first}'s plan`, [field('New plan', plan), field('When', when), note, keepRow,
    m.pending_plan_name ? h('p', { class: 'small', style: 'margin:0' }, `Waiting now: moves to ${m.pending_plan_name} at the renewal. Any change here replaces it.`) : null], 'Change plan', async () => {
    const out = await post(`/v1/clients/${m.client_id}/subscription/plan`, { plan_id: plan.value, when: when.value, keep_lock: keep.checked });
    const name = choices.find((p) => p.id === plan.value)?.name;
    const c = out.change?.charged;
    if (when.value === 'renewal') return `${first} moves to ${name} at the renewal.`;
    if (c && c.status !== 'paid') { toast(`${first} is on ${name} now, but the ${money(c.amount_cents)} difference didn't go through${c.error ? ` (${c.error})` : ''}. Retry it from Billing; it doesn't make the membership past due.`, 'warn'); return null; }
    return c ? `${first} is on ${name} now. Charged ${money(c.amount_cents)} for the rest of this month.` : when.value === 'difference' ? `${first} is on ${name} now. Nothing more to charge for this month.` : `${first} is on ${name} now.`;
  });
}
const cancelPlanChange = (m) => (e) => { if (confirm(`Cancel ${m.client_name.split(' ')[0]}'s move to ${m.pending_plan_name}? They stay on their current plan.`)) busy(e.currentTarget, async () => { await del(`/v1/clients/${m.client_id}/subscription/pending-plan`); toast('Plan change canceled.'); render(); }); };
const dollarsIn = (cents, attrs = {}) => input({ type: 'number', min: '0', step: '0.01', inputmode: 'decimal', value: cents == null ? '' : (cents / 100).toFixed(2), ...attrs });
const toCents = (el) => (el.value.trim() === '' ? NaN : Math.round(Number(el.value) * 100));
const LOCATION_KIND = { facility: 'Facility', mobile: 'Mobile (clients\' homes)', park: 'Park', client_home: 'Client home', other: 'Other' };
const PRODUCT_KIND = [['session', 'Single session'], ['pack', 'Session pack'], ['gear', 'Gear'], ['other', 'Other']];

function locationForm(l) {
  const f = { name: input({ value: l?.name ?? '', maxlength: '80' }), kind: select(Object.entries(LOCATION_KIND), { value: l?.kind ?? 'facility' }), line1: input({ autocomplete: 'address-line1', value: l?.address_line1 ?? '' }), city: input({ autocomplete: 'address-level2', value: l?.city ?? '' }), state: input({ autocomplete: 'address-level1', maxlength: '2', placeholder: 'TX', value: l?.state ?? '' }), zip: input({ autocomplete: 'postal-code', inputmode: 'numeric', value: l?.postal_code ?? '' }) };
  setupDialog(l ? `Edit ${l.name}` : 'Add a location', [
    h('div', { class: 'form-grid' }, field('Location name', f.name), field('Type', f.kind)),
    field('Street address', f.line1),
    h('div', { class: 'form-grid cols-3' }, field('City', f.city), field('State', f.state), field('ZIP', f.zip))
  ], l ? 'Save location' : 'Add location', async () => {
    const body = { name: f.name.value, kind: f.kind.value, address_line1: f.line1.value.trim() || undefined, city: f.city.value.trim() || undefined, state: f.state.value.trim() || undefined, postal_code: f.zip.value.trim() || undefined };
    const x = l ? await patch(`/v1/locations/${l.id}`, body) : await post('/v1/locations', body);
    return x.card_ready ? `${x.name} ${l ? 'saved' : 'added'} and ready for card payments.` : `${x.name} ${l ? 'saved' : 'added'}. Add its full address to take cards there.`;
  }, 'Card payments need a street address, city, state and ZIP. For client homes, use one "Mobile" location with your business address.');
}
function productForm(p) {
  const f = { name: input({ value: p?.name ?? '', maxlength: '80' }), kind: select([['', 'Choose a type'], ...PRODUCT_KIND], { value: p?.kind ?? '' }), price: dollarsIn(p?.price_cents), sessions: input({ type: 'number', min: '2', max: '500', value: String(p?.kind === 'pack' ? p.sessions : 10) }), type: select([['private', 'Private sessions'], ['group', 'Group classes']], { value: p?.credit_type ?? 'private' }), stock: h('input', { type: 'checkbox', checked: p ? !!p.track_stock : true }) };
  const sessionsField = field('Sessions in pack', f.sessions), typeField = field('Counts as', f.type);
  const stockField = h('label', { class: 'row small', style: 'gap:8px;min-height:44px' }, f.stock, h('span', null, 'Count stock (sizes and deliveries in Inventory)'));
  const sync = () => { sessionsField.style.display = f.kind.value === 'pack' ? '' : 'none'; typeField.style.display = ['pack', 'session'].includes(f.kind.value) ? '' : 'none'; stockField.style.display = f.kind.value === 'gear' && !p ? '' : 'none'; };
  f.kind.addEventListener('change', sync); sync();
  setupDialog(p ? `Edit ${p.name}` : 'Add a product', [
    h('div', { class: 'form-grid' }, field('Product name', f.name), field('Type', f.kind)),
    h('div', { class: 'form-grid cols-3' }, field('Price ($)', f.price), sessionsField, typeField), stockField
  ], p ? 'Save product' : 'Add product', async () => {
    if (!f.kind.value) throw new Error('Choose the type of product: a single session, a session pack, gear or other.');
    const cents = toCents(f.price);
    if (!Number.isInteger(cents) || cents < 0) throw new Error('Enter a price like 25.00 (0 for free).');
    const gearStock = !p && f.kind.value === 'gear' && f.stock.checked;
    const body = { name: f.name.value, kind: f.kind.value, price_cents: cents, sessions: f.kind.value === 'pack' ? Number(f.sessions.value) : undefined, credit_type: f.type.value, ...(!p ? { track_stock: gearStock, low_stock_at: gearStock ? 2 : undefined } : {}) };
    if (p) await patch(`/v1/products/${p.id}`, body); else await post('/v1/products', body);
    return p ? `${f.name.value.trim()} saved. New sales use the new details; past sales keep theirs.` : gearStock ? 'Product added. Add sizes and what\'s on the shelf in Inventory.' : 'Product added.';
  }, p ? 'Changing a price or pack size only affects new sales.' : null);
}
function planForm() {
  const f = { name: input({ placeholder: 'Like Unlimited group training', maxlength: '80' }), price: dollarsIn(null, { min: '1' }), trial: input({ type: 'number', min: '0', max: '90', value: '0' }) };
  setupDialog('Add a monthly membership', [h('div', { class: 'form-grid cols-3' }, field('Membership name', f.name), field('Monthly price ($)', f.price), field('Free trial (days)', f.trial, '0 charges the first month right away.'))], 'Add membership', async () => {
    const cents = toCents(f.price);
    if (!f.name.value.trim() || !(cents > 0)) throw new Error('Enter a name and a monthly price.');
    await post('/v1/plans', { name: f.name.value.trim(), price_cents: cents, trial_days: Number(f.trial.value) || 0 });
    return 'Membership added.';
  }, 'Billed to the saved card every month. It shows on the sale screen and in the Athlete app. Change prices in Billing.');
}
function readerForm(locs) {
  const f = { code: input({ placeholder: 'three-words-code', autocapitalize: 'none' }), label: input({ placeholder: 'Front desk', maxlength: '60' }), loc: select(locs.filter((l) => l.active).map((l) => [l.id, l.name])) };
  setupDialog('Register a reader', [h('div', { class: 'form-grid cols-3' }, field('Registration code', f.code, state.payments.can_simulate ? 'Test mode: use simulated-wpe' : null), field('Label', f.label), field('Location', f.loc))], 'Register reader', async () => {
    await post('/v1/readers', { registration_code: f.code.value, label: f.label.value, location_id: f.loc.value });
    return 'Reader registered. It takes payments at its location only.';
  }, 'For a Stripe smart reader (like the S710). Turn it on, connect it to Wi-Fi, and enter the code it shows.');
}

async function viewSetup(main) {
  const owner = isOwner(), manage = state.user.role !== 'front_desk';       // front desk sells from what's set up here, and can't change it
  const [locs, prods, readers, plans, settings] = await Promise.all([get('/v1/locations?include_inactive=true'), get('/v1/products?include_inactive=true'), get('/v1/readers'), owner ? get('/v1/plans?include_inactive=true') : null, owner ? get('/v1/settings') : null]);
  const shown = (list, active) => list.filter((x) => !!x.active === active);
  const retired = (label, rows) => (rows.length ? h('details', { style: 'border-top:1px solid var(--line-subtle);padding-top:8px' }, h('summary', { class: 'small', style: 'cursor:pointer;min-height:44px;display:flex;align-items:center' }, `${label} (${rows.length})`), ...rows) : null);

  const locRow = (l) => h('div', { class: 'list-item', style: 'flex-wrap:wrap' },
    h('div', { class: 'grow stack-tight', style: 'flex:1 1 200px' }, h('span', { class: 'strong' }, l.name), h('span', { class: 'small muted' }, `${LOCATION_KIND[l.kind] ?? l.kind}${l.address_line1 ? ` · ${l.address_line1}, ${l.city}` : ' · No address yet'}`)),
    l.active ? (l.card_ready ? h('span', { class: 'dp-badge dp-badge--good' }, 'Cards ready') : h('span', { class: 'dp-badge dp-badge--warn' }, 'Needs address')) : null,
    l.active && manage ? btn('Edit', () => locationForm(l), 'ghost') : null,
    !manage ? null : btn(l.active ? 'Archive' : 'Restore', (e) => { if (!l.active || confirm(`Archive ${l.name}? It stops showing on the sale screen. Past sales keep it.`)) busy(e.currentTarget, async () => { await patch(`/v1/locations/${l.id}`, { active: !l.active }); toast(l.active ? `${l.name} archived.` : `${l.name} is back.`); render(); }); }, 'ghost'));
  const places = locs.data.filter((l) => !(l.name === 'Online' && l.kind === 'other' && !l.active));      // the store's own "Online" location isn't a place to manage
  const locPanel = panel('Locations', { subtitle: 'Where you train and take payments.', action: manage ? btn('Add location', () => locationForm(null), 'secondary') : null },
    ...(shown(places, true).length ? shown(places, true).map(locRow) : [h('p', { class: 'muted' }, 'No locations yet. Add the places you train.')]),
    retired('Archived locations', shown(places, false).map(locRow)));

  const prodRow = (p) => h('div', { class: 'list-item', style: 'flex-wrap:wrap' },
    h('div', { class: 'grow stack-tight', style: 'flex:1 1 200px' }, h('span', { class: 'strong' }, p.name), h('span', { class: 'small muted' }, `${money(p.price_cents)}${p.kind === 'pack' ? ` · ${p.sessions} ${p.credit_type} sessions` : p.kind === 'session' ? ` · 1 ${p.credit_type} session` : p.kind === 'gear' ? ' · Gear' : ''}${p.track_stock ? ` · ${p.on_hand} on hand` : ''}`)),
    p.active && p.track_stock ? h('a', { class: 'dp-btn dp-btn--ghost', href: '#/sell/inventory' }, 'Stock') : null,
    p.active && manage ? btn('Edit', () => productForm(p), 'ghost') : null,
    !manage ? null : btn(p.active ? 'Stop selling' : 'Sell again', (e) => busy(e.currentTarget, async () => { await patch(`/v1/products/${p.id}`, { active: !p.active }); toast(p.active ? `${p.name} is off the sale screen. Past sales keep it.` : `${p.name} is back on the sale screen.`); render(); }), 'ghost'));
  const prodPanel = panel('Products', { subtitle: 'Sessions and packs add session credits to the client. Members check in on their membership.', action: manage ? btn('Add product', () => productForm(null), 'secondary') : null },
    ...(shown(prods.data, true).length ? shown(prods.data, true).map(prodRow) : [h('p', { class: 'muted' }, 'Nothing for sale yet. Add sessions, packs or gear.')]),
    retired('No longer sold', shown(prods.data, false).map(prodRow)));

  const readerPanel = panel('Front-desk readers', { subtitle: 'Each reader takes payments at its own location.', action: manage ? btn('Register reader', () => readerForm(locs.data), 'secondary') : null },
    ...(readers.data.length ? readers.data.map((r) => h('div', { class: 'list-item', style: 'flex-wrap:wrap' }, h('div', { class: 'grow stack-tight' }, h('span', { class: 'strong' }, r.label), h('span', { class: 'small muted' }, `${r.location_name} · ${r.device_type ?? 'reader'}`)),
      !manage ? null : btn('Remove', (e) => { if (confirm(`Remove ${r.label}?`)) busy(e.currentTarget, async () => { await del(`/v1/readers/${r.id}`); render(); }); }, 'ghost')))
      : [h('p', { class: 'muted' }, 'No readers. Tap to Pay on iPhone, card on file and cash work without one.')]));

  let planPanel = null, discountPanel = null;
  if (owner) {
    const planRow = (p) => h('div', { class: 'list-item', style: 'flex-wrap:wrap' }, h('div', { class: 'grow stack-tight' }, h('span', { class: 'strong' }, p.name), h('span', { class: 'small muted' }, `${money(p.price_cents)} a month${p.trial_days ? ` · ${p.trial_days}-day free trial` : ''}`)),
      p.active === false ? btn('Offer again', (e) => busy(e.currentTarget, async () => { await patch(`/v1/plans/${p.id}`, { active: true }); toast(`${p.name} is offered again.`); render(); }), 'ghost') : null);
    planPanel = panel('Monthly memberships', { subtitle: 'Billed to the saved card every month. Change prices or retire them in Billing.', action: btn('Add membership', () => planForm(), 'secondary') },
      ...(plans.data.filter((p) => p.active !== false).map(planRow)), retired('Retired memberships', plans.data.filter((p) => p.active === false).map(planRow)));
    const pct = input({ type: 'number', min: '0', max: '100', step: '1', inputmode: 'numeric', value: settings.staff_discount_max_pct ?? '0', style: 'width:100px', 'aria-label': 'Largest discount for staff, in percent' });
    discountPanel = panel('Discounts', { subtitle: 'You can give any discount. Every discount needs a reason, shows on the receipt, and is in the activity log.' },
      h('form', { class: 'row wrap', style: 'gap:8px', onSubmit: (e) => { e.preventDefault(); busy(e.submitter, async () => { const s = await patch('/v1/settings', { staff_discount_max_pct: Number(pct.value) }); toast(Number(s.staff_discount_max_pct) ? `Coaches and front desk can give up to ${s.staff_discount_max_pct}% off.` : 'Only you can give discounts now.'); }); } },
        h('span', null, 'Coaches and front desk can give up to'), pct, h('span', null, '% off a sale'), btn('Save', null, 'secondary', { type: 'submit' })),
      h('p', { class: 'small muted', style: 'margin:0' }, '0 (the default) means only you can give discounts. Staff see "Ask the owner" instead.'));
  }
  fill(main, header('Point of sale setup', manage ? 'Where you train, what you sell and your card readers.' : 'Where you train, what you sell and your card readers. Ask the owner to change them.', h('a', { class: 'dp-btn dp-btn--secondary', href: '#/sell' }, 'Back to sales')),
    h('div', { class: 'grid grid-2' }, h('div', { class: 'stack', style: 'gap:24px' }, locPanel, readerPanel, discountPanel), h('div', { class: 'stack', style: 'gap:24px' }, prodPanel, planPanel)));
}

// ---------- Schedule ----------
const KIND_LABEL = { group: 'Group', camp: 'Camp', clinic: 'Clinic', team: 'Team', evaluation: 'Evaluation', private: 'Private' };
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// Notes by day (owner's ask: one line copied across every session, the description, and another for each day, like
// "Mon/Tue Acceleration, Wed/Thu Agility, Friday Max velocity"): a box per weekday, shown while that day is ticked.
// days = the Days checkboxes (labels wrapping an input), notes = { "1": "Acceleration" } from the class.
function dayNotesFields(days, notes = {}) {
  const inputs = DAY_NAMES.map((d, i) => input({ value: notes[String(i)] ?? '', maxlength: '300', placeholder: `What ${DAY_FULL[i]}s work on` }));
  const rows = DAY_NAMES.map((d, i) => h('div', { class: 'row', style: 'gap:8px;align-items:center' }, h('span', { class: 'small strong', style: 'width:36px;flex-shrink:0' }, d), inputs[i]));
  const sync = () => days.forEach((l, i) => { rows[i].hidden = !l.querySelector('input').checked; });
  days.forEach((l) => l.querySelector('input').addEventListener('change', sync));
  sync();
  const el = h('div', { class: 'stack', style: 'gap:6px' }, h('div', { class: 'dp-label' }, 'Notes by day (parents see this)'), ...rows,
    h('p', { class: 'small muted dp-help', style: 'margin:0' }, 'A line for each day under the description: Mon/Tue Acceleration, Wed/Thu Agility, Fri Max velocity. Every session on that day shows it; a single session can have its own line in Edit session.'));
  // The notes as the API takes them: only ticked days with something written.
  el.value = () => { const out = {}; days.forEach((l, i) => { const t = inputs[i].value.trim(); if (l.querySelector('input').checked && t) out[String(i)] = t; }); return out; };
  return el;
}
let tzName;
// Today's date in the business's time zone (the browser's own zone until the settings have loaded), not UTC.
const bizDate = (days = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: tzName, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + days * 86400000));
const tzFmt = (iso, opts) => new Intl.DateTimeFormat('en-US', { timeZone: tzName, ...opts }).format(new Date(iso));
const dayOf = (iso) => tzFmt(iso, { weekday: 'long', month: 'short', day: 'numeric' });
const timeOf = (iso) => tzFmt(iso, { hour: 'numeric', minute: '2-digit' });
const kindBadge = (k) => h('span', { class: `dp-badge dp-badge--${k === 'group' ? 'good' : k === 'camp' || k === 'clinic' ? 'neutral' : 'muted'}` }, KIND_LABEL[k] ?? k);
const COVER = { membership: ['Member', 'good'], credit: ['Credit', 'good'], paid: ['Paid', 'good'], registration: ['Registered', 'good'], unpaid: ['Unpaid', 'warn'], none: ['—', 'muted'] };
const coverBadge = (c) => h('span', { class: `dp-badge dp-badge--${COVER[c]?.[1] ?? 'muted'}` }, COVER[c]?.[0] ?? c);

// Coach pickers: everyone who can lead a session, plus whoever is set now if their account was turned off since.
const coachOptions = (coaches, current, currentName) => [['', 'No coach set'], ...coaches.map((c) => [c.id, c.name]), ...(current && !coaches.some((c) => c.id === current) ? [[current, `${currentName ?? 'Former coach'} (account off)`]] : [])];
const coachPicker = (coaches, current, currentName, attrs = {}) => select(coachOptions(coaches, current, currentName), { value: current ?? '', ...attrs });
const leads = () => state.user?.role !== 'front_desk';          // owners and coaches lead sessions and assign coaches
const hashQuery = () => new URLSearchParams(location.hash.split('?')[1] ?? '');

// Schedule helpers shared with Today. Dates are business days (YYYY-MM-DD in the business time zone).
const addDaysStr = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const shortDate = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
// Midnight (or any wall-clock time) on a business day, as a UTC ISO string: the same daylight-saving-safe method as the server.
function bizIso(dateStr, timeStr = '00:00') {
  const [y, m, d] = dateStr.split('-').map(Number), [hh, mm] = timeStr.split(':').map(Number);
  const off = (ts) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tzName, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ts)).map((x) => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ts; };
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let utc = guess - off(guess);
  const second = guess - off(utc);
  if (second !== utc) utc = second;
  return new Date(utc).toISOString();
}
const bizDay = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: tzName, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
const bizTime = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: tzName, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
// A session's state against the clock: live (On now), done, or upcoming.
const sessionState = (x, now = new Date().toISOString()) => (x.status === 'canceled' ? 'canceled' : x.ends_at <= now ? 'done' : x.starts_at <= now ? 'live' : 'later');
const stateBadge = (st) => (st === 'live' ? h('span', { class: 'dp-badge dp-badge--good' }, 'On now') : st === 'next' ? h('span', { class: 'dp-badge dp-badge--neutral' }, 'Next') : st === 'done' ? h('span', { class: 'dp-badge dp-badge--muted' }, 'Done') : null);
// How many are checked in, as a thin bar and words, once a session has started (or is today).
const checkinBar = (x) => {
  const n = x.booked_count, done = x.attended_count ?? 0;
  if (!n) return null;
  return h('span', { class: 'ck', title: `${done} of ${n} checked in` }, h('span', { class: 'ck-bar', 'aria-hidden': 'true' }, h('span', { class: 'ck-fill', style: `width:${Math.round((done / n) * 100)}%` })), h('span', { class: 'small muted' }, `${done}/${n} here`));
};
// Keep the page where it was after an action redraws it: same scroll position, keyboard focus back on the same control.
async function keepPlace(run) {
  const key = document.activeElement?.dataset?.focus, y = window.scrollY;
  await run();
  window.scrollTo(0, y);
  if (key) document.querySelector(`[data-focus="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}
let lastScheduleHash = '#/schedule';     // the week and filters the Schedule button on a session goes back to

// A class past the 8-week horizon, worked out from its series: planned, not a session yet (nothing to open or book).
function projectedRow(x) {
  return h('div', { class: 'list-item', style: 'flex-wrap:wrap;opacity:.8' },
    h('div', { style: 'width:84px;flex-shrink:0;font:600 18px/1.1 var(--font-display)' }, timeOf(x.starts_at)),
    h('div', { class: 'grow stack-tight', style: 'min-width:180px' }, h('span', { class: 'strong' }, x.name, x.day_note ? h('span', { class: 'muted', style: 'font-weight:400' }, ` · ${x.day_note}`) : null),
      h('span', { class: 'small muted' }, `${x.location_name} · ${x.coach_name ?? 'No coach set'} · ${x.capacity} spots · planned from the class list, created 8 weeks ahead`)),
    h('div', { class: 'row wrap', style: 'gap:6px;justify-content:flex-end' }, h('span', { class: 'dp-badge dp-badge--muted' }, 'Planned'), kindBadge(x.kind)));
}
function sessionRow(x, { showState = false, state } = {}) {
  const st = state ?? sessionState(x);
  const full = x.booked_count >= x.capacity;
  return h('a', { class: 'list-item', href: `#/schedule/${x.id}`, style: 'text-decoration:none;color:inherit;flex-wrap:wrap' },
    h('div', { style: 'width:84px;flex-shrink:0;font:600 18px/1.1 var(--font-display)' }, timeOf(x.starts_at)),
    h('div', { class: 'grow stack-tight', style: 'min-width:180px' }, h('span', { class: 'strong' }, x.name, x.day_note ? h('span', { class: 'muted', style: 'font-weight:400' }, ` · ${x.day_note}`) : null),
      h('span', { class: 'small muted' }, `${x.location_name} · ${x.coach_name ?? 'No coach set'} · ${x.booked_count}/${x.capacity} booked${x.waitlist_count ? ` · ${x.waitlist_count} waitlisted` : ''}`),
      showState && st !== 'later' ? checkinBar(x) : null),
    h('div', { class: 'row wrap', style: 'gap:6px;justify-content:flex-end' },
      showState ? stateBadge(st) : null,
      full && st !== 'done' ? h('span', { class: 'dp-badge dp-badge--neutral' }, 'Full') : null,
      x.unpaid_count ? h('span', { class: 'dp-badge dp-badge--warn' }, `${x.unpaid_count} unpaid`) : null,
      kindBadge(x.kind)));
}

// The time grid (owner's asks: the whole week on one page, Sunday to Saturday, 4 am to 10 pm in 15-minute rows; then
// "build out the calendar": drag a session to another time or day, drag its edge to change its length, a day view with
// a column per coach, colour by coach). Columns are days (the week) or coaches (one day); whatever is scheduled blocks
// out the whole time it covers; a click on an empty cell adds something there.
const GRID = { from: 4 * 60, to: 22 * 60, step: 15, rowPx: 14 };
const sundayOf = (d) => addDaysStr(d, -new Date(`${d}T12:00:00Z`).getUTCDay());
const minsOf = (hm) => { const [hh, mm] = String(hm).split(':').map(Number); return hh * 60 + (mm || 0); };
const hmOf = (mins) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
const COACH_COLORS = 8;
// Overlapping blocks share the column side by side: each gets a lane, and the cluster's lane count sets the widths.
function laneOut(items) {
  const sorted = [...items].sort((a, b) => a.s - b.s || b.e - a.e);
  let cluster = [], clusterEnd = -1;
  const flush = () => {
    const ends = [];
    for (const it of cluster) { let l = ends.findIndex((e) => e <= it.s); if (l < 0) { l = ends.length; ends.push(0); } ends[l] = it.e; it.lane = l; }
    for (const it of cluster) it.lanes = ends.length;
    cluster = []; clusterEnd = -1;
  };
  for (const it of sorted) { if (cluster.length && it.s >= clusterEnd) flush(); cluster.push(it); clusterEnd = Math.max(clusterEnd, it.e); }
  if (cluster.length) flush();
  return sorted;
}
// columns: [{ key, date, isToday, past, closed, offs, head, hours, items, projected, showNow, coach_id }]
function timeGrid({ columns, canAdd, canDrag, onSlot, onDrop, byCoach, byClass, coachIndex, onOpen }) {
  const nRows = (GRID.to - GRID.from) / GRID.step, colPx = nRows * GRID.rowPx;
  const now = new Date().toISOString(), nowMins = minsOf(bizTime(now));
  const topOf = (mins) => ((mins - GRID.from) / GRID.step) * GRID.rowPx;
  // Where a session sits in the column: clamped to the grid's hours (a session past 10 pm sits at the bottom edge).
  const span = (startIso, endIso) => {
    const s0 = minsOf(bizTime(startIso)), d0 = bizDay(startIso);
    let e0 = s0 + Math.max(GRID.step, Math.round((Date.parse(endIso) - Date.parse(startIso)) / 60000));
    if (bizDay(endIso) !== d0 && e0 < s0 + GRID.step) e0 = GRID.to;
    const s = Math.min(Math.max(s0, GRID.from), GRID.to - GRID.step), e = Math.min(Math.max(e0, s + GRID.step), GRID.to);
    return { s, e, clipped: s0 < GRID.from || e0 > GRID.to };
  };
  const timesCol = h('div', { class: 'sc-grid-times', style: `height:${colPx}px`, 'aria-hidden': 'true' });
  for (let m = GRID.from; m < GRID.to; m += 60) timesCol.append(h('span', { class: 'sc-grid-hour', style: `top:${topOf(m)}px` }, hm12(hmOf(m)).replace(':00', '')));
  const heads = [], cols = [], colEls = [];
  // Drag a block to another time (and column), or its bottom edge to change its length: the mouse or a pen, never a
  // finger (a finger scrolls); the drop asks before anything is saved.
  const colAt = (clientX) => {
    let best = colEls[0];
    for (const c of colEls) { const r = c.el.getBoundingClientRect(); if (clientX >= r.left && clientX < r.right) return c; if (Math.abs(clientX - (r.left + r.right) / 2) < Math.abs(clientX - (best.el.getBoundingClientRect().left + best.el.getBoundingClientRect().right) / 2)) best = c; }
    return best;
  };
  const minsAt = (el, clientY) => GRID.from + Math.round((clientY - el.getBoundingClientRect().top) / GRID.rowPx) * GRID.step;
  const attachDrag = (block, it, column) => {
    const dur = it.e - it.s, tag = h('span', { class: 'sc-block-drag', 'aria-hidden': 'true' });
    let drag = null;
    block.classList.add('can-drag');
    block.setAttribute('draggable', 'false');                        // a link is draggable on its own, which would cancel the pointer events
    block.addEventListener('dragstart', (e) => e.preventDefault());
    block.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' || e.button !== 0 || e.target.classList.contains('sc-block-grip')) return;
      drag = { x: e.clientX, y: e.clientY, moved: false, grab: e.clientY - block.getBoundingClientRect().top, home: { parent: block.parentNode, style: block.getAttribute('style') }, col: column, s: it.s };
      block.setPointerCapture(e.pointerId);
    });
    block.addEventListener('pointermove', (e) => {
      if (!drag) return;
      if (!drag.moved) { if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return; drag.moved = true; block.classList.add('is-dragging'); block.append(tag); }
      const target = colAt(e.clientX);
      const s = Math.min(Math.max(minsAt(target.el, e.clientY - drag.grab), GRID.from), GRID.to - dur);
      if (target.el !== block.parentNode) target.el.append(block);
      drag.col = target.c; drag.s = s;
      block.style.top = `${topOf(s)}px`; block.style.left = '2px'; block.style.width = 'calc(100% - 4px)';
      tag.textContent = `${hm12(hmOf(s))}–${hm12(hmOf(s + dur))}`;
    });
    const finish = (e, cancel) => {
      if (!drag) return;
      const d = drag; drag = null;
      try { block.releasePointerCapture(e.pointerId); } catch { /* already released */ }
      if (!d.moved) return;
      block.dataset.dragged = '1';
      if (cancel) { d.home.parent.append(block); block.setAttribute('style', d.home.style); block.classList.remove('is-dragging'); tag.remove(); return; }
      onDrop({ x: it.x, column: d.col, s: d.s, dur, from: column });
    };
    block.addEventListener('pointerup', (e) => finish(e, false));
    block.addEventListener('pointercancel', (e) => finish(e, true));
    block.addEventListener('click', (e) => { if (block.dataset.dragged) { e.preventDefault(); setTimeout(() => delete block.dataset.dragged, 0); } });
    // The bottom edge: a longer or shorter session.
    const grip = h('div', { class: 'sc-block-grip', title: 'Drag to change the length' });
    let size = null;
    grip.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' || e.button !== 0) return; e.stopPropagation(); e.preventDefault(); size = { dur, moved: false }; grip.setPointerCapture(e.pointerId); block.append(tag); });
    grip.addEventListener('pointermove', (e) => {
      if (!size) return;
      size.moved = true;
      const d = Math.min(Math.max(Math.round((e.clientY - block.getBoundingClientRect().top) / GRID.rowPx) * GRID.step, GRID.step), GRID.to - it.s);
      size.dur = d; block.style.height = `${topOf(it.s + d) - topOf(it.s) - 2}px`; block.classList.add('is-dragging');
      tag.textContent = `${hm12(hmOf(it.s))}–${hm12(hmOf(it.s + d))} · ${d} min`;
    });
    const endSize = (e, cancel) => {
      if (!size) return;
      const z = size; size = null;
      try { grip.releasePointerCapture(e.pointerId); } catch { /* already released */ }
      block.dataset.dragged = '1';
      if (cancel || !z.moved || z.dur === dur) { block.style.height = `${topOf(it.e) - topOf(it.s) - 2}px`; block.classList.remove('is-dragging'); tag.remove(); return; }
      onDrop({ x: it.x, column, s: it.s, dur: z.dur, from: column });
    };
    grip.addEventListener('pointerup', (e) => endSize(e, false));
    grip.addEventListener('pointercancel', (e) => endSize(e, true));
    grip.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); });
    block.append(grip);
  };
  for (const c of columns) {
    heads.push(h('div', { class: `sc-grid-dayhead${c.isToday ? ' is-today' : ''}${c.closed ? ' is-closed' : ''}` }, ...c.head,
      c.isToday && c.coach_id === undefined ? h('span', { class: 'sc-grid-todaytag' }, 'Today') : null,
      c.closed ? h('span', { class: 'sc-grid-off', title: c.closed.note || 'Closed' }, 'Closed') : null,
      (c.offs ?? []).map((t) => h('span', { class: 'sc-grid-off', title: t.note || `${t.coach_name} is off` }, t.label))));
    const col = h('div', { class: `sc-grid-day${c.isToday ? ' is-today' : ''}${c.past ? ' is-past' : ''}${c.closed || c.off ? ' is-closed' : ''}`, style: `height:${colPx}px`, 'data-col': c.key });
    // The 15-minute cells: a click adds something at that time (owners and coaches).
    for (let m = GRID.from; m < GRID.to; m += GRID.step) {
      const hm = hmOf(m);
      col.append(canAdd ? h('button', { type: 'button', class: `sc-cell${m % 60 === 0 ? ' is-hour' : ''}`, 'aria-label': `${c.aria} ${hm12(hm)}: add a class, session or hours here`, title: `Add at ${hm12(hm)}`, onClick: () => onSlot(c, hm) })
        : h('div', { class: `sc-cell${m % 60 === 0 ? ' is-hour' : ''}` }));
    }
    // Hours for privates and evaluations: a band behind the sessions, the whole time it covers.
    for (const a of c.hours ?? []) {
      const s = Math.max(minsOf(a.start_time), GRID.from), e = Math.min(minsOf(a.end_time), GRID.to);
      if (e <= s) continue;
      col.append(h('div', { class: `sc-hours sc-hours--${a.kind}${a.coach_active === false ? ' is-off' : ''}`, style: `top:${topOf(s)}px;height:${topOf(e) - topOf(s)}px`,
        title: `${a.kind === 'private' ? 'Private training' : 'Evaluation'} hours ${hm12(a.start_time)}–${hm12(a.end_time)} · ${a.slot_minutes} min each · ${a.location_name} · ${a.coach_name ?? 'no coach set'}${a.coach_active === false ? ' (not offered: the coach can\'t lead sessions now)' : ''}` },
        h('span', null, `${a.kind === 'private' ? 'Private' : 'Evaluation'} hours · ${a.coach_name ? a.coach_name.split(' ')[0] : a.location_name}`)));
    }
    // Sessions (and past the horizon the classes planned from their series), side by side where they overlap.
    const items = laneOut([...(c.items ?? []).map((x) => ({ x, ...span(x.starts_at, x.ends_at) })), ...(c.projected ?? []).map((x) => ({ x, ...span(x.starts_at, x.ends_at) }))]);
    for (const it of items) {
      const x = it.x, st = x.projected ? 'planned' : sessionState(x, now), tall = it.e - it.s >= 45;
      const place = `${x.location_name} · ${x.coach_name ?? 'No coach set'}`;
      const count = x.projected ? `${x.capacity} spots` : `${x.booked_count}/${x.capacity}${x.waitlist_count ? ` +${x.waitlist_count} wait` : ''}`;
      const style = `top:${topOf(it.s)}px;height:${topOf(it.e) - topOf(it.s) - 2}px;left:calc(${(100 / it.lanes) * it.lane}% + 2px);width:calc(${100 / it.lanes}% - 4px)`;
      const title = `${x.name}${x.day_note ? ` · ${x.day_note}` : ''} · ${timeOf(x.starts_at)}–${timeOf(x.ends_at)} · ${place} · ${x.projected ? `${x.capacity} spots, planned from the class list (created 8 weeks ahead)` : `${x.booked_count} of ${x.capacity} booked${x.waitlist_count ? `, ${x.waitlist_count} waitlisted` : ''}${x.unpaid_count ? `, ${x.unpaid_count} unpaid` : ''}`}${it.clipped ? ' · runs outside 4 am to 10 pm' : ''}`;
      const inner = [h('span', { class: 'sc-block-name' }, x.name),
        tall && x.day_note ? h('span', { class: 'sc-block-line sc-block-note' }, x.day_note) : null,
        tall ? h('span', { class: 'sc-block-line' }, `${timeOf(x.starts_at)}–${timeOf(x.ends_at)}`) : null,
        tall ? h('span', { class: 'sc-block-line' }, `${count} · ${place}`) : h('span', { class: 'sc-block-line' }, `${timeOf(x.starts_at)} · ${count}`),
        x.unpaid_count && tall ? h('span', { class: 'sc-block-flag' }, `${x.unpaid_count} unpaid`) : null];
      const tone = byCoach ? ` sc-block--c${x.coach_id ? coachIndex(x.coach_id) : 'none'}` : '';
      const own = byClass && x.color ? `;--own:${x.color}` : '';   // the class's own colour (version 85), set on the block
      if (x.projected) { const pb = h('div', { class: `sc-block sc-block--${x.kind}${tone}${own ? ' is-own' : ''} is-planned`, style: style + own, title, role: onOpen ? 'button' : null, tabindex: onOpen ? '0' : null }, ...inner); if (onOpen) { pb.addEventListener('click', () => onOpen(x)); pb.addEventListener('keydown', (e) => { if (e.key === 'Enter') onOpen(x); }); } col.append(pb); continue; }
      const block = h('a', { class: `sc-block sc-block--${x.kind}${tone}${own ? ' is-own' : ''} is-${st}${x.booked_count >= x.capacity ? ' is-full' : ''}`, href: `#/schedule/${x.id}`, style: style + own, title, 'aria-label': title }, ...inner);
      if (onOpen) block.addEventListener('click', (e) => { if (block.dataset.dragged) return; e.preventDefault(); onOpen(x); });
      col.append(block);
      if (canDrag && st === 'later') attachDrag(block, it, c);
    }
    if (c.showNow && nowMins >= GRID.from && nowMins < GRID.to) col.append(h('div', { class: 'sc-now', style: `top:${topOf(nowMins)}px`, 'aria-hidden': 'true' }));
    cols.push(col); colEls.push({ c, el: col });
  }
  return h('div', { class: 'sc-grid-wrap' }, h('div', { class: `sc-grid${byCoach ? ' by-coach' : ''}`, style: `--cols:${columns.length}`, role: 'group', 'aria-label': `${columns.length} columns, 4 am to 10 pm in 15-minute rows` },
    h('div', { class: 'sc-grid-corner' }), heads, timesCol, cols));
}

// A row of colour swatches (the palette a class is coloured from, version 85): radios, so the keyboard works.
function colorPicker(value, name = 'color') {
  const wrap = h('div', { class: 'sc-pick', role: 'radiogroup', 'aria-label': 'Colour' });
  const current = () => wrap.querySelector('input:checked')?.value ?? value ?? null;
  for (const c of CLASS_PALETTE) {
    const input = h('input', { type: 'radio', name, value: c, checked: c === String(value ?? '').toLowerCase() });
    wrap.append(h('label', { class: 'sc-pick-swatch', style: `--sw:${c}`, title: c }, input, h('span', { class: 'sc-pick-dot' })));
  }
  if (value && !CLASS_PALETTE.includes(String(value).toLowerCase())) wrap.append(h('label', { class: 'sc-pick-swatch', style: `--sw:${value}`, title: `${value} (current)` }, h('input', { type: 'radio', name, value, checked: true }), h('span', { class: 'sc-pick-dot' })));
  wrap.value = current; return wrap;
}
const CLASS_PALETTE = ['#2f6b34', '#2b5c8a', '#5a4a8c', '#7a5a1c', '#1f6b6b', '#7a2e4a', '#8a4a1c', '#3d6b2a', '#4a5a8c', '#6b2f2f', '#2f6b5a', '#5a5a1c'];   // the same list as the server's (db.js CLASS_PALETTE)
// Edit a class, camp or clinic: every upcoming session follows. Prices are the owner's (coaches never see them).
function editSeriesDialog(x, locs, coaches) {
  const owner = isOwner();
  const color = colorPicker(x.color);
  const f = { name: input({ value: x.name, maxlength: '80' }), time: input({ type: 'time', value: x.start_time }), dur: input({ type: 'number', min: '10', max: '600', value: String(x.duration_min) }),
    cap: input({ type: 'number', min: '1', max: '500', value: String(x.capacity) }), ageMin: input({ type: 'number', placeholder: 'Any', value: x.age_min ?? '' }), ageMax: input({ type: 'number', placeholder: 'Any', value: x.age_max ?? '' }),
    loc: select(locs.map((l) => [l.id, l.name]), { value: x.location_id }), coach: coachPicker(coaches, x.coach_id, x.coach_name),
    start: input({ type: 'date', value: x.start_date }), end: input({ type: 'date', value: x.end_date ?? '' }), desc: input({ value: x.description ?? '', maxlength: '2000' }),
    dropIn: input({ type: 'number', step: '0.01', min: '0', value: x.drop_in_cents != null ? (x.drop_in_cents / 100).toFixed(2) : '', placeholder: 'Not sold singly' }),
    reg: input({ type: 'number', step: '0.01', min: '0', value: x.registration_cents != null ? (x.registration_cents / 100).toFixed(2) : '', placeholder: 'Camps and clinics' }) };
  const days = DAY_NAMES.map((d, i) => h('label', { class: 'row small', style: 'gap:6px;min-height:44px' }, h('input', { type: 'checkbox', value: String(i), checked: x.weekdays.includes(i) }), d));
  const dayNotes = dayNotesFields(days, x.day_notes ?? {});
  const cents = (el) => (el.value === '' ? null : Math.round(Number(el.value) * 100));
  const num = (el) => (el.value === '' ? null : Number(el.value));
  const body = h('div', { class: 'stack' },
    h('p', { class: 'small muted', style: 'margin:0' }, 'Every upcoming session follows, except what you changed on a single session (a sub, a moved time, more spots). Families booked on a session that moves get one email. Sessions on days you take off are canceled: credits come back, drop-ins are refunded and families are emailed.'),
    h('div', { class: 'form-grid', style: 'grid-template-columns:repeat(auto-fit,minmax(160px,1fr))' }, field('Name', f.name), field('Where', f.loc), field('Coach', f.coach)),
    h('fieldset', { style: 'border:0;padding:0;margin:0' }, h('legend', { class: 'dp-label' }, 'Days'), h('div', { class: 'row wrap', style: 'gap:12px' }, days)),
    h('div', { class: 'form-grid cols-3' }, field('Starts', f.time), field('Minutes', f.dur), field('Spots', f.cap, `${x.enrolled?.length ?? x.enrolled_count ?? 0} standing or registered`)),
    h('div', { class: 'form-grid cols-4' }, field('Min age', f.ageMin), field('Max age', f.ageMax), owner ? field('Drop-in ($)', f.dropIn) : null, owner ? field('Registration ($)', f.reg) : null),
    h('div', { class: 'form-grid' }, field('First day', f.start), field('Last day', f.end, ['camp', 'clinic'].includes(x.kind) ? 'Camps and clinics need a last day.' : 'Leave empty for weekly classes that keep going.')),
    field('Description (parents see this)', f.desc, 'What the class is and who it\'s for, the same on every session. Shown when anyone clicks the class on the schedule, in the Athlete app and on Book now.'),
    dayNotes,
    field('Colour on the schedule', color, 'Picked for the class when it was made; change it here.'));
  teamDialog(`Edit ${x.name}`, body, [{ label: 'Save changes', variant: 'primary', onClick: async () => {
    const weekdays = days.map((l) => l.querySelector('input')).filter((i) => i.checked).map((i) => Number(i.value));
    const next = { name: f.name.value.trim(), location_id: f.loc.value, coach_id: f.coach.value || null, weekdays, start_time: f.time.value, duration_min: num(f.dur), capacity: num(f.cap),
      age_min: num(f.ageMin), age_max: num(f.ageMax), start_date: f.start.value, end_date: f.end.value || null, description: f.desc.value.trim() || null, color: color.value(), day_notes: dayNotes.value(),
      ...(owner ? { drop_in_cents: cents(f.dropIn), registration_cents: cents(f.reg) } : {}) };
    const cur = { ...x, coach_id: x.coach_id ?? null, end_date: x.end_date ?? null, description: x.description ?? null, color: x.color ?? null, day_notes: x.day_notes ?? {}, age_min: x.age_min ?? null, age_max: x.age_max ?? null, drop_in_cents: x.drop_in_cents ?? null, registration_cents: x.registration_cents ?? null };
    const changed = Object.fromEntries(Object.entries(next).filter(([k, val]) => JSON.stringify(val) !== JSON.stringify(k === 'weekdays' ? [...cur.weekdays].sort() : cur[k])));
    if (changed.weekdays) changed.weekdays = [...changed.weekdays].sort();
    if (!Object.keys(changed).length) throw new Error('Nothing to change.');
    const removed = x.weekdays.filter((d) => !weekdays.includes(d));
    if (removed.length && !confirm(`Sessions on ${removed.map((d) => DAY_NAMES[d]).join(', ')} will be canceled. Credits come back, drop-ins are refunded and families are emailed. Continue?`)) return false;
    const saved = await saveAnyway((c) => patch(`/v1/class-series/${x.id}`, { ...changed, ...c }));
    if (!saved) return false;
    const r = saved.changes;
    const bits = [r.updated ? nplural(r.updated, 'session') + ' updated' : null, r.moved ? `${r.moved} moved` : null, r.canceled ? `${r.canceled} canceled` : null, r.added ? `${r.added} added` : null, r.promoted ? `${r.promoted} moved up from the waitlist` : null, r.families_emailed ? `${nplural(r.families_emailed, 'family', 'families')} emailed` : null].filter(Boolean);
    toast(`Saved.${bits.length ? ` ${bits.join(', ')}.` : ''}`); render();
  } },
  { label: 'Cancel every session', variant: 'ghost', onClick: async () => { if (!(await cancelSeriesNow(x))) return false; render(); } },
  { label: 'Close', variant: 'ghost' }]);
}

// A coach's own calendar feed (owner: the whole schedule) for Apple, Google or Outlook: made once, shown once, reset at will.
async function myCalendarDialog() {
  const [st, coachList] = await Promise.all([get('/v1/me/calendar-feed'), isOwner() ? get('/v1/coaches') : { data: [] }]);
  const dialog = document.getElementById('dialog');
  // show(made): the address, shown once. With a coach's name (the owner made it for them) the words say whose it is.
  const show = (made) => teamDialog(made.coach_name ? `${made.coach_name}'s calendar link` : 'Your calendar link', h('div', { class: 'stack' },
    h('p', { style: 'margin:0' }, made.coach_name ? `Send this address to ${made.coach_name}. Added to their calendar as a subscription, the sessions they lead and their open hours show up and stay up to date.` : 'Add this address to your calendar as a subscription. The sessions you lead and your open hours show up and stay up to date (the owner sees every session and everyone\'s hours).'),
    h('code', { class: 'small', style: 'word-break:break-all' }, made.url),
    h('div', { class: 'row wrap', style: 'gap:8px' }, btn('Copy', async () => { await navigator.clipboard?.writeText(made.url).catch(() => {}); toast('Calendar link copied.'); }, 'secondary'),
      h('a', { class: 'dp-btn dp-btn--secondary', href: made.webcal }, 'Open in calendar'),
      h('a', { class: 'dp-btn dp-btn--ghost', href: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(made.webcal)}`, target: '_blank', rel: 'noopener' }, 'Google Calendar')),
    h('p', { class: 'small muted', style: 'margin:0' }, 'Google Calendar on a computer: Other calendars → + → From URL, paste the address. iPhone: Settings → Calendar → Accounts → Add Subscribed Calendar. Keep it private: anyone with it sees session names, times and places. It isn\'t shown again here; get a new link if you lose it.')),
    [{ label: 'Done', variant: 'primary' }]);
  // Links per coach (owner's ask): the owner makes a coach's link here and hands it to them; a reset or Turn off kills it.
  const others = coachList.data.filter((c) => c.id !== state.user.id);
  const coachLinks = others.length ? h('div', { class: 'stack-tight', style: 'border-top:1px solid var(--line-subtle);padding-top:10px' },
    h('div', { class: 'dp-label' }, 'Links for your coaches'),
    h('p', { class: 'small muted dp-help', style: 'margin:0' }, 'Make a coach\'s link and send it to them; it shows the sessions they lead and their open hours. Getting a new one stops the old one.'),
    ...others.map((c) => {
      const line = h('span', { class: 'small muted' }, '…');
      const row = h('div', { class: 'row wrap', style: 'gap:8px;align-items:center;min-height:40px' }, h('span', { class: 'strong grow', style: 'min-width:120px' }, c.name), line);
      const draw = (cs) => {
        line.textContent = cs.on ? `link on since ${tzFmt(cs.created_at, { month: 'short', day: 'numeric' })}` : 'no link yet';
        row.querySelectorAll('button').forEach((b) => b.remove());
        row.append(btn(cs.on ? 'New link' : 'Get a link', (e) => { if (cs.on && !confirm(`Make a new link for ${c.name}? The old one stops working.`)) return; busy(e.currentTarget, async () => { const made = await post(`/v1/coaches/${c.id}/calendar-feed`); dialog.addEventListener('close', () => setTimeout(() => show(made), 0), { once: true }); dialog.close(); }); }, 'secondary'),
          ...(cs.on ? [btn('Turn off', (e) => { if (!confirm(`Turn off ${c.name}'s calendar link? Their calendar stops updating.`)) return; busy(e.currentTarget, async () => { draw(await del(`/v1/coaches/${c.id}/calendar-feed`)); toast(`${c.name}'s calendar link turned off.`); }); }, 'ghost')] : []));
      };
      get(`/v1/coaches/${c.id}/calendar-feed`).then(draw).catch(() => { line.textContent = 'couldn\'t load'; });
      return row;
    })) : null;
  teamDialog('My calendar', h('div', { class: 'stack' },
    h('p', { style: 'margin:0' }, 'See your sessions and open hours in Apple, Google or Outlook calendar on your phone and computer, always up to date, with the roster a tap away.'),
    h('p', { class: 'small muted', style: 'margin:0' }, st.on ? `Your calendar link is on (made ${tzFmt(st.created_at, { month: 'short', day: 'numeric', year: 'numeric' })}). Getting a new link stops the old one.` : 'You don\'t have a calendar link yet.'),
    coachLinks),
    [{ label: st.on ? 'Get a new link' : 'Get my calendar link', variant: 'primary', onClick: async () => {
      if (st.on && !confirm('Make a new link? The old one stops working, so calendars using it stop updating.')) return false;
      const made = await post('/v1/me/calendar-feed');
      dialog.addEventListener('close', () => setTimeout(() => show(made), 0), { once: true });
    } }, st.on ? { label: 'Turn off', variant: 'ghost', onClick: async () => { if (!confirm('Turn off the calendar link? Calendars using it stop updating.')) return false; await del('/v1/me/calendar-feed'); toast('Calendar link turned off.'); } } : null, { label: 'Close', variant: 'ghost' }].filter(Boolean));
}
async function viewSchedule(main) {
  const q = hashQuery();
  const settings = await get('/v1/settings');
  tzName = settings.timezone;
  const today = bizDate();
  // The week on screen runs Sunday to Saturday (owner's ask): any date in the address lands on its Sunday.
  const week = sundayOf(/^\d{4}-\d{2}-\d{2}$/.test(q.get('week') ?? '') ? q.get('week') : today);
  const mine = leads() && q.get('mine') === '1', onlyCoach = q.get('coach'), kind = q.get('kind') ?? '', loc = q.get('loc') ?? '';
  // Views: the week grid (default), one day with a column per coach, or the day-by-day list. Colour by type or by coach.
  const view = ['day', 'list'].includes(q.get('view')) ? q.get('view') : 'week';
  const day = /^\d{4}-\d{2}-\d{2}$/.test(q.get('day') ?? '') ? q.get('day') : today;
  const color = ['coach', 'kind'].includes(q.get('color')) ? q.get('color') : 'class';   // by class (each class its own colour), by type, or by coach
  const range = view === 'day' ? { from: day, days: 1 } : { from: week, days: 7 };
  const params = new URLSearchParams({ from: bizIso(range.from), to: bizIso(addDaysStr(range.from, range.days)), project: 'true' });
  if (onlyCoach) params.set('coach_id', onlyCoach); else if (mine) params.set('coach_id', 'me');
  if (kind) params.set('kind', kind);
  if (loc) params.set('location_id', loc);
  const monthParams = new URLSearchParams(params); monthParams.delete('from'); monthParams.delete('to'); monthParams.delete('project');
  const [sched, series, locs, coachList, av, timeOff] = await Promise.all([get(`/v1/schedule?${params}`), get('/v1/class-series'), get('/v1/locations'), get('/v1/coaches'),
    get('/v1/availability').catch(() => ({ data: [] })), get(`/v1/time-off?from=${range.from}&to=${addDaysStr(range.from, range.days - 1)}`).catch(() => ({ data: [] }))]);
  const coaches = coachList.data;
  // Hours for privates and evaluations follow the same filters as the sessions (a place, a coach, a type).
  const coachFilter = onlyCoach || (mine ? state.user.id : null);
  const hours = av.data.filter((a) => (!loc || a.location_id === loc) && (!coachFilter || a.coach_id === coachFilter) && (!kind || a.kind === kind));
  const daysOff = timeOff.data.filter((t) => !t.user_id || !coachFilter || t.user_id === coachFilter);
  lastScheduleHash = location.hash || '#/schedule';
  // Filters live in the address, so Back, refresh and a session's Schedule button keep them.
  const go = (changes) => {
    const p = hashQuery();
    for (const [k, val] of Object.entries(changes)) { if (val === '' || val == null) p.delete(k); else p.set(k, val); }
    const s = p.toString();
    location.hash = `#/schedule${s ? `?${s}` : ''}`;
  };

  // Search (name, place, coach) filters as you type without redrawing, and is kept in the address too.
  const search = input({ type: 'search', placeholder: 'Find a session, place or coach', value: q.get('q') ?? '', 'aria-label': 'Find a session' });
  const list = h('div', { class: 'stack', style: 'gap:24px' });
  const totals = h('p', { class: 'small muted', style: 'margin:0', 'aria-live': 'polite' });
  let onSlot = () => {};      // set once the forms exist below: a click on an empty time
  const coachFilterId = coachFilter;
  // The grid's columns: the week's seven days, or one day with a column per coach (and one for sessions with no coach).
  const buildColumns = (rows, proj) => {
    const dayCol = (d, extra) => {
      const weekday = new Date(`${d}T12:00:00Z`).getUTCDay();
      const off = daysOff.filter((t) => t.start_date <= d && t.end_date >= d), closed = off.find((t) => !t.user_id) ?? null;
      return { date: d, weekday, isToday: d === today, past: d < today, closed, showNow: d === today, aria: shortDate(d), ...extra(weekday, off) };
    };
    if (view === 'day') {
      const who = coaches.filter((c) => !coachFilterId || c.id === coachFilterId);
      const known = new Set(who.map((c) => c.id));
      const cols = who.map((c) => dayCol(day, (weekday, off) => ({ key: c.id, coach_id: c.id, off: off.some((t) => t.user_id === c.id), offs: off.filter((t) => t.user_id === c.id).map((t) => ({ ...t, label: 'Off' })),
        head: [h('span', { class: 'sc-grid-dayname' }, c.role === 'owner' ? 'Owner' : 'Coach'), h('span', { class: 'sc-grid-daynum sc-grid-who' }, c.name)], aria: `${shortDate(day)}, ${c.name},`,
        hours: hours.filter((a) => a.weekday === weekday && a.coach_id === c.id), items: rows.filter((x) => x.coach_id === c.id), projected: proj.filter((x) => x.coach_id === c.id) })));
      if (!coachFilterId) cols.push(dayCol(day, (weekday, off) => ({ key: 'none', coach_id: null, offs: [], head: [h('span', { class: 'sc-grid-dayname' }, 'Nobody set'), h('span', { class: 'sc-grid-daynum sc-grid-who' }, 'No coach')], aria: `${shortDate(day)}, no coach,`,
        hours: hours.filter((a) => a.weekday === weekday && (!a.coach_id || !known.has(a.coach_id))), items: rows.filter((x) => !x.coach_id || !known.has(x.coach_id)), projected: proj.filter((x) => !x.coach_id || !known.has(x.coach_id)) })));
      return cols;
    }
    return Array.from({ length: 7 }, (_, i) => addDaysStr(week, i)).map((d) => dayCol(d, (weekday, off) => ({ key: d, offs: off.filter((t) => t.user_id).map((t) => ({ ...t, label: `${(t.coach_name ?? 'Coach').split(' ')[0]} off` })),
      head: [h('span', { class: 'sc-grid-dayname' }, DAY_NAMES[weekday]), h('span', { class: 'sc-grid-daynum' }, String(Number(d.slice(8))))],
      hours: hours.filter((a) => a.weekday === weekday), items: rows.filter((x) => bizDay(x.starts_at) === d), projected: proj.filter((x) => x.date === d) })));
  };
  const COLOR_NAMES = { group: 'Group', camp: 'Camp', clinic: 'Clinic', team: 'Team', private: 'Private', evaluation: 'Evaluation' };
  const legend = () => {
    if (color === 'coach') return h('div', { class: 'sc-legend', 'aria-label': 'Colours' }, [...coaches.map((c, i) => h('span', null, h('span', { class: `sc-swatch sc-swatch--c${i % COACH_COLORS}` }), c.name)), h('span', null, h('span', { class: 'sc-swatch sc-swatch--cnone' }), 'No coach')]);
    if (color === 'kind') return h('div', { class: 'sc-legend', 'aria-label': 'Colours' }, Object.entries(COLOR_NAMES).map(([k, label]) => h('span', null, h('span', { class: `sc-swatch sc-swatch--${k}` }), label)));
    // By class: every class and one-off session on screen, each with its own colour.
    const seen = new Map();
    for (const x of [...sched.data, ...(sched.projected ?? [])]) { const key = `${x.name}|${x.color ?? ''}`; if (!seen.has(key)) seen.set(key, { name: x.name, color: x.color }); }
    return h('div', { class: 'sc-legend', 'aria-label': 'Colours' }, [...seen.values()].sort((a, b) => a.name.localeCompare(b.name)).map((c) => h('span', null, h('span', { class: 'sc-swatch', style: c.color ? `background:${c.color}` : '' }), c.name)));
  };
  // A click on a block (owner's ask: see what the class is): the quick look, with the description families read, then
  // Open for the roster and the rest.
  const quickLook = (x) => {
    const st = x.projected ? 'planned' : sessionState(x);
    const dialog = document.getElementById('dialog');
    const line = (label, val) => (val ? h('div', { class: 'row', style: 'gap:8px;align-items:baseline' }, h('span', { class: 'small muted', style: 'min-width:64px' }, label), h('span', null, val)) : null);
    teamDialog(x.name, h('div', { class: 'stack', style: 'gap:10px' },
      h('div', { class: 'row wrap', style: 'gap:6px' }, kindBadge(x.kind), x.projected ? h('span', { class: 'dp-badge dp-badge--muted' }, 'Planned') : st === 'live' ? h('span', { class: 'dp-badge dp-badge--good' }, 'On now') : st === 'done' ? h('span', { class: 'dp-badge dp-badge--muted' }, 'Done') : null,
        !x.projected && x.booked_count >= x.capacity ? h('span', { class: 'dp-badge dp-badge--neutral' }, 'Full') : null, x.unpaid_count ? h('span', { class: 'dp-badge dp-badge--warn' }, `${x.unpaid_count} unpaid`) : null),
      x.description ? h('p', { style: 'margin:0;white-space:pre-wrap' }, x.description) : h('p', { class: 'small muted', style: 'margin:0' }, leads() ? 'No description yet. Families see the description when they book: add one in Edit' + (x.series_id ? ' on the class.' : ' session.') : 'No description yet.'),
      x.day_note ? h('p', { class: 'strong', style: 'margin:0;white-space:pre-wrap' }, `This day: ${x.day_note}`) : null,
      line('When', `${dayOf(x.starts_at)} · ${timeOf(x.starts_at)}–${timeOf(x.ends_at)}`), line('Where', x.location_name), line('Coach', x.coach_name ?? 'No coach set'),
      line('Spots', x.projected ? `${x.capacity} spots · planned from the class list, created 8 weeks ahead` : `${x.booked_count} of ${x.capacity} booked${x.waitlist_count ? ` · ${x.waitlist_count} waitlisted` : ''}`)),
      [...(x.projected ? [] : [{ label: 'Open session', variant: 'primary', onClick: () => { location.hash = `#/schedule/${x.id}`; } }]),
        ...(leads() && x.series_id ? [{ label: 'Edit class', variant: 'secondary', onClick: () => { const cs = series.data.find((c) => c.id === x.series_id); if (!cs) return; dialog.addEventListener('close', () => setTimeout(() => editSeriesDialog(cs, locs.data, coaches), 0), { once: true }); } }] : []),
        { label: 'Close', variant: 'ghost' }]);
  };
  // A session dropped on a new time, day, coach or length: say what changes, then save it (families are emailed as usual).
  const onDrop = ({ x, column, s: startMins, dur }) => {
    const curDate = bizDay(x.starts_at), curTime = bizTime(x.starts_at), curDur = Math.round((Date.parse(x.ends_at) - Date.parse(x.starts_at)) / 60000);
    const date = column.date, time = hmOf(startMins);
    const changes = {};
    if (date !== curDate) changes.date = date;
    if (time !== curTime) changes.start_time = time;
    if (dur !== curDur) changes.duration_min = dur;
    if (view === 'day' && (column.coach_id ?? null) !== (x.coach_id ?? null)) changes.coach_id = column.coach_id ?? null;
    if (!Object.keys(changes).length) return render();
    const coachName = (id) => (id ? coaches.find((c) => c.id === id)?.name ?? 'that coach' : 'no coach');
    const lines = [];
    if (changes.date || changes.start_time) lines.push(`From ${shortDate(curDate)} ${hm12(curTime)} to ${shortDate(date)} ${hm12(time)}.`);
    if (changes.duration_min) lines.push(`Length ${curDur} min → ${dur} min.`);
    if ('coach_id' in changes) lines.push(`Coach ${coachName(x.coach_id)} → ${coachName(changes.coach_id)}.`);
    const notify = h('input', { type: 'checkbox', checked: true });
    let saved = false;
    const d = teamDialog(`Move ${x.name}?`, h('div', { class: 'stack' }, lines.map((t) => h('p', { style: 'margin:0' }, t)),
      x.booked_count && (changes.date || changes.start_time) ? h('label', { class: 'row small', style: 'gap:8px;min-height:44px' }, notify, h('span', null, `Email the ${nplural(x.booked_count, 'booked family', 'booked families')} about the new time`)) : null),
      [{ label: 'Save', variant: 'primary', onClick: async () => {
        const r = await saveAnyway((c) => patch(`/v1/sessions/${x.id}`, { ...changes, notify: notify.checked, ...c }));
        if (!r) return false;
        saved = true;
        toast([`Saved: ${r.changed.join(', ')}.`, r.families_emailed ? `${nplural(r.families_emailed, 'family', 'families')} emailed.` : null].filter(Boolean).join(' '));
        render();
      } }, { label: 'Cancel', variant: 'ghost' }]);
    d.addEventListener('close', () => { if (!saved) render(); }, { once: true });
  };
  const draw = () => {
    const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const rows = sched.data.filter((x) => words.every((w) => `${x.name} ${x.location_name} ${x.coach_name ?? 'no coach set'}`.toLowerCase().includes(w)));
    const booked = rows.reduce((t, x) => t + x.booked_count, 0), unpaid = rows.reduce((t, x) => t + x.unpaid_count, 0), wait = rows.reduce((t, x) => t + x.waitlist_count, 0);
    totals.textContent = [nplural(rows.length, 'session'), `${booked} booked`, unpaid ? `${unpaid} unpaid` : null, wait ? `${wait} waitlisted` : null].filter(Boolean).join(' · ');
    const byDay = new Map();
    for (const x of rows) { const d = bizDay(x.starts_at); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(x); }
    const now = new Date().toISOString();
    // Past the 8-week horizon the classes are projected from their series: shown as planned lines, nothing to open or book yet.
    for (const x of (sched.projected ?? []).filter((x) => words.every((w) => `${x.name} ${x.location_name} ${x.coach_name ?? 'no coach set'}`.toLowerCase().includes(w)))) { if (!byDay.has(x.date)) byDay.set(x.date, []); byDay.get(x.date).push(x); }
    const ordered = [...byDay].sort(([a], [b]) => (a < b ? -1 : 1));
    if (view !== 'list') {
      const proj = (sched.projected ?? []).filter((x) => words.every((w) => `${x.name} ${x.location_name} ${x.coach_name ?? 'no coach set'}`.toLowerCase().includes(w)));
      return fill(list, timeGrid({ columns: buildColumns(rows, proj), canAdd: leads() && locs.data.length > 0, canDrag: leads(), onSlot: (c, hm) => onSlot(c, hm), onDrop, byCoach: color === 'coach', byClass: color === 'class', coachIndex: (id) => Math.max(0, coaches.findIndex((c) => c.id === id)) % COACH_COLORS, onOpen: quickLook }),
        legend(),
        h('p', { class: 'small muted', style: 'margin:0' }, `${leads() ? 'Click an empty time to add a class, a one-time session or hours there. Drag a session to move it, or its bottom edge to change its length (you confirm before anything is saved). ' : ''}Shaded bands are hours parents can book privates and evaluations in; dashed blocks are weekly classes planned past the 8-week horizon.`));
    }
    fill(list, byDay.size ? ordered.map(([d, xs]) => panel(`${dayOf(bizIso(d, '12:00'))}${d === today ? ' · Today' : ''}`, {}, xs.map((x) => (x.projected ? projectedRow(x) : sessionRow(x, { showState: d <= today, state: sessionState(x, now) })))))
      : h('div', { class: 'empty' }, words.length ? `Nothing ${view === 'day' ? 'on this day' : 'in these 7 days'} matches "${search.value.trim()}".` : onlyCoach ? `${coaches.find((c) => c.id === onlyCoach)?.name ?? 'This coach'} doesn't lead anything in these 7 days.` : mine ? 'You don\'t lead anything in these 7 days. Untick My sessions to see everything.' : 'Nothing scheduled in these 7 days.'));
  };
  let t = null;
  search.addEventListener('input', () => {
    draw();
    clearTimeout(t);
    t = setTimeout(() => { const p = hashQuery(); if (search.value.trim()) p.set('q', search.value.trim()); else p.delete('q'); const s = p.toString(); history.replaceState(null, '', `#/schedule${s ? `?${s}` : ''}`); lastScheduleHash = location.hash; }, 300);
  });
  draw();

  const weekLabel = `${shortDate(week)} – ${shortDate(addDaysStr(week, 6))}`;
  // The controls sit in even rows across the whole width (owner: "fill the page better so it looks more even and
  // symmetrical"): Day / Week / List on the left half, Colour on the right, each cell the same width (.sc-bar in styles.css).
  const viewToggle = h('div', { class: 'sc-bar-row sc-bar-halves' },
    h('div', { class: 'sc-bar-cells tm-views', role: 'group', 'aria-label': 'How to show the schedule' },
      [['day', 'Day'], ['week', 'Week'], ['list', 'List']].map(([k, label]) => h('button', { type: 'button', class: 'tm-view', 'aria-pressed': String(view === k), onClick: () => go({ view: k === 'week' ? null : k, day: k === 'day' ? day : null }) }, label))),
    view === 'list' ? h('div') : h('div', { class: 'sc-bar-cells tm-views', role: 'group', 'aria-label': 'Colour by' }, h('span', { class: 'small muted sc-bar-label' }, 'Colour:'),
      [['class', 'Class'], ['kind', 'Type'], ['coach', 'Coach']].map(([k, label]) => h('button', { type: 'button', class: 'tm-view', 'aria-pressed': String(color === k), onClick: () => go({ color: k === 'class' ? null : k }) }, label))));
  // The month calendar (owner's ask: click a day and go there, at least a year ahead): sessions per day, projected
  // classes past the horizon in a lighter tone, the week on screen outlined, a jump menu two years wide.
  const calUi = { month: week.slice(0, 7) };
  const calBody = h('div', { class: 'sc-cal' });
  const calTitle = h('span', { class: 'strong', style: 'min-width:150px;text-align:center' });
  const monthLabel = (m) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const addMonths = (m, n) => { const [y, mo] = m.split('-').map(Number); const t = y * 12 + (mo - 1) + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
  const jump = select(Array.from({ length: 31 }, (_, i) => addMonths(today.slice(0, 7), i - 6)).map((m) => [m, monthLabel(m)]), { value: calUi.month, 'aria-label': 'Jump to a month', style: 'width:auto' });
  async function drawCal() {
    calTitle.textContent = monthLabel(calUi.month);
    jump.value = calUi.month;
    let mv;
    try { mv = await get(`/v1/schedule/month?${new URLSearchParams({ ...Object.fromEntries(monthParams), month: calUi.month })}`); } catch (e) { return fill(calBody, h('p', { class: 'warn-text small' }, e.message)); }
    const byDate = new Map(mv.days.map((d) => [d.date, d]));
    const first = `${calUi.month}-01`, lead = new Date(`${first}T12:00:00Z`).getUTCDay();   // Sunday first, like the week grid
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push(h('div', { class: 'sc-cal-pad' }));
    for (let d = first; d.slice(0, 7) === calUi.month; d = addDaysStr(d, 1)) {
      const x = byDate.get(d), inWeek = view === 'day' ? d === day : d >= week && d <= addDaysStr(week, 6), past = d < today;
      const n = x ? x.sessions + x.projected : 0;
      cells.push(h('button', { type: 'button', class: `sc-cal-day${d === today ? ' is-today' : ''}${inWeek ? ' in-week' : ''}${past ? ' is-past' : ''}${x?.projected && !x.sessions ? ' is-planned' : ''}`,
        'aria-label': `${shortDate(d)}: ${n ? `${nplural(x.sessions, 'session')}${x.projected ? `, ${x.projected} planned` : ''}${x.booked ? `, ${x.booked} booked` : ''}` : 'nothing scheduled'}. Show this week.`, 'aria-pressed': String(view === 'day' ? d === day : d === week),
        onClick: () => go(view === 'day' ? { day: d } : { week: d }) },
        h('span', { class: 'sc-cal-num' }, String(Number(d.slice(8)))),
        n ? h('span', { class: 'sc-cal-count' }, `${n}${x.projected && !x.sessions ? '*' : ''}`) : null,
        x?.booked ? h('span', { class: 'sc-cal-booked' }, `${x.booked} booked`) : null));
    }
    fill(calBody, h('div', { class: 'sc-cal-head' }, DAY_NAMES.map((d) => h('span', null, d))), h('div', { class: 'sc-cal-grid' }, cells),
      h('p', { class: 'small muted', style: 'margin:0' }, `${view === 'day' ? 'Click a day to show it.' : 'Click a day to show its week, Sunday to Saturday.'} Sessions exist 8 weeks ahead (to ${shortDate(mv.horizon)}); past that, * counts the weekly classes planned from your class list, created as the date nears.`));
  }
  jump.addEventListener('change', () => { calUi.month = jump.value; drawCal(); });
  const calPanel = h('details', { class: 'dp-panel sc-cal-wrap', open: true },
    h('summary', { class: 'row wrap', style: 'gap:8px;align-items:center;cursor:pointer' }, h('h2', { class: 'dp-panel-title grow', style: 'margin:0' }, 'Calendar'),
      btn('‹', (e) => { e.preventDefault(); calUi.month = addMonths(calUi.month, -1); drawCal(); }, 'ghost', { 'aria-label': 'Previous month' }), calTitle, btn('›', (e) => { e.preventDefault(); calUi.month = addMonths(calUi.month, 1); drawCal(); }, 'ghost', { 'aria-label': 'Next month' }),
      btn('This month', (e) => { e.preventDefault(); calUi.month = today.slice(0, 7); drawCal(); }, 'ghost'), jump),
    calBody);
  drawCal();
  const weekNav = view === 'day' ? h('div', { class: 'row wrap', style: 'gap:8px;align-items:center' },
    btn('Previous day', () => go({ day: addDaysStr(day, -1) }), 'secondary', { 'aria-label': 'Previous day' }),
    h('span', { class: 'strong', style: 'min-width:170px;text-align:center' }, `${dayOf(bizIso(day, '12:00'))}${day === today ? ' · Today' : ''}`),
    btn('Next day', () => go({ day: addDaysStr(day, 1) }), 'secondary', { 'aria-label': 'Next day' }),
    day !== today ? btn('Today', () => go({ day: null }), 'ghost') : null)
  : h('div', { class: 'sc-bar-row sc-bar-nav' },
    btn('Previous week', () => go({ week: addDaysStr(week, -7) }), 'secondary', { 'aria-label': 'Previous week' }),
    h('span', { class: 'strong sc-bar-title' }, weekLabel),
    btn('Next week', () => go({ week: addDaysStr(week, 7) }), 'secondary', { 'aria-label': 'Next week' }),
    week !== sundayOf(today) ? btn('This week', () => go({ week: null }), 'ghost') : h('span'));
  const types = h('div', { class: 'sc-bar-row sc-bar-cells sc-bar-types tm-views', role: 'group', 'aria-label': 'Type of session' },
    [['', 'All'], ['group', 'Group'], ['camp', 'Camps'], ['clinic', 'Clinics'], ['team', 'Team'], ['private', 'Privates'], ['evaluation', 'Evaluations']].map(([k, label]) =>
      h('button', { type: 'button', class: 'tm-view', 'aria-pressed': String(kind === k), onClick: () => go({ kind: k }) }, label)));
  const placeSel = select([['', 'Every place'], ...locs.data.map((l) => [l.id, l.name])], { value: loc, 'aria-label': 'Place' });
  placeSel.addEventListener('change', () => go({ loc: placeSel.value }));
  let whoCtl = null;
  if (isOwner()) {
    whoCtl = select([['', 'Every coach'], ...coaches.map((c) => [c.id, c.name])], { value: onlyCoach ?? '', 'aria-label': 'Show sessions led by' });
    whoCtl.addEventListener('change', () => go({ coach: whoCtl.value, mine: null }));
  } else if (onlyCoach) {
    whoCtl = h('span', { class: 'small' }, `${coaches.find((c) => c.id === onlyCoach)?.name ?? 'This coach'}'s sessions · `, h('a', { href: '#/schedule' }, 'Show everyone'));
  } else if (leads()) {
    const box = h('input', { type: 'checkbox', checked: mine });
    box.addEventListener('change', () => go({ mine: box.checked ? '1' : null }));
    whoCtl = h('label', { class: 'row small', style: 'gap:8px;min-height:44px' }, box, h('span', null, 'My sessions only'));
  }
  const filterBar = h('div', { class: 'sc-bar' },
    weekNav,
    h('div', { class: `sc-bar-row sc-bar-find${whoCtl ? '' : ' sc-bar-find--two'}` }, search, placeSel, whoCtl),
    types, viewToggle, totals);

  // Add a class, camp or clinic (owners and coaches).
  const f = { name: input({ maxlength: '80' }), kind: select([['group', 'Weekly group class'], ['camp', 'Camp'], ['clinic', 'Clinic'], ['team', 'Team session'], ['evaluation', 'Evaluation day']]), loc: select(locs.data.map((l) => [l.id, l.name])),
    time: input({ type: 'time', value: '17:00' }), dur: input({ type: 'number', value: '60', min: '10' }), cap: input({ type: 'number', value: '12', min: '1' }), ageMin: input({ type: 'number', placeholder: 'Any' }), ageMax: input({ type: 'number', placeholder: 'Any' }),
    dropIn: input({ type: 'number', step: '0.01', placeholder: 'Not sold singly' }), reg: input({ type: 'number', step: '0.01', placeholder: 'Camps and clinics' }),
    start: input({ type: 'date', value: today }), end: input({ type: 'date' }), desc: input({ placeholder: 'What athletes will work on' }),
    coach: coachPicker(coaches, state.user.role === 'coach' ? state.user.id : '', null) };
  const days = DAY_NAMES.map((d, i) => h('label', { class: 'row small', style: 'gap:6px;min-height:44px' }, h('input', { type: 'checkbox', value: String(i) }), d));
  const dayNotes = dayNotesFields(days);
  const dollars = (el) => (el.value === '' ? undefined : Math.round(Number(el.value) * 100));
  const form = h('form', { class: 'stack', onSubmit: (e) => { e.preventDefault(); busy(e.submitter, async () => {
    const weekdays = days.map((l) => l.querySelector('input')).filter((i) => i.checked).map((i) => Number(i.value));
    const x = await saveAnyway((c) => post('/v1/class-series', { name: f.name.value, kind: f.kind.value, location_id: f.loc.value, weekdays, start_time: f.time.value, duration_min: Number(f.dur.value), capacity: Number(f.cap.value),
      age_min: f.ageMin.value ? Number(f.ageMin.value) : undefined, age_max: f.ageMax.value ? Number(f.ageMax.value) : undefined, drop_in_cents: dollars(f.dropIn), registration_cents: dollars(f.reg),
      start_date: f.start.value, end_date: f.end.value || undefined, description: f.desc.value || undefined, day_notes: dayNotes.value(), coach_id: f.coach.value || null, ...c }));
    if (!x) return;
    toast(`${x.name} added: ${x.upcoming_sessions} sessions on the schedule.`); render();
  }); } },
    h('div', { class: 'form-grid', style: 'grid-template-columns:repeat(auto-fit,minmax(180px,1fr))' }, field('Name', f.name), field('Type', f.kind), field('Coach', f.coach, 'Leads every session. Swap in a sub on a single session.')),
    h('fieldset', { style: 'border:0;padding:0;margin:0' }, h('legend', { class: 'dp-label' }, 'Days'), h('div', { class: 'row wrap', style: 'gap:12px' }, days)),
    h('div', { class: 'form-grid cols-3' }, field('Starts', f.time), field('Minutes', f.dur), field('Spots', f.cap)),
    h('div', { class: 'form-grid cols-4' }, field('Min age', f.ageMin), field('Max age', f.ageMax), field('Drop-in ($)', f.dropIn), field('Registration ($)', f.reg)),
    h('div', { class: 'form-grid' }, field('Where', f.loc), field('First day', f.start), field('Last day', f.end, 'Leave empty for weekly classes that keep going.')),
    field('Description (parents see this)', f.desc, 'The same line on every session.'),
    dayNotes,
    h('div', null, btn('Add to schedule', null, 'primary', { type: 'submit' })));
  const addPanel = panel('Add a class, camp or clinic', { subtitle: 'Sessions are created automatically. Weekly classes are always scheduled 8 weeks ahead.' }, form);

  // One session that isn't part of a class: a makeup, a one-time clinic. The staff note is for staff only.
  const o = { name: input({ maxlength: '80', placeholder: 'Like Makeup speed session' }), kind: select([['group', 'Group'], ['clinic', 'Clinic'], ['private', 'Private'], ['evaluation', 'Evaluation'], ['team', 'Team']]),
    loc: select(locs.data.map((l) => [l.id, l.name])), date: input({ type: 'date', value: today, min: today }), time: input({ type: 'time', value: '17:00' }), dur: input({ type: 'number', value: '60', min: '10' }), cap: input({ type: 'number', value: '12', min: '1' }),
    dropIn: input({ type: 'number', step: '0.01', placeholder: 'Leave empty if not sold' }), note: input({ maxlength: '500', placeholder: 'Only staff see this' }), desc: input({ maxlength: '2000', placeholder: 'What it is and who it\'s for' }), coach: coachPicker(coaches, state.user.role === 'coach' ? state.user.id : '', null) };
  const oneForm = h('form', { class: 'stack', onSubmit: (e) => { e.preventDefault(); busy(e.submitter, async () => {
    if (o.date.value && o.date.value < bizDate()) throw new Error('Pick today or a later date.');
    const x = await saveAnyway((c) => post('/v1/sessions', { name: o.name.value, kind: o.kind.value, location_id: o.loc.value, date: o.date.value, start_time: o.time.value, duration_min: Number(o.dur.value), capacity: Number(o.cap.value),
      coach_id: o.coach.value || null, staff_note: o.note.value || undefined, description: o.desc.value.trim() || undefined, ...(isOwner() ? { drop_in_cents: dollars(o.dropIn) } : {}), ...c }));
    if (!x) return;
    toast(`${x.name} added for ${tzFmt(x.starts_at, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.`); location.hash = `#/schedule/${x.id}`;
  }); } },
    h('div', { class: 'form-grid', style: 'grid-template-columns:repeat(auto-fit,minmax(160px,1fr))' }, field('Name', o.name), field('Type', o.kind), field('Coach', o.coach), field('Where', o.loc)),
    h('div', { class: 'form-grid cols-4' }, field('Date', o.date), field('Starts', o.time), field('Minutes', o.dur), field('Spots', o.cap)),
    field('Description (parents see this)', o.desc, 'Shown when anyone clicks the session on the schedule, in the Athlete app and on Book now. A colour is picked for it.'),
    h('div', { class: 'form-grid' }, isOwner() ? field('Drop-in ($)', o.dropIn) : null, field('Staff note', o.note, 'Why it\'s on, who it\'s for. Families don\'t see it.')),
    h('div', null, btn('Add session', null, 'primary', { type: 'submit' })));
  const onePanel = panel('Add one session', { subtitle: 'A makeup or one-time session that isn\'t part of a weekly class.' }, oneForm);
  addPanel.hidden = true; onePanel.hidden = true;
  // One green button on the page: opening a form hands it to that form's Save.
  const addBtn = btn('Add class or camp', () => open(addPanel, f.name), 'primary');
  const oneBtn = btn('Add one session', () => open(onePanel, o.name), 'secondary');
  function open(p, focusEl) {
    addPanel.hidden = p !== addPanel; onePanel.hidden = p !== onePanel;
    addBtn.className = 'dp-btn dp-btn--secondary';
    p.scrollIntoView({ behavior: 'smooth' }); focusEl.focus({ preventScroll: true });
  }
  // A click on an empty time in the grid: what goes there? The class and session forms open filled in with that day
  // and time; hours for privates or evaluations are added right here (the same as Hours & settings).
  const hoursDialog = (d, hm, coachId) => {
    const weekday = new Date(`${d}T12:00:00Z`).getUTCDay(), from = minsOf(hm);
    const a = { kind: select([['private', 'Private training'], ['evaluation', 'Evaluations']]), loc: select(locs.data.map((l) => [l.id, l.name])), from: input({ type: 'time', value: hm }), to: input({ type: 'time', value: hmOf(Math.min(from + 60, GRID.to)) }),
      len: input({ type: 'number', value: '60', min: '15', step: '15' }), price: input({ type: 'number', step: '0.01', placeholder: 'Evaluations' }), coach: coachPicker(coaches, coachId !== undefined ? coachId ?? '' : state.user.role === 'coach' ? state.user.id : '', null) };
    const dayBoxes = DAY_NAMES.map((name, i) => h('label', { class: 'row small', style: 'gap:6px;min-height:44px' }, h('input', { type: 'checkbox', value: String(i), checked: i === weekday }), name));
    teamDialog(`Hours on ${DAY_NAMES[weekday]}s from ${hm12(hm)}`, h('div', { class: 'stack' },
      h('p', { class: 'small muted', style: 'margin:0' }, 'Parents book open times in these hours in the Athlete app, every week. Hours with a coach are blocked by anything that coach leads; hours with no coach by anything at that place.'),
      h('div', { class: 'form-grid', style: 'grid-template-columns:repeat(auto-fit,minmax(150px,1fr))' }, field('For', a.kind), field('Where', a.loc), field('Coach', a.coach)),
      h('fieldset', { style: 'border:0;padding:0;margin:0' }, h('legend', { class: 'dp-label' }, 'Days'), h('div', { class: 'row wrap', style: 'gap:12px' }, dayBoxes)),
      h('div', { class: 'form-grid', style: 'grid-template-columns:repeat(auto-fit,minmax(120px,1fr))' }, field('From', a.from), field('To', a.to), field('Minutes each', a.len), field('Price ($)', a.price))),
      [{ label: 'Add hours', variant: 'primary', onClick: async () => {
        const weekdays = dayBoxes.map((l) => l.querySelector('input')).filter((i) => i.checked).map((i) => Number(i.value));
        if (!weekdays.length) throw new Error('Tick at least one day.');
        const r = await saveAnyway((c) => post('/v1/availability', { kind: a.kind.value, location_id: a.loc.value, weekdays, start_time: a.from.value, end_time: a.to.value, slot_minutes: Number(a.len.value), price_cents: a.price.value ? Math.round(Number(a.price.value) * 100) : undefined, coach_id: a.coach.value || null, ...c }));
        if (!r) return false;
        toast(`Hours added on ${r.added.map((x) => DAY_NAMES[x.weekday]).join(', ')}.`); render();
      } }, { label: 'Cancel', variant: 'ghost' }]);
  };
  onSlot = (column, hm) => {
    const d = column.date, weekday = column.weekday, dialog = document.getElementById('dialog'), coachId = column.coach_id;   // a coach column in day view presets the coach
    const presetCoach = (sel) => { if (coachId !== undefined && [...sel.options].some((o) => o.value === (coachId ?? ''))) sel.value = coachId ?? ''; };
    // The next dialog opens once this one's close has cleared it (the close event comes after close()).
    const choice = (label, sub, run) => h('button', { type: 'button', class: 'sc-choice', onClick: () => { dialog.addEventListener('close', () => setTimeout(run, 0), { once: true }); dialog.close(); } }, h('span', { class: 'strong' }, label), h('span', { class: 'small muted' }, sub));
    teamDialog(`${shortDate(d)} at ${hm12(hm)}`, h('div', { class: 'stack', style: 'gap:8px' },
      choice('A weekly class, camp or clinic', `Every ${DAY_NAMES[weekday]} at ${hm12(hm)} from ${d < today ? 'today' : shortDate(d)}. Sessions are created 8 weeks ahead.`, () => {
        for (const l of days) { const i = l.querySelector('input'); i.checked = Number(i.value) === weekday; }
        f.start.value = d < today ? today : d; f.time.value = hm; presetCoach(f.coach); open(addPanel, f.name);
      }),
      d < today ? null : choice('One session', `A makeup or one-time session on ${shortDate(d)} at ${hm12(hm)}.`, () => { o.date.value = d; o.time.value = hm; presetCoach(o.coach); open(onePanel, o.name); }),
      choice('Hours for privates or evaluations', `Times parents can book, every ${DAY_NAMES[weekday]} from ${hm12(hm)}.`, () => hoursDialog(d, hm, coachId))),
      [{ label: 'Cancel', variant: 'ghost' }]);
  };

  const seriesCoach = (x) => {
    if (!leads()) return h('span', { class: 'small muted' }, x.coach_name ?? 'No coach set');
    const sel = coachPicker(coaches, x.coach_id, x.coach_name, { 'aria-label': `Coach for ${x.name}`, style: 'width:auto;max-width:180px' });
    sel.addEventListener('change', () => busy(sel, async () => {
      if (!(await saveAnyway((c) => patch(`/v1/class-series/${x.id}`, { coach_id: sel.value || null, ...c })))) return render();
      toast(sel.value ? `${sel.selectedOptions[0].textContent} now leads ${x.name}. Sessions with a sub keep their sub.` : `${x.name} has no coach set.`); render();
    }));
    return sel;
  };
  const seriesList = series.data.length ? series.data.map((x) => h('div', { class: 'list-item', style: 'flex-wrap:wrap' },
    h('div', { class: 'grow stack-tight', style: 'min-width:200px' }, h('span', { class: 'strong' }, h('span', { class: 'sc-swatch', style: x.color ? `background:${x.color}` : '', 'aria-hidden': 'true' }), x.name), h('span', { class: 'small muted' }, `${x.weekdays.map((d) => DAY_NAMES[d]).join(', ')} ${hm12(x.start_time)} · ${x.duration_min} min · ${x.location_name} · ${x.capacity} spots${x.age_min || x.age_max ? ` · ages ${x.age_min ?? ''}–${x.age_max ?? ''}` : ''}${x.enrolled_count ? ` · ${x.enrolled_count} ${x.kind === 'group' ? 'standing' : 'registered'}` : ''}${x.end_date ? ` · until ${ymd(x.end_date)}` : ''}`)),
    seriesCoach(x), kindBadge(x.kind),
    leads() ? btn('Edit', () => editSeriesDialog(x, locs.data, coaches), 'outline', { 'aria-label': `Edit ${x.name}` }) : null,
    leads() ? btn('Archive', (e) => { if (confirm(`Archive ${x.name}? Future sessions are canceled, credits returned and families emailed.`)) busy(e.currentTarget, async () => { await patch(`/v1/class-series/${x.id}`, { active: false }); toast('Archived.'); render(); }); }, 'ghost', { 'aria-label': `Archive ${x.name}` }) : null))
    : [h('p', { class: 'muted' }, 'No classes yet.')];

  fill(main,
    header('Schedule', 'The week or one day, 4 am to 10 pm in 15-minute rows: classes, camps, clinics, privates, evaluations and bookable hours.', h('div', { class: 'row wrap' }, h('a', { class: 'dp-btn dp-btn--secondary', href: '#/schedule/open-gym' }, 'Open gym'), h('a', { class: 'dp-btn dp-btn--secondary', href: '#/schedule/setup' }, 'Hours & settings'),
      leads() ? btn('My calendar', () => myCalendarDialog(), 'secondary') : null,
      leads() && locs.data.length ? oneBtn : null, leads() && locs.data.length ? addBtn : null)),
    locs.data.length ? null : h('div', { class: 'empty' }, 'Add a location in Point of sale setup before scheduling.'),
    filterBar, list, calPanel,
    panel('Classes & camps', { subtitle: leads() ? 'Edit a class and every upcoming session follows.' : null }, ...seriesList),
    leads() && locs.data.length ? [onePanel, addPanel] : null);
}

// Edit one session: a sub, a new time or place (families can be emailed), spots, the staff note.
function editSessionDialog(x, locs, coaches, again) {
  const f = { name: input({ value: x.name, maxlength: '80' }), date: input({ type: 'date', value: bizDay(x.starts_at), min: bizDate() }), time: input({ type: 'time', value: bizTime(x.starts_at) }),
    dur: input({ type: 'number', min: '10', max: '600', value: String(Math.round((Date.parse(x.ends_at) - Date.parse(x.starts_at)) / 60000)) }), cap: input({ type: 'number', min: String(Math.max(1, x.booked_count)), max: '500', value: String(x.capacity) }),
    loc: select(locs.map((l) => [l.id, l.name]), { value: x.location_id }), coach: coachPicker(coaches, x.coach_id, x.coach_name), note: textarea(x.staff_note ?? '', { maxlength: '500', placeholder: 'Only staff see this' }),
    desc: textarea(x.description ?? '', { maxlength: '2000', placeholder: 'What it is and who it\'s for' }), dayNote: input({ value: x.own_day_note ?? '', maxlength: '300', placeholder: x.series_id && x.day_note && !x.own_day_note ? `${x.day_note} (from the class)` : 'What this day works on' }) };
  const color = x.series_id ? null : colorPicker(x.color);
  const notify = h('input', { type: 'checkbox', checked: true });
  const body = h('div', { class: 'stack' },
    x.series_id ? h('p', { class: 'small muted', style: 'margin:0' }, 'Changes this session only. Edit the class on the Schedule page to change every session.') : null,
    h('div', { class: 'form-grid' }, field('Name', f.name), field('Coach', f.coach, x.series_id ? 'A sub for this session.' : null)),
    h('div', { class: 'form-grid cols-4' }, field('Date', f.date), field('Starts', f.time), field('Minutes', f.dur), field('Spots', f.cap, x.waitlist_count ? 'More spots move the waitlist up.' : x.booked_count ? `${x.booked_count} booked` : null)),
    field('Where', f.loc), field('Staff note', f.note, 'Families don\'t see it.'),
    x.series_id ? (x.description ? h('p', { class: 'small muted', style: 'margin:0' }, `Description (from the class): ${x.description}`) : null) : field('Description (parents see this)', f.desc, 'Shown when anyone clicks the session on the schedule, in the Athlete app and on Book now.'),
    field('Note for this day (parents see this)', f.dayNote, x.series_id ? 'Just this session, under the description. Leave it empty to show the class\'s note for this weekday.' : 'Under the description, when anyone clicks the session.'),
    color ? field('Colour on the schedule', color) : null,
    x.booked_count ? h('label', { class: 'row small', style: 'gap:8px;min-height:44px' }, notify, h('span', null, 'Email booked families if the time or place changes')) : null);
  teamDialog('Edit session', body, [{ label: 'Save changes', variant: 'primary', onClick: async () => {
    const r = await saveAnyway((c) => patch(`/v1/sessions/${x.id}`, { name: f.name.value, date: f.date.value, start_time: f.time.value, duration_min: Number(f.dur.value), capacity: Number(f.cap.value), location_id: f.loc.value, coach_id: f.coach.value || null, staff_note: f.note.value, notify: notify.checked, day_note: f.dayNote.value.trim() || null,
      ...(x.series_id ? {} : { description: f.desc.value.trim() || null, color: color.value() }), ...c }));
    if (!r) return false;
    toast([`Saved: ${r.changed.join(', ')}.`, r.promoted ? `${nplural(r.promoted, 'athlete')} moved up from the waitlist.` : null, r.families_emailed ? `${nplural(r.families_emailed, 'family', 'families')} emailed.` : null].filter(Boolean).join(' '));
    again();
  } },
  // Owner's ask: cancel from Edit, this session or the whole class, instead of hunting for the button at the foot of the page.
  { label: 'Cancel this session', variant: 'ghost', onClick: async () => { if (!(await cancelSessionNow(x))) return false; again(); } },
  ...(x.series_id ? [{ label: 'Cancel every session of this class', variant: 'ghost', onClick: async () => { if (!(await cancelSeriesNow({ id: x.series_id, name: x.name }))) return false; again(); } }] : []),
  { label: 'Close', variant: 'ghost' }]);
}
// Cancel one session: asks why (families are emailed, credits come back, drop-ins are refunded). Resolves true when done.
async function cancelSessionNow(x) {
  const reason = prompt(`Cancel ${x.name} on ${dayOf(x.starts_at)}? Tell families why (they'll get an email${x.team ? ', and so will the school or club contact' : ''}). Credits come back and drop-ins are refunded.`, 'Weather');
  if (reason === null) return false;
  const r = await post(`/v1/sessions/${x.id}/cancel`, { reason });
  toast(`Session canceled.${r.families_emailed ? ` ${nplural(r.families_emailed, 'family', 'families')} emailed.` : ''}${r.team_contact_emailed ? ' The team contact was emailed.' : ''}`);
  return true;
}
// Cancel every upcoming session of a class: the class comes off the schedule (archived; every family booked on any of
// them gets one email), and the Classes & camps list can put it back. Resolves true when done.
async function cancelSeriesNow(cs) {
  const reason = prompt(`Cancel every upcoming session of ${cs.name}? The class comes off the schedule; you can put it back later from Classes & camps. Tell families why (one email per family). Credits come back and drop-ins are refunded.`, 'The class is no longer running');
  if (reason === null) return false;
  const r = await patch(`/v1/class-series/${cs.id}`, { active: false, reason });
  const c = r.changes ?? {};
  toast(`${cs.name} canceled.${c.canceled ? ` ${nplural(c.canceled, 'session')} canceled.` : ''}${c.families_emailed ? ` ${nplural(c.families_emailed, 'family', 'families')} emailed.` : ''}`);
  return true;
}

// Email everyone booked: "Running 10 minutes late", "Bring your cleats".
function messageDialog(x) {
  const msg = textarea('', { maxlength: '1000', style: 'min-height:120px', placeholder: 'Running 10 minutes late. See you soon!' });
  const wl = h('input', { type: 'checkbox' });
  let sent = false;
  teamDialog(`Email families · ${x.name}`, h('div', { class: 'stack' },
    h('p', { class: 'small muted', style: 'margin:0' }, `${x.team ? 'Everyone booked and every family on the team roster' : 'Everyone booked'} gets one email per family, signed with your name.`),
    field('Message', msg),
    x.waitlist_count ? h('label', { class: 'row small', style: 'gap:8px;min-height:44px' }, wl, h('span', null, `Also the waitlist (${x.waitlist_count})`)) : null),
  [{ label: 'Send email', variant: 'primary', onClick: async () => {
    if (sent) return;
    if (!msg.value.trim()) throw new Error('Write a message first.');
    const r = await post(`/v1/sessions/${x.id}/message`, { message: msg.value, include_waitlist: wl.checked });
    sent = true;
    toast(`Sent to ${nplural(r.sent, 'family', 'families')}.`);
  } }, { label: 'Cancel', variant: 'ghost' }]);
  msg.focus();
}

// The coach's live view of a session: every athlete's workout for today with their own numbers, what they've logged,
// and a swap on the spot for an athlete who can't do an exercise. Refreshes itself every 20 seconds while the session
// is on. Front desk sees it too (no money in it) but doesn't swap.
function livePanel(id, st, canSwap) {
  const box = h('div', { class: 'stack-tight', 'aria-live': 'polite' }, h('p', { class: 'small muted', style: 'margin:0' }, 'Loading…'));
  let library = null, swapping = null, timer = null;
  const exercises = async () => library ?? (library = (await get('/v1/exercises')).data);
  const level = (r) => (r ? h('span', { class: `dp-badge dp-badge--${r.level === 'red' ? 'warn' : r.level === 'yellow' ? 'neutral' : 'good'}`, title: r.headline }, r.level === 'red' ? 'Easy day' : r.level === 'yellow' ? 'Lighter' : 'Ready') : null);
  const swapForm = (a, e) => {
    const pick = input({ list: 'dp-swap-list', placeholder: 'Type the exercise they do instead', 'aria-label': `Exercise instead of ${e.name}`, autocomplete: 'off', style: 'min-width:220px' });
    const reason = input({ placeholder: 'Why (knee, no rack…)', maxlength: '200', 'aria-label': 'Reason', style: 'min-width:160px' });
    const scope = select([['workout', 'This workout only'], ['program', 'The rest of the program']], { 'aria-label': 'How far the swap reaches' });
    const list = h('datalist', { id: 'dp-swap-list' });
    exercises().then((all) => fill(list, all.filter((x) => x.id !== e.exercise_id).map((x) => h('option', { value: x.name }))));
    const form = h('form', { class: 'row wrap', style: 'gap:6px;align-items:center;width:100%', onSubmit: (ev) => { ev.preventDefault(); busy(ev.submitter, async () => {
      const name = pick.value.trim().toLowerCase(), all = await exercises();
      const to = all.find((x) => x.name.toLowerCase() === name);
      if (!to) throw new Error('Pick an exercise from the list (type a few letters of its name).');
      const r = await post(`/v1/clients/${a.client_id}/swaps`, { workout_exercise_id: e.id, exercise_id: to.id, reason: reason.value.trim(), scope: scope.value, session_id: id });
      toast(`${a.name.split(' ')[0]} does ${r.exercise_name} instead of ${r.instead_of}${r.workouts > 1 ? ` in ${r.workouts} workouts` : ''}. Their app shows it now.`);
      swapping = null; draw();
    }); } }, list, pick, reason, scope, btn('Swap', null, 'secondary', { type: 'submit' }), btn('Cancel', () => { swapping = null; draw(); }, 'ghost'));
    setTimeout(() => pick.focus(), 0);
    return form;
  };
  const exLine = (a, e) => {
    const isSwapping = swapping === `${a.client_id}:${e.id}`;
    const setsText = e.done ? `${e.sets_logged || e.target_sets} of ${e.target_sets} sets ✓` : e.sets_logged ? `${e.sets_logged} of ${e.target_sets} sets` : `${e.target_sets} ${e.target_sets === 1 ? 'set' : 'sets'}${e.planned_sets ? ` today (${e.planned_sets} planned)` : ''}`;
    return h('div', { class: 'list-item small', style: 'flex-wrap:wrap;padding:6px 0' },
      h('span', { class: e.done ? 'good-text' : 'muted', style: 'width:18px', 'aria-hidden': 'true' }, e.done ? '✓' : e.sets_logged ? '·' : ''),
      h('div', { class: 'grow stack-tight', style: 'min-width:200px' },
        h('span', null, h('span', { class: 'strong' }, `${e.group_tag ? `${e.group_tag.replace(/^[A-Z]/, "")} ` : ""}${e.name}`), e.swapped ? h('span', { class: 'muted' }, ` instead of ${e.swapped.from}${e.swapped.reason ? ` (${e.swapped.reason})` : ''}`) : null),
        h('span', { class: 'muted' }, [e.prescription, e.details, e.load ? (e.load.missing ? 'No tested max yet' : e.load.text) : null, e.progression ? `progression ${e.progression}` : null, setsText].filter(Boolean).join(' · '))),
      canSwap && !a.logged && !isSwapping ? (e.swapped ? btn('Undo swap', (ev) => busy(ev.currentTarget, async () => { await del(`/v1/swaps/${e.swapped.id}`); toast(`Back to ${e.swapped.from}.`); draw(); }), 'ghost') : btn('Swap', () => { swapping = `${a.client_id}:${e.id}`; draw(); }, 'ghost', { 'aria-label': `Swap ${e.name} for ${a.name}` })) : null,
      isSwapping ? swapForm(a, e) : null);
  };
  const row = (a) => {
    const w = a.workout;
    const what = !w ? h('span', { class: 'small warn-text' }, a.program_progress ? 'Program complete: nothing left to do. Put a workout on the screen.' : 'No program, and no workout on the screen.')
      : h('span', { class: 'small muted' }, `${w.source === 'screen' ? 'From the screen: ' : ''}${w.title} · ${w.program_name}, week ${w.week} day ${w.day}${a.program_progress ? ` · ${a.program_progress.completed} of ${a.program_progress.total} done` : ''}${w.warmup || w.cooldown ? ` · ${[w.warmup ? `warm-up ${w.warmup}` : null, w.cooldown ? `cool-down ${w.cooldown}` : null].filter(Boolean).join(', ')}` : ''}`);
    const progress = a.logged ? h('span', { class: 'dp-badge dp-badge--good' }, `Logged${a.on_screen ? ' on the screen' : ''}${a.sets_logged ? ` · ${a.sets_logged} sets` : ''}${a.effort ? ` · effort ${a.effort}` : ''}`)
      : a.sets_logged ? h('span', { class: 'dp-badge dp-badge--neutral' }, `${a.exercises_done} of ${a.exercises.length} exercises`) : w ? h('span', { class: 'small muted' }, 'Not logged yet') : null;
    return h('details', { class: 'list-item', style: 'display:block' },
      h('summary', { class: 'row wrap dp-live-sum', style: 'gap:8px;align-items:center;cursor:pointer' },
        h('span', { class: `dp-badge dp-badge--${a.here ? 'good' : 'muted'}`, style: 'min-width:56px;text-align:center' }, a.here ? 'Here' : 'Not yet'),
        h('div', { class: 'grow stack-tight', style: 'min-width:200px' }, h('span', null, h('a', { href: `#/clients/${a.client_id}`, class: 'strong', style: 'color:var(--steel)' }, a.name), a.team ? h('span', { class: 'small muted' }, ' · team') : null), what),
        level(a.readiness), a.game_day?.cut ? h('span', { class: `gw-chip gw-chip--${a.game_day.tone}`, title: a.game_day.cut_text }, `${a.game_day.tone === 'red' ? 'Red' : 'Yellow'} day: ${a.game_day.cut === 'half' ? 'half the sets' : 'one set fewer'}`) : null, progress),
      w ? h('div', { class: 'stack-tight', style: 'margin:8px 0 0 64px' }, a.exercises.map((e) => exLine(a, e))) : null);
  };
  async function draw(fromTimer = false) {
    if (!box.isConnected && timer) { clearInterval(timer); timer = null; return; }
    // A timed refresh waits while the coach is typing a swap (or has a hand on the panel), so nothing typed is lost.
    if (fromTimer && (swapping || box.contains(document.activeElement))) return;
    let live;
    try { live = await get(`/v1/sessions/${id}/live`); } catch (e) { return fill(box, h('p', { class: 'small warn-text', style: 'margin:0' }, e.message)); }
    const open = new Set([...box.querySelectorAll('details[open]')].map((d) => d.dataset.client));
    const rows = live.athletes.map((a) => { const d = row(a); d.dataset.client = a.client_id; if (open.has(a.client_id) || swapping?.startsWith(`${a.client_id}:`)) d.open = true; return d; });
    fill(box, h('p', { class: 'small muted', style: 'margin:0' }, live.athletes.length ? `${live.counts.here} of ${live.counts.athletes} here · ${live.counts.logged} logged${live.counts.started ? ` · ${live.counts.started} started` : ''}${live.screen_workout ? ` · on the screen: ${live.screen_workout.title}` : ''}. Open an athlete to see their exercises${canSwap ? ' and swap one' : ''}.` : 'Nobody is booked yet.'), rows);
  }
  draw();
  if (st === 'live') timer = setInterval(() => draw(true), 20000);
  return panel('Live', { subtitle: st === 'live' ? 'Who\'s here, what each athlete is on today with their own weights and sets, and what they\'ve logged. Updates every 20 seconds.' : st === 'done' ? 'What each athlete did in this session.' : 'Each athlete\'s workout for the session, with their own weights and sets.' }, box);
}

async function viewSession(main, id) {
  const [x, settings, progs, coachList, locs] = await Promise.all([get(`/v1/sessions/${id}`), get('/v1/settings'), get('/v1/programs'), get('/v1/coaches'), get('/v1/locations')]);
  tzName = settings.timezone;
  const again = () => keepPlace(() => viewSession(main, id));
  const now = new Date().toISOString(), st = sessionState(x, now);
  // Who leads this session. Changing it here only changes this one (a sub); the class keeps its coach.
  const coachSel = leads() && x.status === 'scheduled' ? coachPicker(coachList.data, x.coach_id, x.coach_name, { 'aria-label': 'Coach for this session', style: 'width:auto;min-width:200px' }) : null;
  coachSel?.addEventListener('change', () => busy(coachSel, async () => {
    if (!(await saveAnyway((c) => patch(`/v1/sessions/${id}`, { coach_id: coachSel.value || null, ...c })))) return again();
    toast(coachSel.value ? `${coachSel.selectedOptions[0].textContent} leads this session.${x.series_id ? ' The rest of the class keeps its coach.' : ''}` : 'No coach set for this session.'); again();
  }));
  const coachLine = h('div', { class: 'row wrap', style: 'gap:12px;align-items:center' }, h('span', { class: 'dp-label', style: 'margin:0' }, 'Coach'), coachSel ?? h('span', { class: 'strong' }, x.coach_name ?? 'No coach set'),
    x.series_id && coachSel ? h('span', { class: 'small muted' }, 'Changes this session only. Change the whole class on the Schedule page.') : null);
  const active = x.roster.filter((r) => ['booked', 'attended', 'no_show'].includes(r.status));
  const waiting = x.roster.filter((r) => r.status === 'waitlisted');
  const done = x.roster.filter((r) => ['canceled', 'late_canceled'].includes(r.status));
  const collect = (r) => btn('Collect', (e) => {
    const m = prompt(`Collect for ${r.name}: type "card" (card on file), "cash", or "tap" (Tap to Pay on your iPhone).`, 'cash');
    if (!m) return;
    const method = { card: 'card_on_file', cash: 'cash', tap: 'tap_to_pay' }[m.trim().toLowerCase()];
    if (!method) return toast('Type card, cash or tap.', 'warn');
    busy(e.currentTarget, async () => {
      const out = await post(`/v1/bookings/${r.id}/pay`, { method });
      if (out.sale.status === 'succeeded') toast(`${money(out.sale.amount_cents)} collected.`);
      else if (out.sale.status === 'pending') toast('Waiting for the tap on your iPhone. The booking updates when it\'s paid.');
      else toast(`Didn't go through: ${out.sale.failure_reason}`, 'warn');
      again();
    });
  }, 'outline', { 'data-focus': `collect-${r.id}` });
  const flag = (text, tone = 'warn') => h('span', { class: `dp-badge dp-badge--${tone}` }, text);
  const row = (r) => h('div', { class: 'list-item', style: 'flex-wrap:wrap' },
    h('button', { type: 'button', class: 'dp-ex-log', style: 'min-width:92px', 'data-focus': `att-${r.id}`, 'aria-pressed': String(r.status === 'attended'), 'aria-label': `${r.status === 'attended' ? 'Checked in' : 'Check in'} ${r.name}`,
      onClick: (e) => busy(e.currentTarget, async () => { await post(`/v1/bookings/${r.id}/attendance`, { status: r.status === 'attended' ? 'booked' : 'attended' }); await again(); }) }, r.status === 'attended' ? 'Here' : r.status === 'no_show' ? 'No-show' : 'Check in'),
    h('div', { class: 'grow stack-tight', style: 'min-width:180px' }, h('a', { href: `#/clients/${r.client_id}`, class: 'strong', style: 'color:var(--steel)' }, r.name),
      h('span', { class: 'small muted' }, [r.age != null ? `Age ${r.age}` : null, r.family_name, r.parent_phone ? phoneText(r.parent_phone) : null].filter(Boolean).join(' · ')),
      r.has_medical_notes ? h('span', { class: 'small warn-text' }, `Medical: ${r.medical_notes}`) : null),
    h('div', { class: 'row wrap', style: 'gap:6px' },
      r.birthday ? flag('Birthday', 'good') : null, r.no_waiver ? flag('No waiver') : null, r.status === 'no_show' ? flag('No-show', 'muted') : null, coverBadge(r.coverage)),
    r.coverage === 'unpaid' && r.status !== 'no_show' ? collect(r) : null,
    r.status === 'booked' && x.starts_at < now ? btn('No-show', (e) => busy(e.currentTarget, async () => { await post(`/v1/bookings/${r.id}/attendance`, { status: 'no_show' }); await again(); }), 'ghost', { 'data-focus': `ns-${r.id}` }) : null,
    btn('Remove', (e) => { if (confirm(`Remove ${r.name} from this session? A credit comes back and a paid drop-in is refunded.`)) busy(e.currentTarget, async () => { const out = await post(`/v1/bookings/${r.id}/cancel`, { waive: true }); toast(out.message); again(); }); }, 'ghost', { 'aria-label': `Remove ${r.name}` }));

  // Add an athlete: search by name or Athlete ID; Enter adds the only match (searching for what's typed now).
  const booked = new Set(x.roster.filter((r) => ['booked', 'attended', 'no_show', 'waitlisted'].includes(r.status)).map((r) => r.client_id));
  const find = input({ type: 'search', placeholder: 'Add an athlete: name or Athlete ID', 'aria-label': 'Find an athlete to add', autocomplete: 'off', 'data-focus': 'add-athlete' });
  const results = h('div', { class: 'stack-tight', 'aria-live': 'polite' });
  const add = async (c, button) => busy(button, async () => {
    let b;
    try { b = await post(`/v1/sessions/${id}/bookings`, { client_id: c.id }); }
    catch (err) { if (!/is \d+\. This session/.test(err.message) || !confirm(`${err.message}\n\nAdd anyway?`)) throw err; b = await post(`/v1/sessions/${id}/bookings`, { client_id: c.id, override_age: true }); }
    toast(`${b.status === 'waitlisted' ? `The session is full. ${c.name.split(' ')[0]} is on the waitlist.` : `${c.name.split(' ')[0]} is booked (${(COVER[b.coverage]?.[0] ?? b.coverage).toLowerCase()}).`}${b.clash ? ` ${c.name.split(' ')[0]} is also booked for ${b.clash.name} then (${tzFmt(b.clash.starts_at, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}).` : ''}`, b.clash ? 'warn' : 'good');
    find.value = '';
    await again();
    document.querySelector('[data-focus="add-athlete"]')?.focus({ preventScroll: true });
  });
  let seq = 0;
  const lookup = async () => { const term = find.value.trim(); const mySeq = ++seq; if (term.length < 2) return { term, list: null }; const r = await get(`/v1/clients?q=${encodeURIComponent(term)}`); return mySeq === seq ? { term, list: r.data } : null; };
  const show = (res) => {
    if (!res) return;
    if (!res.list) return fill(results);
    if (!res.list.length) return fill(results, h('p', { class: 'small muted', style: 'margin:0' }, `Nobody matches "${res.term}". Check the spelling, or add them in Clients first.`));
    fill(results, res.list.slice(0, 8).map((c) => h('div', { class: 'list-item' }, h('div', { class: 'grow stack-tight' }, h('span', { class: 'strong' }, c.name), h('span', { class: 'small muted' }, [c.athlete_id, c.family_name].filter(Boolean).join(' · '))),
      booked.has(c.id) ? h('span', { class: 'small muted' }, 'Already booked') : btn('Add', (e) => add(c, e.currentTarget), 'secondary', { 'aria-label': `Add ${c.name}` }))),
    res.list.length > 8 ? h('p', { class: 'small muted', style: 'margin:0' }, `${res.list.length - 8} more. Keep typing to narrow it down.`) : null);
  };
  let tt = null;
  find.addEventListener('input', () => { clearTimeout(tt); tt = setTimeout(async () => show(await lookup().catch(() => null)), 200); });
  find.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault(); clearTimeout(tt);
    const res = await lookup().catch((err) => { toast(err.message, 'warn'); return null; });
    if (!res?.list) return;
    show(res);
    const open = res.list.filter((c) => !booked.has(c.id));
    if (res.list.length === 1 && !open.length) return toast(`${res.list[0].name} is already booked for this session.`, 'warn');
    if (open.length === 1 && res.list.length === 1) return add(open[0], null);
    if (res.list.length > 1) toast(`${res.list.length} athletes match. Pick one below.`, 'warn');
  });
  const addForm = h('div', { class: 'stack-tight' }, find, results);

  // The workout on the weight-room screen (/tv) during this session.
  const canPick = state.user?.role !== 'front_desk';
  const progSel = select([['', 'Choose a program'], ...progs.data.map((p) => [p.id, p.name])], { 'aria-label': 'Program' });
  const wkSel = select([['', 'Choose a workout']], { 'aria-label': 'Workout', disabled: true });
  progSel.addEventListener('change', async () => {
    wkSel.disabled = true;
    if (!progSel.value) return fill(wkSel, h('option', { value: '' }, 'Choose a workout'));
    const p = await get(`/v1/programs/${progSel.value}`);
    fill(wkSel, h('option', { value: '' }, 'Choose a workout'), p.workouts.map((w) => h('option', { value: w.id }, `Week ${w.week} day ${w.day}: ${w.title}`)));
    wkSel.disabled = false;
  });
  const screenPanel = panel('Weight-room screen', { subtitle: x.workout ? `Showing ${x.workout.title} (${x.workout.program_name}, week ${x.workout.week} day ${x.workout.day}) from 30 minutes before the start. Athletes tap their name to see their weights and log it.` : 'Pick a workout to show on the weight-room TV during this session. Athletes tap their name there to see their weights and log it. Set up the screen from Schedule → Hours & settings.' },
    x.workout ? h('ol', { class: 'small', style: 'margin:0;padding-left:20px' }, x.workout.exercises.map((e) => h('li', null, `${e.group_tag ? `${e.group_tag.replace(/^[A-Z]/, '')} ` : ''}${e.name} · ${[e.prescription, e.details, e.load].filter(Boolean).join(' · ')}`))) : null,
    canPick && x.status === 'scheduled' ? h('form', { class: 'row wrap', onSubmit: (e) => { e.preventDefault(); busy(e.submitter, async () => {
      if (!wkSel.value) throw new Error('Choose a program, then a workout.');
      await put(`/v1/sessions/${id}/workout`, { workout_id: wkSel.value }); toast('The screen shows it now.'); again();
    }); } }, h('div', { class: 'grow' }, progSel), h('div', { class: 'grow' }, wkSel), btn(x.workout ? 'Change workout' : 'Show on screen', null, 'secondary', { type: 'submit' }),
      x.workout ? btn('Clear', (e) => busy(e.currentTarget, async () => { await put(`/v1/sessions/${id}/workout`, { workout_id: null }); toast('Cleared.'); again(); }), 'ghost') : null) : null);

  const full = x.booked_count >= x.capacity;
  const tools = h('div', { class: 'row wrap', style: 'gap:8px' },
    leads() && x.status === 'scheduled' ? btn('Edit session', () => editSessionDialog(x, locs.data, coachList.data, again), 'secondary') : null,
    x.status === 'scheduled' ? btn('Email families', () => messageDialog(x), 'secondary') : null,
    h('a', { class: 'dp-btn dp-btn--ghost', href: `/signin-sheet.html#${encodeURIComponent(id)}`, target: '_blank', rel: 'noopener' }, 'Print sign-in sheet'));
  const rosterPanel = panel(`${x.team ? 'Guests' : 'Roster'} · ${x.booked_count}/${x.capacity}${full ? ' · Full' : ''}`, { subtitle: x.team ? 'Athletes booked who aren\'t on this team, like a tryout or a sibling.' : `${x.attended_count} checked in${x.unpaid_count ? ` · ${x.unpaid_count} unpaid` : ''}${x.age_min || x.age_max ? ` · ages ${x.age_min ?? ''}–${x.age_max ?? ''}` : ''}` },
    active.length ? active.map(row) : h('p', { class: 'muted' }, x.team ? 'No guests.' : 'Nobody booked yet.'), x.status === 'scheduled' ? addForm : null);
  const promote = (r) => btn('Move up', (e) => {
    if (full && !confirm(`${x.name} is full. Move ${r.name} up anyway? The session goes over its ${x.capacity} spots.`)) return;
    busy(e.currentTarget, async () => { const out = await post(`/v1/bookings/${r.id}/promote`); toast(out.message, out.over_spots ? 'warn' : 'good'); again(); });
  }, 'outline', { 'aria-label': `Move ${r.name} up from the waitlist` });

  fill(main,
    header(x.name, `${dayOf(x.starts_at)} · ${timeOf(x.starts_at)}–${timeOf(x.ends_at)} · ${x.location_name}${x.coach_name ? ` · ${x.coach_name}` : ''}${x.status === 'canceled' ? ' · CANCELED' : ''}`, h('a', { class: 'dp-btn dp-btn--secondary', href: lastScheduleHash }, 'Schedule')),
    panel(null, {}, h('div', { class: 'stack', style: 'gap:12px' }, h('div', { class: 'row wrap', style: 'gap:8px' }, stateBadge(st), kindBadge(x.kind), full && st !== 'done' ? h('span', { class: 'dp-badge dp-badge--neutral' }, 'Full') : null, st !== 'later' ? checkinBar(x) : null),
      coachLine,
      x.description || x.day_note ? h('div', { class: 'stack-tight' }, x.description ? h('p', { class: 'small muted', style: 'margin:0;white-space:pre-wrap' }, x.description) : null, x.day_note ? h('p', { class: 'small', style: 'margin:0;white-space:pre-wrap' }, h('span', { class: 'dp-label', style: 'margin:0 8px 0 0' }, 'This day'), x.day_note) : null) : null,
      x.staff_note ? h('p', { class: 'small', style: 'margin:0' }, h('span', { class: 'dp-label', style: 'margin:0 8px 0 0' }, 'Staff note'), x.staff_note) : null, tools)),
    st !== 'canceled' && (st !== 'later' || Date.parse(x.starts_at) - Date.parse(now) < 60 * 60000) ? livePanel(id, st, canPick && x.status === 'scheduled') : null,
    x.team ? panel(`${x.team.org_name} ${x.team.team_name}`, { subtitle: `${x.team.athletes.filter((a) => a.present).length} of ${x.team.athletes.length} here · billed through the team contract`, action: h('div', { class: 'row' },
        x.team.athletes.some((a) => !a.present) ? btn('Everyone\'s here', (e) => busy(e.currentTarget, async () => {
          for (const a of x.team.athletes.filter((t) => !t.present)) await post(`/v1/sessions/${id}/team-attendance`, { client_id: a.client_id, present: true });
          toast('Everyone checked in. Tap anyone who\'s missing.'); again();
        }), 'secondary') : null,
        h('a', { class: 'dp-btn dp-btn--secondary', href: `#/teams/${x.team.contract_id}` }, 'Team')) },
      x.team.athletes.length ? x.team.athletes.map((a) => h('div', { class: 'list-item' },
        h('button', { type: 'button', class: 'dp-ex-log', style: 'min-width:92px', 'data-focus': `team-${a.client_id}`, 'aria-pressed': String(a.present), 'aria-label': `${a.present ? 'Here' : 'Mark here'}: ${a.name}`,
          onClick: (e) => busy(e.currentTarget, async () => { await post(`/v1/sessions/${id}/team-attendance`, { client_id: a.client_id, present: !a.present }); await again(); }) }, a.present ? 'Here' : 'Check in'),
        h('div', { class: 'grow stack-tight' }, h('span', { class: 'strong' }, a.name), h('span', { class: 'small muted' }, [a.position, a.grad_year ? `Class of ${a.grad_year}` : null].filter(Boolean).join(' · '))))) : h('p', { class: 'muted' }, 'No roster yet. Add athletes on the team page.')) : null,
    rosterPanel,
    waiting.length ? panel(`Waitlist · ${waiting.length}`, { subtitle: 'Moves up on its own, in order, when a spot opens. Move someone up now to go over the spots.' }, waiting.map((r, i) => h('div', { class: 'list-item' }, h('span', { class: 'small muted', style: 'width:24px' }, `${i + 1}.`), h('span', { class: 'grow' }, r.name),
      x.status === 'scheduled' ? promote(r) : null,
      btn('Remove', (e) => busy(e.currentTarget, async () => { await post(`/v1/bookings/${r.id}/cancel`, { waive: true }); again(); }), 'ghost', { 'aria-label': `Remove ${r.name} from the waitlist` })))) : null,
    screenPanel,
    done.length ? panel('Canceled', {}, done.map((r) => h('div', { class: 'list-item small' }, h('span', { class: 'grow' }, r.name), h('span', { class: 'muted' }, r.status === 'late_canceled' ? 'Late cancel (session used)' : 'Canceled')))) : null,
    x.status === 'scheduled' && leads() ? h('div', { class: 'row' }, h('span', { class: 'grow' }), btn('Cancel this session', (e) => busy(e.currentTarget, async () => { if (await cancelSessionNow(x)) again(); }), 'ghost')) : null);
}

// Self check-in: a QR poster for the door and check-in tablets for the front desk.
function checkinPanel(locations, kiosks) {
  const places = locations.filter((l) => l.active && ['facility', 'park', 'other'].includes(l.kind) && l.name !== 'Online');   // places with a door
  const shown = h('div');
  const canManage = state.user?.role !== 'front_desk';
  const poster = (l) => async (e) => busy(e.currentTarget, async () => { const c = await get(`/v1/locations/${l.id}/check-in-code`); window.open(c.poster_url || `/poster.html?code=${c.code}`, '_blank'); });
  const tablet = (l) => async (e) => busy(e.currentTarget, async () => {
    const k = await post('/v1/kiosks', { location_id: l.id });
    if (!k.link.startsWith('http')) k.link = location.origin + k.link;
    if (k.screen_link && !k.screen_link.startsWith('http')) k.screen_link = location.origin + k.screen_link;
    fill(shown, h('div', { class: 'dp-panel stack', style: 'background:var(--surface-2, transparent)' },
      h('div', { class: 'strong' }, `Sign-in tablet link for ${l.name}`),
      h('p', { class: 'small muted', style: 'margin:0' }, 'Open this link once in the tablet\'s browser, then add it to the home screen. Anyone with the link can check athletes in here, so don\'t share it. It\'s only shown now.'),
      h('code', { style: 'word-break:break-all' }, k.link),
      h('div', null, btn('Copy tablet link', async () => { await navigator.clipboard?.writeText(k.link).catch(() => {}); toast('Tablet link copied.'); }, 'secondary')),
      k.screen_link ? [h('div', { class: 'strong', style: 'margin-top:8px' }, 'Weight-room screen link'),
        h('p', { class: 'small muted', style: 'margin:0' }, 'The same key for a TV or shared tablet in the weight room: it shows the workout picked on the session page, and athletes tap their name to log it. Remove the tablet above to turn both off.'),
        h('code', { style: 'word-break:break-all' }, k.screen_link),
        h('div', null, btn('Copy screen link', async () => { await navigator.clipboard?.writeText(k.screen_link).catch(() => {}); toast('Screen link copied.'); }, 'secondary'))] : null));
  });
  return panel('Self check-in', { subtitle: 'The front-desk sign-in tablet lists every class, private and session in the next 2 hours; an athlete taps theirs and types their Athlete ID. Not booked for a class with a spot left? They\'re booked and checked in, to pay at the desk unless their membership or a pack covers it. The door poster lets parents check in booked athletes from 30 minutes before. The roster updates as they do.' },
    places.length ? places.map((l) => h('div', { class: 'list-item' }, h('span', { class: 'grow strong' }, l.name),
      btn('Door poster', poster(l), 'outline'), btn('Set up the sign-in tablet', tablet(l), 'ghost'),
      canManage ? btn('New door code', (e) => { if (confirm(`Make a new code for ${l.name}? Printed posters there stop working.`)) busy(e.currentTarget, async () => { await post(`/v1/locations/${l.id}/check-in-code/reset`); toast('New code made. Print the poster again.'); }); }, 'ghost') : null))
      : h('p', { class: 'muted', style: 'margin:0' }, 'Add a location in Point of sale first.'),
    shown,
    kiosks.length ? h('div', { class: 'stack-tight' }, h('div', { class: 'dp-label' }, 'Tablets in use'), kiosks.map((k) => h('div', { class: 'list-item' },
      h('div', { class: 'grow stack-tight' }, h('span', null, k.name), h('span', { class: 'small muted' }, k.last_seen_at ? `Last used ${ago(k.last_seen_at)}` : 'Not opened yet')),
      canManage ? btn('Remove', (e) => busy(e.currentTarget, async () => { await del(`/v1/kiosks/${k.id}`); toast('That tablet can\'t check anyone in now.'); render(); }), 'ghost') : null))) : null);
}

// Days off: a coach's hide that coach's private and evaluation times; the whole facility's hide everyone's.
function timeOffPanel(rows, coaches) {
  const owner = isOwner();
  const who = owner ? select([['', 'Whole facility'], ...coaches.map((c) => [c.id, c.name])], { value: '' }) : null;
  const from = input({ type: 'date', value: bizDate(1) }), to = input({ type: 'date', value: bizDate(1) }), note = input({ placeholder: 'Optional, like Tournament weekend' });
  const range = (t) => (t.start_date === t.end_date ? ymd(t.start_date) : `${ymd(t.start_date)} – ${ymd(t.end_date)}`);
  const mayRemove = (t) => owner || t.user_id === state.user.id;
  return panel('Time off', { subtitle: 'Private and evaluation times aren\'t offered on these days. Classes stay on the schedule: give them a sub on the session page.' },
    rows.length ? rows.map((t) => h('div', { class: 'list-item' }, h('div', { class: 'grow stack-tight' }, h('span', { class: 'strong' }, t.user_id ? t.coach_name : 'Whole facility'), h('span', { class: 'small muted' }, [range(t), t.note].filter(Boolean).join(' · '))),
      leads() && mayRemove(t) ? btn('Remove', (e) => busy(e.currentTarget, async () => { await del(`/v1/time-off/${t.id}`); toast('Removed. Those times are offered again.'); render(); }), 'ghost') : null))
      : h('p', { class: 'muted', style: 'margin:0' }, 'No time off coming up.'),
    !leads() ? null : h('form', { class: 'stack', style: 'border-top:1px solid var(--line-subtle);padding-top:12px', onSubmit: (e) => { e.preventDefault(); busy(e.submitter, async () => {
      const r = await post('/v1/time-off', { user_id: owner ? who.value || null : state.user.id, start_date: from.value, end_date: to.value || from.value, note: note.value || undefined });
      const n = r.sessions_to_cover.length;
      if (n) toast(`Saved. ${n} ${n === 1 ? 'session' : 'sessions'} on those days still ${n === 1 ? 'needs' : 'need'} a sub: ${r.sessions_to_cover.slice(0, 3).map((x) => `${tzFmt(x.starts_at, { weekday: 'short', month: 'short', day: 'numeric' })} ${x.name}`).join(', ')}${n > 3 ? '…' : ''}.`, 'warn');
      else toast('Time off saved.');
      await render();
    }); } },
      h('div', { class: 'form-grid', style: 'grid-template-columns:repeat(auto-fit,minmax(150px,1fr))' }, who ? field('Who', who) : null, field('First day', from), field('Last day', to), field('Note', note)),
      h('div', null, btn(owner ? 'Add time off' : 'Add my time off', null, 'secondary', { type: 'submit' }))));
}

// Open gym (owner's ask: "track open gym members"): who signed in for open gym on the front-desk tablet, how often and
// when (services/opengym.js). Every staff role looks; owners and coaches can take back a visit signed in by mistake.
const openGymUi = { range: '30', location: '' };
const OPEN_GYM_RANGES = [['today', 'Today'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['month', 'This month'], ['90', 'Last 90 days']];
async function viewOpenGym(main) {
  const [locRes, settings] = await Promise.all([get('/v1/locations'), get('/v1/settings')]);
  tzName = settings.timezone;   // days and times in the business time zone
  const locs = locRes.data.filter((l) => l.active);
  const fromOf = (r) => (r === 'today' ? bizDate() : r === 'month' ? `${bizDate().slice(0, 8)}01` : bizDate(1 - Number(r)));
  const params = () => new URLSearchParams(Object.entries({ from: fromOf(openGymUi.range), to: bizDate(), location_id: openGymUi.location }).filter(([, x]) => x));
  const out = h('div', { class: 'stack' }, h('p', { class: 'muted' }, 'Loading…'));
  const range = select(OPEN_GYM_RANGES, { value: openGymUi.range, 'aria-label': 'Dates', style: 'width:auto' });
  const place = locs.length > 1 ? select([['', 'Every location'], ...locs.map((l) => [l.id, l.name])], { value: openGymUi.location, 'aria-label': 'Location', style: 'width:auto' }) : null;
  const canRemove = state.user?.role !== 'front_desk';
  const day = (ymd) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  const clock = (iso) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tzName });
  async function draw() {
    let r;
    try { r = await get(`/v1/open-gym?${params()}`); } catch (e) { return fill(out, h('p', { class: 'dp-error' }, e.message)); }
    const most = Math.max(1, ...r.by_day.map((d) => d.visits));
    fill(out,
      h('div', { class: 'row wrap', style: 'gap:12px' }, [['Visits', r.total], ['Athletes', r.athletes], ['Today', r.today]].map(([label, n]) => h('div', { class: 'dp-panel stack-tight', style: 'flex:1 1 140px;margin:0' }, h('span', { class: 'dp-label' }, label), h('span', { style: 'font:700 32px/1 var(--font-display)' }, String(n))))),
      panel('Each day', { subtitle: `${day(r.from)} to ${day(r.to)}` },
        r.total ? h('div', { class: 'stack-tight' }, r.by_day.slice().reverse().filter((d) => d.visits || r.by_day.length <= 7).map((d) => h('div', { class: 'row', style: 'gap:10px;align-items:center' },
          h('span', { class: 'small', style: 'width:110px;flex:none' }, day(d.day)),
          h('span', { 'aria-hidden': 'true', style: `height:12px;border-radius:6px;background:var(--green-bright, #7DBA70);width:${Math.round((d.visits / most) * 100)}%;max-width:calc(100% - 160px);min-width:${d.visits ? 4 : 0}px` }),
          h('span', { class: 'small strong' }, String(d.visits)))))
          : h('p', { class: 'muted', style: 'margin:0' }, 'Nobody signed in for open gym in these dates.')),
      r.by_athlete.length ? panel('Athletes', { subtitle: 'Most visits first.' }, h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('thead', null, h('tr', null, ['Athlete', 'Athlete ID', 'Visits', 'Last time'].map((x) => h('th', null, x)))),
        h('tbody', null, r.by_athlete.map((a) => h('tr', null, h('td', null, h('a', { class: 'strong', href: `#/clients/${a.client_id}` }, a.name), a.archived ? h('span', { class: 'small muted' }, ' (archived)') : null),
          h('td', { class: 'small', style: 'font-family:var(--font-mono)' }, a.athlete_id ?? ''), h('td', { style: 'font:600 20px/1 var(--font-display)' }, String(a.visits)), h('td', { class: 'small muted' }, `${date(a.last_at)} ${clock(a.last_at)}`))))))) : null,
      r.visits.length ? panel('Sign-ins', { subtitle: 'Newest first.' }, h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('thead', null, h('tr', null, ['When', 'Athlete', 'Where', ''].map((x) => h('th', null, x)))),
        h('tbody', null, r.visits.map((x) => h('tr', null, h('td', { class: 'small', style: 'white-space:nowrap' }, `${day(x.day)} ${clock(x.at)}`), h('td', null, h('a', { href: `#/clients/${x.client_id}` }, x.name)),
          h('td', { class: 'small muted' }, `${x.location_name}${x.by ? ` · ${x.by}` : ''}`),
          h('td', { class: 'bl-acts' }, canRemove ? btn('Remove', (e) => busy(e.currentTarget, async () => { if (!confirm(`Take back ${x.name}'s open gym sign-in on ${day(x.day)}?`)) return; await del(`/v1/open-gym/${x.id}`); toast('Sign-in removed.'); draw(); }), 'ghost', { 'aria-label': `Remove ${x.name}'s sign-in` }) : null))))))) : null);
  }
  range.addEventListener('change', () => { openGymUi.range = range.value; draw(); });
  place?.addEventListener('change', () => { openGymUi.location = place.value; draw(); });
  fill(main, header('Open gym', 'Athletes sign in for open gym on the front-desk tablet with their Athlete ID. It only keeps count: no membership visit or pack session is used.',
    h('div', { class: 'row wrap' }, btn('Download CSV', (e) => busy(e.currentTarget, () => download(`/v1/open-gym/export.csv?${params()}`)), 'secondary'), h('a', { class: 'dp-btn dp-btn--secondary', href: '#/schedule' }, 'Schedule'))),
    h('div', { class: 'row wrap', style: 'gap:8px;margin-bottom:12px' }, range, place), out);
  draw();
}

async function viewScheduleSetup(main) {
  const [av, locs, settings, kiosks, coachList, timeOff, privSlots, evalSlots] = await Promise.all([get('/v1/availability'), get('/v1/locations'), get('/v1/settings'), get('/v1/kiosks'), get('/v1/coaches'), get('/v1/time-off'),
    get('/v1/slots?kind=private&days=7').catch(() => null), get('/v1/slots?kind=evaluation&days=7').catch(() => null)]);
  const slots = { private: privSlots, evaluation: evalSlots };
  tzName = settings.timezone;
  const coaches = coachList.data;
  const a = { kind: select([['private', 'Private training'], ['evaluation', 'Evaluations']]), loc: select(locs.data.map((l) => [l.id, l.name])), from: input({ type: 'time', value: '15:00' }), to: input({ type: 'time', value: '19:00' }), len: input({ type: 'number', value: '60', min: '15', step: '15' }), price: input({ type: 'number', step: '0.01', placeholder: 'Evaluations' }),
    coach: coachPicker(coaches, state.user.role === 'coach' ? state.user.id : '', null) };
  const hoursCoach = (x) => {
    if (!leads()) return h('span', { class: 'small muted' }, x.coach_name ?? 'No coach set');
    const sel = coachPicker(coaches, x.coach_id, x.coach_name, { 'aria-label': `Coach for ${DAY_NAMES[x.weekday]} ${x.start_time} hours`, style: 'width:auto;max-width:180px' });
    sel.addEventListener('change', () => busy(sel, async () => { if (!(await saveAnyway((c) => patch(`/v1/availability/${x.id}`, { coach_id: sel.value || null, ...c })))) return render(); toast(sel.value ? `These hours are ${sel.selectedOptions[0].textContent}'s now.` : 'These hours have no coach set.'); render(); }));
    return sel;
  };
  // Hours, grouped by what they're for, with what parents can book in the next 7 days so you can see them working.
  const hourRow = (x) => h('div', { class: 'list-item', style: 'flex-wrap:wrap' }, h('div', { class: 'grow stack-tight', style: 'min-width:200px' }, h('span', null, `${DAY_NAMES[x.weekday]} ${hm12(x.start_time)}–${hm12(x.end_time)} · ${x.slot_minutes} min · ${x.location_name}${x.price_cents ? ` · ${money(x.price_cents)}` : ''}`),
      x.coach_active === false ? h('span', { class: 'small warn-text' }, `${x.coach_name} can't lead sessions now (account turned off or moved to front desk), so these hours aren't offered. Pick another coach or remove them.`) : null),
    hoursCoach(x),
    leads() ? btn('Remove', (e) => { if (confirm(`Remove ${DAY_NAMES[x.weekday]} ${hm12(x.start_time)}–${hm12(x.end_time)} ${x.kind === 'private' ? 'private' : 'evaluation'} hours? Times already booked stay booked.`)) busy(e.currentTarget, async () => { await del(`/v1/availability/${x.id}`); toast('Hours removed.'); render(); }); }, 'ghost', { 'aria-label': `Remove ${DAY_NAMES[x.weekday]} ${x.start_time} hours` }) : null);
  const preview = (kind) => {
    const s = slots[kind]?.data ?? [];
    return h('p', { class: 'small muted', style: 'margin:0 0 4px' }, s.length ? `Next 7 days: ${nplural(s.length, 'open time')}, the first ${tzFmt(s[0].starts_at, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.` : 'Next 7 days: no open times. Add hours, or check time off and what\'s on the schedule then.');
  };
  const group = (kind, label) => { const rows = av.data.filter((x) => x.kind === kind); return h('div', { class: 'stack-tight' }, h('div', { class: 'dp-label', style: 'margin-top:8px' }, `${label} (${rows.length})`), preview(kind), rows.length ? rows.map(hourRow) : h('p', { class: 'muted', style: 'margin:0' }, 'No hours yet.')); };
  const dayBoxes = DAY_NAMES.map((d, i) => h('label', { class: 'row small', style: 'gap:6px;min-height:44px' }, h('input', { type: 'checkbox', value: String(i) }), d));
  const hours = panel('Hours for privates and evaluations', { subtitle: 'Parents book open times in the Athlete app. Hours with a coach are blocked by anything that coach leads, anywhere, and by sessions at that place with no coach. Hours with no coach are blocked by anything at that place.' },
    group('private', 'Private training'), group('evaluation', 'Evaluations'),
    !leads() ? null : h('form', { class: 'stack', style: 'border-top:1px solid var(--line-subtle);padding-top:12px;margin-top:12px', onSubmit: (e) => { e.preventDefault(); busy(e.submitter, async () => {
      const weekdays = dayBoxes.map((l) => l.querySelector('input')).filter((i) => i.checked).map((i) => Number(i.value));
      if (!weekdays.length) throw new Error('Tick at least one day.');
      const r = await saveAnyway((c) => post('/v1/availability', { kind: a.kind.value, location_id: a.loc.value, weekdays, start_time: a.from.value, end_time: a.to.value, slot_minutes: Number(a.len.value), price_cents: a.price.value ? Math.round(Number(a.price.value) * 100) : undefined, coach_id: a.coach.value || null, ...c }));
      if (!r) return;
      toast(`Hours added on ${r.added.map((x) => DAY_NAMES[x.weekday]).join(', ')}.`); render();
    }); } }, h('div', { class: 'form-grid', style: 'grid-template-columns:repeat(auto-fit,minmax(150px,1fr))' }, field('For', a.kind), field('Where', a.loc), field('Coach', a.coach)),
      h('fieldset', { style: 'border:0;padding:0;margin:0' }, h('legend', { class: 'dp-label' }, 'Days (tick several to add them all at once)'), h('div', { class: 'row wrap', style: 'gap:12px' }, dayBoxes)),
      h('div', { class: 'form-grid', style: 'grid-template-columns:repeat(auto-fit,minmax(120px,1fr))' }, field('From', a.from), field('To', a.to), field('Minutes each', a.len), field('Price ($)', a.price)),
      h('div', null, btn('Add hours', null, 'primary', { type: 'submit' }))));

  const shareSel = select([['reviewed', 'After I share a testing day (recommended)'], ['all', 'As soon as results are saved']], { value: settings.share_results ?? 'reviewed' });
  const st = { tz: input({ value: settings.timezone }), late: input({ type: 'number', min: '0', value: settings.late_cancel_hours }), name: input({ value: settings.business_name }), addr: textarea(settings.business_address), payInst: textarea(settings.payment_instructions) };
  const waiver = h('textarea', { class: 'dp-input', style: 'min-height:220px' }); waiver.value = settings.waiver_text;
  const setPanel = panel('Policies', {},
    h('form', { class: 'stack', onSubmit: (e) => { e.preventDefault(); busy(e.submitter, async () => {
      const changedWaiver = waiver.value !== settings.waiver_text;
      if (changedWaiver && !confirm('Changing the waiver asks every family to sign again before their next booking. Continue?')) return;
      await patch('/v1/settings', { share_results: shareSel.value, timezone: st.tz.value, late_cancel_hours: Number(st.late.value), business_name: st.name.value, business_address: st.addr.value, payment_instructions: st.payInst.value, waiver_text: waiver.value });
      toast('Settings saved.'); render();
    }); } },
      h('div', { class: 'form-grid', style: 'grid-template-columns:repeat(3,minmax(0,1fr))' }, field('Business name', st.name), field('Time zone', st.tz, 'Like America/Chicago'), field('Late-cancel window (hours)', st.late, 'Cancels inside this still use the session.')),
      h('div', { class: 'form-grid' }, field('Business address (on invoices)', st.addr), field('How schools can pay (on invoices)', st.payInst, 'For example who to make checks payable to.')),
      field('Parents see test results', shareSel),
      field('Waiver (have a lawyer review it)', waiver, `Version ${settings.waiver_version}. One signature covers every athlete on the account and also records the terms and privacy policy.`),
      isOwner() ? h('div', { class: 'row wrap', style: 'gap:8px' }, btn('Use the drafted wording', (e) => useDraft(e, 'waiver', waiver), 'ghost'), h('span', { class: 'small muted' }, 'Fills the box with the draft from docs/legal (a lawyer should review it), with your business name and contact email filled in. Nothing changes until you Save.')) : null,
      h('div', null, btn('Save settings', null, 'secondary', { type: 'submit' }))));
  // Owners: public sign-up, terms and privacy, automatic emails.
  const joinUrl = `${location.origin}/join`;
  const signupToggle = h('input', { type: 'checkbox', checked: settings.public_signup === 'on' });
  const signupPanel = panel('Family sign-up', { subtitle: 'New families can create their own account, add athletes, agree to your terms and confirm their email. They sign the waiver and add a card in the Athlete app.' },
    h('div', { class: 'row wrap', style: 'gap:12px' }, h('code', { style: 'font-size:15px' }, joinUrl),
      btn('Copy link', async () => { await navigator.clipboard?.writeText(joinUrl).catch(() => {}); toast('Sign-up link copied. Put it on your website, Instagram and a QR code at the facility.'); }, 'secondary'),
      h('a', { class: 'dp-btn dp-btn--ghost', href: '/join', target: '_blank' }, 'Open')),
    h('label', { class: 'row small', style: 'gap:8px;min-height:40px' }, signupToggle, h('span', null, 'Sign-up is open')),
    h('p', { class: 'small muted', style: 'margin:0' }, 'Not ready to sign up? The "Ask about training" form collects their details as a lead and follows up automatically (Leads).'),
    h('div', { class: 'row wrap', style: 'gap:12px' }, h('code', { style: 'font-size:15px' }, `${location.origin}/start`),
      btn('Copy link', async () => { await navigator.clipboard?.writeText(`${location.origin}/start`).catch(() => {}); toast('Inquiry form link copied.'); }, 'secondary'),
      h('a', { class: 'dp-btn dp-btn--ghost', href: '/start', target: '_blank' }, 'Open')),
    h('div', null, btn('Save', (e) => busy(e.currentTarget, async () => { await patch('/v1/settings', { public_signup: signupToggle.checked ? 'on' : 'off' }); toast(signupToggle.checked ? 'Sign-up is open.' : 'Sign-up is closed.'); render(); }), 'secondary')));
  const terms = h('textarea', { class: 'dp-input', style: 'min-height:200px' }); terms.value = settings.terms_text;
  const privacy = h('textarea', { class: 'dp-input', style: 'min-height:200px' }); privacy.value = settings.privacy_text;
  const mediaBox = h('textarea', { class: 'dp-input', style: 'min-height:200px' }); mediaBox.value = settings.media_release_text ?? '';
  const legalPanel = panel('Terms of service and privacy policy', { subtitle: 'Paste your lawyer\'s wording. Parents agree when they sign up; changing either asks every parent to accept again before their next booking or purchase. Blank lines start new paragraphs.' },
    field(`Terms of service (version ${settings.terms_version}${settings.terms_text.trim().startsWith('[') ? ', not published yet' : ''})`, terms),
    h('div', { class: 'row wrap', style: 'gap:12px;align-items:center' }, h('a', { class: 'small', href: '/terms', target: '_blank' }, 'See the public page'), btn('Use the drafted wording', (e) => useDraft(e, 'terms', terms), 'ghost')),
    field(`Privacy policy (version ${settings.privacy_version}${settings.privacy_text.trim().startsWith('[') ? ', not published yet' : ''})`, privacy),
    h('div', { class: 'row wrap', style: 'gap:12px;align-items:center' }, h('a', { class: 'small', href: '/privacy', target: '_blank' }, 'See the public page'), btn('Use the drafted wording', (e) => useDraft(e, 'privacy', privacy), 'ghost')),
    field(`Photo, video and media release (version ${settings.media_release_version ?? 1}${String(settings.media_release_text ?? '[').trim().startsWith('[') ? ', not published yet' : ''})`, mediaBox, 'Not a public page: parents read it on the Family tab and tick, per athlete, which public uses they allow (social media, names, advertising, testimonials, live streams, press). Nothing is ticked until they do, and coaches see each athlete\'s choices on the client page before posting anything.'),
    h('div', { class: 'row wrap', style: 'gap:12px;align-items:center' }, btn('Use the drafted wording', (e) => useDraft(e, 'media_release', mediaBox), 'ghost'),
      btn('Fill every box from the drafts', (e) => fillAllDrafts(e, { waiver, terms, privacy, media_release: mediaBox }), 'ghost'), h('span', { class: 'small muted' }, 'Fills the waiver (above), the terms, the privacy policy and the media release in one go. Then press Save on each panel.')),
    h('p', { class: 'small muted', style: 'margin:0' }, 'The drafts (docs/legal in the code, with a README for the lawyer) cover the release of liability, medical consent, concussions, the photo policy, the 14-day cancellation policy and training credit, sales tax, cards held by Stripe, 5-year transaction records, children\'s privacy, no selling of data, deletion on request and Colorado law. The card-saving consent sentences are built into the counter, the Athlete app and the pay page.'),
    h('div', null, btn('Save', (e) => {
      const changed = terms.value !== settings.terms_text || privacy.value !== settings.privacy_text || mediaBox.value !== (settings.media_release_text ?? '');
      if (changed && !confirm('Every parent will be asked to accept the new version before their next booking or purchase. Continue?')) return;
      busy(e.currentTarget, async () => { await patch('/v1/settings', { terms_text: terms.value, privacy_text: privacy.value, media_release_text: mediaBox.value }); toast('Saved.'); render(); });
    }, 'secondary')));
  const EMAILS = { welcome: 'Welcome, when a family signs up or you add them', receipts: 'Receipts for sales and membership payments', trial_ending: 'Reminder 3 days before a free trial ends', payment_failed: 'When a membership payment doesn\'t go through' };
  const off = new Set((settings.emails_off ?? '').split(',').filter(Boolean));
  const emailBoxes = Object.entries(EMAILS).map(([k, label]) => [k, h('input', { type: 'checkbox', checked: !off.has(k) }), label]);
  const emailPanel = panel('Automatic emails', { subtitle: 'Sent from your email address once email is connected. Every email also appears in the outbox under API & integrations.' },
    emailBoxes.map(([, cb, label]) => h('label', { class: 'row small', style: 'gap:8px;min-height:36px' }, cb, h('span', null, label))),
    h('div', null, btn('Save', (e) => busy(e.currentTarget, async () => { await patch('/v1/settings', { emails_off: emailBoxes.filter(([, cb]) => !cb.checked).map(([k]) => k) }); toast('Saved.'); }), 'secondary')));
  const NOTICES = { reminder: 'Reminder the day before a booked session', waitlist: 'When an athlete moves off the waitlist', canceled: 'When you cancel a session', payment_failed: 'When a membership payment doesn\'t go through' };
  const noticesOff = new Set((settings.notices_off ?? '').split(',').filter(Boolean));
  const noticeBoxes = Object.entries(NOTICES).map(([k, label]) => [k, h('input', { type: 'checkbox', checked: !noticesOff.has(k) }), label]);
  const textPanel = panel('Automatic app notifications', { subtitle: 'Sent to the athlete in the Athlete app (the bell), and to every phone that allowed notifications. Families whose phones don\'t get notifications are emailed the day-before reminder instead.' },
    noticeBoxes.map(([, cb, label]) => h('label', { class: 'row small', style: 'gap:8px;min-height:36px' }, cb, h('span', null, label))),
    h('div', null, btn('Save', (e) => busy(e.currentTarget, async () => { await patch('/v1/settings', { notices_off: noticeBoxes.filter(([, cb]) => !cb.checked).map(([k]) => k) }); toast('Saved.'); }), 'secondary')));
  const digestOn = h('input', { type: 'checkbox', checked: settings.weekly_digest !== 'off' });
  const digestOut = h('pre', { class: 'small muted', style: 'white-space:pre-wrap;margin:0' });
  const digestPanel = panel('Weekly summary email', { subtitle: 'Every Monday at 7 am: money in, members, athletes to check on, open spots and three things worth doing this week. Sent to every owner.' },
    h('label', { class: 'row small', style: 'gap:8px;min-height:36px' }, digestOn, h('span', null, 'Send me the weekly summary')),
    h('div', { class: 'row wrap' },
      btn('Save', (e) => busy(e.currentTarget, async () => { await patch('/v1/settings', { weekly_digest: digestOn.checked ? 'on' : 'off' }); toast('Saved.'); }), 'secondary'),
      btn('Preview this week', (e) => busy(e.currentTarget, async () => { digestOut.textContent = (await get('/v1/digest')).text; }), 'outline'),
      btn('Email it to me now', (e) => busy(e.currentTarget, async () => { await post('/v1/digest/send'); toast('Sent. It\'s also in the email outbox.'); }), 'ghost')),
    digestOut);
  const monthlyMode = select([['review', 'Coaches review each report, then send it'], ['auto', 'Send on its own in the first week of the month'], ['off', 'Off']], { value: settings.monthly_reports ?? 'review', 'aria-label': 'Monthly parent reports' });
  const monthlyPanel = panel('Monthly parent reports', { subtitle: 'Once a month ends, a report is written for each athlete from what they logged: workouts against the program\'s pace, sessions attended, check-ins, the strength trend, steps approved. No money in it. Coaches add a line and send it from Programs → Monthly reports, or let them go on their own.' },
    h('div', { class: 'row wrap' }, h('div', { class: 'grow', style: 'min-width:260px' }, monthlyMode),
      btn('Save', (e) => busy(e.currentTarget, async () => { await patch('/v1/settings', { monthly_reports: monthlyMode.value }); toast('Saved.'); }), 'secondary'),
      h('a', { class: 'dp-btn dp-btn--ghost', href: '#/programs/monthly' }, 'Open the reports')));
  fill(main, header('Hours & settings', 'Hours, policies, sign-up, terms, emails and notifications.', h('a', { class: 'dp-btn dp-btn--secondary', href: '#/schedule' }, 'Schedule')), hours, timeOffPanel(timeOff.data, coaches), checkinPanel(locs.data, kiosks.data), setPanel, rankingsPanel(settings), readinessPanel(settings),
    isOwner() ? [signupPanel, legalPanel, digestPanel, monthlyPanel, emailPanel, textPanel] : null);
}

// ---------- Teams (school and club contracts) ----------
const INV_BADGE = { open: ['Open', 'neutral'], overdue: ['Overdue', 'warn'], paid: ['Paid', 'good'], void: ['Void', 'muted'] };
const invBadge = (st) => h('span', { class: `dp-badge dp-badge--${INV_BADGE[st]?.[1] ?? 'muted'}` }, INV_BADGE[st]?.[0] ?? st);
const ymd = (d) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '—');
const nplural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const pctText = (r) => `${Math.round(r * 100)}%`;
const TERMS = [['30', 'Net 30'], ['15', 'Net 15'], ['45', 'Net 45'], ['60', 'Net 60'], ['0', 'Due on receipt']];
const termsName = (d) => (d === 0 ? 'Due on receipt' : `Net ${d}`);
const termsOptions = (d) => (TERMS.some(([k]) => k === String(d)) ? TERMS : [...TERMS, [String(d), `Net ${d}`]]);
const ORG_KIND = [['school', 'School'], ['club', 'Club'], ['other', 'Other']];
const PAY_METHOD = [['check', 'Check'], ['ach', 'Bank transfer'], ['card', 'Card'], ['cash', 'Cash'], ['other', 'Other']];
const METHOD_WORD = { check: 'check', ach: 'bank transfer', card: 'card', cash: 'cash', online: 'online payment', other: 'payment' };
const ordinal = (n) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th')}`;
// "15:30" -> "3:30 PM"
const hm12 = (t) => { const [hh, mm] = String(t ?? '').split(':').map(Number); return Number.isFinite(hh) ? `${((hh + 11) % 12) + 1}:${String(mm || 0).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'}` : t; };
// Same month arithmetic as the server: the billing day is the start day, clamped to the end of shorter months.
const periodOf = (start, k) => { const [y, m, d] = start.split('-').map(Number); const f = new Date(Date.UTC(y, m - 1 + k, 1)); f.setUTCDate(Math.min(d, new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + 1, 0)).getUTCDate())); return f.toISOString().slice(0, 10); };
const dollarsToCents = (s) => { const t = String(s ?? '').replace(/[$,\s]/g, ''); return t === '' ? NaN : Math.round(Number(t) * 100); };
const textarea = (value = '', attrs = {}) => { const t = h('textarea', { class: 'dp-input', style: 'min-height:72px', ...attrs }); t.value = value ?? ''; return t; };

// A dialog with a title, a body and buttons. Each action's onClick returns false to keep the dialog open.
function teamDialog(title, body, actions) {
  const d = document.getElementById('dialog');
  const err = h('div', { class: 'dp-error', role: 'alert' });
  fill(d, h('div', { class: 'stack' }, h('h2', { class: 'week-title', style: 'color:var(--steel)' }, title), body, err,
    h('div', { class: 'row wrap' }, actions.map((a) => btn(a.label, async (e) => {
      if (!a.onClick) return d.close();
      err.textContent = '';
      const b = e.currentTarget; b.disabled = true;
      try { if ((await a.onClick(d)) !== false) d.close(); } catch (x) { err.textContent = x.message; } finally { b.disabled = false; }
    }, a.variant ?? 'secondary')))));
  d.addEventListener('close', () => fill(d), { once: true });
  d.showModal();
  return d;
}
// Owner decision: a coach clash (another session of theirs at that time, at any place, or a day off) is a warning. Show
// what clashes and let them save anyway: the same request again with confirm: true. Resolves to the response, or null
// when they go back.
async function saveAnyway(send) {
  try { return await send({}); } catch (e) {
    if (e.code !== 'coach_conflict') throw e;
    if (!(await clashDialog(e))) return null;
    return send({ confirm: true });
  }
}
function clashDialog(e) {
  const d = h('dialog', { 'aria-labelledby': 'clash-title' }), w = e.details?.warnings ?? [];
  return new Promise((resolve) => {
    let settled = false;
    const done = (yes) => { if (settled) return; settled = true; d.close(); d.remove(); resolve(yes); };
    fill(d, h('div', { class: 'stack' },
      h('h2', { id: 'clash-title', class: 'week-title', style: 'color:var(--steel)' }, `${e.details?.coach?.name ?? 'This coach'} is busy then`),
      h('ul', { class: 'small', style: 'margin:0;padding-left:20px' }, w.map((x) => h('li', null, x.message))),
      e.details?.total > w.length ? h('p', { class: 'small muted', style: 'margin:0' }, `And ${e.details.total - w.length} more.`) : null,
      h('p', { class: 'small muted', style: 'margin:0' }, 'You can keep it anyway, or go back and pick another coach or time.'),
      h('div', { class: 'row wrap' }, btn('Save anyway', () => done(true), 'primary'), btn('Go back', () => done(false), 'ghost'))));
    d.addEventListener('cancel', (ev) => { ev.preventDefault(); done(false); });
    document.body.append(d);
    d.showModal();
  });
}
// A toast with an Undo button for a few seconds.
function undoToast(msg, onUndo) {
  const t = h('div', { class: 'dp-toast', role: 'status' }, msg, ' ', h('button', { type: 'button', class: 'dp-btn dp-btn--ghost', style: 'min-height:32px;padding:0 8px;color:inherit;text-decoration:underline', onClick: () => { t.remove(); onUndo(); } }, 'Undo'));
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), 8000);
}
// Point at the field a server error names (error.details.field), and show the message.
function fieldErr(fields, err, box) {
  for (const el of Object.values(fields)) el?.removeAttribute?.('aria-invalid');
  const el = fields[err.details?.field];
  if (el) { el.setAttribute('aria-invalid', 'true'); el.focus(); }
  if (box) box.textContent = err.message; else toast(err.message, 'warn');
}
// Cells a spreadsheet would run as a formula get a leading apostrophe.
const csvCell = (x) => { let s = String(x ?? ''); if (/^[=@\t\r+-]/.test(s) && !/^-?\d+(\.\d+)?%?$/.test(s)) s = `'${s}`; return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
function downloadCsv(name, rows) {
  const a = h('a', { href: URL.createObjectURL(new Blob([rows.map((r) => r.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv' })), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// How they paid / Check number / Received, shared by one invoice and several.
function payFields() {
  const method = select(PAY_METHOD, { value: 'check' }), ref = input({ autocomplete: 'off', maxlength: '120', inputmode: 'numeric' }), on = input({ type: 'date', value: bizDate(), max: bizDate() });
  const refField = field('Check number (optional)', ref);
  method.addEventListener('change', () => { refField.querySelector('label').textContent = method.value === 'check' ? 'Check number (optional)' : 'Reference (optional)'; ref.inputMode = method.value === 'check' ? 'numeric' : 'text'; });
  return { el: h('div', { class: 'form-grid cols-3' }, field('How they paid', method), refField, field('Received', on)), values: () => ({ method: method.value, reference: ref.value.trim() || undefined, paid_on: on.value || undefined }), fields: { method, reference: ref, paid_on: on } };
}
function recordPaymentDialog(i) {
  const pf = payFields();
  teamDialog('Record payment', h('div', { class: 'stack' }, h('p', { class: 'muted', style: 'margin:0' }, `${i.number} · ${money(i.amount_cents)}${i.org_name ? ` · ${i.org_name}` : ''}`), pf.el),
    [{ label: 'Record payment', variant: 'primary', onClick: async () => { await post(`/v1/team-invoices/${i.id}/payments`, pf.values()); toast(`${i.number} marked paid.`); render(); } }, { label: 'Cancel', variant: 'ghost' }]);
}
function payManyDialog(c) {
  const open = c.invoices.filter((i) => ['open', 'overdue'].includes(i.status)).slice().reverse();
  const total = h('span', { class: 'strong' });
  const boxes = open.map((i) => h('input', { type: 'checkbox', value: i.id, checked: true, 'data-amt': String(i.amount_cents) }));
  const sum = () => boxes.filter((b) => b.checked).reduce((t, b) => t + Number(b.dataset.amt), 0);
  const redraw = () => { total.textContent = money(sum()); };
  const pf = payFields();
  const list = h('div', { class: 'stack-tight', role: 'group', 'aria-label': 'Invoices this payment covers', style: 'max-height:40vh;overflow:auto' }, open.map((i, n) => h('label', { class: 'list-item', style: 'cursor:pointer;min-height:44px' }, boxes[n],
    h('span', { class: 'grow stack-tight' }, h('span', null, i.number), h('span', { class: 'small muted' }, `${i.period_start ? `${ymd(i.period_start)} – ${ymd(i.period_end)}` : i.lines[0]?.description ?? ''}${i.days_past_due ? ` · ${nplural(i.days_past_due, 'day')} past due` : ` · due ${ymd(i.due_on)}`}`)),
    h('span', { class: 'strong' }, money(i.amount_cents)))));
  list.addEventListener('change', redraw); redraw();
  teamDialog('Record one payment', h('div', { class: 'stack' }, h('p', { class: 'muted', style: 'margin:0' }, 'Tick the invoices this payment covers, like one check for several months.'), list, h('p', { style: 'margin:0' }, 'Total ', total), pf.el),
    [{ label: 'Record payment', variant: 'primary', onClick: async () => {
      const ids = boxes.filter((b) => b.checked).map((b) => b.value);
      if (!ids.length) throw new Error('Tick at least one invoice.');
      const r = await post(`/v1/team-contracts/${c.id}/payments`, { invoice_ids: ids, total_cents: sum(), ...pf.values() });
      toast(`${nplural(r.count, 'invoice')} marked paid, ${money(r.total_cents)} in all.`); render();
    } }, { label: 'Cancel', variant: 'ghost' }]);
}

function invoiceRow(i, { showTeam = false } = {}) {
  const unpaid = ['open', 'overdue'].includes(i.status);
  const title = showTeam ? h('a', { class: 'strong', href: `#/teams/${i.contract_id}`, style: 'color:inherit' }, `${i.org_name} · ${i.team_name}`) : h('span', { class: 'strong' }, i.number);
  const sub = i.status === 'paid' ? `Paid ${ymd(i.paid_on)} by ${METHOD_WORD[i.paid_method] ?? i.paid_method}${i.paid_reference ? ` ${i.paid_reference}` : ''}`
    : i.status === 'void' ? `Voided · ${i.lines[0]?.description ?? ''}`
      : [i.period_start ? `${ymd(i.period_start)} – ${ymd(i.period_end)}` : i.lines[0]?.description ?? '', i.days_past_due ? `${nplural(i.days_past_due, 'day')} past due` : `due ${ymd(i.due_on)}`, i.sent_at ? `emailed ${ago(i.sent_at).toLowerCase()}` : 'not emailed'].filter(Boolean).join(' · ');
  return h('div', { class: 'list-item', style: 'flex-wrap:wrap' },
    h('div', { class: 'grow stack-tight', style: 'min-width:220px' }, title, h('span', { class: `small ${i.days_past_due ? 'warn-text' : 'muted'}` }, `${showTeam ? `${i.number} · ` : ''}${sub}`)),
    h('span', { class: 'strong' }, money(i.amount_cents)), invBadge(i.status),
    h('div', { class: 'row wrap', style: 'gap:4px' }, h('a', { class: 'dp-btn dp-btn--ghost', href: i.link, target: '_blank', rel: 'noopener', 'aria-label': `View ${i.number} as the school sees it` }, 'View'),
      unpaid ? btn('Record payment', () => recordPaymentDialog(i), 'outline') : null,
      unpaid ? btn('Email', (e) => busy(e.currentTarget, async () => { await post(`/v1/team-invoices/${i.id}/send`); toast(`${i.number} emailed.`); render(); }), 'ghost', { 'aria-label': `Email ${i.number} again` }) : null,
      unpaid ? btn('Void', (e) => { if (confirm(`Void ${i.number}? The school can no longer pay it and it stops counting as unpaid. To bill a corrected amount, use Bill something extra.`)) busy(e.currentTarget, async () => { await post(`/v1/team-invoices/${i.id}/void`); toast(`${i.number} voided.`); render(); }); }, 'ghost', { 'aria-label': `Void ${i.number}` }) : null));
}

const teamsUi = { view: null, q: '' };
async function viewTeams(main) {
  const [contracts, unpaid, sum] = await Promise.all([get('/v1/team-contracts'), get('/v1/team-invoices?status=unpaid'), get('/v1/team-billing/summary')]);
  const all = contracts.data;
  const count = (v) => all.filter((c) => v === 'all' || c.status === v).length;
  if (!teamsUi.view) teamsUi.view = count('active') || !all.length ? 'active' : 'all';
  const overdue = unpaid.data.filter((i) => i.status === 'overdue');
  const box = h('div', { 'aria-live': 'polite' });
  const views = h('div', { class: 'row wrap tm-views', role: 'group', 'aria-label': 'Show' });
  const drawList = () => {
    const q = teamsUi.q.trim().toLowerCase();
    const shown = all.filter((c) => (teamsUi.view === 'all' || c.status === teamsUi.view) && (!q || `${c.org_name} ${c.name} ${c.po_number ?? ''}`.toLowerCase().includes(q)));
    fill(views, [['active', 'Active'], ['ended', 'Ended'], ['all', 'All']].map(([v, label]) => h('button', { type: 'button', class: 'tm-view', 'aria-pressed': String(teamsUi.view === v), onClick: () => { teamsUi.view = v; drawList(); } }, label, h('span', { class: 'muted' }, String(count(v))))));
    fill(box, !all.length ? h('div', { class: 'empty' }, 'No team contracts yet. Schools and clubs pay a flat monthly fee, and invoices go out on their own.')
      : !shown.length ? h('p', { class: 'muted' }, q ? `No ${teamsUi.view === 'all' ? '' : `${teamsUi.view} `}contracts match "${teamsUi.q.trim()}".` : `No ${teamsUi.view} contracts.`)
        : shown.map((c) => h('a', { class: 'list-item', href: `#/teams/${c.id}`, style: 'text-decoration:none;color:inherit;flex-wrap:wrap' },
          h('div', { class: 'grow stack-tight', style: 'min-width:220px' }, h('span', { class: 'strong' }, `${c.org_name} · ${c.name}`),
            h('span', { class: 'small muted' }, [`${money(c.monthly_cents)}/month`, termsName(c.terms_days), nplural(c.roster_count, 'athlete'), c.attendance_rate != null ? `${pctText(c.attendance_rate)} attendance` : null,
              c.status === 'ended' ? `ended ${ymd(c.end_date)}` : c.next_invoice_on ? `next invoice ${ymd(c.next_invoice_on)}` : 'no more invoices'].filter(Boolean).join(' · '),
            c.contact_email ? null : h('span', { class: 'warn-text' }, ' · add a billing email'))),
          c.overdue_cents ? h('span', { class: 'dp-badge dp-badge--warn' }, `${money(c.overdue_cents)} overdue`) : c.balance_cents ? h('span', { class: 'dp-badge dp-badge--neutral' }, `${money(c.balance_cents)} open`) : null,
          c.status === 'ended' ? h('span', { class: 'dp-badge dp-badge--muted' }, 'Ended') : null)));
  };
  const search = all.length > 4 ? input({ type: 'search', placeholder: 'School, team or PO number', 'aria-label': 'Search contracts', value: teamsUi.q, autocomplete: 'off' }) : null;
  search?.addEventListener('input', () => { teamsUi.q = search.value; drawList(); });
  drawList();
  const remind = overdue.length ? btn(`Email overdue reminders (${overdue.length})`, (e) => {
    if (!confirm(`Email a reminder for each overdue invoice now? ${nplural(overdue.length, 'invoice is', 'invoices are')} overdue. The weekly reminder then waits another week.`)) return;
    busy(e.currentTarget, async () => { const r = await post('/v1/team-billing/remind-overdue'); toast(`${nplural(r.sent, 'reminder')} emailed.${r.skipped ? ` ${r.skipped} had no billing email: ${r.schools_without_email.join(', ')}.` : ''}`, r.skipped ? 'warn' : 'good'); render(); });
  }, 'secondary') : null;
  fill(main,
    header('Teams', 'Groups of athletes with a shared board, and school and club contracts billed a flat monthly fee.', h('a', { class: 'dp-btn dp-btn--primary', href: '#/teams/new' }, 'New team contract')),
    groupsPanel({ api, canEdit: state.user.role !== 'front_desk' }),
    h('div', { class: 'metrics' },
      metric('Monthly contract revenue', money(sum.monthly_cents), nplural(sum.active_contracts, 'active team')),
      metric('Waiting on payment', money(sum.open_cents), nplural(sum.open_count, 'open invoice')),
      metric('Overdue', money(overdue.reduce((t, i) => t + i.amount_cents, 0)), `${overdue.length} past due`, overdue.length ? 'warn' : null),
      metric('Collected', money(sum.collected_30_cents), 'Last 30 days')),
    // Active contracts and unpaid invoices are the front of the page (owner's ask); Ended and All show every team ever
    // in the system, whatever the count.
    panel('Contracts', { subtitle: `${nplural(sum.athletes, 'athlete')} on active rosters.`, action: all.length ? views : null }, search, box),
    panel('Unpaid invoices', { subtitle: 'Invoices email the school\'s billing contact with a link to view, print or pay online. Overdue ones get a reminder each week.', action: remind },
      unpaid.data.length ? [...unpaid.data].sort((a, b) => (a.status === 'overdue' ? 0 : 1) - (b.status === 'overdue' ? 0 : 1) || a.due_on.localeCompare(b.due_on)).map((i) => invoiceRow(i, { showTeam: true })) : h('p', { class: 'muted' }, 'Nothing unpaid. Every school invoice is settled.')));
}

async function viewNewTeam(main) {
  const [orgs, settings] = await Promise.all([get('/v1/organizations'), get('/v1/settings')]);
  tzName = settings.timezone;
  const orgSel = select([['', 'A new school or club…'], ...orgs.data.map((o) => [o.id, o.name])], { value: '' });
  const o = { name: input({ maxlength: '120', autocomplete: 'off' }), kind: select(ORG_KIND), contact: input({ autocomplete: 'off' }), email: input({ type: 'email', autocomplete: 'off' }), phone: input({ type: 'tel', autocomplete: 'off' }), address: textarea() };
  const t = { name: input({ placeholder: 'Varsity Football', maxlength: '120' }), fee: input({ inputmode: 'decimal', placeholder: '1,200' }), start: input({ type: 'date', value: bizDate() }), end: input({ type: 'date' }),
    terms: select(TERMS, { value: '30' }), po: input({ maxlength: '60' }), past: select([]), notes: textarea('', { maxlength: '2000', placeholder: 'Only staff see this, like Invoices need the AD\'s signature' }) };
  const pastField = field('Months that have already started', t.past);
  const summary = h('div', { class: 'tm-summary', 'aria-live': 'polite' });
  const orgBox = h('div', { class: 'stack' },
    h('div', { class: 'form-grid' }, field('School or club name', o.name), field('Type', o.kind)),
    h('div', { class: 'form-grid cols-3' }, field('Billing contact', o.contact, 'Athletic director or treasurer'), field('Billing email', o.email, 'Invoices go here.'), field('Phone', o.phone)),
    field('Billing address', o.address));
  orgSel.addEventListener('change', () => { orgBox.style.display = orgSel.value ? 'none' : ''; });
  // What happens when you save: how many invoices go out now, and when the rest follow.
  const drawSummary = () => {
    const start = t.start.value, end = t.end.value, fee = dollarsToCents(t.fee.value), T = bizDate();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) { summary.textContent = 'Choose a start date.'; pastField.hidden = true; return; }
    if (end && end < start) { summary.textContent = 'The end date is before the start date.'; pastField.hidden = true; return; }
    const started = [];
    for (let k = 0; k < 240; k++) { const p = periodOf(start, k); if (p > T || (end && p > end)) break; started.push(p); }
    pastField.hidden = !started.length || start >= T;
    if (!pastField.hidden) {
      const keep = t.past.value || 'all';
      fill(t.past, [['all', started.length > 1 ? `Invoice all ${started.length} now` : 'Invoice it now'], ...(started.length > 1 ? [['current', `Invoice only the current month (from ${ymd(started[started.length - 1])})`]] : []), ['none', 'Don\'t invoice them, they were billed another way']]
        .map(([v, label]) => h('option', { value: v, selected: v === keep }, label)));
    }
    const mode = pastField.hidden ? 'all' : t.past.value;
    const now = mode === 'all' ? started.length : mode === 'current' ? Math.min(1, started.length) : 0;
    let next = null;
    for (let k = 0; k < 240; k++) { const p = periodOf(start, k); if (end && p > end) break; if (p > T) { next = p; break; } }
    const feeTxt = fee > 0 ? money(fee) : 'the monthly fee', day = ordinal(Number(start.slice(8, 10)));
    const parts = [];
    if (now) parts.push(now === 1 ? `One invoice for ${feeTxt} goes out as soon as you save.` : `${now} invoices of ${feeTxt}${fee > 0 ? ` (${money(fee * now)} in all)` : ''} go out as soon as you save.`);
    else if (start > T) parts.push(`The first invoice for ${feeTxt} goes out ${ymd(start)}.`);
    if (next && start <= T) parts.push(`Then one on the ${day} of each month, next ${ymd(next)}${end ? `, until ${ymd(end)}` : ''}.`);
    else if (start > T) parts.push(`Then one on the ${day} of each month${end ? ` until ${ymd(end)}` : ''}.`);
    summary.textContent = parts.join(' ') || 'No invoices go out for this contract.';
  };
  for (const el of [t.start, t.end, t.fee, t.past]) { el.addEventListener('input', drawSummary); el.addEventListener('change', drawSummary); }
  drawSummary();
  const err = h('div', { class: 'dp-error', role: 'alert' });
  const fields = { org_name: o.name, contact_email: o.email, contact_phone: o.phone, name: t.name, monthly_cents: t.fee, start_date: t.start, end_date: t.end, terms_days: t.terms, past: t.past };
  fill(main,
    header('New team contract', 'A flat monthly fee, invoiced to the school or club at the start of each month of the contract.', h('a', { class: 'dp-btn dp-btn--secondary', href: '#/teams' }, 'Cancel')),
    h('form', { class: 'dp-panel stack', style: 'max-width:820px', novalidate: true, onSubmit: (e) => { e.preventDefault(); err.textContent = ''; busy(e.submitter, async () => {
      try {
        const fee = dollarsToCents(t.fee.value);
        if (!(fee > 0)) throw Object.assign(new Error('Enter the monthly fee, like 1200.'), { details: { field: 'monthly_cents' } });
        const c = await post('/v1/team-contracts', { org_id: orgSel.value || undefined, organization: orgSel.value ? undefined : { name: o.name.value, kind: o.kind.value, contact_name: o.contact.value || undefined, contact_email: o.email.value || undefined, contact_phone: o.phone.value || undefined, billing_address: o.address.value || undefined },
          name: t.name.value, monthly_cents: fee, start_date: t.start.value, end_date: t.end.value || undefined, terms_days: Number(t.terms.value), po_number: t.po.value || undefined, notes: t.notes.value || undefined, past: pastField.hidden ? undefined : t.past.value });
        const sent = c.invoices.filter((i) => i.sent_at).length;
        toast(c.invoices.length ? `Contract created. ${nplural(c.invoices.length, 'invoice')} ${sent ? `emailed to ${c.org.contact_email}` : 'created (add a billing email to send them)'}.` : `Contract created. The first invoice goes out ${ymd(c.next_invoice_on)}.`);
        location.hash = `#/teams/${c.id}`;
      } catch (x) { fieldErr(fields, x, err); }
    }); } },
      field('School or club', orgSel), orgBox,
      h('div', { class: 'form-grid' }, field('Team', t.name), field('Monthly fee ($)', t.fee)),
      h('div', { class: 'form-grid cols-4' }, field('Start', t.start, 'Billing day each month'), field('End (optional)', t.end), field('Payment terms', t.terms), field('PO number', t.po)),
      pastField, summary, field('Notes (staff only)', t.notes),
      err, h('div', null, btn('Create contract', null, 'primary', { type: 'submit' }))));
  o.name.focus();
}

// Unsaved edits to the contract form survive a redraw after recording a payment, adding a session and so on.
const teamUi = { id: null, draft: null, allInvoices: false, q: '', sort: 'name', pasteOpen: false };
async function viewTeam(main, id) {
  if (teamUi.id !== id) Object.assign(teamUi, { id, draft: null, allInvoices: false, q: '', sort: 'name', pasteOpen: false });
  let c;
  try { c = await get(`/v1/team-contracts/${id}`); } catch (e) {
    if (!/not found/i.test(e.message)) throw e;
    return fill(main, header('Contract not found', 'It may have been removed.', h('a', { class: 'dp-btn dp-btn--secondary', href: '#/teams' }, 'All teams')), h('div', { class: 'empty' }, 'That team contract wasn\'t found. Open it from the Teams list.'));
  }
  const [locs, settings, coachList, engPanel] = await Promise.all([get('/v1/locations'), get('/v1/settings'), get('/v1/coaches'), teamPanel(id)]);
  tzName = settings.timezone;
  const ended = c.status === 'ended';
  const openInv = c.invoices.filter((i) => ['open', 'overdue'].includes(i.status));

  // Invoices
  const shown = teamUi.allInvoices ? c.invoices : c.invoices.slice(0, 6);
  const extraDesc = input({ placeholder: 'Testing day, Oct 3', maxlength: '200' }), extraAmt = input({ inputmode: 'decimal', placeholder: '0.00' });
  const invoicesPanel = h('div', { id: 'tm-inv' }, panel('Invoices', { subtitle: [c.balance_cents ? `${money(c.balance_cents)} unpaid` : 'Nothing unpaid', c.paid_cents ? `${money(c.paid_cents)} paid to date` : null, c.next_invoice_on ? `next invoice ${ymd(c.next_invoice_on)}` : null].filter(Boolean).join(' · '),
    action: openInv.length ? h('div', { class: 'row wrap', style: 'gap:8px' }, openInv.length > 1 ? btn('Record one payment', () => payManyDialog(c), 'secondary') : null,
      btn('Email statement', (e) => {
        if (!c.org.contact_email) return toast(`Add a billing email for ${c.org.name} first.`, 'warn');
        if (confirm(`Email ${c.org.contact_email} one statement listing ${nplural(openInv.length, 'open invoice')} (${money(c.balance_cents)}), each with its link to view or pay?`)) busy(e.currentTarget, async () => { const r = await post(`/v1/team-contracts/${id}/statement`); toast(`Statement emailed to ${r.to}.`); });
      }, 'secondary')) : null },
    c.invoices.length ? shown.map((i) => invoiceRow(i)) : h('p', { class: 'muted' }, `No invoices yet. The first goes out ${ymd(c.next_invoice_on ?? c.start_date)}.`),
    c.invoices.length > 6 ? btn(teamUi.allInvoices ? 'Show the latest 6' : `Show all ${c.invoices.length} invoices`, () => { teamUi.allInvoices = !teamUi.allInvoices; render(); }, 'ghost') : null,
    h('details', null, h('summary', { class: 'small', style: 'cursor:pointer;min-height:44px;display:flex;align-items:center' }, 'Bill something extra'),
      h('form', { class: 'row wrap', style: 'margin-top:8px', novalidate: true, onSubmit: (e) => { e.preventDefault(); busy(e.submitter, async () => {
        const amount = dollarsToCents(extraAmt.value);
        if (!extraDesc.value.trim()) throw new Error('Say what the invoice is for.');
        if (!(amount > 0)) throw new Error('Enter an amount above zero.');
        const i = await post(`/v1/team-contracts/${id}/invoices`, { description: extraDesc.value, amount_cents: amount });
        toast(`${i.number} ${i.sent_at ? `emailed to ${c.org.contact_email}` : 'created. Add a billing email to send it'}.`); render();
      }); } }, h('div', { class: 'grow', style: 'min-width:200px' }, field('What for', extraDesc)), h('div', { style: 'width:140px' }, field('Amount ($)', extraAmt)), h('div', { style: 'align-self:flex-end' }, btn('Create invoice', null, 'secondary', { type: 'submit' }))),
      h('p', { class: 'small muted' }, `It goes on its own invoice with the contract's terms (${termsName(c.terms_days).toLowerCase()})${c.org.contact_email ? `, emailed to ${c.org.contact_email}` : ''}.`))));

  // Contract terms
  const f = { name: input({ value: c.name, maxlength: '120' }), kind: select(ORG_KIND, { value: c.org.kind }), fee: input({ inputmode: 'decimal', value: (c.monthly_cents / 100).toFixed(2) }), end: input({ type: 'date', value: c.end_date ?? '', min: c.start_date }),
    terms: select(termsOptions(c.terms_days), { value: String(c.terms_days) }), po: input({ value: c.po_number ?? '', maxlength: '60' }),
    contact: input({ value: c.org.contact_name ?? '', autocomplete: 'off' }), email: input({ type: 'email', value: c.org.contact_email ?? '', autocomplete: 'off' }), phone: input({ type: 'tel', value: c.org.contact_phone ?? '', autocomplete: 'off' }),
    addr: textarea(c.org.billing_address), notes: textarea(c.notes, { maxlength: '2000', placeholder: 'Only staff see this, like Invoices need the AD\'s signature' }) };
  const dirty = h('span', { class: 'small warn-text', 'aria-live': 'polite' });
  const snapshot = () => Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value]));
  if (teamUi.draft) { for (const [k, val] of Object.entries(teamUi.draft)) if (f[k]) f[k].value = val; dirty.textContent = 'Unsaved changes'; }
  const cErr = h('div', { class: 'dp-error', role: 'alert' });
  const cFields = { name: f.name, monthly_cents: f.fee, end_date: f.end, terms_days: f.terms, contact_email: f.email, contact_phone: f.phone, notes: f.notes };
  const form = h('form', { class: 'stack', novalidate: true, onInput: () => { teamUi.draft = snapshot(); dirty.textContent = 'Unsaved changes'; }, onChange: () => { teamUi.draft = snapshot(); dirty.textContent = 'Unsaved changes'; }, onSubmit: (e) => { e.preventDefault(); cErr.textContent = ''; busy(e.submitter, async () => {
    try {
      const fee = dollarsToCents(f.fee.value);
      if (!(fee > 0)) throw Object.assign(new Error('Enter the monthly fee.'), { details: { field: 'monthly_cents' } });
      await patch(`/v1/organizations/${c.org.id}`, { kind: f.kind.value, contact_name: f.contact.value || null, contact_email: f.email.value || null, contact_phone: f.phone.value || null, billing_address: f.addr.value || null });
      const r = await patch(`/v1/team-contracts/${id}`, { name: f.name.value, monthly_cents: fee, end_date: f.end.value || null, terms_days: Number(f.terms.value), po_number: f.po.value || null, notes: f.notes.value || null });
      teamUi.draft = null;
      const bits = [r.restarted ? `Contract restarted. The next invoice goes out ${ymd(r.next_invoice_on)}.` : 'Contract saved.',
        r.sessions_removed ? `${nplural(r.sessions_removed, 'team session')} after the end date came off the schedule.` : null, r.sessions_added ? `${nplural(r.sessions_added, 'team session')} added up to the new end date.` : null];
      toast(bits.filter(Boolean).join(' ')); render();
    } catch (x) { fieldErr(cFields, x, cErr); }
  }); } },
    h('div', { class: 'form-grid' }, field('Team', f.name), field('Type', f.kind)),
    h('div', { class: 'form-grid' }, field('Monthly fee ($)', f.fee), field('End date', f.end), field('Terms', f.terms), field('PO number', f.po)),
    h('p', { class: 'small muted', style: 'margin:0' }, `A new fee applies from the next invoice. Team sessions follow the end date.${ended ? ' To restart, clear the end date or move it to today or later and save. Billing picks up on the next billing day; months it was ended aren\'t billed.' : ''}`),
    h('div', { class: 'dp-label' }, `Billing contact at ${c.org.name}`),
    h('div', { class: 'form-grid' }, field('Name', f.contact), field('Email', f.email, 'Invoices, statements and reminders go here.'),
      h('div', { class: 'stack-tight' }, field('Phone', f.phone), c.org.contact_phone ? h('a', { class: 'small', href: `tel:${c.org.contact_phone.replace(/[^\d+]/g, '')}` }, `Call ${c.org.contact_phone}`) : null)),
    field('Billing address', f.addr), field('Notes (staff only)', f.notes), cErr,
    h('div', { class: 'row wrap' }, btn('Save contract', null, 'primary', { type: 'submit' }), dirty, h('span', { class: 'grow' }),
      ended ? null : btn('End contract', (e) => {
        if (confirm(`End ${c.org.name} ${c.name}? No more invoices go out and future team sessions come off the schedule. Unpaid invoices stay open and the roster is kept.`)) busy(e.currentTarget, async () => {
          const r = await patch(`/v1/team-contracts/${id}`, { status: 'ended' }); teamUi.draft = null;
          toast(`Contract ended.${r.sessions_removed ? ` ${nplural(r.sessions_removed, 'future team session')} came off the schedule.` : ''}`); render();
        });
      }, 'ghost')));
  const contractPanel = h('div', { id: 'tm-contract' }, panel('Contract', { subtitle: ended ? `Ended ${ymd(c.end_date)}` : `${money(c.monthly_cents)}/month since ${ymd(c.start_date)}, billed on the ${ordinal(Number(c.start_date.slice(8, 10)))}${c.next_invoice_on ? ` · next invoice ${ymd(c.next_invoice_on)}` : ''}` }, form));

  // Team sessions
  const activeSeries = c.series.filter((x) => x.active);
  const sd = { loc: select(locs.data.map((l) => [l.id, l.name])), time: input({ type: 'time', value: '15:30' }), dur: input({ type: 'number', value: '90', min: '10', max: '600', inputmode: 'numeric' }),
    start: input({ type: 'date', value: bizDate() > c.start_date ? bizDate() : c.start_date, max: c.end_date ?? undefined }), coach: coachPicker(coachList.data, null) };
  const days = DAY_NAMES.map((d, i) => h('label', { class: 'row small', style: 'gap:6px;min-height:44px' }, h('input', { type: 'checkbox', value: String(i) }), d));
  const schedPanel = h('div', { id: 'tm-sessions' }, panel('Team sessions', { subtitle: activeSeries.length ? activeSeries.map((x) => `${x.weekdays.map((d) => DAY_NAMES[d]).join(', ')} at ${hm12(x.start_time)}`).join('; ') : 'Not on the schedule yet.', action: h('a', { class: 'dp-btn dp-btn--secondary', href: '#/schedule' }, 'Schedule') },
    activeSeries.map((x) => h('div', { class: 'list-item', style: 'flex-wrap:wrap' }, h('div', { class: 'grow stack-tight', style: 'min-width:200px' }, h('span', null, `${x.weekdays.map((d) => DAY_NAMES[d]).join(', ')} at ${hm12(x.start_time)} · ${x.duration_min} min`),
      h('span', { class: 'small muted' }, [x.location_name, x.coach_name ?? 'no coach set', x.next_starts_at ? `next ${tzFmt(x.next_starts_at, { weekday: 'short', month: 'short', day: 'numeric' })}` : 'no more sessions scheduled', x.end_date ? `until ${ymd(x.end_date)}` : null].filter(Boolean).join(' · '))),
      btn('Remove', (e) => { if (confirm('Take these team sessions off the schedule? Future sessions are canceled. Past attendance is kept.')) busy(e.currentTarget, async () => { const r = await del(`/v1/team-contracts/${id}/sessions/${x.id}`); toast(`${nplural(r.sessions_removed, 'future session')} came off the schedule.`); render(); }); }, 'ghost', { 'aria-label': `Remove ${x.weekdays.map((d) => DAY_NAMES[d]).join(', ')} at ${hm12(x.start_time)}` }))),
    ended ? h('p', { class: 'muted small' }, 'This contract has ended. Restart it to schedule team sessions.') : !locs.data.length ? h('p', { class: 'muted small' }, 'Add a location first (Point of sale, Locations).') : h('form', { class: 'stack', onSubmit: (e) => { e.preventDefault(); busy(e.submitter, async () => {
      const weekdays = days.map((l) => l.querySelector('input')).filter((i) => i.checked).map((i) => Number(i.value));
      if (!weekdays.length) throw new Error('Choose at least one day.');
      const x = await saveAnyway((c) => post(`/v1/team-contracts/${id}/sessions`, { location_id: sd.loc.value, weekdays, start_time: sd.time.value, duration_min: Number(sd.dur.value), start_date: sd.start.value, coach_id: sd.coach.value || null, ...c }));
      if (!x) return;
      toast(`${nplural(x.upcoming_sessions, 'team session')} added to your schedule${c.end_date ? `, until ${ymd(c.end_date)}` : ' for the next 8 weeks (more are added as time goes on)'}.`); render();
    }); } },
      h('fieldset', { style: 'border:0;padding:0;margin:0' }, h('legend', { class: 'dp-label' }, 'Days'), h('div', { class: 'row wrap', style: 'gap:4px 14px' }, days)),
      h('div', { class: 'form-grid cols-3' }, field('Where', sd.loc), field('Starts', sd.time), field('Minutes', sd.dur)),
      h('div', { class: 'form-grid' }, field('First day', sd.start), field('Coach', sd.coach)),
      h('div', null, btn('Add team sessions', null, 'secondary', { type: 'submit' })))));

  // Roster
  const last = c.recent_sessions[0];
  const listBox = h('div', { 'aria-live': 'polite' });
  const drawRoster = () => {
    const q = teamUi.q.trim().toLowerCase();
    let rows = c.roster.filter((a) => !q || `${a.name} ${a.athlete_id ?? ''} ${a.position ?? ''}`.toLowerCase().includes(q));
    if (teamUi.sort === 'attendance') rows = [...rows].sort((x, y) => (x.attendance_rate ?? 2) - (y.attendance_rate ?? 2));
    if (teamUi.sort === 'grad') rows = [...rows].sort((x, y) => (x.grad_year ?? 9999) - (y.grad_year ?? 9999) || x.name.localeCompare(y.name));
    fill(listBox, !c.roster.length ? h('p', { class: 'muted' }, 'No athletes yet. Paste the team list below, or add a client you already have.')
      : !rows.length ? h('p', { class: 'muted' }, `Nobody on the roster matches "${teamUi.q.trim()}".`)
        : rows.map((a) => {
          const low = a.attendance_rate != null && a.attendance_rate < 0.6;
          return h('div', { class: 'list-item', style: 'flex-wrap:wrap' },
            h('div', { class: 'grow stack-tight', style: 'min-width:200px' }, a.client_id ? h('a', { class: 'strong', href: `#/clients/${a.client_id}`, style: 'color:inherit' }, a.name) : h('span', { class: 'strong' }, a.name),
              h('span', { class: 'small muted' }, [a.athlete_id, a.position, a.grad_year ? `Class of ${a.grad_year}` : null].filter(Boolean).join(' · '), ' · ',
                h('span', { class: low ? 'warn-text' : '' }, a.sessions_held ? `attendance ${pctText(a.attendance_rate)} (${a.sessions_attended} of ${a.sessions_held})` : 'no sessions yet'),
                a.last_seen ? ` · last here ${tzFmt(a.last_seen, { month: 'short', day: 'numeric' })}` : '')),
            btn('Remove', (e) => { if (confirm(`Take ${a.name} off this roster? Their profile and results are kept.`)) busy(e.currentTarget, async () => {
              await del(`/v1/team-contracts/${id}/roster/${a.id}`); render();
              undoToast(`${a.name} removed from the roster.`, () => busy(null, async () => { await post(`/v1/team-contracts/${id}/roster/${a.id}/restore`); toast(`${a.name} is back on the roster.`); render(); }));
            }); }, 'ghost', { 'aria-label': `Remove ${a.name} from the roster` }));
        }));
  };
  drawRoster();
  const find = c.roster.length > 5 ? input({ type: 'search', placeholder: 'Find a player', 'aria-label': 'Find on the roster', value: teamUi.q, autocomplete: 'off' }) : null;
  find?.addEventListener('input', () => { teamUi.q = find.value; drawRoster(); });
  const sort = c.roster.length > 5 ? select([['name', 'Name, A to Z'], ['attendance', 'Lowest attendance first'], ['grad', 'Grad year']], { value: teamUi.sort, 'aria-label': 'Sort roster' }) : null;
  sort?.addEventListener('change', () => { teamUi.sort = sort.value; drawRoster(); });
  const bars = c.recent_sessions.length > 1 && c.roster.length ? h('div', { class: 'tm-bars', role: 'img', 'aria-label': `Check-ins at the last ${c.recent_sessions.length} team sessions, oldest first: ${c.recent_sessions.slice().reverse().map((s) => `${s.here} of ${Math.max(s.here, s.roster)}`).join(', ')}` },
    c.recent_sessions.slice().reverse().map((s) => { const r = s.here / Math.max(1, s.here, s.roster); return h('span', { class: r < 0.6 ? 'low' : '', style: `height:${Math.max(2, Math.round(28 * r))}px`, title: `${tzFmt(s.starts_at, { month: 'short', day: 'numeric' })}: ${s.here} of ${Math.max(s.here, s.roster)} here` }); })) : null;
  const names = textarea('', { rows: '4', placeholder: 'One athlete per line: Name, position, grad year\nJalen Brooks, QB, 2027\nMarcus Hill, WR, 2028', 'aria-label': 'Team list' });
  const paste = h('details', { open: !c.roster.length || teamUi.pasteOpen, onToggle: (e) => { teamUi.pasteOpen = e.currentTarget.open; } },
    h('summary', { class: 'small', style: 'cursor:pointer;min-height:44px;display:flex;align-items:center' }, 'Paste a team list'),
    h('form', { class: 'stack', onSubmit: (e) => { e.preventDefault(); busy(e.submitter, () => pasteRoster(c, names)); } },
      names, h('div', null, btn('Check the list', null, 'secondary', { type: 'submit' })),
      h('p', { class: 'small muted', style: 'margin:0' }, 'Nothing is saved until the whole list checks out. Each new player gets a client profile and an Athlete ID (a team-only client: no membership). An Athlete ID on a line puts that client on the team. Names already on the roster are skipped, and names that match a client you already have can be linked instead. Rows copied from a spreadsheet work too.')));
  const rosterPanel = h('div', { id: 'tm-roster' }, panel(`Roster · ${c.roster.length}`, { subtitle: [c.team_rate != null ? `Team attendance ${pctText(c.team_rate)}` : 'Check athletes in from each team session. Attendance counts from the day each athlete joins.', last ? `last session ${tzFmt(last.starts_at, { weekday: 'short', month: 'short', day: 'numeric' })}: ${last.here} of ${Math.max(last.here, last.roster)} here` : null].filter(Boolean).join(' · '), action: bars },
    h('div', { class: 'row wrap', style: 'gap:8px' }, find ? h('div', { class: 'grow', style: 'min-width:160px' }, find) : null, sort ? h('div', { style: 'min-width:180px' }, sort) : null,
      btn('Add existing client', () => addExistingDialog(c), 'secondary'),
      c.roster.length ? btn('Export CSV', () => {
        downloadCsv(`${`${c.org.name} ${c.name}`.replace(/[^\w]+/g, '-').toLowerCase()}-roster-${bizDate()}.csv`, [['Name', 'Athlete ID', 'Position', 'Grad year', 'Attendance', 'Sessions attended', 'Team sessions', 'Last here'],
          ...c.roster.map((a) => [a.name, a.athlete_id ?? '', a.position ?? '', a.grad_year ?? '', a.attendance_rate == null ? '' : pctText(a.attendance_rate), a.sessions_attended, a.sessions_held, a.last_seen ? tzFmt(a.last_seen, { year: 'numeric', month: '2-digit', day: '2-digit' }) : ''])]);
        toast(`Exported ${nplural(c.roster.length, 'athlete')}.`);
      }, 'ghost') : null),
    listBox, paste));

  const jumps = [['tm-inv', 'Invoices'], ['tm-roster', 'Roster'], ['tm-sessions', 'Team sessions'], ['tm-contract', 'Contract'], ['tm-eng', 'Goals & messages']];
  fill(main,
    header(c.org.name, `${c.name} · ${money(c.monthly_cents)}/month${c.org.kind === 'club' ? ' · club' : ''}${ended ? ` · ended ${ymd(c.end_date)}` : ''}`, h('a', { class: 'dp-btn dp-btn--secondary', href: '#/teams' }, 'All teams')),
    h('nav', { class: 'tm-jump', 'aria-label': 'Sections' }, jumps.map(([t, label]) => h('button', { type: 'button', onClick: () => document.getElementById(t)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, label))),
    c.org.contact_email ? null : h('div', { class: 'test-banner', role: 'note' }, `Add a billing email for ${c.org.name} so invoices, statements and reminders can be emailed.`),
    ended ? h('div', { class: 'test-banner', role: 'note' }, `This contract ended ${ymd(c.end_date)}. No invoices go out. To restart it, clear the end date or move it later and save.`) : null,
    invoicesPanel,
    h('div', { class: 'grid grid-2' }, h('div', { class: 'stack', style: 'gap:24px;min-width:0' }, rosterPanel, h('div', { id: 'tm-eng' }, engPanel)), h('div', { class: 'stack', style: 'gap:24px;min-width:0' }, schedPanel, contractPanel)));
}

// Paste: check the whole list first. Problem lines are listed and nothing is saved; names that match a client you
// already have need a choice (link them, or add a new athlete) before anything is added.
async function pasteRoster(c, names) {
  const text = names.value;
  if (!text.trim()) { names.focus(); throw new Error('Paste at least one name, one per line.'); }
  const plan = await post(`/v1/team-contracts/${c.id}/roster/check`, { names: text });
  const save = async (links = {}) => {
    const r = await post(`/v1/team-contracts/${c.id}/roster`, { names: text, links });
    const bits = [r.added ? `${nplural(r.added, 'new athlete')} added` : null, r.linked ? `${r.linked} existing ${r.linked === 1 ? 'client' : 'clients'} linked` : null, r.skipped ? `${r.skipped} already on the roster` : null].filter(Boolean);
    teamUi.pasteOpen = false;
    toast(bits.length ? `${bits.join(', ')}.` : 'Nothing new to add.'); render();
  };
  const errors = plan.rows.filter((r) => r.status === 'error'), matches = plan.rows.filter((r) => r.status === 'match');
  if (errors.length) {
    teamDialog(`Fix ${nplural(errors.length, 'line')} first`, h('div', { class: 'stack' }, h('p', { style: 'margin:0' }, 'Nothing was added. Each line needs a first and last name; the position and grad year are optional.'),
      h('ul', { style: 'margin:0;padding-left:18px' }, errors.map((r) => h('li', null, r.error)))), [{ label: 'Edit the list', variant: 'primary', onClick: () => { setTimeout(() => names.focus(), 0); } }]);
    return;
  }
  if (!matches.length) return save();
  const picks = matches.map((m) => select([['', 'Choose…'], ...m.matches.map((x) => [x.id, `Link to ${x.name} (${[x.athlete_id, x.birth_date ? `born ${ymd(x.birth_date)}` : null, x.teams ? `on ${x.teams}` : null].filter(Boolean).join(', ')})`]), ['new', 'Add as a new athlete']], { value: '', 'aria-label': `What to do with ${m.name}` }));
  teamDialog('Link clients you already have?', h('div', { class: 'stack' },
    h('p', { style: 'margin:0' }, `${matches.length === 1 ? 'One name matches' : `${matches.length} names match`} a client you already have. Link to put that client on this team (their app gets team goals and messages), or add a new athlete if it's someone else with the same name.`),
    matches.map((m, n) => h('div', { class: 'stack-tight' }, h('span', { class: 'strong' }, `Line ${m.line}: ${m.name}`, m.position ? h('span', { class: 'muted small' }, ` · ${m.position}`) : null, m.grad_year ? h('span', { class: 'muted small' }, ` · ${m.grad_year}`) : null), picks[n])),
    h('p', { class: 'small muted', style: 'margin:0' }, `${nplural(plan.counts.new, 'other new name')}${plan.counts.skip ? `, ${plan.counts.skip} already on the roster` : ''}.`)),
  [{ label: 'Add to roster', variant: 'primary', onClick: async () => {
    const undecided = matches.filter((m, n) => !picks[n].value);
    if (undecided.length) throw new Error(`Choose what to do with ${undecided.map((m) => m.name).join(', ')}.`);
    await save(Object.fromEntries(matches.map((m, n) => [m.line, picks[n].value]).filter(([, val]) => val && val !== 'new')));
  } }, { label: 'Cancel', variant: 'ghost' }]);
}

// Search every client and put one on this roster. Someone on another team is asked about first.
function addExistingDialog(c) {
  const q = input({ type: 'search', autocomplete: 'off', placeholder: 'Like Ava Lopez or AVALOP2026' });
  const out = h('div', { 'aria-live': 'polite' }, h('p', { class: 'small muted', style: 'margin:0' }, 'Type at least two letters.'));
  let timer;
  const add = async (b, x, extra = {}) => {
    b.disabled = true;
    try {
      const r = await post(`/v1/team-contracts/${c.id}/roster/existing`, { client_id: x.id, ...extra });
      document.getElementById('dialog').close();
      toast(`${x.name} added to the roster${r.moved_from.length ? ` and taken off ${r.moved_from.join(', ')}` : ''}.`); render();
    } catch (e) {
      b.disabled = false;
      if (e.code !== 'confirm_required') return toast(e.message, 'warn');
      fill(out, h('div', { class: 'stack' }, h('p', { style: 'margin:0' }, e.message), h('div', { class: 'row wrap' },
        btn('Move them here', (ev) => add(ev.currentTarget, x, { move: true }), 'secondary'), btn('Keep them on both', (ev) => add(ev.currentTarget, x, { keep: true }), 'secondary'), btn('Back', () => search(), 'ghost'))));
    }
  };
  const search = async () => {
    const val = q.value.trim();
    if (val.length < 2) return fill(out, h('p', { class: 'small muted', style: 'margin:0' }, 'Type at least two letters.'));
    let rows;
    try { rows = (await get(`/v1/team-contracts/${c.id}/client-search?q=${encodeURIComponent(val)}`)).data; } catch (e) { return fill(out, h('p', { class: 'dp-error' }, e.message)); }
    fill(out, rows.length ? rows.map((x) => h('div', { class: 'list-item', style: 'min-height:52px' }, h('div', { class: 'grow stack-tight' }, h('span', { class: 'strong' }, x.name), h('span', { class: 'small muted' }, [x.athlete_id, x.teams ? `on ${x.teams}` : null].filter(Boolean).join(' · '))),
      x.on_roster ? h('span', { class: 'small muted' }, 'On this roster') : btn(x.teams ? 'Add or move' : 'Add', (e) => add(e.currentTarget, x), 'secondary', { 'aria-label': `Add ${x.name}` })))
      : h('p', { class: 'small muted', style: 'margin:0' }, 'No clients match. Paste their name into the team list instead to add them as a new athlete.'));
  };
  q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 200); });
  teamDialog('Add an existing client', h('div', { class: 'stack' }, field('Name or Athlete ID', q), out), [{ label: 'Done', variant: 'ghost' }]);
  q.focus();
}

// ---------- Athlete ID ----------
const idChip = (id) => (id ? h('button', { type: 'button', class: 'dp-badge dp-badge--neutral', style: 'font-family:var(--font-mono);cursor:pointer;border:0', title: 'Copy athlete ID',
  onClick: async (e) => { e.stopPropagation(); await navigator.clipboard?.writeText(id).catch(() => {}); toast(`${id} copied.`); } }, id) : null);

// ---------- Testing ----------
const UNIT_LABEL = { s: 's', ms: 'ms', in: 'in', ft: 'ft', cm: 'cm', m: 'm', lb: 'lb', kg: 'kg', mph: 'mph', 'km/h': 'km/h', 'm/s': 'm/s', 'ft/s': 'ft/s', N: 'N', W: 'W', 'W/kg': 'W/kg', 'N/kg': 'N/kg', 'N/s': 'N/s', '%': '%', reps: 'reps', ratio: '', level: '', rpm: 'rpm', deg: '°', points: 'pts', shuttles: 'shuttles', 'ml/kg/min': 'ml/kg/min' };
// Broad jumps read as feet and inches; everything else as number + unit.
function fmtResult(v, unit, decimals = 2, { delta = false } = {}) {
  if (v == null || !Number.isFinite(v)) return '—';
  if (unit === 'in' && Math.abs(v) >= 48 && !delta) { const ft = Math.floor(v / 12), inch = v - ft * 12; return `${ft}′ ${inch.toFixed(inch % 1 ? 1 : 0)}″`; }
  const n = Number(v).toFixed(decimals ?? 2);
  return `${n}${UNIT_LABEL[unit] === '' ? '' : ` ${UNIT_LABEL[unit] ?? unit}`}`;
}
// Values as typed on a testing day: 4.71, "4,71", 8'5" for feet and inches, 1:32 for minutes and seconds.
function parseTyped(raw, unit) {
  const t = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!t) return null;
  const fi = t.match(/^(\d+)\s*(?:'|′|ft)\s*(\d+(?:\.\d+)?)?\s*(?:"|″|in)?$/);
  if (fi && unit === 'in') return Number(fi[1]) * 12 + Number(fi[2] ?? 0);
  const ms = t.match(/^(\d+):(\d{1,2}(?:\.\d+)?)$/);
  if (ms && unit === 's') return Number(ms[1]) * 60 + Number(ms[2]);
  const n = /^-?\d+,\d+$/.test(t) ? Number(t.replace(',', '.')) : Number(t);
  return Number.isFinite(n) ? n : NaN;
}
// A metric's possible range is [lowest, highest] (the coach's own from the Test library, or the built-in one); a built-in
// range can be one-sided (null for the open end), like the server's.
const outOfRange = (v, r) => !!r && ((r[0] != null && v < r[0]) || (r[1] != null && v > r[1]));
const rangeWords = (r, unit) => { const u = UNIT_LABEL[unit] ? ` ${UNIT_LABEL[unit]}` : ''; return r[0] != null && r[1] != null ? `${r[0]}–${r[1]}${u}` : r[0] != null ? `at least ${r[0]}${u}` : `at most ${r[1]}${u}`; };
const typedHint = (metric) => (metric.unit === 'in' && (metric.range?.[1] ?? 0) >= 60 ? 'Feet and inches work: 8\'5"' : metric.unit === 's' && (metric.range?.[1] ?? 0) >= 90 ? 'Minutes work: 1:32' : null);
const better = (metric, a, b) => (metric.better === 'lower' ? a < b : a > b);
const shortTest = (t) => t.name.replace(/ \(.*\)$/, '');
// Answers a 409 confirmation_required by asking, then sends the same request again with the confirmation.
async function withConfirm(send, ask) {
  try { return await send(false); }
  catch (e) { if (e.code !== 'confirmation_required') throw e; if (!confirm(ask(e))) return null; return send(true); }
}

// Front desk enters results and adds walk-ups; planning days, uploads, devices and linking are for owners and coaches.
const deskStop = (main, title) => (state.user?.role === 'front_desk' ? (fill(main, header(title, null, h('a', { class: 'dp-btn dp-btn--secondary', href: '#/testing' }, 'Testing')), h('div', { class: 'empty' }, 'Owners and coaches do this. You can enter results and add walk-ups on a testing day.')), true) : false);
let testingFilter = { status: 'all', q: '' };
async function viewTesting(main) {
  const desk = state.user?.role === 'front_desk';          // front desk can't open devices, uploads or the results queue
  const [days, integrations] = await Promise.all([get('/v1/testing-sessions'), desk ? { data: [] } : get('/v1/integrations')]);
  const connected = integrations.data.filter((i) => i.connected);
  const list = h('div', { class: 'stack-tight' });
  const toggles = [['all', 'All'], ['open', 'Open'], ['shared', 'Shared']].map(([k, label]) => h('button', { type: 'button', class: 'tm-view', 'aria-pressed': String(testingFilter.status === k), onClick: () => { testingFilter.status = k; toggles.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.k === k))); draw(); }, 'data-k': k }, label));
  const find = input({ type: 'search', placeholder: 'Find a day by name or team', value: testingFilter.q, 'aria-label': 'Find a testing day', style: 'max-width:320px' });
  find.addEventListener('input', () => { testingFilter.q = find.value; draw(); });
  function draw() {
    const q = testingFilter.q.trim().toLowerCase();
    const shown = days.data.filter((d) => (testingFilter.status === 'all' || d.status === testingFilter.status) && (!q || `${d.name} ${d.team_name ?? ''}`.toLowerCase().includes(q)));
    fill(list, shown.length ? shown.map((d) => {
      const pct = d.progress.planned ? Math.round((d.progress.done / d.progress.planned) * 100) : 0;
      return h('a', { class: 'list-item', href: `#/testing/${d.id}`, style: 'text-decoration:none;color:inherit;flex-wrap:wrap' },
        h('div', { class: 'grow stack-tight', style: 'min-width:200px' }, h('span', { class: 'strong' }, d.name),
          h('span', { class: 'small muted' }, [ymd(d.date), d.team_name, `${d.athletes_count} ${d.athletes_count === 1 ? 'athlete' : 'athletes'}`, `${d.tests.length} ${d.tests.length === 1 ? 'test' : 'tests'}`].filter(Boolean).join(' · '))),
        d.status === 'shared' ? h('span', { class: 'dp-badge dp-badge--good' }, 'Shared')
          : h('span', { class: `dp-badge dp-badge--${d.progress.done ? 'neutral' : 'muted'}`, title: 'Athlete-and-test pairs with a result' }, d.progress.planned ? `${d.progress.done}/${d.progress.planned} done (${pct}%)` : 'No tests'));
    }) : h('div', { class: 'empty' }, days.data.length ? 'No testing days match. Clear the search or pick All.' : desk ? 'No testing days yet. An owner or coach starts one.' : 'No testing days yet. Start one, or upload results from a device.'));
  }
  draw();
  fill(main,
    days.waiting ? h('div', { class: 'test-banner row wrap', style: 'gap:12px' }, h('span', { class: 'grow' }, `${days.waiting} ${days.waiting === 1 ? 'result is' : 'results are'} waiting to be linked to a profile.${desk ? ' An owner or coach links them.' : ''}`), desk ? null : h('a', { class: 'dp-btn dp-btn--outline', href: '#/testing/queue' }, 'Link them')) : null,
    header('Testing', 'Combines, evaluations and team testing. Enter results by hand or stopwatch, upload sheets, or connect your devices.', h('div', { class: 'row wrap' },
      h('a', { class: 'dp-btn dp-btn--secondary', href: '#/testing/library' }, 'Test library'),
      desk ? null : h('a', { class: 'dp-btn dp-btn--secondary', href: '#/testing/maxes' }, 'Max report'),
      desk ? null : h('a', { class: 'dp-btn dp-btn--secondary', href: '#/testing/connections' }, 'Devices'),
      desk ? null : h('a', { class: 'dp-btn dp-btn--secondary', href: '#/testing/upload' }, 'Upload results'),
      desk ? null : h('a', { class: 'dp-btn dp-btn--primary', href: '#/testing/new' }, 'New testing day'))),
    connected.length ? h('p', { class: 'small muted' }, `Connected: ${connected.map((i) => i.name.split(' (')[0]).join(', ')}.`) : null,
    panel('Testing days', { action: h('div', { class: 'row wrap tm-views' }, toggles) }, h('div', null, find), list));
}

// New athlete from a name (owner's ask: "add athletes right at that spot to create a profile: first name, last name,
// birthday, email and phone, but all we need is first name and last name to start"). post() makes the profile (a day's
// quick-athlete route, or /v1/athletes/quick while a day is set up); done(r) gets the answer.
function newAthleteDialog({ post: send, done, dayWords = 'adds them to today' }) {
  const fn = input({ 'aria-label': 'First name', autocomplete: 'off' }), ln = input({ 'aria-label': 'Last name', autocomplete: 'off' }), bd = input({ type: 'date', 'aria-label': 'Birthday', max: bizDate() });
  const em = input({ type: 'email', 'aria-label': 'Email', autocomplete: 'off', placeholder: 'Optional' }), ph = input({ type: 'tel', 'aria-label': 'Phone', autocomplete: 'off', placeholder: 'Optional' });
  const isParent = h('input', { type: 'checkbox' }), pn = input({ 'aria-label': 'Parent name', placeholder: 'Parent\'s name' });
  const parentRow = h('div', { hidden: true }, field('Parent\'s name', pn));
  isParent.addEventListener('change', () => { parentRow.hidden = !isParent.checked; if (isParent.checked) pn.focus(); });
  teamDialog('New athlete', h('div', { class: 'stack' },
    h('div', { class: 'form-grid' }, field('First name', fn), field('Last name', ln)),
    h('div', { class: 'form-grid cols-3' }, field('Birthday', bd, 'Optional'), field('Email', em), field('Phone', ph)),
    h('label', { class: 'row small', style: 'gap:8px;min-height:44px' }, isParent, 'The email and phone are a parent\'s'), parentRow,
    h('p', { class: 'small muted', style: 'margin:0' }, `First and last name are all that's needed: the profile and Athlete ID are made at once and this ${dayWords}. Add an email now and the account is made on it and they're emailed to finish the profile (the waiver is the only thing they must do); leave it empty and add the email and phone on the client page later.`)),
    [{ label: 'Add', variant: 'primary', onClick: async () => {
      if (!fn.value.trim() || !ln.value.trim()) throw new Error('Type the first and last name.');
      const r = await send({ first_name: fn.value.trim(), last_name: ln.value.trim(), birth_date: bd.value || null, email: em.value.trim() || null, phone: ph.value.trim() || null, parent_name: isParent.checked ? pn.value.trim() || null : null });
      toast(`${r.client.name} added (${r.client.athlete_id}).${r.sent_to?.length ? ` Email sent to ${r.sent_to.join(', ')}.` : ''}`);
      done(r);
    } }, { label: 'Cancel' }]);
  fn.focus();
}
async function viewNewTesting(main) {
  if (deskStop(main, 'New testing day')) return;
  const qs = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const [lib, clientsList, teamList, days, presetList] = await Promise.all([get('/v1/tests'), get('/v1/clients'), get('/v1/teams'), get('/v1/testing-sessions'), get('/v1/test-presets')]);
  const name = input({ value: 'Testing day', 'aria-label': 'Name' }), date = input({ type: 'date', value: bizDate() });
  let nameTouched = false;
  name.addEventListener('input', () => { nameTouched = true; });
  const setName = (text) => { if (!nameTouched) name.value = text; };
  const teams = teamList.data;                              // active teams, names only (coaches can't see contracts)
  const team = select([['', 'Individual athletes'], ...teams.map((c) => [c.id, `${c.org_name} ${c.name} (${c.roster_count})`])], { value: '' });
  const retest = select([['', 'No, pick athletes and tests'], ...days.data.map((d) => [d.id, `${d.name} (${ymd(d.date)}, ${d.athletes_count} athletes, ${d.tests.length} tests)`])], { value: qs.get('retest') ?? '' });

  // Athletes: find, tick all shown, clear.
  const picked = new Set();
  const athletes = clientsList.data.map((c) => ({ ...c, cb: h('input', { type: 'checkbox', 'aria-label': c.name, onChange: (e) => { e.target.checked ? picked.add(c.id) : picked.delete(c.id); countA(); } }) }));
  const athleteRows = athletes.map((a) => { const row = h('label', { class: 'row small ts-pick' }, a.cb, h('span', null, a.name), h('span', { class: 'muted', style: 'font-family:var(--font-mono);font-size:12px' }, a.athlete_id)); a.row = row; return row; });
  const findA = input({ type: 'search', placeholder: 'Find an athlete by name or ID', 'aria-label': 'Find an athlete' });
  const aCount = h('span', { class: 'small muted' });
  const countA = () => { aCount.textContent = `${picked.size} picked`; };
  const shownA = () => athletes.filter((a) => a.row.style.display !== 'none');
  findA.addEventListener('input', () => { const q = findA.value.trim().toLowerCase(); athletes.forEach((a) => { a.row.style.display = !q || `${a.name} ${a.athlete_id}`.toLowerCase().includes(q) ? '' : 'none'; }); });
  const pickList = h('div', { class: 'ts-picklist' }, athleteRows.length ? athleteRows : h('p', { class: 'muted small' }, 'No clients yet. Add one with New athlete, or pick a team.'));
  // A brand-new athlete made right here (owner's ask): the profile is made from the name and the row lands ticked.
  const addNew = () => newAthleteDialog({ post: (body) => post('/v1/athletes/quick', body), dayWords: 'ticks them for this day', done: (r) => {
    const c = r.client, a = { ...c, cb: h('input', { type: 'checkbox', 'aria-label': c.name, checked: true, onChange: (e) => { e.target.checked ? picked.add(c.id) : picked.delete(c.id); countA(); } }) };
    a.row = h('label', { class: 'row small ts-pick' }, a.cb, h('span', null, c.name), h('span', { class: 'muted', style: 'font-family:var(--font-mono);font-size:12px' }, c.athlete_id), h('span', { class: 'dp-badge dp-badge--good' }, 'New'));
    athletes.unshift(a); if (!athleteRows.length) pickList.replaceChildren(); athleteRows.unshift(a.row); pickList.prepend(a.row); picked.add(c.id); countA();
  } });
  const athleteBox = h('div', { class: 'stack' }, h('div', { class: 'dp-label' }, 'Athletes (walk-ups can be added on the day)'),
    h('div', { class: 'row wrap' }, h('div', { class: 'grow', style: 'min-width:220px' }, findA),
      btn('New athlete', addNew, 'secondary'),
      btn('Tick all shown', () => { shownA().forEach((a) => { a.cb.checked = true; picked.add(a.id); }); countA(); }, 'secondary'),
      btn('Clear', () => { athletes.forEach((a) => { a.cb.checked = false; }); picked.clear(); countA(); }, 'ghost'), aCount),
    pickList);
  countA();

  // Tests: find, presets, and the running order with remove buttons.
  const order = [];
  const testBoxes = new Map();
  const orderList = h('ol', { class: 'ts-order' });
  const drawOrder = () => fill(orderList, order.length ? order.map((k, i) => { const t = lib.data.find((x) => x.key === k);
    return h('li', { class: 'row', style: 'gap:8px' }, h('span', { class: 'muted small', style: 'min-width:20px' }, `${i + 1}.`), h('span', { class: 'grow' }, t.name), btn('×', () => toggleTest(k, false), 'ghost', { 'aria-label': `Remove ${t.name}`, class: 'dp-btn dp-btn--ghost ts-x' })); })
    : h('li', { class: 'muted small', style: 'list-style:none' }, 'No tests yet. Tick tests below or start from a preset.'));
  const toggleTest = (k, on) => { const cb = testBoxes.get(k); if (cb) cb.checked = on; const i = order.indexOf(k); if (on && i < 0) order.push(k); if (!on && i >= 0) order.splice(i, 1); drawOrder(); };
  const byCat = lib.categories.map((cat) => [cat, lib.data.filter((t) => t.category === cat.key)]).filter(([, ts]) => ts.length);
  const catBlocks = byCat.map(([cat, ts]) => {
    const labels = ts.map((t) => { const cb = h('input', { type: 'checkbox', value: t.key, onChange: (e) => toggleTest(t.key, e.target.checked) }); testBoxes.set(t.key, cb); const l = h('label', { class: 'row small ts-pick' }, cb, t.name); l.dataset.search = `${t.name} ${t.key} ${(t.aliases ?? []).join(' ')}`.toLowerCase(); return l; });
    const d = h('details', null, h('summary', { class: 'strong ts-summary' }, cat.name), h('div', { class: 'row wrap', style: 'gap:0 16px;margin:4px 0 8px' }, labels));
    return { d, labels };
  });
  const findT = input({ type: 'search', placeholder: 'Find a test', 'aria-label': 'Find a test' });
  findT.addEventListener('input', () => { const q = findT.value.trim().toLowerCase(); catBlocks.forEach(({ d, labels }) => { let any = false; labels.forEach((l) => { const hit = !q || l.dataset.search.includes(q); l.style.display = hit ? '' : 'none'; any ||= hit; }); d.style.display = any ? '' : 'none'; d.open = !!q && any; }); });
  // Presets are kept in the Test library; a preset adds its tests in its own order.
  const usePreset = (p) => { p.tests.forEach((t) => { if (testBoxes.has(t.key)) toggleTest(t.key, true); }); setName(team.value ? name.value : p.name); };
  const usable = presetList.data.filter((p) => p.tests.length);
  const presets = usable.length ? h('div', { class: 'row wrap' }, usable.map((p) => btn(p.name, () => usePreset(p), 'secondary', { title: p.tests.map((t) => t.name).join(', ') })))
    : h('p', { class: 'small muted', style: 'margin:0' }, 'No presets yet. ', h('a', { href: '#/testing/library?tab=presets' }, 'Make one in the Test library'), ' to start faster next time.');
  const testsBox = h('div', { class: 'stack' }, h('div', { class: 'dp-label' }, 'Tests, in running order'), orderList,
    h('div', { class: 'small muted' }, 'Start from a preset, then adjust.'), presets, h('div', { style: 'max-width:320px' }, findT), catBlocks.map((c) => c.d));
  drawOrder();

  const retestNote = h('p', { class: 'small muted' });
  const sync = () => {
    const past = days.data.find((d) => d.id === retest.value);
    athleteBox.style.display = past || team.value ? 'none' : '';
    testsBox.style.display = past ? 'none' : '';
    team.disabled = !!past;
    retestNote.textContent = past ? `Same ${past.athletes_count} athletes and ${past.tests.length} tests as ${past.name}. Archived athletes are left out.` : '';
    if (past) setName(`${past.name} retest`);
    else if (team.value) { const c = teams.find((x) => x.id === team.value); setName(`${c.org_name} ${c.name} testing`); }
  };
  team.addEventListener('change', sync); retest.addEventListener('change', sync);
  sync();
  fill(main, header('New testing day', 'Pick the athletes and tests. Results can be entered by hand, by stopwatch, or uploaded from a sheet or device.', h('a', { class: 'dp-btn dp-btn--secondary', href: '#/testing' }, 'Cancel')),
    h('form', { class: 'dp-panel stack', style: 'max-width:900px', onSubmit: (e) => { e.preventDefault(); busy(e.submitter, async () => {
      if (!date.value) throw new Error('Pick the date.');
      let d;
      if (retest.value) d = await post('/v1/testing-sessions', { retest_of: retest.value, name: name.value, date: date.value });
      else {
        if (!order.length) throw new Error('Choose at least one test.');
        if (!team.value && !picked.size) throw new Error('Pick at least one athlete, or a team. Walk-ups can be added on the day.');
        d = await post('/v1/testing-sessions', { name: name.value, date: date.value, tests: order, contract_id: team.value || undefined, athletes: team.value ? undefined : [...picked].map((client_id) => ({ client_id })) });
      }
      toast(`${d.name} is ready: ${d.athletes.length} ${d.athletes.length === 1 ? 'athlete' : 'athletes'}${d.left_out ? `, ${d.left_out} archived ${d.left_out === 1 ? 'athlete' : 'athletes'} left out` : ''}.`);
      location.hash = `#/testing/${d.id}`;
    }); } },
      h('div', { class: 'form-grid cols-3' }, field('Name', name), field('Date', date), field('Team', team)),
      field('Retest a past day?', retest), retestNote,
      athleteBox, testsBox,
      h('div', null, btn('Start testing day', null, 'primary', { type: 'submit' }))));
  const start = usable.find((p) => p.id === qs.get('preset'));
  if (start) usePreset(start);        // "Plan a day" from a preset in the Test library
}

// Entry screen: one test at a time, every athlete's attempts, a stopwatch for hand timing, and live rankings.
let testingState = { dayId: null, testKey: null, athleteIdx: 0, view: 'entry', find: '', extra: {}, focus: null };
let stopwatchRunning = false;
// Stopwatch memory across redraws: a time that couldn't be saved (pending) and the last saved time (for Undo).
let swState = { pending: null, last: null };
let swEscape = null;
async function viewTestingDay(main, id) {
  const manage = state.user?.role !== 'front_desk';
  const [day, clientsList, notes, lib] = await Promise.all([get(`/v1/testing-sessions/${id}`), get('/v1/clients'), get(`/v1/testing-sessions/${id}/notes`).catch(() => null), manage ? get('/v1/tests') : { data: [] }]);
  if (testingState.dayId !== id) { testingState = { dayId: id, testKey: null, athleteIdx: 0, view: 'entry', find: '', extra: {}, focus: null }; swState = { pending: null, last: null }; }
  stopwatchRunning = false;                                // a fresh screen has no clock running
  // Redraw keeping the scroll position; while the clock runs, stopping it redraws instead (so the run isn't lost).
  const redraw = () => { if (stopwatchRunning) return; const y = window.scrollY; render(); setTimeout(() => window.scrollTo(0, y), 250); };
  const athletes = day.athletes;
  const who = (a) => (a.client_id ? { client_id: a.client_id } : { roster_id: a.roster_id });
  const akey = (a) => a.client_id ?? a.roster_id;

  // Share: preview who it reaches first.
  async function share() {
    const pv = await get(`/v1/testing-sessions/${id}/share-preview`);
    if (!pv.with_results) return toast('Enter some results before sharing this day.', 'warn');
    const note = textarea(day.parent_note ?? '', { rows: '3', 'aria-label': 'Note for families', placeholder: 'Optional. It appears on their report and in the email.' });
    const list = (label, names) => (names.length ? h('p', { class: 'small', style: 'margin:0' }, h('span', { class: 'muted' }, `${label} (${names.length}): `), names.join(', ')) : null);
    teamDialog('Share with parents', h('div', { class: 'stack' },
      h('p', { style: 'margin:0' }, `${pv.with_results} of ${pv.athletes} ${pv.athletes === 1 ? 'athlete' : 'athletes'} ${pv.with_results === 1 ? 'has' : 'have'} results. They appear in the Athlete app, and ${pv.families ? `${pv.families} ${pv.families === 1 ? 'family is' : 'families are'} emailed` : 'no family is emailed'}.`),
      list('No results yet, not shared', pv.without_results), list('No parent email, not emailed', pv.no_email),
      field('A note for families', note)),
      [{ label: pv.families ? `Share and email ${pv.families} ${pv.families === 1 ? 'family' : 'families'}` : 'Share without emails', variant: 'primary', onClick: async () => {
        const r = await post(`/v1/testing-sessions/${id}/share`, { parent_note: note.value });
        toast(r.families_notified ? `Shared. ${r.families_notified} ${r.families_notified === 1 ? 'family' : 'families'} emailed.` : 'Shared. No emails were sent.'); redraw(); } },
      { label: 'Cancel', variant: 'ghost' }]);
  }
  // After sharing: late results can be sent to just the families who have something new.
  let banner = null;
  if (manage && day.shared_at && day.new_since_share) {
    const pv = await get(`/v1/testing-sessions/${id}/share-preview`);
    banner = h('div', { class: 'test-banner row wrap', style: 'gap:12px' },
      h('span', { class: 'grow' }, `${pv.new_since_share.length} ${pv.new_since_share.length === 1 ? 'athlete has' : 'athletes have'} results added since families were emailed (${pv.new_since_share.slice(0, 4).join(', ')}${pv.new_since_share.length > 4 ? '…' : ''}).${pv.new_families ? '' : ' None of them has a parent email.'}`),
      pv.new_families ? btn(`Email ${pv.new_families} ${pv.new_families === 1 ? 'family' : 'families'}`, (e) => busy(e.currentTarget, async () => { const r = await post(`/v1/testing-sessions/${id}/share`, { only_new: true }); toast(`${r.families_notified} ${r.families_notified === 1 ? 'family' : 'families'} emailed.`); redraw(); }), 'outline')
        : btn('Save and mark as shared', (e) => busy(e.currentTarget, async () => { await post(`/v1/testing-sessions/${id}/share`, { only_new: true, notify: false }); toast('Marked as shared. No emails were sent.'); redraw(); }), 'outline'));
  }

  // Edit day: rename, re-date, remove tests, retest these athletes, delete.
  function editDay() {
    const nm = input({ value: day.name, 'aria-label': 'Name' }), dt = input({ type: 'date', value: day.date, 'aria-label': 'Date' });
    const testsList = h('div', { class: 'stack-tight' }, day.tests.map((t) => h('div', { class: 'list-item small' }, h('span', { class: 'grow' }, t.name),
      day.tests.length > 1 ? btn('Remove', async (e) => {
        const b = e.currentTarget; b.disabled = true;
        try {
          const r = await withConfirm((ok) => patch(`/v1/testing-sessions/${id}`, { tests: day.tests.filter((x) => x.key !== t.key).map((x) => x.key), ...(ok ? { confirm: true } : {}) }),
            (err) => `${t.name} has ${err.details.results} ${err.details.results === 1 ? 'result' : 'results'} on this day. Removing the test deletes ${err.details.results === 1 ? 'it' : 'them'} from every profile. Remove it?`);
          if (r) { document.getElementById('dialog').close(); toast(`${t.name} removed${r.deleted_results ? ` with ${r.deleted_results} ${r.deleted_results === 1 ? 'result' : 'results'}` : ''}.`); redraw(); }
        } catch (x) { toast(x.message, 'warn'); } finally { b.disabled = false; }
      }, 'ghost') : null)));
    const canDelete = !day.shared_at || isOwner();
    teamDialog('Edit testing day', h('div', { class: 'stack' },
      h('div', { class: 'form-grid' }, field('Name', nm), field('Date', dt)),
      h('div', { class: 'dp-label' }, 'Tests'), testsList,
      h('div', { class: 'row wrap' }, h('a', { class: 'dp-btn dp-btn--secondary', href: `#/testing/new?retest=${id}`, onClick: () => document.getElementById('dialog').close() }, 'Retest these athletes'),
        canDelete ? btn('Delete this day', async (e) => {
          const b = e.currentTarget; b.disabled = true;
          try {
            const r = await withConfirm((ok) => del(`/v1/testing-sessions/${id}${ok ? '?confirm=true' : ''}`), (err) => `${day.name} has ${err.details.results} ${err.details.results === 1 ? 'result' : 'results'}. Deleting the day deletes ${err.details.results === 1 ? 'it' : 'them'} from every profile. This can't be undone. Delete it?`);
            if (r) { document.getElementById('dialog').close(); toast(`${day.name} deleted.`); location.hash = '#/testing'; }
          } catch (x) { toast(x.message, 'warn'); } finally { b.disabled = false; }
        }, 'ghost', { style: 'color:var(--amber)' }) : h('span', { class: 'small muted' }, 'Families have these results. Only the owner can delete a shared day.'))),
      [{ label: 'Save', variant: 'primary', onClick: async () => { await patch(`/v1/testing-sessions/${id}`, { name: nm.value, date: dt.value }); toast('Saved.'); redraw(); } }, { label: 'Cancel', variant: 'ghost' }]);
  }

  const addTest = manage ? select([['', 'Add a test…'], ...lib.data.filter((t) => !day.tests.some((x) => x.key === t.key)).map((t) => [t.key, t.name])], { 'aria-label': 'Add a test to this day', style: 'max-width:240px' }) : null;
  addTest?.addEventListener('change', () => busy(addTest, async () => { if (!addTest.value) return; await patch(`/v1/testing-sessions/${id}`, { tests: [...day.tests.map((t) => t.key), addTest.value] }); testingState.testKey = addTest.value; toast('Test added.'); redraw(); }));
  const walkUp = select([['', 'Add a walk-up athlete…'], ...clientsList.data.filter((c) => !athletes.some((a) => a.client_id === c.id)).map((c) => [c.id, `${c.name} (${c.athlete_id})`])], { 'aria-label': 'Add a walk-up athlete' });
  walkUp.addEventListener('change', () => busy(walkUp, async () => { if (!walkUp.value) return; await post(`/v1/testing-sessions/${id}/athletes`, { client_id: walkUp.value }); toast('Added.'); redraw(); }));
  // A brand-new athlete at the door: name, email and phone make the profile and the account, and an email asks them to
  // finish the profile (the waiver is the only thing required). Owners, coaches and front desk.
  const newAthlete = btn('New athlete', () => newAthleteDialog({ post: (body) => post(`/v1/testing-sessions/${id}/quick-athlete`, body), done: redraw, dayWords: 'adds them to today' }), 'secondary');
  const headerActions = h('div', { class: 'row wrap' },
    manage ? (day.shared_at ? btn('Shared with parents ✓', (e) => { if (confirm('Hide these results from families again?')) busy(e.currentTarget, async () => { await del(`/v1/testing-sessions/${id}/share`); toast('Hidden from families.'); redraw(); }); }, 'outline')
      : btn('Share with parents', (e) => busy(e.currentTarget, share), day.tests.some((t) => t.timed) ? 'secondary' : 'primary')) : null,
    manage ? btn('Edit day', editDay, 'secondary') : null,
    btn('Download sheet', (e) => busy(e.currentTarget, () => download(`/v1/uploads/template?session_id=${id}`)), 'secondary'),
    manage ? h('a', { class: 'dp-btn dp-btn--secondary', href: `#/testing/upload?session=${id}` }, 'Upload results') : null,
    h('a', { class: 'dp-btn dp-btn--ghost', href: '#/testing' }, 'All testing days'));
  const subtitle = `${ymd(day.date)} · ${athletes.length} ${athletes.length === 1 ? 'athlete' : 'athletes'} · ${day.shared_at ? 'Shared with families' : 'Not shared yet'}`;
  if (!day.tests.length) return fill(main, header(day.name, subtitle, headerActions), h('div', { class: 'empty' }, 'No tests on this day.', manage ? h('div', { style: 'margin-top:12px;display:flex;justify-content:center' }, addTest) : null));
  if (!day.tests.some((t) => t.key === testingState.testKey)) { testingState.testKey = day.tests[0].key; testingState.athleteIdx = 0; }
  const test = day.tests.find((t) => t.key === testingState.testKey);
  const metric = test.metrics[0];
  const unitSel = select(metric.units.map((u) => [u, UNIT_LABEL[u] || u]), { value: metric.unit, 'aria-label': 'Unit' });
  const sides = test.sides === 'lr' ? ['L', 'R'] : [null];
  const hand = h('input', { type: 'checkbox', checked: !!test.timed });
  const resultsOf = (a, side, t = test, m = metric) => a.results.filter((r) => r.test_id === t.id && r.metric === m.key && (r.side ?? null) === side).sort((x, y) => (x.attempt ?? 99) - (y.attempt ?? 99));
  const bestOf = (rs, m = metric) => (rs.length && m.better !== 'none' ? (m.better === 'lower' ? Math.min(...rs.map((r) => r.value)) : Math.max(...rs.map((r) => r.value))) : rs.length ? rs[rs.length - 1].value : null);
  const prevOf = (a, side, t = test, m = metric) => a.previous_best?.[`${t.key}|${m.key}|${side ?? ''}`] ?? null;
  const doneFor = (t) => athletes.filter((a) => (t.sides === 'lr' ? ['L', 'R'] : [null]).every((sd) => resultsOf(a, sd, t, t.metrics[0]).length)).length;

  async function save(a, side, value, attempt, timing, source) {
    const r = await post('/v1/results', { session_id: id, results: [{ ...who(a), test: test.key, metric: metric.key, value, unit: unitSel.value, side, attempt, timing, source, recorded_at: `${day.date}T${new Date().toISOString().slice(11)}` }] });
    if (r.errors.length) throw new Error(r.errors[0].message);
    if (r.prs.length) toast(`New PR for ${a.name.split(' ')[0]}: ${fmtResult(r.prs[0].value, metric.unit, metric.decimals)}`);
    return r;
  }
  const checkValue = (v) => {
    if (!Number.isFinite(v)) return 'Type a number.';
    if (unitSel.value === metric.unit && outOfRange(v, metric.range)) return `${+v.toFixed(3)} ${UNIT_LABEL[metric.unit] ?? metric.unit} isn't possible for ${shortTest(test)} (${rangeWords(metric.range, metric.unit)}).`;
    return null;
  };

  // Rows: one per athlete (and side). Typed entry: Enter or the arrow keys move down the column.
  const q = testingState.find.trim().toLowerCase();
  const visible = athletes.map((a, idx) => ({ a, idx })).filter(({ a }) => !q || `${a.name} ${a.athlete_id ?? ''}`.toLowerCase().includes(q));
  const hint = typedHint(metric);
  const focusCell = (athleteIdx, side, attempt) => main.querySelector(`input[data-cell="${athleteIdx}|${side ?? ''}|${attempt}"]`)?.focus();
  const move = (pos, dir, attempt) => { const i = pos + dir; const next = rowsOrder[i]; if (next) focusCell(next.idx, next.side, attempt); };
  const rowsOrder = visible.flatMap(({ idx }) => sides.map((side) => ({ idx, side })));
  const rows = visible.map(({ a, idx }) => sides.map((side) => {
    const rs = resultsOf(a, side);
    const extraKey = `${test.key}|${akey(a)}|${side ?? ''}`;
    const slots = Math.min(20, Math.max(test.attempts, (rs.at(-1)?.attempt ?? rs.length)) + (testingState.extra[extraKey] ?? 0));
    const pos = rowsOrder.findIndex((x) => x.idx === idx && x.side === side);
    const inputs = [];
    for (let n = 1; n <= slots; n++) {
      const existing = rs.find((r) => (r.attempt ?? rs.indexOf(r) + 1) === n);
      const inp = input({ type: 'text', inputmode: 'decimal', autocomplete: 'off', value: existing ? String(+existing.value.toFixed(metric.decimals + 1)) : '', disabled: !!existing, class: 'dp-input ts-cell',
        'data-cell': `${idx}|${side ?? ''}|${n}`, 'aria-label': `${a.name}${side ? ` ${side === 'L' ? 'left' : 'right'}` : ''} attempt ${n}` });
      if (!existing) {
        // Enter and leaving the box both save; the first one wins, so a value is never saved twice.
        const commit = () => { if (inp.dataset.saving || inp.value.trim() === '') return; inp.dataset.saving = '1'; return busy(inp, async () => {
          const v = parseTyped(inp.value, unitSel.value), problem = checkValue(v);
          if (problem) { inp.classList.add('ts-bad'); throw new Error(problem); }
          await save(a, side, v, n, test.timed && hand.checked ? 'hand' : test.timed ? 'electronic' : undefined, 'manual');
          const next = rowsOrder[pos + 1];
          testingState.focus = next ? `${next.idx}|${next.side ?? ''}|${n}` : null;
          redraw();
        }).finally(() => { delete inp.dataset.saving; }); };
        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); if (inp.value.trim()) commit(); else move(pos, 1, n); }
          else if (e.key === 'ArrowDown') { e.preventDefault(); move(pos, 1, n); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); move(pos, -1, n); }
        });
        inp.addEventListener('change', commit);
        inp.addEventListener('input', () => inp.classList.remove('ts-bad'));
        inputs.push(inp);
      } else if (!manage) inputs.push(inp);                // front desk can't delete results; an owner or coach fixes mistakes
      else inputs.push(h('span', { class: 'row', style: 'gap:0' }, inp, btn('×', (e) => { if (confirm(`Delete ${a.name.split(' ')[0]}'s attempt ${n} (${fmtResult(existing.value, metric.unit, metric.decimals)})?`)) busy(e.currentTarget, async () => { await del(`/v1/results/${existing.id}`); redraw(); }); }, 'ghost', { 'aria-label': `Delete attempt ${n}`, class: 'dp-btn dp-btn--ghost ts-x' })));
    }
    if (slots < 20) inputs.push(btn('+', () => { testingState.extra[extraKey] = (testingState.extra[extraKey] ?? 0) + 1; redraw(); }, 'ghost', { 'aria-label': `Add another attempt for ${a.name}`, title: 'Another attempt', class: 'dp-btn dp-btn--ghost ts-x' }));
    const best = bestOf(rs), prev = prevOf(a, side);
    const pr = best != null && prev != null && metric.better !== 'none' && better(metric, best, prev);
    const up = test.timed && testingState.athleteIdx === idx;
    return h('div', { class: `list-item ts-row${up ? ' ts-up' : ''}` },
      test.timed && side === sides[0] ? btn(up ? 'Up' : 'Time', () => { if (stopwatchRunning) return toast('Stop the clock first.', 'warn'); testingState.athleteIdx = idx; redraw(); }, up ? 'outline' : 'ghost', { 'aria-label': `Time ${a.name} next`, style: 'min-width:64px' }) : test.timed ? h('span', { style: 'min-width:64px' }) : null,
      h('div', { class: 'grow stack-tight', style: 'min-width:150px' }, h('span', { class: 'strong' }, a.name, a.archived ? h('span', { class: 'dp-badge dp-badge--muted', style: 'margin-left:6px' }, 'Archived') : null),
        h('span', { class: 'small muted' }, [a.athlete_id, side ? (side === 'L' ? 'Left' : 'Right') : null, prev != null ? `Best before ${fmtResult(prev, metric.unit, metric.decimals)}` : metric.better !== 'none' ? 'First time' : null].filter(Boolean).join(' · '))),
      h('div', { class: 'row wrap', style: 'gap:6px' }, inputs),
      h('span', { class: 'strong', style: 'min-width:92px;text-align:right' }, best == null ? '' : fmtResult(best, metric.unit, metric.decimals), pr ? h('span', { class: 'dp-badge dp-badge--good', style: 'margin-left:6px' }, 'PR') : null),
      manage && side === sides[0] ? btn('Remove', async (e) => {
        const b = e.currentTarget; b.disabled = true;
        try {
          const r = await withConfirm((ok) => del(`/v1/testing-sessions/${id}/athletes/${akey(a)}${ok ? '?confirm=true' : ''}`), (err) => `${a.name} has ${err.details.results} ${err.details.results === 1 ? 'result' : 'results'} on this day. Removing ${a.name.split(' ')[0]} deletes ${err.details.results === 1 ? 'it' : 'them'}. Remove?`);
          if (r) { toast(`${a.name} removed.`); redraw(); }
        } catch (x) { toast(x.message, 'warn'); } finally { b.disabled = false; }
      }, 'ghost', { 'aria-label': `Remove ${a.name} from this day`, class: 'dp-btn dp-btn--ghost ts-remove' }) : null);
  }));

  // Stopwatch: Start, then Stop saves the time to the athlete who's up and moves on. Cancel run (or Esc) for a false start.
  let stopwatch = null;
  if (test.timed && testingState.view === 'entry') {
    const display = h('div', { class: 'ts-clock', 'aria-live': 'off' }, '0.00');
    let t0 = null, raf = null;
    const cur = athletes[testingState.athleteIdx];
    // Leaving the screen with the clock running stops it (nothing is saved).
    const tick = () => { if (!display.isConnected) { t0 = null; stopwatchRunning = false; return; } display.textContent = ((performance.now() - t0) / 1000).toFixed(2); raf = requestAnimationFrame(tick); };
    const cancelBtn = btn('Cancel run', () => cancel(), 'ghost', { style: 'display:none' });
    const cancel = () => { if (t0 == null) return; cancelAnimationFrame(raf); t0 = null; stopwatchRunning = false; go.textContent = 'Start'; display.textContent = '0.00'; cancelBtn.style.display = 'none'; toast('Run cancelled. Nothing was saved.'); };
    // Esc cancels a run only on this screen, and never while a dialog is open (Esc closes the dialog).
    swEscape = (e) => { if (e.key === 'Escape' && stopwatchRunning && display.isConnected && !document.querySelector('dialog[open]')) { e.preventDefault(); cancel(); } };
    const saveTime = async (p) => {
      const a = athletes.find((x) => akey(x) === p.key);
      const problem = checkValue(p.secs);
      if (problem) throw new Error(problem);
      const r = await save(a, p.side, p.secs, p.attempt, 'hand', 'stopwatch');
      // A retry of a time that did save is a repeat (nothing new to undo).
      swState = { pending: null, last: r.results[0] ? { id: r.results[0].id, idx: athletes.indexOf(a), label: `${a.name.split(' ')[0]} ${p.secs.toFixed(2)} s` } : swState.last };
      const done = sides.every((sd) => resultsOf(a, sd).length + (sd === p.side ? 1 : 0) >= test.attempts);
      if (done && athletes.indexOf(a) === testingState.athleteIdx) testingState.athleteIdx = Math.min(athletes.length - 1, testingState.athleteIdx + 1);
    };
    const go = btn('Start', async () => {
      if (!cur) return toast('Add an athlete first.', 'warn');
      if (swState.pending) return toast('Save or discard the last time first.', 'warn');
      if (t0 == null) { t0 = performance.now(); stopwatchRunning = true; go.textContent = 'Stop'; cancelBtn.style.display = ''; tick(); return; }
      cancelAnimationFrame(raf); stopwatchRunning = false; cancelBtn.style.display = 'none';
      const secs = Number(((performance.now() - t0) / 1000).toFixed(2));
      t0 = null; go.textContent = 'Start'; display.textContent = secs.toFixed(2);
      const side = sides.find((sd) => resultsOf(cur, sd).length < test.attempts) ?? sides[0];
      const p = { key: akey(cur), name: cur.name, side, attempt: (resultsOf(cur, side).at(-1)?.attempt ?? resultsOf(cur, side).length) + 1, secs };
      if (p.attempt > 20) { display.textContent = '0.00'; return toast(`${cur.name.split(' ')[0]} has 20 attempts, the most a day holds. Delete one to time another.`, 'warn'); }
      try { await saveTime(p); redraw(); }
      catch (e) { swState = { ...swState, pending: { ...p, error: e.message } }; redraw(); }
    }, 'primary', { style: 'min-width:140px;min-height:64px;font-size:22px' });
    const pending = swState.pending;
    const pendingBox = pending ? h('div', { class: 'ts-pending row wrap', role: 'alert' },
      h('span', { class: 'grow' }, `${pending.name}: ${pending.secs.toFixed(2)} s wasn't saved. ${pending.error}`),
      btn('Save again', (e) => busy(e.currentTarget, async () => { await saveTime(pending); redraw(); }), 'secondary'),
      btn('Discard', () => { swState = { ...swState, pending: null }; redraw(); }, 'ghost')) : null;
    const last = swState.last;
    const undoBtn = last && !pending && manage ? btn(`Undo ${last.label}`, (e) => busy(e.currentTarget, async () => { await del(`/v1/results/${last.id}`); testingState.athleteIdx = last.idx; swState = { pending: null, last: null }; toast('Time removed.'); redraw(); }), 'ghost') : null;
    stopwatch = h('section', { class: 'dp-panel stack ts-sticky' },
      h('div', { class: 'row wrap', style: 'gap:12px;align-items:center' }, display, go, cancelBtn, undoBtn,
        h('span', { class: 'small muted grow', style: 'min-width:200px' }, cur ? `Up: ${cur.name}. Stopping the clock saves the time and moves on. Esc cancels a false start.` : 'Add an athlete to start timing.')),
      pendingBox);
  } else swEscape = null;

  // Rankings: today's best per athlete, best first, with the change from their previous best.
  const rankings = () => sides.map((side) => {
    const ranked = athletes.map((a) => ({ a, best: bestOf(resultsOf(a, side)), prev: prevOf(a, side) })).filter((x) => x.best != null)
      .sort((x, y) => (metric.better === 'lower' ? x.best - y.best : y.best - x.best));
    const missing = athletes.filter((a) => !resultsOf(a, side).length);
    return h('div', { class: 'stack-tight' }, side ? h('div', { class: 'dp-label' }, side === 'L' ? 'Left' : 'Right') : null,
      ranked.length ? ranked.map((x, i) => {
        const change = x.prev != null ? x.best - x.prev : null;
        const improved = change != null && better(metric, x.best, x.prev);
        return h('div', { class: 'list-item' }, h('span', { class: 'strong', style: 'min-width:32px' }, metric.better === 'none' ? '' : `${i + 1}.`),
          h('span', { class: 'grow' }, x.a.name), h('span', { class: 'strong' }, fmtResult(x.best, metric.unit, metric.decimals)),
          h('span', { class: `small ${improved ? 'good-text' : 'muted'}`, style: 'min-width:120px;text-align:right' }, change == null ? 'First time' : change === 0 ? 'Same as best' : `${change > 0 ? '+' : '−'}${fmtResult(Math.abs(change), metric.unit, metric.decimals, { delta: true })} vs best`),
          improved ? h('span', { class: 'dp-badge dp-badge--good' }, 'PR') : null);
      }) : h('p', { class: 'muted small' }, 'No results yet.'),
      missing.length && ranked.length ? h('p', { class: 'small muted' }, `Not tested yet: ${missing.map((a) => a.name).join(', ')}.`) : null);
  });

  // Test tabs with progress; arrow keys move between them.
  const tabs = h('div', { class: 'ts-tabs', role: 'tablist', 'aria-label': 'Tests on this day' }, day.tests.map((t, i) => {
    const done = doneFor(t), all = athletes.length && done === athletes.length;
    return h('button', { type: 'button', role: 'tab', class: 'ts-tab', 'aria-selected': String(t.key === test.key), tabindex: t.key === test.key ? '0' : '-1',
      onClick: () => { if (stopwatchRunning) return toast('Stop the clock first.', 'warn'); testingState.testKey = t.key; testingState.athleteIdx = 0; swState = { pending: null, last: null }; redraw(); },
      onKeydown: (e) => { if (!['ArrowRight', 'ArrowLeft'].includes(e.key)) return; e.preventDefault(); const next = day.tests[(i + (e.key === 'ArrowRight' ? 1 : -1) + day.tests.length) % day.tests.length]; if (stopwatchRunning) return; testingState.testKey = next.key; testingState.athleteIdx = 0; testingState.focus = `tab|${next.key}`; redraw(); },
      'data-tab': t.key }, shortTest(t), h('span', { class: `ts-tab-count${all ? ' ts-done' : ''}` }, all ? '✓' : `${done}/${athletes.length}`));
  }), addTest);
  const views = h('div', { class: 'row wrap tm-views' }, [['entry', 'Enter results'], ['rankings', 'Rankings']].map(([k, label]) => h('button', { type: 'button', class: 'tm-view', 'aria-pressed': String(testingState.view === k), onClick: () => { if (stopwatchRunning) return toast('Stop the clock first.', 'warn'); testingState.view = k; redraw(); } }, label)));
  const find = athletes.length > 8 ? input({ type: 'search', placeholder: 'Find an athlete', value: testingState.find, 'aria-label': 'Find an athlete', style: 'max-width:260px' }) : null;
  find?.addEventListener('input', () => { testingState.find = find.value; testingState.focus = 'find'; render(); });

  fill(main, banner, header(day.name, subtitle, headerActions), tabs, stopwatch,
    panel(test.name, { subtitle: testingState.view === 'rankings' ? `Today's best per athlete, ${metric.better === 'lower' ? 'fastest' : metric.better === 'higher' ? 'best' : 'latest'} first, with the change from each athlete's previous best.`
      : `${metric.name}${metric.better !== 'none' ? ` · ${metric.better} is better` : ''} · ${test.attempts} ${test.attempts === 1 ? 'attempt' : 'attempts'}${test.sides === 'lr' ? ' per side' : ''}${metric.range ? ` · possible: ${rangeWords(metric.range, metric.unit)}` : ''}. Values save as you type; Enter moves down.${hint ? ` ${hint}.` : ''}`,
    action: h('div', { class: 'row wrap' }, views, testingState.view === 'entry' && test.timed ? h('label', { class: 'row small', style: 'gap:6px;min-height:44px' }, hand, 'Hand-timed') : null, testingState.view === 'entry' ? h('div', { style: 'width:110px' }, unitSel) : null) },
      test.description && testingState.view === 'entry' ? h('p', { class: 'small muted' }, test.description) : null,
      find,
      testingState.view === 'rankings' ? rankings() : athletes.length ? (rows.flat().length ? rows : h('p', { class: 'muted small' }, 'No athletes match. Clear the search.')) : h('p', { class: 'muted' }, 'No athletes yet. Add a walk-up below.'),
      h('div', { class: 'row wrap', style: 'margin-top:8px;align-items:center' }, h('div', { style: 'max-width:360px;flex:1 1 240px' }, walkUp), newAthlete)),
    notes?.data.length ? notesPanel(id, notes) : null);
  // Put the cursor back where the coach was typing.
  const f = testingState.focus; testingState.focus = null;
  if (f === 'find') { find?.focus(); find?.setSelectionRange(find.value.length, find.value.length); }
  else if (f?.startsWith('tab|')) main.querySelector(`[data-tab="${f.slice(4)}"]`)?.focus();
  else if (f) main.querySelector(`input[data-cell="${f}"]`)?.focus();
}
document.addEventListener('keydown', (e) => { if (location.hash.startsWith('#/testing/')) swEscape?.(e); });

// A short note per athlete for parents: drafted from the results, read and approved by a coach.
function notesPanel(id, notes) {
  const manage = state.user.role !== 'front_desk';
  const missing = notes.data.filter((x) => !x.note).length, drafts = notes.data.filter((x) => x.note && !x.note.approved).length;
  const redraw = () => { const y = window.scrollY; render(); setTimeout(() => window.scrollTo(0, y), 300); };
  const edit = (x) => {
    const d = document.getElementById('dialog'), text = textarea(x.note.body, { rows: '8', style: 'min-height:180px', 'aria-label': `Note for ${x.name}` });
    const save = (approved) => (e) => busy(e.currentTarget, async () => { await patch(`/v1/progress-notes/${x.note.id}`, { body: text.value, ...(approved ? { approved: true } : {}) }); d.close(); toast(approved ? 'Approved.' : 'Saved.'); redraw(); });
    fill(d, h('div', { class: 'stack' }, h('h2', { class: 'dp-panel-title' }, `Note for ${x.name.split(' ')[0]}'s parents`),
      h('p', { class: 'small muted', style: 'margin:0' }, 'Check every number against the results, and add anything only you know.'), text,
      h('div', { class: 'row wrap' }, x.note.approved ? null : btn('Save and approve', save(true), 'primary'), btn('Save', save(false), x.note.approved ? 'primary' : 'secondary'), btn('Cancel', () => d.close(), 'ghost'))));
    d.addEventListener('close', () => fill(d), { once: true });
    d.showModal();
  };
  return panel('Notes for parents', { subtitle: `A few sentences per athlete on what improved and what's next, drafted from the results${notes.ai ? ' and worded by Claude' : ''}. Read and approve each one; parents see approved notes ${notes.shared ? 'on their report now' : 'once you share this day'}.`,
    action: manage ? h('div', { class: 'row wrap' },
      missing ? btn(`Draft ${missing === notes.data.length ? 'notes' : `${missing} more`}`, (e) => busy(e.currentTarget, async () => { const r = await post(`/v1/testing-sessions/${id}/notes/draft`); toast(`Drafted ${r.drafted} ${r.drafted === 1 ? 'note' : 'notes'}. Read each one before approving.`); redraw(); }), 'secondary') : null,
      drafts ? btn(drafts === 1 ? 'Approve draft' : 'Approve all', (e) => { if (confirm(`Approve ${drafts} ${drafts === 1 ? 'note' : 'notes'}? Only do this after reading them.`)) busy(e.currentTarget, async () => { await post(`/v1/testing-sessions/${id}/notes/approve`); toast('Approved.'); redraw(); }); }, 'outline') : null) : null },
    notes.data.map((x) => h('div', { class: 'list-item', style: 'align-items:flex-start' },
      h('div', { class: 'grow stack-tight' },
        h('div', { class: 'row', style: 'gap:8px' }, h('span', { class: 'strong' }, x.name), x.note ? h('span', { class: `dp-badge dp-badge--${x.note.approved ? 'good' : 'warn'}` }, x.note.approved ? 'Approved' : 'Draft') : h('span', { class: 'small muted' }, 'No note yet')),
        x.note ? h('p', { class: 'small', style: 'margin:0;white-space:pre-wrap' }, x.note.body) : null),
      manage && x.note ? h('div', { class: 'row' }, btn('Edit', () => edit(x), 'ghost'),
        !x.note.approved ? btn('Redo', (e) => busy(e.currentTarget, async () => { await post(`/v1/testing-sessions/${id}/notes/draft`, { client_ids: [x.client_id] }); redraw(); }), 'ghost') : null,
        !x.note.approved ? btn('Approve', (e) => busy(e.currentTarget, async () => { await patch(`/v1/progress-notes/${x.note.id}`, { approved: true }); redraw(); }), 'secondary') : null) : null)));
}

// ---------- Test library: search and filter every test, one test's details and record board, and presets ----------
const canEditLibrary = () => state.user.role !== 'front_desk';
const metricText = (m) => `${m.name} (${UNIT_LABEL[m.unit] || m.unit || 'score'}${m.better === 'none' ? ', a measurement' : m.better === 'lower' ? ', lower is better' : ', higher is better'})`;
const usageText = (u) => (u.results ? `${u.results} ${u.results === 1 ? 'result' : 'results'} · ${u.athletes} ${u.athletes === 1 ? 'athlete' : 'athletes'} · last used ${ymd(u.last_used)}` : 'Not used yet');
const libTabs = (tab) => h('div', { class: 'row', role: 'tablist', 'aria-label': 'Test library', style: 'gap:8px' },
  [['tests', 'Tests', '#/testing/library'], ['presets', 'Presets', '#/testing/library?tab=presets']].map(([k, label, href]) =>
    h('a', { class: `dp-btn dp-btn--${tab === k ? 'secondary' : 'ghost'}`, href, role: 'tab', 'aria-selected': tab === k ? 'true' : 'false', 'aria-current': tab === k ? 'page' : null, style: 'min-height:44px' }, label)));

async function viewLibrary(main) {
  const q = hashQuery();
  if (q.get('test')) return viewTestDetails(main, q.get('test'));
  if (q.get('tab') === 'presets') return viewPresets(main);
  const lib = await get('/v1/tests?usage=true');
  const cats = new Map(lib.categories.map((c) => [c.key, c.name]));
  const edit = canEditLibrary();
  const search = input({ type: 'search', placeholder: 'Name, unit or protocol', value: q.get('q') ?? '', 'aria-label': 'Find a test' });
  const cat = select([['', 'All categories'], ...lib.categories.map((c) => [c.key, c.name])], { value: cats.has(q.get('cat')) ? q.get('cat') : '', 'aria-label': 'Category' });
  const SHOW = [['all', 'All tests'], ['active', 'In menus'], ['hidden', 'Hidden'], ['custom', 'Your own']];
  const show = select(SHOW, { value: SHOW.some(([k]) => k === q.get('show')) ? q.get('show') : 'all', 'aria-label': 'Show' });
  const SORT = [['category', 'By category'], ['used', 'Most used'], ['name', 'A to Z']];
  const sort = select(SORT, { value: SORT.some(([k]) => k === q.get('sort')) ? q.get('sort') : 'category', 'aria-label': 'Sort' });
  const box = h('div', { class: 'stack' });
  const words = (t) => [t.name, t.key, t.description, t.protocol, cats.get(t.category), ...t.metrics.flatMap((m) => [m.name, m.unit, UNIT_LABEL[m.unit]])].filter(Boolean).join(' ').toLowerCase();
  // Hide or show in place: the row updates, keyboard focus stays on its button.
  const toggle = async (t, b, row) => {
    await patch(`/v1/tests/${encodeURIComponent(t.key)}`, { active: !t.active });
    t.active = !t.active;
    b.textContent = t.active ? 'Hide' : 'Show';
    b.setAttribute('aria-label', `${t.active ? 'Hide' : 'Show'} ${t.name}`);
    row.style.opacity = t.active ? '' : '.6';
    row.querySelector('.lib-hidden').hidden = t.active;
    toast(t.active ? `${t.name} is back in your menus.` : `${t.name} is hidden from your menus. Its results stay.`);
    if (show.value === 'active' || show.value === 'hidden') renderList();
  };
  const row = (t) => {
    const hideBtn = edit ? btn(t.active ? 'Hide' : 'Show', null, 'ghost', { 'aria-label': `${t.active ? 'Hide' : 'Show'} ${t.name}`, style: 'min-height:44px' }) : null;
    const el = h('div', { class: 'list-item', style: `align-items:flex-start;${t.active ? '' : 'opacity:.6'}` },
      h('div', { class: 'grow stack-tight', style: 'min-width:0' },
        h('div', { class: 'row wrap', style: 'gap:8px' }, h('a', { class: 'strong', href: `#/testing/library?test=${encodeURIComponent(t.key)}`, style: 'min-height:44px;display:inline-flex;align-items:center' }, t.name),
          t.builtin ? null : h('span', { class: 'dp-badge dp-badge--neutral' }, 'Yours'), h('span', { class: 'dp-badge dp-badge--muted lib-hidden', hidden: t.active }, 'Hidden')),
        h('span', { class: 'small muted' }, `${cats.get(t.category) ?? t.category} · ${t.metrics.map(metricText).join(' · ')}`),
        h('span', { class: 'small muted' }, usageText(t.usage), t.presets.length ? ` · In ${t.presets.map((p) => p.name).join(', ')}` : '')),
      hideBtn);
    if (hideBtn) hideBtn.addEventListener('click', () => busy(hideBtn, () => toggle(t, hideBtn, el)).then(() => { if (hideBtn.isConnected) hideBtn.focus(); }));
    return el;
  };
  function renderList() {
    const s = search.value.trim().toLowerCase();
    const next = new URLSearchParams({ ...(s ? { q: search.value.trim() } : {}), ...(cat.value ? { cat: cat.value } : {}), ...(show.value !== 'all' ? { show: show.value } : {}), ...(sort.value !== 'category' ? { sort: sort.value } : {}) }).toString();
    history.replaceState(null, '', `#/testing/library${next ? `?${next}` : ''}`);
    const list = lib.data.filter((t) => (!s || s.split(/\s+/).every((w) => words(t).includes(w))) && (!cat.value || t.category === cat.value)
      && (show.value === 'all' || (show.value === 'active' && t.active) || (show.value === 'hidden' && !t.active) || (show.value === 'custom' && !t.builtin)));
    const byName = (a, b) => a.name.localeCompare(b.name);
    if (!list.length) {
      return fill(box, h('div', { class: 'empty stack', style: 'align-items:center' }, h('span', null, s ? `No tests match "${search.value.trim()}".` : 'No tests here.'),
        h('div', { class: 'row wrap', style: 'justify-content:center' },
          s || cat.value || show.value !== 'all' ? btn('Clear the search', () => { search.value = ''; cat.value = ''; show.value = 'all'; renderList(); search.focus(); }, 'secondary') : null,
          edit && s ? btn(`Add "${search.value.trim()}" as a new test`, () => testDialog(null, lib.categories, search.value.trim()), 'ghost') : null)));
    }
    if (sort.value === 'category') {
      return fill(box, lib.categories.map((c) => { const ts = list.filter((t) => t.category === c.key); return ts.length ? panel(c.name, { subtitle: `${ts.length} ${ts.length === 1 ? 'test' : 'tests'}` }, ts.map(row)) : null; }));
    }
    const sorted = [...list].sort(sort.value === 'used' ? (a, b) => b.usage.results - a.usage.results || byName(a, b) : byName);
    fill(box, panel(null, {}, sorted.map(row)));
  }
  search.addEventListener('input', renderList);
  for (const el of [cat, show, sort]) el.addEventListener('change', renderList);
  const ready = lib.data.filter((t) => t.active).length;
  fill(main, header('Test library', `${ready} tests in your menus, ${lib.data.length - ready} hidden. Every built-in test says how to run it.`,
    h('div', { class: 'row wrap' }, h('a', { class: 'dp-btn dp-btn--secondary', href: '#/testing' }, 'Testing'), edit ? btn('Add test', () => testDialog(null, lib.categories), 'primary') : null)),
    libTabs('tests'),
    h('div', { class: 'lib-toolbar' }, field('Find a test', search), field('Category', cat), field('Show', show), field('Sort', sort)),
    box);
  renderList();
}

// Add or edit a test in a dialog. Built-in tests keep their numbers, units and scoring; your own can change them until they have results.
function testDialog(t, categories, prefillName = '') {
  const d = document.getElementById('dialog');
  const isNew = !t, locked = t && (t.builtin || t.has_results);
  const name = input({ value: t?.name ?? prefillName, required: true, maxlength: '80' });
  const cat = select(categories.map((c) => [c.key, c.name]), { value: t?.category ?? 'sport' });
  const attempts = input({ type: 'number', min: '1', max: '10', step: '1', value: String(t?.attempts ?? 2), inputmode: 'numeric' });
  const protocol = textarea(t ? t.protocol : '', { rows: '5', maxlength: '2000' });
  const description = textarea(t?.description ?? '', { rows: '2', maxlength: '1000' });
  const sides = h('input', { type: 'checkbox', checked: t ? t.sides === 'lr' : false, disabled: !!locked });
  const timed = h('input', { type: 'checkbox', checked: !!t?.timed });
  const metrics = (t?.metrics ?? [{ key: 'value', name: 'Result', unit: '', better: 'higher', range: null, range_custom: false }]).map((m) => ({
    m, name: input({ value: m.name, disabled: !!locked, maxlength: '60' }), unit: input({ value: m.unit, disabled: !!locked, placeholder: 's, in, lb, mph…', maxlength: '20' }),
    better: select([['lower', 'Lower is better'], ['higher', 'Higher is better'], ['none', 'A measurement']], { value: m.better, disabled: !!locked }),
    min: input({ type: 'number', step: 'any', value: m.range?.[0] != null ? String(m.range[0]) : '', 'aria-label': `${m.name}: lowest possible` }),
    max: input({ type: 'number', step: 'any', value: m.range?.[1] != null ? String(m.range[1]) : '', 'aria-label': `${m.name}: highest possible` })
  }));
  for (const x of metrics) { x.min0 = x.min.value; x.max0 = x.max.value; }
  const metricRows = metrics.map((x) => h('div', { class: 'lib-metric' },
    h('div', { class: 'form-grid lib-grid-metric' }, field(metrics.length > 1 ? `Number ${metrics.indexOf(x) + 1}` : 'What you record', x.name), field('Unit', x.unit), field('Scoring', x.better)),
    h('div', { class: 'form-grid lib-grid-2' }, field('Lowest possible', x.min), field('Highest possible', x.max))));
  const save = (e) => { e.preventDefault(); busy(e.submitter, async () => {
    // The range is sent only when it was changed, so saving doesn't turn the built-in range into your own.
    const ms = metrics.map((x) => ({ key: x.m.key, ...(locked ? {} : { name: x.name.value, unit: x.unit.value, better: x.better.value }),
      ...(x.min.value !== x.min0 || x.max.value !== x.max0 ? { min_value: x.min.value, max_value: x.max.value } : {}) }));
    if (isNew) {
      const out = await post('/v1/tests', { name: name.value, category: cat.value, attempts: attempts.value, protocol: protocol.value, description: description.value, sides: sides.checked ? 'lr' : 'none', timed: timed.checked, metrics: ms.map(({ key, ...m }) => ({ ...m, key: 'value' })) });
      d.close(); toast(`${out.name} added.`); location.hash = `#/testing/library?test=${encodeURIComponent(out.key)}`; return;
    }
    const out = await patch(`/v1/tests/${encodeURIComponent(t.key)}`, { name: name.value, category: cat.value, attempts: attempts.value, protocol: protocol.value, description: description.value, ...(locked ? {} : { sides: sides.checked ? 'lr' : 'none' }), timed: timed.checked, metrics: ms });
    d.close(); toast(out.changes.length ? 'Saved.' : 'Nothing changed.'); render();
  }); };
  fill(d, h('form', { class: 'stack', onSubmit: save, style: 'max-width:640px' },
    h('h2', { class: 'dp-panel-title' }, isNew ? 'Add your own test' : `Edit ${t.name}`),
    t?.builtin ? h('p', { class: 'small muted', style: 'margin:0' }, 'Built-in tests keep their numbers, units and scoring, because device imports and past results rely on them. Add your own test if you need a different one.')
      : t?.has_results ? h('p', { class: 'small muted', style: 'margin:0' }, 'This test has results, so its numbers, units, scoring and sides are fixed. Add a new test for a different unit.') : null,
    h('div', { class: 'form-grid lib-grid-name' }, field('Name', name), field('Category', cat), field('Attempts', attempts)),
    metricRows,
    h('div', { class: 'row wrap', style: 'gap:8px 20px' }, h('label', { class: 'row small', style: 'gap:6px;min-height:44px' }, sides, 'Test left and right'), h('label', { class: 'row small', style: 'gap:6px;min-height:44px' }, timed, 'Can be hand-timed with the stopwatch (seconds only)')),
    field('How to run it', protocol, t?.builtin ? 'Leave it as it is, or write your own. Empty the box to go back to the built-in text.' : 'So every coach runs it the same way and retests compare.'),
    field('What it measures (optional)', description),
    h('p', { class: 'dp-hint', style: 'margin:0' }, 'The possible range catches numbers typed into the wrong column on uploads. Leave both empty to use the built-in range.'),
    h('div', { class: 'row wrap' }, btn(isNew ? 'Add test' : 'Save', null, 'primary', { type: 'submit' }), btn('Cancel', () => d.close(), 'ghost'))));
  d.addEventListener('close', () => fill(d), { once: true });
  d.showModal();
  name.focus();
}

async function viewTestDetails(main, key) {
  const q = hashQuery();
  const params = new URLSearchParams(Object.fromEntries(['metric', 'side', 'sex', 'age'].map((k) => [k, q.get(k) ?? '']).filter(([, val]) => val))).toString();
  const [t, lib] = await Promise.all([get(`/v1/tests/${encodeURIComponent(key)}/details${params ? `?${params}` : ''}`), get('/v1/tests')]);
  const edit = canEditLibrary();
  const rec = t.records;
  const go = (changes) => { const next = new URLSearchParams({ test: key, ...Object.fromEntries(['metric', 'side', 'sex', 'age'].map((k) => [k, q.get(k) ?? ''])), ...changes }); for (const [k, val] of [...next]) if (!val) next.delete(k); location.hash = `#/testing/library?${next}`; };
  const scored = t.metrics.filter((m) => m.better !== 'none');
  const filters = h('div', { class: 'lib-toolbar' },
    scored.length > 1 ? field('Number', select(scored.map((m) => [m.key, m.name]), { value: rec.metric, onChange: (e) => go({ metric: e.target.value }) })) : null,
    t.sides === 'lr' ? field('Side', select([['', 'Either side'], ['L', 'Left'], ['R', 'Right']], { value: q.get('side') ?? '', onChange: (e) => go({ side: e.target.value }) })) : null,
    field('Sex', select([['', 'Everyone'], ['F', 'Girls and women'], ['M', 'Boys and men']], { value: q.get('sex') ?? '', onChange: (e) => go({ sex: e.target.value }) })),
    field('Age when set', select([['', 'All ages'], ...t.age_groups.map((a) => [a.key, a.label])], { value: q.get('age') ?? '', onChange: (e) => go({ age: e.target.value }) })));
  const board = rec.board.length ? h('ol', { class: 'lib-board' }, rec.board.map((r) => h('li', { class: 'list-item' },
    h('span', { class: 'lib-rank', 'aria-hidden': 'true' }, String(r.rank)),
    h('div', { class: 'grow stack-tight' },
      r.client_id ? h('a', { class: 'strong', href: `#/clients/${r.client_id}`, style: 'min-height:44px;display:inline-flex;align-items:center' }, r.name) : h('span', { class: 'strong', style: 'min-height:44px;display:inline-flex;align-items:center' }, r.name),
      h('span', { class: 'small muted' }, [r.athlete_id, r.side ? (r.side === 'L' ? 'Left' : 'Right') : null].filter(Boolean).join(' · ')),
      h('span', { class: 'small muted' }, ymd(r.date))),
    h('span', { class: 'strong', style: 'text-align:right' }, fmtResult(r.value, rec.unit, rec.decimals), r.hand_timed ? h('div', { class: 'small muted' }, 'hand-timed') : null))))
    : h('div', { class: 'empty' }, rec.note ?? (params ? 'No results match these filters.' : 'No results yet. The best result for each athlete shows here.'));
  const remove = () => { if (confirm(`Delete ${t.name}? This can't be undone.`)) busy(null, async () => { await api('DELETE', `/v1/tests/${encodeURIComponent(t.key)}`); toast(`${t.name} deleted.`); location.hash = '#/testing/library'; }); };
  fill(main, header(t.name, `${lib.categories.find((c) => c.key === t.category)?.name ?? t.category} · ${t.builtin ? 'Built-in test' : 'Your own test'}${t.active ? '' : ' · Hidden from your menus'}`,
    h('div', { class: 'row wrap' }, h('a', { class: 'dp-btn dp-btn--secondary', href: '#/testing/library' }, 'All tests'),
      edit ? btn('Edit test', () => testDialog(t, lib.categories), 'primary') : null)),
    panel('How to run it', { subtitle: t.protocol_custom ? 'Written by your team.' : t.builtin ? 'The standard protocol. Edit the test to write your own.' : null },
      t.protocol ? h('p', { style: 'margin:0;white-space:pre-wrap' }, t.protocol) : h('p', { class: 'muted', style: 'margin:0' }, edit ? 'No protocol yet. Edit the test to write how to run it.' : 'No protocol yet.'),
      t.description ? h('p', { class: 'small muted' }, t.description) : null),
    panel('Details', {},
      h('div', { class: 'stack-tight small' },
        t.metrics.map((m) => h('div', null, h('span', { class: 'strong' }, metricText(m)), m.range ? h('span', { class: 'muted' }, ` · possible ${rangeWords(m.range, m.unit)}${m.range_custom ? ' (your range)' : ''}`) : null)),
        h('div', null, `${t.attempts} ${t.attempts === 1 ? 'attempt' : 'attempts'}${t.sides === 'lr' ? ' per side' : ''}${t.timed ? ' · can be hand-timed' : ''}`),
        h('div', null, usageText(t.usage), t.usage.days ? ` · ${t.usage.days} testing ${t.usage.days === 1 ? 'day' : 'days'}` : ''),
        h('div', null, t.presets.length ? ['In presets: ', t.presets.map((p, i) => [i ? ', ' : '', h('a', { href: '#/testing/library?tab=presets' }, p.name)])] : 'Not in any preset.'))),
    panel('Record board', { subtitle: rec.better === 'none' ? null : `Each athlete's best ${rec.metric_name.toLowerCase()}, top 10. ${rec.better === 'lower' ? 'Lower' : 'Higher'} is better.` }, filters, board),
    edit ? panel(null, {}, h('div', { class: 'row wrap' },
      btn(t.active ? 'Hide from menus' : 'Show in menus', (e) => busy(e.currentTarget, async () => { await patch(`/v1/tests/${encodeURIComponent(t.key)}`, { active: !t.active }); toast(t.active ? `${t.name} is hidden. Its results stay.` : `${t.name} is back in your menus.`); render(); }), 'secondary'),
      t.deletable ? btn('Delete test', remove, 'ghost') : h('span', { class: 'small muted' }, t.not_deletable_because))) : null);
}

// Presets: named sets of tests in running order, to start a testing day in one tap.
async function viewPresets(main) {
  const [list, lib] = await Promise.all([get('/v1/test-presets'), get('/v1/tests')]);
  const edit = canEditLibrary(), plan = state.user.role !== 'front_desk';
  const redraw = () => render();
  fill(main, header('Test library', 'Presets are the tests you run together, in order. Start a testing day from one in a tap.',
    h('div', { class: 'row wrap' }, h('a', { class: 'dp-btn dp-btn--secondary', href: '#/testing' }, 'Testing'), edit ? btn('New preset', () => presetDialog(null, lib, redraw), 'primary') : null)),
    libTabs('presets'),
    panel(null, {}, list.data.length ? list.data.map((p) => h('div', { class: 'list-item', style: 'align-items:flex-start;flex-wrap:wrap' },
      h('div', { class: 'grow stack-tight', style: 'min-width:220px' }, h('span', { class: 'strong' }, p.name),
        h('span', { class: 'small muted' }, p.tests.length ? `${p.tests.length} ${p.tests.length === 1 ? 'test' : 'tests'}: ${p.tests.map((t) => t.name).join(', ')}` : 'No tests. Edit it to add some.'),
        p.hidden ? h('span', { class: 'small', style: 'color:var(--amber)' }, `${p.hidden} of these ${p.hidden === 1 ? 'is' : 'are'} hidden from your menus.`) : null),
      h('div', { class: 'row wrap' },
        plan && p.tests.length ? h('a', { class: 'dp-btn dp-btn--secondary', href: `#/testing/new?preset=${encodeURIComponent(p.id)}`, style: 'min-height:44px' }, 'Plan a day') : null,
        edit ? btn('Edit', () => presetDialog(p, lib, redraw), 'ghost', { 'aria-label': `Edit ${p.name}`, style: 'min-height:44px' }) : null,
        edit ? btn('Copy', (e) => busy(e.currentTarget, async () => { const c = await post(`/v1/test-presets/${p.id}/copy`); toast(`Copied as ${c.name}.`); redraw(); }), 'ghost', { 'aria-label': `Copy ${p.name}`, style: 'min-height:44px' }) : null,
        edit ? btn('Delete', (e) => { if (confirm(`Delete the ${p.name} preset? Testing days made from it keep their tests.`)) busy(e.currentTarget, async () => { await del(`/v1/test-presets/${p.id}`); toast(`${p.name} deleted.`); redraw(); }); }, 'ghost', { 'aria-label': `Delete ${p.name}`, style: 'min-height:44px' }) : null)))
      : h('div', { class: 'empty' }, edit ? 'No presets yet. Add one for the tests you run together, like a combine or a preseason battery.' : 'No presets yet.')));
}

function presetDialog(p, lib, done) {
  const d = document.getElementById('dialog');
  const name = input({ value: p?.name ?? '', required: true, maxlength: '40' });
  const chosen = (p?.tests ?? []).map((t) => t.key);
  const byKey = new Map(lib.data.map((t) => [t.key, t]));
  for (const t of p?.tests ?? []) if (!byKey.has(t.key)) byKey.set(t.key, t);          // a hidden test already in the preset
  const listBox = h('ol', { class: 'stack-tight', style: 'padding:0;margin:0;list-style:none' });
  const find = input({ type: 'search', placeholder: 'Find a test to add', 'aria-label': 'Find a test to add' });
  const pick = select([], { 'aria-label': 'Test to add' });
  const fillPick = () => {
    const s = find.value.trim().toLowerCase();
    const opts = lib.data.filter((t) => !chosen.includes(t.key) && (!s || t.name.toLowerCase().includes(s)));
    fill(pick, opts.length ? opts.map((t) => h('option', { value: t.key }, t.name)) : h('option', { value: '' }, s ? 'No tests match' : 'Every test is in the preset'));
  };
  const draw = () => {
    fill(listBox, chosen.length ? chosen.map((k, i) => h('li', { class: 'list-item', style: 'padding:6px 0' },
      h('span', { class: 'small muted', style: 'min-width:24px' }, `${i + 1}.`), h('span', { class: 'grow' }, byKey.get(k)?.name ?? k),
      btn('↑', () => { [chosen[i - 1], chosen[i]] = [chosen[i], chosen[i - 1]]; draw(); listBox.querySelectorAll('li')[i - 1]?.querySelector('button')?.focus(); }, 'ghost', { 'aria-label': `Move ${byKey.get(k)?.name} up`, disabled: i === 0, style: 'min-width:44px;min-height:44px' }),
      btn('↓', () => { [chosen[i + 1], chosen[i]] = [chosen[i], chosen[i + 1]]; draw(); listBox.querySelectorAll('li')[i + 1]?.querySelectorAll('button')[1]?.focus(); }, 'ghost', { 'aria-label': `Move ${byKey.get(k)?.name} down`, disabled: i === chosen.length - 1, style: 'min-width:44px;min-height:44px' }),
      btn('Remove', () => { chosen.splice(i, 1); draw(); fillPick(); find.focus(); }, 'ghost', { 'aria-label': `Remove ${byKey.get(k)?.name}`, style: 'min-height:44px' })))
      : h('li', { class: 'small muted' }, 'No tests yet. Add them below in the order you run them.'));
  };
  const add = () => { if (!pick.value) return; chosen.push(pick.value); draw(); fillPick(); find.focus(); };
  find.addEventListener('input', fillPick);
  find.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  draw(); fillPick();
  const save = (e) => { e.preventDefault(); busy(e.submitter, async () => {
    const out = p ? await patch(`/v1/test-presets/${p.id}`, { name: name.value, tests: chosen }) : await post('/v1/test-presets', { name: name.value, tests: chosen });
    d.close(); toast(`${out.name} saved with ${out.tests.length} ${out.tests.length === 1 ? 'test' : 'tests'}.`); done();
  }); };
  fill(d, h('form', { class: 'stack', onSubmit: save, style: 'max-width:560px' },
    h('h2', { class: 'dp-panel-title' }, p ? `Edit ${p.name}` : 'New preset'),
    field('Name', name, 'Like Combine, Preseason or U12 battery.'),
    h('div', { class: 'dp-label' }, 'Tests, in running order'), listBox,
    h('div', { class: 'form-grid lib-grid-add' }, field('Find', find), field('Test', pick), btn('Add', add, 'secondary', { style: 'min-height:44px' })),
    h('div', { class: 'row wrap' }, btn('Save preset', null, 'primary', { type: 'submit' }), btn('Cancel', () => d.close(), 'ghost'))));
  d.addEventListener('close', () => fill(d), { once: true });
  d.showModal();
  name.focus();
}

// ---------- Import clients from a spreadsheet ----------
let importState = null;
async function viewImport(main) {
  const file = h('input', { type: 'file', accept: '.xlsx,.csv,text/csv', class: 'dp-input' });
  const st = importState;
  let body;
  if (st?.done) {
    body = panel('Imported', { subtitle: `${st.done.imported} ${st.done.imported === 1 ? 'client' : 'clients'} added${st.done.invited ? `, ${st.done.invited} welcome ${st.done.invited === 1 ? 'email' : 'emails'} sent` : ''}.` },
      st.done.athletes.map((a) => h('a', { class: 'list-item', href: `#/clients/${a.client_id}`, style: 'text-decoration:none;color:inherit' }, h('span', { class: 'grow strong' }, a.name), idChip(a.athlete_id), h('span', { class: 'small muted' }, a.adult ? 'Adult' : st.done.families.find((f) => f.family_id === a.family_id)?.name ?? ''))),
      h('div', { class: 'row' }, btn('Import another file', () => { importState = null; render(); }, 'secondary'), h('a', { class: 'dp-btn dp-btn--ghost', href: '#/clients' }, 'All clients')));
  } else if (st && !st.ok) {
    body = h('section', { class: 'dp-panel stack', style: 'border-color:var(--amber)' }, h('h2', { class: 'dp-panel-title', style: 'color:var(--amber)' }, 'This sheet can\'t be imported yet'),
      h('p', null, `Nothing was imported. ${st.error_count} ${st.error_count === 1 ? 'problem needs' : 'problems need'} fixing. Fix ${st.error_count === 1 ? 'it' : 'them'}, save, and upload again.`),
      h('div', { style: 'overflow-x:auto' }, h('table', { class: 'table' }, h('thead', null, h('tr', null, h('th', null, 'Row'), h('th', null, 'Column'), h('th', null, 'What to fix'))),
        h('tbody', null, st.errors.map((e) => h('tr', null, h('td', null, e.row ?? '—'), h('td', null, e.column ?? '—'), h('td', null, e.message)))))),
      h('div', null, btn('Upload the fixed sheet', () => { importState = null; render(); }, 'primary')));
  } else if (st) {
    const welcome = h('input', { type: 'checkbox', checked: true });
    body = panel('Ready to import', { subtitle: `${st.summary.athletes} ${st.summary.athletes === 1 ? 'client' : 'clients'}: ${st.summary.new_families} new ${st.summary.new_families === 1 ? 'family' : 'families'}, ${st.summary.existing_families} added to existing ${st.summary.existing_families === 1 ? 'family' : 'families'}, ${st.summary.adults} ${st.summary.adults === 1 ? 'adult' : 'adults'}. These are the exact Athlete IDs they'll get.` },
      st.families.map((f) => h('div', { class: 'list-item', style: 'flex-wrap:wrap' },
        h('div', { class: 'grow stack-tight', style: 'min-width:220px' }, h('span', { class: 'strong' }, f.name), h('span', { class: 'small muted' }, f.parents.map((p) => `${p.name} (${p.email})`).join(', '))),
        h('span', { class: `dp-badge dp-badge--${f.status === 'new' ? 'good' : 'neutral'}` }, f.status === 'new' ? 'New family' : 'Existing family'),
        h('div', { class: 'row wrap', style: 'gap:6px' }, f.athletes.map((a) => h('span', { class: 'small' }, `${a.name} `, idChip(a.athlete_id)))))),
      st.athletes.filter((a) => a.adult).map((a) => h('div', { class: 'list-item' }, h('span', { class: 'grow strong' }, a.name), h('span', { class: 'dp-badge dp-badge--muted' }, 'Adult'), idChip(a.athlete_id))),
      h('label', { class: 'row small', style: 'gap:8px;min-height:40px' }, welcome, h('span', null, 'Email new families and adults their sign-in details')),
      h('div', { class: 'row' }, btn(`Import ${st.summary.athletes} ${st.summary.athletes === 1 ? 'client' : 'clients'}`, (e) => busy(e.currentTarget, async () => {
        try { importState = { ...st, done: await post('/v1/client-import/commit', { preview_id: st.preview_id, send_welcome: welcome.checked }) }; }
        catch (err) { if (!err.details) throw err; importState = { ok: false, errors: err.details, error_count: err.details.length }; }
        render();
      }), 'primary'), btn('Start over', () => { importState = null; render(); }, 'ghost')));
  } else {
    body = h('div', { class: 'grid grid-2' },
      panel('1. Get the template', { subtitle: 'One row per athlete. Kids get a parent email (siblings share one, and become one family); adults paying for themselves get their own email.' },
        h('div', { class: 'row wrap' }, btn('Download Excel', (e) => busy(e.currentTarget, () => download('/v1/client-import/template')), 'primary'), btn('Download CSV', (e) => busy(e.currentTarget, () => download('/v1/client-import/template?format=csv')), 'ghost')),
        h('p', { class: 'small muted' }, 'Memberships and cards aren\'t imported: families add their own card in the Athlete app, and you can start memberships from each profile.')),
      panel('2. Upload it', { subtitle: 'The whole sheet is checked first. If anything is wrong, nothing is imported and you\'ll see what to fix.' },
        field('File (Excel or CSV)', file),
        h('div', null, btn('Check the sheet', (e) => busy(e.currentTarget, async () => {
          if (!file.files[0]) throw new Error('Choose a file.');
          const b = { filename: file.files[0].name };
          if (/\.xlsx$/i.test(file.files[0].name)) b.xlsx_base64 = toBase64(await file.files[0].arrayBuffer()); else b.csv = await file.files[0].text();
          importState = await post('/v1/client-import/preview', b); render();
        }), 'primary'))));
  }
  fill(main, header('Import clients', 'Bring your current families and athletes in from a spreadsheet. Every athlete gets an Athlete ID.', h('a', { class: 'dp-btn dp-btn--secondary', href: '#/clients' }, 'Clients')), body);
}

// ---------- Staff & security (owner) ----------
function renderPasswordChange(forced) {
  const cur = input({ type: 'password', autocomplete: 'current-password' }), next = input({ type: 'password', autocomplete: 'new-password' }), again = input({ type: 'password', autocomplete: 'new-password' });
  const err = h('div', { class: 'dp-error', role: 'alert' });
  const root = document.getElementById('root');
  fill(root, h('main', { class: 'login' }, h('form', { class: 'dp-panel stack', style: 'max-width:420px;width:100%', onSubmit: (e) => { e.preventDefault(); err.textContent = ''; busy(e.submitter, async () => {
    if (next.value !== again.value) { err.textContent = 'The new passwords don\'t match.'; return; }
    try { await post('/auth/password', { current_password: cur.value, new_password: next.value }); toast('Password changed.'); state.user.must_change_password = false; await boot(); }
    catch (x) { err.textContent = x.message; }
  }); } },
    h('img', { src: '/brand/logo.png', alt: 'Diamond Protocol', style: 'width:160px;align-self:center' }),
    h('h1', { class: 'dp-panel-title' }, forced ? 'Choose your password' : 'Change your password'),
    forced ? h('p', { class: 'muted small' }, 'You signed in with a one-time password. Choose one only you know (10 or more characters).') : null,
    field(forced ? 'One-time password' : 'Current password', cur), field('New password', next, 'At least 10 characters.'), field('New password again', again), err,
    h('div', { class: 'row' }, btn('Save password', null, 'primary', { type: 'submit' }), forced ? btn('Sign out', async () => { await post('/auth/logout'); state.user = null; render(); }, 'ghost') : btn('Cancel', () => render(), 'ghost')))));
  cur.focus();
}

// Waiting results: arrived without an Athlete ID or a device link. The coach links them by hand.
// Everyone results can be linked to: clients (not archived) and active team roster players.
const linkableAthletes = async () => (await get('/v1/athletes')).data;
// Pick an athlete by typing a name or Athlete ID: arrow keys move through matches, Enter picks. Editing the text
// after a pick clears the pick, so a result never goes to someone who wasn't chosen on purpose.
function athletePicker(everyone, { label, onChange }) {
  let chosen = null, active = -1, matches = [];
  const box = input({ type: 'text', role: 'combobox', 'aria-expanded': 'false', 'aria-autocomplete': 'list', autocomplete: 'off', placeholder: 'Type a name or Athlete ID', 'aria-label': label });
  const list = h('ul', { class: 'ts-combo-list', role: 'listbox', style: 'display:none' });
  const status = h('span', { class: 'small' });
  const set = (a) => { chosen = a; status.textContent = a ? `✓ ${a.name} (${a.athlete_id})${a.team ? `, ${a.team}` : ''}` : box.value.trim() ? 'Pick an athlete from the list.' : ''; status.className = a ? 'small good-text' : 'small warn-text'; onChange?.(a); };
  const close = () => { list.style.display = 'none'; box.setAttribute('aria-expanded', 'false'); active = -1; };
  const draw = () => {
    const q = box.value.trim().toLowerCase();
    matches = q ? everyone.filter((a) => `${a.name} ${a.athlete_id}`.toLowerCase().includes(q)).slice(0, 8) : [];
    fill(list, matches.map((a, i) => h('li', { role: 'option', class: 'ts-combo-opt', 'aria-selected': String(i === active), onMousedown: (e) => { e.preventDefault(); pick(a); } },
      h('span', null, a.name), h('span', { class: 'muted small', style: 'font-family:var(--font-mono)' }, a.athlete_id), a.team ? h('span', { class: 'muted small' }, a.team) : null)));
    list.style.display = matches.length ? '' : 'none'; box.setAttribute('aria-expanded', String(!!matches.length));
  };
  const pick = (a) => { box.value = `${a.name} · ${a.athlete_id}`; close(); set(a); };
  box.addEventListener('input', () => { active = -1; draw(); set(null); });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && matches.length) { e.preventDefault(); active = (active + 1) % matches.length; draw(); }
    else if (e.key === 'ArrowUp' && matches.length) { e.preventDefault(); active = (active - 1 + matches.length) % matches.length; draw(); }
    else if (e.key === 'Enter' && matches.length && list.style.display !== 'none') { e.preventDefault(); pick(matches[Math.max(active, 0)]); }
    else if (e.key === 'Escape') close();
  });
  box.addEventListener('blur', () => setTimeout(close, 150));
  return { el: h('div', { class: 'stack-tight' }, h('div', { class: 'ts-combo' }, box, list), status), get: () => chosen, pick, focus: () => box.focus() };
}

let queueFilter = { source: '', q: '' };
async function viewQueue(main) {
  if (deskStop(main, 'Waiting to be linked')) return;
  const [q, everyone] = await Promise.all([get('/v1/queue'), linkableAthletes()]);
  const fmtDay = (iso) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—');
  const intro = h('p', { class: 'small muted' });
  const totalLeft = () => q.data.reduce((n, g) => n + g.items.length, 0);
  const syncIntro = () => { const n = totalLeft(); intro.textContent = n ? `${n} ${n === 1 ? 'result' : 'results'} from ${q.data.filter((g) => g.items.length).length} unrecognized ${q.data.filter((g) => g.items.length).length === 1 ? 'athlete' : 'athletes'}. Pick who each set belongs to and link it. Linking is all or nothing, and nothing is ever matched by name on its own. Tip: enter Athlete IDs as names on your devices and results skip this step.` : 'Nothing is waiting. Every result has been linked to a profile.'; };

  const cards = q.data.map((g) => {
    const picker = athletePicker(everyone, { label: `Athlete for ${g.label}`, onChange: () => sync() });
    const remember = h('input', { type: 'checkbox', checked: true });
    const rows = g.items.map((it) => {
      const cb = h('input', { type: 'checkbox', checked: true, 'aria-label': `Include ${it.test_name} ${fmtResult(it.value, it.unit, it.decimals)}` });
      const row = h('label', { class: 'list-item small ts-qrow' }, cb,
        h('span', { class: 'grow stack-tight', style: 'min-width:140px' }, h('span', null, `${it.test_name}${it.metric_name && it.metric !== 'time' && it.metric !== 'value' ? ` – ${it.metric_name}` : ''}${it.side ? ` (${it.side === 'L' ? 'left' : 'right'})` : ''}`),
          h('span', { class: 'muted' }, [fmtDay(it.recorded_at), it.device].filter(Boolean).join(' · '))),
        h('span', { class: 'strong' }, fmtResult(it.value, it.unit, it.decimals)));
      cb.addEventListener('change', () => sync());
      return { it, cb, row };
    });
    const tickAll = h('input', { type: 'checkbox', checked: true, 'aria-label': 'Tick all' });
    tickAll.addEventListener('change', () => { live().forEach((r) => { r.cb.checked = tickAll.checked; }); sync(); });
    const linkBtn = btn('Link', null, 'primary');
    const live = () => rows.filter((r) => !r.gone);
    const sync = () => {
      const left = live(), n = left.filter((r) => r.cb.checked).length, all = n === left.length;
      remember.disabled = !all; if (!all) remember.checked = false;
      tickAll.checked = all && n > 0;
      linkBtn.textContent = `Link ${n} ${n === 1 ? 'result' : 'results'}`;
      linkBtn.disabled = !picker.get() || n === 0;
      countEl.textContent = `${left.length} ${left.length === 1 ? 'result' : 'results'}`;
    };
    const countEl = h('span');
    // After linking or discarding, the rows (or the whole card) clear in place.
    const clear = (done) => { done.forEach((r) => { r.gone = true; r.row.remove(); }); g.items = live().map((r) => r.it); if (!g.items.length) { card.dataset.gone = '1'; card.remove(); } else sync(); syncIntro(); if (!totalLeft()) render(); };
    linkBtn.addEventListener('click', () => busy(linkBtn, async () => {
      const a = picker.get();
      if (!a) throw new Error('Pick the athlete from the list.');
      const left = live(), sel = left.filter((r) => r.cb.checked), all = sel.length === left.length && left.length === g.count;
      if (!confirm(`Link ${sel.length} ${sel.length === 1 ? 'result' : 'results'} from "${g.label}" (${g.source_name}) to ${a.name} (${a.athlete_id})?${all && remember.checked ? `\n\nFuture results from ${g.device_id ? `device ID ${g.device_id}` : `"${g.label}"`} will go straight to ${a.name}.` : ''}`)) return;
      const body = { athlete_id: a.athlete_id, ...(all ? { provider: g.provider, identity: g.identity, expect_count: g.count, remember: remember.checked } : { ids: sel.map((r) => r.it.id) }) };
      const r = await post('/v1/queue/link', body);
      toast(`${r.saved} ${r.saved === 1 ? 'result' : 'results'} added to ${r.athlete.name}${r.prs ? `, ${r.prs} new PR${r.prs === 1 ? '' : 's'}` : ''}${r.remembered ? '. Future results will go straight there.' : '.'}`);
      g.count -= sel.length; clear(sel);
    }));
    const discardBtn = btn('Discard selected', (e) => {
      const sel = live().filter((r) => r.cb.checked);
      if (!sel.length) return toast('Tick the results to discard.', 'warn');
      if (confirm(`Discard ${sel.length} ${sel.length === 1 ? 'result' : 'results'} from "${g.label}"? They won't be added to any profile.`)) busy(e.currentTarget, async () => { const r = await post('/v1/queue/discard', { ids: sel.map((x) => x.it.id) }); toast(`${r.discarded} discarded.`); g.count -= sel.length; clear(sel); });
    }, 'ghost');
    const card = panel(g.label, { subtitle: h('span', null, `${g.source_name}${g.device_id && g.device_id !== g.label ? ` · device ID ${g.device_id}` : ''} · `, countEl, ` · received ${ago(g.first_received).toLowerCase()}`) },
      g.suggestions.length ? h('div', { class: 'row wrap small', style: 'gap:8px' }, h('span', { class: 'muted' }, 'Could be:'), g.suggestions.map((sug) => btn(`${sug.name} (${sug.athlete_id})`, () => picker.pick(everyone.find((a) => a.athlete_id === sug.athlete_id) ?? sug), 'secondary'))) : null,
      h('div', { style: 'max-width:480px' }, picker.el),
      h('label', { class: 'row small', style: 'gap:8px;min-height:44px' }, tickAll, h('span', null, 'Tick all')),
      h('div', { class: 'stack-tight' }, rows.map((r) => r.row)),
      h('label', { class: 'row small', style: 'gap:8px;min-height:44px' }, remember, h('span', null, `Remember: send future results from ${g.device_id ? `device ID ${g.device_id}` : `"${g.label}"`} (${g.source_name}) straight to this athlete`)),
      h('div', { class: 'row wrap' }, linkBtn, discardBtn));
    card.dataset.source = g.source_name;
    card.dataset.search = `${g.label} ${g.device_id ?? ''} ${g.items.map((it) => it.test_name).join(' ')}`.toLowerCase();
    sync();
    return card;
  });
  const sources = [...new Set(q.data.map((g) => g.source_name))].sort();
  const sourceSel = select([['', 'All sources'], ...sources.map((x) => [x, x])], { value: queueFilter.source, 'aria-label': 'Source' });
  const find = input({ type: 'search', placeholder: 'Find a name, device ID or test', value: queueFilter.q, 'aria-label': 'Find waiting results' });
  const none = h('p', { class: 'muted small', style: 'display:none' }, 'Nothing matches. Clear the search or pick All sources.');
  const apply = () => { queueFilter = { source: sourceSel.value, q: find.value }; const s = find.value.trim().toLowerCase(); let n = 0; cards.forEach((c) => { const ok = (!sourceSel.value || c.dataset.source === sourceSel.value) && (!s || c.dataset.search.includes(s)); c.style.display = ok ? '' : 'none'; n += ok && !c.dataset.gone; }); none.style.display = n || !cards.length ? 'none' : ''; };
  sourceSel.addEventListener('change', apply); find.addEventListener('input', apply);
  syncIntro();
  fill(main, header('Waiting to be linked', 'These results arrived without an Athlete ID or a device you\'ve linked. None of them are in a profile yet.', h('a', { class: 'dp-btn dp-btn--secondary', href: '#/testing' }, 'Testing')),
    intro,
    q.data.length > 1 ? h('div', { class: 'row wrap' }, sources.length > 1 ? h('div', { style: 'width:220px' }, sourceSel) : null, h('div', { class: 'grow', style: 'min-width:220px;max-width:360px' }, find)) : null,
    none, ...(q.data.length ? cards : [h('div', { class: 'empty' }, 'Nothing is waiting. Every result has been linked to a profile.')]));
  apply();
}

async function viewConnections(main) {
  if (deskStop(main, 'Devices & imports')) return;
  const owner = isOwner();
  // Bar speed (owner decision): the owner connects devices, imports files and links waiting sets; coaches only read the data on each athlete's page.
  const none = { data: [] };
  const [integ, links, everyone, waitingQ, vbtSystems, vbtWaiting, vbtImports] = await Promise.all([get('/v1/integrations'), get('/v1/athlete-links'), linkableAthletes(), get('/v1/queue'), get('/v1/vbt/systems'), owner ? get('/v1/vbt/waiting') : none, owner ? get('/v1/vbt/imports') : none]);
  const sysName = (p) => (p === 'api' ? 'Open API' : integ.data.find((i) => i.provider === p)?.name.split(' (')[0] ?? vbtSystems.data.find((x) => x.key === p)?.label.split(' (')[0] ?? p);

  // Hawkin: a failed sync shows Needs attention, and the owner can paste a new token right there.
  const hawkin = integ.data.find((i) => i.provider === 'hawkin');
  const token = input({ type: 'password', autocomplete: 'off', placeholder: 'Integration token from Hawkin' }), region = select([['americas', 'Americas'], ['europe', 'Europe'], ['apac', 'Asia-Pacific']], { value: hawkin.region ?? 'americas' });
  const tokenForm = h('form', { class: 'row wrap', onSubmit: (e) => { e.preventDefault(); busy(e.submitter, async () => { const r = await api('PUT', '/v1/integrations/hawkin', { refresh_token: token.value, region: region.value }); toast(`Connected. ${r.sync.results} results pulled from the last 90 days.`); render(); }); } },
    h('div', { class: 'grow', style: 'min-width:220px' }, field(hawkin.last_error ? 'Paste a new token' : 'Integration token', token)), field('Region', region), h('div', { style: 'align-self:flex-end' }, btn('Connect', null, 'secondary', { type: 'submit' })));
  const needsAttention = hawkin.connected && hawkin.last_error;
  const hawkinPanel = panel('Hawkin Dynamics force plates', { subtitle: hawkin.connected ? `Connected (${hawkin.token_hint}). ${hawkin.last_sync_at ? `Last sync ${ago(hawkin.last_sync_at).toLowerCase()}.` : ''} New tests sync every 15 minutes.` : hawkin.note,
    action: needsAttention ? h('span', { class: 'dp-badge dp-badge--warn' }, 'Needs attention') : hawkin.connected ? h('span', { class: 'dp-badge dp-badge--good' }, 'Connected') : null },
    needsAttention ? h('p', { class: 'small warn-text' }, `The last sync failed: ${hawkin.last_error} ${owner ? 'If Hawkin gave you a new integration token, paste it below.' : 'Ask the owner to paste a new token from Hawkin.'}`) : null,
    owner && hawkin.connected ? h('div', { class: 'row wrap' },
      btn('Sync now', (e) => busy(e.currentTarget, async () => { const r = await post('/v1/integrations/hawkin/sync'); toast(`${r.results} new results${r.waiting_for_match ? `, ${r.waiting_for_match} waiting for an athlete match` : ''}.`); render(); }), 'secondary'),
      btn('Disconnect', (e) => { if (confirm('Disconnect Hawkin? Results already saved stay.')) busy(e.currentTarget, async () => { await del('/v1/integrations/hawkin'); render(); }); }, 'ghost')) : null,
    owner && (!hawkin.connected || needsAttention) ? tokenForm : null,
    !owner && !hawkin.connected ? h('p', { class: 'small muted' }, 'The owner connects Hawkin.') : null);

  // Link a device ahead of time.
  const providers = [...new Set(['api', ...integ.data.map((i) => i.provider).filter((p) => p !== 'generic'), ...vbtSystems.data.map((x) => x.key).filter((k) => k !== 'other'), ...waitingQ.data.map((g) => g.provider)])];   // bar-speed systems too: one link covers results and sets
  const sys = select(providers.map((p) => [p, sysName(p)]), { value: 'freelap', 'aria-label': 'System' });
  const kind = select([['id', 'A device ID'], ['name', 'A name the device uses']], { value: 'id', 'aria-label': 'What you\'re typing' });
  const ext = input({ placeholder: 'Like 1047 or A-17', 'aria-label': 'Device ID or name' });
  kind.addEventListener('change', () => { ext.placeholder = kind.value === 'name' ? 'Like Tyler G, as the device spells it' : 'Like 1047 or A-17'; });
  const picker = athletePicker(everyone, { label: 'Athlete this device belongs to' });
  const linkPanel = panel('Link a device', { subtitle: 'Results from this device ID (or the name it uses) go straight to the athlete from now on. Anything already waiting from it is linked too.' },
    h('form', { class: 'stack', onSubmit: (e) => { e.preventDefault(); busy(e.submitter, async () => {
      const a = picker.get();
      if (!ext.value.trim()) throw new Error('Enter the device ID or the name the device uses.');
      if (!a) throw new Error('Pick the athlete from the list.');
      const idText = kind.value === 'name' ? `name:${ext.value.trim().toLowerCase()}` : ext.value.trim();
      const had = links.data.find((l) => l.provider === sys.value && l.external_id.toLowerCase() === idText.toLowerCase());
      if (had && had.athlete_id !== a.athlete_id && !confirm(`${ext.value.trim()} is linked to ${had.athlete_name} now. Linking it again moves it to ${a.name}. Continue?`)) return;
      const r = await post('/v1/athlete-links', { provider: sys.value, external_id: ext.value.trim(), kind: kind.value, athlete_id: a.athlete_id });
      toast(`${r.moved_from ? `Moved from ${r.moved_from.name} to ${a.name}` : r.already_linked ? `Already linked to ${a.name}` : `Linked to ${a.name}`}${r.linked ? `. ${r.linked} waiting ${r.linked === 1 ? 'result' : 'results'} added` : ''}.`);
      render();
    }); } },
      h('div', { class: 'form-grid cols-3' }, field('System', sys), field('What you\'re typing', kind), field('Device ID or name', ext)),
      h('div', { class: 'dp-field' }, h('span', { class: 'dp-label' }, 'Athlete'), picker.el),
      h('div', null, btn('Link device', null, 'primary', { type: 'submit' }))));

  // Linked devices: find, change the athlete, unlink with Undo.
  const listBox = h('div', { class: 'stack-tight' });
  const findL = input({ type: 'search', placeholder: 'Find a device or athlete', 'aria-label': 'Find a linked device', style: 'max-width:320px' });
  const linkLabel = (l) => (l.external_id.startsWith('name:') ? `name "${l.external_name ?? l.external_id.slice(5)}"` : `ID ${l.external_id}${l.external_name && l.external_name !== l.external_id ? ` (${l.external_name})` : ''}`);
  const rowFor = (l) => {
    const row = h('div', { class: 'list-item small', style: 'flex-wrap:wrap' },
      h('span', { class: 'grow', style: 'min-width:200px' }, `${sysName(l.provider)}: ${linkLabel(l)}`),
      h('span', null, '→ ', l.athlete_name ?? 'Removed athlete'), idChip(l.athlete_id), l.athlete_archived_at ? h('span', { class: 'dp-badge dp-badge--muted' }, 'Archived') : null,
      btn('Change', () => {
        const p = athletePicker(everyone, { label: `New athlete for ${linkLabel(l)}` });
        const save = btn('Move link', (e) => busy(e.currentTarget, async () => {
          const a = p.get(); if (!a) throw new Error('Pick the athlete from the list.');
          const r = await post('/v1/athlete-links', { provider: l.provider, external_id: l.external_id, athlete_id: a.athlete_id });
          toast(`Moved to ${a.name}${r.linked ? `. ${r.linked} waiting ${r.linked === 1 ? 'result' : 'results'} added` : ''}.`); render();
        }), 'primary');
        fill(row, h('div', { class: 'stack', style: 'width:100%' }, h('span', null, `${sysName(l.provider)}: ${linkLabel(l)} → who instead?`), p.el, h('div', { class: 'row wrap' }, save, btn('Cancel', () => render(), 'ghost'))));
        p.focus();
      }, 'ghost'),
      btn('Unlink', (e) => busy(e.currentTarget, async () => {
        const r = await del(`/v1/athlete-links/${l.provider}/${encodeURIComponent(l.external_id)}`);
        row.remove(); links.data = links.data.filter((x) => x !== l);
        undoToast(`Unlinked ${linkLabel(l)}. Its results will wait to be linked.`, () => busy(null, async () => { await post('/v1/athlete-links', r.link); toast('Link put back.'); render(); }));
      }), 'ghost'));
    row.dataset.search = `${sysName(l.provider)} ${l.external_id} ${l.external_name ?? ''} ${l.athlete_name ?? ''} ${l.athlete_id ?? ''}`.toLowerCase();
    return row;
  };
  const linkRows = links.data.map(rowFor);
  findL.addEventListener('input', () => { const s = findL.value.trim().toLowerCase(); linkRows.forEach((r) => { r.style.display = !s || r.dataset.search.includes(s) ? '' : 'none'; }); });
  fill(listBox, linkRows.length ? linkRows : h('p', { class: 'muted small' }, 'None yet. Link a device above, or link waiting results and choose to remember them.'));
  const linksPanel = panel('Linked devices', { subtitle: 'Results from these device IDs and names go straight to the athlete. Everything else needs an Athlete ID or waits for you.' },
    links.data.length > 6 ? findL : null, listBox);

  const example = `curl -X POST ${location.origin}/v1/results \\
  -H "Authorization: Bearer dp_live_..." -H "Content-Type: application/json" \\
  -d '{"provider":"gates","results":[{"athlete":{"athlete_id":"AVALOP2026"},
       "test":"dash_40yd","value":4.71,"timing":"electronic","external_id":"run-8812"}]}'`;
  const apiPanel = panel('Send results from any system', { subtitle: 'Any timing system, app or script can post results to the open API with an API key. Values in other units are converted, results with an Athlete ID (or from a linked device) land right away, and resending the same result is ignored.' },
    h('div', { class: 'row', style: 'justify-content:flex-end' }, btn('Copy', async () => { await navigator.clipboard?.writeText(example).catch(() => {}); toast('Example copied.'); }, 'ghost', { 'aria-label': 'Copy the API example' })),
    h('pre', { class: 'small', style: 'white-space:pre-wrap;overflow-x:auto;background:var(--ground);padding:12px;border-radius:6px;margin:0' }, example),
    h('div', { class: 'row wrap' }, owner ? h('a', { class: 'dp-btn dp-btn--secondary', href: '#/integrations' }, 'API keys') : null, h('a', { class: 'dp-btn dp-btn--ghost', href: '/v1/openapi.json', target: '_blank' }, 'Full API reference')));

  fill(main, header('Devices & imports', 'Get results and bar speed in from anywhere: live connections, file imports, the open API, or by hand.', h('a', { class: 'dp-btn dp-btn--secondary', href: '#/testing' }, 'Testing')),
    vbtWaiting.data.length ? h('div', { class: 'test-banner row wrap', style: 'gap:12px' }, h('span', { class: 'grow' }, `${vbtWaiting.data.reduce((n, w) => n + w.sets, 0)} bar-speed ${vbtWaiting.data.reduce((n, w) => n + w.sets, 0) === 1 ? 'set is' : 'sets are'} waiting from ${vbtWaiting.data.length} unrecognized ${vbtWaiting.data.length === 1 ? 'athlete' : 'athletes'}. Link them below.`)) : null,
    waitingQ.n ? h('div', { class: 'test-banner row wrap', style: 'gap:12px' }, h('span', { class: 'grow' }, `${waitingQ.n} ${waitingQ.n === 1 ? 'result is' : 'results are'} waiting from ${waitingQ.groups} unrecognized ${waitingQ.groups === 1 ? 'athlete' : 'athletes'}. Nothing lands in a profile until you link it.`), h('a', { class: 'dp-btn dp-btn--outline', href: '#/testing/queue' }, 'Link them')) : null,
    linkPanel, linksPanel, hawkinPanel,
    // Bar speed (version 81): a device's export, and sets waiting under a name or ID we don't know.
    !owner ? null : vbtImportPanel({ post, systems: vbtSystems.data, everyone, athletePicker, onDone: render, preselect: new URLSearchParams(location.hash.split('?')[1] ?? '').get('athlete') }),
    vbtWaiting.data.length || vbtImports.data.length ? vbtWaitingPanel({ waiting: vbtWaiting.data, imports: vbtImports.data, everyone, athletePicker, post, onDone: render }) : null,
    ovrImportPanel({ post, owner, onDone: () => {} }),
    panel('Import a file', { subtitle: 'VALD, Swift, Freelap, Brower, Dashr, Rapsodo, radar guns, our template or any spreadsheet.' }, h('div', null, h('a', { class: 'dp-btn dp-btn--secondary', href: '#/testing/upload' }, 'Upload results'))),
    apiPanel);
}

// Download a file from the API with the coach's session.
async function download(path) {
  const res = await fetch(path, { credentials: 'same-origin' });
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error?.message ?? 'Download failed.'); }
  const name = (res.headers.get('content-disposition') ?? '').match(/filename="([^"]+)"/)?.[1] ?? 'download';
  const url = URL.createObjectURL(await res.blob());
  const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
const toBase64 = (buf) => { let s = ''; const b = new Uint8Array(buf); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };

// Upload results: 1 get a sheet with everyone's athlete ID, 2 upload it (or any export), 3 review sorted by athlete, then save.
// The form's choices are kept while a sheet is fixed and checked again.
let uploadState = null;
let uploadForm = { session: null, date: null, test: '', source: '', paste: '', fileName: null };
const UPLOAD_SOURCES = ['Our sheet', 'Freelap', 'Swift', 'Brower', 'Dashr', 'OVR', 'VALD', 'Jump mat', 'Rapsodo', 'Radar gun', 'Paper sheet', 'Other'];
const MAX_UPLOAD_MB = 10;
async function viewUpload(main) {
  if (deskStop(main, 'Upload results')) return;
  const qs = new URLSearchParams(location.hash.split('?')[1] ?? '');
  if (qs.get('session')) uploadForm.session = qs.get('session');
  const [days, lib, teamList, clientsList, recent, presetList] = await Promise.all([get('/v1/testing-sessions'), get('/v1/tests'), get('/v1/teams'), get('/v1/clients'), get('/v1/uploads'), get('/v1/test-presets')]);
  const presets = presetList.data.filter((p) => p.tests.length);

  // Step 1: template
  const daySel = select([['', 'No testing day'], ...days.data.map((d) => [d.id, `${d.name} (${ymd(d.date)})`])], { value: uploadForm.session ?? '' });
  const teamSel = select([['', 'Choose athletes later'], ...teamList.data.map((c) => [c.id, c.label])]);
  const presetSel = select(presets.length ? presets.map((p) => [p.id, p.name]) : [['', 'No presets yet']], { disabled: !presets.length });
  const tplOpts = h('div', { class: 'form-grid' }, field('Team', teamSel), field('Tests', presetSel, presets.length ? 'From your presets in the Test library.' : 'Add a preset in the Test library, or pick a testing day.'));
  const syncTpl = () => { tplOpts.style.display = daySel.value ? 'none' : ''; };
  daySel.addEventListener('change', syncTpl); syncTpl();
  const tplQuery = () => {
    if (daySel.value) return `session_id=${daySel.value}`;
    const preset = presets.find((p) => p.id === presetSel.value);
    if (!preset) throw new Error('There are no presets yet. Add one in the Test library, or pick a testing day.');
    return `tests=${preset.tests.map((t) => t.key).join(',')}${teamSel.value ? `&contract_id=${teamSel.value}` : `&client_ids=${clientsList.data.filter((c) => c.status !== 'canceled').map((c) => c.id).join(',')}`}`;
  };
  const step1 = panel('1. Get the sheet', { subtitle: 'Every athlete\'s ID is filled in, with a column for each test and attempt. Fill it in on paper, a laptop, or a phone.' },
    field('Testing day', daySel), tplOpts,
    h('div', { class: 'row wrap' }, btn('Download Excel', (e) => busy(e.currentTarget, () => download(`/v1/uploads/template?${tplQuery()}`)), 'secondary'), btn('Download CSV (Google Sheets)', (e) => busy(e.currentTarget, () => download(`/v1/uploads/template?${tplQuery()}&format=csv`)), 'ghost')));

  // Step 2: upload (drag and drop, or choose, or paste)
  const file = h('input', { type: 'file', accept: '.xlsx,.csv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', class: 'dp-input', 'aria-label': 'Choose a file' });
  const fileNote = h('span', { class: 'small muted' }, 'Excel (.xlsx) or CSV, up to 10 MB.');
  const pickFile = (f) => {
    if (!f) return;
    if (f.size > MAX_UPLOAD_MB * 1024 * 1024) { file.value = ''; fileNote.textContent = `${f.name} is over ${MAX_UPLOAD_MB} MB. Split it into smaller sheets.`; fileNote.className = 'small warn-text'; return; }
    fileNote.textContent = `${f.name} (${Math.max(1, Math.round(f.size / 1024))} KB) is ready to check.`; fileNote.className = 'small good-text';
  };
  file.addEventListener('change', () => pickFile(file.files[0]));
  const drop = h('div', { class: 'ts-drop', onDragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, onDragleave: () => drop.classList.remove('over'),
    onDrop: (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) { file.files = e.dataTransfer.files; pickFile(file.files[0]); } } },
    h('span', { class: 'strong' }, 'Drop the file here, or choose it'), file, fileNote);
  const paste = h('textarea', { class: 'dp-input', placeholder: 'Or paste rows straight from Excel or Google Sheets, header row included.', style: 'min-height:90px', 'aria-label': 'Pasted rows' });
  paste.value = uploadForm.paste;
  const source = select([['', 'Where it\'s from…'], ...UPLOAD_SOURCES.map((x) => [x, x])], { value: uploadForm.source, 'aria-label': 'Where it\'s from' });
  const oneTest = select([['', 'It\'s our sheet or has test columns'], ...lib.data.map((t) => [t.key, t.name])], { value: uploadForm.test });
  const upDay = select([['', 'No testing day'], ...days.data.map((d) => [d.id, `${d.name} (${ymd(d.date)})`])], { value: uploadForm.session ?? '' });
  const upDate = input({ type: 'date', value: uploadForm.date ?? bizDate(), max: bizDate() });
  const dateNote = h('span', { class: 'small muted' });
  const syncDate = () => { const d = days.data.find((x) => x.id === upDay.value); upDate.disabled = !!d; if (d) upDate.value = d.date; dateNote.textContent = d ? 'The testing day sets the date.' : ''; };
  upDay.addEventListener('change', syncDate); syncDate();
  const remember = () => { uploadForm = { session: upDay.value || null, date: upDate.disabled ? uploadForm.date : upDate.value, test: oneTest.value, source: source.value, paste: paste.value, fileName: file.files[0]?.name ?? null }; };
  async function doPreview(fromFile = file, fromPaste = paste) {
    remember();
    const body = { session_id: upDay.value || undefined, test: oneTest.value || undefined, date: upDay.value ? undefined : upDate.value || undefined, source: source.value || undefined };
    const f = fromFile?.files?.[0];
    if (f) {
      if (f.size > MAX_UPLOAD_MB * 1024 * 1024) throw new Error(`${f.name} is over ${MAX_UPLOAD_MB} MB. Split it into smaller sheets and upload them one at a time.`);
      body.filename = f.name;
      if (/\.xlsx$/i.test(f.name)) body.xlsx_base64 = toBase64(await f.arrayBuffer());
      else if (/\.xls$/i.test(f.name)) throw new Error('That\'s an old .xls file. In Excel, choose File → Save As → Excel Workbook (.xlsx), then upload it.');
      else body.csv = await f.text();
    } else if (fromPaste?.value.trim()) { body.csv = fromPaste.value; body.filename = 'Pasted rows'; uploadForm.paste = fromPaste.value; }
    else throw new Error('Choose a file or paste your rows.');
    uploadState = { ...(await post('/v1/uploads/preview', body)), filename: body.filename, pasted: !f, confirmed: new Set(), saved: null, filter: 'all', q: '' };
    render();
  }
  const step2 = panel('2. Upload it', { subtitle: 'Every row needs a real Athlete ID and every value has to fit its test. If anything is off, nothing is saved and you\'ll see exactly what to fix.' },
    drop, paste,
    h('div', { class: 'form-grid' }, field('Add to testing day', upDay), h('div', { class: 'stack-tight' }, field('Date for rows without one', upDate), dateNote), field('Where it\'s from', source), field('Device export with one test?', oneTest)),
    h('div', null, btn('Check the sheet', (e) => busy(e.currentTarget, () => doPreview()), 'primary')));

  // Recent uploads, each with Undo.
  let undoing = false;
  const undoUpload = async (b, button) => {
    if (undoing) return;
    const what = [b.created && `${b.created} new ${b.created === 1 ? 'result comes' : 'results come'} out`, b.replaced && `${b.replaced} replaced ${b.replaced === 1 ? 'value goes' : 'values go'} back`, b.waiting && `${b.waiting} waiting ${b.waiting === 1 ? 'result is' : 'results are'} dropped`].filter(Boolean);
    if (!confirm(`Undo ${b.filename ?? 'this upload'}? ${what.length ? `${what.join(', ')}.` : ''} Anything changed or linked since is left alone.`)) return;
    undoing = true; button.disabled = true;
    try { const r = await post(`/v1/uploads/${b.id}/undo`); toast(`Undone: ${r.summary}.`); if (uploadState?.saved?.batch_id === b.id) uploadState = null; render(); }
    catch (e) { toast(e.message, 'warn'); button.disabled = false; }
    finally { undoing = false; }
  };
  const recentPanel = recent.data.length ? panel('Recent uploads', { subtitle: 'Undo takes an upload back out: new results are removed, replaced values go back, and results sent to waiting are dropped.' },
    recent.data.map((b) => h('div', { class: 'list-item small', style: 'flex-wrap:wrap' },
      h('div', { class: 'grow stack-tight', style: 'min-width:220px' }, h('span', { class: 'strong' }, b.filename ?? 'Upload'),
        h('span', { class: 'muted' }, [b.source, b.session_name, b.by_name && `by ${b.by_name}`, ago(b.created_at)].filter(Boolean).join(' · '))),
      h('span', null, [`${b.saved} saved`, b.replaced && `${b.replaced} replaced`, b.unchanged && `${b.unchanged} already saved`, b.waiting && `${b.waiting} to link`, b.prs && `${b.prs} PR${b.prs === 1 ? '' : 's'}`].filter(Boolean).join(' · ')),
      b.undone_at ? h('span', { class: 'dp-badge dp-badge--muted', title: b.undo_summary ?? '' }, `Undone ${ago(b.undone_at).toLowerCase()}`) : btn('Undo', (e) => undoUpload(b, e.currentTarget), 'ghost')))) : null;

  // Step 3: results of the check
  let step3 = null;
  const st = uploadState;
  const problemsCsv = (list) => { const cell = (x) => (/[",\n]/.test(String(x ?? '')) ? `"${String(x).replace(/"/g, '""')}"` : x ?? ''); return ['Row,Column,Athlete ID,What to fix', ...list.map((e) => [e.row, e.column, e.athlete_id, e.message].map(cell).join(','))].join('\r\n'); };
  const saveCsv = (text, name) => { const url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv' })); const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000); };
  const problemList = (list) => h('div', null,
    h('div', { class: 'ts-problems-table', style: 'overflow-x:auto' }, h('table', { class: 'table' },
      h('thead', null, h('tr', null, h('th', null, 'Row'), h('th', null, 'Column'), h('th', null, 'Athlete'), h('th', null, 'What to fix'))),
      h('tbody', null, list.map((e) => h('tr', null, h('td', null, e.row ?? '—'), h('td', null, e.column ?? '—'), h('td', { style: 'font-family:var(--font-mono)' }, e.athlete_id ?? ''), h('td', null, e.message)))))),
    h('div', { class: 'ts-problems-cards stack-tight' }, list.map((e) => h('div', { class: 'list-item small', style: 'flex-direction:column;align-items:flex-start' },
      h('span', { class: 'muted' }, [e.row ? `Row ${e.row}` : null, e.column, e.athlete_id].filter(Boolean).join(' · ') || 'Whole sheet'), h('span', null, e.message)))));
  if (st?.saved) {
    const s = st.saved;
    step3 = panel('Saved', { subtitle: `${s.saved} ${s.saved === 1 ? 'result' : 'results'} saved for ${s.athletes.length} ${s.athletes.length === 1 ? 'athlete' : 'athletes'}${s.replaced ? ` (${s.replaced} replaced an earlier value)` : ''}${s.prs ? `, ${s.prs} new PR${s.prs === 1 ? '' : 's'}` : ''}.${s.already_saved ? ` ${s.already_saved} ${s.already_saved === 1 ? 'was' : 'were'} already saved and left as ${s.already_saved === 1 ? 'it was' : 'they were'}.` : ''}` },
      s.athletes.map((a) => h('a', { class: 'list-item', href: a.client_id ? `#/clients/${a.client_id}` : `#/teams/${a.contract_id}`, style: 'text-decoration:none;color:inherit' },
        h('span', { class: 'grow strong' }, a.name), idChip(a.athlete_id), h('span', { class: 'small muted' }, `${a.results} ${a.results === 1 ? 'result' : 'results'}`), a.prs ? h('span', { class: 'dp-badge dp-badge--good' }, `${a.prs} PR${a.prs === 1 ? '' : 's'}`) : null)),
      h('div', { class: 'row wrap' }, btn('Upload another', () => { uploadState = null; uploadForm.paste = ''; render(); }, 'primary'),
        recent.data.some((b) => b.id === s.batch_id && !b.undone_at) ? btn('Undo this upload', (e) => undoUpload(recent.data.find((b) => b.id === s.batch_id), e.currentTarget), 'ghost') : null,
        st.session?.id ? h('a', { class: 'dp-btn dp-btn--secondary', href: `#/testing/${st.session.id}` }, 'Back to the testing day') : null));
  } else if (st && !st.ok) {
    // Fix in place: pasted rows edit right here; a file is chosen again. The options above are kept.
    const fixPaste = st.pasted ? h('textarea', { class: 'dp-input', wrap: 'off', style: 'min-height:160px;font-family:var(--font-mono);font-size:13px;white-space:pre', 'aria-label': 'Your rows, to fix' }) : null;
    if (fixPaste) fixPaste.value = uploadForm.paste;
    const fixFile = st.pasted ? null : h('input', { type: 'file', accept: '.xlsx,.csv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', class: 'dp-input', 'aria-label': 'Choose the fixed file' });
    step3 = h('section', { class: 'dp-panel stack', style: 'border-color:var(--amber)' },
      h('h2', { class: 'dp-panel-title', style: 'color:var(--amber)' }, 'This sheet can\'t be saved'),
      h('p', null, `Nothing was saved. ${st.error_count} ${st.error_count === 1 ? 'problem needs' : 'problems need'} fixing in ${st.filename ?? 'the sheet'}.`),
      problemList(st.errors), st.error_count > st.errors.length ? h('p', { class: 'small muted' }, `Showing the first ${st.errors.length}.`) : null,
      h('div', { class: 'row wrap' }, btn('Download the problems (CSV)', () => saveCsv(problemsCsv(st.errors), 'problems-to-fix.csv'), 'ghost')),
      h('div', { class: 'dp-label' }, st.pasted ? 'Fix the rows here' : `Fix ${st.filename ?? 'the file'}, save it, and choose it again`),
      fixPaste ?? fixFile,
      h('div', { class: 'row wrap' }, btn('Check again', (e) => busy(e.currentTarget, () => (st.pasted ? doPreview(null, fixPaste) : doPreview(fixFile, null))), 'primary'),
        btn('Start over', () => { uploadState = null; render(); }, 'ghost')));
  } else if (st) {
    const s = st.summary;
    const saveBtn = btn(`Save ${s.results} results`, (e) => busy(e.currentTarget, async () => {
      try { const saved = await post('/v1/uploads/commit', { preview_id: st.preview_id, confirm: [...st.confirmed] }); uploadState = { ...st, saved }; uploadForm.paste = ''; toast(`${saved.saved} ${saved.saved === 1 ? 'result' : 'results'} saved.`); render(); }
      catch (err) { if (!err.details) throw err; uploadState = { ...st, ok: err.code !== 'upload_rejected', errors: err.details, error_count: err.details.length }; if (err.code === 'upload_rejected') render(); else throw err; }
    }), 'primary');
    const write = s.new + s.replaced;
    const syncSave = () => { const left = st.warnings.length - st.confirmed.size; saveBtn.disabled = left > 0 || !write; saveBtn.textContent = left ? `Confirm ${left} more to save` : write ? `Save ${write} ${write === 1 ? 'result' : 'results'} for ${s.athletes} ${s.athletes === 1 ? 'athlete' : 'athletes'}` : 'Nothing new to save'; };
    const confirmPanel = st.warnings.length ? h('div', { class: 'stack', style: 'border:1px solid var(--amber);border-radius:8px;padding:12px' },
      h('strong', { style: 'color:var(--amber)' }, `Confirm ${st.warnings.length === 1 ? 'this value' : `these ${st.warnings.length} values`}`),
      h('p', { class: 'small muted', style: 'margin:0' }, 'They\'re possible but unusual. Tick each one that\'s right. If one is a mistake, fix the sheet and upload it again.'),
      st.warnings.map((w) => { const cb = h('input', { type: 'checkbox', checked: st.confirmed.has(w.key) }); cb.addEventListener('change', () => { cb.checked ? st.confirmed.add(w.key) : st.confirmed.delete(w.key); syncSave(); });
        return h('label', { class: 'row small', style: 'gap:10px;min-height:44px' }, cb, h('span', null, h('span', { class: 'muted' }, `Row ${w.row}, ${w.column}: `), w.message)); })) : null;
    const statusBadge = (r) => (r.status === 'unchanged' ? h('span', { class: 'dp-badge dp-badge--muted' }, 'Already saved')
      : r.status === 'replace' ? h('span', { class: 'dp-badge dp-badge--neutral' }, `Was ${r.was.map((x) => fmtResult(x, r.unit, r.decimals)).join(', ')}`) : h('span', { class: 'dp-badge dp-badge--good' }, 'New'));
    const cards = st.athletes.map((g) => {
      const card = h('details', { class: 'dp-panel', open: g.results.some((r) => r.warning) || st.athletes.length <= 3 },
        h('summary', { class: 'row wrap', style: 'cursor:pointer;gap:12px;min-height:44px;list-style:none' }, h('span', { class: 'strong grow' }, g.name), idChip(g.athlete_id), h('span', { class: 'small muted' }, `${g.results.length} ${g.results.length === 1 ? 'result' : 'results'}`),
          g.results.some((r) => r.pr) ? h('span', { class: 'dp-badge dp-badge--good' }, 'PR') : null, g.results.some((r) => r.warning) ? h('span', { class: 'dp-badge dp-badge--warn' }, 'Confirm') : null),
        g.results.map((r) => h('div', { class: 'list-item small', style: 'flex-wrap:wrap' },
          h('span', { class: 'grow', style: 'min-width:160px' }, `${r.test_name}${r.side ? ` – ${r.side === 'L' ? 'Left' : 'Right'}` : ''}${r.attempt ? ` #${r.attempt}` : ''}`),
          h('span', { class: 'muted' }, ymd(r.date)),
          h('span', { class: 'strong' }, fmtResult(r.value, r.unit, r.decimals)),
          r.entered_unit !== r.unit ? h('span', { class: 'muted' }, `from ${r.entered} ${r.entered_unit}`) : null,
          statusBadge(r),
          r.previous_best != null ? h('span', { class: 'muted' }, `Best before ${fmtResult(r.previous_best, r.unit, r.decimals)}`) : null,
          r.pr ? h('span', { class: 'dp-badge dp-badge--good' }, 'PR') : null,
          r.warning ? h('span', { class: 'dp-badge dp-badge--warn' }, 'Unusual') : null)));
      card.dataset.search = `${g.name} ${g.athlete_id}`.toLowerCase();
      card.dataset.look = String(g.results.some((r) => r.warning || r.status === 'replace'));
      card.dataset.pr = String(g.results.some((r) => r.pr));
      return card;
    });
    // Big sheets: filter to what needs a look, or the PRs, and find an athlete.
    const applyFilter = () => { const q = st.q.trim().toLowerCase(); let shown = 0; cards.forEach((c) => { const ok = (st.filter === 'all' || (st.filter === 'look' && c.dataset.look === 'true') || (st.filter === 'prs' && c.dataset.pr === 'true')) && (!q || c.dataset.search.includes(q)); c.style.display = ok ? '' : 'none'; shown += ok; }); none.style.display = shown ? 'none' : ''; };
    const none = h('p', { class: 'muted small', style: 'display:none' }, 'No athletes match.');
    const filterBtns = [['all', 'All'], ['look', 'Needs a look'], ['prs', 'PRs']].map(([k, label]) => h('button', { type: 'button', class: 'tm-view', 'aria-pressed': String(st.filter === k), onClick: () => { st.filter = k; filterBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(['all', 'look', 'prs'][i] === k))); applyFilter(); } }, label));
    const findA = input({ type: 'search', placeholder: 'Find an athlete', 'aria-label': 'Find an athlete in this sheet', style: 'max-width:260px' });
    findA.addEventListener('input', () => { st.q = findA.value; applyFilter(); });
    const r = st.read;
    const how = r ? h('details', { class: 'small' }, h('summary', { style: 'cursor:pointer;min-height:44px;display:flex;align-items:center' }, 'How the file was read'),
      h('ul', { class: 'stack-tight', style: 'margin:0;padding-left:18px' },
        h('li', null, `${st.pasted ? 'Pasted rows' : st.format === 'xlsx' ? `Excel file ${st.filename ?? ''}` : `CSV file ${st.filename ?? ''}`}, ${st.rows} ${st.rows === 1 ? 'row' : 'rows'}${st.source ? `, from ${st.source}` : ''}.`),
        h('li', null, `Athletes found by the "${r.id_column ?? r.name_column}" column${r.id_column && r.name_column ? `, checked against "${r.name_column}"` : ''}.`),
        h('li', null, r.date_column ? `Dates from "${r.date_column}"${st.session ? `; rows without one use the testing day (${ymd(st.session.date)})` : ''}.` : st.session ? `Every result is dated ${ymd(st.session.date)}, the testing day.` : 'No date column: every result uses the date you chose.'),
        h('li', null, `Test columns: ${r.columns.map((c) => c.header).join(', ')}.`),
        r.ignored.length ? h('li', null, `Left out (empty or not a test): ${r.ignored.join(', ')}.`) : null)) : null;
    const summaryLine = [`${s.results} ${s.results === 1 ? 'result' : 'results'} for ${s.athletes} ${s.athletes === 1 ? 'athlete' : 'athletes'}`, s.new && `${s.new} new`, s.replaced && `${s.replaced} replace an earlier value`, s.unchanged && `${s.unchanged} already saved (left as ${s.unchanged === 1 ? 'it is' : 'they are'})`, s.prs && `${s.prs} PR${s.prs === 1 ? '' : 's'}`].filter(Boolean).join(', ');
    step3 = panel('3. Every row checks out', { subtitle: `${summaryLine}. Each result is matched by Athlete ID, and saving adds them all at once.${st.session ? ` Added to ${st.session.name}.` : ''}` },
      how, confirmPanel,
      st.athletes.length > 6 ? h('div', { class: 'row wrap', style: 'gap:8px' }, h('div', { class: 'row wrap tm-views' }, filterBtns), findA) : null,
      cards, none, h('div', { class: 'row wrap' }, saveBtn, btn('Start over', () => { uploadState = null; render(); }, 'ghost')));
    syncSave(); applyFilter();
  }

  fill(main, header('Upload results', 'All or nothing: a sheet is saved only when every row matches a real Athlete ID and every value fits its test.', h('a', { class: 'dp-btn dp-btn--secondary', href: '#/testing' }, 'Testing')),
    step3 ?? h('div', { class: 'grid grid-2' }, step1, step2), recentPanel);
}

boot();

// ---------- Parent requests and one profile per athlete (owner) ----------
// Membership requests from the parent portal: the owner makes the change on the client page, then marks it done (or
// declines), and the parent is emailed. Nothing about billing changes by itself.
const REQUEST_WORDS = { switch: 'Switch plans', pause: 'Pause', cancel: 'Cancel' };
function requestLine(r) {
  return `${REQUEST_WORDS[r.kind] ?? r.kind}${r.kind === 'switch' && r.plan_name ? ` to ${r.plan_name}` : ''} · asked by ${r.guardian_name ?? 'a parent'} ${date(r.created_at)}`;
}
function resolveRequest(r, done) {
  const note = prompt(done ? 'Mark done. A note for the parent (optional):' : 'Decline. A note for the parent (optional):', '');
  if (note === null) return;
  return post(`/v1/membership-requests/${r.id}/resolve`, { status: done ? 'done' : 'declined', note: note || undefined }).then(() => { toast(done ? 'Marked done. The parent was emailed.' : 'Declined. The parent was emailed.'); render(); }).catch((e) => toast(e.message, 'warn'));
}
// Merge `fromId` into `keepId` after showing what happens.
async function mergeDialog(keepId, fromId) {
  const p = await get(`/v1/clients/${keepId}/merge-preview?from=${encodeURIComponent(fromId)}`);
  const d = document.getElementById('dialog');
  const side = (x, label) => h('div', { class: 'dp-panel stack-tight' }, h('span', { class: 'dp-label', style: 'margin:0' }, label), h('strong', null, x.name), h('span', { class: 'small muted' }, [x.athlete_id, x.birth_date ? `born ${x.birth_date}` : 'no birthday', x.family_name ?? 'no family', x.membership ?? 'no membership'].join(' · ')),
    h('span', { class: 'small muted' }, `${x.results} results · ${x.bookings} bookings · ${x.teams} teams · ${x.notes} notes`));
  fill(d, h('div', { class: 'stack' }, h('h2', { class: 'dp-panel-title' }, 'Merge two profiles'),
    h('div', { class: 'grid grid-2' }, side(p.keep, 'Keep this profile'), side(p.from, 'Move everything from this one')),
    p.problems.length ? h('div', { class: 'test-banner' }, p.problems.join(' ')) : h('p', { class: 'small' }, `Results, bookings, attendance, payments, notes, teams and device links move to ${p.keep.name} (${p.keep.athlete_id}). ${p.from.athlete_id} keeps finding them. The other profile is removed. This can't be undone and is written to the activity log.`),
    h('div', { class: 'row wrap', style: 'justify-content:flex-end' },
      p.problems.length ? null : btn('Merge', (e) => busy(e.currentTarget, async () => { await post(`/v1/clients/${keepId}/merge`, { from: fromId, confirm: true }); d.close(); toast('Merged into one profile.'); location.hash = `#/clients/${keepId}`; render(); }), 'primary'),
      btn('Close', () => d.close(), 'ghost'))));
  d.showModal();
}
function profilePanels(c, reqs, claims) {
  const open = reqs.filter((r) => r.status === 'open'), past = reqs.filter((r) => r.status !== 'open').slice(0, 3);
  const reqPanel = reqs.length ? panel('Requests from parents', { subtitle: 'Make the change above, then mark it done. The parent is emailed either way.' },
    open.map((r) => h('div', { class: 'list-item', style: 'flex-wrap:wrap' }, h('div', { class: 'grow stack-tight' }, h('span', { class: 'strong' }, requestLine(r)), r.note ? h('span', { class: 'small muted', style: 'white-space:pre-wrap' }, `"${r.note}"`) : null),
      btn('Mark done', () => resolveRequest(r, true), 'outline'), btn('Decline', () => resolveRequest(r, false), 'ghost'))),
    past.map((r) => h('div', { class: 'list-item' }, h('span', { class: 'grow small muted' }, `${requestLine(r)} · ${r.status}${r.resolved_by ? ` by ${r.resolved_by}` : ''}${r.resolution_note ? `: ${r.resolution_note}` : ''}`)))) : null;
  const mine = claims.filter((k) => k.claimed_client_id === c.id || k.new_client_id === c.id);
  const search = h('input', { class: 'dp-input', placeholder: 'Name or Athlete ID of the other profile', 'aria-label': 'Find the other profile' });
  const results = h('div');
  search.addEventListener('input', debounce(async () => {
    const q = search.value.trim();
    if (q.length < 2) return fill(results);
    const { data } = await get(`/v1/clients?q=${encodeURIComponent(q)}&archived=all`);
    fill(results, data.filter((x) => x.id !== c.id).slice(0, 6).map((x) => h('div', { class: 'list-item' }, h('span', { class: 'grow' }, `${x.name} · ${x.athlete_id}${x.family?.name ? ` · ${x.family.name}` : ''}`), btn('Check', () => mergeDialog(c.id, x.id).catch((e) => toast(e.message, 'warn')), 'outline'))));
  }, 250));
  const mergePanel = panel('Same athlete, two profiles?', { subtitle: `Merge the other profile into ${c.name.split(' ')[0]}'s. Everything moves here, and the other Athlete ID keeps working.` },
    mine.map((k) => {
      const other = k.claimed_client_id === c.id ? { id: k.new_client_id, name: k.new_name, athlete_id: k.new_athlete_id } : { id: k.claimed_client_id, name: k.claimed_name, athlete_id: k.claimed_athlete_id };
      return h('div', { class: 'test-banner stack-tight' }, h('span', null, `${k.guardian_name ?? 'A parent'} gave ${k.athlete_id} when adding ${k.new_name ?? 'an athlete'} (${{ birthday: 'different birthday, same year', name: 'different name', no_birthday: 'no birthday on file to check', birth_year: 'different birth year', in_family: 'profile already in a family', archived: 'profile archived' }[k.reason] ?? 'no match'}).`),
        h('div', { class: 'row wrap' }, other.id ? btn(`Check merging ${other.name}`, () => mergeDialog(k.claimed_client_id, k.new_client_id).catch((e) => toast(e.message, 'warn')), 'outline') : null,
          btn('Not the same athlete', () => post(`/v1/profile-claims/${k.id}/dismiss`).then(() => { toast('Dismissed.'); render(); }), 'ghost')));
    }), search, results);
  return [reqPanel, mergePanel];
}
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
// Today (owner): open parent requests and profile checks, each linking to the client page.
async function parentRequestsPanel() {
  const [reqs, claims] = await Promise.all([get('/v1/membership-requests').catch(() => ({ data: [] })), get('/v1/profile-claims').catch(() => ({ data: [] }))]);
  if (!reqs.data.length && !claims.data.length) return null;
  return panel(`From parents (${reqs.data.length + claims.data.length})`, { subtitle: 'Membership requests to answer, and athletes who may have two profiles.' },
    reqs.data.map((r) => h('div', { class: 'list-item' }, h('div', { class: 'grow stack-tight' }, h('a', { href: `#/clients/${r.client_id}`, class: 'strong', style: 'color:var(--steel)' }, r.client_name), h('span', { class: 'small muted' }, requestLine(r))))),
    claims.data.map((k) => h('div', { class: 'list-item' }, h('div', { class: 'grow stack-tight' }, h('a', { href: `#/clients/${k.claimed_client_id}`, class: 'strong', style: 'color:var(--steel)' }, `${k.claimed_name} (${k.claimed_athlete_id})`),
      h('span', { class: 'small muted' }, `${k.guardian_name ?? 'A parent'} gave this Athlete ID when adding ${k.new_name ?? 'an athlete'}. Check and merge.`)))));
}
