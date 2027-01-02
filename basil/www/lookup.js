/* Basil Web: looking up a barcode Grocy doesn't know, and adding it as a new product, as
 * Basil for Android does. Loaded after app.js (the shared core, Basil). */
(function (B)
{
	'use strict';
	const { C, S, get, post, put } = B;

	// ---------------------------------------------------------------- ItemCategorizer

	const CATEGORIES = [
		{ name: 'Dairy & Eggs', unit: 'item', words: ['milk', 'cheese', 'yogurt', 'yoghurt', 'butter', 'cream', 'egg', 'eggs', 'kefir', 'cheddar', 'mozzarella', 'oat milk', 'almond milk', 'dairy'] },
		{ name: 'Frozen', unit: 'box', words: ['frozen', 'ice cream', 'gelato', 'sorbet', 'frozen pizza', 'waffles', 'edamame', 'popsicles'] },
		{ name: 'Fresh Produce', unit: 'item', words: ['apple', 'banana', 'tomato', 'onion', 'garlic', 'lettuce', 'spinach', 'avocado', 'berry', 'berries', 'lemon', 'lime', 'potato', 'carrot', 'broccoli', 'basil', 'cilantro', 'fruit', 'vegetable', 'produce', 'salad'] },
		{ name: 'Beverages', unit: 'bottle', words: ['coffee', 'espresso', 'tea', 'juice', 'soda', 'sparkling', 'seltzer', 'kombucha', 'water', 'cola', 'broth', 'beverage', 'drink', 'latte'] },
		{ name: 'Snacks & Bars', unit: 'pack', words: ['chip', 'chips', 'cracker', 'cookie', 'chocolate', 'almond', 'cashew', 'peanut', 'pretzel', 'granola', 'protein bar', 'popcorn', 'candy', 'snack', 'biscuit', 'trail mix'] },
		{ name: 'Condiments & Spices', unit: 'jar', words: ['ketchup', 'mustard', 'mayo', 'mayonnaise', 'hot sauce', 'soy sauce', 'vinegar', 'olive oil', 'oil', 'spice', 'pepper', 'salt', 'cinnamon', 'oregano', 'honey', 'jam', 'jelly', 'salsa', 'dressing', 'condiment', 'sauce'] },
		{ name: 'Pantry & Dry Goods', unit: 'item', words: ['pasta', 'spaghetti', 'rice', 'flour', 'sugar', 'oat', 'oats', 'cereal', 'bread', 'bagel', 'tortilla', 'bean', 'beans', 'lentil', 'chickpea', 'soup', 'noodle', 'quinoa', 'canned', 'cracker', 'baking'] }
	];
	const OTHER = { name: 'Other Groceries', unit: 'item' };

	function categorize(text)
	{
		const t = String(text || '').toLowerCase();
		const words = new Set(t.split(/[^\p{L}\p{N}]+/u));
		for (const c of CATEGORIES)
		{
			if (c.words.some((w) => (w.length <= 3 ? words.has(w) : t.includes(w)))) return c;
		}
		return OTHER;
	}

	// A Grocy group for a category: same name, else one sharing a category word, else one named in the product
	function suggestGroup(category, productName)
	{
		const groups = S.data.groups;
		const exact = groups.find((g) => g.name.toLowerCase() === category.name.toLowerCase());
		if (exact) return exact;
		const skip = new Set(['and', 'other', 'dry', 'goods', 'fresh']);
		const words = category.name.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 3 && !skip.has(w));
		const shared = groups.find((g) => words.some((w) => g.name.toLowerCase().includes(w)));
		if (shared) return shared;
		const n = String(productName || '').toLowerCase();
		return groups.find((g) => g.name.length >= 3 && n.includes(g.name.toLowerCase())) || null;
	}

	function unitFor(name)
	{
		const qus = S.data.qus;
		const n = String(name || '').toLowerCase();
		const q = qus.find((x) => x.name.toLowerCase() === n || (x.name_plural || '').toLowerCase() === n) || qus[0];
		return q ? q.id : 1;
	}

	// Where a new product goes when nothing chose a location, as on Android and iOS: the user's
	// "Default location for new products" (grocy's product_presets_location_id, -1 unset); for produce,
	// a fridge; a location named Default; else the first one added (the lowest id, not the first by name)
	function newProductLocation(locations, presetId, produce)
	{
		const locs = (locations || []).slice().sort((a, b) => a.id - b.id);
		const preset = parseInt(presetId, 10);
		return (preset > 0 && locs.find((l) => l.id == preset))
			|| (produce && locs.find((l) => /fridge|refrigerator/i.test(l.name)))
			|| locs.find((l) => /^default$/i.test(String(l.name || '').trim()))
			|| locs[0] || null;
	}
	const defaultLocation = (produce) => newProductLocation(S.data.locations, C.userSettings.product_presets_location_id, produce);

	// Creates a Grocy product. Grocy 4 has consume and price units; older Grocy refuses them.
	async function createProduct(fields)
	{
		const loc = fields.location_id || (defaultLocation() || {}).id;
		if (!loc) throw new Error('Add a location in Settings first, then try again.');
		const qu = fields.qu_id || unitFor('item');
		const body = Object.assign({ location_id: loc, qu_id_purchase: qu, qu_id_stock: qu, min_stock_amount: 0 }, fields);
		delete body.qu_id;
		Object.keys(body).forEach((k) => body[k] == null && delete body[k]);
		const modern = S.data.products.some((p) => 'qu_id_consume' in p) || !S.data.products.length;
		const withUnits = Object.assign({ qu_id_consume: qu, qu_id_price: qu }, body);
		const tries = modern ? [withUnits, body] : [body, withUnits];
		let last;
		for (const b of tries)
		{
			try
			{
				const r = await post('/objects/products', b);
				return parseInt(r.created_object_id, 10);
			}
			catch (e)
			{
				last = e;
				if (e.status !== 400) throw e;
			}
		}
		throw last;
	}

	// ---------------------------------------------------------------- external lookups

	// Basil Server asks Open Food Facts, Open Products Facts and UPCitemdb, in that order, and says what
	// the first that knows the barcode has. A 404 is no catalog knowing it (or lookup turned off since)
	async function basilLookup(code)
	{
		try
		{
			const r = await get(`/basil/barcode-lookup/${encodeURIComponent(code)}`);
			// The catalogs list brands with commas ("Ferrero, Nutella"): the first is the maker
			const brand = String(r && r.brand || '').split(',').map((b) => b.trim()).find(Boolean) || '';
			if (r && r.name) return { hit: { name: r.name, brand, notes: r.notes || '', categories: r.categories || '', image: r.image_url || '' } };
			return {};
		}
		catch (e) { return { networkError: !e.status || e.status >= 500 }; }
	}

	// Adds what a source knew about this barcode to Grocy; resolves with the new product's id
	async function addFromHit(code, hit)
	{
		const name = hit.name.slice(0, 120);
		const cat = categorize([name, hit.categories, hit.notes].join(' '));
		const group = suggestGroup(cat, name);
		const id = await createProduct({ name, description: hit.notes || null, product_group_id: group ? group.id : null, qu_id: unitFor(cat.unit),
			brand: C.productBrand && hit.brand ? hit.brand.slice(0, 80) : null });
		await post('/objects/product_barcodes', { product_id: id, barcode: code, amount: 1 });
		return { id, image: hit.image };
	}

	// Copies a picture from the web into Grocy, where the source allows it
	async function pictureFromUrl(productId, url)
	{
		const r = await fetch(url, { credentials: 'omit' });
		if (!r.ok) throw new Error('HTTP ' + r.status);
		const blob = await r.blob();
		if (blob.size > 10 * 1024 * 1024) throw new Error('too big');
		await B.setProductPicture(productId, blob);
	}

	Object.assign(B, { categorize, suggestGroup, unitFor, newProductLocation, defaultLocation, createProduct, basilLookup, addFromHit, pictureFromUrl });
})(window.Basil);
