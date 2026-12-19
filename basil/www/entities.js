/* Basil Web: Grocy's custom entities ("userentities"): lists of your own, like warranties or
 * paint colours, each with the fields you give it. Each entity is a page past the tabs (in the
 * side menu when Grocy shows it there), and the Custom entities page adds and changes them and
 * their fields. An item is a Grocy "userobject"; its values are userfields of the entity
 * "userentity-<name>". Loaded after app.js (the shared core, Basil) and stock.js. */
(function (B)
{
	'use strict';
	const { C, S, links, U, get, post, put, del, raw, esc, $, nf, b64, icon, imgTag, fmtDay, parseDay, daysUntil,
		topbar, renderView, renderNav, openSheet, closeSheet, toast, actions, confirmDialog, dialog, viewPhoto, prefs, setPref, hue } = B;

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
	const typeLabel = (t) => (TYPES.find((x) => x.id === t) || { label: t }).label;
	const presets = (f) => String(f.config || '').split(/\r\n|\r|\n/).map((x) => x.trim()).filter(Boolean);

	// ---------------------------------------------------------------- loading

	const entityOf = (id) => S.data.entities.find((e) => e.id == id);
	const key = (e) => 'userentity-' + e.name;
	const fieldsOf = (e) => S.data.entityFields.get(key(e)) || [];
	const pageId = (e) => 'entity/' + e.id;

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

	// ---------------------------------------------------------------- pages

	function registerPages()
	{
		for (let i = B.pages.length - 1; i >= 0; i--) if (B.pages[i].entity) B.pages.splice(i, 1);
		for (const e of S.data.entities)
		{
			B.pages.push({ entity: true, id: pageId(e), label: e.caption || e.name, icon: 'note', sub: e.description || 'Your own list in Grocy', menu: e.show_in_sidebar_menu == 1, view: renderEntity });
		}
		B.pages.push({ entity: true, id: 'entities', label: 'Custom entities', icon: 'db', menu: false, view: renderManage,
			sub: S.data.entities.length ? 'Add lists of your own, or change their fields' : 'Lists of your own, with the fields you choose' });
	}

	// How a value reads on a card
	function shown(f, v)
	{
		if (v == null || v === '') return '';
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
			case 'link-with-title': try { const j = JSON.parse(v); return j.title || j.link || ''; } catch (e) { return String(v); }
			case 'file': return fileName(v);
			case 'image': return '';
			default: return B.stripHtml(v).trim();
		}
	}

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
		const any = text || fields.find((f) => f.type !== 'image' && f.type !== 'checkbox' && shown(f, item.values[f.name]));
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
			${topbar(e.caption || e.name, links() ? `<a class="icon-btn" href="${U('/userobjects/' + encodeURIComponent(e.name))}" title="${esc(e.caption || e.name)} in Grocy">${icon('external')}</a>` : '')}
			${e.description ? `<p class="muted" style="margin:-6px 0 12px">${esc(e.description)}</p>` : ''}
			${fields.length ? `<label class="search" style="margin-bottom:10px">${icon('search')}<input id="entity-q" type="search" autocomplete="off" enterkeyhint="search" placeholder="Search ${esc((e.caption || e.name).toLowerCase())}" value="${esc(S.ui.entityQ || '')}"><span class="hint" id="entity-count"></span></label>` : ''}
			<div class="entity-bar">
				<div class="scroller">
					<button class="chip" data-act="item-edit" data-entity="${e.id}" data-id="" ${fields.length ? '' : 'disabled'}>${icon('plus')}Add</button>
					<button class="chip" data-act="entity-edit" data-id="${e.id}">${icon('pencil')}Fields</button>
				</div>
				${fields.length ? `<div class="seg views" role="group" aria-label="View">${VIEWS.map((x) => `<button type="button" class="${x.id === view ? 'on' : ''}" data-act="entity-view" data-entity="${e.id}" data-v="${x.id}" title="${x.label}" aria-label="${x.label}" aria-pressed="${x.id === view}">${icon(x.icon)}</button>`).join('')}</div>` : ''}
			</div>
			<div id="entity-list">${items ? '' : `<div class="faint" id="entity-progress" style="margin:4px 2px 10px">${progressText(S.ui.entityProgress && S.ui.entityProgress.id == e.id ? S.ui.entityProgress : null)}</div><div class="stack"><div class="skeleton"></div><div class="skeleton"></div></div>`}</div>`;
		if (typing != null && $('#entity-q')) { $('#entity-q').focus(); $('#entity-q').setSelectionRange(typing, typing); }
		if (items || partial.has(String(e.id))) drawItems();
		if (!items || stale(e)) loadItems(e).then(() => { if (sameEntity(e)) drawItems(); }).catch((err) => toast(err.message, { error: true }));
	}

	// Everything search looks through, worked out once per drawing rather than per keystroke
	let searchIndex = [];

	function drawItems()
	{
		const e = routeEntity();
		const host = $('#entity-list');
		if (!e || !host) return;
		const fields = fieldsOf(e);
		if (!fields.length)
		{
			host.innerHTML = `<div class="empty">${icon('note')}<b>No fields yet</b><div>Give ${esc(e.caption || e.name)} the fields each item has, like a name and a date, under Fields.</div></div>`;
			return;
		}
		const view = viewOf(e);
		const all = cachedItems(e);
		// Still loading: what's in so far, in the order it came, so cards are added below rather than jumping about
		const soFar = all ? null : partial.get(String(e.id));
		const items = (all || soFar || []).map((it) => ({ it, title: titleOf(e, it) }));
		if (!soFar) items.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true }));
		searchIndex = items.map(({ it, title }) => [title].concat(fields.map((f) => shown(f, it.values[f.name]))).join(' \u0001 ').toLowerCase());
		if (!items.length)
		{
			host.innerHTML = `<div class="empty">${icon('note')}<b>Nothing in ${esc(e.caption || e.name)} yet</b><div>Add the first one with Add.</div></div>`;
			filterItems();
			return;
		}
		const px = view === 'tiles' ? 360 : view === 'list' ? 96 : 132;
		const cards = items.map(({ it, title }, i) =>
		{
			const pic = fields.find((f) => f.type === 'image' && it.values[f.name]);
			const meta = fields.filter((f) => !['image', 'checkbox', 'text-multi-line'].includes(f.type)).map((f) => shown(f, it.values[f.name])).filter((x) => x && x !== title).slice(0, view === 'tiles' ? 1 : 3);
			const ticks = view === 'tiles' ? [] : fields.filter((f) => f.type === 'checkbox' && B.truthy(it.values[f.name]));
			const picture = pic ? imgTag(picturePath(it.values[pic.name], px)) : '';
			const attrs = `data-act="item-edit" data-entity="${e.id}" data-id="${it.id}" data-i="${i}"`;
			if (view === 'tiles')
			{
				return `<button class="entity-tile" ${attrs}>
					<span class="cover" style="--h:${hue(title)}">${picture || `<b>${esc(title.slice(0, 1).toUpperCase())}</b>`}</span>
					<span class="title">${esc(title)}</span>
					${meta.length ? `<span class="meta">${esc(meta[0])}</span>` : ''}
				</button>`;
			}
			if (view === 'list')
			{
				return `<button class="entity-row" ${attrs}>
					${pic ? `<span class="thumb xs">${picture}</span>` : ''}
					<span class="title">${esc(title)}</span>
					<span class="meta">${esc(meta.join(' • '))}${ticks.map((f) => ` <span class="tag green">${icon('check', 'tiny')}${esc(f.caption || f.name)}</span>`).join('')}</span>
				</button>`;
			}
			return `<button class="card shop-item entity-card" ${attrs}>
				${pic ? `<div class="thumb sm">${picture}</div>` : ''}
				<div class="body">
					<div class="title">${esc(title)}</div>
					${meta.length ? `<div class="meta">${esc(meta.join(' • '))}</div>` : ''}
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
		let n = 0;
		host.querySelectorAll('[data-i]').forEach((el) =>
		{
			const text = searchIndex[el.dataset.i] || '';
			const hit = !words.length || words.every((w) => text.includes(w));
			el.hidden = !hit;
			if (hit) n++;
		});
		const none = $('#entity-none');
		if (none) none.hidden = n > 0 || !searchIndex.length;
		const count = $('#entity-count');
		if (count) count.textContent = words.length ? `${n} of ${searchIndex.length}` : searchIndex.length ? String(searchIndex.length) : '';
	}

	// ---------------------------------------------------------------- one item

	const localNow = () => { const d = new Date(); d.setSeconds(0, 0); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };

	function fieldInput(f, v, st)
	{
		const label = `${esc(f.caption || f.name)}${f.input_required == 1 ? ' *' : ''}`;
		const attrs = `data-uf="${esc(f.name)}"`;
		switch (f.type)
		{
			case 'text-multi-line':
				return `<div class="field"><label>${label}</label><textarea ${attrs} rows="3">${esc(v)}</textarea></div>`;
			case 'number-integral':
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
				return `<label class="dlg-label">${label}</label><div class="chips" data-one="${esc(f.name)}">${presets(f).map((o) => `<button type="button" class="chip ${o === v ? 'on' : ''}" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
			case 'preset-checklist':
			{
				const on = String(v || '').split(',');
				return `<label class="dlg-label">${label}</label><div class="chips" data-many="${esc(f.name)}">${presets(f).map((o) => `<button type="button" class="chip ${on.includes(o) ? 'on' : ''}" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
			}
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
						${pending ? `<span class="faint">${esc(pending.name || 'New picture')} · saved with the item</span>`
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
				return `<div class="field"><label>${label}</label><input ${attrs} value="${esc(v)}" maxlength="1000"></div>`;
		}
	}

	function openItem(entityId, id)
	{
		const e = entityOf(entityId);
		if (!e) return;
		const it = id ? (S.data.entityItems.get(String(e.id)) || []).find((x) => x.id == id) : null;
		const values = {};
		for (const f of fieldsOf(e))
		{
			let v = it ? it.values[f.name] : f.default_value;
			if (!it && f.type === 'datetime' && v === 'now') v = localNow().replace('T', ' ') + ':00';
			if (!it && f.type === 'date' && v === 'now') v = B.iso(B.today());
			values[f.name] = v == null ? '' : String(v);
		}
		const st = { values, files: {} };
		const sheet = openSheet('');
		sheet.classList.add('item-edit');
		sheet._st = st;
		const draw = () =>
		{
			const keep = sheet.scrollTop;
			sheet.innerHTML = `
				<div class="grab"></div>
				<div class="edit-head">
					<span class="thumb lg emoji">${icon('note')}</span>
					<div><h2 style="margin:0">${it ? esc(titleOf(e, it)) : 'Add to ' + esc(e.caption || e.name)}</h2><div class="muted">${esc(e.caption || e.name)}</div></div>
					${it ? `<button class="icon-btn danger" data-act="item-delete" data-entity="${e.id}" data-id="${it.id}" title="Delete">${icon('trash')}</button>` : ''}
				</div>
				${fieldsOf(e).map((f) => fieldInput(f, st.values[f.name], st)).join('')}
				<div class="dlg-btns"><button type="button" class="btn" data-act="close-sheet">Cancel</button><button type="button" class="btn primary" data-act="item-save" data-entity="${e.id}" data-id="${it ? it.id : ''}">${it ? 'Save changes' : 'Add'}</button></div>`;
			sheet.scrollTop = keep;
		};
		sheet._draw = draw;
		draw();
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
		sheet.addEventListener('click', async (ev) =>
		{
			const one = ev.target.closest('[data-one] [data-v]'), many = ev.target.closest('[data-many] [data-v]');
			const pick = ev.target.closest('[data-pick-file]'), clear = ev.target.closest('[data-clear-file]');
			if (one)
			{
				const n = one.parentNode.dataset.one;
				st.values[n] = st.values[n] === one.dataset.v ? '' : one.dataset.v;
			}
			else if (many)
			{
				const n = many.parentNode.dataset.many;
				const on = st.values[n].split(',').filter(Boolean);
				st.values[n] = (on.includes(many.dataset.v) ? on.filter((x) => x !== many.dataset.v) : on.concat(many.dataset.v)).join(',');
			}
			else if (pick)
			{
				const f = fieldsOf(e).find((x) => x.name === pick.dataset.pickFile);
				const file = f.type === 'image' ? await B.choosePhoto(!!pick.dataset.capture) : await chooseFile();
				if (!file) return;
				st.files[f.name] = file;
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

	async function saveItem(entityId, id)
	{
		const sheet = $('.sheet.open.item-edit');
		const e = entityOf(entityId);
		if (!sheet || !e) return;
		const st = sheet._st;
		const missing = fieldsOf(e).find((f) => f.input_required == 1 && f.type !== 'checkbox' && !(st.files[f.name] || (st.files[f.name] !== null && st.values[f.name])));
		if (missing) return toast(`Fill in ${missing.caption || missing.name}.`, { error: true });
		const isNew = !id;
		const btn = sheet.querySelector('[data-act="item-save"]');
		btn.disabled = true;
		try
		{
			const values = Object.assign({}, st.values);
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
			toast(isNew ? `Added to ${e.caption || e.name}` : 'Saved');
		}
		catch (err)
		{
			btn.disabled = false;
			return toast(err.message, { error: true });
		}
		closeSheet();
		await refreshItem(e, id).catch(() => loadItems(e)).catch(() => {});
		if (sameEntity(e)) drawItems();
	}

	async function deleteItem(entityId, id)
	{
		const e = entityOf(entityId);
		const it = (S.data.entityItems.get(String(entityId)) || []).find((x) => x.id == id);
		if (!e || !it || !await confirmDialog({ title: `Delete ${titleOf(e, it)}?`, danger: true, ok: 'Delete', icon: 'trash', body: `It goes from ${e.caption || e.name} in Grocy.` })) return;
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
			<p class="muted" style="margin:-6px 0 12px">Lists of your own in Grocy, like warranties, paint colors or plants, each with the fields you choose.</p>
			<div class="scroller" style="margin-bottom:12px"><button class="chip" data-act="entity-edit" data-id="">${icon('plus')}Add custom entity</button></div>
			${S.data.entities.length ? `<div class="grid">${S.data.entities.map((e) =>
			{
				const n = fieldsOf(e).length;
				return `<a class="card shop-item entity-card" href="#/${pageId(e)}">
					<span class="thumb sm emoji">${icon('note')}</span>
					<div class="body"><div class="title">${esc(e.caption || e.name)}</div>
						<div class="meta">${esc([`${n} field${n === 1 ? '' : 's'}`, e.description].filter(Boolean).join(' • '))}</div>
						${e.show_in_sidebar_menu == 1 ? '<span class="tag">In the side menu</span>' : ''}</div>
					<button class="icon-btn" data-act="entity-edit" data-id="${e.id}" title="Change">${icon('pencil')}</button>
				</a>`;
			}).join('')}</div>`
			: `<div class="empty">${icon('db')}<b>No custom entities yet</b><div>Add one for anything Grocy doesn’t track, then give it fields.</div></div>`}`;
	}

	const slug = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s]/g, '').trim().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '').slice(0, 40);

	function openEntity(id)
	{
		const e = id ? entityOf(id) : null;
		const st = { caption: e ? e.caption || '' : '', name: e ? e.name : '', description: e ? e.description || '' : '', menu: e ? e.show_in_sidebar_menu == 1 : true };
		const sheet = openSheet('');
		sheet.classList.add('entity-edit');
		sheet._st = st;
		sheet.dataset.entity = id || '';
		const draw = () =>
		{
			const fields = e ? fieldsOf(e) : [];
			sheet.innerHTML = `
				<div class="grab"></div>
				<div class="edit-head">
					<span class="thumb lg emoji">${icon('db')}</span>
					<div><h2 style="margin:0">${e ? 'Change ' + esc(e.caption || e.name) : 'Add custom entity'}</h2><div class="muted">${e ? 'Its name, and the fields each item has' : 'A list of your own in Grocy'}</div></div>
					${e ? `<button class="icon-btn danger" data-act="entity-delete" data-id="${e.id}" title="Delete">${icon('trash')}</button>` : ''}
				</div>
				<div class="field"><label>Name</label><input data-f="caption" value="${esc(st.caption)}" maxlength="100" placeholder="Warranties"><small class="faint">${e ? `Grocy knows it as ${esc(e.name)}` : 'Grocy also gives it a short name from this, which can’t change later'}</small></div>
				<div class="field"><label>Description</label><input data-f="description" value="${esc(st.description)}" maxlength="200" placeholder="What goes in it"></div>
				<label class="switch"><input type="checkbox" data-f="menu" ${st.menu ? 'checked' : ''}><span>In the side menu<small>Grocy’s and Basil’s; it’s always under More</small></span></label>
				${e ? `<label class="dlg-label">Fields</label>
				<div class="ingredients edit field-order" data-entity="${e.id}">${fields.map((f) => `
					<div class="ingredient" data-field="${f.id}">
						${fields.length > 1 ? `<span class="drag-handle" tabindex="0" role="button" aria-label="Move ${esc(f.caption || f.name)}: drag, or use the arrow keys" title="Drag to reorder">${icon('grip')}</span>` : ''}
						<button type="button" class="what" data-act="field-edit" data-entity="${e.id}" data-id="${f.id}" style="text-align:left"><b>${esc(f.caption || f.name)}${f.input_required == 1 ? ' <span class="faint">· Required</span>' : ''}</b><small>${esc(typeLabel(f.type))}${presets(f).length ? ': ' + esc(presets(f).join(', ')) : ''}</small></button>
					</div>`).join('') || '<p class="faint" style="margin:4px">None yet: add the first</p>'}</div>
				<button type="button" class="btn block" data-act="field-edit" data-entity="${e.id}" data-id="" style="margin:8px 0 14px">${icon('plus')}Add field</button>` : ''}
				<div class="dlg-btns"><button type="button" class="btn" data-act="close-sheet">Cancel</button><button type="button" class="btn primary" data-act="entity-save" data-id="${e ? e.id : ''}">${e ? 'Save changes' : 'Next: fields'}</button></div>`;
		};
		sheet._draw = draw;
		draw();
		sheet.addEventListener('input', (ev) => { const f = ev.target.dataset.f; if (f) st[f] = ev.target.type === 'checkbox' ? ev.target.checked : ev.target.value; });
		if (!e) setTimeout(() => { const n = sheet.querySelector('[data-f="caption"]'); if (n) n.focus(); }, 280);
	}

	async function afterEntityChange()
	{
		await loadEntities().catch(() => {});
		renderNav();
		renderView();
	}

	async function saveEntity(id)
	{
		const sheet = $('.sheet.open.entity-edit');
		if (!sheet) return;
		const st = sheet._st;
		if (!st.caption.trim()) return toast('Give it a name.', { error: true });
		const body = { caption: st.caption.trim(), description: st.description.trim() || null, show_in_sidebar_menu: st.menu ? 1 : 0 };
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
		if (!await confirmDialog({ title: `Delete ${e.caption || e.name}?`, danger: true, ok: 'Delete', icon: 'trash', body: `${items.length ? `Its ${items.length} item${items.length === 1 ? '' : 's'} and fields go` : 'Its fields go'} from Grocy too. This can’t be undone.` })) return;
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
		const st = { caption: f ? f.caption || f.name : '', type: f ? f.type : 'text-single-line', options: f ? presets(f).join('\n') : '', required: f ? f.input_required == 1 : false };
		const r = await dialog(`
			<h3>${f ? 'Change field' : 'Add field'}</h3>
			<div class="field"><label>Name</label><input data-caption maxlength="100" value="${esc(st.caption)}" placeholder="Expires"></div>
			<label class="dlg-label">Kind</label>
			<div class="chips" data-types>${TYPES.map((t) => `<button class="chip ${t.id === st.type ? 'on' : ''}" data-t="${t.id}">${esc(t.label)}</button>`).join('')}</div>
			<div class="field" data-opts ${/^preset/.test(st.type) ? '' : 'hidden'}><label>Choices, one a line</label><textarea data-options rows="4">${esc(st.options)}</textarea></div>
			<label class="switch"><input type="checkbox" data-required ${st.required ? 'checked' : ''}><span>Required</span></label>
			${f ? `<button class="btn ghost danger" data-dlg="delete">${icon('trash')}Delete field</button><p class="faint">Each item's value for this field is deleted too.</p>` : ''}
			<div class="dlg-btns"><button class="btn" data-dlg="cancel">Cancel</button><button class="btn primary" data-dlg="ok">Save</button></div>`, (box) =>
		{
			box.addEventListener('click', (ev) =>
			{
				const t = ev.target.closest('[data-t]');
				if (!t) return;
				st.type = t.dataset.t;
				box.querySelectorAll('[data-t]').forEach((x) => x.classList.toggle('on', x === t));
				box.querySelector('[data-opts]').hidden = !/^preset/.test(st.type);
			});
			box._read = () =>
			{
				st.caption = box.querySelector('[data-caption]').value.trim();
				st.options = box.querySelector('[data-options]').value;
				st.required = box.querySelector('[data-required]').checked;
			};
			if (!f) setTimeout(() => box.querySelector('[data-caption]').focus(), 50);
			S.ui.dlgBox = box;
		});
		if (r !== 'ok' && r !== 'delete') return;
		S.ui.dlgBox._read();
		try
		{
			if (r === 'delete')
			{
				if (!await confirmDialog({ title: `Delete ${f.caption || f.name}?`, danger: true, ok: 'Delete', body: 'Every item’s value in it goes from Grocy.' })) return;
				await del(`/objects/userfields/${f.id}`);
			}
			else
			{
				if (!st.caption) return toast('Give it a name.', { error: true });
				const options = st.options.split(/\r\n|\r|\n/).map((x) => x.trim()).filter(Boolean);
				if (/^preset/.test(st.type) && !options.length) return toast('Add at least one choice.', { error: true });
				const body = { caption: st.caption, type: st.type, input_required: st.required ? 1 : 0, config: /^preset/.test(st.type) ? options.join('\n') : null };
				if (f) await put(`/objects/userfields/${f.id}`, body);
				else
				{
					let name = slug(st.caption) || 'field';
					if (/^\d/.test(name)) name = 'f_' + name;
					for (let i = 2; fieldsOf(e).some((x) => x.name === name); i++) name = (slug(st.caption) || 'field') + '_' + i;
					const last = fieldsOf(e).reduce((m, x) => Math.max(m, parseInt(x.sort_number, 10) || 0), 0);
					await post('/objects/userfields', Object.assign({ entity: key(e), name, sort_number: last + 10, show_as_column_in_tables: 1 }, body));
				}
			}
		}
		catch (err) { return toast(err.message, { error: true }); }
		await loadEntities().catch(() => {});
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
		'item-save': (el) => saveItem(el.dataset.entity, el.dataset.id),
		'item-delete': (el) => deleteItem(el.dataset.entity, el.dataset.id),
		'item-file-open': (el) => openFile(el.dataset.v),
		'entity-edit': (el) => { closeSheet(true); openEntity(el.dataset.id); },
		'entity-save': (el) => saveEntity(el.dataset.id),
		'entity-delete': (el) => deleteEntity(el.dataset.id),
		'field-edit': (el) => editField(el.dataset.entity, el.dataset.id)
	});
	if (!actions.photo) actions.photo = (el) => viewPhoto(el.dataset.path);

	Object.assign(B, { loadEntities, loadItems });
})(window.Basil);
