/* Basil Web: Activity, a page past the tabs (More on phones, the side menu on wider screens).
 * What's happened across the household, newest first (Basil Server's /basil/activity, feature "activity"):
 * stock added, used and moved, new products, shopping, recipes, the meal plan, chores, custom entities' items
 * and logs, and for admins people, keys, devices and sign-ins, each with who did it and how they were
 * connected. Someone sees the modules they manage; an admin sees everything.
 * Filters work as a custom list's do: a search box, and a chip for each filter (Module, then with feature
 * "activity_filters_2" Who, Device and When) that opens a dialog to tick any of its choices, with None for
 * entries with no one or no device, and Clear. The server does the filtering, a page at a time; this browser
 * keeps the filters (not the search). A meal the school menu sync added comes from "School menus", with no
 * one. A filtered page can come back short, even empty, with more to read: the server stops after reading so far.
 * To review, for anyone with Manage on Stock: the new products no one has looked over yet (feature
 * "product_review"), as a table whose cells are edited in place. Saving a row's fix takes it off, as Dismiss
 * does for the ticked ones (or all of them, after asking), for everyone, in every app. A phone stacks each
 * row's cells. The count beside Activity in the menu is how many are waiting. Produce from the produce picker
 * never waits (the server leaves out a product with a PLU barcode). A row's Delete deletes the product, after
 * Edit product's warning, which starts with what's in stock, read just then ("Milk has 2 gallons in stock.").
 * A row's Share with Open Food Facts (feature "off_contribute": the server has an Open Food Facts account) asks
 * the server what OFF has for the product's barcode, then takes what the package says: the fields OFF lacks,
 * a front photo taken now (required), and photos of the ingredients and nutrition table if OFF lacks them. The
 * person confirms they took the photos and read the details off the package. The front photo starts as the
 * product's own picture, when it has one big enough for OFF (640x160), and can be retaken. Not this one stops the offer. It
 * doesn't mark the product looked over, and looking it over doesn't send it. On a grocy server there's no such
 * feature, so no button.
 * Basil for Android has the same page, in the same words, its To review a list. Loaded after app.js. */
