/* Basil Web: the Stock tab, the product sheet and Edit product. Loaded after app.js (the shared core, Basil). */
(function (B)
{
	'use strict';
	const { C, S, links, U, NEVER, get, post, put, del, esc, $, nf, byName, debounce, icon, groupIcon, thumb, iso, parseDay, today, addDays, daysUntil, fmtDay,
		loc, grp, qu, amountText, loadStock, refresh, dueInfo, productRows, matchesQuery, realDate, stripHtml, putEntry, topbar, renderView,
		openSheet, closeSheet, toast, actions, prefs, setPref, labels, printEntry, printProduct, confirmDialog, pickDialog, dialog, dateDialog,
		productPictureUrl, viewPhoto, photoMenu, setProductPicture, qrSvg, buzz, flag, LEFTOVERS, UNGROUPED, groupKey, groupLabel } = B;

	const isFreezer = (l) => l && l.is_freezer == 1;
	const locIcon = (l) => icon(isFreezer(l) ? 'snow' : 'pin');

	// ---------------------------------------------------------------- Stock view

	function renderStock(v)
	{
		v.innerHTML = `
			${topbar('Stock', `<button class="icon-btn" data-act="audit" title="Stock audit">${icon('cards')}</button>`)}
			<div class="stock-controls">
				<div class="search-wrap">
					<label class="search">
						${icon('search')}
						<input id="stock-q" type="search" placeholder="${B.cameraUnavailable() ? 'Search, or scan to look up' : 'Search or scan a barcode'}" autocomplete="off" value="${esc(S.ui.q)}">
						${S.ui.q ? `<button class="icon-btn" data-act="clear-q" title="Clear">${icon('x')}</button>`
							: B.cameraUnavailable() ? `<span class="hint">${icon('qr')}</span>`
							: `<button class="icon-btn hint" data-act="cam-search" title="Scan a barcode with the camera">${icon('camera')}</button>`}
					</label>
				</div>
				<div id="stock-dyn"></div>
			</div>
			<div id="stock-list"></div>
			<button class="fab" data-act="new-product" title="New product" aria-label="New product">${icon('plus')}</button>`;
		renderStockDynamic();
	}

	// Rows the location, group and toggles let through (q narrows them separately)
	function scoped(rows, skip)
	{
		return rows.filter((r) =>
		{
			if (skip !== 'loc' && S.ui.loc !== 'all' && !rowLocs(r).includes(S.ui.loc)) return false;
			if (skip !== 'group' && S.ui.group !== 'all' && groupKey(r.p) !== String(S.ui.group)) return false;
			if (S.ui.onlyLow && !r.low) return false;
			if (S.ui.onlyDue && !(r.amount > 0 && r.due && r.due.level !== 'ok')) return false;
			return S.ui.showAll || S.ui.onlyLow || r.amount > 0;
		});
	}

	const rowLocs = (r) => (r.locIds.length ? r.locIds : [String(r.p.location_id)]);

	function sortRows(rows)
	{
		const name = (a, b) => byName(a.p, b.p);
		const days = (r) => (r.amount > 0 && r.due ? r.due.days : Infinity);
		const bought = (r) => (r.purchased ? r.purchased.slice(0, 10) : '');
		const by = {
			smart: (a, b) =>
			{
				const tier = (r) => (r.amount > 0 && r.due && r.due.days <= C.dueSoonDays ? 0 : r.low ? 1 : 2);
				const t = tier(a) - tier(b);
				if (t) return t;
				if (tier(a) === 0) return a.due.days - b.due.days || name(a, b);
				if (tier(a) === 1) return (b.min - b.amount) - (a.min - a.amount) || name(a, b);
				return (bought(a) ? 0 : 1) - (bought(b) ? 0 : 1) || bought(b).localeCompare(bought(a)) || name(a, b);
			},
			due: (a, b) => (days(a) === days(b) ? 0 : days(a) < days(b) ? -1 : 1) || name(a, b),
			purchased: (a, b) => (bought(a) ? 0 : 1) - (bought(b) ? 0 : 1) || bought(b).localeCompare(bought(a)) || name(a, b),
			name
		};
		return rows.sort(by[prefs.sort] || by.smart);
	}

	function renderStockDynamic()
	{
		const dyn = $('#stock-dyn');
		if (!dyn) return;
		const keepScroll = [...dyn.querySelectorAll('.scroller')].map((s) => s.scrollLeft);
		const all = productRows();
		const q = S.ui.q.trim();
		const matching = all.filter((r) => matchesQuery(r, q));

		// As on Android: product groups are the big cards, and the locations are chips after the filters.
		// Location chips count what the group and search leave; group cards what the location leaves
		const forLocs = scoped(matching, 'loc');
		const locs = S.data.locations.filter((l) => S.ui.loc === String(l.id) || forLocs.some((r) => rowLocs(r).includes(String(l.id))));
		const forGroups = scoped(matching, 'group');
		// A leftover counts under Leftovers, first since it needs eating soon, whatever its product group
		const inGroup = (key) => forGroups.filter((r) => groupKey(r.p) === key);
		const shown = (key) => String(S.ui.group) === key || forGroups.some((r) => groupKey(r.p) === key);
		const groups = S.data.groups.filter((g) => shown(String(g.id)));
		// Each group's icon is guessed from its name, as on Android
		const groupTiles = [{ id: 'all', name: 'All groups', ic: icon('archive'), rows: forGroups }]
			.concat(shown(LEFTOVERS) ? [{ id: LEFTOVERS, name: 'Leftovers', ic: icon('takeout'), rows: inGroup(LEFTOVERS) }] : [])
			.concat(groups.map((g) => ({ id: String(g.id), name: g.name, ic: groupIcon(g.name), rows: inGroup(String(g.id)) })))
			.concat(shown(UNGROUPED) ? [{ id: UNGROUPED, name: 'Ungrouped', ic: groupIcon(''), rows: inGroup(UNGROUPED) }] : []);
		const tile = (t) =>
		{
			const low = t.rows.filter((r) => r.low).length;
			return `<button class="loc-tile group-tile ${String(S.ui.group) === t.id ? 'active' : ''}" data-act="group" data-id="${t.id}">
				<div class="name">${t.ic}<span>${esc(t.name)}</span></div>
				<div class="num">${t.rows.length}${low ? `<span class="low">${low} low</span>` : ''}</div>
			</button>`;
		};
		const locChip = (id, ic, name, n) => `<button class="chip ${S.ui.loc === id ? 'on' : ''}" data-act="loc" data-id="${id}">${ic}${esc(name)} (${n})</button>`;
		// Due soon and Low stock count what the search, location and group leave, as the tiles and chips do
		const forToggles = matching.filter((r) => (S.ui.loc === 'all' || rowLocs(r).includes(S.ui.loc))
			&& (S.ui.group === 'all' || groupKey(r.p) === String(S.ui.group)));
		const lowCount = forToggles.filter((r) => r.low).length;
		const dueCount = forToggles.filter((r) => r.amount > 0 && r.due && r.due.level !== 'ok').length;

		dyn.innerHTML = `
			<div class="scroller">${groupTiles.map(tile).join('')}</div>
			<div class="entity-bar stock-bar">
			<div class="scroller">
				<button class="chip" data-act="toggle-all">${icon(S.ui.showAll ? 'box' : 'checkCircle')}${S.ui.showAll ? 'All items' : 'In stock'} ${icon('swap')}</button>
				<button class="chip ${S.ui.onlyDue ? 'on' : ''}" data-act="only-due">${icon('clock')}Due soon (${dueCount})</button>
				<button class="chip ${S.ui.onlyLow ? 'on' : ''}" data-act="only-low">${icon('alert')}Low stock (${lowCount})</button>
				${locs.length ? locChip('all', '', 'All locations', forLocs.length) : ''}
				${locs.map((l) => locChip(String(l.id), locIcon(l), l.name, forLocs.filter((r) => rowLocs(r).includes(String(l.id))).length)).join('')}
			</div>
			${viewSwitch()}
			</div>`;
		dyn.querySelectorAll('.scroller').forEach((s, i) => { s.scrollLeft = keepScroll[i] || 0; });

		const rows = sortRows(scoped(matching));
		const list = $('#stock-list');
		if (!rows.length)
		{
			const out = all.filter((r) => r.amount <= 0).length;
			list.innerHTML = !all.length
				? `<div class="empty">${icon('box')}<b>Your Basil inventory is empty</b><div class="empty-btns"><a class="btn primary" href="#/scan">${icon('scan')}Scan</a></div></div>`
				: `<div class="empty">${icon('box')}<b>${S.ui.showAll ? 'No matching items' : 'No matching stock found'}</b>
					<div>${S.ui.showAll ? 'Try clearing your search or category filter.' : `Only in-stock items are shown by default (${out} out of stock).`}</div>
					<div class="empty-btns"><button class="btn" data-act="stock-clear">${icon('x')}Clear</button>${B.cameraUnavailable() ? '' : `<button class="btn" data-act="cam-search">${icon('camera')}Scan</button>`}<button class="btn" data-act="new-product" data-name="${esc(S.ui.q.trim())}">${icon('plus')}New product</button></div></div>`;
			return;
		}
		const view = stockView();
		listedNow();
		list.innerHTML = view === 'tiles' ? `<div class="stock-tiles">${rows.map(productTile).join('')}</div>`
			: view === 'list' ? `<div class="stock-rows card">${rows.map(productRow).join('')}</div>`
			: `<div class="grid">${rows.map(productCard).join('')}</div>`;
	}

	// Stock's three views, as each custom list has: List (rows), Grid (cards) and Tiles (picture first). Every
	// card in a view is the same size whatever the product has, so the list lines up
	const STOCK_VIEWS = [
		{ id: 'list', label: 'List', icon: 'viewList' },
		{ id: 'grid', label: 'Grid', icon: 'viewGrid' },
		{ id: 'tiles', label: 'Tiles', icon: 'image' }
	];
	const stockView = () => (STOCK_VIEWS.some((x) => x.id === prefs.stockView) ? prefs.stockView : 'grid');
	const viewSwitch = () => `<div class="seg views" role="group" aria-label="View">${STOCK_VIEWS.map((x) =>
		`<button type="button" class="${x.id === stockView() ? 'on' : ''}" data-act="stock-view" data-v="${x.id}" title="${x.label}" aria-label="${x.label}" aria-pressed="${x.id === stockView()}">${icon(x.icon)}</button>`).join('')}</div>`;

	// What a card says about a product, most urgent first: a card shows the first and counts the rest
	function statusesOf(r)
	{
		const out = [];
		if (r.dnb) out.push({ text: 'Do not buy', tone: 'red' });
		if (r.amount <= 0) out.push({ text: 'Out of stock', tone: 'red' });
		if (r.amount > 0 && r.due && r.due.level === 'red') out.push({ text: r.due.label, tone: 'red' });
		if (r.amount > 0 && r.due && r.due.level === 'warn') out.push({ text: r.due.label, tone: 'warn' });
		if (r.amount > 0 && r.low) out.push({ text: 'Low stock', tone: 'warn' });
		if (r.opened > 0) out.push({ text: r.opened > 1 ? nf.format(r.opened) + ' opened' : 'Opened', tone: 'green' });
		if (B.flagged(r.p, 'leftover')) out.push({ text: 'Leftover', tone: '' });
		return out;
	}

	// Products with an open item on any shopping list, for the cards' "On list" chip; ticking an item off or adding
	// one re-renders from S.data.shopping, so it keeps up
	let listedIds = new Set();
	const listedNow = () => (listedIds = new Set(S.data.shopping.filter((i) => i.product_id && i.done != 1).map((i) => String(i.product_id))));
	const onList = (r) => (listedIds.has(String(r.p.id)) ? `<span class="tag green on-list" title="On a shopping list">${icon('cart', 'tiny')}On list</span>` : '');
	// The name's line, with the chip at its end when the product is on a list
	const titleLine = (r) => `<div class="title-line"><div class="title" title="${esc(r.p.name)}">${esc(r.p.name)}</div>${onList(r)}</div>`;

	// Where it is: the stock's locations, or the product's own when there's none
	const placeOf = (r) => (r.amount > 0 ? r.locSummary : (loc(r.p.location_id) || {}).name) || '';
	const brandPlace = (r) => (r.p.brand ? `<b>${esc(r.p.brand)}</b>${placeOf(r) ? ' · ' : ''}` : '') + esc(placeOf(r));
	// Whether what's in stock has a due date: none for a product that never expires (grocy's
	// 2999-12-31, no date at all, or the 0 default due days that basil-server books as never)
	const hasDue = (r) => !!(r.amount > 0 && r.due);
	// The lifespan track, only when there's a due date; empty until there's a purchase date too.
	// Without one the card leaves its place out, and the grid's row still keeps them all one height.
	const track = (r) => {
		if (!hasDue(r)) return '';
		const bar = r.due.frac != null;
		return `<div class="track" aria-hidden="true">${bar ? `<div class="fill ${r.due.level}" style="width:${(r.due.frac * 100).toFixed(1)}%"></div>` : ''}</div>`;
	};
	const amountOf = (r) => (r.amount > 0 ? esc(amountText(r.amount, r.p.qu_id_stock)) : '');
	const photo = (r, px) => (r.p.picture_file_name ? `<span data-act="photo" data-path="${esc(productPictureUrl(r.p.picture_file_name, 256))}">${thumb(r.p, px)}</span>` : thumb(r.p, px));

	// Grid: name, brand and place, amount and status each one line, and the lifespan track when it's due
	function productCard(r)
	{
		const p = r.p;
		const all = statusesOf(r);
		const cls = r.dnb || r.amount <= 0 ? 'bad' : r.low ? 'warn' : '';
		return `
			<div class="card product-card ${cls} ${r.amount > 0 ? '' : 'out'} ${hasDue(r) ? '' : 'no-due'}" data-act="product" data-id="${p.id}" role="button" tabindex="0">
				${photo(r)}
				<div class="body">
					${titleLine(r)}
					<div class="meta">${brandPlace(r)}</div>
					<div class="row"><span class="amount">${amountOf(r)}</span>${all.length ? `<span class="tag ${all[0].tone}">${esc(all[0].text)}</span>` : ''}${all.length > 1 ? `<span class="tag" title="${esc(all.slice(1).map((x) => x.text).join(', '))}">+${all.length - 1}</span>` : ''}</div>
					${track(r)}
				</div>
			</div>`;
	}

	// Tiles: the picture first, with the amount and the first status on it
	function productTile(r)
	{
		const p = r.p;
		const all = statusesOf(r);
		const rest = all.slice(1).map((x) => x.text).join(' · ');
		return `
			<div class="stock-tile ${r.amount > 0 ? '' : 'out'} ${hasDue(r) ? '' : 'no-due'}" data-act="product" data-id="${p.id}" role="button" tabindex="0">
				<div class="cover">${thumb(p, 320, 'tile')}
					${all.length ? `<span class="tag solid ${all[0].tone}">${esc(all[0].text)}</span>` : ''}
					${r.amount > 0 ? `<span class="qty">${amountOf(r)}</span>` : ''}
					${onList(r).replace('tag green', 'tag solid green')}
				</div>
				<div class="brand">${esc(p.brand || '')}</div>
				<div class="title" title="${esc(p.name)}">${esc(p.name)}</div>
				<div class="meta">${esc(placeOf(r))}${rest ? ' · ' + esc(rest) : ''}</div>
				${track(r)}
			</div>`;
	}

	// List: two lines of text and a column for the amount and what to know, in words
	function productRow(r)
	{
		const p = r.p;
		const all = statusesOf(r);
		const tone = all.length ? all[0].tone : '';
		const said = all.length ? all.map((x, i) => (i ? x.text.toLowerCase() : x.text)).join(' · ') : (r.due && r.amount > 0 ? r.due.label : 'No date');
		return `
			<div class="stock-row ${r.amount > 0 ? '' : 'out'}" data-act="product" data-id="${p.id}" role="button" tabindex="0">
				${photo(r, 96).replace('class="thumb', 'class="thumb xs')}
				<div class="text">
					${titleLine(r)}
					<div class="meta">${brandPlace(r)}</div>
				</div>
				<div class="side">
					<div class="amount">${amountOf(r) || 'Out of stock'}</div>
					<div class="when ${tone}">${esc(said)}</div>
				</div>
			</div>`;
	}

	// ---------------------------------------------------------------- ranking names against a search

	// 0 starts with q, 1 a word starts with q, 2 contains q, 3 a barcode starts with q
	function rankName(name, q)
	{
		const n = B.fold(name);
		const i = n.indexOf(q);
		if (i === 0) return 0;
		if (i > 0 && new RegExp('(^|[^\\p{L}\\p{N}])' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'u').test(n)) return 1;
		return i > 0 ? 2 : -1;
	}

	// Names that start with the term first, then a word in the name, anywhere in the name, the brand
	// (Basil Server's; grocy has none), and a barcode
	function rankProducts(q, products, limit)
	{
		const code = String(q || '').toLowerCase();
		q = B.fold(q);
		const out = [];
		for (const p of products)
		{
			let t = rankName(p.name, q);
			if (t < 0 && p.brand && rankName(p.brand, q) >= 0) t = 3;
			if (t < 0 && (S.data.barcodesByProduct.get(String(p.id)) || []).some((b) => b.toLowerCase().startsWith(code))) t = 4;
			if (t >= 0) out.push({ p, t });
		}
		return out.sort((a, b) => a.t - b.t || byName(a.p, b.p)).slice(0, limit || 50).map((x) => x.p);
	}

	const mark = (name, q) =>
	{
		const i = String(name).toLowerCase().indexOf(q);
		return i < 0 ? esc(name) : esc(name.slice(0, i)) + '<b>' + esc(name.slice(i, i + q.length)) + '</b>' + esc(name.slice(i + q.length));
	};

	// ---------------------------------------------------------------- Product sheet

	// Entries folded into batches: same due day, opened state and location
	function batchesOf(entries)
	{
		const map = new Map();
		for (const e of entries)
		{
			if (!(parseFloat(e.amount) > 0)) continue;
			const due = realDate(e.best_before_date) ? e.best_before_date.slice(0, 10) : '';
			const k = [due, e.open == 1 ? 1 : 0, e.location_id].join('|');
			if (!map.has(k)) map.set(k, { due, open: e.open == 1, locationId: e.location_id, amount: 0, entries: [] });
			const b = map.get(k);
			b.amount += parseFloat(e.amount);
			b.entries.push(e);
		}
		return [...map.values()].sort((a, b) => (a.due || '9') < (b.due || '9') ? -1 : (a.due || '9') > (b.due || '9') ? 1 : (b.open - a.open));
	}

	function batchDueLabel(due)
	{
		if (!due) return 'No due date';
		const d = daysUntil(due);
		const day = parseDay(due);
		if (d < 0) return `Expired ${-d}d ago`;
		if (d === 0) return 'Due today';
		if (d === 1) return 'Due tomorrow';
		if (d < 7) return 'Due ' + day.toLocaleDateString(C.locale, { weekday: 'short' });
		return 'Due ' + day.toLocaleDateString(C.locale, day.getFullYear() === today().getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
	}

	const md = (s) => (s ? parseDay(s).toLocaleDateString(C.locale, { month: 'numeric', day: 'numeric' }) : '');

	async function openProduct(id)
	{
		const p = S.data.productsById.get(String(id));
		if (!p) return;
		const sheet = openSheet(`<div class="grab"></div><h2>${esc(p.name)}</h2><div class="skeleton"></div>`);
		sheet.dataset.product = id;
		await fillProductSheet(sheet, p);
	}

	async function fillProductSheet(sheet, p)
	{
		try
		{
			const [details, entries] = await Promise.all([get(`/stock/products/${p.id}`), get(`/stock/products/${p.id}/entries`)]);
			let parent = null;
			if (p.parent_product_id)
			{
				parent = await get(`/stock/products/${p.parent_product_id}`).catch(() => null);
			}
			if (!sheet.isConnected) return;
			S.ui.sheetEntries = entries;
			sheet.innerHTML = productSheetHtml(S.data.productsById.get(String(p.id)) || p, details, entries, parent);
		}
		catch (e)
		{
			if (sheet.isConnected) sheet.innerHTML = `<div class="grab"></div><h2>${esc(p.name)}</h2><div class="empty">${esc(e.message)}</div>`;
		}
	}

	function productSheetHtml(p, details, entries, parent)
	{
		const row = S.data.rowsById.get(String(p.id)) || { amount: 0, dnb: B.flagged(p, 'do_not_buy') };
		const total = entries.reduce((s, e) => s + (parseFloat(e.amount) || 0), 0);
		const sealed = entries.filter((e) => e.open != 1 && e.amount > 0);
		const inList = S.data.shopping.some((i) => i.product_id == p.id && i.shopping_list_id == S.ui.listId && i.done != 1);
		const batches = batchesOf(entries);

		// One stepper per location holding it, the product's own location first
		const byLoc = new Map();
		for (const e of entries) byLoc.set(String(e.location_id), (byLoc.get(String(e.location_id)) || 0) + (parseFloat(e.amount) || 0));
		if (!byLoc.has(String(p.location_id))) byLoc.set(String(p.location_id), 0);
		let steppers = [...byLoc.entries()].sort((a, b) => (a[0] == p.location_id ? -1 : b[0] == p.location_id ? 1 : b[1] - a[1]));
		if (steppers.length > 1) steppers = steppers.filter(([lid, n]) => n > 0 || lid == p.location_id);

		let parentLine = '';
		if (parent && parent.product)
		{
			const others = (parseFloat(parent.stock_amount_aggregated != null ? parent.stock_amount_aggregated : parent.stock_amount) || 0) - total;
			if (others > 0) parentLine = `<div class="parent-line">${icon('archive')}+${nf.format(others)} more in ${esc(parent.product.name)}</div>`;
		}

		return `
			<div class="grab"></div>
			<h2>${esc(p.name)}</h2>
			${p.brand ? `<div class="muted" style="margin:-6px 0 10px">${esc(p.brand)}</div>` : ''}
			${row.dnb ? `<div class="banner red">${icon('alert')}Marked Do Not Buy</div>` : ''}
			<div class="sheet-head ${p.picture_file_name || p._emoji ? '' : 'no-pic'}">
				${p.picture_file_name ? `<span data-act="photo" data-path="${esc(productPictureUrl(p.picture_file_name, 256))}">${thumb(p, 240, 'lg')}</span>` : p._emoji ? thumb(p, 240, 'lg') : ''}
				<div class="action-grid">
					${labels() ? `<button class="btn" data-act="p-print" data-id="${p.id}" ${entries.length ? '' : 'disabled'}>${icon('printer')}Print</button>` : ''}
					<button class="btn" data-act="p-open" data-id="${p.id}" ${sealed.length ? '' : 'disabled'}>${icon('open')}Open</button>
					<button class="btn ${inList ? 'primary' : ''}" data-act="p-shop" data-id="${p.id}">${icon(inList ? 'check' : 'cart')}${inList ? 'On list' : 'Shop'}</button>
					<button class="btn" data-act="p-code" data-id="${p.id}">${icon('qr')}Code</button>
					<button class="btn" data-act="p-spoil" data-id="${p.id}" ${total > 0 ? '' : 'disabled'}>${icon('trash')}Spoiled</button>
				</div>
			</div>
			<div class="scroller batches">
				${batches.length ? batches.map((b, i) =>
				{
					const d = b.due ? daysUntil(b.due) : null;
					const cls = d == null ? '' : d < 0 ? 'red' : d <= 3 ? 'amber' : '';
					return `<button class="batch ${cls}" data-act="batch" data-i="${i}">
						<b>${esc(batchDueLabel(b.due))}${icon('pencil', 'tiny')}</b>
						<span>${b.open ? icon('open', 'tiny') : ''}${nf.format(b.amount)} ${b.open ? 'opened' : 'sealed'}</span>
						<span class="faint">${icon('pin', 'tiny')}${esc((loc(b.locationId) || {}).name || '')}</span>
					</button>`;
				}).join('') : '<span class="tag red">No stock</span>'}
			</div>
			${steppers.map(([lid, n]) => `
			<div class="stepper" data-loc="${esc(lid)}" data-n="${n}">
				<div class="what">
					<div class="big">${esc((loc(lid) || {}).name || 'Stock')}</div>
					<div class="muted">${esc(amountText(n, p.qu_id_stock)) || nf.format(n)}</div>
					<span class="pending-slot">${pendingChip(p.id, lid)}</span>
				</div>
				<button class="round" data-act="p-consume" data-id="${p.id}" data-loc="${lid}" title="Consume 1" ${n + pendingOf(p.id, lid) > 0 ? '' : 'disabled'}>${icon('minus')}</button>
				<button class="round" data-act="p-add" data-id="${p.id}" data-loc="${lid}" title="Add 1">${icon('plus')}</button>
			</div>`).join('')}
			${details.last_price ? `<div class="faint" style="margin:8px 4px 0">Last price ${esc(new Intl.NumberFormat(C.locale, { style: 'currency', currency: C.currency || 'USD' }).format(details.last_price))}</div>` : ''}
			${parentLine}
			<div class="action-grid" style="margin-top:14px">
				<button class="btn" data-act="p-edit" data-id="${p.id}">${icon('pencil')}Edit product</button>
				<button class="btn" data-act="p-history" data-id="${p.id}">${icon('history')}History</button>
				${links() ? `<a class="btn" href="${U('/stockentries?product=' + p.id)}">${icon('journal')}Stock entries</a>` : ''}
			</div>`;
	}

	function reopenProductIfOpen(id)
	{
		const sheet = $('.sheet.open');
		const p = S.data.productsById.get(String(id));
		if (sheet && sheet.dataset.product == id && p) return fillProductSheet(sheet, p);
	}

	// Tries a stock booking with fewer fields each time Grocy answers 400
	async function tryLadder(path, bodies)
	{
		let last;
		for (const body of bodies)
		{
			try { return await post(path, body); }
			catch (e)
			{
				last = e;
				if (e.status && e.status !== 400) throw e;
			}
		}
		throw last;
	}

	function dueFor(p, locationId)
	{
		const frozen = loc(locationId) && loc(locationId).is_freezer == 1 && parseInt(p.default_best_before_days_after_freezing, 10) > 0;
		const days = parseInt(frozen ? p.default_best_before_days_after_freezing : p.default_best_before_days, 10) || 0;
		// No default due days (0, a new product's value) never expires: grocy would book it due today
		return days > 0 ? iso(addDays(today(), days)) : NEVER;
	}

	// Taps on a stepper's − and + still waiting for the server, by product and location: each books on its own,
	// and the row shows their sum as a "+2 pending" chip until the answers are in
	const pendingSteps = new Map();
	const pendingOf = (id, lid) => pendingSteps.get(`${id}:${lid}`) || 0;

	function pendingChip(id, lid)
	{
		const n = pendingOf(id, lid);
		return n ? `<span class="tag pending">${n > 0 ? '+' : '\u2212'}${nf.format(Math.abs(n))} pending</span>` : '';
	}

	// Repaints one row's chip, and its −, in place: the sheet's own refresh waits on the server
	function paintPending(id, lid)
	{
		const sheet = $('.sheet.open');
		if (!sheet || sheet.dataset.product != id) return;
		const row = [...sheet.querySelectorAll('.stepper')].find((el) => el.dataset.loc === String(lid));
		if (!row) return;
		row.querySelector('.pending-slot').innerHTML = pendingChip(id, lid);
		const minus = row.querySelector('[data-act="p-consume"]');
		if (minus) minus.disabled = (parseFloat(row.dataset.n) || 0) + pendingOf(id, lid) <= 0;
	}

	function holdPending(id, lid, step)
	{
		const key = `${id}:${lid}`;
		const n = (pendingSteps.get(key) || 0) + step;
		if (n) pendingSteps.set(key, n);
		else pendingSteps.delete(key);
		paintPending(id, lid);
	}

	async function stockAction(kind, id, locationId)
	{
		const p = S.data.productsById.get(String(id));
		const row = S.data.rowsById.get(String(id));
		const lid = locationId ? parseInt(locationId, 10) : null;
		// Only a stepper's − and + pass a location, and only they show the chip
		const step = locationId != null && kind !== 'p-spoil' ? (kind === 'p-add' ? 1 : -1) : 0;
		let held = false;
		const release = () => { if (held) { held = false; holdPending(id, locationId, -step); } };
		try
		{
			let log;
			if (kind === 'p-add')
			{
				if (row && row.dnb && !await confirmDialog({ icon: 'alert', title: 'Do Not Buy', danger: true, ok: 'Purchase anyway',
					body: `${p.name} is marked Do Not Buy. Purchase 1 ${B.quName(p.qu_id_stock, 1)} anyway?` })) return;
				if (step) { held = true; holdPending(id, locationId, step); }
				const due = dueFor(p, lid || p.location_id);
				const base = { amount: 1, best_before_date: due, transaction_type: 'purchase', location_id: lid };
				const strip = (o, ...k) => { const x = Object.assign({}, o); k.forEach((n) => delete x[n]); return x; };
				log = await tryLadder(`/stock/products/${id}/add`, [
					base, Object.assign({}, base, { best_before_date: NEVER }), strip(base, 'location_id'),
					strip(Object.assign({}, base, { best_before_date: NEVER }), 'location_id'), strip(base, 'transaction_type'),
					strip(base, 'best_before_date'), { amount: 1 }
				].map((b) => { if (b.location_id == null) delete b.location_id; return b; }));
			}
			else if (kind === 'p-consume' || kind === 'p-spoil')
			{
				if (step) { held = true; holdPending(id, locationId, step); }
				const base = { amount: 1, transaction_type: 'consume', spoiled: kind === 'p-spoil' };
				log = await tryLadder(`/stock/products/${id}/consume`, (lid ? [Object.assign({ location_id: lid }, base)] : []).concat([base, Object.assign({ allow_subproduct_substitution: true }, base)]));
			}
			const tid = Array.isArray(log) && log.length ? log[0].transaction_id : null;
			const verb = { 'p-add': 'Added 1', 'p-consume': 'Used 1', 'p-spoil': 'Marked 1 spoiled' }[kind];
			await loadStock();
			const after = S.data.rowsById.get(String(id));
			const lowNow = kind !== 'p-add' && after && after.low && !(row && row.low);
			toast(lowNow ? `Low stock alert: ${p.name} (${amountText(after.amount, p.qu_id_stock)} left)` : `${verb} · ${p ? p.name : ''}`,
				tid ? { action: 'Undo', onAction: () => undoTransaction(tid, id) } : {});
			renderView();
			// The chip goes once the sheet shows the new count
			await reopenProductIfOpen(id);
			release();
		}
		catch (e)
		{
			release();
			toast('Failed to update quantity: ' + e.message, { error: true });
		}
	}

	async function undoTransaction(tid, productId)
	{
		try
		{
			await post(`/stock/transactions/${tid}/undo`);
			toast('Undone');
			B.sound('undone');
			await loadStock();
			renderView();
			if (productId) reopenProductIfOpen(productId);
		}
		catch (e)
		{
			toast(/undone/i.test(e.message) ? 'Already undone' : e.message, { error: true });
		}
	}

	// ---------------------------------------------------------------- history

	// A product's stock history (sabourinj/Basil#20): its bookings newest first, one line a transaction worded
	// as Activity words them, who and when, and Undo while it stands. A move's two halves and an edit's before
	// and after are one line each, as on Android and iOS.
	const HISTORY_SKIP = ['transfer_from', 'stock-edit-old'];
	function historyLines(log)
	{
		const lines = new Map();
		for (const l of log)
		{
			if (HISTORY_SKIP.includes(l.transaction_type)) continue;
			const key = `${l.transaction_id || 'row' + l.id}|${l.transaction_type}`;
			let h = lines.get(key);
			if (!h) lines.set(key, h = { id: l.id, tid: l.transaction_id, type: l.transaction_type, amount: 0, at: l.row_created_timestamp,
				user: l.user_id, location: l.location_id, spoiled: false, undone: false });
			h.amount += parseFloat(l.amount) || 0;
			h.spoiled = h.spoiled || l.spoiled == 1;
			h.undone = h.undone || l.undone == 1;
			if (String(l.row_created_timestamp) > String(h.at)) h.at = l.row_created_timestamp;
			if (l.id < h.id) h.id = l.id;
		}
		return [...lines.values()].sort((a, b) => String(b.at).localeCompare(String(a.at)) || b.id - a.id);
	}

	function historyText(h, p)
	{
		const n = amountText(Math.abs(h.amount), p.qu_id_stock) || nf.format(Math.abs(h.amount));
		const where = (loc(h.location) || {}).name || '';
		const join = (...parts) => parts.filter(Boolean).join(' · ');
		switch (h.type)
		{
			case 'purchase': return ['Added', join(n, where)];
			case 'consume': return [h.spoiled ? 'Threw out' : 'Used', join(n, where)];
			case 'product-opened': return ['Opened', n];
			case 'transfer_to': return ['Moved', where ? `${n} to ${where}` : n];
			case 'inventory-correction': return ['Corrected', join((h.amount < 0 ? '−' : '+') + n, where)];
			case 'stock-edit-new': return ['Edited an entry', join(n, where)];
			case 'self-production': return ['Made', join(n, where)];
			default: return [h.type, n];
		}
	}

	const historyWhen = (at) => new Date(String(at).replace(' ', 'T')).toLocaleString(C.locale, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
	const historyWho = (id) =>
	{
		const u = id != null && (S.data.users || []).find((x) => x.id == id);
		return u ? (B.userName ? B.userName(u) : u.display_name || u.username) : '';
	};

	async function stockHistory(id)
	{
		const p = S.data.productsById.get(String(id));
		if (!p) return;
		const load = () => get(`/objects/stock_log?query[]=product_id=${p.id}&order=id:desc&limit=300`);
		let lines;
		try
		{
			// Who did it: the household's people, where this user may list them
			const [log] = await Promise.all([load(), S.data.users ? null : get('/users').then((u) => { S.data.users = u; }).catch(() => {})]);
			lines = historyLines(log);
		}
		catch (e) { return toast(e.message, { error: true }); }
		const undoable = B.can('stock', 'edit');
		const rows = () => (!lines.length ? '<p class="faint">Nothing booked yet.</p>'
			: `<div class="log-list">${lines.map((h) =>
			{
				const [what, detail] = historyText(h, p);
				const meta = [historyWhen(h.at), historyWho(h.user)].filter(Boolean).join(' · ');
				return `<div class="log-entry"><div ${h.undone ? 'class="faint"' : ''}><b>${esc(what)}</b>${detail ? ' · ' + esc(detail) : ''}${h.undone ? ' <span class="act-pill">Undone</span>' : ''}<small>${esc(meta)}</small></div>
					${undoable && !h.undone ? `<button type="button" class="icon-btn" data-hist-undo="${esc(h.tid || '')}" data-booking="${h.id}" title="Undo" aria-label="Undo ${esc(what)}">${icon('undo')}</button>` : ''}</div>`;
			}).join('')}</div>`);
		dialog(`<h3>${esc(p.name)}</h3><div data-rows>${rows()}</div><div class="dlg-btns"><button class="btn primary" data-dlg="ok">Done</button></div>`, (box) =>
		{
			box.classList.add('log-dlg');
			box.addEventListener('click', async (ev) =>
			{
				const b = ev.target.closest('[data-hist-undo]');
				if (!b) return;
				b.disabled = true;
				try
				{
					// The whole transaction, so a use taken from two entries comes back whole; a booking from before
					// grocy kept transactions, by itself
					await post(b.dataset.histUndo ? `/stock/transactions/${b.dataset.histUndo}/undo` : `/stock/bookings/${b.dataset.booking}/undo`);
					toast('Undone');
					B.sound('undone');
					lines = historyLines(await load());
					box.querySelector('[data-rows]').innerHTML = rows();
					await loadStock();
					renderView();
					reopenProductIfOpen(p.id);
				}
				catch (e)
				{
					b.disabled = false;
					toast(/undone/i.test(e.message) ? 'Already undone' : e.message, { error: true });
				}
			});
		});
	}

	// Labels for entries that look alike are the same label, so one choice each
	function labelChoices(entries)
	{
		const map = new Map();
		for (const e of entries)
		{
			if (!(parseFloat(e.amount) > 0)) continue;
			const due = realDate(e.best_before_date) ? e.best_before_date.slice(0, 10) : '';
			const k = [e.open == 1, (e.purchased_date || '').slice(0, 10), (e.opened_date || '').slice(0, 10), due].join('|');
			if (!map.has(k)) map.set(k, { e, amount: 0, due });
			map.get(k).amount += parseFloat(e.amount);
		}
		return [...map.values()].sort((a, b) => (b.e.open == 1) - (a.e.open == 1) || (a.due || '9').localeCompare(b.due || '9'));
	}

	const choiceText = (c) => `${c.e.open == 1 ? 'Opened ' + md(c.e.opened_date) : c.e.purchased_date ? 'Purchased ' + md(c.e.purchased_date) : 'Sealed'} · ${c.due ? 'Due ' + md(c.due) : 'No due date'}`;

	async function printLabel(id)
	{
		const entries = S.ui.sheetEntries || await get(`/stock/products/${id}/entries`);
		const choices = labelChoices(entries);
		let target;
		if (!choices.length) target = { product: true };
		else if (choices.length === 1) target = { entry: choices[0].e.id };
		else
		{
			target = await pickDialog({
				title: 'Print which label?',
				items: choices.map((c) => ({ value: { entry: c.e.id }, label: choiceText(c), right: '×' + nf.format(c.amount) }))
					.concat([{ value: { product: true }, label: 'Product label (no dates)', divider: true }])
			});
			if (!target) return;
		}
		try
		{
			if (target.entry) await printEntry(target.entry);
			else await printProduct(id);
			toast('Label printing');
		}
		catch (e)
		{
			toast('Print failed: ' + e.message, { error: true });
		}
	}

	async function openOne(id)
	{
		const p = S.data.productsById.get(String(id));
		const entries = S.ui.sheetEntries || await get(`/stock/products/${id}/entries`);
		const sealed = entries.filter((e) => e.open != 1 && e.amount > 0)
			.sort((a, b) => (a.best_before_date || '').localeCompare(b.best_before_date || '') || (a.purchased_date || '').localeCompare(b.purchased_date || ''));
		const byDay = new Map();
		for (const e of sealed)
		{
			const due = realDate(e.best_before_date) ? e.best_before_date.slice(0, 10) : '';
			if (!byDay.has(due)) byDay.set(due, { e, amount: 0, due });
			byDay.get(due).amount += parseFloat(e.amount);
		}
		let stockId = null;
		if (byDay.size > 1)
		{
			stockId = await pickDialog({ title: 'Open which one?', items: [...byDay.values()].map((c) => ({ value: c.e.stock_id, label: choiceText(c), right: '×' + nf.format(c.amount) })) });
			if (!stockId) return;
		}
		try
		{
			const log = await post(`/stock/products/${id}/open`, stockId ? { amount: 1, stock_entry_id: stockId } : { amount: 1 });
			const tid = Array.isArray(log) && log.length ? log[0].transaction_id : null;
			toast(`Opened 1 · ${p.name}`, tid ? { action: 'Undo', onAction: () => undoTransaction(tid, id) } : {});
			await loadStock();
			renderView();
			reopenProductIfOpen(id);
		}
		catch (e)
		{
			toast(e.message, { error: true });
		}
	}

	// Change a batch's due date or location
	async function editBatch(i)
	{
		const sheet = $('.sheet.open');
		const id = sheet && sheet.dataset.product;
		const entries = S.ui.sheetEntries || [];
		const b = batchesOf(entries)[i];
		if (!b) return;
		let due = b.due, lid = String(b.locationId);
		const fmt = (d) => (d ? parseDay(d).toLocaleDateString(C.locale, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : 'No due date');
		const r = await dialog(`
			<h3>${nf.format(b.amount)} ${b.open ? 'opened' : 'sealed'}</h3>
			<label class="dlg-label">Due date</label>
			<button class="btn block" data-due>${icon('editDate')}<span>${esc(fmt(due))}</span></button>
			<label class="dlg-label">Location</label>
			<div class="chips">${S.data.locations.map((l) => `<button class="chip ${String(l.id) === lid ? 'on' : ''}" data-loc="${l.id}">${locIcon(l)}${esc(l.name)}</button>`).join('')}</div>
			<div class="dlg-btns"><button class="btn" data-dlg="cancel">Cancel</button><button class="btn primary" data-dlg="ok" disabled>Save</button></div>`, (box) =>
		{
			const sync = () =>
			{
				box.querySelector('[data-due] span').textContent = fmt(due);
				box.querySelectorAll('[data-loc]').forEach((c) => c.classList.toggle('on', c.dataset.loc === lid));
				box.querySelector('[data-dlg="ok"]').disabled = due === b.due && lid === String(b.locationId);
			};
			box.addEventListener('click', async (e) =>
			{
				const l = e.target.closest('[data-loc]');
				if (l) { lid = l.dataset.loc; sync(); }
				if (e.target.closest('[data-due]'))
				{
					const d = await dateDialog({ title: 'Due date', start: due || iso(addDays(today(), 7)), none: !!due });
					if (d) { due = d === NEVER ? '' : d; sync(); }
				}
			});
		});
		if (r !== 'ok') return;
		try
		{
			const fresh = await get(`/stock/products/${id}/entries`);
			for (const old of b.entries)
			{
				const e = fresh.find((x) => x.id == old.id);
				if (e) await putEntry(e, { best_before_date: due || NEVER, location_id: parseInt(lid, 10) });
			}
			toast('Batch updated');
			await loadStock();
			renderView();
			reopenProductIfOpen(id);
		}
		catch (e)
		{
			toast("Couldn't change the stock entry: " + e.message, { error: true });
		}
	}

	async function showCode(id)
	{
		const p = S.data.productsById.get(String(id));
		const sheet = openSheet(`
			<div class="grab"></div>
			<h2>Grocycode</h2>
			<div style="display:grid;place-items:center;gap:12px">
				<div class="qr"><div class="skeleton"></div></div>
				<b>${esc(p.name)}</b>
				<code class="muted">grcy:p:${p.id}</code>
			</div>`);
		try
		{
			const svg = await qrSvg(`grcy:p:${p.id}`);
			const box = sheet.querySelector('.qr');
			if (box) box.innerHTML = svg;
		}
		catch (e)
		{
			const box = sheet.querySelector('.qr');
			if (box) box.innerHTML = `<div class="faint">${esc(e.message)}</div>`;
		}
	}

	// ---------------------------------------------------------------- Edit product

	// Grocy keeps notes as HTML; Basil edits them as plain text
	function htmlToText(html)
	{
		return String(html || '')
			.replace(/<br\s*\/?>\s*<\/p>/gi, '</p>').replace(/<br\s*\/?>/gi, '\n')
			.replace(/<\/(p|div|li|h[1-6])>/gi, '\n').replace(/<li[^>]*>/gi, '• ').replace(/<[^>]*>/g, '')
			.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
			.split('\n').map((l) => l.replace(/\s+$/, '')).join('\n').trim();
	}

	function textToHtml(text)
	{
		text = String(text || '').trim();
		if (!text) return '';
		return text.split('\n').map((l) => (l.trim() ? `<p>${l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>` : '<p><br></p>')).join('');
	}

	// Grocy's less used product settings, behind More settings in Edit product: [key, label, help]. Not
	// Active: no list shows an inactive product, so there'd be no way back to switch it on. Delete instead.
	const MORE_SWITCHES = [
		['treat_opened_as_out_of_stock', 'Opened counts as used up', 'For the low alert, an opened one doesn’t count'],
		['cumulate_min_stock_amount_with_sub_products', 'Sub-products count toward the low alert', 'For a generic product'],
		['not_check_stock_fulfillment_for_recipes', 'Don’t check stock for recipes', 'Recipes treat it as always there, like salt'],
		['disable_open', 'Can’t be opened', 'Hides Open for it'],
		['no_own_stock', 'No stock of its own', 'A generic product that only gathers its sub-products'],
		['hide_on_stock_overview', 'Hide on Stock', 'Left out of the stock overview'],
		// Basil Server's own column (product_fields); grocy keeps it in a custom field
		['bulk', 'Bulk', 'Shows on Basil Bulk’s touch panel']
	];
	const LABEL_TYPES = { 0: 'No label', 1: 'One label', 2: 'A label per unit' };

	// Edit product's pickers fold to one row saying what's chosen, like a custom entity's pick-from-a-list
	// field; tapping it shows the chips, and picking one folds it again. `chips` are .chip buttons with data-v.
	const foldPick = (k, label, chosen, chips) => `<div class="field pick-field" data-fold-field="${k}"><label>${label}</label>
		<button type="button" class="pick-sum" data-fold="${k}" aria-expanded="false"><span>${esc(chosen)}</span>${icon('chevD')}</button>
		<div class="chips" data-pick="${k}">${chips}</div></div>`;

	function foldTo(field, open)
	{
		field.classList.toggle('open', open);
		const b = field.querySelector('[data-fold]');
		b.setAttribute('aria-expanded', open);
		b.querySelector('svg').outerHTML = icon(open ? 'chevU' : 'chevD');
	}

	const locChips = (on, first) => (first ? `<button type="button" class="chip ${on ? '' : 'on'}" data-v="">${esc(first)}</button>` : '')
		+ S.data.locations.map((l) => `<button type="button" class="chip ${String(l.id) === on ? 'on' : ''}" data-v="${l.id}">${locIcon(l)}${esc(l.name)}</button>`).join('');

	// Use first is Grocy's consume location, beside the product's own: using it up without picking a location
	// takes from here first, and Move when opened moves an opened one here. Sent only when changed, like More settings.
	// It always shows a location: while none is set it shows the product's own (st.useFirst), and follows
	// Default location if that changes. Picking that same location again leaves none set, as it was.
	function useFirst(p, st)
	{
		if (!('default_consume_location_id' in p) || S.data.locations.length < 2) return '';
		const chosen = (S.data.locations.find((l) => String(l.id) === st.useFirst) || {}).name || 'None';
		return `${foldPick('default_consume_location_id', 'Use first', chosen, locChips(st.useFirst))}
			${'move_on_open' in p ? `<label class="switch"><input type="checkbox" data-x="move_on_open" data-kind="bool" ${p.move_on_open == 1 ? 'checked' : ''}><span>Move when opened<small>Opening one moves it to its Use first location</small></span></label>` : ''}`;
	}

	// What the folded Due dates section says it holds: "Best before, 7 days"
	const dueSummary = (st) => `${st.due_type === 2 ? 'Expires' : 'Best before'}${st.days === -1 ? ', never due' : st.days > 0 ? `, ${nf.format(st.days)} ${st.days === 1 ? 'day' : 'days'}` : ''}`;

	// The generic product this one is a kind of ("Tortilla Chips" for "Café Style Tortilla Chips"): grocy's parent
	// product. Beside Product group, since both say what kind of thing it is (sabourinj/Basil#52). Saved with
	// More settings' fields (data-x), sent only when changed.
	function genericPick(p)
	{
		if (!('parent_product_id' in p)) return '';
		const generics = S.data.products.filter((x) => x.id != p.id && !x.parent_product_id).sort(byName);
		return `<div class="field"><label>Generic product</label><select data-x="parent_product_id" data-kind="id"><option value="">None</option>${generics.map((r) => `<option value="${r.id}" ${r.id == p.parent_product_id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></div>`;
	}

	function moreFields(p)
	{
		const has = (k) => k in p;
		const unitSel = (k, label) => (has(k) ? `<div class="field"><label>${label}</label><select data-x="${k}" data-kind="id">${S.data.qus.slice().sort(byName).map((q) => `<option value="${q.id}" ${q.id == p[k] ? 'selected' : ''}>${esc(q.name)}</option>`).join('')}</select></div>` : '');
		const pick = (k, label, rows, none) => (has(k) ? `<div class="field"><label>${label}</label><select data-x="${k}" data-kind="id"><option value="">${none}</option>${rows.map((r) => `<option value="${r.id}" ${r.id == p[k] ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></div>` : '');
		const num = (k, label) => (has(k) ? `<div class="field"><label>${label}</label><input type="number" min="0" step="any" inputmode="decimal" data-x="${k}" data-kind="num" value="${p[k] == null ? '' : esc(p[k])}"></div>` : '');
		const sw = ([k, label, help]) => (has(k) ? `<label class="switch"><input type="checkbox" data-x="${k}" data-kind="bool" ${p[k] == 1 ? 'checked' : ''}><span>${label}<small>${help}</small></span></label>` : '');
		return `
			<details class="more-fields">
				<summary>${icon('chevD')}More settings</summary>
				<label class="dlg-label">Units</label>
				<div class="field-grid">${unitSel('qu_id_stock', 'Kept in')}${unitSel('qu_id_purchase', 'Bought in')}${unitSel('qu_id_consume', 'Used in')}${unitSel('qu_id_price', 'Priced per')}</div>
				<div class="set-sub">Unit conversions for ${esc(p.name)}</div>
				<div data-convs>${convRows(p.id)}</div>
				<button type="button" class="chip" data-act="edit-conv" data-product="${p.id}">${icon('plus')}Add conversion</button>
				${flag('STOCK_PRICE_TRACKING') && has('shopping_location_id') ? `<label class="dlg-label">Where</label>
				<div class="field-grid">${pick('shopping_location_id', 'Usual store', S.data.stores, 'None')}</div>` : ''}
				<label class="dlg-label">Amounts</label>
				<div class="field-grid">${num('quick_consume_amount', 'Quick use amount')}${num('quick_open_amount', 'Quick open amount')}${num('calories', 'Calories per unit')}</div>
				${has('enable_tare_weight_handling') ? `${sw(['enable_tare_weight_handling', 'Weigh it in its container', 'Amounts are the scale reading, less the container’s weight'])}
				<div class="field-grid">${num('tare_weight', 'Container weight')}</div>` : ''}
				<label class="dlg-label">Behaviour</label>
				${MORE_SWITCHES.map(sw).join('')}
				${flag('LABEL_PRINTER') && has('default_stock_label_type') ? `<label class="dlg-label">Labels</label>
				<div class="field"><label>When it’s bought</label><select data-x="default_stock_label_type" data-kind="int">${Object.entries(LABEL_TYPES).map(([k, v]) => `<option value="${k}" ${k == p.default_stock_label_type ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
				${sw(['auto_reprint_stock_label', 'Reprint when it changes', 'A new label when it’s opened, frozen or thawed'])}` : ''}
			</details>
			<details class="more-fields" data-barcodes>
				<summary>${icon('chevD')}Barcodes<span class="faint" data-barcode-count>${barcodeCount(p.id)}</span></summary>
				<div data-barcode-rows>${barcodeRows(p.id)}</div>
				<button type="button" class="chip" data-act="edit-barcode" data-product="${p.id}">${icon('plus')}Add barcode</button>
			</details>`;
	}

	// A product's barcodes, one row each: a single can and its 6-pack can both scan to it. Each row
	// opens to edit or delete; changes are saved at once, apart from the product's Save changes.
	const barcodesOf = (productId) => S.data.barcodes.filter((b) => b.product_id == productId);
	const barcodeCount = (productId) => (barcodesOf(productId).length ? ' · ' + barcodesOf(productId).length : '');

	function barcodeSub(b)
	{
		const p = S.data.productsById.get(String(b.product_id));
		const amount = parseFloat(b.amount);
		const parts = [];
		if (amount > 0) parts.push(`Scans as ${nf.format(amount)} ${B.quName(b.qu_id || (p && p.qu_id_stock), amount)}`);
		if (b.note) parts.push(b.note);
		if (C.productFields && b.auto_print_label == 1) parts.push('Prints a label');
		return parts.join(' · ');
	}

	function barcodeRows(productId)
	{
		return barcodesOf(productId).map((b) => `<button type="button" class="set-row" data-act="edit-barcode" data-id="${b.id}"><span class="ico">${icon('barcode')}</span><span><b>${esc(b.barcode)}</b>${barcodeSub(b) ? `<small>${esc(barcodeSub(b))}</small>` : ''}</span></button>`).join('')
			|| '<p class="faint" style="margin:2px 4px 8px">No barcodes yet. Add one to scan it straight to this product.</p>';
	}

	async function editBarcode(el)
	{
		const sheet = $('.sheet.open');
		const b = el.dataset.id ? S.data.barcodes.find((x) => x.id == el.dataset.id) : null;
		const pid = b ? b.product_id : el.dataset.product;
		const p = S.data.productsById.get(String(pid));
		if (!p) return;
		const units = S.data.qus.slice().sort(byName);
		const unitId = b && b.qu_id ? b.qu_id : p.qu_id_stock;
		let box;
		const r = await dialog(`
			${B.dlgTitle(b ? 'Edit barcode' : 'Add barcode', b && 'Delete barcode')}
			<p class="faint" style="margin-top:-4px">For ${esc(p.name)}</p>
			<div class="field"><label>Barcode</label><input data-code value="${esc(b ? b.barcode : '')}" maxlength="100" inputmode="numeric" autocomplete="off" spellcheck="false" placeholder="0123456789012"></div>
			<div class="field-grid">
				<div class="field"><label>One scan is</label><input data-amount type="number" min="0" step="any" inputmode="decimal" value="${b && b.amount != null ? esc(b.amount) : ''}" placeholder="1"></div>
				<div class="field"><label>Unit</label><select data-unit>${units.map((q) => `<option value="${q.id}" ${q.id == unitId ? 'selected' : ''}>${esc(q.name)}</option>`).join('')}</select></div>
			</div>
			<div class="field"><label>Note</label><input data-note value="${esc(b ? b.note || '' : '')}" maxlength="200" placeholder="6-pack"></div>
			${C.productFields ? `<label class="switch"><input type="checkbox" data-print ${b && b.auto_print_label == 1 ? 'checked' : ''}><span>Auto print label<small>Scanning it prints the product’s label</small></span></label>` : ''}
			<p class="faint" data-err role="alert" style="color:var(--danger);margin:0 4px 8px" hidden></p>
			<div class="dlg-btns"><button class="btn" data-dlg="cancel">Cancel</button><button class="btn primary" type="button" data-save>Save</button></div>`, (d, done) =>
		{
			box = d;
			const err = d.querySelector('[data-err]');
			const save = () =>
			{
				const code = d.querySelector('[data-code]').value.trim();
				const clash = code && S.data.barcodes.find((x) => x.barcode === code && (!b || x.id != b.id));
				const other = clash && S.data.productsById.get(String(clash.product_id));
				const msg = !code ? 'Give the barcode.'
					: clash ? `That barcode is already ${other && other.id != p.id ? 'on ' + other.name : 'on this product'}.` : '';
				err.textContent = msg;
				err.hidden = !msg;
				if (msg) return d.querySelector('[data-code]').focus();
				done('ok');
			};
			d.querySelector('[data-save]').addEventListener('click', save);
			d.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); save(); } });
			setTimeout(() => d.querySelector('[data-code]').focus(), 50);
		});
		if (r !== 'ok' && r !== 'delete') return;
		try
		{
			if (r === 'delete')
			{
				if (!await confirmDialog({ title: `Delete barcode ${b.barcode}?`, body: 'Scanning it won’t find this product any more.', ok: 'Delete', danger: true })) return;
				await del(`/objects/product_barcodes/${b.id}`);
				toast(`Deleted barcode ${b.barcode}`);
			}
			else
			{
				const typed = box.querySelector('[data-code]').value.trim();
				// A GS1 QR or Data Matrix code is saved as the GTIN inside (gs1.js), which every scan of it finds
				const gs1 = window.BasilGs1 ? window.BasilGs1.parse(typed) : null;
				const code = gs1 ? gs1.gtin : typed;
				const amount = parseFloat(box.querySelector('[data-amount]').value);
				const body = { product_id: parseInt(p.id, 10), barcode: code, amount: amount > 0 ? amount : null,
					qu_id: parseInt(box.querySelector('[data-unit]').value, 10) || null, note: box.querySelector('[data-note]').value.trim() };
				const print = box.querySelector('[data-print]');
				if (print) body.auto_print_label = print.checked ? 1 : 0;
				if (b) await put(`/objects/product_barcodes/${b.id}`, body);
				else await post('/objects/product_barcodes', body);
				toast(b ? `Saved barcode ${code}` : `Added barcode ${code}`);
			}
		}
		catch (e)
		{
			toast(e.message || 'The server refused the change', { error: true });
			return;
		}
		await loadStock().catch(() => {});
		if (sheet && sheet.isConnected)
		{
			const rows = sheet.querySelector('[data-barcode-rows]'), count = sheet.querySelector('[data-barcode-count]');
			if (rows) rows.innerHTML = barcodeRows(p.id);
			if (count) count.textContent = barcodeCount(p.id);
		}
	}

	function convRows(productId)
	{
		const convs = S.data.conversions.filter((c) => c.product_id == productId);
		return convs.map((c) => `<button type="button" class="set-row" data-act="edit-conv" data-id="${c.id}"><span class="ico">${icon('swap')}</span><span><b>1 ${esc(B.quName(c.from_qu_id, 1))} = ${nf.format(parseFloat(c.factor) || 0)} ${esc(B.quName(c.to_qu_id, parseFloat(c.factor)))}</b></span></button>`).join('')
			|| '<p class="faint" style="margin:2px 4px 8px">None of its own. Conversions for every product still apply.</p>';
	}

	async function editConv(el)
	{
		const sheet = $('.sheet.open');
		const pid = sheet && sheet.dataset.product;
		if (!B.editConversion || !pid) return;
		await B.editConversion(el.dataset.id || null, pid);
		const box = sheet.querySelector('[data-convs]');
		if (box) box.innerHTML = convRows(pid);
	}

	function openEdit(id)
	{
		const p = S.data.productsById.get(String(id));
		if (!p) return;
		const st = {
			name: p.name, location_id: String(p.location_id), product_group_id: p.product_group_id ? String(p.product_group_id) : '',
			min: parseFloat(p.min_stock_amount) || 0, due_type: p.due_type == 2 ? 2 : 1,
			days: parseInt(p.default_best_before_days, 10) || 0, open: parseInt(p.default_best_before_days_after_open, 10) || 0,
			freeze: parseInt(p.default_best_before_days_after_freezing, 10) || 0, thaw: parseInt(p.default_best_before_days_after_thawing, 10) || 0,
			noFreeze: p.should_not_be_frozen == 1, notes: htmlToText(p.description), brand: p.brand || '', x: {}
		};
		// Use first: none set (follows the product's location) or the one set
		st.useFirstFollows = !p.default_consume_location_id;
		st.useFirst = st.useFirstFollows ? st.location_id : String(p.default_consume_location_id);
		const locName = (v) => (S.data.locations.find((l) => String(l.id) === v) || {}).name || 'None';
		const grpName = (v) => (v && (S.data.groups.find((g) => String(g.id) === v) || {}).name) || 'Ungrouped';
		const dayField = (k, label) => `<div class="field"><label>${label}</label><input type="number" min="0" inputmode="numeric" data-f="${k}" value="${st[k] || ''}" placeholder="0 (off)"></div>`;
		const sheet = openSheet(`
			<div class="grab"></div>
			<div class="edit-head">
				<span data-act="edit-photo" data-id="${p.id}" title="Change picture">${thumb(p, 160, 'lg')}<i>${icon('camera')}</i></span>
				<div><h2 style="margin:0">Edit product</h2><div class="muted">${esc(p.name)}</div></div>
				<button class="icon-btn danger" data-act="edit-delete" data-id="${p.id}" title="Delete product">${icon('trash')}</button>
			</div>
			${B.flagged(p, 'do_not_buy') ? `<div class="banner red">${icon('alert')}Marked Do Not Buy</div>` : ''}
			<form id="edit-form">
				<div class="field"><label>Item name</label><input data-f="name" value="${esc(st.name)}" maxlength="120"></div>
				${C.productBrand ? `<div class="field"><label>Brand</label><input data-f="brand" value="${esc(st.brand)}" maxlength="80" list="edit-brands" autocomplete="off">${B.brandList('edit-brands')}</div>` : ''}
				${foldPick('location_id', 'Default location', locName(st.location_id), locChips(st.location_id))}
				${useFirst(p, st)}
				${foldPick('product_group_id', 'Product group', grpName(st.product_group_id), `${S.data.groups.map((g) => `<button type="button" class="chip ${String(g.id) === st.product_group_id ? 'on' : ''}" data-v="${g.id}">${esc(g.name)}</button>`).join('')}<button type="button" class="chip ${st.product_group_id ? '' : 'on'}" data-v="">Ungrouped</button>`)}
				${genericPick(p)}
				<label class="dlg-label">Low alert at</label>
				<div class="stepper small"><div class="what"><div class="big" data-out="min">${nf.format(st.min)}</div><div class="muted">${esc(B.quName(p.qu_id_stock, 2))}</div></div>
					<button type="button" class="round" data-step="-1">${icon('minus')}</button><button type="button" class="round" data-step="1">${icon('plus')}</button></div>
				<details class="more-fields" data-due>
					<summary>${icon('chevD')}Due dates<span class="faint" data-due-sum> · ${esc(dueSummary(st))}</span></summary>
					<div class="seg" data-pick="due_type"><button type="button" class="${st.due_type === 1 ? 'on' : ''}" data-v="1">Best before</button><button type="button" class="${st.due_type === 2 ? 'on' : ''}" data-v="2">Expires</button></div>
					<label class="switch"><input type="checkbox" data-f="never" ${st.days === -1 ? 'checked' : ''}><span>Never due</span></label>
					<div class="field-grid" data-due-grid>
						${st.days === -1 ? '' : dayField('days', 'Due after (days)')}
						${dayField('open', 'After opening')}${dayField('freeze', 'After freezing')}${dayField('thaw', 'After thawing')}
					</div>
					<label class="switch"><input type="checkbox" data-f="noFreeze" ${st.noFreeze ? 'checked' : ''}><span>Don’t freeze</span></label>
				</details>
				<details class="more-fields" data-notes ${st.notes ? 'open' : ''}>
					<summary>${icon('chevD')}Notes</summary>
					<div class="field"><textarea data-f="notes" rows="3" aria-label="Notes">${esc(st.notes)}</textarea></div>
				</details>
				${moreFields(p)}
				<div class="dlg-btns"><button type="button" class="btn" data-act="close-sheet">Cancel</button><button type="button" class="btn primary" data-act="edit-save" data-id="${p.id}">Save changes</button></div>
			</form>`);
		sheet.dataset.product = id;
		sheet._edit = st;
		const dueSum = () => { sheet.querySelector('[data-due-sum]').textContent = ` · ${dueSummary(st)}`; };
		// A picked chip: on in its row, and named in the folded field
		const showPick = (chip, fold = true) =>
		{
			chip.parentNode.querySelectorAll('[data-v]').forEach((c) => c.classList.toggle('on', c === chip));
			const field = chip.closest('.pick-field');
			if (!field) return;
			field.querySelector('[data-fold] span').textContent = chip.textContent.trim();
			if (fold) foldTo(field, false);
		};
		// None set, and the product's own location picked: still none set. Any other location is set,
		// the product's own included once one was set, so that one stays first even if Default location moves.
		const pickUseFirst = (v) =>
		{
			const k = 'default_consume_location_id';
			const was = p.default_consume_location_id ? String(p.default_consume_location_id) : '';
			st.useFirst = v;
			st.useFirstFollows = !was && v === st.location_id;
			if (st.useFirstFollows || v === was) delete st.x[k];
			else st.x[k] = parseInt(v, 10);
		};
		sheet.addEventListener('click', (e) =>
		{
			const toggle = e.target.closest('[data-fold]');
			if (toggle)
			{
				const field = toggle.closest('.pick-field');
				const open = !field.classList.contains('open');
				sheet.querySelectorAll('.pick-field.open').forEach((f) => foldTo(f, false));
				foldTo(field, open);
			}
			const chip = e.target.closest('[data-pick] [data-v]');
			if (chip)
			{
				const k = chip.parentNode.dataset.pick;
				// Use first is one of More settings' fields: sent only when changed
				if (k === 'default_consume_location_id') pickUseFirst(chip.dataset.v);
				else st[k] = k === 'due_type' ? parseInt(chip.dataset.v, 10) : chip.dataset.v;
				showPick(chip);
				// Use first follows Default location while none is set
				if (k === 'location_id' && st.useFirstFollows)
				{
					st.useFirst = st.location_id;
					const same = sheet.querySelector(`[data-pick="default_consume_location_id"] [data-v="${st.location_id}"]`);
					if (same) showPick(same, false);
				}
				if (k === 'due_type') dueSum();
			}
			const step = e.target.closest('[data-step]');
			if (step)
			{
				st.min = Math.max(0, st.min + parseInt(step.dataset.step, 10));
				sheet.querySelector('[data-out="min"]').textContent = nf.format(st.min);
			}
		});
		// More settings: only what was changed is sent
		const more = (e) =>
		{
			const k = e.target.dataset.x;
			if (!k) return;
			const kind = e.target.dataset.kind, v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
			st.x[k] = kind === 'bool' ? (v ? 1 : 0) : kind === 'id' ? (v ? parseInt(v, 10) : null) : kind === 'int' ? parseInt(v, 10) || 0 : v === '' ? null : parseFloat(v);
		};
		sheet.addEventListener('change', more);
		sheet.addEventListener('input', (e) =>
		{
			more(e);
			const f = e.target.dataset.f;
			if (!f) return;
			if (f === 'never')
			{
				st.days = e.target.checked ? -1 : 0;
				const grid = sheet.querySelector('[data-due-grid]');
				const first = grid.querySelector('[data-f="days"]');
				if (e.target.checked && first) first.closest('.field').remove();
				if (!e.target.checked && !first) grid.insertAdjacentHTML('afterbegin', dayField('days', 'Due after (days)'));
			}
			else if (f === 'noFreeze') st.noFreeze = e.target.checked;
			else if (['days', 'open', 'freeze', 'thaw'].includes(f)) st[f] = parseInt(e.target.value, 10) || 0;
			else st[f] = e.target.value;
			if (f === 'never' || f === 'days') dueSum();
		});
	}

	async function saveEdit(id)
	{
		const sheet = $('.sheet.open');
		const st = sheet && sheet._edit;
		const p = S.data.productsById.get(String(id));
		if (!st || !p) return;
		if (!st.name.trim()) return toast('Give it a name.', { error: true });
		const body = {
			name: st.name.trim(), description: textToHtml(st.notes), location_id: parseInt(st.location_id, 10), min_stock_amount: st.min,
			product_group_id: st.product_group_id ? parseInt(st.product_group_id, 10) : null,
			default_best_before_days: st.days, default_best_before_days_after_open: st.open, default_best_before_days_after_freezing: st.freeze,
			default_best_before_days_after_thawing: st.thaw, due_type: st.due_type, should_not_be_frozen: st.noFreeze ? 1 : 0
		};
		// Basil Server only: grocy has no brand
		if (C.productBrand && st.brand.trim() !== (p.brand || '')) body.brand = st.brand.trim() || null;
		Object.assign(body, st.x);
		// Move when opened needs a location set to move to: with none set it would move nothing, so it gets
		// the one Use first shows, the product's own
		const moves = 'move_on_open' in st.x ? st.x.move_on_open === 1 : p.move_on_open == 1;
		if (moves && st.useFirstFollows && 'default_consume_location_id' in p) body.default_consume_location_id = body.location_id;
		// Untouched notes keep Grocy's own formatting
		if (st.notes.trim() === htmlToText(p.description)) delete body.description;
		try
		{
			try { await put(`/objects/products/${id}`, body); }
			catch (e)
			{
				if (e.status !== 400 || body.product_group_id !== null) throw e;
				await put(`/objects/products/${id}`, Object.assign(body, { product_group_id: '' }));
			}
			closeSheet();
			toast(`Saved ${body.name}`);
			await loadStock();
			renderView();
			// You stay where you were, to edit the next one; if the edit moved this one (a new name in a list
			// sorted by name), it's brought to the middle, clear of a phone's tab bar
			const card = $(`#stock-list [data-act="product"][data-id="${CSS.escape(String(id))}"]`);
			const r = card && card.getBoundingClientRect();
			if (r && (r.top < 0 || r.bottom > innerHeight - 80)) card.scrollIntoView({ block: 'center' });
		}
		catch (e)
		{
			toast("Couldn't save: " + e.message, { error: true });
		}
	}

	// What deleting a product takes with it besides its stock (the server's cascade_product_removal): its
	// lines in recipes, its purchases in the history, its meal plan entries and its shopping list items.
	// One that can't be read (no access) counts as none. As on Android and iOS.
	async function deleteImpact(id)
	{
		const q = (path) => get(path).catch(() => []);
		const [pos, recipes, purchases, plan, shop] = await Promise.all([
			q(`/objects/recipes_pos?query[]=product_id=${id}`),
			q('/objects/recipes?query[]=type=normal'),
			q(`/objects/stock_log?query[]=product_id=${id}&query[]=transaction_type=purchase&query[]=undone=0`),
			q(`/objects/meal_plan?query[]=product_id=${id}&query[]=type=product`),
			q(`/objects/shopping_list?query[]=product_id=${id}`)
		]);
		const used = new Set(pos.map((r) => String(r.recipe_id)));
		return {
			recipes: recipes.filter((r) => used.has(String(r.id))).map((r) => r.name).sort((a, b) => a.localeCompare(b)),
			purchases: purchases.length, mealPlan: plan.length, shopping: shop.length
		};
	}

	// "This removes the product and all its stock. It also comes out of 2 recipes (Chili, Tacos), ..."
	// With i.stock (what's in stock, read just before: Activity's To review), it starts "Milk has 2 gallons in stock."
	function deleteWarning(i, name)
	{
		const has = i.stock ? `${name || 'It'} has ${i.stock} in stock. ` : '';
		const s = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
		const names = i.recipes.slice(0, 3).join(', ') + (i.recipes.length > 3 ? ` and ${i.recipes.length - 3} more` : '');
		const parts = [
			i.recipes.length && `comes out of ${s(i.recipes.length, 'recipe')} (${names})`,
			i.purchases && `takes ${i.purchases === 1 ? 'its purchase' : `its ${i.purchases} purchases`} out of your history`,
			i.mealPlan && 'comes off the meal plan',
			i.shopping && 'comes off the shopping list'
		].filter(Boolean);
		const also = parts.length ? ` It also ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0]}.` : '';
		return `${has}This removes the product and all its stock.${also} It can't be undone.`;
	}

	async function deleteProduct(id)
	{
		const p = S.data.productsById.get(String(id));
		const body = deleteWarning(await deleteImpact(id));
		if (!await confirmDialog({ icon: 'trash', danger: true, title: `Delete ${p.name}?`, ok: 'Delete', body })) return;
		try
		{
			await del(`/objects/products/${id}`);
			closeSheet();
			toast(`Deleted ${p.name}`);
			await loadStock();
			renderView();
		}
		catch (e)
		{
			toast(e.message, { error: true });
		}
	}

	async function editPhoto(id)
	{
		const p = S.data.productsById.get(String(id));
		const file = await photoMenu({ title: p.name });
		if (!file) return;
		toast(`Adding the photo to ${p.name}`);
		try
		{
			await setProductPicture(id, file);
			await loadStock();
			renderView();
			const sheet = $('.sheet.open');
			if (sheet && sheet._edit) sheet.querySelector('.edit-head .thumb').outerHTML = thumb(S.data.productsById.get(String(id)), 160, 'lg');
		}
		catch (e)
		{
			toast("Couldn't add the photo: " + e.message, { error: true });
		}
	}

	// ---------------------------------------------------------------- events

	// Opens the product with this barcode or Grocycode
	// quiet: a typed word that might be a code, where finding nothing just leaves the search as it is
	async function findByBarcode(code, quiet)
	{
		code = String(code).trim();
		if (!code) return;
		try
		{
			const r = (await B.productByBarcode(code)).info;
			openProduct(r.product.id);
		}
		catch (e)
		{
			const missing = e.status === 400 || /not.*found|no product/i.test(e.message);
			// Not a product's: it may be a custom item's label (Basil Server)
			const found = missing && C.itemLabels && B.findItem ? await B.findItem(code).catch(() => null) : null;
			if (found) return B.openFound(found);
			if (quiet && missing) return;
			toast(missing ? `No product has barcode ${code}.` : e.message, { error: true });
		}
	}

	B.views.stock = renderStock;

	Object.assign(actions, {
		loc: (el) => { S.ui.loc = S.ui.loc === el.dataset.id && el.dataset.id !== 'all' ? 'all' : el.dataset.id; renderStockDynamic(); },
		group: (el) => { S.ui.group = S.ui.group === el.dataset.id && el.dataset.id !== 'all' ? 'all' : el.dataset.id; renderStockDynamic(); },
		'toggle-all': () => { S.ui.showAll = !S.ui.showAll; renderStockDynamic(); },
		'stock-view': (el) => { setPref('stockView', el.dataset.v); renderStockDynamic(); },
		'only-low': () => { S.ui.onlyLow = !S.ui.onlyLow; renderStockDynamic(); },
		'only-due': () => { S.ui.onlyDue = !S.ui.onlyDue; renderStockDynamic(); },
		'stock-clear': () => { Object.assign(S.ui, { q: '', loc: 'all', group: 'all', onlyLow: false, onlyDue: false, showAll: true }); renderView(); },
		'clear-q': () => { S.ui.q = ''; renderView(); $('#stock-q').focus(); },
		'cam-search': () => B.openCameraSheet((code) => { S.ui.q = ''; return findByBarcode(code); }),
		product: (el) => openProduct(el.dataset.id),
		photo: (el) => viewPhoto(el.dataset.path),
		'p-add': (el) => stockAction('p-add', el.dataset.id, el.dataset.loc),
		'p-consume': (el) => stockAction('p-consume', el.dataset.id, el.dataset.loc),
		'p-spoil': (el) => stockAction('p-spoil', el.dataset.id),
		'p-open': (el) => openOne(el.dataset.id),
		'p-print': (el) => printLabel(el.dataset.id),
		'p-code': (el) => showCode(el.dataset.id),
		'p-edit': (el) => openEdit(el.dataset.id),
		'p-history': (el) => stockHistory(el.dataset.id),
		batch: (el) => editBatch(parseInt(el.dataset.i, 10)),
		'edit-save': (el) => saveEdit(el.dataset.id),
		'edit-delete': (el) => deleteProduct(el.dataset.id),
		'edit-conv': (el) => editConv(el),
		'edit-barcode': (el) => editBarcode(el),
		'edit-photo': (el) => editPhoto(el.dataset.id),
		'close-sheet': () => closeSheet()
	});

	const onStockSearch = debounce(() => renderStockDynamic(), 120);
	document.addEventListener('input', (e) =>
	{
		if (e.target.id !== 'stock-q') return;
		const hadQ = !!S.ui.q;
		S.ui.q = e.target.value;
		if (hadQ !== !!S.ui.q)
		{
			// swap the clear button in/out without losing focus
			const pos = e.target.selectionStart;
			renderView();
			const i = $('#stock-q');
			i.focus();
			i.setSelectionRange(pos, pos);
		}
		else onStockSearch();
	});

	document.addEventListener('keydown', (e) =>
	{
		// A barcode or Grocycode in the stock search opens that product
		if (e.target.id === 'stock-q' && e.key === 'Enter')
		{
			const v = e.target.value.trim();
			if (/^(\d{6,}|grcy:\S+)$/i.test(v)) findByBarcode(v);
			// An item label's code, like BK-0001
			else if (C.itemLabels && /^[^\s]*\d[^\s]*$/.test(v)) findByBarcode(v, true);
		}
		if (e.target.id === 'stock-q' && e.key === 'Escape') { e.target.blur(); }
		// Enter or space on a product card opens it
		if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset && e.target.dataset.act === 'product' && e.target.getAttribute('role') === 'button')
		{
			e.preventDefault();
			openProduct(e.target.dataset.id);
		}
		// "/" jumps to search, like most modern web apps
		if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && S.route === 'stock')
		{
			e.preventDefault();
			$('#stock-q').focus();
		}
	});

	Object.assign(B, { deleteImpact, deleteWarning, renderStock, renderStockDynamic, openProduct, reopenProductIfOpen, stockAction, undoTransaction, showCode, findByBarcode,
		rankProducts, mark, htmlToText, textToHtml, openEdit, batchesOf, scoped, sortRows, rowLocs, labelChoices, tryLadder, dueFor, isFreezer, locIcon,
		foldPick, foldTo, locChips });
})(window.Basil);
