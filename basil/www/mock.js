/* In-memory stand-in for Grocy's REST API, used by demo.html to preview Basil Web
 * without a server. Covers the endpoints Basil's scripts call. */
(function ()
{
	'use strict';

	const day = (n) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
	const NEVER = '2999-12-31';
	const clone = (x) => JSON.parse(JSON.stringify(x));

	const locations = [
		{ id: 1, name: 'Fridge', is_freezer: 0, active: 1 },
		{ id: 2, name: 'Freezer', is_freezer: 1, active: 1 },
		{ id: 3, name: 'Pantry', is_freezer: 0, active: 1 },
		{ id: 4, name: 'Basement', is_freezer: 0, active: 1 }
	];
	const product_groups = [
		{ id: 1, name: 'Dairy & Refrigerated', active: 1 },
		{ id: 2, name: 'Frozen Foods', active: 1 },
		{ id: 3, name: 'Snacks & Sweets', active: 1 },
		{ id: 4, name: 'Bread & Bakery', active: 1 },
		{ id: 5, name: 'Produce', active: 1 },
		{ id: 6, name: 'Pantry Staples', active: 1 },
		{ id: 7, name: 'Household & Cleaning', active: 1 }
	];
	const quantity_units = [
		{ id: 1, name: 'Piece', name_plural: 'Pieces' },
		{ id: 2, name: 'Pack', name_plural: 'Packs' },
		{ id: 3, name: 'Bottle', name_plural: 'Bottles' },
		{ id: 4, name: 'Can', name_plural: 'Cans' },
		{ id: 5, name: 'Loaf', name_plural: 'Loaves' },
		{ id: 6, name: 'Item', name_plural: 'Items' },
		{ id: 7, name: 'Tablespoon', name_plural: 'Tablespoons' },
		{ id: 8, name: 'Ounce', name_plural: 'Ounces' },
		{ id: 9, name: 'Pound', name_plural: 'Pounds' }
	];
	// Olive oil is kept by the bottle and measured by the tablespoon in recipes
	const quantity_unit_conversions_resolved = [{ id: 1, product_id: 21, from_qu_id: 3, to_qu_id: 7, factor: 33 }];
	const quantity_unit_conversions = [{ id: 1, product_id: 21, from_qu_id: 3, to_qu_id: 7, factor: 33 }, { id: 2, product_id: null, from_qu_id: 2, to_qu_id: 4, factor: 6 }];
	const shopping_locations = [{ id: 1, name: 'Costco', description: '' }, { id: 2, name: 'Corner market', description: '' }];

	// [id, name, emoji, group, location, qu, min stock, default due days, due_type, barcode]
	const P = [
		[1, 'Kraft Parmesan Cheese', '🧀', 1, 1, 3, 1, 90, 1, '0021000615261'],
		[2, 'Butter with Canola Oil', '🧈', 1, 1, 2, 1, 60, 1, '0034500151191'],
		[3, 'Whole Milk', '🥛', 1, 1, 3, 1, 10, 2, '0070852993201'],
		[4, 'Greek Yogurt, Plain', '🥣', 1, 1, 1, 2, 21, 2, '0894700010045'],
		[5, 'Large Brown Eggs', '🥚', 1, 1, 6, 6, 28, 1, '0072745000126'],
		[6, 'Dinosaur Chicken Nuggets', '🍗', 2, 2, 2, 1, 180, 1, '0042222110100'],
		[7, 'Meatballs in Sauce', '🍝', 2, 2, 2, 1, 120, 1, '0041303016787'],
		[8, 'Frozen Peas', '🫛', 2, 2, 2, 0, 240, 1, '0078414404044'],
		[9, 'Fruit Flavored Variety Pack', '🍬', 3, 3, 2, 0, 237, 1, '0016000487697'],
		[10, 'Tortilla Chips', '🌽', 3, 3, 2, 1, 60, 1, '0030000568439'],
		[11, 'Dark Chocolate Bar', '🍫', 3, 3, 1, 0, 300, 1, '0034000002467'],
		[12, 'Farmhouse White Bread', '🍞', 4, 3, 5, 1, 7, 1, '0014100079497'],
		[13, 'Bagels, Everything', '🥯', 4, 3, 2, 0, 6, 1, '0072250013123'],
		[14, 'Bananas', '🍌', 5, 3, 6, 3, 5, 1, '4011'],
		[15, 'Baby Spinach', '🥬', 5, 1, 2, 1, 5, 2, '0033383654018'],
		[16, 'Roma Tomatoes', '🍅', 5, 1, 6, 4, 7, 1, '4087'],
		[17, 'Avocados', '🥑', 5, 1, 6, 2, 4, 1, '4046'],
		[18, 'Jasmine Rice', '🍚', 6, 3, 2, 1, 720, 1, '0074683000221'],
		[19, 'Spaghetti', '🍝', 6, 3, 2, 1, 540, 1, '0076808280739'],
		[20, 'Crushed Tomatoes', '🥫', 6, 3, 4, 2, 600, 1, '0024000163022'],
		[21, 'Olive Oil', '🫒', 6, 3, 3, 1, 365, 1, '0041331024471'],
		[22, 'Chicken Breast', '🍗', 1, 1, 2, 1, 3, 2, '0026825000000'],
		[23, 'AA Batteries', '🔋', 7, 4, 2, 1, 0, 1, '0041333424019'],
		[24, 'Paper Towels', '🧻', 7, 4, 2, 2, 0, 1, '0037000889871'],
		[25, 'Dish Soap', '🧴', 7, 4, 3, 1, 0, 1, '0037000974195'],
		[26, 'Cheddar Cheese, Sharp', '🧀', 1, 1, 2, 1, 45, 1, '0021000604739'],
		[27, 'Lasagna, 4 Cheese', '🍲', 2, 1, 2, 0, 9, 2, '0013800139491'],
		// A leftover, as the Scan screen's Leftovers sheet makes them: no product group, no barcode
		[28, 'Leftover Chili', '🥘', null, 1, 6, 0, 4, 2, null]
	];
	const products = P.map(([id, name, emoji, g, l, q, min, due, dueType]) => ({
		id, name, _emoji: emoji, product_group_id: g, location_id: l, qu_id_stock: q, qu_id_purchase: q,
		min_stock_amount: min, default_best_before_days: due, due_type: dueType, active: 1, picture_file_name: null, description: '',
		qu_id_consume: q, qu_id_price: q, shopping_location_id: null, default_consume_location_id: null, parent_product_id: null, calories: null,
		quick_consume_amount: 1, quick_open_amount: 1, enable_tare_weight_handling: 0, tare_weight: 0, move_on_open: 0, treat_opened_as_out_of_stock: 1,
		cumulate_min_stock_amount_of_sub_products: 0, not_check_stock_fulfillment_for_recipes: 0, disable_open: 0, no_own_stock: 0, hide_on_stock_overview: 0,
		default_stock_label_type: 0, auto_reprint_stock_label: 0
	}));
	
	// Default stores, so Shop's store filter has something to show
	for (const [id, store] of [[2, 2], [3, 2], [5, 1], [7, 1], [21, 1], [24, 1], [25, 1]]) products[id - 1].shopping_location_id = store;

	// Brands, as Basil Server keeps them (grocy has none); Stock's search finds a product by its brand too
	for (const [id, brand] of [[6, 'Perdue'], [11, 'Lindt'], [13, 'Trader Joe’s'], [19, 'Barilla'], [20, 'Muir Glen']]) products[id - 1].brand = brand;

	// Stock entries: [product, amount, due in days (null = never), location, opened]
	let nextEntry = 1;
	let entries = [
		[1, 1, 85, 1, 1], [2, 1, 40, 1, 0], [3, 1, 2, 1, 1], [4, 1, 9, 1, 0], [4, 2, 16, 1, 0], [5, 4, 19, 1, 0],
		[6, 1, 0, 2, 0], [7, 2, 70, 2, 0], [8, 1, 150, 2, 1],
		[9, 1, 237, 3, 0], [11, 3, 210, 3, 0], [12, 2, 3, 3, 0], [13, 1, -1, 3, 1],
		[14, 2, 1, 3, 0], [15, 1, -2, 1, 1], [16, 3, 4, 1, 0], [17, 1, 2, 1, 0],
		[18, 2, 400, 3, 1], [19, 3, 380, 3, 0], [20, 1, 500, 3, 0], [21, 1, 200, 3, 1],
		[22, 2, 1, 1, 0], [23, 1, null, 4, 0], [24, 4, null, 4, 0], [25, 1, null, 4, 1],
		[26, 1, 25, 1, 0], [27, 1, 9, 1, 0], [28, 1, 3, 1, 0]
	].map(([product_id, amount, dueIn, location_id, open]) => ({
		id: nextEntry++, stock_id: 'demo' + nextEntry, product_id, amount, location_id, open,
		best_before_date: dueIn === null ? NEVER : day(dueIn), purchased_date: day(-10 - (product_id % 7)), price: null
	}));

	const shopping_lists = [{ id: 1, name: 'Shopping list' }, { id: 2, name: 'Costco run' }];
	let nextShop = 1;
	let shopping_list = [
		[1, 2, 1, 0, null], [1, 10, 1, 0, null], [1, 7, 1, 0, null], [1, 3, 2, 0, null], [1, 14, 6, 1, null],
		[1, null, 1, 0, 'Birthday candles'], [2, 24, 2, 0, null], [2, 21, 1, 0, 'The big tin']
	].map(([shopping_list_id, product_id, amount, done, note]) => ({ id: nextShop++, shopping_list_id, product_id, amount, done, note, qu_id: product_id ? products[product_id - 1].qu_id_purchase : null }));

	const recipes = [
		[1, 'Taco Night', '🌮', 4, '<p>Brown the chicken with a pinch of cumin.</p><p>Warm the chips, then pile on tomatoes, avocado and cheese.</p>'],
		[2, 'Chicken Florentine', '🍗', 2, '<p>Sear the chicken in olive oil, 6 minutes a side.</p><p>Wilt the spinach in the same pan and finish with parmesan.</p>'],
		[3, 'Crispy Chicken & Pico Rice Bowl', '🍚', 4, '<p>Cook the rice. Crisp the chicken.</p><p>Dice tomatoes and avocado for the pico and serve over the rice.</p>'],
		[4, 'Spaghetti & Meatballs', '🍝', 4, '<p>Simmer the meatballs in the crushed tomatoes for 20 minutes.</p><p>Boil the spaghetti and top with parmesan.</p>'],
		[5, 'Spinach Omelette', '🍳', 1, '<p>Whisk the eggs, pour into a hot buttered pan, add spinach and cheddar and fold.</p>'],
		[6, 'Avocado Toast', '🥑', 2, '<p>Toast the bread, smash the avocado on top, and add a fried egg.</p>']
	].map(([id, name, emoji, servings, description]) => ({ id, name, type: 'normal', _emoji: emoji, base_servings: servings, desired_servings: servings, description, picture_file_name: null, not_check_shoppinglist: 0 }));
	// Ingredients: [recipe, product, amount (in the product's stock unit), unit, group, note]
	let nextPos = 1;
	const recipes_pos = [
		[1, 22, 1, 2, '', ''], [1, 10, 1, 2, '', 'or taco shells'], [1, 16, 2, 6, 'Toppings', 'diced'], [1, 17, 1, 6, 'Toppings', ''], [1, 26, 1, 2, 'Toppings', 'shredded'],
		[2, 22, 1, 2, '', ''], [2, 15, 1, 2, '', ''], [2, 1, 1, 3, '', ''], [2, 21, 2 / 33, 7, '', ''],
		[3, 18, 1, 2, '', ''], [3, 22, 1, 2, '', ''], [3, 16, 2, 6, 'Pico', ''], [3, 17, 1, 6, 'Pico', ''],
		[4, 19, 1, 2, '', ''], [4, 7, 1, 2, '', ''], [4, 20, 1, 4, '', ''], [4, 1, 1, 3, '', 'to serve'],
		[5, 5, 3, 6, '', ''], [5, 15, 1, 2, '', 'a handful'], [5, 26, 1, 2, '', ''],
		[6, 12, 1, 5, '', ''], [6, 17, 1, 6, '', 'ripe'], [6, 5, 1, 6, '', '']
	].map(([recipe_id, product_id, amount, qu_id, ingredient_group, note]) => ({ id: nextPos++, recipe_id, product_id, amount, qu_id, ingredient_group: ingredient_group || null, note: note || null, variable_amount: null, only_check_single_unit_in_stock: 0, not_check_stock_fulfillment: 0, price_factor: 1 }));
	// A count of what's in a bag, as Basil Server writes one no unit converts: it checks a bag is in stock and reads
	// "12 chicken nuggets" (its editor offers "12 nuggets")
	recipes_pos.push({ id: nextPos++, recipe_id: 3, product_id: 6, amount: 1, qu_id: 2, ingredient_group: null, note: null, variable_amount: '12 chicken nuggets', only_check_single_unit_in_stock: 1, not_check_stock_fulfillment: 0, price_factor: 1 });
	const meal_plan_sections = [
		{ id: -1, name: '', sort_number: -1, time_info: '' },
		{ id: 1, name: 'Breakfast', sort_number: 1, time_info: '07:30' },
		{ id: 2, name: 'Dinner', sort_number: 3, time_info: '18:00' }
	];
	let nextMeal = 1;
	let meal_plan = [
		[-2, 'recipe', 1, 2, 4, 1], [-1, 'recipe', 2, 2, 2, 1], [0, 'recipe', 5, 1, 2, 0], [1, 'recipe', 3, 2, 4, 0],
		[2, 'note', null, 2, 0, 0, 'Leftovers'], [3, 'recipe', 4, 2, 4, 0], [5, 'product', null, 1, 0, 0, null, 13]
	].map(([offset, type, recipe_id, section_id, recipe_servings, done, note, product_id]) => ({
		id: nextMeal++, day: day(offset), type, recipe_id, section_id, recipe_servings, done, note: note || null,
		product_id: product_id || null, product_amount: product_id ? 1 : 0, product_qu_id: null
	}));

	// Chores and who does them
	const users = [{ id: 1, username: 'demo', display_name: 'Demo' }, { id: 2, username: 'sam', display_name: 'Sam' }];
	// Service accounts (a device or integration): Basil Server's /users leaves them out, Activity names them
	const serviceUsers = [{ id: 3, username: 'kitchen-capture', display_name: 'Kitchen Capture' }];
	// Basil Server's recipe requests: [recipe, user], each person once
	let requests = [[1, 2]];
	// The household's pantry staples (Basil Server's /basil/pantry-staples), null until saved
	let staples = null;
	const pantryStaples = () => ({ staples: staples || ['salt', 'pepper', 'cooking oil', 'water'], saved: staples != null,
		choices: ['salt', 'pepper', 'dried herbs', 'ground spices', 'cooking oil', 'olive oil', 'butter', 'flour', 'sugar', 'baking powder', 'baking soda', 'vinegar', 'soy sauce', 'rice', 'pasta', 'water', 'garlic', 'onions', 'eggs', 'milk'] });
	// Recipes shared as public links (Basil Server's /basil/recipes/{id}/share): recipe id -> token
	const shared = new Map();
	// Text-only ingredients (Basil Server's /basil/recipes/{id}/text-ingredients), linked to no product: recipe id -> list
	const textIngredients = new Map([['1', [{ name: 'tortillas', amount_text: '8', note: 'warmed' }, { name: 'cumin', amount_text: '1 pinch', note: null }]]]);
	const textState = (id) => ({ ingredients: (textIngredients.get(String(id)) || []).map((g) => Object.assign({}, g)) });
	const shareState = (id) => { const t = shared.get(String(id)); return t ? { shared: true, token: t, path: '/share/' + t, url: 'https://basil.example.org/share/' + t } : { shared: false, token: null, path: null, url: null }; };
	function recipeRequests()
	{
		const out = [];
		for (const r of recipes) {
			const by = requests.filter((q) => q[0] == r.id);
			if (by.length) out.push({ recipe_id: r.id, count: by.length, mine: by.some((q) => q[1] === 1), by: by.filter((q) => q[1] !== 1).map((q) => users.find((u) => u.id === q[1]).display_name).sort() });
		}
		return out.sort((a, b) => b.count - a.count);
	}
	const oneRequest = (id) => recipeRequests().find((q) => q.recipe_id == id) || { recipe_id: parseInt(id, 10), count: 0, mine: false, by: [] };
	// Recently added (Basil Server's basil_product_review): products waiting to be looked over (never a parent), by product id,
	// with when they were made, who made them and how they were connected. A new product waits too.
	const ago = (hours) => { const d = new Date(); d.setMinutes(d.getMinutes() - Math.round(hours * 60)); return d; };
	const review = new Map([
		[27, { hours: 1, by: 2, via: 'Basil Capture · Kitchen' }],
		[26, { hours: 5, by: 1, via: 'Pixel 8' }],
		[21, { hours: 28, by: 2, via: 'Basil Bulk · Garage' }],
		[25, { hours: 75, by: null, via: null }]
	]);
	// Open Food Facts, as the server reports it (Basil Server's /basil/off/products/{id}): it knows the cheddar, without a
	// brand or photos, and nothing else; each send and Not this one is remembered, as basil_off_contributions is
	const OFF_FIELDS = ['product_name', 'brands', 'quantity'], OFF_PHOTOS = ['front', 'ingredients', 'nutrition'];
	const offKnown = new Map([['0021000604739', { fields: { product_name: 'Sharp Cheddar', brands: null, quantity: '8 oz' }, images: {} }]]);
	const offTries = [];
	function offPreview(id)
	{
		const p = products.find((x) => x.id == id);
		if (!p) throw err(404, `There is no product ${id}`);
		const prefill = { product_name: p.name, brands: p.brand || null, quantity: null };
		const barcodes = product_barcodes.filter((b) => b.product_id == id && /^\d{6,14}$/.test(b.barcode)).map((b) =>
		{
			const off = offKnown.get(b.barcode) || null;
			const missing_fields = OFF_FIELDS.filter((f) => !off || !off.fields[f]);
			const missing_images = OFF_PHOTOS.filter((f) => !off || !off.images[f]);
			const contributions = offTries.filter((t) => t.barcode === b.barcode).slice().reverse();
			const declined = contributions.some((t) => t.status === 'declined');
			const would_fill = {};
			missing_fields.forEach((f) => { if (prefill[f]) would_fill[f] = prefill[f]; });
			return { barcode: b.barcode, reachable: true, known: !!off, off, missing_fields, missing_images, would_fill, contributions, declined,
				offer: !declined && !!(missing_fields.length || missing_images.length) };
		});
		return { product_id: p.id, name: p.name, server: 'world.openfoodfacts.net', prefill, barcodes, offer: barcodes.some((b) => b.offer) };
	}
	function offSend(id, body)
	{
		const b = offPreview(id).barcodes.find((x) => x.barcode === body.barcode);
		if (!b) throw err(400, `${body.barcode || 'That'} isn't one of this product's barcodes that Open Food Facts could know`);
		if (body.confirmed !== true) throw err(400, 'Confirm that you took these photos and read these details off the package');
		if (!body.photos || !body.photos.front) throw err(400, 'A front photo of the package, taken now, is needed');
		const fields = {};
		b.missing_fields.forEach((f) => { if (body[f]) fields[f] = body[f]; });
		const images = Object.keys(body.photos).filter((k) => b.missing_images.includes(k));
		if (!b.known && !fields.product_name) throw err(400, 'A new product needs its name, as printed on the package');
		if (!Object.keys(fields).length && !images.length) throw err(409, 'Open Food Facts already has all of that');
		const off = offKnown.get(b.barcode) || { fields: {}, images: {} };
		Object.assign(off.fields, fields);
		images.forEach((k) => { off.images[k] = true; });
		offKnown.set(b.barcode, off);
		const skipped = OFF_FIELDS.filter((f) => body[f] && !(f in fields)).concat(Object.keys(body.photos).filter((k) => !images.includes(k)));
		const t = { id: offTries.length + 1, barcode: b.barcode, status: 'sent', fields, images, server: 'world.openfoodfacts.net', error: null,
			created: stamp(new Date()), created_by: 1, created_by_name: 'Demo user' };
		offTries.push(t);
		return { id: t.id, status: 'sent', barcode: b.barcode, server: t.server, created: !b.known, fields, images, skipped, error: null };
	}

	function recentProducts()
	{
		const rows = [...review.entries()].map(([id, r]) => [products.find((p) => p.id === id), r]).filter(([p]) => p && !+p.no_own_stock)
			// Produce from the produce picker (a PLU barcode) never waits, as on Basil Server
			.filter(([p]) => !product_barcodes.some((b) => b.product_id == p.id && /^(\d{4}|9\d{4})$/.test(b.barcode)))
			.sort((a, b) => a[1].hours - b[1].hours);
		return rows.map(([p, r]) => ({ id: p.id, name: p.name, brand: p.brand || null, product_group_id: p.product_group_id, location_id: p.location_id,
			picture_file_name: p.picture_file_name, active: p.active == 1, created: stamp(ago(r.hours)), created_by: r.by,
			created_by_name: r.by ? (users.find((u) => u.id === r.by) || {}).display_name || null : null, created_via: r.via }));
	}
	// Activity (Basil Server's /basil/activity): stock booked here, the new products above, chores done, what's on the
	// lists and the meal plan, Warranties' items, and a few admin entries, newest first, every source to the demo user
	const journal = [
		{ hours: 0.5, product_id: 5, kind: 'consume', amount: 2, by: 2, via: 'Pixel 8' },
		{ hours: 2, product_id: 2, kind: 'add', amount: 1, by: 1, via: 'Basil Capture · Kitchen' },
		{ hours: 26, product_id: 17, kind: 'consume', amount: 1, spoiled: true, by: 2, via: 'Basil Web' },
		{ hours: 30, product_id: 9, kind: 'transfer', amount: 1, by: 1, via: 'Basil Web', to: 2 },
		{ hours: 50, product_id: 14, kind: 'open', amount: 1, by: 2, via: 'Pixel 8' }
	];
	const made = [...review.entries()].map(([id, r]) => ({ id, ...r }));
	// The journal as grocy's stock_log, for a product's History (sabourinj/Basil#20): one booking each
	const txOf = (j, i) => j.tid || 'seed' + (i + 1);
	const LOG_TYPES = { add: 'purchase', consume: 'consume', open: 'product-opened', transfer: 'transfer_to', inventory: 'inventory-correction' };
	function stockLog()
	{
		return journal.map((j, i) =>
		{
			const p = products.find((x) => x.id == j.product_id);
			return { id: i + 1, transaction_id: txOf(j, i), product_id: j.product_id, amount: j.kind === 'consume' ? -j.amount : j.amount,
				transaction_type: LOG_TYPES[j.kind] || j.kind, spoiled: j.spoiled ? 1 : 0, undone: j.undone ? 1 : 0,
				row_created_timestamp: j.at || stamp(ago(j.hours)), user_id: j.by, location_id: j.to || (p && p.location_id) };
		});
	}
	// Dashboards (Basil Server's /basil/dashboard): made-up figures for stock and Warranties, the same shape as the server's
	function dashboardBoard(params)
	{
		const days = parseInt(params.get('days'), 10) || 30;
		const day = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
		const n = days <= 14 ? days : days <= 120 ? Math.ceil(days / 7) : 12;
		const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
		const buckets = Array.from({ length: n }, (_, i) =>
		{
			const d = new Date(); d.setDate(d.getDate() - Math.round(((n - 1 - i) * days) / n));
			return { label: days <= 14 ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()] : days <= 120 ? `${mon[d.getMonth()]} ${d.getDate()}` : mon[d.getMonth()] };
		});
		const scale = days / 30;
		const wave = (base, k) => buckets.map((_, i) => Math.max(0, Math.round(base * (1 + 0.45 * Math.sin(i * 1.7 + k)))));
		const spent = wave(62 * scale * 30 / n / 4.3, 0.4);
		const kpi = (key, label, kind, value, previous, better, detail) => ({ key, label, kind, value, previous, better: better || null, unit: null, detail: detail || null });
		const stock = { key: 'stock', title: 'Stock', entity_id: null,
			kpis: [
				kpi('spent', 'Spent', 'money', Math.round(268 * scale), Math.round(301 * scale), 'down', `${Math.round(19 * scale)} purchases`),
				kpi('thrown_out', 'Thrown out', 'percent', 8.3, 12.5, 'down', `${Math.round(3 * scale)} of ${Math.round(36 * scale)} things finished`),
				kpi('thrown_out_value', 'Money thrown out', 'money', Math.round(14 * scale), Math.round(11 * scale), 'down'),
				kpi('used_in_time', 'Used in time', 'percent', 86, 79, 'up', `${Math.round(18 * scale)} of ${Math.round(21 * scale)} things with a date`),
				kpi('bought', 'Bought', 'count', Math.round(19 * scale), Math.round(22 * scale)),
				kpi('used', 'Used', 'count', Math.round(33 * scale), Math.round(30 * scale)),
				// Basil Server adds it where it has an Open Food Facts account (#54)
				kpi('off_shared', 'Shared with Open Food Facts', 'count', Math.round(4 * scale), Math.round(2 * scale), 'up', `${Math.round(9 * scale)} photos · 12 in all`)
			],
			charts: [
				{ key: 'spent', title: 'Spent', type: 'bars', kind: 'money', series: [{ label: 'Spent', values: spent }] },
				{ key: 'used_thrown', title: 'Used and thrown out', type: 'bars', kind: 'count', series: [{ label: 'Used', values: wave(33 * scale / n, 1) }, { label: 'Thrown out', values: wave(3 * scale / n + 0.3, 2.2) }] },
				{ key: 'spent_by_group', title: 'Spent by group', type: 'breakdown', kind: 'money', rows: [['Dairy', 84], ['Vegetables', 61], ['Meat', 57], ['Snacks', 38], ['No group', 28]].map(([label, v]) => ({ label, value: Math.round(v * scale) })) },
				{ key: 'thrown_most', title: 'Thrown out most', type: 'breakdown', kind: 'count', rows: [{ label: 'Milk', value: 2 }, { label: 'Spinach', value: 1 }] }
			] };
		const warranties = { key: 'entity:1', title: 'Warranties', entity_id: 1,
			kpis: [kpi('added', 'Added', 'count', Math.max(1, Math.round(2 * scale)), Math.round(1 * scale), null)],
			charts: [{ key: 'added', title: 'Added', type: 'bars', kind: 'count', series: [{ label: 'Added', values: buckets.map((_, i) => (i % 3 === 1 ? 1 : 0)) }] }] };
		return { days, from: day(days - 1), to: day(0), previous_from: day(2 * days - 1), previous_to: day(days), bucket: days <= 14 ? 'day' : days <= 120 ? 'week' : 'month',
			buckets, currency: 'USD', sections: [stock, warranties] };
	}
	// ...and Gemini's insights on one section (/basil/dashboard/insights), written here instead
	function dashboardInsights(params)
	{
		const section = params.get('section'), days = parseInt(params.get('days'), 10) || 30;
		const period = days === 365 ? 'year' : days === 7 ? 'week' : `${days} days`, was = days === 365 || days === 7 ? `the ${period} before` : 'the period before';
		const insights = section === 'stock' ? [
			{ tone: 'good', text: `You threw out 8% of what you finished in the last ${period}, down from 13% ${was}.` },
			{ tone: 'good', text: 'Spending fell about 11%, with dairy still the biggest share at a third of the total.' },
			{ tone: 'bad', text: 'Milk was thrown out most; buying a smaller size may help.' },
			{ tone: 'neutral', text: 'Used in time rose to 86% of things with a date.' }
		] : section === 'entity:1' ? [
			{ tone: 'neutral', text: `A couple of warranties were added in the last ${period}, one more than ${was}.` }
		] : null;
		if (!insights) throw err(404, 'No such dashboard section');
		return { section, days, from: null, to: null, insights, model: 'gemini-flash-latest', generated_at: new Date().toISOString(), cached: !/[?&]refresh=1/.test('?' + params.toString()) };
	}
	function activityFeed(params)
	{
		const name = (id) => (users.concat(serviceUsers).find((u) => u.id == id) || {}).display_name || null;
		const pname = (id) => (products.find((p) => p.id == id) || {}).name || 'a product';
		const lname = (id) => (locations.find((l) => l.id == id) || {}).name || '';
		const unit = (p, n) => { const q = quantity_units.find((u) => u.id == (p && p.qu_id_stock)); return q ? (n == 1 ? q.name : q.name_plural || q.name) : ''; };
		const items = [];
		const add = (source, id, at, text, detail, user_id, via, extra) => items.push(Object.assign({ id, source, at, text, detail: detail || null,
			user_id: user_id || null, user_name: name(user_id), via: via || null, undone: false }, extra || {}));
		journal.forEach((j, i) =>
		{
			const p = products.find((x) => x.id == j.product_id);
			const amt = `${j.amount} ${unit(p, j.amount)}`.trim();
			const words = { add: [`Added ${pname(j.product_id)}`, [amt, lname(p && p.location_id)].filter(Boolean).join(' · ')],
				consume: [j.spoiled ? `Threw out ${pname(j.product_id)}` : `Used ${pname(j.product_id)}`, amt],
				open: [`Opened ${pname(j.product_id)}`, amt], transfer: [`Moved ${pname(j.product_id)}`, `${amt} to ${lname(j.to)}`],
				inventory: [`Corrected ${pname(j.product_id)}`, amt] }[j.kind] || [`${j.kind} ${pname(j.product_id)}`, amt];
			add('stock', 'stock_log:' + (i + 1), stamp(ago(j.hours)), words[0], words[1], j.by, j.via,
				{ product_id: j.product_id, transaction_id: txOf(j, i), undone: !!j.undone });
		});
		made.forEach((r) => { const p = products.find((x) => x.id === r.id); if (p && !+p.no_own_stock) add('products', 'product:' + r.id, stamp(ago(r.hours)), `Created ${p.name}`,
			[p.brand, (product_groups.find((g) => g.id == p.product_group_id) || {}).name].filter(Boolean).join(' · '), r.by, r.via, { product_id: r.id, needs_review: review.has(r.id) }); });
		chores_log.forEach((l) => add('chores', 'chores_log:' + l.id, l.tracked_time, `${l.skipped ? 'Skipped' : 'Did'} ${(chores.find((c) => c.id == l.chore_id) || {}).name || 'a chore'}`,
			'', l.done_by_user_id, l.done_by_user_id == 2 ? 'Pixel 8' : 'Basil Web', { undone: !!l.undone }));
		shopping_list.forEach((s) => add('shopping', 'shopping_list:' + s.id, stamp(ago(s.id * 7)), `Put ${s.product_id ? pname(s.product_id) : s.note} on ${(shopping_lists.find((l) => l.id == s.shopping_list_id) || {}).name}`,
			s.done ? 'Checked off' : '', s.id % 2 ? 1 : 2, s.id % 2 ? 'Basil Web' : 'Pixel 8', { product_id: s.product_id }));
		meal_plan.forEach((m) => add('meal_plan', 'meal_plan:' + m.id, stamp(ago(m.id * 11 + 3)), `Planned ${m.type === 'recipe' ? (recipes.find((r) => r.id == m.recipe_id) || {}).name : m.type === 'product' ? pname(m.product_id) : m.note}`,
			`For ${new Date(m.day + 'T12:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}`, 1, 'Basil Web'));
		userobjects.filter((o) => o.userentity_id == 1).forEach((o) => add('entity:1', 'userobjects:' + o.id, stamp(ago(o.id * 40)), 'Added an item', o.basil_code || '', 1, 'Basil Web', { object_id: o.id }));
		add('admin', 'basil_devices:1', stamp(ago(60)), 'Paired Kitchen', 'Basil Capture', 1, 'Basil Web');
		add('stock', 'stock_log:900', stamp(ago(5)), `Added ${pname(1)}`, '1 · Scanned', 3, 'Basil Capture · Kitchen', { product_id: 1 });
		add('admin', 'sessions:4', stamp(ago(3)), 'Signed in', 'Chrome on Mac', 2, null);
		// Meals the school menu sync added: no one, from "School menus"
		[['Chicken Fingers', 1], ['Cheese Pizza / Pepperoni Pizza', 2]].forEach(([dish, n]) => add('meal_plan', 'meal_plan:' + (900 + n), stamp(ago(n * 6 + 1)), `Planned ${dish}`,
			`For ${new Date(Date.now() + n * 86400000).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} · Kids Lunch`, null, 'School menus'));
		const sources = [['products', 'New products'], ['stock', 'Stock'], ['shopping', 'Shopping'], ['meal_plan', 'Meal plan'], ['chores', 'Chores'], ['entity:1', 'Warranties'], ['admin', 'Admin']]
			.map(([id, label]) => ({ id, label }));
		const wanted = params.get('sources') ? params.get('sources').split(',') : null;
		// Any of each filter's values; every filter set applies (Basil Server's services/activity.py)
		const who = params.getAll('user'), vias = params.getAll('via').concat(params.get('via_none') ? [null] : []);
		const since = params.get('since'), until = params.get('until');
		const words = (params.get('q') || '').toLowerCase().split(/\s+/).filter(Boolean);
		const says = (e) => [e.text, e.detail, e.user_name, e.via].filter(Boolean).join(' ').toLowerCase();
		let list = items.filter((e) => (!wanted || wanted.includes(e.source))
			&& (!who.length || who.some((u) => (u === 'none' ? e.user_id == null : e.user_id == u)))
			&& (!vias.length || vias.includes(e.via)) && (!since || e.at.slice(0, 10) >= since) && (!until || e.at.slice(0, 10) <= until)
			&& words.every((w) => says(e).includes(w)))
			.sort((a, b) => (b.at + b.id).localeCompare(a.at + a.id));
		const before = params.get('before');
		if (before) { const [bat, bid] = before.split('|'); list = list.filter((e) => e.at < bat || (e.at === bat && e.id < bid)); }
		const limit = parseInt(params.get('limit'), 10) || 100;
		const page = list.slice(0, limit);
		const last = page[page.length - 1];
		const people = users.concat(serviceUsers).map((u) => ({ id: u.id, name: name(u.id) })).filter((p) => p.name);
		const devices = [...new Set(items.map((e) => e.via).filter(Boolean))].sort((a, b) => a.localeCompare(b));
		return { sources, items: page, next: list.length > limit && last ? `${last.at}|${last.id}` : null, waiting: recentProducts().length,
			people, devices };
	}
	const stamp = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:00`;
	const at = (days, hh, mm) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hh || 0, mm || 0, 0, 0); return stamp(d); };
	// [id, name, period, interval, config, day of month, date only, assignment, consume product, amount, notes]
	const chores = [
		[1, 'Water the plants', 'weekly', 1, 'monday,thursday', 0, 1, 'no-assignment', null, null, 'The fern by the window likes a bit extra.'],
		[2, 'Change the bed sheets', 'weekly', 2, 'sunday', 0, 1, 'in-alphabetical-order', null, null, ''],
		[3, 'Take out the recycling', 'weekly', 1, 'tuesday', 0, 1, 'who-least-did-first', null, null, 'Bins go out the night before.'],
		[4, 'Clean the fridge', 'monthly', 1, '', 1, 1, 'no-assignment', 24, 1, 'Toss anything past its date first.'],
		[5, 'Descale the kettle', 'adaptive', 1, '', 0, 1, 'no-assignment', null, null, ''],
		[6, 'Replace the water filter', 'manually', 1, '', 0, 1, 'no-assignment', null, null, ''],
		[7, 'Feed the fish', 'daily', 1, '', 0, 0, 'random', null, null, 'A pinch, not a handful.']
	].map(([id, name, period_type, period_interval, period_config, period_days, track_date_only, assignment_type, product_id, product_amount, description]) => ({
		id, name, description, period_type, period_interval, period_config, period_days, track_date_only, rollover: 0, active: 1,
		assignment_type, assignment_config: assignment_type === 'no-assignment' ? '' : '1,2', next_execution_assigned_to_user_id: assignment_type === 'no-assignment' ? null : id % 2 + 1,
		consume_product_on_execution: product_id ? 1 : 0, product_id, product_amount, start_date: at(-60, period_type === 'daily' ? 8 : 0)
	}));
	let nextChoreLog = 1;
	const chores_log = [[1, -2], [1, -5], [2, -15], [3, -1], [3, -8], [4, -10], [5, -20], [5, -50], [6, -120], [7, -1, 8]].map(([chore_id, ago, hh]) => ({
		id: nextChoreLog++, chore_id, tracked_time: at(ago, hh || 0), done_by_user_id: ago % 2 ? 1 : 2, skipped: 0, undone: 0
	}));

	// Barcodes, as Grocy keeps them
	let nextBarcode = 1;
	const product_barcodes = P.filter((p) => p[9]).map((p) => ({ id: nextBarcode++, product_id: p[0], barcode: p[9], amount: null, qu_id: null, note: '' }));
	// A multipack: 6 cans of crushed tomatoes
	product_barcodes.push({ id: nextBarcode++, product_id: 20, barcode: '0024000163046', amount: 6, qu_id: null, note: '6-pack' });

	// Userfields: definitions, and values by "entity:id"
	let nextUserfield = 1;
	const userfields = [];
	const ufValues = new Map();
	ufValues.set('products:25', { do_not_buy: '1' });
	ufValues.set('products:28', { leftover: '1' });
	ufValues.set('product_groups:5', { expiration_strategy: 'ai_estimate' });

	// Custom entities: lists of the household's own, with their fields and items
	const userentities = [
		{ id: 1, name: 'warranties', caption: 'Warranties', description: 'What’s covered, and until when', show_in_sidebar_menu: 1, icon_css_class: '', code_prefix: 'WR', code_next: 3, codes_on_cards: 1 },
		{ id: 2, name: 'paint', caption: 'Paint colors', description: 'For touch-ups', show_in_sidebar_menu: 0, icon_css_class: '', code_prefix: null, code_next: 1, codes_on_cards: 1 }
	];
	const entityField = (entity, name, caption, type, sort, config, required, onLabel) => userfields.push({ id: nextUserfield++, entity: 'userentity-' + entity, name, caption, type, sort_number: sort, config: config || null, input_required: required ? 1 : 0, show_as_column_in_tables: 1, default_value: null, on_label: onLabel ? 1 : 0 });
	entityField('warranties', 'item', 'Item', 'text-single-line', 10, null, true, true);
	entityField('warranties', 'store', 'Store', 'preset-list', 20, 'Costco\nTarget\nAmazon\nHome Depot', false, true);
	entityField('warranties', 'expires', 'Covered until', 'date', 30);
	entityField('warranties', 'price', 'Price', 'number-currency', 40);
	entityField('warranties', 'registered', 'Registered', 'checkbox', 50);
	entityField('warranties', 'notes', 'Notes', 'text-multi-line', 60);
	entityField('paint', 'room', 'Room', 'text-single-line', 10, null, true);
	entityField('paint', 'color', 'Color', 'text-single-line', 20);
	entityField('paint', 'finish', 'Finish', 'preset-list', 30, 'Flat\nEggshell\nSatin\nSemi-gloss');
	entityField('paint', 'where', 'Where to buy', 'link-with-title', 40);
	// basil_code: Basil Server's item labels (each item's own code, unique across every list)
	const userobjects = [{ id: 1, userentity_id: 1, basil_code: 'WR-0001' }, { id: 2, userentity_id: 1, basil_code: 'WR-0002' }, { id: 3, userentity_id: 1, basil_code: null },
		{ id: 6, userentity_id: 2, basil_code: null }, { id: 7, userentity_id: 2, basil_code: null },
		{ id: 4, userentity_id: 2, basil_code: 'PAINT-17' }, { id: 5, userentity_id: 2, basil_code: null }];
	ufValues.set('userentity-warranties:1', { item: 'Dishwasher', store: 'Home Depot', expires: day(400), price: '649', registered: '1', notes: 'Model DW80R. Receipt in the kitchen drawer.' });
	ufValues.set('userentity-warranties:2', { item: 'Stand mixer', store: 'Costco', expires: day(45), price: '299.99', registered: '0' });
	ufValues.set('userentity-warranties:3', { item: 'Headphones', store: 'Amazon', expires: day(-20), price: '179', registered: '1' });
	ufValues.set('userentity-paint:4', { room: 'Living room', color: 'Swiss Coffee', finish: 'Eggshell', where: JSON.stringify({ title: 'Paint store', link: 'https://example.com/paint' }) });
	ufValues.set('userentity-paint:5', { room: 'Bathroom', color: 'Sea Salt', finish: 'Semi-gloss' });
	ufValues.set('userentity-paint:6', { room: 'Living room', color: 'Agreeable Gray', finish: 'Flat' });
	ufValues.set('userentity-paint:7', { room: 'Kitchen', color: 'Alabaster', finish: 'Satin' });

	// ------------------------------------------------------------ derived views

	const product = (id) => products.find((p) => p.id == id);
	const locName = (id) => (locations.find((l) => l.id == id) || {}).name || '';

	function currentStock()
	{
		const byProduct = new Map();
		for (const e of entries)
		{
			if (e.amount <= 0) continue;
			const row = byProduct.get(e.product_id) || { product_id: e.product_id, amount: 0, amount_opened: 0, best_before_date: NEVER, is_aggregated_amount: 0 };
			row.amount += e.amount;
			if (e.open) row.amount_opened += e.amount;
			if (e.best_before_date < row.best_before_date) row.best_before_date = e.best_before_date;
			byProduct.set(e.product_id, row);
		}
		return [...byProduct.values()].filter((r) => product(r.product_id)).map((r) => Object.assign(r, { amount_aggregated: r.amount, amount_opened_aggregated: r.amount_opened, product: product(r.product_id) }));
	}

	function stockLocations()
	{
		const m = new Map();
		for (const e of entries)
		{
			if (e.amount <= 0) continue;
			const k = e.product_id + ':' + e.location_id;
			const row = m.get(k) || { id: 1, product_id: e.product_id, location_id: e.location_id, location_name: locName(e.location_id), amount: 0 };
			row.amount += e.amount;
			m.set(k, row);
		}
		return [...m.values()];
	}

	function missing()
	{
		const stock = currentStock();
		return products.filter((p) => p.min_stock_amount > 0).map((p) =>
		{
			const s = stock.find((x) => x.product_id == p.id);
			const have = s ? s.amount : 0;
			return { id: p.id, name: p.name, amount_missing: p.min_stock_amount - have, is_partly_in_stock: have > 0 ? 1 : 0 };
		}).filter((m) => m.amount_missing > 0);
	}

	// Grocy's recipes_pos_resolved: each ingredient scaled to the servings wanted, against stock
	const stockOf = (pid) => entries.filter((e) => e.product_id == pid).reduce((a, e) => a + e.amount, 0);
	const listedOf = (pid) => shopping_list.filter((i) => i.product_id == pid && i.done != 1).reduce((a, i) => a + (parseFloat(i.amount) || 0), 0);
	function resolvedPositions()
	{
		return recipes_pos.map((rp) =>
		{
			const r = recipes.find((x) => x.id == rp.recipe_id);
			if (!r) return null;
			const need = rp.amount * (r.desired_servings || 1) / (r.base_servings || 1);
			const have = stockOf(rp.product_id), listed = listedOf(rp.product_id);
			return {
				id: rp.id, recipe_pos_id: rp.id, recipe_id: r.id, product_id: rp.product_id, recipe_amount: need, stock_amount: have,
				need_fulfilled: have >= need - 1e-9 ? 1 : 0, missing_amount: Math.max(0, need - have), amount_on_shopping_list: listed,
				need_fulfilled_with_shopping_list: have + listed >= need - 1e-9 ? 1 : 0, qu_id: rp.qu_id, costs: need * 0.9, is_nested_recipe_pos: 0,
				ingredient_group: rp.ingredient_group, note: rp.note, recipe_variable_amount: rp.variable_amount, product_name: (product(rp.product_id) || {}).name
			};
		}).filter(Boolean);
	}
	function fulfillment()
	{
		const all = resolvedPositions();
		const soon = day(5);
		return recipes.map((r) =>
		{
			const mine = all.filter((x) => x.recipe_id == r.id);
			return {
				recipe_id: r.id, need_fulfilled: mine.every((x) => x.need_fulfilled) ? 1 : 0, need_fulfilled_with_shopping_list: mine.every((x) => x.need_fulfilled_with_shopping_list) ? 1 : 0,
				missing_products_count: mine.filter((x) => !x.need_fulfilled).length, product_names_comma_separated: mine.map((x) => x.product_name).join(',') || null, costs: mine.reduce((a, x) => a + x.costs, 0),
				due_score: mine.filter((x) => entries.some((e) => e.product_id == x.product_id && e.best_before_date <= soon)).length * 10
			};
		});
	}

	// Grocy's chores_current: when each chore is next due, from its schedule and when it was last done
	const choreLog = (id) => chores_log.filter((l) => l.chore_id == id && !l.undone).sort((a, b) => b.tracked_time.localeCompare(a.tracked_time));
	const asDate = (t) => new Date(t.replace(' ', 'T'));
	const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
	function nextDue(c)
	{
		if (c.rescheduled_date) return c.rescheduled_date;
		if (c.period_type === 'manually') return '2999-12-31 23:59:59';
		const last = choreLog(c.id)[0];
		const start = asDate(c.start_date);
		const from = last ? asDate(last.tracked_time) : null;
		const n = parseInt(c.period_interval, 10) || 1;
		let d;
		if (!from) d = new Date(start);
		else if (c.period_type === 'hourly') d = new Date(from.getTime() + n * 3600000);
		else if (c.period_type === 'daily') { d = new Date(from); d.setDate(d.getDate() + n); d.setHours(start.getHours(), start.getMinutes(), 0, 0); }
		else if (c.period_type === 'weekly')
		{
			const on = String(c.period_config).split(',');
			d = new Date(from);
			d.setDate(d.getDate() + 1 + (n - 1) * 7);
			for (let i = 0; i < 7 && !on.includes(DAYS[d.getDay()]); i++) d.setDate(d.getDate() + 1);
		}
		else if (c.period_type === 'monthly') { d = new Date(from.getFullYear(), from.getMonth() + n, c.period_days || 1); }
		else if (c.period_type === 'yearly') { d = new Date(from); d.setFullYear(d.getFullYear() + n); }
		else
		{
			// Adaptive: the average gap between the times it was done
			const log = choreLog(c.id);
			const gap = log.length > 1 ? (asDate(log[0].tracked_time) - asDate(log[log.length - 1].tracked_time)) / (log.length - 1) : 14 * 86400000;
			d = new Date(from.getTime() + gap);
		}
		if (c.track_date_only == 1 || c.period_type !== 'hourly' && c.period_type !== 'daily') d.setHours(0, 0, 0, 0);
		if (c.rollover == 1 && d < new Date(day(0) + 'T00:00:00')) return day(0) + ' 00:00:00';
		return stamp(d);
	}
	function choresCurrent()
	{
		return chores.map((c) =>
		{
			const last = choreLog(c.id)[0];
			const who = users.find((u) => u.id == c.next_execution_assigned_to_user_id) || null;
			return {
				id: c.id, chore_id: c.id, chore_name: c.name, last_tracked_time: last ? last.tracked_time : null, track_date_only: c.track_date_only,
				next_estimated_execution_time: nextDue(c), next_execution_assigned_to_user_id: c.next_execution_assigned_to_user_id, is_rescheduled: c.rescheduled_date ? 1 : 0, is_reassigned: c.rescheduled_next_execution_assigned_to_user_id ? 1 : 0,
				next_execution_assigned_user: who
			};
		});
	}
	// Whose turn is next: the next in the list, or whoever did it least
	function assignNext(c)
	{
		const ids = String(c.assignment_config || '').split(',').filter(Boolean).map(Number);
		if (c.assignment_type === 'no-assignment' || !ids.length) { c.next_execution_assigned_to_user_id = null; return; }
		const counts = ids.map((id) => chores_log.filter((l) => l.chore_id == c.id && !l.undone && l.done_by_user_id == id).length);
		if (c.assignment_type === 'who-least-did-first') c.next_execution_assigned_to_user_id = ids[counts.indexOf(Math.min(...counts))];
		else if (c.assignment_type === 'random') c.next_execution_assigned_to_user_id = ids[Math.floor(Math.random() * ids.length)];
		else c.next_execution_assigned_to_user_id = ids[(ids.indexOf(c.next_execution_assigned_to_user_id) + 1) % ids.length];
	}

	function details(id)
	{
		const p = product(id);
		if (!p) throw err(400, 'Product does not exist or is inactive');
		const s = currentStock().find((x) => x.product_id == id);
		return {
			product: withUserfields('products', p),
			stock_amount: s ? s.amount : 0,
			stock_amount_opened: s ? s.amount_opened : 0,
			next_due_date: s ? s.best_before_date : null,
			location: locations.find((l) => l.id == p.location_id),
			default_location: locations.find((l) => l.id == p.location_id),
			quantity_unit_stock: quantity_units.find((q) => q.id == p.qu_id_stock),
			last_price: [1, 2, 3, 12, 18, 21].includes(p.id) ? 2.49 + p.id / 10 : null
		};
	}

	function err(status, message)
	{
		const e = new Error(message);
		e.status = status;
		return e;
	}

	// ------------------------------------------------------------ stock bookings

	const transactions = new Map();
	let nextTx = 1;

	function book(id, kind, body)
	{
		const p = product(id);
		if (!p) throw err(400, 'Product does not exist or is inactive');
		const amount = parseFloat(body.amount) || 1;
		const tid = 'tx' + nextTx++;
		transactions.set(tid, clone(entries));
		let mine = entries.filter((e) => e.product_id == id && e.amount > 0).sort((a, b) => b.open - a.open || a.best_before_date.localeCompare(b.best_before_date));
		if (body.stock_entry_id) mine = mine.filter((e) => e.stock_id === body.stock_entry_id);
		const log = (extra) => [Object.assign({ id: nextTx, transaction_id: tid, product_id: p.id, amount }, extra || {})];

		if (kind === 'add')
		{
			const e = {
				id: nextEntry++, stock_id: 'demo' + nextEntry, product_id: p.id, amount, location_id: body.location_id || p.location_id, open: 0,
				best_before_date: body.best_before_date || (p.default_best_before_days > 0 ? day(p.default_best_before_days) : NEVER),
				purchased_date: body.purchased_date || day(0), price: body.price || null
			};
			entries.push(e);
			return log({ stock_id: e.stock_id, location_id: e.location_id });
		}
		if (kind === 'consume')
		{
			if (body.location_id) mine = mine.filter((e) => e.location_id == body.location_id);
			let left = amount;
			if (mine.reduce((a, e) => a + e.amount, 0) < amount) throw err(400, 'Amount to be consumed cannot be > current stock amount (if supplied, at the desired location)');
			for (const e of mine)
			{
				const take = Math.min(left, e.amount);
				e.amount -= take;
				left -= take;
				if (!left) break;
			}
			entries = entries.filter((e) => e.amount > 0);
			// Basil Server 0.8.34: a leftover eaten marks the first meal it's planned for, today or before, done
			if (!body.spoiled && (ufValues.get('products:' + p.id) || {}).leftover === '1')
			{
				const meal = meal_plan.filter((m) => m.product_id == p.id && (m.type === 'note' || m.type === 'product') && m.done != 1 && m.day <= day(0))
					.sort((a, b) => a.day.localeCompare(b.day) || a.id - b.id)[0];
				if (meal) meal.done = 1;
			}
			return log();
		}
		if (kind === 'open')
		{
			const e = mine.find((x) => !x.open);
			if (!e) throw err(400, 'Amount to be opened cannot be > current unopened stock amount');
			if (e.amount > 1)
			{
				e.amount -= 1;
				entries.push(Object.assign({}, e, { id: nextEntry++, stock_id: 'demo' + nextEntry, amount: 1, open: 1 }));
			}
			else e.open = 1;
			return log();
		}
		if (kind === 'transfer')
		{
			let left = amount;
			const from = mine.filter((e) => e.location_id == body.location_id_from);
			if (from.reduce((a, e) => a + e.amount, 0) < amount) throw err(400, 'Amount to be transfered cannot be > current stock amount at the source location');
			for (const e of from)
			{
				const take = Math.min(left, e.amount);
				if (take === e.amount) e.location_id = body.location_id_to;
				else
				{
					e.amount -= take;
					entries.push(Object.assign({}, e, { id: nextEntry++, stock_id: 'demo' + nextEntry, amount: take, location_id: body.location_id_to }));
				}
				left -= take;
				if (!left) break;
			}
			return log();
		}
		if (kind === 'inventory')
		{
			const want = parseFloat(body.new_amount);
			const have = mine.reduce((a, e) => a + e.amount, 0);
			if (want > have) return book(id, 'add', { amount: want - have, location_id: body.location_id, best_before_date: body.best_before_date });
			if (want < have) return book(id, 'consume', { amount: have - want });
			throw err(400, 'The new amount cannot equal the current stock amount');
		}
		throw err(400, 'Unknown booking');
	}

	// ------------------------------------------------------------ tables

	function filterQuery(rows, qs)
	{
		const params = new URLSearchParams(qs || '');
		for (const q of params.getAll('query[]'))
		{
			const m = q.match(/^(\w+)(>=|<=|!=|=|<|>|~)(.*)$/);
			if (!m) continue;
			const [, f, op, v] = m;
			rows = rows.filter((r) =>
			{
				const a = String(r[f] == null ? '' : r[f]);
				return { '=': a == v, '!=': a != v, '>=': a >= v, '<=': a <= v, '<': a < v, '>': a > v, '~': a.toLowerCase().includes(v.toLowerCase()) }[op];
			});
		}
		const order = params.get('order');
		if (order)
		{
			const [f, dir] = order.split(':');
			rows = rows.slice().sort((a, b) => String(a[f]).localeCompare(String(b[f]), undefined, { numeric: true }) * (dir === 'desc' ? -1 : 1));
		}
		if (params.get('limit')) rows = rows.slice(parseInt(params.get('offset') || 0, 10), parseInt(params.get('offset') || 0, 10) + parseInt(params.get('limit'), 10));
		return rows;
	}

	// Grocy adds "userfields" to /objects rows once the entity has userfields
	function withUserfields(entity, row)
	{
		if (!userfields.some((u) => u.entity === entity)) return row;
		const vals = ufValues.get(entity + ':' + row.id) || {};
		const out = {};
		for (const u of userfields.filter((x) => x.entity === entity)) out[u.name] = vals[u.name] == null ? null : vals[u.name];
		return Object.assign({}, row, { userfields: out });
	}

	const tables = {
		locations, product_groups, quantity_units, quantity_unit_conversions, shopping_locations, shopping_lists, recipes, recipes_pos, quantity_unit_conversions_resolved, meal_plan_sections, products, product_barcodes, userfields,
		get recipes_pos_resolved() { return resolvedPositions(); },
		chores, chores_log, users, userentities, userobjects,
		get stock() { return entries; },
		get shopping_list() { return shopping_list; },
		get meal_plan() { return meal_plan; },
		get stock_log() { return stockLog(); }
	};
	const nextIds = {};
	const nextId = (name) => (nextIds[name] = Math.max(nextIds[name] || 0, ...tables[name].map((r) => r.id || 0)) + 1);

	function byBarcode(code)
	{
		const grcy = code.match(/^grcy:p:(\d+)/i);
		const row = grcy ? null : product_barcodes.find((b) => b.barcode === code);
		const id = grcy ? parseInt(grcy[1], 10) : row && row.product_id;
		if (!id || !product(id)) throw err(400, `No product with barcode ${code} found`);
		return { id, row };
	}

	// ------------------------------------------------------------ item labels (Basil Server)

	const entityOfItem = (o) => userentities.find((e) => e.id == o.userentity_id);
	function itemRow(id)
	{
		const o = userobjects.find((x) => x.id == id);
		if (!o) throw err(404, 'Item not found');
		return o;
	}
	function codeHolder(code, id)
	{
		const o = userobjects.find((x) => x.basil_code === code && x.id != id);
		if (o) return 'an item in ' + entityOfItem(o).caption;
		return product_barcodes.some((b) => b.barcode.toLowerCase() === code.toLowerCase()) ? 'a product’s barcode' : null;
	}
	function nextCode(o)
	{
		if (o.basil_code) return o.basil_code;
		const e = entityOfItem(o);
		if (!e.code_prefix) throw err(400, `${e.caption} has no code prefix, so its items aren't numbered. Set one in the list's settings, or scan a sticker.`);
		let n = parseInt(e.code_next, 10) || 1;
		const fmt = (k) => `${e.code_prefix}-${String(k).padStart(4, '0')}`;
		while (codeHolder(fmt(n), o.id)) n++;
		o.basil_code = fmt(n);
		e.code_next = n + 1;
		return o.basil_code;
	}
	function cleanEntity(body)
	{
		if ('code_prefix' in body)
		{
			const p = String(body.code_prefix || '').trim().replace(/-+$/, '').toUpperCase();
			if (p && !/^[A-Z0-9]{1,8}$/.test(p)) throw err(400, 'A code prefix is 1 to 8 letters or digits, like BK');
			body.code_prefix = p || null;
		}
		if ('code_next' in body)
		{
			const n = parseInt(body.code_next, 10);
			if (!(n >= 1)) throw err(400, 'The next code number must be 1 or more');
			body.code_next = n;
		}
	}
	function itemLabel(o)
	{
		const e = entityOfItem(o);
		const vals = ufValues.get('userentity-' + e.name + ':' + o.id) || {};
		const fields = userfields.filter((u) => u.entity === 'userentity-' + e.name).sort((a, b) => a.sort_number - b.sort_number);
		let ticked = fields.filter((u) => u.on_label && u.type !== 'image' && u.type !== 'file');
		if (!ticked.length) ticked = fields.filter((u) => u.type === 'text-single-line').slice(0, 1);
		const words = ticked.map((u) => String(vals[u.name] == null ? '' : vals[u.name]).trim()).filter(Boolean);
		return { product: words[0] || e.caption, grocycode: o.basil_code, code_text: o.basil_code, lines: words.slice(1), entity: e.caption };
	}

	// ------------------------------------------------------------ router

	const userSettings = {};

	function route(method, url, body)
	{
		const [path, qs] = url.split('?');
		let m;

		if (method === 'GET')
		{
			if (path === '/system/info') return { grocy_version: { Version: '4.5.0 (demo)', ReleaseDate: '2025-01-01' } };
			if (path === '/system/config') return { CURRENCY: 'USD' };
			if (path === '/user/settings') return userSettings;
			if (path === '/user') return [{ id: 1, username: 'demo', display_name: 'Demo' }];
			if (path === '/stock') return currentStock();
			if (path === '/stock/volatile') return { missing_products: missing(), due_products: [], overdue_products: [], expired_products: [] };
			if (path === '/recipes/fulfillment') return fulfillment();
			if (path === '/basil/recipes/requests') return { requests: recipeRequests() };
			if (path === '/basil/pantry-staples') return pantryStaples();
			if ((m = path.match(/^\/basil\/recipes\/(\d+)\/share$/))) return shareState(m[1]);
			if ((m = path.match(/^\/basil\/recipes\/(\d+)\/text-ingredients$/))) return textState(m[1]);
			if ((m = path.match(/^\/basil\/off\/products\/(\d+)$/))) return offPreview(m[1]);
			if (path === '/basil/products/recent') { const items = recentProducts(); return { count: items.length, items }; }
			if (path === '/basil/products/recent/count') return { count: recentProducts().length };
			if (path === '/basil/activity') return activityFeed(new URLSearchParams(qs || ''));
			if (path === '/basil/attributions') return { attributions: [
				{ id: 'openfoodfacts', what: 'Product data and pictures', who: 'Open Food Facts contributors', license: 'ODbL · photos CC BY-SA', url: 'https://world.openfoodfacts.org' },
				{ id: 'openlibrary', what: 'Book data and covers', who: 'Open Library, Internet Archive', license: 'Open data', url: 'https://openlibrary.org' }] };
			if (path === '/basil/dashboard') return dashboardBoard(new URLSearchParams(qs || ''));
			if (path === '/basil/dashboard/insights') return dashboardInsights(new URLSearchParams(qs || ''));
			if (path === '/chores') return choresCurrent();
			if (path === '/users') return users;
			if ((m = path.match(/^\/chores\/(\d+)$/)))
			{
				const c = chores.find((x) => x.id == m[1]);
				if (!c) throw err(400, 'Chore does not exist');
				const log = choreLog(c.id).filter((l) => !l.skipped);
				const span = log.length > 1 ? (asDate(log[0].tracked_time) - asDate(log[log.length - 1].tracked_time)) / 3600000 / (log.length - 1) : null;
				return {
					chore: withUserfields('chores', c), last_tracked: log[0] ? log[0].tracked_time : null, track_count: log.length,
					last_done_by: log[0] ? users.find((u) => u.id == log[0].done_by_user_id) : null, next_estimated_execution_time: nextDue(c),
					average_execution_frequency_hours: span ? Math.round(span) : null
				};
			}
			if ((m = path.match(/^\/stock\/products\/by-barcode\/(.+)$/))) return details(byBarcode(decodeURIComponent(m[1])).id);
			if ((m = path.match(/^\/stock\/products\/(\d+)\/entries$/))) return entries.filter((e) => e.product_id == m[1] && e.amount > 0);
			if ((m = path.match(/^\/stock\/products\/(\d+)\/printlabel$/))) return null;
			if ((m = path.match(/^\/stock\/entry\/(\d+)\/printlabel$/))) return null;
			if ((m = path.match(/^\/stock\/products\/(\d+)$/))) return details(m[1]);
			if ((m = path.match(/^\/stock\/locations\/(\d+)\/entries$/))) return entries.filter((e) => e.location_id == m[1] && e.amount > 0);
			if (path.startsWith('/stock/barcodes/external-lookup/')) return null;
			if (path === '/objects/stock_current_locations') return stockLocations();
			if ((m = path.match(/^\/userfields\/([\w-]+)\/(\d+)$/))) return Object.assign({}, ufValues.get(m[1] + ':' + m[2]) || {});
			if ((m = path.match(/^\/basil\/items\/by-code\/(.+)$/)))
			{
				const code = decodeURIComponent(m[1]).trim();
				const o = userobjects.find((x) => x.basil_code === code);
				if (!o) throw err(404, `No item has the code ${code}`);
				const e = entityOfItem(o);
				return { entity: { id: e.id, name: e.name, caption: e.caption }, object: Object.assign({}, o, { userfields: Object.assign({}, ufValues.get('userentity-' + e.name + ':' + o.id) || {}) }) };
			}
			if ((m = path.match(/^\/basil\/items\/(\d+)\/printlabel$/)))
			{
				const o = itemRow(m[1]);
				nextCode(o);
				return itemLabel(o);
			}
			if ((m = path.match(/^\/objects\/(\w+)\/(\d+)$/)) && tables[m[1]])
			{
				const row = tables[m[1]].find((r) => r.id == m[2]);
				if (!row) throw err(404, 'Object not found');
				return withUserfields(m[1], row);
			}
			if ((m = path.match(/^\/objects\/(\w+)$/)) && tables[m[1]]) return filterQuery(tables[m[1]], qs).map((r) => withUserfields(m[1], r));
		}

		if (method === 'POST')
		{
			if ((m = path.match(/^\/stock\/products\/by-barcode\/(.+)\/(add|consume|open)$/)))
			{
				const { id, row } = byBarcode(decodeURIComponent(m[1]));
				return book(id, m[2], Object.assign({}, body, row && row.amount && !body.amount ? { amount: row.amount } : {}));
			}
			if ((m = path.match(/^\/stock\/products\/(\d+)\/(add|consume|open|transfer|inventory)$/)))
			{
				const done = book(m[1], m[2], body);
				journal.push({ hours: 0, at: stamp(new Date()), tid: done[0] && done[0].transaction_id, product_id: parseInt(m[1], 10), kind: m[2],
					amount: parseFloat(body.amount) || 1, spoiled: !!body.spoiled, by: 1, via: 'Basil Web', to: body.location_id_to });
				return done;
			}
			if ((m = path.match(/^\/stock\/transactions\/(.+)\/undo$/)))
			{
				// A booking made here puts the stock back as it was; the demo's own history is only marked undone
				const booked = journal.filter((j, i) => txOf(j, i) === m[1] && !j.undone);
				if (!transactions.has(m[1]) && !booked.length) throw err(400, 'This booking was already undone or doesn’t exist');
				if (transactions.has(m[1])) entries = transactions.get(m[1]);
				transactions.delete(m[1]);
				booked.forEach((j) => { j.undone = true; });
				return null;
			}
			if (path === '/stock/shoppinglist/add-product')
			{
				const p = product(body.product_id);
				if (!p) throw err(400, 'Product does not exist or is inactive');
				const existing = shopping_list.find((i) => i.product_id == body.product_id && i.shopping_list_id == (body.list_id || 1) && !i.done);
				if (existing) existing.amount += body.product_amount || 1;
				else shopping_list.push({ id: nextShop++, shopping_list_id: body.list_id || 1, product_id: body.product_id, amount: body.product_amount || 1, done: 0, note: body.note || null, qu_id: p.qu_id_purchase });
				return null;
			}
			if ((m = path.match(/^\/chores\/(\d+)\/execute$/)))
			{
				const c = chores.find((x) => x.id == m[1]);
				if (!c) throw err(400, 'Chore does not exist');
				if (body.skipped && c.period_type === 'manually') throw err(400, 'Chores without a schedule can\'t be skipped');
				if (c.consume_product_on_execution == 1 && !body.skipped)
				{
					if (stockOf(c.product_id) < c.product_amount) throw err(400, 'Chore has a product to consume on execution of which not enough is in stock');
					book(c.product_id, 'consume', { amount: c.product_amount });
				}
				const t = body.tracked_time ? (body.tracked_time.length === 10 ? body.tracked_time + ' 00:00:00' : body.tracked_time) : stamp(new Date());
				const row = { id: nextChoreLog++, chore_id: c.id, tracked_time: c.track_date_only == 1 ? t.slice(0, 10) + ' 00:00:00' : t, done_by_user_id: body.done_by || 1, skipped: body.skipped ? 1 : 0, undone: 0 };
				chores_log.push(row);
				// A reschedule is for the next time only
				c.rescheduled_date = null;
				c.rescheduled_next_execution_assigned_to_user_id = null;
				if (c._usual !== undefined) { c.next_execution_assigned_to_user_id = c._usual; delete c._usual; }
				assignNext(c);
				return row;
			}
			if ((m = path.match(/^\/chores\/executions\/(\d+)\/undo$/)))
			{
				const l = chores_log.find((x) => x.id == m[1] && !x.undone);
				if (!l) throw err(400, 'Execution does not exist or was already undone');
				l.undone = 1;
				return null;
			}
			if (path === '/chores/executions/calculate-next-assignments')
			{
				for (const c of chores.filter((x) => !body.chore_id || x.id == body.chore_id))
				{
					// Reassigned for the next time: theirs, and whose turn it was comes back with Back to usual
					if (c.rescheduled_next_execution_assigned_to_user_id)
					{
						if (c._usual === undefined) c._usual = c.next_execution_assigned_to_user_id;
						c.next_execution_assigned_to_user_id = c.rescheduled_next_execution_assigned_to_user_id;
						continue;
					}
					if (c._usual !== undefined) { c.next_execution_assigned_to_user_id = c._usual; delete c._usual; continue; }
					if (!c.next_execution_assigned_to_user_id || !String(c.assignment_config).split(',').includes(String(c.next_execution_assigned_to_user_id))) assignNext(c);
				}
				return null;
			}
			if ((m = path.match(/^\/recipes\/(\d+)\/consume$/)))
			{
				const mine = resolvedPositions().filter((x) => x.recipe_id == m[1]);
				const short = mine.find((x) => !x.need_fulfilled);
				if (short) throw err(400, `There are not enough ${product(short.product_id).name} in stock`);
				for (const x of mine) book(x.product_id, 'consume', { amount: x.recipe_amount });
				return null;
			}
			if ((m = path.match(/^\/recipes\/(\d+)\/add-not-fulfilled-products-to-shoppinglist$/)))
			{
				for (const x of resolvedPositions().filter((y) => y.recipe_id == m[1] && !y.need_fulfilled_with_shopping_list))
				{
					shopping_list.push({ id: nextShop++, shopping_list_id: 1, product_id: x.product_id, amount: Math.ceil(x.missing_amount - x.amount_on_shopping_list), done: 0, note: null, qu_id: product(x.product_id).qu_id_purchase });
				}
				return null;
			}
			if (path === '/stock/shoppinglist/add-missing-products')
			{
				for (const mp of missing())
				{
					if (!shopping_list.some((i) => i.product_id == mp.id && i.shopping_list_id == body.list_id))
					{
						shopping_list.push({ id: nextShop++, shopping_list_id: body.list_id, product_id: mp.id, amount: mp.amount_missing, done: 0, note: null, qu_id: product(mp.id).qu_id_purchase });
					}
				}
				return null;
			}
			// Basil Server's recipe from a meal idea or an import, roughly: each ingredient on the product of that name,
			// or a new one; a staple or water none matches is left out. Amounts are shown as written.
			if (path === '/basil/recipes')
			{
				const recipe = { id: nextId('recipes'), name: body.name, type: 'normal', base_servings: body.servings || 1, desired_servings: body.servings || 1,
					description: (body.steps || []).map((x) => `<p>${String(x).replace(/</g, '&lt;')}</p>`).join(''), picture_file_name: null, not_check_shoppinglist: 0 };
				recipes.push(recipe);
				const norm = (x) => String(x || '').trim().toLowerCase().replace(/(es|s)$/, '');
				// "create_products": false (an import): what no product matches is kept as text
				const texts = [];
				const made = (body.ingredients || []).map((g) =>
				{
					let p = products.find((x) => norm(x.name) === norm(g.stock_item)) || products.find((x) => norm(x.name) === norm(g.name));
					let created = false;
					if (!p)
					{
						if (g.from === 'staple' || /^(water|ice)$/i.test(g.name)) return { name: g.name, product_id: null, product_name: null, created: false, skipped: true, text: false };
						if (body.create_products === false)
						{
							texts.push({ name: g.name, amount_text: [g.amount, g.unit].filter((x) => x != null && x !== '').join(' ') || null, note: g.note || null });
							return { name: g.name, product_id: null, product_name: null, created: false, skipped: false, text: true };
						}
						const name = g.name[0].toUpperCase() + g.name.slice(1);
						p = { id: nextId('products'), name, active: 1, location_id: 3, qu_id_stock: 1, qu_id_purchase: 1, qu_id_consume: 1, product_group_id: null, picture_file_name: null, description: '', min_stock_amount: 0, default_best_before_days: 0, due_type: 1 };
						products.push(p);
						created = true;
					}
					recipes_pos.push({ id: nextPos++, recipe_id: recipe.id, product_id: p.id, amount: 1, qu_id: p.qu_id_stock, ingredient_group: null, note: g.note || null,
						variable_amount: [g.amount, g.unit].filter((x) => x != null && x !== '').join(' ') || null, only_check_single_unit_in_stock: 1, not_check_stock_fulfillment: 0, price_factor: 1 });
					return { name: g.name, product_id: p.id, product_name: p.name, created, skipped: false, text: false };
				});
				if (texts.length) textIngredients.set(String(recipe.id), texts);
				return { created_object_id: recipe.id, ingredients: made };
			}
			// Basil Server's picture from a PDF page's embedded photo, roughly: pages from 0 up to 3 have one, later
			// ones none (the mock can't read the PDF, which a raw call doesn't pass it anyway)
			if ((m = path.match(/^\/basil\/recipes\/(\d+)\/picture-from-pdf$/)))
			{
				const recipe = recipes.find((r) => r.id == m[1]);
				if (!recipe) throw err(404, 'Recipe does not exist');
				const page = parseInt(new URLSearchParams(qs || '').get('page') || '0', 10);
				if (!(page >= 0 && page <= 3)) throw err(404, 'No photo was found on that page of the PDF');
				recipe.picture_file_name = `pdf-${recipe.id}-${page}.jpg`;
				return { picture_file_name: recipe.picture_file_name };
			}
			if ((m = path.match(/^\/basil\/off\/products\/(\d+)$/))) return offSend(m[1], body);
			if ((m = path.match(/^\/basil\/off\/products\/(\d+)\/decline$/)))
			{
				const codes = offPreview(m[1]).barcodes.map((b) => b.barcode).filter((c) => !body.barcode || c === body.barcode);
				codes.forEach((c) => offTries.push({ id: offTries.length + 1, barcode: c, status: 'declined', fields: {}, images: [], server: 'world.openfoodfacts.net',
					error: null, created: stamp(new Date()), created_by: 1, created_by_name: 'Demo user' }));
				return { barcodes: codes };
			}
			if (path === '/basil/products/recent/reviewed')
			{
				const ids = body.all === true ? [...review.keys()] : body.product_ids;
				if (!Array.isArray(ids) || !ids.length) throw err(400, 'Send {"product_ids": [1, 2]} or {"all": true}');
				const reviewed = ids.filter((id) => review.delete(id)).length;
				return { reviewed, count: recentProducts().length };
			}
			if (path === '/stock/shoppinglist/clear')
			{
				shopping_list = shopping_list.filter((i) => !(i.shopping_list_id == (body.list_id || 1) && (!body.done_only || i.done == 1)));
				return null;
			}
			if ((m = path.match(/^\/objects\/(\w+)$/)) && tables[m[1]])
			{
				const t = m[1];
				// Basil Server with duplicate_names lets two products share a name; grocy doesn't
				if (t === 'products' && !(window.Basil && window.Basil.C.duplicateNames) && products.some((p) => p.name.toLowerCase() === String(body.name || '').toLowerCase())) throw err(400, 'SQLSTATE[23000]: Integrity constraint violation: 19 UNIQUE constraint failed: products.name');
				if (t === 'product_barcodes' && product_barcodes.some((b) => b.barcode === body.barcode)) throw err(400, 'SQLSTATE[23000]: Integrity constraint violation: 19 UNIQUE constraint failed: product_barcodes.barcode');
				const defaults = {
					products: { active: 1, picture_file_name: null, description: '', min_stock_amount: 0, default_best_before_days: 0, due_type: 1, qu_id_stock: 6, qu_id_purchase: 6 },
					shopping_list: { done: 0, product_id: null, qu_id: null, shopping_list_id: 1 },
					meal_plan: { done: 0, note: null, recipe_id: null, product_id: null, section_id: -1 },
					locations: { active: 1, is_freezer: 0 },
					product_groups: { active: 1 },
					chores: { active: 1, rollover: 0, next_execution_assigned_to_user_id: null },
					recipes: { type: 'normal', base_servings: 1, desired_servings: 1, description: '', picture_file_name: null },
					userentities: { code_prefix: null, code_next: 1, codes_on_cards: 1 },
					recipes_pos: { note: null, ingredient_group: null, variable_amount: null, only_check_single_unit_in_stock: 0, not_check_stock_fulfillment: 0, price_factor: 1 }
				}[t] || {};
				if (t === 'userentities') cleanEntity(body);
				if (t === 'userobjects') defaults.basil_code = null;
				const row = Object.assign({}, defaults, body, { id: t === 'shopping_list' ? nextShop++ : t === 'meal_plan' ? nextMeal++ : nextId(t) });
				// A new item in a list with a code prefix is numbered at once
				if (t === 'userobjects' && entityOfItem(row) && entityOfItem(row).code_prefix) { tables[t].push(row); nextCode(row); return { created_object_id: row.id }; }
				if (t === 'shopping_list') shopping_list.push(row);
				else if (t === 'meal_plan') meal_plan.push(row);
				else tables[t].push(row);
				if (t === 'products') review.set(row.id, { hours: 0, by: 1, via: 'Basil Web' });
				return { created_object_id: row.id };
			}
		}

		if (method === 'PUT')
		{
			if (path.startsWith('/files/')) return null;
			if (path === '/basil/pantry-staples') { staples = (body.staples || []).map((x) => String(x).trim().toLowerCase()).filter(Boolean); return pantryStaples(); }
			// Marked done on the plan, a recipe's requests are settled, as Basil Server's trigger does
			if ((m = path.match(/^\/objects\/meal_plan\/(\d+)$/)) && body && body.done == 1)
			{
				const row = meal_plan.find((x) => x.id == m[1]);
				if (row && row.recipe_id) requests = requests.filter((q) => q[0] != row.recipe_id);
			}
			if ((m = path.match(/^\/basil\/recipes\/(\d+)\/text-ingredients$/)))
			{
				const list = (body.ingredients || []).filter((g) => String(g.name || '').trim())
					.map((g) => ({ name: String(g.name).trim(), amount_text: String(g.amount_text || '').trim() || null, note: String(g.note || '').trim() || null }));
				textIngredients.set(m[1], list);
				return textState(m[1]);
			}
			if ((m = path.match(/^\/basil\/recipes\/(\d+)\/share$/)))
			{
				if (!shared.has(m[1])) shared.set(m[1], (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())));
				return shareState(m[1]);
			}
			if ((m = path.match(/^\/basil\/recipes\/(\d+)\/request$/)))
			{
				if (!requests.some((q) => q[0] == m[1] && q[1] === 1)) requests.push([parseInt(m[1], 10), 1]);
				return oneRequest(m[1]);
			}
			if ((m = path.match(/^\/basil\/items\/(\d+)\/code$/)))
			{
				const o = itemRow(m[1]);
				if ('code' in body && body.code === null) { o.basil_code = null; return { code: null }; }
				const code = String(body.code || '').trim();
				if (!code) return { code: nextCode(o) };
				if (!/^[\x21-\x7e]{1,64}$/.test(code)) throw err(400, 'A code is 1 to 64 letters, digits or symbols, with no spaces');
				if (/^grcy:/i.test(code)) throw err(400, 'Codes starting grcy: are grocy\'s own labels');
				const holder = codeHolder(code, o.id);
				if (holder) throw err(409, `${code} is already ${holder}`);
				o.basil_code = code;
				return { code };
			}
			if ((m = path.match(/^\/user\/settings\/(\w+)$/))) { userSettings[m[1]] = body.value; return null; }
			if ((m = path.match(/^\/userfields\/([\w-]+)\/(\d+)$/)))
			{
				const k = m[1] + ':' + m[2];
				ufValues.set(k, Object.assign(ufValues.get(k) || {}, body));
				return null;
			}
			if ((m = path.match(/^\/stock\/entry\/(\d+)$/)))
			{
				const e = entries.find((x) => x.id == m[1]);
				if (!e) throw err(400, 'Stock entry does not exist');
				for (const f of ['amount', 'best_before_date', 'location_id', 'open', 'price', 'purchased_date']) if (body[f] !== undefined) e[f] = f === 'amount' ? parseFloat(body[f]) : body[f];
				entries = entries.filter((x) => x.amount > 0);
				return null;
			}
			if ((m = path.match(/^\/objects\/(\w+)\/(\d+)$/)) && tables[m[1]])
			{
				const row = tables[m[1]].find((r) => r.id == m[2]);
				if (!row) throw err(400, 'Object not found');
				if (m[1] === 'userentities')
				{
					cleanEntity(body);
					// As Basil Server: the prefix stays once labels numbered with it are out
					const old = row.code_prefix;
					if ('code_prefix' in body && old && body.code_prefix !== old
						&& userobjects.some((o) => o.userentity_id == row.id && String(o.basil_code || '').startsWith(old + '-')))
						throw err(400, `${row.caption || row.name} has issued ${old}- labels, so its code prefix can't change`);
				}
				Object.assign(row, body);
				return null;
			}
		}

		if (method === 'DELETE' && (m = path.match(/^\/basil\/recipes\/(\d+)\/share$/))) { shared.delete(m[1]); return shareState(m[1]); }
		if (method === 'DELETE' && (m = path.match(/^\/basil\/recipes\/(\d+)\/request$/)))
		{
			requests = requests.filter((q) => !(q[0] == m[1] && q[1] === 1));
			return oneRequest(m[1]);
		}
		if (method === 'DELETE' && (m = path.match(/^\/objects\/(\w+)\/(\d+)$/)) && tables[m[1]])
		{
			const t = m[1];
			if (t === 'locations' && (entries.some((e) => e.location_id == m[2]) || products.some((p) => p.location_id == m[2]))) throw err(400, 'Location is still in use');
			if (t === 'shopping_list') shopping_list = shopping_list.filter((r) => r.id != m[2]);
			else if (t === 'meal_plan') meal_plan = meal_plan.filter((r) => r.id != m[2]);
			else
			{
				const rows = tables[t];
				const i = rows.findIndex((r) => r.id == m[2]);
				if (i >= 0) rows.splice(i, 1);
				if (t === 'chores') for (let j = chores_log.length - 1; j >= 0; j--) if (chores_log[j].chore_id == m[2]) chores_log.splice(j, 1);
				if (t === 'recipes')
				{
					for (let j = recipes_pos.length - 1; j >= 0; j--) if (recipes_pos[j].recipe_id == m[2]) recipes_pos.splice(j, 1);
					textIngredients.delete(String(m[2]));
					meal_plan = meal_plan.filter((x) => !(x.type === 'recipe' && x.recipe_id == m[2]));
				}
				if (t === 'products')
				{
					entries = entries.filter((e) => e.product_id != m[2]);
					for (let j = product_barcodes.length - 1; j >= 0; j--) if (product_barcodes[j].product_id == m[2]) product_barcodes.splice(j, 1);
				}
			}
			return null;
		}

		throw err(400, `Demo API: ${method} ${path} is not mocked`);
	}

	window.BasilMockApi = function (method, url, body, isRaw)
	{
		return new Promise((resolve, reject) =>
		{
			setTimeout(() =>
			{
				// Offline, for checking Basil's offline mode by hand: BasilMockApi.offline = true in the console.
				// [failWith] answers chosen requests with an HTTP error instead: (method, url) => status, or 0 for none.
				if (window.BasilMockApi.offline) return reject(new TypeError('Failed to fetch'));
				const status = window.BasilMockApi.failWith && window.BasilMockApi.failWith(method, url);
				// A proxy answering for a server it can't reach, as app.js's serverApi reports it
				if (status) return reject(Object.assign(err(status, `HTTP ${status}`), (status >= 502 && status <= 504) || (status >= 520 && status <= 530) ? { unreachable: true } : {}));
				try { resolve(clone(route(method, url, isRaw ? null : body))); }
				catch (e) { reject(e); }
			}, 120);
		});
	};
	window.BasilMockApi.barcodes = product_barcodes.map((b) => b.barcode);
	// demo.html?offline opens with the server out of reach, to check opening offline
	window.BasilMockApi.offline = /[?&]offline\b/.test(location.search);
	window.BasilMockApi.failWith = null;
})();
