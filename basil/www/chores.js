/* Basil Web: Chores, a page past the tabs (More on phones, the side menu on wider screens).
 * Grocy's chores by when they're due, marked done (with undo), skipped, done at another time or rescheduled,
 * and added or edited with their schedule, whose turn it is, and a product used up each time.
 * Loaded after app.js (the shared core, Basil) and stock.js. */
(function (B)
{
	'use strict';
	const { C, S, links, U, flag, get, post, put, del, esc, $, nf, icon, thumb, parseDay, today, daysUntil, fmtDay,
		topbar, renderView, renderNav, openSheet, closeSheet, toast, actions, confirmDialog, dialog, dateDialog, prefs, setPref } = B;

	const NEVER = '2999';
	const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
	const dayShort = (d) => new Date(2024, 0, 1 + DAYS.indexOf(d)).toLocaleDateString(C.locale, { weekday: 'short' });

	// ---------------------------------------------------------------- loading

	S.data.chores = S.data.chores || [];
	S.data.choreDefs = S.data.choreDefs || [];
	S.data.users = S.data.users || null;

	// What's due is light and feeds the side menu's count, so it loads with every sync
	async function loadChores()
	{
		const [current, defs] = await Promise.all([get('/chores'), get('/objects/chores')]);
		S.data.chores = current;
		S.data.choreDefs = defs;
		// Listing users needs Grocy's user admin permission (and Basil Server's admin before 0.8.24); without
		// it, assignment shows names Grocy sends with each chore. A refusal isn't kept, so the next load asks again
		if (S.data.users === null) S.data.users = await get('/users').catch(() => null);
		if (C.userId == null) C.userId = await get('/user').then((u) => (Array.isArray(u) ? u[0] : u).id).catch(() => null);
	}
	B.loaders.push(() => (flag('CHORES') ? loadChores().catch(() => {}) : Promise.resolve()));

	const defOf = (id) => S.data.choreDefs.find((d) => d.id == id);
	const currentOf = (id) => S.data.chores.find((c) => c.chore_id == id);
	// A person by first name; two with the same first name add their last initial (Sam K.), and the full
	// last name if that's the same too. No first name: Grocy's display name, or the username.
	function userName(u)
	{
		if (!u) return '';
		const first = String(u.first_name || '').trim();
		if (!first) return u.display_name || [u.first_name, u.last_name].filter(Boolean).join(' ') || u.username || '';
		const last = String(u.last_name || '').trim();
		const same = (S.data.users || []).filter((o) => o.id != u.id && String(o.first_name || '').trim().toLowerCase() === first.toLowerCase());
		if (!same.length || !last) return first;
		const initial = last[0].toUpperCase();
		return same.some((o) => String(o.last_name || '').trim().charAt(0).toUpperCase() === initial) ? `${first} ${last}` : `${first} ${initial}.`;
	}
	B.userName = userName;  // People fields name them the same way (entities.js)
	const userById = (id) => (S.data.users || []).find((u) => u.id == id);
	const soonDays = () => parseInt(C.userSettings.chores_due_soon_days || 5, 10);

	// ---------------------------------------------------------------- when

	const asDate = (s) => new Date(String(s).replace(' ', 'T'));
	const scheduled = (c) => !!c.next_estimated_execution_time && !String(c.next_estimated_execution_time).startsWith(NEVER);
	const timeText = (d) => d.toLocaleTimeString(C.locale, { hour: 'numeric', minute: '2-digit' });

	// A pause (Basil Server's chore_pause): chores_current gives paused_from and paused_until while it hasn't
	// ended, and is_paused while it's on. What falls in it is due after it instead.
	const paused = (c) => !!c && c.is_paused == 1;
	const pauseDay = (s) => parseDay(s).toLocaleDateString(C.locale, { month: 'short', day: 'numeric' });
	function pauseText(c)
	{
		if (!c || !c.paused_until) return '';
		if (paused(c)) return `Paused until ${pauseDay(c.paused_until)}`;
		return `Pausing ${pauseDay(c.paused_from)} to ${pauseDay(c.paused_until)}`;
	}

	// A reschedule (Grocy's): the next time only is on another day, someone else's turn, or both.
	// chores_current gives is_rescheduled and is_reassigned while it lasts; doing or skipping it ends it.
	function onceText(c)
	{
		if (!c) return '';
		const moved = c.is_rescheduled == 1 && scheduled(c) ? `Moved to ${asDate(c.next_estimated_execution_time).toLocaleDateString(C.locale, { weekday: 'short', month: 'short', day: 'numeric' })}` : '';
		const who = c.is_reassigned == 1 && turnOf(c) ? (mine(c) ? 'Your turn' : `${turnOf(c)}’s turn`) : '';
		return [moved, who].filter(Boolean).join(' · ');
	}

	// When a chore is next due, as words and how urgent: red past due, warn today and soon
	function dueOf(c)
	{
		// Done (or skipped) offline: the server gives its next time once it has it (offline.js)
		if (c._waiting) return { level: 'none', label: 'Done · sends when you’re back online', rank: 4, waiting: true };
		if (!scheduled(c)) return { level: 'none', label: 'No schedule', rank: 4 };
		const at = asDate(c.next_estimated_execution_time);
		const days = daysUntil(c.next_estimated_execution_time);
		const dateOnly = c.track_date_only == 1 || /00:00:00$/.test(c.next_estimated_execution_time);
		if (days < 0) return { level: 'red', label: days === -1 ? 'Due yesterday' : `${-days} days overdue`, rank: 0, days };
		if (days === 0)
		{
			if (!dateOnly && at < new Date()) return { level: 'red', label: `Overdue since ${timeText(at)}`, rank: 0, days };
			return { level: 'warn', label: dateOnly ? 'Due today' : `Due today at ${timeText(at)}`, rank: 1, days };
		}
		const label = days === 1 ? 'Due tomorrow' : days < 7 ? `Due ${at.toLocaleDateString(C.locale, { weekday: 'long' })}` : `Due ${fmtDay(at)}`;
		return { level: days <= soonDays() ? 'warn' : 'ok', label: label + (dateOnly ? '' : ` at ${timeText(at)}`), rank: days <= soonDays() ? 2 : 3, days };
	}

	function scheduleText(d)
	{
		if (!d) return '';
		const n = parseInt(d.period_interval, 10) || 1;
		const every = (one, many) => (n === 1 ? `Every ${one}` : `Every ${n} ${many}`);
		switch (d.period_type)
		{
			case 'hourly': return every('hour', 'hours');
			case 'daily': return every('day', 'days');
			case 'weekly':
			{
				const on = String(d.period_config || '').split(',').filter((x) => DAYS.includes(x));
				return every('week', 'weeks') + (on.length ? ' on ' + on.map(dayShort).join(', ') : '');
			}
			case 'monthly': return every('month', 'months') + (d.period_days ? ` on the ${ordinal(d.period_days)}` : '');
			case 'yearly': return every('year', 'years');
			case 'adaptive': return 'As often as it’s usually done';
			default: return 'No schedule';
		}
	}

	function ordinal(n)
	{
		n = parseInt(n, 10);
		const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
		return n + (s[(v - 20) % 10] || s[v] || s[0]);
	}

	function agoText(s)
	{
		if (!s) return 'Never done';
		const d = -daysUntil(s);
		return d <= 0 ? 'Done today' : d === 1 ? 'Done yesterday' : d < 30 ? `Done ${d} days ago` : `Done ${fmtDay(asDate(s))}`;
	}

	const turnOf = (c) => c.next_execution_assigned_user ? userName(c.next_execution_assigned_user) : userName(userById(c.next_execution_assigned_to_user_id));
	const mine = (c) => C.userId != null && c.next_execution_assigned_to_user_id == C.userId;

	// What a chore lists in its description, one "• Name (detail)" line each (an automation can keep these up
	// to date, e.g. which batteries to replace): the first item and how many more
	function listedText(d)
	{
		if (!d || !d.description) return '';
		const items = B.htmlToText(d.description).split('\n').map((l) => l.trim()).filter((l) => l.startsWith('•')).map((l) => l.replace(/^•\s*/, '')).filter(Boolean);
		return items.length ? items[0] + (items.length > 1 ? ` +${items.length - 1}` : '') : '';
	}

	// Where a chore stands, as a chore board shows it: late (due an earlier day), due today with its time
	// gone by, due today, or coming up. Tags give the time, "Today" for day-only chores, or the weekday.
	function stateOf(c)
	{
		if (c._waiting || !scheduled(c)) return null;
		const at = asDate(c.next_estimated_execution_time);
		const days = daysUntil(c.next_estimated_execution_time);
		const dateOnly = c.track_date_only == 1 || /00:00:00$/.test(c.next_estimated_execution_time);
		if (days < 0) return { rank: 0, cls: 'red', tag: 'Late', days };
		if (days === 0)
		{
			const when = dateOnly ? 'Today' : timeText(at);
			return !dateOnly && at < new Date() ? { rank: 1, cls: 'amber', tag: when, days } : { rank: 2, cls: 'green', tag: when, days };
		}
		return { rank: 3, cls: '', tag: days === 1 ? 'Tomorrow' : days < 7 ? at.toLocaleDateString(C.locale, { weekday: 'short' }) : fmtDay(at), days };
	}

	// Due now: overdue and due today, for the side menu
	const dueNow = () => S.data.chores.filter((c) => { const d = defOf(c.chore_id); return (!d || d.active != 0) && dueOf(c).rank <= 1; }).length;

	// ---------------------------------------------------------------- the page

	const GROUPS = [
		{ rank: 0, label: 'Overdue', icon: 'alert' },
		{ rank: 1, label: 'Today', icon: 'clock' },
		{ rank: 2, label: 'Due soon', icon: 'calendar' },
		{ rank: 3, label: 'Later', icon: 'calendar' },
		{ rank: 4, label: 'Whenever', icon: 'home' }
	];

	function renderChores(v)
	{
		const all = S.data.chores.filter((c) => { const d = defOf(c.chore_id); return !d || d.active != 0; });
		const assigned = all.some((c) => c.next_execution_assigned_to_user_id);
		const byPerson = assigned && prefs.choresView === 'person';
		const onlyMine = !!S.ui.choresMine && assigned;
		const shown = (onlyMine ? all.filter(mine) : all).map((c) => ({ c, due: dueOf(c) }))
			.sort((a, b) => a.due.rank - b.due.rank || String(a.c.next_estimated_execution_time).localeCompare(String(b.c.next_estimated_execution_time)) || a.c.chore_name.localeCompare(b.c.chore_name));
		v.innerHTML = `
			${topbar('Chores', links() ? `<a class="icon-btn" href="${U('/choresoverview')}" title="Chores in Grocy">${icon('external')}</a>` : '')}
			${assigned ? `<div class="chore-filters">
				<div class="seg chore-views" role="group" aria-label="Show chores"><button type="button" class="${byPerson ? '' : 'on'}" data-act="chores-view" data-v="when" aria-pressed="${!byPerson}">By when</button><button type="button" class="${byPerson ? 'on' : ''}" data-act="chores-view" data-v="person" aria-pressed="${byPerson}">By person</button></div>
				<div class="seg chore-views" role="group" aria-label="Whose chores"><button type="button" class="${onlyMine ? '' : 'on'}" data-act="chores-mine" data-id="" aria-pressed="${!onlyMine}">Everyone’s</button><button type="button" class="${onlyMine ? 'on' : ''}" data-act="chores-mine" data-id="1" aria-pressed="${onlyMine}">My turn</button></div>
			</div>` : ''}
			<button class="fab" data-act="chore-edit" data-id="" title="Add chore" aria-label="Add chore">${icon('plus')}</button>
			${byPerson ? renderByPerson(all, onlyMine) : shown.length ? GROUPS.map((g) =>
			{
				const rows = shown.filter((x) => x.due.rank === g.rank);
				if (!rows.length) return '';
				return `<div class="section-label">${esc(g.label)} <span class="n">${rows.length}</span></div><div class="grid" style="margin-bottom:18px">${rows.map(choreCard).join('')}</div>`;
			}).join('')
			: all.length ? `<div class="empty">${icon('checkCircle')}<b>Nothing is your turn</b><div>Everyone’s chores are under Everyone’s.</div></div>`
			: `<div class="empty">${icon('home')}<b>No chores yet</b><div>Add the jobs that come round again, like watering plants or changing the bed, and Basil shows when each is due.</div></div>`}`;
	}

	// By person: everyone who takes turns at something, each with what's late, due today and coming up
	// (within the due-soon days). Chores nobody is assigned to come last, below their own divider and in a
	// tinted card with a group icon, so they read as a shared pool rather than as one more person
	function renderByPerson(all, onlyMine)
	{
		const ids = new Set(all.filter((c) => c.next_execution_assigned_to_user_id).map((c) => String(c.next_execution_assigned_to_user_id)));
		for (const d of S.data.choreDefs)
			if (d.active != 0 && d.assignment_type && d.assignment_type !== 'no-assignment')
				String(d.assignment_config || '').split(',').map((x) => x.trim()).filter(Boolean).forEach((x) => ids.add(x));
		const people = (S.data.users || []).filter((u) => ids.has(String(u.id)));
		// Without the user list (it needs Grocy's user admin permission), the names Grocy sends with each chore
		for (const c of all)
			if (c.next_execution_assigned_user && !people.some((u) => u.id == c.next_execution_assigned_to_user_id)) people.push(c.next_execution_assigned_user);
		const cols = people.map((u) => ({ id: u.id, name: userName(u), me: C.userId != null && u.id == C.userId, chores: all.filter((c) => c.next_execution_assigned_to_user_id == u.id) }));
		// My turn: just your own card
		if (onlyMine)
		{
			const me = cols.find((x) => x.me);
			return me ? `<div class="grid chore-people">${personCard(me)}</div>`
				: `<div class="empty">${icon('checkCircle')}<b>Nothing is your turn</b><div>Everyone’s chores are under Everyone’s.</div></div>`;
		}
		const anyone = all.filter((c) => !c.next_execution_assigned_to_user_id);
		const shared = anyone.length ? `${cols.length ? '<div class="section-label chore-shared">Shared · anyone can do these</div>' : ''}${personCard({ id: null, name: 'Anyone', chores: anyone })}` : '';
		return `<div class="grid chore-people">${cols.map(personCard).join('')}${shared}</div>`;
	}

	function personCard(col)
	{
		const rows = col.chores.map((c) => ({ c, st: stateOf(c) })).filter((x) => x.st && x.st.days <= soonDays())
			.sort((a, b) => a.st.rank - b.st.rank || String(a.c.next_estimated_execution_time).localeCompare(String(b.c.next_estimated_execution_time)) || a.c.chore_name.localeCompare(b.c.chore_name));
		const late = rows.filter((x) => x.st.rank === 0).length;
		const now = rows.filter((x) => x.st.rank <= 2).length;
		const more = col.chores.length - rows.length;
		const status = late ? 'late' : now ? 'today' : 'clear';
		return `
			<section class="card chore-person ${status}${col.id == null ? ' anyone' : ''}">
				<header>
					<span class="avatar">${col.id == null ? icon('people', 'tiny') : esc(col.name.slice(0, 1).toUpperCase())}</span>
					<b>${esc(col.name)}${col.me ? ' <small>(you)</small>' : ''}${col.id == null ? '<small>Whoever gets to it first</small>' : ''}</b>
					<span class="status">${late ? `${late} late` : now ? `${now} today` : ''}</span>
				</header>
				${now ? '' : `<div class="chore-row all-done"><span class="mark">${icon('check', 'tiny')}</span><span class="what"><b>All done!</b></span></div>`}
				${rows.map(choreRow).join('')}
				${more ? `<button class="chore-more" data-act="chores-view" data-v="when">+${more} more not due yet</button>` : ''}
			</section>`;
	}

	function choreRow({ c, st })
	{
		const d = defOf(c.chore_id);
		const items = listedText(d);
		return `
			<div class="chore-row" data-act="chore" data-id="${c.chore_id}" role="button">
				<button class="check ${c._waiting && !c._skipped ? 'on' : ''}" data-act="chore-done" data-id="${c.chore_id}" ${mine(c) ? 'data-mine' : ''} aria-label="Done" title="Mark done">${icon('check')}</button>
				<span class="what"><b>${esc(c.chore_name || (d && d.name) || 'Chore')}</b>${items ? `<small>${esc(items)}</small>` : ''}</span>
				<span class="tag ${paused(c) ? '' : st.cls}">${paused(c) ? icon('pause', 'tiny') + 'Paused' : esc(st.tag)}</span>
			</div>`;
	}

	function choreCard({ c, due })
	{
		const d = defOf(c.chore_id);
		const turn = turnOf(c);
		const items = listedText(d);
		return `
			<div class="card shop-item chore-card ${due.rank === 0 ? 'bad' : ''}" data-act="chore" data-id="${c.chore_id}" role="button">
				<button class="check ${c._waiting && !c._skipped ? 'on' : ''}" data-act="chore-done" data-id="${c.chore_id}" ${mine(c) ? 'data-mine' : ''} aria-label="Done" title="Mark done">${icon('check')}</button>
				<div class="body">
					<div class="title">${esc(c.chore_name || (d && d.name) || 'Chore')}</div>
					${items ? `<div class="meta listed">${esc(items)}</div>` : ''}
					<div class="meta">${esc([scheduleText(d), agoText(c.last_tracked_time)].filter(Boolean).join(' • '))}</div>
					${paused(c) ? `<span class="tag">${icon('pause', 'tiny')}${esc(pauseText(c))}</span>`
						: `<span class="tag ${due.level === 'red' ? 'red' : due.level === 'warn' ? 'amber' : ''}">${esc(due.label)}</span>`}
					${turn ? `<span class="tag ${mine(c) ? 'green' : ''}">${icon('user', 'tiny')}${esc(mine(c) ? 'Your turn' : turn + '’s turn')}</span>` : ''}
				</div>
			</div>`;
	}

	// ---------------------------------------------------------------- one chore

	async function openChore(id)
	{
		const d = defOf(id);
		const c = currentOf(id);
		if (!d && !c) return;
		const sheet = openSheet(`<div class="grab"></div><h2>${esc((d || {}).name || c.chore_name)}</h2><div class="skeleton"></div>`);
		sheet.classList.add('chore-sheet');
		sheet.dataset.chore = id;
		await fillChore(sheet, id);
	}

	async function fillChore(sheet, id)
	{
		let details = {}, log = [];
		try
		{
			[details, log] = await Promise.all([
				get(`/chores/${id}`),
				get(`/objects/chores_log?query[]=chore_id=${id}&query[]=undone=0&order=tracked_time:desc&limit=6`).catch(() => [])
			]);
		}
		catch (e) { /* the list's own details still show */ }
		if (!sheet.isConnected) return;
		const d = defOf(id) || details.chore || {};
		const c = currentOf(id) || {};
		const due = dueOf(c);
		const turn = turnOf(c);
		const p = d.consume_product_on_execution == 1 && d.product_id ? S.data.productsById.get(String(d.product_id)) : null;
		const avg = parseFloat(details.average_execution_frequency_hours);
		// Grocy's details leave skips out of last_tracked and tracked_count; the list's last_tracked_time counts them
		sheet.innerHTML = `
			<div class="grab"></div>
			<h2>${esc(d.name || c.chore_name)}</h2>
			<div class="chips" style="justify-content:center;margin:-4px 0 12px">
				<span class="tag ${due.level === 'red' ? 'red' : due.level === 'warn' ? 'amber' : ''}">${esc(due.label)}</span>
				${c.paused_until ? `<span class="tag">${icon('pause', 'tiny')}${esc(pauseText(c))}</span>` : ''}
				${turn ? `<span class="tag ${mine(c) ? 'green' : ''}">${icon('user', 'tiny')}${esc(mine(c) ? 'Your turn' : turn + '’s turn')}</span>` : ''}
			</div>
			<div class="action-grid">
				<button class="btn primary" data-act="chore-done" data-id="${id}" ${mine(c) ? 'data-mine' : ''}>${icon('check')}Done now</button>
				<button class="btn" data-act="chore-done-at" data-id="${id}" ${mine(c) ? 'data-mine' : ''}>${icon('editDate')}Done another day</button>
				${scheduled(c) ? `<button class="btn" data-act="chore-skip" data-id="${id}">${icon('chevR')}Skip this time</button>` : ''}
				<button class="btn" data-act="chore-reschedule" data-id="${id}">${icon('update')}Reschedule</button>
				${C.chorePause && scheduled(c) || c.paused_until ? `<button class="btn" data-act="chore-pause" data-id="${id}">${icon('pause')}${c.paused_until ? 'Change pause' : 'Pause'}</button>` : ''}
				<button class="btn" data-act="chore-edit" data-id="${id}">${icon('pencil')}Edit</button>
			</div>
			${d.description ? `<div class="card recipe-steps" style="margin-top:14px">${esc(B.htmlToText(d.description))}</div>` : ''}
			<div class="section-label" style="margin-top:16px">Schedule</div>
			<div class="ingredients">
				<div class="ingredient ok"><span class="mark">${icon('calendar', 'tiny')}</span><span class="what"><b>${esc(scheduleText(d))}</b>${scheduled(c) ? `<small>Next: ${esc(asDate(c.next_estimated_execution_time).toLocaleDateString(C.locale, { weekday: 'long', month: 'short', day: 'numeric' }))}</small>` : ''}</span></div>
				${onceText(c) ? `<div class="ingredient ok"><span class="mark">${icon('update', 'tiny')}</span><span class="what"><b>${esc(onceText(c))}</b><small>Just for the next time, then it’s back to usual</small></span></div>` : ''}
				<div class="ingredient ok"><span class="mark">${icon('checks', 'tiny')}</span><span class="what"><b>${esc(agoText('last_tracked' in details ? details.last_tracked : c.last_tracked_time))}</b><small>${esc([details.tracked_count ? `${nf.format(details.tracked_count)} time${details.tracked_count == 1 ? '' : 's'} in all` : '', details.last_done_by ? `last by ${userName(details.last_done_by)}` : '', avg ? `about every ${avg >= 48 ? `${nf.format(Math.round(avg / 24))} days` : `${nf.format(Math.round(avg))} hours`}` : ''].filter(Boolean).join(' · '))}</small></span></div>
				${p ? `<div class="ingredient ok"><span class="mark">${icon('stock', 'tiny')}</span><span class="what"><b>Uses ${esc(B.amountText(parseFloat(d.product_amount) || 1, p.qu_id_stock))} of ${esc(p.name)}</b><small>Taken from stock each time it’s done</small></span></div>` : ''}
			</div>
			${log.length ? `<div class="section-label" style="margin-top:16px">Recently</div>
			<div class="ingredients">${log.map((l, i) => `
				<div class="ingredient ok"><span class="mark">${icon(l.skipped == 1 ? 'chevR' : 'check', 'tiny')}</span>
					<span class="what"><b>${esc(asDate(l.tracked_time).toLocaleDateString(C.locale, { weekday: 'short', month: 'short', day: 'numeric' }))}${String(l.tracked_time).endsWith('00:00:00') ? '' : ' · ' + esc(timeText(asDate(l.tracked_time)))}</b><small>${esc([l.skipped == 1 ? 'Skipped' : 'Done', userName(userById(l.done_by_user_id))].filter(Boolean).join(' by '))}</small></span>
					${i === 0 ? `<button class="btn ghost" data-act="chore-undo" data-id="${l.id}" data-chore="${id}" ${C.userId != null && l.done_by_user_id == C.userId ? 'data-mine' : ''}>${icon('undo')}Undo</button>` : ''}
				</div>`).join('')}</div>` : ''}`;
	}

	function redrawAll(id)
	{
		renderNav();
		if (S.route === 'chores') renderView();
		const sheet = $('.sheet.open.chore-sheet');
		if (sheet && sheet.dataset.chore == id) fillChore(sheet, id);
	}

	// Done now, on another day, or skipped; each can be undone from the toast
	async function track(id, opts)
	{
		const d = defOf(id) || {};
		const c = currentOf(id) || {};
		const name = d.name || c.chore_name || 'Chore';
		const body = {};
		if (opts && opts.at) body.tracked_time = opts.at;
		if (opts && opts.skip) body.skipped = true;
		// Mark the card done straight away; Grocy's answer brings the next due date
		const box = document.querySelector(`:is(.chore-card, .chore-row) [data-act="chore-done"][data-id="${id}"]`);
		if (box && !(opts && opts.skip)) box.classList.add('on');
		let log;
		try { log = await post(`/chores/${id}/execute`, body); }
		catch (e)
		{
			if (box) box.classList.remove('on');
			return toast(/not enough/i.test(e.message) ? `There isn’t enough ${(S.data.productsById.get(String(d.product_id)) || {}).name || 'of its product'} in stock for ${name}.` : e.message, { error: true });
		}
		B.flutter();
		await loadChores().catch(() => {});
		if (d.consume_product_on_execution == 1 && !(opts && opts.skip)) B.loadStock().catch(() => {});
		const next = currentOf(id);
		const when = next && next._waiting ? ' · sends when you’re back online' : next && scheduled(next) ? ' · ' + dueOf(next).label.replace(/^Due/, 'next due').replace(/^(\d)/, 'next $1') : '';
		toast(`${opts && opts.skip ? 'Skipped' : 'Done'}: ${name}${when}`, { action: log && log.id ? 'Undo' : null, onAction: () => undo(log.id, id) });
		redrawAll(id);
	}

	async function undo(logId, id)
	{
		try
		{
			await post(`/chores/executions/${logId}/undo`);
			toast('Undone');
		}
		catch (e) { toast(e.message, { error: true }); }
		await loadChores().catch(() => {});
		redrawAll(id);
	}

	async function doneAt(id)
	{
		const day = await dateDialog({ title: 'When was it done?', start: B.iso(today()), ok: 'Done' });
		if (!day) return;
		if (daysUntil(day) > 0) return toast('That day hasn’t come yet.', { error: true });
		const d = defOf(id) || {};
		// A past day counts at noon unless Grocy only keeps the day
		await track(id, { at: d.track_date_only == 1 || daysUntil(day) === 0 ? `${day} ${daysUntil(day) === 0 ? new Date().toTimeString().slice(0, 8) : '00:00:00'}` : `${day} 12:00:00` });
	}

	// A stretch of days it isn't due, such as a school holiday: what falls in it is due on the first day its
	// schedule has afterwards. Starts today unless a later day is picked; can be changed or taken off.
	async function pauseChore(id)
	{
		const d = defOf(id) || {};
		const c = currentOf(id) || {};
		const name = d.name || c.chore_name || 'Chore';
		const st = { from: c.paused_from || B.iso(today()), until: c.paused_until || '' };
		const r = await dialog(`
			${B.dlgTitle(`Pause ${esc(name)}`)}
			<p>It isn’t due while it’s paused, and picks up on its usual schedule afterwards.</p>
			<div class="field-grid">
				<div class="field"><label>From</label><input type="date" data-from value="${esc(st.from)}"></div>
				<div class="field"><label>Until</label><input type="date" data-until value="${esc(st.until)}" min="${esc(st.from)}"></div>
			</div>
			<div class="dlg-btns">
				${c.paused_until ? '<button class="btn" data-dlg="off">Take off pause</button>' : '<button class="btn" data-dlg="cancel">Cancel</button>'}
				<button class="btn primary" data-dlg="ok">Pause</button>
			</div>`, (box) =>
		{
			box.addEventListener('input', (ev) =>
			{
				if (ev.target.matches('[data-from]')) { st.from = ev.target.value; box.querySelector('[data-until]').min = st.from; }
				if (ev.target.matches('[data-until]')) st.until = ev.target.value;
			});
			setTimeout(() => box.querySelector('[data-until]').focus(), 50);
		});
		if (!r) return;
		let body;
		if (r === 'off') body = { paused_from: null, paused_until: null };
		else
		{
			if (!st.until) return toast('Pick the last day of the pause.', { error: true });
			if (daysUntil(st.until) < 0) return toast('That day has already gone by.', { error: true });
			if (st.from && st.until < st.from) return toast('The pause can’t end before it starts.', { error: true });
			// From today or earlier is from now
			body = { paused_from: st.from && daysUntil(st.from) > 0 ? st.from : null, paused_until: st.until };
		}
		try { await put(`/objects/chores/${id}`, body); }
		catch (e) { return toast(e.message, { error: true }); }
		await loadChores().catch(() => {});
		const now = currentOf(id);
		toast(r === 'off' ? `${name} isn’t paused` : `${pauseText(now) || 'Paused'}: ${name}`);
		redrawAll(id);
	}

	// Reschedule, as Grocy's: the next time only is due on another day, or is someone else's turn. Once it's
	// done or skipped, the chore is back to its usual schedule and turns. Back to usual undoes it before then.
	async function rescheduleChore(id)
	{
		const d = defOf(id) || {};
		const c = currentOf(id) || {};
		const name = d.name || c.chore_name || 'Chore';
		const users = S.data.users || [];
		const was = { day: scheduled(c) ? String(c.next_estimated_execution_time).slice(0, 10) : '', who: c.next_execution_assigned_to_user_id ? String(c.next_execution_assigned_to_user_id) : '' };
		const st = { ...was };
		const once = c.is_rescheduled == 1 || c.is_reassigned == 1;
		const r = await dialog(`
			${B.dlgTitle(`Reschedule ${esc(name)}`)}
			<p>Just for the next time. Once it’s done, it’s back to its usual schedule and turns.</p>
			<div class="field"><label>Next due</label><input type="date" data-day value="${esc(st.day)}" min="${esc(B.iso(today()))}"></div>
			${users.length > 1 ? `<label class="dlg-label">Whose turn</label>
			<div class="chips" data-who>${users.map((u) => `<button type="button" class="chip ${String(u.id) === st.who ? 'on' : ''}" data-v="${u.id}">${icon('user')}${esc(userName(u))}</button>`).join('')}</div>` : ''}
			<div class="dlg-btns">
				${once ? '<button class="btn" data-dlg="off">Back to usual</button>' : '<button class="btn" data-dlg="cancel">Cancel</button>'}
				<button class="btn primary" data-dlg="ok">Reschedule</button>
			</div>`, (box) =>
		{
			box.addEventListener('input', (ev) => { if (ev.target.matches('[data-day]')) st.day = ev.target.value; });
			box.addEventListener('click', (ev) =>
			{
				const chip = ev.target.closest('[data-who] [data-v]');
				if (!chip) return;
				st.who = chip.dataset.v;
				box.querySelectorAll('[data-who] [data-v]').forEach((b) => b.classList.toggle('on', b === chip));
			});
		});
		if (!r) return;
		let body = {};
		if (r === 'off') body = { rescheduled_date: null, rescheduled_next_execution_assigned_to_user_id: null };
		else
		{
			if (st.day && st.day !== was.day)
			{
				if (daysUntil(st.day) < 0) return toast('That day has already gone by.', { error: true });
				// At the time of day it's usually due
				const time = d.track_date_only == 1 || !scheduled(c) ? '00:00:00' : String(c.next_estimated_execution_time).slice(11, 19) || '00:00:00';
				body.rescheduled_date = `${st.day} ${time}`;
			}
			if (st.who && st.who !== was.who) body.rescheduled_next_execution_assigned_to_user_id = parseInt(st.who, 10);
			if (!Object.keys(body).length) return;
		}
		try
		{
			await put(`/objects/chores/${id}`, body);
			// Whose turn it is next is worked out by Grocy after a change
			await post('/chores/executions/calculate-next-assignments', { chore_id: parseInt(id, 10) }).catch(() => {});
		}
		catch (e) { return toast(e.message, { error: true }); }
		await loadChores().catch(() => {});
		const now = currentOf(id);
		const turn = now && turnOf(now) ? (mine(now) ? 'your turn' : `${turnOf(now)}’s turn`) : '';
		toast(r === 'off' ? `${name} is back to usual` : `${name}: ${[now ? dueOf(now).label : '', turn].filter(Boolean).join(' · ')}`);
		redrawAll(id);
	}

	// ---------------------------------------------------------------- adding and editing

	const SCHEDULES = [
		{ id: 'manually', label: 'No schedule' },
		{ id: 'daily', label: 'Days', unit: ['day', 'days'] },
		{ id: 'weekly', label: 'Weeks', unit: ['week', 'weeks'] },
		{ id: 'monthly', label: 'Months', unit: ['month', 'months'] },
		{ id: 'yearly', label: 'Years', unit: ['year', 'years'] },
		{ id: 'hourly', label: 'Hours', unit: ['hour', 'hours'] },
		{ id: 'adaptive', label: 'Learn it', sub: 'Due as often as it’s been done so far' }
	];
	const TURNS = [
		{ id: 'no-assignment', label: 'No one' },
		{ id: 'in-alphabetical-order', label: 'Take turns' },
		{ id: 'who-least-did-first', label: 'Whoever did it least' },
		{ id: 'random', label: 'Random' }
	];

	const localNow = () => { const d = new Date(); d.setSeconds(0, 0); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };

	function openEditor(id)
	{
		const d = id ? defOf(id) : null;
		if (id && !d) return;
		const st = {
			name: d ? d.name : '', description: d ? B.htmlToText(d.description) : '',
			period_type: d ? d.period_type || 'manually' : 'weekly', interval: d ? parseInt(d.period_interval, 10) || 1 : 1,
			days: d ? String(d.period_config || '').split(',').filter((x) => DAYS.includes(x)) : [DAYS[(new Date().getDay() + 6) % 7]],
			dom: d && d.period_type === 'monthly' ? parseInt(d.period_days, 10) || 1 : new Date().getDate(),
			start: d && d.start_date ? String(d.start_date).replace(' ', 'T').slice(0, 16) : localNow(),
			dateOnly: d ? d.track_date_only == 1 : true, rollover: d ? d.rollover == 1 : false,
			turn: d ? d.assignment_type || 'no-assignment' : 'no-assignment', who: d ? String(d.assignment_config || '').split(',').filter(Boolean) : [],
			consume: d ? d.consume_product_on_execution == 1 : false, productId: d && d.product_id ? String(d.product_id) : '', amount: d ? parseFloat(d.product_amount) || 1 : 1
		};
		const users = S.data.users || [];
		const sheet = openSheet('');
		sheet.classList.add('chore-edit');
		sheet.dataset.chore = id || '';
		sheet._st = st;
		const draw = () =>
		{
			const sch = SCHEDULES.find((x) => x.id === st.period_type) || SCHEDULES[0];
			const p = S.data.productsById.get(st.productId);
			const keep = sheet.scrollTop;
			sheet.innerHTML = `
				<div class="grab"></div>
				<div class="edit-head">
					<span class="thumb lg emoji">${icon('home')}</span>
					<div><h2 style="margin:0">${d ? 'Edit chore' : 'Add chore'}</h2>${d ? `<div class="muted">${esc(d.name)}</div>` : ''}</div>
					${d ? `<button class="icon-btn danger" data-act="chore-delete" data-id="${id}" title="Delete chore">${icon('trash')}</button>` : ''}
				</div>
				<div class="field"><label>Name</label><input data-f="name" value="${esc(st.name)}" maxlength="120" placeholder="Water the plants"></div>
				<label class="dlg-label">Repeats every</label>
				<div class="chips" data-pick="period_type">${SCHEDULES.map((x) => `<button type="button" class="chip ${x.id === st.period_type ? 'on' : ''}" data-v="${x.id}">${esc(x.label)}</button>`).join('')}</div>
				${sch.unit ? `<div class="stepper small"><div class="what"><div class="big">Every ${st.interval === 1 ? sch.unit[0] : `${st.interval} ${sch.unit[1]}`}</div><div class="muted">${esc(sch.id === 'daily' || sch.id === 'yearly' || sch.id === 'hourly' ? 'Counted from the start below' : 'After it was last due')}</div></div>
					<button type="button" class="round" data-step="-1" ${st.interval > 1 ? '' : 'disabled'}>${icon('minus')}</button><button type="button" class="round" data-step="1">${icon('plus')}</button></div>` : sch.sub ? `<p class="faint">${esc(sch.sub)}</p>` : '<p class="faint">It’s done when it’s done; Basil lists it under Whenever.</p>'}
				${st.period_type === 'weekly' ? `<label class="dlg-label">On</label><div class="chips" data-multi="days">${DAYS.map((x) => `<button type="button" class="chip ${st.days.includes(x) ? 'on' : ''}" data-v="${x}">${esc(dayShort(x))}</button>`).join('')}</div>` : ''}
				${st.period_type === 'monthly' ? `<div class="field"><label>Day of the month</label><input type="number" min="1" max="31" inputmode="numeric" data-f="dom" value="${st.dom}"></div>` : ''}
				${st.period_type !== 'manually' ? `<div class="field"><label>Starting</label><input type="${st.dateOnly ? 'date' : 'datetime-local'}" data-f="start" value="${esc(st.dateOnly ? st.start.slice(0, 10) : st.start)}"></div>` : ''}
				<label class="switch"><input type="checkbox" data-f="dateOnly" ${st.dateOnly ? 'checked' : ''}><span>Just the day<small>Keep the day it was done, not the time</small></span></label>
				${st.period_type !== 'manually' ? `<label class="switch"><input type="checkbox" data-f="rollover" ${st.rollover ? 'checked' : ''}><span>Never overdue<small>A missed day moves the due date to today instead</small></span></label>` : ''}
				${users.length > 1 ? `<label class="dlg-label">Whose turn</label>
				<div class="chips" data-pick="turn">${TURNS.map((x) => `<button type="button" class="chip ${x.id === st.turn ? 'on' : ''}" data-v="${x.id}">${esc(x.label)}</button>`).join('')}</div>
				${st.turn !== 'no-assignment' ? `<div class="chips" data-multi="who">${users.map((u) => `<button type="button" class="chip ${st.who.includes(String(u.id)) ? 'on' : ''}" data-v="${u.id}">${icon('user')}${esc(userName(u))}</button>`).join('')}</div>` : ''}` : ''}
				<label class="switch"><input type="checkbox" data-f="consume" ${st.consume ? 'checked' : ''}><span>Uses up a product<small>Takes it out of stock each time the chore is done</small></span></label>
				${st.consume ? `<div class="field-grid">
					<div class="field"><label>Product</label><input data-q autocomplete="off" placeholder="Search products" value="${esc(p ? p.name : '')}"></div>
					<div class="field"><label>Amount${p ? ` (${esc(B.quName(p.qu_id_stock, 2))})` : ''}</label><input type="number" min="0" step="any" inputmode="decimal" data-f="amount" value="${st.amount}"></div>
				</div><div class="suggest static" data-sugg></div>` : ''}
				<div class="field"><label>Notes</label><textarea data-f="description" rows="3" placeholder="How it’s done, where things are">${esc(st.description)}</textarea></div>
				<div class="dlg-btns"><button type="button" class="btn" data-act="close-sheet">Cancel</button><button type="button" class="btn primary" data-act="chore-save" data-id="${id || ''}">${d ? 'Save changes' : 'Add chore'}</button></div>`;
			sheet.scrollTop = keep;
		};
		sheet._draw = draw;
		draw();
		sheet.addEventListener('click', (e) =>
		{
			const pick = e.target.closest('[data-pick] [data-v]'), multi = e.target.closest('[data-multi] [data-v]'), step = e.target.closest('[data-step]'), sugg = e.target.closest('[data-pid]');
			if (pick) st[pick.parentNode.dataset.pick] = pick.dataset.v;
			else if (multi)
			{
				const k = multi.parentNode.dataset.multi;
				st[k] = st[k].includes(multi.dataset.v) ? st[k].filter((x) => x !== multi.dataset.v) : st[k].concat(multi.dataset.v);
			}
			else if (step) st.interval = Math.max(1, st.interval + parseInt(step.dataset.step, 10));
			else if (sugg) st.productId = sugg.dataset.pid;
			else return;
			draw();
		});
		sheet.addEventListener('input', (e) =>
		{
			const f = e.target.dataset.f;
			if (e.target.matches('[data-q]'))
			{
				const term = e.target.value.trim().toLowerCase();
				const exact = S.data.products.find((x) => x.name.toLowerCase() === term);
				st.productId = exact ? String(exact.id) : '';
				const hits = term && !exact ? B.rankProducts(term, S.data.products.filter((x) => !B.isParent(x)), 6) : [];
				sheet.querySelector('[data-sugg]').innerHTML = hits.map((x) => `<button type="button" class="sugg" data-pid="${x.id}">${thumb(x, 64, 'sm')}<span>${B.mark(x.name, term)}</span></button>`).join('');
				return;
			}
			if (!f) return;
			if (f === 'dateOnly' || f === 'rollover' || f === 'consume') { st[f] = e.target.checked; draw(); }
			else if (f === 'dom') st.dom = Math.max(1, Math.min(31, parseInt(e.target.value, 10) || 1));
			else if (f === 'amount') st.amount = parseFloat(e.target.value) || 0;
			else if (f === 'start') st.start = e.target.value.length === 10 ? e.target.value + st.start.slice(10) : e.target.value;
			else st[f] = e.target.value;
		});
		if (!d) setTimeout(() => { const n = sheet.querySelector('[data-f="name"]'); if (n) n.focus(); }, 280);
	}

	async function saveChore(id)
	{
		const sheet = $('.sheet.open.chore-edit');
		if (!sheet) return;
		const st = sheet._st;
		if (!st.name.trim()) return toast('Give it a name.', { error: true });
		if (st.period_type === 'weekly' && !st.days.length) return toast('Pick at least one day of the week.', { error: true });
		if (st.turn !== 'no-assignment' && (S.data.users || []).length > 1 && !st.who.length) return toast('Pick who takes turns.', { error: true });
		if (st.consume && !st.productId) return toast('Pick the product it uses, or turn that off.', { error: true });
		const start = st.start.length === 10 ? st.start + 'T00:00' : st.start;
		const body = {
			name: st.name.trim(), description: st.description.trim() || null, period_type: st.period_type,
			period_interval: ['daily', 'weekly', 'monthly', 'yearly', 'hourly'].includes(st.period_type) ? st.interval : 1,
			period_days: st.period_type === 'monthly' ? st.dom : 0,
			period_config: st.period_type === 'weekly' ? DAYS.filter((x) => st.days.includes(x)).join(',') : '',
			start_date: start.replace('T', ' ') + ':00', track_date_only: st.dateOnly ? 1 : 0, rollover: st.period_type !== 'manually' && st.rollover ? 1 : 0,
			assignment_type: (S.data.users || []).length > 1 ? st.turn : 'no-assignment',
			assignment_config: (S.data.users || []).length > 1 && st.turn !== 'no-assignment' ? st.who.join(',') : '',
			consume_product_on_execution: st.consume ? 1 : 0, product_id: st.consume ? parseInt(st.productId, 10) : null, product_amount: st.consume ? st.amount || 1 : null
		};
		try
		{
			if (id) await put(`/objects/chores/${id}`, body);
			else id = (await post('/objects/chores', body)).created_object_id;
			// Whose turn it is next is worked out by Grocy after a change
			await post('/chores/executions/calculate-next-assignments', { chore_id: parseInt(id, 10) }).catch(() => {});
			toast(`${sheet.dataset.chore ? 'Saved' : 'Added'} ${body.name}`);
		}
		catch (e) { return toast(/UNIQUE/i.test(e.message) ? `There's already a chore called ${body.name}.` : e.message, { error: true }); }
		closeSheet();
		await loadChores().catch(() => {});
		renderNav();
		if (S.route === 'chores') renderView();
	}

	async function deleteChore(id)
	{
		const d = defOf(id);
		if (!d || !await confirmDialog({ title: `Delete ${d.name}?`, danger: true, ok: 'Delete', icon: 'trash', body: 'The chore and the record of when it was done are deleted.' })) return;
		try
		{
			await del(`/objects/chores/${id}`);
			toast(`Deleted ${d.name}`);
		}
		catch (e) { return toast(e.message, { error: true }); }
		closeSheet();
		await loadChores().catch(() => {});
		renderNav();
		if (S.route === 'chores') renderView();
	}

	// ---------------------------------------------------------------- wiring

	B.pages.push({ id: 'chores', label: 'Chores', icon: 'home', on: () => flag('CHORES'), view: renderChores, count: dueNow,
		sub: () => { const n = dueNow(); return n ? `${n} due now` : 'What needs doing, and whose turn'; } });

	B.on('route', (r) =>
	{
		if (r !== 'chores' || !S.loaded) return;
		loadChores().then(() => { renderNav(); renderView(); }).catch((e) => toast(e.message, { error: true }));
	});

	Object.assign(actions, {
		chore: (el) => openChore(el.dataset.id),
		'chore-done': (el) => { if (el.closest('.sheet')) closeSheet(); track(el.dataset.id); },
		'chore-done-at': (el) => doneAt(el.dataset.id),
		'chore-skip': (el) => track(el.dataset.id, { skip: true }),
		'chore-undo': (el) => undo(el.dataset.id, el.dataset.chore),
		'chore-edit': (el) => { closeSheet(true); openEditor(el.dataset.id); },
		'chore-save': (el) => saveChore(el.dataset.id),
		'chore-delete': (el) => deleteChore(el.dataset.id),
		'chore-pause': (el) => pauseChore(el.dataset.id),
		'chore-reschedule': (el) => rescheduleChore(el.dataset.id),
		'chores-mine': (el) => { B.setChoresMine(!!el.dataset.id); renderView(); },
		'chores-view': (el) => { setPref('choresView', el.dataset.v); renderView(); }
	});

	Object.assign(B, { loadChores, openChore });
})(window.Basil);
