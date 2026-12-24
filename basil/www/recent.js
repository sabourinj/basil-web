/* Basil Web: Recently added, a page past the tabs (More on phones, the side menu on wider screens).
 * The products made since someone last looked them over (Basil Server's /basil/products/recent, feature
 * "product_review"), newest first, with when, who made them and how they were connected (a Basil Capture,
 * a Basil Bulk panel, a phone, Basil Web). Fix the name, brand, group, location and picture in place, or
 * mark them fine: either takes them off the list for everyone, in every app. For admins and anyone with
 * Manage on Stock. The count beside it in the menu is how many are waiting.
 * Two views, kept in this browser: cards, one fix open at a time, and a table, a row per product with its
 * cells edited where they are, to go through many at once. A phone scrolls the table sideways, the name
 * staying put. Basil for Android has the cards, in the same words. Loaded after app.js (the shared core, Basil). */
(function (B)
{
	'use strict';
	const { C, S, get, post, put, esc, icon, thumb, topbar, renderView, renderNav, toast, actions, confirmDialog, setPref } = B;

	// The server has it (Basil Server 0.8.30), and this user may set up Stock
	const shown = () => !!C.productReview && B.can('stock', 'manage');

	S.data.recent = S.data.recent || null;  // the products waiting, once loaded
	S.data.recentCount = S.data.recentCount || 0;  // how many, for the menu
	const picked = new Set();  // ids ticked for Looks fine
	let fixing = null;  // the card whose fix is open: { id, name, brand, group, location, photo, preview }
	const drafts = new Map();  // the table's edits not saved yet, by id, shaped like fixing
	let loading = null, failed = false;

	const tableView = () => B.prefs.recentView === 'table';

	async function loadRecent()
	{
		const r = await get('/basil/products/recent');
		S.data.recent = r.items;
		S.data.recentCount = r.count;
		for (const id of [...picked]) if (!r.items.some((i) => i.id === id)) picked.delete(id);
		for (const id of [...drafts.keys()]) if (!r.items.some((i) => i.id === id)) drafts.delete(id);
		if (fixing && !r.items.some((i) => i.id === fixing.id)) fixing = null;
	}
	async function loadCount()
	{
		S.data.recentCount = (await get('/basil/products/recent/count')).count;
	}
	// The count with every sync; the list itself only while the page is open
	B.loaders.push(() => (!shown() ? Promise.resolve() : (S.route === 'recent' ? loadRecent() : loadCount()).catch(() => {})));

	function reload()
	{
		failed = false;
		loading = loadRecent().catch((e) => { failed = true; toast(e.message, { error: true }); })
			.finally(() => { loading = null; renderNav(); if (S.route === 'recent') renderView(); });
	}

	// ---------------------------------------------------------------- words

	const groupName = (id) => (id && (S.data.groups.find((g) => g.id == id) || {}).name) || '';
	const locationName = (id) => (S.data.locations.find((l) => l.id == id) || {}).name || '';

	// "Today, 3:15 PM", "Yesterday, 9:02 AM", "Dec 18, 3:15 PM", as Basil for Android says it
	function when(stamp)
	{
		const d = new Date(String(stamp || '').replace(' ', 'T'));
		if (isNaN(d)) return '';
		const time = d.toLocaleTimeString(C.locale, { hour: 'numeric', minute: '2-digit' });
		const days = Math.round((new Date(new Date().toDateString()) - new Date(d.toDateString())) / 86400000);
		const day = days === 0 ? 'Today' : days === 1 ? 'Yesterday'
			: d.toLocaleDateString(C.locale, d.getFullYear() === new Date().getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
		return `${day}, ${time}`;
	}

	// What it is: brand · group · location, the group said to be missing when it is
	const details = (it) => [it.brand, groupName(it.product_group_id) || 'No group', locationName(it.location_id)].filter(Boolean).join(' · ');
	// Where it came from: when · who · how they were connected
	const origin = (it) => [when(it.created), it.created_by_name, it.created_via].filter(Boolean).join(' · ');
	// The product as the rest of Basil has it (its picture, the demo's emoji), with what the list says
	const asProduct = (it) => Object.assign({}, S.data.productsById && S.data.productsById.get(String(it.id)), it);
	const find = (id) => (S.data.recent || []).find((i) => i.id == id);

	// ---------------------------------------------------------------- edits

	// A fix to start from: the product as it is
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

	// ---------------------------------------------------------------- cards

	function card(it)
	{
		const on = picked.has(it.id);
		if (fixing && fixing.id === it.id) return fixCard(it);
		return `
			<div class="card recent-item ${on ? 'picked' : ''}">
				<button type="button" class="check ${on ? 'on' : ''}" data-act="recent-pick" data-id="${it.id}" aria-label="Select ${esc(it.name)}" aria-pressed="${on}">${icon('check')}</button>
				${thumb(asProduct(it), 104, 'sm')}
				<div class="body">
					<div class="title">${esc(it.name)}</div>
					<div class="meta">${esc(details(it))}</div>
					<div class="meta faint">${esc(origin(it))}</div>
				</div>
				<button type="button" class="icon-btn" data-act="recent-fix" data-id="${it.id}" title="Fix" aria-label="Fix ${esc(it.name)}">${icon('pencil')}</button>
				<button type="button" class="icon-btn" data-act="recent-ok" data-id="${it.id}" title="Looks fine" aria-label="${esc(it.name)} looks fine">${icon('checkCircle')}</button>
			</div>`;
	}

	const groupOptions = (sel) => `<option value="" ${sel ? '' : 'selected'}>Ungrouped</option>
		${S.data.groups.map((g) => `<option value="${g.id}" ${String(g.id) === sel ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}`;
	const locationOptions = (sel) => S.data.locations.map((l) => `<option value="${l.id}" ${String(l.id) === sel ? 'selected' : ''}>${esc(l.name)}</option>`).join('');

	function fixCard(it)
	{
		const f = fixing;
		const picture = f.preview
			? `<div class="thumb lg"><img src="${esc(f.preview)}" alt=""></div>`
			: thumb(asProduct(it), 160, 'lg');
		return `
			<div class="card recent-fix" data-fix="${it.id}">
				<div class="edit-head">
					<span data-act="recent-photo" data-id="${it.id}" title="Change picture" role="button">${picture}<i>${icon('camera')}</i></span>
					<div><h2 style="margin:0">Fix</h2><div class="muted">${esc(origin(it))}</div></div>
				</div>
				<div class="field"><label for="rf-name">Item name</label><input id="rf-name" data-rf="name" value="${esc(f.name)}" maxlength="120"></div>
				<div class="field"><label for="rf-brand">Brand</label><input id="rf-brand" data-rf="brand" value="${esc(f.brand)}" maxlength="80"></div>
				<div class="field"><label for="rf-group">Product group</label><select id="rf-group" data-rf="group">${groupOptions(f.group)}</select></div>
				<div class="field"><label for="rf-location">Default location</label><select id="rf-location" data-rf="location">${locationOptions(f.location)}</select></div>
				<p class="faint recent-hint">Saving takes it off the list.</p>
				<div class="dlg-btns"><button type="button" class="btn" data-act="recent-cancel">Cancel</button><button type="button" class="btn primary" data-act="recent-save" data-id="${it.id}">Save</button></div>
			</div>`;
	}

	// ---------------------------------------------------------------- table

	// A row's last button: Save once something in it changed, Looks fine until then
	const rowButton = (it) => (edited(it)
		? `<button type="button" class="icon-btn save" data-act="recent-row-ok" data-id="${it.id}" title="Save" aria-label="Save ${esc(it.name)}">${icon('check')}</button>`
		: `<button type="button" class="icon-btn" data-act="recent-row-ok" data-id="${it.id}" title="Looks fine" aria-label="${esc(it.name)} looks fine">${icon('checkCircle')}</button>`);

	function tableRow(it)
	{
		const on = picked.has(it.id);
		const d = drafts.get(it.id) || draftFrom(it);
		const picture = d.preview ? `<div class="thumb xs"><img src="${esc(d.preview)}" alt=""></div>` : thumb(asProduct(it), 72, 'xs');
		const cell = (k, label, max) => `<input data-rc="${k}" data-id="${it.id}" value="${esc(d[k])}" maxlength="${max}" aria-label="${label} of ${esc(it.name)}" placeholder="${k === 'brand' ? 'No brand' : ''}">`;
		return `
			<tr data-rid="${it.id}" class="${on ? 'picked' : ''} ${edited(it) ? 'dirty' : ''}">
				<td class="pick"><button type="button" class="check ${on ? 'on' : ''}" data-act="recent-pick" data-id="${it.id}" aria-label="Select ${esc(it.name)}" aria-pressed="${on}">${icon('check')}</button></td>
				<td class="name"><div><span data-act="recent-photo" data-id="${it.id}" title="Change picture" role="button">${picture}</span>${cell('name', 'Name', 120)}</div></td>
				<td>${cell('brand', 'Brand', 80)}</td>
				<td><select data-rc="group" data-id="${it.id}" aria-label="Product group of ${esc(it.name)}">${groupOptions(d.group)}</select></td>
				<td><select data-rc="location" data-id="${it.id}" aria-label="Default location of ${esc(it.name)}">${locationOptions(d.location)}</select></td>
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
				<table class="recent-table">
					<thead><tr>
						<th class="pick"><button type="button" class="check ${all ? 'on' : ''}" data-act="recent-pick-all" aria-label="${all ? 'Select none' : 'Select all'}" aria-pressed="${all}">${icon('check')}</button></th>
						<th class="name">Name</th><th>Brand</th><th>Product group</th><th>Default location</th><th>Added</th><th>By</th><th class="acts"><span class="sr-only">Save or looks fine</span></th>
					</tr></thead>
					<tbody>${items.map(tableRow).join('')}</tbody>
				</table>
			</div>
			<p class="faint recent-hint recent-table-hint">Enter saves a row, Esc puts it back. Saving takes it off the list.</p>`;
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

	// ---------------------------------------------------------------- page

	function renderRecent(v)
	{
		const items = S.data.recent;
		if (!items && !loading && !failed) reload();
		const n = items ? items.length : 0;
		const some = picked.size;
		const asTable = tableView();
		const views = [{ id: 'cards', label: 'Cards', icon: 'viewGrid' }, { id: 'table', label: 'Table', icon: 'tableChart' }];
		const head = `
			<div class="list-head">
				${icon('newReleases')}<h2>New products</h2>
				${items ? `<span class="count-pill">${n}</span>` : ''}
				<div class="seg views recent-views" role="group" aria-label="View">${views.map((x) => { const on = (x.id === 'table') === asTable; return `<button type="button" class="${on ? 'on' : ''}" data-act="recent-view" data-v="${x.id}" title="${x.label}" aria-label="${x.label}" aria-pressed="${on}">${icon(x.icon)}</button>`; }).join('')}</div>
			</div>
			${n ? `<div class="scroller recent-bar" style="margin-bottom:6px">
				<button type="button" class="chip" data-act="recent-pick-all">${icon('checks')}${some === n ? 'Select none' : 'Select all'}</button>
				${asTable ? saveChip(editedIds().length) : ''}
				${some ? `<button type="button" class="chip on" data-act="recent-ok-picked">${icon('checkCircle')}Looks fine (${some})</button>` : ''}
				<button type="button" class="chip" data-act="recent-ok-all">${icon('checkCircle')}All look fine</button>
			</div>` : ''}`;
		let body;
		if (!items && failed)
			body = `<div class="empty">${icon('alert')}<b>Couldn’t load the new products</b><div><button type="button" class="btn" data-act="recent-retry" style="margin-top:12px">${icon('refresh')}Try again</button></div></div>`;
		else if (!items) body = `<div class="stack">${'<div class="skeleton"></div>'.repeat(4)}</div>`;
		else if (!n) body = `<div class="empty">${icon('checkCircle')}<b>All caught up</b><div>New products show up here until someone looks them over.</div></div>`;
		else if (asTable) body = table(items);
		else body = `<div class="grid recent-grid">${items.map(card).join('')}</div>`;
		v.innerHTML = `${topbar('Recently added')}${head}${body}`;
		if (fixing && !asTable) setTimeout(() => { const el = v.querySelector('[data-rf="name"]'); if (el && document.activeElement === document.body) el.focus(); }, 0);
	}

	// ---------------------------------------------------------------- doing

	// Takes them off the list at once: saves what was changed in any of them, then marks them all looked
	// over, as a fix is a look-over. One that fails comes back with what was typed. Gives back the ids that failed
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
		if (fixing && gone.has(fixing.id)) fixing = null;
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

	// What a toast says once they're saved or marked fine
	function doneText(ok)
	{
		if (ok.length === 1) return ok[0].fix ? `Saved ${ok[0].body.name || ok[0].it.name}` : `${ok[0].it.name} looks fine`;
		const fixed = ok.filter((w) => w.fix).length;
		return [fixed && `Saved ${fixed}`, ok.length - fixed && `${ok.length - fixed} marked fine`].filter(Boolean).join(' · ');
	}

	function openFix(id)
	{
		const it = find(id);
		if (!it) return;
		fixing = draftFrom(it);
		renderView();
	}

	function closeFix()
	{
		if (fixing && fixing.preview) URL.revokeObjectURL(fixing.preview);
		fixing = null;
		renderView();
	}

	// The open card's fix goes the same way as the table's: saved, then marked fine
	async function saveFix(id)
	{
		const it = find(id);
		if (!it || !fixing || fixing.id !== it.id) return;
		const f = fixing;
		if (!f.name.trim()) return toast('Give it a name', { error: true });
		drafts.set(it.id, f);
		fixing = null;
		const lost = await commit([it.id]);
		if (lost.includes(it.id) && !tableView())
		{
			fixing = drafts.get(it.id) || f;
			drafts.delete(it.id);
			renderView();
		}
	}

	// A new picture for the open card, or for a table row
	async function pickPhoto(id)
	{
		const it = find(id);
		if (!it) return;
		const f = tableView() ? draftOf(it) : fixing;
		if (!f || f.id !== it.id) return;
		const file = await B.photoMenu({ title: f.name || it.name });
		if (!file || file === 'remove' || (!tableView() && fixing !== f)) return;
		if (f.preview) URL.revokeObjectURL(f.preview);
		f.photo = file;
		f.preview = URL.createObjectURL(file);
		renderView();
	}

	// ---------------------------------------------------------------- wiring

	B.pages.push({ id: 'recent', label: 'Recently added', icon: 'newReleases', on: shown, view: renderRecent,
		sub: () => (S.data.recentCount ? `${S.data.recentCount} to look over` : 'New products to look over'),
		count: () => S.data.recentCount });

	B.on('route', (r) => { if (r === 'recent' && S.loaded && shown() && !loading) reload(); });

	// What's typed in the card's fix, or in a table cell, stays as the page redraws
	function typed(e)
	{
		const ds = e.target.dataset || {};
		if (ds.rf && fixing) fixing[ds.rf] = e.target.value;
		if (ds.rc)
		{
			const it = find(ds.id);
			if (!it) return;
			draftOf(it)[ds.rc] = e.target.value;
			refreshEdits(it.id);
		}
	}
	document.addEventListener('input', typed);
	document.addEventListener('change', typed);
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
		'recent-view': (el) =>
		{
			if (fixing) closeFix();
			setPref('recentView', el.dataset.v === 'table' ? 'table' : 'cards');
			renderView();
		},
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
		'recent-ok': (el) => { const it = find(el.dataset.id); if (it) commit([it.id]); },
		'recent-row-ok': (el) => { const it = find(el.dataset.id); if (it) commit([it.id]); },
		'recent-ok-picked': () => { if (picked.size) commit([...picked]); },
		'recent-save-edits': () => { const ids = editedIds(); if (ids.length) commit(ids); },
		'recent-ok-all': async () =>
		{
			// The ones on screen: one made since it loaded still waits to be seen
			const ids = (S.data.recent || []).map((i) => i.id);
			if (!ids.length) return;
			const one = ids.length === 1 ? S.data.recent[0] : null;
			const changes = editedIds().length;
			const ok = await confirmDialog({ icon: 'checkCircle', title: one ? `${one.name} looks fine?` : `All ${ids.length} look fine?`,
				body: (one ? 'It comes off Recently added for everyone.' : 'They come off Recently added for everyone.')
					+ (changes ? (changes === 1 ? ' The change you made is saved first.' : ` The ${changes} you changed are saved first.`) : ''),
				ok: one ? 'Looks fine' : 'All look fine' });
			if (ok) commit(ids);
		},
		'recent-fix': (el) => openFix(el.dataset.id),
		'recent-cancel': () => closeFix(),
		'recent-save': (el) => saveFix(el.dataset.id),
		'recent-photo': (el) => pickPhoto(el.dataset.id),
		'recent-retry': () => reload()
	});

	Object.assign(B, { loadRecent });
})(window.Basil);
