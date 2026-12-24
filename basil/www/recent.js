/* Basil Web: Recently added, a page past the tabs (More on phones, the side menu on wider screens).
 * The products made since someone last looked them over (Basil Server's /basil/products/recent, feature
 * "product_review"), newest first, with when, who made them and how they were connected (a Basil Capture,
 * a Basil Bulk panel, a phone, Basil Web). Fix the name, brand, group, location and picture in place, or
 * mark them fine: either takes them off the list for everyone, in every app. For admins and anyone with
 * Manage on Stock. The count beside it in the menu is how many are waiting.
 * Basil for Android has the same page, in the same words. Loaded after app.js (the shared core, Basil). */
(function (B)
{
	'use strict';
	const { C, S, get, post, put, esc, icon, thumb, topbar, renderView, renderNav, toast, actions, confirmDialog } = B;

	// The server has it (Basil Server 0.8.30), and this user may set up Stock
	const shown = () => !!C.productReview && B.can('stock', 'manage');

	S.data.recent = S.data.recent || null;  // the products waiting, once loaded
	S.data.recentCount = S.data.recentCount || 0;  // how many, for the menu
	const picked = new Set();  // ids ticked for Looks fine
	let fixing = null;  // the product whose fix is open: { id, name, brand, group, location, photo, preview }
	let loading = null, failed = false;

	async function loadRecent()
	{
		const r = await get('/basil/products/recent');
		S.data.recent = r.items;
		S.data.recentCount = r.count;
		for (const id of [...picked]) if (!r.items.some((i) => i.id === id)) picked.delete(id);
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
	// What a toast says once they're marked fine
	function fineText(ids)
	{
		const one = ids.length === 1 && (S.data.recent || []).find((i) => i.id === ids[0]);
		return one ? `${one.name} looks fine` : `${ids.length} marked fine`;
	}
	// The product as the rest of Basil has it (its picture, the demo's emoji), with what the list says
	const asProduct = (it) => Object.assign({}, S.data.productsById && S.data.productsById.get(String(it.id)), it);

	// ---------------------------------------------------------------- page

	function row(it)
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
				<div class="field"><label for="rf-group">Product group</label><select id="rf-group" data-rf="group">
					<option value="" ${f.group ? '' : 'selected'}>Ungrouped</option>
					${S.data.groups.map((g) => `<option value="${g.id}" ${String(g.id) === f.group ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}
				</select></div>
				<div class="field"><label for="rf-location">Default location</label><select id="rf-location" data-rf="location">
					${S.data.locations.map((l) => `<option value="${l.id}" ${String(l.id) === f.location ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}
				</select></div>
				<p class="faint recent-hint">Saving takes it off the list.</p>
				<div class="dlg-btns"><button type="button" class="btn" data-act="recent-cancel">Cancel</button><button type="button" class="btn primary" data-act="recent-save" data-id="${it.id}">Save</button></div>
			</div>`;
	}

	function renderRecent(v)
	{
		const items = S.data.recent;
		if (!items && !loading && !failed) reload();
		const n = items ? items.length : 0;
		const some = picked.size;
		const head = `
			<div class="list-head">
				${icon('newReleases')}<h2>New products</h2>
				${items ? `<span class="count-pill">${n}</span>` : ''}
			</div>
			${n ? `<div class="scroller recent-bar" style="margin-bottom:6px">
				<button type="button" class="chip" data-act="recent-pick-all">${icon('checks')}${some === n ? 'Select none' : 'Select all'}</button>
				${some ? `<button type="button" class="chip on" data-act="recent-ok-picked">${icon('checkCircle')}Looks fine (${some})</button>` : ''}
				<button type="button" class="chip" data-act="recent-ok-all">${icon('checkCircle')}All look fine</button>
			</div>` : ''}`;
		let body;
		if (!items && failed)
			body = `<div class="empty">${icon('alert')}<b>Couldn’t load the new products</b><div><button type="button" class="btn" data-act="recent-retry" style="margin-top:12px">${icon('refresh')}Try again</button></div></div>`;
		else if (!items) body = `<div class="stack">${'<div class="skeleton"></div>'.repeat(4)}</div>`;
		else if (!n) body = `<div class="empty">${icon('checkCircle')}<b>All caught up</b><div>New products show up here until someone looks them over.</div></div>`;
		else body = `<div class="grid recent-grid">${items.map(row).join('')}</div>`;
		v.innerHTML = `${topbar('Recently added')}${head}${body}`;
		if (fixing) setTimeout(() => { const el = v.querySelector('[data-rf="name"]'); if (el && document.activeElement === document.body) el.focus(); }, 0);
	}

	// ---------------------------------------------------------------- doing

	// Takes them off the list at once and tells the server; puts them back if it refuses
	async function markFine(ids, said)
	{
		const before = S.data.recent || [];
		S.data.recent = before.filter((i) => !ids.includes(i.id));
		S.data.recentCount = Math.max(0, S.data.recentCount - (before.length - S.data.recent.length));
		ids.forEach((id) => picked.delete(id));
		if (fixing && ids.includes(fixing.id)) fixing = null;
		renderView();
		renderNav();
		try
		{
			const r = await post('/basil/products/recent/reviewed', { product_ids: ids });
			S.data.recentCount = Math.max(r.count, (S.data.recent || []).length);
			renderNav();
			if (said) toast(said);
		}
		catch (e)
		{
			S.data.recent = before;
			S.data.recentCount = before.length;
			renderView();
			renderNav();
			toast("Couldn't save: " + e.message, { error: true });
		}
	}

	function openFix(id)
	{
		const it = (S.data.recent || []).find((i) => i.id == id);
		if (!it) return;
		fixing = { id: it.id, name: it.name, brand: it.brand || '', group: it.product_group_id ? String(it.product_group_id) : '',
			location: String(it.location_id), photo: null, preview: null };
		renderView();
	}

	function closeFix()
	{
		if (fixing && fixing.preview) URL.revokeObjectURL(fixing.preview);
		fixing = null;
		renderView();
	}

	// Saves what changed (and the picture), then marks it fine: a fix is a look-over
	async function saveFix(id)
	{
		const it = (S.data.recent || []).find((i) => i.id == id);
		if (!it || !fixing || fixing.id !== it.id) return;
		const f = fixing;
		const name = f.name.trim();
		if (!name) return toast('Give it a name', { error: true });
		const body = {};
		if (name !== it.name) body.name = name;
		if (f.brand.trim() !== (it.brand || '')) body.brand = f.brand.trim() || null;
		if (f.group !== (it.product_group_id ? String(it.product_group_id) : '')) body.product_group_id = f.group ? parseInt(f.group, 10) : null;
		if (f.location !== String(it.location_id)) body.location_id = parseInt(f.location, 10);
		const before = S.data.recent;
		S.data.recent = before.filter((i) => i.id !== it.id);
		S.data.recentCount = Math.max(0, S.data.recentCount - 1);
		picked.delete(it.id);
		fixing = null;
		renderView();
		renderNav();
		try
		{
			if (Object.keys(body).length) await put(`/objects/products/${it.id}`, body);
			if (f.photo) await B.setProductPicture(it.id, f.photo);
			const r = await post('/basil/products/recent/reviewed', { product_ids: [it.id] });
			S.data.recentCount = Math.max(r.count, S.data.recent.length);
			// Stock and the rest show the fix without waiting for the next sync
			const p = S.data.productsById && S.data.productsById.get(String(it.id));
			if (p) Object.assign(p, body);
			if (f.preview) URL.revokeObjectURL(f.preview);
			renderNav();
			toast(`Saved ${name}`);
		}
		catch (e)
		{
			S.data.recent = before;
			S.data.recentCount = before.length;
			fixing = f;
			renderView();
			renderNav();
			toast("Couldn't save: " + e.message, { error: true });
		}
	}

	async function pickPhoto()
	{
		if (!fixing) return;
		const f = fixing;
		const file = await B.photoMenu({ title: f.name });
		if (!file || file === 'remove' || fixing !== f) return;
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

	// What's typed in the fix stays as the page redraws
	document.addEventListener('input', (e) =>
	{
		const k = e.target.dataset && e.target.dataset.rf;
		if (k && fixing) fixing[k] = e.target.value;
	});
	document.addEventListener('change', (e) =>
	{
		const k = e.target.dataset && e.target.dataset.rf;
		if (k && fixing) fixing[k] = e.target.value;
	});

	Object.assign(actions, {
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
		'recent-ok': (el) =>
		{
			const it = (S.data.recent || []).find((i) => i.id == el.dataset.id);
			if (it) markFine([it.id], fineText([it.id]));
		},
		'recent-ok-picked': () => { if (picked.size) markFine([...picked], fineText([...picked])); },
		'recent-ok-all': async () =>
		{
			// The ones on screen: one made since it loaded still waits to be seen
			const ids = (S.data.recent || []).map((i) => i.id);
			if (!ids.length) return;
			const one = ids.length === 1 ? S.data.recent[0] : null;
			const ok = await confirmDialog({ icon: 'checkCircle', title: one ? `${one.name} looks fine?` : `All ${ids.length} look fine?`,
				body: one ? 'It comes off Recently added for everyone.' : 'They come off Recently added for everyone.', ok: one ? 'Looks fine' : 'All look fine' });
			if (ok) markFine(ids, fineText(ids));
		},
		'recent-fix': (el) => openFix(el.dataset.id),
		'recent-cancel': () => closeFix(),
		'recent-save': (el) => saveFix(el.dataset.id),
		'recent-photo': () => pickPhoto(),
		'recent-retry': () => reload()
	});

	Object.assign(B, { loadRecent });
})(window.Basil);
