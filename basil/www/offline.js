/* Basil Web: working offline. Loaded right after app.js, whose every API call comes through here (B.offline.call).
 *
 *  - Every read's answer is saved in this browser (IndexedDB), under the server and the account asking (a hash of
 *    the API key or session, and who an admin acts as), so each page can show what it showed last: at once when
 *    Basil opens, then fresh from the server; and instead of an error when the server can't be reached. Signing
 *    out, disconnecting or switching who Basil acts as forgets it all.
 *  - Offline, the changes Basil can make without the server (scans, Stock's − and +, the shopping list, Plan's
 *    meals, chores done or skipped) are queued in this browser, shown at once (offline-rules.js lays them over the
 *    saved answers) and sent in the order they were made once the server answers again. Anything else says
 *    "Offline · X needs a connection".
 *  - Offline is navigator.onLine, the browser's online and offline events, and any request that gets no answer (or
 *    a proxy's 502-504 or 520-530 for a server it can't reach). Then the server is asked again, less and less often,
 *    until it answers; then the queue is sent.
 *  - The header's pill says "Offline", "Offline · 3 waiting" or "Sending 3".
 * As Basil for Android (ReplyCache.kt, OfflineChanges.kt, GrocyInventoryDataSource.syncPending). */
(function (B)
{
	'use strict';
	const R = window.BasilOfflineRules;
	const { C, S, esc, icon, toast, actions, dialog, confirmDialog, nf } = B;
	const baseApi = B.baseApi;
	const reachFailure = (e) => B.cantReach(e);

	// ---------------------------------------------------------------- whose data

	// A short hash, so neither the key nor the session is ever kept in the clear (cyrb53, twice over)
	function hash(str)
	{
		const one = (seed) =>
		{
			let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
			for (let i = 0; i < str.length; i++)
			{
				const ch = str.charCodeAt(i);
				h1 = Math.imul(h1 ^ ch, 2654435761);
				h2 = Math.imul(h2 ^ ch, 1597334677);
			}
			h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
			h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
			return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
		};
		return one(1) + one(7);
	}
	let seedSeen = null, accountId = null;
	function account()
	{
		const seed = B.offlineSeed();
		if (seed !== seedSeen) { seedSeen = seed; accountId = hash(seed); }
		return accountId;
	}

	// ---------------------------------------------------------------- saved answers (IndexedDB)

	const DB = 'basil-offline', STORE = 'replies';
	// Room for every page's answers several times over; the oldest go first past it (as Android)
	const MAX_BYTES = 40 * 1024 * 1024, TRIM_EVERY = 40;
	let dbJob = null, writes = 0;
	function db()
	{
		if (!dbJob) dbJob = new Promise((ok) =>
		{
			try
			{
				const req = indexedDB.open(DB, 1);
				req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'k' }).createIndex('account', 'account');
				req.onsuccess = () => ok(req.result);
				req.onerror = () => ok(null);
				req.onblocked = () => ok(null);
			}
			catch (e) { ok(null); }
		});
		return dbJob;
	}
	const done = (req) => new Promise((ok) => { req.onsuccess = () => ok(req.result); req.onerror = () => ok(null); });

	// This account's answers, in memory as text (each read gets its own copy: pages change what they're given)
	const mem = new Map();
	let loadedFor = null, loadJob = null;
	function ensureLoaded()
	{
		const a = account();
		if (loadedFor === a) return Promise.resolve();
		if (loadJob && loadJob.a === a) return loadJob.p;
		const p = (async () =>
		{
			const d = await db();
			const rows = d ? (await done(d.transaction(STORE).objectStore(STORE).index('account').getAll(a))) || [] : [];
			if (account() !== a) return;
			mem.clear();
			for (const r of rows) mem.set(r.path, { text: r.text, at: r.at });
			loadedFor = a;
		})();
		loadJob = { a, p };
		return p;
	}

	function save(path, text)
	{
		const a = account(), at = Date.now();
		mem.set(path, { text, at });
		db().then((d) =>
		{
			if (!d) return;
			try { d.transaction(STORE, 'readwrite').objectStore(STORE).put({ k: a + '\n' + path, account: a, path, at, size: text.length, text }); }
			catch (e) { /* full, or private browsing: carry on without */ }
			if (++writes % TRIM_EVERY === 0) trim(d);
		});
	}

	// Past MAX_BYTES, the answers saved longest ago go, whoever's they are
	function trim(d)
	{
		const all = [];
		const req = d.transaction(STORE).objectStore(STORE).openCursor();
		req.onsuccess = () =>
		{
			const cur = req.result;
			if (cur) { all.push({ k: cur.value.k, at: cur.value.at, size: cur.value.size || 0 }); cur.continue(); return; }
			all.sort((x, y) => y.at - x.at);
			let total = 0;
			const gone = [];
			for (const r of all) { total += r.size; if (total > MAX_BYTES) gone.push(r.k); }
			if (!gone.length) return;
			const store = d.transaction(STORE, 'readwrite').objectStore(STORE);
			gone.forEach((k) => store.delete(k));
		};
	}

	const saved = (path) => { const e = mem.get(path); return e ? JSON.parse(e.text) : undefined; };
	const savedUnder = (prefix) => [...mem.entries()].filter(([p]) => p === prefix || p.startsWith(prefix + '?')).sort((x, y) => y[1].at - x[1].at)
		.map(([p, e]) => ({ path: p, data: JSON.parse(e.text) }));

	// ---------------------------------------------------------------- the queue (this browser's localStorage)

	const QKEY = 'basil.offline.queue.', RKEY = 'basil.offline.refused.';
	const readJson = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
	const queue = () => readJson(QKEY + account()) || [];
	function setQueue(q)
	{
		try
		{
			if (q.length) localStorage.setItem(QKEY + account(), JSON.stringify(q));
			else localStorage.removeItem(QKEY + account());
		}
		catch (e) { toast('This browser has no room left for changes made offline', { error: true }); }
		paint();
	}
	// What the server refused when changes were sent, until it's been said
	function noteRefused(lines)
	{
		if (!lines.length) return;
		localStorage.setItem(RKEY + account(), JSON.stringify((readJson(RKEY + account()) || []).concat(lines).slice(-20)));
	}
	// Changes sent from here, by the id the page was given for them: an Undo after they went undoes the server's
	const sentAs = new Map();

	// ---------------------------------------------------------------- online or not

	const state = { online: navigator.onLine !== false, why: navigator.onLine === false ? 'network' : '', syncing: false, delay: 0, timer: null, fast: true };

	function goOffline(why)
	{
		if (!state.online && state.why === why) return;
		state.online = false;
		state.why = why;
		paint();
		schedule();
	}

	// Asks the server again after 2 s, then 4, 8... up to a minute; at once after the browser says it's online
	function schedule(now)
	{
		clearTimeout(state.timer);
		if (now) state.delay = 0;
		const wait = now ? 0 : (state.delay = Math.min(60000, state.delay ? state.delay * 2 : 2000));
		state.timer = setTimeout(probe, wait);
	}

	async function probe()
	{
		if (navigator.onLine === false) { state.why = 'network'; paint(); return; }
		try { await baseApi('GET', '/system/info'); }
		catch (e)
		{
			// Any answer of the server's own (even a refusal) means it's there
			if (reachFailure(e)) { if (state.why === 'network') { state.why = 'server'; paint(); } return schedule(); }
		}
		goOnline();
	}

	function goOnline()
	{
		clearTimeout(state.timer);
		state.delay = 0;
		const was = state.online;
		state.online = true;
		state.why = '';
		paint();
		if (!was) sync();
	}

	addEventListener('offline', () => goOffline('network'));
	addEventListener('online', () => schedule(true));

	// ---------------------------------------------------------------- what Basil knows offline

	const productOf = (id) =>
	{
		const p = S.data.productsById && S.data.productsById.get(String(id));
		if (p) return p;
		for (const { data } of savedUnder('/objects/products')) if (Array.isArray(data)) { const x = data.find((r) => r.id == id); if (x) return x; }
		return null;
	};
	const barcodeRows = () => saved('/objects/product_barcodes') || S.data.barcodes || [];
	const rawEntries = () => saved('/objects/stock');
	const shoppingRows = () => saved('/objects/shopping_list') || [];
	// The server's meals as last saved, newest answer first, each once
	function savedMeals()
	{
		const seen = new Map();
		for (const { path, data } of savedUnder('/objects/meal_plan'))
		{
			if (!Array.isArray(data) || path.includes('/objects/meal_plan_')) continue;
			for (const r of data) if (!seen.has(String(r.id))) seen.set(String(r.id), r);
		}
		return seen;
	}
	const pad = (n) => String(n).padStart(2, '0');
	const nowText = () => { const d = new Date(); return `${B.iso(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
	const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

	function context()
	{
		return {
			id: newId, now: nowText, today: () => B.iso(new Date()), queue: queue(),
			product: productOf,
			productName: (id) => (productOf(id) || {}).name,
			barcode: (code) => R.findBarcode(code, barcodeRows(), productOf),
			shoppingRow: (id) => shoppingRows().find((r) => r.id == id) || null,
			shownShopping: () => (S.data.shopping && S.data.shopping.length ? S.data.shopping : R.overlayShopping(shoppingRows(), queue())),
			mealRow: (id) => savedMeals().get(String(id)) || null,
			mealName: (id) =>
			{
				const m = (S.data.mealplan || []).find((x) => x.id == id) || savedMeals().get(String(id));
				if (!m) return null;
				const r = m.recipe_id && (S.data.recipes || []).find((x) => x.id == m.recipe_id);
				if (r) return r.name;
				if (m.product_id && productOf(m.product_id)) return productOf(m.product_id).name;
				const note = String(m.note || '').trim().split('\n')[0];
				return note ? `“${note.length > 40 ? note.slice(0, 39) + '…' : note}”` : null;
			},
			choreRow: (id) => (saved('/chores') || []).find((c) => c.chore_id == id) || null,
			choreName: (id) => ((saved('/chores') || []).find((c) => c.chore_id == id) || {}).chore_name
				|| ((S.data.choreDefs || []).find((d) => d.id == id) || {}).name
		};
	}

	function offlineError(message)
	{
		const e = new Error(message);
		return Object.assign(e, { status: 0, unreachable: true, offline: true });
	}
	const needs = (method, path) => offlineError(`Offline · ${R.needsLabel(method, path)} needs a connection`);

	// A read's answer as the user left things: the queue laid over it
	function shown(path, data)
	{
		const q = queue();
		if (!q.length || data == null) return data;
		const p = path.split('?')[0];
		let m;
		if (p === '/objects/stock' && Array.isArray(data)) return R.overlayEntries(data, q, productOf, B.iso(new Date()));
		if (p === '/stock' && Array.isArray(data)) return R.overlayStock(data, rawEntries(), q, productOf, B.iso(new Date()));
		if ((m = /^\/stock\/products\/(\d+)\/entries$/.exec(p)) && Array.isArray(data))
			return R.overlayEntries(data, q.filter((c) => c.productId == m[1]), productOf, B.iso(new Date())).filter((e) => e.product_id == m[1]);
		if (p === '/objects/shopping_list' && Array.isArray(data)) return R.overlayShopping(data, q);
		if (p === '/objects/meal_plan' && Array.isArray(data)) return mealsInRange(path, R.overlayMeals(data, q), q);
		if (p === '/chores' && Array.isArray(data)) return R.overlayChores(data, q);
		return data;
	}

	// The days a meal plan read asked for (query[]=day>=... and day<=...)
	function dayRange(path)
	{
		const q = decodeURIComponent(path.split('?')[1] || '');
		const from = /day>=(\d{4}-\d{2}-\d{2})/.exec(q), to = /day<=(\d{4}-\d{2}-\d{2})/.exec(q);
		return from || to ? { from: from ? from[1] : '0000', to: to ? to[1] : '9999' } : null;
	}
	// A meal moved offline leaves the days it was on and joins the ones it's on now
	function mealsInRange(path, rows, q)
	{
		const range = dayRange(path);
		if (!range) return rows;
		const inRange = (r) => { const d = String(r.day || '').slice(0, 10); return d >= range.from && d <= range.to; };
		const out = rows.filter(inRange);
		const moved = q.filter((c) => c.type === 'meal_edit' && 'day' in c.fields && !out.some((r) => r.id == c.entryId));
		if (moved.length)
		{
			const all = savedMeals();
			for (const c of moved)
			{
				const r = all.get(String(c.entryId));
				if (r && !q.some((x) => x.type === 'meal_delete' && x.entryId == c.entryId))
				{
					const now = R.overlayMeals([r], q)[0];
					if (now && inRange(now)) out.push(now);
				}
			}
		}
		return out;
	}

	/**
	 * A read answered without the server: what was saved for it, or what Basil can put together from what was saved
	 * (a product's details and stock entries from Stock's, a barcode's product, the plan's days from other weeks').
	 * Undefined when Basil has nothing for it.
	 */
	function offlineRead(path)
	{
		const p = path.split('?')[0];
		const q = queue();
		const today = B.iso(new Date());
		let m;
		const entries = () => { const raw = rawEntries(); return raw ? R.overlayEntries(raw, q, productOf, today) : null; };
		const details = (product, extra) =>
		{
			const ents = entries();
			const stock = !ents && saved('/stock') ? R.overlayStock(saved('/stock'), null, q, productOf, today).find((r) => r.product_id == product.id) : null;
			return Object.assign(R.productDetails(product, {
				saved: saved(`/stock/products/${product.id}`), entries: ents, stockRow: stock || null,
				qus: S.data.qus, locations: S.data.locations, barcodes: barcodeRows()
			}), extra || {});
		};
		if ((m = /^\/stock\/products\/by-barcode\/([^/]+)$/.exec(p)))
		{
			let code = m[1];
			try { code = decodeURIComponent(code); } catch (e) { /* as it is */ }
			const found = R.findBarcode(code, barcodeRows(), productOf);
			if (!found) throw offlineError('Offline · A barcode Basil hasn’t seen needs a connection');
			return details(productOf(found.productId), found.row ? { barcode: found.row } : {});
		}
		if ((m = /^\/stock\/products\/(\d+)$/.exec(p)))
		{
			const product = productOf(m[1]) || (saved(path) || {}).product;
			return product ? details(product) : undefined;
		}
		if ((m = /^\/stock\/products\/(\d+)\/entries$/.exec(p)))
		{
			const ents = entries();
			if (ents) return ents.filter((e) => e.product_id == m[1]);
			const kept = saved(path);
			return kept === undefined ? undefined : shown(path, kept);
		}
		if (p === '/objects/product_barcodes' && path.includes('barcode='))
		{
			const code = decodeURIComponent((/barcode=([^&]*)/.exec(path) || [])[1] || '');
			return barcodeRows().filter((b) => String(b.barcode).trim() === code.trim());
		}
		const kept = saved(path);
		if (kept !== undefined) return shown(path, kept);
		// Another week of the plan: from every week Basil saved
		if (p === '/objects/meal_plan' && dayRange(path)) return mealsInRange(path, R.overlayMeals([...savedMeals().values()], q), q);
		return undefined;
	}

	// ---------------------------------------------------------------- reads and writes

	// Answers fetched in the background as Basil opened, for the reads that ask again right after (30 s)
	const fresh = new Map();
	let checking = 0, changed = false, freshAfterStart = false, configChanged = false;
	// Writes sent to the server so far. A write makes every answer read before it old: those kept in fresh go,
	// and a background read that was asked before a write lands is dropped (sabourinj/Basil#47)
	let sentWrites = 0;
	function wrote()
	{
		sentWrites++;
		fresh.clear();
	}
	// What Basil opened with that sets what it offers: the server's features, its config and this user's settings.
	// When the server's answer differs (an update since the last visit), the config is read again, so a feature
	// the server gained shows without reloading the page
	const CONFIG = new Set(['/system/info', '/system/config', '/user/settings', '/user']);

	function recheck(path, before)
	{
		checking++;
		const asked = sentWrites;
		baseApi('GET', path).then((data) =>
		{
			// Something was written meanwhile, so this may be from before it: the next read asks again
			if (sentWrites !== asked) return;
			const text = JSON.stringify(data);
			if (data != null) save(path, text);
			fresh.set(path, { text, at: Date.now() });
			if (text !== before) { changed = true; if (CONFIG.has(path)) configChanged = true; }
		}, (e) => { if (reachFailure(e)) goOffline('server'); }).finally(() =>
		{
			if (--checking || !changed) return;
			changed = false;
			// What's on screen is older than the server's: shown again, from what just came
			if (state.fast) freshAfterStart = true;
			else again();
		});
	}

	async function read(path)
	{
		const keep = R.keeps(path);
		if (!state.online)
		{
			const r = keep ? offlineRead(path) : undefined;
			if (r !== undefined) return r;
			throw offlineError('Offline · This needs a connection');
		}
		// Opening: what was saved shows at once, and the server's answer follows. Not once something was
		// written: what was saved is older than that
		if (state.fast && keep && mem.has(path) && !sentWrites)
		{
			recheck(path, mem.get(path).text);
			return shown(path, saved(path));
		}
		const f = fresh.get(path);
		if (f)
		{
			fresh.delete(path);
			if (Date.now() - f.at < 30000) return shown(path, JSON.parse(f.text));
		}
		try
		{
			const asked = sentWrites;
			const data = await baseApi('GET', path);
			// Saved only if nothing was written while it was read; it's still the answer to this read
			if (keep && data != null && sentWrites === asked) save(path, JSON.stringify(data));
			return shown(path, data);
		}
		catch (e)
		{
			if (!reachFailure(e)) throw e;
			goOffline('server');
			const r = keep ? offlineRead(path) : undefined;
			if (r !== undefined) return r;
			throw e;
		}
	}

	function enqueue(change)
	{
		setQueue(R.enqueue(queue(), change));
		if (state.online) setTimeout(sync);
	}

	async function write(method, path, body)
	{
		const parsed = R.parseWrite(method, path, body, context());
		if (parsed && parsed.cancel)
		{
			// Undo of something still waiting: it never goes
			const r = R.cancel(queue(), parsed.cancel);
			if (r.found) { setQueue(r.queue); return null; }
			// Sent already: the server's own undo
			const real = sentAs.get(parsed.cancel);
			if (real == null) throw Object.assign(new Error('That was already sent; undo it from its History'), { status: 400 });
			path = path.replace(R.offlineId(parsed.cancel), encodeURIComponent(real));
		}
		else if (parsed && parsed.change)
		{
			// Offline, or changes still waiting (which go first, in order), or naming something only made offline
			if (!state.online || queue().length || parsed.local)
			{
				enqueue(parsed.change);
				return parsed.reply;
			}
			try { return await baseApi(method, path, body); }
			catch (e)
			{
				if (!reachFailure(e)) throw e;
				goOffline('server');
				enqueue(parsed.change);
				return parsed.reply;
			}
		}
		if (!state.online) throw needs(method, path);
		try { return await baseApi(method, path, body); }
		catch (e)
		{
			if (reachFailure(e)) goOffline('server');
			throw e;
		}
	}

	// A write that may have reached the server, refused or not: reads from before it are old
	async function writeNow(method, path, body)
	{
		try { return await write(method, path, body); }
		finally { wrote(); }
	}

	async function call(method, path, body)
	{
		await ensureLoaded();
		return method === 'GET' ? read(path) : writeNow(method, path, body);
	}

	// Pictures: they need the server
	async function callRaw(method, path, body, rawCall)
	{
		if (!state.online) throw needs(method, '/files/');
		try { return await rawCall(method, path, body); }
		catch (e)
		{
			if (reachFailure(e)) goOffline('server');
			throw e;
		}
		finally { if (method !== 'GET') wrote(); }
	}

	// ---------------------------------------------------------------- sending what was queued

	const keptText = (names) => `its ${names.map((n) => n.replace(/_id$/, '').replace(/_/g, ' ')).join(' and ')} changed on another device meanwhile, so that was kept`;

	// One queued change to the server: { answer: 'sent' | 'refused' | 'retry', why, reply, silent }. Throws when
	// there's no answer at all.
	async function send(c)
	{
		const attempt = async (method, path, body) =>
		{
			try { return { ok: true, reply: await baseApi(method, path, body) }; }
			catch (e)
			{
				if (reachFailure(e)) throw e;
				return { ok: false, status: e.status || 0, message: e.message };
			}
			finally { if (method !== 'GET') wrote(); }
		};
		const verdict = (r, goneIsDone) => (r.ok ? { answer: 'sent', reply: r.reply }
			: goneIsDone && r.status === 404 ? { answer: 'sent' } : { answer: R.answerFor(r.status), why: r.message });
		const row = async (path) =>
		{
			const r = await attempt('GET', path);
			if (r.ok) return r.reply && typeof r.reply === 'object' && !Array.isArray(r.reply) && r.reply.id != null ? r.reply : null;
			if (r.status === 404 || r.status === 400) return null;
			throw Object.assign(new Error(r.message), { status: r.status });
		};
		const edit = async (path, gone) =>
		{
			const f = R.editFields(c, await row(path));
			if (!f) return { answer: 'refused', why: gone };
			const res = Object.keys(f.send).length ? verdict(await attempt('PUT', path, f.send)) : { answer: 'sent' };
			return res.answer === 'sent' && f.kept.length ? { answer: 'refused', why: keptText(f.kept) } : res;
		};
		const withoutLocation = (b) => { const x = Object.assign({}, b); delete x.location_id; return x; };
		switch (c.type)
		{
			case 'stock_add':
			{
				let r = await attempt('POST', c.path, c.body);
				// A location that's gone since: the product's own
				if (!r.ok && r.status === 400 && c.body.location_id != null) r = await attempt('POST', c.path, withoutLocation(c.body));
				return verdict(r);
			}
			case 'stock_consume':
			case 'stock_open':
			{
				const body = Object.assign({}, c.body);
				// A purchase made offline that the server refused: from any stock instead
				if (R.isOfflineId(body.stock_entry_id)) delete body.stock_entry_id;
				let r = await attempt('POST', c.path, body);
				// Not enough left there any more: from wherever it is, as the server would pick
				if (c.type === 'stock_consume' && !r.ok && r.status === 400 && body.location_id != null && !body.stock_entry_id) r = await attempt('POST', c.path, withoutLocation(body));
				return verdict(r);
			}
			case 'shopping_add':
			{
				if (c.productId != null && !c.done && c.viaProduct)
				{
					const r = await attempt('POST', '/stock/shoppinglist/add-product', { product_id: c.productId, list_id: c.listId, product_amount: c.amount, note: c.note || undefined });
					// A server without add-product: a row of its own
					if (r.ok || r.status !== 400) return verdict(r);
				}
				const body = { product_id: c.productId, note: c.note, amount: c.amount, shopping_list_id: c.listId, done: c.done ? 1 : 0 };
				if (c.groupId != null) body.product_group_id = c.groupId;
				if (c.storeId != null) body.shopping_location_id = c.storeId;
				if (c.quId != null) body.qu_id = c.quId;
				return verdict(await attempt('POST', '/objects/shopping_list', body));
			}
			case 'shopping_edit':
				return edit(`/objects/shopping_list/${c.itemId}`, 'it was removed from the list on another device');
			case 'shopping_tick':
			{
				// Ticked on another device too, or gone: nothing to send, and nothing to say
				if (R.tickDecision(c, await row(`/objects/shopping_list/${c.itemId}`)) !== 'send') return { answer: 'sent', silent: true };
				const r = await attempt('PUT', `/objects/shopping_list/${c.itemId}`, { done: c.done ? 1 : 0 });
				return !r.ok && r.status >= 400 && r.status < 500 ? { answer: 'refused', silent: true } : verdict(r);
			}
			case 'shopping_remove':
				return verdict(await attempt('DELETE', `/objects/shopping_list/${c.itemId}`), true);
			case 'shopping_clear_done':
			{
				for (const id of c.itemIds)
				{
					const v = verdict(await attempt('DELETE', `/objects/shopping_list/${id}`), true);
					if (v.answer !== 'sent') return v;
				}
				return { answer: 'sent' };
			}
			case 'meal_edit':
				return edit(`/objects/meal_plan/${c.entryId}`, 'it was deleted from the plan on another device');
			case 'meal_delete':
				return verdict(await attempt('DELETE', `/objects/meal_plan/${c.entryId}`), true);
			case 'chore_done':
			{
				// Done on another device meanwhile: counted once, not twice
				const now = await attempt('GET', '/chores');
				if (!now.ok) return verdict(now);
				const row2 = (now.reply || []).find((x) => x.chore_id == c.choreId);
				if (!row2) return { answer: 'refused', why: 'the chore was deleted on another device' };
				const why = R.choreConflict(c, row2.last_tracked_time);
				if (why) return { answer: 'refused', why };
				return verdict(await attempt('POST', `/chores/${c.choreId}/execute`, c.body));
			}
			default:
				return { answer: 'refused', why: 'Basil doesn’t know how to send it' };
		}
	}

	// Takes a change off the queue once it's sent or refused; one changed meanwhile stays, to go as it is now
	function drop(c)
	{
		const q = queue();
		const text = JSON.stringify(c);
		const i = q.findIndex((x) => x.id === c.id && JSON.stringify(x) === text);
		if (i >= 0) { q.splice(i, 1); setQueue(q); }
	}

	let syncJob = null;
	function sync()
	{
		if (!syncJob) syncJob = syncNow().finally(() => { syncJob = null; });
		return syncJob;
	}

	/**
	 * Sends what was done offline, in the order it was done, then reads the server again. One the server refuses
	 * (not enough in stock any more, say) is dropped and said; one it can't take now stops the sync, and it and
	 * the rest wait, in order, for the next.
	 */
	async function syncNow()
	{
		if (!state.online) return;
		await ensureLoaded();
		if (!queue().length) return showRefused();
		state.syncing = true;
		paint();
		const refused = [];
		let sent = 0;
		try
		{
			for (;;)
			{
				const q = queue();
				if (!q.length || !state.online) break;
				const c = q[0];
				let res;
				try { res = await send(c); }
				catch (e)
				{
					if (reachFailure(e)) { goOffline('server'); break; }
					res = { answer: R.answerFor(e.status || 500), why: e.message };
				}
				if (res.answer === 'retry') { goOffline('server'); break; }
				drop(c);
				if (res.answer === 'sent')
				{
					sent++;
					const first = Array.isArray(res.reply) ? res.reply[0] : res.reply;
					if (first && first.transaction_id != null) sentAs.set(c.id, first.transaction_id);
					if (c.type === 'chore_done' && first && first.id != null) sentAs.set(c.id, first.id);
					if (c.type === 'stock_add' && first && first.stock_id) setQueue(R.renameEntry(queue(), c.id, first.stock_id));
				}
				else if (!res.silent) refused.push(`${c.label}: ${res.why || 'the server refused it'}`);
			}
		}
		finally
		{
			state.syncing = false;
			noteRefused(refused);
			paint();
		}
		if ((sent || refused.length) && S.loaded && !state.fast) await B.refresh(true);
		showRefused();
	}

	// What the server refused, said once
	function showRefused()
	{
		const lines = readJson(RKEY + account()) || [];
		if (!lines.length || !S.loaded) return;
		localStorage.removeItem(RKEY + account());
		dialog(`
			<div class="dlg-icon danger">${icon('alert')}</div>
			<h3>${lines.length === 1 ? 'A change made offline wasn’t sent' : `${lines.length} changes made offline weren’t sent`}</h3>
			<ul class="offline-refused">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
			<div class="dlg-btns"><button class="btn primary" data-dlg="ok">OK</button></div>`);
	}

	// ---------------------------------------------------------------- the header's pill

	function pill()
	{
		const n = queue().length;
		if (state.online && !n && !state.syncing) return '<span class="offline-slot"></span>';
		const label = state.online ? `Sending ${nf.format(n)}` : n ? `Offline · ${nf.format(n)} waiting` : 'Offline';
		const what = state.online ? `Sending ${n} change${n === 1 ? '' : 's'} made offline`
			: state.why === 'network' ? 'Offline: no network' : 'Offline: can’t reach the server';
		return `<span class="offline-slot"><button class="offline-pill" data-act="offline-info" title="${esc(what)}" aria-label="${esc(what)}">${icon(state.online ? 'cloudUpload' : 'cloudOff')}<span>${esc(label)}</span></button></span>`;
	}

	function paint()
	{
		document.querySelectorAll('.offline-slot').forEach((el) => { el.outerHTML = pill(); });
		document.documentElement.classList.toggle('offline', !state.online);
	}

	// A tap on the pill says what still works, and what's waiting
	actions['offline-info'] = async () =>
	{
		const q = queue();
		const why = state.online ? '' : state.why === 'network' ? 'No network. ' : 'Can’t reach the server. ';
		const r = await dialog(`
			<div class="dlg-icon">${icon(state.online ? 'cloudUpload' : 'cloudOff')}</div>
			<h3>${state.online ? 'Sending changes made offline' : 'Offline'}</h3>
			<p>${esc(why)}Scans of products Basil has seen, Stock’s − and +, the shopping list, the plan’s meals and chores still work, and are sent when the server answers again. Everything else shows what Basil saved last.</p>
			${q.length ? `<div class="section-label">${q.length === 1 ? '1 change waiting' : `${q.length} changes waiting`}</div>
			<ul class="offline-refused">${q.slice(0, 12).map((c) => `<li>${esc(c.label)}</li>`).join('')}${q.length > 12 ? `<li>and ${q.length - 12} more</li>` : ''}</ul>` : ''}
			<div class="dlg-btns">${state.online ? '' : '<button class="btn" data-dlg="retry">Try now</button>'}<button class="btn primary" data-dlg="ok">OK</button></div>`);
		if (r === 'retry') schedule(true);
	};

	// ---------------------------------------------------------------- signing out, switching users

	/**
	 * Forgets everything saved for offline use, and this account's changes still waiting, before signing out,
	 * disconnecting or switching who Basil acts as ([what] names it). With changes waiting it asks first; false
	 * when the user keeps them.
	 */
	async function forget(what)
	{
		await ensureLoaded().catch(() => {});
		const n = queue().length;
		if (n && !await confirmDialog({
			icon: 'cloudOff', danger: true, ok: what || 'Continue',
			title: n === 1 ? '1 change made offline hasn’t been sent' : `${n} changes made offline haven’t been sent`,
			body: `${what || 'Continue'} anyway, and ${n === 1 ? 'it’s' : 'they’re'} lost: the server never gets ${n === 1 ? 'it' : 'them'}.`
		})) return false;
		localStorage.removeItem(QKEY + account());
		localStorage.removeItem(RKEY + account());
		localStorage.removeItem(WARM_KEY + account());
		mem.clear();
		loadedFor = null;
		const d = await db();
		if (d) await done(d.transaction(STORE, 'readwrite').objectStore(STORE).clear());
		return true;
	}

	// ---------------------------------------------------------------- after the first screen

	// Basil has opened: reads go to the server first from here, and what was done offline is sent
	// Shows the server's answers that just came: the config first, when that changed
	function again()
	{
		if (configChanged && B.reconfigure) { configChanged = false; B.reconfigure(); }
		else B.refresh(true);
	}

	function started()
	{
		state.fast = false;
		if (freshAfterStart) { freshAfterStart = false; again(); }
		if (!state.online) schedule();
		else sync().then(() => setTimeout(warm, 3000));
		showRefused();
	}

	/**
	 * Every page's data saved for offline use, not only the pages opened: once Basil has opened, the menu's other
	 * pages (Plan, Recipes, Activity, Dashboards, the custom lists) load in the background, one at a time, at most
	 * once an hour. Stock, Shop and Chores load with every refresh anyway.
	 */
	const WARM_KEY = 'basil.offline.warmed.', WARM_EVERY = 3600000;
	async function warm()
	{
		const k = WARM_KEY + account();
		if (!state.online || Date.now() - (parseInt(localStorage.getItem(k), 10) || 0) < WARM_EVERY) return;
		localStorage.setItem(k, String(Date.now()));
		const ids = new Set(B.menuItems().map((n) => n.id));
		const jobs = [];
		if (ids.has('plan') && B.loadPlan) jobs.push(() => B.loadPlan());
		if (ids.has('recipes') && B.loadRecipes) jobs.push(() => B.loadRecipes());
		if (ids.has('activity') && B.loadFeed) jobs.push(() => B.loadFeed(), () => B.loadRecent());
		if (ids.has('dashboards') && B.loadDashboard) jobs.push(() => B.loadDashboard());
		if (B.loadItems) for (const e of S.data.entities || []) if (ids.has('entity/' + e.id)) jobs.push(() => B.loadItems(e));
		for (const job of jobs)
		{
			if (!state.online) return;
			// Not this user's (no access, a feature off): nothing to save
			await Promise.resolve().then(job).catch(() => {});
		}
	}

	// The app shell for offline use (sw.js): only from a secure page, and never in the demo
	if ('serviceWorker' in navigator && !window.BasilMockApi && isSecureContext)
	{
		addEventListener('load', () => navigator.serviceWorker.register('sw.js?v=' + encodeURIComponent(B.VERSION), { scope: './' }).catch(() => {}));
	}

	B.offline = {
		call, callRaw, pill, paint, forget, started, sync,
		online: () => state.online,
		waiting: () => queue().length,
		// For checking by hand (demo.html): the state and the queue
		state: () => Object.assign({}, state, { account: account(), saved: mem.size }),
		queue
	};
})(window.Basil);
