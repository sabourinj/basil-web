/* Basil Web: produce without a barcode, picked by name or the PLU code on its sticker (IFPS
 * codes, from ifpsglobal.com), as in Basil for Android. Loaded after app.js and scan.js. */
(function (B)
{
	'use strict';
	const { S, ASSETS, get, post, esc, $, nf, icon, openSheet, closeSheet, toast, actions, loadStock, prefs } = B;

	const RECENT_KEY = 'basil.produce.recent';
	const CATS = ['Fruits', 'Vegetables', 'Herbs', 'Nuts', 'Dried Fruits'];
	let catalog = null;

	// ---------------------------------------------------------------- the catalogue

	const title = (s) => s.toLowerCase().replace(/(^|[\s-])\S/g, (c) => c.toUpperCase());
	const noParens = (s) => s.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
	const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
	const stem = (w) => (w.length > 4 && w.endsWith('es') ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);

	const KEYWORDS = [
		['WATERMELON', '🍉'], ['PINEAPPLE', '🍍'], ['BITTER MELON', '🥒'], ['APPLE', '🍎'], ['PEAR', '🍐'], ['BANANA', '🍌'], ['PLANTAIN', '🍌'], ['LEMON', '🍋'], ['LIME', '🍋'],
		['ORANGE', '🍊'], ['TANGERINE', '🍊'], ['TANGELO', '🍊'], ['MANDARIN', '🍊'], ['KUMQUAT', '🍊'], ['GRAPEFRUIT', '🍊'], ['GRAPE', '🍇'], ['RAISIN', '🍇'], ['CURRANT', '🍇'],
		['STRAWBERR', '🍓'], ['BLUEBERR', '🫐'], ['BERR', '🫐'], ['CHERR', '🍒'], ['PEACH', '🍑'], ['NECTARINE', '🍑'], ['APRICOT', '🍑'], ['PLUM', '🍑'], ['PRUNE', '🍑'],
		['MANGO', '🥭'], ['COCONUT', '🥥'], ['KIWI', '🥝'], ['MELON', '🍈'], ['TOMATO', '🍅'], ['TAMARILLO', '🍅'], ['EGGPLANT', '🍆'], ['AVOCADO', '🥑'],
		['BROCCOLI', '🥦'], ['CAULIFLOWER', '🥦'], ['GAI LAN', '🥦'], ['CUCUMBER', '🥒'], ['GOURD', '🥒'], ['ZUCCHINI', '🥒'], ['CORN', '🌽'], ['CARROT', '🥕'], ['PARSNIP', '🥕'],
		['GARLIC', '🧄'], ['ONION', '🧅'], ['LEEK', '🧅'], ['SHALLOT', '🧅'], ['SWEET POTATO', '🍠'], ['YAM', '🍠'], ['POTATO', '🥔'], ['GINGER', '🫚'], ['GALANGAL', '🫚'],
		['CHESTNUT', '🌰'], ['PEANUT', '🥜'], ['MUSHROOM', '🍄'], ['PEAS', '🫛'], ['BEANS', '🫘'], ['CHICKPEA', '🫘'], ['OLIVE', '🫒'], ['PUMPKIN', '🎃'], ['SQUASH', '🎃'],
		['LETTUCE', '🥬'], ['CABBAGE', '🥬'], ['CHOY', '🥬'], ['KALE', '🥬'], ['CHARD', '🥬'], ['SPINACH', '🥬'], ['GREENS', '🥬'], ['CELERY', '🥬'], ['SPROUT', '🌱'], ['ASPARAGUS', '🌱'],
		['CACTUS', '🌵'], ['ALOE', '🌵'], ['SUGAR CANE', '🎋'], ['SALAD', '🥗']
	];
	const BY_CAT = { Fruits: '🍈', Vegetables: '🥬', Herbs: '🌿', Nuts: '🥜', 'Dried Fruits': '🍇' };
	const HOT = /HOT|CHIL|JALAPE|HABANERO|SERRANO|POBLANO|ANAHEIM|TABASCO|WAX|CAYENNE|THAI|SCOTCH/;

	function emojiFor(it)
	{
		const c = it.commodity.toUpperCase(), v = it.variety.toUpperCase();
		if (c.includes('PEPPER')) return HOT.test(v) ? '🌶️' : '🫑';
		if (c.includes('APPLE') && /GRANNY|GREEN/.test(v)) return '🍏';
		if (c.includes('MELON') && v.includes('WATERMELON')) return '🍉';
		const k = KEYWORDS.find(([w]) => c.includes(w));
		return k ? k[1] : BY_CAT[it.category] || '🧺';
	}

	async function loadCatalog()
	{
		if (catalog) return catalog;
		const r = await fetch(ASSETS + 'produce/plu_codes.tsv');
		if (!r.ok) throw new Error('The produce list couldn’t load.');
		const text = await r.text();
		catalog = text.split('\n').filter((l) => l.trim() && !l.startsWith('#')).map((l) =>
		{
			const [code, category, commodity, variety, size, aka] = l.replace(/\r$/, '').split('\t').map((x) => (x || '').trim());
			const name = title(noParens(commodity).split(/[/,]/)[0].trim());
			const it = { code, category, commodity, variety, size, aka, name, detail: [variety, size].filter(Boolean).join(' · ') };
			it.emoji = emojiFor(it);
			it.hay = norm([commodity, variety, size, aka, category].join(' '));
			return it;
		}).sort((a, b) => a.name.localeCompare(b.name) || a.variety.localeCompare(b.variety) || a.code.localeCompare(b.code));
		return catalog;
	}

	// The Grocy product name for a pick: "Bananas (Yellow)", "Organic Avocados (Hass, Large)"
	function grocyName(it, organic)
	{
		const extra = [noParens(it.variety), it.size].filter(Boolean).join(', ');
		return ((organic ? 'Organic ' : '') + it.name + (extra ? ` (${extra})` : '')).slice(0, 120);
	}

	const plu = (it, organic) => (organic ? '9' : '') + it.code;

	// What Grocy has: PLU barcodes and how much of each is in stock
	function inGrocy()
	{
		const m = new Map();
		for (const b of S.data.barcodes || [])
		{
			if (!/^(\d{4}|9\d{4})$/.test(b.barcode)) continue;
			const r = S.data.rowsById.get(String(b.product_id));
			m.set(b.barcode, { productId: b.product_id, amount: r ? r.amount : 0 });
		}
		return m;
	}

	function search(q, cat)
	{
		let list = catalog.filter((it) => !cat || it.category === cat);
		q = q.trim();
		if (!q) return list;
		if (/^\d+$/.test(q))
		{
			const code = /^9\d{4}$/.test(q) ? q.slice(1) : q;
			return list.filter((it) => it.code.startsWith(code)).sort((a, b) => a.code.localeCompare(b.code));
		}
		const words = norm(q).split(' ').filter(Boolean).map(stem);
		list = list.filter((it) => words.every((w) => it.hay.includes(w)));
		const first = words[0] || '';
		const rank = (it) => (norm(it.name).startsWith(first) ? 0 : norm(it.name).includes(first) ? 1 : 2);
		return list.sort((a, b) => rank(a) - rank(b));
	}

	const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch (e) { return []; } };
	function remember(code)
	{
		localStorage.setItem(RECENT_KEY, JSON.stringify([code].concat(recent().filter((c) => c !== code)).slice(0, 12)));
	}

	// ---------------------------------------------------------------- the sheet

	// o.mode: purchase | consume | open | stock | transfer; o.forList with o.onPick(productId, count)
	async function openProduce(o)
	{
		o = o || {};
		const st = { q: '', cat: '', pick: null, organic: false, count: 1, mode: o.forList ? 'list' : o.mode || 'purchase', onPick: o.onPick };
		const sheet = openSheet('<div class="grab"></div><h2>Produce</h2><div class="skeleton"></div>');
		sheet.classList.add('produce');
		sheet._produce = st;
		try { await loadCatalog(); }
		catch (e) { sheet.innerHTML = `<div class="grab"></div><h2>Produce</h2><div class="empty">${esc(e.message)}</div>`; return; }
		if (!sheet.isConnected) return;
		drawPick(sheet);
	}

	function rowHtml(it, organic, have)
	{
		const code = plu(it, organic);
		return `<button class="sugg produce-row" data-act="pr-pick" data-code="${it.code}" data-organic="${organic ? 1 : ''}">
			<span class="emoji">${it.emoji}</span>
			<span>${organic ? 'Organic ' : ''}${esc(it.name)}<small>${esc(it.detail || it.category)}${have ? ` · <b class="${have.amount > 0 ? '' : 'red'}">${have.amount > 0 ? nf.format(have.amount) + ' in stock' : 'None in stock'}</b>` : ''}</small></span>
			<em>${code}</em></button>`;
	}

	function drawPick(sheet)
	{
		const st = sheet._produce;
		const consume = st.mode === 'consume' || st.mode === 'stock';
		sheet.innerHTML = `
			<div class="grab"></div>
			<h2>Produce</h2>
			<p class="muted" style="margin-top:-6px">${consume ? 'What’s in stock, by name or the code on its sticker' : 'Pick it by name, or by the 4-digit code on its sticker'}</p>
			<label class="search">${icon('search')}<input id="pr-q" autocomplete="off" placeholder="Banana, Honeycrisp or 4011" value="${esc(st.q)}"></label>
			<div class="scroller" style="margin:10px 0">
				<button class="chip ${st.cat ? '' : 'on'}" data-act="pr-cat" data-id="">All</button>
				${CATS.map((c) => `<button class="chip ${st.cat === c ? 'on' : ''}" data-act="pr-cat" data-id="${c}">${c}</button>`).join('')}
			</div>
			<div id="pr-list" class="produce-list"></div>`;
		const q = $('#pr-q', sheet);
		q.addEventListener('input', () => { st.q = q.value; drawList(sheet); });
		q.addEventListener('keydown', (e) =>
		{
			if (e.key !== 'Enter') return;
			const rows = sheet.querySelectorAll('[data-act="pr-pick"]');
			if (rows.length === 1) rows[0].click();
		});
		drawList(sheet);
		if (matchMedia('(pointer: fine)').matches) setTimeout(() => q.focus(), 50);
	}

	function drawList(sheet)
	{
		const st = sheet._produce;
		const box = $('#pr-list', sheet);
		const have = inGrocy();
		const consume = st.mode === 'consume' || st.mode === 'stock';
		const hits = search(st.q, st.cat);
		const organicQ = /^9\d{4}$/.test(st.q.trim());
		const parts = [];
		if (!st.q && !st.cat && !consume)
		{
			const rec = recent().map((c) => ({ it: catalog.find((x) => x.code === c.replace(/^9(\d{4})$/, '$1')), organic: /^9\d{4}$/.test(c) })).filter((x) => x.it);
			if (rec.length) parts.push(`<div class="sugg-h">Recent</div>` + rec.map((x) => rowHtml(x.it, x.organic, have.get(plu(x.it, x.organic)))).join(''));
		}
		const mine = [];
		for (const it of hits)
		{
			for (const organic of [false, true])
			{
				const h = have.get(plu(it, organic));
				if (h && (!consume || h.amount > 0)) mine.push(rowHtml(it, organic, h));
			}
		}
		if (mine.length) parts.push(`<div class="sugg-h">Yours</div>` + mine.slice(0, 60).join(''));
		if (!consume) parts.push(`<div class="sugg-h">Everything</div>` + hits.slice(0, 150).map((it) => rowHtml(it, organicQ, null)).join(''));
		if (!mine.length && (consume || !hits.length))
		{
			box.innerHTML = st.q
				? `<div class="empty">Nothing matches “${esc(st.q)}”</div>`
				: `<div class="empty">No produce in stock${st.cat ? ' in ' + esc(st.cat) : ''}.<br>Produce shows here once it's bought in Purchase.</div>`;
			return;
		}
		box.innerHTML = parts.join('');
	}

	function drawAmount(sheet)
	{
		const st = sheet._produce;
		const it = st.pick;
		const code = plu(it, st.organic);
		const h = inGrocy().get(code);
		const max = st.mode === 'consume' ? Math.max(1, Math.floor(h ? h.amount : 1)) : 99;
		st.count = Math.min(st.count, max);
		const counted = ['purchase', 'consume', 'list'].includes(st.mode);
		const label = { purchase: `Buy ${st.count}`, consume: `Use ${st.count}`, open: `Open ${st.count}`, stock: 'Show stock', transfer: 'Move it', list: `Add ${st.count} to list` }[st.mode];
		sheet.innerHTML = `
			<div class="grab"></div>
			<button class="btn ghost" data-act="pr-back">${icon('back')}Produce</button>
			<div class="produce-pick">
				<div class="emoji big">${it.emoji}</div>
				<h2>${st.organic ? 'Organic ' : ''}${esc(it.name)}</h2>
				<div class="muted">${esc(it.detail || it.category)}</div>
				<span class="tag">PLU ${code}</span>
			</div>
			<label class="switch"><input type="checkbox" data-act-produce="organic" ${st.organic ? 'checked' : ''}><span>Organic<small>Its sticker’s code starts with a 9</small></span></label>
			${counted ? `
			<div class="stepper small"><div class="what"><div class="big">${st.count}</div><div class="muted">each</div></div>
				<button class="round" data-act="pr-step" data-n="-1" ${st.count <= 1 ? 'disabled' : ''}>${icon('minus')}</button>
				<button class="round" data-act="pr-step" data-n="1" ${st.count >= max ? 'disabled' : ''}>${icon('plus')}</button></div>
			<div class="chips center">${[1, 2, 3, 4, 5, 6, 8, 10, 12].filter((n) => n <= max).map((n) => `<button class="chip ${n === st.count ? 'on' : ''}" data-act="pr-set" data-n="${n}">${n}</button>`).join('')}</div>` : ''}
			<button class="btn primary block" data-act="pr-go" style="margin-top:14px">${esc(label)}</button>
			${st.mode === 'purchase' && !h ? '<p class="faint" style="text-align:center">A new product will be added.</p>' : ''}`;
	}

	// The emoji, drawn on a white square, as a new product's picture
	function emojiPicture(emoji)
	{
		const c = document.createElement('canvas');
		c.width = c.height = 512;
		const ctx = c.getContext('2d');
		ctx.fillStyle = '#fff';
		ctx.fillRect(0, 0, 512, 512);
		ctx.font = `${Math.round(512 * 0.62)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		const m = ctx.measureText(emoji);
		const dy = m.actualBoundingBoxAscent != null ? (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2 : 0;
		ctx.fillText(emoji, 256, 256 + dy);
		return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
	}

	// Makes sure Grocy has this produce with its PLU as a barcode; resolves the product id
	async function ensureProduct(it, organic)
	{
		const code = plu(it, organic);
		const h = inGrocy().get(code);
		if (h) return { id: h.productId, newly: false };
		const name = grocyName(it, organic);
		const same = S.data.products.find((p) => p.name.toLowerCase() === name.toLowerCase());
		if (same)
		{
			await post('/objects/product_barcodes', { product_id: same.id, barcode: code, amount: 1 });
			// Its emoji fills a missing picture, as on Android and iOS; one it has stays
			if (!same.picture_file_name)
				emojiPicture(it.emoji).then((blob) => B.setProductPicture(same.id, blob)).then(() => loadStock()).catch(() => {});
			return { id: same.id, newly: false };
		}
		let group = S.data.groups.find((g) => /^fresh produce$/i.test(g.name)) || S.data.groups.find((g) => /^produce$/i.test(g.name));
		// Adding a group is setup (Manage on Stock): without it, the product goes in no group
		if (!group && B.can('stock', 'manage'))
		{
			const r = await post('/objects/product_groups', { name: 'Fresh Produce' });
			group = { id: parseInt(r.created_object_id, 10) };
		}
		const id = await B.createProduct(Object.assign({ name, description: `PLU ${code}`, qu_id: B.unitFor('item'), location_id: (B.defaultLocation(true) || {}).id }, group ? { product_group_id: group.id } : {}));
		await post('/objects/product_barcodes', { product_id: id, barcode: code, amount: 1 });
		emojiPicture(it.emoji).then((blob) => B.setProductPicture(id, blob)).then(() => loadStock()).catch(() => {});
		return { id, newly: true };
	}

	async function go(sheet)
	{
		const st = sheet._produce;
		const it = st.pick;
		const code = plu(it, st.organic);
		remember(code);
		closeSheet();
		if (st.mode === 'list')
		{
			try
			{
				const made = await ensureProduct(it, st.organic);
				await loadStock();
				st.onPick(made.id, st.count);
			}
			catch (e) { toast(e.message, { error: true }); }
			return;
		}
		const name = (st.organic ? 'Organic ' : '') + it.name;
		const h = inGrocy().get(code);
		if (!h && st.mode !== 'purchase')
		{
			toast(`${name} isn't a product yet. Buy it first, in Purchase.`, { error: true });
			return;
		}
		let newly = false;
		if (!h)
		{
			toast(`Adding ${name} as a product…`);
			try
			{
				const made = await ensureProduct(it, st.organic);
				newly = made.newly;
				await loadStock();
			}
			catch (e) { toast(e.message, { error: true }); return; }
		}
		B.doScan(code, { amount: st.mode === 'transfer' ? null : st.count, again: true, newProduct: newly, produce: true });
	}

	Object.assign(actions, {
		'pr-cat': (el) => { const s = $('.sheet.open'); s._produce.cat = el.dataset.id; drawPick(s); },
		'pr-pick': (el) =>
		{
			const s = $('.sheet.open');
			const st = s._produce;
			st.pick = catalog.find((x) => x.code === el.dataset.code);
			st.organic = !!el.dataset.organic;
			st.count = 1;
			drawAmount(s);
		},
		'pr-back': () => drawPick($('.sheet.open')),
		'pr-step': (el) => { const s = $('.sheet.open'); s._produce.count += parseInt(el.dataset.n, 10); drawAmount(s); },
		'pr-set': (el) => { const s = $('.sheet.open'); s._produce.count = parseInt(el.dataset.n, 10); drawAmount(s); },
		'pr-go': () => go($('.sheet.open'))
	});

	document.addEventListener('change', (e) =>
	{
		if (e.target.dataset.actProduce !== 'organic') return;
		const s = $('.sheet.open');
		s._produce.organic = e.target.checked;
		drawAmount(s);
	});

	// For other searches (a recipe's ingredients): produce matching [q] that isn't a product yet, the catalogue
	// loading the first time (empty until it has); and a pick made a product, its id
	function produceMatches(q, limit)
	{
		if (!catalog) { loadCatalog().catch(() => {}); return []; }
		if (!q.trim() || /^\d+$/.test(q.trim())) return [];
		const have = inGrocy();
		return search(q, '').filter((it) => !have.has(plu(it, false))).slice(0, limit || 4);
	}
	async function produceProduct(code)
	{
		const it = (catalog || []).find((x) => x.code === code);
		if (!it) throw new Error('That produce isn’t in the list.');
		remember(plu(it, false));
		const made = await ensureProduct(it, false);
		await loadStock();
		return made.id;
	}

	Object.assign(B, { openProduce, loadCatalog, emojiPicture, produceMatches, produceProduct });
})(window.Basil);
