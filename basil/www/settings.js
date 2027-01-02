/* Basil Web: Settings (this browser's options and some of Grocy's own lists) and the More
 * tab. Loaded after app.js (the shared core, Basil). */
(function (B)
{
	'use strict';
	const { C, S, PROXIED, STANDALONE, LOGIN, links, U, get, post, put, del, esc, $, icon, groupIcon, topbar, renderView, renderNav, openSheet, closeSheet, toast, actions,
		prefs, setPref, aiReady, aiAllowed, scanOnly, loc, sound, buzz, dialog, confirmDialog, pickDialog, loadStock, ufv, qrSvg, checkPassword } = B;

	const SORTS = { smart: 'Needs attention', due: 'Due date', purchased: 'Purchase date', name: 'Name' };
	const STRATEGIES = { ai_estimate: 'AI Estimate', user_entry: 'User Entry', not_required: 'Not Required' };
	// The sections a page's gear opens on, before Show all settings. Recipes has no settings of its own,
	// so it gets the meals that Plan it offers. A page not listed shows every section rather than Scan's
	const FIRST = { scan: ['scanning'], stock: ['stock'], shop: ['shop'], plan: ['plan'], more: ['scanning'], entities: ['entities'],
		recipes: ['plan'], chores: ['chores'] };
	const firstFor = (route) => FIRST[route] || ((B.pageOf(route) || {}).entity ? ['entities'] : null);
	// Settings › About › Attributions
	// Where Basil came from first; Android's Attributions.kt keeps the same list. The outside sources whose data
	// Basil keeps (Open Food Facts, book and music databases...) come after, from Basil Server, which lists only
	// the ones in use there
	const ATTRIBUTIONS = [
		{ what: 'Basil v1', who: 'Justin Sabourin’s 2010 hobby project, where Basil began', license: '2010' },
		{ what: 'grocy', who: 'Bernd Bestel. It revitalized Basil as this advanced version', license: 'MIT', href: 'https://grocy.info' },
		{ what: 'Scan sounds', who: 'Kenney, Interface Sounds', license: 'CC0', href: 'https://kenney.nl/assets/interface-sounds' },
		{ what: 'Barcode reading', who: 'zxing-wasm', license: 'MIT', href: 'https://github.com/Sec-ant/zxing-wasm' },
		{ what: 'PLU codes', who: 'International Federation for Produce Standards', license: 'IFPS', href: 'https://www.ifpsglobal.com/' }
	];
	// When the server's movies lookup uses TMDB, its terms ask for its logo and this notice in About
	const TMDB = { what: 'Movie data', who: 'This product uses the TMDB API but is not endorsed or certified by TMDB.', license: 'TMDB',
		href: 'https://www.themoviedb.org',
		logo: 'https://www.themoviedb.org/assets/v4/logos/v2/blue_short-8e7b30f73a4020692ccca9c88bafe5dcb6f8a62a4c6bc55cd9ba82bb2cd95f6c.svg' };
	const CHORE_VIEWS = { when: 'By due date', person: 'By person', mine: 'Mine' };
	// Stock's views, the same three each custom list has. On a phone the pages leave their switch
	// out (it crowded the filter chips) and these rows are where the view is picked
	const STOCK_VIEWS = { list: 'List', grid: 'Grid', tiles: 'Tiles' };
	const STOCK_VIEW_ICONS = { list: 'viewList', grid: 'viewGrid', tiles: 'image' };

	// ---------------------------------------------------------------- the sheet

	function openSettings()
	{
		S.ui.settingsAll = !firstFor(S.route);
		S.ui.settingsQ = '';
		const sheet = openSheet('');
		sheet.classList.add('settings');
		// Search filters what's drawn, as you type; the first letter brings in every section
		sheet.addEventListener('input', (e) =>
		{
			if (e.target.id !== 'settings-q') return;
			S.ui.settingsQ = e.target.value;
			if (S.ui.settingsQ.trim() && !S.ui.settingsAll) { S.ui.settingsAll = true; draw(); }
			else filterSettings();
		});
		draw();
		if (!S.data.sections.length && B.loadPlan) B.loadPlan().then(draw).catch(() => {});
	}

	const row = (o) => `
		<button class="set-row" ${o.act ? `data-act="${o.act}"` : ''} ${o.id ? `data-id="${esc(o.id)}"` : ''}>
			${o.icon || o.iconHtml ? `<span class="ico">${o.iconHtml || icon(o.icon)}</span>` : ''}
			<span><b>${esc(o.label)}</b>${o.sub ? `<small class="${o.subCls || ''}">${esc(o.sub)}</small>` : ''}</span>
			${o.value != null ? `<em>${esc(o.value)}</em>` : ''}
			${o.toggle != null ? `<span class="toggle ${o.toggle ? 'on' : ''}"></span>` : ''}
			${o.arrows ? o.arrows : ''}
		</button>`;

	// The user's "Default location for new products" (grocy's product_presets_location_id), when it
	// names a location that still exists
	const presetLoc = () => { const id = parseInt(C.userSettings.product_presets_location_id, 10); return id > 0 ? loc(id) : null; };

	function sections()
	{
		const dl = prefs.deviceLocation;
		const dlRow = dl && !loc(dl) ? { value: 'Item defaults', sub: 'No longer on the server; using item defaults', subCls: 'red' } : { value: dl ? loc(dl).name : 'Item defaults', sub: 'Purchases go here, and consumes take from here first. Best for fixed location devices.' };
		const out = {};
		// Basil Server: a module's settings show to those who can see it, its lists (locations, shopping
		// lists, the meals of a day) to those who can set it up. On grocy everything is allowed
		const can = (module, level) => B.can(module, level);
		out.scanning = `
			<div class="section-label">Scanning</div>
			${row(Object.assign({ act: 'set-device-loc', icon: 'pin', label: 'Device location' }, dlRow))}
			<div class="set-row static"><span class="ico">${icon('timer')}</span><span><b>Scan result stays on screen</b><small>${prefs.resultSeconds ? 'You can always scan before the result clears.' : 'Until you tap X or scan something else'}</small>
				<input type="range" min="2" max="11" step="1" value="${prefs.resultSeconds || 11}" data-pref-range="resultSeconds"></span><em>${prefs.resultSeconds ? prefs.resultSeconds + ' s' : 'Forever'}</em></div>
			${row({ act: 'set-toggle', id: 'sounds', icon: 'volume', label: 'Sounds', sub: 'Errors, labels printing and undo', toggle: prefs.sounds })}
			${navigator.vibrate ? row({ act: 'set-toggle', id: 'vibration', icon: 'vibrate', label: 'Vibration', toggle: prefs.vibration }) : ''}
			${row({ act: 'set-toggle', id: 'produce', icon: 'pepper', label: 'Produce without barcodes', sub: 'A button on Scan: pick fruit and vegetables by name or the code on their sticker.', toggle: prefs.produce })}
			${C.userScanOnly ? row({ icon: 'scan', label: 'Scan only', sub: 'Set for your account by an admin on Basil Server.', toggle: true })
				: row({ act: 'set-toggle', id: 'scanOnly', icon: 'scan', label: 'Scan only', sub: 'For a dedicated scanner: just the Scan screen, with no tabs.', toggle: prefs.scanOnly })}`;
		out.stock = `
			<div class="section-label">Stock</div>
			${can('stock', 'view') ? row({ act: 'set-sort', icon: 'sort', label: 'Sort order', value: SORTS[prefs.sort] || SORTS.smart }) : ''}
			${can('stock', 'view') ? row({ act: 'set-stock-view', icon: STOCK_VIEW_ICONS[prefs.stockView] || 'viewGrid', label: 'View', value: STOCK_VIEWS[prefs.stockView] || STOCK_VIEWS.grid, sub: 'List rows, Grid cards, or Tiles with the picture first' }) : ''}
			${row({ act: 'theme', icon: S.theme === 'dark' ? 'moon' : 'sun', label: 'Theme', value: B.THEMES[S.themePref].label })}
			${can('stock', 'manage') ? `<div class="set-sub">Locations</div>
			${S.data.locations.map((l) => row({ act: 'set-loc', id: l.id, icon: l.is_freezer == 1 ? 'snow' : 'pin', label: l.name, sub: l.is_freezer == 1 ? 'Freezer' : '' })).join('')}
			${row({ act: 'set-loc', id: '', icon: 'plus', label: 'Add location' })}
			${row({ act: 'set-new-loc', icon: 'pin', label: 'Default location for new products', value: (presetLoc() || {}).name || 'Automatic', sub: 'Where a new product goes when nothing chooses one. Kept on the server, for every Basil app.' })}
			<div class="set-sub">Product groups</div>
			${S.data.groups.map((g) => row({ act: 'set-group', id: g.id, iconHtml: groupIcon(g.name), label: g.name, sub: 'Due dates: ' + (STRATEGIES[B.groupStrategy(g)] || B.groupStrategy(g)) })).join('')}
			${row({ act: 'set-group', id: '', icon: 'plus', label: 'Add product group' })}
			<div class="set-sub">Quantity units</div>
			${units().map((q) => row({ act: 'set-qu', id: q.id, icon: 'box', label: q.name, sub: q.name_plural && q.name_plural !== q.name ? 'Plural: ' + q.name_plural : '' })).join('')}
			${row({ act: 'set-qu', id: '', icon: 'plus', label: 'Add unit' })}
			<div class="set-sub">Unit conversions</div>
			${S.data.conversions.filter((c) => !c.product_id).map((c) => row({ act: 'set-conv', id: c.id, icon: 'swap', label: convText(c), sub: 'Every product' })).join('')}
			${S.data.conversions.filter((c) => c.product_id).length ? `<p class="faint" style="margin:2px 4px 6px">${S.data.conversions.filter((c) => c.product_id).length} more for single products are in their Edit product.</p>` : ''}
			${row({ act: 'set-conv', id: '', icon: 'plus', label: 'Add conversion', sub: 'Like 1 pack = 6 cans' })}` : ''}`;
		const shopRows = `
			${can('stock', 'view') || can('shopping_list', 'view') ? row({ act: 'set-due-soon', icon: 'timer', label: 'Due soon', value: `${C.dueSoonDays} day${C.dueSoonDays == 1 ? '' : 's'}`, sub: 'What Shop, Stock and meal ideas count as due soon. Kept on the server, for every Basil app.' }) : ''}
			${(B.flag('SHOPPINGLIST_MULTIPLE_LISTS') || S.data.lists.length > 1) && can('shopping_list', 'manage') ? `<div class="set-sub">Shopping lists</div>
			${S.data.lists.map((l) => row({ act: 'set-list', id: l.id, icon: 'cart', label: l.name })).join('')}
			${row({ act: 'set-list', id: '', icon: 'plus', label: 'Add shopping list' })}` : ''}
			${B.flag('STOCK_PRICE_TRACKING') && can('stock', 'manage') ? `<div class="set-sub">Stores</div>
			${S.data.stores.map((x) => row({ act: 'set-store', id: x.id, icon: 'takeout', label: x.name, sub: B.stripHtml(x.description || '').trim() })).join('')}
			${row({ act: 'set-store', id: '', icon: 'plus', label: 'Add store', sub: 'Where you buy things; a product can name its usual store' })}` : ''}`;
		out.shop = shopRows.trim() ? `<div class="section-label">Shop</div>${shopRows}` : '';
		const choreSoon = parseInt(C.userSettings.chores_due_soon_days || 5, 10);
		out.chores = `
			<div class="section-label">Chores</div>
			${row({ act: 'set-chores-soon', icon: 'timer', label: 'Due soon', value: `${choreSoon} day${choreSoon == 1 ? '' : 's'}`, sub: 'How far ahead Chores shows what’s coming up. Kept on the server, for every Basil app.' })}
			${row({ act: 'set-chores-view', icon: 'home', label: 'Show chores', value: CHORE_VIEWS[prefs.choresView] || CHORE_VIEWS.when, sub: 'By person and Mine need chores with someone assigned' })}`;
		// Only the lists this user can set up, and Add for an admin (any user on grocy)
		const ents = (S.data.entities || []).filter((e) => can(`entity:${e.id}`, 'manage'));
		const addEntity = !C.modules || C.isAdmin;
		// Opened from a custom list: its view first, for anyone who can see the list
		const here = /^entity\/\d+$/.test(S.route || '') ? (S.data.entities || []).find((e) => String(e.id) === S.route.split('/')[1]) : null;
		const hereView = here && STOCK_VIEWS[(prefs.entityViews || {})[here.id]] ? prefs.entityViews[here.id] : 'grid';
		out.entities = ents.length || addEntity || here ? `
			<div class="section-label">Custom entities</div>
			${here ? `<div class="set-sub">${esc(here.caption || here.name)}</div>
			${row({ act: 'set-entity-view', id: here.id, icon: STOCK_VIEW_ICONS[hereView], label: 'View', value: STOCK_VIEWS[hereView], sub: 'List rows, Grid cards, or Tiles with the picture first' })}
			${ents.length || addEntity ? '<div class="set-sub">Set up</div>' : ''}` : ''}
			${ents.map((e) => row({ act: 'entity-edit', id: e.id, icon: 'note', label: e.caption || e.name, sub: 'Change its name and fields' })).join('')}
			${addEntity ? row({ act: 'entity-edit', id: '', icon: 'plus', label: 'Add custom entity', sub: 'A list of your own, like warranties or books, with the fields you choose' }) : ''}` : '';
		const secs = S.data.sections.filter((s) => s.id != -1);
		const planManage = can('meal_plan', 'manage');
		out.plan = !B.flag('RECIPES') || !can('meal_plan', 'view') ? '' : `
			<div class="section-label">Meal planner</div>
			${!planManage ? '' : secs.map((s, i) => row({ act: 'set-section', id: s.id, icon: 'utensils', label: s.name || '(no name)', sub: [s.time_info, C.mealSuggest && !B.suggested(s) && 'Not suggested'].filter(Boolean).join(' · '),
				arrows: `<span class="arrows"><i data-act="set-section-move" data-id="${s.id}" data-n="-1" class="${i ? '' : 'off'}">${icon('chevU')}</i><i data-act="set-section-move" data-id="${s.id}" data-n="1" class="${i < secs.length - 1 ? '' : 'off'}">${icon('chevD')}</i></span>` })).join('')}
			${planManage ? row({ act: 'set-section', id: '', icon: 'plus', label: 'Add meal' }) : ''}
			${row({ act: 'set-plan-days', icon: 'calendar', label: 'Days to show', value: `${prefs.planDays || 3} day${prefs.planDays == 1 ? '' : 's'}`, sub: 'How many days Plan shows at a time' })}`;
		out.ai = !aiAllowed() ? `
			<div class="section-label">Intelligence</div>
			${row({ icon: 'sparkle', label: 'Gemini AI', sub: 'Turned off for your account by an admin on Basil Server.', toggle: false })}` : `
			<div class="section-label">Intelligence</div>
			${row({ act: 'set-ai', icon: 'sparkle', label: 'Gemini AI', sub: 'Fills in new products, estimates prices and due dates, and suggests meals', toggle: aiReady() })}
			${prefs.ai ? row({ act: 'set-model', icon: 'sparkle', label: 'Gemini model', value: prefs.geminiModel === 'gemini-flash-latest' ? 'Latest Flash (auto)' : prefs.geminiModel }) : ''}
			${prefs.geminiKey ? row({ act: 'set-ai-remove', icon: 'trash', label: 'Remove Gemini key', sub: '••••' + prefs.geminiKey.slice(-4) + (C.serverGemini ? '. Remove it to use Basil Server’s key.' : '') })
				: C.serverGemini ? '<p class="faint">Basil Server holds the Gemini key.</p>'
				: C.gemini ? '<p class="faint">The Basil add-on holds the Gemini key.</p>' : ''}`;
		out.grocy = `
			<div class="section-label">Server</div>
			${row({ icon: 'db', label: C.basilServer ? 'Basil Server' : STANDALONE ? (C.serverUrl || 'This server’s Grocy') : PROXIED || LOGIN ? 'Grocy add-on' : 'This Grocy', sub: `User: ${C.userName || '?'}${STANDALONE && C.apiKey ? ' | API key: ••••' + C.apiKey.slice(-4) : ''}` })}
			${C.basilServer && C.isAdmin && adminAddress() ? row({ act: 'open-admin', icon: 'settings', label: 'Server admin page', sub: 'Accounts, API keys, AI, product lookup, the school menu and more, in a new tab' }) : ''}
			${C.basilServer && !C.actingBy ? row({ act: 'connect-phone', icon: 'qr', label: 'Connect a phone', sub: 'A QR code that signs the Basil app in as you' }) : ''}
			${C.basilServer && !C.actingBy ? row({ act: 'my-keys', icon: 'key', label: 'Your API keys', sub: 'The phones and apps signed in as you' }) : ''}
			${canActAs() ? row({ act: C.actingBy ? 'act-stop' : 'act-as', icon: 'swap', label: C.actingBy ? 'Stop acting as ' + (C.userName || 'this user') : 'Act as…', sub: C.actingBy ? 'Back to ' + (C.actingBy.display_name || C.actingBy.username) : 'Use Basil as another user, with their access, until you stop' }) : ''}
			${STANDALONE ? row({ act: 'set-disconnect', icon: 'logout', label: 'Disconnect' }) : ''}
			${LOGIN ? row({ act: 'signout', icon: 'logout', label: 'Sign out' }) : ''}
			<div class="section-label">About</div>
			${row({ icon: 'info', label: 'Basil Web', sub: `Version ${B.VERSION}` })}
			${row({ act: 'set-attributions', icon: 'note', label: 'Attributions', sub: 'The work Basil Web is built with' })}
			<p class="credit">Developed with ❤️ in Massachusetts by Justin Sabourin</p>`;
		return out;
	}

	function draw()
	{
		const sheet = $('.sheet.settings');
		if (!sheet) return;
		const keep = sheet.scrollTop;
		const typing = document.activeElement && document.activeElement.id === 'settings-q' ? document.activeElement.selectionStart : null;
		const all = sections();
		// A section this user has nothing in (Basil Server's module access) is left out
		const own = (firstFor(S.route) || []).filter((k) => all[k]);
		const first = own.length ? own : ['scanning'];
		const order = ['scanning', 'stock', 'shop', 'plan', 'chores', 'entities', 'ai', 'grocy']
			.filter((k) => all[k] && (k !== 'chores' || B.flag('CHORES')));
		const shown = S.ui.settingsAll ? first.concat(order.filter((k) => !first.includes(k))) : first;
		sheet.innerHTML = `<div class="grab"></div><h2>Settings</h2>
			<label class="search settings-search">${icon('search')}<input id="settings-q" type="search" autocomplete="off" enterkeyhint="search" placeholder="Search settings" value="${esc(S.ui.settingsQ || '')}"><button type="button" class="icon-btn q-clear" data-act="q-clear" title="Clear" aria-label="Clear" ${S.ui.settingsQ ? '' : 'hidden'}>${icon('x')}</button></label>
			<div class="set-cols ${shown.length > 1 ? 'two' : ''}">${shown.map((k) => `<div class="set-group">${all[k]}</div>`).join('')}</div>
			<div class="empty" id="settings-none" hidden>${icon('search')}<div>No settings match.</div></div>
			${S.ui.settingsAll ? '' : `<button class="btn block" data-act="set-all" style="margin-top:16px">Show all settings</button>`}`;
		if (typing != null) { const q = $('#settings-q'); q.focus(); q.setSelectionRange(typing, typing); }
		filterSettings();
		sheet.scrollTop = keep;
	}

	// A row matches when every word is in it or in the headings it sits under, so "chores" finds the whole
	// Chores section and "store" finds the Stores rows. Headings with nothing left under them are hidden
	function filterSettings()
	{
		const sheet = $('.sheet.settings');
		if (!sheet) return;
		const words = String(S.ui.settingsQ || '').toLowerCase().split(/\s+/).filter(Boolean);
		let label = null, sub = null, any = 0;
		const heads = [];
		// Sections sit in groups (for two columns); search goes through them in order
		const flat = (els) => [...els].flatMap((el) => el.classList.contains('set-cols') || el.classList.contains('set-group') ? flat(el.children) : [el]);
		for (const el of flat(sheet.children))
		{
			if (el.classList.contains('section-label')) { label = { el, n: 0 }; sub = null; heads.push(label); continue; }
			if (el.classList.contains('set-sub')) { sub = { el, n: 0 }; heads.push(sub); continue; }
			if (el.classList.contains('set-row'))
			{
				const text = [label && label.el.textContent, sub && sub.el.textContent, el.textContent].join(' ').toLowerCase();
				// A row this user can't use stays hidden (app.js's hideRefused)
				const hit = !('refused' in el.dataset) && words.every((w) => text.includes(w));
				el.hidden = !hit;
				if (hit) { any++; if (label) label.n++; if (sub) sub.n++; }
				continue;
			}
			// Notes and other extras only show when not searching
			if (el.id !== 'settings-none' && !el.classList.contains('settings-search') && !el.classList.contains('grab') && el.tagName !== 'H2') el.hidden = words.length > 0;
		}
		for (const h of heads) h.el.hidden = words.length > 0 && !h.n;
		for (const g of sheet.querySelectorAll('.set-group')) g.hidden = words.length > 0 && ![...g.children].some((el) => !el.hidden);
		const none = $('#settings-none');
		if (none) none.hidden = !words.length || any > 0;
	}

	// ---------------------------------------------------------------- Grocy lists

	async function editLocation(id)
	{
		const l = id ? loc(id) : null;
		let freezer = l ? l.is_freezer == 1 : false;
		const r = await dialog(`
			${B.dlgTitle(l ? 'Edit location' : 'Add location', l && 'Delete location')}
			<div class="field"><label>Name</label><input data-name value="${esc(l ? l.name : '')}" maxlength="100"></div>
			<label class="switch"><input type="checkbox" data-freezer ${freezer ? 'checked' : ''}><span>Freezer<small>Stock put here uses the product's frozen shelf life</small></span></label>
			<div class="dlg-btns"><button class="btn" data-dlg="cancel">Cancel</button><button class="btn primary" data-dlg="ok">Save</button></div>`, (box) =>
		{
			box.querySelector('[data-freezer]').addEventListener('change', (e) => { freezer = e.target.checked; });
			box._name = () => box.querySelector('[data-name]').value.trim();
			setTimeout(() => box.querySelector('[data-name]').focus(), 50);
			S.ui.dlgBox = box;
		});
		const name = S.ui.dlgBox._name();
		await saveRow(r, 'locations', id, { name, is_freezer: freezer ? 1 : 0 }, name || (l && l.name), "The server won't delete a location that still holds stock or is a product's default.");
	}

	async function editGroup(id)
	{
		const g = id ? S.data.groups.find((x) => x.id == id) : null;
		let strategy = B.groupStrategy(g);
		// A column on Basil Server; on grocy, the userfield Basil makes
		const native = B.nativeField('product_groups', 'expiration_strategy');
		const hasStrategy = native || S.userfields.has('product_groups.expiration_strategy');
		const r = await dialog(`
			${B.dlgTitle(g ? 'Edit product group' : 'Add product group', g && 'Delete group')}
			<div class="field"><label>Name</label><input data-name value="${esc(g ? g.name : '')}" maxlength="100"></div>
			${hasStrategy ? `<label class="dlg-label">Due dates when scanned in</label>
			<div class="chips">${Object.entries(STRATEGIES).map(([k, v]) => `<button class="chip ${k === strategy ? 'on' : ''}" data-s="${k}">${v}</button>`).join('')}</div>
			<p class="faint">AI Estimate uses the product's shelf life (or Gemini's guess); User Entry asks each time; Not Required books without a date.</p>` : ''}
			<div class="dlg-btns"><button class="btn" data-dlg="cancel">Cancel</button><button class="btn primary" data-dlg="ok">Save</button></div>`, (box) =>
		{
			box.addEventListener('click', (e) =>
			{
				const c = e.target.closest('[data-s]');
				if (!c) return;
				strategy = c.dataset.s;
				box.querySelectorAll('[data-s]').forEach((x) => x.classList.toggle('on', x === c));
			});
			box._name = () => box.querySelector('[data-name]').value.trim();
			setTimeout(() => box.querySelector('[data-name]').focus(), 50);
			S.ui.dlgBox = box;
		});
		const name = S.ui.dlgBox._name();
		const newId = await saveRow(r, 'product_groups', id, native ? { name, expiration_strategy: strategy } : { name }, name || (g && g.name), 'Its products are left without a group.');
		if (r === 'ok' && newId && !native && hasStrategy)
		{
			await put(`/userfields/product_groups/${newId}`, { expiration_strategy: strategy }).catch(() => {});
			await loadStock().catch(() => {});
			draw();
		}
	}

	async function editSection(id)
	{
		const s = id ? S.data.sections.find((x) => x.id == id) : null;
		const r = await dialog(`
			${B.dlgTitle(s ? 'Edit meal' : 'Add meal', s && 'Delete meal')}
			<div class="field"><label>Name</label><input data-name value="${esc(s ? s.name : '')}" maxlength="100" placeholder="Dinner"></div>
			<div class="field"><label>Time</label><input data-time value="${esc(s ? s.time_info || '' : '')}" placeholder="e.g. 18:00"><small class="faint">Meal ideas and leftovers use it to know when a meal has passed</small></div>
			${C.mealSuggest ? `<label class="switch"><input type="checkbox" data-suggest ${!s || B.suggested(s) ? 'checked' : ''}><span>Suggest meals<small class="faint" style="display:block;font-weight:400">Off, Plan doesn’t offer to fill it when it’s open, as for snacks or desserts planned now and then. You can still add to it with +.</small></span></label>` : ''}
			<div class="dlg-btns"><button class="btn" data-dlg="cancel">Cancel</button><button class="btn primary" data-dlg="ok">Save</button></div>`, (box) =>
		{
			box._vals = () => ({ name: box.querySelector('[data-name]').value.trim(), time: box.querySelector('[data-time]').value.trim(), suggest: box.querySelector('[data-suggest]') ? box.querySelector('[data-suggest]').checked : null });
			setTimeout(() => box.querySelector('[data-name]').focus(), 50);
			S.ui.dlgBox = box;
		});
		const v = S.ui.dlgBox._vals();
		const body = { name: v.name, time_info: v.time || null };
		if (v.suggest != null) body.suggest = v.suggest ? 1 : 0;
		if (!s) body.sort_number = (S.data.sections.filter((x) => x.id != -1).length + 1) * 10;
		await saveRow(r, 'meal_plan_sections', id, body, v.name || (s && s.name), 'Meals planned in it lose their section.');
	}

	async function moveSection(id, n)
	{
		const secs = S.data.sections.filter((s) => s.id != -1);
		const i = secs.findIndex((s) => s.id == id);
		const j = i + n;
		if (i < 0 || j < 0 || j >= secs.length) return;
		[secs[i], secs[j]] = [secs[j], secs[i]];
		secs.forEach((s, k) => { s.sort_number = (k + 1) * 10; });
		S.data.sections = S.data.sections.filter((s) => s.id == -1).concat(secs);
		draw();
		try
		{
			for (const s of secs) await put(`/objects/meal_plan_sections/${s.id}`, { sort_number: s.sort_number });
		}
		catch (e) { toast('The server refused the change: ' + e.message, { error: true }); }
		await B.loadPlan().catch(() => {});
		draw();
		if (S.route === 'plan') renderView();
	}

	const units = () => S.data.qus.slice().sort((a, b) => a.name.localeCompare(b.name));
	const convText = (c) => `1 ${B.quName(c.from_qu_id, 1) || '?'} = ${B.nf.format(parseFloat(c.factor) || 0)} ${B.quName(c.to_qu_id, parseFloat(c.factor)) || '?'}`;
	const unitSelect = (attr, selected) => `<select ${attr}>${units().map((q) => `<option value="${q.id}" ${q.id == selected ? 'selected' : ''}>${esc(q.name)}</option>`).join('')}</select>`;
	const dlgButtons = `<div class="dlg-btns"><button class="btn" data-dlg="cancel">Cancel</button><button class="btn primary" data-dlg="ok">Save</button></div>`;

	async function editUnit(id)
	{
		const q = id ? S.data.qus.find((x) => x.id == id) : null;
		const r = await dialog(`
			${B.dlgTitle(q ? 'Edit unit' : 'Add unit', q && 'Delete unit')}
			<div class="field"><label>Name</label><input data-name value="${esc(q ? q.name : '')}" maxlength="100" placeholder="Can"></div>
			<div class="field"><label>Plural</label><input data-plural value="${esc(q ? q.name_plural || '' : '')}" maxlength="100" placeholder="Cans"></div>
			<div class="field"><label>Description</label><input data-desc value="${esc(q ? B.stripHtml(q.description || '').trim() : '')}" maxlength="200"></div>
			${dlgButtons}`, (box) =>
		{
			box._vals = () => ({ name: box.querySelector('[data-name]').value.trim(), plural: box.querySelector('[data-plural]').value.trim(), desc: box.querySelector('[data-desc]').value.trim() });
			setTimeout(() => box.querySelector('[data-name]').focus(), 50);
			S.ui.dlgBox = box;
		});
		const v = S.ui.dlgBox._vals();
		const body = { name: v.name, name_plural: v.plural || v.name };
		if (v.desc !== (q ? B.stripHtml(q.description || '').trim() : '')) body.description = v.desc;
		await saveRow(r, 'quantity_units', id, body, v.name || (q && q.name), "The server won't delete a unit a product still uses.");
	}

	// A conversion for every product, or for one (productId) when opened from its Edit product
	async function editConversion(id, productId)
	{
		const c = id ? S.data.conversions.find((x) => x.id == id) : null;
		const pid = c ? c.product_id : productId || null;
		const p = pid ? S.data.productsById.get(String(pid)) : null;
		if (!units().length) return toast('Add a quantity unit first.', { error: true });
		const r = await dialog(`
			${B.dlgTitle(c ? 'Edit conversion' : 'Add conversion', c && 'Delete conversion')}
			<p class="faint" style="margin-top:-4px">${p ? 'Only for ' + esc(p.name) : 'For every product that uses these units'}</p>
			<div class="field"><label>1 of this unit</label>${unitSelect('data-from', c ? c.from_qu_id : p ? p.qu_id_purchase || p.qu_id_stock : '')}</div>
			<div class="field"><label>is this many</label><input data-factor type="number" min="0" step="any" inputmode="decimal" value="${c ? esc(c.factor) : ''}" placeholder="6"></div>
			<div class="field"><label>of this unit</label>${unitSelect('data-to', c ? c.to_qu_id : p ? p.qu_id_stock : '')}</div>
			${dlgButtons}`, (box) =>
		{
			box._vals = () => ({ from: box.querySelector('[data-from]').value, to: box.querySelector('[data-to]').value, factor: parseFloat(box.querySelector('[data-factor]').value) });
			S.ui.dlgBox = box;
		});
		const v = S.ui.dlgBox._vals();
		if (r === 'ok' && (v.from === v.to || !(v.factor > 0))) { toast(v.from === v.to ? 'Pick two different units.' : 'Give how many, above 0.', { error: true }); return null; }
		const body = { from_qu_id: parseInt(v.from, 10), to_qu_id: parseInt(v.to, 10), factor: v.factor, product_id: pid ? parseInt(pid, 10) : null };
		return saveRow(r, 'quantity_unit_conversions', id, body, c ? convText(c) : convText(body));
	}

	async function editList(id)
	{
		const l = id ? S.data.lists.find((x) => x.id == id) : null;
		const r = await dialog(`
			${B.dlgTitle(l ? 'Rename shopping list' : 'Add shopping list', l && l.id != 1 && 'Delete list')}
			<div class="field"><label>Name</label><input data-name value="${esc(l ? l.name : '')}" maxlength="100" placeholder="Costco run"></div>
			${dlgButtons}`, (box) =>
		{
			box._name = () => box.querySelector('[data-name]').value.trim();
			setTimeout(() => box.querySelector('[data-name]').focus(), 50);
			S.ui.dlgBox = box;
		});
		const name = S.ui.dlgBox._name();
		const newId = await saveRow(r, 'shopping_lists', id, { name }, name || (l && l.name), 'Its items are deleted with it.');
		if (r === 'delete' && newId && S.ui.listId == id) S.ui.listId = 1;
	}

	async function editStore(id)
	{
		const x = id ? S.data.stores.find((s) => s.id == id) : null;
		const r = await dialog(`
			${B.dlgTitle(x ? 'Edit store' : 'Add store', x && 'Delete store')}
			<div class="field"><label>Name</label><input data-name value="${esc(x ? x.name : '')}" maxlength="100" placeholder="Costco"></div>
			<div class="field"><label>Description</label><input data-desc value="${esc(x ? B.stripHtml(x.description || '').trim() : '')}" maxlength="200"></div>
			${dlgButtons}`, (box) =>
		{
			box._vals = () => ({ name: box.querySelector('[data-name]').value.trim(), desc: box.querySelector('[data-desc]').value.trim() });
			setTimeout(() => box.querySelector('[data-name]').focus(), 50);
			S.ui.dlgBox = box;
		});
		const v = S.ui.dlgBox._vals();
		const body = { name: v.name };
		if (v.desc !== (x ? B.stripHtml(x.description || '').trim() : '')) body.description = v.desc;
		await saveRow(r, 'shopping_locations', id, body, v.name || (x && x.name), 'Products that name it as their store are left without one.');
	}

	// Saves, adds or deletes a row of one of Grocy's lists; resolves the row's id
	// [note] says what deleting it does, on the confirmation
	async function saveRow(r, entity, id, body, name, note)
	{
		if (r !== 'ok' && r !== 'delete') return null;
		if (r === 'ok' && 'name' in body && !body.name) { toast('Give it a name.', { error: true }); return null; }
		let out = id;
		try
		{
			if (r === 'delete')
			{
				if (!await confirmDialog({ title: `Delete ${name}?`, body: note, ok: 'Delete', danger: true })) return null;
				await del(`/objects/${entity}/${id}`);
				toast(`Deleted ${name}`);
				out = id;
			}
			else if (id)
			{
				await put(`/objects/${entity}/${id}`, body);
				toast(`Saved ${name}`);
			}
			else
			{
				const res = await post(`/objects/${entity}`, body);
				out = res && res.created_object_id;
				toast(`Added ${name}`);
			}
		}
		catch (e)
		{
			toast(e.message || 'The server refused the change', { error: true });
			return null;
		}
		await Promise.all([loadStock().catch(() => {}), B.loadPlan ? B.loadPlan().catch(() => {}) : null, entity === 'shopping_lists' ? B.loadShop().catch(() => {}) : null]);
		draw();
		renderView();
		return out;
	}

	// ---------------------------------------------------------------- Gemini

	async function aiSetup()
	{
		if (!aiAllowed()) return;  // an admin turned it off for this user: no key of their own either
		if (prefs.ai) { setPref('ai', false); return draw(); }
		if (prefs.geminiKey || C.serverGemini || C.gemini) { setPref('ai', true); return draw(); }
		const r = await dialog(`
			<div class="dlg-icon">${icon('sparkle')}</div>
			<h3>Gemini AI</h3>
			<p>Add a Gemini API key to turn it on. It estimates prices and due dates, fills in new products and suggests meals. Get a free key at <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com</a>.</p>
			<div class="field"><label>Gemini API key</label><input data-key autocomplete="off" spellcheck="false" placeholder="AIza…"></div>
			<p class="faint">Kept in this browser only. Gemini is called straight from it.</p>
			<div class="dlg-btns"><button class="btn" data-dlg="cancel">Not now</button><button class="btn primary" data-dlg="ok">Turn on Gemini</button></div>`, (box) =>
		{
			box._key = () => box.querySelector('[data-key]').value.trim();
			setTimeout(() => box.querySelector('[data-key]').focus(), 50);
			S.ui.dlgBox = box;
		});
		const key = S.ui.dlgBox._key();
		if (r !== 'ok' || !key) return;
		setPref('geminiKey', key);
		setPref('ai', true);
		draw();
		renderView();
	}

	async function pickModel()
	{
		let models = [];
		toast('Loading models…');
		try { models = B.ai.textModels(await B.ai.listModels()); }
		catch (e) { toast("Couldn't load the model list. Check your connection or Gemini key.", { error: true }); }
		const items = [{ value: 'gemini-flash-latest', label: 'Latest Flash (auto)', sub: 'Follows Google’s newest Flash, so it can change without notice' }]
			.concat(models.map((m) => ({ value: m.id, label: m.name, sub: m.id })));
		if (!items.some((i) => i.value === prefs.geminiModel)) items.push({ value: prefs.geminiModel, label: prefs.geminiModel });
		const v = await pickDialog({ title: 'Gemini model', body: 'Used for every Gemini call in Basil.', items: items.map((i) => Object.assign(i, { right: i.value === prefs.geminiModel ? '✓' : '' })) });
		if (v) { setPref('geminiModel', v); draw(); }
	}

	// ---------------------------------------------------------------- More tab

	function renderMore(v)
	{
		const CLASSIC = B.classic();
		// What isn't in the tab bar, in the menu's order (tap and hold one to arrange), then the pages
		// that aren't in the menu at all. Settings is the header's gear; custom entities are changed
		// there, and Add a list starts a new one (on Basil Server, admins only), as in the Android app.
		const pages = B.moreItems().concat(B.pageList().filter((p) => p.menu === false && p.id !== 'entities'));
		const addList = !C.modules || C.isAdmin;
		v.innerHTML = `
			${topbar('More')}
			${pages.length || addList ? `<div class="more-grid more-items" style="margin-bottom:28px">
				${pages.map((p) => { const n = p.count ? p.count() : 0; return `<a class="card clickable" href="#/${esc(p.id)}"><span class="ico">${icon(p.icon)}</span><span>${esc(p.label)}<small>${esc(typeof p.sub === 'function' ? p.sub() : p.sub || '')}</small></span>${n ? `<span class="count">${n}</span>` : ''}</a>`; }).join('')}
				${addList ? `<button class="card clickable" data-act="entity-edit" data-id=""><span class="ico">${icon('plus')}</span><span>Add a list<small>Your own list, like warranties or plants</small></span></button>` : ''}
			</div>` : ''}
			${links() ? `<div class="section-label">In Grocy</div><div class="more-grid">
				${CLASSIC.map((n) => `<a class="card clickable" href="${U(n.href)}"><span class="ico">${icon(n.icon)}</span><span>${esc(n.label)}<small>${esc(n.sub)}</small></span></a>`).join('')}
			</div>` : C.basilServer ? '' : `<div class="card more-note">${icon('external')}<span>Recipes, chores, master data and Grocy's settings are in Grocy itself: open it from Home Assistant's sidebar.<small>To link to Grocy from here, give the Basil add-on Grocy's direct address (its "Link to Grocy" option).</small></span></div>`}
			<div class="section-label" style="margin-top:28px">Account</div>
			<div class="more-grid">
				${links()
					? `<a class="card clickable" href="${U('/usersettings')}"><span class="ico">${icon('user')}</span><span>${esc(C.userName || 'User')}<small>User settings</small></span></a>`
					: `<div class="card more-user"><span class="ico">${icon('user')}</span><span>${esc(C.userName || 'User')}<small>${C.actingBy ? 'You are ' + esc(C.actingBy.display_name || C.actingBy.username) + ', acting as them' : 'Signed in to ' + (C.basilServer ? 'Basil Server' : 'Grocy')}</small></span></div>`}
				${C.basilServer && !C.actingBy ? `<button class="card clickable" data-act="connect-phone"><span class="ico">${icon('qr')}</span><span>Connect a phone<small>Sign the Basil app in as you</small></span></button>` : ''}
				${C.basilServer && !C.actingBy ? `<button class="card clickable" data-act="my-keys"><span class="ico">${icon('key')}</span><span>Your API keys<small>See and revoke them</small></span></button>` : ''}
				${canActAs() ? (C.actingBy
					? `<button class="card clickable" data-act="act-stop"><span class="ico">${icon('swap')}</span><span>Stop acting as ${esc(C.userName || 'this user')}<small>Back to ${esc(C.actingBy.display_name || C.actingBy.username)}</small></span></button>`
					: `<button class="card clickable" data-act="act-as"><span class="ico">${icon('swap')}</span><span>Act as…<small>Use Basil as another user</small></span></button>`) : ''}
				${STANDALONE
					? `<button class="card clickable" data-act="set-disconnect"><span class="ico">${icon('logout')}</span><span>Disconnect<small>${esc(C.serverUrl || 'Forget the API key')}</small></span></button>`
					: LOGIN ? `<button class="card clickable" data-act="signout"><span class="ico">${icon('logout')}</span><span>Sign out<small>End this session</small></span></button>`
					: PROXIED ? '' : `<a class="card clickable" href="${U('/logout')}"><span class="ico">${icon('logout')}</span><span>Log out<small>End this session</small></span></a>`}
			</div>`;
	}

	B.views.more = renderMore;

	// ---------------------------------------------------------------- Connect a phone, Act as

	// Only Basil Server's admins may act as someone else; the one acting can always stop
	const canActAs = () => !!(C.actAsFeature && (C.isAdmin || C.actingBy));

	// Where a phone reaches Basil Server: the address its admin set, the one this browser connected
	// to, or this host on the server's own port when that host is on the network
	function phoneAddress()
	{
		const t = (u) => String(u || '').replace(/\/+$/, '');
		if (C.publicUrl) return t(C.publicUrl);
		const loopback = (h) => /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(h);
		let url = STANDALONE && C.serverUrl ? t(C.serverUrl).replace(/\/api$/, '') : `http://${location.hostname}:9283`;
		try
		{
			const u = new URL(url);
			// A phone can't reach this computer's own loopback; the server's network address works
			if (loopback(u.hostname)) { if (!C.lanAddress) return ''; u.hostname = C.lanAddress; }
			return t(u.href);
		}
		catch (e) { return ''; }
	}

	// Basil Server's admin page, at the server's root: the address its admin set, the one this browser
	// connected to, or this host on the server's own port (in front of the add-on, the API is the add-on's)
	function adminAddress()
	{
		const t = (u) => String(u || '').replace(/\/+$/, '');
		if (C.publicUrl) return t(C.publicUrl) + '/';
		if (STANDALONE && C.serverUrl && !C.apiBase) return t(C.serverUrl).replace(/\/api$/, '') + '/';
		return location.hostname ? `http://${location.hostname}:9283/` : '';
	}

	// The caller's API keys on Basil Server, by name and their last four characters (as the Android app
	// and the server's admin page show a key), with Revoke. An admin's list is every key: only theirs here.
	async function myKeys()
	{
		const day = (ts) => (ts ? new Date(String(ts).replace(' ', 'T')).toLocaleDateString() : 'never');
		const load = async () => (await get('/admin/api-keys')).filter((k) => k.user_id === C.userId && k.key_type === 'default');
		let keys;
		try { keys = await load(); }
		catch (e) { toast('Couldn’t list your keys: ' + e.message); return; }
		// The key this browser itself uses, when Basil Web connected with one
		const mine = STANDALONE && C.apiKey ? C.apiKey.slice(-4) : '';
		const list = () => (keys.length ? keys.map((k) => {
			const here = mine && k.api_key_preview === '****' + mine;
			return `<div class="dlg-item"><span><b>${esc(k.description || 'Untitled key')}</b><small>${esc(k.api_key_preview)} · last used ${esc(day(k.last_used))}${here ? ' · this browser' : ''}</small></span>`
				+ `<button class="btn ghost danger" data-revoke="${k.id}">Revoke</button></div>`;
		}).join('') : '<p class="faint">No keys. Connect a phone makes one.</p>');
		await dialog(`
			<h3>Your API keys</h3>
			<p class="faint">Each phone or app signed in as you has its own key. Revoke one and it’s signed out at once.</p>
			<div class="dlg-list" data-keys>${list()}</div>
			<div class="dlg-btns"><button class="btn primary" data-dlg="ok">Done</button></div>`, (box) =>
		{
			box.addEventListener('click', async (e) =>
			{
				const b = e.target.closest('[data-revoke]');
				if (!b) return;
				const k = keys.find((x) => String(x.id) === b.dataset.revoke);
				if (!k) return;
				const here = mine && k.api_key_preview === '****' + mine;
				if (!await confirmDialog({ title: `Revoke ${k.description || 'this key'}?`, danger: true, ok: 'Revoke',
					body: here ? 'This browser uses this key: Basil Web signs out here too.' : 'Whatever uses it is signed out at once. This can’t be undone.' })) return;
				try
				{
					await del(`/admin/api-keys/${k.id}`);
					toast('Key revoked');
					if (here) { location.reload(); return; }
					keys = await load();
					box.querySelector('[data-keys]').innerHTML = list();
				}
				catch (ex) { toast('Couldn’t revoke it: ' + ex.message); }
			});
		});
	}

	async function connectPhone()
	{
		const url = phoneAddress();
		if (!url)
		{
			await dialog(`<h3>Connect a phone</h3><p>Basil doesn’t know an address your phone can reach the server at. Ask your admin to set <b>Public address</b> on Basil Server’s admin page.</p><div class="dlg-btns"><button class="btn primary" data-dlg="ok">OK</button></div>`);
			return;
		}
		// The code holds a new API key, a secret: whoever has the screen must know the password too
		const confirmed = await dialog(`
			<h3>Connect a phone</h3>
			<p>The code signs a phone in as you. Enter your password to show it.</p>
			<form data-pw autocomplete="off">
				<input type="text" name="username" autocomplete="username" value="${esc(C.userLogin || '')}" hidden>
				<div class="field"><label for="cp-pass">Password</label><input id="cp-pass" type="password" autocomplete="current-password" required></div>
				<p class="faint" data-err role="alert" hidden></p>
				<div class="dlg-btns"><button type="button" class="btn" data-dlg="cancel">Cancel</button><button class="btn primary">Show code</button></div>
			</form>`, (box, done) =>
		{
			const form = box.querySelector('[data-pw]'), input = box.querySelector('#cp-pass'), err = box.querySelector('[data-err]');
			setTimeout(() => input.focus(), 50);
			form.addEventListener('submit', async (e) =>
			{
				e.preventDefault();
				if (!input.value) return input.focus();
				const go = form.querySelector('.primary');
				go.disabled = true;
				err.hidden = true;
				try
				{
					if (await checkPassword(input.value)) return done('ok');
					err.textContent = 'Wrong password.';
				}
				catch (ex) { err.textContent = 'Couldn’t check it: ' + ex.message; }
				err.hidden = false;
				go.disabled = false;
				input.select();
			});
		});
		if (confirmed !== 'ok') return;
		let key;
		try { key = await post('/admin/api-keys', { description: 'Phone · ' + new Date().toLocaleDateString() }); }
		catch (e) { toast('Couldn’t make a key: ' + e.message); return; }
		await dialog(`
			<h3>Connect a phone</h3>
			<p>In the Basil app, tap <b>Scan QR code</b> on its connect screen and point it here. It signs in as you.</p>
			<div style="display:grid;place-items:center;gap:8px;margin:12px 0">
				<div class="qr"><div class="skeleton"></div></div>
				<code class="faint">${esc(url)}</code>
			</div>
			<p class="faint">This QR holds a new API key just for that phone. To sign it out later, revoke it under Your API keys.</p>
			<div class="dlg-btns"><button class="btn primary" data-dlg="ok">Done</button></div>`, async (box) =>
		{
			const q = box.querySelector('.qr');
			try { q.innerHTML = await qrSvg(`${url}/api|${key.api_key}`); }
			catch (e) { q.innerHTML = `<div class="faint">${esc(e.message)}</div>`; }
			waitForPhone(box, key.id);
		});
	}

	// While the code is up, watch the new key: once a phone uses it, the code goes and the phone's name
	// shows. Basil Server's app names the key right after its first call, so wait a moment for that.
	async function waitForPhone(box, keyId)
	{
		const named = (k) => k.description && !/^Phone( · |$)/.test(k.description);
		let usedFor = 0;
		while (box.isConnected)
		{
			await new Promise((r) => setTimeout(r, 2000));
			if (!box.isConnected) return;
			let k;
			try { k = (await get('/admin/api-keys')).find((x) => x.id === keyId); }
			catch { continue; }
			if (!k) return;
			if (!k.last_used) continue;
			if (!named(k) && ++usedFor < 3) continue;
			box.innerHTML = `
				<h3>Device connected</h3>
				<div style="display:grid;place-items:center;gap:8px;margin:16px 0">
					<span style="display:grid;place-items:center;width:64px;height:64px;border-radius:50%;background:var(--accent-soft);color:var(--accent)">${icon('check').replace('<svg ', '<svg style="width:36px;height:36px" ')}</span>
					<b style="font-size:1.15em">${esc(named(k) ? k.description : 'Your phone')}</b>
				</div>
				<p class="faint">It’s signed in as you. To sign it out later, revoke its key under Your API keys.</p>
				<div class="dlg-btns"><button class="btn primary" data-dlg="ok">Done</button></div>`;
			box.querySelector('[data-dlg]').focus();
			return;
		}
	}

	async function actAs()
	{
		let users;
		try { users = await get('/users'); }
		catch (e) { toast('Couldn’t list users: ' + e.message); return; }
		const me = C.userLogin;
		const items = users.filter((u) => u.username !== me).map((u) => ({ value: u.id, label: u.display_name || u.username, sub: u.display_name && u.display_name !== u.username ? u.username : '' }));
		if (!items.length) { toast('There’s no one else to act as'); return; }
		const id = await pickDialog({ title: 'Act as', body: 'Basil works as this user, with their access, until you stop. What you do is done in their name.', items });
		if (id != null) B.setActAs(id);
	}

	Object.assign(actions, {
		settings: () => openSettings(),
		'set-attributions': async () =>
		{
			const sources = C.attributions ? await get('/basil/attributions').then((r) => r.attributions || []).catch(() => []) : [];
			// TMDB's terms want its logo with the notice: the server lists TMDB while a movies field uses it
			const list = ATTRIBUTIONS.concat(C.tmdb && !C.attributions ? [TMDB] : [],
				sources.map((a) => ({ what: a.what, who: a.who, license: a.license, href: /^https:\/\//.test(a.url || '') ? a.url : '',
					logo: a.id === 'tmdb' ? TMDB.logo : '' })));
			return dialog(`
			<h3>Attributions</h3>
			<div class="dlg-list">
				${list.map((a) => { const inner = `<span><b>${esc(a.what)}</b><small>${esc(a.who)}</small></span>${a.logo ? `<img src="${a.logo}" alt="${esc(a.license)}" height="12">` : `<em>${esc(a.license)}</em>`}`; return a.href ? `<a class="dlg-item" href="${a.href}" target="_blank" rel="noopener">${inner}</a>` : `<div class="dlg-item">${inner}</div>`; }).join('')}
			</div>
			<div class="dlg-btns"><button class="btn primary" data-dlg="ok">Done</button></div>`);
		},
		'connect-phone': () => connectPhone(),
		'my-keys': () => myKeys(),
		'act-as': () => actAs(),
		'act-stop': () => B.setActAs(''),
		'set-all': () => { S.ui.settingsAll = true; draw(); },
		'set-toggle': (el) =>
		{
			const k = el.dataset.id;
			setPref(k, !prefs[k]);
			if (k === 'sounds' && prefs.sounds) sound('printed');
			if (k === 'vibration' && prefs.vibration) buzz(200);
			if (k === 'scanOnly') { closeSheet(true); history.replaceState(null, '', '#/scan'); B.restart(); toast(prefs.scanOnly ? 'Scan only: the gear brings Settings back' : 'All tabs are back'); return; }
			draw();
			renderView();
		},
		'set-device-loc': async () =>
		{
			const v = await pickDialog({ title: 'Device location', body: 'Purchases go here, and consumes take from here first.', items: [{ value: '-', label: 'Item defaults', right: prefs.deviceLocation ? '' : '✓' }]
				.concat(S.data.locations.map((l) => ({ value: String(l.id), label: (l.is_freezer == 1 ? '❄ ' : '') + l.name, right: String(l.id) === String(prefs.deviceLocation) ? '✓' : '' }))) });
			if (v) { setPref('deviceLocation', v === '-' ? '' : v); draw(); renderView(); }
		},
		'set-sort': async () =>
		{
			const v = await pickDialog({ title: 'Sort order', items: Object.entries(SORTS).map(([k, l]) => ({ value: k, label: l, right: k === prefs.sort ? '✓' : '' })) });
			if (v) { setPref('sort', v); draw(); renderView(); }
		},
		'set-stock-view': async () =>
		{
			const now = STOCK_VIEWS[prefs.stockView] ? prefs.stockView : 'grid';
			const v = await pickDialog({ title: 'View', items: Object.entries(STOCK_VIEWS).map(([k, l]) => ({ value: k, label: l, right: k === now ? '✓' : '' })) });
			if (v) { setPref('stockView', v); draw(); renderView(); }
		},
		'set-entity-view': async (el) =>
		{
			const id = el.dataset.id;
			const now = STOCK_VIEWS[(prefs.entityViews || {})[id]] ? prefs.entityViews[id] : 'grid';
			const v = await pickDialog({ title: 'View', items: Object.entries(STOCK_VIEWS).map(([k, l]) => ({ value: k, label: l, right: k === now ? '✓' : '' })) });
			if (v) { setPref('entityViews', Object.assign({}, prefs.entityViews, { [id]: v })); draw(); renderView(); }
		},
		'set-due-soon': async () =>
		{
			const opts = [...new Set([1, 2, 3, 5, 7, 10, 14, 30, C.dueSoonDays])].sort((a, b) => a - b);
			const v = await pickDialog({ title: 'Due soon', items: opts.map((n) => ({ value: String(n), label: n === 1 ? 'Within 1 day' : `Within ${n} days`, right: n == C.dueSoonDays ? '✓' : '' })) });
			if (!v) return;
			try { await put('/user/settings/stock_due_soon_days', { value: v }); }
			catch (e) { toast('Couldn’t save it on the server'); return; }
			C.userSettings.stock_due_soon_days = v;
			C.dueSoonDays = parseInt(v, 10);
			draw();
			renderView();
		},
		'set-new-loc': async () =>
		{
			const now = presetLoc();
			const items = [{ value: '-1', label: 'Automatic', sub: 'A location named Default, else the first one added; produce goes to a fridge', right: now ? '' : '✓' }]
				.concat(S.data.locations.map((l) => ({ value: String(l.id), label: l.name, right: now && now.id == l.id ? '✓' : '' })));
			const v = await pickDialog({ title: 'Default location for new products', items });
			if (!v) return;
			try { await put('/user/settings/product_presets_location_id', { value: v }); }
			catch (e) { toast('Couldn’t save it on the server'); return; }
			C.userSettings.product_presets_location_id = v;
			draw();
		},
		'set-chores-soon': async () =>
		{
			const now = parseInt(C.userSettings.chores_due_soon_days || 5, 10);
			const opts = [...new Set([1, 2, 3, 5, 7, 14, now])].sort((a, b) => a - b);
			const v = await pickDialog({ title: 'Chores due soon', items: opts.map((n) => ({ value: String(n), label: n === 1 ? 'Within 1 day' : `Within ${n} days`, right: n == now ? '✓' : '' })) });
			if (!v) return;
			try { await put('/user/settings/chores_due_soon_days', { value: v }); }
			catch (e) { toast('Couldn’t save it on the server'); return; }
			C.userSettings.chores_due_soon_days = v;
			draw();
			renderView();
		},
		'set-chores-view': async () =>
		{
			const now = CHORE_VIEWS[prefs.choresView] ? prefs.choresView : 'when';
			const v = await pickDialog({ title: 'Show chores', items: Object.entries(CHORE_VIEWS).map(([k, l]) => ({ value: k, label: l, right: k === now ? '✓' : '' })) });
			if (!v) return;
			setPref('choresView', v);
			draw();
			renderView();
		},
		'set-plan-days': async () =>
		{
			const v = await pickDialog({ title: 'Days to show', items: [1, 3, 5, 7].map((n) => ({ value: String(n), label: n === 1 ? '1 day' : `${n} days`, right: n == (prefs.planDays || 3) ? '✓' : '' })) });
			if (!v) return;
			setPref('planDays', parseInt(v, 10));
			S.ui.weekOffset = 0;
			draw();
			if (S.route === 'plan') B.loadPlan().then(renderView).catch(() => {});
		},
		'set-loc': (el) => editLocation(el.dataset.id),
		'set-group': (el) => editGroup(el.dataset.id),
		'set-qu': (el) => editUnit(el.dataset.id),
		'set-conv': (el) => editConversion(el.dataset.id),
		'set-list': (el) => editList(el.dataset.id),
		'set-store': (el) => editStore(el.dataset.id),
		'set-section': (el) => editSection(el.dataset.id),
		'set-section-move': (el) => moveSection(el.dataset.id, parseInt(el.dataset.n, 10)),
		'set-ai': () => aiSetup(),
		'set-model': () => pickModel(),
		'set-ai-remove': async () =>
		{
			if (!await confirmDialog({ title: 'Disconnect Gemini', ok: 'Remove', danger: true, body: 'Basil forgets your Gemini API key and turns Gemini AI off. To use it again, you’ll enter a key again.' })) return;
			setPref('geminiKey', '');
			setPref('ai', false);
			draw();
		},
		'open-admin': () => { const url = adminAddress(); if (url) window.open(url, '_blank', 'noopener'); },
		'set-disconnect': async () =>
		{
			if (!await confirmDialog({ title: 'Disconnect from the server?', ok: 'Disconnect', danger: true, body: "Basil forgets this server and its API key in this browser. Nothing on the server is touched." })) return;
			// ...and what it saved of it for offline use
			if (B.offline && !await B.offline.forget('Disconnect')) return;
			localStorage.removeItem(B.STORE_KEY);
			localStorage.removeItem('basil.actAs');
			location.reload();
		}
	});

	// The theme row lives here now; redraw it after switching
	const theme = actions.theme;
	actions.theme = async () => { await theme(); draw(); };

	document.addEventListener('input', (e) =>
	{
		const k = e.target.dataset.prefRange;
		if (!k) return;
		const v = parseInt(e.target.value, 10);
		setPref(k, v > 10 ? 0 : v);
		const em = e.target.closest('.set-row').querySelector('em');
		if (em) em.textContent = v > 10 ? 'Forever' : v + ' s';
	});

	Object.assign(B, { openSettings, renderMore, editConversion });
})(window.Basil);
