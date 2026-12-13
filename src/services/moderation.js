// Reporting and blocking (Apple App Store guideline 1.2: an app where people post must let anyone report offensive
// content and block abusive users, and the business must act on reports quickly). What people post here: comments on the
// team feed (athletes and parents) and messages on a group's board (athletes, and parents writing for them).
// A report hides the item for everyone but staff at once (hidden_by says it was reported) and emails the owners and the
// group's coach; a coach shows it again with the usual Show button or leaves it hidden. A block hides everything the
// blocked person writes from the person who blocked them, in the feed and on every board. Staff can't be blocked or
// reported here: they are the business, and families reach the owner for that.
import { newId, v, notFound, badRequest } from '../util.js';
import { sendEmail } from './mail.js';
import { getSetting } from './families.js';
import { emit } from './events.js';
import * as feed from './feed.js';
import * as groups from './groups.js';

export const KINDS = ['feed_comment', 'group_message'];
const REPORTED_BY = 'Reported by a member';

// The key that stands for whoever wrote a row: a feed comment by an athlete or a parent, or a board message (written by
// an athlete or by a parent for that athlete, both kept under the athlete).
export const authorKey = (row) => (row.guardian_id ? `guardian:${row.guardian_id}` : row.client_id ? `client:${row.client_id}` : null);

export function blockedSet(ctx, blockerKey) {
  if (!blockerKey || blockerKey.startsWith('user:')) return null;
  const rows = ctx.db.all('SELECT blocked FROM user_blocks WHERE blocker = ?', blockerKey);
  return rows.length ? new Set(rows.map((x) => x.blocked)) : null;
}

// who: { client } (the app: the athlete, or a parent looking through the family frame) or { guardian } (the family account).
const whoKey = (who) => (who.guardian ? `guardian:${who.guardian.id}` : `client:${who.client.id}`);

// The row and whether this person may see it. Answers the same "not found" for a row that doesn't exist and one they can't see.
function itemFor(ctx, kind, id, who) {
  const k = v.oneOf(kind, 'kind', KINDS);
  if (k === 'feed_comment') {
    const c = ctx.db.get('SELECT * FROM feed_comments WHERE id = ?', id);
    if (!c || c.hidden_at) throw notFound('Comment');
    try { feed.reach(ctx, c.post_id, who.guardian ? { guardian_id: who.guardian.id, family_id: who.guardian.family_id } : { client_id: who.client.id }); } catch { throw notFound('Comment'); }
    return { kind: k, row: c, author: c.by_kind === 'staff' ? null : authorKey(c), name: c.author_name, where: 'the team feed', link: '/#/today' };
  }
  const m = ctx.db.get('SELECT * FROM group_messages WHERE id = ?', id);
  if (!m || m.hidden_at) throw notFound('Message');
  const clientIds = who.guardian ? ctx.db.all('SELECT id FROM clients WHERE family_id = ?', who.guardian.family_id).map((x) => x.id) : [who.client.id];
  if (!clientIds.some((cid) => groups.isMember(ctx, m.group_id, cid))) throw notFound('Message');
  const g = ctx.db.get('SELECT name, coach_id FROM groups WHERE id = ?', m.group_id);
  return { kind: k, row: m, author: m.author_kind === 'staff' ? null : `client:${m.client_id}`, name: m.author_name, where: `${g?.name ?? 'a group'}'s board`, link: `/#/teams/groups/${m.group_id}`, coach_id: g?.coach_id ?? null };
}
const isOwn = (item, who) => item.author && (item.author === whoKey(who) || (who.client && item.author === `client:${who.client.id}`));

export function report(ctx, body = {}, who) {
  const item = itemFor(ctx, body.kind, v.str(body.id, 'id', { max: 80 }), who);
  if (!item.author) throw badRequest('A coach\'s words can\'t be reported here. Tell the owner instead.');
  if (isOwn(item, who)) throw badRequest('That is your own. Take it back instead.');
  const reason = body.reason == null || body.reason === '' ? null : v.str(body.reason, 'reason', { max: 300 });
  const table = item.kind === 'feed_comment' ? 'feed_comments' : 'group_messages';
  const now = ctx.now();
  ctx.db.run(`UPDATE ${table} SET hidden_at = ?, hidden_by = ? WHERE id = ? AND hidden_at IS NULL`, now, reason ? `${REPORTED_BY}: ${reason}`.slice(0, 200) : REPORTED_BY, item.row.id);
  ctx.db.run('INSERT INTO content_reports (id, kind, item_id, reporter_client_id, reporter_guardian_id, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    newId('rp'), item.kind, item.row.id, who.guardian ? null : who.client.id, who.guardian ? who.guardian.id : null, reason, now);
  emit(ctx, 'content.reported', { kind: item.kind, item_id: item.row.id, author_name: item.name });
  const to = new Set(ctx.db.all(`SELECT email FROM users WHERE role = 'owner' AND active = 1`).map((u) => u.email));
  if (item.coach_id) { const c = ctx.db.get('SELECT email FROM users WHERE id = ? AND active = 1', item.coach_id); if (c) to.add(c.email); }
  const text = `Someone reported a message from ${item.name} on ${item.where}, so it is hidden from athletes and families now.\n\n"${String(item.row.body).slice(0, 500)}"\n\n${reason ? `Their reason: ${reason}\n\n` : ''}Look at it here and press Show if it is fine, or leave it hidden: ${ctx.publicUrl ?? ''}${item.link}\n\nApple expects a report to be looked at within a day.\n\n${getSetting(ctx, 'business_name')}`;
  for (const email of to) sendEmail(ctx, { to: email, subject: `Reported on ${item.where}: a message from ${item.name}`, text }).catch(() => {});
  return { reported: true, hidden: true };
}

export function block(ctx, body = {}, who) {
  const item = itemFor(ctx, body.kind, v.str(body.id, 'id', { max: 80 }), who);
  if (!item.author) throw badRequest('A coach can\'t be blocked. Tell the owner instead.');
  if (isOwn(item, who)) throw badRequest('That is your own.');
  const key = whoKey(who);
  ctx.db.run('INSERT OR IGNORE INTO user_blocks (id, blocker, blocked, blocker_client_id, blocker_guardian_id, blocked_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    newId('bk'), key, item.author, who.guardian ? null : who.client.id, who.guardian ? who.guardian.id : null, String(item.name).slice(0, 80), ctx.now());
  return { blocked: true, name: item.name };
}

export function listBlocks(ctx, who) {
  return { data: ctx.db.all('SELECT id, blocked_name AS name, created_at FROM user_blocks WHERE blocker = ? ORDER BY created_at DESC', whoKey(who)) };
}
export function unblock(ctx, id, who) {
  const r = ctx.db.run('DELETE FROM user_blocks WHERE id = ? AND blocker = ?', id, whoKey(who));
  if (!r.changes) throw notFound('Block');
  return { blocked: false };
}
