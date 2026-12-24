/* Basil Web: Gemini, as Basil for Android uses it: filling in new products, shelf life,
 * prices and generic parents. Loaded after app.js (the shared core, Basil). The key is the one
 * kept in this browser; else Basil Server's (its /api/basil/gemini/, when it lists "gemini" for
 * this user); else the add-on's (gemini/ on the add-on's server). */
(function (B)
{
	'use strict';
	const { C, S, get, post, put, prefs, aiReady, loc, iso, parseDay, addDays, today, realDate, putEntry, loadStock } = B;

	const DIRECT = 'https://generativelanguage.googleapis.com/v1beta/';
	const FIX_DELAY_MS = 120000;

	function endpoint(path)
	{
		if (prefs.geminiKey) return { url: DIRECT + path, headers: { 'x-goog-api-key': prefs.geminiKey }, credentials: 'omit' };
		if (C.serverGemini)
			return { url: B.API() + '/basil/gemini/v1beta/' + path, headers: B.authHeaders(), credentials: B.STANDALONE ? 'omit' : 'same-origin' };
		return { url: new URL('gemini/v1beta/' + path, location.href).href, headers: {}, credentials: 'omit' };
	}

	async function call(path, body, timeoutMs)
	{
		const ep = endpoint(path);
		const ctl = new AbortController();
		const t = setTimeout(() => ctl.abort(), timeoutMs || 120000);
		try
		{
			const res = await fetch(ep.url, {
				method: body ? 'POST' : 'GET', signal: ctl.signal, credentials: ep.credentials,
				headers: Object.assign({ 'Content-Type': 'application/json' }, ep.headers),
				body: body ? JSON.stringify(body) : undefined
			});
			const j = await res.json().catch(() => ({}));
			// Through Basil Server or the add-on, a proxy's "can't reach it" is the server's, not Gemini's
			if (!res.ok && !prefs.geminiKey && B.unreachableStatus(res.status)) throw new Error(B.UNREACHABLE);
			if (!res.ok) throw new Error(`Gemini HTTP ${res.status}: ${(j.error && j.error.message) || res.statusText}`);
			return j;
		}
		catch (e)
		{
			if (e.name === 'AbortError') throw new Error('Gemini took too long to answer.');
			// No answer at all through Basil Server: the server can't be reached
			if (e instanceof TypeError && !prefs.geminiKey) throw new Error(B.UNREACHABLE);
			throw e;
		}
		finally { clearTimeout(t); }
	}

	const model = () => prefs.geminiModel || 'gemini-flash-latest';

	// A JSON answer to a prompt; with a schema (Gemini's OpenAPI subset), in exactly that shape. [attachments] go
	// before the prompt, for it to read: { mimeType, data } (base64: a picture, a PDF) or { text } (a text file).
	async function json(prompt, temperature, schema, attachments)
	{
		const generationConfig = { responseMimeType: 'application/json', temperature: temperature || 0 };
		if (schema) generationConfig.responseSchema = schema;
		const parts = (attachments || []).map((a) => (a.text != null ? { text: a.text } : { inlineData: { mimeType: a.mimeType, data: a.data } }));
		const j = await call(`models/${model()}:generateContent`, {
			contents: [{ role: 'user', parts: parts.concat({ text: prompt }) }],
			generationConfig
		}, attachments && attachments.length ? 180000 : 0);
		const cand = (j.candidates || [])[0];
		if (!cand)
		{
			if (j.promptFeedback && j.promptFeedback.blockReason) throw new Error('Gemini blocked the prompt: ' + j.promptFeedback.blockReason);
			throw new Error('Empty Gemini reply');
		}
		const text = ((cand.content || {}).parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
		if (!text.trim()) throw new Error(`Empty Gemini reply (${cand.finishReason || 'no text'})`);
		return JSON.parse(text.replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, ''));
	}

	// The models this key can use, for the model picker
	async function listModels()
	{
		const j = await call('models?pageSize=1000');
		return (j.models || []).map((m) => ({ id: m.name.replace(/^models\//, ''), name: m.displayName || m.name, methods: m.supportedGenerationMethods || [] }));
	}

	function textModels(models)
	{
		const ver = (id) => (id.match(/(\d+)(?:\.(\d+))?/) || [0, 0, 0]).slice(1).map((x) => parseInt(x || 0, 10));
		return models.filter((m) => m.methods.includes('generateContent') && /^gemini-.*flash/.test(m.id) && !/preview|exp|tts|image|live|audio|embedding|thinking|latest/.test(m.id))
			.sort((a, b) => { const va = ver(a.id), vb = ver(b.id); return vb[0] - va[0] || vb[1] - va[1] || /lite/.test(a.id) - /lite/.test(b.id) || a.id.length - b.id.length; });
	}

	let imageModel = null;
	async function pickImageModel()
	{
		if (imageModel) return imageModel;
		try
		{
			const ver = (id) => (id.match(/(\d+)(?:\.(\d+))?/) || [0, 0, 0]).slice(1).map((x) => parseInt(x || 0, 10));
			const list = (await listModels()).filter((m) => m.methods.includes('generateContent') && /^gemini-/.test(m.id) && /flash/.test(m.id) && /image/.test(m.id))
				.sort((a, b) => /preview|exp/.test(a.id) - /preview|exp/.test(b.id) || ver(b.id)[0] - ver(a.id)[0] || ver(b.id)[1] - ver(a.id)[1] || a.id.length - b.id.length);
			imageModel = (list[0] || {}).id || 'gemini-3.1-flash-image';
		}
		catch (e) { imageModel = 'gemini-3.1-flash-image'; }
		return imageModel;
	}

	// A picture from a prompt, as a JPEG blob (long side 768 px)
	async function image(prompt)
	{
		const j = await call(`models/${await pickImageModel()}:generateContent`, {
			contents: [{ role: 'user', parts: [{ text: prompt }] }],
			generationConfig: { responseModalities: ['TEXT', 'IMAGE'] }
		}, 90000);
		for (const c of j.candidates || [])
		{
			for (const p of (c.content || {}).parts || [])
			{
				const d = p.inlineData || p.inline_data;
				if (d && d.data)
				{
					const bin = atob(d.data);
					const bytes = new Uint8Array(bin.length);
					for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
					return B.shrinkImage(new Blob([bytes], { type: d.mimeType || d.mime_type || 'image/png' }), 768, 0.85);
				}
			}
		}
		throw new Error('Gemini drew nothing');
	}

	// ---------------------------------------------------------------- product enrichment

	const SHELF_KEYS = ['default_best_before_days', 'default_best_before_days_after_open', 'default_best_before_days_after_freezing', 'default_best_before_days_after_thawing', 'should_not_be_frozen'];

	function buildPrompt(name, ask)
	{
		const asks = [], keys = [];
		if (ask.parent)
		{
			asks.push('A generic parent category name like how a recipe would refer to the product. Use the key "name".' + (ask.parents.length ? ` If one of these existing parent names fits, reuse it exactly as written: [${ask.parents.join(', ')}].` : ''));
			keys.push('name');
		}
		if (ask.placement)
		{
			asks.push(`The most logical storage location strictly from this exact list: [${S.data.locations.map((l) => l.name).join(', ')}]. Use the key "location".`);
			asks.push(`The most logical product group strictly from this exact list: [${S.data.groups.map((g) => g.name).join(', ')}]. Use the key "group".`);
			keys.push('location', 'group');
		}
		if (ask.shelf)
		{
			asks.push('Estimated shelf life in whole days: default_best_before_days, default_best_before_days_after_open, default_best_before_days_after_freezing, default_best_before_days_after_thawing (integers), and should_not_be_frozen (1 or 0). Use those keys.');
			keys.push(...SHELF_KEYS);
		}
		if (ask.price)
		{
			asks.push('The estimated current USD price as a number. Use the key "price".');
			keys.push('price');
		}
		let text = 'I will provide a grocery product name. You must determine:\n' + asks.map((a, i) => `${i + 1}. ${a}`).join('\n')
			+ `\n\nRespond ONLY with valid JSON using exactly these keys: ${keys.map((k) => `"${k}"`).join(', ')}. Do not invent new keys.`;
		if (ask.parent)
		{
			text += '\nExamples:\n\'80/20 Ground Hamburger\' -> {"name": "Ground Beef", "location": "fridge", "group": "meat"}'
				+ '\n\'GOODLES® Dreamy Creamy Mac & Cheese\' -> {"name": "Mac & Cheese", "location": "cabinets", "group": "pantry"}'
				+ '\n\'Schweppes Ginger Ale, Raspberry\' -> {"name": "Soda", "location": "basement", "group": "beverage"}';
		}
		return text + `\n\nProduct: ${name}`;
	}

	const byName = (list, name) => list.find((x) => x.name.toLowerCase() === String(name || '').trim().toLowerCase());
	const int = (v) => Math.max(0, Math.round(parseFloat(v) || 0));

	function shelfFields(j)
	{
		const out = {};
		for (const k of SHELF_KEYS) if (j[k] != null) out[k] = k === 'should_not_be_frozen' ? (parseInt(j[k], 10) ? 1 : 0) : int(j[k]);
		return out;
	}

	// Where a product of this name goes and how long it lasts: location_id, product_group_id and the
	// shelf-life fields Gemini could tell (Create product's "Fill in with Gemini" shows them first)
	async function suggest(name)
	{
		const j = await json(buildPrompt(name, { placement: true, shelf: true }));
		const out = shelfFields(j);
		const l = byName(S.data.locations, j.location), g = byName(S.data.groups, j.group);
		if (l) out.location_id = l.id;
		if (g) out.product_group_id = g.id;
		return out;
	}

	// A product the scan just created: where it goes and how long it lasts ("Analyzing product…")
	async function newProduct(p, opts)
	{
		const body = await suggest(p.name);
		if (opts && opts.keepGroup) delete body.product_group_id;
		if (Object.keys(body).length) await put(`/objects/products/${p.id}`, body);
	}

	// Shelf life only, for an auto-printed label ("Estimating shelf life…")
	async function shelfLife(p)
	{
		const j = await json(buildPrompt(p.name, { shelf: true }));
		const body = shelfFields(j);
		if (Object.keys(body).length) await put(`/objects/products/${p.id}`, body).catch(() => {});
		return body.default_best_before_days || 0;
	}

	// After a purchase: a generic parent, a price and a due date where Grocy has none. The stock
	// entry is fixed two minutes later, so Undo keeps working until then.
	function queueFill(r, strategy, noDate)
	{
		const p = r.p;
		const needPrice = !(r.price > 0);
		const needDate = noDate && strategy !== 'not_required' && strategy !== '';
		const needParent = !p.parent_product_id && p.no_own_stock != 1;
		if (!needPrice && !needDate && !needParent) return;
		(async () =>
		{
			const products = S.data.products;
			const parents = products.filter((x) => x.no_own_stock == 1 || products.some((c) => c.parent_product_id == x.id)).map((x) => x.name);
			const j = await json(buildPrompt(p.name, { parent: needParent, parents, placement: needParent, shelf: needDate, price: needPrice }));
			if (needParent && j.name && String(j.name).trim().toLowerCase() !== p.name.toLowerCase())
			{
				let parent = byName(products, j.name);
				if (!parent)
				{
					const l = byName(S.data.locations, j.location), g = byName(S.data.groups, j.group);
					const body = { name: String(j.name).trim().slice(0, 120), description: 'Automated generic parent product', no_own_stock: 1, hide_on_stock_overview: 1,
						location_id: (l || {}).id || p.location_id, product_group_id: (g || {}).id || p.product_group_id,
						qu_id_purchase: p.qu_id_purchase, qu_id_stock: p.qu_id_stock, qu_factor_purchase_to_stock: p.qu_factor_purchase_to_stock };
					Object.keys(body).forEach((k) => body[k] == null && delete body[k]);
					const made = await B.createProduct(body);
					await B.setProductFlag(made, 'parent_product', true).catch(() => {});
					parent = { id: made };
				}
				await put(`/objects/products/${p.id}`, { parent_product_id: parent.id });
			}
			const days = needDate ? int(r.frozen && j.default_best_before_days_after_freezing > 0 ? j.default_best_before_days_after_freezing : j.default_best_before_days) : 0;
			if (needDate && days > 0) await put(`/objects/products/${p.id}`, shelfFields(j)).catch(() => {});
			const price = needPrice ? parseFloat(j.price) : 0;
			if ((days > 0 || price > 0) && r.stockId)
			{
				r.fixTimer = setTimeout(async () =>
				{
					if (r.undone) return;
					const ents = await get(`/stock/products/${p.id}/entries`).catch(() => []);
					const e = ents.find((x) => x.stock_id === r.stockId);
					if (!e) return;
					const changes = {};
					if (days > 0) changes.best_before_date = iso(addDays(e.purchased_date ? parseDay(e.purchased_date) : today(), days));
					if (price > 0) changes.price = price;
					const log = await putEntry(e, changes).catch(() => null);
					if (B.laterBooking) B.laterBooking(r, log);
					loadStock().catch(() => {});
				}, FIX_DELAY_MS);
			}
			loadStock().catch(() => {});
		})().catch((e) => console.warn('Gemini fill-in', e));
	}

	B.ai = { call, json, image, listModels, textModels, suggest, newProduct, shelfLife, queueFill };
})(window.Basil);
