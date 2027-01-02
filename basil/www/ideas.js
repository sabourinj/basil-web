/* Basil Web: meal ideas from what's in stock, by Gemini, as in Basil for Android. Without
 * Gemini the card lists Grocy's own recipes that are fully in stock. Loaded after plan.js. */
(function (B)
{
	'use strict';
	const { C, S, links, U, esc, $, nf, icon, recipeThumb, iso, parseDay, today, addDays, daysUntil, fmtDay, quName, renderView, renderNav,
		openSheet, closeSheet, toast, actions, aiReady, flagged } = B;

	const MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Snack', 'Dessert'];
	const EATERS = ['Everyone', 'Kids', 'Adults'];
	const SERVINGS = [1, 2, 3, 4, 6, 8];
	// What the household always has: Gemini assumes them and doesn't plan around them, and they stay out
	// of the stock it's shown. Basil Server keeps one list for the household (pantry_staples, shared with recipe
	// import and the other apps); on grocy this browser keeps it, as it keeps the Gemini key.
	const STAPLES = 'salt, pepper, oil, butter, flour, sugar, vinegar, baking powder, baking soda, herbs and spices';
	let household = null;  // Basil Server's list, once read
	const servings = () => (SERVINGS.includes(+B.prefs.ideaServings) ? +B.prefs.ideaServings : 4);
	const staplesText = () => household ? household.staples.join(', ')
		: C.pantryStaples ? B.STAPLES_DEFAULT.join(', ') : B.prefs.pantryStaples == null ? STAPLES : String(B.prefs.pantryStaples);
	const stapleTerms = () => staplesText().toLowerCase().split(/[,;\n]/).map((t) => t.trim()).filter(Boolean);

	// A stock item that's one of them: "Olive oil", "Sea salt", "Flour, all-purpose"; not "Flour tortillas"
	// or "Sugar snap peas", which only start with one
	function isStaple(name, terms)
	{
		const core = String(name || '').toLowerCase().split(/[,(]/)[0].trim();
		return terms.some((t) => [t, t + 's', t + 'es'].some((w) => core === w || core.endsWith(' ' + w)));
	}
	// One request at a time; it keeps going while you look at other tabs
	const I = { req: null, slot: null, state: 'ask', ideas: [], error: '', loadingText: '', adding: null, confirmed: null, planned: {} };

	// ---------------------------------------------------------------- the card on Plan

	// What to make: the recipes stock covers now, the ones using what's due soon first and each group shuffled, in a row of picture
	// tiles, led by a tile asking Gemini for ideas so it's in sight however many recipes follow. Plan on a
	// tile asks which day and meal; a tile can also be dragged onto a meal. With no recipe covered, the
	// card is just the ask.
	// A fresh order for the recipe tiles each time you come to the page, steady while you're on it
	let shuffle = {};
	window.addEventListener('hashchange', () => { shuffle = {}; });
	const shuffled = (id) => (id in shuffle ? shuffle[id] : (shuffle[id] = Math.random()));

	// Under a tile: who asked for it, or why it's there
	function tileSub(f)
	{
		const q = B.recipeRequestOf && B.recipeRequestOf(f.recipe_id);
		if (q) return `${icon(q.mine ? 'thumbUp' : 'thumbUpLine', 'tiny')}${esc('Requested by ' + B.whoAsked(q))}`;
		return f.due_score > 0 ? 'Uses things due soon' : 'All in stock';
	}

	// Leftovers still good lead the row when there are some (o.lead, their tiles, and o.sub, which meal
	// they're for), so leftovers, Gemini and recipes share one card: eat up what's cooked first.
	function ideasCard(slot, o)
	{
		const lead = (o && o.lead) || '';
		const ai = aiReady();
		const recipe = (id) => S.data.recipes.find((r) => r.id == id);
		const fulfil = (id) => S.data.fulfillment.find((f) => f.recipe_id == id) || { recipe_id: id };
		// Recipes people asked for come first, most wanted first, whether or not they're all in stock; then
		// what's all in stock, the ones using things due soon first
		const requested = (S.data.recipeRequests || []).filter((q) => recipe(q.recipe_id) && recipe(q.recipe_id).type === 'normal').map((q) => fulfil(q.recipe_id));
		const asked = new Set(requested.map((f) => String(f.recipe_id)));
		const cookable = requested.concat(S.data.fulfillment.filter((f) => f.need_fulfilled == 1 && !B.noIngredients(f) && recipe(f.recipe_id) && recipe(f.recipe_id).type === 'normal' && !asked.has(String(f.recipe_id)))
			.sort((a, b) => ((b.due_score || 0) > 0) - ((a.due_score || 0) > 0) || shuffled(a.recipe_id) - shuffled(b.recipe_id))).slice(0, Math.max(6, requested.length));
		const sec = slot.section ? slot.section.id : '';
		const at = `data-day="${slot.day}" data-section="${sec}"`;
		const working = I.state === 'loading';
		const n = cookable.length;
		const sub = lead ? esc(o.sub || '') : n ? '' : ai ? 'Meal ideas from your stock, using what’s expiring first' : 'Turn on Gemini AI in Settings for meal ideas';
		// The sparkle is Gemini's: without AI, a card of recipes you can make has none (as on Android and iOS)
		const head = `<div class="card-head">${ai || (!n && !lead) ? icon('sparkle') : ''}<div><b>${lead ? 'What to eat' : 'What can I make?'}</b>${sub ? `<div class="muted">${sub}</div>` : ''}</div>
			${n || lead ? '' : `<button class="btn ${ai ? 'primary' : ''}" data-act="ideas-open" ${at} ${ai ? '' : 'disabled'}>${working ? 'Working…' : 'Suggest'}</button>`}</div>`;
		if (!n && !lead) return `<div class="card ideas">${head}</div>`;
		const tiles = cookable.map((f) =>
		{
			const r = recipe(f.recipe_id);
			const pic = recipeThumb(r, 'lo-pic');
			// Tapped, it opens the recipe, as a meal on the plan does; held, it drags onto a meal
			const opens = !!B.openRecipe;
			return `<div class="lo${opens ? ' opens' : ''}" data-recipe="${r.id}" ${opens ? `data-act="recipe-open" data-id="${r.id}"` : ''} title="${opens ? `Open ${esc(r.name)}, or drag it onto a meal to plan it` : 'Drag onto a meal to plan it'}">${links() && !opens ? `<a href="${U('/recipes?recipe=' + r.id)}" title="Open ${esc(r.name)} in Grocy">${pic}</a>` : pic}
				<div class="lb"><b>${esc(r.name)}</b><small>${tileSub(f)}</small>
				<button class="btn" data-act="make-plan" data-id="${r.id}" ${at}>${icon('calendar')}Plan</button></div></div>`;
		}).join('');
		const ask = ai ? `<button class="lo ask" data-act="ideas-open" ${at}>${icon('sparkle')}<b>${working ? 'Working…' : 'Suggest'}</b><small>New ideas from Gemini</small></button>` : '';
		return `<div class="card ideas">${head}<div class="shelf">${lead}${ask}${tiles}</div></div>`;
	}

	// A recipe from the card into a meal: the one asked for, starting from the next open one; or, dragged,
	// the one it's dropped on (day and section given)
	async function planCookable(id, day, section, picked)
	{
		const r = S.data.recipes.find((x) => x.id == id);
		if (!r) return;
		let to = { day, section };
		if (!picked)
		{
			to = await B.slotPicker({ title: `Plan ${r.name}`, day, section, ok: 'Plan' });
			if (!to) return;
		}
		const body = { day: to.day, type: 'recipe', recipe_id: r.id, recipe_servings: parseFloat(r.desired_servings || r.base_servings) || 1 };
		if (to.section) body.section_id = parseInt(to.section, 10);
		try
		{
			await B.post('/objects/meal_plan', body);
			toast(`Planned ${r.name} for ${B.when(to.day, to.section)}`);
		}
		catch (e) { toast('Failed to add to the meal plan: ' + e.message, { error: true }); }
		await B.loadPlan().catch(() => {});
		renderView();
	}

	// ---------------------------------------------------------------- the request

	function defaultMeal(section)
	{
		if (section) return section.name;
		if (I.req) return I.req.meal;
		const m = new Date().getHours() * 60 + new Date().getMinutes();
		return m < 630 ? 'Breakfast' : m < 870 ? 'Lunch' : 'Dinner';
	}

	// "Kids Breakfast" -> Kids, Breakfast; "Dinner" -> Everyone, Dinner
	function forSection(name)
	{
		const prev = I.req || { eaters: 'Everyone', note: '' };
		const exact = MEALS.find((m) => m.toLowerCase() === String(name).toLowerCase());
		if (exact) return { meal: exact, eaters: 'Everyone', note: prev.note };
		const w = String(name).trim().split(/\s+/);
		const who = EATERS.slice(1).find((e) => e.toLowerCase().replace(/s$/, '') === (w[0] || '').toLowerCase().replace(/s$/, ''));
		if (who && w.length > 1) return { meal: w.slice(1).join(' '), eaters: who, note: prev.note };
		return { meal: name, eaters: prev.eaters, note: prev.note };
	}

	const reqLabel = (r) => `${r.eaters && r.eaters !== 'Everyone' ? `${r.eaters} · ${r.meal}` : r.meal} · ${r.servings || servings()} serving${(r.servings || servings()) === 1 ? '' : 's'}`;

	function stockLines()
	{
		const terms = stapleTerms();
		const rows = B.productRows().filter((r) => r.amount > 0 && r.p.name.trim())
			.filter((r) => !(flagged(r.p, 'leftover') && r.due && r.due.days < 0))
			.filter((r) => flagged(r.p, 'leftover') || !isStaple(r.p.name, terms));
		const line = (r) =>
		{
			let s = `- ${r.p.name} (${nf.format(r.amount)} ${quName(r.p.qu_id_stock, r.amount)}${flagged(r.p, 'leftover') ? ', a cooked leftover' : ''}`;
			if (r.due && r.due.days <= C.dueSoonDays)
			{
				const d = r.due.days;
				s += d < 0 ? `, expired ${-d} days ago` : d === 0 ? ', due today' : d === 1 ? ', due tomorrow' : `, due in ${d} days`;
			}
			return s + ')';
		};
		const expiring = rows.filter((r) => r.due && r.due.days <= C.dueSoonDays).sort((a, b) => a.due.days - b.due.days);
		const others = rows.filter((r) => !expiring.includes(r)).sort((a, b) => a.p.name.localeCompare(b.p.name));
		const all = expiring.concat(others).slice(0, 150);
		return { expiring: all.filter((r) => expiring.includes(r)).map(line), others: all.filter((r) => !expiring.includes(r)).map(line), leftovers: rows.some((r) => flagged(r.p, 'leftover')), any: rows.length > 0 };
	}

	function buildPrompt(req, s)
	{
		const meal = req.meal.toLowerCase();
		const who = { Everyone: 'the whole household', Kids: 'kids', Adults: 'adults' }[req.eaters] || req.eaters;
		const n = req.servings || servings();
		const staples = staplesText().trim();
		const lines = [
			'You are helping a household decide what to cook from what they already have.',
			'Suggest 4 different meals that can be made mostly from the stock below.',
			`They're planning ${meal} for ${who}, ${n} serving${n === 1 ? '' : 's'}.`,
			`Every suggestion must suit that: a real ${meal} dish, at the size and effort that meal usually takes.`,
			`Give every ingredient with the amount needed for ${n} serving${n === 1 ? '' : 's'}, in everyday kitchen units (6 eggs, 200 g spinach, 1 tbsp oil),`,
			'and never more of a stock item than is listed. Put the amounts in the steps too where they matter.',
			'Each ingredient\'s "amount" is a number (0.5 for half) or null when it\'s to taste, and "unit" a short unit (g, kg, ml, l, tbsp, tsp, cup)',
			'or "" when it\'s a count (6 eggs). For one from stock, "stock_item" is that stock item\'s name exactly as listed below; otherwise "".',
			'Write the steps for someone cooking with the recipe open beside them: one action each, in order, with times and heat where they matter.'
		];
		if (req.eaters === 'Kids') lines.push('Make them kid-friendly: familiar flavours, mild rather than spicy, easy to eat.');
		if (req.eaters === 'Adults') lines.push('They can be more grown-up in flavour; no need to keep them kid-friendly.');
		if (req.note) lines.push(`Also keep this in mind: ${req.note}`);
		lines.push('Use up the expiring items first: every suggestion should use at least one of them if any are listed,', 'and together the suggestions should cover as many of them as is sensible.');
		if (s.leftovers) lines.push('Items marked as a cooked leftover are dishes already made: suggest eating them up first,', 'warmed up as they are or with a simple side from stock, rather than as raw ingredients.');
		lines.push(staples ? `Pantry staples are always on hand and aren't listed below: ${staples}, and water.` : 'Water is always on hand.',
			"Use staples freely where a dish needs them, but don't build a suggestion around one or count it as using up stock,",
			'and leave them out of "uses", "uses_expiring" and "missing". List them in "ingredients" with "from": "staple".',
			'Keep the missing ingredients to a short list, and none at all where you can.',
			"Ignore non-food items. Don't suggest using expired items that would be unsafe to eat.", '',
			'Expiring soon or already expired:', ...(s.expiring.length ? s.expiring : ['(none)']), '',
			'Everything else in stock:', ...(s.others.length ? s.others : ['(none)']), '',
			'Answer only with JSON in exactly this shape:',
			'{"suggestions": [{ "title": "short dish name", "summary": "one sentence: what it is and which expiring items it uses up", "ingredients": [{ "amount": 6, "unit": "", "name": "eggs", "stock_item": "Eggs", "from": "stock | staple | buy" }], "uses": ["stock item names exactly as listed above"], "uses_expiring": ["the expiring item names it uses, exactly as listed above"], "missing": ["ingredients not in stock and not staples"], "steps": ["4 to 8 short steps, one action each"] }]}');
		return lines.join('\n');
	}

	// The answer's shape, for Gemini's structured output
	const STRINGS = { type: 'ARRAY', items: { type: 'STRING' } };
	const IDEAS_SCHEMA = {
		type: 'OBJECT', required: ['suggestions'],
		properties: {
			suggestions: {
				type: 'ARRAY',
				items: {
					type: 'OBJECT', required: ['title', 'summary', 'ingredients', 'steps'],
					propertyOrdering: ['title', 'summary', 'ingredients', 'uses', 'uses_expiring', 'missing', 'steps'],
					properties: {
						title: { type: 'STRING' }, summary: { type: 'STRING' },
						ingredients: {
							type: 'ARRAY',
							items: {
								type: 'OBJECT', required: ['name', 'from'], propertyOrdering: ['amount', 'unit', 'name', 'stock_item', 'from'],
								properties: { amount: { type: 'NUMBER', nullable: true }, unit: { type: 'STRING' }, name: { type: 'STRING' }, stock_item: { type: 'STRING' }, from: { type: 'STRING', enum: ['stock', 'staple', 'buy'] } }
							}
						},
						uses: STRINGS, uses_expiring: STRINGS, missing: STRINGS, steps: STRINGS
					}
				}
			}
		}
	};

	// "6", "200 g", "½ cup": an amount from Gemini as a person writes it
	function amountText(g)
	{
		const a = typeof g.amount === 'number' ? (Math.abs(g.amount - 0.5) < 1e-9 ? '½' : Math.abs(g.amount - 0.25) < 1e-9 ? '¼' : nf.format(g.amount)) : String(g.amount || '');
		return [a, g.unit].filter(Boolean).join(' ');
	}

	function parseIdeas(j)
	{
		const list = Array.isArray(j) ? j : (j && j.suggestions) || [];
		const clean = (a) => (Array.isArray(a) ? a.map((x) => String(x || '').trim()).filter(Boolean) : []);
		const seen = new Set();
		const ings = (a) => (Array.isArray(a) ? a : []).map((g) => (g && typeof g === 'object'
			? { amount: typeof g.amount === 'number' && g.amount > 0 ? g.amount : g.amount == null || typeof g.amount === 'number' ? null : String(g.amount).trim(),
				unit: String(g.unit || '').trim(), name: String(g.name || '').trim(), stockItem: String(g.stock_item || '').trim(),
				from: ['stock', 'staple', 'buy'].includes(g.from) ? g.from : 'stock' }
			: { amount: null, unit: '', name: String(g || '').trim(), stockItem: '', from: 'stock' })).filter((g) => g.name);
		return list.map((x) => ({ title: String(x.title || '').trim(), summary: String(x.summary || '').trim(), ingredients: ings(x.ingredients), uses: clean(x.uses), usesExpiring: clean(x.uses_expiring), missing: clean(x.missing), steps: clean(x.steps) }))
			.filter((x) => x.title && !seen.has(x.title.toLowerCase()) && seen.add(x.title.toLowerCase()));
	}

	const picturePrompt = (x) => `A realistic, appetizing photograph of a home-cooked dish: ${x.title}. ${x.summary} Plated on a simple plate on a kitchen table, soft natural light, seen from slightly above. Square framing. No text, labels, logos, hands or people.`;

	// The first open slot this week for that meal, else that meal today or tomorrow
	function slotForMeal(meal)
	{
		const sec = B.named().find((s) => s.name.toLowerCase() === meal.toLowerCase());
		if (!sec) return null;
		const open = B.openMeals(50).find((o) => o.section && o.section.id == sec.id);
		if (open) return open;
		const t = iso(today());
		return { day: B.sectionOver(t, sec) ? iso(addDays(today(), 1)) : t, section: sec };
	}

	async function suggest()
	{
		const req = I.req;
		req.servings = req.servings || servings();
		if (I.slot && I.slot.section && I.slot.section.name.toLowerCase() !== req.meal.toLowerCase()) I.slot = slotForMeal(req.meal);
		else if (!I.slot || !I.slot.section) I.slot = slotForMeal(req.meal) || I.slot;
		I.confirmed = null;
		I.planned = {};
		if (!aiReady()) return failIdeas(B.aiAllowed() ? 'Turn on Gemini AI in Settings to get meal ideas.' : 'An admin has turned Gemini AI off for your account.');
		if (C.pantryStaples) household = await B.loadStaples().catch(() => household);
		const s = stockLines();
		if (!s.any) return failIdeas('Nothing in stock to cook from yet.');
		I.state = 'loading';
		I.loadingText = 'Looking through your stock…';
		draw();
		try
		{
			const ideas = parseIdeas(await B.ai.json(buildPrompt(req, s), 0.7, IDEAS_SCHEMA));
			if (!ideas.length) return failIdeas("Gemini didn't come up with anything. Try again.");
			I.loadingText = 'Drawing the dishes…';
			draw();
			await Promise.all(ideas.map((x) => B.ai.image(picturePrompt(x)).then((b) => { x.picture = b; x.url = URL.createObjectURL(b); }).catch(() => {})));
			I.ideas = ideas;
			I.state = 'ideas';
			news();
		}
		catch (e)
		{
			return failIdeas("Couldn't get meal ideas: " + e.message);
		}
		draw();
	}

	function failIdeas(msg)
	{
		I.state = 'error';
		I.error = msg;
		news();
		draw();
	}

	// Ideas ready while you're elsewhere: the Plan tab sparkles until you look
	function news()
	{
		if (S.route !== 'plan' || document.visibilityState !== 'visible' || !$('.sheet.ideas-sheet'))
		{
			S.ui.planNews = true;
			renderNav();
		}
	}

	// ---------------------------------------------------------------- the sheet

	function open(slot)
	{
		I.slot = slot;
		if (I.state === 'ask' || I.state === 'error' || !I.req)
		{
			const sec = slot && slot.section;
			I.req = sec ? forSection(sec.name) : { meal: defaultMeal(null), eaters: (I.req || {}).eaters || 'Everyone', note: (I.req || {}).note || '' };
			I.req.servings = servings();
			if (I.state !== 'loading') I.state = 'ask';
		}
		const sheet = openSheet('');
		sheet.classList.add('ideas-sheet');
		S.ui.planNews = false;
		renderNav();
		draw();
	}

	function draw()
	{
		const sheet = $('.sheet.ideas-sheet');
		if (!sheet) return;
		const req = I.req;
		const slotText = I.slot ? B.when(I.slot.day, I.slot.section && I.slot.section.id) : '';
		const head = `<div class="grab"></div>
			<div class="ideas-head"><div><h2>Meal ideas</h2><p class="muted">${req && I.state !== 'ask' ? esc(reqLabel(req)) + ' · expiring items first' : 'From your stock, expiring items first'}</p></div>
			${I.state === 'ideas' || I.state === 'error' ? `<button class="btn ghost" data-act="ideas-change">Change</button><button class="btn" data-act="ideas-again">${icon('refresh')}${I.state === 'error' ? 'Try again' : 'New ideas'}</button>` : ''}</div>`;
		if (I.state === 'ask')
		{
			const meals = [...new Set(MEALS.concat(B.named().map((s) => s.name)).concat(req.meal ? [req.meal] : []).map((m) => m.trim()).filter(Boolean).map((m) => m.toLowerCase()))]
				.map((l) => MEALS.concat(B.named().map((s) => s.name)).concat([req.meal]).find((m) => m.trim().toLowerCase() === l));
			sheet.innerHTML = head + `
				<label class="dlg-label">What are you planning?</label>
				<div class="chips">${meals.map((m) => `<button class="chip ${m === req.meal ? 'on' : ''}" data-act="ideas-meal" data-v="${esc(m)}">${esc(m)}</button>`).join('')}</div>
				<label class="dlg-label">Who's eating?</label>
				<div class="chips">${EATERS.map((e) => `<button class="chip ${e === req.eaters ? 'on' : ''}" data-act="ideas-eaters" data-v="${e}">${e}</button>`).join('')}</div>
				<label class="dlg-label">How many servings?</label>
				<div class="chips">${SERVINGS.map((n) => `<button class="chip ${n === req.servings ? 'on' : ''}" data-act="ideas-servings" data-v="${n}">${n}</button>`).join('')}</div>
				<div class="field"><label for="ideas-note">Anything else? (optional)</label><input id="ideas-note" maxlength="200" placeholder="e.g. quick, vegetarian, no nuts" value="${esc(req.note || '')}"></div>
				${C.pantryStaples ? '<div data-staples-host></div>' : `<details class="ideas-staples"><summary>Pantry staples <span class="faint">${esc(staplesText().trim() || 'none')}</span></summary>
					<div class="field"><label for="ideas-staples">Always on hand, so Gemini doesn’t plan around them or count them as missing</label>
					<textarea id="ideas-staples" rows="2" maxlength="500" placeholder="${esc(STAPLES)}">${esc(staplesText())}</textarea></div></details>`}
				<button class="btn primary block" data-act="ideas-go">✨ Suggest ${esc(req.meal.toLowerCase())} ideas</button>`;
			const note = $('#ideas-note', sheet);
			note.addEventListener('input', () => { req.note = note.value; });
			note.addEventListener('keydown', (e) => { if (e.key === 'Enter') suggest(); });
			const st = $('#ideas-staples', sheet);
			if (st) st.addEventListener('change', () => { B.setPref('pantryStaples', st.value.trim()); draw(); });
			// The household's list, from Basil Server, to see and tick
			const host = $('[data-staples-host]', sheet);
			if (host) B.loadStaples().then((got) => { household = got; if (host.isConnected) B.staplesPicker(host); }).catch(() => {});
			return;
		}
		if (I.state === 'loading')
		{
			sheet.innerHTML = head + `<div class="ideas-loading"><canvas class="salad" width="360" height="300"></canvas><b>${esc(I.loadingText)}</b><p class="faint">This takes a while. You can look around Basil meanwhile; the Plan tab sparkles when they're ready.</p></div>`;
			saladToss(sheet.querySelector('canvas'));
			return;
		}
		if (I.state === 'error')
		{
			sheet.innerHTML = head + `<div class="empty">${icon('alert')}<div>${esc(I.error)}</div></div>`;
			return;
		}
		sheet.innerHTML = head + `<div class="stack">${I.ideas.map((x, i) =>
		{
			const exp = new Set(x.usesExpiring.map((u) => u.toLowerCase()));
			const planned = I.planned[i];
			const adding = I.adding === i || I.adding === 'save' + i;
			return `
				<div class="card idea">
					${x.url ? `<img class="idea-pic" alt="" src="${x.url}">` : ''}
					<h3>${esc(x.title)}</h3>
					<p class="muted">${esc(x.summary)}</p>
					${x.ingredients.length ? ingredientsHtml(x, exp)
						: `${x.uses.length ? `<div class="chips">${x.uses.map((u) => `<span class="chip static ${exp.has(u.toLowerCase()) ? 'red' : ''}">${esc(u)}</span>`).join('')}</div>` : ''}
					${x.missing.length ? `<p class="faint">Also needs: ${esc(x.missing.join(', '))}</p>` : ''}`}
					${x.steps.length ? `<details><summary>How to make it</summary><ol>${x.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol></details>` : ''}
					${planned ? `<div class="green-text">${icon('check')}Planned for ${esc(planned)}${x.recipeId ? ' · saved in Recipes' : ''}</div>`
						: adding ? `<div class="faint"><span class="spinner"></span>${I.adding === 'save' + i ? 'Saving the recipe…' : 'Adding to the plan…'}</div>`
						: I.choosing === i ? choiceHtml(i)
						: `<div class="idea-btns"><button class="btn" data-act="idea-add" data-i="${i}" ${I.adding != null ? 'disabled' : ''}>${icon('calendar')}Add to plan</button>
							${C.recipeSteps ? x.recipeId ? `<button class="btn ghost" data-act="recipe" data-id="${x.recipeId}">${icon('check')}In Recipes</button>`
								: `<button class="btn ghost" data-act="idea-save" data-i="${i}" ${I.adding != null ? 'disabled' : ''}>${icon('book')}Save recipe</button>` : ''}</div>`}
				</div>`;
		}).join('')}</div>`;
	}

	// What an idea takes, with amounts: stock first, then what to buy, then the staples
	function ingredientsHtml(x, exp)
	{
		const expiring = (g) => exp.has(g.name.toLowerCase()) || [...exp].some((u) => g.name.toLowerCase().includes(u) || u.includes(g.name.toLowerCase()));
		const order = { stock: 0, buy: 1, staple: 2 };
		const rows = x.ingredients.slice().sort((a, b) => order[a.from] - order[b.from]).map((g) => `<li class="${g.from}">
			<span class="amt">${esc(amountText(g))}</span><span class="nm">${esc(g.name)}</span>
			${g.from === 'buy' ? '<span class="tag amber">To buy</span>' : g.from === 'staple' ? '<span class="tag">Pantry</span>' : expiring(g) ? '<span class="tag red">Expiring</span>' : ''}</li>`).join('');
		return `<div class="idea-ings"><b>Serves ${I.req.servings || servings()}</b><ul>${rows}</ul></div>`;
	}

	const ingredientLines = (x) => x.ingredients.map((g) => `- ${amountText(g) ? amountText(g) + ' ' : ''}${g.name}${g.from === 'buy' ? ' (to buy)' : ''}`);

	// Which day and meal, each time
	function choiceHtml(i)
	{
		const c = I.choice;
		const secs = B.named();
		const dayLabel = (n) => (n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : addDays(today(), n).toLocaleDateString(C.locale, { weekday: 'long' }));
		const ready = c.day && (!secs.length || c.section);
		return `
			<div class="idea-choice">
				<label class="dlg-label">Which day?</label>
				<div class="chips">${[0, 1, 2].map((n) => { const d = iso(addDays(today(), n)); return `<button class="chip ${c.day === d ? 'on' : ''}" data-act="idea-day" data-v="${d}">${dayLabel(n)}</button>`; }).join('')}</div>
				${secs.length ? `<label class="dlg-label">Which meal?</label><div class="chips">${secs.map((s) => `<button class="chip ${String(c.section) === String(s.id) ? 'on' : ''}" data-act="idea-sec" data-v="${s.id}">${esc(s.name)}</button>`).join('')}</div>` : ''}
				<div class="dlg-btns"><button class="btn" data-act="idea-cancel">Cancel</button>
				<button class="btn primary" data-act="idea-confirm" data-i="${i}" ${ready ? '' : 'disabled'}>${ready ? esc(addText(c)) : 'Add to plan'}</button></div>
			</div>`;
	}

	function addText(c)
	{
		const n = daysUntil(c.day);
		const day = n === 0 ? 'today' : n === 1 ? 'tomorrow' : 'on ' + parseDay(c.day).toLocaleDateString(C.locale, { weekday: 'long' });
		const sec = c.section && B.sectionOf(c.section);
		return sec ? `Add to ${sec.name.toLowerCase()} ${day}` : `Add to plan ${day}`;
	}

	async function addIdea(i, slot)
	{
		const x = I.ideas[i];
		I.adding = i;
		I.choosing = null;
		draw();
		try
		{
			// Basil Server makes it a recipe, with its ingredients and steps, and the plan gets the recipe
			if (C.recipeSteps)
			{
				const id = await saveIdea(x);
				const body = { day: slot.day, type: 'recipe', recipe_id: id, recipe_servings: I.req.servings || servings() };
				if (slot.section) body.section_id = parseInt(slot.section, 10);
				await B.post('/objects/meal_plan', body);
				I.planned[i] = B.when(slot.day, slot.section);
				toast(`Planned ${x.title} for ${B.when(slot.day, slot.section)}, and saved it in Recipes${madeText(x)}`);
				await B.loadPlan().catch(() => {});
				if (S.route === 'plan') renderView();
				news();
				I.adding = null;
				return draw();
			}
			let pic = x.picture;
			if (!pic) pic = await B.ai.image(picturePrompt(x)).catch(() => null);
			const n = I.req.servings || servings();
			const what = x.ingredients.length ? ['', `Serves ${n}`, ...ingredientLines(x)]
				: [x.uses.length ? `Uses: ${x.uses.join(', ')}` : '', x.missing.length ? `Also needs: ${x.missing.join(', ')}` : ''];
			const instructions = [x.summary, ...what, '', ...x.steps.map((s, k) => `${k + 1}. ${s}`)]
				.filter((l, n, a) => l || (n > 0 && a[n - 1])).join('\n').trim();
			const r = await B.addPlanNote({ day: slot.day, section: slot.section, title: x.title, instructions, picture: pic, ai: true });
			I.planned[i] = B.when(slot.day, slot.section);
			toast(`Planned ${x.title} for ${B.when(slot.day, slot.section)}${r.pictureSaved ? '' : ' (no picture this time)'}`);
			await B.loadPlan().catch(() => {});
			if (S.route === 'plan') renderView();
			news();
		}
		catch (e)
		{
			toast('Failed to add to the meal plan: ' + e.message, { error: true });
		}
		I.adding = null;
		draw();
	}

	// An idea as a recipe on Basil Server: its ingredients matched to products (a new product for one to buy
	// that none matches), its steps, and its picture. Once: planning it again plans the same recipe.
	async function saveIdea(x)
	{
		if (x.recipeId) return x.recipeId;
		const res = await B.post('/basil/recipes', {
			name: x.title, servings: I.req.servings || servings(), steps: x.steps,
			ingredients: x.ingredients.map((g) => ({ name: g.name, amount: g.amount, unit: g.unit, stock_item: g.stockItem, from: g.from }))
		});
		x.recipeId = res.created_object_id;
		x.made = res.ingredients || [];
		const pic = x.picture || await B.ai.image(picturePrompt(x)).catch(() => null);
		if (pic)
		{
			try
			{
				const name = B.newPictureName();
				await B.raw('PUT', '/files/recipepictures/' + btoa(name), pic);
				await B.put(`/objects/recipes/${x.recipeId}`, { picture_file_name: name });
			}
			catch (e) { /* kept without a picture */ }
		}
		// New products for what's to buy, and the recipe itself
		await Promise.all([x.made.some((g) => g.created) ? B.loadStock().catch(() => {}) : null, B.loadRecipes ? B.loadRecipes().catch(() => {}) : null]);
		return x.recipeId;
	}

	function madeText(x)
	{
		const added = (x.made || []).filter((g) => g.created).map((g) => g.product_name);
		return added.length ? `. New product${added.length === 1 ? '' : 's'} for what's missing: ${added.join(', ')}` : '';
	}

	async function saveOnly(i)
	{
		const x = I.ideas[i];
		I.adding = 'save' + i;
		draw();
		try
		{
			await saveIdea(x);
			toast(`Saved ${x.title} in Recipes${madeText(x)}`, { action: 'Open', onAction: () => { closeSheet(true); B.openRecipe(x.recipeId); } });
		}
		catch (e) { toast("Couldn't save the recipe: " + e.message, { error: true }); }
		I.adding = null;
		draw();
	}

	// ---------------------------------------------------------------- salad toss
	// A bowl tosses its salad while Gemini thinks (Android's SaladToss, drawn on a canvas)

	// The colours the salad and the juggling chef are drawn in: the theme's text colour, with the cuts in the
	// sheet's own colour (white on the dark sheet as on Android, plum on the light one)
	function inkAndCut(canvas)
	{
		const css = getComputedStyle(document.documentElement);
		const sheet = canvas.closest('.sheet') || document.body;
		const bg = getComputedStyle(sheet).backgroundColor;
		return {
			ink: css.getPropertyValue('--text').trim() || '#fff',
			cut: bg && !/rgba\(.*,\s*0\)|transparent/.test(bg) ? bg : css.getPropertyValue('--bg').trim() || '#6A4560'
		};
	}

	// One piece of salad, centred on the origin, [u] its unit and [s] its size: a leaf, a slice of tomato,
	// cucumber or onion, a crouton, an olive
	function saladBit(ctx, c, u, kind, s)
	{
		const { ink, cut } = c;
		ctx.fillStyle = ink;
		ctx.strokeStyle = cut;
		ctx.lineWidth = u * 0.12 * s;
		ctx.beginPath();
		if (kind === 'leaf')
		{
			ctx.moveTo(-u * 1.3 * s, 0);
			ctx.bezierCurveTo(-u * 0.5 * s, -u * 0.9 * s, u * 0.6 * s, -u * 0.8 * s, u * 1.3 * s, 0);
			ctx.bezierCurveTo(u * 0.6 * s, u * 0.8 * s, -u * 0.5 * s, u * 0.9 * s, -u * 1.3 * s, 0);
			ctx.fill();
			ctx.beginPath(); ctx.moveTo(-u * 1.1 * s, 0); ctx.lineTo(u * 1.1 * s, 0);
			for (const x of [-0.5, 0, 0.5]) { ctx.moveTo(x * u * s, 0); ctx.lineTo((x + 0.3) * u * s, -u * 0.4 * s); ctx.moveTo(x * u * s, 0); ctx.lineTo((x + 0.3) * u * s, u * 0.4 * s); }
			ctx.stroke();
		}
		else if (kind === 'tomato' || kind === 'cucumber' || kind === 'onion')
		{
			ctx.arc(0, 0, u * s, 0, Math.PI * 2);
			ctx.fill();
			ctx.beginPath();
			ctx.arc(0, 0, u * 0.7 * s, 0, Math.PI * 2);
			if (kind === 'onion') ctx.arc(0, 0, u * 0.4 * s, 0, Math.PI * 2);
			ctx.stroke();
			if (kind !== 'onion') for (let i = 0; i < (kind === 'tomato' ? 3 : 6); i++)
			{
				const a = i / (kind === 'tomato' ? 3 : 6) * Math.PI * 2;
				ctx.beginPath(); ctx.fillStyle = cut;
				ctx.arc(Math.cos(a) * u * 0.38 * s, Math.sin(a) * u * 0.38 * s, u * 0.1 * s, 0, Math.PI * 2);
				ctx.fill(); ctx.fillStyle = ink;
			}
		}
		else if (kind === 'crouton')
		{
			ctx.roundRect ? ctx.roundRect(-u * 0.7 * s, -u * 0.7 * s, u * 1.4 * s, u * 1.4 * s, u * 0.25 * s) : ctx.rect(-u * 0.7 * s, -u * 0.7 * s, u * 1.4 * s, u * 1.4 * s);
			ctx.fill();
			ctx.fillStyle = cut;
			for (const [x, y] of [[-0.3, -0.2], [0.25, 0.1], [-0.05, 0.35]]) { ctx.beginPath(); ctx.arc(x * u * s, y * u * s, u * 0.1 * s, 0, Math.PI * 2); ctx.fill(); }
		}
		else
		{
			ctx.ellipse(0, 0, u * 0.9 * s, u * 0.65 * s, 0, 0, Math.PI * 2);
			ctx.fill();
			ctx.beginPath(); ctx.fillStyle = cut; ctx.arc(u * 0.3 * s, 0, u * 0.2 * s, 0, Math.PI * 2); ctx.fill();
		}
	}

	function saladToss(canvas)
	{
		if (!canvas) return;
		const ctx = canvas.getContext('2d');
		const W = canvas.width, H = canvas.height;
		let c = inkAndCut(canvas), ink = c.ink, cut = c.cut;
		const colours = () => { c = inkAndCut(canvas); ink = c.ink; cut = c.cut; };
		let checked = 0;
		const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
		const PIECES = [
			['leaf', -0.16, -0.24, 0.50, -260, 0.03, 1.15], ['tomato', 0.04, 0.20, 0.56, 300, 0.05, 0.95], ['cucumber', -0.06, -0.12, 0.40, 200, 0.09, 0.90],
			['leaf', 0.14, 0.26, 0.44, 220, 0.06, 1.05], ['crouton', 0.00, 0.08, 0.33, -320, 0.12, 0.70], ['onion', -0.22, -0.05, 0.36, 180, 0.14, 0.85],
			['olive', 0.20, 0.02, 0.30, -200, 0.15, 0.65], ['leaf', -0.02, 0.14, 0.60, 160, 0.10, 0.95]
		];
		const u = H * 0.06;
		const glyph = (kind, s) => saladBit(ctx, c, u, kind, s);
		const frame = (now) =>
		{
			if (!canvas.isConnected) return;
			// A theme change while it's open: follow it within half a second
			if (now - checked > 500) { colours(); checked = now; }
			const t = still ? 0.5 : (now % 1800) / 1800;
			ctx.clearRect(0, 0, W, H);
			const rim = H * 0.62, half = W * 0.36, depth = H * 0.30;
			let lift = 0, tilt = 0;
			if (t < 0.25) { const k = Math.sin(Math.PI * t / 0.25); lift = k * H * 0.05; tilt = -6 * k; }
			if (t > 0.82) lift = -Math.sin(Math.PI * (t - 0.82) / 0.18) * H * 0.015;
			ctx.fillStyle = 'rgba(0,0,0,.14)';
			ctx.beginPath(); ctx.ellipse(W / 2, rim + depth + H * 0.04, half * (0.8 - lift / H), H * 0.03, 0, 0, Math.PI * 2); ctx.fill();
			for (const [kind, from, to, h, spin, delay, size] of PIECES)
			{
				const p = (t - delay) / 0.66;
				if (p < 0 || p > 1) continue;
				ctx.save();
				ctx.translate(W / 2 + (from + (to - from) * p) * W, rim - H * h * 4 * p * (1 - p) - lift);
				ctx.rotate(spin * p * Math.PI / 180);
				glyph(kind, size);
				ctx.restore();
			}
			ctx.save();
			ctx.translate(W / 2, rim - lift);
			ctx.rotate(tilt * Math.PI / 180);
			for (const [x, a] of [[-0.5, -25], [-0.1, 15], [0.35, -10], [0.65, 30]]) { ctx.save(); ctx.translate(x * half, -u * 0.4); ctx.rotate(a * Math.PI / 180); glyph('leaf', 1); ctx.restore(); }
			ctx.fillStyle = ink;
			ctx.beginPath();
			ctx.moveTo(-half, 0);
			ctx.bezierCurveTo(-half, depth * 1.33, half, depth * 1.33, half, 0);
			ctx.closePath();
			ctx.fill();
			ctx.lineCap = 'round';
			ctx.strokeStyle = ink;
			ctx.lineWidth = H * 0.03;
			ctx.beginPath(); ctx.moveTo(-half * 1.05, 0); ctx.lineTo(half * 1.05, 0); ctx.stroke();
			ctx.strokeStyle = cut;
			ctx.lineWidth = H * 0.012;
			ctx.beginPath(); ctx.moveTo(-half * 0.93, H * 0.055); ctx.quadraticCurveTo(0, H * 0.09, half * 0.93, H * 0.055); ctx.stroke();
			ctx.fillStyle = ink;
			ctx.beginPath(); ctx.ellipse(0, depth + H * 0.02, half * 0.3, H * 0.025, 0, 0, Math.PI * 2); ctx.fill();
			ctx.restore();
			if (!still) requestAnimationFrame(frame);
		};
		requestAnimationFrame(frame);
	}

	// ---------------------------------------------------------------- juggling chef
	// A chef juggling a tomato, a slice of cucumber and a leaf while Gemini reads a recipe, drawn like the salad
	// toss (and Android's ChefJuggle, the same numbers): a three-piece cascade, each thrown from near the middle,
	// across, and caught out at the side. Its time runs in beats, six to the loop: a throw every beat, from
	// alternate hands, each piece in the air for 2.4 beats and in a hand for 0.6.

	const JUGGLE = { beatMs: 400, air: 2.4, inner: 0.10, outer: 0.30, hand: 0.70, high: 0.52, pieces: [['tomato', 1, 300], ['cucumber', 0.95, -240], ['leaf', 0.85, 200]] };

	// Where a hand is, [side] -1 left or 1 right, at [beat] (0 to 6): it throws as its beat comes round, swings
	// out empty to catch the next piece 1.4 beats later, and scoops it back in to throw
	function jugglerHand(side, beat, H)
	{
		const J = JUGGLE;
		const u = ((beat - (side < 0 ? 0 : 1)) % 2 + 2) % 2;
		const catchAt = J.air - 1;
		if (u < catchAt)
		{
			const e = (1 - Math.cos(Math.PI * u / catchAt)) / 2;
			return [side * H * (J.inner + (J.outer - J.inner) * e), H * (J.hand - 0.03 * Math.sin(Math.PI * e))];
		}
		const q = (u - catchAt) / (2 - catchAt);
		return [side * H * (J.outer + (J.inner - J.outer) * q), H * (J.hand + 0.04 * Math.sin(Math.PI * q))];
	}

	// Where piece [k] is at [beat], as [x from the middle, y, how far through its flight (-1 in a hand)]
	function jugglePiece(k, beat, H)
	{
		const J = JUGGLE;
		const s = ((beat - k) % 3 + 3) % 3;
		const thrown = Math.round(beat - s + 6) % 6;
		const from = thrown % 2 ? 1 : -1;
		if (s >= J.air)
		{
			const [x, y] = jugglerHand(-from, beat, H);
			return [x, y - H * 0.035, -1];
		}
		const p = s / J.air;
		return [H * (from * J.inner + (-from * J.outer - from * J.inner) * p), H * (J.hand - 0.035) - H * J.high * 4 * p * (1 - p), p];
	}

	function chefJuggle(canvas)
	{
		if (!canvas) return;
		const ctx = canvas.getContext('2d');
		const W = canvas.width, H = canvas.height, cx = W / 2, u = H * 0.06;
		let c = inkAndCut(canvas), checked = 0;
		const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
		const circle = (x, y, r, colour) => { ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); };
		const line = (pts, width, colour) => { ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.lineCap = ctx.lineJoin = 'round'; ctx.beginPath(); pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke(); };
		const frame = (now) =>
		{
			if (!canvas.isConnected) return;
			if (now - checked > 500) { c = inkAndCut(canvas); checked = now; }
			const { ink, cut } = c;
			const beat = still ? 0.9 : (now % (JUGGLE.beatMs * 6)) / JUGGLE.beatMs;
			ctx.clearRect(0, 0, W, H);
			// A little dip of the knees with every throw
			const bob = H * 0.006 * (1 - Math.cos(2 * Math.PI * beat)) / 2;
			const pieces = JUGGLE.pieces.map((_, k) => jugglePiece(k, beat, H));
			ctx.save();
			ctx.translate(0, bob);
			ctx.fillStyle = 'rgba(0,0,0,.14)';
			ctx.beginPath(); ctx.ellipse(cx, H * 0.965 - bob, H * 0.24, H * 0.02, 0, 0, Math.PI * 2); ctx.fill();
			// The jacket, double-breasted, with a neckerchief
			ctx.fillStyle = ink;
			ctx.beginPath();
			ctx.moveTo(cx - H * 0.07, H * 0.665);
			ctx.lineTo(cx + H * 0.07, H * 0.665);
			ctx.quadraticCurveTo(cx + H * 0.15, H * 0.665, cx + H * 0.15, H * 0.73);
			ctx.lineTo(cx + H * 0.18, H * 0.95);
			ctx.lineTo(cx - H * 0.18, H * 0.95);
			ctx.lineTo(cx - H * 0.15, H * 0.73);
			ctx.quadraticCurveTo(cx - H * 0.15, H * 0.665, cx - H * 0.07, H * 0.665);
			ctx.fill();
			line([[cx - H * 0.06, H * 0.67], [cx, H * 0.73], [cx + H * 0.06, H * 0.67]], H * 0.014, cut);
			for (const y of [0.78, 0.845, 0.91]) for (const x of [-0.04, 0.04]) circle(cx + H * x, H * y, H * 0.012, cut);
			// The head, eyes on the highest piece, and a smile
			circle(cx, H * 0.57, H * 0.075, ink);
			const top = pieces.reduce((a, b) => (b[1] < a[1] ? b : a));
			const look = Math.max(-1, Math.min(1, top[0] / (H * 0.3))) * H * 0.012;
			for (const x of [-0.028, 0.028]) circle(cx + H * x + look, H * 0.552, H * 0.011, cut);
			ctx.strokeStyle = cut; ctx.lineWidth = H * 0.01; ctx.lineCap = 'round';
			ctx.beginPath(); ctx.arc(cx + look * 0.5, H * 0.585, H * 0.026, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke();
			// The toque: three puffs on a band, cut from the brow
			for (const [x, y, r] of [[-0.05, 0.43, 0.045], [0.05, 0.43, 0.045], [0, 0.40, 0.06]]) circle(cx + H * x, H * y, H * r, ink);
			ctx.fillStyle = ink;
			ctx.beginPath(); ctx.roundRect ? ctx.roundRect(cx - H * 0.065, H * 0.445, H * 0.13, H * 0.06, H * 0.012) : ctx.rect(cx - H * 0.065, H * 0.445, H * 0.13, H * 0.06); ctx.fill();
			line([[cx - H * 0.055, H * 0.455], [cx + H * 0.055, H * 0.455]], H * 0.01, cut);
			line([[cx - H * 0.06, H * 0.508], [cx + H * 0.06, H * 0.508]], H * 0.012, cut);
			// The arms, from the shoulders out to the elbows and in to the hands, cut from the jacket they cross
			for (const side of [-1, 1])
			{
				const [hx, hy] = jugglerHand(side, beat, H);
				const arm = [[cx + side * H * 0.13, H * 0.71], [cx + side * H * 0.25, H * 0.81], [cx + hx, hy - bob]];
				line(arm, H * 0.08, cut);
				line(arm, H * 0.05, ink);
				circle(cx + hx, hy - bob, H * 0.032, ink);
			}
			ctx.restore();
			// The pieces, each with a rim of the sheet's colour to stand clear of the chef
			pieces.forEach(([x, y, p], k) =>
			{
				const [kind, size, spin] = JUGGLE.pieces[k];
				circle(cx + x, y, u * 1.2 * size, cut);
				ctx.save();
				ctx.translate(cx + x, y);
				ctx.rotate((p < 0 ? 0 : spin * p) * Math.PI / 180);
				saladBit(ctx, c, u, kind, size);
				ctx.restore();
			});
			if (!still) requestAnimationFrame(frame);
		};
		requestAnimationFrame(frame);
	}

	// ---------------------------------------------------------------- events

	Object.assign(actions, {
		'make-plan': (el) => planCookable(el.dataset.id, el.dataset.day, el.dataset.section),
		'recipe-open': (el) => B.openRecipe && B.openRecipe(el.dataset.id),
		'ideas-open': (el) =>
		{
			const sec = el.dataset.section ? B.sectionOf(el.dataset.section) : null;
			open({ day: el.dataset.day, section: sec });
		},
		'ideas-meal': (el) => { Object.assign(I.req, forSection(el.dataset.v), { note: I.req.note }); draw(); },
		'ideas-eaters': (el) => { I.req.eaters = el.dataset.v; draw(); },
		'ideas-servings': (el) => { I.req.servings = parseInt(el.dataset.v, 10); B.setPref('ideaServings', I.req.servings); draw(); },
		'ideas-go': () => suggest(),
		'ideas-again': () => suggest(),
		'ideas-change': () => { I.state = 'ask'; draw(); },
		// Every idea asks which day and meal, starting from the last one picked: four ideas aren't one meal
		'idea-add': (el) =>
		{
			I.choosing = parseInt(el.dataset.i, 10);
			const near = I.slot && daysUntil(I.slot.day) >= 0 && daysUntil(I.slot.day) <= 2;
			I.choice = I.confirmed && daysUntil(I.confirmed.day) >= 0 ? Object.assign({}, I.confirmed)
				: { day: near ? I.slot.day : '', section: near && I.slot.section ? I.slot.section.id : '' };
			draw();
		},
		'idea-day': (el) => { I.choice.day = el.dataset.v; draw(); },
		'idea-sec': (el) => { I.choice.section = el.dataset.v; draw(); },
		'idea-cancel': () => { I.choosing = null; draw(); },
		'idea-save': (el) => saveOnly(parseInt(el.dataset.i, 10)),
		'idea-confirm': (el) => { I.confirmed = { day: I.choice.day, section: I.choice.section }; addIdea(parseInt(el.dataset.i, 10), I.confirmed); }
	});

	B.on('route', (r) => { if (r === 'plan' && S.ui.planNews) { S.ui.planNews = false; renderNav(); } });

	Object.assign(B, { ideasCard, saladToss, chefJuggle, planCookable });
})(window.Basil);
