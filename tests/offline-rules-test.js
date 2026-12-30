/* Tests for basil/www/offline-rules.js, for any plain JavaScript shell. On a Mac, with no node:
 *   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc basil/www/offline-rules.js tests/offline-rules-test.js
 * Prints each failure and a summary; the last line says PASS or FAIL. */
(function ()
{
	'use strict';
	const R = globalThis.BasilOfflineRules;
	const out = typeof print === 'function' ? print : console.log;
	let passed = 0, failed = 0;
	const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
	function eq(name, got, want)
	{
		if (same(got, want)) passed++;
		else { failed++; out(`FAIL ${name}\n  got:  ${JSON.stringify(got)}\n  want: ${JSON.stringify(want)}`); }
	}
	const ok = (name, cond) => eq(name, !!cond, true);

	let n = 0;
	const ids = () => 'c' + (++n);
	const products = { 1: { id: 1, name: 'Milk', location_id: 10 }, 2: { id: 2, name: 'Eggs', location_id: 20 } };
	const ctx = (queue, extra) => Object.assign({
		id: ids, now: () => '2026-12-29 10:00:00', today: () => '2026-12-29', queue: queue || [],
		product: (id) => products[id] || null, productName: (id) => (products[id] || {}).name,
		barcode: (code) => R.findBarcode(code, [{ id: 5, product_id: 1, barcode: '0012345678905', amount: 6 }], (id) => products[id]),
		shoppingRow: (id) => ({ 7: { id: 7, product_id: 1, amount: 2, note: 'skim', done: 0 } })[id] || null,
		shownShopping: () => [{ id: 7, product_id: 1, amount: 2, done: 1, shopping_list_id: 1 }, { id: 8, note: 'bread', done: 0, shopping_list_id: 1 }, { id: -1, note: 'jam', done: 1, shopping_list_id: 1 }],
		mealRow: (id) => ({ 3: { id: 3, day: '2026-12-29', section_id: 1, note: 'tacos', done: 0 } })[id] || null,
		mealName: () => 'Tacos', choreRow: (id) => (id == 4 ? { chore_id: 4, last_tracked_time: '2026-12-20 08:00:00' } : null), choreName: () => 'Water plants'
	}, extra || {});

	// ---------------------------------------------------------------- answers
	eq('answer 200', R.answerFor(200), 'sent');
	eq('answer 204', R.answerFor(204), 'sent');
	['408', '429', '502', '503', '504', '520', '530', '0'].forEach((s) => eq('answer retry ' + s, R.answerFor(+s), 'retry'));
	['400', '401', '403', '404', '409', '500', '501', '505', '531'].forEach((s) => eq('answer refused ' + s, R.answerFor(+s), 'refused'));

	// ---------------------------------------------------------------- what's kept
	ok('keeps stock', R.keeps('/stock'));
	ok('keeps system info (web needs it to open offline)', R.keeps('/system/info'));
	ok('no api keys', !R.keeps('/admin/api-keys'));
	ok('no external lookup', !R.keeps('/stock/barcodes/external-lookup/123?add=true'));
	ok('no print', !R.keeps('/stock/entry/4/printlabel'));
	eq('needs label: recipe', R.needsLabel('PUT', '/objects/recipes/3'), 'Changing a recipe');
	eq('needs label: photo', R.needsLabel('PUT', '/files/productpictures/x'), 'A photo');
	eq('needs label: unknown', R.needsLabel('POST', '/whatever'), 'This');

	// ---------------------------------------------------------------- barcodes
	const codes = [{ id: 1, product_id: 1, barcode: '0012345678905' }, { id: 2, product_id: 2, barcode: '4011' }];
	eq('barcode exact', R.findBarcode('4011', codes).productId, 2);
	eq('barcode UPC-A to EAN', R.findBarcode('012345678905', codes).productId, 1);
	eq('barcode unknown', R.findBarcode('999', codes), null);
	eq('grocycode', R.findBarcode('grcy:p:2', codes, (id) => products[id]), { productId: 2, row: null, stockId: null });
	eq('grocycode entry', R.findBarcode('grcy:p:1:abc', codes, (id) => products[id]).stockId, 'abc');
	eq('grocycode unknown product', R.findBarcode('grcy:p:99', codes, (id) => products[id]), null);

	// ---------------------------------------------------------------- stock writes
	let w = R.parseWrite('POST', '/stock/products/1/add', { amount: 2, best_before_date: '2027-01-05', transaction_type: 'purchase', location_id: 10 }, ctx());
	eq('add type', w.change.type, 'stock_add');
	eq('add purchased today', w.change.body.purchased_date, '2026-12-29');
	eq('add label', w.change.label, 'Buying 2 Milk');
	eq('add reply transaction', w.reply[0].transaction_id, 'offline-' + w.change.id);
	eq('add reply stock id', w.reply[0].stock_id, 'offline-' + w.change.id);
	w = R.parseWrite('POST', '/stock/products/by-barcode/grcy%3Ap%3A1%3Aent9/consume', { amount: 1, spoiled: true }, ctx());
	eq('consume by grocycode', [w.change.productId, w.change.stockEntryId, w.change.spoiled, w.change.path], [1, 'ent9', true, '/stock/products/1/consume']);
	eq('consume label', w.change.label, 'Throwing out 1 Milk');
	eq('unknown barcode not queued', R.parseWrite('POST', '/stock/products/by-barcode/777/consume', { amount: 1 }, ctx()), null);
	eq('undo of queued', R.parseWrite('POST', '/stock/transactions/offline-abc/undo', {}, ctx()), { cancel: 'abc', reply: null });
	eq('undo of a real one', R.parseWrite('POST', '/stock/transactions/12/undo', {}, ctx()), null);
	eq('chore undo of queued', R.parseWrite('POST', '/chores/executions/offline-xy/undo', {}, ctx()).cancel, 'xy');
	eq('product edit needs server', R.parseWrite('PUT', '/objects/products/1', { name: 'x' }, ctx()), null);
	ok('consume of an offline entry is local', R.parseWrite('POST', '/stock/products/1/consume', { amount: 1, stock_entry_id: 'offline-c1' }, ctx()).local);

	// ---------------------------------------------------------------- stock overlay
	const entries = [
		{ id: 1, product_id: 1, amount: 2, location_id: 10, open: 0, best_before_date: '2027-01-10', stock_id: 'a' },
		{ id: 2, product_id: 1, amount: 1, location_id: 10, open: 1, best_before_date: '2027-01-20', stock_id: 'b' },
		{ id: 3, product_id: 1, amount: 3, location_id: 11, open: 0, best_before_date: '2027-01-01', stock_id: 'c' }
	];
	let t = R.taking(entries, 1, 2, 10, null);
	eq('consume opened first, then soonest at the location', t.entries.map((e) => [e.stock_id, e.amount]), [['a', 1], ['c', 3]]);
	eq('consume taken', t.taken, 2);
	t = R.taking(entries, 1, 5, 10, null);
	eq('consume more than the location has takes from others', t.entries.map((e) => [e.stock_id, e.amount]), [['c', 1]]);
	t = R.taking(entries, 1, 1, null, 'c');
	eq('consume one entry', t.entries.map((e) => [e.stock_id, e.amount]), [['a', 2], ['b', 1], ['c', 2]]);
	t = R.taking(entries, 1, 10, null, null);
	eq('consume caps at what there is', [t.entries.length, t.taken], [0, 6]);
	const op = R.opening(entries, 1, 1, null, '2026-12-29');
	eq('open splits the soonest sealed', op.entries.filter((e) => e.stock_id === 'c').map((e) => [e.amount, e.open]), [[1, 1], [2, 0]]);
	const q1 = [
		{ id: 'x1', type: 'stock_add', productId: 2, amount: 4, locationId: null, bestBeforeDate: '2027-02-01', purchasedDate: '2026-12-29' },
		{ id: 'x2', type: 'stock_consume', productId: 1, amount: 2, locationId: 10 }
	];
	const ov = R.overlayEntries(entries, q1, (id) => products[id], '2026-12-29');
	eq('overlay add entry', ov.filter((e) => e.product_id == 2).map((e) => [e.amount, e.location_id, e.stock_id]), [[4, 20, 'offline-x1']]);
	ok('overlay add id below zero', ov.find((e) => e.product_id == 2).id < 0);
	eq('overlay consume', ov.filter((e) => e.product_id == 1).reduce((s, e) => s + e.amount, 0), 4);
	const stock = [{ product_id: 1, amount: 6, amount_aggregated: 6, amount_opened: 1, amount_opened_aggregated: 1, best_before_date: '2027-01-01' }];
	const st = R.overlayStock(stock, entries, q1, (id) => products[id], '2026-12-29');
	eq('stock overlay amounts', st.map((r) => [r.product_id, r.amount, r.amount_opened]), [[1, 4, 0], [2, 4, 0]]);
	eq('stock overlay without entries', R.overlayStock(stock, null, q1, (id) => products[id]).map((r) => [r.product_id, r.amount]), [[1, 4], [2, 4]]);
	eq('stock overlay untouched queue', R.overlayStock(stock, entries, [], null), stock);
	const det = R.productDetails(products[1], { entries: ov, qus: [{ id: 3, name: 'Bottle' }], locations: [{ id: 10, name: 'Fridge' }] });
	eq('details amounts', [det.stock_amount, det.stock_amount_opened, det.location.name], [4, 0, 'Fridge']);
	const renamed = R.renameEntry([{ id: 'y', type: 'stock_open', stockEntryId: 'offline-x1', body: { amount: 1, stock_entry_id: 'offline-x1' } }], 'x1', 'real9');
	eq('purchase sent: later changes name its real entry', [renamed[0].stockEntryId, renamed[0].body.stock_entry_id], ['real9', 'real9']);

	// ---------------------------------------------------------------- shopping
	let q = [];
	w = R.parseWrite('POST', '/objects/shopping_list', { product_id: null, note: 'jam', amount: 1, shopping_list_id: 1, done: 0 }, ctx(q));
	eq('note add temp id', [w.change.tempId, w.reply.created_object_id], [-1, -1]);
	q = R.enqueue(q, w.change);
	w = R.parseWrite('POST', '/stock/shoppinglist/add-product', { product_id: 1, list_id: 1, product_amount: 2 }, ctx(q));
	eq('next temp id', w.change.tempId, -2);
	q = R.enqueue(q, w.change);
	q = R.enqueue(q, R.parseWrite('PUT', '/objects/shopping_list/-1', { amount: 3, note: 'strawberry jam' }, ctx(q)).change);
	eq('edit of an offline item changes the add', [q.length, q[0].amount, q[0].note], [2, 3, 'strawberry jam']);
	q = R.enqueue(q, R.parseWrite('PUT', '/objects/shopping_list/-1', { done: 1 }, ctx(q)).change);
	eq('tick of an offline item', q[0].done, true);
	q = R.enqueue(q, R.parseWrite('DELETE', '/objects/shopping_list/-2', null, ctx(q)).change);
	eq('removing an offline item drops its add', q.map((c) => c.tempId), [-1]);
	// Ticks: a second tap that puts it back cancels
	let tq = R.enqueue([], R.parseWrite('PUT', '/objects/shopping_list/7', { done: 1 }, ctx()).change);
	eq('tick base', [tq[0].done, tq[0].baseDone], [true, false]);
	tq = R.enqueue(tq, R.parseWrite('PUT', '/objects/shopping_list/7', { done: 0 }, ctx()).change);
	eq('tick and untick cancel', tq, []);
	// Edits keep the server's first values
	let eqq = R.enqueue([], R.parseWrite('PUT', '/objects/shopping_list/7', { amount: 3, note: 'skim' }, ctx()).change);
	eq('edit base', eqq[0].base, { amount: 2, note: 'skim' });
	const second = R.parseWrite('PUT', '/objects/shopping_list/7', { amount: 5, note: 'whole' }, ctx()).change;
	second.base = { amount: 3, note: 'skim' };
	eqq = R.enqueue(eqq, second);
	eq('second edit joins, first base stays', [eqq.length, eqq[0].fields, eqq[0].base], [1, { amount: 5, note: 'whole' }, { amount: 2, note: 'skim' }]);
	eqq = R.enqueue(eqq, R.parseWrite('DELETE', '/objects/shopping_list/7', null, ctx()).change);
	eq('removal drops the edits', eqq.map((c) => c.type), ['shopping_remove']);
	// Clear ticked: offline items just go
	let cq = R.enqueue([], { id: 'a1', type: 'shopping_add', tempId: -1, note: 'jam', amount: 1, listId: 1, done: true });
	cq = R.enqueue(cq, R.parseWrite('POST', '/stock/shoppinglist/clear', { list_id: 1, done_only: true }, ctx(cq)).change);
	eq('clear ticked', cq.map((c) => [c.type, c.itemIds]), [['shopping_clear_done', [7]]]);
	// The list as shown
	const rows = [{ id: 7, product_id: 1, amount: 2, shopping_list_id: 1, done: 0 }, { id: 8, note: 'bread', amount: 1, shopping_list_id: 1, done: 0 }];
	const sq = [
		{ type: 'shopping_add', tempId: -1, productId: 1, amount: 1, listId: 1, done: false },
		{ type: 'shopping_add', tempId: -2, note: 'jam', amount: 1, listId: 1, done: false },
		{ type: 'shopping_tick', itemId: 8, done: true },
		{ type: 'shopping_edit', itemId: 7, fields: { note: 'skim' } }
	];
	eq('shopping overlay', R.overlayShopping(rows, sq).map((r) => [r.id, r.amount, r.done, r.note || null]), [[7, 3, 0, 'skim'], [8, 1, 1, 'bread'], [-2, 1, 0, 'jam']]);
	eq('shopping overlay remove + clear', R.overlayShopping(rows, [{ type: 'shopping_remove', itemId: 7 }, { type: 'shopping_clear_done', itemIds: [8] }]), []);

	// ---------------------------------------------------------------- conflicts
	const edit = { fields: { amount: 3, note: 'whole' }, base: { amount: 2, note: 'skim' } };
	eq('no change elsewhere: all go', R.editFields(edit, { amount: '2.0', note: 'skim' }), { send: { amount: 3, note: 'whole' }, kept: [] });
	eq('note changed elsewhere: kept', R.editFields(edit, { amount: 2, note: 'oat' }), { send: { amount: 3 }, kept: ['note'] });
	eq('already the same elsewhere: nothing', R.editFields(edit, { amount: 3, note: 'whole' }), { send: {}, kept: [] });
	eq('gone elsewhere', R.editFields(edit, null), null);
	eq('no base: goes', R.editFields({ fields: { done: 1 }, base: {} }, { done: 0 }), { send: { done: 1 }, kept: [] });
	eq('null and empty are the same', R.sameValue(null, ''), true);
	eq('tick gone', R.tickDecision({ done: true }, null), 'gone');
	eq('tick already', R.tickDecision({ done: true }, { done: '1' }), 'already');
	eq('tick send', R.tickDecision({ done: true }, { done: 0 }), 'send');
	eq('chore not done elsewhere', R.choreConflict({ baseLastTracked: '2026-12-20 08:00:00' }, '2026-12-20T08:00:59'), null);
	ok('chore done elsewhere', R.choreConflict({ baseLastTracked: '2026-12-20 08:00:00' }, '2026-12-28 19:00:00'));
	ok('chore first time done elsewhere', R.choreConflict({ baseLastTracked: null }, '2026-12-28 19:00:00'));

	// ---------------------------------------------------------------- the plan
	let mq = R.enqueue([], R.parseWrite('PUT', '/objects/meal_plan/3', { done: 1 }, ctx()).change);
	eq('meal edit base', [mq[0].base, mq[0].label], [{ done: 0 }, 'Marking Tacos done']);
	const move = R.parseWrite('PUT', '/objects/meal_plan/3', { day: '2026-12-30', section_id: 2 }, ctx()).change;
	move.base = { day: '2026-12-29', section_id: 1, done: 1 };
	mq = R.enqueue(mq, move);
	eq('meal edits join', [mq.length, mq[0].fields, mq[0].base], [1, { done: 1, day: '2026-12-30', section_id: 2 }, { day: '2026-12-29', section_id: 1, done: 0 }]);
	eq('meal overlay', R.overlayMeals([{ id: 3, day: '2026-12-29', done: 0 }, { id: 4 }], mq), [{ id: 3, day: '2026-12-30', done: 1, section_id: 2 }, { id: 4 }]);
	mq = R.enqueue(mq, R.parseWrite('DELETE', '/objects/meal_plan/3', null, ctx()).change);
	eq('meal delete drops edits', mq.map((c) => c.type), ['meal_delete']);
	eq('moved meal: the day kept elsewhere', R.editFields({ fields: { day: '2026-12-30' }, base: { day: '2026-12-29' } }, { day: '2026-12-31' }), { send: {}, kept: ['day'] });

	// ---------------------------------------------------------------- chores
	w = R.parseWrite('POST', '/chores/4/execute', {}, ctx());
	eq('chore done', [w.change.type, w.change.trackedTime, w.change.baseLastTracked, w.change.skipped, w.reply.id], ['chore_done', '2026-12-29 10:00:00', '2026-12-20 08:00:00', false, 'offline-' + w.change.id]);
	eq('chore label', w.change.label, 'Marking done Water plants');
	const ch = R.overlayChores([{ chore_id: 4, last_tracked_time: 'old' }, { chore_id: 5 }], [w.change]);
	eq('chore overlay', [ch[0]._waiting, ch[0].last_tracked_time, ch[1]._waiting], [true, '2026-12-29 10:00:00', undefined]);
	eq('skip keeps last done', R.overlayChores([{ chore_id: 4, last_tracked_time: 'old' }], [Object.assign({}, w.change, { skipped: true })])[0].last_tracked_time, 'old');
	eq('cancel', R.cancel([{ id: 'a' }, { id: 'b' }], 'a'), { queue: [{ id: 'b' }], found: true });

	out(`${passed} passed, ${failed} failed`);
	out(failed ? 'FAIL' : 'PASS');
})();
