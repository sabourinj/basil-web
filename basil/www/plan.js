/* Basil Web: the Plan tab. A few days from today (Settings › Meal planner says how many). Loaded after app.js
 * (the shared core, Basil) and stock.js. */
(function (B)
{
	'use strict';
	const { C, S, links, U, get, post, put, del, esc, $, nf, b64, icon, thumb, recipeThumb, imgTag, iso, parseDay, today, addDays, daysUntil, fmtDay,
		amountText, quName, topbar, renderView, openSheet, closeSheet, toast, actions, prefs, confirmDialog, dialog, viewPhoto, flagged, ufv, aiReady } = B;

	// ---------------------------------------------------------------- loading

	// How many days Plan shows at a time, and where the page shown starts
	const span = () => ([1, 3, 5, 7].includes(+prefs.planDays) ? +prefs.planDays : 3);
	const start = () => addDays(today(), (S.ui.weekOffset || 0) * span());

	async function loadPlan()
	{
		const s = start();
		const [plan, recipes, sections, fulfillment, hidden, requests] = await Promise.all([
			get(`/objects/meal_plan?query[]=day>=${iso(addDays(s, -1))}&query[]=day<=${iso(addDays(s, span() - 1))}`),
			get('/objects/recipes'),
			get('/objects/meal_plan_sections'),
			get('/recipes/fulfillment').catch(() => []),
			// School meals hidden for a day, to show again (Basil Server's school menu)
			C.schoolMeals ? get(`/basil/school-meals/hidden?from=${iso(s)}&to=${iso(addDays(s, span() - 1))}`).then((r) => r.meals || []).catch(() => []) : [],
			// Recipes people asked for, which the ideas card and the recipe picker put first
			B.loadRecipeRequests ? B.loadRecipeRequests() : []
		]);
		S.data.recipeRequests = requests;
		S.data.mealplan = plan;
		S.data.schoolHidden = hidden;
		S.data.recipes = recipes;
		S.data.sections = sections.sort((a, b) => (a.sort_number || 0) - (b.sort_number || 0) || a.id - b.id);
		S.data.fulfillment = fulfillment;
		S.data.planFor = iso(s);
	}
	B.loaders.push(() => (S.route === 'plan' ? loadPlan() : Promise.resolve()));

	// ---------------------------------------------------------------- meal times

	// "18:00", "6:30 pm" and "7pm" are times; a bare "7" isn't
	function parseMealTime(text)
	{
		const m = /(\d{1,2})(?::(\d{2}))?\s*([ap])?\.?m?\b/i.exec(String(text || ''));
		if (!m || (m[2] == null && !m[3])) return null;
		let h = parseInt(m[1], 10);
		const min = m[2] ? parseInt(m[2], 10) : 0;
		const ap = (m[3] || '').toLowerCase();
		if (ap === 'p' && h < 12) h += 12;
		if (ap === 'a' && h === 12) h = 0;
		if (h > 23 || min > 59) return null;
		return h * 60 + min;
	}

	const named = () => S.data.sections.filter((s) => s.id != -1 && (s.name || '').trim());
	const sectionOf = (id) => S.data.sections.find((s) => s.id == id);
	const nowMinutes = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };

	function sectionPassed(day, section)
	{
		const diff = daysUntil(day);
		if (diff < 0) return true;
		if (diff > 0 || !section) return false;
		const t = parseMealTime(section.time_info);
		return t != null && t <= nowMinutes();
	}

	// Today's meals at the two latest times that have passed: the one under way and the one before it,
	// each with every meal at its time (Lunch and Kids Lunch at noon are one). The later one in the
	// day's order comes first.
	function recentSections()
	{
		const now = nowMinutes();
		const passed = named().map((s, i) => ({ id: s.id, i, t: parseMealTime(s.time_info) })).filter((x) => x.t != null && x.t <= now)
			.sort((a, b) => b.t - a.t || b.i - a.i);
		const times = [...new Set(passed.map((x) => x.t))].slice(0, 2);
		return passed.filter((x) => times.includes(x.t)).map((x) => x.id);
	}

	// A meal that's over: passed, and not one of today's two latest. Those stay at full strength
	// and still take meals.
	function sectionOver(day, section)
	{
		if (!sectionPassed(day, section)) return false;
		return !(section && daysUntil(day) === 0 && recentSections().some((id) => id == section.id));
	}

	const entriesOn = (day) => S.data.mealplan.filter((m) => m.day.slice(0, 10) === day);
	const inSection = (m, sec) => (sec ? m.section_id == sec.id : !m.section_id || !sectionOf(m.section_id) || !(sectionOf(m.section_id).name || '').trim());

	// Empty (day, meal) slots from now on: where the leftovers and ideas cards go
	function openMeals(limit)
	{
		const out = [];
		const s = start();
		for (let i = 0; i < 7 && out.length < limit; i++)
		{
			const day = iso(addDays(s, i));
			if (daysUntil(day) < 0) continue;
			const es = entriesOn(day);
			if (!named().length)
			{
				if (!es.length) out.push({ day, section: null });
				continue;
			}
			for (const sec of named())
			{
				if (out.length >= limit) break;
				// A meal period that isn't suggested isn't offered to fill
				if (B.suggested(sec) && !es.some((m) => m.section_id == sec.id) && !sectionOver(day, sec)) out.push({ day, section: sec });
			}
		}
		return out;
	}

	// ---------------------------------------------------------------- entries

	const recipe = (id) => S.data.recipes.find((r) => r.id == id);

	function entryInfo(m)
	{
		if (m.type === 'recipe')
		{
			const r = recipe(m.recipe_id);
			if (!r) return null;
			const n = parseFloat(m.recipe_servings || r.base_servings || 1);
			const f = S.data.fulfillment.find((x) => x.recipe_id == r.id);
			return { title: r.name || `Recipe #${r.id}`, sub: `${nf.format(n)} serving${n === 1 ? '' : 's'}`, th: recipeThumb(r, 'sm'), path: r.picture_file_name ? '/files/recipepictures/' + b64(r.picture_file_name) + '?force_serve_as=picture&best_fit_width=256' : '', fulfil: f };
		}
		if (m.type === 'product')
		{
			const p = S.data.productsById.get(String(m.product_id));
			if (!p) return null;
			const path = p.picture_file_name && !window.BasilMockApi ? B.productPictureUrl(p.picture_file_name, 256) : '';
			return { title: p.name, sub: amountText(parseFloat(m.product_amount) || 1, m.product_qu_id || p.qu_id_stock), th: thumb(p, 104, 'sm'), path, stock: productStock(m, p) };
		}
		const note = (m.note || '').trim();
		if (!note) return null;
		// Basil Server's columns, else the userfields grocy keeps them in
		const pic = m.picture_file_name ? b64(m.picture_file_name) : ufv(m, 'picture');
		const path = pic ? '/files/userfiles/' + pic + '?force_serve_as=picture&best_fit_width=256&best_fit_height=256' : '';
		const instructions = m.instructions || ufv(m, 'instructions');
		// A school meal, from the school's menu: the school's icon, and it stays on its day
		if (m.basil_school) return { title: note, note: true, school: true, th: `<div class="thumb sm school">${icon('school')}</div>`, path: '' };
		// A planned leftover, with no picture of its own: its leftover's, as Stock shows it
		const lo = !pic && leftoverOf(m);
		if (lo)
		{
			const loPath = lo.picture_file_name && !window.BasilMockApi ? B.productPictureUrl(lo.picture_file_name, 256) : '';
			return { title: note, note: true, th: thumb(lo, 104, 'sm'), path: loPath, instructions };
		}
		// Its leftover all eaten and gone, with no picture kept (Basil Server 0.8.37 keeps one): the takeout box
		if (!pic && m.product_id) return { title: note, note: true, th: `<div class="thumb sm">${icon('takeout')}</div>`, path: '', instructions };
		return { title: note, note: true, th: pic ? `<div class="thumb sm">${imgTag(path)}</div>` : `<div class="thumb sm">${icon('note')}</div>`, path, instructions, ai: flagged(m, 'ai_generated') };
	}

	// A planned product against what's in stock: enough, only some, or none. Null without Stock access.
	function productStock(m, p)
	{
		if (!B.flag('STOCK') || !S.data.rowsById) return null;
		const row = S.data.rowsById.get(String(p.id));
		if (!row) return null;
		const have = row.amount || 0;
		if (have <= 0) return { cls: 'red', text: 'Out of stock' };
		const need = parseFloat(m.product_amount) || 1;
		// The amount is in the meal's unit; compared only when that's the stock unit
		const sameUnit = !m.product_qu_id || m.product_qu_id == p.qu_id_stock;
		if (sameUnit && have < need) return { cls: 'amber', text: 'Only ' + amountText(have, p.qu_id_stock) };
		return { cls: 'green', text: 'In stock' };
	}

	// What a meal says: its name, amount, whether stock covers it, and a meal idea's instructions
	function mealBody(m, info)
	{
		let chip = '';
		// A school meal is done on its own once it's eaten: the struck-through name says so
		if (m.done == 1) chip = m.basil_school ? '' : '<span class="tag green">Done</span>';
		else if (info.fulfil && !B.noIngredients(info.fulfil)) chip = info.fulfil.missing_products_count > 0 ? `<span class="tag amber">Missing ${info.fulfil.missing_products_count}</span>` : '<span class="tag green">In stock</span>';
		else if (info.stock) chip = `<span class="tag ${info.stock.cls}">${esc(info.stock.text)}</span>`;
		// A leftover already says so, as Done does
		if (isLeftoverMeal(m)) chip = '<span class="tag">Leftover</span>' + chip;
		const open = S.ui.openMeal === m.id;
		// A school meal's kids, from Basil Server: tap one who isn't having it (or is again)
		const kids = (m.basil_school_kids || []).length ? `<div class="kids">${m.basil_school_kids.map((k) =>
			`<button class="kid ${k.on ? 'on' : ''}" data-act="school-kid" data-id="${m.id}" data-kid="${k.id}" title="${esc(m.done == 1 ? (k.on ? `${k.name} had it` : `${k.name} didn't have it`) : k.on ? `${k.name} is having it. Tap if not` : `${k.name} isn't having it. Tap if they are`)}" ${B.can('meal_plan', 'edit') && m.done != 1 ? '' : 'disabled'}>${esc(k.name)}</button>`).join('')}</div>` : '';
		return `
				<div class="body">
					<div class="title ${info.note ? 'note' : ''}">${esc(info.title)}</div>
					${info.sub ? `<div class="muted">${esc(info.sub)}</div>` : ''}
					${chip}${kids}
					${info.instructions ? `<div class="faint more">${open ? 'Hide instructions ▴' : 'Instructions ▾'}</div>${open ? `<div class="instructions">${esc(info.instructions)}</div>` : ''}` : ''}
				</div>`;
	}

	const mealTail = (m, info) => `${info.ai ? `<span class="ai-mark" title="From Gemini">${icon('sparkle')}</span>` : ''}
				<button class="icon-btn" data-act="meal-menu" data-id="${m.id}" title="More">${icon('dots')}</button>`;

	// A meal on Plan: its picture (tap to enlarge), what it says, and the ⋯ menu. [cls] and [lead] make it
	// a compact line with its meal of the day before the picture.
	function mealCard(m, faded, from, cls, lead)
	{
		const info = entryInfo(m);
		if (!info) return '';
		return `
			<div class="card meal ${cls || ''} ${info.school ? 'school' : ''} ${m.done == 1 ? 'done' : ''} ${faded ? 'faded' : ''} ${drag && drag.id == m.id ? 'lifted' : ''}" data-meal="${m.id}" data-from="${from || ''}" ${info.school ? 'data-fixed="1"' : ''} data-act="meal-open" data-id="${m.id}">
				${lead || ''}${info.path && info.note ? `<span data-act="photo" data-path="${esc(info.path)}">${info.th}</span>` : info.th}
				${mealBody(m, info)}
				${mealTail(m, info)}
			</div>`;
	}

	// ---------------------------------------------------------------- dragging a meal

	// As on Android: hold a meal (or drag it with the mouse) and drop it on another meal still
	// to come. While it's held, the empty upcoming meals show as places to drop it.
	let drag = null; // the meal being dragged
	let press = null; // a finger held on a meal, not yet long enough to pick it up
	let swipeBlocked = false; // a drag isn't a swipe to the next days

	// A meal still to come: a later day, today's whose time hasn't passed, or today's current or previous meal
	const upcoming = (day, sec) => daysUntil(day) >= 0 && !(sec && sectionOver(day, sec));
	const unsortedId = () => (S.data.sections.some((x) => x.id == -1) ? -1 : null);

	// Where a meal would land, e.g. "Tomorrow · Dinner"
	function periodLabel(key)
	{
		const [day, sec] = key.split('|');
		const d = daysUntil(day);
		const dayText = d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : fmtDay(parseDay(day), { weekday: 'short', month: 'short', day: 'numeric' });
		const name = sec && sectionOf(sec) ? (sectionOf(sec).name || '').trim() : '';
		return name ? `${dayText} · ${name}` : dayText;
	}

	async function moveMeal(id, day, section, where)
	{
		const m = S.data.mealplan.find((x) => x.id == id);
		const info = m && entryInfo(m);
		if (!info) return;
		const body = { day };
		if (section !== undefined) body.section_id = section;
		// Show it moved straight away; Grocy's answer follows
		Object.assign(m, body);
		renderView();
		try
		{
			await put(`/objects/meal_plan/${id}`, body);
			toast(`Moved ${info.title} to ${where || fmtDay(parseDay(day), { weekday: 'short', month: 'short', day: 'numeric' })}`);
		}
		catch (e) { toast(`${info.title}: ${e.message}`, { error: true }); }
		await loadPlan().catch(() => {});
		renderView();
	}

	function startDrag(x, y)
	{
		const p = press;
		press = null;
		clearTimeout(p.timer);
		// A meal on the plan, or a recipe tile from What can I make?
		const r = p.recipe && S.data.recipes.find((x2) => x2.id == p.recipe);
		const m = !p.recipe && S.data.mealplan.find((x2) => x2.id == p.id);
		const info = r ? { title: r.name, th: recipeThumb(r, 'sm') } : m && entryInfo(m);
		if (!info || S.route !== 'plan') return;
		const rect = p.card.getBoundingClientRect();
		drag = { id: p.id, recipe: p.recipe, from: p.from, pointerId: p.pointerId, card: p.card, grabX: Math.min(p.x - rect.left, 40), grabY: Math.min(p.y - rect.top, 30), x, y, target: null, title: info.title };
		swipeBlocked = true;
		B.buzz(30);
		document.body.classList.add('dragging-meal');
		renderView();
		// Keep the card the finger is on in the page: a touch's events go to where it started
		const fresh = $(p.recipe ? `#week-grid .lo[data-recipe="${p.recipe}"]` : `#week-grid .meal[data-meal="${p.id}"]`);
		if (fresh && fresh !== p.card) { p.card.className = fresh.className; fresh.replaceWith(p.card); }
		const ghost = document.createElement('div');
		ghost.className = 'card meal drag-ghost';
		ghost.style.width = (p.recipe ? Math.max(rect.width, 280) : rect.width) + 'px';
		ghost.innerHTML = `${info.th}<div class="body"><div class="title">${esc(info.title)}</div><div class="where muted"></div></div>`;
		document.body.append(ghost);
		drag.ghost = ghost;
		moveDrag(x, y);
		drag.raf = requestAnimationFrame(autoScroll);
	}

	function moveDrag(x, y)
	{
		if (!drag) return;
		Object.assign(drag, { x, y });
		drag.ghost.style.transform = `translate(${x - drag.grabX}px, ${y - drag.grabY}px)`;
		const under = document.elementFromPoint(x, y);
		const zone = under && under.closest('#week-grid [data-drop]');
		const key = zone ? zone.dataset.drop : null;
		if (key === drag.target) return;
		drag.target = key;
		document.querySelectorAll('#week-grid .drop-hot').forEach((el) => el.classList.remove('drop-hot'));
		if (zone) { zone.classList.add('drop-hot'); B.buzz(8); }
		drag.ghost.querySelector('.where').textContent = !key ? 'Drop on an upcoming meal' : key === drag.from ? 'Where it is now' : (drag.recipe ? 'Plan for ' : 'Move to ') + periodLabel(key);
		drag.ghost.classList.toggle('armed', !!key && key !== drag.from);
	}

	// Held near the top or bottom of the window, the page scrolls to reach the meals beyond
	function autoScroll()
	{
		if (!drag) return;
		const h = window.innerHeight, edge = 88, max = 14;
		const step = drag.y < edge ? -max * (1 - drag.y / edge) : drag.y > h - edge ? max * ((drag.y - (h - edge)) / edge) : 0;
		if (step) { window.scrollBy(0, step); moveDrag(drag.x, drag.y); }
		drag.raf = requestAnimationFrame(autoScroll);
	}

	function endDrag(dropIt)
	{
		const d = drag;
		drag = null;
		cancelAnimationFrame(d.raf);
		d.ghost.remove();
		document.body.classList.remove('dragging-meal');
		// The click that ends a mouse drag isn't a tap on whatever is under it
		const eat = (e) => { e.stopPropagation(); e.preventDefault(); };
		window.addEventListener('click', eat, true);
		setTimeout(() => window.removeEventListener('click', eat, true), 80);
		if (!dropIt || !d.target || d.target === d.from) { renderView(); return; }
		const [day, sec] = d.target.split('|');
		if (d.recipe) { if (B.planCookable) B.planCookable(d.recipe, day, sec, true); return; }
		moveMeal(d.id, day, sec ? parseInt(sec, 10) : unsortedId(), periodLabel(d.target));
	}

	function cancelPress()
	{
		if (press) clearTimeout(press.timer);
		press = null;
	}

	document.addEventListener('pointerdown', (e) =>
	{
		if (drag || S.route !== 'plan' || (e.pointerType === 'mouse' && e.button !== 0)) return;
		const card = e.target.closest('#week-grid .meal[data-meal], #week-grid .lo[data-recipe]');
		// A school meal stays on the school's day
		if (!card || card.dataset.fixed || e.target.closest('button, a, [data-act="photo"], .instructions')) return;
		cancelPress();
		press = { id: card.dataset.meal || null, recipe: card.dataset.recipe || null, from: card.dataset.from || '', card, pointerId: e.pointerId, x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse' };
		// A finger has to hold still a moment, so a swipe still scrolls; a mouse just drags
		if (press.touch) press.timer = setTimeout(() => press && startDrag(press.x, press.y), 420);
	});
	document.addEventListener('pointermove', (e) =>
	{
		if (drag) { if (e.pointerId === drag.pointerId) moveDrag(e.clientX, e.clientY); return; }
		if (!press || e.pointerId !== press.pointerId) return;
		const far = Math.hypot(e.clientX - press.x, e.clientY - press.y);
		if (press.touch) { if (far > 10) cancelPress(); }
		else if (far > 6) startDrag(e.clientX, e.clientY);
	});
	document.addEventListener('pointerup', (e) => { if (drag && e.pointerId === drag.pointerId) endDrag(true); else cancelPress(); });
	document.addEventListener('pointercancel', (e) => { if (drag && e.pointerId === drag.pointerId) endDrag(false); else cancelPress(); });
	// While a meal is held the finger moves it, not the page
	document.addEventListener('touchmove', (e) => { if (drag) e.preventDefault(); }, { passive: false });
	document.addEventListener('contextmenu', (e) => { if (drag || (press && press.touch)) e.preventDefault(); });
	document.addEventListener('dragstart', (e) => { if (e.target.closest && e.target.closest('#week-grid .meal, #week-grid .lo[data-recipe]')) e.preventDefault(); });
	document.addEventListener('keydown', (e) => { if (drag && e.key === 'Escape') endDrag(false); });
	B.on('leave', () => { cancelPress(); if (drag) endDrag(false); });

	// ---------------------------------------------------------------- Plan view

	// A meal's time as the locale writes it ("6:00 PM"); a time_info that isn't a time stays as written
	function timeLabel(sec)
	{
		const t = parseMealTime(sec && sec.time_info);
		if (t == null) return ((sec && sec.time_info) || '').trim();
		return new Date(2000, 0, 1, Math.floor(t / 60), t % 60).toLocaleTimeString(C.locale, { hour: 'numeric', minute: '2-digit' });
	}

	// The meal Plan leads with today: the one under way, until it's nearer the next meal's time than its
	// own; then, as before the first meal, the next one. With no meals of the day in Grocy, the whole day.
	function focusMeal()
	{
		const sections = named();
		if (!sections.length) return { sec: null, state: 'today' };
		const now = nowMinutes();
		const cur = sectionOf(recentSections()[0]);
		const day = iso(today());
		const nextOne = sections.find((s) => !sectionPassed(day, s) && parseMealTime(s.time_info) > now);
		// With it, every meal at the same time: Lunch and Kids Lunch at noon lead together
		const withSameTime = (sec) =>
		{
			const t = parseMealTime(sec.time_info);
			return t == null ? [sec] : sections.filter((s) => s.id == sec.id || parseMealTime(s.time_info) === t);
		};
		if (cur && !(nextOne && now - parseMealTime(cur.time_info) > parseMealTime(nextOne.time_info) - now)) return { sec: cur, secs: withSameTime(cur), state: 'now' };
		const sec = nextOne || sections.find((s) => !sectionPassed(day, s)) || sections[0];
		return { sec, secs: withSameTime(sec), state: 'next' };
	}

	const slotKey = (slot) => slot.day + '|' + (slot.section ? slot.section.id : '');
	// An open meal's chip to add to it, which also takes a dragged meal
	const addChip = (day, sec) =>
	{
		const k = day + '|' + (sec ? sec.id : '');
		return `<button class="chip" data-act="plan-add" data-drop="${k}" data-day="${day}" data-section="${sec ? sec.id : ''}" title="Add to ${esc(periodLabel(k))}">${icon('plus')}${esc(sec ? sec.name : 'Add a meal')}</button>`;
	};
	// A school meal hidden for the day, to show again
	const hiddenOn = (day, sec) => (S.data.schoolHidden || []).find((h) => h.day === day && sec && h.section_id == sec.id);
	const showChip = (h, sec) => `<button class="chip school" data-act="school-show" data-day="${h.day}" data-section="${h.section_id}" title="Show the school's ${esc(sec.name.toLowerCase())} again: ${esc(h.note)}">${icon('school')}Show ${esc(sec.name.toLowerCase())}</button>`;
	const mealLabel = (sec) => `<span class="ml">${sec ? `<b>${esc(sec.name)}</b><span>${esc(timeLabel(sec))}</span>` : ''}</span>`;

	// The leftover a planned note is: the product it's linked to (product_id, as a leftover is planned since
	// 0.5.101), else a leftover named the same (as one was planned before). Null for any other note.
	function leftoverOf(m)
	{
		if (m.type !== 'note' || m.basil_school) return null;
		const linked = m.product_id && S.data.productsById.get(String(m.product_id));
		if (linked) return linked;
		const t = (m.note || '').trim().toLowerCase();
		return (t && [...S.data.productsById.values()].find((p) => flagged(p, 'leftover') && (p.name || '').trim().toLowerCase() === t)) || null;
	}

	// A meal that's a leftover already: a leftover product, or a planned leftover (a note linked to one, kept
	// once the leftover's all eaten and gone). Not a recipe: a leftover is named after the meal it came from.
	function isLeftoverMeal(m)
	{
		if (m.type === 'product') return flagged(S.data.productsById.get(String(m.product_id)), 'leftover');
		return m.type === 'note' && !m.basil_school && (!!m.product_id || !!leftoverOf(m));
	}

	// The meal under way, large, with its picture and Save leftovers
	function heroCard(m, from)
	{
		const info = entryInfo(m);
		if (!info) return '';
		const leftover = isLeftoverMeal(m);
		// A leftover's picture (most often the takeout box) stays small, beside its name
		const big = info.path && !leftover ? info.path.replace(/best_fit_width=\d+/, 'best_fit_width=960').replace(/&best_fit_height=\d+/, '') : '';
		// A school meal is eaten at school, and a leftover is one already: nothing to save
		const save = !info.school && !leftover && B.flag('STOCK') && B.can('stock', 'edit') ? `<div class="hero-acts"><button class="btn" data-act="leftovers">${icon('takeout')}Save leftovers</button></div>` : '';
		return `
			<div class="card meal hero ${info.school ? 'school' : ''} ${m.done == 1 ? 'done' : ''} ${drag && drag.id == m.id ? 'lifted' : ''}" data-meal="${m.id}" data-from="${from}" ${info.school ? 'data-fixed="1"' : ''} data-act="meal-open" data-id="${m.id}">
				${big ? `<div class="hero-pic" ${info.note ? `data-act="photo" data-path="${esc(info.path)}"` : ''}>${imgTag(big)}</div>` : ''}
				<div class="hero-body">${big ? '' : info.th}<div class="hero-main">${mealBody(m, info)}${save}</div>${mealTail(m, info)}</div>
			</div>`;
	}

	function renderPlan(v)
	{
		const s = start();
		const off = S.ui.weekOffset || 0;
		const n = span();
		const nDays = n === 1 ? 'day' : `${n} days`;
		const titleText = n === 1 && Math.abs(off) <= 1 ? ['Yesterday', 'Today', 'Tomorrow'][off + 1]
			: off === 0 ? `Next ${nDays}` : off === -1 ? `Last ${nDays}` : off === 1 ? `The ${nDays} after` : 'From ' + fmtDay(s, { weekday: 'short', month: 'short', day: 'numeric' });
		const end = addDays(s, n - 1);
		const range = n === 1 ? fmtDay(s, { weekday: 'long', month: 'short', day: 'numeric' })
			: s.getMonth() === end.getMonth() ? `${fmtDay(s)} – ${end.getDate()}` : `${fmtDay(s)} – ${fmtDay(end)}`;

		const sections = named();
		const onToday = off === 0;
		const day0 = iso(today());
		const canSave = B.flag('STOCK') && B.can('stock', 'edit');

		// A meal of a day, its dishes on compact lines; while it's still to come a meal can be dropped on it
		const group = (day, sec, mine) =>
		{
			const k = day + '|' + (sec ? sec.id : '');
			const faded = sec ? sectionOver(day, sec) : daysUntil(day) < 0;
			return `<div class="pgroup" ${upcoming(day, sec) ? `data-drop="${k}"` : ''}>${mine.map((m, i) => mealCard(m, faded, k, 'line', i ? mealLabel(null) : mealLabel(sec))).join('')}</div>`;
		};
		const mineIn = (es, sec) => es.filter((m) => (sec ? m.section_id == sec.id : inSection(m, null)) && entryInfo(m)).sort((a, b) => a.id - b.id);

		// A day as a card of compact lines, of its meals but those [skip] leaves out (given the meal and
		// its index in the day). A day with nothing planned is one dashed line. Each meal still to come has
		// a chip to add to it, which also takes a dragged meal: nothing changes shape while a meal is dragged.
		let any = false;
		const dayCard = (day, skip, title) =>
		{
			const es = entriesOn(day);
			const diff = daysUntil(day);
			const d = parseDay(day);
			const name = title || (diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : diff === -1 ? 'Yesterday' : d.toLocaleDateString(C.locale, { weekday: 'long' }));
			const sub = title ? '' : diff >= -1 && diff <= 1 ? d.toLocaleDateString(C.locale, { weekday: 'short', month: 'short', day: 'numeric' }) : fmtDay(d);
			const groups = [];
			const open = [];
			const shows = [];
			const loose = mineIn(es, null);
			if (loose.length) groups.push(group(day, null, loose));
			else if (!sections.length && upcoming(day, null)) open.push(null);
			sections.forEach((sec, i) =>
			{
				if (skip && skip(sec, i)) return;
				const mine = mineIn(es, sec);
				if (mine.length) groups.push(group(day, sec, mine));
				else if (upcoming(day, sec) && B.suggested(sec)) open.push(sec);  // its chip, unless it isn't suggested
				const h = hiddenOn(day, sec);
				if (h && daysUntil(day) >= 0) shows.push(showChip(h, sec));
			});
			if (groups.length) any = true;
			const head = `<div class="dh"><b>${esc(name)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</div>`;
			if (!groups.length)
			{
				if (title && !open.length && !shows.length) return '';
				const n2 = open.length + shows.length;
				const chips = n2 ? `<span class="adds ${n2 > 1 ? 'many' : ''}">${open.map((sec) => addChip(day, sec)).join('')}${shows.join('')}</span>` : '';
				return `<div class="pday bare ${diff < 0 ? 'past' : ''}">${head}<span class="none">Nothing planned</span>${chips}</div>`;
			}
			const adds = open.length || shows.length ? `<div class="adds">${open.map((sec) => addChip(day, sec)).join('')}${shows.join('')}</div>` : '';
			// Later today comes next, so it stands a step above the days after it (still well below the meal under way)
			return `<section class="card pday ${diff === 0 ? 'today' : ''} ${title ? 'soon' : ''} ${diff < 0 ? 'past' : ''}">${head}${groups.join('')}${adds}</section>`;
		};

		// ---- Today: the meal it leads with, the meals before it, the leftovers and ideas ----
		let nowCol = '';
		let later = null; // which of today's meals Later today leaves out
		if (onToday)
		{
			const es0 = entriesOn(day0);
			const focus = focusMeal();
			const lead = focus.secs || [];
			const leadIds = new Set(lead.map((x) => x.id));
			const firstIdx = lead.length ? sections.findIndex((x) => leadIds.has(x.id)) : sections.length;
			later = (x, i) => i <= firstIdx || leadIds.has(x.id);
			const several = lead.length > 1;
			const label = lead.length ? lead.map((x) => x.name).join(' & ') : 'Today';
			nowCol += `<h2 class="plan-h">${focus.state === 'now' ? '<span class="nowdot"></span>' : ''}${esc(label)}${focus.state === 'now' ? ' · now' : focus.state === 'next' ? ' · next' : ''}<span class="sp"></span>${focus.sec ? `<span class="t">${esc(timeLabel(focus.sec))}</span>` : ''}</h2>`;
			// Each meal it leads with, large; of several at its time, each says which it is
			(lead.length ? lead : [null]).forEach((sec) =>
			{
				const key = day0 + '|' + (sec ? sec.id : '');
				const mine = mineIn(es0, sec);
				if (mine.length) any = true;
				const body = mine.length ? mine.map((m) => heroCard(m, key)).join('')
					: `<div class="card hero-empty">${icon('utensils')}<span>Nothing planned for ${esc(sec ? sec.name.toLowerCase() : 'today')}</span>${sec && hiddenOn(day0, sec) ? showChip(hiddenOn(day0, sec), sec) : ''}<button class="btn" data-act="plan-add" data-day="${day0}" data-section="${sec ? sec.id : ''}">${icon('plus')}Add</button></div>`;
				nowCol += `<div class="hero-slot" ${upcoming(day0, sec) ? `data-drop="${key}"` : ''}>${several ? `<div class="hero-sec">${esc(sec.name)}</div>` : ''}${body}</div>`;
			});

			// The meals before it, the latest first; the one just before stays at full strength
			if (lead.length)
			{
				const earlier = sections.slice(0, firstIdx).filter((x) => !leadIds.has(x.id) && mineIn(es0, x).length).reverse();
				if (earlier.length) nowCol += `<h2 class="plan-h">Earlier today</h2><div class="card pday lines">${earlier.map((x) => group(day0, x, mineIn(es0, x))).join('')}</div>`;
			}

			// Leftovers still good, for the next open meal, and ideas for the one after, as one card: a row of picture
			// tiles, the leftovers first, then Gemini's ask and the recipes stock covers. It goes under whichever
			// column is shorter (placeExtras).
			const slots = openMeals(2);
			// Leftovers already planned: notes from today on, as a leftover is planned (addPlanNote). Not recipes or
			// products: a leftover is named after the meal it came from, so tonight's dinner would hide its own.
			const notes = S.data.mealplan.filter((m) => m.type === 'note' && !m.basil_school && m.day >= day0);
			const planned = new Set(notes.map((m) => (entryInfo(m) || {}).title).filter(Boolean).map((t) => t.toLowerCase()));
			const linked = new Set(notes.map((m) => String(m.product_id || '')).filter(Boolean));
			const leftovers = leftoversFor(slots.length ? slots[0].day : day0).filter((x) => !planned.has(x.p.name.toLowerCase()) && !linked.has(String(x.p.id)));
			const loSlot = slots[0];
			const loTiles = leftovers.map((r) => `<div class="lo left">${thumb(r.p, 320, 'lo-pic')}<span class="lo-tag">${icon('takeout')}Leftover</span><div class="lb"><b>${esc(r.p.name)}</b><small>${esc(goodText(r))}</small>
				<button class="btn" data-act="lo-plan" data-id="${r.p.id}" data-day="${loSlot ? loSlot.day : day0}" data-section="${loSlot && loSlot.section ? loSlot.section.id : ''}">${icon('calendar')}Plan</button></div></div>`).join('');
			const loSub = leftovers.length ? `Leftovers first${loSlot ? `, for ${periodLabel(slotKey(loSlot)).toLowerCase()}` : ''}` : '';
			const ideaSlot = leftovers.length ? slots[1] || slots[0] : slots[0];
			const extra = ideaSlot ? ideasCard(ideaSlot, { lead: loTiles, sub: loSub }) : leftovers.length ? eatCard(loTiles, loSub) : '';
			if (extra) nowCol += `<div class="now-extra">${extra}</div>`;
		}

		// ---- The days ahead: today's meals after the one it leads with, then the next days ----
		const days = Array.from({ length: n }, (_, i) => iso(addDays(s, i)));
		const list = (onToday ? [dayCard(day0, later, 'Later today')] : [])
			.concat(days.filter((day) => !onToday || day !== day0).map((day) => dayCard(day, null))).join('');

		// A school meal isn't marked done, so it never waits here
		const yesterday = onToday ? entriesOn(iso(addDays(today(), -1))).filter((m) => m.done != 1 && !m.basil_school && entryInfo(m)) : [];
		const leftoversBtn = canSave ? `<button class="icon-btn" data-act="leftovers" title="Save leftovers">${icon('takeout')}</button>` : '';
		v.innerHTML = `
			${topbar('Plan', leftoversBtn + (B.pageOf('recipes') ? `<a class="icon-btn" href="#/recipes" title="Recipes">${icon('book')}</a>` : '') + (links() ? `<a class="icon-btn" href="${U('/mealplan')}" title="Edit the meal plan in Grocy">${icon('external')}</a>` : ''))}
			<div class="week-nav" id="week-nav">
				<button class="icon-btn" data-act="week" data-id="-1" title="Previous ${nDays}">${icon('chevL')}</button>
				<button class="label" data-act="week-today" ${off ? '' : 'disabled'}><b>${esc(titleText)}</b><span>${esc(range)}${off ? ' · tap for today' : ''}</span></button>
				<button class="icon-btn" data-act="week" data-id="1" title="Next ${nDays}">${icon('chevR')}</button>
			</div>
			${yesterday.length ? `
			<div class="card yesterday">
				<b>Yesterday · not marked done</b>
				${yesterday.map((m) => `<div class="row"><span>${esc(entryInfo(m).title)}</span><button class="btn" data-act="meal-done" data-id="${m.id}">${icon('check')}Done</button></div>`).join('')}
			</div>` : ''}
			${!onToday && !any ? `<div class="empty">${icon('utensils')}<div>Nothing planned for ${n === 1 ? 'this day' : `these ${nDays}`}. Plan meals here.</div></div>` : ''}
			<div class="plan-b ${onToday ? 'split' : 'solo'}" id="week-grid">
				${onToday ? `<div class="now-col">${nowCol}</div>` : ''}
				<div class="list-col">${onToday && list ? '<h2 class="plan-h">Coming up</h2>' : ''}${list}</div>
			</div>
			${drag ? '' : `<button class="fab" data-act="plan-add" title="Add to the meal plan" aria-label="Add to the meal plan">${icon('plus')}</button>`}`;
		attachSwipe($('#week-grid'));
		placeExtras();
	}

	// What to eat (leftovers, then ideas) sits under whichever column is shorter when the two are
	// side by side, and under today's meals when they're stacked, so a wall tablet scrolls less
	let ideasObs = null;
	function placeExtras()
	{
		if (ideasObs) { ideasObs.disconnect(); ideasObs = null; }
		const grid = $('#week-grid');
		const card = grid && grid.querySelector('.now-col > .now-extra');
		const now = grid && grid.querySelector('.now-col'), list = grid && grid.querySelector('.list-col');
		if (!card || !list) return;
		const place = () =>
		{
			if (!card.isConnected) return;
			const gap = parseFloat(getComputedStyle(now).rowGap) || 0;
			const without = (col) => col.offsetHeight - (card.parentNode === col ? card.offsetHeight + gap : 0);
			const sideBySide = now.offsetTop === list.offsetTop;
			const to = sideBySide && without(list) < without(now) ? list : now;
			if (card.parentNode !== to) to.appendChild(card);
		};
		place();
		if (!window.ResizeObserver) return;
		let queued = false;
		ideasObs = new ResizeObserver(() =>
		{
			if (queued) return;
			queued = true;
			requestAnimationFrame(() => { queued = false; place(); });
		});
		ideasObs.observe(now);
		ideasObs.observe(list);
	}

	// Change week by swiping sideways on a touch screen
	function attachSwipe(el)
	{
		if (!el) return;
		let x0 = null, y0 = 0;
		el.addEventListener('touchstart', (e) => { swipeBlocked = false; if (e.touches.length === 1 && !$('.sheet.open')) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; } }, { passive: true });
		el.addEventListener('touchend', (e) =>
		{
			if (x0 == null || swipeBlocked || drag) { x0 = null; return; }
			const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
			x0 = null;
			if (Math.abs(dx) > el.offsetWidth * 0.2 && Math.abs(dx) > Math.abs(dy) * 1.5) changeWeek(dx < 0 ? 1 : -1);
		});
	}

	async function changeWeek(n)
	{
		S.ui.weekOffset = n === 0 ? 0 : (S.ui.weekOffset || 0) + n;
		await loadPlan().catch((e) => toast(e.message, { error: true }));
		renderView();
	}

	// ---------------------------------------------------------------- leftovers to eat

	function leftoversFor(day)
	{
		return B.productRows().filter((r) => r.amount > 0 && flagged(r.p, 'leftover'))
			.filter((r) => !r.dueDate || r.dueDate.slice(0, 10) >= day)
			.sort((a, b) => (a.dueDate || '9').localeCompare(b.dueDate || '9') || a.p.name.localeCompare(b.p.name));
	}

	function goodText(r)
	{
		if (!r.dueDate) return 'Good to eat';
		const d = daysUntil(r.dueDate);
		return d <= 0 ? 'Good through today' : d === 1 ? 'Good through tomorrow' : 'Good until ' + fmtDay(parseDay(r.dueDate), { weekday: 'short', month: 'short', day: 'numeric' });
	}

	// The ideas card, from ideas.js (Gemini) when it's there, led by the leftover tiles (o.lead, o.sub)
	function ideasCard(slot, o)
	{
		if (B.ideasCard) return B.ideasCard(slot, o);
		return o && o.lead ? eatCard(o.lead, o.sub) : '';
	}

	// The card with only the leftovers in it: no open meal for ideas, or no ideas.js
	const eatCard = (lead, sub) => `<div class="card ideas"><div class="card-head"><div><b>What to eat</b>${sub ? `<div class="muted">${esc(sub)}</div>` : ''}</div></div><div class="shelf">${lead}</div></div>`;

	// ---------------------------------------------------------------- change day or meal

	function slotPicker(o)
	{
		let day = o.day, section = o.section || '';
		const first = addDays(today(), Math.floor(daysUntil(day) / 7) * 7);
		let page = first;
		const secs = named();
		const label = (d) => (daysUntil(iso(d)) === 0 ? 'Today' : d.toLocaleDateString(C.locale, { weekday: 'short', day: 'numeric' }));
		return dialog(`
			<h3>${esc(o.title)}</h3>
			${o.body ? `<p class="faint">${esc(o.body)}</p>` : ''}
			<label class="dlg-label">Day</label>
			<div class="pager"><button class="icon-btn" data-page="-1">${icon('chevL')}</button><b data-range></b><button class="icon-btn" data-page="1">${icon('chevR')}</button></div>
			<div class="chips" data-days></div>
			${secs.length ? `<label class="dlg-label">Meal</label><div class="chips">${secs.map((s) => `<button class="chip" data-sec="${s.id}">${esc(s.name)}</button>`).join('')}</div>` : ''}
			<div class="dlg-btns"><button class="btn" data-dlg="cancel">Cancel</button><button class="btn primary" data-dlg="ok">${esc(o.ok || 'Move')}</button></div>`, (box) =>
		{
			const sync = () =>
			{
				const end = addDays(page, 6);
				box.querySelector('[data-range]').textContent = `${fmtDay(page)} – ${fmtDay(end)}`;
				box.querySelector('[data-days]').innerHTML = Array.from({ length: 7 }, (_, i) => addDays(page, i)).map((d) => `<button class="chip ${iso(d) === day ? 'on' : ''}" data-day="${iso(d)}">${esc(label(d))}</button>`).join('');
				box.querySelectorAll('[data-sec]').forEach((c) => c.classList.toggle('on', c.dataset.sec == section));
				box.querySelector('[data-dlg="ok"]').disabled = o.needChange && day === o.day && String(section) === String(o.section || '');
			};
			box.addEventListener('click', (e) =>
			{
				const p = e.target.closest('[data-page]'), d = e.target.closest('[data-day]'), s = e.target.closest('[data-sec]');
				if (p) page = addDays(page, 7 * parseInt(p.dataset.page, 10));
				if (d) day = d.dataset.day;
				if (s) section = s.dataset.sec;
				sync();
			});
			sync();
		}).then((r) => (r === 'ok' ? { day, section } : null));
	}

	const when = (day, section) =>
	{
		const d = daysUntil(day);
		const dayText = d === 0 ? 'today' : d === 1 ? 'tomorrow' : parseDay(day).toLocaleDateString(C.locale, { weekday: 'long' });
		return section ? `${dayText} ${(sectionOf(section) || {}).name.toLowerCase()}` : dayText;
	};

	// Tapping a meal opens what it is: a recipe's card, a product's sheet, a note's instructions. Anything
	// else, or a recipe or product this user can't open, gets the ⋯ menu.
	function mealOpen(id)
	{
		const m = S.data.mealplan.find((x) => x.id == id);
		if (!m) return;
		if (m.type === 'recipe' && B.openRecipe && S.data.recipes.some((x) => x.id == m.recipe_id)) return B.openRecipe(m.recipe_id);
		if (m.type === 'product' && B.openProduct && B.flag('STOCK') && B.can('stock', 'view') && S.data.productsById.has(String(m.product_id))) return B.openProduct(m.product_id);
		const info = entryInfo(m);
		if (info && info.instructions) { S.ui.openMeal = S.ui.openMeal == m.id ? null : m.id; return renderView(); }
		return mealMenu(id);
	}

	async function mealMenu(id)
	{
		const m = S.data.mealplan.find((x) => x.id == id);
		const info = m && entryInfo(m);
		if (!info) return;
		const r = await dialog(`
			<h3>${esc(info.title)}</h3>
			<div class="dlg-list">
				${m.type === 'recipe' && B.openRecipe && S.data.recipes.some((x) => x.id == m.recipe_id) ? '<button class="dlg-item" data-dlg="recipe"><span><b>Open recipe</b><small>Ingredients, cooking and instructions</small></span></button>' : ''}
				${info.school ? '' : `<button class="dlg-item" data-dlg="done"><b>${m.done == 1 ? 'Mark not done' : 'Mark done'}</b></button>`}
				${info.note && !info.school ? '<button class="dlg-item" data-dlg="edit"><b>Edit note</b></button>' : ''}
				${info.school ? `<button class="dlg-item" data-dlg="hide"><span><b>Hide for ${esc(when(m.day.slice(0, 10)))}</b><small>From the school's menu, so it stays on its day</small></span></button>`
					: '<button class="dlg-item" data-dlg="move"><b>Change day or meal</b></button><button class="dlg-item danger" data-dlg="delete"><b>Delete</b></button>'}
			</div>
			<div class="dlg-btns"><button class="btn" data-dlg="cancel">Cancel</button></div>`);
		if (r === 'recipe') return B.openRecipe(m.recipe_id);
		if (r === 'done') return mealToggle(id);
		if (r === 'edit') return editNote(m);
		if (r === 'hide') return hideSchool(m, info);
		if (r === 'move')
		{
			const to = await slotPicker({ title: `Move ${info.title}`, day: m.day.slice(0, 10), section: m.section_id, needChange: true });
			if (to) await moveMeal(id, to.day, to.section ? parseInt(to.section, 10) : undefined);
		}
		if (r === 'delete')
		{
			if (!await confirmDialog({ title: `Delete ${info.title}?`, body: 'It comes off the meal plan.', ok: 'Delete', danger: true })) return;
			S.data.mealplan = S.data.mealplan.filter((x) => x.id != id);
			renderView();
			try
			{
				await del(`/objects/meal_plan/${id}`);
				toast(`Deleted ${info.title}`);
			}
			catch (e) { toast(`${info.title}: ${e.message}`, { error: true }); }
			await loadPlan().catch(() => {});
			renderView();
		}
	}

	// A note's text, as it was added (a meal idea's instructions are in it where Grocy has no userfield for them)
	async function editNote(m)
	{
		const original = (m.note || '').trim();
		let text = original;
		const r = await dialog(`
			<h3>Edit note</h3>
			<div class="field"><textarea data-note rows="4" maxlength="500" aria-label="Note">${esc(original)}</textarea></div>
			<div class="dlg-btns"><button class="btn" data-dlg="cancel">Cancel</button><button class="btn primary" data-dlg="ok" disabled>Save</button></div>`, (box) =>
		{
			const ta = box.querySelector('textarea'), ok = box.querySelector('[data-dlg="ok"]');
			ta.addEventListener('input', () => { text = ta.value.trim(); ok.disabled = !text || text === original; });
			setTimeout(() => { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }, 50);
		});
		if (r !== 'ok' || !text || text === original) return;
		const was = m.note;
		m.note = text;
		renderView();
		try
		{
			await put(`/objects/meal_plan/${m.id}`, { note: text });
			toast('Note saved');
		}
		catch (e)
		{
			m.note = was;
			toast(`Couldn't save the note: ${e.message}`, { error: true });
		}
		await loadPlan().catch(() => {});
		renderView();
	}

	// A school meal hidden for its day: off the plan, and the server doesn't add it back. Show puts it back.
	async function hideSchool(m, info)
	{
		const day = m.day.slice(0, 10);
		const sec = sectionOf(m.section_id);
		S.data.mealplan = S.data.mealplan.filter((x) => x.id != m.id);
		S.data.schoolHidden = (S.data.schoolHidden || []).concat([{ day, section_id: m.section_id, note: m.note }]);
		renderView();
		try
		{
			await del(`/objects/meal_plan/${m.id}`);
			toast(`Hid ${sec ? sec.name : info.title} for ${when(day)}`, { action: 'Undo', onAction: () => showSchool(day, m.section_id) });
		}
		catch (e) { toast(`${info.title}: ${e.message}`, { error: true }); }
		await loadPlan().catch(() => {});
		renderView();
	}

	async function showSchool(day, section)
	{
		try { await post('/basil/school-meals/show', { day, section_id: parseInt(section, 10) }); }
		catch (e) { toast(e.message, { error: true }); }
		await loadPlan().catch(() => {});
		renderView();
	}

	// Who's having a school meal: one kid in or out
	async function schoolKid(id, kid)
	{
		const m = S.data.mealplan.find((x) => x.id == id);
		// Once the meal is done (struck through), who had it is settled
		if (!m || !m.basil_school_kids || m.done == 1) return;
		const was = m.basil_school_kids;
		m.basil_school_kids = was.map((k) => (k.id == kid ? { ...k, on: !k.on } : k));
		renderView();
		try
		{
			const r = await put(`/basil/school-meals/${id}/kids`, { kids: m.basil_school_kids.filter((k) => k.on).map((k) => k.id) });
			if (r && r.kids) m.basil_school_kids = r.kids;
		}
		catch (e)
		{
			m.basil_school_kids = was;
			toast(e.message, { error: true });
		}
		renderView();
	}

	async function mealToggle(id)
	{
		const m = S.data.mealplan.find((x) => x.id == id);
		if (!m) return;
		const was = m.done;
		m.done = m.done == 1 ? 0 : 1;
		renderView();
		try
		{
			await put(`/objects/meal_plan/${id}`, { done: m.done });
		}
		catch (e)
		{
			m.done = was;
			toast(`${(entryInfo(m) || {}).title}: ${e.message}`, { error: true });
		}
		await loadPlan().catch(() => {});
		renderView();
	}

	// Adds a note (a meal idea or leftovers) to the plan, with its instructions, AI mark and picture: Basil Server's
	// columns, else Basil's userfields where Grocy has them
	async function addPlanNote(o)
	{
		if (C.mealFields)
		{
			const body = { day: o.day, type: 'note', note: o.title };
			if (o.section) body.section_id = parseInt(o.section, 10);
			if (o.productId) body.product_id = parseInt(o.productId, 10);
			if (o.instructions) body.instructions = o.instructions;
			if (o.ai) body.ai_generated = 1;
			let pictureSaved = !o.picture;
			if (o.picture)
			{
				try { body.picture_file_name = await B.uploadUserfileNamed(o.picture); pictureSaved = true; }
				catch (e) { /* saved without a picture */ }
			}
			const r = await post('/objects/meal_plan', body);
			return { id: r && r.created_object_id, pictureSaved };
		}
		const fields = new Set(await get('/objects/userfields?query[]=entity=meal_plan').then((l) => l.map((f) => f.name)).catch(() => []));
		const note = fields.has('instructions') || !o.instructions ? o.title : `${o.title}\n\n${o.instructions}`;
		const body = { day: o.day, type: 'note', note };
		if (o.section) body.section_id = parseInt(o.section, 10);
		// A leftover's note is linked to it: its picture, and Basil Server marks the meal done when it's eaten
		if (o.productId) body.product_id = parseInt(o.productId, 10);
		const r = await post('/objects/meal_plan', body);
		const id = r && r.created_object_id;
		const uf = {};
		if (fields.has('instructions') && o.instructions) uf.instructions = o.instructions;
		if (fields.has('ai_generated') && o.ai) uf.ai_generated = '1';
		let pictureSaved = !o.picture;
		if (fields.has('picture') && o.picture)
		{
			try { uf.picture = await B.uploadUserfile(o.picture, o.title); pictureSaved = true; }
			catch (e) { /* saved without a picture */ }
		}
		if (id && Object.keys(uf).length) await put(`/userfields/meal_plan/${id}`, uf).catch(() => {});
		return { id, pictureSaved };
	}

	async function planLeftover(el)
	{
		const p = S.data.productsById.get(String(el.dataset.id));
		const r = S.data.rowsById.get(String(el.dataset.id));
		if (!p) return;
		const to = await slotPicker({ title: `Plan ${p.name}`, body: r ? goodText(r) : '', day: el.dataset.day, section: el.dataset.section, ok: 'Plan' });
		if (!to) return;
		el.disabled = true;
		try
		{
			await addPlanNote({ day: to.day, section: to.section, title: p.name, productId: p.id });
			toast(`Planned ${p.name} for ${when(to.day, to.section)}`);
		}
		catch (e) { toast('Failed to add to the meal plan: ' + e.message, { error: true }); }
		await loadPlan().catch(() => {});
		renderView();
	}

	// ---------------------------------------------------------------- adding to the plan

	// A recipe, a product (linked, so it shows its picture and whether it's in stock) or a note, as Grocy
	// could, or leftovers in stock (planned as a note, as the leftovers card does). From an empty meal's
	// chip it goes in that meal; from the + button the meal is picked after.
	const KINDS = [['recipe', 'Recipe', 'book'], ['product', 'Product', 'box'], ['leftover', 'Leftovers', 'takeout'], ['note', 'Note', 'note']];
	// Recipes to plan: the requested ones first, most wanted first, then the rest A to Z
	const requestRank = (r) => { const q = B.recipeRequestOf && B.recipeRequestOf(r.id); return q ? S.data.recipeRequests.indexOf(q) : Infinity; };
	const planRecipes = () => S.data.recipes.filter((r) => !r.type || r.type === 'normal')
		.sort((a, b) => requestRank(a) - requestRank(b) || (a.name || '').localeCompare(b.name || ''));

	function productChoices(q)
	{
		const rows = (S.data.rows || []).length ? S.data.rows : (S.data.products || []).map((p) => ({ p, amount: 0 }));
		const stockOn = B.flag('STOCK');
		return rows.filter((r) => B.matchesQuery(r, q))
			// What's in stock first, then by name
			.sort((a, b) => (stockOn ? (b.amount > 0) - (a.amount > 0) : 0) || a.p.name.localeCompare(b.p.name))
			.slice(0, 60);
	}

	function addDialog(slot)
	{
		const stockOn = B.flag('STOCK');
		const kinds = KINDS.filter(([k]) => k !== 'leftover' || stockOn);
		const st = { kind: kinds.some(([k]) => k === S.ui.planAddKind) ? S.ui.planAddKind : 'recipe', q: '', id: null, n: 1, note: '' };
		const where = slot ? periodLabel(slot.day + '|' + (slot.section || '')) : '';
		// Leftovers still good on the day they'd be eaten (today when the meal is picked after)
		const leftovers = () => leftoversFor(slot ? slot.day : iso(today())).filter((r) => B.matchesQuery(r, st.q));
		const pickedP = () => S.data.productsById.get(String(st.id));
		const pickedR = () => S.data.recipes.find((r) => r.id == st.id);

		const listHtml = () =>
		{
			if (st.kind === 'recipe')
			{
				const q = st.q.toLowerCase();
				const list = planRecipes().filter((r) => (r.name || '').toLowerCase().includes(q));
				if (!list.length) return `<p class="faint plan-none">${S.data.recipes.length ? 'No recipe matches' : 'No recipes yet'}</p>`;
				return list.map((r) =>
				{
					const f = S.data.fulfillment.find((x) => x.recipe_id == r.id);
					const stock = f && !B.noIngredients(f) ? (f.missing_products_count > 0 ? `Missing ${f.missing_products_count}` : 'In stock') : '';
					const q = B.recipeRequestOf && B.recipeRequestOf(r.id);
					const asked = q ? `${icon(q.mine ? 'thumbUp' : 'thumbUpLine', 'tiny')}${esc(`Requested by ${B.whoAsked(q)}`)}` : '';
					const sub = [asked, esc(stock)].filter(Boolean).join(' · ');
					return `<button class="dlg-item ${st.id == r.id ? 'on' : ''}" data-pick="${r.id}">${recipeThumb(r, 'sm')}<span><b>${esc(r.name)}</b>${sub ? `<small>${sub}</small>` : ''}</span></button>`;
				}).join('');
			}
			if (st.kind === 'leftover')
			{
				const list = leftovers();
				if (!list.length) return `<p class="faint plan-none">${st.q ? 'No leftovers match' : 'No leftovers in stock'}</p>`;
				return list.map((r) => `<button class="dlg-item ${st.id == r.p.id ? 'on' : ''}" data-pick="${r.p.id}">${thumb(r.p, 104, 'sm')}<span><b>${esc(r.p.name)}</b><small>${esc(goodText(r))}</small></span></button>`).join('');
			}
			const list = productChoices(st.q);
			if (!list.length) return `<p class="faint plan-none">No product matches</p>`;
			return list.map((r) => `<button class="dlg-item ${st.id == r.p.id ? 'on' : ''} ${stockOn && !(r.amount > 0) ? 'dim' : ''}" data-pick="${r.p.id}">${thumb(r.p, 104, 'sm')}<span><b>${esc(r.p.name)}</b>${stockOn || r.p.brand ? `<small>${[r.p.brand && esc(r.p.brand), stockOn && (r.amount > 0 ? esc(amountText(r.amount, r.p.qu_id_stock)) + ' in stock' : 'Out of stock')].filter(Boolean).join(' · ')}</small>` : ''}</span></button>`).join('');
		};

		const amountHtml = () =>
		{
			if (st.kind === 'note' || st.kind === 'leftover' || !st.id) return '';
			const unit = st.kind === 'recipe' ? (st.n === 1 ? 'serving' : 'servings') : quName(pickedP() && pickedP().qu_id_stock, st.n);
			return `<div class="plan-amount"><b>${esc(st.kind === 'recipe' ? (pickedR() || {}).name : (pickedP() || {}).name)}</b>
				<button class="round" data-n="-1" ${st.n > (st.kind === 'recipe' ? 1 : 0.25) ? '' : 'disabled'} aria-label="Less">${icon('minus')}</button>
				<input type="number" inputmode="decimal" min="0" step="any" data-amount value="${st.n}">
				<span class="muted">${esc(unit)}</span>
				<button class="round" data-n="1" aria-label="More">${icon('plus')}</button></div>`;
		};

		const paneHtml = () => (st.kind === 'note'
			? `<div class="field"><label>Note</label><textarea data-note rows="3" maxlength="500" placeholder="Eat out, leftovers, pizza night…">${esc(st.note)}</textarea></div>`
			: `<label class="search plan-search">${icon('search')}<input data-q autocomplete="off" placeholder="${st.kind === 'recipe' ? 'Search recipes' : st.kind === 'leftover' ? 'Search leftovers' : 'Search products'}" value="${esc(st.q)}"></label>
				<div class="dlg-list plan-pick" data-list>${listHtml()}</div><div data-amount-box>${amountHtml()}</div>`);

		const valid = () => (st.kind === 'note' ? !!st.note.trim() : !!st.id && st.n > 0);

		return dialog(`
			<h3>${esc(where ? 'Add to ' + where : 'Add to the meal plan')}</h3>
			<div class="chips plan-kinds">${kinds.map(([k, label, ic]) => `<button class="chip" data-kind="${k}">${icon(ic)}${label}</button>`).join('')}</div>
			<div data-pane></div>
			<div class="dlg-btns"><button class="btn" data-dlg="cancel">Cancel</button><button class="btn primary" data-dlg="ok">${slot ? 'Plan it' : 'Next'}</button></div>`, (box) =>
		{
			box.classList.add('plan-add');
			const ok = box.querySelector('[data-dlg="ok"]');
			const syncOk = () => { ok.disabled = !valid(); };
			const drawAmount = () => { box.querySelector('[data-amount-box]').innerHTML = amountHtml(); B.hydrateImages(box); syncOk(); };
			const drawList = () => { box.querySelector('[data-list]').innerHTML = listHtml(); B.hydrateImages(box); };
			const drawPane = (focus) =>
			{
				box.querySelectorAll('[data-kind]').forEach((c) => c.classList.toggle('on', c.dataset.kind === st.kind));
				box.querySelector('[data-pane]').innerHTML = paneHtml();
				B.hydrateImages(box);
				syncOk();
				const f = box.querySelector('[data-q], [data-note]');
				// A phone's keyboard would cover the list: focus the search only with a mouse and keyboard
				if (f && focus && matchMedia('(pointer: fine)').matches) setTimeout(() => f.focus(), 50);
			};
			box.addEventListener('click', (e) =>
			{
				const k = e.target.closest('[data-kind]'), p = e.target.closest('[data-pick]'), n = e.target.closest('[data-n]');
				if (k && k.dataset.kind !== st.kind)
				{
					Object.assign(st, { kind: k.dataset.kind, q: '', id: null, n: 1 });
					S.ui.planAddKind = st.kind;
					drawPane(true);
				}
				if (p)
				{
					st.id = parseInt(p.dataset.pick, 10);
					const r = st.kind === 'recipe' && pickedR();
					st.n = r ? parseFloat(r.desired_servings || r.base_servings) || 1 : 1;
					box.querySelectorAll('[data-pick]').forEach((b) => b.classList.toggle('on', b === p));
					drawAmount();
					box.querySelector('[data-amount-box]').scrollIntoView({ block: 'nearest' });
				}
				if (n)
				{
					const step = st.kind === 'product' && st.n < 1 ? 0.25 : 1;
					st.n = Math.max(st.kind === 'recipe' ? 1 : 0.25, Math.round((st.n + step * parseInt(n.dataset.n, 10)) * 100) / 100);
					drawAmount();
				}
			});
			box.addEventListener('input', (e) =>
			{
				if (e.target.matches('[data-q]')) { st.q = e.target.value; drawList(); }
				if (e.target.matches('[data-note]')) { st.note = e.target.value; syncOk(); }
				if (e.target.matches('[data-amount]')) { st.n = parseFloat(e.target.value.replace(',', '.')) || 0; syncOk(); }
			});
			box.addEventListener('keydown', (e) =>
			{
				// Enter in the search picks the first match
				if (e.key === 'Enter' && e.target.matches('[data-q]')) { e.preventDefault(); const first = box.querySelector('[data-pick]'); if (first) first.click(); }
				if (e.key === 'Enter' && e.target.matches('[data-amount]') && valid()) { e.preventDefault(); ok.click(); }
			});
			drawPane(true);
		}).then((r) =>
		{
			if (r !== 'ok' || !valid()) return null;
			if (st.kind === 'note') return { kind: 'note', title: st.note.trim() };
			if (st.kind === 'leftover') { const p = pickedP(); return p && { kind: 'note', title: p.name, productId: p.id }; }
			if (st.kind === 'recipe') { const rec = pickedR(); return rec && { kind: 'recipe', id: rec.id, n: st.n, title: rec.name }; }
			const p = pickedP();
			return p && { kind: 'product', id: p.id, n: st.n, qu: p.qu_id_stock, title: p.name };
		});
	}

	async function planAdd(el)
	{
		if (!S.data.sections.length || !S.data.recipes.length) await loadPlan().catch(() => {});
		const preset = el && el.dataset.day ? { day: el.dataset.day, section: el.dataset.section || '' } : null;
		const what = await addDialog(preset);
		if (!what) return;
		let to = preset;
		if (!to)
		{
			const next = openMeals(1)[0];
			to = await slotPicker({ title: `Plan ${what.title}`, day: next ? next.day : iso(today()), section: next && next.section ? next.section.id : '', ok: 'Plan it' });
			if (!to) return;
		}
		try
		{
			if (what.kind === 'note') await addPlanNote({ day: to.day, section: to.section, title: what.title, productId: what.productId });
			else
			{
				const body = what.kind === 'recipe'
					? { day: to.day, type: 'recipe', recipe_id: what.id, recipe_servings: what.n }
					: { day: to.day, type: 'product', product_id: what.id, product_amount: what.n, product_qu_id: what.qu };
				if (to.section) body.section_id = parseInt(to.section, 10);
				await post('/objects/meal_plan', body);
			}
			toast(`Planned ${what.title} for ${when(to.day, to.section)}`);
		}
		catch (e) { toast('Failed to add to the meal plan: ' + e.message, { error: true }); }
		await loadPlan().catch(() => {});
		renderView();
	}

	// For the leftovers sheet: the two meals that just passed (today's latest two, reaching back to yesterday's last)
	async function lastMealTitles()
	{
		return (await lastMeals()).map((m) => m.title);
	}

	// For the leftovers sheet: [{title, path}] of what was planned for the two meals that just passed, path
	// being the meal's picture (a /files/... address) or ''
	async function lastMeals()
	{
		const t = iso(today()), y = iso(addDays(today(), -1));
		const [plan, sections, recipes] = await Promise.all([
			get(`/objects/meal_plan?query[]=day>=${y}&query[]=day<=${t}`),
			S.data.sections.length ? Promise.resolve(S.data.sections) : get('/objects/meal_plan_sections'),
			S.data.recipes.length ? Promise.resolve(S.data.recipes) : get('/objects/recipes')
		]);
		const old = { mealplan: S.data.mealplan, sections: S.data.sections, recipes: S.data.recipes };
		Object.assign(S.data, { mealplan: plan, sections: sections.slice().sort((a, b) => (a.sort_number || 0) - (b.sort_number || 0)), recipes });
		try
		{
			const order = [null].concat(named());
			// The meals of a day with something planned, latest first
			const pick = (day, test) =>
			{
				const out = [];
				for (let i = order.length - 1; i >= 0; i--)
				{
					// A school meal is eaten at school: nothing comes home to save
					const es = entriesOn(day).filter((m) => inSection(m, order[i]) && !m.basil_school);
					if (es.length && test(order[i], es)) out.push(es);
				}
				return out;
			};
			const es = pick(t, (sec, list) => (sec && sectionPassed(t, sec)) || (!(sec && parseMealTime(sec.time_info) != null) && list.some((m) => m.done == 1)))
				.concat(pick(y, () => true)).slice(0, 2).flat();
			const seen = new Map();
			for (const m of es)
			{
				const info = entryInfo(m) || {};
				if (info.title && !seen.has(info.title)) seen.set(info.title, { title: info.title, path: info.path || '' });
				else if (info.title && !seen.get(info.title).path && info.path) seen.get(info.title).path = info.path;
			}
			return [...seen.values()];
		}
		finally { Object.assign(S.data, old); }
	}

	B.views.plan = renderPlan;

	Object.assign(actions, {
		week: (el) => changeWeek(parseInt(el.dataset.id, 10)),
		'week-today': () => changeWeek(0),
		'meal-done': (el) => mealToggle(el.dataset.id),
		'meal-menu': (el) => mealMenu(el.dataset.id),
		'meal-open': (el) => mealOpen(el.dataset.id),
		'school-show': (el) => showSchool(el.dataset.day, el.dataset.section),
		'school-kid': (el) => schoolKid(el.dataset.id, el.dataset.kid),
		'meal-expand': (el) => { S.ui.openMeal = S.ui.openMeal == el.dataset.id ? null : parseInt(el.dataset.id, 10); renderView(); },
		'lo-plan': (el) => planLeftover(el),
		'plan-add': (el) => planAdd(el)
	});

	B.on('route', (r, prev) =>
	{
		if (r !== 'plan' || !S.loaded) return;
		// Back on Plan on a later day: start from the new today
		if (S.data.planFor && S.data.planFor !== iso(start())) S.ui.weekOffset = 0;
		loadPlan().then(renderView).catch((e) => toast(e.message, { error: true }));
	});

	Object.assign(B, { periodLabel, loadPlan, parseMealTime, openMeals, named, sectionOf, sectionPassed, sectionOver, entryInfo, addPlanNote, slotPicker, when, lastMealTitles, lastMeals, planStart: start });
})(window.Basil);
