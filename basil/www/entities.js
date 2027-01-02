/* Basil Web: Grocy's custom entities ("userentities"): lists of your own, like warranties or
 * paint colours, each with the fields you give it. Each entity is a page past the tabs (in the
 * side menu when Grocy shows it there), and the Custom entities page adds and changes them and
 * their fields. An item is a Grocy "userobject"; its values are userfields of the entity
 * "userentity-<name>". Loaded after app.js (the shared core, Basil) and stock.js. */
(function (B)
{
	'use strict';
	const { C, S, links, U, get, post, put, del, raw, esc, $, nf, b64, icon, imgTag, fmtDay, parseDay, daysUntil,
		topbar, renderView, renderNav, openSheet, closeSheet, toast, actions, confirmDialog, dialog, viewPhoto, prefs, setPref, hue, labels } = B;

	S.data.entities = [];
	S.data.entityFields = new Map();
	S.data.entityItems = new Map();

	const TYPES = [
		{ id: 'text-single-line', label: 'Text' },
		{ id: 'text-multi-line', label: 'Long text' },
		{ id: 'number-integral', label: 'Whole number' },
		{ id: 'number-decimal', label: 'Number' },
		{ id: 'number-currency', label: 'Money' },
		{ id: 'date', label: 'Date' },
		{ id: 'datetime', label: 'Date and time' },
		{ id: 'checkbox', label: 'Yes or no' },
		{ id: 'preset-list', label: 'One from a list' },
		{ id: 'preset-checklist', label: 'Several from a list' },
		{ id: 'link', label: 'Link' },
		{ id: 'link-with-title', label: 'Link with a title' },
		{ id: 'image', label: 'Picture' },
		{ id: 'file', label: 'File' }
	];
	// A People field (Basil Server's "user_fields") holds the ids of one or more of the household's users, "1,3"
	const PEOPLE = 'user';
	const isPeople = (f) => f.type === PEOPLE;
	// Mine on a list (Basil Server's "access_mine"): the items a people field names the user on are theirs to
	// change, all but who they name; the rest only to look at. Their controls carry data-mine (app.js).
	const mineOn = (e) => !!(C.modules && C.modules['entity:' + e.id] === 'mine');
	const namesMe = (e, it) => !!it && C.userId != null && fieldsOf(e).some((f) => isPeople(f) && pickedOf(it.values[f.name]).includes(String(C.userId)));
	const mineAttr = (e, it) => (namesMe(e, it) ? 'data-mine' : '');
	const typesOffered = () => TYPES.concat(C.userFields ? [{ id: PEOPLE, label: 'People' }] : [], C.fieldLog ? [{ id: 'log', label: 'Log' }] : []);
	const typeLabel = (t) => (t === 'log' ? 'Log' : t === PEOPLE ? 'People' : (TYPES.find((x) => x.id === t) || { label: t }).label);
	const presets = (f) => String(f.config || '').split(/\r\n|\r|\n/).map((x) => x.trim()).filter(Boolean);
	// Picked from choices: a list's, or the people
	const picks = (f) => /^preset/.test(f.type) || isPeople(f);
	const pickedOf = (v) => String(v == null ? '' : v).split(',').map((x) => x.trim()).filter(Boolean);

	// The household's people, shared with chores.js; service accounts aren't among them
	S.data.users = S.data.users || null;
	async function loadPeople()
	{
		// A refusal isn't kept, so the next load asks again
		if (S.data.users === null) S.data.users = await get('/users').catch(() => null);
		return S.data.users || [];
	}
	const userName = (u) => (B.userName ? B.userName(u) : String(u.first_name || '').trim() || u.display_name || u.username || '');
	// A field's choices, each a value as saved and how it reads
	const choicesOf = (f) => (isPeople(f) ? (S.data.users || []).map((u) => ({ v: String(u.id), label: userName(u) })) : presets(f).map((x) => ({ v: x, label: x })));
	function choiceLabel(f, v)
	{
		if (!isPeople(f)) return v;
		const u = (S.data.users || []).find((x) => String(x.id) === String(v));
		return u ? userName(u) : 'Someone';
	}

	// ---------------------------------------------------------------- suggestions while typing
	// A text field whose values repeat (an author, a series) suggests the ones other items already
	// use, so a list doesn't split into "Magic Tree House" and "magic tree house ". A field whose
	// values are nearly all different (a title, a serial number) suggests nothing.
	const tidy = (s) => String(s == null ? '' : s).trim().replace(/\s+/g, ' ');
	const folded = (s) => tidy(s).toLowerCase();
	function suggestPool(e, f, exceptId)
	{
		if (f.type !== 'text-single-line' || scans(f) || lookupOf(f)) return null;
		const counts = new Map();
		let total = 0;
		for (const it of cachedItems(e) || [])
		{
			if (exceptId && String(it.id) === String(exceptId)) continue;
			const v = tidy((it.values || {})[f.name]);
			if (!v) continue;
			total++;
			counts.set(v, (counts.get(v) || 0) + 1);
		}
		if (total < 2 || counts.size > total * 0.8) return null;
		// Most used first, so of two spellings the one the list mostly uses wins
		return [...counts].map(([v, n]) => ({ v, n })).sort((a, b) => b.n - a.n || a.v.localeCompare(b.v));
	}

	// Up to five values holding what's typed, those starting with it first; all of them when nothing is
	function suggestionsFor(pool, typed)
	{
		const t = folded(typed);
		if (!t) return pool.slice(0, 5);
		return pool.filter((p) => folded(p.v).includes(t) && folded(p.v) !== t)
			.sort((a, b) => folded(b.v).startsWith(t) - folded(a.v).startsWith(t)).slice(0, 5);
	}

	// Edits from a to b (insert, delete, change, swap two letters), giving up past max
	function distance(a, b, max)
	{
		if (Math.abs(a.length - b.length) > max) return max + 1;
		let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
		for (let i = 1; i <= a.length; i++)
		{
			const cur = [i];
			let low = i;
			for (let j = 1; j <= b.length; j++)
			{
				let d = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
				if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2] + 1);
				cur.push(d);
				low = Math.min(low, d);
			}
			if (low > max) return max + 1;
			prev2 = prev;
			prev = cur;
		}
		return prev[b.length];
	}

	// What a finished value is to the list: the same value spelled another way (snap to the list's
	// spelling), one or two letters from one (ask), or new
	function matchOf(pool, typed)
	{
		const t = folded(typed);
		if (!t) return null;
		const same = pool.find((p) => folded(p.v) === t);
		if (same) return { snap: same.v };
		if (t.length < 4) return null;
		const max = t.length >= 10 ? 2 : 1;
		let best = null;
		for (const p of pool)
		{
			const d = distance(t, folded(p.v), max);
			if (d <= max && (!best || d < best.d)) best = { v: p.v, d };
		}
		return best ? { maybe: best.v } : null;
	}

	// ---------------------------------------------------------------- codes (Basil Server)
	// A field can take a scanned barcode (scan_barcode) and look its code up in a public database
	// to fill the entity's other fields (lookup: {"source", "fill": {attribute id: field name}}).
	// Basil Server only: features field_scan and field_lookup. Single-line text and numbers only.

	const CODE_TYPES = ['text-single-line', 'number-integral', 'number-decimal', 'number-currency'];
	const codeType = (t) => CODE_TYPES.includes(t);
	const scans = (f) => !!C.fieldScan && codeType(f.type) && B.truthy(f.scan_barcode);
	function lookupOf(f)
	{
		if (!C.fieldLookup || !codeType(f.type) || !f.lookup) return null;
		try
		{
			const j = typeof f.lookup === 'string' ? JSON.parse(f.lookup) : f.lookup;
			return j && j.source ? { source: j.source, fill: j.fill || {} } : null;
		}
		catch (err) { return null; }
	}

	// What the server can look codes up in, fetched once
	let sourcesJob = null, sourcesList = null;
	function loadSources()
	{
		if (!sourcesJob) sourcesJob = get('/basil/lookup').then((r) => (sourcesList = (r && r.sources) || [])).catch((err) => { sourcesJob = null; throw err; });
		return sourcesJob;
	}
	const sourceOf = (id) => (sourcesList || []).find((s) => s.id === id);

	// Whether a typed code is whole and right, so it's looked up without waiting for the field to be
	// left: an ISBN with a right check digit, a 17-character VIN, a barcode with a right check digit.
	// A DOI has no end to tell, so it waits.
	function gtinOk(c)
	{
		const d = [...c].map(Number), check = d.pop();
		const sum = d.reverse().reduce((s, x, i) => s + x * (i % 2 ? 1 : 3), 0);
		return (10 - (sum % 10)) % 10 === check;
	}
	function isbnOk(c)
	{
		c = c.toUpperCase();
		if (/^[0-9]{9}[0-9X]$/.test(c)) return [...c].reduce((s, ch, i) => s + (10 - i) * (ch === 'X' ? 10 : +ch), 0) % 11 === 0;
		return /^97[89][0-9]{10}$/.test(c) && gtinOk(c);
	}
	const COMPLETE = {
		books: (c) => isbnOk(c.replace(/[\s-]/g, '')),
		vehicles: (c) => /^[A-HJ-NPR-Z0-9]{17}$/.test(c.replace(/[\s-]/g, '').toUpperCase()),
		music: (c) => /^([0-9]{8}|[0-9]{12,14})$/.test(c.replace(/[\s-]/g, '')) && gtinOk(c.replace(/[\s-]/g, '')),
		products: (c) => COMPLETE.music(c),
		// A barcode; a typed title waits for the field to be left
		movies: (c) => COMPLETE.music(c)
	};
	const codeComplete = (source, code) => !!(COMPLETE[source] && COMPLETE[source](String(code || '').trim()));

	// "Author" matches an attribute called Authors, "cover_picture" doesn't match Cover
	const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/s$/, '');
	// The fields an attribute can fill: pictures into picture or file fields, the rest into fields that take text
	const fillable = (a, t) => (a.type === 'image' ? t.type === 'image' || t.type === 'file'
		: ['text-single-line', 'text-multi-line', 'number-integral', 'number-decimal', 'number-currency', 'preset-list', 'link'].includes(t.type));

	// ---------------------------------------------------------------- item labels (Basil Server)
	// Each item can carry a code of its own (basil_code), unique across every entity: a pre-printed
	// sticker's, or the entity's next number (code_prefix BK, code_next 1: BK-0001). Its label prints
	// the fields ticked "Print on label" (on_label). Scanning the code finds the item. Feature item_labels.

	const NOT_ON_LABEL = ['image', 'file'];
	// A prefix as the server keeps it: capitals, no trailing dash. '' is none; null is not a prefix.
	function cleanPrefix(v)
	{
		const p = String(v || '').trim().replace(/-+$/, '').toUpperCase();
		return !p ? '' : /^[A-Z0-9]{1,8}$/.test(p) ? p : null;
	}
	const numbered = (prefix, n) => `${prefix}-${String(n).padStart(4, '0')}`;
	const codeOf = (it) => (C.itemLabels && it && it.basil_code) || '';
	// Whether the list's cards show its items' codes (codes_on_cards, Basil Server 9018): on unless turned
	// off. Only a server with the feature codes_on_cards has the setting, so elsewhere the switch is hidden.
	const codesOnCards = (e) => !e || e.codes_on_cards == null || B.truthy(e.codes_on_cards);
	const canHideCodes = () => !!C.codesOnCards;
	// Whether the list's items print labels (print_labels, Basil Server 9027): on unless turned off
	const printsLabels = (e) => !e || e.print_labels == null || e.print_labels === '' || B.truthy(e.print_labels);
	const printable = (e) => labels() && printsLabels(e);
	// Whether Dashboards shows the list (show_on_dashboard, Basil Server 9028): off unless turned on
	const onDashboard = (e) => !!e && B.truthy(e.show_on_dashboard);
	// Labels numbered with the entity's prefix are out (an item coded BK-...), so the prefix is fixed,
	// as Basil Server holds it. With its items not cached, a next number past 1 says so.
	function prefixIssued(e)
	{
		const prefix = e && cleanPrefix(e.code_prefix);
		if (!prefix) return false;
		const items = cachedItems(e);
		if (!items) return Number(e.code_next) > 1;
		return items.some((it) => String(it.basil_code || '').toUpperCase().startsWith(prefix + '-'));
	}

	// The code an item has now, everywhere it shows: the cached list, the open item sheet, the page
	function setCode(e, id, code)
	{
		const items = (cachedItems(e) || []).slice();
		const it = items.find((x) => x.id == id);
		if (it) { it.basil_code = code || null; keep(e, items); }
		const sheet = $('.sheet.open.item-edit');
		if (sheet && sheet._st && sheet._st.entity == e.id && sheet._st.id == id) { sheet._st.code = code || ''; sheet._draw(); }
		if (sameEntity(e)) drawItems();
	}

	// Prints an item's label. The server numbers an item without a code first, so its code comes back.
	async function printItem(entityId, id)
	{
		const e = entityOf(entityId);
		if (!e) return;
		try
		{
			const r = await get(`/basil/items/${id}/printlabel`);
			toast('Label printing');
			B.sound('printed');
			if (r && r.code_text) setCode(e, id, r.code_text);
		}
		catch (err) { toast('Print failed: ' + err.message, { error: true }); }
	}

	// A pre-printed sticker's code, scanned or typed. Taken codes (409) and bad ones (400) show in the
	// dialog with the server's words, and it stays open to try another.
	async function stickerItem(entityId, id)
	{
		const e = entityOf(entityId);
		if (!e) return;
		const cam = !B.cameraUnavailable();
		let saved = null;
		const r = await dialog(`
			${B.dlgTitle('Use a sticker')}
			<p class="muted" style="margin-top:0">Scan the sticker’s code${cam ? '' : ' with a scanner'}, or type it.${codeOf(itemOf(e, id)) ? ` It replaces ${esc(codeOf(itemOf(e, id)))}.` : ''}</p>
			<div class="field"><label>Code</label><div class="code-row"><input data-sticker maxlength="64" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" placeholder="Scan or type">${cam ? `<button type="button" class="icon-btn" data-sticker-scan title="Scan the sticker" aria-label="Scan the sticker">${icon('scan')}</button>` : ''}</div>
			<small class="bad" data-sticker-err role="alert" hidden></small></div>
			<div class="dlg-btns"><button class="btn" data-dlg="cancel">Cancel</button><button class="btn primary" data-sticker-save>Save</button></div>`, (box, done) =>
		{
			const input = box.querySelector('[data-sticker]'), err = box.querySelector('[data-sticker-err]'), btn = box.querySelector('[data-sticker-save]');
			const show = (text) => { err.textContent = text || ''; err.hidden = !text; input.toggleAttribute('aria-invalid', !!text); };
			const save = async () =>
			{
				const code = input.value.trim();
				if (!code) return show('Scan or type the sticker’s code.');
				if (/\s/.test(code)) return show('A code has no spaces.');
				btn.disabled = true;
				try
				{
					saved = (await put(`/basil/items/${id}/code`, { code })).code || code;
					done('saved');
				}
				catch (x) { show(x.message); input.focus(); input.select(); }
				finally { btn.disabled = false; }
			};
			btn.addEventListener('click', (ev) => { ev.preventDefault(); save(); });
			input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); save(); } });
			input.addEventListener('input', () => show(''));
			const scan = box.querySelector('[data-sticker-scan]');
			if (scan) scan.addEventListener('click', async (ev) =>
			{
				ev.preventDefault();
				const code = await B.scanDialog({ title: 'Scan the sticker' });
				if (!code) return;
				input.value = code;
				save();
			});
			setTimeout(() => input.focus(), 50);
		});
		if (r !== 'saved') return;
		toast(`Code ${saved}`);
		setCode(e, id, saved);
	}

	// The entity's next number, for an item without a code
	async function numberItem(entityId, id)
	{
		const e = entityOf(entityId);
		if (!e) return;
		try
		{
			const code = (await put(`/basil/items/${id}/code`, {})).code;
			toast(`Code ${code}`);
			setCode(e, id, code);
		}
		catch (err) { toast(err.message, { error: true }); }
	}

	async function uncodeItem(entityId, id)
	{
		const e = entityOf(entityId);
		const it = e && itemOf(e, id);
		if (!it || !await confirmDialog({ title: `Remove ${codeOf(it)}?`, danger: true, ok: 'Remove', icon: 'x',
			body: `Scanning ${codeOf(it)} won’t find ${titleOf(e, it)} any more. A label already printed with it stops working.` })) return;
		try
		{
			await put(`/basil/items/${id}/code`, { code: null });
			toast('Code removed');
			setCode(e, id, null);
		}
		catch (err) { toast(err.message, { error: true }); }
	}

	// Opens the item a code belongs to, in its own entity: the server's {entity, object}
	async function openFound(found)
	{
		let e = entityOf(found.entity.id);
		if (!e) { await loadEntities().catch(() => {}); e = entityOf(found.entity.id); }
		if (!e) return toast(`${found.object.basil_code || 'That code'} is in a list you can’t open.`, { error: true });
		const { userfields, ...row } = found.object;
		const it = Object.assign(row, { values: userfields || {} });
		// Into the list only when it was loaded before: one item alone would look like the whole list
		const items = cachedItems(e);
		if (items)
		{
			const i = items.findIndex((x) => x.id == it.id);
			keep(e, i < 0 ? items.concat(it) : items.map((x, k) => (k === i ? it : x)));
		}
		if (sameEntity(e)) return openItem(e.id, it.id, it);
		location.hash = '#/' + pageId(e);
		setTimeout(() => openItem(e.id, it.id, it), 300);
	}

	// The item with this code, or null: only on Basil Server, and only for what isn't a product's code
	async function findItem(code)
	{
		code = String(code || '').trim();
		if (!C.itemLabels || !code || /\s/.test(code) || /^grcy:p:/i.test(code)) return null;
		try { return await get(`/basil/items/by-code/${encodeURIComponent(code)}`); }
		catch (err) { if (err.status === 404 || err.status === 400) return null; throw err; }
	}

	// ---------------------------------------------------------------- loading

	const entityOf = (id) => S.data.entities.find((e) => e.id == id);
	const itemOf = (e, id) => (S.data.entityItems.get(String(e.id)) || []).find((x) => x.id == id);
	const key = (e) => 'userentity-' + e.name;
	const fieldsOf = (e) => S.data.entityFields.get(key(e)) || [];
	const pageId = (e) => 'entity/' + e.id;
	// The add and edit form's order: fields a barcode is scanned into first, to scan straight away,
	// then the rest, each in the entity's own order
	// A Log field (Basil Server's field_log): a number that adds up what was logged, with who and when.
	// Its setting is {unit, step}: what an entry counts and how much one tap logs.
	function logOf(f)
	{
		if (!C.fieldLog || !f || !f.log) return null;
		try { const v = typeof f.log === 'string' ? JSON.parse(f.log) : f.log; return v && typeof v === 'object' ? { unit: v.unit || '', step: parseFloat(v.step) || 1 } : null; }
		catch (e) { return null; }
	}
	const formFields = (e) => fieldsOf(e).filter(scans).concat(fieldsOf(e).filter((f) => !scans(f)));
	// The first picture field is the item's own picture: in the sheet's header, as Edit product has its photo,
	// and not again among the fields
	const iconField = (e) => fieldsOf(e).find((f) => f.type === 'image');

	async function loadEntities()
	{
		const [entities, fields] = await Promise.all([get('/objects/userentities'), get('/objects/userfields').catch(() => [])]);
		S.data.entities = entities.sort((a, b) => (a.caption || a.name).localeCompare(b.caption || b.name, undefined, { sensitivity: 'base' }));
		S.data.entityFields = new Map();
		for (const f of fields)
		{
			if (!String(f.entity).startsWith('userentity-')) continue;
			if (!S.data.entityFields.has(f.entity)) S.data.entityFields.set(f.entity, []);
			S.data.entityFields.get(f.entity).push(f);
		}
		for (const list of S.data.entityFields.values()) list.sort((a, b) => (parseInt(a.sort_number, 10) || 0) - (parseInt(b.sort_number, 10) || 0) || String(a.caption || a.name).localeCompare(b.caption || b.name));
		if (fields.some(isPeople)) await loadPeople();  // to name them on cards
		registerPages();
	}

	// Grocy lists items without their values, so each item's values are one more request: a list
	// of hundreds takes a while. So a list is kept on this device and shown at once, then
	// refreshed in the background when it's older than FRESH_MS (or on Sync).
	const FRESH_MS = 2 * 60 * 1000;
	const cacheKey = (e) => 'basil.entityItems.' + e.id;
	const loading = new Map();
	const loadedAt = new Map();
	// While a first load runs, the items it has so far, so the page isn't blank until the last one arrives
	const partial = new Map();
	const FIRST_DRAW = 16;
	const DRAW_EVERY_MS = 600;
	S.ui.entityProgress = null;

	// What this device last saw of an entity's items, into memory if it isn't there yet
	function cachedItems(e)
	{
		const id = String(e.id);
		if (!S.data.entityItems.has(id))
		{
			try
			{
				const c = JSON.parse(localStorage.getItem(cacheKey(e)) || 'null');
				if (c && Array.isArray(c.items)) S.data.entityItems.set(id, c.items);
			}
			catch (err) { /* nothing kept */ }
		}
		return S.data.entityItems.get(id);
	}

	function keep(e, items)
	{
		S.data.entityItems.set(String(e.id), items);
		try { localStorage.setItem(cacheKey(e), JSON.stringify({ at: Date.now(), items })); }
		catch (err) { /* too big for this browser's storage: it stays in memory only */ }
	}

	const progressText = (p) => (p && p.total ? `Loading ${p.done} of ${p.total}…` : 'Loading…');
	const stale = (e) => Date.now() - (loadedAt.get(String(e.id)) || 0) > FRESH_MS;

	// One load per entity at a time: the page and the route both ask for it
	function loadItems(e)
	{
		const id = String(e.id);
		if (loading.has(id)) return loading.get(id);
		const job = (async () =>
		{
			const rows = await get(`/objects/userobjects?query[]=userentity_id=${e.id}`);
			let out;
			// A server that sends each item's values with the list saves a request per item
			if (rows.every((r) => r.userfields && typeof r.userfields === 'object'))
			{
				out = rows.map(({ userfields, ...r }) => Object.assign(r, { values: userfields }));
			}
			else
			{
				out = new Array(rows.length);
				const got = [];
				let next = 0, done = 0, drawn = 0;
				const progress = () =>
				{
					S.ui.entityProgress = { id, done, total: rows.length };
					// The first few show as soon as they're in, then more every so often, when nothing is on screen yet
					const now = Date.now();
					if (done && done < rows.length && (done === Math.min(FIRST_DRAW, rows.length) || now - drawn > DRAW_EVERY_MS))
					{
						drawn = now;
						partial.set(id, got.slice());
						if (sameEntity(e) && !S.data.entityItems.has(id)) drawItems();
					}
					const el = $('#entity-progress');
					if (el) el.textContent = progressText(S.ui.entityProgress);
				};
				const worker = async () =>
				{
					while (next < rows.length)
					{
						const i = next++;
						const values = await get(`/userfields/${key(e)}/${rows[i].id}`).catch(() => ({}));
						out[i] = Object.assign({}, rows[i], { values: values || {} });
						got.push(out[i]);
						done++;
						progress();
					}
				};
				progress();
				await Promise.all(Array.from({ length: Math.min(8, rows.length) }, worker));
			}
			loadedAt.set(id, Date.now());
			keep(e, out);
			return out;
		})().finally(() => { loading.delete(id); partial.delete(id); S.ui.entityProgress = null; });
		loading.set(id, job);
		return job;
	}

	// After an edit, only that item is fetched again
	async function refreshItem(e, itemId)
	{
		const items = (cachedItems(e) || []).slice();
		const [row, values] = await Promise.all([get(`/objects/userobjects/${itemId}`), get(`/userfields/${key(e)}/${itemId}`)]);
		const { userfields, ...r } = row;
		const it = Object.assign(r, { values: values || {} });
		const i = items.findIndex((x) => x.id == itemId);
		if (i < 0) items.push(it);
		else items[i] = it;
		keep(e, items);
	}

	function dropItem(e, itemId)
	{
		keep(e, (cachedItems(e) || []).filter((x) => x.id != itemId));
	}

	const routeEntity = () => (/^entity\/\d+$/.test(S.route) ? entityOf(S.route.split('/')[1]) : null);
	// Entities are reloaded as new objects, so compare ids
	const sameEntity = (e) => !!e && (routeEntity() || {}).id == e.id;

	// ---------------------------------------------------------------- list icons
	// The icons a list can have, the same as Basil for Android's (ListIcons.kt) and drawn from the same
	// Material icons. A list keeps its icon in grocy's userentities.icon_css_class as a Font Awesome
	// class ("fa-solid fa-book"), so grocy's own sidebar shows it too, on grocy and Basil Server alike.
	// Reading one, any Font Awesome name Basil knows, old ones included ("fas fa-tools"), is the nearest
	// of these; one it doesn't know, or none, is the plain list icon. fa: its Font Awesome name; aliases:
	// other names that read as it.
	const LIST_ICONS = [
		{ id: 'book', label: 'Books', fa: 'book', aliases: ['book-open', 'book-bookmark', 'book-open-reader', 'book-reader', 'bookmark', 'book-atlas', 'atlas'] },
		{ id: 'music', label: 'Music', fa: 'music', aliases: ['compact-disc', 'record-vinyl', 'guitar', 'headphones', 'headphones-simple', 'headphones-alt', 'drum', 'microphone'] },
		{ id: 'movie', label: 'Movies', fa: 'film', aliases: ['video', 'clapperboard', 'tv', 'ticket', 'ticket-simple', 'ticket-alt'] },
		{ id: 'game', label: 'Games', fa: 'gamepad', aliases: ['dice', 'dice-d6', 'chess', 'chess-board', 'chess-knight', 'puzzle-piece', 'ghost', 'robot'] },
		{ id: 'photo', label: 'Photos', fa: 'camera', aliases: ['camera-retro', 'camera-alt', 'image', 'images', 'photo-film', 'photo-video'] },
		{ id: 'art', label: 'Art', fa: 'palette', aliases: ['paint-roller', 'brush', 'paintbrush', 'paint-brush', 'fill-drip', 'swatchbook', 'droplet', 'tint'] },
		{ id: 'crafts', label: 'Crafts', fa: 'scissors', aliases: ['cut', 'ruler', 'pen-ruler', 'pencil-ruler', 'ruler-combined', 'tape'] },
		{ id: 'school', label: 'School', fa: 'graduation-cap', aliases: ['school', 'chalkboard', 'chalkboard-user', 'chalkboard-teacher', 'user-graduate', 'pencil', 'pencil-alt', 'pen'] },
		{ id: 'tools', label: 'Tools', fa: 'screwdriver-wrench', aliases: ['tools', 'wrench', 'toolbox', 'hammer', 'screwdriver', 'gear', 'cog', 'gears', 'cogs', 'trowel'] },
		{ id: 'electronics', label: 'Electronics', fa: 'laptop', aliases: ['computer', 'desktop', 'display', 'tablet', 'tablet-screen-button', 'tablet-alt', 'mobile', 'mobile-screen', 'mobile-screen-button', 'mobile-alt', 'plug', 'hard-drive', 'hdd', 'keyboard', 'computer-mouse', 'mouse', 'microchip', 'server', 'wifi'] },
		{ id: 'batteries', label: 'Batteries', fa: 'battery-full', aliases: ['battery-half', 'battery-three-quarters', 'battery-quarter', 'battery-empty', 'battery', 'battery-4', 'car-battery', 'bolt'] },
		{ id: 'bulbs', label: 'Light bulbs', fa: 'lightbulb', aliases: ['lamp'] },
		{ id: 'keys', label: 'Keys', fa: 'key', aliases: ['lock', 'unlock', 'lock-open', 'door-closed', 'door-open'] },
		{ id: 'home', label: 'Home', fa: 'house', aliases: ['home', 'house-chimney', 'home-lg', 'home-alt', 'house-user', 'building', 'warehouse'] },
		{ id: 'furniture', label: 'Furniture', fa: 'couch', aliases: ['chair', 'bed', 'bath', 'rug', 'sink', 'toilet'] },
		{ id: 'kitchen', label: 'Kitchen', fa: 'kitchen-set', aliases: ['blender', 'utensils', 'mug-hot', 'mug-saucer', 'coffee', 'bowl-food', 'plate-wheat', 'kitchen', 'jar', 'fire-burner'] },
		{ id: 'plants', label: 'Plants', fa: 'seedling', aliases: ['leaf', 'tree', 'clover', 'spa', 'plant-wilt', 'sun-plant-wilt', 'pagelines', 'lemon', 'apple-whole', 'carrot'] },
		{ id: 'pets', label: 'Pets', fa: 'paw', aliases: ['dog', 'cat', 'fish', 'horse', 'dove', 'crow', 'kiwi-bird', 'bone', 'frog', 'spider', 'hippo', 'otter', 'shrimp'] },
		{ id: 'baby', label: 'Baby', fa: 'baby-carriage', aliases: ['baby', 'child', 'children', 'carriage-baby', 'child-reaching'] },
		{ id: 'clothes', label: 'Clothes', fa: 'shirt', aliases: ['tshirt', 'socks', 'vest', 'user-tie', 'hat-cowboy', 'mitten', 'glasses', 'shoe-prints', 'bag-shopping', 'shopping-bag'] },
		{ id: 'jewelry', label: 'Jewelry', fa: 'gem', aliases: ['ring', 'crown'] },
		{ id: 'gifts', label: 'Gifts', fa: 'gift', aliases: ['gifts', 'cake-candles', 'birthday-cake', 'holly-berry', 'candy-cane'] },
		{ id: 'cars', label: 'Cars', fa: 'car', aliases: ['car-side', 'car-rear', 'truck', 'truck-pickup', 'motorcycle', 'van-shuttle', 'shuttle-van', 'gas-pump', 'oil-can', 'caravan', 'trailer'] },
		{ id: 'bikes', label: 'Bikes', fa: 'bicycle', aliases: ['person-biking', 'biking'] },
		{ id: 'travel', label: 'Travel', fa: 'suitcase', aliases: ['suitcase-rolling', 'plane', 'plane-departure', 'map', 'map-location-dot', 'globe', 'earth-americas', 'luggage-cart'] },
		{ id: 'outdoors', label: 'Outdoors', fa: 'person-hiking', aliases: ['hiking', 'campground', 'tent', 'mountain', 'mountain-sun', 'compass', 'fire', 'fire-flame-curved', 'binoculars', 'fish-fins'] },
		{ id: 'sports', label: 'Sports', fa: 'dumbbell', aliases: ['futbol', 'football', 'basketball', 'baseball', 'baseball-ball', 'volleyball', 'table-tennis-paddle-ball', 'table-tennis', 'golf-ball-tee', 'golf-ball', 'hockey-puck', 'person-running', 'running', 'person-swimming', 'swimmer', 'person-skiing', 'skiing', 'medal', 'trophy'] },
		{ id: 'wine', label: 'Wine', fa: 'wine-bottle', aliases: ['wine-glass', 'wine-glass-empty', 'wine-glass-alt', 'champagne-glasses', 'glass-cheers', 'beer-mug-empty', 'beer', 'martini-glass', 'glass-martini', 'martini-glass-citrus', 'cocktail', 'whiskey-glass', 'glass-whiskey', 'bottle-water'] },
		{ id: 'firstaid', label: 'First aid', fa: 'kit-medical', aliases: ['first-aid', 'medkit', 'briefcase-medical', 'pills', 'capsules', 'prescription-bottle', 'prescription-bottle-medical', 'syringe', 'notes-medical', 'stethoscope', 'heart-pulse', 'heartbeat', 'band-aid', 'bandage', 'tablets', 'tooth'] },
		{ id: 'documents', label: 'Documents', fa: 'file-lines', aliases: ['file', 'file-alt', 'file-contract', 'file-signature', 'folder', 'folder-open', 'file-pdf', 'passport', 'id-card', 'id-badge', 'envelope'] },
		{ id: 'receipts', label: 'Receipts', fa: 'receipt', aliases: ['file-invoice', 'file-invoice-dollar', 'money-bill', 'money-bill-wave', 'cash-register', 'basket-shopping', 'shopping-basket', 'cart-shopping', 'shopping-cart'] },
		{ id: 'warranties', label: 'Warranties', fa: 'shield-halved', aliases: ['shield', 'shield-alt', 'shield-heart', 'shield-check', 'certificate', 'award', 'stamp'] },
		{ id: 'money', label: 'Money', fa: 'piggy-bank', aliases: ['coins', 'wallet', 'sack-dollar', 'dollar-sign', 'dollar', 'money-check', 'money-check-dollar', 'credit-card', 'landmark', 'euro-sign', 'sterling-sign', 'chart-line'] },
		{ id: 'boxes', label: 'Boxes', fa: 'box-archive', aliases: ['archive', 'box', 'boxes', 'box-open', 'boxes-stacked', 'boxes-alt', 'dolly', 'truck-ramp-box', 'pallet', 'cubes'] },
		{ id: 'checklist', label: 'Checklist', fa: 'list-check', aliases: ['tasks', 'list', 'list-ul', 'list-ol', 'clipboard-list', 'clipboard-check', 'clipboard', 'check-double', 'square-check', 'check-square'] },
		{ id: 'dates', label: 'Dates', fa: 'calendar-days', aliases: ['calendar', 'calendar-alt', 'calendar-check', 'calendar-day', 'calendar-week', 'clock', 'stopwatch', 'hourglass', 'hourglass-half', 'bell'] },
		{ id: 'places', label: 'Places', fa: 'location-dot', aliases: ['map-marker', 'map-marker-alt', 'location-pin', 'thumbtack', 'map-pin', 'signs-post', 'map-signs', 'city'] },
		{ id: 'people', label: 'People', fa: 'users', aliases: ['user', 'user-group', 'user-friends', 'address-book', 'address-card', 'people-group', 'people-roof', 'person', 'people-arrows'] },
		{ id: 'favorites', label: 'Favorites', fa: 'star', aliases: ['heart', 'thumbs-up', 'face-smile', 'smile', 'flag', 'trophy-star'] }
	];
	Object.assign(B.ICONS, {
		'l:book': '<path d="M18,2H6c-1.1,0 -2,0.9 -2,2v16c0,1.1 0.9,2 2,2h12c1.1,0 2,-0.9 2,-2V4c0,-1.1 -0.9,-2 -2,-2ZM6,4h5v8l-2.5,-1.5L6,12V4Z"/>',
		'l:music': '<path d="M12,3v10.55c-0.59,-0.34 -1.27,-0.55 -2,-0.55c-2.21,0 -4,1.79 -4,4s1.79,4 4,4s4,-1.79 4,-4V7h4V3h-6Z"/>',
		'l:movie': '<path d="M18,4l2,4h-3l-2,-4h-2l2,4h-3l-2,-4H8l2,4H7L5,4H4c-1.1,0 -1.99,0.9 -1.99,2L2,18c0,1.1 0.9,2 2,2h16c1.1,0 2,-0.9 2,-2V4h-4Z"/>',
		'l:game': '<path d="M21.58,16.09l-1.09,-7.66C20.21,6.46 18.52,5 16.53,5H7.47C5.48,5 3.79,6.46 3.51,8.43l-1.09,7.66C2.2,17.63 3.39,19 4.94,19h0c0.68,0 1.32,-0.27 1.8,-0.75L9,16h6l2.25,2.25c0.48,0.48 1.13,0.75 1.8,0.75h0C20.61,19 21.8,17.63 21.58,16.09ZM11,11H9v2H8v-2H6v-1h2V8h1v2h2V11ZM15,10c-0.55,0 -1,-0.45 -1,-1c0,-0.55 0.45,-1 1,-1s1,0.45 1,1C16,9.55 15.55,10 15,10ZM17,13c-0.55,0 -1,-0.45 -1,-1c0,-0.55 0.45,-1 1,-1s1,0.45 1,1C18,12.55 17.55,13 17,13Z"/>',
		'l:photo': '<path d="M12,12m-3.2,0a3.2,3.2 0 1 1 6.4,0a3.2,3.2 0 1 1 -6.4,0"/><path d="M9,2L7.17,4L4,4c-1.1,0 -2,0.9 -2,2v12c0,1.1 0.9,2 2,2h16c1.1,0 2,-0.9 2,-2L22,6c0,-1.1 -0.9,-2 -2,-2h-3.17L15,2L9,2ZM12,17c-2.76,0 -5,-2.24 -5,-5s2.24,-5 5,-5s5,2.24 5,5s-2.24,5 -5,5Z"/>',
		'l:art': '<path d="M12,2C6.49,2 2,6.49 2,12s4.49,10 10,10c1.38,0 2.5,-1.12 2.5,-2.5c0,-0.61 -0.23,-1.2 -0.64,-1.67c-0.08,-0.1 -0.13,-0.21 -0.13,-0.33c0,-0.28 0.22,-0.5 0.5,-0.5H16c3.31,0 6,-2.69 6,-6C22,6.04 17.51,2 12,2ZM17.5,13c-0.83,0 -1.5,-0.67 -1.5,-1.5c0,-0.83 0.67,-1.5 1.5,-1.5s1.5,0.67 1.5,1.5C19,12.33 18.33,13 17.5,13ZM14.5,9C13.67,9 13,8.33 13,7.5C13,6.67 13.67,6 14.5,6S16,6.67 16,7.5C16,8.33 15.33,9 14.5,9ZM5,11.5C5,10.67 5.67,10 6.5,10S8,10.67 8,11.5C8,12.33 7.33,13 6.5,13S5,12.33 5,11.5ZM11,7.5C11,8.33 10.33,9 9.5,9S8,8.33 8,7.5C8,6.67 8.67,6 9.5,6S11,6.67 11,7.5Z"/>',
		'l:crafts': '<path d="M9.64,7.64c0.23,-0.5 0.36,-1.05 0.36,-1.64c0,-2.21 -1.79,-4 -4,-4S2,3.79 2,6s1.79,4 4,4c0.59,0 1.14,-0.13 1.64,-0.36L10,12l-2.36,2.36C7.14,14.13 6.59,14 6,14c-2.21,0 -4,1.79 -4,4s1.79,4 4,4s4,-1.79 4,-4c0,-0.59 -0.13,-1.14 -0.36,-1.64L12,14l7,7h3v-1L9.64,7.64ZM6,8c-1.1,0 -2,-0.89 -2,-2s0.9,-2 2,-2s2,0.89 2,2s-0.9,2 -2,2ZM6,20c-1.1,0 -2,-0.89 -2,-2s0.9,-2 2,-2s2,0.89 2,2s-0.9,2 -2,2ZM12,12.5c-0.28,0 -0.5,-0.22 -0.5,-0.5s0.22,-0.5 0.5,-0.5s0.5,0.22 0.5,0.5s-0.22,0.5 -0.5,0.5ZM19,3l-6,6l2,2l7,-7L22,3Z"/>',
		'l:school': '<path d="M5,13.18v4L12,21l7,-3.82v-4L12,17l-7,-3.82ZM12,3L1,9l11,6l9,-4.91V17h2V9L12,3Z"/>',
		'l:tools': '<path d="M21.67,18.17l-5.3,-5.3h-0.99l-2.54,2.54v0.99l5.3,5.3c0.39,0.39 1.02,0.39 1.41,0l2.12,-2.12C22.06,19.2 22.06,18.56 21.67,18.17Z"/><path d="M17.34,10.19l1.41,-1.41l2.12,2.12c1.17,-1.17 1.17,-3.07 0,-4.24l-3.54,-3.54l-1.41,1.41V1.71L15.22,1l-3.54,3.54l0.71,0.71h2.83l-1.41,1.41l1.06,1.06l-2.89,2.89L7.85,6.48V5.06L4.83,2.04L2,4.87l3.03,3.03h1.41l4.13,4.13l-0.85,0.85H7.6l-5.3,5.3c-0.39,0.39 -0.39,1.02 0,1.41l2.12,2.12c0.39,0.39 1.02,0.39 1.41,0l5.3,-5.3v-2.12l5.15,-5.15L17.34,10.19Z"/>',
		'l:electronics': '<path d="M4,6h18L22,4L4,4c-1.1,0 -2,0.9 -2,2v11L0,17v3h14v-3L4,17L4,6ZM23,8h-6c-0.55,0 -1,0.45 -1,1v10c0,0.55 0.45,1 1,1h6c0.55,0 1,-0.45 1,-1L24,9c0,-0.55 -0.45,-1 -1,-1ZM22,17h-4v-7h4v7Z"/>',
		'l:batteries': '<path d="M15.67,4H14V2h-4v2H8.33C7.6,4 7,4.6 7,5.33v15.33C7,21.4 7.6,22 8.33,22h7.33c0.74,0 1.34,-0.6 1.34,-1.33V5.33C17,4.6 16.4,4 15.67,4Z"/>',
		'l:bulbs': '<path d="M9,21c0,0.5 0.4,1 1,1h4c0.6,0 1,-0.5 1,-1v-1L9,20v1ZM12,2C8.1,2 5,5.1 5,9c0,2.4 1.2,4.5 3,5.7L8,17c0,0.5 0.4,1 1,1h6c0.6,0 1,-0.5 1,-1v-2.3c1.8,-1.3 3,-3.4 3,-5.7c0,-3.9 -3.1,-7 -7,-7Z"/>',
		'l:keys': '<path d="M21,10h-8.35C11.83,7.67 9.61,6 7,6c-3.31,0 -6,2.69 -6,6s2.69,6 6,6c2.61,0 4.83,-1.67 5.65,-4H13l2,2l2,-2l2,2l4,-4.04L21,10ZM7,15c-1.65,0 -3,-1.35 -3,-3c0,-1.65 1.35,-3 3,-3s3,1.35 3,3C10,13.65 8.65,15 7,15Z"/>',
		'l:home': '<path d="M19,9.3V4h-3v2.6L12,3L2,12h3v8h5v-6h4v6h5v-8h3L19,9.3ZM10,10c0,-1.1 0.9,-2 2,-2s2,0.9 2,2H10Z"/>',
		'l:furniture': '<path d="M7,11v2h10v-2c0,-1.86 1.28,-3.41 3,-3.86V6c0,-1.65 -1.35,-3 -3,-3H7C5.35,3 4,4.35 4,6v1.14C5.72,7.59 7,9.14 7,11Z"/><path d="M21,9c-1.1,0 -2,0.9 -2,2v4H5v-4c0,-1.1 -0.9,-2 -2,-2s-2,0.9 -2,2v5c0,1.65 1.35,3 3,3v1c0,0.55 0.45,1 1,1c0.55,0 1,-0.45 1,-1v-1h12v1c0,0.55 0.45,1 1,1c0.55,0 1,-0.45 1,-1v-1c1.65,0 3,-1.35 3,-3v-5C23,9.9 22.1,9 21,9Z"/>',
		'l:kitchen': '<path d="M20,9V4c0,-1.1 -0.9,-2 -2,-2H6C4.9,2 4,2.9 4,4v5H20ZM8,5h2v3H8V5Z"/><path d="M4,11v9c0,1.1 0.9,2 2,2h12c1.1,0 2,-0.9 2,-2v-9H4ZM10,17H8v-5h2V17Z"/>',
		'l:plants': '<path d="M20,2H4C2.9,2 2,2.9 2,4v16c0,1.1 0.9,2 2,2h16c1.1,0 2,-0.9 2,-2V4C22,2.9 21.1,2 20,2ZM8,8.22c0,-0.86 0.7,-1.56 1.56,-1.56c0.33,0 0.64,0.1 0.89,0.28l-0.01,-0.12c0,-0.86 0.7,-1.56 1.56,-1.56s1.56,0.7 1.56,1.56l-0.01,0.12c0.26,-0.18 0.56,-0.28 0.89,-0.28c0.86,0 1.56,0.7 1.56,1.56c0,0.62 -0.37,1.16 -0.89,1.4C15.63,9.87 16,10.41 16,11.03c0,0.86 -0.7,1.56 -1.56,1.56c-0.33,0 -0.64,-0.11 -0.89,-0.28l0.01,0.12c0,0.86 -0.7,1.56 -1.56,1.56s-1.56,-0.7 -1.56,-1.56l0.01,-0.12c-0.26,0.18 -0.56,0.28 -0.89,0.28C8.7,12.59 8,11.89 8,11.03c0,-0.62 0.37,-1.16 0.89,-1.4C8.37,9.38 8,8.84 8,8.22ZM12,19c-3.31,0 -6,-2.69 -6,-6C9.31,13 12,15.69 12,19c0,-3.31 2.69,-6 6,-6C18,16.31 15.31,19 12,19Z"/><path d="M12,9.62m-1.56,0a1.56,1.56 0 1 1 3.12,0a1.56,1.56 0 1 1 -3.12,0"/>',
		'l:pets': '<path d="M4.5,9.5m-2.5,0a2.5,2.5 0 1 1 5,0a2.5,2.5 0 1 1 -5,0"/><path d="M9,5.5m-2.5,0a2.5,2.5 0 1 1 5,0a2.5,2.5 0 1 1 -5,0"/><path d="M15,5.5m-2.5,0a2.5,2.5 0 1 1 5,0a2.5,2.5 0 1 1 -5,0"/><path d="M19.5,9.5m-2.5,0a2.5,2.5 0 1 1 5,0a2.5,2.5 0 1 1 -5,0"/><path d="M17.34,14.86c-0.87,-1.02 -1.6,-1.89 -2.48,-2.91c-0.46,-0.54 -1.05,-1.08 -1.75,-1.32c-0.11,-0.04 -0.22,-0.07 -0.33,-0.09c-0.25,-0.04 -0.52,-0.04 -0.78,-0.04s-0.53,0 -0.79,0.05c-0.11,0.02 -0.22,0.05 -0.33,0.09c-0.7,0.24 -1.28,0.78 -1.75,1.32c-0.87,1.02 -1.6,1.89 -2.48,2.91c-1.31,1.31 -2.92,2.76 -2.62,4.79c0.29,1.02 1.02,2.03 2.33,2.32c0.73,0.15 3.06,-0.44 5.54,-0.44h0.18c2.48,0 4.81,0.58 5.54,0.44c1.31,-0.29 2.04,-1.31 2.33,-2.32c0.31,-2.04 -1.3,-3.49 -2.61,-4.8Z"/>',
		'l:baby': '<path d="M13,2v8h8c0,-4.42 -3.58,-8 -8,-8ZM19.32,15.89C20.37,14.54 21,12.84 21,11L6.44,11l-0.95,-2L2,9v2h2.22s1.89,4.07 2.12,4.42c-1.1,0.59 -1.84,1.75 -1.84,3.08C4.5,20.43 6.07,22 8,22c1.76,0 3.22,-1.3 3.46,-3h2.08c0.24,1.7 1.7,3 3.46,3c1.93,0 3.5,-1.57 3.5,-3.5c0,-1.04 -0.46,-1.97 -1.18,-2.61ZM8,20c-0.83,0 -1.5,-0.67 -1.5,-1.5S7.17,17 8,17s1.5,0.67 1.5,1.5S8.83,20 8,20ZM17,20c-0.83,0 -1.5,-0.67 -1.5,-1.5S16.17,17 17,17s1.5,0.67 1.5,1.5S17.83,20 17,20Z"/>',
		'l:clothes': '<path d="M21.6,18.2L13,11.75v-0.91c1.65,-0.49 2.8,-2.17 2.43,-4.05c-0.26,-1.31 -1.3,-2.4 -2.61,-2.7C10.54,3.57 8.5,5.3 8.5,7.5h2C10.5,6.67 11.17,6 12,6s1.5,0.67 1.5,1.5c0,0.84 -0.69,1.52 -1.53,1.5C11.43,8.99 11,9.45 11,9.99v1.76L2.4,18.2C1.63,18.78 2.04,20 3,20h9h9C21.96,20 22.37,18.78 21.6,18.2ZM6,18l6,-4.5l6,4.5H6Z"/>',
		'l:jewelry': '<path d="M12.16,3l-0.32,0l-2.63,5.25l5.58,0Z"/><path d="M16.46,8.25l5.16,0l-2.62,-5.25l-5.16,0Z"/><path d="M21.38,9.75l-8.63,0l0,10.35Z"/><path d="M11.25,20.1l0,-10.35l-8.63,0Z"/><path d="M7.54,8.25l2.62,-5.25l-5.16,0l-2.62,5.25Z"/>',
		'l:gifts': '<path d="M20,6h-2.18c0.11,-0.31 0.18,-0.65 0.18,-1c0,-1.66 -1.34,-3 -3,-3c-1.05,0 -1.96,0.54 -2.5,1.35l-0.5,0.67l-0.5,-0.68C10.96,2.54 10.05,2 9,2C7.34,2 6,3.34 6,5c0,0.35 0.07,0.69 0.18,1L4,6c-1.11,0 -1.99,0.89 -1.99,2L2,19c0,1.11 0.89,2 2,2h16c1.11,0 2,-0.89 2,-2L22,8c0,-1.11 -0.89,-2 -2,-2ZM15,4c0.55,0 1,0.45 1,1s-0.45,1 -1,1s-1,-0.45 -1,-1s0.45,-1 1,-1ZM9,4c0.55,0 1,0.45 1,1s-0.45,1 -1,1s-1,-0.45 -1,-1s0.45,-1 1,-1ZM20,19L4,19v-2h16v2ZM20,14L4,14L4,8h5.08L7,10.83L8.62,12L11,8.76l1,-1.36l1,1.36L15.38,12L17,10.83L14.92,8L20,8v6Z"/>',
		'l:cars': '<path d="M18.92,6.01C18.72,5.42 18.16,5 17.5,5h-11c-0.66,0 -1.21,0.42 -1.42,1.01L3,12v8c0,0.55 0.45,1 1,1h1c0.55,0 1,-0.45 1,-1v-1h12v1c0,0.55 0.45,1 1,1h1c0.55,0 1,-0.45 1,-1v-8l-2.08,-5.99ZM6.5,16c-0.83,0 -1.5,-0.67 -1.5,-1.5S5.67,13 6.5,13s1.5,0.67 1.5,1.5S7.33,16 6.5,16ZM17.5,16c-0.83,0 -1.5,-0.67 -1.5,-1.5s0.67,-1.5 1.5,-1.5s1.5,0.67 1.5,1.5s-0.67,1.5 -1.5,1.5ZM5,11l1.5,-4.5h11L19,11L5,11Z"/>',
		'l:bikes': '<path d="M18.18,10l-1.7,-4.68C16.19,4.53 15.44,4 14.6,4H12v2h2.6l1.46,4h-4.81l-0.36,-1H12V7H7v2h1.75l1.82,5H9.9c-0.44,-2.23 -2.31,-3.88 -4.65,-3.99C2.45,9.87 0,12.2 0,15c0,2.8 2.2,5 5,5c2.46,0 4.45,-1.69 4.9,-4h4.2c0.44,2.23 2.31,3.88 4.65,3.99c2.8,0.13 5.25,-2.19 5.25,-5c0,-2.8 -2.2,-5 -5,-5H18.18ZM7.82,16c-0.4,1.17 -1.49,2 -2.82,2c-1.68,0 -3,-1.32 -3,-3s1.32,-3 3,-3c1.33,0 2.42,0.83 2.82,2H5v2H7.82ZM14.1,14h-1.4l-0.73,-2H15C14.56,12.58 14.24,13.25 14.1,14ZM19,18c-1.68,0 -3,-1.32 -3,-3c0,-0.93 0.41,-1.73 1.05,-2.28l0.96,2.64l1.88,-0.68l-0.97,-2.67c0.03,0 0.06,-0.01 0.09,-0.01c1.68,0 3,1.32 3,3S20.68,18 19,18Z"/>',
		'l:travel': '<path d="M17,6h-2V3c0,-0.55 -0.45,-1 -1,-1h-4C9.45,2 9,2.45 9,3v3H7C5.9,6 5,6.9 5,8v11c0,1.1 0.9,2 2,2c0,0.55 0.45,1 1,1c0.55,0 1,-0.45 1,-1h6c0,0.55 0.45,1 1,1c0.55,0 1,-0.45 1,-1c1.1,0 2,-0.9 2,-2V8C19,6.9 18.1,6 17,6ZM9.5,18H8V9h1.5V18ZM12.75,18h-1.5V9h1.5V18ZM13.5,6h-3V3.5h3V6ZM16,18h-1.5V9H16V18Z"/>',
		'l:outdoors': '<path d="M13.5,5.5c1.1,0 2,-0.9 2,-2s-0.9,-2 -2,-2s-2,0.9 -2,2S12.4,5.5 13.5,5.5ZM17.5,10.78c-1.23,-0.37 -2.22,-1.17 -2.8,-2.18l-1,-1.6c-0.41,-0.65 -1.11,-1 -1.84,-1c-0.78,0 -1.59,0.5 -1.78,1.44S7,23 7,23h2.1l1.8,-8l2.1,2v6h2v-7.5l-2.1,-2l0.6,-3c1,1.15 2.41,2.01 4,2.34V23H19V9h-1.5L17.5,10.78ZM7.43,13.13l-2.12,-0.41c-0.54,-0.11 -0.9,-0.63 -0.79,-1.17l0.76,-3.93c0.21,-1.08 1.26,-1.79 2.34,-1.58l1.16,0.23L7.43,13.13Z"/>',
		'l:sports': '<path d="M20.57,14.86L22,13.43L20.57,12L17,15.57L8.43,7L12,3.43L10.57,2L9.14,3.43L7.71,2L5.57,4.14L4.14,2.71L2.71,4.14l1.43,1.43L2,7.71l1.43,1.43L2,10.57L3.43,12L7,8.43L15.57,17L12,20.57L13.43,22l1.43,-1.43L16.29,22l2.14,-2.14l1.43,1.43l1.43,-1.43l-1.43,-1.43L22,16.29Z"/>',
		'l:wine': '<path d="M6,3l0,6c0,2.97 2.16,5.43 5,5.91V19H8v2h8v-2h-3v-4.09c2.84,-0.48 5,-2.94 5,-5.91l0,-6H6ZM16,8H8l0,-3h8C16,5 16,8 16,8Z"/>',
		'l:firstaid': '<path d="M20,6h-4V4c0,-1.1 -0.9,-2 -2,-2h-4C8.9,2 8,2.9 8,4v2H4C2.9,6 2,6.9 2,8v12c0,1.1 0.9,2 2,2h16c1.1,0 2,-0.9 2,-2V8C22,6.9 21.1,6 20,6ZM10,4h4v2h-4V4ZM16,15h-3v3h-2v-3H8v-2h3v-3h2v3h3V15Z"/>',
		'l:documents': '<path d="M14,2L6,2c-1.1,0 -1.99,0.9 -1.99,2L4,20c0,1.1 0.89,2 1.99,2L18,22c1.1,0 2,-0.9 2,-2L20,8l-6,-6ZM16,18L8,18v-2h8v2ZM16,14L8,14v-2h8v2ZM13,9L13,3.5L18.5,9L13,9Z"/>',
		'l:receipts': '<path d="M18,17L6,17v-2h12v2ZM18,13L6,13v-2h12v2ZM18,9L6,9L6,7h12v2ZM3,22l1.5,-1.5L6,22l1.5,-1.5L9,22l1.5,-1.5L12,22l1.5,-1.5L15,22l1.5,-1.5L18,22l1.5,-1.5L21,22L21,2l-1.5,1.5L18,2l-1.5,1.5L15,2l-1.5,1.5L12,2l-1.5,1.5L9,2L7.5,3.5L6,2L4.5,3.5L3,2v20Z"/>',
		'l:warranties': '<path d="M12,1L3,5v6c0,5.55 3.84,10.74 9,12c5.16,-1.26 9,-6.45 9,-12L21,5l-9,-4ZM10,17l-4,-4l1.41,-1.41L10,14.17l6.59,-6.59L18,9l-8,8Z"/>',
		'l:money': '<path d="M19.83,7.5l-2.27,-2.27c0.07,-0.42 0.18,-0.81 0.32,-1.15C17.96,3.9 18,3.71 18,3.5C18,2.67 17.33,2 16.5,2c-1.64,0 -3.09,0.79 -4,2l-5,0C4.46,4 2,6.46 2,9.5S4.5,21 4.5,21l5.5,0v-2h2v2l5.5,0l1.68,-5.59L22,14.47V7.5H19.83ZM13,9H8V7h5V9ZM16,11c-0.55,0 -1,-0.45 -1,-1c0,-0.55 0.45,-1 1,-1s1,0.45 1,1C17,10.55 16.55,11 16,11Z"/>',
		'l:boxes': '<path d="M20,2H4C3,2 2,2.9 2,4v3.01C2,7.73 2.43,8.35 3,8.7V20c0,1.1 1.1,2 2,2h14c0.9,0 2,-0.9 2,-2V8.7c0.57,-0.35 1,-0.97 1,-1.69V4C22,2.9 21,2 20,2ZM15,14H9v-2h6V14ZM20,7H4V4h16V7Z"/>',
		'l:checklist': '<path d="M22,7h-9v2h9V7ZM22,15h-9v2h9V15ZM5.54,11L2,7.46l1.41,-1.41l2.12,2.12l4.24,-4.24l1.41,1.41L5.54,11ZM5.54,19L2,15.46l1.41,-1.41l2.12,2.12l4.24,-4.24l1.41,1.41L5.54,19Z"/>',
		'l:dates': '<path d="M17,12h-5v5h5v-5ZM16,1v2L8,3L8,1L6,1v2L5,3c-1.11,0 -1.99,0.9 -1.99,2L3,19c0,1.1 0.89,2 2,2h14c1.1,0 2,-0.9 2,-2L21,5c0,-1.1 -0.9,-2 -2,-2h-1L18,1h-2ZM19,19L5,19L5,8h14v11Z"/>',
		'l:places': '<path d="M12,2C8.13,2 5,5.13 5,9c0,5.25 7,13 7,13s7,-7.75 7,-13c0,-3.87 -3.13,-7 -7,-7ZM12,11.5c-1.38,0 -2.5,-1.12 -2.5,-2.5s1.12,-2.5 2.5,-2.5s2.5,1.12 2.5,2.5s-1.12,2.5 -2.5,2.5Z"/>',
		'l:people': '<path d="M16,11c1.66,0 2.99,-1.34 2.99,-3S17.66,5 16,5c-1.66,0 -3,1.34 -3,3s1.34,3 3,3ZM8,11c1.66,0 2.99,-1.34 2.99,-3S9.66,5 8,5C6.34,5 5,6.34 5,8s1.34,3 3,3ZM8,13c-2.33,0 -7,1.17 -7,3.5L1,19h14v-2.5c0,-2.33 -4.67,-3.5 -7,-3.5ZM16,13c-0.29,0 -0.62,0.02 -0.97,0.05c1.16,0.84 1.97,1.97 1.97,3.45L17,19h6v-2.5c0,-2.33 -4.67,-3.5 -7,-3.5Z"/>',
		'l:favorites': '<path d="M12,17.27L18.18,21l-1.64,-7.03L22,9.24l-7.19,-0.61L12,2L9.19,8.63L2,9.24l5.46,4.73L5.82,21Z"/>'
	});
	const LIST_ICON = new Map(LIST_ICONS.map((x) => [x.id, x]));
	// Font Awesome names, without fa-, to Basil's icons: each icon's own name first, then the aliases
	const BY_FA = new Map(LIST_ICONS.map((x) => [x.fa, x]));
	LIST_ICONS.forEach((x) => x.aliases.forEach((a) => { if (!BY_FA.has(a)) BY_FA.set(a, x); }));

	// The icon a list's icon_css_class names: the first Font Awesome name in it Basil knows, or a
	// Basil icon's own id; null for none, and for a class Basil has no icon for
	function iconFromClass(cls)
	{
		const tokens = String(cls || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
		for (const t of tokens) if (t.startsWith('fa-') && BY_FA.has(t.slice(3))) return BY_FA.get(t.slice(3));
		for (const t of tokens) if (LIST_ICON.has(t)) return LIST_ICON.get(t);
		return null;
	}
	// The ICONS name for icon id [id]; the plain list icon for none
	const listIconName = (id) => (LIST_ICON.has(id) ? 'l:' + id : 'note');
	const entityIcon = (e) => listIconName((iconFromClass(e && e.icon_css_class) || {}).id);
	// What to save as icon_css_class for icon [chosen] (null: none) on a list saved with [current];
	// null when the icon doesn't change, so a class set in grocy stays as grocy wrote it. None is ''.
	function classToSave(chosen, current)
	{
		const now = LIST_ICON.get(chosen) || null;
		if ((now ? now.id : null) === ((iconFromClass(current) || {}).id || null)) return null;
		return now ? 'fa-solid fa-' + now.fa : '';
	}

	// ---------------------------------------------------------------- pages

	function registerPages()
	{
		for (let i = B.pages.length - 1; i >= 0; i--) if (B.pages[i].entity) B.pages.splice(i, 1);
		for (const e of S.data.entities)
		{
			B.pages.push({ entity: true, id: pageId(e), label: e.caption || e.name, icon: entityIcon(e), sub: e.description || 'Your own list', view: renderEntity });
		}
		B.pages.push({ entity: true, id: 'entities', label: 'Custom entities', icon: 'db', menu: false, view: renderManage,
			sub: S.data.entities.length ? 'Add lists of your own, or change their fields' : 'Lists of your own, with the fields you choose' });
	}

	// How a value reads on a card
	function shown(f, v)
	{
		if (v == null || v === '') return '';
		const lg = logOf(f);
		if (lg) return `${nf.format(parseFloat(v) || 0)}${lg.unit ? ' ' + lg.unit : ''}`;
		switch (f.type)
		{
			case 'checkbox': return B.truthy(v) ? f.caption || f.name : '';
			// Whole numbers are often years or counts: 1964, not 1,964
			case 'number-integral': return String(parseInt(v, 10));
			case 'number-decimal': return nf.format(parseFloat(v));
			case 'number-currency': return new Intl.NumberFormat(C.locale, { style: 'currency', currency: C.currency || 'USD' }).format(parseFloat(v));
			case 'date': return fmtDay(parseDay(v), { year: 'numeric', month: 'short', day: 'numeric' });
			case 'datetime': return new Date(String(v).replace(' ', 'T')).toLocaleString(C.locale, { dateStyle: 'medium', timeStyle: 'short' });
			case 'preset-checklist': return String(v).split(',').filter(Boolean).join(', ');
			case PEOPLE: return pickedOf(v).map((id) => choiceLabel(f, id)).join(', ');
			case 'link-with-title': try { const j = JSON.parse(v); return j.title || j.link || ''; } catch (e) { return String(v); }
			case 'file': return fileName(v);
			case 'image': return '';
			default: return B.stripHtml(v).trim();
		}
	}

	// Whether a field shows on the list's cards: grocy's "Show as column in tables", which Basil words as
	// "Show on cards". A field that doesn't say shows. Hidden ones still show on the item and in search.
	const onCards = (f) => f.show_as_column_in_tables == null || f.show_as_column_in_tables === '' || B.truthy(f.show_as_column_in_tables);

	// "<base64 stored name>_<base64 original name>"; the original name is shown
	function fileName(v)
	{
		const parts = String(v || '').split('_');
		try { return decodeURIComponent(escape(atob(parts[1] || parts[0]))); }
		catch (e) { return 'File'; }
	}
	const filePath = (v) => '/files/userfiles/' + String(v).split('_')[0];
	const picturePath = (v, px) => filePath(v) + `?force_serve_as=picture&best_fit_width=${px}&best_fit_height=${px}`;

	// An item's name: its first text field with something in it
	function titleOf(e, item)
	{
		const fields = fieldsOf(e);
		const text = fields.find((f) => (f.type === 'text-single-line' || f.type === 'preset-list') && item.values[f.name]);
		// A log's total ("57 minutes") names nothing
		const any = text || fields.find((f) => f.type !== 'image' && f.type !== 'checkbox' && !logOf(f) && shown(f, item.values[f.name]));
		return any ? shown(any, item.values[any.name]) : `${e.caption || e.name} #${item.id}`;
	}

	const VIEWS = [
		{ id: 'list', label: 'List', icon: 'viewList' },
		{ id: 'grid', label: 'Grid', icon: 'viewGrid' },
		{ id: 'tiles', label: 'Tiles', icon: 'image' }
	];
	const viewOf = (e) => (prefs.entityViews || {})[e.id] || 'grid';

	function renderEntity(v)
	{
		const e = routeEntity();
		if (!e) return B.views.more(v);
		const fields = fieldsOf(e);
		const items = cachedItems(e);
		const view = viewOf(e);
		// A redraw while typing (Sync finishing) keeps the search box focused where it was
		const typing = document.activeElement && document.activeElement.id === 'entity-q' ? document.activeElement.selectionStart : null;
		v.innerHTML = `
			${topbar(e.caption || e.name, (fields.some(logOf) ? `<button class="icon-btn" data-act="log-report" data-entity="${e.id}" title="History" aria-label="History">${icon('history')}</button>` : '') + (links() ? `<a class="icon-btn" href="${U('/userobjects/' + encodeURIComponent(e.name))}" title="${esc(e.caption || e.name)} in Grocy">${icon('external')}</a>` : ''), entityIcon(e), `<button type="button" class="icon-btn" data-act="entity-edit" data-id="${e.id}" title="Edit fields" aria-label="Edit fields">${icon('pencil')}</button>`)}
			${e.description ? `<p class="muted" style="margin:-6px 0 12px">${esc(e.description)}</p>` : ''}
			${fields.length ? `<label class="search" style="margin-bottom:10px">${icon('search')}<input id="entity-q" type="search" autocomplete="off" enterkeyhint="search" placeholder="Search ${esc((e.caption || e.name).toLowerCase())}" value="${esc(S.ui.entityQ || '')}"><span class="hint" id="entity-count"></span><button type="button" class="icon-btn q-clear" data-act="q-clear" title="Clear" aria-label="Clear" ${S.ui.entityQ ? '' : 'hidden'}>${icon('x')}</button></label>` : ''}
			<div class="entity-bar">
				<div class="scroller">${barChips(e)}</div>
				${fields.length ? `<div class="seg views" role="group" aria-label="View">${VIEWS.map((x) => `<button type="button" class="${x.id === view ? 'on' : ''}" data-act="entity-view" data-entity="${e.id}" data-v="${x.id}" title="${x.label}" aria-label="${x.label}" aria-pressed="${x.id === view}">${icon(x.icon)}</button>`).join('')}</div>` : ''}
			</div>
			<div id="entity-list">${items ? '' : `<div class="faint" id="entity-progress" style="margin:4px 2px 10px">${progressText(S.ui.entityProgress && S.ui.entityProgress.id == e.id ? S.ui.entityProgress : null)}</div><div class="stack"><div class="skeleton"></div><div class="skeleton"></div></div>`}</div>
			${fields.length ? `<button class="fab" data-act="item-edit" data-entity="${e.id}" data-id="" title="Add to ${esc(e.caption || e.name)}" aria-label="Add to ${esc(e.caption || e.name)}">${icon('plus')}</button>` : ''}`;
		if (typing != null && $('#entity-q')) { $('#entity-q').focus(); $('#entity-q').setSelectionRange(typing, typing); }
		if (items || partial.has(String(e.id))) drawItems();
		if (!items || stale(e)) loadItems(e).then(() => { if (sameEntity(e)) drawItems(); }).catch((err) => toast(err.message, { error: true }));
	}

	// Everything search looks through, worked out once per drawing rather than per keystroke, and each
	// item's values for the filters, in the same order
	let searchIndex = [];
	let filterValues = [];

	function drawItems()
	{
		const e = routeEntity();
		const host = $('#entity-list');
		if (!e || !host) return;
		const fields = fieldsOf(e);
		if (!fields.length)
		{
			// Fields are Manage's to add; anyone else is told who can, as Basil for Android says it
			const name = esc(e.caption || e.name);
			host.innerHTML = !B.can || B.can(`entity:${e.id}`, 'manage')
				? `<div class="empty">${icon('note')}<b>No fields yet</b><div>Give ${name} the fields each item has, like a name and a date.</div><button type="button" class="btn" data-act="entity-edit" data-id="${e.id}" style="margin-top:12px">${icon('plus')}Add field</button></div>`
				: `<div class="empty">${icon('note')}<b>No fields yet</b><div>Someone who manages ${name} can give it fields, like a name and a date.</div></div>`;
			return;
		}
		const view = viewOf(e);
		const all = cachedItems(e);
		// Still loading: what's in so far, in the order it came, so cards are added below rather than jumping about
		const soFar = all ? null : partial.get(String(e.id));
		const items = (all || soFar || []).map((it) => ({ it, title: titleOf(e, it) }));
		if (!soFar) items.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true }));
		searchIndex = items.map(({ it, title }) => [title, codeOf(it)].concat(fields.map((f) => shown(f, it.values[f.name]))).join(' \u0001 ').toLowerCase());
		filterValues = items.map(({ it }) => it.values);
		if (!items.length)
		{
			host.innerHTML = `<div class="empty">${icon('note')}<b>Nothing in ${esc(e.caption || e.name)} yet</b><div>Add the first one with Add.</div></div>`;
			filterItems();
			return;
		}
		const px = view === 'tiles' ? 360 : view === 'list' ? 96 : 132;
		// The item's name always shows; the other values only from fields ticked "Show on cards"
		const cardFields = fields.filter(onCards);
		const cards = items.map(({ it, title }, i) =>
		{
			const pic = cardFields.find((f) => f.type === 'image' && it.values[f.name]);
			const meta = cardFields.filter((f) => !['image', 'checkbox', 'text-multi-line'].includes(f.type)).map((f) => shown(f, it.values[f.name])).filter((x) => x && x !== title).slice(0, view === 'tiles' ? 1 : 3);
			const ticks = view === 'tiles' ? [] : cardFields.filter((f) => f.type === 'checkbox' && B.truthy(it.values[f.name]));
			const picture = pic ? imgTag(picturePath(it.values[pic.name], px)) : '';
			const attrs = `data-act="item-edit" data-entity="${e.id}" data-id="${it.id}" data-i="${i}"`;
			const code = codeOf(it) && codesOnCards(e) ? `<span class="item-code">${esc(codeOf(it))}</span>` : '';
			if (view === 'tiles')
			{
				return `<button class="entity-tile" ${attrs}>
					<span class="cover" style="--h:${hue(title)}">${picture || `<b>${esc(title.slice(0, 1).toUpperCase())}</b>`}</span>
					<span class="title">${esc(title)}</span>
					${meta.length ? `<span class="meta">${esc(meta[0])}</span>` : ''}
					${code}
				</button>`;
			}
			if (view === 'list')
			{
				return `<button class="entity-row" ${attrs}>
					${pic ? `<span class="thumb xs">${picture}</span>` : ''}
					<span class="title">${esc(title)}${code}</span>
					<span class="meta">${esc(meta.join(' • '))}${ticks.map((f) => ` <span class="tag green">${icon('check', 'tiny')}${esc(f.caption || f.name)}</span>`).join('')}</span>
				</button>`;
			}
			return `<button class="card shop-item entity-card" ${attrs}>
				${pic ? `<div class="thumb sm">${picture}</div>` : ''}
				<div class="body">
					<div class="title">${esc(title)}</div>
					${meta.length ? `<div class="meta">${esc(meta.join(' • '))}</div>` : ''}
					${code}
					${ticks.map((f) => `<span class="tag green">${icon('check', 'tiny')}${esc(f.caption || f.name)}</span>`).join(' ')}
				</div>
			</button>`;
		}).join('');
		const loadingLine = soFar ? `<div class="faint" id="entity-progress" style="margin:4px 2px 10px">${progressText(S.ui.entityProgress)}</div>` : '';
		host.innerHTML = `${loadingLine}<div class="${view === 'tiles' ? 'entity-tiles' : view === 'list' ? 'entity-rows card' : 'grid'}">${cards}</div>
			<div class="empty" id="entity-none" hidden>${icon('search')}<div>Nothing matches.</div></div>`;
		filterItems();
	}

	// Search hides what doesn't match: no request and no redrawing, so it keeps up with typing
	function filterItems()
	{
		const host = $('#entity-list');
		if (!host) return;
		const words = String(S.ui.entityQ || '').toLowerCase().split(/\s+/).filter(Boolean);
		const e = routeEntity();
		const active = e ? activeFilters(e) : [];
		let n = 0;
		host.querySelectorAll('[data-i]').forEach((el) =>
		{
			const text = searchIndex[el.dataset.i] || '';
			const values = filterValues[el.dataset.i] || {};
			const hit = (!words.length || words.every((w) => text.includes(w))) && active.every(({ f, v }) => passes(f, v, values[f.name]));
			el.hidden = !hit;
			if (hit) n++;
		});
		const none = $('#entity-none');
		if (none) none.hidden = n > 0 || !searchIndex.length;
		const count = $('#entity-count');
		if (count) count.textContent = words.length || active.length ? `${n} of ${searchIndex.length}` : searchIndex.length ? String(searchIndex.length) : '';
		if (none && !none.hidden) none.innerHTML = `${icon('search')}<div>Nothing matches.</div>${active.length ? `<button type="button" class="btn" data-act="entity-filters-clear" data-entity="${e.id}" style="margin-top:12px">Clear filters</button>` : ''}`;
	}

	// ---------------------------------------------------------------- filters
	// A chip for each field that can filter: choices from a list, yes or no, and dates. Filters on
	// different fields all apply, with the search box; within a list's choices, any of those ticked.
	// They work on the cached items, so offline too, and this device keeps them for each list.

	const FILTER_TYPES = ['preset-list', 'preset-checklist', PEOPLE, 'checkbox', 'date', 'datetime'];
	const DATE_PRESETS = [
		{ id: 'past', label: 'Past' },
		{ id: 'last30', label: 'Last 30 days' },
		{ id: 'next30', label: 'Next 30 days' },
		{ id: 'year', label: 'This year' },
		{ id: 'range', label: 'Between…' }
	];
	const filterable = (f) => FILTER_TYPES.includes(f.type);
	// A choice filter's None: items with nothing picked. No real choice is blank.
	const NONE = '';
	const noneOr = (f, x) => (x === NONE ? 'None' : choiceLabel(f, x));
	const filtersOf = (e) => ((prefs.entityFilters || {})[e.id]) || {};
	function setFilters(e, filters)
	{
		const all = Object.assign({}, prefs.entityFilters);
		const kept = {};
		for (const [k, v] of Object.entries(filters)) if (v != null) kept[k] = v;
		if (Object.keys(kept).length) all[e.id] = kept;
		else delete all[e.id];
		setPref('entityFilters', all);
	}
	// The filters set on fields the list still has, of a kind that still filters
	function activeFilters(e)
	{
		const set = filtersOf(e);
		return fieldsOf(e).filter((f) => filterable(f) && set[f.name] != null && filterOn(f, set[f.name])).map((f) => ({ f, v: set[f.name] }));
	}
	function filterOn(f, v)
	{
		if (picks(f)) return Array.isArray(v) && v.length > 0;
		if (f.type === 'checkbox') return v === 'yes' || v === 'no';
		return !!v && DATE_PRESETS.some((d) => d.id === v.preset) && (v.preset !== 'range' || !!(v.from || v.to));
	}
	// Whether a value gets past a field's filter
	function passes(f, v, value)
	{
		const text = value == null ? '' : String(value).trim();
		switch (f.type)
		{
			case 'preset-list': return v.includes(text);
			case 'preset-checklist':
			case PEOPLE:
			{
				const got = pickedOf(text);
				return got.length ? got.some((x) => v.includes(x)) : v.includes(NONE);
			}
			case 'checkbox': return v === 'yes' ? B.truthy(text) : !B.truthy(text);
			default:
			{
				const day = /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : '';
				if (!day) return false;
				const [from, to] = dateBounds(v);
				return (!from || day >= from) && (!to || day <= to);
			}
		}
	}
	// A date filter's first and last days, as YYYY-MM-DD; '' is open
	function dateBounds(v)
	{
		const now = B.today(), day = B.iso(now);
		switch (v.preset)
		{
			case 'past': return ['', B.iso(B.addDays(now, -1))];
			case 'last30': return [B.iso(B.addDays(now, -30)), day];
			case 'next30': return [day, B.iso(B.addDays(now, 30))];
			case 'year': return [`${now.getFullYear()}-01-01`, `${now.getFullYear()}-12-31`];
			default: return [v.from || '', v.to || ''];
		}
	}
	// What a filter reads as on its chip
	function filterText(f, v)
	{
		if (picks(f))
		{
			const names = v.map((x) => noneOr(f, x));
			return names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', ');
		}
		if (f.type === 'checkbox') return v === 'yes' ? 'Yes' : 'No';
		if (v.preset !== 'range') return DATE_PRESETS.find((d) => d.id === v.preset).label;
		const day = (s) => fmtDay(parseDay(s), { year: 'numeric', month: 'short', day: 'numeric' });
		return v.from && v.to ? `${day(v.from)} – ${day(v.to)}` : v.from ? `From ${day(v.from)}` : `Until ${day(v.to)}`;
	}

	// A chip for each field that filters, and Clear when any is on (Edit fields is the pencil by the name)
	function barChips(e)
	{
		const set = filtersOf(e);
		const chips = fieldsOf(e).filter(filterable).map((f) =>
		{
			const v = set[f.name];
			const on = v != null && filterOn(f, v);
			const name = f.caption || f.name;
			return `<button type="button" class="chip${on ? ' on' : ''}" data-act="entity-filter" data-entity="${e.id}" data-field="${esc(f.name)}" aria-pressed="${on}" aria-haspopup="dialog">${esc(on ? `${name}: ${filterText(f, v)}` : name)}${icon('chevD')}</button>`;
		});
		const clear = activeFilters(e).length ? `<button type="button" class="chip" data-act="entity-filters-clear" data-entity="${e.id}" title="Clear filters">${icon('x')}Clear</button>` : '';
		return chips.join('') + clear;
	}
	function filtersChanged(e)
	{
		const bar = $('.entity-bar .scroller');
		if (bar && sameEntity(e)) bar.innerHTML = barChips(e);
		filterItems();
	}

	// One field's filter: its choices to tick, yes or no, or a span of dates
	async function editFilter(entityId, fieldName)
	{
		const e = entityOf(entityId);
		const f = e && fieldsOf(e).find((x) => x.name === fieldName);
		if (!f || !filterable(f)) return;
		const old = filtersOf(e)[f.name];
		if (isPeople(f)) await loadPeople();
		const st = picks(f) ? { picked: Array.isArray(old) ? old.slice() : [] }
			: f.type === 'checkbox' ? { yn: old === 'yes' || old === 'no' ? old : '' }
				: { preset: old && old.preset || '', from: old && old.from || '', to: old && old.to || '' };
		const chip = (attr, value, label, on) => `<button type="button" class="chip ${on ? 'on' : ''}" ${attr}="${esc(value)}" aria-pressed="${on}">${esc(label)}</button>`;
		const body = () =>
		{
			if (picks(f))
			{
				// Choices the field no longer offers stay while they're ticked, so they can be unticked
				const offered = choicesOf(f);
				const choices = offered.concat(st.picked.filter((x) => x !== NONE && !offered.some((c) => c.v === x)).map((x) => ({ v: x, label: choiceLabel(f, x) })));
				// None, for items with nothing picked, set apart from the choices
				return `<p class="faint" style="margin:0 0 8px">${f.type === 'preset-list' ? 'Items with one of these' : 'Items with any of these'}</p>
					<div class="chips">${chip('data-choice', NONE, 'None', st.picked.includes(NONE))}</div>
					<hr class="filter-sep">
					<div class="chips" data-choices>${choices.map((c) => chip('data-choice', c.v, c.label, st.picked.includes(c.v))).join('')}</div>`;
			}
			if (f.type === 'checkbox') return `<div class="chips">${[['', 'Any'], ['yes', 'Yes'], ['no', 'No']].map(([v, l]) => chip('data-yn', v, l, st.yn === v)).join('')}</div>`;
			return `<div class="chips">${[{ id: '', label: 'Any' }].concat(DATE_PRESETS).map((d) => chip('data-preset', d.id, d.label, st.preset === d.id)).join('')}</div>
				<div class="field-grid" data-range ${st.preset === 'range' ? '' : 'hidden'} style="margin-top:10px">
					<div class="field"><label>From</label><input type="date" data-from value="${esc(st.from)}"></div>
					<div class="field"><label>To</label><input type="date" data-to value="${esc(st.to)}"></div>
				</div>`;
		};
		const r = await dialog(`
			${B.dlgTitle(`Filter by ${(f.caption || f.name).toLowerCase()}`)}
			<div data-body>${body()}</div>
			<div class="dlg-btns"><button class="btn" data-dlg="clear">Clear</button><button class="btn primary" data-dlg="apply">Show</button></div>`, (box) =>
		{
			box.addEventListener('click', (ev) =>
			{
				const t = ev.target.closest('[data-choice],[data-yn],[data-preset]');
				if (!t) return;
				if (t.dataset.choice != null)
				{
					const c = t.dataset.choice;
					st.picked = st.picked.includes(c) ? st.picked.filter((x) => x !== c) : st.picked.concat(c);
				}
				else if (t.dataset.yn != null) st.yn = t.dataset.yn;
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
		const set = Object.assign({}, filtersOf(e));
		let v = null;
		if (r === 'apply')
		{
			if (picks(f)) v = st.picked.length ? st.picked : null;
			else if (f.type === 'checkbox') v = st.yn || null;
			else if (st.preset === 'range')
			{
				const [from, to] = st.from && st.to && st.from > st.to ? [st.to, st.from] : [st.from, st.to];
				v = from || to ? { preset: 'range', from, to } : null;
			}
			else v = st.preset ? { preset: st.preset } : null;
		}
		set[f.name] = v;
		setFilters(e, set);
		filtersChanged(e);
	}

	// ---------------------------------------------------------------- one item

	const localNow = () => { const d = new Date(); d.setSeconds(0, 0); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };

	// What a lookup's database asks to be shown with its data (TMDB's terms: its logo and notice)
	function creditLine(a)
	{
		const https = (u) => /^https:\/\//i.test(String(u || ''));
		if (!a || !a.notice) return '';
		const logo = https(a.logo) ? `<img src="${esc(a.logo)}" alt="${esc(a.name || '')}" height="10">` : esc(a.name || '');
		return `<small class="faint lookup-credit">${https(a.url) ? `<a href="${esc(a.url)}" target="_blank" rel="noopener">${logo}</a>` : logo} ${esc(a.notice)}</small>`;
	}

	// A field a code is scanned or typed into: a scan button beside it, and a line under it that says
	// what a lookup found
	function codeInput(f, v, st, label, attrs)
	{
		const lk = lookupOf(f), src = lk && sourceOf(lk.source);
		const msg = st.msg[f.name];
		const fills = lk ? Object.values(lk.fill).map((n) => fieldsOf(entityOf(st.entity)).find((x) => x.name === n)).filter(Boolean).map((x) => x.caption || x.name) : [];
		const hint = msg ? msg.text : lk ? `${src ? `Enter or scan the ${src.code}` : 'Enter or scan the code'}${fills.length ? ` to fill ${fills.slice(0, 3).join(', ')}${fills.length > 3 ? '…' : ''}` : ''}` : '';
		const scan = scans(f) && !B.cameraUnavailable() ? `<button type="button" class="icon-btn" data-scan-into="${esc(f.name)}" title="Scan a barcode into ${esc(f.caption || f.name)}" aria-label="Scan a barcode">${icon('scan')}</button>` : '';
		const number = /^number/.test(f.type) ? `type="number" ${f.type === 'number-integral' ? 'step="1" inputmode="numeric"' : 'step="any" inputmode="decimal"'}` : 'maxlength="1000" autocomplete="off" autocapitalize="off" spellcheck="false"';
		return `<div class="field"><label>${label}${f.type === 'number-currency' ? ` (${esc(C.currency || 'USD')})` : ''}</label>
			<div class="code-row"><input ${attrs} ${number} ${lk ? 'enterkeyhint="search"' : ''} value="${esc(v)}">${scan}</div>
			${hint ? `<small class="${msg && msg.error ? 'bad' : 'faint'}" data-code-msg="${esc(f.name)}">${esc(hint)}</small>` : ''}
			${msg && msg.credit ? creditLine(msg.credit) : ''}</div>`;
	}

	// A pick-from-a-list field folds to one row saying what's chosen ("Fiction, Signed", or None);
	// tapping it opens its options as chips. Picking one of a single pick folds it again.
	function pickField(f, v, st, label)
	{
		const many = f.type !== 'preset-list';
		const on = many ? pickedOf(v) : v ? [v] : [];
		const offered = choicesOf(f);
		const chosen = offered.filter((o) => on.includes(o.v)).map((o) => o.label).concat(on.filter((x) => !offered.some((o) => o.v === x)).map((x) => choiceLabel(f, x)));
		const open = st.openPick === f.name;
		return `<div class="field pick-field ${open ? 'open' : ''}"><label>${label}</label>
			<button type="button" class="pick-sum" data-pick-open="${esc(f.name)}" aria-expanded="${open}"><span class="${chosen.length ? '' : 'faint'}">${chosen.length ? esc(chosen.join(', ')) : isPeople(f) ? 'No one' : 'None'}</span>${icon(open ? 'chevU' : 'chevD')}</button>
			${open ? `<div class="chips" ${many ? 'data-many' : 'data-one'}="${esc(f.name)}">${offered.map((o) => `<button type="button" class="chip ${on.includes(o.v) ? 'on' : ''}" data-v="${esc(o.v)}">${esc(o.label)}</button>`).join('')}</div>` : ''}</div>`;
	}

	function fieldInput(f, v, st)
	{
		const label = `${esc(f.caption || f.name)}${f.input_required == 1 ? ' *' : ''}`;
		const attrs = `data-uf="${esc(f.name)}"`;
		if (logOf(f)) return logInput(f, v, st, label);
		if (scans(f) || lookupOf(f)) return codeInput(f, v, st, label, attrs);
		switch (f.type)
		{
			case 'text-multi-line':
				return `<div class="field"><label>${label}</label><textarea ${attrs} rows="3">${esc(v)}</textarea></div>`;
			case 'number-integral':
				// A whole number counts up and down with − and + at the end of the field
				return `<div class="field"><label>${label}</label><div class="code-row num-row"><input ${attrs} type="number" step="1" inputmode="numeric" value="${esc(v)}">
					<button type="button" class="round" data-step-into="${esc(f.name)}" data-step="-1" title="One less" aria-label="One less">${icon('minus')}</button>
					<button type="button" class="round" data-step-into="${esc(f.name)}" data-step="1" title="One more" aria-label="One more">${icon('plus')}</button></div></div>`;
			case 'number-decimal':
			case 'number-currency':
				return `<div class="field"><label>${label}${f.type === 'number-currency' ? ` (${esc(C.currency || 'USD')})` : ''}</label><input ${attrs} type="number" ${f.type === 'number-integral' ? 'step="1" inputmode="numeric"' : 'step="any" inputmode="decimal"'} value="${esc(v)}"></div>`;
			case 'date':
				return `<div class="field"><label>${label}</label><input ${attrs} type="date" value="${esc(String(v || '').slice(0, 10))}"></div>`;
			case 'datetime':
				return `<div class="field"><label>${label}</label><input ${attrs} type="datetime-local" value="${esc(String(v || '').replace(' ', 'T').slice(0, 16))}"></div>`;
			case 'checkbox':
				return `<label class="switch"><input type="checkbox" ${attrs} ${B.truthy(v) ? 'checked' : ''}><span>${label}</span></label>`;
			case 'preset-list':
			case 'preset-checklist':
			case PEOPLE:
				// Who an item names is for those who can edit the list to change
				if (st.lockPeople) return `<label class="dlg-label">${label}</label><div class="set-row static"><span>${esc(pickedOf(v).map((id) => choiceLabel(f, id)).join(', ') || 'No one')}</span></div>`;
				return pickField(f, v, st, label);
			case 'link-with-title':
			{
				let j = {};
				try { j = v ? JSON.parse(v) : {}; } catch (e) { j = { link: v }; }
				return `<label class="dlg-label">${label}</label><div class="field-grid"><div class="field"><label>Title</label><input data-link-title="${esc(f.name)}" value="${esc(j.title || '')}"></div><div class="field"><label>Address</label><input data-link-href="${esc(f.name)}" inputmode="url" value="${esc(j.link || '')}" placeholder="https://"></div></div>`;
			}
			case 'link':
				return `<div class="field"><label>${label}${v ? ` <a href="${esc(v)}" target="_blank" rel="noopener">open</a>` : ''}</label><input ${attrs} inputmode="url" value="${esc(v)}" placeholder="https://"></div>`;
			case 'image':
			case 'file':
			{
				const pending = st.files[f.name];
				const cur = pending === null ? '' : v;
				return `<label class="dlg-label">${label}</label>
					<div class="file-field">
						${pending ? (f.type === 'image' ? `<span class="thumb lg"><img alt="" src="${preview(st, f.name, pending)}"></span><span class="faint">Saved with the item</span>` : `<span class="faint">${esc(pending.name || 'New picture')} · saved with the item</span>`)
							: cur ? (f.type === 'image' ? `<span class="thumb lg" data-act="photo" data-path="${esc(picturePath(cur, 256))}">${imgTag(picturePath(cur, 256))}</span>` : `<button type="button" class="btn ghost" data-act="item-file-open" data-v="${esc(cur)}">${icon('external')}${esc(fileName(cur))}</button>`)
							: '<span class="faint">None</span>'}
						<span class="chips">
							${f.type === 'image' ? `<button type="button" class="chip" data-pick-file="${esc(f.name)}" data-capture="1">${icon('camera')}Take photo</button>` : ''}
							<button type="button" class="chip" data-pick-file="${esc(f.name)}">${icon(f.type === 'image' ? 'image' : 'plus')}${f.type === 'image' ? 'Choose' : 'Choose file'}</button>
							${cur || pending ? `<button type="button" class="chip" data-clear-file="${esc(f.name)}">${icon('x')}Remove</button>` : ''}
						</span>
					</div>`;
			}
			default:
			{
				const pool = st.pool && st.pool[f.name];
				return `<div class="field"><label>${label}</label><input ${attrs} value="${esc(v)}" maxlength="1000"${pool ? ' autocomplete="off"' : ''}>${pool ? `<div class="chips suggest" data-suggest="${esc(f.name)}">${st.hint[f.name] || ''}</div>` : ''}</div>`;
			}
		}
	}

	// An item's code and what can be done with it: print its label, use a sticker, number it, remove it
	function labelSection(e, it, st)
	{
		if (!C.itemLabels) return '';
		const prefix = cleanPrefix(e.code_prefix);
		const a = `data-entity="${e.id}" data-id="${it.id}" ${mineAttr(e, it)}`;
		const sub = st.code ? 'Scan it to find this item again'
			: prefix ? `Printing its label numbers it ${prefix}-…` : 'No code yet: use a sticker, or give the list a code prefix';
		return `<label class="dlg-label">Label</label>
			<div class="set-row static item-label"><span class="ico">${icon('qr')}</span><span><b class="${st.code ? 'item-code' : ''}">${esc(st.code || 'No code')}</b><small>${esc(sub)}</small></span></div>
			<div class="chips" style="margin-bottom:14px">
				${printable(e) ? `<button type="button" class="chip" data-act="item-print" ${a}>${icon('printer')}Print label</button>` : ''}
				<button type="button" class="chip" data-act="item-sticker" ${a}>${icon('barcode')}Use a sticker</button>
				${!st.code && prefix ? `<button type="button" class="chip" data-act="item-number" ${a}>${icon('plus')}Give it a number</button>` : ''}
				${st.code ? `<button type="button" class="chip" data-act="item-uncode" ${a}>${icon('x')}Remove code</button>` : ''}
			</div>`;
	}

	// The sheet header's picture: the item's first picture field, tapped to take, choose or remove one, else a plain icon
	function headPicture(e, st)
	{
		const f = iconField(e);
		if (!f) return `<span class="thumb lg emoji">${icon('note')}</span>`;
		const pending = st.files[f.name];
		const cur = pending === null ? '' : st.values[f.name];
		const inner = pending ? `<img alt="" src="${preview(st, f.name, pending)}">` : cur ? imgTag(picturePath(cur, 160)) : icon('note');
		return `<span data-pick-file="${esc(f.name)}" data-menu="1" title="${esc(f.caption || f.name)}: change picture"><span class="thumb lg ${pending || cur ? '' : 'emoji'}">${inner}</span><i>${icon('camera')}</i></span>`;
	}

	// A picture picked but not saved yet, shown from this device
	function preview(st, name, file)
	{
		const p = st.previews[name];
		if (p && p.file === file) return p.url;
		if (p) URL.revokeObjectURL(p.url);
		st.previews[name] = { file, url: URL.createObjectURL(file) };
		return st.previews[name].url;
	}

	// found: the item itself, when it came from a code scanned in another list's page
	function openItem(entityId, id, found)
	{
		const e = entityOf(entityId);
		if (!e) return;
		const it = id ? found || itemOf(e, id) : null;
		if (id && !it) return;
		const values = {};
		for (const f of fieldsOf(e))
		{
			let v = it ? it.values[f.name] : f.default_value;
			if (!it && f.type === 'datetime' && v === 'now') v = localNow().replace('T', ' ') + ':00';
			if (!it && f.type === 'date' && v === 'now') v = B.iso(B.today());
			values[f.name] = v == null ? '' : String(v);
		}
		// msg: a lookup's line under its field. auto: values a lookup (or a new item's defaults) put
		// in, which another lookup may replace without asking. looked: the code each field last looked up.
		// pool: the values each text field can suggest. hint: what shows under it now.
		const st = { entity: e.id, id: it ? it.id : '', code: codeOf(it), values, mineItem: namesMe(e, it), lockPeople: mineOn(e), files: {}, previews: {}, msg: {}, auto: it ? {} : Object.assign({}, values), autoFiles: {}, looked: {}, seq: 0, pool: {}, hint: {} };
		for (const f of fieldsOf(e))
		{
			const pool = suggestPool(e, f, it && it.id);
			if (pool) st.pool[f.name] = pool;
		}
		const sheet = openSheet('');
		sheet.classList.add('item-edit');
		sheet._st = st;
		const hasLookup = fieldsOf(e).some(lookupOf);
		if (hasLookup && !sourcesList) loadSources().then(() => { if (sheet.isConnected) draw(); }).catch(() => {});
		const draw = () =>
		{
			const keep = sheet.scrollTop;
			// A redraw (a lookup filling fields) keeps the field being typed in focused
			const a = document.activeElement;
			const focused = a && sheet.contains(a) && a.dataset.uf;
			let caret = null;
			try { caret = focused ? a.selectionStart : null; } catch (err) { /* a number field */ }
			sheet.innerHTML = `
				<div class="grab"></div>
				<div class="edit-head">
					${headPicture(e, st)}
					<div><h2 style="margin:0">${it ? esc(titleOf(e, it)) : 'Add to ' + esc(e.caption || e.name)}</h2><div class="muted">${esc(e.caption || e.name)}${st.code ? ` · <span class="item-code">${esc(st.code)}</span>` : ''}</div></div>
					${it ? `<button class="icon-btn danger" data-act="item-delete" data-entity="${e.id}" data-id="${it.id}" title="Delete">${icon('trash')}</button>` : ''}
				</div>
				${formFields(e).filter((f) => f !== iconField(e)).map((f) => fieldInput(f, st.values[f.name], st)).join('')}
				${it ? labelSection(e, it, st) : ''}
				<div class="dlg-btns"><button type="button" class="btn" data-act="close-sheet">Cancel</button>${!it && C.itemLabels && printable(e) ? `<button type="button" class="btn" data-act="item-save" data-print="1" data-entity="${e.id}" data-id="">${icon('printer')}Add &amp; print label</button>` : ''}<button type="button" class="btn primary" data-act="item-save" data-entity="${e.id}" data-id="${it ? it.id : ''}" ${mineAttr(e, it)}>${it ? 'Save changes' : 'Add'}</button></div>`;
			sheet.scrollTop = keep;
			const el = focused && sheet.querySelector(`[data-uf="${CSS.escape(focused)}"]`);
			if (el)
			{
				el.focus({ preventScroll: true });
				try { if (caret != null) el.setSelectionRange(caret, caret); } catch (err) { /* a number field */ }
			}
		};
		sheet._draw = draw;
		draw();
		if (it && fieldsOf(e).some(logOf)) loadItemLog(e, st).then(() => { if (sheet.isConnected) draw(); }).catch(() => {});

		const setMsg = (name, text, error, credit) =>
		{
			st.msg[name] = text ? { text, error: !!error, credit: credit || null } : null;
			const el = sheet.querySelector(`[data-code-msg="${CSS.escape(name)}"]`);
			if (el && text && !credit && !sheet.querySelector('.lookup-credit')) { el.textContent = text; el.className = error ? 'bad' : 'faint'; }
			else draw();
		};

		// Looks a field's code up and fills the fields its lookup names
		const runLookup = async (f, code) =>
		{
			const lk = lookupOf(f);
			code = String(code || '').trim();
			if (!lk || !code || st.looked[f.name] === code) return;
			st.looked[f.name] = code;
			const seq = ++st.seq;
			setMsg(f.name, 'Looking it up…');
			let r;
			try { r = await get(`/basil/lookup/${encodeURIComponent(lk.source)}/${encodeURIComponent(code).replace(/%2F/gi, '/')}`); }
			catch (err)
			{
				// Unreachable: leaving the field again tries again
				if (err.status !== 400 && err.status !== 404) delete st.looked[f.name];
				if (seq === st.seq && sheet.isConnected) setMsg(f.name, err.message, true);
				return;
			}
			if (seq !== st.seq || !sheet.isConnected) return;
			await fillFrom(f, lk, r);
		};

		const fillFrom = async (f, lk, r) =>
		{
			const byName = new Map(fieldsOf(e).map((x) => [x.name, x]));
			const changes = [];
			for (const [attr, target] of Object.entries(lk.fill))
			{
				const t = byName.get(target);
				let v = String((r.values || {})[attr] || '').trim();
				if (!t || t === f || !v) continue;
				if (t.type === 'image' || t.type === 'file')
				{
					const mine = st.files[t.name] ? st.autoFiles[t.name] !== st.files[t.name] : st.files[t.name] !== null && !!st.values[t.name];
					changes.push({ f: t, url: v, mine });
					continue;
				}
				if (/^number/.test(t.type))
				{
					const n = parseFloat(v.replace(/[^0-9.-]/g, ''));
					if (isNaN(n)) continue;
					v = String(t.type === 'number-integral' ? Math.round(n) : n);
				}
				if (t.type === 'preset-list')
				{
					v = presets(t).find((o) => o.toLowerCase() === v.toLowerCase());
					if (!v) continue;
				}
				const cur = st.values[t.name] || '';
				if (cur === v) continue;
				changes.push({ f: t, value: v, mine: cur !== '' && cur !== st.auto[t.name] });
			}
			// The empty fields fill at once
			const fetching = apply(changes.filter((c) => !c.mine));
			setMsg(f.name, `Found in ${r.found_in}`, false, r.attribution);
			draw();
			// What the user filled in is theirs: offer to replace it rather than doing it
			const theirs = changes.filter((c) => c.mine);
			let replace = new Set();
			if (theirs.length)
			{
				let box = null;
				const ok = await dialog(`
					<h3>Replace what you filled in?</h3>
					<p>${esc(r.found_in || 'The lookup')} has something else for ${theirs.length === 1 ? 'this field' : 'these fields'}.</p>
					${theirs.map((c, i) => `<label class="switch"><input type="checkbox" data-i="${i}" checked><span>${esc(c.f.caption || c.f.name)}<small class="faint" style="display:block;font-weight:400">${c.url ? 'A new picture' : esc(c.value)}${c.url || !st.values[c.f.name] ? '' : ` instead of ${esc(st.values[c.f.name])}`}</small></span></label>`).join('')}
					<div class="dlg-btns"><button class="btn" data-dlg="cancel">Keep mine</button><button class="btn primary" data-dlg="ok">Replace</button></div>`, (b) => { box = b; });
				if (ok === 'ok' && box) replace = new Set(theirs.filter((c, i) => box.querySelector(`[data-i="${i}"]`).checked));
				if (!sheet.isConnected) return;
				if (replace.size) { const more = apply([...replace]); draw(); await more; }
			}
			await fetching;
			if (sheet.isConnected) draw();
		};

		// Puts values in at once; pictures are addresses, downloaded here and saved with the item like
		// a chosen one. A site that doesn't let the browser fetch it (CORS) is skipped quietly.
		const apply = (changes) =>
		{
			for (const c of changes) if (!c.url) { st.values[c.f.name] = c.value; st.auto[c.f.name] = c.value; }
			return Promise.all(changes.filter((c) => c.url).map(async (c) =>
			{
				try
				{
					const res = await fetch(c.url, { credentials: 'omit' });
					const blob = res.ok ? await res.blob() : null;
					if (!blob || !blob.size || (c.f.type === 'image' && !/^image\//.test(blob.type))) return;
					const ext = (blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '');
					const file = new File([blob], `${(c.f.caption || c.f.name).replace(/[^\w .-]/g, '').trim() || 'picture'}.${ext}`, { type: blob.type });
					st.files[c.f.name] = file;
					st.autoFiles[c.f.name] = file;
				}
				catch (err) { /* not fetchable from the browser */ }
			}));
		};

		// A typed code is looked up as soon as it's whole and right (a USB scanner types it in a
		// burst), or when the field is left or Enter is pressed
		let typing = 0;
		const fieldOf = (el) => (el.dataset && el.dataset.uf ? fieldsOf(e).find((x) => x.name === el.dataset.uf) : null);
		sheet.addEventListener('input', (ev) =>
		{
			const f = fieldOf(ev.target);
			if (!f || !lookupOf(f)) return;
			clearTimeout(typing);
			const code = ev.target.value;
			// Kept before a redraw below can put the old value back
			st.values[f.name] = code;
			if (st.msg[f.name] && st.looked[f.name] !== code.trim()) setMsg(f.name, '');
			if (codeComplete(lookupOf(f).source, code)) typing = setTimeout(() => runLookup(f, code), 450);
		});
		sheet.addEventListener('change', (ev) =>
		{
			const f = fieldOf(ev.target);
			if (f && lookupOf(f)) { clearTimeout(typing); runLookup(f, ev.target.value); }
		});
		sheet.addEventListener('keydown', (ev) =>
		{
			const f = ev.key === 'Enter' && fieldOf(ev.target);
			if (!f || !lookupOf(f)) return;
			ev.preventDefault();
			clearTimeout(typing);
			runLookup(f, ev.target.value);
		});
		sheet.addEventListener('click', async (ev) =>
		{
			const b = ev.target.closest('[data-scan-into]');
			if (!b) return;
			const f = fieldsOf(e).find((x) => x.name === b.dataset.scanInto);
			const src = lookupOf(f) && sourceOf(lookupOf(f).source);
			const code = await B.scanDialog({ title: `Scan ${f.caption || f.name}`, hint: src ? src.hint : '' });
			if (!code || !sheet.isConnected) return;
			st.values[f.name] = code;
			const input = sheet.querySelector(`[data-uf="${CSS.escape(f.name)}"]`);
			if (input) input.value = code;
			if (lookupOf(f)) { delete st.looked[f.name]; runLookup(f, code); }
		});

		// − and + on a whole number: as if it were typed, so everything that watches typing sees it
		sheet.addEventListener('click', (ev) =>
		{
			const b = ev.target.closest('[data-step-into]');
			if (!b) return;
			const input = sheet.querySelector(`[data-uf="${CSS.escape(b.dataset.stepInto)}"]`);
			if (!input) return;
			input.value = String((parseInt(input.value, 10) || 0) + parseInt(b.dataset.step, 10));
			input.dispatchEvent(new Event('input', { bubbles: true }));
		});

		sheet.addEventListener('input', (ev) =>
		{
			const t = ev.target;
			if (t.dataset.uf) st.values[t.dataset.uf] = t.type === 'checkbox' ? (t.checked ? '1' : '0') : t.type === 'datetime-local' && t.value ? t.value.replace('T', ' ') + ':00' : t.value;
			const name = t.dataset.linkTitle || t.dataset.linkHref;
			if (name)
			{
				const title = sheet.querySelector(`[data-link-title="${CSS.escape(name)}"]`).value.trim();
				const link = sheet.querySelector(`[data-link-href="${CSS.escape(name)}"]`).value.trim();
				st.values[name] = title || link ? JSON.stringify({ title, link }) : '';
			}
		});
		// Suggestions: the list's values holding what's typed while the field has focus, and on leaving
		// it, the list's spelling of the same value, or "Did you mean" for one a letter or two away
		const poolOf = (t) => t && t.dataset && t.dataset.uf && st.pool[t.dataset.uf];
		const hint = (name, html) =>
		{
			st.hint[name] = html;
			const box = sheet.querySelector(`[data-suggest="${CSS.escape(name)}"]`);
			if (box) box.innerHTML = html;
		};
		const chipOf = (v, n) => `<button type="button" class="chip" data-suggest-v="${esc(v)}">${esc(v)}${n > 1 ? `<small>${n}</small>` : ''}</button>`;
		const offer = (t) => hint(t.dataset.uf, suggestionsFor(poolOf(t), t.value).map((p) => chipOf(p.v, p.n)).join(''));
		sheet.addEventListener('focusin', (ev) => { if (poolOf(ev.target)) offer(ev.target); });
		sheet.addEventListener('input', (ev) => { if (poolOf(ev.target)) offer(ev.target); });
		sheet.addEventListener('focusout', (ev) =>
		{
			const t = ev.target, pool = poolOf(t);
			if (!pool) return;
			const name = t.dataset.uf, m = matchOf(pool, t.value);
			if (m && m.snap && t.value !== m.snap)
			{
				t.value = st.values[name] = m.snap;
				hint(name, `<small class="faint">Matched the list's spelling</small>`);
			}
			else if (m && m.maybe) hint(name, `<small class="faint">Did you mean</small>${chipOf(m.maybe)}`);
			else hint(name, '');
		});
		// A tap on a suggestion mustn't take the focus first, or leaving the field redraws it away
		sheet.addEventListener('mousedown', (ev) => { if (ev.target.closest('[data-suggest-v]')) ev.preventDefault(); });
		sheet.addEventListener('click', (ev) =>
		{
			const b = ev.target.closest('[data-suggest-v]');
			if (!b) return;
			const name = b.closest('[data-suggest]').dataset.suggest;
			const input = sheet.querySelector(`[data-uf="${CSS.escape(name)}"]`);
			st.values[name] = b.dataset.suggestV;
			if (input) input.value = b.dataset.suggestV;
			hint(name, '');
		});

		sheet.addEventListener('click', async (ev) =>
		{
			const one = ev.target.closest('[data-one] [data-v]'), many = ev.target.closest('[data-many] [data-v]');
			const pick = ev.target.closest('[data-pick-file]'), clear = ev.target.closest('[data-clear-file]');
			const fold = ev.target.closest('[data-pick-open]');
			if (fold) st.openPick = st.openPick === fold.dataset.pickOpen ? null : fold.dataset.pickOpen;
			else if (one)
			{
				const n = one.parentNode.dataset.one;
				st.values[n] = st.values[n] === one.dataset.v ? '' : one.dataset.v;
				if (st.values[n]) st.openPick = null;
			}
			else if (many)
			{
				const n = many.parentNode.dataset.many;
				const on = pickedOf(st.values[n]);
				st.values[n] = (on.includes(many.dataset.v) ? on.filter((x) => x !== many.dataset.v) : on.concat(many.dataset.v)).join(',');
			}
			else if (pick)
			{
				const f = fieldsOf(e).find((x) => x.name === pick.dataset.pickFile);
				const has = st.files[f.name] || (st.files[f.name] !== null && st.values[f.name]);
				const file = pick.dataset.menu ? await B.photoMenu({ title: f.caption || f.name, remove: !!has })
					: f.type === 'image' ? await B.choosePhoto(!!pick.dataset.capture) : await chooseFile();
				if (!file) return;
				st.files[f.name] = file === 'remove' ? null : file;
			}
			else if (clear) st.files[clear.dataset.clearFile] = null;
			else return;
			draw();
		});
	}

	function chooseFile()
	{
		return new Promise((resolve) =>
		{
			const input = document.createElement('input');
			input.type = 'file';
			input.addEventListener('change', () => resolve(input.files[0] || null));
			input.addEventListener('cancel', () => resolve(null));
			input.click();
		});
	}

	// A file into Grocy's user files; the value a file field takes
	async function uploadFile(file)
	{
		const ext = (String(file.name || '').match(/\.([A-Za-z0-9]{1,8})$/) || [, 'bin'])[1].toLowerCase();
		let stored;
		do { stored = B.newPictureName().replace(/\.jpg$/, '.' + ext); } while (/[/+]/.test(btoa(stored)));
		await raw('PUT', '/files/userfiles/' + btoa(stored), file);
		return btoa(stored) + '_' + b64(String(file.name || 'file').replace(/[^\w .-]/g, '').trim() || 'file');
	}

	// ---------------------------------------------------------------- log fields

	const logWhoKey = (f) => 'basil.logWho.' + f.id;
	const amountText = (n, lg) => `${nf.format(n)}${lg.unit ? ' ' + lg.unit : ''}`;
	// The Log button says what a tap logs: Log 20 minutes
	const logLabel = (amount, lg) => { const n = parseFloat(String(amount).replace(',', '.')); return n ? `Log ${amountText(n, lg)}` : 'Log'; };
	const personName = (log, id) => (id == null ? 'Before the log' : ((log.people || []).find((p) => p.id == id) || { name: 'Someone' }).name);
	const startOfWeek = () => { const d = B.today(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return B.iso(d); };
	const sumOf = (list) => list.reduce((t, x) => t + x.amount, 0);
	const canLog = (e, st) => !B.can || B.can(`entity:${e.id}`, 'edit') || (!!(st && st.mineItem) && B.can(`entity:${e.id}`, 'mine'));

	// Who a tap logs for: the last one picked on this field, else the signed-in user. On a wall tablet
	// everyone shares one sign-in, so it's picked rather than taken from who's signed in. Only someone who
	// manages the list picks (Basil Server 0.8.11 says with log.manage); anyone else logs for themselves.
	const logsForOthers = (log) => log.manage !== false;
	const ownsEntry = (log, x) => logsForOthers(log) || (log.me != null && x.user_id == log.me);
	function logWho(f, log)
	{
		if (!logsForOthers(log)) return log.me;
		const saved = localStorage.getItem(logWhoKey(f));
		const ids = (log.people || []).map((p) => String(p.id));
		if (saved && ids.includes(saved)) return parseInt(saved, 10);
		const me = log.me != null ? log.me : C.userId;
		return ids.includes(String(me)) ? me : (log.people[0] || {}).id;
	}

	async function loadItemLog(e, st)
	{
		st.log = await get(`/basil/field-log/${e.id}?object_id=${st.id}`);
	}

	// A log on an item: its total and History, who's logging, how much, and Log
	function logInput(f, v, st, label)
	{
		const lg = logOf(f);
		if (!st.id) return `<div class="field"><label>${label}</label><p class="faint" style="margin:4px 0 0">Log ${esc(lg.unit || 'entries')} here once it’s added.</p></div>`;
		const log = st.log;
		const e = entityOf(st.entity);
		const mine = log ? log.entries.filter((x) => x.field_id == f.id) : [];
		const week = mine.filter((x) => x.user_id != null && x.at >= startOfWeek());
		const who = log ? logWho(f, log) : null;
		const amount = st.logAmount && st.logAmount[f.name] != null ? st.logAmount[f.name] : lg.step;
		return `<div class="field log-field"><label>${label}</label>
			<div class="log-top"><div class="log-total"><b>${esc(nf.format(parseFloat(v) || 0))}</b>${lg.unit ? `<span>${esc(lg.unit)}</span>` : ''}</div>
				${log ? `<button type="button" class="btn log-hist" data-log-history="${f.id}">${icon('history')}History${week.length ? ` · ${esc(amountText(sumOf(week), lg))} this week` : ''}</button>` : ''}</div>
			${!log ? '<p class="faint" style="margin:4px 0 0">Loading the log…</p>' : !canLog(e, st) ? '' : `
			${logsForOthers(log) ? `<div class="chips log-who" role="group" aria-label="Who">${log.people.map((p) => `<button type="button" class="chip ${p.id == who ? 'on' : ''}" data-log-who="${f.id}" data-v="${p.id}" aria-pressed="${p.id == who}">${esc(p.name)}</button>`).join('')}</div>`
				: `<p class="faint log-as">Logging as ${esc(personName(log, who))}</p>`}
			<div class="code-row log-add"><input type="number" step="${f.type === 'number-integral' ? '1' : 'any'}" inputmode="decimal" data-log-amount="${esc(f.name)}" value="${esc(amount)}" aria-label="How much">
				<button type="button" class="btn primary" data-log-add="${f.id}">${icon('plus')}<span class="log-label">${esc(logLabel(amount, lg))}</span></button></div>`}</div>`;
	}

	// The item sheet's log buttons: who, Log, History
	document.addEventListener('click', async (ev) =>
	{
		const sheet = ev.target.closest('.sheet.item-edit');
		if (!sheet || !sheet._st || !sheet._st.log) return;
		const st = sheet._st, e = entityOf(st.entity);
		const fOf = (id) => fieldsOf(e).find((x) => x.id == id);
		const whoBtn = ev.target.closest('[data-log-who]'), add = ev.target.closest('[data-log-add]'), hist = ev.target.closest('[data-log-history]');
		if (whoBtn)
		{
			localStorage.setItem(logWhoKey(fOf(whoBtn.dataset.logWho)), whoBtn.dataset.v);
			sheet._draw();
		}
		if (add)
		{
			const f = fOf(add.dataset.logAdd), lg = logOf(f);
			const input = sheet.querySelector(`[data-log-amount="${CSS.escape(f.name)}"]`);
			const amount = parseFloat(String(input ? input.value : lg.step).replace(',', '.'));
			if (!amount) return toast('Give how much to log.', { error: true });
			const who = logWho(f, st.log);
			add.disabled = true;
			try
			{
				const r = await post('/basil/field-log', { field_id: f.id, object_id: parseInt(st.id, 10), user_id: who, amount });
				st.values[f.name] = String(r.total);
				st.log.entries.unshift(r.entry);
				if (st.logAmount) delete st.logAmount[f.name];
				toast(`Logged ${amountText(amount, lg)} for ${personName(st.log, who)}`);
				afterLog(e, st.id);
			}
			catch (err) { toast(err.message, { error: true }); }
			add.disabled = false;
			if (sheet.isConnected) sheet._draw();
		}
		if (hist) logHistory(e, st, fOf(hist.dataset.logHistory));
	});
	document.addEventListener('input', (ev) =>
	{
		const t = ev.target;
		const sheet = t.dataset && t.dataset.logAmount != null && t.closest('.sheet.item-edit');
		if (!sheet) return;
		sheet._st.logAmount = Object.assign({}, sheet._st.logAmount, { [t.dataset.logAmount]: t.value });
		const f = fieldsOf(entityOf(sheet._st.entity)).find((x) => x.name === t.dataset.logAmount);
		const label = t.closest('.log-add') && t.closest('.log-add').querySelector('.log-label');
		if (f && label) label.textContent = logLabel(t.value, logOf(f));
	});

	// The list's cards show the new total
	function afterLog(e, id)
	{
		refreshItem(e, id).then(() => { if (sameEntity(e)) drawItems(); }).catch(() => {});
	}

	const whenText = (at) => new Date(String(at).replace(' ', 'T')).toLocaleString(C.locale, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

	// Everything logged on an item's field, newest first, each with who and when; one logged by
	// mistake can be deleted
	function logHistory(e, st, f)
	{
		const lg = logOf(f);
		const rows = () =>
		{
			const mine = st.log.entries.filter((x) => x.field_id == f.id);
			if (!mine.length) return '<p class="faint">Nothing logged yet.</p>';
			const by = new Map();
			mine.forEach((x) => by.set(x.user_id, (by.get(x.user_id) || 0) + x.amount));
			return `<div class="chips" style="margin-bottom:10px">${[...by].map(([id, n]) => `<span class="chip">${esc(personName(st.log, id))} · ${esc(amountText(n, lg))}</span>`).join('')}</div>
				<div class="log-list">${mine.map((x) => `<div class="log-entry"><div><b>${esc(personName(st.log, x.user_id))}</b> · ${esc(amountText(x.amount, lg))}<small>${esc(whenText(x.at))}${x.note && x.user_id != null ? ' · ' + esc(x.note) : ''}</small></div>
					${canLog(e, st) && ownsEntry(st.log, x) ? `<button type="button" class="icon-btn" data-log-del="${x.id}" title="Delete" aria-label="Delete">${icon('trash')}</button>` : ''}</div>`).join('')}</div>`;
		};
		dialog(`<h3>${esc(f.caption || f.name)}</h3><div data-rows>${rows()}</div><div class="dlg-btns"><button class="btn primary" data-dlg="ok">Done</button></div>`, (box) =>
		{
			box.classList.add('log-dlg');
			box.addEventListener('click', async (ev) =>
			{
				const b = ev.target.closest('[data-log-del]');
				if (!b) return;
				b.disabled = true;
				try
				{
					const r = await del(`/basil/field-log/${b.dataset.logDel}`);
					st.log.entries = st.log.entries.filter((x) => x.id != b.dataset.logDel);
					if (r && r.total != null) st.values[f.name] = String(r.total);
					box.querySelector('[data-rows]').innerHTML = rows();
					const sheet = $('.sheet.open.item-edit');
					if (sheet && sheet._draw) sheet._draw();
					afterLog(e, st.id);
				}
				catch (err) { b.disabled = false; toast(err.message, { error: true }); }
			});
		});
	}

	// The list's History: each log field added up by person and by item, for this week, month or year,
	// or all time
	async function logReport(entityId)
	{
		const e = entityOf(entityId);
		if (!e) return;
		let log;
		try { log = await get(`/basil/field-log/${e.id}`); }
		catch (err) { return toast(err.message, { error: true }); }
		const items = cachedItems(e) || [];
		const nameOf = (id) => { const it = items.find((x) => x.id == id); return it ? titleOf(e, it) : `#${id}`; };
		const PERIODS = [['week', 'This week'], ['month', 'This month'], ['year', 'This year'], ['all', 'All time']];
		let period = S.ui.logPeriod || 'week';
		const since = () =>
		{
			const d = B.today();
			if (period === 'week') return startOfWeek();
			if (period === 'month') return B.iso(new Date(d.getFullYear(), d.getMonth(), 1));
			if (period === 'year') return B.iso(new Date(d.getFullYear(), 0, 1));
			return '';
		};
		const bars = (pairs, lg) =>
		{
			const max = Math.max(...pairs.map((x) => x[1]), 0);
			return `<div class="log-bars">${pairs.map(([name, n]) => `<div class="log-bar"><span class="nm">${esc(name)}</span><span class="track"><span style="width:${max ? Math.max(3, n / max * 100) : 0}%"></span></span><b>${esc(amountText(n, lg))}</b></div>`).join('')}</div>`;
		};
		const body = () =>
		{
			const from = since();
			return log.fields.map((lf) =>
			{
				const lg = { unit: lf.unit };
				// What a number held before it became a log isn't anyone's, nor in any period
				const mine = log.entries.filter((x) => x.field_id === lf.id && x.user_id != null && (!from || x.at >= from));
				if (!mine.length) return `<h4 class="log-h">${esc(lf.caption)}</h4><p class="faint">Nothing logged ${period === 'all' ? 'yet' : PERIODS.find((p) => p[0] === period)[1].toLowerCase()}.</p>`;
				const byPerson = new Map(), byItem = new Map();
				mine.forEach((x) => { byPerson.set(x.user_id, (byPerson.get(x.user_id) || 0) + x.amount); byItem.set(x.object_id, (byItem.get(x.object_id) || 0) + x.amount); });
				const people = [...byPerson].map(([id, n]) => [personName(log, id), n]).sort((a, b) => b[1] - a[1]);
				const top = [...byItem].map(([id, n]) => [nameOf(id), n]).sort((a, b) => b[1] - a[1]).slice(0, 8);
				return `<h4 class="log-h">${esc(lf.caption)}<span class="faint">${esc(amountText(sumOf(mine), lg))} in all</span></h4>
					${bars(people, lg)}
					${byItem.size > 1 ? `<div class="faint log-sub">By item</div>${bars(top, lg)}` : ''}`;
			}).join('');
		};
		dialog(`<h3>${esc(e.caption || e.name)}</h3>
			<div class="chips" data-periods>${PERIODS.map(([id, label]) => `<button class="chip ${id === period ? 'on' : ''}" data-period="${id}">${label}</button>`).join('')}</div>
			<div data-body>${body()}</div>
			<div class="dlg-btns"><button class="btn primary" data-dlg="ok">Done</button></div>`, (box) =>
		{
			box.classList.add('log-dlg');
			box.addEventListener('click', (ev) =>
			{
				const b = ev.target.closest('[data-period]');
				if (!b) return;
				period = S.ui.logPeriod = b.dataset.period;
				box.querySelectorAll('[data-period]').forEach((x) => x.classList.toggle('on', x === b));
				box.querySelector('[data-body]').innerHTML = body();
			});
		});
	}

	async function saveItem(entityId, id, print)
	{
		const sheet = $('.sheet.open.item-edit');
		const e = entityOf(entityId);
		if (!sheet || !e) return;
		const st = sheet._st;
		const missing = fieldsOf(e).find((f) => f.input_required == 1 && f.type !== 'checkbox' && !(st.files[f.name] || (st.files[f.name] !== null && st.values[f.name])));
		if (missing) return toast(`Fill in ${missing.caption || missing.name}.`, { error: true });
		const isNew = !id;
		const btns = sheet.querySelectorAll('[data-act="item-save"]');
		btns.forEach((b) => { b.disabled = true; });
		try
		{
			const values = Object.assign({}, st.values);
			for (const f of fieldsOf(e)) if (logOf(f)) delete values[f.name];
			for (const f of fieldsOf(e))
			{
				if (!(f.name in st.files)) continue;
				const file = st.files[f.name];
				if (file === null) values[f.name] = '';
				else if (f.type === 'image') values[f.name] = await B.uploadUserfile(await B.shrinkImage(file, 1600, 0.85), (file.name || 'picture').replace(/\.\w+$/, ''));
				else values[f.name] = await uploadFile(file);
			}
			if (!id) id = (await post('/objects/userobjects', { userentity_id: parseInt(e.id, 10) })).created_object_id;
			await put(`/userfields/${key(e)}/${id}`, values);
			if (!print) toast(isNew ? `Added to ${e.caption || e.name}` : 'Saved');
		}
		catch (err)
		{
			btns.forEach((b) => { b.disabled = false; });
			return toast(err.message, { error: true });
		}
		closeSheet();
		// The server numbers it first when it has no code yet; the refresh below brings its code
		if (print)
		{
			try { await get(`/basil/items/${id}/printlabel`); toast(`Added to ${e.caption || e.name}, label printing`); B.sound('printed'); }
			catch (err) { toast('Added, but the label didn’t print: ' + err.message, { error: true }); }
		}
		await refreshItem(e, id).catch(() => loadItems(e)).catch(() => {});
		if (sameEntity(e)) drawItems();
	}

	async function deleteItem(entityId, id)
	{
		const e = entityOf(entityId);
		const it = (S.data.entityItems.get(String(entityId)) || []).find((x) => x.id == id);
		if (!e || !it || !await confirmDialog({ title: `Delete ${titleOf(e, it)}?`, danger: true, ok: 'Delete', icon: 'trash', body: `It goes from ${e.caption || e.name}.` })) return;
		try
		{
			await del(`/objects/userobjects/${id}`);
			toast('Deleted');
		}
		catch (err) { return toast(err.message, { error: true }); }
		closeSheet();
		dropItem(e, id);
		if (sameEntity(e)) drawItems();
	}

	// Opens a file; when requests sign in with a header (an API key or a session token), fetched with it.
	// The headers are read now rather than B.HEADER_AUTH, so a sign-in since the page loaded counts.
	async function openFile(v)
	{
		const headers = B.authHeaders();
		if (!Object.keys(headers).length) return window.open(B.API() + filePath(v), '_blank', 'noopener');
		try
		{
			const res = await fetch(B.API() + filePath(v), { headers });
			if (!res.ok) throw new Error(res.statusText);
			const url = URL.createObjectURL(await res.blob());
			const a = document.createElement('a');
			a.href = url;
			a.download = fileName(v);
			a.click();
			setTimeout(() => URL.revokeObjectURL(url), 60000);
		}
		catch (err) { toast("Couldn't open the file: " + err.message, { error: true }); }
	}

	// ---------------------------------------------------------------- the entities themselves

	function renderManage(v)
	{
		v.innerHTML = `
			${topbar('Custom entities', links() ? `<a class="icon-btn" href="${U('/userentities')}" title="Custom entities in Grocy">${icon('external')}</a>` : '')}
			<p class="muted" style="margin:-6px 0 12px">Lists of your own, like warranties, paint colors or plants, each with the fields you choose.</p>
			<button class="fab" data-act="entity-edit" data-id="" title="Add custom entity" aria-label="Add custom entity">${icon('plus')}</button>
			${S.data.entities.length ? `<div class="grid">${S.data.entities.map((e) =>
			{
				const n = fieldsOf(e).length;
				return `<a class="card shop-item entity-card" href="#/${pageId(e)}">
					<span class="thumb sm emoji">${icon(entityIcon(e))}</span>
					<div class="body"><div class="title">${esc(e.caption || e.name)}</div>
						<div class="meta">${esc([`${n} field${n === 1 ? '' : 's'}`, e.description].filter(Boolean).join(' • '))}</div></div>
					<button class="icon-btn" data-act="entity-edit" data-id="${e.id}" title="Change">${icon('pencil')}</button>
				</a>`;
			}).join('')}</div>`
			: `<div class="empty">${icon('db')}<b>No custom entities yet</b><div>Add one for anything Basil doesn’t track, then give it fields.</div></div>`}`;
	}

	const slug = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s]/g, '').trim().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '').slice(0, 40);

	function openEntity(id)
	{
		const e = id ? entityOf(id) : null;
		const st = { caption: e ? e.caption || '' : '', name: e ? e.name : '', description: e ? e.description || '' : '',
			code_prefix: e ? e.code_prefix || '' : '', code_next: e && e.code_next ? String(e.code_next) : '1', codes_on_cards: codesOnCards(e), print_labels: printsLabels(e),
			show_on_dashboard: onDashboard(e), icon: (iconFromClass(e && e.icon_css_class) || {}).id || null, picking: false };
		const sheet = openSheet('');
		sheet.classList.add('entity-edit');
		st.prefixLocked = prefixIssued(e);
		sheet._st = st;
		sheet.dataset.entity = id || '';
		const draw = () =>
		{
			const fields = e ? fieldsOf(e) : [];
			sheet.innerHTML = `
				<div class="grab"></div>
				<div class="edit-head">
					<span class="thumb lg emoji" data-act="entity-icon-open" title="Choose an icon">${icon(listIconName(st.icon))}</span>
					<div><h2 style="margin:0">${e ? 'Change ' + esc(e.caption || e.name) : 'Add custom entity'}</h2><div class="muted">${e ? 'Its name, and the fields each item has' : 'A list of your own'}</div></div>
					${e ? `<button class="icon-btn danger" data-act="entity-delete" data-id="${e.id}" title="Delete">${icon('trash')}</button>` : ''}
				</div>
				<div class="field"><label>Name</label><input data-f="caption" value="${esc(st.caption)}" maxlength="100" placeholder="Warranties"><small class="faint">${e ? `Its short name is ${esc(e.name)}` : 'It also gets a short name from this, which can’t change later'}</small></div>
				<div class="field"><label>Description</label><input data-f="description" value="${esc(st.description)}" maxlength="200" placeholder="What goes in it"></div>
				<div class="field"><label id="entity-icon-label">Icon</label>
					<button type="button" class="icon-choice" data-act="entity-icon-open" aria-expanded="${st.picking}" aria-labelledby="entity-icon-label entity-icon-name"><span class="ico">${icon(listIconName(st.icon))}</span><span id="entity-icon-name">${esc(LIST_ICON.has(st.icon) ? LIST_ICON.get(st.icon).label : 'None: the plain list icon')}</span>${icon(st.picking ? 'chevU' : 'chevD')}</button>
					${st.picking ? `<div class="icon-grid" role="radiogroup" aria-labelledby="entity-icon-label">${[{ id: null, label: 'None' }].concat(LIST_ICONS).map((x) =>
						`<button type="button" role="radio" aria-checked="${x.id === st.icon}" class="${x.id === st.icon ? 'on' : ''}" data-act="entity-icon" data-icon="${x.id || ''}" title="${esc(x.label)}" aria-label="${esc(x.label)}">${icon(listIconName(x.id))}</button>`).join('')}</div>` : ''}
				</div>
				${C.itemLabels ? `<label class="dlg-label">Item labels</label>
				<div class="field-grid">
					<div class="field"><label>Code prefix</label><input data-f="code_prefix" value="${esc(st.code_prefix)}" maxlength="9" placeholder="BK" autocomplete="off" autocapitalize="characters" spellcheck="false"${st.prefixLocked ? ' disabled' : ''}></div>
					<div class="field"><label>Next number</label><input data-f="code_next" type="number" min="1" step="1" inputmode="numeric" value="${esc(st.code_next)}"></div>
				</div>
				<div class="field" style="margin-top:-6px"><small class="${codeHint(st).bad ? 'bad' : 'faint'}" data-code-hint>${esc(codeHint(st).text)}</small></div>
				${C.labelSwitch ? `<label class="switch"><input type="checkbox" data-f="print_labels" ${st.print_labels ? 'checked' : ''}><span>Print labels<small class="faint" style="display:block;font-weight:400">Off, its items don’t offer Print label. Codes, stickers and scanning still work.</small></span></label>` : ''}
				${canHideCodes() ? `<label class="switch"><input type="checkbox" data-f="codes_on_cards" ${st.codes_on_cards ? 'checked' : ''}><span>Show codes on cards<small class="faint" style="display:block;font-weight:400">Off, an item’s code shows only when it’s opened. Scanning and search still find it.</small></span></label>` : ''}` : ''}
				${C.dashboards ? `<label class="switch"><input type="checkbox" data-f="show_on_dashboard" ${st.show_on_dashboard ? 'checked' : ''}><span>Show on Dashboards<small class="faint" style="display:block;font-weight:400">How many were added over a period, its Log fields’ totals by person, and counts by its pick-from-a-list fields.</small></span></label>` : ''}
				${e ? `<label class="dlg-label">Fields</label>
				<div class="ingredients edit field-order" data-entity="${e.id}">${fields.map((f) => `
					<div class="ingredient" data-field="${f.id}">
						${fields.length > 1 ? `<span class="drag-handle" tabindex="0" role="button" aria-label="Move ${esc(f.caption || f.name)}: drag, or use the arrow keys" title="Drag to reorder">${icon('grip')}</span>` : ''}
						<button type="button" class="what" data-act="field-edit" data-entity="${e.id}" data-id="${f.id}" style="text-align:left"><b>${esc(f.caption || f.name)}${f.input_required == 1 ? ' <span class="faint">· Required</span>' : ''}</b><small>${esc([typeLabel(logOf(f) ? 'log' : f.type), !onCards(f) && 'Not on cards', scans(f) && 'Scanned', C.itemLabels && B.truthy(f.on_label) && !NOT_ON_LABEL.includes(f.type) && 'On label', lookupOf(f) && 'Looks up ' + ((sourceOf(lookupOf(f).source) || {}).name || lookupOf(f).source).toLowerCase()].filter(Boolean).join(' · '))}</small></button>
					</div>`).join('') || '<p class="faint" style="margin:4px">None yet: add the first</p>'}</div>
				<button type="button" class="btn block" data-act="field-edit" data-entity="${e.id}" data-id="" style="margin:8px 0 14px">${icon('plus')}Add field</button>` : ''}
				<div class="dlg-btns"><button type="button" class="btn" data-act="close-sheet">Cancel</button><button type="button" class="btn primary" data-act="entity-save" data-id="${e ? e.id : ''}">${e ? 'Save changes' : 'Next: fields'}</button></div>`;
		};
		sheet._draw = draw;
		draw();
		sheet.addEventListener('input', (ev) =>
		{
			const f = ev.target.dataset.f;
			if (f) st[f] = ev.target.type === 'checkbox' ? ev.target.checked : ev.target.value;
			const hint = (f === 'code_prefix' || f === 'code_next') && sheet.querySelector('[data-code-hint]');
			if (hint) { const h = codeHint(st); hint.textContent = h.text; hint.className = h.bad ? 'bad' : 'faint'; }
		});
		if (!e) setTimeout(() => { const n = sheet.querySelector('[data-f="caption"]'); if (n) n.focus(); }, 280);
	}

	// What the prefix and next number typed give new items
	function codeHint(st)
	{
		const prefix = cleanPrefix(st.code_prefix), n = parseInt(st.code_next, 10);
		if (prefix === null) return { text: 'A prefix is 1 to 8 letters or digits, like BK.', bad: true };
		if (!prefix) return { text: 'No prefix: new items aren’t numbered. Give one, like BK, to number them; an item can still take a sticker’s code.' };
		if (!(n >= 1) || String(n) !== String(st.code_next).trim()) return { text: 'The next number is a whole number, 1 or more.', bad: true };
		return { text: `${st.prefixLocked ? 'Labels with this prefix are out, so it stays. ' : ''}New items are numbered ${numbered(prefix, n)}, ${numbered(prefix, n + 1)}…` };
	}

	async function afterEntityChange()
	{
		await loadEntities().catch(() => {});
		// A new list gets its own access level on Basil Server: fetch them again, or its Fields chip
		// stays locked until the page reloads
		if (C.modules) C.modules = await get(B.modulesPath()).catch(() => C.modules);
		renderNav();
		renderView();
	}

	// In the list's sheet: [id] chooses that icon (null: none) and closes the grid; undefined opens
	// or closes it. The sheet is drawn again from what's typed, which its inputs keep in st.
	function entityIconPick(id)
	{
		const sheet = $('.sheet.open.entity-edit');
		if (!sheet || !sheet._draw) return;
		const st = sheet._st;
		if (id === undefined) st.picking = !st.picking;
		else { st.icon = id; st.picking = false; }
		const scroll = sheet.scrollTop;
		sheet._draw();
		sheet.scrollTop = scroll;
		const back = sheet.querySelector(id === undefined && st.picking ? '.icon-grid button.on, .icon-grid button' : '.icon-choice');
		if (back) back.focus({ preventScroll: true });
	}

	async function saveEntity(id)
	{
		const sheet = $('.sheet.open.entity-edit');
		if (!sheet) return;
		const st = sheet._st;
		if (!st.caption.trim()) return toast('Give it a name.', { error: true });
		// Every list is in the menu, arranged with tap and hold; a new one is also in grocy's own sidebar
		const body = { caption: st.caption.trim(), description: st.description.trim() || null };
		if (!id) body.show_in_sidebar_menu = 1;
		const iconClass = classToSave(st.icon, id ? (entityOf(id) || {}).icon_css_class : null);
		if (iconClass != null && (id || iconClass)) body.icon_css_class = iconClass;
		if (C.itemLabels)
		{
			const h = codeHint(st);
			if (h.bad) return toast(h.text, { error: true });
			body.code_prefix = cleanPrefix(st.code_prefix) || null;
			if (body.code_prefix) body.code_next = parseInt(st.code_next, 10);
			if (canHideCodes()) body.codes_on_cards = st.codes_on_cards ? 1 : 0;
			if (C.labelSwitch) body.print_labels = st.print_labels ? 1 : 0;
		}
		if (C.dashboards) body.show_on_dashboard = st.show_on_dashboard ? 1 : 0;
		try
		{
			if (id) await put(`/objects/userentities/${id}`, body);
			else
			{
				let name = slug(st.caption) || 'list';
				if (/^\d/.test(name)) name = 'list_' + name;
				for (let i = 2; S.data.entities.some((x) => x.name === name); i++) name = slug(st.caption) + '_' + i;
				id = (await post('/objects/userentities', Object.assign({ name }, body))).created_object_id;
			}
		}
		catch (err) { return toast(err.message, { error: true }); }
		const isNew = !sheet.dataset.entity;
		toast(isNew ? `Added ${body.caption}: now give it fields` : `Saved ${body.caption}`);
		closeSheet(true);
		await afterEntityChange();
		if (isNew) { location.hash = '#/' + pageId({ id }); setTimeout(() => openEntity(id), 300); }
	}

	async function deleteEntity(id)
	{
		const e = entityOf(id);
		if (!e) return;
		const items = await loadItems(e).catch(() => cachedItems(e) || []);
		if (!await confirmDialog({ title: `Delete ${e.caption || e.name}?`, danger: true, ok: 'Delete', icon: 'trash', body: `${items.length ? `Its ${items.length} item${items.length === 1 ? '' : 's'} and fields go` : 'Its fields go'} too. This can’t be undone.`, typeToConfirm: e.caption || e.name })) return;
		try
		{
			for (const it of items) await del(`/objects/userobjects/${it.id}`);
			for (const f of fieldsOf(e)) await del(`/objects/userfields/${f.id}`).catch(() => {});
			await del(`/objects/userentities/${id}`);
			toast(`Deleted ${e.caption || e.name}`);
		}
		catch (err) { return toast(err.message, { error: true }); }
		closeSheet();
		S.data.entityItems.delete(String(id));
		if (S.route === pageId(e)) location.hash = '#/entities';
		await afterEntityChange();
	}

	// One field: what it's called, what kind of value it takes, its choices for a list
	async function editField(entityId, fieldId)
	{
		const e = entityOf(entityId);
		if (!e) return;
		const f = fieldId ? fieldsOf(e).find((x) => x.id == fieldId) : null;
		const savedLog = logOf(f);
		const st = { caption: f ? f.caption || f.name : '', type: savedLog ? 'log' : f ? f.type : 'text-single-line', unit: savedLog ? savedLog.unit : '', step: savedLog ? savedLog.step : 1, options: f ? presets(f).join('\n') : '', required: f ? f.input_required == 1 : false,
			onLabel: f ? B.truthy(f.on_label) : false, onCards: f ? onCards(f) : true };
		// Scanning a barcode in, and looking the code up (Basil Server)
		const saved = f ? lookupOf(f) : null;
		// A lookup goes with scanning: its settings show only while scan is ticked. A field saved with a
		// lookup but no scan opens with scan ticked, so the lookup isn't lost without the user seeing it.
		Object.assign(st, { scan: f ? scans(f) || (!!C.fieldScan && !!saved) : false, source: saved ? saved.source : '', fill: {} });
		let sources = [];
		if (C.fieldLookup) sources = (await loadSources().catch(() => [])).slice();
		if (saved && !sources.some((s) => s.id === saved.source)) sources.push({ id: saved.source, name: saved.source, code: 'code', hint: 'Not offered by the server now', attributes: [] });
		const others = fieldsOf(e).filter((x) => !f || x.id != f.id);
		// The attributes of the picked source, each with the field it fills: what was saved for this
		// source, else a field whose name matches
		const fillRows = () =>
		{
			const src = sources.find((s) => s.id === st.source);
			if (!src) return '';
			const savedFill = saved && saved.source === src.id ? saved.fill : null;
			return `<div class="fill-map">${src.attributes.map((a) =>
			{
				const can = others.filter((t) => fillable(a, t));
				const pick = savedFill ? savedFill[a.id] : (can.find((t) => norm(t.name) === norm(a.name) || norm(t.caption) === norm(a.name) || norm(t.name) === norm(a.id)) || {}).name;
				return `<label class="fill-row"><span>${esc(a.name)}</span><select data-attr="${esc(a.id)}">
					<option value="">Don’t fill</option>
					${can.map((t) => `<option value="${esc(t.name)}" ${t.name === pick ? 'selected' : ''}>${esc(t.caption || t.name)}</option>`).join('')}
				</select></label>`;
			}).join('') || '<p class="faint">Nothing to fill</p>'}</div>`;
		};
		const codeOpts = C.fieldScan || C.fieldLookup ? `
			<div data-code-opts ${codeType(st.type) ? '' : 'hidden'}>
				${C.fieldScan ? `<label class="switch"><input type="checkbox" data-scan ${st.scan ? 'checked' : ''}><span>Scan a barcode into this field</span></label>` : ''}
				${C.fieldLookup ? `<div data-lookup-opts ${!C.fieldScan || st.scan ? '' : 'hidden'}><div class="field"><label>Look up</label>
					<select data-source><option value="">None</option>${sources.map((s) => `<option value="${esc(s.id)}" ${s.id === st.source ? 'selected' : ''}>${esc(s.name)} (${esc(s.code)})</option>`).join('')}</select>
					<small class="faint" data-source-hint></small></div>
					<div data-fill>${fillRows()}</div></div>` : ''}
				<p class="faint" data-num-hint hidden>For codes, a Text field is better: a number drops a leading 0, can’t hold an ISBN’s X and shows commas.</p>
			</div>` : '';
		const r = await dialog(`
			${B.dlgTitle(f ? 'Change field' : 'Add field', f && 'Delete field')}
			<div class="field"><label>Name</label><input data-caption maxlength="100" value="${esc(st.caption)}" placeholder="Expires" aria-describedby="field-name-err"><small class="bad" id="field-name-err" data-name-err hidden></small></div>
			<label class="dlg-label">Kind</label>
			<div class="chips" data-types>${typesOffered().map((t) => `<button class="chip ${t.id === st.type ? 'on' : ''}" data-t="${t.id}">${esc(t.label)}</button>`).join('')}</div>
			<p class="faint" data-people-hint hidden style="margin:0 0 10px"></p>
			<div data-log-opts ${st.type === 'log' ? '' : 'hidden'}>
				<p class="faint" style="margin:0 0 10px">Each time is logged with who and when, like minutes read or a tool used, and the field shows the total. The list’s History adds them up by person.</p>
				<div class="field-grid"><div class="field"><label>Counts</label><input data-unit maxlength="24" placeholder="minutes" value="${esc(st.unit)}"></div>
				<div class="field"><label>Each tap adds</label><input data-step type="number" min="0" step="any" inputmode="decimal" value="${esc(st.step)}"></div></div>
			</div>
			<div class="field" data-opts ${/^preset/.test(st.type) ? '' : 'hidden'}><label>Choices, one a line</label><textarea data-options rows="4">${esc(st.options)}</textarea></div>
			<label class="switch"><input type="checkbox" data-required ${st.required ? 'checked' : ''}><span>Required</span></label>
			<label class="switch"><input type="checkbox" data-on-cards ${st.onCards ? 'checked' : ''}><span>Show on cards<small class="faint" style="display:block;font-weight:400">Off, it shows only when an item is opened. Search still finds it.</small></span></label>
			${C.itemLabels ? `<label class="switch" data-label-opt ${NOT_ON_LABEL.includes(st.type) ? 'hidden' : ''}><input type="checkbox" data-on-label ${st.onLabel ? 'checked' : ''}><span>Print on label<small class="faint" style="display:block;font-weight:400">The first ticked field is the label’s name; the rest print under it.</small></span></label>` : ''}
			${codeOpts}
			<p class="bad" data-save-err role="alert" hidden style="color:var(--danger);margin:0"></p>
			<div class="dlg-btns"><button class="btn" data-dlg="cancel">Cancel</button><button class="btn primary" data-save>Save</button></div>`, (box, done) =>
		{
			const sync = () =>
			{
				const opts = box.querySelector('[data-code-opts]');
				if (!opts) return;
				opts.hidden = !codeType(st.type);
				const scan = box.querySelector('[data-scan]'), sel = box.querySelector('[data-source]');
				const lookupOn = !C.fieldScan || !!(scan && scan.checked);
				const lk = box.querySelector('[data-lookup-opts]');
				if (lk) lk.hidden = !lookupOn;
				const src = lookupOn ? sources.find((s) => s.id === (sel ? sel.value : '')) : null;
				const hint = box.querySelector('[data-source-hint]');
				if (hint) { hint.textContent = src ? `${src.hint}. Fills the fields below when one is entered or scanned.` : ''; hint.hidden = !src; }
				box.querySelector('[data-num-hint]').hidden = !(/^number/.test(st.type) && ((scan && scan.checked) || src));
			};
			box.addEventListener('click', (ev) =>
			{
				const t = ev.target.closest('[data-t]');
				if (!t) return;
				st.type = t.dataset.t;
				box.querySelectorAll('[data-t]').forEach((x) => x.classList.toggle('on', x === t));
				box.querySelector('[data-opts]').hidden = !/^preset/.test(st.type);
				box.querySelector('[data-log-opts]').hidden = st.type !== 'log';
				peopleHint();
				const lbl = box.querySelector('[data-label-opt]');
				if (lbl) lbl.hidden = NOT_ON_LABEL.includes(st.type);
				sync();
			});
			// A field changed into People keeps the names that match someone; say beforehand which don't
			const peopleHint = async () =>
			{
				const p = box.querySelector('[data-people-hint]');
				const into = st.type === PEOPLE && f && !isPeople(f), out = f && isPeople(f) && st.type !== PEOPLE;
				p.hidden = !into && !out;
				if (out) p.textContent = 'Each item keeps its people’s names, as text.';
				if (!into) return;
				p.textContent = 'Pick one or more of the household’s people. Names already here are matched to them…';
				const r = await get(`/basil/userfields/${f.id}/as-people`).catch(() => null);
				if (st.type !== PEOPLE || !r) return;
				const n = r.unmatched.length;
				p.textContent = `Names already here are matched to people by first name or username: ${r.kept} ${r.kept === 1 ? 'item keeps' : 'items keep'} someone.`
					+ (n ? ` ${n > 3 ? `${r.unmatched.slice(0, 3).join(', ')} and ${n - 3} more match` : `${r.unmatched.join(', ')} ${n === 1 ? 'matches' : 'match'}`} no one, and ${n === 1 ? 'is' : 'are'} cleared.` : '');
			};
			box.addEventListener('change', (ev) =>
			{
				if (ev.target.matches('[data-source]'))
				{
					st.source = ev.target.value;
					box.querySelector('[data-fill]').innerHTML = fillRows();
				}
				sync();
			});
			sync();
			box._read = () =>
			{
				st.caption = box.querySelector('[data-caption]').value.trim();
				st.options = box.querySelector('[data-options]').value;
				st.required = box.querySelector('[data-required]').checked;
				st.onCards = box.querySelector('[data-on-cards]').checked;
				st.unit = box.querySelector('[data-unit]').value.trim();
				st.step = parseFloat(String(box.querySelector('[data-step]').value).replace(',', '.'));
				const onLabel = box.querySelector('[data-on-label]');
				if (onLabel) st.onLabel = onLabel.checked;
				const scan = box.querySelector('[data-scan]'), sel = box.querySelector('[data-source]');
				if (scan) st.scan = scan.checked;
				if (sel) st.source = sel.value;
				st.fill = {};
				box.querySelectorAll('[data-attr]').forEach((s) => { if (s.value) st.fill[s.dataset.attr] = s.value; });
			};
			// Save keeps the dialog open until the field is saved: a problem shows here, on the name
			// box when it's the name's, and everything typed stays
			const nameErr = box.querySelector('[data-name-err]'), saveErr = box.querySelector('[data-save-err]'), nameBox = box.querySelector('[data-caption]');
			const showErr = (text, onName) =>
			{
				nameErr.textContent = onName ? text : ''; nameErr.hidden = !onName;
				nameBox.toggleAttribute('aria-invalid', !!onName);
				saveErr.textContent = onName ? '' : text || ''; saveErr.hidden = onName || !text;
				if (onName) nameBox.focus();
			};
			nameBox.addEventListener('input', () => { if (!nameErr.hidden) showErr('', false); });
			const saveBtn = box.querySelector('[data-save]');
			saveBtn.addEventListener('click', async (ev) =>
			{
				ev.preventDefault();
				box._read();
				showErr('', false);
				saveBtn.disabled = true;
				try
				{
					const problem = await saveField();
					if (problem) showErr(problem.text, problem.onName);
					else done('saved');
				}
				catch (err) { showErr(err.message || 'Couldn’t save the field.', false); }
				finally { saveBtn.disabled = false; }
			});
			if (!f) setTimeout(() => nameBox.focus(), 50);
			S.ui.dlgBox = box;
		});
		// The field as typed, saved; a problem with it comes back as { text, onName } and nothing is sent
		async function saveField()
		{
			if (!st.caption) return { text: 'Give it a name.', onName: true };
			if (fieldsOf(e).some((x) => (!f || x.id != f.id) && String(x.caption || x.name).trim().toLowerCase() === st.caption.toLowerCase())) return { text: `${e.caption || e.name} already has a field called ${st.caption}.`, onName: true };
			const options = st.options.split(/\r\n|\r|\n/).map((x) => x.trim()).filter(Boolean);
			if (/^preset/.test(st.type) && !options.length) return { text: 'Add at least one choice.' };
			const isLog = st.type === 'log';
			if (isLog && !(st.step > 0)) return { text: 'Each tap must add more than 0.' };
			// A log is a number field, whole when its step is
			const type = isLog ? (Number.isInteger(st.step) ? 'number-integral' : 'number-decimal') : st.type;
			const body = { caption: st.caption, type, input_required: st.required ? 1 : 0, show_as_column_in_tables: st.onCards ? 1 : 0, config: /^preset/.test(st.type) ? options.join('\n') : null };
			if (C.fieldScan) body.scan_barcode = !isLog && codeType(st.type) && st.scan ? 1 : 0;
			if (C.itemLabels) body.on_label = st.onLabel && !NOT_ON_LABEL.includes(st.type) ? 1 : 0;
			// No lookup on a field that isn't scanned
			if (C.fieldLog) body.log = isLog ? { unit: st.unit, step: st.step } : null;
			if (C.fieldLookup) body.lookup = !isLog && codeType(st.type) && (!C.fieldScan || st.scan) && st.source ? { source: st.source, fill: st.fill } : null;
			if (f) await put(`/objects/userfields/${f.id}`, body);
			else
			{
				let name = slug(st.caption) || 'field';
				if (/^\d/.test(name)) name = 'f_' + name;
				for (let i = 2; fieldsOf(e).some((x) => x.name === name); i++) name = (slug(st.caption) || 'field') + '_' + i;
				const last = fieldsOf(e).reduce((m, x) => Math.max(m, parseInt(x.sort_number, 10) || 0), 0);
				await post('/objects/userfields', Object.assign({ entity: key(e), name, sort_number: last + 10 }, body));
			}
			return null;
		}
		if (r === 'delete')
		{
			try
			{
				if (!await confirmDialog({ title: `Delete ${f.caption || f.name}?`, danger: true, ok: 'Delete', body: 'Each item’s value for this field is deleted too. This can’t be undone.' })) return;
				await del(`/objects/userfields/${f.id}`);
			}
			catch (err) { return toast(err.message, { error: true }); }
		}
		else if (r !== 'saved') return;
		await loadEntities().catch(() => {});
		// A field changed into People, or out of it, holds new values: the server converted them
		if (f && st.type !== f.type && (st.type === PEOPLE || isPeople(f))) await loadItems(e).catch(() => {});
		const sheet = $('.sheet.open.entity-edit');
		if (sheet) sheet._draw();
		if (sameEntity(e)) renderView();
	}

	// Saves the fields' order as their sort numbers (10, 20, 30...), changing only those that moved
	async function saveFieldOrder(entityId, ids)
	{
		const e = entityOf(entityId);
		const byId = new Map(fieldsOf(e).map((f) => [String(f.id), f]));
		const fields = ids.map((id) => byId.get(String(id))).filter(Boolean);
		try { for (let k = 0; k < fields.length; k++) if (parseInt(fields[k].sort_number, 10) !== (k + 1) * 10) await put(`/objects/userfields/${fields[k].id}`, { sort_number: (k + 1) * 10 }); }
		catch (err) { toast(err.message, { error: true }); }
		await loadEntities().catch(() => {});
		const sheet = $('.sheet.open.entity-edit');
		if (sheet) sheet._draw();
		if (sameEntity(e)) renderView();
	}

	// Dragging a field by its handle. The row follows the finger or mouse; the others make room as
	// it passes their middle; letting go saves the new order.
	const orderOf = (list) => [...list.querySelectorAll(':scope > [data-field]')].map((r) => r.dataset.field);
	document.addEventListener('pointerdown', (ev) =>
	{
		const handle = ev.target.closest('.field-order .drag-handle');
		if (!handle || ev.button > 0) return;
		ev.preventDefault();
		const list = handle.closest('.field-order'), row = handle.closest('[data-field]');
		const before = orderOf(list).join(',');
		let lastY = ev.clientY, shift = 0;
		row.classList.add('dragging');
		document.body.classList.add('row-dragging');
		handle.setPointerCapture(ev.pointerId);
		const move = (m) =>
		{
			shift += m.clientY - lastY;
			lastY = m.clientY;
			// Swap with the neighbour once the row passes its middle
			const prev = row.previousElementSibling, next = row.nextElementSibling;
			if (shift < 0 && prev && prev.dataset.field && shift < -prev.offsetHeight / 2)
			{
				shift += prev.offsetHeight;
				list.insertBefore(row, prev);
			}
			else if (shift > 0 && next && next.dataset.field && shift > next.offsetHeight / 2)
			{
				shift -= next.offsetHeight;
				list.insertBefore(next, row);
			}
			row.style.transform = `translateY(${shift}px)`;
		};
		const end = () =>
		{
			handle.removeEventListener('pointermove', move);
			handle.removeEventListener('pointerup', end);
			handle.removeEventListener('pointercancel', end);
			row.classList.remove('dragging');
			row.style.transform = '';
			document.body.classList.remove('row-dragging');
			const ids = orderOf(list);
			if (ids.join(',') !== before) saveFieldOrder(list.dataset.entity, ids);
		};
		handle.addEventListener('pointermove', move);
		handle.addEventListener('pointerup', end);
		handle.addEventListener('pointercancel', end);
	});
	// The arrow keys move a field whose handle has focus
	document.addEventListener('keydown', (ev) =>
	{
		const handle = ev.target.closest && ev.target.closest('.field-order .drag-handle');
		if (!handle || (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown')) return;
		ev.preventDefault();
		const list = handle.closest('.field-order'), row = handle.closest('[data-field]');
		const ids = orderOf(list), i = ids.indexOf(row.dataset.field), j = i + (ev.key === 'ArrowUp' ? -1 : 1);
		if (j < 0 || j >= ids.length) return;
		[ids[i], ids[j]] = [ids[j], ids[i]];
		const id = row.dataset.field;
		saveFieldOrder(list.dataset.entity, ids).then(() =>
		{
			const h = document.querySelector(`.field-order [data-field="${id}"] .drag-handle`);
			if (h) h.focus();
		});
	});

	// ---------------------------------------------------------------- wiring

	B.beforeStart.push(() => loadEntities());
	B.loaders.push(() => (routeEntity() || S.route === 'entities'
		? loadEntities().then(() => { const e = routeEntity(); return e ? loadItems(e) : null; })
		: Promise.resolve()));

	// renderEntity loads a page's items when they're missing or stale
	B.on('route', (r, prev) => { if (r !== prev) S.ui.entityQ = ''; });

	// Enter in an entity's search with a code in it opens the item that has it, in whichever list it is
	document.addEventListener('keydown', async (ev) =>
	{
		if (ev.target.id !== 'entity-q' || ev.key !== 'Enter' || !C.itemLabels) return;
		const code = ev.target.value.trim();
		const e = routeEntity();
		if (!code || /\s/.test(code) || !e) return;
		const mine = (cachedItems(e) || []).find((x) => codeOf(x).toLowerCase() === code.toLowerCase());
		if (mine) { ev.target.blur(); return openItem(e.id, mine.id); }
		try
		{
			const found = await findItem(code);
			if (found) { ev.target.blur(); S.ui.entityQ = ''; ev.target.value = ''; filterItems(); openFound(found); }
		}
		catch (err) { toast(err.message, { error: true }); }
	});

	document.addEventListener('input', (ev) =>
	{
		if (ev.target.id !== 'entity-q') return;
		S.ui.entityQ = ev.target.value;
		filterItems();
	});

	Object.assign(actions, {
		'item-edit': (el) => openItem(el.dataset.entity, el.dataset.id),
		'entity-view': (el) =>
		{
			setPref('entityViews', Object.assign({}, prefs.entityViews, { [el.dataset.entity]: el.dataset.v }));
			document.querySelectorAll('.seg.views button').forEach((b) => { b.classList.toggle('on', b === el); b.setAttribute('aria-pressed', b === el); });
			drawItems();
		},
		'item-save': (el) => saveItem(el.dataset.entity, el.dataset.id, !!el.dataset.print),
		'item-print': (el) => printItem(el.dataset.entity, el.dataset.id),
		'item-sticker': (el) => stickerItem(el.dataset.entity, el.dataset.id),
		'item-number': (el) => numberItem(el.dataset.entity, el.dataset.id),
		'item-uncode': (el) => uncodeItem(el.dataset.entity, el.dataset.id),
		'item-delete': (el) => deleteItem(el.dataset.entity, el.dataset.id),
		'item-file-open': (el) => openFile(el.dataset.v),
		'entity-edit': (el) => { closeSheet(true); openEntity(el.dataset.id); },
		'entity-save': (el) => saveEntity(el.dataset.id),
		// The list's Icon: open or close the grid of them; choosing one closes it
		'entity-icon-open': () => entityIconPick(undefined),
		'entity-icon': (el) => entityIconPick(el.dataset.icon || null),
		'entity-delete': (el) => deleteEntity(el.dataset.id),
		'field-edit': (el) => editField(el.dataset.entity, el.dataset.id),
		'log-report': (el) => logReport(el.dataset.entity),
		'entity-filter': (el) => editFilter(el.dataset.entity, el.dataset.field),
		'entity-filters-clear': (el) =>
		{
			const e = entityOf(el.dataset.entity);
			if (e) { setFilters(e, {}); filtersChanged(e); }
		}
	});
	if (!actions.photo) actions.photo = (el) => viewPhoto(el.dataset.path);

	Object.assign(B, { loadEntities, loadItems, findItem, openFound });
})(window.Basil);