(function (B)
{
	'use strict';
	const { C, S, get, post, put, del, esc, icon, thumb, topbar, renderView, renderNav, toast, actions, confirmDialog, setPref } = B;

	// To review: the server has it (Basil Server 0.8.30), and this user may set up Stock
	const reviews = () => !!C.productReview && B.can('stock', 'manage');
	// Activity: the server has it (0.8.32), and this user manages something (an admin manages everything)
	const manages = () => C.isAdmin || !C.modules || Object.values(C.modules).includes('manage');
	const feedOn = () => !!C.activity && manages();
	const shown = () => feedOn() || reviews();

	S.data.activity = S.data.activity || null;  // the first pages, once loaded: { sources, items, next, waiting }
	S.data.recent = S.data.recent || null;  // the new products waiting, once loaded
	S.data.recentCount = S.data.recentCount || 0;  // how many, for the menu
	let reviewing = false;  // To review is open in place of the timeline
	const picked = new Set();  // ids ticked to dismiss
	const drafts = new Map();  // edits not saved yet, by id: { id, name, brand, group, location, photo, preview }
	let loading = null, failed = false, more = null;

	// ---------------------------------------------------------------- loading

	// The sources picked at the top, of the ones this user may see; none picked is all of them
	// New products has no chip of its own: To review is where new products are looked at. Its entries
	// still show under All, and a pick of it saved before is dropped. As on Android and iOS.
	const HIDDEN_SOURCE = 'products';
	const savedSources = () => (B.prefs.activitySources || []).filter((id) => id !== HIDDEN_SOURCE);
	const pickedSources = () => savedSources().filter((id) => ((S.data.activity || {}).sources || []).some((s) => s.id === id));

	// Who, which device and when: feature "activity_filters_2". Kept as lists; NO_ONE is None (no one, or no device)
	const NO_ONE = 'none';
	const more2 = () => !!C.activityFilters2;
	const pickedUsers = () => (more2() ? (B.prefs.activityUsers || []).map(String) : []);
	const pickedVias = () => (more2() ? B.prefs.activityVias || [] : []);
	const pickedWhen = () => (more2() && B.prefs.activityWhen && WHEN.some((w) => w.id === B.prefs.activityWhen.preset) ? B.prefs.activityWhen : null);
	let words = '';  // the search box, this visit only
	const WHEN = [
		{ id: 'today', label: 'Today' },
		{ id: 'last7', label: 'Last 7 days' },
		{ id: 'last30', label: 'Last 30 days' },
		{ id: 'year', label: 'This year' },
		{ id: 'range', label: 'Between…' }
	];
	// When's first and last days, as YYYY-MM-DD; '' is open
	function whenDays(w)
	{
		const now = B.today(), day = B.iso(now);
		switch (w.preset)
		{
			case 'today': return [day, day];
			case 'last7': return [B.iso(B.addDays(now, -6)), day];
			case 'last30': return [B.iso(B.addDays(now, -29)), day];
			case 'year': return [`${now.getFullYear()}-01-01`, day];
			default: return [w.from || '', w.to || ''];
		}
	}
	const filtered = () => !!(pickedSources().length || pickedUsers().length || pickedVias().length || pickedWhen() || words.trim());

	// The feed's address: the sources, who, devices, days and words picked, and where to read on from
	function feedUrl(before)
	{
		const q = new URLSearchParams();
		const chosen = savedSources();
		if (before) q.set('before', before);
		if (chosen.length) q.set('sources', chosen.join(','));
		pickedUsers().forEach((u) => q.append('user', u));
		pickedVias().forEach((v) => (v === NO_ONE ? q.set('via_none', '1') : q.append('via', v)));
		const w = pickedWhen();
		if (w)
		{
			const [since, until] = whenDays(w);
			if (since) q.set('since', since);
			if (until) q.set('until', until);
		}
		if (more2() && words.trim()) q.set('q', words.trim());
		const s = q.toString();
		return '/basil/activity' + (s ? '?' + s : '');
	}

	async function loadFeed()
	{
		// The household's people, to keep service accounts out of Who: /users leaves them out (as Chores reads it)
		const people = S.data.users == null ? get('/users').catch(() => null) : null;
		const r = await get(feedUrl());
		if (people) S.data.users = await people;
		S.data.activity = r;
		if (r.waiting != null) S.data.recentCount = r.waiting;
	}
	async function loadRecent()
	{
		const r = await get('/basil/products/recent');
		S.data.recent = r.items;
		S.data.recentCount = r.count;
		for (const id of [...picked]) if (!r.items.some((i) => i.id === id)) picked.delete(id);
		for (const id of [...drafts.keys()]) if (!r.items.some((i) => i.id === id)) drafts.delete(id);
	}
	async function loadCount()
	{
		S.data.recentCount = (await get('/basil/products/recent/count')).count;
	}
	const reviewOnly = () => !feedOn();
	const inReview = () => reviewing || reviewOnly();
	// The count with every sync; what's showing, while the page is open (the timeline only before More was used)
	B.loaders.push(() =>
	{
		if (!shown()) return Promise.resolve();
		if (S.route !== 'activity') return reviews() ? loadCount().catch(() => {}) : Promise.resolve();
		if (inReview()) return loadRecent().catch(() => {});
		const a = S.data.activity;
		return a && a.items.length > 100 ? Promise.resolve() : loadFeed().catch(() => {});
	});

	function reload()
	{
		failed = false;
		loading = (inReview() ? loadRecent() : loadFeed()).catch((e) => { failed = true; toast(e.message, { error: true }); })
			.finally(() => { loading = null; renderNav(); if (S.route === 'activity') renderView(); });
	}

	async function loadMore()
	{
		const a = S.data.activity;
		if (!a || !a.next || more) return;
		more = get(feedUrl(a.next))
			.then((r) => { if (S.data.activity === a) { a.items = a.items.concat(r.items); a.next = r.next; } })
			.catch((e) => toast(e.message, { error: true }))
			.finally(() => { more = null; if (S.route === 'activity') renderView(); });
		renderView();
	}

	// ---------------------------------------------------------------- words

	const groupName = (id) => (id && (S.data.groups.find((g) => g.id == id) || {}).name) || '';
	const locationName = (id) => (S.data.locations.find((l) => l.id == id) || {}).name || '';
	const dateOf = (stamp) => new Date(String(stamp || '').replace(' ', 'T'));
	const daysAgo = (d) => Math.round((new Date(new Date().toDateString()) - new Date(d.toDateString())) / 86400000);
	const timeOf = (stamp) => { const d = dateOf(stamp); return isNaN(d) ? '' : d.toLocaleTimeString(C.locale, { hour: 'numeric', minute: '2-digit' }); };

	// "Today", "Yesterday", "Mon, Dec 22", with the year once it isn't this one
	function dayOf(stamp)
	{
		const d = dateOf(stamp);
		if (isNaN(d)) return '';
		const n = daysAgo(d);
		if (n === 0) return 'Today';
		if (n === 1) return 'Yesterday';
		return d.toLocaleDateString(C.locale, d.getFullYear() === new Date().getFullYear()
			? { weekday: 'short', month: 'short', day: 'numeric' } : { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
	}
	// "Today, 3:15 PM", "Yesterday, 9:02 AM", "Dec 18, 3:15 PM", as Basil for Android says it
	function when(stamp)
	{
		const d = dateOf(stamp);
		if (isNaN(d)) return '';
		const n = daysAgo(d);
		const day = n === 0 ? 'Today' : n === 1 ? 'Yesterday'
			: d.toLocaleDateString(C.locale, d.getFullYear() === new Date().getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
		return `${day}, ${timeOf(stamp)}`;
	}

	// Each source's icon, as the menu shows its module; a custom entity's own
	const SOURCE_ICONS = { products: 'newReleases', stock: 'stock', shopping: 'cart', recipes: 'book', meal_plan: 'utensils', chores: 'home', admin: 'settings' };
	function sourceIcon(id)
	{
		if (SOURCE_ICONS[id]) return SOURCE_ICONS[id];
		const page = id.startsWith('entity:') && B.pages.find((p) => p.id === 'entity/' + id.slice(7));
		return (page && page.icon) || 'note';
	}

	// The product as the rest of Basil has it (its picture, the demo's emoji), with what the list says
	const asProduct = (it) => Object.assign({}, S.data.productsById && S.data.productsById.get(String(it.id)), it);
	const find = (id) => (S.data.recent || []).find((i) => i.id == id);

	// ---------------------------------------------------------------- the timeline

	// A stock change that stands can be undone here too (sabourinj/Basil#20): by its transaction (Basil Server 0.8.45
	// sends it), or one from before grocy kept them by its booking. A leftover eaten and deleted since comes back.
	const undoable = (e) => e.source === 'stock' && !e.undone && B.can('stock', 'edit') && /^stock_log:\d+$/.test(e.id);

	function entry(e)
	{
		const meta = [timeOf(e.at), e.user_name, e.via].filter(Boolean).join(' · ');
		return `
			<div class="act-item ${e.undone ? 'undone' : ''}">
				<span class="act-icon">${icon(sourceIcon(e.source))}</span>
				<div class="body">
					<div class="title">${esc(e.text)}${e.undone ? ' <span class="act-pill">Undone</span>' : ''}${e.needs_review && reviews()
						? ` <button type="button" class="act-pill warn" data-act="act-review">To review</button>` : ''}</div>
					${e.detail ? `<div class="meta">${esc(e.detail)}</div>` : ''}
					${meta ? `<div class="meta faint">${esc(meta)}</div>` : ''}
				</div>
				${undoable(e) ? `<button type="button" class="icon-btn" data-act="act-undo" data-id="${esc(e.id)}" title="Undo" aria-label="Undo ${esc(e.text)}">${icon('undo')}</button>` : ''}
			</div>`;
	}

	async function undoEntry(el)
	{
		const e = ((S.data.activity || {}).items || []).find((x) => x.id === el.dataset.id);
		if (!e || e.undone) return;
		el.disabled = true;
		try
		{
			await post(e.transaction_id ? `/stock/transactions/${encodeURIComponent(e.transaction_id)}/undo` : `/stock/bookings/${e.id.split(':')[1]}/undo`);
			e.undone = true;
			toast('Undone');
			B.sound('undone');
			renderView();
			await B.loadStock().catch(() => {});
			reload();
		}
		catch (err)
		{
			el.disabled = false;
			toast(/undone/i.test(err.message) ? 'Already undone' : err.message, { error: true });
		}
	}

	function timeline(a)
	{
		const older = () => `<div class="act-more"><button type="button" class="btn" data-act="act-more" ${more ? 'disabled' : ''}>${more ? 'Loading…' : 'Show older'}</button></div>`;
		// A filtered page stops after reading so far: none matched yet, but there's more to read
		if (!a.items.length && a.next)
			return `<div class="empty">${icon('history')}<b>None of the latest match</b><div>Older entries may.</div></div>${older()}`;
		if (!a.items.length && filtered())
			return `<div class="empty">${icon('search')}<b>Nothing matches</b><div><button type="button" class="btn" data-act="act-filters-clear" style="margin-top:12px">Clear filters</button></div></div>`;
		if (!a.items.length)
			return `<div class="empty">${icon('history')}<b>Nothing yet</b><div>What happens across the household shows up here.</div></div>`;
		const days = [];
		for (const e of a.items)
		{
			const day = dayOf(e.at);
			if (!days.length || days[days.length - 1].day !== day) days.push({ day, items: [] });
			days[days.length - 1].items.push(e);
		}
		return days.map((d) => `<h3 class="act-day">${esc(d.day)}</h3><div class="card act-list">${d.items.map(entry).join('')}</div>`).join('')
			+ (a.next ? older() : '');
	}

	// The filters: To review, then a chip for each filter, as a custom list has them, and Clear when any is on
	const FILTERS = [
		{ id: 'module', label: 'Module', title: 'Filter by module' },
		{ id: 'who', label: 'Who', title: 'Filter by person', more: true },
		{ id: 'device', label: 'Device', title: 'Filter by device', more: true },
		{ id: 'when', label: 'When', title: 'Filter by day', more: true }
	];
	// Who's choices: people only, not service accounts (a device or integration; sabourinj/Basil#33). The
	// server lists those after the people, and /users leaves them out, so keep the ones /users has; all of
	// them when /users couldn't be read
	function whoOffered(a)
	{
		const people = a.people || [];
		const users = Array.isArray(S.data.users) ? new Set(S.data.users.map((u) => String(u.id))) : null;
		return people.filter((p) => !users || users.has(String(p.id))).map((p) => ({ v: String(p.id), label: p.name }));
	}
	// A filter's choices, as { v, label }: the ones the server offers, and any still picked that it no longer
	// does, so they can be unticked
	function choicesOf(id)
	{
		const a = S.data.activity || {};
		let offered = [], picked = [];
		if (id === 'module')
		{
			offered = (a.sources || []).filter((s) => s.id !== HIDDEN_SOURCE).map((s) => ({ v: s.id, label: s.label }));
			picked = pickedSources();
		}
		else if (id === 'who')
		{
			offered = whoOffered(a);
			picked = pickedUsers().filter((x) => x !== NO_ONE);
			// One picked before it was hidden keeps its name, so it can be unticked
			const named = (x) => (a.people || []).find((p) => String(p.id) === x);
			offered = offered.concat(picked.filter((x) => !offered.some((o) => o.v === x) && named(x)).map((x) => ({ v: x, label: named(x).name })));
		}
		else if (id === 'device')
		{
			offered = (a.devices || []).map((d) => ({ v: d, label: d }));
			picked = pickedVias().filter((x) => x !== NO_ONE);
		}
		return offered.concat(picked.filter((x) => !offered.some((o) => o.v === x)).map((x) => ({ v: x, label: id === 'who' ? 'Someone removed' : x })));
	}
	const pickedOf = (id) => ({ module: pickedSources, who: pickedUsers, device: pickedVias }[id] || (() => []))();
	const noneLabel = (id) => (id === 'who' ? 'No one' : 'No device');
	// What a filter reads as on its chip; '' when it's off
	function filterText(id)
	{
		if (id === 'when')
		{
			const w = pickedWhen();
			if (!w) return '';
			if (w.preset !== 'range') return WHEN.find((x) => x.id === w.preset).label;
			const day = (d) => B.fmtDay(B.parseDay(d), { year: 'numeric', month: 'short', day: 'numeric' });
			return w.from && w.to ? `${day(w.from)} – ${day(w.to)}` : w.from ? `From ${day(w.from)}` : `Until ${day(w.to)}`;
		}
		const picked = pickedOf(id);
		const names = picked.map((x) => (x === NO_ONE ? noneLabel(id) : (choicesOf(id).find((c) => c.v === x) || { label: x }).label));
		return names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', ');
	}
	function filters()
	{
		const n = S.data.recentCount;
		const review = reviews() && !reviewOnly()
			? `<button type="button" class="chip ${reviewing ? 'on' : ''}" data-act="act-review" data-role="act-review" aria-pressed="${reviewing}">${icon('newReleases')}${esc(n ? `To review (${n})` : 'To review')}</button>` : '';
		if (reviewOnly()) return '';
		const chips = FILTERS.filter((f) => !f.more || more2()).map((f) =>
		{
			const text = filterText(f.id);
			const on = !reviewing && !!text;
			return `<button type="button" class="chip${on ? ' on' : ''}" data-act="act-filter" data-v="${f.id}" aria-pressed="${on}" aria-haspopup="dialog">${esc(on ? `${f.label}: ${text}` : f.label)}${icon('chevD')}</button>`;
		}).join('');
		const clear = !reviewing && (pickedSources().length || pickedUsers().length || pickedVias().length || pickedWhen())
			? `<button type="button" class="chip" data-act="act-filters-clear" title="Clear filters">${icon('x')}Clear</button>` : '';
		return `<div class="scroller act-filters">${review}${chips}${clear}</div>`;
	}

	// The search box, as a custom list's: it searches what entries say, their detail, who and the device
	const searchBox = () => (more2() && !inReview()
		? `<label class="search" style="margin-bottom:10px">${icon('search')}<input id="act-q" type="search" autocomplete="off" enterkeyhint="search" placeholder="Search activity" value="${esc(words)}"><button type="button" class="icon-btn q-clear" data-act="q-clear" title="Clear" aria-label="Clear" ${words ? '' : 'hidden'}>${icon('x')}</button></label>`
		: '');

	// One filter's dialog: its choices to tick (with None), or a span of days; Show or Clear
	async function editFilter(id)
	{
		const f = FILTERS.find((x) => x.id === id);
		if (!f) return;
		const old = pickedWhen();
		const st = id === 'when' ? { preset: old ? old.preset : '', from: old && old.from || '', to: old && old.to || '' } : { picked: pickedOf(id).slice() };
		const chip = (attr, value, label, on) => `<button type="button" class="chip ${on ? 'on' : ''}" ${attr}="${esc(value)}" aria-pressed="${on}">${esc(label)}</button>`;
		const body = () =>
		{
			if (id === 'when')
				return `<div class="chips">${[{ id: '', label: 'Any time' }].concat(WHEN).map((w) => chip('data-preset', w.id, w.label, st.preset === w.id)).join('')}</div>
					<div class="field-grid" data-range ${st.preset === 'range' ? '' : 'hidden'} style="margin-top:10px">
						<div class="field"><label>From</label><input type="date" data-from value="${esc(st.from)}"></div>
						<div class="field"><label>To</label><input type="date" data-to value="${esc(st.to)}"></div>
					</div>`;
			const list = `<div class="chips" data-choices>${choicesOf(id).map((c) => chip('data-choice', c.v, c.label, st.picked.includes(c.v))).join('')}</div>`;
			if (id === 'module') return `<p class="faint" style="margin:0 0 8px">Entries from any of these</p>${list}`;
			// None, for entries with no one or no device, set apart from the choices
			return `<p class="faint" style="margin:0 0 8px">Entries ${id === 'who' ? 'by' : 'from'} any of these</p>
				<div class="chips">${chip('data-choice', NO_ONE, noneLabel(id), st.picked.includes(NO_ONE))}</div>
				<hr class="filter-sep">${list}`;
		};
		const r = await B.dialog(`
			${B.dlgTitle(f.title)}
			<div data-body>${body()}</div>
			<div class="dlg-btns"><button class="btn" data-dlg="clear">Clear</button><button class="btn primary" data-dlg="apply">Show</button></div>`, (box) =>
		{
			box.addEventListener('click', (ev) =>
			{
				const t = ev.target.closest('[data-choice],[data-preset]');
				if (!t) return;
				if (t.dataset.choice != null)
				{
					const c = t.dataset.choice;
					st.picked = st.picked.includes(c) ? st.picked.filter((x) => x !== c) : st.picked.concat(c);
				}
				else st.preset = t.dataset.preset;
				box.querySelector('[data-body]').innerHTML = body();
			});
			box.addEventListener('input', (ev) =>
			{
				if (ev.target.matches('[data-from]')) st.from = ev.target.value;
				if (ev.target.matches('[data-to]')) st.to = ev.target.value;
			});
		});
		if (!r) return;
		const apply = r === 'apply';
		if (id === 'when')
		{
			let w = null;
			if (apply && st.preset === 'range')
			{
				const [from, to] = st.from && st.to && st.from > st.to ? [st.to, st.from] : [st.from, st.to];
				w = from || to ? { preset: 'range', from, to } : null;
			}
			else if (apply && st.preset) w = { preset: st.preset };
			setPref('activityWhen', w);
		}
		else
		{
			let v = apply ? st.picked : [];
			// Every module is all of them
			if (id === 'module' && v.length === choicesOf('module').length) v = [];
			setPref({ module: 'activitySources', who: 'activityUsers', device: 'activityVias' }[id], v);
		}
		reviewing = false;
		reload();
		renderView();
	}

	function clearFilters()
	{
		['activitySources', 'activityUsers', 'activityVias'].forEach((k) => setPref(k, []));
		setPref('activityWhen', null);
		words = '';
		reviewing = false;
		reload();
		renderView();
	}

	// ---------------------------------------------------------------- Share with Open Food Facts

	// The server has an OFF account (Basil Server 0.8.53), and this user looks products over
	const offOn = () => !!C.offContribute && reviews();
	// OFF knows products by barcode: no button on a product without one (all of them while barcodes aren't loaded)
	const hasBarcode = (it) => !S.data.barcodesByProduct || (S.data.barcodesByProduct.get(String(it.id)) || []).length > 0;
	const offDeclined = new Set();  // Not this one, this visit: their button goes (the dialog says so on the next visit)
	const OFF_FIELDS = [
		{ id: 'product_name', label: 'Name' },
		{ id: 'brands', label: 'Brand' },
		{ id: 'quantity', label: 'Quantity', hint: 'With its unit, e.g. 500 g' }
	];
	const OFF_PHOTOS = [
		{ id: 'front', label: 'Front', required: true },
		{ id: 'ingredients', label: 'Ingredients' },
		{ id: 'nutrition', label: 'Nutrition facts' }
	];
	const OFF_TERMS = 'https://world.openfoodfacts.org/terms-of-use';
	const OFF_PICTURE_NOTE = 'The front photo is the product’s picture in Basil. Retake it if you didn’t take it.';
	// Big enough for Open Food Facts: at least 640 pixels on the long side, 160 on the short
	const fitsOff = (w, h) => Math.max(w, h) >= 640 && Math.min(w, h) >= 160;

	// The product's own picture as a JPEG no wider than 1600 pixels, or null when it has none OFF would take
	async function offPicture(p)
	{
		if (!p || !p.picture_file_name) return null;
		try
		{
			const jpeg = await B.shrinkImage(await B.fetchPicture('/files/productpictures/' + B.b64(p.picture_file_name) + '?force_serve_as=picture'), 1600, 0.85);
			const bmp = await createImageBitmap(jpeg);
			const ok = fitsOff(bmp.width, bmp.height);
			if (bmp.close) bmp.close();
			return ok ? jpeg : null;
		}
		catch (e) { return null; }
	}

	// A photo as the server takes it: a JPEG data: URL, no wider than 1600 pixels
	async function photoData(file)
	{
		const jpeg = await B.shrinkImage(file, 1600, 0.85);
		return new Promise((ok, fail) =>
		{
			const r = new FileReader();
			r.onload = () => ok(r.result);
			r.onerror = () => fail(new Error('The photo couldn’t be read.'));
			r.readAsDataURL(jpeg);
		});
	}

	async function shareOff(id)
	{
		const it = find(id);
		if (!it) return;
		const st = { preview: null, error: null, code: null, values: {}, photos: {}, urls: {}, confirmed: false, busy: false, frontIsPicture: false };
		const bc = () => st.preview && st.preview.barcodes.find((b) => b.barcode === st.code);
		const listOf = (ids, all) => all.filter((x) => ids.includes(x.id)).map((x) => x.label.toLowerCase());
		const words = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0] || '');
		const lastTry = (b) => b.contributions.find((c) => c.status !== 'declined');
		function choose(code)
		{
			st.code = code;
			const b = bc();
			st.values = {};
			if (b) b.missing_fields.forEach((f) => { st.values[f] = b.would_fill[f] || st.preview.prefill[f] || ''; });
		}
		// Send needs the front photo and the confirmation, and a new product its name
		const ready = () => !!(bc() && st.photos.front && st.confirmed && !st.busy && (bc().known || (st.values.product_name || '').trim()));
		function body()
		{
			if (st.error) return `<p>${esc(st.error)}</p><div class="dlg-btns"><button class="btn primary" data-dlg="cancel">Close</button></div>`;
			if (!st.preview) return `<p class="faint">Asking Open Food Facts…</p><div class="stack"><div class="skeleton"></div></div>`;
			const p = st.preview;
			if (!p.barcodes.length)
				return `<p>${esc(it.name)} has no barcode Open Food Facts could know. Only products with a barcode from the package can be shared.</p>
					<div class="dlg-btns"><button class="btn primary" data-dlg="cancel">Close</button></div>`;
			const b = bc();
			const pick = p.barcodes.length > 1
				? `<div class="chips" style="justify-content:center;margin-bottom:10px">${p.barcodes.map((x) => `<button type="button" class="chip ${x.barcode === st.code ? 'on' : ''}" data-off-code="${esc(x.barcode)}">${esc(x.barcode)}</button>`).join('')}</div>` : '';
			if (!b.reachable)
				return `${pick}<p>Open Food Facts couldn’t be asked about ${esc(b.barcode)}: ${esc(b.error || 'no answer')}. Try again later.</p>
					<div class="dlg-btns"><button class="btn primary" data-dlg="cancel">Close</button></div>`;
			if (!b.missing_fields.length && !b.missing_images.length)
				return `${pick}<p>Open Food Facts already has ${esc(b.barcode)}${b.off.fields.product_name ? ` as ${esc(b.off.fields.product_name)}` : ''}, with its name, brand, quantity and photos. There’s nothing to add.</p>
					<div class="dlg-btns"><button class="btn primary" data-dlg="cancel">Close</button></div>`;
			const lacks = words(listOf(b.missing_fields, OFF_FIELDS).concat(listOf(b.missing_images, OFF_PHOTOS).map((x) => x + ' photo')));
			const last = lastTry(b);
			const intro = b.known
				? `Open Food Facts knows ${esc(b.barcode)}${b.off.fields.product_name ? ` as ${esc(b.off.fields.product_name)}` : ''}, but has no ${esc(lacks)}. Basil adds only those: nothing it has is changed.`
				: `Open Food Facts doesn’t know ${esc(b.barcode)} yet. Sharing adds it for everyone.`;
			const history = [b.declined ? 'Someone chose Not this one before.' : '',
				last ? `${last.status === 'failed' ? 'A try failed' : last.status === 'partial' ? 'Some of it was sent' : 'Sent'} ${esc(when(last.created))}${last.created_by_name ? ` by ${esc(last.created_by_name)}` : ''}.` : ''].filter(Boolean).join(' ');
			const fields = b.missing_fields.map((f) =>
			{
				const d = OFF_FIELDS.find((x) => x.id === f);
				return `<div class="field"><label for="off-${f}">${d.label}</label><input id="off-${f}" data-off-field="${f}" value="${esc(st.values[f] || '')}" maxlength="200" ${d.hint ? `placeholder="${esc(d.hint)}"` : ''} autocomplete="off"></div>`;
			}).join('');
			const photos = OFF_PHOTOS.filter((x) => x.required || b.missing_images.includes(x.id)).map((x) => `
				<button type="button" class="off-photo ${st.photos[x.id] ? 'set' : ''}" data-off-photo="${x.id}" aria-label="${st.photos[x.id] ? 'Retake' : 'Take'} the ${x.label.toLowerCase()} photo">
					${st.urls[x.id] ? `<img src="${esc(st.urls[x.id])}" alt="">` : icon('camera')}
					<span>${x.label}${x.required ? ' *' : ''}</span>
				</button>`).join('');
			return `${pick}
				<p>${intro}</p>
				${history ? `<p class="faint">${history}</p>` : ''}
				${fields ? `<p class="faint" style="margin-bottom:6px"><b>As printed on the package</b></p><div class="off-fields">${fields}</div>` : ''}
				<p class="faint" style="margin:10px 0 6px">Photos of the package, taken now${b.missing_images.includes('front') ? '' : '. Open Food Facts keeps its own front photo'}</p>
				<div class="off-photos">${photos}</div>
				${st.frontIsPicture ? `<p class="faint" style="margin:6px 0 0">${OFF_PICTURE_NOTE}</p>` : ''}
				<label class="switch off-confirm"><span>I took these photos and read these details off the package.<small>They’re shared under Open Food Facts’ open licences. <a href="${OFF_TERMS}" target="_blank" rel="noopener">Terms</a></small></span><input type="checkbox" data-off-confirm ${st.confirmed ? 'checked' : ''}></label>
				<div class="dlg-btns">
					<button class="btn" data-off-decline style="white-space:nowrap">Not this one</button><span style="flex:1"></span>
					<button class="btn" data-dlg="cancel">Cancel</button>
					<button class="btn primary" data-off-send ${ready() ? '' : 'disabled'}>${st.busy ? '<span class="spinner"></span>' : ''}Send</button>
				</div>`;
		}
		const sent = await B.dialog(`${B.dlgTitle('Share with Open Food Facts')}<div data-off-body>${body()}</div>`, (box, done) =>
		{
			const redraw = () => { box.querySelector('[data-off-body]').innerHTML = body(); };
			get(`/basil/off/products/${it.id}`)
				.then((p) => { st.preview = p; const first = p.barcodes.find((x) => x.offer) || p.barcodes[0]; if (first) choose(first.barcode); })
				.catch((e) => { st.error = e.message; })
				.finally(redraw);
			offPicture(asProduct(it)).then((jpeg) =>
			{
				// A photo taken meanwhile stays
				if (!jpeg || st.photos.front || !box.isConnected) return;
				st.photos.front = jpeg;
				st.urls.front = URL.createObjectURL(jpeg);
				st.frontIsPicture = true;
				if (!st.busy) redraw();
			});
			box.addEventListener('input', (ev) =>
			{
				const f = ev.target.dataset.offField;
				if (f) st.values[f] = ev.target.value;
				if (ev.target.matches('[data-off-confirm]')) st.confirmed = ev.target.checked;
				// Typing only wakes Send, so the field keeps its caret
				const send = box.querySelector('[data-off-send]');
				if (send) send.disabled = !ready();
			});
			box.addEventListener('click', async (ev) =>
			{
				const t = ev.target.closest('[data-off-code],[data-off-photo],[data-off-send],[data-off-decline]');
				if (!t || st.busy) return;
				ev.preventDefault();
				if (t.dataset.offCode) { choose(t.dataset.offCode); redraw(); return; }
				if (t.dataset.offPhoto)
				{
					const file = await B.choosePhoto(true);
					if (!file) return;
					const k = t.dataset.offPhoto;
					if (st.urls[k]) URL.revokeObjectURL(st.urls[k]);
					st.photos[k] = file;
					st.urls[k] = URL.createObjectURL(file);
					if (k === 'front') st.frontIsPicture = false;
					redraw();
					return;
				}
				st.busy = true;
				redraw();
				try
				{
					if (t.hasAttribute('data-off-decline'))
					{
						await post(`/basil/off/products/${it.id}/decline`, { barcode: st.code });
						done('declined');
						return;
					}
					const b = bc();
					const req = { barcode: st.code, confirmed: true, photos: {} };
					b.missing_fields.forEach((f) => { if ((st.values[f] || '').trim()) req[f] = st.values[f].trim(); });
					for (const k of Object.keys(st.photos)) req.photos[k] = await photoData(st.photos[k]);
					const r = await post(`/basil/off/products/${it.id}`, req);
					done(r);
				}
				catch (e)
				{
					st.busy = false;
					redraw();
					toast(e.message, { error: true });
				}
			});
		});
		Object.values(st.urls).forEach((u) => URL.revokeObjectURL(u));
		if (sent === 'declined')
		{
			offDeclined.add(it.id);
			refreshEdits(it.id);
			toast(`${it.name} won’t be offered to Open Food Facts again`);
		}
		else if (sent && sent.status === 'partial') toast(`Sent, but a photo didn’t go: ${sent.error}. Share again to retry it.`, { error: true });
		else if (sent) toast(sent.created ? `Added ${it.name} to Open Food Facts. Thank you!` : `Added to ${it.name} on Open Food Facts. Thank you!`);
	}

	// ---------------------------------------------------------------- To review

	const draftFrom = (it) => ({ id: it.id, name: it.name, brand: it.brand || '', group: it.product_group_id ? String(it.product_group_id) : '',
		location: String(it.location_id), photo: null, preview: null });
	function draftOf(it)
	{
		if (!drafts.has(it.id)) drafts.set(it.id, draftFrom(it));
		return drafts.get(it.id);
	}
	// What a fix changes, for the product's PUT; false when the name was emptied
	function bodyOf(it, d)
	{
		const name = d.name.trim();
		if (!name) return false;
		const body = {};
		if (name !== it.name) body.name = name;
		if (d.brand.trim() !== (it.brand || '')) body.brand = d.brand.trim() || null;
		if (d.group !== (it.product_group_id ? String(it.product_group_id) : '')) body.product_group_id = d.group ? parseInt(d.group, 10) : null;
		if (d.location !== String(it.location_id)) body.location_id = parseInt(d.location, 10);
		return body;
	}
	function edited(it)
	{
		const d = drafts.get(it.id);
		if (!d) return false;
		const body = bodyOf(it, d);
		return body === false || !!Object.keys(body).length || !!d.photo;
	}
	const editedIds = () => (S.data.recent || []).filter(edited).map((i) => i.id);

	const groupOptions = (sel) => `<option value="" ${sel ? '' : 'selected'}>Ungrouped</option>
		${S.data.groups.map((g) => `<option value="${g.id}" ${String(g.id) === sel ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}`;
	const locationOptions = (sel) => S.data.locations.map((l) => `<option value="${l.id}" ${String(l.id) === sel ? 'selected' : ''}>${esc(l.name)}</option>`).join('');

	// A row's last cell: Share with Open Food Facts, and Save once something in it changed
	const offButton = (it) => (offOn() && hasBarcode(it) && !offDeclined.has(it.id)
		? `<button type="button" class="icon-btn" data-act="recent-off" data-id="${it.id}" title="Share with Open Food Facts" aria-label="Share ${esc(it.name)} with Open Food Facts">${icon('cloudUpload')}</button>`
		: '');
	const rowButton = (it) => `<button type="button" class="icon-btn danger" data-act="recent-delete" data-id="${it.id}" title="Delete product" aria-label="Delete ${esc(it.name)}">${icon('trash')}</button>`
		+ offButton(it) + (edited(it)
		? `<button type="button" class="icon-btn save" data-act="recent-row-ok" data-id="${it.id}" title="Save" aria-label="Save ${esc(it.name)}">${icon('check')}</button>`
		: '');

	function tableRow(it)
	{
		const on = picked.has(it.id);
		const d = drafts.get(it.id) || draftFrom(it);
		const picture = d.preview ? `<div class="thumb xs"><img src="${esc(d.preview)}" alt=""></div>` : thumb(asProduct(it), 72, 'xs');
		const cell = (k, label, max) => `<input data-rc="${k}" data-id="${it.id}" value="${esc(d[k])}" maxlength="${max}" aria-label="${label} of ${esc(it.name)}" ${k === 'brand' ? 'placeholder="No brand" list="recent-brands" autocomplete="off"' : ''}>`;
		return `
			<tr data-rid="${it.id}" class="${on ? 'picked' : ''} ${edited(it) ? 'dirty' : ''}">
				<td class="pick"><button type="button" class="check ${on ? 'on' : ''}" data-act="recent-pick" data-id="${it.id}" aria-label="Select ${esc(it.name)}" aria-pressed="${on}">${icon('check')}</button></td>
				<td class="name"><div><span data-act="recent-photo" data-id="${it.id}" title="Change picture" role="button">${picture}</span>${cell('name', 'Name', 120)}</div></td>
				<td class="brand">${cell('brand', 'Brand', 80)}</td>
				<td class="group"><select data-rc="group" data-id="${it.id}" aria-label="Product group of ${esc(it.name)}">${groupOptions(d.group)}</select></td>
				<td class="loc"><select data-rc="location" data-id="${it.id}" aria-label="Default location of ${esc(it.name)}">${locationOptions(d.location)}</select></td>
				<td class="when">${esc(when(it.created))}</td>
				<td class="by">${esc(it.created_by_name || '')}${it.created_via ? `<div>${esc(it.created_via)}</div>` : ''}</td>
				<td class="acts">${rowButton(it)}</td>
			</tr>`;
	}

	function table(items)
	{
		const all = picked.size === items.length;
		return `
			<div class="card recent-table-wrap">
				<table class="recent-table ${offOn() ? 'off' : ''}">
					<thead><tr>
						<th class="pick"><button type="button" class="check ${all ? 'on' : ''}" data-act="recent-pick-all" aria-label="${all ? 'Select none' : 'Select all'}" aria-pressed="${all}">${icon('check')}</button></th>
						<th class="name">Name</th><th>Brand</th><th>Product group</th><th>Default location</th><th>Added</th><th>By</th><th class="acts"><span class="sr-only">Actions</span></th>
					</tr></thead>
					<tbody>${items.map(tableRow).join('')}</tbody>
				</table>
				${B.brandList('recent-brands')}
			</div>
			<p class="faint recent-hint">Enter saves a row, Esc puts it back. Saving takes it off the list.</p>`;
	}

	const saveChip = (n) => `<button type="button" class="chip on" data-act="recent-save-edits" data-role="recent-save-edits" ${n ? '' : 'hidden'}>${icon('check')}Save changes (${n})</button>`;

	// Typing redraws only its own row's button and the Save changes chip, so the cell keeps its caret
	function refreshEdits(id)
	{
		const it = find(id);
		const tr = it && document.querySelector(`tr[data-rid="${it.id}"]`);
		if (tr)
		{
			tr.classList.toggle('dirty', edited(it));
			tr.querySelector('td.acts').innerHTML = rowButton(it);
		}
		const chip = document.querySelector('[data-role="recent-save-edits"]');
		if (chip) chip.outerHTML = saveChip(editedIds().length);
	}

	function review()
	{
		const items = S.data.recent;
		if (!items && failed)
			return `<div class="empty">${icon('alert')}<b>Couldn’t load the new products</b><div><button type="button" class="btn" data-act="act-retry" style="margin-top:12px">${icon('refresh')}Try again</button></div></div>`;
		if (!items) return `<div class="stack">${'<div class="skeleton"></div>'.repeat(4)}</div>`;
		if (!items.length) return `<div class="empty">${icon('checkCircle')}<b>All caught up</b><div>New products show up here until someone looks them over.</div></div>`;
		const some = picked.size;
		return `
			<div class="scroller recent-bar">
				<button type="button" class="chip" data-act="recent-pick-all">${icon('checks')}${some === items.length ? 'Select none' : 'Select all'}</button>
				${saveChip(editedIds().length)}
				<button type="button" class="chip recent-dismiss ${some ? 'on' : ''}" data-act="recent-dismiss">${icon('checkCircle')}${some ? `Dismiss (${some})` : 'Dismiss'}</button>
			</div>
			${table(items)}`;
	}

	// ---------------------------------------------------------------- page

	function renderActivity(v)
	{
		const review_ = inReview();
		const data = review_ ? S.data.recent : S.data.activity;
		if (!data && !loading && !failed) reload();
		let body;
		if (review_) body = review();
		else if (!data && failed)
			body = `<div class="empty">${icon('alert')}<b>Couldn’t load Activity</b><div><button type="button" class="btn" data-act="act-retry" style="margin-top:12px">${icon('refresh')}Try again</button></div></div>`;
		else if (!data) body = `<div class="stack">${'<div class="skeleton"></div>'.repeat(5)}</div>`;
		else body = timeline(data);
		// A redraw while typing keeps the search box focused where it was
		const typing = document.activeElement && document.activeElement.id === 'act-q' ? document.activeElement.selectionStart : null;
		v.innerHTML = `${topbar('Activity')}${searchBox()}${filters()}${body}`;
		const q = document.getElementById('act-q');
		if (typing != null && q) { q.focus(); q.setSelectionRange(typing, typing); }
	}

	// ---------------------------------------------------------------- doing

	// Takes them off To review at once: saves what was changed in any of them, then dismisses them all, as
	// a fix is a look-over. One that fails comes back with what was typed. Gives back the ids that failed
	async function commit(ids)
	{
		const before = S.data.recent || [];
		const work = ids.map(find).filter(Boolean).map((it) =>
		{
			const d = drafts.get(it.id);
			return { it, d, body: d ? bodyOf(it, d) : {} };
		});
		if (!work.length) return [];
		const blank = work.find((w) => w.body === false);
		if (blank)
		{
			toast('Give it a name', { error: true });
			const el = document.querySelector(`[data-rc="name"][data-id="${blank.it.id}"]`);
			if (el) el.focus();
			return [blank.it.id];
		}
		work.forEach((w) => { w.fix = !!(Object.keys(w.body).length || (w.d && w.d.photo)); });
		const gone = new Set(work.map((w) => w.it.id));
		S.data.recent = before.filter((i) => !gone.has(i.id));
		S.data.recentCount = Math.max(0, S.data.recentCount - gone.size);
		gone.forEach((id) => { picked.delete(id); drafts.delete(id); });
		renderView();
		renderNav();

		const lost = new Map();  // id → why
		await Promise.all(work.filter((w) => w.fix).map(async (w) =>
		{
			try
			{
				if (Object.keys(w.body).length) await put(`/objects/products/${w.it.id}`, w.body);
				if (w.d.photo) await B.setProductPicture(w.it.id, w.d.photo);
				// Stock and the rest show the fix without waiting for the next sync
				const p = S.data.productsById && S.data.productsById.get(String(w.it.id));
				if (p) Object.assign(p, w.body);
			}
			catch (e) { lost.set(w.it.id, e); }
		}));
		const done = work.filter((w) => !lost.has(w.it.id));
		if (done.length)
		{
			try
			{
				const r = await post('/basil/products/recent/reviewed', { product_ids: done.map((w) => w.it.id) });
				S.data.recentCount = Math.max(r.count, (S.data.recent || []).length);
			}
			catch (e) { done.forEach((w) => lost.set(w.it.id, e)); }
		}

		const ok = work.filter((w) => !lost.has(w.it.id));
		ok.forEach((w) => { if (w.d && w.d.preview) URL.revokeObjectURL(w.d.preview); });
		// The timeline's entries for them no longer need a look
		const a = S.data.activity;
		if (a) a.items.forEach((e) => { if (e.needs_review && ok.some((w) => w.it.id === e.product_id)) e.needs_review = false; });
		if (lost.size)
		{
			const now = S.data.recent || [];
			S.data.recent = before.filter((i) => lost.has(i.id) || now.includes(i));
			S.data.recentCount = Math.max(S.data.recentCount, S.data.recent.length);
			work.forEach((w) => { if (lost.has(w.it.id) && w.d) drafts.set(w.it.id, w.d); });
			renderView();
		}
		renderNav();
		if (ok.length) toast(doneText(ok));
		if (lost.size) toast("Couldn't save: " + lost.values().next().value.message, { error: true });
		return [...lost.keys()];
	}

	// What a toast says once they're saved or dismissed
	function doneText(ok)
	{
		if (ok.length === 1) return ok[0].fix ? `Saved ${ok[0].body.name || ok[0].it.name}` : `Dismissed ${ok[0].it.name}`;
		const fixed = ok.filter((w) => w.fix).length;
		return [fixed && `Saved ${fixed}`, ok.length - fixed && `Dismissed ${ok.length - fixed}`].filter(Boolean).join(' · ');
	}

	// Deletes a row's product, after Edit product's warning, which starts with what's in stock (read now:
	// someone may have added some since it was made). As on Android and iOS
	async function deleteRow(id)
	{
		const it = find(id);
		if (!it) return;
		const [impact, st] = await Promise.all([B.deleteImpact(it.id), get(`/stock/products/${it.id}`).catch(() => null)]);
		const amount = st ? parseFloat(st.stock_amount) || 0 : 0;
		if (amount > 0) impact.stock = B.amountText(amount, (st.quantity_unit_stock || {}).id || (st.product || {}).qu_id_stock);
		if (!await confirmDialog({ icon: 'trash', danger: true, title: `Delete ${it.name}?`, ok: 'Delete', body: B.deleteWarning(impact, it.name) })) return;
		try
		{
			await del(`/objects/products/${it.id}`);
		}
		catch (e)
		{
			return toast(e.message, { error: true });
		}
		const d = drafts.get(it.id);
		if (d && d.preview) URL.revokeObjectURL(d.preview);
		drafts.delete(it.id);
		picked.delete(it.id);
		S.data.recent = (S.data.recent || []).filter((i) => i.id !== it.id);
		S.data.recentCount = Math.max(0, S.data.recentCount - 1);
		toast(`Deleted ${it.name}`);
		renderView();
		renderNav();
		// Stock and the rest lose it without waiting for the next sync
		if (B.loadStock) B.loadStock().then(() => renderNav()).catch(() => {});
	}

	// A new picture for a row
	async function pickPhoto(id)
	{
		const it = find(id);
		if (!it) return;
		const f = draftOf(it);
		const file = await B.photoMenu({ title: f.name || it.name });
		if (!file || file === 'remove') return;
		if (f.preview) URL.revokeObjectURL(f.preview);
		f.photo = file;
		f.preview = URL.createObjectURL(file);
		renderView();
	}

	// ---------------------------------------------------------------- wiring

	B.pages.push({ id: 'activity', label: 'Activity', icon: 'history', on: shown, view: renderActivity,
		sub: () => (S.data.recentCount ? `${S.data.recentCount} new ${S.data.recentCount === 1 ? 'product needs' : 'products need'} a look` : 'What’s happened across the household'),
		count: () => (reviews() ? S.data.recentCount : 0) });

	B.on('route', (r) => { if (r === 'activity' && S.loaded && shown() && !loading) reload(); });
	// Recently added's address, before 0.5.98
	if (/^#\/?recent\b/.test(location.hash)) location.replace('#/activity');

	// What's typed in a cell stays as the page redraws
	function typed(e)
	{
		const ds = e.target.dataset || {};
		if (!ds.rc) return;
		const it = find(ds.id);
		if (!it) return;
		draftOf(it)[ds.rc] = e.target.value;
		refreshEdits(it.id);
	}
	document.addEventListener('input', typed);
	document.addEventListener('change', typed);
	// The search box: a new feed from the top, once typing pauses
	let typingTimer = null;
	document.addEventListener('input', (e) =>
	{
		if (e.target.id !== 'act-q') return;
		words = e.target.value;
		clearTimeout(typingTimer);
		typingTimer = setTimeout(() => { reload(); renderView(); }, 350);
	});
	// In a cell, Enter saves that row and Esc puts it back as it was
	document.addEventListener('keydown', (e) =>
	{
		const ds = e.target.dataset || {};
		if (!ds.rc || (e.key !== 'Enter' && e.key !== 'Escape')) return;
		const it = find(ds.id);
		if (!it) return;
		e.preventDefault();
		if (e.key === 'Enter') commit([it.id]);
		else
		{
			const d = drafts.get(it.id);
			if (d && d.preview) URL.revokeObjectURL(d.preview);
			drafts.delete(it.id);
			renderView();
		}
	});

	Object.assign(actions, {
		'act-filter': (el) => editFilter(el.dataset.v),
		'act-filters-clear': () => clearFilters(),
		'act-review': () =>
		{
			reviewing = !reviewing;
			if (reviewing || !S.data.activity) reload();
			renderView();
		},
		'act-more': () => loadMore(),
		'act-undo': (el) => undoEntry(el),
		'act-retry': () => reload(),
		'recent-pick': (el) =>
		{
			const id = parseInt(el.dataset.id, 10);
			if (picked.has(id)) picked.delete(id); else picked.add(id);
			renderView();
		},
		'recent-pick-all': () =>
		{
			const items = S.data.recent || [];
			if (picked.size === items.length) picked.clear(); else items.forEach((i) => picked.add(i.id));
			renderView();
		},
		'recent-row-ok': (el) => { const it = find(el.dataset.id); if (it) commit([it.id]); },
		'recent-save-edits': () => { const ids = editedIds(); if (ids.length) commit(ids); },
		// The ones ticked, or with none ticked all of them, after asking
		'recent-dismiss': async () =>
		{
			if (picked.size) return commit([...picked]);
			// The ones on screen: one made since it loaded still waits to be seen
			const ids = (S.data.recent || []).map((i) => i.id);
			if (!ids.length) return;
			const one = ids.length === 1 ? S.data.recent[0] : null;
			const changes = editedIds().length;
			const ok = await confirmDialog({ icon: 'checkCircle', title: one ? `Dismiss ${one.name}?` : `Dismiss all ${ids.length}?`,
				body: (one ? 'It comes off To review for everyone.' : 'They come off To review for everyone.')
					+ (changes ? (changes === 1 ? ' The change you made is saved first.' : ` The ${changes} you changed are saved first.`) : ''),
				ok: 'Dismiss' });
			if (ok) commit(ids);
		},
		'recent-photo': (el) => pickPhoto(el.dataset.id),
		'recent-delete': (el) => deleteRow(el.dataset.id),
		'recent-off': (el) => shareOff(el.dataset.id)
	});

	Object.assign(B, { loadRecent, loadFeed });
})(window.Basil);
