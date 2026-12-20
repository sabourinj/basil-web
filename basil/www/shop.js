/* Basil Web: the Shop tab. Loaded after app.js (the shared core, Basil) and stock.js. */
(function (B)
{
	'use strict';
	const { C, S, links, U, get, post, put, del, esc, $, nf, icon, thumb, loc, grp, amountText, loadShop, productRows, topbar, renderView, renderNav,
		openSheet, closeSheet, toast, actions, prefs, confirmDialog, dialog } = B;

	const listId = () => parseInt(S.ui.listId, 10);
	const listName = (id) => (S.data.lists.find((l) => l.id == (id || S.ui.listId)) || {}).name || 'the shopping list';
	const onList = () => new Set(S.data.shopping.filter((i) => i.shopping_list_id == S.ui.listId && i.done != 1).map((i) => String(i.product_id)));
	const fmtAmount = (n) => (Number.isInteger(+n) ? String(+n) : (+n).toFixed(1));

	// ---------------------------------------------------------------- Shop view

	function renderShop(v)
	{
		const d = S.data;
		const items = d.shopping.filter((i) => i.shopping_list_id == S.ui.listId);
		const open = items.filter((i) => i.done != 1);
		const done = items.filter((i) => i.done == 1);
		const list = d.lists.find((l) => l.id == S.ui.listId);
		const hasNotes = list && B.htmlToText(list.description);

		const groups = new Map();
		const LEFT = '\u0000';
		for (const it of open.concat(done))
		{
			const p = it.product_id ? d.productsById.get(String(it.product_id)) : null;
			// A leftover is listed under Leftovers, ahead of the product groups
			const key = !p ? '' : B.flagged(p, 'leftover') ? LEFT : (grp(p.product_group_id) || {}).name || '';
			if (!groups.has(key)) groups.set(key, []);
			groups.get(key).push(it);
		}
		const anyGroup = [...groups.keys()].some(Boolean);
		const sortedGroups = [...groups.entries()].sort((a, b) => (a[0] === LEFT ? -1 : b[0] === LEFT ? 1 : !a[0] ? 1 : !b[0] ? -1 : a[0].localeCompare(b[0])));

		const listPicker = d.lists.length > 1
			? `<select class="chip" data-act-change="list" aria-label="Shopping list">${d.lists.map((l) => `<option value="${l.id}" ${l.id == S.ui.listId ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>`
			: '';

		const listed = onList();
		const lowRows = d.missing.slice().sort((a, b) => a.amount - b.amount || byName(a, b));
		const dueRows = productRows().filter((r) => r.amount > 0 && r.due && r.due.days <= C.dueSoonDays).sort((a, b) => a.due.days - b.due.days || byName(a, b));
		const canCollapse = items.length > 0;
		const listOpen = S.ui.listOpen || !canCollapse;

		v.innerHTML = `
			${topbar('Shop')}
			<div class="list-head">
				${icon('cart')}<h2>${esc((list || {}).name || 'Shopping list')}</h2>
				<span class="count-pill">${open.length}</span>
				${listPicker}
				${canCollapse ? `<button class="btn ghost" data-act="toggle-list">${listOpen ? 'Collapse' : 'Expand'} ${icon(listOpen ? 'chevU' : 'chevD')}</button>` : ''}
			</div>
			${listOpen ? `
			<div class="scroller" style="margin-bottom:6px">
				<button class="chip" data-act="shop-notes">${icon('editNote')}Notes${hasNotes ? '<span class="dot"></span>' : ''}</button>
				<button class="chip" data-act="shop-clear" ${done.length ? '' : 'disabled'}>${icon('checks')}Clear done (${done.length})</button>
				${lowRows.length ? `<button class="chip" data-act="shop-low">${icon('listPlus')}Add low stock</button>` : ''}
				${links() ? `<a class="chip" href="${U('/shoppinglist?list=' + S.ui.listId)}">${icon('external')}Open in Grocy</a>` : ''}
			</div>
			${items.length ? sortedGroups.map(([name, its]) => `
				${anyGroup ? `<div class="section-label">${esc(name === LEFT ? 'Leftovers' : name || 'Other')}</div>` : ''}
				<div class="grid">${its.map(shopItem).join('')}</div>`).join('')
				: `<div class="empty">${icon('cart')}<b>Your shopping list is empty</b><div>Add items manually or send low-stock items below straight to your list.</div></div>`}` : ''}

			<button class="collapsible-head" data-act="toggle-low">${icon('alert', lowRows.length ? '' : 'faint')}Low stock <span class="count-pill">${lowRows.length}</span><span class="act">${S.ui.lowOpen ? 'Collapse' : 'Expand'} ${icon(S.ui.lowOpen ? 'chevU' : 'chevD')}</span></button>
			${S.ui.lowOpen ? (lowRows.length ? `<div class="grid">${lowRows.map((r) => `
				<div class="card shop-item ${r.dnb || r.amount <= 0 ? 'bad' : ''}" data-act="product" data-id="${r.p.id}" role="button">
					${thumb(r.p, 104, 'sm')}
					<div class="body"><div class="title">${esc(r.p.name)}</div>
						<div class="meta">${esc([r.locSummary || (loc(r.p.location_id) || {}).name, `${amountText(r.amount, r.p.qu_id_stock)} left (min ${nf.format(r.min)})`].filter(Boolean).join(' • '))}</div>
						${r.dnb ? `<span class="tag red">${icon('alert')}Do not buy</span>` : ''}</div>
					${listed.has(String(r.p.id)) ? `<span class="tag green">${icon('check', 'tiny')}On list</span>` : `<button class="btn" data-act="shop-add-product" data-id="${r.p.id}" data-amount="${r.restock}">${icon('plus')}Add to list</button>`}
				</div>`).join('')}</div>`
				: `<div class="card note-card"><b>Everything is well stocked</b><div class="muted">Tracked items with a defined minimum are all above their low-stock thresholds.</div></div>`) : ''}

			${dueRows.length ? `
			<button class="collapsible-head" data-act="toggle-due">${icon('clock')}Expiring soon <span class="count-pill">${dueRows.length}</span><span class="act">${S.ui.dueOpen ? 'Collapse' : 'Expand'} ${icon(S.ui.dueOpen ? 'chevU' : 'chevD')}</span></button>
			${S.ui.dueOpen ? `<div class="grid">${dueRows.map((r) => `
				<div class="card shop-item" data-act="product" data-id="${r.p.id}" role="button">
					${thumb(r.p, 104, 'sm')}
					<div class="body"><div class="title">${esc(r.p.name)}</div><div class="meta">${esc([r.locSummary, amountText(r.amount, r.p.qu_id_stock), r.dueDate.slice(0, 10)].filter(Boolean).join(' • '))}</div>
						<span class="tag ${r.due.level === 'red' ? 'red' : 'amber'}">${esc(r.due.label)}</span></div>
					${listed.has(String(r.p.id)) ? `<span class="tag green">${icon('check', 'tiny')}On list</span>` : `<button class="btn" data-act="shop-add-product" data-id="${r.p.id}" data-amount="1" title="An expiring product goes on the list to be replaced">${icon('plus')}Add to list</button>`}
				</div>`).join('')}</div>` : ''}` : ''}
			${listOpen ? `<button class="fab" data-act="shop-add" title="Add item" aria-label="Add item">${icon('plus')}</button>` : ''}`;
	}

	const byName = (a, b) => a.p.name.localeCompare(b.p.name, undefined, { sensitivity: 'base' });

	function shopItem(it)
	{
		const p = it.product_id ? S.data.productsById.get(String(it.product_id)) : null;
		const r = p ? S.data.rowsById.get(String(p.id)) : null;
		const unit = it.qu_id || (p && (p.qu_id_purchase || p.qu_id_stock));
		const meta = p
			? [`${fmtAmount(it.amount)} ${B.quName(unit, it.amount)}`.trim(), `In stock: ${nf.format(r ? r.amount : 0)}`, (loc(p.location_id) || {}).name].filter(Boolean).join(' • ')
			: '';
		const title = p ? p.name : (it.note || `Shopping item #${it.id}`);
		const dnb = r && r.dnb;
		return `
			<div class="card shop-item ${it.done == 1 ? 'done' : ''} ${dnb ? 'bad' : ''}" ${p ? `data-act="product" data-id="${p.id}" role="button"` : ''}>
				<button class="check ${it.done == 1 ? 'on' : ''}" data-act="shop-done" data-id="${it.id}" aria-label="Done">${icon('check')}</button>
				${p ? thumb(p, 104, 'sm') : ''}
				<div class="body">
					<div class="title">${esc(title)}</div>
					${meta ? `<div class="meta">${esc(meta)}</div>` : ''}
					${p && it.note ? `<div class="item-note">${esc(it.note)}</div>` : ''}
					${dnb ? `<span class="tag red">${icon('alert')}Do not buy</span>` : ''}
				</div>
				<button class="icon-btn" data-act="shop-del" data-id="${it.id}" title="Remove">${icon('trash')}</button>
			</div>`;
	}

	async function shopToggleDone(id)
	{
		const it = S.data.shopping.find((i) => i.id == id);
		if (!it) return;
		it.done = it.done == 1 ? 0 : 1;
		renderView();
		renderNav();
		try
		{
			await put(`/objects/shopping_list/${id}`, { done: it.done });
		}
		catch (e)
		{
			it.done = it.done == 1 ? 0 : 1;
			renderView();
			toast(e.message, { error: true });
		}
	}

	async function shopDelete(id)
	{
		const idx = S.data.shopping.findIndex((i) => i.id == id);
		if (idx < 0) return;
		const [it] = S.data.shopping.splice(idx, 1);
		renderView();
		renderNav();
		try
		{
			await del(`/objects/shopping_list/${id}`);
			const restore = Object.assign({}, it);
			delete restore.id;
			delete restore.row_created_timestamp;
			delete restore.userfields;
			toast('Removed from list', { action: 'Undo', onAction: async () => { await post('/objects/shopping_list', restore); await loadShop(); renderView(); renderNav(); } });
		}
		catch (e)
		{
			S.data.shopping.splice(idx, 0, it);
			renderView();
			toast(e.message, { error: true });
		}
	}

	// Grocy's add-product, or a plain list row when Grocy refuses (as Android does)
	async function addToList(productId, amount)
	{
		const body = { product_id: parseInt(productId, 10), list_id: listId(), product_amount: parseFloat(amount) || 1 };
		try { await post('/stock/shoppinglist/add-product', body); }
		catch (e)
		{
			if (e.status !== 400) throw e;
			await post('/objects/shopping_list', { product_id: body.product_id, amount: body.product_amount, shopping_list_id: body.list_id, done: 0 });
		}
	}

	async function shopAddProduct(productId, amount)
	{
		try
		{
			await addToList(productId, amount);
			const p = S.data.productsById.get(String(productId));
			toast(`Added ${p ? p.name : 'item'} to the shopping list`);
			await loadShop();
			renderView();
			renderNav();
			B.reopenProductIfOpen(productId);
		}
		catch (e)
		{
			toast(e.message, { error: true });
		}
	}

	// Every low product that isn't Do Not Buy or already on the list, by how much it's short
	async function addLowStock()
	{
		const listed = onList();
		const todo = S.data.missing.filter((r) => !r.dnb && !listed.has(String(r.p.id)));
		if (!todo.length) return toast('Every low-stock product is already on the list');
		let n = 0;
		try
		{
			for (const r of todo)
			{
				await addToList(r.p.id, r.restock);
				n++;
			}
		}
		catch (e)
		{
			toast(e.message, { error: true });
		}
		if (n) toast(n === 1 ? 'Added 1 product to the shopping list' : `Added ${n} products to the shopping list`);
		await loadShop();
		renderView();
		renderNav();
	}

	async function clearDone()
	{
		const done = S.data.shopping.filter((i) => i.shopping_list_id == S.ui.listId && i.done == 1);
		try
		{
			try { await post('/stock/shoppinglist/clear', { list_id: listId(), done_only: true }); }
			catch (e)
			{
				for (const it of done) await del(`/objects/shopping_list/${it.id}`);
			}
			toast('Cleared checked shopping list items');
		}
		catch (e)
		{
			toast(e.message, { error: true });
		}
		await loadShop();
		renderView();
		renderNav();
	}

	// ---------------------------------------------------------------- Notes

	async function editNotes()
	{
		const list = S.data.lists.find((l) => l.id == S.ui.listId);
		if (!list) return;
		const original = B.htmlToText(list.description);
		let text = original;
		const r = await dialog(`
			${B.dlgTitle(original ? 'Edit notes' : 'Add notes', original && 'Clear notes', 'clear')}
			<p class="faint">Saved to ${esc(listName())}</p>
			<textarea class="notes" rows="7" maxlength="5000" placeholder="Store hours, coupons, who's buying what…">${esc(original)}</textarea>
			<div class="dlg-btns"><button class="btn" data-dlg="cancel">Cancel</button><button class="btn primary" data-dlg="ok" disabled>Save</button></div>`, (box) =>
		{
			const ta = box.querySelector('textarea');
			ta.addEventListener('input', () => { text = ta.value; box.querySelector('[data-dlg="ok"]').disabled = text.trim() === original.trim(); });
			setTimeout(() => ta.focus(), 50);
		});
		if (r === 'clear')
		{
			if (!await confirmDialog({ title: 'Clear the notes?', danger: true, ok: 'Clear', body: `This empties the Notes on ${listName()}. It can't be undone.` })) return;
			text = '';
		}
		else if (r !== 'ok') return;
		try
		{
			const html = B.textToHtml(text);
			await put(`/objects/shopping_lists/${list.id}`, { description: html });
			list.description = html;
			toast('Notes saved');
			renderView();
		}
		catch (e)
		{
			toast("Couldn't save the notes: " + e.message, { error: true });
		}
	}

	// ---------------------------------------------------------------- Add item

	function openAddItem()
	{
		const sheet = openSheet(`
			<div class="grab"></div>
			<h2>Add to shopping list</h2>
			<p class="muted" style="margin-top:-6px">A product${prefs.produce ? ', produce,' : ''} or a note</p>
			<div class="add-row">
				<label class="search">${icon('search')}<input id="add-q" autocomplete="off" placeholder="Paper towels or olive oil"><button class="icon-btn" data-act="add-clear" title="Clear" hidden>${icon('x')}</button></label>
				${prefs.produce ? `<button class="btn produce-btn" data-act="add-produce" title="Produce without a barcode">${icon('pepper')}</button>` : ''}
			</div>
			<div class="faint add-hint" id="add-hint"></div>
			<div class="suggest static" id="add-suggest"></div>
			<div class="stepper small">
				<div class="what"><div class="big" id="add-amount">1</div><div class="muted">Amount</div></div>
				<button class="round" data-act="add-step" data-n="-1">${icon('minus')}</button>
				<button class="round" data-act="add-step" data-n="1">${icon('plus')}</button>
			</div>
			<button class="btn primary block" data-act="add-go" disabled>${icon('plus')}Add</button>`);
		const q = $('#add-q', sheet);
		sheet._amount = 1;
		const draw = () =>
		{
			const raw = q.value.trim();
			const term = raw.toLowerCase();
			const exact = term ? S.data.rows.find((r) => r.p.name.toLowerCase() === term) : null;
			const hits = term ? B.rankProducts(term, S.data.rows.map((r) => r.p)) : [];
			sheet._exact = exact;
			$('[data-act="add-clear"]', sheet).hidden = !raw;
			$('#add-hint', sheet).textContent = exact ? 'A product: it comes off the list once it’s bought' : raw ? 'Goes on the list as a note' : '';
			$('#add-suggest', sheet).innerHTML = exact && hits.length === 1 ? '' : hits.map((p) =>
			{
				const r = S.data.rowsById.get(String(p.id));
				return `<button class="sugg" data-act="add-pick" data-name="${esc(p.name)}">${thumb(p, 64, 'sm')}<span>${B.mark(p.name, term)}<small class="${r && r.amount > 0 ? '' : 'red'}">${r && r.amount > 0 ? esc(amountText(r.amount, p.qu_id_stock)) + ' in stock' : 'Out of stock'}</small></span></button>`;
			}).join('');
			const go = $('[data-act="add-go"]', sheet);
			go.disabled = !raw;
			go.innerHTML = `${icon('plus')}${exact ? `Add ${sheet._amount} to list` : 'Add note'}`;
		};
		sheet._draw = draw;
		q.addEventListener('input', draw);
		q.addEventListener('keydown', (e) => { if (e.key === 'Enter') addGo(); });
		setTimeout(() => q.focus(), 50);
	}

	async function addGo()
	{
		const sheet = $('.sheet.open');
		const q = $('#add-q');
		if (!sheet || !q || !q.value.trim()) return;
		const amount = sheet._amount;
		if (sheet._exact)
		{
			closeSheet();
			return shopAddProduct(sheet._exact.p.id, amount);
		}
		const note = q.value.trim().slice(0, 200);
		closeSheet();
		try
		{
			await post('/objects/shopping_list', { product_id: null, note, amount: Math.max(0.1, Math.min(10000, amount)), shopping_list_id: listId(), done: 0 });
			toast(`Added "${note}" to the shopping list`);
			await loadShop();
			renderView();
			renderNav();
		}
		catch (e) { toast(e.message, { error: true }); }
	}

	B.views.shop = renderShop;

	Object.assign(actions, {
		'shop-done': (el) => shopToggleDone(el.dataset.id),
		'shop-del': (el) => shopDelete(el.dataset.id),
		'shop-add': () => openAddItem(),
		'shop-low': () => addLowStock(),
		'shop-clear': () => clearDone(),
		'shop-notes': () => editNotes(),
		'shop-add-product': (el) => shopAddProduct(el.dataset.id, el.dataset.amount),
		'p-shop': (el) => shopAddProduct(el.dataset.id, 1),
		'toggle-list': () => { S.ui.listOpen = !S.ui.listOpen; renderView(); },
		'toggle-low': () => { S.ui.lowOpen = !S.ui.lowOpen; renderView(); },
		'toggle-due': () => { S.ui.dueOpen = !S.ui.dueOpen; renderView(); },
		'add-pick': (el) => { const q = $('#add-q'); q.value = el.dataset.name; $('.sheet.open')._draw(); q.focus(); },
		'add-clear': () => { const q = $('#add-q'); q.value = ''; $('.sheet.open')._draw(); q.focus(); },
		'add-step': (el) => { const s = $('.sheet.open'); s._amount = Math.max(1, s._amount + parseInt(el.dataset.n, 10)); $('#add-amount').textContent = s._amount; s._draw(); },
		'add-go': () => addGo(),
		'add-produce': () => B.openProduce({ forList: true, onPick: (productId, count) => shopAddProduct(productId, count) })
	});

	document.addEventListener('change', (e) =>
	{
		if (e.target.dataset.actChange === 'list')
		{
			S.ui.listId = e.target.value;
			renderView();
			renderNav();
		}
	});

	Object.assign(B, { renderShop, shopAddProduct, addToList, openAddItem });
})(window.Basil);
