import { h, btn, toast } from './ui.js';

// Report and Block on what other athletes and parents write (Apple 1.2): a small ⋯ button beside a feed comment or a
// board message. send(path, body) posts to the caller's base: '/app/api' in the app, the portal's own api in /client.
// Report hides it for everyone at once and tells the owners; Block hides everything that person writes from you.
export function moderateButton(send, kind, item, onDone) {
  const b = btn('⋯', async (e) => {
    e.preventDefault();
    const choice = window.prompt(`Type 1 to report this message from ${item.author_name} (it is hidden and the coaches look at it), or 2 to block ${item.author_name} (you won't see what they write).`, '');
    if (choice == null) return;
    const pick = String(choice).trim();
    try {
      if (pick === '1') {
        const reason = window.prompt('What is wrong with it? (optional)', '') ?? '';
        await send('/reports', { kind, id: item.id, reason: reason.trim() });
        toast('Reported. It is hidden now and the coaches will look at it.');
      } else if (pick === '2') {
        await send('/blocks', { kind, id: item.id });
        toast(`${item.author_name} is blocked. Unblock them from Profile, Blocked people.`);
      } else return;
      onDone?.();
    } catch (x) { toast(x.message, 'warn'); }
  }, 'ghost', { style: 'min-height:32px;padding:0 8px', 'aria-label': `Report or block ${item.author_name}`, title: 'Report or block' });
  return b;
}

// Profile: the people this person blocked, each with Unblock.
export function blockedPeople(get, del) {
  const box = h('div', { class: 'stack-tight' }, h('p', { class: 'small muted', style: 'margin:0' }, 'Loading…'));
  const load = async () => {
    try {
      const r = await get('/blocks');
      box.replaceChildren(...(r.data.length ? r.data.map((x) => h('div', { class: 'row', style: 'justify-content:space-between' }, h('span', {}, x.name),
        btn('Unblock', async () => { try { await del(`/blocks/${x.id}`); await load(); } catch (e) { toast(e.message, 'warn'); } }, 'ghost'))) : [h('p', { class: 'small muted', style: 'margin:0' }, 'Nobody. Use ⋯ beside a comment or message to report it or block who wrote it.')]));
    } catch (e) { box.replaceChildren(h('p', { class: 'small muted', style: 'margin:0' }, e.message)); }
  };
  load();
  return box;
}
