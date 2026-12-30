/* Basil Web: the rules for working offline, apart from storage and the network so they can be tested
 * (tests/offline-rules-test.js runs them with JavaScriptCore's jsc, or any JavaScript shell).
 *
 * A change made while the server can't be reached is kept as what Basil would have asked the server for,
 * and sent in the order it was made once it can be. Until then each one is laid over what Basil saved from
 * the server, so Stock, Shop, Plan and Chores look as the user left them. As Basil for Android
 * (OfflineChanges.kt), whose rules these follow:
 *  - Stock changes are amounts added or used, so they add up with other devices' instead of overwriting them.
 *  - A shopping list or meal edit keeps what the server had in each field when it was made; at sync, a field
 *    another device changed since keeps the other device's value, and Basil says so.
 *  - A chore done offline is refused at sync if the server shows it done since (by another device).
 *  - The server's answer decides what happens to a change: 2xx sent; 408, 429, 502-504 and 520-530 (a proxy
 *    answering for a server it can't reach) kept for later; anything else dropped and reported.
 * Loaded before offline.js; plain functions only. */
(function (root)
{
	'use strict';

	const num = (v) => { const n = parseFloat(v); return isNaN(n) ? 0 : n; };
	const truthy = (v) => v === true || (typeof v === 'number' && v !== 0) || /^(1|1\.0|true|yes|on)$/i.test(String(v == null ? '' : v).trim());
	const copy = (o) => Object.assign({}, o);
	const EPS = 1e-9;

	// What a queued change's stock entry, transaction or chore log row is called until the server gives it its own
	const OFFLINE_PREFIX = 'offline-';
	const offlineId = (changeId) => OFFLINE_PREFIX + changeId;
	const isOfflineId = (v) => String(v == null ? '' : v).startsWith(OFFLINE_PREFIX);
	const changeIdOf = (v) => (isOfflineId(v) ? String(v).slice(OFFLINE_PREFIX.length) : null);

	// Below zero, so it never matches a server's stock entry id
	function localEntryId(changeId)
	{
		let h = 0;
		const s = String(changeId);
		for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
		return -1 - (h & 0x3fffffff);
	}

	// ---------------------------------------------------------------- the queue

	/** The id for the next item put on the shopping list offline: below every one used so far. */
	function nextTempId(queue)
	{
		let min = 0;
		for (const c of queue) if (c.type === 'shopping_add' && c.tempId < min) min = c.tempId;
		return min - 1;
	}

	const addedAs = (queue, itemId) => (num(itemId) >= 0 ? null : queue.find((c) => c.type === 'shopping_add' && c.tempId == itemId) || null);
	const forItem = (c, itemId, ...types) => types.includes(c.type) && c.itemId == itemId;

	/**
	 * [queue] with [change] added. Changes to an item added offline change that item instead, so the server never
	 * hears of an id it didn't give; a later edit of the same thing joins the earlier one (each field keeping what
	 * the server had before the first edit of it), and a removal drops the edits before it.
	 */
	function enqueue(queue, change)
	{
		switch (change.type)
		{
			case 'shopping_edit':
			{
				const added = addedAs(queue, change.itemId);
				if (added)
				{
					const f = change.fields;
					const next = copy(added);
					if ('amount' in f) next.amount = num(f.amount);
					if ('note' in f) next.note = String(f.note || '').trim() || null;
					if ('product_group_id' in f) next.groupId = f.product_group_id;
					if ('shopping_location_id' in f) next.storeId = f.shopping_location_id;
					if ('done' in f) next.done = truthy(f.done);
					return queue.map((c) => (c === added ? next : c));
				}
				const earlier = queue.find((c) => forItem(c, change.itemId, 'shopping_edit'));
				const joined = earlier ? Object.assign(copy(change), {
					fields: Object.assign({}, earlier.fields, change.fields),
					base: Object.assign({}, change.base, earlier.base)
				}) : change;
				return queue.filter((c) => c !== earlier).concat(joined);
			}
			case 'shopping_tick':
			{
				if (num(change.itemId) < 0) return tickAdded(queue, change.itemId, change.done);
				// One per item: a second tap replaces the first but keeps what the server had; one that puts the item
				// back as the server has it cancels it
				const existing = queue.find((c) => forItem(c, change.itemId, 'shopping_tick'));
				const others = queue.filter((c) => c !== existing);
				const base = existing ? existing.baseDone : change.baseDone;
				return change.done === base ? others : others.concat(Object.assign(copy(change), { baseDone: base }));
			}
			case 'shopping_remove':
			{
				const added = addedAs(queue, change.itemId);
				if (added) return queue.filter((c) => c !== added);
				return queue.filter((c) => !forItem(c, change.itemId, 'shopping_edit', 'shopping_tick')).concat(change);
			}
			case 'shopping_clear_done':
			{
				// Ticked items that were only ever offline just go; the rest are cleared on the server
				const ids = change.itemIds.map(Number);
				const local = new Set(ids.filter((id) => id < 0));
				const real = ids.filter((id) => id >= 0);
				const kept = queue.filter((c) => !(c.type === 'shopping_add' && local.has(c.tempId))
					&& !(['shopping_edit', 'shopping_tick'].includes(c.type) && real.includes(Number(c.itemId))));
				return real.length ? kept.concat(Object.assign(copy(change), { itemIds: real })) : kept;
			}
			case 'meal_edit':
			{
				const earlier = [...queue].reverse().find((c) => c.type === 'meal_edit' && c.entryId == change.entryId);
				if (!earlier) return queue.concat(change);
				// A field's base is what the server had before the first edit of it
				return queue.filter((c) => c !== earlier).concat(Object.assign(copy(change), {
					fields: Object.assign({}, earlier.fields, change.fields),
					base: Object.assign({}, change.base, earlier.base)
				}));
			}
			case 'meal_delete':
				return queue.filter((c) => !(c.type === 'meal_edit' && c.entryId == change.entryId)).concat(change);
			default:
				return queue.concat(change);
		}
	}

	/** [queue] with the offline item [tempId] ticked ([done]) or not; unchanged if it's no longer there. */
	function tickAdded(queue, tempId, done)
	{
		return queue.map((c) => (c.type === 'shopping_add' && c.tempId == tempId ? Object.assign(copy(c), { done: !!done }) : c));
	}

	/** [queue] without the change [id] (a scan undone before it was sent); found says whether it was there. */
	function cancel(queue, id)
	{
		const kept = queue.filter((c) => c.id !== id);
		return { queue: kept, found: kept.length !== queue.length };
	}

	/**
	 * After a purchase made offline is sent: later changes that named its stock entry by its offline id
	 * (Open on the scan's card, say) name the one the server gave it.
	 */
	function renameEntry(queue, changeId, stockId)
	{
		const from = offlineId(changeId);
		return queue.map((c) =>
		{
			if (c.stockEntryId !== from) return c;
			const next = Object.assign(copy(c), { stockEntryId: stockId });
			if (next.body && next.body.stock_entry_id === from) next.body = Object.assign(copy(next.body), { stock_entry_id: stockId });
			return next;
		});
	}

	// ---------------------------------------------------------------- stock, laid over what was saved

	const soonest = (a, b) => (!a ? b || null : !b ? a : a < b ? a : b);
	const due = (e) => e.best_before_date || '9999';

	/**
	 * Takes [amount] of [productId] from stock entries as the server would: the one entry [stockEntryId] names,
	 * else (at [locationId], if given) opened ones first, then the soonest due. What a location doesn't have comes
	 * from the others, as the sync does when the server refuses the location. Returns the entries left and how much
	 * was taken.
	 */
	function taking(entries, productId, amount, locationId, stockEntryId)
	{
		const pick = (here) => entries.filter((e) => e.product_id == productId && num(e.amount) > EPS
			&& (stockEntryId == null || e.stock_id === stockEntryId) && (!here || locationId == null || stockEntryId != null || e.location_id == locationId))
			.sort((a, b) => (b.open == 1) - (a.open == 1) || due(a).localeCompare(due(b)));
		const taken = new Map();
		let left = amount;
		for (const order of [pick(true), pick(false)])
		{
			for (const e of order)
			{
				if (left <= EPS) break;
				const have = num(e.amount) - (taken.get(e) || 0);
				if (have <= EPS) continue;
				const take = Math.min(have, left);
				taken.set(e, (taken.get(e) || 0) + take);
				left -= take;
			}
		}
		const rest = [];
		for (const e of entries)
		{
			const t = taken.get(e);
			if (t == null) { rest.push(e); continue; }
			const after = num(e.amount) - t;
			if (after > EPS) rest.push(Object.assign(copy(e), { amount: after }));
		}
		return { entries: rest, taken: amount - Math.max(0, left) };
	}

	/** Marks [amount] of [productId]'s unopened stock opened, splitting an entry when only part of it is. */
	function opening(entries, productId, amount, stockEntryId, today)
	{
		const order = entries.filter((e) => e.product_id == productId && e.open != 1 && num(e.amount) > EPS && (stockEntryId == null || e.stock_id === stockEntryId))
			.sort((a, b) => due(a).localeCompare(due(b)));
		const opened = new Map();
		let left = amount;
		for (const e of order)
		{
			if (left <= EPS) break;
			const take = Math.min(num(e.amount), left);
			opened.set(e, take);
			left -= take;
		}
		const out = [];
		for (const e of entries)
		{
			const take = opened.get(e);
			if (take == null) { out.push(e); continue; }
			const rest = num(e.amount) - take;
			out.push(Object.assign(copy(e), { amount: take, open: 1, opened_date: today || e.opened_date || null }));
			if (rest > EPS) out.push(Object.assign(copy(e), { id: -1 - (Math.abs(num(e.id)) & 0x3fffffff), amount: rest }));
		}
		return { entries: out, opened: amount - Math.max(0, left) };
	}

	const isStock = (c) => c.type === 'stock_add' || c.type === 'stock_consume' || c.type === 'stock_open';

	/**
	 * Stock entries (grocy's /objects/stock rows) as the user left them: each queued purchase is an entry of its
	 * own (stock_id "offline-<change>"), and what was used or opened comes off the entries the server would take
	 * it from. [productOf] gives a product by id, for where a purchase goes by default.
	 */
	function overlayEntries(entries, queue, productOf, today)
	{
		let out = entries.slice();
		for (const c of queue)
		{
			if (c.type === 'stock_add')
			{
				const p = productOf ? productOf(c.productId) : null;
				out.push({
					id: localEntryId(c.id), product_id: c.productId, amount: c.amount, best_before_date: c.bestBeforeDate || null,
					purchased_date: c.purchasedDate || null, stock_id: offlineId(c.id), price: c.price == null ? null : c.price,
					open: 0, opened_date: null, location_id: c.locationId != null ? c.locationId : p ? p.location_id : null,
					shopping_location_id: null, note: null, _offline: true
				});
			}
			else if (c.type === 'stock_consume') out = taking(out, c.productId, c.amount, c.locationId, c.stockEntryId).entries;
			else if (c.type === 'stock_open') out = opening(out, c.productId, c.amount, c.stockEntryId, today).entries;
		}
		return out;
	}

	/**
	 * Grocy's /stock (a row per product in stock) as the user left it. [rawEntries] are the saved stock entries
	 * the queue is laid over to know how much each use really takes; without them a use takes its whole amount.
	 */
	function overlayStock(stock, rawEntries, queue, productOf, today)
	{
		const mine = queue.filter(isStock);
		if (!mine.length) return stock;
		const delta = new Map(), openedDelta = new Map(), dueOf = new Map();
		const add = (m, id, n) => m.set(String(id), (m.get(String(id)) || 0) + n);
		if (rawEntries)
		{
			const before = rawEntries;
			const after = overlayEntries(rawEntries, mine, productOf, today);
			const sums = (list, pick) => { const m = new Map(); for (const e of list) add(m, e.product_id, pick(e)); return m; };
			const b = sums(before, (e) => num(e.amount)), a = sums(after, (e) => num(e.amount));
			const bo = sums(before, (e) => (e.open == 1 ? num(e.amount) : 0)), ao = sums(after, (e) => (e.open == 1 ? num(e.amount) : 0));
			for (const c of mine)
			{
				const k = String(c.productId);
				delta.set(k, (a.get(k) || 0) - (b.get(k) || 0));
				openedDelta.set(k, (ao.get(k) || 0) - (bo.get(k) || 0));
			}
		}
		else
		{
			for (const c of mine)
			{
				if (c.type === 'stock_add') add(delta, c.productId, c.amount);
				else if (c.type === 'stock_consume') add(delta, c.productId, -c.amount);
				else add(openedDelta, c.productId, c.amount);
			}
		}
		for (const c of mine) if (c.type === 'stock_add') dueOf.set(String(c.productId), soonest(dueOf.get(String(c.productId)), c.bestBeforeDate));
		const moved = (v, d) => Math.max(0, num(v) + d);
		const seen = new Set();
		const out = stock.map((row) =>
		{
			const k = String(row.product_id);
			seen.add(k);
			if (!delta.has(k) && !openedDelta.has(k)) return row;
			const d = delta.get(k) || 0, o = openedDelta.get(k) || 0;
			const next = copy(row);
			next.amount = moved(row.amount, d);
			if ('amount_aggregated' in row) next.amount_aggregated = moved(row.amount_aggregated != null ? row.amount_aggregated : row.amount, d);
			next.amount_opened = Math.min(next.amount, moved(row.amount_opened, o));
			if ('amount_opened_aggregated' in row) next.amount_opened_aggregated = Math.min(next.amount_aggregated != null ? next.amount_aggregated : next.amount, moved(row.amount_opened_aggregated, o));
			if (dueOf.has(k)) next.best_before_date = soonest(row.best_before_date, dueOf.get(k));
			return next;
		});
		for (const [k, d] of delta)
		{
			if (seen.has(k) || d <= EPS) continue;
			const p = productOf ? productOf(k) : null;
			out.push({ product_id: isNaN(Number(k)) ? k : Number(k), amount: d, amount_aggregated: d, amount_opened: 0, amount_opened_aggregated: 0,
				best_before_date: dueOf.get(k) || null, is_aggregated_amount: 0, product: p || undefined });
		}
		return out.filter((row) => num(row.amount) > EPS || num(row.amount_aggregated) > EPS);
	}

	/**
	 * A product's details (grocy's /stock/products/{id}) as Basil can give them offline: what it saved of them, or
	 * what it knows of the product, with the amounts from the stock entries as the user left them.
	 */
	function productDetails(product, o)
	{
		o = o || {};
		const d = Object.assign({}, o.saved || {});
		d.product = Object.assign({}, (o.saved && o.saved.product) || {}, product);
		const p = d.product;
		const find = (list, id) => (list || []).find((x) => x.id == id) || null;
		if (o.entries)
		{
			const ents = o.entries.filter((e) => e.product_id == p.id);
			const amount = ents.reduce((s, e) => s + num(e.amount), 0);
			const opened = ents.reduce((s, e) => s + (e.open == 1 ? num(e.amount) : 0), 0);
			// A parent's own stock plus its children's: kept as the server last said, moved by what changed here
			const extra = o.saved && o.saved.stock_amount_aggregated != null ? num(o.saved.stock_amount_aggregated) - num(o.saved.stock_amount) : 0;
			d.stock_amount = amount;
			d.stock_amount_opened = opened;
			d.stock_amount_aggregated = amount + Math.max(0, extra);
			d.stock_amount_opened_aggregated = opened;
			d.next_due_date = ents.reduce((m, e) => soonest(m, e.best_before_date), null);
		}
		else if (o.stockRow)
		{
			d.stock_amount = num(o.stockRow.amount);
			d.stock_amount_opened = num(o.stockRow.amount_opened);
			d.stock_amount_aggregated = num(o.stockRow.amount_aggregated != null ? o.stockRow.amount_aggregated : o.stockRow.amount);
			d.stock_amount_opened_aggregated = num(o.stockRow.amount_opened_aggregated != null ? o.stockRow.amount_opened_aggregated : o.stockRow.amount_opened);
			d.next_due_date = o.stockRow.best_before_date || null;
		}
		else if (d.stock_amount == null)
		{
			d.stock_amount = d.stock_amount_opened = d.stock_amount_aggregated = d.stock_amount_opened_aggregated = 0;
		}
		if (!d.quantity_unit_stock) d.quantity_unit_stock = find(o.qus, p.qu_id_stock);
		if (!d.default_quantity_unit_purchase) d.default_quantity_unit_purchase = find(o.qus, p.qu_id_purchase || p.qu_id_stock);
		if (!d.default_quantity_unit_consume) d.default_quantity_unit_consume = find(o.qus, p.qu_id_consume || p.qu_id_stock);
		if (!d.location) d.location = find(o.locations, p.location_id);
		if (!d.default_location) d.default_location = d.location;
		if (!d.product_barcodes) d.product_barcodes = (o.barcodes || []).filter((b) => b.product_id == p.id);
		if (!('last_price' in d)) d.last_price = null;
		return d;
	}

	/**
	 * The saved barcode row for a scanned [code], or the product a Grocycode names: { productId, row, stockId }, or
	 * null when Basil never saw it. A UPC-A code reads as 12 digits but is often stored as its 13-digit EAN form
	 * (a leading 0), or the other way round, so the other form counts too.
	 */
	function findBarcode(code, barcodes, productOf)
	{
		code = String(code || '').trim();
		const g = /^grcy:p:(\d+)(?::(.+))?$/i.exec(code);
		if (g)
		{
			if (productOf && !productOf(g[1])) return null;
			return { productId: Number(g[1]), row: null, stockId: g[2] || null };
		}
		const forms = [code];
		if (/^\d{12}$/.test(code)) forms.push('0' + code);
		if (/^0\d{12}$/.test(code)) forms.push(code.slice(1));
		for (const f of forms)
		{
			const row = (barcodes || []).find((b) => String(b.barcode || '').trim() === f);
			if (row && (!productOf || productOf(row.product_id))) return { productId: Number(row.product_id), row, stockId: null };
		}
		return null;
	}

	// ---------------------------------------------------------------- the shopping list, the plan, chores

	/**
	 * The list with [add] on it: a product already on that list (and not ticked) gets the amount added, as the
	 * server does; anything else is a new row with the add's temporary id.
	 */
	function adding(rows, add)
	{
		const same = add.productId != null && !add.done
			? rows.find((r) => r.product_id == add.productId && (r.shopping_list_id || 1) == add.listId && r.done != 1) : null;
		if (same) return rows.map((r) => (r === same ? Object.assign(copy(r), { amount: num(r.amount) + num(add.amount) }) : r));
		return rows.concat({
			id: add.tempId, product_id: add.productId == null ? null : add.productId, note: add.note || null, amount: add.amount,
			shopping_list_id: add.listId, done: add.done ? 1 : 0, product_group_id: add.groupId == null ? null : add.groupId,
			shopping_location_id: add.storeId == null ? null : add.storeId, qu_id: add.quId == null ? null : add.quId, _offline: true
		});
	}

	/** Grocy's shopping list rows as the user left them. */
	function overlayShopping(rows, queue)
	{
		let out = rows;
		for (const c of queue)
		{
			switch (c.type)
			{
				case 'shopping_add': out = adding(out, c); break;
				case 'shopping_edit': out = out.map((r) => (r.id == c.itemId ? Object.assign(copy(r), c.fields) : r)); break;
				case 'shopping_tick': out = out.map((r) => (r.id == c.itemId ? Object.assign(copy(r), { done: c.done ? 1 : 0 }) : r)); break;
				case 'shopping_remove': out = out.filter((r) => r.id != c.itemId); break;
				case 'shopping_clear_done': out = out.filter((r) => !c.itemIds.some((id) => id == r.id)); break;
				default: break;
			}
		}
		return out;
	}

	/** Meal plan rows as the user left them: queued edits and deletions laid over. */
	function overlayMeals(rows, queue)
	{
		let out = rows;
		for (const c of queue)
		{
			if (c.type === 'meal_edit') out = out.map((r) => (r.id == c.entryId ? Object.assign(copy(r), c.fields) : r));
			else if (c.type === 'meal_delete') out = out.filter((r) => r.id != c.entryId);
		}
		return out;
	}

	/** Grocy's /chores rows with each chore done offline marked waiting (_waiting), and its time done moved. */
	function overlayChores(rows, queue)
	{
		const done = new Map();
		for (const c of queue) if (c.type === 'chore_done') done.set(String(c.choreId), c);
		if (!done.size) return rows;
		return rows.map((r) =>
		{
			const c = done.get(String(r.chore_id));
			if (!c) return r;
			return Object.assign(copy(r), { _waiting: true, _skipped: !!c.skipped, last_tracked_time: c.skipped ? r.last_tracked_time : c.trackedTime || r.last_tracked_time });
		});
	}

	// ---------------------------------------------------------------- at sync: did another device change it?

	// The server sends some numbers as strings ("2", "2.0") and nothing as null or "": compared as it means them
	function sameValue(a, b)
	{
		const text = (v) => (v == null ? null : String(v).trim() || null);
		const x = text(a), y = text(b);
		if (x == null || y == null) return x === y;
		const nx = Number(x), ny = Number(y);
		if (!isNaN(nx) && !isNaN(ny)) return Math.abs(nx - ny) < 1e-6;
		return x === y;
	}

	/**
	 * Which of an edit's fields can go, given the row on the server now ([serverRow]; null: deleted there). A field
	 * another device changed since the edit (it no longer has the edit's base, nor the edit's value) keeps the other
	 * device's value. Returns { send, kept } (the fields to send, and the names of those left as they are), or null
	 * when the row is gone. A field with no base (Basil hadn't saved the row) goes.
	 */
	function editFields(edit, serverRow)
	{
		if (!serverRow) return null;
		const send = {}, kept = [];
		const base = edit.base || {};
		for (const [name, value] of Object.entries(edit.fields))
		{
			const now = serverRow[name];
			if (!(name in base) || sameValue(now, base[name])) send[name] = value;
			else if (sameValue(now, value)) continue;
			else kept.push(name);
		}
		return { send, kept };
	}

	/** Why a chore done offline can't go (done on another device since), or null when it can. Compared to the minute. */
	function choreConflict(change, serverLastTracked)
	{
		const norm = (t) => (t ? String(t).replace('T', ' ').slice(0, 16) : '') || null;
		return norm(serverLastTracked) !== norm(change.baseLastTracked) ? 'it was already done on another device meanwhile' : null;
	}

	/**
	 * What to do with a queued tick, given the server's row now: 'gone' (deleted there: nothing to land on),
	 * 'already' (the server shows the same tick: ticked on another device too) or 'send'.
	 */
	function tickDecision(tick, serverRow)
	{
		if (!serverRow) return 'gone';
		return (serverRow.done == 1 || serverRow.done === true) === !!tick.done ? 'already' : 'send';
	}

	/**
	 * What a server's answer means for a queued change: 'sent', 'retry' (a timeout, too many requests, or a proxy
	 * answering for a server it can't reach: try again later, and stop for now) or 'refused' (the server's own answer
	 * to this change; trying again won't change it, so it doesn't hold up the ones behind it).
	 */
	function answerFor(status)
	{
		if (status >= 200 && status <= 299) return 'sent';
		if (status === 0 || status === 408 || status === 429 || (status >= 502 && status <= 504) || (status >= 520 && status <= 530)) return 'retry';
		return 'refused';
	}

	// ---------------------------------------------------------------- what can be kept, and what can be queued

	/**
	 * Whether a read's answer may be saved for offline use. Not API keys, which are secrets; not reads that do
	 * something (a barcode looked up and added, a label printed).
	 */
	function keeps(path)
	{
		return !/^\/admin\/(api-keys|login|logout)/.test(path) && !/external-lookup|printlabel|\/basil\/(barcode-)?lookup/.test(path);
	}

	// What an action that needs the server is called in "Offline · X needs a connection"
	const NEEDS = [
		[/^\/stock\/transactions\/|^\/stock\/bookings\/|^\/chores\/executions\//, 'Undo'],
		[/^\/files\/|\/picture|photo/, 'A photo'],
		[/printlabel/, 'Printing a label'],
		[/^\/stock\/entry\//, 'Changing a stock entry'],
		[/^\/stock\/products\/[^/]+\/transfer|^\/stock\/products\/by-barcode\/[^/]+\/transfer/, 'Moving stock'],
		[/^\/stock\/products\/[^/]+\/inventory/, 'Setting an amount'],
		[/^\/objects\/product_barcodes/, 'Changing a barcode'],
		[/^\/objects\/products|^\/userfields\/products|^\/basil\/products/, 'Changing a product'],
		[/^\/objects\/shopping_lists|^\/stock\/shoppinglist\/clear/, 'Changing the shopping list'],
		[/^\/stock\/shoppinglist|^\/objects\/shopping_list/, 'Changing the shopping list'],
		[/^\/objects\/meal_plan|^\/userfields\/meal_plan|^\/basil\/school-meals/, 'Changing the meal plan'],
		[/^\/objects\/recipes|^\/recipes\/|^\/basil\/recipes/, 'Changing a recipe'],
		[/^\/objects\/chores|^\/chores\//, 'Changing a chore'],
		[/^\/objects\/user(objects|entities|fields)|^\/userfields\/|^\/basil\/(items|userfields)/, 'Changing a custom list'],
		[/^\/objects\/(locations|product_groups|quantity_unit|shopping_locations|meal_plan_sections)/, 'Changing settings'],
		[/^\/basil\/me|^\/user\/settings|^\/admin\//, 'Changing settings'],
		[/gemini|^\/basil\/ai/, 'AI']
	];
	function needsLabel(method, path)
	{
		const hit = NEEDS.find(([re]) => re.test(path));
		return hit ? hit[1] : 'This';
	}

	const name = (ctx, fn, id, fallback) => (ctx && ctx[fn] && ctx[fn](id)) || fallback;
	const amountText = (n) => (Math.abs(n % 1) < EPS ? String(Math.round(n)) : String(Math.round(n * 100) / 100));
	const decodeSegment = (s) => { try { return decodeURIComponent(s); } catch (e) { return s; } };

	/**
	 * A write as a queued change, if it's one Basil can do offline: { change, reply } with the answer the page gets
	 * meanwhile (made to look like the server's), or { cancel, reply } for an Undo of something still queued, or
	 * null when it needs the server. [local] marks a write naming something that so far exists only offline: it
	 * always goes through the queue. [ctx] holds what Basil saved: id(), now() and today() (Grocy's
	 * "yyyy-MM-dd HH:mm:ss" and "yyyy-MM-dd"), queue, product(id), productName(id), barcode(code) (as findBarcode),
	 * shoppingRow(id) and mealRow(id) (the server's rows as last saved), shownShopping() (the list as shown),
	 * choreRow(choreId), choreName(id), mealName(id).
	 */
	function parseWrite(method, path, body, ctx)
	{
		body = body || {};
		const p = path.split('?')[0];
		let m;
		if (method === 'POST' && (m = /^\/(stock\/transactions|chores\/executions)\/([^/]+)\/undo$/.exec(p)))
		{
			const id = changeIdOf(decodeSegment(m[2]));
			return id ? { cancel: id, reply: null } : null;
		}
		if (method === 'POST' && (m = /^\/stock\/products\/(?:(\d+)|by-barcode\/([^/]+))\/(add|consume|open)$/.exec(p)))
		{
			let productId = m[1] ? Number(m[1]) : null;
			let stockEntryId = body.stock_entry_id || null;
			if (m[2])
			{
				const found = ctx.barcode(decodeSegment(m[2]));
				if (!found) return null;
				productId = found.productId;
				if (found.stockId && !stockEntryId) stockEntryId = found.stockId;
			}
			const id = ctx.id();
			const pname = name(ctx, 'productName', productId, 'a product');
			const amount = num(body.amount) || 1;
			const count = amountText(amount);
			const kind = m[3];
			const out = Object.assign({}, body);
			if (stockEntryId) out.stock_entry_id = stockEntryId;
			let change;
			if (kind === 'add')
			{
				// Bought today, not on the day it reaches the server
				if (!out.purchased_date) out.purchased_date = ctx.today();
				change = { type: 'stock_add', label: `Buying ${count} ${pname}`, productId, amount, locationId: body.location_id == null ? null : Number(body.location_id),
					bestBeforeDate: body.best_before_date || null, purchasedDate: out.purchased_date, price: body.price == null ? null : num(body.price) };
			}
			else if (kind === 'consume')
			{
				change = { type: 'stock_consume', label: `${truthy(body.spoiled) ? 'Throwing out' : 'Using'} ${count} ${pname}`, productId, amount,
					locationId: body.location_id == null ? null : Number(body.location_id), spoiled: truthy(body.spoiled), stockEntryId };
			}
			else change = { type: 'stock_open', label: `Opening ${count} ${pname}`, productId, amount, stockEntryId };
			Object.assign(change, { id, at: Date.now(), path: `/stock/products/${productId}/${kind}`, body: out });
			const entry = kind === 'add' ? offlineId(id) : stockEntryId;
			const row = { id: localEntryId(id), transaction_id: offlineId(id), stock_id: entry, product_id: productId, amount,
				location_id: change.locationId != null ? change.locationId : (ctx.product(productId) || {}).location_id || null,
				transaction_type: kind === 'add' ? 'purchase' : kind === 'consume' ? 'consume' : 'product-opened', _offline: true };
			return { change, reply: [row], local: isOfflineId(stockEntryId) };
		}
		if (method === 'POST' && (p === '/stock/shoppinglist/add-product' || p === '/objects/shopping_list'))
		{
			const viaProduct = p === '/stock/shoppinglist/add-product';
			const productId = body.product_id == null || body.product_id === '' ? null : Number(body.product_id);
			const note = String(body.note || '').trim() || null;
			if (productId == null && !note) return null;
			const tempId = nextTempId(ctx.queue);
			const what = productId != null ? name(ctx, 'productName', productId, 'a product') : `“${note}”`;
			const change = {
				id: ctx.id(), at: Date.now(), type: 'shopping_add', label: `Adding ${what} to the shopping list`, tempId, productId, note,
				amount: num(viaProduct ? body.product_amount : body.amount) || 1, listId: Number(viaProduct ? body.list_id || 1 : body.shopping_list_id || 1),
				done: truthy(body.done), groupId: body.product_group_id == null || body.product_group_id === '' ? null : Number(body.product_group_id),
				storeId: body.shopping_location_id == null || body.shopping_location_id === '' ? null : Number(body.shopping_location_id),
				quId: body.qu_id == null || body.qu_id === '' ? null : Number(body.qu_id), viaProduct
			};
			return { change, reply: viaProduct ? null : { created_object_id: tempId } };
		}
		if ((m = /^\/objects\/shopping_list\/(-?\d+)$/.exec(p)) && (method === 'PUT' || method === 'DELETE'))
		{
			const itemId = Number(m[1]);
			const server = itemId >= 0 ? ctx.shoppingRow(itemId) : null;
			const shown = (ctx.shownShopping() || []).find((r) => r.id == itemId) || server || {};
			const what = shown.product_id ? name(ctx, 'productName', shown.product_id, 'an item') : shown.note ? `“${shown.note}”` : 'an item';
			const base = { id: ctx.id(), at: Date.now(), itemId };
			if (method === 'DELETE') return { change: Object.assign(base, { type: 'shopping_remove', label: `Removing ${what} from the shopping list` }), reply: null, local: itemId < 0 };
			const keys = Object.keys(body);
			if (keys.length === 1 && keys[0] === 'done')
			{
				return { change: Object.assign(base, { type: 'shopping_tick', label: `${truthy(body.done) ? 'Ticking' : 'Unticking'} ${what}`, done: truthy(body.done),
					baseDone: server ? truthy(server.done) : null }), reply: null, local: itemId < 0 };
			}
			const fields = {}, before = {};
			for (const k of keys)
			{
				if (k === 'id' || k === 'row_created_timestamp' || k === 'userfields') continue;
				fields[k] = body[k];
				if (server && k in server) before[k] = server[k];
			}
			return { change: Object.assign(base, { type: 'shopping_edit', label: `Changing ${what} on the shopping list`, fields, base: before }), reply: null, local: itemId < 0 };
		}
		if (method === 'POST' && p === '/stock/shoppinglist/clear' && truthy(body.done_only))
		{
			const listId = Number(body.list_id || 1);
			const itemIds = (ctx.shownShopping() || []).filter((r) => (r.shopping_list_id || 1) == listId && r.done == 1).map((r) => Number(r.id));
			return { change: { id: ctx.id(), at: Date.now(), type: 'shopping_clear_done', label: 'Clearing the ticked items', itemIds }, reply: null };
		}
		if ((m = /^\/objects\/meal_plan\/(\d+)$/.exec(p)) && (method === 'PUT' || method === 'DELETE'))
		{
			const entryId = Number(m[1]);
			const what = name(ctx, 'mealName', entryId, 'a meal');
			if (method === 'DELETE') return { change: { id: ctx.id(), at: Date.now(), type: 'meal_delete', label: `Deleting ${what} from the plan`, entryId }, reply: null };
			const server = ctx.mealRow(entryId);
			const fields = {}, before = {};
			for (const k of Object.keys(body))
			{
				fields[k] = body[k];
				if (server && k in server) before[k] = server[k];
			}
			const verb = 'done' in fields && Object.keys(fields).length === 1 ? (truthy(fields.done) ? 'Marking %s done' : 'Marking %s not done')
				: 'note' in fields ? 'Changing the note of %s' : 'day' in fields ? 'Moving %s' : 'Changing %s';
			return { change: { id: ctx.id(), at: Date.now(), type: 'meal_edit', label: verb.replace('%s', what), entryId, fields, base: before }, reply: null };
		}
		if (method === 'POST' && (m = /^\/chores\/(\d+)\/execute$/.exec(p)))
		{
			const choreId = Number(m[1]);
			const id = ctx.id();
			const row = ctx.choreRow(choreId);
			const skipped = truthy(body.skipped);
			const out = Object.assign({}, body, { tracked_time: body.tracked_time || ctx.now() });
			const change = { id, at: Date.now(), type: 'chore_done', label: `${skipped ? 'Skipping' : 'Marking done'} ${name(ctx, 'choreName', choreId, 'a chore')}`,
				choreId, trackedTime: out.tracked_time, skipped, baseLastTracked: row ? row.last_tracked_time || null : null, body: out };
			return { change, reply: { id: offlineId(id), chore_id: choreId, tracked_time: out.tracked_time, _offline: true } };
		}
		return null;
	}

	root.BasilOfflineRules = {
		OFFLINE_PREFIX, offlineId, isOfflineId, changeIdOf, localEntryId, nextTempId, enqueue, tickAdded, cancel, renameEntry,
		taking, opening, overlayEntries, overlayStock, productDetails, findBarcode, overlayShopping, overlayMeals, overlayChores,
		sameValue, editFields, choreConflict, tickDecision, answerFor, keeps, needsLabel, parseWrite, truthy
	};
})(typeof window !== 'undefined' ? window : this);
