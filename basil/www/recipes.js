/* Basil Web: Recipes, a page past the tabs (More on phones, the side menu on wider screens).
 * Grocy's recipes with what's in stock for each, cooking (takes the ingredients out of stock),
 * missing ingredients to Shop, planning, and adding or editing recipes and their ingredients.
 * Loaded after app.js (the shared core, Basil), stock.js and plan.js. */
(function (B)
{
	'use strict';
	const { C, S, links, U, flag, get, post, put, del, raw, esc, $, nf, b64, icon, thumb, recipeThumb, iso, today,
		quName, topbar, renderView, renderNav, openSheet, closeSheet, toast, actions, confirmDialog, dialog, debounce, viewPhoto } = B;

	// ---------------------------------------------------------------- loading

	// Grocy keeps meal plan days and weeks as recipes too; only "normal" ones are recipes to people
	const recipes = () => S.data.recipes.filter((r) => !r.type || r.type === 'normal');
	const recipeOf = (id) => S.data.recipes.find((r) => r.id == id);
	const fulfilOf = (id) => S.data.fulfillment.find((f) => f.recipe_id == id) || null;
	// Ready to cook, or missing some; a recipe with no ingredients is neither
	const readyOf = (id) => { const f = fulfilOf(id); return !f || B.noIngredients(f) ? null : f.need_fulfilled == 1; };

	async function loadRecipes()
	{
		const [list, fulfillment, checks, requests, planned] = await Promise.all([get('/objects/recipes'), get('/recipes/fulfillment').catch(() => []), loadChecks(), loadRequests(), loadPlanned()]);
		S.data.recipes = list;
		S.data.fulfillment = fulfillment;
		S.data.amountChecks = checks;
		S.data.recipeRequests = requests;
		S.data.recipesPlanned = planned;
	}

	// On plan: recipes on the meal plan from today on and not yet marked done, with the first day each is on. One
	// fetch of the plan's coming days for the whole list; grocy and Basil Server answer it alike
	const readPlanned = () => get(`/objects/meal_plan?query[]=day>=${iso(today())}`).then(plannedRecipes);
	const loadPlanned = () => (flag('RECIPES') && B.can('meal_plan', 'view') ? readPlanned().catch(() => new Map()) : Promise.resolve(new Map()));
	function plannedRecipes(rows)
	{
		const out = new Map();
		for (const m of rows || [])
		{
			if (m.type !== 'recipe' || !m.recipe_id || m.done == 1) continue;
			const id = String(m.recipe_id), day = String(m.day || '').slice(0, 10);
			const had = out.get(id);
			if (!had || day < had.day) out.set(id, { day, section: m.section_id });
		}
		return out;
	}
	const plannedOf = (id) => (S.data.recipesPlanned ? S.data.recipesPlanned.get(String(id)) : null) || null;
	// "tomorrow dinner", with the section's name once the Plan screen has loaded them; a day over a week out by its date
	function planWhen(p)
	{
		const d = new Date(p.day + 'T12:00');
		if (!B.when || isNaN(d) || (d - today()) / 86400000 > 6) return isNaN(d) ? p.day : d.toLocaleDateString(C.locale, { weekday: 'short', month: 'short', day: 'numeric' });
		const sec = B.sectionOf ? B.sectionOf(p.section) : null;
		return B.when(p.day, sec && sec.name ? p.section : null);
	}
	const planTag = (p) => (p ? `<span class="tag" title="On the meal plan for ${esc(planWhen(p))}">${icon('calendar', 'tiny')}On plan</span>` : '');

	// Recipes people asked to have made (Basil Server's requests), most wanted first: each person once, until
	// it's marked done on the meal plan
	const loadRequests = () => (C.recipeRequests ? get('/basil/recipes/requests').then((x) => x.requests || []).catch(() => []) : Promise.resolve([]));
	const requestOf = (id) => (S.data.recipeRequests || []).find((q) => q.recipe_id == id) || null;
	// "Ava", "Ava and Sam", "Ava, Sam and you": the server lists who else asked
	function whoAsked(q)
	{
		const names = q.by.concat(q.mine ? ['you'] : []);
		return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] || '';
	}
	// The Plan screen's ideas card and recipe picker put requested recipes first too
	Object.assign(B, { loadRecipeRequests: loadRequests, recipeRequestOf: requestOf, whoAsked });
	const requestTag = (q) => (q ? `<span class="tag ${q.mine ? 'green' : ''}" title="Requested by ${esc(whoAsked(q))}">${icon(q.mine ? 'thumbUp' : 'thumbUpLine', 'tiny')}${q.count === 1 ? '1 request' : `${q.count} requests`}</span>` : '');

	async function toggleRequest(el)
	{
		const id = el.dataset.id;
		const mine = !!(requestOf(id) || {}).mine;
		el.disabled = true;
		try
		{
			const q = await (mine ? del : put)(`/basil/recipes/${id}/request`);
			S.data.recipeRequests = await loadRequests();
			if (S.route === 'recipes') drawList();
			if (S.route === 'recipes') renderChips();
			redrawOpen(id);
			toast(mine ? 'Request taken back' : q && q.count > 1 ? `Requested, with ${q.count - 1} other${q.count === 2 ? '' : 's'}` : 'Requested');
		}
		catch (e) { toast(e.message, { error: true }); el.disabled = false; }
	}

	// Ingredient amounts that look like the wrong unit, every recipe's (Basil Server's amount check): 2 eggs kept
	// as 2 packs of eggs, or 6 bags of nuggets, which servings then multiply
	const loadChecks = (id) => (C.recipeChecks ? get(`/basil/recipes/amount-checks${id ? `?recipe_id=${id}` : ''}`).then((x) => x.checks || []).catch(() => []) : Promise.resolve([]));
	const checksOf = (id) => (S.data.amountChecks || []).filter((c) => c.recipe_id == id);
	function setChecks(id, checks)
	{
		S.data.amountChecks = (S.data.amountChecks || []).filter((c) => c.recipe_id != id).concat(checks);
	}
	B.loaders.push(() => (S.route === 'recipes' ? loadRecipes() : Promise.resolve()));

	// Ingredient amounts are kept in the product's stock unit and shown in the recipe's own,
	// through Grocy's resolved unit conversions
	let conversions = null;
	async function loadConversions()
	{
		if (!conversions) conversions = await get('/objects/quantity_unit_conversions_resolved').catch(() => []);
		return conversions;
	}
	function factor(productId, toQu)
	{
		const p = S.data.productsById.get(String(productId));
		if (!p || !toQu || toQu == p.qu_id_stock) return 1;
		const c = (conversions || []).find((x) => x.product_id == productId && x.from_qu_id == p.qu_id_stock && x.to_qu_id == toQu);
		return c ? parseFloat(c.factor) || 1 : 1;
	}
	// The units an ingredient can be given in: its stock unit and every unit it converts to
	function unitsFor(productId)
	{
		const p = S.data.productsById.get(String(productId));
		if (!p) return [];
		const ids = [String(p.qu_id_stock)];
		for (const c of conversions || []) if (c.product_id == productId && c.from_qu_id == p.qu_id_stock && !ids.includes(String(c.to_qu_id))) ids.push(String(c.to_qu_id));
		return ids.map((id) => B.qu(id)).filter(Boolean);
	}

	const servingsText = (n) => `${nf.format(n)} serving${n == 1 ? '' : 's'}`;

	// ---------------------------------------------------------------- steps

	// A recipe's instructions as steps. Basil Server keeps them (/basil/recipes/{id}/steps) and writes them into
	// Grocy's description as a numbered list; on Grocy they're read from the description, one per paragraph,
	// line or list item, as the server does, without a step's own "1." or bullet
	const LEAD = /^\s*(?:(?:step\s*)?\d{1,3}\s*[.):\-]\s+|step\s*\d{1,3}\s*$|[•\-*–]\s+)/i;
	function splitSteps(text)
	{
		let t = String(text || '');
		if (t.includes('<'))
		{
			t = t.replace(/<br\s*\/?>\s*<\/(p|li|div)>/gi, '</$1>').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h[1-6]|tr)\s*>/gi, '\n').replace(/<[^>]*>/g, '');
			const el = document.createElement('textarea');
			el.innerHTML = t;
			t = el.value.replace(/\u00a0/g, ' ');
		}
		return t.replace(/\r/g, '').split('\n').map((l) => l.trim().replace(LEAD, '').trim()).filter(Boolean);
	}
	const renderSteps = (steps) => (steps.length ? '<ol>' + steps.map((x) => '<li>' + x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>') + '</li>').join('') + '</ol>' : '');

	async function loadSteps(id)
	{
		if (C.recipeSteps)
		{
			try { return (await get(`/basil/recipes/${id}/steps`)).steps; }
			catch (e) { /* read from the description */ }
		}
		return splitSteps((recipeOf(id) || {}).description);
	}

	async function saveSteps(id, steps)
	{
		if (C.recipeSteps) await put(`/basil/recipes/${id}/steps`, { steps });
		else await put(`/objects/recipes/${id}`, { description: renderSteps(steps) });
		const r = recipeOf(id);
		if (r) r.description = renderSteps(steps);
	}
	const money = (n) => new Intl.NumberFormat(C.locale, { style: 'currency', currency: C.currency || 'USD' }).format(n);

	// How ready a recipe is to cook, as a tag
	function readyTag(f)
	{
		if (!f || B.noIngredients(f)) return '';
		if (f.need_fulfilled == 1) return `<span class="tag green">${icon('check', 'tiny')}Ready to cook</span>`;
		const n = parseInt(f.missing_products_count, 10) || 0;
		// What's missing is already on the shopping list
		if (f.need_fulfilled_with_shopping_list == 1) return `<span class="tag amber">${icon('cart', 'tiny')}${n ? `Missing ${n}, on your list` : 'Missing items on your list'}</span>`;
		return `<span class="tag red">${n ? `Missing ${n}` : 'Missing some'}</span>`;
	}

	// ---------------------------------------------------------------- the page

	// Requested, with Basil Server's requests: the recipes people asked for, most wanted first
	const filters = () => Object.assign({ all: 'All' }, C.recipeRequests ? { requested: 'Requested' } : {}, { ready: 'Ready to cook', missing: 'Missing some' });
	const requested = (r) => !!requestOf(r.id);

	function chipsHtml()
	{
		const all = recipes();
		const counts = {
			all: all.length,
			requested: all.filter(requested).length,
			ready: all.filter((r) => readyOf(r.id) === true).length,
			missing: all.filter((r) => readyOf(r.id) === false).length
		};
		let f = S.ui.recipeFilter || 'all';
		if (!filters()[f]) f = S.ui.recipeFilter = 'all';
		return Object.entries(filters()).map(([k, l]) => `<button class="chip ${k === f ? 'on' : ''}" data-act="recipe-filter" data-id="${k}">${k === 'requested' ? icon('thumbUp', 'tiny') : ''}${esc(l)} (${counts[k]})</button>`).join('');
	}
	function renderChips()
	{
		const host = $('#recipe-chips');
		if (host) host.innerHTML = chipsHtml();
	}

	function renderRecipes(v)
	{
		v.innerHTML = `
			${topbar('Recipes', links() ? `<a class="icon-btn" href="${U('/recipes')}" title="Recipes in Grocy">${icon('external')}</a>` : '')}
			<label class="search" style="margin-bottom:10px">${icon('search')}<input id="recipe-q" autocomplete="off" placeholder="Search recipes or ingredients" value="${esc(S.ui.recipeQ || '')}"></label>
			<div class="scroller" id="recipe-chips" style="margin-bottom:12px">${chipsHtml()}</div>
			<div id="recipe-list"></div>
			<button class="fab" data-act="recipe-add" title="Add recipe" aria-label="Add recipe">${icon('plus')}</button>`;
		drawList();
	}

	// Words of the search in the recipe's name, instructions or (once they've been opened) ingredients
	function drawList()
	{
		const host = $('#recipe-list');
		if (!host) return;
		const f = S.ui.recipeFilter || 'all';
		const words = String(S.ui.recipeQ || '').toLowerCase().split(/\s+/).filter(Boolean);
		const list = recipes().filter((r) =>
		{
			const ok = readyOf(r.id);
			if (f === 'ready' && ok !== true) return false;
			if (f === 'missing' && ok !== false) return false;
			if (f === 'requested' && !requested(r)) return false;
			if (!words.length) return true;
			const hay = [r.name, B.stripHtml(r.description), (ingredientNames.get(String(r.id)) || []).join(' ')].join(' ').toLowerCase();
			return words.every((w) => hay.includes(w));
		}).sort((a, b) =>
		{
			// Requested: most wanted first, as the server orders them
			if (f === 'requested') return S.data.recipeRequests.indexOf(requestOf(a.id)) - S.data.recipeRequests.indexOf(requestOf(b.id));
			const fa = fulfilOf(a.id) || {}, fb = fulfilOf(b.id) || {};
			return (readyOf(b.id) === true) - (readyOf(a.id) === true) || (parseFloat(fb.due_score) || 0) - (parseFloat(fa.due_score) || 0) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
		});
		host.innerHTML = list.length ? `<div class="grid">${list.map((r) => `
			<button class="card shop-item recipe-card" data-act="recipe" data-id="${r.id}">
				${recipeThumb(r, 'sm')}
				<div class="body">
					<div class="title">${esc(r.name)}</div>
					<div class="meta">${esc(servingsText(parseFloat(r.desired_servings || r.base_servings) || 1))}</div>
					${planTag(plannedOf(r.id))}${readyTag(fulfilOf(r.id))}${requestTag(requestOf(r.id))}${checksOf(r.id).length ? `<span class="tag amber">${icon('alert', 'tiny')}Check amounts</span>` : ''}
				</div>
			</button>`).join('')}</div>`
			: f === 'requested' && !words.length ? `<div class="empty">${icon('thumbUpLine')}<b>Nothing requested</b><div>Open a recipe and tap Request it to ask for it. Requests stay until it's marked done on the meal plan.</div></div>`
			: recipes().length ? `<div class="empty">${icon('search')}<div>No recipes match.</div></div>`
			: `<div class="empty">${icon('book')}<b>No recipes yet</b><div>Add one here with its ingredients, and Basil shows when you have everything to cook it.</div></div>`;
	}

	// Ingredient names of recipes opened so far, for search
	const ingredientNames = new Map();

	// ---------------------------------------------------------------- one recipe

	async function openRecipe(id)
	{
		const r = recipeOf(id);
		if (!r) return;
		const sheet = openSheet(`<div class="grab"></div><h2>${esc(r.name)}</h2><div class="skeleton"></div>`);
		sheet.classList.add('recipe-sheet');
		sheet.dataset.recipe = id;
		await fillRecipe(sheet, id);
	}

	async function fillRecipe(sheet, id)
	{
		try
		{
			const [resolved, steps, checks] = await Promise.all([get(`/objects/recipes_pos_resolved?query[]=recipe_id=${id}`), loadSteps(id), loadChecks(id), loadConversions(), loadShare(id)]);
			if (!sheet.isConnected) return;
			setChecks(id, checks);
			const r = recipeOf(id);
			ingredientNames.set(String(id), resolved.map((x) => (S.data.productsById.get(String(x.product_id)) || {}).name || x.product_name || ''));
			sheet.innerHTML = recipeHtml(r, resolved, steps);
		}
		catch (e)
		{
			if (sheet.isConnected) sheet.innerHTML = `<div class="grab"></div><h2>${esc((recipeOf(id) || {}).name || 'Recipe')}</h2><div class="empty">${esc(e.message)}</div>`;
		}
	}

	const picturePath = (r, px) => '/files/recipepictures/' + b64(r.picture_file_name) + `?force_serve_as=picture&best_fit_width=${px}&best_fit_height=${px}`;

	// An ingredient's name and amount, in the recipe's unit for the servings cooked
	function ingredientText(x)
	{
		const p = S.data.productsById.get(String(x.product_id));
		const shown = (parseFloat(x.recipe_amount) || 0) * factor(x.product_id, x.qu_id);
		return {
			name: p ? p.name : x.product_name || `Product #${x.product_id}`,
			amount: x.recipe_variable_amount ? x.recipe_variable_amount : `${nf.format(shown)} ${quName(x.qu_id, shown)}`.trim()
		};
	}

	// What the amount check asks about an ingredient, and its fix
	function checkHtml(c)
	{
		const was = `${nf.format(c.amount)} ${quName(c.qu_id, c.amount)}`;
		const ask = c.kind === 'piece'
			? `Did you mean ${nf.format(c.amount)} ${quName(c.fix_qu_id, c.amount)}? It reads as ${was}, and servings multiply it.`
			: `Is ${was} right? Servings multiply it. If it's a count of what's inside, just check some is in stock.`;
		const fix = c.kind === 'piece' ? `Use ${quName(c.fix_qu_id, 2)}` : 'Just check it\'s in stock';
		return `
			<div class="amount-check">
				<span>${icon('alert', 'tiny')}${esc(ask)}</span>
				<span class="row">
					<button class="btn" data-act="recipe-amount" data-id="${c.recipe_pos_id}" data-recipe="${c.recipe_id}" data-do="fix">${esc(fix)}</button>
					<button class="btn ghost" data-act="recipe-amount" data-id="${c.recipe_pos_id}" data-recipe="${c.recipe_id}" data-do="keep">Keep ${esc(was)}</button>
				</span>
			</div>`;
	}

	async function settleAmount(el)
	{
		el.disabled = true;
		try
		{
			const res = await post(`/basil/recipes/amount-checks/${el.dataset.id}`, { action: el.dataset.do });
			setChecks(el.dataset.recipe, res.checks || []);
			S.data.fulfillment = await get('/recipes/fulfillment').catch(() => S.data.fulfillment);
			toast(el.dataset.do === 'fix' ? 'Amount fixed' : 'Kept as it is');
		}
		catch (e) { toast(e.message, { error: true }); el.disabled = false; return; }
		redrawOpen(el.dataset.recipe);
		if (S.route === 'recipes') drawList();
	}

	function ingredientRow(x)
	{
		const p = S.data.productsById.get(String(x.product_id));
		const check = checksOf(x.recipe_id).find((c) => c.recipe_pos_id == x.recipe_pos_id);
		const { name, amount } = ingredientText(x);
		const stockUnit = p ? p.qu_id_stock : x.qu_id;
		const okay = x.need_fulfilled == 1;
		const missing = parseFloat(x.missing_amount) || 0, listed = parseFloat(x.amount_on_shopping_list) || 0;
		const status = okay ? `${nf.format(parseFloat(x.stock_amount) || 0)} in stock`
			: [`${B.amountText(missing, stockUnit)} missing`, listed ? `${nf.format(listed)} on the list` : ''].filter(Boolean).join(' · ');
		return `
			<div class="ingredient ${okay ? 'ok' : 'short'}">
				<span class="mark">${icon(okay ? 'check' : listed ? 'cart' : 'alert', 'tiny')}</span>
				<span class="what"><b>${esc(name)}</b>${x.note ? `<small>${esc(x.note)}</small>` : ''}<small class="${okay ? '' : listed ? 'amber' : 'red'}">${esc(status)}</small></span>
				<em>${esc(amount)}</em>
			</div>${check ? checkHtml(check) : ''}`;
	}

	function recipeHtml(r, resolved, steps)
	{
		const f = fulfilOf(r.id);
		const servings = parseFloat(r.desired_servings || r.base_servings) || 1;
		const groups = new Map();
		for (const x of resolved)
		{
			const g = (x.ingredient_group || '').trim();
			if (!groups.has(g)) groups.set(g, []);
			groups.get(g).push(x);
		}
		const sorted = [...groups.entries()].sort((a, b) => (!a[0] ? -1 : !b[0] ? 1 : a[0].localeCompare(b[0])));
		const short = resolved.filter((x) => x.need_fulfilled_with_shopping_list != 1).length;
		const inPlan = flag('RECIPES') && !!B.slotPicker;
		const q = requestOf(r.id);
		// Request it and Share side by side: after Missing to list and Plan it, or before Missing to list when
		// there's no Plan it, so a button left alone is the last and fills its row
		const shopBtn = `<button class="btn" data-act="recipe-shop" data-id="${r.id}" ${short ? '' : 'disabled'}>${icon('cart')}Missing to list</button>`;
		return `
			<div class="grab"></div>
			<h2>${esc(r.name)}<button class="icon-btn title-edit" data-act="recipe-edit" data-id="${r.id}" title="Edit the recipe" aria-label="Edit ${esc(r.name)}">${icon('pencil')}</button></h2>
			<div class="sheet-head ${r.picture_file_name || r._emoji ? '' : 'no-pic'}">
				${r.picture_file_name && !window.BasilMockApi ? `<span data-act="photo" data-path="${esc(picturePath(r, 256))}">${recipeThumb(r, 'lg')}</span>` : r._emoji ? recipeThumb(r, 'lg') : ''}
				<div class="action-grid">
					${steps.length
						? `<button class="btn primary wide" data-act="recipe-cookmode" data-id="${r.id}" title="Cooking mode: one step at a time, full screen">${icon('utensils')}Cook step by step</button>`
						: `<button class="btn primary wide" data-act="recipe-edit" data-id="${r.id}" title="Add the instructions, one step each, to cook it step by step">${icon('pencil')}Add steps</button>`}
					${inPlan ? shopBtn : ''}
					${inPlan ? `<button class="btn" data-act="recipe-plan" data-id="${r.id}">${icon('calendar')}Plan it</button>` : ''}
					${C.recipeRequests ? `<button class="btn ${q && q.mine ? 'on' : ''}" data-act="recipe-request" data-id="${r.id}" aria-pressed="${q && q.mine ? 'true' : 'false'}"
						title="${q && q.mine ? 'Take back your request' : 'Ask for it to be made; it stays until it\'s marked done on the meal plan'}">${icon(q && q.mine ? 'thumbUp' : 'thumbUpLine')}${q && q.mine ? 'Requested' : 'Request it'}</button>` : ''}
					${C.recipeShare ? `<button class="btn ${shareOf(r.id) ? 'on' : ''}" data-act="recipe-share" data-id="${r.id}"
						title="${shareOf(r.id) ? 'Shared: anyone with the link can see it. Copy the link, or stop sharing' : 'A link anyone can open, without signing in, to see the recipe and cook it'}">${icon('link')}${shareOf(r.id) ? 'Shared' : 'Share'}</button>` : ''}
					${inPlan ? '' : shopBtn}
				</div>
			</div>
			${plannedOf(r.id) ? `<div class="request-line">${icon('calendar', 'tiny')}On the plan for ${esc(planWhen(plannedOf(r.id)))}</div>` : ''}
			${q ? `<div class="request-line">${icon('thumbUp', 'tiny')}Requested by ${esc(whoAsked(q))}</div>` : ''}
			<div class="stepper">
				<div class="what"><div class="big">${esc(servingsText(servings))}</div><div class="muted">${r.base_servings && parseFloat(r.base_servings) !== servings ? `The recipe is for ${esc(nf.format(r.base_servings))}; amounts are scaled` : 'Amounts below are for this many'}</div></div>
				<button class="round" data-act="recipe-servings" data-id="${r.id}" data-n="-1" ${servings > 1 ? '' : 'disabled'} title="Fewer servings">${icon('minus')}</button>
				<button class="round" data-act="recipe-servings" data-id="${r.id}" data-n="1" title="More servings">${icon('plus')}</button>
			</div>
			<div class="section-label" style="margin-top:16px">Ingredients ${f ? readyTag(f) : ''}</div>
			${resolved.length ? sorted.map(([g, xs]) => `${g ? `<div class="set-sub">${esc(g)}</div>` : ''}<div class="ingredients">${xs.map(ingredientRow).join('')}</div>`).join('')
				: `<div class="card note-card"><b>No ingredients yet</b><div class="muted">Add them with Edit, and Basil checks them against your stock.</div></div>`}
			${f && parseFloat(f.costs) > 0 ? `<div class="faint" style="margin:8px 4px 0">About ${esc(money(parseFloat(f.costs)))} at last prices</div>` : ''}
			${steps.length ? `<div class="section-label" style="margin-top:16px">Instructions</div>
				<ol class="card recipe-steps">${steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}`;
	}

	// ---------------------------------------------------------------- sharing

	// A recipe's public link (Basil Server's /basil/recipes/{id}/share), once its sheet has been opened
	const shares = new Map();
	const shareOf = (id) => { const s = shares.get(String(id)); return s && s.shared ? s : null; };
	function loadShare(id)
	{
		if (!C.recipeShare) return Promise.resolve(null);
		return get(`/basil/recipes/${id}/share`).then((s) => { shares.set(String(id), s); return s; }).catch(() => null);
	}

	// The whole link: at the server's public address, or the address this browser reaches it at. Behind
	// Home Assistant Basil Web doesn't know one, and the admin page's Public address gives it.
	function shareLink(s)
	{
		if (!s || !s.shared) return null;
		if (s.url) return s.url;
		const server = String(C.serverUrl || '').replace(/\/+$/, '');
		return /^https?:\/\//i.test(server) ? server + s.path : null;
	}

	async function copyText(text, input)
	{
		try { await navigator.clipboard.writeText(text); return true; }
		catch (e)
		{
			// No clipboard API (plain http): select it, and the older command copies it
			if (!input) return false;
			input.focus();
			input.select();
			try { return document.execCommand('copy'); } catch (e2) { return false; }
		}
	}

	async function shareRecipe(id)
	{
		const r = recipeOf(id);
		if (!r) return;
		let s = shareOf(id);
		if (!s)
		{
			try { s = await put(`/basil/recipes/${id}/share`); shares.set(String(id), s); }
			catch (e) { toast(e.message, { error: true }); return; }
			redrawOpen(id);
		}
		const link = shareLink(s);
		if (link && await copyText(link)) toast('Link copied. Anyone with it can see the recipe.');
		const canShare = !!(link && navigator.share);
		const what = await dialog(`
			<div class="dlg-icon">${icon('link')}</div>
			<h3>${esc(r.name)} is shared</h3>
			<p>Anyone with the link can see the recipe and cook it step by step, without signing in. They see its name, picture, ingredients and steps, nothing else of yours.</p>
			${link ? `<div class="field"><label for="share-link">Link</label><input id="share-link" readonly value="${esc(link)}"></div>`
				: `<p class="faint">Set Basil Server's public address (on its admin page, under Public address) to get a link others can open. The recipe's page is at ${esc(s.path)} on the server.</p>`}
			<div class="dlg-btns">
				<button class="btn danger" data-dlg="stop">Stop sharing</button>
				${canShare ? '<button class="btn" data-dlg="send">Send…</button>' : ''}
				${link ? '<button class="btn primary" data-dlg="copy">Copy link</button>' : '<button class="btn primary" data-dlg="cancel">Done</button>'}
			</div>`, (box) =>
		{
			const input = box.querySelector('#share-link');
			if (input) input.addEventListener('focus', () => input.select());
		});
		if (what === 'copy')
		{
			if (await copyText(link)) toast('Link copied');
			else toast(`Copy the link: ${link}`, { error: true });
		}
		else if (what === 'send') navigator.share({ title: r.name, text: `${r.name}, from Basil`, url: link }).catch(() => {});
		else if (what === 'stop') await stopSharing(id);
	}

	async function stopSharing(id)
	{
		const r = recipeOf(id);
		if (!await confirmDialog({ title: `Stop sharing ${r ? r.name : 'this recipe'}?`, icon: 'link', danger: true, ok: 'Stop sharing',
			body: 'The link stops working for anyone who has it. Sharing again makes a new link.' })) return;
		try { shares.set(String(id), await del(`/basil/recipes/${id}/share`)); }
		catch (e) { toast(e.message, { error: true }); return; }
		toast('Stopped sharing: the link no longer works');
		redrawOpen(id);
	}

	function redrawOpen(id)
	{
		const sheet = $('.sheet.open.recipe-sheet');
		if (sheet && sheet.dataset.recipe == id) fillRecipe(sheet, id);
	}

	// Grocy scales the resolved amounts, cooking and missing ingredients by desired_servings
	async function changeServings(id, n)
	{
		const r = recipeOf(id);
		if (!r) return;
		const next = Math.max(1, (parseFloat(r.desired_servings || r.base_servings) || 1) + n);
		r.desired_servings = next;
		try
		{
			await put(`/objects/recipes/${id}`, { desired_servings: next });
			S.data.fulfillment = await get('/recipes/fulfillment').catch(() => S.data.fulfillment);
		}
		catch (e) { toast(e.message, { error: true }); }
		redrawOpen(id);
		if (S.route === 'recipes') drawList();
	}

	async function cook(id)
	{
		const r = recipeOf(id);
		if (!r) return;
		const n = parseFloat(r.desired_servings || r.base_servings) || 1;
		if (!await confirmDialog({ title: `Use the ingredients for ${r.name}?`, icon: 'dining', ok: 'Use them', body: `This takes the ingredients for ${servingsText(n)} out of stock, as when you've cooked it.` })) return;
		try
		{
			await post(`/recipes/${id}/consume`);
			B.flutter();
			toast(`Cooked ${r.name}: its ingredients came out of stock`);
		}
		catch (e)
		{
			toast(/not enough|amount/i.test(e.message) ? `Not enough in stock to cook ${r.name}. ${e.message}` : e.message, { error: true });
			return;
		}
		await Promise.all([B.loadStock().catch(() => {}), get('/recipes/fulfillment').then((f) => { S.data.fulfillment = f; }).catch(() => {})]);
		redrawOpen(id);
		if (S.route === 'recipes') renderView();
	}

	async function shopMissing(id)
	{
		const r = recipeOf(id);
		try
		{
			await post(`/recipes/${id}/add-not-fulfilled-products-to-shoppinglist`, { excludedProductIds: [] });
			toast(`Added what ${r ? r.name : 'the recipe'} is missing to the shopping list`);
		}
		catch (e) { toast(e.message, { error: true }); return; }
		await Promise.all([B.loadShop().catch(() => {}), get('/recipes/fulfillment').then((f) => { S.data.fulfillment = f; }).catch(() => {})]);
		renderNav();
		redrawOpen(id);
		if (S.route === 'recipes') drawList();
	}

	async function planRecipe(id)
	{
		const r = recipeOf(id);
		if (!r) return;
		if (!S.data.sections.length && B.loadPlan) await B.loadPlan().catch(() => {});
		const slot = await B.slotPicker({ title: `Plan ${r.name}`, day: iso(today()), ok: 'Plan it' });
		if (!slot) return;
		const body = { day: slot.day, type: 'recipe', recipe_id: parseInt(id, 10), recipe_servings: parseFloat(r.desired_servings || r.base_servings) || 1 };
		if (slot.section) body.section_id = parseInt(slot.section, 10);
		try
		{
			await post('/objects/meal_plan', body);
			toast(`Planned ${r.name} for ${B.when(slot.day, slot.section)}`);
			// Read again: a write outdates what Basil read before it (sabourinj/Basil#47). If that fails, what was
			// shown stays
			if (S.data.recipesPlanned) S.data.recipesPlanned = await readPlanned().catch(() => S.data.recipesPlanned);
			if (S.route === 'recipes') drawList();
			redrawOpen(id);
		}
		catch (e) { toast(e.message, { error: true }); }
	}

	// ---------------------------------------------------------------- adding and editing

	async function addRecipe()
	{
		// With Gemini and Basil Server it opens on importing one from a photo of it or a file; Manual entry
		// switches to giving it a name and writing it yourself, where it opens without them
		const importable = canImport();
		const r = await dialog(`
			<h3>Add recipe</h3>
			${importable ? `<div data-step="import">
				<div class="import-hero">${icon('sparkle')}</div>
				<p class="faint import-say">Snap a recipe card or cookbook page, or choose a picture, PDF or text file. Gemini reads in its title, ingredients and steps.</p>
				<div class="import-btns">
					<button class="btn primary" data-import="camera">${icon('camera')}Take a picture</button>
					<button class="btn" data-import="file">${icon('file')}Choose a file</button>
				</div>
				<input type="file" accept="image/*" capture="environment" multiple hidden data-pick="camera">
				<input type="file" accept="${IMPORT_ACCEPT}" multiple hidden data-pick="file">
				<div class="dlg-btns"><button class="btn" data-dlg="cancel">Cancel</button><button class="btn" data-manual>Manual entry</button></div>
			</div>` : ''}
			<div data-step="manual"${importable ? ' hidden' : ''}>
				${C.recipeSteps && B.aiAllowed() && !importable ? '<p class="faint" style="margin:-4px 0 10px">Turn on Gemini AI in Settings to import a recipe from a photo or file.</p>' : ''}
				<div class="field"><label>Name</label><input data-name maxlength="120" placeholder="Taco night"></div>
				<div class="dlg-btns"><button class="btn" data-dlg="cancel">Cancel</button><button class="btn primary" data-dlg="ok">Next</button></div>
			</div>`, (box, done) =>
		{
			const input = box.querySelector('[data-name]');
			input.addEventListener('keydown', (e) => { if (e.key === 'Enter') box.querySelector('[data-dlg="ok"]').click(); });
			box._name = () => input.value.trim();
			box.querySelector('[data-manual]')?.addEventListener('click', () =>
			{
				box.querySelector('[data-step="import"]').hidden = true;
				box.querySelector('[data-step="manual"]').hidden = false;
				input.focus();
			});
			box.querySelectorAll('[data-import]').forEach((b) => b.addEventListener('click', () => box.querySelector(`[data-pick="${b.dataset.import}"]`).click()));
			box.querySelectorAll('[data-pick]').forEach((f) => f.addEventListener('change', () =>
			{
				if (!f.files.length) return;
				box._files = [...f.files];
				done('import');
			}));
			if (!importable) setTimeout(() => input.focus(), 50);
			S.ui.dlgBox = box;
		});
		if (r === 'import') return importRecipe(S.ui.dlgBox._files);
		const name = S.ui.dlgBox._name();
		if (r !== 'ok') return;
		if (!name) return toast('Give it a name.', { error: true });
		try
		{
			const res = await post('/objects/recipes', { name, base_servings: 1, desired_servings: 1, type: 'normal' });
			await loadRecipes();
			if (S.route === 'recipes') renderView();
			openEditor(res.created_object_id);
		}
		catch (e) { toast(/UNIQUE/i.test(e.message) ? `There's already a recipe called ${name}.` : e.message, { error: true }); }
	}

	// ---------------------------------------------------------------- import

	// A recipe from a photo or a file: Gemini reads it into the shape Basil Server's POST /basil/recipes takes (as a
	// saved meal idea is), and the server matches each ingredient to a product, or makes one for what's missing.
	// Android's RecipeImport asks Gemini the same, word for word: change both together.
	const canImport = () => C.recipeSteps && B.aiReady();
	const IMPORT_ACCEPT = 'image/*,application/pdf,text/plain,text/markdown,text/html,.txt,.md,.html,.htm';
	// What Gemini is sent at most: the server passes on 20 MB, and base64 makes a file a third bigger
	const IMPORT_MAX_BYTES = 14 * 1024 * 1024;
	const IMPORT_MAX_PRODUCTS = 1000;

	function importPrompt(products)
	{
		const listed = products.slice(0, IMPORT_MAX_PRODUCTS);
		return [
			"You are reading a recipe for Basil, a household's kitchen app, from what's attached: a photo of a cookbook page or a handwritten card, a screenshot, or a document.",
			'A recipe can run across several pages or photos: read everything attached, in order, as one recipe.',
			'If nothing attached is a recipe, answer with "found": false and, in "problem", one short sentence saying what you see instead. Otherwise "found" is true and "problem" is "".',
			'',
			"Copy the recipe as it is written. Don't invent, improve, convert or translate anything. Where a word is hard to read, give your best reading rather than leaving it out.",
			'',
			'"title": the recipe\'s own name. Leave out words like "Recipe:", page numbers and credits. If it is written in capitals, give it in title case.',
			'',
			'"servings": how many people it serves, as a whole number. For a range ("serves 4-6"), the smaller number. For a yield ("makes 24 cookies", "1 loaf") that doesn\'t say how many people, how many it would usually serve. When it doesn\'t say at all, your best estimate from the amounts.',
			'',
			'"ingredients": every ingredient line, in the recipe\'s order, each once. Include the lines under subheadings ("For the sauce:") but not the subheadings themselves, and leave out equipment. A line that names two ingredients ("salt and pepper") is two ingredients.',
			'- "name": the food itself, as written, without its amount, unit, size, ripeness or preparation: "red onion", "all-purpose flour", "eggs". "2 large ripe bananas, mashed" is "bananas", with "large, ripe, mashed" in "note".',
			'- "amount": a number: 0.5 for ½, 1.5 for 1 ½, 0.33 for ⅓. For a range ("2-3"), the smaller number. null when the line has no amount ("salt to taste", "oil for frying").',
			'- "unit": for these units, one of g, kg, mg, ml, l, tsp, tbsp, cup, oz, lb, however the recipe writes them ("tablespoons" is tbsp, "grams" is g). Any other unit as one short singular word, as written ("clove", "can", "pinch", "slice", "stick", "bunch"). "" for a plain count ("3 eggs", "2 onions"). Keep the recipe\'s own unit: never convert one unit into another. When a line gives two ("1 cup (240 ml)"), use the first.',
			'- "note": the rest of the line, short: preparation, size and anything else ("finely chopped", "softened", "large", "optional", "plus more to serve"), and a range or second unit you didn\'t use ("2-3", "240 ml"). "" when there\'s nothing.',
			'- "stock_item": when the ingredient is plainly one of the household\'s products listed below, that product\'s name exactly as listed; otherwise "". Only the same food: "Large Brown Eggs" for eggs, but not "Butter" for margarine or "Milk" for buttermilk.',
			'- "from": "stock" when "stock_item" is set; otherwise "staple" for salt, pepper, cooking oil and water; otherwise "buy".',
			'',
			'"steps": the method, in order: one step for each numbered step or paragraph, worded as the recipe words it, without the numbers. Keep the amounts, times and temperatures in them. Leave out stories, tips, nutrition and serving suggestions that aren\'t part of making it.',
			'',
			"The household's products:",
			...(listed.length ? listed : ['(none)']),
			...(products.length > listed.length ? [`(and ${products.length - listed.length} more)`] : []),
			'',
			'Answer only with JSON in exactly this shape:',
			'{"found": true, "problem": "", "title": "the recipe\'s name", "servings": 4, "ingredients": [{ "amount": 2, "unit": "tbsp", "name": "olive oil", "note": "", "stock_item": "Olive Oil", "from": "stock" }], "steps": ["one step of the method"]}'
		].join('\n');
	}

	// The answer's shape, for Gemini's structured output
	const IMPORT_SCHEMA = {
		type: 'OBJECT', required: ['found', 'problem', 'title', 'servings', 'ingredients', 'steps'],
		propertyOrdering: ['found', 'problem', 'title', 'servings', 'ingredients', 'steps'],
		properties: {
			found: { type: 'BOOLEAN' }, problem: { type: 'STRING' }, title: { type: 'STRING' }, servings: { type: 'INTEGER', nullable: true },
			ingredients: {
				type: 'ARRAY',
				items: {
					type: 'OBJECT', required: ['amount', 'unit', 'name', 'note', 'stock_item', 'from'],
					propertyOrdering: ['amount', 'unit', 'name', 'note', 'stock_item', 'from'],
					properties: {
						amount: { type: 'NUMBER', nullable: true }, unit: { type: 'STRING' }, name: { type: 'STRING' }, note: { type: 'STRING' },
						stock_item: { type: 'STRING' }, from: { type: 'STRING', enum: ['stock', 'staple', 'buy'] }
					}
				}
			},
			steps: { type: 'ARRAY', items: { type: 'STRING' } }
		}
	};

	// Gemini's answer as the body of POST /basil/recipes; an Error saying what's wrong when it found no recipe
	function parseImport(j)
	{
		if (!j || typeof j !== 'object') throw new Error('Gemini gave no recipe. Try again.');
		const text = (x) => String(x == null ? '' : x).trim();
		if (j.found === false) throw new Error(text(j.problem) ? `That doesn't look like a recipe: ${text(j.problem).replace(/\.$/, '')}.` : "That doesn't look like a recipe.");
		const ingredients = (Array.isArray(j.ingredients) ? j.ingredients : []).filter((g) => g && text(g.name)).map((g) => ({
			name: text(g.name), amount: typeof g.amount === 'number' && g.amount > 0 ? g.amount : null, unit: text(g.unit),
			note: text(g.note), stock_item: text(g.stock_item), from: ['stock', 'staple', 'buy'].includes(g.from) ? g.from : 'buy'
		}));
		// Numbers some recipes keep on their steps ("1.", "Step 2:") go; cooking mode numbers them itself
		const steps = (Array.isArray(j.steps) ? j.steps : []).map((x) => text(x).replace(/^(?:step\s*)?\d+\s*[.):-]\s*/i, '')).filter(Boolean);
		if (!ingredients.length && !steps.length) throw new Error('Gemini found no ingredients or steps in it. Try a clearer picture.');
		const servings = Math.round(Number(j.servings));
		// A title still in capitals, as a cookbook prints it, in title case
		let name = text(j.title);
		if (name && name === name.toUpperCase() && /[A-Z]/.test(name)) name = name.toLowerCase().replace(/(^|[\s(-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
		return { name: name || 'Imported recipe', servings: servings >= 1 && servings <= 100 ? servings : 4, ingredients, steps };
	}

	// A name no recipe has yet: "Banana Bread (2)" beside "Banana Bread"
	function freeName(name)
	{
		const taken = new Set(S.data.recipes.map((r) => String(r.name || '').toLowerCase()));
		let out = name.slice(0, 190);
		for (let n = 2; taken.has(out.toLowerCase()); n++) out = `${name.slice(0, 185)} (${n})`;
		return out;
	}

	// A file as Gemini takes it: a picture shrunk to a readable JPEG, a PDF as it is, a text file as text
	async function importPart(file)
	{
		const type = file.type || '';
		if (type.startsWith('image/'))
		{
			const blob = await B.shrinkImage(file, 2000, 0.85);
			return { mimeType: 'image/jpeg', data: await blobBase64(blob), size: blob.size };
		}
		if (type === 'application/pdf' || /\.pdf$/i.test(file.name)) return { mimeType: 'application/pdf', data: await blobBase64(file), size: file.size };
		if (/^text\//.test(type) || /\.(txt|md|html?)$/i.test(file.name))
		{
			const words = await file.text();
			const plain = /html/.test(type) || /\.html?$/i.test(file.name) ? B.htmlToText(words) : words;
			return { text: `${file.name}:\n${plain.slice(0, 200000)}`, size: plain.length };
		}
		throw new Error(`${file.name} isn't a picture, PDF or text file.`);
	}

	const blobBase64 = (blob) => new Promise((resolve, reject) =>
	{
		const fr = new FileReader();
		fr.onload = () => resolve(String(fr.result).replace(/^data:[^,]*,/, ''));
		fr.onerror = () => reject(new Error('The file couldn’t be read.'));
		fr.readAsDataURL(blob);
	});

	async function importRecipe(files)
	{
		if (!files || !files.length) return;
		const sheet = openSheet(`<div class="grab"></div><h2>Importing a recipe</h2>
			<div class="ideas-loading"><canvas class="salad" width="360" height="300"></canvas>
			<b data-import-step>Reading ${files.length === 1 ? 'it' : `the ${files.length} pages`}…</b></div>`);
		B.chefJuggle(sheet.querySelector('canvas'));
		const step = (t) => { const el = sheet.querySelector('[data-import-step]'); if (el) el.textContent = t; };
		try
		{
			const parts = [];
			for (const f of files) parts.push(await importPart(f));
			if (parts.reduce((n, x) => n + x.size, 0) > IMPORT_MAX_BYTES) throw new Error('That’s too much to send at once. Try fewer pages, or a smaller file.');
			step('Gemini is reading the recipe…');
			const products = S.data.products.filter((x) => x.active != 0).map((x) => x.name).sort((a, b) => a.localeCompare(b));
			const body = parseImport(await B.ai.json(importPrompt(products), 0, IMPORT_SCHEMA, parts.map(({ size, ...x }) => x)));
			body.name = freeName(body.name);
			step(`Saving ${body.name}…`);
			const res = await post('/basil/recipes', body);
			const made = res.ingredients || [];
			await Promise.all([loadRecipes(), made.some((g) => g.created) ? B.loadStock().catch(() => {}) : null]);
			if (S.route === 'recipes') renderView();
			closeSheet(true);
			openRecipe(res.created_object_id);
			const added = made.filter((g) => g.created).map((g) => g.product_name);
			const left = made.filter((g) => g.skipped).map((g) => g.name);
			toast(`Imported ${body.name}${added.length ? `. New product${added.length === 1 ? '' : 's'} for what's missing: ${added.join(', ')}` : ''}${left.length ? `. Left out as staples: ${left.join(', ')}` : ''}`);
		}
		catch (e)
		{
			closeSheet(true);
			toast("Couldn't import the recipe: " + e.message, { error: true });
		}
	}

	async function openEditor(id)
	{
		const r = recipeOf(id);
		if (!r) return;
		const sheet = openSheet(`<div class="grab"></div><h2>Edit recipe</h2><div class="skeleton"></div>`);
		sheet.classList.add('recipe-edit');
		sheet.dataset.recipe = id;
		const steps = await loadSteps(id);
		sheet._steps = steps.slice();
		sheet._st = { name: r.name, servings: parseFloat(r.base_servings) || 1, steps: steps.length ? steps : [''] };
		await fillEditor(sheet);
	}

	async function fillEditor(sheet)
	{
		const id = sheet.dataset.recipe;
		const r = recipeOf(id);
		const st = sheet._st;
		let pos = [];
		try { [pos] = await Promise.all([get(`/objects/recipes_pos?query[]=recipe_id=${id}`), loadConversions()]); }
		catch (e) { toast(e.message, { error: true }); }
		if (!sheet.isConnected) return;
		sheet._pos = pos;
		sheet.innerHTML = `
			<div class="grab"></div>
			<div class="edit-head">
				<span data-act="recipe-photo" data-id="${id}" title="Change picture">${recipeThumb(r, 'lg')}<i>${icon('camera')}</i></span>
				<div><h2 style="margin:0">Edit recipe</h2><div class="muted">${esc(r.name)}</div></div>
				<button class="icon-btn danger" data-act="recipe-delete" data-id="${id}" title="Delete recipe">${icon('trash')}</button>
			</div>
			<div class="field"><label>Name</label><input data-f="name" value="${esc(st.name)}" maxlength="120"></div>
			<label class="dlg-label">Makes</label>
			<div class="stepper small"><div class="what"><div class="big" data-out="servings">${nf.format(st.servings)}</div><div class="muted">servings, as the amounts are written</div></div>
				<button type="button" class="round" data-step="-1">${icon('minus')}</button><button type="button" class="round" data-step="1">${icon('plus')}</button></div>
			<label class="dlg-label">Ingredients</label>
			<div class="ingredients edit">
				${pos.map((x) =>
				{
					const p = S.data.productsById.get(String(x.product_id));
					const shown = (parseFloat(x.amount) || 0) * factor(x.product_id, x.qu_id);
					return `<button type="button" class="ingredient" data-act="ing-edit" data-id="${x.id}">
						<span class="what"><b>${esc(p ? p.name : `Product #${x.product_id}`)}</b>${x.ingredient_group || x.note ? `<small>${esc([x.ingredient_group, x.note].filter(Boolean).join(' · '))}</small>` : ''}</span>
						<em>${esc(x.variable_amount || `${nf.format(shown)} ${quName(x.qu_id, shown)}`.trim())}</em>${icon('pencil', 'tiny')}
					</button>`;
				}).join('') || '<p class="faint" style="margin:4px">None yet</p>'}
			</div>
			<button type="button" class="btn block" data-act="ing-edit" data-id="" style="margin:8px 0 14px">${icon('plus')}Add ingredient</button>
			<label class="dlg-label">Steps</label>
			<div class="step-edit" data-steps></div>
			<button type="button" class="btn block" data-sx="add" style="margin:8px 0 14px">${icon('plus')}Add step</button>
			<div class="dlg-btns"><button type="button" class="btn" data-act="close-sheet">Cancel</button><button type="button" class="btn primary" data-act="recipe-save" data-id="${id}">Save changes</button></div>`;
		drawStepEdit(sheet);
		if (sheet._wired) return;
		sheet._wired = true;
		sheet.addEventListener('input', (e) =>
		{
			const f = e.target.dataset.f;
			if (f) st[f] = e.target.value;
			if (e.target.dataset.si != null) { st.steps[+e.target.dataset.si] = e.target.value; grow(e.target); }
		});
		// Pasting a whole method into a step splits it into steps
		sheet.addEventListener('paste', (e) =>
		{
			const i = e.target.dataset.si;
			if (i == null) return;
			const text = (e.clipboardData || window.clipboardData).getData('text');
			const parts = splitSteps(text);
			if (parts.length < 2) return;
			e.preventDefault();
			const k = +i;
			const here = st.steps[k].trim();
			st.steps.splice(k, 1, ...(here ? [here] : []), ...parts);
			drawStepEdit(sheet, k + parts.length - (here ? 0 : 1));
		});
		sheet.addEventListener('click', (e) =>
		{
			const step = e.target.closest('[data-step]');
			if (step)
			{
				st.servings = Math.max(1, st.servings + parseInt(step.dataset.step, 10));
				sheet.querySelector('[data-out="servings"]').textContent = nf.format(st.servings);
				return;
			}
			const sx = e.target.closest('[data-sx]');
			if (!sx) return;
			const i = parseInt(sx.dataset.i, 10);
			if (sx.dataset.sx === 'add') { st.steps.push(''); return drawStepEdit(sheet, st.steps.length - 1); }
			if (sx.dataset.sx === 'del') { st.steps.splice(i, 1); if (!st.steps.length) st.steps.push(''); return drawStepEdit(sheet, Math.min(i, st.steps.length - 1)); }
			const to = i + parseInt(sx.dataset.sx, 10);
			if (to < 0 || to >= st.steps.length) return;
			[st.steps[i], st.steps[to]] = [st.steps[to], st.steps[i]];
			drawStepEdit(sheet, to);
		});
	}

	const grow = (ta) => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 2 + 'px'; };

	// The steps in the editor, each its own box, numbered, to move up or down or remove
	function drawStepEdit(sheet, focus)
	{
		const host = sheet.querySelector('[data-steps]');
		if (!host) return;
		const steps = sheet._st.steps;
		host.innerHTML = steps.map((x, i) => `
			<div class="step-row">
				<span class="n">${i + 1}</span>
				<textarea data-si="${i}" rows="1" aria-label="Step ${i + 1}" placeholder="${i ? 'Then…' : 'e.g. Heat the oil in a large pan'}">${esc(x)}</textarea>
				<div class="tools">
					<button type="button" class="icon-btn" data-sx="-1" data-i="${i}" title="Move up" ${i ? '' : 'disabled'}>${icon('chevU')}</button>
					<button type="button" class="icon-btn" data-sx="1" data-i="${i}" title="Move down" ${i < steps.length - 1 ? '' : 'disabled'}>${icon('chevD')}</button>
					<button type="button" class="icon-btn" data-sx="del" data-i="${i}" title="Remove step">${icon('x')}</button>
				</div>
			</div>`).join('');
		host.querySelectorAll('textarea').forEach(grow);
		if (focus != null)
		{
			const ta = host.querySelector(`[data-si="${focus}"]`);
			if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
		}
	}

	async function saveRecipe(id)
	{
		const sheet = $('.sheet.open.recipe-edit');
		if (!sheet) return;
		const st = sheet._st;
		if (!st.name.trim()) return toast('Give it a name.', { error: true });
		const r = recipeOf(id);
		const body = { name: st.name.trim(), base_servings: st.servings };
		const steps = st.steps.map((x) => x.trim()).filter(Boolean);
		// Keep cooking for the same number of servings unless it was the recipe's own
		if (!r.desired_servings || parseFloat(r.desired_servings) === parseFloat(r.base_servings)) body.desired_servings = st.servings;
		try
		{
			await put(`/objects/recipes/${id}`, body);
			// Grocy's own description is left alone unless the steps changed
			if (JSON.stringify(steps) !== JSON.stringify(sheet._steps)) await saveSteps(id, steps);
			toast(`Saved ${body.name}`);
		}
		catch (e) { return toast(/UNIQUE/i.test(e.message) ? `There's already a recipe called ${body.name}.` : e.message, { error: true }); }
		await loadRecipes();
		closeSheet();
		if (S.route === 'recipes') renderView();
		setTimeout(() => openRecipe(id), 280);
	}

	async function deleteRecipe(id)
	{
		const r = recipeOf(id);
		if (!r || !await confirmDialog({ title: `Delete ${r.name}?`, danger: true, ok: 'Delete', icon: 'trash', body: 'The recipe and its ingredients are deleted, and it comes off the meal plan. Your stock isn’t touched.' })) return;
		try
		{
			await del(`/objects/recipes/${id}`);
			toast(`Deleted ${r.name}`);
		}
		catch (e) { return toast(e.message, { error: true }); }
		closeSheet();
		await loadRecipes();
		if (S.route === 'recipes') renderView();
	}

	async function recipePhoto(id)
	{
		const file = await B.photoMenu({ title: recipeOf(id)?.name });
		if (!file) return;
		try
		{
			const jpeg = await B.shrinkImage(file, 1024, 0.85);
			const name = B.newPictureName();
			await raw('PUT', '/files/recipepictures/' + btoa(name), jpeg);
			await put(`/objects/recipes/${id}`, { picture_file_name: name });
			const r = recipeOf(id);
			if (r) { r.picture_file_name = name; delete r._emoji; }
			toast('Picture saved');
		}
		catch (e) { return toast("Couldn't save the picture: " + e.message, { error: true }); }
		const sheet = $('.sheet.open.recipe-edit');
		if (sheet) fillEditor(sheet);
		if (S.route === 'recipes') drawList();
	}

	// One ingredient: a product, how much of it in which unit, and an optional group and note
	async function editIngredient(posId)
	{
		const sheet = $('.sheet.open.recipe-edit');
		if (!sheet) return;
		const recipeId = sheet.dataset.recipe;
		const x = posId ? (sheet._pos || []).find((y) => y.id == posId) : null;
		const groups = [...new Set((sheet._pos || []).map((y) => (y.ingredient_group || '').trim()).filter(Boolean))];
		const st = {
			productId: x ? String(x.product_id) : '',
			quId: x ? String(x.qu_id || '') : '',
			amount: x ? (parseFloat(x.amount) || 0) * factor(x.product_id, x.qu_id) : 1,
			note: x ? x.note || '' : '',
			group: x ? x.ingredient_group || '' : ''
		};
		const product = () => S.data.productsById.get(st.productId);
		const r = await dialog(`
			${B.dlgTitle(x ? 'Edit ingredient' : 'Add ingredient', x && 'Remove ingredient')}
			<div class="field"><label>Product</label><input data-q autocomplete="off" placeholder="Search products" value="${esc(product() ? product().name : '')}"></div>
			<div class="suggest static" data-sugg></div>
			<div class="field-grid">
				<div class="field"><label>Amount</label><input data-amount type="number" min="0" step="any" inputmode="decimal" value="${esc(String(Math.round(st.amount * 1000) / 1000))}"></div>
				<div class="field"><label>Group</label><input data-group list="ing-groups" value="${esc(st.group)}" placeholder="e.g. Sauce"><datalist id="ing-groups">${groups.map((g) => `<option value="${esc(g)}">`).join('')}</datalist></div>
			</div>
			<label class="dlg-label">Unit</label>
			<div class="chips" data-units></div>
			<div class="field"><label>Note</label><input data-note value="${esc(st.note)}" maxlength="200" placeholder="e.g. finely chopped"></div>
			<div class="dlg-btns"><button class="btn" data-dlg="cancel">Cancel</button><button class="btn primary" data-dlg="ok">Save</button></div>`, (box) =>
		{
			const q = box.querySelector('[data-q]');
			const drawUnits = () =>
			{
				const p = product();
				const units = p ? unitsFor(p.id) : [];
				if (p && !units.some((u) => String(u.id) === st.quId)) st.quId = String(p.qu_id_stock);
				box.querySelector('[data-units]').innerHTML = units.length ? units.map((u) => `<button class="chip ${String(u.id) === st.quId ? 'on' : ''}" data-qu="${u.id}">${esc(u.name_plural || u.name)}</button>`).join('')
					: '<span class="faint">Pick a product first</span>';
				box.querySelector('[data-dlg="ok"]').disabled = !p;
			};
			// As you type: parent products first (any of their kinds will do), then the specific products,
			// then produce that isn't a product yet (picked, it becomes one, as from the produce picker)
			const kinds = (p) => S.data.products.filter((c) => c.parent_product_id == p.id).length;
			const drawSugg = () =>
			{
				const term = q.value.trim().toLowerCase();
				const searching = term && !(product() && product().name.toLowerCase() === term);
				const parents = searching ? B.rankProducts(term, S.data.products.filter((p) => B.isParent(p)), 4) : [];
				const specific = searching ? B.rankProducts(term, S.data.products.filter((p) => !B.isParent(p)), 6) : [];
				const produce = searching && B.prefs.produce && B.produceMatches ? B.produceMatches(term, 4) : [];
				const row = (p, sub) => `<button class="sugg" data-pid="${p.id}">${thumb(p, 64, 'sm')}<span>${B.mark(p.name, term)}${sub ? `<small>${esc(sub)}</small>` : ''}</span></button>`;
				const sep = (label) => `<div class="sugg-h sugg-sep">${esc(label)}</div>`;
				box.querySelector('[data-sugg]').innerHTML =
					parents.map((p) => { const n = kinds(p); return row(p, n ? `Any of ${n} kind${n === 1 ? '' : 's'}` : 'Any kind'); }).join('')
					+ (parents.length && specific.length ? sep('Specific products') : '') + specific.map((p) => row(p)).join('')
					+ (produce.length ? sep('Produce') + produce.map((it) => `<button class="sugg" data-produce="${it.code}"><span class="thumb sm emoji">${it.emoji}</span><span>${B.mark(it.name, term)}<small>${esc(it.detail || it.category)} · Not a product yet</small></span></button>`).join('') : '');
			};
			q.addEventListener('input', () =>
			{
				const exact = S.data.products.find((p) => p.name.toLowerCase() === q.value.trim().toLowerCase());
				st.productId = exact ? String(exact.id) : '';
				drawSugg();
				drawUnits();
			});
			box.addEventListener('click', (e) =>
			{
				const s = e.target.closest('[data-pid]'), u = e.target.closest('[data-qu]'), pr = e.target.closest('[data-produce]');
				if (pr)
				{
					// Produce becomes a product first, then it's picked like any other
					pr.disabled = true;
					B.produceProduct(pr.dataset.produce).then((id) =>
					{
						st.productId = String(id);
						q.value = product() ? product().name : q.value;
						drawSugg();
						drawUnits();
						box.querySelector('[data-amount]').focus();
					}).catch((err) => { pr.disabled = false; toast(err.message, { error: true }); });
				}
				if (s)
				{
					st.productId = s.dataset.pid;
					q.value = product().name;
					drawSugg();
					drawUnits();
					box.querySelector('[data-amount]').focus();
				}
				if (u)
				{
					st.quId = u.dataset.qu;
					drawUnits();
				}
			});
			box._read = () =>
			{
				st.amount = parseFloat(box.querySelector('[data-amount]').value) || 0;
				st.note = box.querySelector('[data-note]').value.trim();
				st.group = box.querySelector('[data-group]').value.trim();
			};
			drawUnits();
			if (!x) setTimeout(() => q.focus(), 50);
			S.ui.dlgBox = box;
		});
		if (r !== 'ok' && r !== 'delete') return;
		S.ui.dlgBox._read();
		try
		{
			if (r === 'delete')
			{
				await del(`/objects/recipes_pos/${x.id}`);
			}
			else
			{
				if (!st.amount) return toast('Give it an amount.', { error: true });
				const body = {
					recipe_id: parseInt(recipeId, 10), product_id: parseInt(st.productId, 10), qu_id: parseInt(st.quId, 10),
					amount: st.amount / factor(st.productId, st.quId), note: st.note || null, ingredient_group: st.group || null
				};
				if (x) await put(`/objects/recipes_pos/${x.id}`, body);
				else await post('/objects/recipes_pos', body);
			}
		}
		catch (e) { return toast(e.message, { error: true }); }
		S.data.fulfillment = await get('/recipes/fulfillment').catch(() => S.data.fulfillment);
		fillEditor(sheet);
	}

	// ---------------------------------------------------------------- wiring

	B.pages.push({ id: 'recipes', label: 'Recipes', icon: 'book', sub: 'What you can cook from stock', on: () => flag('RECIPES'), view: renderRecipes });

	document.addEventListener('input', debounce((e) =>
	{
		if (e.target.id !== 'recipe-q') return;
		S.ui.recipeQ = e.target.value;
		drawList();
	}, 120));

	B.on('route', (r) =>
	{
		if (r !== 'recipes' || !S.loaded) return;
		loadRecipes().then(renderView).catch((e) => toast(e.message, { error: true }));
	});

	Object.assign(actions, {
		recipe: (el) => openRecipe(el.dataset.id),
		'recipe-filter': (el) => { S.ui.recipeFilter = el.dataset.id; renderView(); },
		'recipe-request': (el) => toggleRequest(el),
		'recipe-share': (el) => shareRecipe(el.dataset.id),
		'recipe-servings': (el) => changeServings(el.dataset.id, parseInt(el.dataset.n, 10)),
		'recipe-cookmode': (el) => B.cookMode(el.dataset.id),
		'recipe-shop': (el) => shopMissing(el.dataset.id),
		'recipe-plan': (el) => planRecipe(el.dataset.id),
		'recipe-add': () => addRecipe(),
		'recipe-edit': (el) => { closeSheet(true); openEditor(el.dataset.id); },
		'recipe-save': (el) => saveRecipe(el.dataset.id),
		'recipe-delete': (el) => deleteRecipe(el.dataset.id),
		'recipe-photo': (el) => recipePhoto(el.dataset.id),
		'ing-edit': (el) => editIngredient(el.dataset.id),
		'recipe-amount': (el) => settleAmount(el)
	});
	// The product sheet's picture action, for recipe pictures too
	if (!actions.photo) actions.photo = (el) => viewPhoto(el.dataset.path);

	Object.assign(B, { loadRecipes, openRecipe, loadSteps, splitSteps, ingredientText, loadConversions, cookRecipe: cook, recipeOf });
})(window.Basil);
