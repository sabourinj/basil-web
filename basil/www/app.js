/* Basil Web
 *
 * A dependency-free single page front end for Grocy that only talks to Grocy's REST API.
 * Views: Scan, Stock, Plan, Shop, More (links into Grocy's own pages).
 *
 * BasilConfig (from config.js, written by the container at start) picks how it reaches Grocy:
 *  - proxied: true: the Home Assistant add-on. Its nginx passes ./api to Grocy and adds the
 *    API key itself, and HA's login guards the page, so the browser holds no key.
 *  - login: true: the add-on's direct port. Its nginx passes ./api, ./login and ./logout to
 *    Grocy and keeps only Grocy's session cookies, so people sign in with their Grocy username
 *    and password and the browser holds no key.
 *  - standalone: true: the browser holds an API key from the connect screen. With apiBase set
 *    (the plain container's /api pass-through) only the key is asked for; without it, the
 *    Grocy URL too, and the browser calls Grocy directly (Grocy sends CORS headers on /api).
 *  - neither: served by a Grocy fork (extras/grocy-fork); Grocy's session cookie is used.
 *  - demo.html: window.BasilMockApi stands in for the server.
 */
(function ()
{
	'use strict';

	// Shared by the area files (stock.js, shop.js, ...), which load after this one
	// pages: screens past the tabs (Recipes, Chores, custom entities), opened from More on phones
	// and listed in the side menu. beforeStart: loads that must finish before the first route.
	const B = window.Basil = { views: {}, loaders: [], hooks: {}, pages: [], beforeStart: [] };
	// A recipe with no ingredients yet: Grocy calls it fulfilled, but there's nothing to have in stock
	B.noIngredients = (f) => !!f && !f.product_names_comma_separated;
	// A meal period Plan offers to fill when it's open: one turned off isn't (Basil Server's meal_suggest)
	B.suggested = (sec) => !sec || sec.suggest == null || sec.suggest === '' || B.truthy(sec.suggest);
	const on = (evt, fn) => (B.hooks[evt] = B.hooks[evt] || []).push(fn);
	const emit = (evt, ...a) => (B.hooks[evt] || []).forEach((fn) => { try { fn(...a); } catch (e) { console.error(e); } });

	const C = Object.assign({
		baseUrl: '/',
		classicUrl: '/stockoverview',
		currency: 'USD',
		locale: navigator.language || 'en-US',
		userName: '',
		userSettings: {},
		featureFlags: {},
		calendarFirstDayOfWeek: ''
	}, window.BasilConfig || {});

	// Logo, fonts and icons sit next to app.js, wherever it is served from
	const ASSETS = (document.currentScript && document.currentScript.src ? document.currentScript.src.replace(/[^/]*(\?.*)?$/, '') : '') + 'assets/';
	const PROXIED = !!C.proxied;
	const STANDALONE = !PROXIED && !!C.standalone;
	const LOGIN = !PROXIED && !STANDALONE && !!C.login;
	const STORE_KEY = 'basil.connection';
	if (STANDALONE)
	{
		// Server URL and API key come from the connect screen, kept in this browser only
		const saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
		if (saved) Object.assign(C, saved);
	}

	// The add-on's direct port in front of Basil Server: its sign-in gives a session token that
	// goes in a header, as Basil Server's admin page sends it. In front of grocy, grocy's own
	// session cookies do instead.
	const SESSION_KEY = 'basil.session';
	let SESSION = LOGIN ? (localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY) || '') : '';
	function forgetSession()
	{
		SESSION = '';
		localStorage.removeItem(SESSION_KEY);
		sessionStorage.removeItem(SESSION_KEY);
	}
	// Whether requests sign in with a header (an API key or that token), which pictures need too
	const HEADER_AUTH = STANDALONE || !!SESSION;
	// Act as: an admin on Basil Server can use Basil as another user, until they stop. Basil Server
	// reads the user from this header on every call, so their access and their name go on what's done.
	const ACT_KEY = 'basil.actAs';
	let ACT_AS = localStorage.getItem(ACT_KEY) || '';
	async function setActAs(id)
	{
		// What Basil saved offline was this user's: forgotten, once any changes still waiting are given up
		if (B.offline && !await B.offline.forget('Switch users')) return;
		if (id) localStorage.setItem(ACT_KEY, String(id));
		else localStorage.removeItem(ACT_KEY);
		location.reload();
	}
	function forgetActAs()
	{
		ACT_AS = '';
		localStorage.removeItem(ACT_KEY);
	}
	const authHeaders = () => Object.assign(STANDALONE ? { 'GROCY-API-KEY': C.apiKey } : SESSION ? { 'BASIL-SESSION': SESSION } : {}, ACT_AS ? { 'BASIL-ACT-AS': ACT_AS } : {});

	// BASE is where Grocy's own pages live (for links); API is the REST API root
	let BASE, API;
	const trim = (u) => String(u || '').replace(/\/+$/, '');
	function setServer()
	{
		if (PROXIED || LOGIN || (STANDALONE && C.apiBase))
		{
			API = trim(new URL(C.apiBase || 'api', location.href).href);
			// Only a full address can be linked to: in Home Assistant, Grocy's panel can't be
			BASE = /^https?:\/\//i.test(C.grocyUrl || '') ? trim(C.grocyUrl) : '';
		}
		else if (STANDALONE)
		{
			BASE = trim(C.serverUrl);
			API = BASE + '/api';
		}
		else
		{
			BASE = trim(C.baseUrl);
			API = BASE + '/api';
		}
	}
	setServer();
	const U = (path) => BASE + path;
	// Whether Basil can link to Grocy's own pages. Behind Home Assistant ingress it can only
	// when the add-on was given Grocy's direct address; those links open in a new tab.
	const LINKS = PROXIED || LOGIN || (STANDALONE && C.apiBase) ? !!BASE : true;
	// Basil Server has Grocy's API but not its web pages, so there is nothing to link to there
	const links = () => LINKS && !C.basilServer;
	const serverFlag = (name) => C.featureFlags['GROCY_FEATURE_FLAG_' + name] !== false;

	// ---------------------------------------------------------------- module access
	// Basil Server gives each user None, View, Edit or Manage per module and custom entity
	// (its "module_access" feature). None hides the module; View hides the controls that change
	// it; Manage adds the setup ones. Without the feature (grocy) everything is allowed, as before.
	// Mine (feature "access_mine"), on Chores and the lists only, is View plus what's theirs: Done on
	// the chores assigned to them, Undo on their own, and Save on the items a people field names them on.
	// Those controls carry data-mine, and need only Mine.
	const LEVEL_RANK = { none: 0, view: 1, mine: 2, edit: 3, manage: 4 };
	const LEVEL_DOING = { view: 'see', mine: 'change', edit: 'change', manage: 'set up' };
	const modulesPath = () => '/basil/me/modules' + (C.accessMine ? '?mine=1' : '');
	const MODULE_NAMES = { stock: 'Stock', shopping_list: 'the shopping list', recipes: 'Recipes', meal_plan: 'the meal plan',
		chores: 'Chores', tasks: 'Tasks', calendar: 'the calendar', dashboards: 'Dashboards' };
	const can = (module, level) => !C.modules || LEVEL_RANK[C.modules[module] || 'edit'] >= LEVEL_RANK[level];
	const FLAG_MODULE = { STOCK: 'stock', SHOPPINGLIST: 'shopping_list', RECIPES: 'recipes', CHORES: 'chores', TASKS: 'tasks',
		CALENDAR: 'calendar' };
	const flag = (name) => serverFlag(name) && (!FLAG_MODULE[name] || can(FLAG_MODULE[name], 'view'));
	const entityModule = (el) => 'entity:' + (el.dataset.entity || el.dataset.id);
	// A control on the user's own chore or item (data-mine) needs only Mine on its module
	const ownOr = (el, need) => (el.dataset.mine != null ? [need[0], 'mine'] : need);
	// What each action that changes something needs: [module, level], or a function of the clicked element
	const S_EDIT = ['stock', 'edit'], L_EDIT = ['shopping_list', 'edit'], R_EDIT = ['recipes', 'edit'], M_EDIT = ['meal_plan', 'edit'];
	const C_EDIT = ['chores', 'edit'], C_MANAGE = ['chores', 'manage'];
	const S_MANAGE = ['stock', 'manage'], L_MANAGE = ['shopping_list', 'manage'], M_MANAGE = ['meal_plan', 'manage'];
	const NEEDS = {
		'p-add': S_EDIT, 'p-consume': S_EDIT, 'p-open': S_EDIT, 'p-spoil': S_EDIT, 'p-edit': S_EDIT, 'batch': S_EDIT,
		'audit': S_EDIT, 'audit-apply': S_EDIT, 'transfer': S_EDIT, 'edit-save': S_EDIT, 'edit-photo': S_EDIT,
		'edit-conv': S_MANAGE, 'edit-barcode': S_EDIT, 'edit-delete': S_MANAGE, 'r-undo': S_EDIT, 'r-qty': S_EDIT, 'r-link': S_EDIT,
		'scan-undo': S_EDIT, 'leftovers': S_EDIT, 'lo-add': S_EDIT,
		'r-create': S_EDIT, 'r-used': S_EDIT, 'new-product': S_EDIT, 'np-save': S_EDIT, 'np-photo': S_EDIT, 'np-ai': S_EDIT, 'r-block': S_EDIT, 'r-photo': S_EDIT,
		'p-shop': L_EDIT, 'r-shop': L_EDIT, 'shop-add': L_EDIT, 'shop-add-product': L_EDIT, 'shop-clear': L_EDIT,
		'shop-del': L_EDIT, 'shop-done': L_EDIT, 'shop-low': L_EDIT, 'shop-notes': L_EDIT, 'add-go': L_EDIT,
		'add-pick': L_EDIT, 'add-produce': L_EDIT, 'recipe-shop': L_EDIT,
		'recipe-add': R_EDIT, 'recipe-edit': R_EDIT, 'recipe-save': R_EDIT, 'recipe-photo': R_EDIT, 'ing-edit': R_EDIT,
		'recipe-amount': R_EDIT, 'idea-save': R_EDIT, 'recipe-delete': ['recipes', 'manage'],
		'recipe-plan': M_EDIT, 'meal-done': M_EDIT, 'meal-menu': M_EDIT, 'school-show': M_EDIT, 'lo-plan': M_EDIT, 'make-plan': M_EDIT, 'idea-add': M_EDIT,
		'idea-confirm': M_EDIT, 'plan-add': M_EDIT,
		'chore-done': (el) => ownOr(el, C_EDIT), 'chore-done-at': (el) => ownOr(el, C_EDIT), 'chore-skip': C_EDIT,
		'chore-undo': (el) => ownOr(el, C_EDIT),
		'chore-edit': C_MANAGE, 'chore-save': C_MANAGE, 'chore-delete': C_MANAGE, 'chore-pause': C_MANAGE, 'chore-reschedule': C_MANAGE,
		// Settings' lists are setup: locations, groups, units, conversions and stores are Stock's, shopping
		// lists the shopping list's, the meals of a day the meal plan's
		'set-loc': S_MANAGE, 'set-group': S_MANAGE, 'set-qu': S_MANAGE, 'set-conv': S_MANAGE, 'set-store': S_MANAGE,
		'set-list': L_MANAGE, 'set-section': M_MANAGE, 'set-section-move': M_MANAGE,
		// Recently added is for whoever sets up Stock (recent.js)
		'recent-pick': S_MANAGE, 'recent-pick-all': S_MANAGE, 'recent-dismiss': S_MANAGE, 'act-review': S_MANAGE,
		'recent-photo': S_MANAGE, 'recent-delete': S_MANAGE, 'recent-row-ok': S_MANAGE, 'recent-save-edits': S_MANAGE,
		// Custom entities: rows are Edit, fields and the entity itself Manage, a new entity an admin's
		'item-edit': (el) => (el.dataset.id ? null : [entityModule(el), 'edit']),
		'item-save': (el) => ownOr(el, [entityModule(el), 'edit']),
		'item-delete': (el) => [entityModule(el), 'edit'],
		'item-sticker': (el) => ownOr(el, [entityModule(el), 'edit']),
		'item-number': (el) => ownOr(el, [entityModule(el), 'edit']),
		'item-uncode': (el) => ownOr(el, [entityModule(el), 'edit']),
		'field-edit': (el) => [entityModule(el), 'manage'],
		'entity-edit': (el) => (el.dataset.id ? [entityModule(el), 'manage'] : ['admin']),
		'entity-save': (el) => (el.dataset.id ? [entityModule(el), 'manage'] : ['admin']),
		'entity-delete': (el) => [entityModule(el), 'manage']
	};
	// Why an action is refused, or '' when it's allowed
	function refusal(el)
	{
		if (!C.modules) return '';
		// Links to Scan too: scanning adds and consumes
		let need = el.dataset.act ? NEEDS[el.dataset.act] : el.getAttribute('href') === '#/scan' ? S_EDIT : null;
		if (typeof need === 'function') need = need(el);
		if (!need) return '';
		if (need[0] === 'admin') return C.isAdmin ? '' : 'Only an admin can add a custom entity';
		if (can(need[0], need[1])) return '';
		const name = MODULE_NAMES[need[0]] || ((S.data.entities || []).find((e) => 'entity:' + e.id === need[0]) || {}).caption || 'this';
		return `You don't have access to ${LEVEL_DOING[need[1]]} ${name}`;
	}
	// Controls the user can't use aren't shown: checked as they're added to the page
	function hideRefused(root)
	{
		if (!C.modules || !root.querySelectorAll) return;
		const sel = '[data-act], a[href="#/scan"]';
		const els = root.matches && root.matches(sel) ? [root, ...root.querySelectorAll(sel)] : root.querySelectorAll(sel);
		// Marked, so Settings' search doesn't show it again
		for (const el of els) if (refusal(el)) { el.hidden = true; el.dataset.refused = ''; }
	}
	new MutationObserver((changes) =>
	{
		if (!C.modules) return;
		for (const c of changes) for (const n of c.addedNodes) if (n.nodeType === 1) hideRefused(n);
	}).observe(document.documentElement, { childList: true, subtree: true });
	C.dueSoonDays = parseInt(C.userSettings.stock_due_soon_days || 5, 10);
	const NEVER = '2999-12-31';
	const VERSION = '0.8.4';

	// ---------------------------------------------------------------- this device's settings
	// Kept in this browser, like the Android app keeps them on the device
	const PREFS_KEY = 'basil.prefs';
	const VIEWS_SYNCED_KEY = 'basil.viewsSynced';
	const PREF_DEFAULTS = {
		deviceLocation: '', resultSeconds: 8, sounds: true, vibration: true,
		sort: 'smart', stockView: 'grid', planDays: 3, produce: true, scanOnly: false, ai: false, geminiKey: '', geminiModel: 'gemini-flash-latest'
	};
	const readJson = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
	const prefs = Object.assign({}, PREF_DEFAULTS, readJson(PREFS_KEY) || {});
	if (!['when', 'person', 'mine'].includes(prefs.choresView)) prefs.choresView = 'when';
	function setPref(key, value)
	{
		if (key === 'choresView') value = choresView(value);
		prefs[key] = value;
		localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
		// Mine is the server's chores_mine; By due date and By person are its chores_view, with Mine off
		if (key === 'choresView' && C.viewSync) saveViews(value === 'mine' ? { chores_mine: true } : { chores_view: value, chores_mine: false });
		else if (VIEW_KEYS[key] && C.viewSync) saveViews({ [VIEW_KEYS[key]]: value });
		emit('prefs', key, value);
	}

	// ---------------------------------------------------------------- pantry staples

	// What the household always has at hand, which meal ideas and recipe import leave out (sabourinj/Basil#85).
	// Basil Server keeps one list for every app (pantry_staples) with the common items to tick. This browser kept
	// its own before (the pref pantryStaples, for meal ideas): it's copied up once, while nobody has saved the
	// server's. On grocy, meal ideas keep this browser's list and recipe import the fixed default.
	const STAPLES_DEFAULT = ['salt', 'pepper', 'cooking oil', 'water'];
	const ST = { staples: null, choices: [], saved: false, at: 0 };
	const splitStaples = (t) => String(t || '').toLowerCase().split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
	async function loadStaples(force)
	{
		if (!C.pantryStaples) return null;
		if (ST.staples && !force && Date.now() - ST.at < 60000) return ST;
		Object.assign(ST, await get('/basil/pantry-staples'), { at: Date.now() });
		if (prefs.pantryStaples != null)
		{
			const mine = splitStaples(prefs.pantryStaples);
			if (!ST.saved && mine.length && can('recipes', 'edit'))
			{
				try { Object.assign(ST, await put('/basil/pantry-staples', { staples: mine })); }
				catch (e) { return ST; }  // tried again next time
			}
			delete prefs.pantryStaples;
			localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
		}
		return ST;
	}

	// The staples as chips to tick, under a disclosure that names them, drawn into [host]. The household's own
	// come after the common ones. Someone without Edit on Recipes sees them but can't change them.
	function staplesPicker(host, onChange)
	{
		let open = false;
		const draw = () =>
		{
			const on = new Set(ST.staples), edit = can('recipes', 'edit');
			const all = ST.choices.concat(ST.staples.filter((s) => !ST.choices.includes(s)));
			host.innerHTML = `<details class="ideas-staples"${open ? ' open' : ''}><summary>Pantry staples <span class="faint">${esc(ST.staples.join(', ') || 'none')}</span></summary>
				<p class="faint staples-say">Always at hand, for the whole household: meal ideas don't plan around them, and an imported recipe leaves them out.${edit ? '' : ' Someone who can edit recipes can change them.'}</p>
				<div class="chips">${all.map((s) => `<button type="button" class="chip ${on.has(s) ? 'on' : ''}" data-staple="${esc(s)}"${edit ? '' : ' disabled'}>${esc(s)}</button>`).join('')}</div>
				${edit ? `<div class="staples-add"><input data-staple-new maxlength="60" placeholder="Add your own" aria-label="Add your own staple"><button type="button" class="btn" data-staple-add>Add</button></div>` : ''}</details>`;
			host.querySelector('details').addEventListener('toggle', (e) => { open = e.target.open; });
		};
		const save = async (list) =>
		{
			const before = ST.staples;
			ST.staples = list;
			draw();
			try { Object.assign(ST, await put('/basil/pantry-staples', { staples: list }), { at: Date.now() }); }
			catch (e) { ST.staples = before; toast("Couldn't save the staples: " + e.message, { error: true }); }
			draw();
			if (onChange) onChange();
		};
		const add = () =>
		{
			const input = host.querySelector('[data-staple-new]');
			const name = (input.value || '').trim().toLowerCase().replace(/\s+/g, ' ');
			if (!name) return;
			if (!ST.staples.includes(name)) save(ST.staples.concat([name]));
			else input.value = '';
		};
		host.addEventListener('click', (e) =>
		{
			const chip = e.target.closest('[data-staple]');
			if (chip) return save(chip.classList.contains('on') ? ST.staples.filter((s) => s !== chip.dataset.staple) : ST.staples.concat([chip.dataset.staple]));
			if (e.target.closest('[data-staple-add]')) add();
		});
		host.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[data-staple-new]')) { e.preventDefault(); add(); } });
		draw();
	}

	// How this user likes lists shown: Stock's sort and view, Chores' view, each custom list's view, and Plan's
	// days to show. Basil Server keeps them (view_prefs) so they follow the person; this browser keeps a copy.
	// On grocy they stay in this browser. A server that doesn't send plan_days (before 0.8.15) doesn't keep
	// it, so this browser keeps its own.
	// Chores' view is By due date ('when'), By person or Mine. Anything else, such as a choice that no longer
	// exists, is By due date
	const choresView = (v) => (['when', 'person', 'mine'].includes(v) ? v : 'when');
	const VIEW_KEYS = { sort: 'stock_sort', stockView: 'stock_view', choresView: 'chores_view', entityViews: 'entities', planDays: 'plan_days' };
	function saveViews(body)
	{
		put('/basil/me/views', body).catch(() => toast('Couldn’t save that on the server'));
	}
	async function loadViews()
	{
		let v = await get('/basil/me/views').catch(() => null);
		if (!v) return;
		const empty = !v.stock_sort && !v.stock_view && !v.chores_view && !v.chores_mine && !v.plan_days && !Object.keys(v.entities || {}).length;
		// The first time this browser meets a user with nothing set, it hands over what it kept itself
		const mark = C.serverUrl + '|' + C.userId;
		const synced = readJson(VIEWS_SYNCED_KEY) || [];
		if (empty && !ACT_AS && !synced.includes(mark))
		{
			const local = {};
			if (prefs.sort && prefs.sort !== 'smart') local.stock_sort = prefs.sort;
			if (prefs.stockView && prefs.stockView !== 'grid') local.stock_view = prefs.stockView;
			if (prefs.choresView === 'person') local.chores_view = 'person';
			if (prefs.choresView === 'mine') local.chores_mine = true;
			if (prefs.entityViews && Object.keys(prefs.entityViews).length) local.entities = prefs.entityViews;
			if (Object.keys(local).length) v = (await put('/basil/me/views', local).catch(() => null)) || v;
		}
		// Stock's view came later still (Basil Server 0.8.43): handed over the same way the first time
		if ('stock_view' in v && v.stock_view == null && !ACT_AS && ['list', 'tiles'].includes(prefs.stockView))
			v = (await put('/basil/me/views', { stock_view: prefs.stockView }).catch(() => null)) || v;
		// Days to show came later: the server hands over this browser's the first time it keeps one
		const keepsDays = 'plan_days' in v;
		if (keepsDays && v.plan_days == null && !ACT_AS && [1, 5, 7].includes(+prefs.planDays))
			v = (await put('/basil/me/views', { plan_days: +prefs.planDays }).catch(() => null)) || v;
		if (!ACT_AS && !synced.includes(mark)) localStorage.setItem(VIEWS_SYNCED_KEY, JSON.stringify(synced.concat(mark).slice(-20)));
		prefs.sort = v.stock_sort || 'smart';
		// The server keeps Mine as chores_mine, beside chores_view: Mine wins (it was the My turn filter)
		prefs.choresView = v.chores_mine ? 'mine' : choresView(v.chores_view);
		prefs.entityViews = Object.assign({}, v.entities || {});
		// A server from before 0.8.43 doesn't keep Stock's view, so this browser keeps its own
		if ('stock_view' in v) prefs.stockView = ['list', 'tiles'].includes(v.stock_view) ? v.stock_view : 'grid';
		if (keepsDays) prefs.planDays = [1, 3, 5, 7].includes(+v.plan_days) ? +v.plan_days : 3;
		localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
	}
	// Gemini runs with a key saved in this browser, or through Basil Server or the add-on, which add their own
	// An admin can turn AI off for a user on Basil Server: then not even a key of their own works
	const aiAllowed = () => C.aiAllowed !== false;
	const aiReady = () => aiAllowed() && prefs.ai && !!(prefs.geminiKey || C.serverGemini || C.gemini);
	// Scan only: this device's setting, or the user's on Basil Server, which the device can't turn off
	const scanOnly = () => prefs.scanOnly || !!C.userScanOnly;

	// ---------------------------------------------------------------- API

	// The server can't be reached: no answer at all, or a proxy in front of it answering for it (502-504 from
	// nginx or Home Assistant, 520-530 from Cloudflare, such as a tunnel's 530 when the server is off). One
	// plain message for all of them, as Basil for Android has it: no codes and no bodies on screen.
	const UNREACHABLE = 'Can’t reach the server right now.';
	const unreachableStatus = (status) => (status >= 502 && status <= 504) || (status >= 520 && status <= 530);
	// The message in an error's body: Basil's and grocy's error_message, or a problem-details detail or title;
	// never the raw body
	const bodyMessage = (json) => (json && typeof json === 'object'
		? [json.error_message, json.message, json.detail, json.title].find((m) => typeof m === 'string' && m.trim()) : '') || '';
	const unreachable = (status) => Object.assign(httpError(status, UNREACHABLE), { unreachable: true });
	async function reach(url, init)
	{
		try { return await fetch(url, init); }
		catch (e) { throw unreachable(0); }
	}
	// Whether an error is the server not being reached, by a request here or a bare fetch elsewhere
	const cantReach = (e) => e instanceof TypeError || !!(e && e.unreachable);

	async function serverApi(method, path, body)
	{
		const headers = { 'Content-Type': 'application/json', 'Accept': 'application/json' };
		Object.assign(headers, authHeaders());
		const res = await reach(API + path, {
			method,
			credentials: STANDALONE ? 'omit' : 'same-origin',
			headers,
			body: body === undefined ? undefined : JSON.stringify(body)
		});
		if (res.status === 204) return null;
		const text = await res.text();
		let json = null;
		try { json = text ? JSON.parse(text) : null; } catch (e) { /* not JSON */ }
		if (!res.ok)
		{
			if (res.status === 401 && LOGIN) sessionEnded();
			else if (res.status === 401 && !STANDALONE && !PROXIED) location.href = U('/login');
			// ...but a 502 or 504 with Basil's error_message is Basil Server's own, when something behind it
			// (Gemini, a barcode catalog) failed: the server was reached, so say what went wrong
			if (unreachableStatus(res.status) && !(json && typeof json.error_message === 'string' && json.error_message.trim()))
				throw unreachable(res.status);
			throw httpError(res.status, bodyMessage(json) || res.statusText || 'Request failed');
		}
		return json;
	}

	// Bytes rather than JSON (picture uploads)
	// [type]: the body's Content-Type (a PDF), octet-stream unless given. A JSON answer is returned, else null
	async function serverRaw(method, path, body, type)
	{
		const headers = { 'Content-Type': type || 'application/octet-stream' };
		Object.assign(headers, authHeaders());
		const res = await reach(API + path, { method, credentials: STANDALONE ? 'omit' : 'same-origin', headers, body });
		if (!res.ok)
		{
			if (unreachableStatus(res.status)) throw unreachable(res.status);
			let msg = res.statusText;
			try { msg = bodyMessage(await res.json()) || msg; } catch (e) { /* not JSON */ }
			throw httpError(res.status, msg);
		}
		if (!/json/.test(res.headers.get('content-type') || '')) return null;
		try { return await res.json(); } catch (e) { return null; }
	}

	function httpError(status, message)
	{
		const e = new Error(message || 'Request failed');
		e.status = status;
		return e;
	}

	// Every call goes through offline.js once it's loaded: reads are saved for offline use (and answered from
	// there when the server can't be reached), and changes made offline are queued for when it can
	const baseApi = window.BasilMockApi || serverApi;
	const api = (method, path, body) => (B.offline ? B.offline.call(method, path, body) : baseApi(method, path, body));
	const baseRaw = window.BasilMockApi ? (m, p, b) => window.BasilMockApi(m, p, b, true) : serverRaw;
	const raw = (method, path, body, type) => (B.offline ? B.offline.callRaw(method, path, body, (m, p, b) => baseRaw(m, p, b, type)) : baseRaw(method, path, body, type));
	// Whose saved data and queue this is: the server, the key or session, and who an admin acts as (offline.js
	// keeps only a hash of it)
	const offlineSeed = () => [API, STANDALONE ? C.apiKey || '' : '', SESSION, ACT_AS].join('|');
	const get = (p) => api('GET', p);
	// Basil Server settles a product's shopping list item when it's bought, and puts it back when that's undone
	// (purchase_settles_list, sabourinj/Basil#40): the list is read again after either. Grocy leaves the list be.
	const SETTLES_LIST = /^\/stock\/(products\/(by-barcode\/)?[^/]+\/add|transactions\/[^/]+\/undo|bookings\/[^/]+\/undo)$/;
	const post = (p, b) => api('POST', p, b || {}).then((res) =>
	{
		if (C.purchaseSettlesList && SETTLES_LIST.test(p) && flag('SHOPPINGLIST')) loadShop().then(() => renderNav()).catch(() => {});
		return res;
	});
	const put = (p, b) => api('PUT', p, b || {});
	const del = (p) => api('DELETE', p);

	// ---------------------------------------------------------------- helpers

	const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	const $ = (sel, root) => (root || document).querySelector(sel);
	const b64 = (s) => btoa(unescape(encodeURIComponent(s)));
	const nf = new Intl.NumberFormat(C.locale, { maximumFractionDigits: 2 });
	const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
	const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

	// Google's Material Icons (Apache 2.0), the ones Basil for Android uses, plus its own Stock
	// icon. A name ending in O is the outlined form, for tabs that aren't selected.
	const ICONS = {
		scan: '<path d="M9.5,6.5v3h-3v-3H9.5 M11,5H5v6h6V5L11,5z M9.5,14.5v3h-3v-3H9.5 M11,13H5v6h6V13L11,13z M17.5,6.5v3h-3v-3H17.5 M19,5h-6v6 h6V5L19,5z M13,13h1.5v1.5H13V13z M14.5,14.5H16V16h-1.5V14.5z M16,13h1.5v1.5H16V13z M13,16h1.5v1.5H13V16z M14.5,17.5H16V19h-1.5 V17.5z M16,16h1.5v1.5H16V16z M17.5,14.5H19V16h-1.5V14.5z M17.5,17.5H19V19h-1.5V17.5z M22,7h-2V4h-3V2h5V7z M22,22v-5h-2v3h-3v2 H22z M2,22h5v-2H4v-3H2V22z M2,2v5h2V4h3V2H2z"/>',
		scanO: '<path d="M9.5,6.5v3h-3v-3H9.5 M11,5H5v6h6V5L11,5z M9.5,14.5v3h-3v-3H9.5 M11,13H5v6h6V13L11,13z M17.5,6.5v3h-3v-3H17.5 M19,5h-6v6 h6V5L19,5z M13,13h1.5v1.5H13V13z M14.5,14.5H16V16h-1.5V14.5z M16,13h1.5v1.5H16V13z M13,16h1.5v1.5H13V16z M14.5,17.5H16V19h-1.5 V17.5z M16,16h1.5v1.5H16V16z M17.5,14.5H19V16h-1.5V14.5z M17.5,17.5H19V19h-1.5V17.5z M22,7h-2V4h-3V2h5V7z M22,22v-5h-2v3h-3v2 H22z M2,22h5v-2H4v-3H2V22z M2,2v5h2V4h3V2H2z"/>',
		stock: '<path fill-rule="evenodd" d="M3.8 4.5H9.4A1.2 1.2 0 0 1 10.6 5.7V19.5A1.2 1.2 0 0 1 9.4 20.7H3.8A1.2 1.2 0 0 1 2.6 19.5V5.7A1.2 1.2 0 0 1 3.8 4.5ZM4.5 10.4A2.1 2.1 0 0 1 8.7 10.4A2.1 2.1 0 0 1 4.5 10.4Z"/><path d="M13 10.9A3.8 1.3 0 0 1 20.6 10.9A3.8 1.3 0 0 1 13 10.9Z"/><path d="M13 12.8A3.8 1.3 0 0 0 20.6 12.8L20.6 19.4A3.8 1.3 0 0 1 13 19.4Z"/>',
		stockO: '<path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" d="M4.4 5.3H8.8A1 1 0 0 1 9.8 6.3V18.9A1 1 0 0 1 8.8 19.9H4.4A1 1 0 0 1 3.4 18.9V6.3A1 1 0 0 1 4.4 5.3ZM4.9 10.3A1.7 1.7 0 0 1 8.3 10.3A1.7 1.7 0 0 1 4.9 10.3ZM13.4 11.3A3.4 1.2 0 0 1 20.2 11.3A3.4 1.2 0 0 1 13.4 11.3ZM13.4 11.3L13.4 18.9A3.4 1.2 0 0 0 20.2 18.9L20.2 11.3M13.4 15.1A3.4 1.2 0 0 0 20.2 15.1"/>',
		utensils: '<path d="M11 9H9V2H7v7H5V2H3v7c0 2.12 1.66 3.84 3.75 3.97V22h2.5v-9.03C11.34 12.84 13 11.12 13 9V2h-2v7zm5-3v8h2.5v8H21V2c-2.76 0-5 2.24-5 4z"/>',
		utensilsO: '<path d="M16 6v8h3v8h2V2c-2.76 0-5 2.24-5 4zm-5 3H9V2H7v7H5V2H3v7c0 2.21 1.79 4 4 4v9h2v-9c2.21 0 4-1.79 4-4V2h-2v7z"/>',
		cart: '<path d="M7 18c-1.1 0-1.99.9-1.99 2S5.9 22 7 22s2-.9 2-2-.9-2-2-2zM1 2v2h2l3.6 7.59-1.35 2.45c-.16.28-.25.61-.25.96 0 1.1.9 2 2 2h12v-2H7.42c-.14 0-.25-.11-.25-.25l.03-.12.9-1.63h7.45c.75 0 1.41-.41 1.75-1.03l3.58-6.49c.08-.14.12-.31.12-.48 0-.55-.45-1-1-1H5.21l-.94-2H1zm16 16c-1.1 0-1.99.9-1.99 2s.89 2 1.99 2 2-.9 2-2-.9-2-2-2z"/>',
		cartO: '<path d="M15.55 13c.75 0 1.41-.41 1.75-1.03l3.58-6.49c.37-.66-.11-1.48-.87-1.48H5.21l-.94-2H1v2h2l3.6 7.59-1.35 2.44C4.52 15.37 5.48 17 7 17h12v-2H7l1.1-2h7.45zM6.16 6h12.15l-2.76 5H8.53L6.16 6zM7 18c-1.1 0-1.99.9-1.99 2S5.9 22 7 22s2-.9 2-2-.9-2-2-2zm10 0c-1.1 0-1.99.9-1.99 2s.89 2 1.99 2 2-.9 2-2-.9-2-2-2z"/>',
		viewList: '<path d="M3 14h4v-4H3v4zm0 5h4v-4H3v4zM3 9h4V5H3v4zm5 5h13v-4H8v4zm0 5h13v-4H8v4zM8 5v4h13V5H8z"/>',
		viewGrid: '<path d="M4 11h5V5H4v6zm0 7h5v-6H4v6zm6 0h5v-6h-5v6zm6 0h5v-6h-5v6zm-6-7h5V5h-5v6zm6-6v6h5V5h-5z"/>',
		tableChart: '<path d="M10 10.02h5V21h-5zM17 21h3c1.1 0 2-.9 2-2v-9h-5v11zm3-18H5c-1.1 0-2 .9-2 2v3h19V5c0-1.1-.9-2-2-2zM3 19c0 1.1.9 2 2 2h3V10.02H3V19z"/>',
		grid: '<path d="M4 8h4V4H4v4zm6 12h4v-4h-4v4zm-6 0h4v-4H4v4zm0-6h4v-4H4v4zm6 0h4v-4h-4v4zm6-10v4h4V4h-4zm-6 4h4V4h-4v4zm6 6h4v-4h-4v4zm0 6h4v-4h-4v4z"/>',
		box: '<g></g><g><path d="M20,2H4C3,2,2,2.9,2,4v3.01C2,7.73,2.43,8.35,3,8.7V20c0,1.1,1.1,2,2,2h14c0.9,0,2-0.9,2-2V8.7c0.57-0.35,1-0.97,1-1.69V4 C22,2.9,21,2,20,2z M15,14H9v-2h6V14z M20,7H4V4h16V7z"/></g>',
		archive: '<g></g><g><path d="M20,2H4C3,2,2,2.9,2,4v3.01C2,7.73,2.43,8.35,3,8.7V20c0,1.1,1.1,2,2,2h14c0.9,0,2-0.9,2-2V8.7c0.57-0.35,1-0.97,1-1.69V4 C22,2.9,21,2,20,2z M15,14H9v-2h6V14z M20,7H4V4h16V7z"/></g>',
		search: '<path d="M15.5 14h-.79l-.28-.27C15.41 12.59 16 11.11 16 9.5 16 5.91 13.09 3 9.5 3S3 5.91 3 9.5 5.91 16 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/>',
		x: '<path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/>',
		pin: '<path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/>',
		check: '<path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/>',
		checkCircle: '<path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/>',
		alert: '<g></g><g><g><g><path d="M12,5.99L19.53,19H4.47L12,5.99 M12,2L1,21h22L12,2L12,2z"/><polygon points="13,16 11,16 11,18 13,18"/><polygon points="13,10 11,10 11,15 13,15"/></g></g></g>',
		error: '<path d="M11 15h2v2h-2zm0-8h2v6h-2zm.99-5C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8z"/>',
		clock: '<path d="M17 12h-5v5h5v-5zM16 1v2H8V1H6v2H5c-1.11 0-1.99.9-1.99 2L3 19c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2h-1V1h-2zm3 18H5V8h14v11z"/>',
		// Material's History, as Android's custom-entity log history
		history: '<path d="M13 3c-4.97 0-9 4.03-9 9H1l3.89 3.89.07.14L9 12H6c0-3.87 3.13-7 7-7s7 3.13 7 7-3.13 7-7 7c-1.93 0-3.68-.79-4.94-2.06l-1.42 1.42C8.27 19.99 10.51 21 13 21c4.97 0 9-4.03 9-9s-4.03-9-9-9zm-1 5v5l4.28 2.54.72-1.21-3.5-2.08V8H12z"/>',
		timer: '<g></g><g><g><rect height="2" width="6" x="9" y="1"/><path d="M19.03,7.39l1.42-1.42c-0.43-0.51-0.9-0.99-1.41-1.41l-1.42,1.42C16.07,4.74,14.12,4,12,4c-4.97,0-9,4.03-9,9 c0,4.97,4.02,9,9,9s9-4.03,9-9C21,10.88,20.26,8.93,19.03,7.39z M13,14h-2V8h2V14z"/></g></g>',
		swap: '<path d="M6.99 11L3 15l3.99 4v-3H14v-2H6.99v-3zM21 9l-3.99-4v3H10v2h7.01v3L21 9z"/>',
		sort: '<path d="M3 18h6v-2H3v2zM3 6v2h18V6H3zm0 7h12v-2H3v2z"/>',
		plus: '<path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/>',
		minus: '<path d="M19 13H5v-2h14v2z"/>',
		trash: '<path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/>',
		chart: '<path d="M4 20V10h4v10H4Zm6 0V4h4v16h-4Zm6 0v-7h4v7h-4Z"/>',
		// Material's new_releases: Recently added (recent.js)
		newReleases: '<path d="M23 12l-2.44-2.78.34-3.68-3.61-.82-1.89-3.18L12 3 8.6 1.54 6.71 4.72l-3.61.81.34 3.68L1 12l2.44 2.78-.34 3.69 3.61.82 1.89 3.18L12 21l3.4 1.46 1.89-3.18 3.61-.82-.34-3.68L23 12zm-10 5h-2v-2h2v2zm0-4h-2V7h2v6z"/>',
		refresh: '<path d="M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z"/>',
		moon: '<path d="M12,3c-4.97,0-9,4.03-9,9s4.03,9,9,9s9-4.03,9-9c0-0.46-0.04-0.92-0.1-1.36c-0.98,1.37-2.58,2.26-4.4,2.26 c-2.98,0-5.4-2.42-5.4-5.4c0-1.81,0.89-3.42,2.26-4.4C12.92,3.04,12.46,3,12,3L12,3z"/>',
		sun: '<path d="M12,7c-2.76,0-5,2.24-5,5s2.24,5,5,5s5-2.24,5-5S14.76,7,12,7L12,7z M2,13l2,0c0.55,0,1-0.45,1-1s-0.45-1-1-1l-2,0 c-0.55,0-1,0.45-1,1S1.45,13,2,13z M20,13l2,0c0.55,0,1-0.45,1-1s-0.45-1-1-1l-2,0c-0.55,0-1,0.45-1,1S19.45,13,20,13z M11,2v2 c0,0.55,0.45,1,1,1s1-0.45,1-1V2c0-0.55-0.45-1-1-1S11,1.45,11,2z M11,20v2c0,0.55,0.45,1,1,1s1-0.45,1-1v-2c0-0.55-0.45-1-1-1 C11.45,19,11,19.45,11,20z M5.99,4.58c-0.39-0.39-1.03-0.39-1.41,0c-0.39,0.39-0.39,1.03,0,1.41l1.06,1.06 c0.39,0.39,1.03,0.39,1.41,0s0.39-1.03,0-1.41L5.99,4.58z M18.36,16.95c-0.39-0.39-1.03-0.39-1.41,0c-0.39,0.39-0.39,1.03,0,1.41 l1.06,1.06c0.39,0.39,1.03,0.39,1.41,0c0.39-0.39,0.39-1.03,0-1.41L18.36,16.95z M19.42,5.99c0.39-0.39,0.39-1.03,0-1.41 c-0.39-0.39-1.03-0.39-1.41,0l-1.06,1.06c-0.39,0.39-0.39,1.03,0,1.41s1.03,0.39,1.41,0L19.42,5.99z M7.05,18.36 c0.39-0.39,0.39-1.03,0-1.41c-0.39-0.39-1.03-0.39-1.41,0l-1.06,1.06c-0.39,0.39-0.39,1.03,0,1.41s1.03,0.39,1.41,0L7.05,18.36z"/>',
		open: '<g></g><g><g><g><path d="M20.55,5.22l-1.39-1.68C18.88,3.21,18.47,3,18,3H6C5.53,3,5.12,3.21,4.85,3.55L3.46,5.22C3.17,5.57,3,6.01,3,6.5V19 c0,1.1,0.89,2,2,2h14c1.1,0,2-0.9,2-2V6.5C21,6.01,20.83,5.57,20.55,5.22z M12,9.5l5.5,5.5H14v2h-4v-2H6.5L12,9.5z M5.12,5 l0.82-1h12l0.93,1H5.12z"/></g></g></g>',
		qr: '<g></g><g><g><path d="M3,11h8V3H3V11z M5,5h4v4H5V5z"/><path d="M3,21h8v-8H3V21z M5,15h4v4H5V15z"/><path d="M13,3v8h8V3H13z M19,9h-4V5h4V9z"/><rect height="2" width="2" x="19" y="19"/><rect height="2" width="2" x="13" y="13"/><rect height="2" width="2" x="15" y="15"/><rect height="2" width="2" x="13" y="17"/><rect height="2" width="2" x="15" y="19"/><rect height="2" width="2" x="17" y="17"/><rect height="2" width="2" x="17" y="13"/><rect height="2" width="2" x="19" y="15"/></g></g>',
		pencil: '<path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/>',
		listPlus: '<g></g><g><path d="M14,10H3v2h11V10z M14,6H3v2h11V6z M18,14v-4h-2v4h-4v2h4v4h2v-4h4v-2H18z M3,16h7v-2H3V16z"/></g>',
		checks: '<path d="M18 7l-1.41-1.41-6.34 6.34 1.41 1.41L18 7zm4.24-1.41L11.66 16.17 7.48 12l-1.41 1.41L11.66 19l12-12-1.42-1.41zM.41 13.41L6 19l1.41-1.41L1.83 12 .41 13.41z"/>',
		chevL: '<path d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z"/>',
		chevR: '<path d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/>',
		chevD: '<path d="M16.59 8.59L12 13.17 7.41 8.59 6 10l6 6 6-6z"/>',
		barcode: '<path d="M2 6h2v12H2zm3 0h1v12H5zm2 0h3v12H7zm4 0h1v12h-1zm3 0h2v12h-2zm3 0h1v12h-1zm2 0h3v12h-3z"/>',
		chevU: '<path d="M12 8l-6 6 1.41 1.41L12 10.83l4.59 4.58L18 14z"/>',
		grip: '<path d="M11 18c0 1.1-.9 2-2 2s-2-.9-2-2 .9-2 2-2 2 .9 2 2zm-2-8c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0-6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm6 4c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z"/>',
		// Material's thumb_up, filled and outlined: a recipe someone asked for
		thumbUp: '<path d="M1 21h4V9H1v12zm22-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z"/>',
		thumbUpLine: '<path d="M9 21h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.58 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2zM9 9l4.34-4.34L12 10h9v2l-3 7H9V9zM1 9h4v12H1z"/>',
		sparkle: '<path d="M19 9l1.25-2.75L23 5l-2.75-1.25L19 1l-1.25 2.75L15 5l2.75 1.25L19 9zm-7.5.5L9 4 6.5 9.5 1 12l5.5 2.5L9 20l2.5-5.5L17 12l-5.5-2.5zM19 15l-1.25 2.75L15 19l2.75 1.25L19 23l1.25-2.75L23 19l-2.75-1.25L19 15z"/>',
		external: '<path d="M19 19H5V5h7V3H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z"/>',
		book: '<g></g><g><g/><g><path d="M21,5c-1.11-0.35-2.33-0.5-3.5-0.5c-1.95,0-4.05,0.4-5.5,1.5c-1.45-1.1-3.55-1.5-5.5-1.5S2.45,4.9,1,6v14.65 c0,0.25,0.25,0.5,0.5,0.5c0.1,0,0.15-0.05,0.25-0.05C3.1,20.45,5.05,20,6.5,20c1.95,0,4.05,0.4,5.5,1.5c1.35-0.85,3.8-1.5,5.5-1.5 c1.65,0,3.35,0.3,4.75,1.05c0.1,0.05,0.15,0.05,0.25,0.05c0.25,0,0.5-0.25,0.5-0.5V6C22.4,5.55,21.75,5.25,21,5z M21,18.5 c-1.1-0.35-2.3-0.5-3.5-0.5c-1.7,0-4.15,0.65-5.5,1.5V8c1.35-0.85,3.8-1.5,5.5-1.5c1.2,0,2.4,0.15,3.5,0.5V18.5z"/><g><path d="M17.5,10.5c0.88,0,1.73,0.09,2.5,0.26V9.24C19.21,9.09,18.36,9,17.5,9c-1.7,0-3.24,0.29-4.5,0.83v1.66 C14.13,10.85,15.7,10.5,17.5,10.5z"/><path d="M13,12.49v1.66c1.13-0.64,2.7-0.99,4.5-0.99c0.88,0,1.73,0.09,2.5,0.26V11.9c-0.79-0.15-1.64-0.24-2.5-0.24 C15.8,11.66,14.26,11.96,13,12.49z"/><path d="M17.5,14.33c-1.7,0-3.24,0.29-4.5,0.83v1.66c1.13-0.64,2.7-0.99,4.5-0.99c0.88,0,1.73,0.09,2.5,0.26v-1.52 C19.21,14.41,18.36,14.33,17.5,14.33z"/></g></g></g>',
		home: '<path d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z"/>',
		homeO: '<path d="M12 5.69l5 4.5V18h-2v-6H9v6H7v-7.81l5-4.5M12 3L2 12h3v8h6v-6h2v6h6v-8h3L12 3z"/>',
		tasks: '<path d="M22,5.18L10.59,16.6l-4.24-4.24l1.41-1.41l2.83,2.83l10-10L22,5.18z M19.79,10.22C19.92,10.79,20,11.39,20,12 c0,4.42-3.58,8-8,8s-8-3.58-8-8c0-4.42,3.58-8,8-8c1.58,0,3.04,0.46,4.28,1.25l1.44-1.44C16.1,2.67,14.13,2,12,2C6.48,2,2,6.48,2,12 c0,5.52,4.48,10,10,10s10-4.48,10-10c0-1.19-0.22-2.33-0.6-3.39L19.79,10.22z"/>',
		calendar: '<path d="M16.53 11.06L15.47 10l-4.88 4.88-2.12-2.12-1.06 1.06L10.59 17l5.94-5.94zM19 3h-1V1h-2v2H8V1H6v2H5c-1.11 0-1.99.9-1.99 2L3 19c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16H5V8h14v11z"/>',
		pause: '<path d="M6,19h4V5H6V19z M14,5v14h4V5H14z"/>',
		update: '<path d="M21 10.12h-6.78l2.74-2.82c-2.73-2.7-7.15-2.8-9.88-.1-2.73 2.71-2.73 7.08 0 9.79s7.15 2.71 9.88 0C18.32 15.65 19 14.08 19 12.1h2c0 1.98-.88 4.55-2.64 6.29-3.51 3.48-9.21 3.48-12.72 0-3.5-3.47-3.53-9.11-.02-12.58s9.14-3.47 12.65 0L21 3v7.12zM12.5 8v4.25l3.5 2.08-.72 1.21L11 13V8h1.5z"/>',
		editDate: '<path d="M12,22H5c-1.11,0-2-0.9-2-2L3.01,6c0-1.1,0.88-2,1.99-2h1V2h2v2h8V2h2v2h1c1.1,0,2,0.9,2,2v6h-2v-2H5v10h7V22z M22.13,16.99 l0.71-0.71c0.39-0.39,0.39-1.02,0-1.41l-0.71-0.71c-0.39-0.39-1.02-0.39-1.41,0l-0.71,0.71L22.13,16.99z M21.42,17.7l-5.3,5.3H14 v-2.12l5.3-5.3L21.42,17.7z"/>',
		journal: '<g><path d="M19.5,3.5L18,2l-1.5,1.5L15,2l-1.5,1.5L12,2l-1.5,1.5L9,2L7.5,3.5L6,2v14H3v3c0,1.66,1.34,3,3,3h12c1.66,0,3-1.34,3-3V2 L19.5,3.5z M19,19c0,0.55-0.45,1-1,1s-1-0.45-1-1v-3H8V5h11V19z"/><rect height="2" width="6" x="9" y="7"/><rect height="2" width="2" x="16" y="7"/><rect height="2" width="6" x="9" y="10"/><rect height="2" width="2" x="16" y="10"/></g>',
		settings: '<path d="M19.43 12.98c.04-.32.07-.64.07-.98 0-.34-.03-.66-.07-.98l2.11-1.65c.19-.15.24-.42.12-.64l-2-3.46c-.09-.16-.26-.25-.44-.25-.06 0-.12.01-.17.03l-2.49 1c-.52-.4-1.08-.73-1.69-.98l-.38-2.65C14.46 2.18 14.25 2 14 2h-4c-.25 0-.46.18-.49.42l-.38 2.65c-.61.25-1.17.59-1.69.98l-2.49-1c-.06-.02-.12-.03-.18-.03-.17 0-.34.09-.43.25l-2 3.46c-.13.22-.07.49.12.64l2.11 1.65c-.04.32-.07.65-.07.98 0 .33.03.66.07.98l-2.11 1.65c-.19.15-.24.42-.12.64l2 3.46c.09.16.26.25.44.25.06 0 .12-.01.17-.03l2.49-1c.52.4 1.08.73 1.69.98l.38 2.65c.03.24.24.42.49.42h4c.25 0 .46-.18.49-.42l.38-2.65c.61-.25 1.17-.59 1.69-.98l2.49 1c.06.02.12.03.18.03.17 0 .34-.09.43-.25l2-3.46c.12-.22.07-.49-.12-.64l-2.11-1.65zm-1.98-1.71c.04.31.05.52.05.73 0 .21-.02.43-.05.73l-.14 1.13.89.7 1.08.84-.7 1.21-1.27-.51-1.04-.42-.9.68c-.43.32-.84.56-1.25.73l-1.06.43-.16 1.13-.2 1.35h-1.4l-.19-1.35-.16-1.13-1.06-.43c-.43-.18-.83-.41-1.23-.71l-.91-.7-1.06.43-1.27.51-.7-1.21 1.08-.84.89-.7-.14-1.13c-.03-.31-.05-.54-.05-.74s.02-.43.05-.73l.14-1.13-.89-.7-1.08-.84.7-1.21 1.27.51 1.04.42.9-.68c.43-.32.84-.56 1.25-.73l1.06-.43.16-1.13.2-1.35h1.39l.19 1.35.16 1.13 1.06.43c.43.18.83.41 1.23.71l.91.7 1.06-.43 1.27-.51.7 1.21-1.07.85-.89.7.14 1.13zM12 8c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4-1.79-4-4-4zm0 6c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2z"/>',
		db: '<path d="M2 20h20v-4H2v4zm2-3h2v2H4v-2zM2 4v4h20V4H2zm4 3H4V5h2v2zm-4 7h20v-4H2v4zm2-3h2v2H4v-2z"/>',
		key: '<path d="M12.65 10C11.83 7.67 9.61 6 7 6c-3.31 0-6 2.69-6 6s2.69 6 6 6c2.61 0 4.83-1.67 5.65-4H17v4h4v-4h2v-4H12.65zM7 14c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2z"/>',
		user: '<path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/>',
		people: '<path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z"/>',
		// Material's cloud_off and cloud_upload (outlined, as Android's): the header's Offline pill (offline.js)
		cloudOff: '<path d="M24 15c0-2.64-2.05-4.78-4.65-4.96C18.67 6.59 15.64 4 12 4c-1.33 0-2.57.36-3.65.97l1.49 1.49C10.51 6.17 11.23 6 12 6c3.04 0 5.5 2.46 5.5 5.5v.5H19c1.66 0 3 1.34 3 3 0 .99-.48 1.85-1.21 2.4l1.41 1.41c1.09-.92 1.8-2.27 1.8-3.81zM4.41 3.86L3 5.27l2.77 2.77h-.42C2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h11.73l2 2 1.41-1.41L4.41 3.86zM6 18c-2.21 0-4-1.79-4-4s1.79-4 4-4h1.73l8 8H6z"/>',
		cloudUpload: '<path d="M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM19 18H6c-2.21 0-4-1.79-4-4 0-2.05 1.53-3.76 3.56-3.97l1.07-.11.5-.95C8.08 7.14 9.94 6 12 6c2.62 0 4.88 1.86 5.39 4.43l.3 1.5 1.53.11c1.56.1 2.78 1.41 2.78 2.96 0 1.65-1.35 3-3 3zM8 13h2.55v3h2.9v-3H16l-4-4z"/>',
		logout: '<path d="M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5zM4 5h8V3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h8v-2H4V5z"/>',
		undo: '<path d="M12.5 8c-2.65 0-5.05.99-6.9 2.6L2 7v9h9l-3.62-3.62c1.39-1.16 3.16-1.88 5.12-1.88 3.54 0 6.55 2.31 7.6 5.5l2.37-.78C21.08 11.03 17.15 8 12.5 8z"/>',
		// Material's description, Android's Icons.Default.Description
		file: '<path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/>',
		camera: '<circle cx="12" cy="12" r="3.2"/><path d="M9 2L7.17 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2h-3.17L15 2H9zm3 15c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5z"/>',
		snow: '<path d="M22 11h-4.17l3.24-3.24-1.41-1.42L15 11h-2V9l4.66-4.66-1.42-1.41L13 6.17V2h-2v4.17L7.76 2.93 6.34 4.34 11 9v2H9L4.34 6.34 2.93 7.76 6.17 11H2v2h4.17l-3.24 3.24 1.41 1.42L9 13h2v2l-4.66 4.66 1.42 1.41L11 17.83V22h2v-4.17l3.24 3.24 1.42-1.41L13 15v-2h2l4.66 4.66 1.41-1.42L17.83 13H22z"/>',
		cards: '<path d="M2.53 19.65l1.34.56v-9.03l-2.43 5.86c-.41 1.02.08 2.19 1.09 2.61zm19.5-3.7L17.07 3.98c-.31-.75-1.04-1.21-1.81-1.23-.26 0-.53.04-.79.15L7.1 5.95c-.75.31-1.21 1.03-1.23 1.8-.01.27.04.54.15.8l4.96 11.97c.31.76 1.05 1.22 1.83 1.23.26 0 .52-.05.77-.15l7.36-3.05c1.02-.42 1.51-1.59 1.09-2.6zm-9.2 3.8L7.87 7.79l7.35-3.04h.01l4.95 11.95-7.35 3.05z"/><circle cx="11" cy="9" r="1"/><path d="M5.88 19.75c0 1.1.9 2 2 2h1.45l-3.45-8.34v6.34z"/>',
		takeout: '<g></g><g><g><g><path d="M7.79,18l-0.51-7h9.46l-0.51,7H7.79z M9.83,5h4.33l2.8,2.73L16.87,9H7.12L7.03,7.73L9.83,5z M22,7.46l-1.41-1.41L19,7.63 l0.03-0.56L14.98,3H9.02L4.97,7.07L5,7.57L3.41,6.01L2,7.44l3.23,3.11L5.93,20h12.14l0.7-9.44L22,7.46z"/></g></g></g>',
		moveDown: '<g></g><g><g><path d="M3,11c0,2.45,1.76,4.47,4.08,4.91l-1.49-1.49L7,13l4,4.01L7,21l-1.41-1.41l1.58-1.58l0-0.06C3.7,17.54,1,14.58,1,11 c0-3.87,3.13-7,7-7h3v2H8C5.24,6,3,8.24,3,11z"/><path d="M22,11V4h-9v7H22z M20,9h-5V6h5V9z"/><rect height="7" width="9" x="13" y="13"/></g></g>',
		printer: '<path d="M19 8H5c-1.66 0-3 1.34-3 3v6h4v4h12v-4h4v-6c0-1.66-1.34-3-3-3zm-3 11H8v-5h8v5zm3-7c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1zm-1-9H6v4h12V3z"/>',
		link: '<path d="M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z"/>',
		addLink: '<path d="M8 11h8v2H8zm12.1 1H22c0-2.76-2.24-5-5-5h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1zM3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM19 12h-2v3h-3v2h3v3h2v-3h3v-2h-3z"/>',
		ban: '<path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zM4 12c0-4.42 3.58-8 8-8 1.85 0 3.55.63 4.9 1.69L5.69 16.9C4.63 15.55 4 13.85 4 12zm8 8c-1.85 0-3.55-.63-4.9-1.69L18.31 7.1C19.37 8.45 20 10.15 20 12c0 4.42-3.58 8-8 8z"/>',
		image: '<path d="M20 4v12H8V4h12m0-2H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-8.5 9.67l1.69 2.26 2.48-3.1L19 15H9zM2 6v14c0 1.1.9 2 2 2h14v-2H4V6H2z"/>',
		dots: '<path d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z"/>',
		school: '<path d="M5 13.18v4L12 21l7-3.82v-4L12 17l-7-3.82zM12 3L1 9l11 6 9-4.91V17h2V9L12 3z"/>',
		note: '<path d="M19,3H4.99C3.89,3,3,3.9,3,5l0.01,14c0,1.1,0.89,2,1.99,2h10l6-6V5C21,3.9,20.1,3,19,3z M7,8h10v2H7V8z M12,14H7v-2h5V14z M14,19.5V14h5.5L14,19.5z"/>',
		editNote: '<path d="M3,10h11v2H3V10z M3,8h11V6H3V8z M3,16h7v-2H3V16z M18.01,12.87l0.71-0.71c0.39-0.39,1.02-0.39,1.41,0l0.71,0.71 c0.39,0.39,0.39,1.02,0,1.41l-0.71,0.71L18.01,12.87z M17.3,13.58l-5.3,5.3V21h2.12l5.3-5.3L17.3,13.58z"/>',
		back: '<path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/>',
		zap: '<g></g><g><g><rect height="3" width="12" x="6" y="2"/><path d="M6,7v1l2,3v11h8V11l2-3V7H6z M12,15.5c-0.83,0-1.5-0.67-1.5-1.5s0.67-1.5,1.5-1.5s1.5,0.67,1.5,1.5S12.83,15.5,12,15.5z"/></g></g>',
		group: '<path d="M12 2l-5.5 9h11z"/><circle cx="17.5" cy="17.5" r="4.5"/><path d="M3 13.5h8v8H3z"/>',
		volume: '<path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/>',
		vibrate: '<path d="M0 15h2V9H0v6zm3 2h2V7H3v10zm19-8v6h2V9h-2zm-3 8h2V7h-2v10zM16.5 3h-9C6.67 3 6 3.67 6 4.5v15c0 .83.67 1.5 1.5 1.5h9c.83 0 1.5-.67 1.5-1.5v-15c0-.83-.67-1.5-1.5-1.5zM16 19H8V5h8v14z"/>',
		info: '<path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/>',
		dining: '<path d="M8.1 13.34l2.83-2.83L3.91 3.5c-1.56 1.56-1.56 4.09 0 5.66l4.19 4.18zm6.78-1.81c1.53.71 3.68.21 5.27-1.38 1.91-1.91 2.28-4.65.81-6.12-1.46-1.46-4.2-1.1-6.12.81-1.59 1.59-2.09 3.74-1.38 5.27L3.7 19.87l1.41 1.41L12 14.41l6.88 6.88 1.41-1.41L13.41 13l1.47-1.47z"/>',
		// Product group icons (outlined), picked by groupIcon()
		'g:icecream': '<g><g><path d="M18.38,6.24C17.79,3.24,15.14,1,12,1S6.21,3.24,5.62,6.24C4.08,6.81,3,8.29,3,10c0,2.21,1.79,4,4,4 c0.12,0,0.23-0.02,0.34-0.02L12.07,23l4.61-9.03C16.79,13.98,16.89,14,17,14c2.21,0,4-1.79,4-4C21,8.29,19.92,6.81,18.38,6.24z M12.05,18.63l-2.73-5.21C10.15,13.79,11.06,14,12,14c0.95,0,1.88-0.21,2.72-0.6L12.05,18.63z M17,12c-0.52,0-1.01-0.2-1.39-0.56 l-0.56-0.54l-0.66,0.42C13.68,11.76,12.86,12,12,12s-1.68-0.24-2.39-0.69L8.95,10.9l-0.56,0.54C8.01,11.79,7.52,12,7,12 c-1.1,0-2-0.89-2-2c0-0.98,0.72-1.82,1.68-1.97L7.45,7.9l0.06-0.78C7.71,4.8,9.66,3,12,3s4.29,1.8,4.48,4.12l0.06,0.78l0.77,0.12 C18.28,8.18,19,9.01,19,10C19,11.1,18.1,12,17,12z"/></g></g>',
		'g:acUnit': '<path d="M22 11h-4.17l3.24-3.24-1.41-1.42L15 11h-2V9l4.66-4.66-1.42-1.41L13 6.17V2h-2v4.17L7.76 2.93 6.34 4.34 11 9v2H9L4.34 6.34 2.93 7.76 6.17 11H2v2h4.17l-3.24 3.24 1.41 1.42L9 13h2v2l-4.66 4.66 1.42 1.41L11 17.83V22h2v-4.17l3.24 3.24 1.42-1.41L13 15v-2h2l4.66 4.66 1.41-1.42L17.83 13H22v-2z"/>',
		'g:pets': '<circle cx="4.5" cy="9.5" r="2.5"/><circle cx="9" cy="5.5" r="2.5"/><circle cx="15" cy="5.5" r="2.5"/><circle cx="19.5" cy="9.5" r="2.5"/><path d="M17.34 14.86c-.87-1.02-1.6-1.89-2.48-2.91-.46-.54-1.05-1.08-1.75-1.32-.11-.04-.22-.07-.33-.09-.25-.04-.52-.04-.78-.04s-.53 0-.79.05c-.11.02-.22.05-.33.09-.7.24-1.28.78-1.75 1.32-.87 1.02-1.6 1.89-2.48 2.91-1.31 1.31-2.92 2.76-2.62 4.79.29 1.02 1.02 2.03 2.33 2.32.73.15 3.06-.44 5.54-.44h.18c2.48 0 4.81.58 5.54.44 1.31-.29 2.04-1.31 2.33-2.32.31-2.04-1.3-3.49-2.61-4.8z"/>',
		'g:childCare': '<circle cx="14.5" cy="10.5" r="1.25"/><circle cx="9.5" cy="10.5" r="1.25"/><path d="M22.94 11.34c-.25-1.51-1.36-2.74-2.81-3.17-.53-1.12-1.28-2.1-2.19-2.91C16.36 3.85 14.28 3 12 3s-4.36.85-5.94 2.26c-.92.81-1.67 1.8-2.19 2.91-1.45.43-2.56 1.65-2.81 3.17-.04.21-.06.43-.06.66 0 .23.02.45.06.66.25 1.51 1.36 2.74 2.81 3.17.52 1.11 1.27 2.09 2.17 2.89C7.62 20.14 9.71 21 12 21s4.38-.86 5.97-2.28c.9-.8 1.65-1.79 2.17-2.89 1.44-.43 2.55-1.65 2.8-3.17.04-.21.06-.43.06-.66 0-.23-.02-.45-.06-.66zM19 14c-.1 0-.19-.02-.29-.03-.2.67-.49 1.29-.86 1.86C16.6 17.74 14.45 19 12 19s-4.6-1.26-5.85-3.17c-.37-.57-.66-1.19-.86-1.86-.1.01-.19.03-.29.03-1.1 0-2-.9-2-2s.9-2 2-2c.1 0 .19.02.29.03.2-.67.49-1.29.86-1.86C7.4 6.26 9.55 5 12 5s4.6 1.26 5.85 3.17c.37.57.66 1.19.86 1.86.1-.01.19-.03.29-.03 1.1 0 2 .9 2 2s-.9 2-2 2zm-7 3c2.01 0 3.74-1.23 4.5-3h-9c.76 1.77 2.49 3 4.5 3z"/>',
		'g:localLaundryService': '<path d="M18 2.01L6 2c-1.11 0-2 .89-2 2v16c0 1.11.89 2 2 2h12c1.11 0 2-.89 2-2V4c0-1.11-.89-1.99-2-1.99zM18 20H6L5.99 4H18v16z"/><circle cx="8" cy="6" r="1"/><circle cx="11" cy="6" r="1"/><path d="M12 19c2.76 0 5-2.24 5-5s-2.24-5-5-5-5 2.24-5 5 2.24 5 5 5zm2.36-7.36c1.3 1.3 1.3 3.42 0 4.72-1.3 1.3-3.42 1.3-4.72 0l4.72-4.72z"/>',
		'g:cleaningServices': '<g><g><path d="M16,11h-1V3c0-1.1-0.9-2-2-2h-2C9.9,1,9,1.9,9,3v8H8c-2.76,0-5,2.24-5,5v7h18v-7C21,13.24,18.76,11,16,11z M11,3h2v8h-2V3 z M19,21h-2v-3c0-0.55-0.45-1-1-1s-1,0.45-1,1v3h-2v-3c0-0.55-0.45-1-1-1s-1,0.45-1,1v3H9v-3c0-0.55-0.45-1-1-1s-1,0.45-1,1v3H5 v-5c0-1.65,1.35-3,3-3h8c1.65,0,3,1.35,3,3V21z"/></g></g>',
		'g:medication': '<g><g><path d="M10.5,15H8v-3h2.5V9.5h3V12H16v3h-2.5v2.5h-3V15z M19,8v11c0,1.1-0.9,2-2,2H7c-1.1,0-2-0.9-2-2V8c0-1.1,0.9-2,2-2h10 C18.1,6,19,6.9,19,8z M17,8H7v11h10V8z M18,3H6v2h12V3z"/></g></g>',
		'g:soap': '<g><path d="M14.25,6C14.66,6,15,6.34,15,6.75S14.66,7.5,14.25,7.5S13.5,7.16,13.5,6.75S13.84,6,14.25,6 M14.25,4.5 C13.01,4.5,12,5.51,12,6.75S13.01,9,14.25,9s2.25-1.01,2.25-2.25S15.49,4.5,14.25,4.5L14.25,4.5z M20,5.5c0.28,0,0.5,0.22,0.5,0.5 S20.28,6.5,20,6.5S19.5,6.28,19.5,6S19.72,5.5,20,5.5 M20,4c-1.1,0-2,0.9-2,2s0.9,2,2,2s2-0.9,2-2S21.1,4,20,4L20,4z M16.5,1 C15.67,1,15,1.67,15,2.5S15.67,4,16.5,4C17.33,4,18,3.33,18,2.5S17.33,1,16.5,1z M20.75,16c0.69,0,1.25-0.56,1.25-1.25 s-0.56-1.25-1.25-1.25H12v-1h6.75c0.69,0,1.25-0.56,1.25-1.25c0-0.67-0.53-1.2-1.18-1.24L8.87,10l1.48-2.6 c0.09-0.17,0.14-0.34,0.14-0.54c0-0.26-0.09-0.5-0.26-0.7L9.12,5l-7.18,6.8C1.34,12.36,1,13.15,1,13.97V20c0,1.66,1.34,3,3,3h13.75 c0.69,0,1.25-0.56,1.25-1.25s-0.56-1.25-1.25-1.25H12v-1h7.75c0.69,0,1.25-0.56,1.25-1.25S20.44,17,19.75,17H12v-1H20.75z M10,21H4 c-0.55,0-1-0.45-1-1v-6c0-0.39,0.23-0.64,0.36-0.75L7,9.87V12l3,0V21z"/></g>',
		'g:setMeal': '<path d="M21.05,17.56L3.08,18.5L3,17l17.98-0.94L21.05,17.56z M21,19.48H3v1.5h18V19.48z M23,13V4c0-1.1-0.9-2-2-2H3 C1.9,2,1,2.9,1,4v9c0,1.1,0.9,2,2,2h18C22.1,15,23,14.1,23,13z M21,13H3V4h18V13z M20,6c-1.68,0-3.04,0.98-3.21,2.23 C16.15,7.5,14.06,5.5,10.25,5.5c-4.67,0-6.75,3-6.75,3s2.08,3,6.75,3c3.81,0,5.9-2,6.54-2.73C16.96,10.02,18.32,11,20,11V6z"/>',
		'g:kebabDining': '<path d="M17.75,7h0.75C19.88,7,21,5.88,21,4.5C21,3.12,19.88,2,18.5,2h-0.75V1h-1.5v1H15.5C14.12,2,13,3.12,13,4.5 C13,5.88,14.12,7,15.5,7h0.75v1H13v5h3.25v1H15.5c-1.38,0-2.5,1.12-2.5,2.5c0,1.38,1.12,2.5,2.5,2.5h0.75v4h1.5v-4h0.75 c1.38,0,2.5-1.12,2.5-2.5c0-1.38-1.12-2.5-2.5-2.5h-0.75v-1H21V8h-3.25V7z M15.5,5C15.22,5,15,4.78,15,4.5S15.22,4,15.5,4h3 C18.78,4,19,4.22,19,4.5S18.78,5,18.5,5H15.5z M18.5,16c0.28,0,0.5,0.22,0.5,0.5S18.78,17,18.5,17h-3c-0.28,0-0.5-0.22-0.5-0.5 s0.22-0.5,0.5-0.5H18.5z M19,10v1h-4v-1H19z M7.75,7H8.5C9.88,7,11,5.88,11,4.5C11,3.12,9.88,2,8.5,2H7.75V1h-1.5v1H5.5 C4.12,2,3,3.12,3,4.5C3,5.88,4.12,7,5.5,7h0.75v1H3v5h3.25v1H5.5C4.12,14,3,15.12,3,16.5C3,17.88,4.12,19,5.5,19h0.75v4h1.5v-4H8.5 c1.38,0,2.5-1.12,2.5-2.5c0-1.38-1.12-2.5-2.5-2.5H7.75v-1H11V8H7.75V7z M5.5,5C5.22,5,5,4.78,5,4.5S5.22,4,5.5,4h3 C8.78,4,9,4.22,9,4.5S8.78,5,8.5,5H5.5z M8.5,16C8.78,16,9,16.22,9,16.5S8.78,17,8.5,17h-3C5.22,17,5,16.78,5,16.5S5.22,16,5.5,16 H8.5z M9,10v1H5v-1H9z"/>',
		'g:eco': '<g><path d="M6.05,8.05c-2.73,2.73-2.73,7.17,0,9.9C7.42,19.32,9.21,20,11,20s3.58-0.68,4.95-2.05C19.43,14.47,20,4,20,4 S9.53,4.57,6.05,8.05z M14.54,16.54C13.59,17.48,12.34,18,11,18c-0.89,0-1.73-0.25-2.48-0.68c0.92-2.88,2.62-5.41,4.88-7.32 c-2.63,1.36-4.84,3.46-6.37,6c-1.48-1.96-1.35-4.75,0.44-6.54C9.21,7.72,14.04,6.65,17.8,6.2C17.35,9.96,16.28,14.79,14.54,16.54z"/></g>',
		'g:egg': '<g><g><path d="M12,3C8.5,3,5,9.33,5,14c0,3.87,3.13,7,7,7c3.87,0,7-3.13,7-7C19,9.33,15.5,3,12,3z M12,19c-2.76,0-5-2.24-5-5 c0-4.09,3.07-9,5-9s5,4.91,5,9C17,16.76,14.76,19,12,19z"/><path d="M13,16c-0.58,0-3-0.08-3-3c0-0.55-0.45-1-1-1s-1,0.45-1,1c0,3,1.99,5,5,5c0.55,0,1-0.45,1-1S13.55,16,13,16z"/></g></g>',
		'g:kitchen': '<path d="M8 5h2v3H8zm0 7h2v5H8zm10-9.99L6 2a2 2 0 00-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.11-.9-1.99-2-1.99zM18 20H6v-9.02h12V20zm0-11H6V4h12v5z"/>',
		'g:localCafe': '<path d="M16 5v8c0 1.1-.9 2-2 2H8c-1.1 0-2-.9-2-2V5h10m4-2H4v10c0 2.21 1.79 4 4 4h6c2.21 0 4-1.79 4-4v-3h2c1.11 0 2-.89 2-2V5c0-1.11-.89-2-2-2zm-2 5V5h2v3h-2zm2 11H2v2h18v-2z"/>',
		'g:wineBar': '<path d="M6,3l0,6c0,2.97,2.16,5.43,5,5.91V19H8v2h8v-2h-3v-4.09c2.84-0.48,5-2.94,5-5.91V3H6z M12,13c-1.86,0-3.41-1.28-3.86-3h7.72 C15.41,11.72,13.86,13,12,13z M16,8H8l0-3h8L16,8z"/>',
		'g:sportsBar': '<path d="M15,19H8l0-6.63c1.26-0.34,2.11-1.27,2.77-1.99C11.6,9.47,12.08,9,13,9l2,0V19z M10,2.02c-1.89,0-3.51,1.11-4.27,2.71 C4.15,5.26,3,6.74,3,8.5c0,1.86,1.28,3.41,3,3.86L6,21h11v-2h2c1.1,0,2-0.9,2-2v-6c0-1.1-0.9-2-2-2h-1.56C17.79,8.41,18,7.73,18,7 c0-2.21-1.79-4-4-4c-0.34,0-0.66,0.05-0.98,0.13C12.2,2.45,11.16,2.02,10,2.02L10,2.02z M7,10.5c-1.1,0-2-0.9-2-2 c0-0.85,0.55-1.6,1.37-1.88l0.8-0.27l0.36-0.76C8,4.62,8.94,4.02,10,4.02c0.79,0,1.39,0.35,1.74,0.65l0.78,0.65 c0,0,0.64-0.32,1.47-0.32c1.1,0,2,0.9,2,2c0,0-3,0-3,0C9.67,7,9.15,10.5,7,10.5C7,10.5,7,10.5,7,10.5L7,10.5z M17,17v-6h2v6H17 L17,17z"/>',
		'g:localDrink': '<path d="M3 2l2.01 18.23C5.13 21.23 5.97 22 7 22h10c1.03 0 1.87-.77 1.99-1.77L21 2H3zm14 18l-10 .01L5.89 10H18.1L17 20zm1.33-12H5.67l-.44-4h13.53l-.43 4zM12 19c1.66 0 3-1.34 3-3 0-2-3-5.4-3-5.4S9 14 9 16c0 1.66 1.34 3 3 3zm0-5.09c.59.91 1 1.73 1 2.09 0 .55-.45 1-1 1s-1-.45-1-1c0-.37.41-1.19 1-2.09z"/>',
		'g:cookie': '<g><g><circle cx="10.5" cy="8.5" r="1.5"/><circle cx="8.5" cy="13.5" r="1.5"/><circle cx="15" cy="15" r="1"/><path d="M21.95,10.99c-1.79-0.03-3.7-1.95-2.68-4.22c-2.97,1-5.78-1.59-5.19-4.56C7.11,0.74,2,6.41,2,12c0,5.52,4.48,10,10,10 C17.89,22,22.54,16.92,21.95,10.99z M12,20c-4.41,0-8-3.59-8-8c0-3.31,2.73-8.18,8.08-8.02c0.42,2.54,2.44,4.56,4.99,4.94 c0.07,0.36,0.52,2.55,2.92,3.63C19.7,16.86,16.06,20,12,20z"/></g></g>',
		'g:bakeryDining': '<g><g><path d="M20.5,10.94c0.13-0.32,0.1-0.23,0.15-0.39c0.3-1.21-0.34-2.47-1.5-2.93l-2.01-0.8c-0.46-0.18-0.95-0.21-1.41-0.12 c-0.11-0.33-0.29-0.63-0.52-0.89C14.73,5.29,14.06,5,13.36,5h-2.71C9.94,5,9.27,5.29,8.8,5.81C8.56,6.07,8.38,6.37,8.27,6.69 C7.81,6.6,7.32,6.63,6.86,6.81l-2.01,0.8c-1.16,0.46-1.8,1.72-1.5,2.93l0.15,0.38C1.1,15.55,1,15.55,1,16.38 c0,0.91,0.46,1.74,1.24,2.22c1.42,0.88,2.49,0.14,4-0.61h11.53c1.52,0.76,1.86,1.01,2.63,1.01c1,0,2.61-0.77,2.61-2.61 C23,15.54,22.88,15.51,20.5,10.94z M20.12,16.93l-1.68-0.84l1.08-2.7l1.41,2.71C21.21,16.63,20.64,17.19,20.12,16.93z M15.09,15.99l0.62-6.9c0.03-0.33,0.37-0.54,0.68-0.42l2.01,0.8c0.22,0.09,0.34,0.31,0.31,0.54l-2.4,5.98H15.09z M7.68,15.99 l-2.4-5.98C5.25,9.78,5.37,9.56,5.59,9.47l2.01-0.8c0.31-0.12,0.65,0.08,0.68,0.42l0.62,6.9H7.68z M3.07,16.1l1.41-2.72l1.08,2.71 l-1.68,0.84C3.36,17.19,2.79,16.63,3.07,16.1z M10.15,7.54c-0.03-0.31,0.23-0.54,0.5-0.54h2.71c0.27,0,0.53,0.23,0.5,0.54 l-0.77,8.45h-2.17L10.15,7.54z"/></g></g>',
		'g:breakfastDining': '<g><g><path d="M18,3H6C3.79,3,2,4.79,2,7c0,1.48,0.81,2.75,2,3.45V19c0,1.1,0.9,2,2,2h12c1.1,0,2-0.9,2-2v-8.55c1.19-0.69,2-1.97,2-3.45 C22,4.79,20.21,3,18,3z M19,8.72L18,9.3V19H6V9.31L5.01,8.73C4.38,8.35,4,7.71,4,7c0-1.1,0.9-2,2-2h12c1.1,0,2,0.9,2,2 C20,7.71,19.62,8.36,19,8.72z"/><path d="M12.71,9.29C12.51,9.1,12.26,9,12,9s-0.51,0.1-0.71,0.29l-3,3c-0.39,0.39-0.39,1.02,0,1.41l3,3C11.49,16.9,11.74,17,12,17 s0.51-0.1,0.71-0.29l3-3c0.39-0.39,0.39-1.02,0-1.41L12.71,9.29z M12,14.58L10.41,13L12,11.41L13.59,13L12,14.58z"/></g></g>',
		'g:ramenDining': '<g><path d="M19.66,14c-0.66,1.92-2.24,3.54-4.4,4.39L14,18.89V20h-4v-1.11l-1.27-0.5c-2.16-0.85-3.74-2.47-4.4-4.39H19.66 M22,2 L4,3.99V12H2c0,3.69,2.47,6.86,6,8.25V22h8v-1.75c3.53-1.39,6-4.56,6-8.25H10.5V8H22V6.5H10.5V4.78L22,3.51V2L22,2z M8,6.5V5.06 l1-0.11V6.5H8L8,6.5z M5.5,6.5V5.34l1-0.11V6.5H5.5L5.5,6.5z M8,12V8h1v4H8L8,12z M5.5,12V8h1v4H5.5L5.5,12z"/></g>',
		'g:riceBowl': '<path d="M19.66,14c-0.66,1.92-2.24,3.54-4.4,4.39L14,18.88V20h-4v-1.12l-1.27-0.5c-2.16-0.85-3.74-2.47-4.4-4.39H19.66 M12,2 C6.48,2,2,6.48,2,12c0,3.69,2.47,6.86,6,8.25V22h8v-1.75c3.53-1.39,6-4.56,6-8.25h0C22,6.48,17.52,2,12,2L12,2z M10,12V4.26 C10.64,4.1,11.31,4,12,4s1.36,0.1,2,0.26V12H10L10,12z M16,12V5.08c2.39,1.39,4,3.96,4,6.92H16L16,12z M4,12 c0-2.95,1.61-5.53,4-6.92V12H4L4,12z"/>',
		'g:soupKitchen': '<path d="M6.4,7C6.06,7.55,6,7.97,6,8.38C6,9.15,7,11,7,12c0,0.95-0.4,1.5-0.4,1.5H5.1c0,0,0.4-0.55,0.4-1.5c0-1-1-2.85-1-3.62 C4.5,7.97,4.56,7.55,4.9,7H6.4z M11.4,7C11.06,7.55,11,7.97,11,8.38C11,9.15,12,11,12,12c0,0.95-0.4,1.5-0.4,1.5h1.5 c0,0,0.4-0.55,0.4-1.5c0-1-1-2.85-1-3.62c0-0.41,0.06-0.83,0.4-1.38H11.4z M8.15,7c-0.34,0.55-0.4,0.97-0.4,1.38 c0,0.77,1,2.63,1,3.62c0,0.95-0.4,1.5-0.4,1.5h1.5c0,0,0.4-0.55,0.4-1.5c0-1-1-2.85-1-3.62c0-0.41,0.06-0.83,0.4-1.38H8.15z M18.6,2 c-1.54,0-2.81,1.16-2.98,2.65L14.53,15H4.01c-0.6,0-1.09,0.53-1,1.13C3.53,19.46,6.39,22,9.75,22c3.48,0,6.34-2.73,6.71-6.23 l1.15-10.87C17.66,4.39,18.08,4,18.6,4c0.55,0,1,0.45,1,1c0,0.3-0.1,1.25-0.1,1.25l1.97,0.25c0,0,0.13-1.06,0.13-1.5 C21.6,3.35,20.25,2,18.6,2z M9.75,20c-1.94,0-3.67-1.23-4.43-3h8.78h0.01C13.39,18.78,11.69,20,9.75,20z"/>',
		'g:liquor': '<g><g><path d="M3,14c0,1.3,0.84,2.4,2,2.82V20H3v2h6v-2H7v-3.18C8.16,16.4,9,15.3,9,14V6H3V14z M5,8h2v3H5V8z M5,13h2v1 c0,0.55-0.45,1-1,1s-1-0.45-1-1V13z"/><path d="M20.64,8.54l-0.96-0.32C19.27,8.08,19,7.7,19,7.27V3c0-0.55-0.45-1-1-1h-3c-0.55,0-1,0.45-1,1v4.28 c0,0.43-0.27,0.81-0.68,0.95l-0.96,0.32C11.55,8.83,11,9.59,11,10.45V20c0,1.1,0.9,2,2,2h7c1.1,0,2-0.9,2-2v-9.56 C22,9.58,21.45,8.82,20.64,8.54z M16,4h1v1h-1V4z M20,20h-7v-2h7V20z M20,16h-7v-2h7V16z M20,12h-7v-1.56l0.95-0.32 C15.18,9.72,16,8.57,16,7.28V7h1v0.28c0,1.29,0.82,2.44,2.05,2.85L20,10.44V12z"/></g></g>',
		'g:foodBank': '<path d="M12,5.5l6,4.5v9H6v-9L12,5.5 M12,3L4,9v12h16V9L12,3L12,3z M11.5,9.5v3H11v-3h-1v3H9.5v-3h-1v3c0,0.83,0.67,1.5,1.5,1.5v4h1 v-4c0.83,0,1.5-0.67,1.5-1.5v-3H11.5z M13,11.5v3h1V18h1V9.5C13.9,9.5,13,10.4,13,11.5z"/>',
		'g:cake': '<path d="M12 6c1.11 0 2-.9 2-2 0-.38-.1-.73-.29-1.03L12 0l-1.71 2.97c-.19.3-.29.65-.29 1.03 0 1.1.9 2 2 2zm6 3h-5V7h-2v2H6c-1.66 0-3 1.34-3 3v9c0 .55.45 1 1 1h16c.55 0 1-.45 1-1v-9c0-1.66-1.34-3-3-3zm1 11H5v-3c.9-.01 1.76-.37 2.4-1.01l1.09-1.07 1.07 1.07c1.31 1.31 3.59 1.3 4.89 0l1.08-1.07 1.07 1.07c.64.64 1.5 1 2.4 1.01v3zm0-4.5c-.51-.01-.99-.2-1.35-.57l-2.13-2.13-2.14 2.13c-.74.74-2.03.74-2.77 0L8.48 12.8l-2.14 2.13c-.35.36-.83.56-1.34.57V12c0-.55.45-1 1-1h12c.55 0 1 .45 1 1v3.5z"/>',
		'g:localPizza': '<path d="M12 2C8.43 2 5.23 3.54 3.01 6L12 22l8.99-16C18.78 3.55 15.57 2 12 2zm0 15.92L5.51 6.36C7.32 4.85 9.62 4 12 4s4.68.85 6.49 2.36L12 17.92zM9 5.5c-.83 0-1.5.67-1.5 1.5S8.17 8.5 9 8.5s1.5-.67 1.5-1.5S9.82 5.5 9 5.5zm1.5 7.5c0 .83.67 1.5 1.5 1.5.82 0 1.5-.67 1.5-1.5s-.68-1.5-1.5-1.5-1.5.67-1.5 1.5z"/>',
		'g:dinnerDining': '<g><g><polygon points="2,19 4,21 20,21 22,19"/><path d="M3,18h16.97c0,0,0,0,0,0c0.29-3.26-2.28-6-5.48-6c-2.35,0-4.35,1.48-5.14,3.55C8.94,15.32,8.48,15.17,8,15.08V9h1.75 C10.99,9,12,7.99,12,6.75h9v-1.5h-9C12,4.01,10.99,3,9.75,3H3v1.5h1v0.75H3v1.5h1V7.5H3V9h1v7.39C3.56,16.85,3.22,17.39,3,18z M14.5,14c0.99,0,1.91,0.4,2.58,1.14c0.24,0.26,0.44,0.55,0.58,0.86h-6.32C11.92,14.79,13.15,14,14.5,14z M8,4.5h2v0.75H8V4.5z M8,6.75h2V7.5H8V6.75z M5.5,4.5h1v0.75h-1V4.5z M5.5,6.75h1V7.5h-1V6.75z M5.5,9h1v6.06c-0.35,0.06-0.68,0.17-1,0.3V9z"/></g></g>',
		'g:public': '<path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zM4 12c0-.61.08-1.21.21-1.78L8.99 15v1c0 1.1.9 2 2 2v1.93C7.06 19.43 4 16.07 4 12zm13.89 5.4c-.26-.81-1-1.4-1.9-1.4h-1v-3c0-.55-.45-1-1-1h-6v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41C17.92 5.77 20 8.65 20 12c0 2.08-.81 3.98-2.11 5.4z"/>',
		'g:yard': '<g><path d="M18,13c-3.31,0-6,2.69-6,6C15.31,19,18,16.31,18,13z M6,13c0,3.31,2.69,6,6,6C12,15.69,9.31,13,6,13z M8,11.03 c0,0.86,0.7,1.56,1.56,1.56c0.33,0,0.63-0.1,0.89-0.28l-0.01,0.12c0,0.86,0.7,1.56,1.56,1.56s1.56-0.7,1.56-1.56l-0.01-0.12 c0.25,0.17,0.56,0.28,0.89,0.28c0.86,0,1.56-0.7,1.56-1.56c0-0.62-0.37-1.16-0.89-1.41C15.63,9.38,16,8.84,16,8.22 c0-0.86-0.7-1.56-1.56-1.56c-0.33,0-0.63,0.1-0.89,0.28l0.01-0.12c0-0.86-0.7-1.56-1.56-1.56s-1.56,0.7-1.56,1.56l0.01,0.12 C10.2,6.76,9.89,6.66,9.56,6.66C8.7,6.66,8,7.36,8,8.22c0,0.62,0.37,1.16,0.89,1.41C8.37,9.87,8,10.41,8,11.03z M12,8.06 c0.86,0,1.56,0.7,1.56,1.56s-0.7,1.56-1.56,1.56s-1.56-0.7-1.56-1.56S11.14,8.06,12,8.06z M20,4v16H4V4H20 M20,2H4C2.9,2,2,2.9,2,4 v16c0,1.1,0.9,2,2,2h16c1.1,0,2-0.9,2-2V4C22,2.9,21.1,2,20,2z"/></g>',
		'g:handyman': '<g><g><g><path d="M21.67,18.17l-5.3-5.3h-0.99l-2.54,2.54v0.99l5.3,5.3c0.39,0.39,1.02,0.39,1.41,0l2.12-2.12 C22.06,19.2,22.06,18.56,21.67,18.17z M18.84,19.59l-4.24-4.24l0.71-0.71l4.24,4.24L18.84,19.59z"/></g><g><path d="M17.34,10.19l1.41-1.41l2.12,2.12c1.17-1.17,1.17-3.07,0-4.24l-3.54-3.54l-1.41,1.41V1.71L15.22,1l-3.54,3.54l0.71,0.71 h2.83l-1.41,1.41l1.06,1.06l-2.89,2.89L7.85,6.48V5.06L4.83,2.04L2,4.87l3.03,3.03h1.41l4.13,4.13l-0.85,0.85H7.6l-5.3,5.3 c-0.39,0.39-0.39,1.02,0,1.41l2.12,2.12c0.39,0.39,1.02,0.39,1.41,0l5.3-5.3v-2.12l5.15-5.15L17.34,10.19z M9.36,15.34 l-4.24,4.24l-0.71-0.71l4.24-4.24l0,0L9.36,15.34L9.36,15.34z"/></g></g></g>',
		'g:devices': '<path d="M4 6h18V4H4c-1.1 0-2 .9-2 2v11H0v3h14v-3H4V6zm19 2h-6c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h6c.55 0 1-.45 1-1V9c0-.55-.45-1-1-1zm-1 9h-4v-7h4v7z"/>',
		'g:toys': '<g display="none"></g><g><g><path d="M18.75,10.08L17.4,6.05C17,4.82,15.85,4,14.56,4H9.44C8.15,4,7,4.82,6.6,6.05L5.81,8.4L4.41,7l0.29-0.29 c0.39-0.39,0.39-1.02,0-1.41c-0.39-0.39-1.02-0.39-1.41,0l-2,2c-0.39,0.39-0.39,1.02,0,1.41c0.39,0.39,1.02,0.39,1.41,0L3,8.41 l1.79,1.79C3.18,10.72,2,12.22,2,14c0,1.49,0.83,2.78,2.05,3.47C4.27,18.9,5.51,20,7,20c1.3,0,2.4-0.84,2.82-2h4.37 c0.41,1.16,1.51,2,2.82,2c1.49,0,2.73-1.1,2.95-2.53C21.17,16.78,22,15.49,22,14C22,12.05,20.6,10.43,18.75,10.08z M13,6h1.56 c0.43,0,0.81,0.27,0.95,0.68L16.61,10H13V6z M8.49,6.68C8.63,6.27,9.01,6,9.44,6H11v4H7.41L7.39,9.98L8.49,6.68z M7,18 c-0.55,0-1-0.45-1-1s0.45-1,1-1s1,0.45,1,1S7.55,18,7,18z M17,18c-0.55,0-1-0.45-1-1s0.45-1,1-1s1,0.45,1,1S17.55,18,17,18z M19.49,15.32C18.95,14.53,18.03,14,17,14c-1.3,0-2.4,0.84-2.82,2H9.82C9.4,14.84,8.3,14,7,14c-1.03,0-1.95,0.53-2.49,1.32 C4.2,14.97,4,14.51,4,14c0-1.1,0.9-2,2-2h12c1.1,0,2,0.9,2,2C20,14.51,19.8,14.97,19.49,15.32z"/></g></g>',
		'g:celebration': '<g><g><g><path d="M2,22l14-5L7,8L2,22z M12.35,16.18L5.3,18.7l2.52-7.05L12.35,16.18z"/><path d="M14.53,12.53l5.59-5.59c0.49-0.49,1.28-0.49,1.77,0l0.59,0.59l1.06-1.06l-0.59-0.59c-1.07-1.07-2.82-1.07-3.89,0 l-5.59,5.59L14.53,12.53z"/><path d="M10.06,6.88L9.47,7.47l1.06,1.06l0.59-0.59c1.07-1.07,1.07-2.82,0-3.89l-0.59-0.59L9.47,4.53l0.59,0.59 C10.54,5.6,10.54,6.4,10.06,6.88z"/><path d="M17.06,11.88l-1.59,1.59l1.06,1.06l1.59-1.59c0.49-0.49,1.28-0.49,1.77,0l1.61,1.61l1.06-1.06l-1.61-1.61 C19.87,10.81,18.13,10.81,17.06,11.88z"/><path d="M15.06,5.88l-3.59,3.59l1.06,1.06l3.59-3.59c1.07-1.07,1.07-2.82,0-3.89l-1.59-1.59l-1.06,1.06l1.59,1.59 C15.54,4.6,15.54,5.4,15.06,5.88z"/></g></g></g>',
		'g:category': '<path d="M12 2l-5.5 9h11L12 2zm0 3.84L13.93 9h-3.87L12 5.84zM17.5 13c-2.49 0-4.5 2.01-4.5 4.5s2.01 4.5 4.5 4.5 4.5-2.01 4.5-4.5-2.01-4.5-4.5-4.5zm0 7c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5zM3 21.5h8v-8H3v8zm2-6h4v4H5v-4z"/>',
	};
	// The produce icon is Android's: a pepper emoji tinted like the icons around it
	const icon = (name, cls) => (name === 'pepper'
		? `<span class="i glyph ${cls || ''}" aria-hidden="true"></span>`
		: `<svg class="i ${cls || ''}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`);
	// A tab's icon: filled when it's the open tab, outlined otherwise
	const navIcon = (name, on) => icon(!on && ICONS[name + 'O'] ? name + 'O' : name);
	// A product group's icon, guessed from its name as Basil for Android does: the first rule
	// that matches wins, each word matched from its start ("can" is canned, not candy)
	const words = (...stems) => new RegExp(`\\b(${stems.join('|')})`, 'i');
	const GROUP_RULES = [
		[words('ice ?cream', 'gelato', 'popsicle'), 'icecream'],
		[words('frozen', 'freez'), 'acUnit'],
		[words('pets?\\b', 'dogs?\\b', 'cats?\\b', 'aquarium', 'bird ?seed', 'litter'), 'pets'],
		[words('baby', 'babies', 'infant', 'diaper', 'nappy', 'nappies', 'formula'), 'childCare'],
		[words('laundry', 'detergent'), 'localLaundryService'],
		[words('household', 'clean', 'paper goods', 'paper products', 'toilet paper', 'tissue', 'trash bags?'), 'cleaningServices'],
		[words('health', 'medic', 'pharma', 'vitamin', 'supplement', 'first aid'), 'medication'],
		[words('personal care', 'toiletr', 'hygiene', 'beauty', 'cosmetic', 'bath', 'soap', 'shampoo'), 'soap'],
		[words('seafood', 'fish', 'shellfish'), 'setMeal'],
		[words('meat', 'poultry', 'chicken', 'beef', 'pork', 'deli', 'cold cuts', 'butcher', 'charcuterie'), 'kebabDining'],
		[words('produce', 'fruit', 'veg', 'salad', 'greens', 'herbs?\\b'), 'eco'],
		[words('dairy', 'milk', 'cheese', 'yogh?urt', 'eggs?\\b', 'butter'), 'egg'],
		[words('refrigerat', 'fridge', 'chilled'), 'kitchen'],
		[words('coffee', 'tea\\b', 'teas\\b', 'espresso'), 'localCafe'],
		[words('wine', 'liquor', 'spirits', 'alcohol', 'booze'), 'wineBar'],
		[words('beer', 'cider', 'brew'), 'sportsBar'],
		[words('beverage', 'drink', 'juice', 'soda', 'pop\\b', 'water'), 'localDrink'],
		[words('snack', 'chips', 'crisps', 'cracker', 'candy', 'candies', 'sweets', 'dessert', 'cookie', 'chocolate', 'treats?\\b'), 'cookie'],
		[words('bakery', 'bread', 'bagel', 'pastr', 'buns?\\b', 'rolls?\\b', 'tortilla'), 'bakeryDining'],
		[words('breakfast', 'cereal'), 'breakfastDining'],
		[words('pasta', 'noodle', 'ramen'), 'ramenDining'],
		[words('grain', 'rice', 'oats?\\b', 'quinoa', 'beans?\\b', 'legume', 'lentil'), 'riceBowl'],
		[words('cann?(ed|s)?\\b', 'tinned', 'tins?\\b', 'jar', 'soup'), 'soupKitchen'],
		[words('condiment', 'sauce', 'spice', 'season', 'dressing', 'oils?\\b', 'vinegar'), 'liquor'],
		[words('pantry', 'dry goods', 'staples', 'flour', 'sugar'), 'foodBank'],
		[words('bak(e|ing)', 'cake'), 'cake'],
		[words('pizza'), 'localPizza'],
		[words('meal', 'prep', 'ready', 'leftover', 'prepared', 'entree', 'dinner'), 'dinnerDining'],
		[words('international', 'ethnic', 'world', 'asian', 'mexican', 'latin', 'indian'), 'public'],
		[words('garden', 'plants?\\b', 'lawn', 'outdoor'), 'yard'],
		[words('tools?\\b', 'hardware'), 'handyman'],
		[words('electronic', 'batter(y|ies)'), 'devices'],
		[words('toys?\\b', 'kids'), 'toys'],
		[words('party', 'celebrat', 'holiday', 'gift'), 'celebration'],
	];
	const groupIcon = (name) => icon('g:' + ((GROUP_RULES.find(([re]) => re.test(name || '')) || [])[1] || 'category'));

	// ---------------------------------------------------------------- Basil's mark

	// The sprig is the logo cut into leaves so each can move alone (from Basil's BasilHeader.kt):
	// where it joins the stem, its lean in the wind, how far and fast it swings, how late the gust
	// reaches it. Back to front, as the logo stacks them; the wind comes from the left.
	const LEAVES = [
		{ img: 'top-left', origin: [0.373, 0.585], lean: 6, sway: 9, cycles: 6.5, phase: 0, delay: 0 },
		{ img: 'top', origin: [0.417, 0.626], lean: 5, sway: 11, cycles: 8, phase: 1.3, delay: 0.08 },
		{ img: 'right', origin: [0.442, 0.715], lean: -1, sway: 7, cycles: 5.5, phase: 2.1, delay: 0.12 },
		{ img: 'bottom-left', origin: [0.373, 0.667], lean: -5, sway: 10, cycles: 7.2, phase: 0.7, delay: 0.03 }
	];
	const FLUTTER_MS = 3200;

	function sprig()
	{
		return `<span class="sprig" data-act="flutter" aria-hidden="true">${LEAVES.map((l) =>
			`<img src="${ASSETS}leaf/${l.img}.png" alt="" style="transform-origin:${l.origin[0] * 100}% ${l.origin[1] * 100}%">`).join('')}<img src="${ASSETS}leaf/core.png" alt=""></span>`;
	}

	const brandMark = () => `<span class="wordmark">Basil</span>${sprig()}`;

	// A tap, or a scan that worked, sets every sprig on the page fluttering
	let flutterStart = 0;
	function flutter()
	{
		if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		const running = flutterStart && performance.now() - flutterStart < FLUTTER_MS;
		flutterStart = performance.now();
		if (running) return;
		const frame = (now) =>
		{
			const t = Math.min(1, (now - flutterStart) / FLUTTER_MS);
			document.querySelectorAll('.sprig').forEach((el) =>
			{
				const imgs = el.querySelectorAll('img');
				LEAVES.forEach((l, i) =>
				{
					const local = Math.min(1, Math.max(0, (t - l.delay) / (1 - l.delay)));
					const gust = Math.sin(Math.PI * local) * (1 - local * 0.35);
					const swing = Math.sin(2 * Math.PI * l.cycles * t + l.phase);
					const z = (l.lean + l.sway * swing) * gust;
					const y = 22 * Math.sin(2 * Math.PI * l.cycles * 1.6 * t + l.phase * 2) * gust;
					imgs[i].style.transform = t < 1 ? `rotateZ(${z.toFixed(2)}deg) rotateY(${y.toFixed(2)}deg)` : '';
				});
			});
			if (t < 1) requestAnimationFrame(frame);
			else flutterStart = 0;
		};
		requestAnimationFrame(frame);
	}

	function hue(str)
	{
		let h = 0;
		for (const ch of String(str)) h = (h * 31 + ch.charCodeAt(0)) % 360;
		return h;
	}

	// Signed in with a header, pictures are fetched with it and shown as blob URLs
	const blobCache = new Map();
	function imgTag(apiPath)
	{
		if (!HEADER_AUTH) return `<img loading="lazy" alt="" src="${API + apiPath}">`;
		return `<img alt="" data-auth-src="${esc(apiPath)}">`;
	}

	function loadAuthImage(img)
	{
		const path = img.dataset.authSrc;
		img.removeAttribute('data-auth-src');
		if (!blobCache.has(path))
		{
			blobCache.set(path, fetch(API + path, { headers: authHeaders() })
				.then((r) => (r.ok ? r.blob() : Promise.reject()))
				.then((b) => URL.createObjectURL(b))
				.catch(() => null));
		}
		blobCache.get(path).then((url) => { if (url) img.src = url; else img.remove(); });
	}

	// Like loading="lazy": a picture is fetched when it comes near the screen, not all at once
	const nearScreen = 'IntersectionObserver' in window ? new IntersectionObserver((seen) =>
	{
		for (const s of seen)
		{
			if (!s.isIntersecting) continue;
			nearScreen.unobserve(s.target);
			if (s.target.dataset.authSrc) loadAuthImage(s.target);
		}
	}, { rootMargin: '600px 0px' }) : null;

	function hydrateImages(root)
	{
		if (!HEADER_AUTH) return;
		(root || document).querySelectorAll('img[data-auth-src]:not([data-watched])').forEach((img) =>
		{
			if (!nearScreen) return loadAuthImage(img);
			img.dataset.watched = '1';
			nearScreen.observe(img);
		});
	}

	function thumb(product, size, cls)
	{
		const name = product ? product.name : '?';
		const file = product && product.picture_file_name;
		const px = size || 132;
		if (file && !window.BasilMockApi)
		{
			return `<div class="thumb ${cls || ''}">${imgTag('/files/productpictures/' + b64(file) + '?force_serve_as=picture&best_fit_width=' + px + '&best_fit_height=' + px)}</div>`;
		}
		if (product && product._emoji)
		{
			return `<div class="thumb emoji ${cls || ''}">${product._emoji}</div>`;
		}
		const h = hue(name);
		const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
		return `<div class="thumb ${cls || ''}" style="background:hsl(${h} 45% 50% / .22);color:hsl(${h} 60% 78%)">${esc(initials)}</div>`;
	}

	function recipeThumb(recipe, cls)
	{
		if (recipe && recipe.picture_file_name && !window.BasilMockApi)
		{
			return `<div class="thumb ${cls || ''}">${imgTag('/files/recipepictures/' + b64(recipe.picture_file_name) + '?force_serve_as=picture&best_fit_width=240&best_fit_height=240')}</div>`;
		}
		return thumb(recipe || { name: '?' }, 120, cls);
	}

	const productPictureUrl = (file, px) => '/files/productpictures/' + b64(file) + '?force_serve_as=picture&best_fit_width=' + px + '&best_fit_height=' + px;

	// ---------------------------------------------------------------- pictures into Grocy

	// A picture shrunk so its long side is at most max px, as a JPEG
	async function shrinkImage(src, max, quality)
	{
		let bmp;
		try { bmp = await createImageBitmap(src, { imageOrientation: 'from-image' }); }
		catch (e) { bmp = await createImageBitmap(src); }
		const scale = Math.min(1, (max || 1024) / Math.max(bmp.width, bmp.height));
		const canvas = document.createElement('canvas');
		canvas.width = Math.round(bmp.width * scale);
		canvas.height = Math.round(bmp.height * scale);
		const ctx = canvas.getContext('2d');
		ctx.fillStyle = '#fff';
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
		if (bmp.close) bmp.close();
		return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The picture couldn’t be read.'))), 'image/jpeg', quality || 0.85));
	}

	// "basil-<12 hex>.jpg", picked so its base64 (Grocy's file path) has no / or +
	function newPictureName()
	{
		for (;;)
		{
			const hex = [...crypto.getRandomValues(new Uint8Array(6))].map((x) => x.toString(16).padStart(2, '0')).join('');
			const name = `basil-${hex}.jpg`;
			if (!/[/+]/.test(btoa(name))) return name;
		}
	}

	// Uploads a picture (a File, Blob or image) as the product's picture in Grocy
	// A picture from the server (a /files/... path), as a blob: e.g. a meal's, to give its leftovers
	async function fetchPicture(path)
	{
		const r = await fetch(API + path, { headers: authHeaders() });
		if (!r.ok) throw new Error(`HTTP ${r.status}`);
		return r.blob();
	}

	// An icon from ICONS drawn as a square picture, for a product that has no photo (leftovers get the takeout box)
	function iconPicture(name)
	{
		const c = document.createElement('canvas');
		c.width = c.height = 512;
		const ctx = c.getContext('2d');
		ctx.fillStyle = '#422939';
		ctx.fillRect(0, 0, 512, 512);
		const img = new Image();
		const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="300" height="300" fill="#A5D6A7">${ICONS[name] || ''}</svg>`;
		return new Promise((ok, fail) =>
		{
			img.onload = () => { ctx.drawImage(img, 106, 106, 300, 300); c.toBlob(ok, 'image/jpeg', 0.92); };
			img.onerror = fail;
			img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
		});
	}

	async function setProductPicture(productId, src)
	{
		const jpeg = await shrinkImage(src, 1024, 0.85);
		const name = newPictureName();
		await raw('PUT', '/files/productpictures/' + btoa(name), jpeg);
		await put(`/objects/products/${productId}`, { picture_file_name: name });
		const p = S.data.productsById.get(String(productId));
		if (p) p.picture_file_name = name;
		blobCache.clear();
		return name;
	}

	// Uploads a JPEG to Grocy's user files; the value an image userfield takes
	async function uploadUserfile(jpeg, title)
	{
		const name = await uploadUserfileNamed(jpeg);
		const original = (String(title || 'picture').replace(/[^A-Za-z0-9 ._-]/g, '').trim() || 'picture') + '.jpg';
		return btoa(name) + '_' + b64(original);
	}

	// Uploads a JPEG to the user files under a new name, which it resolves with (Basil Server's meal_plan.picture_file_name)
	async function uploadUserfileNamed(jpeg)
	{
		const name = newPictureName();
		await raw('PUT', '/files/userfiles/' + btoa(name), jpeg);
		return name;
	}

	// Lets the user take or choose a photo; resolves with the file, or null
	function choosePhoto(capture)
	{
		return new Promise((resolve) =>
		{
			const input = document.createElement('input');
			input.type = 'file';
			input.accept = 'image/*';
			if (capture) input.capture = 'environment';
			input.addEventListener('change', () => resolve(input.files[0] || null));
			input.addEventListener('cancel', () => resolve(null));
			input.click();
		});
	}

	// Tapping a picture: Take photo, Choose picture, and Remove picture when it has one. Resolves the
	// chosen file, 'remove', or null.
	async function photoMenu(o)
	{
		const items = [
			{ label: 'Take photo', value: 'take' },
			{ label: 'Choose picture', value: 'choose' }
		].concat(o.remove ? [{ label: 'Remove picture', value: 'remove', divider: true }] : []);
		const r = await pickDialog({ title: o.title || 'Picture', items });
		if (r === 'remove') return 'remove';
		return r ? choosePhoto(r === 'take') : null;
	}

	// Full-size view of a picture; tap anywhere to close
	function viewPhoto(apiPath)
	{
		const el = document.createElement('div');
		el.className = 'photo-view';
		el.innerHTML = imgTag(apiPath.replace(/best_fit_(width|height)=\d+/g, 'best_fit_$1=1080'));
		el.addEventListener('click', () => { el.classList.remove('open'); setTimeout(() => el.remove(), 200); });
		document.body.append(el);
		hydrateImages(el);
		requestAnimationFrame(() => el.classList.add('open'));
	}

	// ---------------------------------------------------------------- labels, sounds, vibration

	const labels = () => flag('LABEL_PRINTER');
	const printEntry = (entryId) => get(`/stock/entry/${entryId}/printlabel`);
	const printProduct = (productId) => get(`/stock/products/${productId}/printlabel`);

	// Kenney's Interface Sounds (CC0), as Basil for Android plays them. Browsers that can't
	// play Ogg (Safari) get a short tone instead.
	const SOUNDS = { error: [330, 0.18, 'square'], server: [200, 0.3, 'sawtooth'], printed: [880, 0.12, 'sine'], undone: [520, 0.14, 'triangle'] };
	const soundFiles = { error: 'scan_error', server: 'scan_server_error', printed: 'scan_printed', undone: 'scan_undone' };
	let audioCtx = null;
	function sound(name)
	{
		if (!prefs.sounds || !SOUNDS[name]) return;
		const a = new Audio();
		if (a.canPlayType('audio/ogg; codecs=vorbis'))
		{
			a.src = `${ASSETS}sounds/${soundFiles[name]}.ogg`;
			a.play().catch(() => {});
			return;
		}
		try
		{
			audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
			const [freq, len, type] = SOUNDS[name];
			const osc = audioCtx.createOscillator(), gain = audioCtx.createGain();
			osc.type = type;
			osc.frequency.value = freq;
			gain.gain.setValueAtTime(0.12, audioCtx.currentTime);
			gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + len);
			osc.connect(gain).connect(audioCtx.destination);
			osc.start();
			osc.stop(audioCtx.currentTime + len);
		}
		catch (e) { /* no sound here */ }
	}

	const buzz = (pattern) => { if (prefs.vibration && navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate(pattern); };

	// ---------------------------------------------------------------- dialogs
	// Small centred dialogs that sit above sheets. Each resolves when answered.

	function dialog(html, onOpen)
	{
		return new Promise((resolve) =>
		{
			const scrim = document.createElement('div');
			scrim.className = 'dlg-scrim';
			scrim.innerHTML = `<div class="dlg" role="alertdialog" aria-modal="true">${html}</div>`;
			const box = scrim.firstChild;
			const done = (value) =>
			{
				scrim.classList.remove('open');
				setTimeout(() => scrim.remove(), 180);
				document.removeEventListener('keydown', onKey, true);
				resolve(value);
			};
			const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
			scrim.addEventListener('click', (e) =>
			{
				if (e.target === scrim) return done(null);
				const b = e.target.closest('[data-dlg]');
				if (b) { e.preventDefault(); e.stopPropagation(); done(b.dataset.dlg === 'cancel' ? null : b.dataset.dlg); }
			});
			document.addEventListener('keydown', onKey, true);
			document.body.append(scrim);
			requestAnimationFrame(() => scrim.classList.add('open'));
			if (onOpen) onOpen(box, done);
		});
	}

	// A dialog's title; [del] ("Delete barcode") adds the trash icon in its top right, as Edit product
	// has it: subtle, no words, and the dialog resolves to [act] for it (then confirm before deleting)
	function dlgTitle(title, del, act = 'delete')
	{
		return `<div class="dlg-head"><h3>${title}</h3>${del ? `<button type="button" class="icon-btn danger" data-dlg="${act}" title="${esc(del)}" aria-label="${esc(del)}">${icon('trash')}</button>` : ''}</div>`;
	}

	// Yes/no. Resolves true for the OK button.
	async function confirmDialog(o)
	{
		const r = await dialog(`
			${o.icon ? `<div class="dlg-icon ${o.danger ? 'danger' : ''}">${icon(o.icon)}</div>` : ''}
			<h3>${esc(o.title)}</h3>
			${o.body ? `<p>${esc(o.body)}</p>` : ''}
			${o.typeToConfirm ? `<div class="field"><label>Type <b>${esc(o.typeToConfirm)}</b> to confirm</label><input data-confirm-name autocomplete="off" autocapitalize="off" spellcheck="false"></div>` : ''}
			<div class="dlg-btns">
				<button class="btn" data-dlg="cancel">${esc(o.cancel || 'Cancel')}</button>
				<button class="btn ${o.danger ? 'danger' : 'primary'}" data-dlg="ok" ${o.typeToConfirm ? 'disabled' : ''}>${esc(o.ok || 'OK')}</button>
			</div>`, o.typeToConfirm ? (box) =>
		{
			// Exactly the name, case and all, before OK works
			const input = box.querySelector('[data-confirm-name]'), ok = box.querySelector('[data-dlg="ok"]');
			input.addEventListener('input', () => { ok.disabled = input.value !== o.typeToConfirm; });
			setTimeout(() => input.focus(), 50);
		} : undefined);
		return r === 'ok';
	}

	// One choice from a list. items: [{ value, label, sub, right }]. Resolves the value or null.
	async function pickDialog(o)
	{
		const r = await dialog(`
			<h3>${esc(o.title)}</h3>
			${o.body ? `<p>${esc(o.body)}</p>` : ''}
			<div class="dlg-list">
				${o.items.map((it, i) => `${it.divider ? '<hr>' : ''}<button class="dlg-item" data-dlg="${i}"><span><b>${esc(it.label)}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</span>${it.right ? `<em>${esc(it.right)}</em>` : ''}</button>`).join('')}
			</div>
			<div class="dlg-btns"><button class="btn" data-dlg="cancel">Cancel</button></div>`);
		return r == null ? null : o.items[parseInt(r, 10)].value;
	}

	// A whole number with − and + and preset chips. Resolves the number or null.
	function numberDialog(o)
	{
		let n = o.start || 1;
		const min = o.min == null ? 1 : o.min, max = o.max || 9999;
		return dialog(`
			<h3>${esc(o.title)}</h3>
			${o.body ? `<p>${esc(o.body)}</p>` : ''}
			${o.sub ? `<p class="faint">${esc(o.sub)}</p>` : ''}
			<div class="dlg-stepper">
				<button class="step" data-n="-1" aria-label="Less">${icon('minus')}</button>
				<output>${n}</output>
				<button class="step" data-n="1" aria-label="More">${icon('plus')}</button>
			</div>
			${o.presets ? `<div class="chips center">${o.presets.map((x) => `<button class="chip" data-set="${x}">${x}</button>`).join('')}</div>` : ''}
			<div class="dlg-btns">
				<button class="btn" data-dlg="cancel">Cancel</button>
				<button class="btn primary" data-dlg="ok">${esc(o.ok || 'Save')}</button>
			</div>`, (box) =>
		{
			const out = box.querySelector('output');
			const show = () => { out.textContent = n; box.querySelectorAll('[data-set]').forEach((c) => c.classList.toggle('on', +c.dataset.set === n)); };
			show();
			box.addEventListener('click', (e) =>
			{
				const step = e.target.closest('[data-n]'), set = e.target.closest('[data-set]');
				if (step) n = Math.max(min, Math.min(max, n + parseInt(step.dataset.n, 10)));
				if (set) n = parseInt(set.dataset.set, 10);
				show();
			});
		}).then((r) => (r === 'ok' ? n : null));
	}

	// A date with day/month/year steppers and +1 day/week/month/year. Resolves YYYY-MM-DD or null.
	function dateDialog(o)
	{
		let d = o.start ? parseDay(o.start) : today();
		return dialog(`
			<h3>${esc(o.title)}</h3>
			${o.body ? `<p>${esc(o.body)}</p>` : ''}
			<div class="dlg-date">
				${['m', 'd', 'y'].map((k) => `<div><button class="step" data-k="${k}" data-n="1">${icon('chevU')}</button><output data-out="${k}"></output><button class="step" data-k="${k}" data-n="-1">${icon('chevD')}</button></div>`).join('')}
			</div>
			<div class="chips center">
				<button class="chip" data-add="d">+1 day</button><button class="chip" data-add="w">+1 week</button>
				<button class="chip" data-add="m">+1 month</button><button class="chip" data-add="y">+1 year</button>
			</div>
			${o.none ? '<button class="btn block" data-dlg="none" style="margin-top:6px">No due date</button>' : ''}
			<div class="dlg-btns">
				<button class="btn" data-dlg="cancel">Cancel</button>
				<button class="btn primary" data-dlg="ok">${esc(o.ok || 'Save')}</button>
			</div>`, (box) =>
		{
			const show = () =>
			{
				box.querySelector('[data-out="m"]').textContent = d.toLocaleDateString(C.locale, { month: 'short' });
				box.querySelector('[data-out="d"]').textContent = d.getDate();
				box.querySelector('[data-out="y"]').textContent = d.getFullYear();
			};
			const shift = (k, n) =>
			{
				const x = new Date(d);
				if (k === 'd') x.setDate(x.getDate() + n);
				if (k === 'w') x.setDate(x.getDate() + 7 * n);
				if (k === 'm') x.setMonth(x.getMonth() + n);
				if (k === 'y') x.setFullYear(x.getFullYear() + n);
				d = x;
			};
			show();
			box.addEventListener('click', (e) =>
			{
				const step = e.target.closest('[data-k]'), add = e.target.closest('[data-add]');
				if (step) shift(step.dataset.k, parseInt(step.dataset.n, 10));
				if (add) shift(add.dataset.add, 1);
				show();
			});
		}).then((r) => (r === 'ok' ? iso(d) : r === 'none' ? NEVER : null));
	}

	// ---------------------------------------------------------------- Grocycode QR

	let writerPromise = null;
	function loadScriptOnce(src)
	{
		return new Promise((resolve, reject) =>
		{
			const el = document.createElement('script');
			el.src = src;
			el.onload = resolve;
			el.onerror = () => reject(new Error('Part of Basil couldn’t load.'));
			document.head.append(el);
		});
	}

	// An SVG QR code of text, drawn in the browser by zxing-wasm's writer
	async function qrSvg(text)
	{
		if (!writerPromise)
		{
			writerPromise = (async () =>
			{
				// The writer's script names itself ZXingWASM, like the reader's: keep both
				await (B.readerLoading || Promise.resolve()).catch(() => {});
				const reader = window.ZXingWASM;
				await loadScriptOnce(ASSETS + 'zxing-3.1.9/zxing-writer.js');
				const writer = window.ZXingWASM;
				if (reader) window.ZXingWASM = reader;
				await writer.prepareZXingModule({
					overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? ASSETS + 'zxing-3.1.9/' + path : prefix + path) },
					fireImmediately: true
				});
				return writer;
			})();
			writerPromise.catch(() => { writerPromise = null; });
		}
		const w = await writerPromise;
		const r = await w.writeBarcode(text, { format: 'QRCode', scale: 6, withQuietZones: true });
		if (r.error) throw new Error(r.error);
		// The writer gives a fixed width and height and no viewBox, so CSS could size the box but not the
		// drawing, and a bigger code (a long API key) was cut off on the right and bottom. A viewBox lets
		// it scale to whatever box it's in.
		return r.svg.replace(/^[\s\S]*?(<svg\b)/, '$1').replace(/<svg\b([^>]*?)\swidth="(\d+(?:\.\d+)?)"\s+height="(\d+(?:\.\d+)?)"/,
			(m, before, wd, ht) => `<svg${before} viewBox="0 0 ${wd} ${ht}" preserveAspectRatio="xMidYMid meet"`);
	}

	// Dates are handled as local calendar days (YYYY-MM-DD)
	const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	const parseDay = (s) => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
	const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
	const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
	const daysUntil = (s) => Math.round((parseDay(s) - today()) / 86400000);
	const fmtDay = (d, opts) => d.toLocaleDateString(C.locale, opts || { month: 'short', day: 'numeric' });

	// ---------------------------------------------------------------- state

	const S = {
		route: 'stock',
		loaded: false,
		data: {
			products: [], productsById: new Map(), stock: [], stockById: new Map(), locations: [], groups: [], qus: [], conversions: [], stores: [],
			entries: [], entriesByProduct: new Map(), barcodes: [], barcodesByProduct: new Map(),
			rows: [], rowsById: new Map(), missing: [], missingById: new Map(),
			lists: [], shopping: [], mealplan: [], recipes: [], sections: [], fulfillment: []
		},
		userfields: new Set(),
		ui: {
			q: '', loc: 'all', showAll: false, onlyLow: false, onlyDue: false, group: 'all',
			listId: 1, lowOpen: false, dueOpen: false,
			weekOffset: 0,
			scanMode: 'purchase', scans: []
		},
		// 'system' (the default) follows the device's light or dark setting as it changes; 'light' or 'dark' fixes it
		themePref: ['light', 'dark'].includes(localStorage.getItem('basil.theme')) ? localStorage.getItem('basil.theme') : 'system',
		theme: 'dark'
	};
	const lightQuery = matchMedia('(prefers-color-scheme: light)');
	const applyTheme = () =>
	{
		S.theme = S.themePref === 'light' || S.themePref === 'dark' ? S.themePref : lightQuery.matches ? 'light' : 'dark';
		document.documentElement.dataset.theme = S.theme;
	};
	applyTheme();
	lightQuery.addEventListener('change', () => { if (S.themePref === 'system') applyTheme(); });

	const THEMES = {
		system: { label: 'System', sub: 'Light or dark, as this device is set' },
		light: { label: 'Light' },
		dark: { label: 'Dark' }
	};

	const loc = (id) => S.data.locations.find((l) => l.id == id);
	const grp = (id) => S.data.groups.find((g) => g.id == id);
	const qu = (id) => S.data.qus.find((q) => q.id == id);

	function quName(quId, amount)
	{
		const q = qu(quId);
		if (!q) return '';
		return amount == 1 ? q.name : (q.name_plural || q.name);
	}

	const amountText = (amount, quId) => `${nf.format(amount)} ${quName(quId, amount)}`.trim();

	// ---------------------------------------------------------------- Grocy userfields
	// Grocy lists rows with their userfields; a checkbox is ticked as "1", true or similar.

	const truthy = (v) => v === true || (typeof v === 'number' && v !== 0) || /^(1|1\.0|true|yes|on)$/i.test(String(v == null ? '' : v).trim());
	const ufv = (row, name) => (row && row.userfields ? row.userfields[name] : undefined);
	// Leftover and Do Not Buy (product_flags), and Parent Product and Bulk (product_fields), are product
	// columns on Basil Server (its products carry them) and userfields on grocy. Brand is a column on
	// Basil Server only.
	const FLAG_COLUMNS = ['leftover', 'do_not_buy'];
	const FIELD_COLUMNS = ['parent_product', 'bulk'];
	// A meal plan entry's Instructions, AI Generated and Picture (meal_fields): columns on Basil Server, userfields on grocy
	const MEAL_COLUMNS = { instructions: 'instructions', ai_generated: 'ai_generated', picture: 'picture_file_name' };
	const flagged = (row, name) => (row && (FLAG_COLUMNS.includes(name) || FIELD_COLUMNS.includes(name) || name === 'ai_generated') && name in row ? truthy(row[name]) : truthy(ufv(row, name)));
	// Where a product is grouped in lists: a leftover goes under Leftovers whatever its product group says,
	// then its product group, else Ungrouped. Keys are a group's id as a string, LEFTOVERS or UNGROUPED
	const LEFTOVERS = 'leftovers', UNGROUPED = 'none';
	const groupKey = (p) => (flagged(p, 'leftover') ? LEFTOVERS : p && p.product_group_id ? String(p.product_group_id) : UNGROUPED);
	const groupLabel = (key) => (key === LEFTOVERS ? 'Leftovers' : key === UNGROUPED ? 'Ungrouped' : (grp(key) || {}).name || 'Ungrouped');
	// A product group's due date rule, the same way: a column on Basil Server, a userfield on grocy
	const groupStrategy = (group) => (group && 'expiration_strategy' in group ? group.expiration_strategy : ufv(group, 'expiration_strategy')) || 'ai_estimate';
	// Basil Server's columns for what the apps kept in userfields: entity.name
	const nativeField = (entity, name) => (C.productFlags && entity === 'products' && FLAG_COLUMNS.includes(name))
		|| (C.productFields && ['products.parent_product', 'products.bulk', 'product_groups.expiration_strategy',
			'product_barcodes.auto_print_label'].includes(entity + '.' + name))
		|| (C.mealFields && entity === 'meal_plan' && name in MEAL_COLUMNS);
	async function setProductFlag(id, name, on)
	{
		if (nativeField('products', name)) return put(`/objects/products/${id}`, { [name]: on ? 1 : 0 });
		await ensureUserfields();
		return put(`/userfields/products/${id}`, { [name]: on ? '1' : '0' });
	}

	// The fields Basil for Android creates on connect, so both apps share them
	const BASIL_USERFIELDS = [
		{ entity: 'product_groups', name: 'expiration_strategy', caption: 'Expiration Strategy', type: 'preset-list', config: { presets: { not_required: 'Not Required', ai_estimate: 'AI Estimate', user_entry: 'User Entry' }, default_value: 'ai_estimate' } },
		{ entity: 'product_barcodes', name: 'auto_print_label', caption: 'Auto Print Label', type: 'checkbox' },
		{ entity: 'products', name: 'do_not_buy', caption: 'Do Not Buy', type: 'checkbox' },
		{ entity: 'products', name: 'parent_product', caption: 'Generic Product', type: 'checkbox' },
		{ entity: 'products', name: 'leftover', caption: 'Leftover', type: 'checkbox' },
		{ entity: 'meal_plan', name: 'instructions', caption: 'Instructions', type: 'text-multi-line' },
		{ entity: 'meal_plan', name: 'ai_generated', caption: 'AI Generated', type: 'checkbox' },
		{ entity: 'meal_plan', name: 'picture', caption: 'Picture', type: 'image' }
	];

	async function ensureUserfields()
	{
		try
		{
			const have = await get('/objects/userfields');
			S.userfields = new Set(have.map((f) => f.entity + '.' + f.name));
			for (const f of BASIL_USERFIELDS)
			{
				if (S.userfields.has(f.entity + '.' + f.name)) continue;
				// Basil Server has columns for these
				if (nativeField(f.entity, f.name)) continue;
				// Adding a field is setup: Manage on its module (Basil Server), so don't ask when it would be refused
				if (!can(f.entity === 'meal_plan' ? 'meal_plan' : 'stock', 'manage')) continue;
				const body = { entity: f.entity, name: f.name, caption: f.caption, type: f.type, show_as_column_in_tables: 0 };
				if (f.config) body.config = JSON.stringify(f.config);
				try
				{
					await post('/objects/userfields', body);
					S.userfields.add(f.entity + '.' + f.name);
				}
				catch (e) { /* this Grocy user can't change master data */ }
			}
		}
		catch (e) { /* older Grocy: carry on without */ }
	}

	// ---------------------------------------------------------------- loading

	async function loadStock()
	{
		// Products, units and locations are for everyone (Shopping and Recipes need them); what's in
		// stock needs Stock, so a user without it gets none rather than a refusal that stops everything
		const stockOk = can('stock', 'view');
		const [products, locations, groups, qus, stock, entries, barcodes, conversions, stores] = await Promise.all([
			get('/objects/products?query[]=active=1&order=name:asc'),
			get('/objects/locations?query[]=active=1&order=name:asc'),
			get('/objects/product_groups?query[]=active=1&order=name:asc'),
			get('/objects/quantity_units'),
			stockOk ? get('/stock') : [],
			stockOk ? get('/objects/stock') : [],
			get('/objects/product_barcodes'),
			get('/objects/quantity_unit_conversions').catch(() => []),
			get('/objects/shopping_locations?order=name:asc').catch(() => [])
		]);
		const d = S.data;
		d.products = products.sort(byName);
		d.productsById = new Map(products.map((p) => [String(p.id), p]));
		d.locations = locations.sort(byName);
		d.groups = groups.sort(byName);
		d.qus = qus;
		d.conversions = conversions;
		d.stores = stores.sort(byName);
		d.stock = stock;
		d.stockById = new Map(stock.map((s) => [String(s.product_id), s]));
		d.entries = entries;
		d.entriesByProduct = new Map();
		for (const e of entries)
		{
			const k = String(e.product_id);
			if (!d.entriesByProduct.has(k)) d.entriesByProduct.set(k, []);
			d.entriesByProduct.get(k).push(e);
		}
		d.barcodes = barcodes;
		d.barcodesByProduct = new Map();
		for (const b of barcodes)
		{
			const k = String(b.product_id);
			if (!d.barcodesByProduct.has(k)) d.barcodesByProduct.set(k, []);
			d.barcodesByProduct.get(k).push(b.barcode);
		}
		d.rows = d.products.filter((p) => !isParent(p)).map(makeRow);
		// An eaten leftover is on its way out: it's deleted, and no list shows it meanwhile
		const gone = stockOk ? cleanLeftovers(d.rows) : new Set();
		if (gone.size)
		{
			d.products = d.products.filter((p) => !gone.has(String(p.id)));
			gone.forEach((id) => d.productsById.delete(id));
			d.rows = d.rows.filter((r) => !gone.has(String(r.p.id)));
		}
		d.rowsById = new Map(d.rows.map((r) => [String(r.p.id), r]));
		// Without Stock, nothing counts as low: every product would read as empty otherwise
		d.missing = stockOk ? d.rows.filter((r) => r.low) : [];
		d.missingById = new Map(d.missing.map((r) => [String(r.p.id), r]));
	}

	// Generic parents (Basil's enrichment makes them) only gather their children's stock
	const isParent = (p) => flagged(p, 'parent_product');

	// A leftover that's been eaten has no reason to stay in Grocy: deletes them, and returns their ids
	function cleanLeftovers(rows)
	{
		const old = Date.now() - 5 * 60000;
		const gone = new Set();
		for (const r of rows)
		{
			if (r.amount > 0 || !flagged(r.p, 'leftover')) continue;
			if (r.p.row_created_timestamp && new Date(r.p.row_created_timestamp.replace(' ', 'T')).getTime() > old) continue;
			gone.add(String(r.p.id));
			del(`/objects/products/${r.p.id}`).catch(() => {});
		}
		return gone;
	}

	async function loadShop()
	{
		const [lists, items] = await Promise.all([
			get('/objects/shopping_lists'),
			get('/objects/shopping_list')
		]);
		S.data.lists = lists;
		S.data.shopping = items;
		if (!lists.some((l) => l.id == S.ui.listId) && lists.length) S.ui.listId = lists[0].id;
	}

	async function refresh(silent)
	{
		const btn = $('[data-act="refresh"]');
		if (btn) btn.classList.add('spin');
		try
		{
			// Refresh tapped: what this user may do in each module, in case an admin changed it
			// (sabourinj/Basil#12), and the household's people, read again first
			if (!silent && C.modules) C.modules = await get(modulesPath()).catch(() => C.modules);
			if (!silent) S.data.users = null;
			const jobs = [loadStock()];
			if (flag('SHOPPINGLIST')) jobs.push(loadShop());
			for (const load of B.loaders) jobs.push(load());
			// One part failing (a module this user can't open, say) doesn't keep the rest from showing
			const failed = (await Promise.allSettled(jobs)).find((r) => r.status === 'rejected');
			S.loaded = true;
			if (failed) throw failed.reason;
		}
		catch (e)
		{
			if (!silent) toast(e.message, { error: true });
		}
		finally
		{
			if (btn) btn.classList.remove('spin');
		}
		renderNav();
		renderView();
	}

	// ---------------------------------------------------------------- stock model

	// A real due date, not blank or Grocy's 2999-12-31 "never"
	const realDate = (s) => !!s && s.slice(0, 4) >= '1970' && s.slice(0, 4) < '2900';

	// How a due date reads, and how urgent it is. With a purchase date, frac is the share of
	// its shelf life that has passed, so the bar fills up over time.
	function dueInfo(due, purchased, product)
	{
		if (!realDate(due)) return null;
		const days = daysUntil(due);
		const expires = product && product.due_type == 2;
		let level = 'ok', label;
		if (days < 0)
		{
			level = 'red';
			label = expires ? `Expired ${-days}d ago` : `${-days} day${days === -1 ? '' : 's'} overdue`;
		}
		else if (days === 0)
		{
			level = 'red';
			label = expires ? 'Expires today' : 'Due today';
		}
		else
		{
			if (days <= C.dueSoonDays) level = 'warn';
			label = days === 1 ? (expires ? 'Expires tomorrow' : 'Due tomorrow') : `${expires ? 'Expires' : 'Due'} in ${days} days`;
		}
		let frac = null;
		if (realDate(purchased) && purchased.slice(0, 10) < due.slice(0, 10))
		{
			const span = (parseDay(due) - parseDay(purchased)) / 86400000;
			frac = Math.max(0.03, Math.min(1, (today() - parseDay(purchased)) / 86400000 / span));
		}
		return { days, level, label, frac, expires };
	}

	// Everything Basil shows about one product, from its stock entries
	function makeRow(p)
	{
		const ents = (S.data.entriesByProduct && S.data.entriesByProduct.get(String(p.id))) || [];
		const byLoc = new Map();
		let amount = 0, opened = 0, soonest = null;
		for (const e of ents)
		{
			const a = parseFloat(e.amount) || 0;
			amount += a;
			if (e.open == 1) opened += a;
			const k = String(e.location_id);
			if (!byLoc.has(k)) byLoc.set(k, { id: k, amount: 0, opened: 0, due: null });
			const l = byLoc.get(k);
			l.amount += a;
			if (e.open == 1) l.opened += a;
			if (realDate(e.best_before_date) && (!l.due || e.best_before_date < l.due)) l.due = e.best_before_date;
			if (realDate(e.best_before_date) && (!soonest || e.best_before_date < soonest.best_before_date)) soonest = e;
		}
		const locs = [...byLoc.values()].filter((l) => l.amount > 0).sort((a, b) => b.amount - a.amount);
		const latest = ents.reduce((m, e) => (e.purchased_date && (!m || e.purchased_date > m) ? e.purchased_date : m), null);
		const min = parseFloat(p.min_stock_amount) || 0;
		const low = min > 0 && amount <= min;
		const due = soonest ? dueInfo(soonest.best_before_date, soonest.purchased_date, p) : null;
		const locSummary = locs.length === 1 ? (loc(locs[0].id) || {}).name || ''
			: locs.length ? locs.map((l) => `${(loc(l.id) || {}).name || '?'} ${nf.format(l.amount)}`).join(' · ')
			: (loc(p.location_id) || {}).name || '';
		return {
			p, amount, opened, locs, locIds: locs.length ? locs.map((l) => l.id) : [], locSummary,
			low, min, restock: Math.max(1, Math.ceil(min - amount)), dnb: flagged(p, 'do_not_buy'),
			due, dueDate: soonest ? soonest.best_before_date : null, purchased: (soonest && soonest.purchased_date) || latest
		};
	}

	function productRows()
	{
		return S.data.rows || [];
	}

	const stripHtml = (h) => String(h || '').replace(/<[^>]*>/g, ' ');

	// Text as searches compare it: lower case, accents and apostrophes dropped, so "annie chuns" finds
	// "Annie Chun's" and "creme" finds "Crème"
	const fold = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['\u2018\u2019\u02bc`\u00b4]/g, '');

	// Every word of the search appears in the product's name, brand, group, locations, notes or barcodes
	function matchesQuery(row, q)
	{
		if (!q) return true;
		const p = row.p;
		const hay = fold([p.name, p.brand, (grp(p.product_group_id) || {}).name, row.locSummary, (loc(p.location_id) || {}).name, stripHtml(p.description),
			...((S.data.barcodesByProduct && S.data.barcodesByProduct.get(String(p.id))) || [])].join(' '));
		return fold(q).split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
	}

	// Restates a stock entry with some fields changed: Grocy replaces the whole entry
	function putEntry(e, changes)
	{
		const body = Object.assign({
			amount: parseFloat(e.amount),
			open: e.open == 1,
			best_before_date: (e.best_before_date || NEVER).slice(0, 10),
			purchased_date: e.purchased_date ? e.purchased_date.slice(0, 10) : undefined,
			price: e.price,
			location_id: e.location_id,
			shopping_location_id: e.shopping_location_id,
			note: e.note
		}, changes || {});
		Object.keys(body).forEach((k) => (body[k] == null) && delete body[k]);
		return put(`/stock/entry/${e.id}`, body);
	}

	// ---------------------------------------------------------------- shell

	let NAV = [], CLASSIC = [];
	function buildNav()
	{
	// Scanning adds and consumes, so it needs Edit on Stock; the Plan tab is the meal plan
	const scanOn = flag('STOCK') && can('stock', 'edit');
	NAV = scanOnly() && scanOn ? [{ id: 'scan', label: 'Scan', icon: 'scan', on: true }] : [
		{ id: 'scan', label: 'Scan', icon: 'scan', sub: 'Add and use up by barcode', on: scanOn },
		{ id: 'stock', label: 'Stock', icon: 'stock', sub: 'What you have', on: flag('STOCK') },
		{ id: 'plan', label: 'Plan', icon: 'utensils', sub: 'The meal plan', on: serverFlag('RECIPES') && can('meal_plan', 'view') },
		{ id: 'shop', label: 'Shop', icon: 'cart', sub: 'The shopping list', on: flag('SHOPPINGLIST') },
		{ id: 'more', label: 'More', icon: 'grid', on: true }
	].filter((n) => n.on);

	// Recipes, chores and custom entities are Basil's own pages (B.pages)
	CLASSIC = [
		{ href: '/tasks', label: 'Tasks', sub: 'To-dos', icon: 'tasks', on: flag('TASKS') },
		{ href: '/calendar', label: 'Calendar', sub: 'Everything by date', icon: 'calendar', on: flag('CALENDAR') },
		{ href: '/stockjournal', label: 'Stock journal', sub: 'Every booking', icon: 'journal', on: flag('STOCK') },
		{ href: '/products', label: 'Master data', sub: 'Products, locations, units', icon: 'db', on: true },
		{ href: '/stocksettings', label: 'Settings', sub: 'Stock, shopping, recipes', icon: 'settings', on: true },
		{ href: '/stockoverview', label: 'Open Grocy', sub: 'The full Grocy interface', icon: 'external', on: true }
	].filter((n) => n.on);
	}

	// Scan only's shell: just the Scan screen, with no tabs or menu. Not just any one-item NAV: a user
	// who has none of Scan, Stock, Plan and Shop has only More there, and still has a menu (their lists).
	const scanShell = () => NAV.length === 1 && NAV[0].id === 'scan';

	// The pages this device shows: none in Scan only
	const pageList = () => (scanOnly() ? [] : B.pages.filter((p) => !p.on || p.on()));
	const pageOf = (id) => pageList().find((p) => p.id === id);
	const onTab = (id) => S.route === id || (id === 'more' && S.route !== 'more' && !barItems().some((n) => n.id === S.route));

	// The menu: Scan, Stock, Plan, Shop and Basil's pages, in this user's order. Basil Server keeps the
	// order, so it follows them to every device (nav_order); on grocy, this browser does. The first four
	// are the tab bar's and sit above the sidebar's divider; the rest are on More and below it. Ids the
	// order doesn't name (a new custom entity, say) come last, in the default order.
	const NAV_KEY = 'basil.navOrder', BAR = 4;
	function menuItems()
	{
		const all = NAV.filter((n) => n.id !== 'more').concat(pageList().filter((p) => p.menu !== false));
		// Activity was Recently added ("recent") before 0.5.98: an order saved then keeps its place
		const order = (C.navOrder || []).map((id) => (id === 'recent' ? 'activity' : id));
		const rank = (n, i) => (order.indexOf(n.id) >= 0 ? order.indexOf(n.id) : order.length + i);
		return all.map((n, i) => [rank(n, i), n]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
	}
	const barItems = () => menuItems().slice(0, BAR);

	// The menu item Basil opens to when the address names none: this user's start screen, kept like the
	// menu's order (Basil Server's start_screen, or this browser). It's ignored when the user can't open
	// it (no access, the module off, a deleted list) and in Scan only, which always opens on Scan.
	const START_KEY = 'basil.startScreen';
	function startScreen()
	{
		const id = C.startScreen;
		if (!id || scanOnly()) return null;
		const m = /^entity\/(\d+)$/.exec(id);
		if (m && !can('entity:' + m[1], 'view')) return null;
		return menuItems().some((n) => n.id === id) ? id : null;
	}
	const moreItems = () => menuItems().slice(BAR);

	function shopBadge()
	{
		return S.data.shopping.filter((i) => i.shopping_list_id == S.ui.listId && i.done != 1).length;
	}

	function renderShell()
	{
		document.documentElement.dataset.theme = S.theme;
		document.body.classList.toggle('scan-only', scanShell());
		// While an admin acts as someone, say so on every page, with a way back
		const acting = C.actingBy ? `
			<div class="acting-bar" role="status">${icon('swap')}<span>Acting as <b>${esc(C.userName || 'another user')}</b></span>
				<button class="btn" data-act="act-stop">Stop</button></div>` : '';
		document.body.classList.toggle('acting', !!C.actingBy);
		$('#app').innerHTML = `${acting}
			<div class="shell">
				<nav class="sidenav" aria-label="Main"></nav>
				<main class="main"><div class="page" id="view"></div></main>
			</div>
			<nav class="tabbar" aria-label="Main"></nav>
			<div class="toasts" aria-live="polite"></div>`;
		renderNav();
	}

	// Three twinkling stars: meal ideas are ready (Plan), or a recipe was imported while you were elsewhere
	// (Recipes, and More while Recipes is on it)
	const NEWS_LABEL = { plan: 'meal ideas ready', recipes: 'recipe imported', more: 'news on More' };
	const newsOn = (id) => id === 'plan' ? !!S.ui.planNews : id === 'recipes' ? !!S.ui.recipeNews
		: id === 'more' && moreItems().some((n) => n.id !== 'more' && newsOn(n.id));
	const news = (id) => newsOn(id) ? `<span class="sparkles" aria-label="${NEWS_LABEL[id]}"><i></i><i></i><i></i></span>` : '';

	// ---------------------------------------------------------------- sideways rows with a mouse

	// The rows that scroll sideways (Stock's groups and filters, a product's batches...) are
	// made for a finger. With a mouse they can be dragged, and arrows at their edges show
	// there's more and step to it. The arrows sit inside the row, pinned to its edges.
	const ROWS = '.scroller, .batches';
	function fitArrows(row)
	{
		const max = row.scrollWidth - row.clientWidth;
		row.classList.toggle('more-l', max > 1 && row.scrollLeft > 1);
		row.classList.toggle('more-r', max > 1 && row.scrollLeft < max - 1);
	}
	function addArrows(row)
	{
		if (row.querySelector(':scope > .row-arrow')) return;
		const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
		row.style.setProperty('--row-gap', gap + 'px');
		row.insertAdjacentHTML('afterbegin', `<button type="button" class="row-arrow l" tabindex="-1" aria-label="Scroll left">${icon('chevL')}</button>`);
		row.insertAdjacentHTML('beforeend', `<button type="button" class="row-arrow r" tabindex="-1" aria-label="Scroll right">${icon('chevR')}</button>`);
		fitArrows(row);
	}
	const rowsIn = (root) => (root.matches && root.matches(ROWS) ? [root] : []).concat(root.querySelectorAll ? [...root.querySelectorAll(ROWS)] : []);
	if (matchMedia('(hover: hover) and (pointer: fine)').matches)
	{
		new MutationObserver((list) =>
		{
			for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1 && !n.classList.contains('row-arrow')) rowsIn(n).forEach(addArrows);
			// A row whose cards changed in place may now fit, or not
			document.querySelectorAll(ROWS).forEach(fitArrows);
		}).observe(document.body, { childList: true, subtree: true });
		document.querySelectorAll(ROWS).forEach(addArrows);
		document.addEventListener('scroll', (e) => { if (e.target.matches && e.target.matches(ROWS)) fitArrows(e.target); }, true);
		window.addEventListener('resize', () => document.querySelectorAll(ROWS).forEach(fitArrows));
	}
	document.addEventListener('click', (e) =>
	{
		const arrow = e.target.closest('.row-arrow');
		if (!arrow) return;
		e.stopPropagation();
		const row = arrow.parentElement;
		row.scrollBy({ left: (arrow.classList.contains('l') ? -1 : 1) * row.clientWidth * 0.8, behavior: 'smooth' });
	}, true);

	// Dragged with the mouse, a row scrolls; the click that ends the drag isn't a tap on a card
	let rowDrag = null;
	document.addEventListener('pointerdown', (e) =>
	{
		if (e.pointerType !== 'mouse' || e.button !== 0 || e.target.closest('.row-arrow, input, textarea')) return;
		const row = e.target.closest(ROWS);
		if (!row || row.scrollWidth <= row.clientWidth) return;
		rowDrag = { row, x: e.clientX, left: row.scrollLeft, moved: false };
	});
	document.addEventListener('pointermove', (e) =>
	{
		if (!rowDrag) return;
		const dx = e.clientX - rowDrag.x;
		if (!rowDrag.moved && Math.abs(dx) < 6) return;
		if (!rowDrag.moved) { rowDrag.moved = true; rowDrag.row.classList.add('row-dragging'); }
		rowDrag.row.scrollLeft = rowDrag.left - dx;
	});
	const endRowDrag = () =>
	{
		if (!rowDrag) return;
		const d = rowDrag;
		rowDrag = null;
		d.row.classList.remove('row-dragging');
		if (!d.moved) return;
		const eat = (e) => { e.stopPropagation(); e.preventDefault(); };
		window.addEventListener('click', eat, true);
		setTimeout(() => window.removeEventListener('click', eat, true), 80);
	};
	document.addEventListener('pointerup', endRowDrag);
	document.addEventListener('pointercancel', endRowDrag);
	document.addEventListener('dragstart', (e) => { if (e.target.closest && e.target.closest(ROWS)) e.preventDefault(); });

	function renderNav()
	{
		const badge = shopBadge();
		const side = $('.sidenav');
		const bar = $('.tabbar');
		if (!side) return;
		side.innerHTML = `
			<a class="brand" href="#/stock" aria-label="Basil">${brandMark()}</a>
			${barItems().map(sideItem).join('')}
			${moreItems().length ? `<div class="nav-sep"></div>${moreItems().map(sideItem).join('')}` : ''}
			${!C.modules || C.isAdmin ? `<button class="nav-item nav-add" data-act="entity-edit" data-id="">${icon('plus')}<span>Add a list</span></button>` : ''}
			${links() ? `<div class="nav-label">In Grocy</div>
			${CLASSIC.slice(0, -1).map((n) => `<a class="nav-item" href="${U(n.href)}">${icon(n.icon)}<span>${n.label}</span></a>`).join('')}` : ''}
			<div class="spacer"></div>
			${links() ? `<a class="nav-item" href="${U(CLASSIC[CLASSIC.length - 1].href)}">${icon('external')}<span>Open Grocy</span></a>` : ''}
			${STANDALONE ? `<button class="nav-item" data-act="set-disconnect">${icon('logout')}<span>Disconnect</span></button>` : ''}
			${LOGIN ? `<button class="nav-item" data-act="signout">${icon('logout')}<span>Sign out</span></button>` : ''}`;
		const tabs = scanShell() ? NAV : barItems().concat(NAV.filter((n) => n.id === 'more'));
		bar.style.gridTemplateColumns = `repeat(${tabs.length}, 1fr)`;
		bar.innerHTML = tabs.map((n) => `
			<a class="tab ${onTab(n.id) ? 'active' : ''}" href="#/${n.id}">
				<span class="pill ${newsOn(n.id) ? 'news' : ''}">${navIcon(n.icon, onTab(n.id))}${n.id === 'shop' && badge ? `<span class="badge">${badge}</span>` : ''}${news(n.id)}${n.count && n.count() ? `<span class="badge">${n.count()}</span>` : ''}</span>${esc(n.label)}
			</a>`).join('');
	}

	function sideItem(n)
	{
		const on = S.route === n.id, badge = n.id === 'shop' ? shopBadge() : n.count ? n.count() : 0;
		return `<a class="nav-item ${on ? 'active' : ''}" href="#/${esc(n.id)}">${navIcon(n.icon, on)}<span>${esc(n.label)}</span>${badge ? `<span class="count">${badge}</span>` : ''}${news(n.id)}</a>`;
	}

	// Tap and hold a menu item (the sidebar's, the tab bar's, or one on More) to arrange the menu
	let holdTimer = null, holdAt = null;
	document.addEventListener('pointerdown', (e) =>
	{
		const item = e.target.closest('.sidenav a.nav-item, .tabbar a.tab, .more-items a.card');
		if (!item || e.button > 0 || scanShell()) return;
		holdAt = [e.clientX, e.clientY];
		clearTimeout(holdTimer);
		holdTimer = setTimeout(() =>
		{
			holdTimer = null;
			// The click that ends the hold isn't a tap on the item
			const eat = (c) => { c.stopPropagation(); c.preventDefault(); };
			window.addEventListener('click', eat, true);
			setTimeout(() => window.removeEventListener('click', eat, true), 600);
			if (navigator.vibrate) navigator.vibrate(15);
			arrangeMenu();
		}, 550);
	});
	document.addEventListener('pointermove', (e) =>
	{
		if (holdTimer && holdAt && Math.hypot(e.clientX - holdAt[0], e.clientY - holdAt[1]) > 10) { clearTimeout(holdTimer); holdTimer = null; }
	});
	for (const ev of ['pointerup', 'pointercancel', 'scroll']) document.addEventListener(ev, () => { clearTimeout(holdTimer); holdTimer = null; }, true);
	// A long press on a phone also asks for the link's menu
	document.addEventListener('contextmenu', (e) => { if (e.target.closest('.sidenav a.nav-item, .tabbar a.tab, .more-items a.card')) e.preventDefault(); });

	async function arrangeMenu()
	{
		const items = menuItems();
		let start = startScreen();
		const homeBtn = (n) => `<button type="button" class="arr-home${n.id === start ? ' on' : ''}" aria-pressed="${n.id === start}" title="${n.id === start ? 'Opens here. Tap to stop' : 'Open Basil here'}" aria-label="Open Basil on ${esc(n.label)}">${icon(n.id === start ? 'home' : 'homeO')}</button>`;
		const row = (n) => `<div class="arr-row" data-nav="${esc(n.id)}"><span class="drag-handle" tabindex="0" aria-label="Move ${esc(n.label)}">${icon('grip')}</span>${icon(n.icon)}<span class="arr-label">${esc(n.label)}</span>${homeBtn(n)}</div>`;
		const result = await dialog(`
			<h3>Arrange the menu</h3>
			<p class="faint">Drag to reorder. The first ${BAR} are in the tab bar and above the divider; the rest are on More. Tap ${icon('homeO')} to open Basil there.${C.navSync ? ' This menu follows you to every device.' : ''}</p>
			<div class="nav-arrange">${items.map(row).join('')}</div>
			<div class="dlg-btns"><button class="btn" data-dlg="reset">Default</button><span style="flex:1"></span><button class="btn" data-dlg="cancel">Cancel</button><button class="btn primary" data-dlg="save">Save</button></div>`, (box) =>
		{
			const list = box.querySelector('.nav-arrange');
			// One start screen or none: tap another row's home to move it, the chosen one's to clear it
			box.addEventListener('click', (ev) =>
			{
				const b = ev.target.closest('.arr-home');
				if (!b) return;
				const id = b.closest('.arr-row').dataset.nav;
				start = start === id ? null : id;
				for (const r of list.children)
				{
					const n = items.find((x) => x.id === r.dataset.nav);
					r.querySelector('.arr-home').outerHTML = homeBtn(n);
				}
				list.querySelector(`.arr-row[data-nav="${CSS.escape(id)}"] .arr-home`).focus();
			});
			box.addEventListener('pointerdown', (ev) =>
			{
				const handle = ev.target.closest('.drag-handle');
				if (!handle || ev.button > 0) return;
				ev.preventDefault();
				const r = handle.closest('.arr-row');
				let lastY = ev.clientY, shift = 0;
				r.classList.add('dragging');
				const move = (m) =>
				{
					if (m.pointerId !== ev.pointerId) return;
					shift += m.clientY - lastY;
					lastY = m.clientY;
					// Past a neighbour's middle, swap with it; a quick drag can pass several at once
					for (;;)
					{
						const prev = r.previousElementSibling, next = r.nextElementSibling;
						if (shift < 0 && prev && shift < -prev.offsetHeight / 2) { shift += prev.offsetHeight; list.insertBefore(r, prev); }
						else if (shift > 0 && next && shift > next.offsetHeight / 2) { shift -= next.offsetHeight; list.insertBefore(next, r); }
						else break;
					}
					r.style.transform = `translateY(${shift}px)`;
				};
				const end = (u) =>
				{
					if (u.pointerId !== ev.pointerId) return;
					document.removeEventListener('pointermove', move);
					document.removeEventListener('pointerup', end);
					document.removeEventListener('pointercancel', end);
					r.classList.remove('dragging');
					r.style.transform = '';
				};
				document.addEventListener('pointermove', move);
				document.addEventListener('pointerup', end);
				document.addEventListener('pointercancel', end);
			});
			// The arrow keys move a row whose handle has focus
			box.addEventListener('keydown', (ev) =>
			{
				const handle = ev.target.closest('.drag-handle');
				if (!handle || (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown')) return;
				ev.preventDefault();
				const r = handle.closest('.arr-row');
				if (ev.key === 'ArrowUp' && r.previousElementSibling) list.insertBefore(r, r.previousElementSibling);
				if (ev.key === 'ArrowDown' && r.nextElementSibling) list.insertBefore(r.nextElementSibling, r);
				handle.focus();
			});
			box._order = () => [...list.children].map((r) => r.dataset.nav);
			box.dataset.arrange = '1';
			arrangeBox = box;
		});
		const box = arrangeBox;
		arrangeBox = null;
		if (result !== 'save' && result !== 'reset') return;
		if (start !== startScreen()) saveStartScreen(start);
		await saveNavOrder(result === 'reset' ? [] : box._order());
	}

	async function saveStartScreen(id)
	{
		const before = C.startScreen;
		C.startScreen = id;
		if (!C.startSync) { if (id) localStorage.setItem(START_KEY, id); else localStorage.removeItem(START_KEY); return; }
		try { await put('/basil/me/start', { screen: id }); }
		catch (e) { C.startScreen = before; toast('Couldn’t save the start screen: ' + e.message); }
	}
	let arrangeBox = null;

	async function saveNavOrder(ids)
	{
		const before = C.navOrder;
		C.navOrder = ids;
		renderNav();
		if (S.route === 'more') renderView();
		if (!C.navSync) { localStorage.setItem(NAV_KEY, JSON.stringify(ids)); return; }
		try { await put('/basil/me/nav', { items: ids }); }
		catch (e) { C.navOrder = before; renderNav(); toast('Couldn’t save the menu: ' + e.message); }
	}

	// [ico]: an icon before the title, where the title shows (a custom list's own); [beside]: buttons
	// right after the title, like a custom list's Edit fields pencil
	function topbar(title, extra, ico, beside)
	{
		return `
			<header class="topbar">
				<a class="brand" href="#/stock" aria-label="Basil">${brandMark()}</a>
				<h1 class="page-title">${ico ? icon(ico, 'title-ico') : ''}${esc(title || '')}</h1>
				${beside ? `<span class="title-beside">${beside}</span>` : ''}
				${B.offline ? B.offline.pill() : ''}
				${extra || ''}
				<button class="icon-btn" data-act="refresh" title="Refresh">${icon('refresh')}</button>
				<button class="icon-btn" data-act="settings" title="Settings">${icon('settings')}</button>
			</header>`;
	}

	function renderView()
	{
		const v = $('#view');
		if (!v) return;
		const r = S.route;
		if (!S.loaded && r !== 'more')
		{
			v.innerHTML = topbar((NAV.find((n) => n.id === r) || pageOf(r) || {}).label) + `<div class="stack">${'<div class="skeleton"></div>'.repeat(5)}</div>`;
			return;
		}
		// Drawing a view again keeps your place (sabourinj/Basil#41): a view empties itself and fills back
		// in, and a layout read in between finds the page short and scrolls it to the top. Changing
		// screens still starts at the top: route() scrolls there after this
		const y = window.scrollY;
		const typing = typingIn(v);
		(B.views[r] || (pageOf(r) || {}).view || B.views.more)(v);
		if (window.scrollY !== y) window.scrollTo(0, y);
		if (typing) keepTyping(v, typing);
	}

	// A redraw keeps the box you're typing in (sabourinj/Basil#67): a refresh in the background (another
	// device changing stock, coming back to the tab, a loader finishing) draws the view anew, which
	// replaced the search box mid-word and dropped the focus. The new box with the same id gets back the
	// focus, what was typed (a debounced box may not have saved its last keys yet) and the caret
	function typingIn(v)
	{
		const a = document.activeElement;
		if (!a || !a.id || !v.contains(a) || !/^(INPUT|TEXTAREA)$/.test(a.tagName)) return null;
		let start = null, end = null, dir;
		try { start = a.selectionStart; end = a.selectionEnd; dir = a.selectionDirection; } catch (e) { /* a number field */ }
		return { id: a.id, value: a.value, start, end, dir };
	}
	function keepTyping(v, t)
	{
		const n = document.getElementById(t.id);
		if (!n || n === document.activeElement || !v.contains(n) || !/^(INPUT|TEXTAREA)$/.test(n.tagName)) return;
		if (n.value !== t.value) n.value = t.value;
		n.focus({ preventScroll: true });
		try { if (t.start != null) n.setSelectionRange(t.start, t.end, t.dir); } catch (e) { /* a number field */ }
	}

	// ---------------------------------------------------------------- sheet & toast

	function openSheet(html)
	{
		closeSheet(true);
		const scrim = document.createElement('div');
		scrim.className = 'scrim';
		const sheet = document.createElement('div');
		sheet.className = 'sheet';
		sheet.setAttribute('role', 'dialog');
		sheet.setAttribute('aria-modal', 'true');
		sheet.innerHTML = html;
		scrim.addEventListener('click', () => closeSheet());
		swipeToClose(sheet, scrim);
		document.body.append(scrim, sheet);
		requestAnimationFrame(() => { scrim.classList.add('open'); sheet.classList.add('open'); });
		return sheet;
	}

	// A bottom sheet (on a phone) follows a finger pulled down from its top, or from anywhere once it's
	// scrolled to the top, and closes when let go far or fast enough; short of that it springs back. A mouse
	// pulls it by the grab bar. As on Android, where every sheet does this.
	const SHEET_DOCKED = matchMedia('(max-width: 699px)');
	function swipeToClose(sheet, scrim)
	{
		let g = null;
		// Whether the gesture belongs to something inside: a slider, a text box, a list scrolled down
		const inside = (t) =>
		{
			if (t.closest('input[type="range"], textarea, select, [data-no-swipe]')) return true;
			for (let el = t; el && el !== sheet; el = el.parentElement)
			{
				if (el.scrollTop > 0 && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) return true;
			}
			return false;
		};
		const start = (x, y, t, mouse) =>
		{
			if (!SHEET_DOCKED.matches || !sheet.classList.contains('open')) return;
			const top = y - sheet.getBoundingClientRect().top < 36;
			if (mouse ? !top : !top && inside(t)) return;
			g = { x, y, t: Date.now(), dy: 0, on: false, top };
		};
		const move = (x, y, e) =>
		{
			if (!g) return;
			const dx = x - g.x, dy = y - g.y;
			if (!g.on)
			{
				if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) { g = null; return; }
				if (dy < 8 || (sheet.scrollTop > 0 && !g.top)) { if (dy < -8) g = null; return; }
				g.on = true;
				g.y = y;
				sheet.style.transition = scrim.style.transition = 'none';
			}
			e.preventDefault();
			g.dy = Math.max(0, y - g.y);
			sheet.style.transform = `translateY(${g.dy}px)`;
			scrim.style.opacity = String(Math.max(0, 1 - g.dy / sheet.offsetHeight));
		};
		const end = () =>
		{
			if (!g) return;
			const { on, dy, t } = g;
			g = null;
			if (!on) return;
			sheet.style.transition = scrim.style.transition = '';
			sheet.style.transform = scrim.style.opacity = '';
			// Far enough, or a quick flick
			if (dy > Math.min(140, sheet.offsetHeight * .3) || (dy > 40 && dy / (Date.now() - t) > .5)) closeSheet();
		};
		sheet.addEventListener('touchstart', (e) => { if (e.touches.length === 1) start(e.touches[0].clientX, e.touches[0].clientY, e.target, false); else g = null; }, { passive: true });
		sheet.addEventListener('touchmove', (e) => { if (g) move(e.touches[0].clientX, e.touches[0].clientY, e); }, { passive: false });
		sheet.addEventListener('touchend', end);
		sheet.addEventListener('touchcancel', end);
		sheet.addEventListener('pointerdown', (e) =>
		{
			if (e.pointerType !== 'mouse' || e.button !== 0) return;
			start(e.clientX, e.clientY, e.target, true);
			if (!g) return;
			const mm = (ev) => move(ev.clientX, ev.clientY, ev);
			const up = () => { removeEventListener('pointermove', mm); removeEventListener('pointerup', up); end(); };
			addEventListener('pointermove', mm);
			addEventListener('pointerup', up);
		});
	}

	function closeSheet(instant)
	{
		emit('sheet-close');
		document.querySelectorAll('.scrim, .sheet').forEach((el) =>
		{
			if (instant) return el.remove();
			el.classList.remove('open');
			setTimeout(() => el.remove(), 260);
		});
	}

	function toast(msg, opts)
	{
		opts = opts || {};
		const host = $('.toasts');
		if (!host) return;
		const el = document.createElement('div');
		el.className = 'toast' + (opts.error ? ' err' : '');
		el.innerHTML = `${icon(opts.error ? 'error' : 'checkCircle')}<span>${esc(msg)}</span>${opts.action ? `<button>${esc(opts.action)}</button>` : ''}`;
		if (opts.action) el.querySelector('button').addEventListener('click', () => { el.remove(); opts.onAction(); });
		host.append(el);
		setTimeout(() => el.remove(), opts.action ? 6000 : opts.error ? 5000 : 3000);
	}

	// ---------------------------------------------------------------- events

	const actions = {
		refresh: () => refresh(),
		theme: async () =>
		{
			const v = await pickDialog({ title: 'Theme', items: Object.entries(THEMES).map(([k, t]) => ({ value: k, label: t.label, sub: t.sub, right: k === S.themePref ? '✓' : '' })) });
			if (!v) return;
			S.themePref = v;
			if (v === 'system') localStorage.removeItem('basil.theme');
			else localStorage.setItem('basil.theme', v);
			applyTheme();
			renderView();
		},
		flutter: () => flutter(),
		disconnect: async () =>
		{
			if (B.offline && !await B.offline.forget('Disconnect')) return;
			localStorage.removeItem(STORE_KEY);
			location.reload();
		},
		connect: () => connect(),
		signin: () => signIn(),
		signout: () => signOut(),
		'connect-qr': () => scanKeyQr(),
		// Basil's own X in a search box: the browser's is hidden, so there's one X, at the end
		'q-clear': (el) =>
		{
			const q = el.closest('.search').querySelector('input');
			q.value = '';
			q.dispatchEvent(new Event('input', { bubbles: true }));
			q.focus();
		}
	};

	// A search box's X shows only while there's something to clear
	document.addEventListener('input', (e) =>
	{
		const x = e.target.closest && e.target.closest('.search') && e.target.closest('.search').querySelector('.q-clear');
		if (x) x.hidden = !e.target.value;
	});

	document.addEventListener('click', (e) =>
	{
		const el = e.target.closest('[data-act]');
		if (!el || el.disabled) return;
		const fn = actions[el.dataset.act];
		if (!fn) return;
		e.preventDefault();
		const no = refusal(el);
		if (no) return toast(no);
		fn(el);
	});

	document.addEventListener('submit', (e) => e.preventDefault());

	document.addEventListener('keydown', (e) =>
	{
		if (e.key === 'Escape') closeSheet();
	});

	function route()
	{
		if (!NAV.length) return;  // not started yet
		const r = (location.hash.replace(/^#\/?/, '') || startScreen() || 'stock').split('?')[0];
		const prev = S.route;
		// Where the address names nothing this user can open: Stock, else their first menu item (a user
		// with only a custom list opens on it), else More
		S.route = NAV.some((n) => n.id === r) || pageOf(r) ? r : NAV.some((n) => n.id === 'stock') ? 'stock'
			: (scanShell() ? NAV[0] : menuItems()[0] || NAV[0]).id;
		emit('leave', prev, S.route);
		closeSheet(true);
		renderNav();
		renderView();
		emit('route', S.route, prev);
		if (S.loaded && prev !== S.route && (S.route === 'stock' || S.route === 'shop')) refresh(true);
		window.scrollTo(0, 0);
	}

	window.addEventListener('hashchange', route);

	// Refresh quietly when the tab comes back into view
	document.addEventListener('visibilitychange', () =>
	{
		// Let the camera go while Basil is out of sight, and take it back after
		emit(document.visibilityState);
		if (document.visibilityState === 'visible' && S.loaded) refresh(true);
	});

	// The brands products already have, as suggestions for a Brand field ([id] is its list attribute), the
	// most used first and each once however it's cased. As Basil for Android and iOS.
	function brandList(id)
	{
		const seen = new Map();
		for (const p of S.data.products || [])
		{
			const b = String(p.brand || '').trim();
			if (!b) continue;
			const k = b.toLowerCase();
			const had = seen.get(k);
			seen.set(k, { name: had ? had.name : b, n: (had ? had.n : 0) + 1 });
		}
		const brands = [...seen.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).map((x) => x.name);
		return `<datalist id="${id}">${brands.map((b) => `<option value="${esc(b)}">`).join('')}</datalist>`;
	}

	Object.assign(B, {
		brandList,
		C, S, ASSETS, API: () => API, PROXIED, STANDALONE, LOGIN, LINKS, links, U, flag, can, modulesPath, NEVER, api, get, post, put, del, on, emit, UNREACHABLE, unreachableStatus,
		esc, $, b64, nf, byName, debounce, icon, groupIcon, ICONS, brandMark, flutter, hue, imgTag, hydrateImages, thumb, recipeThumb,
		iso, parseDay, today, addDays, daysUntil, fmtDay, loc, grp, qu, quName, amountText,
		loadStock, loadShop, refresh, dueInfo, productRows, makeRow, matchesQuery, fold, realDate, stripHtml, putEntry, isParent,
		renderNav, renderShell, topbar, renderView, openSheet, closeSheet, toast, actions, route, restart,
		prefs, setPref, STAPLES_DEFAULT, splitStaples, loadStaples, staplesPicker, aiReady, aiAllowed, scanOnly, raw, httpError, truthy, ufv, flagged, LEFTOVERS, UNGROUPED, groupKey, groupLabel, setProductFlag, ensureUserfields,
		groupStrategy, nativeField, checkPassword,
		productPictureUrl, shrinkImage, newPictureName, setProductPicture, fetchPicture, iconPicture, uploadUserfile, uploadUserfileNamed, choosePhoto, photoMenu, viewPhoto,
		THEMES, labels, printEntry, printProduct, sound, buzz, dialog, dlgTitle, confirmDialog, pickDialog, numberDialog, dateDialog,
		loadScriptOnce, qrSvg, STORE_KEY, VERSION, HEADER_AUTH, authHeaders, classic: () => CLASSIC, pageList, pageOf, setActAs, menuItems, moreItems, arrangeMenu,
		baseApi, offlineSeed, cantReach
	});

	// ---------------------------------------------------------------- boot

	// Whether the config came from the server (reconfigure() reads it again)
	let remoteConfig = false;

	// Standalone: read what the Blade page would have injected from the API instead
	async function loadRemoteConfig()
	{
		remoteConfig = true;
		// A user to act as that is gone, or a signed-in user who is no longer an admin: be yourself
		if (ACT_AS)
		{
			try { await get('/admin/me'); }
			catch (e) { forgetActAs(); }
		}
		const [config, settings, user, info] = await Promise.all([get('/system/config'), get('/user/settings'), get('/user').catch(() => null), get('/system/info').catch(() => null)]);
		C.basilServer = !!(info && info.server && info.server.name === 'basil-server');
		// Basil Server holds a Gemini key that this user may use (grocy has no such thing)
		C.serverGemini = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('gemini'));
		// Basil Server looks unknown barcodes up when its admin has that on; grocy has its own lookup
		C.serverLookup = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('barcode_lookup'));
		// Basil Server's own product columns: brand, and the Leftover and Do Not Buy flags
		C.productBrand = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('product_brand'));
		C.productFlags = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('product_flags'));
		// ...and parent_product, bulk, product groups' expiration_strategy and barcodes' auto_print_label
		C.productFields = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('product_fields'));
		// ...and a meal plan entry's instructions, ai_generated and picture_file_name
		C.mealFields = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('meal_fields'));
		// Custom fields that a barcode is scanned into (field_scan), and that look their code up in a
		// public database to fill the entity's other fields (field_lookup)
		C.fieldScan = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('field_scan'));
		C.fieldLookup = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('field_lookup'));
		// /api/basil/attributions: the outside sources in use, credited in Settings › About › Attributions
		C.attributions = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('attributions'));
		C.fieldLog = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('field_log'));
		// The server's movies lookup uses TMDB (its admin saved a key): About credits TMDB, as its terms ask
		C.tmdb = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('tmdb'));
		// People fields: a custom field holding one or more of the household's users
		C.userFields = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('user_fields'));
		// A meal period can stop being suggested on Plan (meal_suggest); a custom list can turn its labels off (label_switch)
		C.mealSuggest = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('meal_suggest'));
		C.labelSwitch = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('label_switch'));
		// Item labels for custom entities: each item's own code (a sticker or the entity's next number), printed
		// on a label and scanned to find the item again
		C.itemLabels = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('item_labels'));
		C.codesOnCards = C.itemLabels && info.server.features.includes('codes_on_cards');
		C.actAsFeature = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('act_as'));
		// School meals from the school's menu: marked basil_school, fixed to their day, hidden per day
		C.schoolMeals = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('school_meals'));
		// Recipes' instructions as steps (/basil/recipes/{id}/steps), and meal ideas saved as recipes (POST /basil/recipes)
		C.recipeSteps = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('recipe_steps'));
		// Ingredient amounts that look like the wrong unit (2 eggs kept as 2 packs), asked about on a recipe
		C.recipeChecks = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('recipe_amount_checks'));
		C.recipeRequests = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('recipe_requests'));
		// A recipe shared as a public link that opens without a sign-in (/basil/recipes/{id}/share)
		C.recipeShare = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('recipe_share'));
		// A recipe's text-only ingredients, linked to no product (/basil/recipes/{id}/text-ingredients), and an
		// import that makes no products ("create_products": false)
		C.recipeTextIngredients = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('recipe_text_ingredients'));
		// The household's pantry staples, one list for meal ideas and recipe import in every app (/basil/pantry-staples)
		C.pantryStaples = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('pantry_staples'));
		// An imported PDF's dish photo as the recipe's picture: the server takes it from the page (/basil/recipes/{id}/picture-from-pdf)
		C.recipePdfPicture = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('recipe_pdf_picture'));
		// Share with Open Food Facts from Activity's To review: the server has an OFF account (/basil/off/products/{id})
		C.offContribute = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('off_contribute'));
		// Dashboards: figures over a period, and a custom entity's Show on Dashboards (dashboard.js)
		C.dashboards = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('dashboards'));
		// ...and Gemini's few words on a dashboard's section, when the server has a Gemini key this user may use
		C.dashboardInsights = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('dashboard_insights'));
		// A chore paused for a stretch of days: chores.paused_from and paused_until (chores.js)
		C.chorePause = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('chore_pause'));
		// Two products may share a name (grocy's names are unique): Create product only hints (scan.js)
		C.duplicateNames = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('duplicate_names'));
		// A shopping list note's product group and store (shopping_list.product_group_id and shopping_location_id)
		C.noteDetails = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('shopping_note_details'));
		// Activity's To review: new products waiting to be looked over (activity.js)
		C.productReview = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('product_review'));
		// Activity: what's happened across the household, by module (activity.js)
		C.activity = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('activity'));
		// Activity's filters by who did it and the device it came from (activity.js)
		C.activityFilters = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('activity_filters'));
		// ...as a custom list's: several at once, None, When and search (Basil Server 0.8.51)
		C.activityFilters2 = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('activity_filters_2'));
		// A purchase lowers or ticks its shopping list item on Basil Server, and undoing it puts the item back:
		// the list is only read again. On grocy nothing touches the list.
		C.purchaseSettlesList = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('purchase_settles_list'));
		// This user's level for each module and custom entity (null: everything allowed, as on grocy)
		C.accessMine = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('access_mine'));
		C.modules = C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('module_access')
			? await get(modulesPath()).catch(() => null) : null;
		// What an admin set for this user: Scan only, and whether AI is allowed at all
		const mine = C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('user_options')
			? await get('/basil/me').catch(() => null) : null;
		C.userScanOnly = !!(mine && mine.scan_only);
		// This user's menu order: Basil Server keeps it so it follows them; on grocy, this browser does
		C.navSync = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('nav_order'));
		C.navOrder = C.navSync ? ((await get('/basil/me/nav').catch(() => null)) || {}).items || []
			: readJson(NAV_KEY) || [];
		// ...and the menu item it opens on (start_screen), kept the same way
		C.startSync = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('start_screen'));
		C.startScreen = C.startSync ? ((await get('/basil/me/start').catch(() => null)) || {}).screen || null
			: localStorage.getItem(START_KEY) || null;
		C.aiAllowed = mine ? mine.ai_allowed !== false : true;
		// Who is signed in, whether they're an admin, and the address phones reach the server at
		const me = C.basilServer ? await get('/admin/me').catch(() => null) : null;
		C.isAdmin = !!(me && me.is_admin);
		C.actingBy = (me && me.acting_by) || null;
		C.publicUrl = (me && me.public_url) || '';
		C.lanAddress = (me && me.lan_address) || '';
		if (ACT_AS && !C.actingBy) forgetActAs();
		C.featureFlags = {};
		for (const k of Object.keys(config))
		{
			if (k.startsWith('FEATURE_FLAG_')) C.featureFlags['GROCY_' + k] = !!config[k];
		}
		C.currency = config.CURRENCY || C.currency;
		C.calendarFirstDayOfWeek = config.CALENDAR_FIRST_DAY_OF_WEEK != null ? String(config.CALENDAR_FIRST_DAY_OF_WEEK) : '';
		if (config.LOCALE) C.locale = String(config.LOCALE).replace('_', '-');
		C.userSettings = settings || {};
		const u = Array.isArray(user) ? user[0] : user;
		C.userName = u ? (u.display_name || u.username) : '';
		C.userLogin = u ? u.username : '';
		C.userId = u ? u.id : null;
		C.dueSoonDays = parseInt(C.userSettings.stock_due_soon_days || 5, 10);
		// How this user likes lists shown (view_prefs), kept on Basil Server like the menu
		C.viewSync = !!(C.basilServer && Array.isArray(info.server.features) && info.server.features.includes('view_prefs'));
		if (C.viewSync) await loadViews();
	}

	// The add-on can't fix its own settings from here, so say what to change in Home Assistant
	function renderProxyError(e)
	{
		document.documentElement.dataset.theme = S.theme;
		const refused = !cantReach(e) && /401|unauthor/i.test(e.message);
		$('#app').innerHTML = `
			<div style="min-height:100vh;display:grid;place-items:center;padding:20px">
				<div class="card" style="width:min(480px,100%);padding:28px">
					<div class="brand" style="margin-bottom:10px;--logo-h:36px">${brandMark()}</div>
					<p style="color:var(--danger);font-weight:700;margin:0 0 8px">${refused ? 'The server refused the API key.' : "Basil can't reach its server."}</p>
					<p class="muted" style="margin:0 0 16px">${refused
						? 'Check <b>Server API key</b> in the Basil add-on’s Configuration tab.'
						: 'Check <b>Server URL</b> in the Basil add-on’s Configuration tab. For the Grocy add-on, also check that it has a port set under <b>Network</b>.'}</p>
					<p class="faint" style="margin:0 0 16px;font-size:13px">${esc(e.message)}</p>
					<button class="btn primary block" data-act="retry">Try again</button>
				</div>
			</div>`;
	}

	function renderConnect(error)
	{
		document.documentElement.dataset.theme = S.theme;
		const askUrl = !C.apiBase;
		$('#app').innerHTML = `
			<div style="min-height:100vh;display:grid;place-items:center;padding:20px">
				<form class="card" id="connect" style="width:min(440px,100%);padding:28px">
					<div class="brand" style="margin-bottom:10px;--logo-h:36px">${brandMark()}</div>
					<p class="muted" style="margin:0 0 20px">Connect to your server. Open Basil Server’s admin page (or <i>Manage API keys</i> in Grocy), create an API key and show its QR code.</p>
					${askUrl ? `<div class="field"><label for="c-url">Server URL</label><input id="c-url" inputmode="url" autocomplete="url" placeholder="http://homeassistant.local:9192" value="${esc(C.serverUrl || '')}"></div>` : ''}
					<div class="field"><label for="c-key">API key</label><input id="c-key" autocomplete="off" spellcheck="false" value="${esc(C.apiKey || '')}"></div>
					<p class="warn-text" id="c-http" hidden>Unencrypted HTTP! Fine on your home network; use HTTPS for remote access.</p>
					${B.cameraUnavailable && !B.cameraUnavailable() ? `<button class="btn block" data-act="connect-qr" style="margin-bottom:14px">${icon('qr')}Scan the API key's QR code</button>` : ''}
					${askUrl ? `<p class="faint" style="margin:-4px 0 16px;font-size:13px">Or paste the text behind an API key's QR code (<code>URL|key</code>) into the URL field.</p>` : ''}
					${error ? `<p style="color:var(--danger);margin:0 0 14px">${esc(error)}</p>` : ''}
					<button class="btn primary block" data-act="connect">Connect</button>
					<p class="faint" style="margin:14px 0 0;font-size:13px">The key is stored in this browser only.</p>
				</form>
			</div>`;
		const url = $('#c-url');
		const warn = () => { $('#c-http').hidden = !/^http:\/\//i.test((url ? url.value : '') || location.href) || (!url && location.protocol === 'https:'); };
		if (url) url.addEventListener('input', warn);
		warn();
	}

	// ---------------------------------------------------------------- Grocy sign-in (direct port)

	let signedIn = false;

	function renderSignIn(error, username)
	{
		signedIn = false;
		document.documentElement.dataset.theme = S.theme;
		$('#app').innerHTML = `
			<div style="min-height:100vh;display:grid;place-items:center;padding:20px">
				<form class="card" id="signin" style="width:min(440px,100%);padding:28px">
					<div class="brand" style="margin-bottom:24px;--logo-h:36px">${brandMark()}</div>
					<div class="field"><label for="s-user">Username</label><input id="s-user" autocomplete="username" autocapitalize="none" spellcheck="false" value="${esc(username || '')}"></div>
					<div class="field"><label for="s-pass">Password</label><input id="s-pass" type="password" autocomplete="current-password"></div>
					<label class="switch" style="margin-bottom:14px"><input type="checkbox" id="s-stay" checked><span>Stay signed in<small>On this device, after the browser closes</small></span></label>
					${location.protocol === 'http:' ? '<p class="warn-text">Unencrypted HTTP! Fine on your home network; use HTTPS for remote access.</p>' : ''}
					${error ? `<p style="color:var(--danger);margin:0 0 14px">${esc(error)}</p>` : ''}
					<button class="btn primary block" data-act="signin">Sign in</button>
				</form>
			</div>`;
		const field = username ? $('#s-pass') : $('#s-user');
		if (field) field.focus();
	}

	// A request came back 401 after signing in: the session ended (signed out elsewhere, or expired)
	function sessionEnded()
	{
		if (!signedIn) return;
		forgetSession();
		renderSignIn('Your session ended. Sign in again.', C.userLogin);
	}

	async function signIn()
	{
		const username = $('#s-user').value.trim();
		const password = $('#s-pass').value;
		const stay = $('#s-stay').checked;
		if (!username || !password) return renderSignIn('Enter your username and password.', username);
		const btn = $('[data-act="signin"]');
		btn.disabled = true;
		try
		{
			if (!await serverSignIn(username, password, stay)) await grocySignIn(username, password, stay);
		}
		catch (e)
		{
			return renderSignIn(cantReach(e) || e.status >= 500 ? "Basil can't reach its server. Check that it's running, and the Basil add-on's Server URL option."
				: e.message, username);
		}
		try { await loadRemoteConfig(); }
		catch (e)
		{
			forgetSession();
			return renderSignIn(e.status === 401
				? "The server accepted the password, but not the session that came with it, so Basil can't load anything. The Basil add-on's Log tab says more."
				: `Signed in, but the server refused: ${e.message}`, username);
		}
		// A fresh page, so nothing of an earlier user's stays in memory
		location.reload();
	}

	// Whether this is the signed-in user's password, before showing them a secret (a phone's API key).
	// Basil Server's sign-in checks it; the session that opens is ended again at once. False for a wrong
	// password; throws when the server can't say.
	async function checkPassword(password)
	{
		const res = await fetch(API + '/admin/login', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
			body: JSON.stringify({ username: C.userLogin, password })
		});
		if (res.status === 401) return false;
		const json = await res.json().catch(() => null);
		if (!res.ok || !json || !json.token) throw httpError(res.status, json && json.error_message);
		await fetch(API + '/admin/logout', { method: 'POST', headers: { 'BASIL-SESSION': json.token } }).catch(() => {});
		return true;
	}

	// Basil Server's sign-in, as its admin page does it: a session token to send in a header.
	// False when the server isn't Basil Server.
	async function serverSignIn(username, password, stay)
	{
		const res = await fetch(API + '/admin/login', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
			body: JSON.stringify({ username, password })
		});
		const json = await res.json().catch(() => null);
		if (res.ok && json && json.token)
		{
			SESSION = json.token;
			(stay ? localStorage : sessionStorage).setItem(SESSION_KEY, SESSION);
			return true;
		}
		// Basil Server says why; grocy has no such route
		if (res.status === 401 && json && json.error_message) throw new Error('Wrong username or password. Use a user from Basil Server’s admin page, not a Home Assistant one.');
		if (res.status >= 500) throw httpError(res.status, json && json.error_message);
		return false;
	}

	// grocy's own sign-in form, for Basil in front of grocy: it sets grocy's session cookies,
	// and the add-on turns grocy's answer into a redirect to ./?signin=ok or ./?signin=refused.
	// remember_me is newer grocy's field, stay_logged_in older grocy's.
	async function grocySignIn(username, password, stay)
	{
		const on = stay ? 'on' : 'off';
		const res = await fetch(new URL('login', location.href), {
			method: 'POST',
			credentials: 'same-origin',
			body: new URLSearchParams({ username, password, remember_me: on, stay_logged_in: on })
		});
		const verdict = new URL(res.url).searchParams.get('signin');
		if (verdict === 'refused') throw new Error('Wrong username or password. Use a grocy user (in grocy: wrench menu › Manage users), not a Home Assistant one.');
		if (verdict !== 'ok') throw httpError(res.status >= 500 ? res.status : 0, `The server's sign-in answered HTTP ${res.status}`);
	}

	async function signOut()
	{
		// What Basil saved offline was this user's
		if (B.offline && !await B.offline.forget('Sign out')) return;
		try
		{
			forgetActAs();
			if (SESSION) await fetch(API + '/admin/logout', { method: 'POST', headers: authHeaders() });
			else await fetch(new URL('logout', location.href), { credentials: 'same-origin', redirect: 'manual' });
		}
		catch (e) { /* signed out here either way */ }
		forgetSession();
		forgetActAs();
		location.reload();
	}

	// Grocy's API key QR code: "<grocy>/api|<key>"
	function parseKeyQr(text)
	{
		text = String(text || '').trim();
		if (!text) throw new Error('Empty QR code scanned.');
		const parts = text.split('|');
		if (parts.length !== 2) throw new Error('Not an API key QR code. Show one on Basil Server’s admin page (or in Grocy’s Manage API keys).');
		const [url, key] = parts.map((x) => x.trim());
		if (!key || /\s/.test(key)) throw new Error('The API key in this QR code looks invalid. Try creating a new key.');
		try { if (!/^https?:$/.test(new URL(url).protocol)) throw new Error('not http'); }
		catch (e) { throw new Error('Invalid server URL in QR code: ' + url); }
		return { url, key };
	}

	function scanKeyQr()
	{
		B.openCameraSheet((code) =>
		{
			try
			{
				const { url, key } = parseKeyQr(code);
				if ($('#c-url')) $('#c-url').value = url;
				$('#c-key').value = key;
				connect();
			}
			catch (e) { renderConnect(e.message); }
		}, { title: 'Scan the API key', hint: 'Show the API key’s QR code on Basil Server’s admin page (or in Grocy’s Manage API keys)' });
	}

	async function connect()
	{
		// Grocy's API key QR code holds "<grocy>/api|<key>", as Basil for Android reads it
		let url = $('#c-url') ? $('#c-url').value.trim() : '';
		let key = $('#c-key').value.trim();
		if (url.includes('|'))
		{
			[url, key] = url.split('|').map((x) => x.trim());
		}
		else if (key.includes('|'))
		{
			key = key.split('|').pop().trim();
		}
		C.serverUrl = url.replace(/\/api\/?$/, '').replace(/\/+$/, '');
		C.apiKey = key;
		if ((!C.apiBase && !C.serverUrl) || !C.apiKey) return renderConnect(C.apiBase ? 'Enter an API key.' : 'Enter the server URL and an API key.');
		setServer();
		try
		{
			await loadRemoteConfig();
			localStorage.setItem(STORE_KEY, JSON.stringify({ serverUrl: C.serverUrl, apiKey: C.apiKey }));
			const [info, products, locations] = await Promise.all([get('/system/info').catch(() => null), get('/objects/products').catch(() => []), get('/objects/locations').catch(() => [])]);
			await start();
			const version = C.basilServer && info && info.server ? info.server.version || '' : info && info.grocy_version ? info.grocy_version.Version : '';
			toast(`Found ${C.basilServer ? 'Basil Server' : 'Grocy'} ${version} · ${products.length} products · ${locations.length} locations`.replace('  ', ' '));
		}
		catch (e)
		{
			renderConnect(cantReach(e)
				? `Couldn't reach a server at ${C.serverUrl || API}. Check the address, that the server's port is open, and that both use http or both https.`
				: `The server answered but refused: ${e.message}. Check the API key.`);
		}
	}

	async function start()
	{
		buildNav();
		renderShell();
		await Promise.all(B.beforeStart.map((f) => Promise.resolve().then(f).catch((e) => console.error(e))));
		renderNav();
		route();
		await ensureUserfields();
		await refresh();
		// The first screen showed what was saved at once; from here reads go to the server first
		if (B.offline) B.offline.started();
	}

	// Settings that change the tabs (Scan only) rebuild the shell
	function restart()
	{
		buildNav();
		renderShell();
		route();
	}

	// Basil opened with the server's saved answers, and the server's own differ (it was updated since the last
	// visit, say): the config is read again, so what the server gained or lost shows, then everything again
	// (offline.js). Only where the config came from the server (not the Blade page)
	async function reconfigure()
	{
		if (!remoteConfig) return refresh(true);
		try { await loadRemoteConfig(); }
		catch (e) { return; }
		restart();
		await refresh(true);
	}
	B.reconfigure = reconfigure;

	new MutationObserver(() => hydrateImages()).observe(document.getElementById('app').parentNode, { childList: true, subtree: true });

	// Inside Home Assistant's panel frame, links to Grocy open in a new tab
	document.addEventListener('click', (e) =>
	{
		const a = e.target.closest('a[href]');
		if (a && window.top !== window && !a.getAttribute('href').startsWith('#'))
		{
			a.target = '_blank';
			a.rel = 'noopener';
		}
	}, true);

	function boot()
	{
		if (PROXIED)
		{
			const go = () => loadRemoteConfig().then(start, renderProxyError);
			actions.retry = go;
			go();
		}
		else if (LOGIN)
		{
			// Already signed in when the saved session (or grocy's session cookie) is still good
			loadRemoteConfig().then(() => { signedIn = true; return start(); }, (e) =>
			{
				if (e.status === 401) forgetSession();
				renderSignIn(e.status === 401 ? ''
					: cantReach(e) || e.status >= 500 ? "Basil can't reach its server. Check that it's running, and the Basil add-on's Server URL option." : `The server refused: ${e.message}`);
			});
		}
		else if (STANDALONE && !((C.serverUrl || C.apiBase) && C.apiKey))
		{
			renderConnect();
		}
		else if (STANDALONE)
		{
			loadRemoteConfig().then(start, (e) => renderConnect(`Couldn't connect: ${e.message}`));
		}
		else
		{
			start();
		}
	}

	// The area files register their views and actions as they load, after this file
	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
	else setTimeout(boot);
})();
