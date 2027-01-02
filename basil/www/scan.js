/* Basil Web: the Scan tab, the way Basil for Android scans. Loaded after app.js (the shared
 * core, Basil), camera.js, lookup.js and stock.js. */
(function (B)
{
	'use strict';
	const { C, S, links, U, NEVER, get, post, put, del, esc, $, nf, icon, thumb, iso, parseDay, today, addDays, fmtDay, loc, grp, qu, quName, amountText,
		loadStock, refresh, topbar, renderView, renderNav, openSheet, closeSheet, toast, actions, flutter, prefs, aiReady, truthy, flagged, labels,
		printEntry, printProduct, sound, buzz, dialog, confirmDialog, pickDialog, numberDialog, dateDialog, choosePhoto, setProductPicture, realDate, putEntry } = B;

	// Set while the Scan tab's camera is on, so it comes back on with the tab
	const CAM_PREF = 'basil.camera';
	const REPEAT_MS = 1500;
	const REJECT = [/^[a-z][a-z0-9+.-]*:\/\//i, /^www\./i];
	let liveCam = null;
	let busy = false, last = { code: '', at: 0 }, resultTimer = 0;
	const asked = new Set();

	const MODES = [
		{ id: 'purchase', label: 'Purchase', icon: 'cart', verb: 'Added' },
		{ id: 'consume', label: 'Consume', icon: 'dining', verb: 'Used' }
	];
	const modes = () => (B.scanOnly() ? MODES.concat([{ id: 'stock', label: 'Stock', icon: 'stock', verb: '' }]) : MODES);
	const mode = () => modes().find((m) => m.id === S.ui.scanMode) || MODES[0];
	const deviceLoc = () => (prefs.deviceLocation && loc(prefs.deviceLocation)) || null;
	// Consume's one-off choices, in chips above the modes: open one instead, or discard it (consumed as
	// spoiled). Either lasts one scan, then it's plain Consume again, as Capture's Opened and Discard do
	const subHtml = () => `
		<span class="faint">Next scan only:</span>
		<button class="chip ${S.ui.scanOnce === 'open' ? 'on' : ''}" data-act="scan-sub" data-id="open" aria-pressed="${S.ui.scanOnce === 'open'}">${icon('open')}Open</button>
		<button class="chip ${S.ui.scanOnce === 'discard' ? 'on' : ''}" data-act="scan-sub" data-id="discard" aria-pressed="${S.ui.scanOnce === 'discard'}">${icon('trash')}Discard</button>`;
	const paintSub = () => { const el = $('#scan-sub'); if (el) el.innerHTML = subHtml(); };

	// ---------------------------------------------------------------- camera on the Scan tab

	function startLiveCam()
	{
		if (liveCam || B.cameraUnavailable()) return;
		S.ui.camError = '';
		localStorage.setItem(CAM_PREF, '1');
		const cam = B.startCamera((code) => doScan(code), {
			idle: true,
			onStop: (why) =>
			{
				if (liveCam === cam) liveCam = null;
				if (why === 'user' || why === 'idle') localStorage.removeItem(CAM_PREF);
				if (why && why.error)
				{
					localStorage.removeItem(CAM_PREF);
					S.ui.camError = why.error;
				}
				cam.el.remove();
				updateHero();
			}
		});
		liveCam = cam;
		updateHero();
	}

	function placeLiveCam()
	{
		const slot = $('#cam-slot');
		if (!liveCam || !slot) return;
		slot.replaceWith(liveCam.el);
		// Taking the video out of the page paused it
		liveCam.video.play().catch(() => {});
		liveCam.pause(!!S.ui.prompting);
	}

	// Turns the Scan tab's camera back on if it was on when the tab was left
	function resumeLiveCam()
	{
		if (S.route === 'scan' && !liveCam && document.visibilityState === 'visible' && localStorage.getItem(CAM_PREF) && !B.cameraUnavailable())
		{
			startLiveCam();
		}
	}

	// While a question is open, scans wait (the camera pauses) and the result stays up
	async function prompt(fn)
	{
		S.ui.prompting = true;
		if (liveCam) liveCam.pause(true);
		clearTimeout(resultTimer);
		try { return await fn(); }
		finally
		{
			S.ui.prompting = false;
			if (liveCam) liveCam.pause(false);
			armResult();
		}
	}

	// ---------------------------------------------------------------- Scan view

	function renderScan(v)
	{
		const m = mode();
		const dl = deviceLoc();
		// As on Android: the barcode field at the top, the camera filling the middle with the
		// result coming up under it, and the modes at the bottom, under the thumb
		v.innerHTML = `
			${topbar('Scan', `
				<button class="icon-btn" data-act="leftovers" title="Add leftovers">${icon('takeout')}</button>
				<button class="icon-btn" data-act="new-product" title="New product">${icon('plus')}</button>
				<button class="icon-btn ${S.ui.transfer ? 'on' : ''}" data-act="transfer" title="Move">${icon('moveDown')}</button>`)}
			<div class="scan-screen" id="scan-screen">
				<div class="scan-input-row">
					<label class="search">
						${icon('qr')}
						<input id="scan-input" placeholder="Type a barcode" autocomplete="off" inputmode="numeric">
					</label>
					${prefs.produce ? `<button class="btn produce-btn" data-act="produce" title="Produce without a barcode">${icon('pepper')}</button>` : ''}
				</div>
				${S.ui.link ? `<div class="banner link">${icon('link')}<span>Linking to <b>${esc(S.ui.link.p.name)}</b>: scan the single item's barcode</span><button class="btn" data-act="link-cancel">Cancel</button></div>` : ''}
				<div class="scan-stage">
					<div id="scan-hero">${heroHtml()}</div>
					<div id="scan-result">${resultHtml()}</div>
				</div>
				<div class="scan-bottom">
					${S.ui.transfer ? `
					<div class="banner transfer">${icon('moveDown')}<span>Moving scanned items to<b>${esc((loc(S.ui.transfer) || {}).name || '?')}</b></span><button class="btn danger" data-act="transfer-end">End</button></div>` : `
					${dl && (m.id === 'purchase' || m.id === 'consume') ? `<div class="faint scan-loc">${B.locIcon(dl)}${m.id === 'purchase' ? 'Purchases go to' : 'Consumes from'} ${esc(dl.name)}${m.id === 'consume' ? ' first' : ''}</div>` : ''}
					${m.id === 'consume' ? `<div class="chips center scan-sub" id="scan-sub">${subHtml()}</div>` : ''}
					<div class="mode-switch m-${m.id}" role="tablist">
						${modes().map((x) => `<button class="${x.id === m.id ? 'on' : ''}" data-act="scan-mode" data-id="${x.id}" role="tab">${icon(x.icon)}${x.label}</button>`).join('')}
					</div>`}
				</div>
			</div>
			<div class="stack" id="scan-log">${S.ui.scans.filter((r) => r !== S.ui.result).map(logHtml).join('')}</div>`;
		fitScan();
		placeLiveCam();
		armResult();
		// On a phone, focusing the field would pop the keyboard up over the camera
		if (matchMedia('(pointer: fine)').matches) setTimeout(() => { const i = $('#scan-input'); if (i && !$('.sheet.open')) i.focus(); }, 30);
	}

	// The scan screen fills the window down to the tab bar, so the modes sit at the bottom;
	// earlier scans are below it, a scroll away
	function fitScan()
	{
		const el = $('#scan-screen');
		if (!el) return;
		const tabbar = $('.tabbar');
		const below = tabbar && getComputedStyle(tabbar).display !== 'none' ? tabbar.offsetHeight : 0;
		const top = el.getBoundingClientRect().top + window.scrollY;
		el.style.height = Math.max(420, window.innerHeight - top - below - 16) + 'px';
	}
	window.addEventListener('resize', () => { if (S.route === 'scan') fitScan(); });

	function heroHtml()
	{
		if (liveCam) return '<div id="cam-slot"></div>';
		const why = B.cameraUnavailable();
		const verb = S.ui.transfer ? 'move' : mode().label.toLowerCase();
		if (why)
		{
			return `
				<div class="scan-hero">
					${icon('scan')}
					<b>Ready to ${verb}</b>
					Scan with a USB or Bluetooth scanner, or type a barcode or Grocycode and press Enter.
					<small class="scan-note">${esc(why)}</small>
				</div>`;
		}
		return `
			<button class="scan-hero tap" type="button" data-act="cam-start">
				${icon('camera')}
				<b>Tap to scan</b>
				${S.ui.camError ? `<small class="scan-note err">${esc(S.ui.camError)}</small>` : ''}
			</button>`;
	}

	function updateHero()
	{
		const host = $('#scan-hero');
		if (!host) return;
		host.innerHTML = heroHtml();
		placeLiveCam();
	}

	// ---------------------------------------------------------------- the result card

	const verbFor = (r) => r.transfer ? 'Moved' : r.spoiled ? 'Discarded' : { purchase: 'Added', consume: 'Used', open: 'Opened' }[r.mode] || '';

	function resultHtml()
	{
		const r = S.ui.result;
		if (!r) return '';
		const secs = prefs.resultSeconds;
		const close = `<button class="icon-btn countdown ${secs && !S.ui.prompting ? 'run' : ''}" data-act="result-close" title="Clear" style="--secs:${secs}s">${icon('x')}</button>`;
		if (r.loading)
		{
			return `<div class="card result loading"><span class="spinner"></span><div class="body"><div class="title">${esc(r.loading)}</div><div class="faint">${esc(r.code || '')}</div></div></div>`;
		}
		if (r.error)
		{
			// An unknown barcode: Create product here, and on grocy its own page beside it
			const create = r.unknown && r.code && !/^grcy:/i.test(r.code);
			return `<div class="card result err">${icon('alert')}<div class="body"><div class="title">${esc(r.error).replace(/\n/g, '<br>')}</div>${r.code ? `<div class="faint">${esc(r.code)}${create && links() ? ` · <a class="muted" href="${U('/purchase?barcode=' + encodeURIComponent(r.code))}">Create it in Grocy →</a>` : ''}</div>` : ''}</div>${create ? `<div class="pills"><button class="pill" data-act="r-create" title="Create product">${icon('plus', 'tiny')}Create<span class="wide">&nbsp;product</span></button></div>` : ''}${close}</div>`;
		}
		if (r.linking)
		{
			return `<div class="card result link">${thumb(r.p, 200, 'md')}<div class="body"><div class="kicker">Link a single item</div><div class="title">Scan the barcode of one ${esc(r.p.name)} to link it to this pack.</div></div><button class="icon-btn" data-act="link-cancel" title="Cancel">${icon('x')}</button></div>`;
		}
		const p = r.p;
		const acts = [];
		if (r.mode === 'purchase' && r.stock > 0 && !r.undone && !r.transfer)
		{
			if (r.stockId) acts.push(`<button class="pill" data-act="r-qty">${icon('plus', 'tiny')}×${nf.format(r.amount)}</button>`);
			// The date read from a GS1 code: shown, and a tap corrects it
			if (r.dueFromCode && r.due && r.stockId) acts.push(`<button class="pill" data-act="r-due" title="Read from the code. Tap to change it">${icon('calendar', 'tiny')}Due ${esc(fmtDay(parseDay(r.due), { month: 'short', day: 'numeric', year: 'numeric' }))}</button>`);
			if (labels()) acts.push(`<button class="pill ${r.printing ? 'pulse' : ''}" data-act="r-print">${icon('printer', 'tiny')}Print</button>`);
			acts.push(`<button class="pill ${r.opened ? 'done' : ''}" data-act="r-open" ${r.opened ? 'disabled' : ''}>${icon(r.opened ? 'check' : 'open', 'tiny')}Open</button>`);
			if (r.code && !/^grcy:/i.test(r.code)) acts.push(`<button class="pill" data-act="r-link">${icon('addLink', 'tiny')}Link</button>`);
		}
		// A weighed entry used up whole by its label: how much was really used
		if (r.entry && r.tid && !r.undone && !r.leftoverGone) acts.push(`<button class="pill" data-act="r-used">${icon('pencil', 'tiny')}${nf.format(r.amount)} ${esc(unitAbbr(r.p.qu_id_stock))}</button>`);
		if (r.mode === 'consume' && !r.undone && !r.leftover && !r.transfer)
		{
			acts.push(`<button class="pill ${r.shopped ? 'done' : ''}" data-act="r-shop" ${r.shopped ? 'disabled' : ''}>${icon(r.shopped ? 'check' : 'cart', 'tiny')}Shop</button>`);
			acts.push(`<button class="pill ${r.blocked ? 'done' : ''}" data-act="r-block" ${r.blocked ? 'disabled' : ''}>${icon('ban', 'tiny')}Block</button>`);
		}
		// Opening one of several splits Grocy's stock row, and Grocy's undo can't join it again
		if (r.tid && !r.undone && !r.leftoverGone && !(r.opened && r.amount > 1)) acts.unshift(`<button class="pill" data-act="r-undo">${icon('undo', 'tiny')}Undo</button>`);
		const stockLine = r.transfer ? r.transferText : `${r.mode === 'purchase' ? 'New stock level' : 'Remaining stock'}: ${amountText(r.stock, p.qu_id_stock)}`;
		return `
			<div class="card result ok m-${r.mode}">
				${p.picture_file_name || r.localPicture ? (r.localPicture ? `<div class="thumb md"><img alt="" src="${r.localPicture}"></div>` : thumb(p, 280, 'md')) : `<button class="thumb md add-pic" data-act="r-photo" title="Add a picture">${icon('camera')}</button>`}
				<div class="body">
					<div class="kicker">${esc(r.undone ? 'Undone' : r.message || `${verbFor(r)} ${nf.format(r.amount)}`)} · ${esc(r.time)}</div>
					<div class="title">${esc(p.name)}</div>
					<div class="muted">${esc(stockLine)}</div>
					${r.locNote ? `<div class="faint">${B.locIcon(loc(r.locId))}${esc(r.locNote)}</div>` : ''}
					${r.parentMore ? `<div class="faint">${icon('archive', 'tiny')}${esc(r.parentMore)}</div>` : ''}
					${r.frozenWarn ? `<div class="amber-text">${icon('alert', 'tiny')}This product is marked “should not be frozen”</div>` : ''}
					${r.dnb ? `<span class="tag red">${icon('alert')}Do not buy</span>` : ''}
					${acts.length ? `<div class="pills">${acts.join('')}</div>` : ''}
				</div>
				${close}
			</div>`;
	}

	function logHtml(r)
	{
		if (r.error || r.loading || r.linking) return '';
		return `
			<div class="card result small">
				${thumb(r.p, 104, 'sm')}
				<div class="body">
					<div class="kicker">${esc(r.undone ? 'Undone' : `${verbFor(r)} ${nf.format(r.amount)}`)} · ${esc(r.time)}</div>
					<div class="title">${esc(r.p.name)}</div>
				</div>
				${r.tid && !r.undone && !r.leftoverGone ? `<button class="btn" data-act="scan-undo" data-id="${esc(r.tid)}">${icon('undo')}Undo</button>` : r.undone ? '<span class="tag">Undone</span>' : ''}
			</div>`;
	}

	function showResult(r)
	{
		if (r && !r.loading && !r.error && !r.linking && r.p && !S.ui.scans.includes(r))
		{
			S.ui.scans.unshift(r);
			S.ui.scans = S.ui.scans.slice(0, 12);
		}
		S.ui.result = r;
		paintResult();
	}

	function paintResult()
	{
		const box = $('#scan-result');
		if (box) box.innerHTML = resultHtml();
		const log = $('#scan-log');
		if (log) log.innerHTML = S.ui.scans.filter((x) => x !== S.ui.result).map(logHtml).join('');
		armResult();
	}

	// The result clears itself after the time set in Settings (0 is never)
	function armResult()
	{
		clearTimeout(resultTimer);
		const r = S.ui.result;
		if (!r || r.loading || r.linking || !prefs.resultSeconds || S.ui.prompting) return;
		resultTimer = setTimeout(() => { if (S.ui.result === r) { S.ui.result = null; paintResult(); } }, prefs.resultSeconds * 1000);
	}

	function fail(msg, code, opts)
	{
		opts = opts || {};
		sound(opts.server ? 'server' : 'error');
		buzz([0, 250, 200, 250]);
		// The mode it was scanned in: Create product carries a purchase on
		showResult({ error: msg, code, unknown: !!opts.unknown, mode: mode().id });
	}

	const loading = (text, code) => showResult({ loading: text, code });
	const now = () => new Date().toLocaleTimeString(C.locale, { hour: '2-digit', minute: '2-digit' });
	const isServerError = (e) => e instanceof TypeError || !!e.unreachable || (e.status && e.status >= 500);
	// The server couldn't be reached (no answer, or a proxy answering for it): said plainly, with no code
	const cantReach = (e) => e instanceof TypeError || !!e.unreachable;
	// Offline, what needs a connection says so (offline.js): "Offline · A barcode Basil hasn't seen needs a connection"
	const reachText = (e) => (e && e.offline ? e.message : B.UNREACHABLE);

	// ---------------------------------------------------------------- the scan pipeline

	// Looks a barcode up. A UPC-A code reads as 12 digits but is often stored as its 13-digit
	// EAN form (a leading 0), or the other way round, so the other form is tried too.
	async function productByBarcode(code)
	{
		// A GS1 QR or Data Matrix code: its GTIN (gs1.js)
		const gs1 = window.BasilGs1 ? window.BasilGs1.parse(code) : null;
		if (gs1) code = gs1.gtin;
		const at = (c) => get(`/stock/products/by-barcode/${encodeURIComponent(c)}`).then((r) => ({ code: c, info: r }));
		try
		{
			return await at(code);
		}
		catch (e)
		{
			const other = /^\d{12}$/.test(code) ? '0' + code : /^0\d{12}$/.test(code) ? code.slice(1) : null;
			if (!other || !(e.status === 400 || /not.*found|no product/i.test(e.message))) throw e;
			return at(other).catch(() => { throw e; });
		}
	}

	// The barcode's own row: its amount is what one scan counts as (a pack can be 12)
	async function barcodeRow(found)
	{
		if (found.info.barcode && found.info.barcode.id) return found.info.barcode;
		if (/^grcy:/i.test(found.code)) return null;
		const rows = await get(`/objects/product_barcodes?query[]=barcode=${encodeURIComponent(found.code)}`).catch(() => []);
		return rows[0] || null;
	}

	async function doScan(code, opts)
	{
		opts = opts || {};
		code = String(code || '').trim();
		if (!code) return;
		// A GS1 QR (Digital Link) or Data Matrix code (gs1.js): looked up by the GTIN inside, on grocy too, and
		// the date it carries booked with the purchase. Any other web address is still refused below.
		const gs1 = window.BasilGs1 ? window.BasilGs1.parse(code) : null;
		if (gs1) { code = gs1.gtin; opts = Object.assign({}, opts, { gs1 }); }
		if (S.ui.prompting)
		{
			// Answer the question first
			sound('error');
			buzz([0, 250, 200, 250, 200, 250, 200, 250, 200, 250]);
			const d = $('.dlg');
			if (d) { d.classList.remove('flash'); void d.offsetWidth; d.classList.add('flash'); }
			return;
		}
		if (busy) return;
		if (S.ui.link) return linkChild(code);
		if (code === last.code && Date.now() - last.at < REPEAT_MS && !opts.again) return;
		last = { code, at: Date.now() };
		if (S.route !== 'scan' && !opts.here) location.hash = '#/scan';
		if (REJECT.some((re) => re.test(code))) return fail('Not a product code', code);
		busy = true;
		try
		{
			if (S.ui.transfer) await transferScan(code, opts);
			else await scanOne(code, opts);
		}
		finally
		{
			busy = false;
			last.at = Date.now();
			if (liveCam) liveCam.wake();
			// Open or Discard was for this one scan
			if (S.ui.scanOnce && !S.ui.transfer) { S.ui.scanOnce = null; paintSub(); }
		}
	}

	async function scanOne(code, opts)
	{
		const m = mode();
		loading('Identifying product…', code);
		let found, newly = !!opts.newProduct;
		try
		{
			found = await productByBarcode(code);
		}
		catch (e)
		{
			if (cantReach(e)) return fail(reachText(e), code, { server: true });
			// Not a product's: it may be a custom item's label, before it's looked up as a new product
			if (await openItemByCode(code)) return;
			if (m.id !== 'purchase') return fail('Product not found.', code, { unknown: true });
			const made = await addUnknown(code);
			if (!made) return;
			found = made;
			newly = true;
		}
		code = found.code;
		const p = found.info.product;
		if (m.id === 'stock')
		{
			S.ui.result = null;
			paintResult();
			return B.openProduct(p.id);
		}
		let row = null;
		try { row = await barcodeRow(found); } catch (e) { /* use 1 */ }
		let amount = opts.amount || (row && parseFloat(row.amount) > 0 ? parseFloat(row.amount) : 1);
		const once = m.id === 'consume' ? S.ui.scanOnce : null;
		// A stock entry's own label (grcy:p:<product>:<entry>) on something weighed: Consume (or Discard) uses up
		// what's left of that entry, not 1 oz of it. Counted products, and the product's own code, count 1 as before.
		let entry = null;
		const entryCode = m.id === 'consume' && once !== 'open' && !opts.amount && code.match(/^grcy:p:\d+:(.+)$/i);
		if (entryCode && weightOf(p.qu_id_stock))
		{
			const ents = await get(`/stock/products/${p.id}/entries`).catch(() => []);
			const e = ents.find((x) => x.stock_id === entryCode[1]);
			if (e && parseFloat(e.amount) > 0) { amount = parseFloat(e.amount); entry = { stockId: e.stock_id, amount }; }
		}
		const r = { mode: once === 'open' ? 'open' : m.id, spoiled: once === 'discard', code, p, amount, time: now(), barcodeRow: row, newly, produce: !!opts.produce, entry,
			scannedDue: opts.gs1 ? opts.gs1.due : null };
		if (m.id === 'purchase') return purchase(r, found.info);
		return consumeOrOpen(r);
	}

	// A custom entity item's own code (Basil Server's item labels): opens that item in its list.
	// Tried only after products, so a product's scan isn't slowed down.
	async function openItemByCode(code)
	{
		if (!C.itemLabels || !B.findItem) return false;
		let found = null;
		try { found = await B.findItem(code); }
		catch (e) { return false; }
		if (!found) return false;
		sound('printed');
		buzz(120);
		S.ui.result = null;
		paintResult();
		B.openFound(found);
		return true;
	}

	// A barcode the server doesn't know: Basil Server looks it up in the public catalogs when its admin
	// has that on, and Basil adds the product; grocy looks it up and adds it with its own plugin
	async function addUnknown(code)
	{
		const mode = C.basilServer ? (C.serverLookup ? 'basil' : 'off') : 'grocy';
		if (mode === 'off')
		{
			fail('No product has this barcode.\n(Looking up unknown barcodes is off on the server.)', code, { unknown: true });
			return null;
		}
		loading('Looking up the barcode…', code);
		let note = '';
		try
		{
			if (mode === 'basil')
			{
				const { hit, networkError } = await B.basilLookup(code);
				if (hit)
				{
					const made = await B.addFromHit(code, hit);
					await loadStock();
					if (made.image)
					{
						S.ui.pictureComing = made.id;
						B.pictureFromUrl(made.id, made.image).then(() => loadStock()).catch(() => {}).finally(() => { S.ui.pictureComing = null; });
					}
				}
				else note = networkError ? '\n(Network error during external lookup.)' : '';
			}
			else
			{
				await get(`/stock/barcodes/external-lookup/${encodeURIComponent(code)}?add=true`);
				await loadStock();
			}
		}
		catch (e)
		{
			if (e.status && e.status !== 400) note = `\n(Barcode lookup failed (HTTP ${e.status}).)`;
			else if (e.message) note = '\n(' + e.message + ')';
		}
		try
		{
			return await productByBarcode(code);
		}
		catch (e)
		{
			fail(e.status === 400 || !e.status ? 'Barcode not recognized.' + note : `HTTP ${e.status}: Unable to identify product.`, code, { unknown: true });
			return null;
		}
	}

	function shelfLife(p, toLoc)
	{
		const frozen = toLoc && toLoc.is_freezer == 1 && parseInt(p.default_best_before_days_after_freezing, 10) > 0;
		return parseInt(frozen ? p.default_best_before_days_after_freezing : p.default_best_before_days, 10) || 0;
	}

	async function purchase(r, info)
	{
		let p = r.p;
		const dl = deviceLoc();
		// A new product: Gemini fills in where it goes and how long it lasts
		if (r.newly && aiReady() && B.ai)
		{
			loading('Analyzing product…', r.code);
			await B.ai.newProduct(p, { keepGroup: r.produce }).catch(() => {});
			p = r.p = (await get(`/stock/products/${p.id}`).catch(() => ({ product: p }))).product || p;
		}
		const [uf, bf] = await Promise.all([
			get(`/userfields/products/${p.id}`).catch(() => ({})),
			r.barcodeRow && !('auto_print_label' in r.barcodeRow) ? get(`/userfields/product_barcodes/${r.barcodeRow.id}`).catch(() => ({})) : Promise.resolve({})
		]);
		r.dnb = p && 'do_not_buy' in p ? truthy(p.do_not_buy) : truthy((uf || {}).do_not_buy);
		// A column on Basil Server's barcodes, a userfield on grocy's
		r.autoPrint = r.barcodeRow && 'auto_print_label' in r.barcodeRow ? truthy(r.barcodeRow.auto_print_label) : (bf || {}).auto_print_label == '1';
		if (r.dnb && !await prompt(() => confirmDialog({ icon: 'alert', title: 'Do Not Buy', danger: true, ok: 'Purchase anyway', body: `${p.name} is marked Do Not Buy. Purchase it anyway?` })))
		{
			S.ui.result = null;
			return paintResult();
		}

		// When it's due: the product group's expiration strategy decides
		const group = grp(p.product_group_id);
		const strategy = B.groupStrategy(group);
		const days = shelfLife(p, dl);
		let due = null;
		if (r.scannedDue)
		{
			// A GS1 code's own date (expiry, else best before, else sell by) is booked as it is, with no prompt
			// (nor #45's read-or-type choice): the result shows it, and tapping it changes it
			due = r.scannedDue;
			r.dueFromCode = true;
		}
		else if (strategy === 'user_entry')
		{
			buzz([0, 150, 100, 150]);
			due = await prompt(() => dateDialog({ title: 'Set Expiration', body: p.name, start: iso(addDays(today(), Math.max(0, days))) }));
			if (!due) { S.ui.result = null; return paintResult(); }
		}
		else if (strategy !== 'not_required' && strategy !== '')
		{
			if (days > 0) due = iso(addDays(today(), days));
			else if (days === -1) due = NEVER;
			else if (r.autoPrint && aiReady() && B.ai)
			{
				loading('Estimating shelf life…', r.code);
				const est = await B.ai.shelfLife(p).catch(() => 0);
				if (est > 0) due = iso(addDays(today(), est));
			}
		}
		r.due = due;
		r.price = parseFloat(info.last_price) > 0 ? parseFloat(info.last_price) : parseFloat(p.default_price) > 0 ? parseFloat(p.default_price) : null;
		const body = { amount: r.amount, transaction_type: 'purchase' };
		if (due) body.best_before_date = due;
		if (r.price) body.price = r.price;
		if (dl) body.location_id = dl.id;
		loading('Adding stock…', r.code);
		try
		{
			const log = await post(`/stock/products/${p.id}/add`, body);
			const first = Array.isArray(log) && log[0];
			r.tid = first ? first.transaction_id : null;
			r.stockId = first ? first.stock_id : null;
			r.locId = first ? first.location_id : dl ? dl.id : p.location_id;
		}
		catch (e)
		{
			if (cantReach(e)) return fail(reachText(e), r.code, { server: true });
			return fail(e.status ? `HTTP ${e.status}: Action failed` + (e.message ? `\n(${e.message})` : '') : 'Connection Error: Action failed', r.code, { server: isServerError(e) });
		}
		if (dl) r.locNote = `Added to ${dl.name}`;
		// Gemini's shelf life then counts from the freezer's days
		const at = loc(r.locId);
		r.frozen = !!(at && at.is_freezer == 1);
		r.frozenWarn = dl && dl.is_freezer == 1 && p.should_not_be_frozen == 1;
		await afterBooking(r);
		if (r.autoPrint && labels())
		{
			sound('printed');
			printPurchase(r);
		}
		buzz(r.autoPrint ? [0, 200, 100, 200] : 200);
		if (aiReady() && B.ai) B.ai.queueFill(r, strategy, !due);
		photoPrompt(r);
	}

	async function consumeOrOpen(r)
	{
		const p = r.p;
		const dl = deviceLoc();
		loading(r.mode === 'open' ? 'Opening…' : r.spoiled ? 'Discarding…' : 'Consuming stock…', r.code);
		// Leftover is the product's own column on Basil Server, a userfield on grocy
		r.leftover = 'leftover' in p ? truthy(p.leftover) : truthy((await get(`/userfields/products/${p.id}`).catch(() => ({})) || {}).leftover);
		const body = { amount: r.amount };
		if (r.mode === 'consume') Object.assign(body, { transaction_type: 'consume', spoiled: !!r.spoiled });
		// Take from this device's location when it has enough there; otherwise let Grocy choose
		if (dl && r.mode === 'consume')
		{
			const ents = await get(`/stock/products/${p.id}/entries`).catch(() => []);
			const here = ents.filter((e) => e.location_id == dl.id).reduce((s, e) => s + (parseFloat(e.amount) || 0), 0);
			if (here > 0 && here >= r.amount) body.location_id = dl.id;
		}
		try
		{
			// A Grocycode can name one stock entry, which Grocy honours by barcode
			const path = /^grcy:/i.test(r.code) ? `/stock/products/by-barcode/${encodeURIComponent(r.code)}/${r.mode}` : `/stock/products/${p.id}/${r.mode}`;
			const log = await post(path, body);
			const first = Array.isArray(log) && log[0];
			r.tid = first ? first.transaction_id : null;
			r.locId = body.location_id || (first && first.location_id) || null;
			if (dl && r.locId) r.locNote = `From ${(loc(r.locId) || {}).name || ''}`;
		}
		catch (e)
		{
			if (e.status === 400) return fail(r.mode === 'open' ? 'No unopened stock to open!' : 'No stock found to consume!', r.code);
			if (cantReach(e)) return fail(reachText(e), r.code, { server: true });
			return fail(e.status ? `HTTP ${e.status}: Action failed` : 'Connection Error: Action failed', r.code, { server: isServerError(e) });
		}
		await afterBooking(r);
		buzz(200);
		// An eaten leftover leaves Grocy
		if (r.leftover && r.stock <= 0)
		{
			r.leftoverGone = true;
			paintResult();
			del(`/objects/products/${p.id}`).then(() => loadStock()).catch(() => {});
		}
	}

	async function afterBooking(r)
	{
		const after = await get(`/stock/products/${r.p.id}`).catch(() => null);
		r.stock = after ? parseFloat(after.stock_amount) || 0 : 0;
		if (after && after.product) r.p = after.product;
		if (r.p.parent_product_id)
		{
			const parent = await get(`/stock/products/${r.p.parent_product_id}`).catch(() => null);
			if (parent && parent.product)
			{
				const n = (parseFloat(parent.stock_amount_aggregated != null ? parent.stock_amount_aggregated : parent.stock_amount) || 0) - r.stock;
				if (n > 0) r.parentMore = `+${nf.format(n)} more in ${parent.product.name}`;
			}
		}
		flutter();
		showResult(r);
		loadStock().then(() => renderNav()).catch(() => {});
	}

	// ---------------------------------------------------------------- result actions

	const unitAbbr = (quId) => (weightOf(quId) || {}).abbr || quName(quId, 2);

	// A weighed entry's label used it all up; this books what was really used instead. The consume is undone and
	// booked again from the same entry, so Undo still takes back all of it. As Basil for Android and iOS.
	async function changeUsed()
	{
		const r = S.ui.result;
		if (!r || !r.entry || !r.tid || r.undone) return;
		const unit = unitAbbr(r.p.qu_id_stock);
		const n = await prompt(() => dialog(`
			<h3>How much did you use?</h3>
			<p class="faint">${esc(r.p.name)} · ${esc(nf.format(r.entry.amount))} ${esc(unit)} in this one</p>
			<div class="field"><label for="used-n">Used (${esc(unit)})</label><input id="used-n" type="number" min="0" step="any" inputmode="decimal" value="${r.amount}"></div>
			<div class="dlg-btns"><button class="btn" data-dlg="cancel">Cancel</button><button class="btn primary" data-dlg="ok">Save</button></div>`, (box, done) =>
		{
			const i = box.querySelector('#used-n');
			box._n = () => parseFloat(i.value);
			i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done('ok'); } });
			setTimeout(() => { i.focus(); i.select(); }, 50);
			S.ui.dlgBox = box;
		}).then((ok) => (ok === 'ok' ? S.ui.dlgBox._n() : null)));
		if (n == null || isNaN(n) || n === r.amount) return;
		if (!(n > 0)) return toast('Undo it instead, if none was used.', { error: true });
		if (n > r.entry.amount + 1e-9) return toast(`That one only had ${nf.format(r.entry.amount)} ${unit}, so nothing changed.`, { error: true });
		const book = (amount) => post(`/stock/products/${r.p.id}/consume`, { amount, transaction_type: 'consume', spoiled: !!r.spoiled, stock_entry_id: r.entry.stockId });
		try
		{
			await post(`/stock/transactions/${r.tid}/undo`);
			let log, err = null;
			try { log = await book(n); }
			catch (e)
			{
				// Booked again as it was, so the card still tells the truth
				err = e;
				log = await book(r.amount).catch(() => null);
				if (!log) r.undone = true;
			}
			const first = Array.isArray(log) && log[0];
			if (first) r.tid = first.transaction_id;
			if (!err) r.amount = n;
			const after = await get(`/stock/products/${r.p.id}`).catch(() => null);
			if (after) r.stock = parseFloat(after.stock_amount) || 0;
			if (err) toast("Couldn't change it: " + (cantReach(err) ? B.UNREACHABLE : err.message), { error: true });
			loadStock().then(() => renderNav()).catch(() => {});
		}
		catch (e)
		{
			toast(/undone/i.test(e.message) ? 'Already undone' : e.message, { error: true });
		}
		paintResult();
	}

	// Corrects the due date a GS1 code gave the purchase
	async function changeDue()
	{
		const r = S.ui.result;
		if (!r || !r.stockId) return;
		const due = await prompt(() => dateDialog({ title: 'Set Expiration', body: r.p.name, start: r.due }));
		if (!due || due === r.due) return;
		try
		{
			const ents = await get(`/stock/products/${r.p.id}/entries`);
			const e = ents.find((x) => x.stock_id === r.stockId);
			if (!e) return toast("That stock entry is gone, so its date can't change.", { error: true });
			laterBooking(r, await putEntry(e, { best_before_date: due }));
			r.due = due;
			paintResult();
			loadStock().then(() => renderNav()).catch(() => {});
		}
		catch (e)
		{
			toast(e.message, { error: true });
		}
	}

	async function changeQty()
	{
		const r = S.ui.result;
		if (!r || !r.stockId) return;
		const n = await prompt(() => numberDialog({ title: 'Quantity Purchased', body: 'How many of this item did you buy?', sub: r.p.name, start: r.amount, presets: [2, 3, 4, 6] }));
		if (!n || n === r.amount) return;
		try
		{
			const ents = await get(`/stock/products/${r.p.id}/entries`);
			const e = ents.find((x) => x.stock_id === r.stockId);
			if (!e) return toast("That stock entry is gone, so its quantity can't change.", { error: true });
			const amount = parseFloat(e.amount) + (n - r.amount);
			if (amount <= 0) return toast("Some of this purchase is already used, so it can't go that low.", { error: true });
			laterBooking(r, await putEntry(e, { amount }));
			r.amount = n;
			const after = await get(`/stock/products/${r.p.id}`);
			r.stock = parseFloat(after.stock_amount) || 0;
			paintResult();
			loadStock().then(() => renderNav()).catch(() => {});
		}
		catch (e)
		{
			toast(e.message, { error: true });
		}
	}

	// Labels for this purchase: the entry it made, one per item (one if it's opened)
	async function printPurchase(r)
	{
		r.printing = true;
		paintResult();
		try
		{
			const ents = (await get(`/stock/products/${r.p.id}/entries`))
				.sort((a, b) => (b.open == 1) - (a.open == 1) || (a.best_before_date || NEVER).localeCompare(b.best_before_date || NEVER));
			const e = ents.find((x) => x.stock_id === r.stockId) || ents[0];
			if (!e) await printProduct(r.p.id);
			else
			{
				const count = e.open == 1 ? 1 : Math.ceil(r.amount);
				try
				{
					for (let i = 0; i < count; i++)
					{
						if (i) await new Promise((ok) => setTimeout(ok, 100));
						await printEntry(e.id);
					}
				}
				catch (err) { await printProduct(r.p.id); }
			}
		}
		catch (e)
		{
			toast('Print failed: ' + e.message, { error: true });
		}
		r.printing = false;
		paintResult();
	}

	async function openAfterPurchase()
	{
		const r = S.ui.result;
		if (!r) return;
		try
		{
			laterBooking(r, await post(`/stock/products/${r.p.id}/open`, r.stockId ? { amount: 1, stock_entry_id: r.stockId } : { amount: 1 }));
			r.opened = true;
			paintResult();
			loadStock().catch(() => {});
		}
		catch (e)
		{
			toast(e.message, { error: true });
		}
	}

	// Grocy only undoes a booking with nothing booked on its stock after it, so a result
	// remembers its later edits (quantity, open, Gemini's date and price) to undo them first
	function laterBooking(r, log)
	{
		const tid = Array.isArray(log) && log[0] ? log[0].transaction_id : null;
		if (tid) (r.laterTids = r.laterTids || []).push(tid);
	}
	B.laterBooking = laterBooking;

	async function undoResult(r)
	{
		if (!r || !r.tid) return;
		if (r.fixTimer) clearTimeout(r.fixTimer);
		loadingInline(r);
		try
		{
			while (r.laterTids && r.laterTids.length)
			{
				await post(`/stock/transactions/${r.laterTids[r.laterTids.length - 1]}/undo`).catch((e) => { if (!/undone|exist|not found/i.test(e.message)) throw e; });
				r.laterTids.pop();
			}
			await post(`/stock/transactions/${r.tid}/undo`);
			r.undone = true;
			r.opened = false;
			const after = await get(`/stock/products/${r.p.id}`).catch(() => null);
			if (after) r.stock = parseFloat(after.stock_amount) || 0;
			sound('undone');
			loadStock().then(() => renderNav()).catch(() => {});
		}
		catch (e)
		{
			toast(/undone/i.test(e.message) ? 'Already undone' : e.message, { error: true });
		}
		paintResult();
	}

	function loadingInline(r)
	{
		const b = $('[data-act="r-undo"]');
		if (b && S.ui.result === r) b.disabled = true;
	}

	async function shopFromResult()
	{
		const r = S.ui.result;
		if (!r) return;
		try
		{
			await B.addToList(r.p.id, 1);
			r.shopped = true;
			paintResult();
			B.loadShop().then(() => renderNav()).catch(() => {});
		}
		catch (e) { toast(e.message, { error: true }); }
	}

	async function blockFromResult()
	{
		const r = S.ui.result;
		if (!r) return;
		try
		{
			await B.setProductFlag(r.p.id, 'do_not_buy', true);
			r.blocked = true;
			toast(`${r.p.name} is marked Do Not Buy`);
			paintResult();
			loadStock().catch(() => {});
		}
		catch (e) { toast(e.message, { error: true }); }
	}

	// ---------------------------------------------------------------- multipack linking

	function startLink()
	{
		const r = S.ui.result;
		if (!r) return;
		// Keep what the pack purchase booked: the stock it added is corrected after linking
		S.ui.link = { p: r.p, code: r.code, barcodeRow: r.barcodeRow, amount: r.amount, price: r.price, due: r.due, locId: r.locId };
		S.ui.result = { linking: true, p: r.p };
		renderView();
	}

	function cancelLink()
	{
		S.ui.link = null;
		S.ui.result = null;
		renderView();
	}

	async function linkChild(child)
	{
		if (REJECT.some((re) => re.test(child))) return fail('Not a product code', child);
		const L = S.ui.link;
		if (child === L.code) return toast('That’s the pack’s own barcode. Scan one item from inside it.', { error: true });
		const qty = await prompt(() => numberDialog({ title: 'Multipack Quantity', body: 'How many items are in this box?', sub: L.p.name, start: 12, presets: [6, 12, 24, 48], ok: 'Link & Save' }));
		if (!qty) return;
		busy = true;
		S.ui.link = null;
		loading('Linking barcodes…', child);
		try
		{
			const existing = await get(`/objects/product_barcodes?query[]=barcode=${encodeURIComponent(child)}`);
			if (!existing.length) await post('/objects/product_barcodes', { product_id: L.p.id, barcode: child, amount: 1 });
			else if (existing[0].product_id != L.p.id) await put(`/objects/product_barcodes/${existing[0].id}`, { product_id: L.p.id, amount: 1, barcode: child });
			let pack = L.barcodeRow;
			if (!pack)
			{
				const rows = await get(`/objects/product_barcodes?query[]=barcode=${encodeURIComponent(L.code)}`);
				pack = rows[0];
			}
			if (pack) await put(`/objects/product_barcodes/${pack.id}`, { amount: qty, barcode: pack.barcode, product_id: L.p.id });
			const extra = qty - L.amount;
			if (extra > 0)
			{
				const body = { amount: extra, transaction_type: 'purchase' };
				if (L.due) body.best_before_date = L.due;
				if (L.price) body.price = L.price;
				if (L.locId) body.location_id = L.locId;
				await post(`/stock/products/${L.p.id}/add`, body);
			}
			const after = await get(`/stock/products/${L.p.id}`);
			busy = false;
			showResult({ mode: 'purchase', p: after.product || L.p, amount: qty, time: now(), stock: parseFloat(after.stock_amount) || 0, message: 'Linking Successful!', transfer: true, transferText: `Updated stock: ${amountText(parseFloat(after.stock_amount) || 0, L.p.qu_id_stock)}` });
			flutter();
			loadStock().then(() => renderNav()).catch(() => {});
		}
		catch (e)
		{
			busy = false;
			fail(cantReach(e) ? B.UNREACHABLE : 'Connection Error: Linking failed' + (e.message ? `\n(${e.message})` : ''), child, { server: isServerError(e) });
		}
		renderView();
	}

	// ---------------------------------------------------------------- transfer mode

	async function startTransfer()
	{
		if (S.ui.transfer) return endTransfer();
		const id = await pickDialog({
			title: 'Move to',
			body: 'Every item you scan moves here, until you tap End.',
			items: S.data.locations.map((l) => ({ value: String(l.id), label: (l.is_freezer == 1 ? '❄ ' : '') + l.name }))
		});
		if (!id) return;
		S.ui.transfer = id;
		S.ui.result = null;
		renderView();
	}

	function endTransfer()
	{
		S.ui.transfer = null;
		renderView();
	}

	async function transferScan(code, opts)
	{
		const to = loc(S.ui.transfer);
		loading(`Moving to ${to ? to.name : ''}…`, code);
		let found;
		try { found = await productByBarcode(code); }
		catch (e) { return fail(e.status ? 'Product not found.' : 'Connection Error: Check your network.', code, { server: !e.status }); }
		const p = found.info.product;
		let row = null;
		try { row = await barcodeRow(found); } catch (e) { /* 1 */ }
		const want = opts.amount && opts.transferCount ? opts.amount : (row && parseFloat(row.amount) > 0 ? parseFloat(row.amount) : 1);
		try
		{
			const ents = await get(`/stock/products/${p.id}/entries`);
			const elsewhere = ents.filter((e) => e.location_id != S.ui.transfer && e.amount > 0);
			const available = elsewhere.reduce((s, e) => s + (parseFloat(e.amount) || 0), 0);
			if (available <= 0) return fail(`No stock found outside of ${to.name}.`, code);
			const from = elsewhere[0] ? elsewhere[0].location_id : p.location_id;
			const there = elsewhere.filter((e) => e.location_id == from).reduce((s, e) => s + (parseFloat(e.amount) || 0), 0);
			const amount = Math.min(want, there || available);
			const log = await post(`/stock/products/${p.id}/transfer`, { amount, location_id_from: parseInt(from, 10), location_id_to: parseInt(S.ui.transfer, 10) });
			const after = await get(`/stock/products/${p.id}`).catch(() => null);
			showResult({ mode: 'purchase', transfer: true, p, amount, code, time: now(), tid: Array.isArray(log) && log[0] ? log[0].transaction_id : null,
				stock: after ? parseFloat(after.stock_amount) || 0 : 0, message: 'Moved!',
				transferText: `${nf.format(amount)} unit${amount === 1 ? '' : 's'} of ${p.name} moved from ${(loc(from) || {}).name || '?'} to ${to.name}` });
			buzz(200);
			flutter();
			loadStock().catch(() => {});
		}
		catch (e)
		{
			if (e.status === 405) return fail('Move not allowed (Generic product). Check settings.', code);
			if (cantReach(e)) return fail(reachText(e), code, { server: true });
			fail(e.status === 400 ? `The server refused the move: ${e.message}` : `Move failed: ${e.status ? 'HTTP ' + e.status : e.message}`, code, { server: isServerError(e) });
		}
	}

	// ---------------------------------------------------------------- product photo prompt

	async function photoPrompt(r)
	{
		const p = r.p;
		// New produce gets its emoji as a picture
		if (p.picture_file_name || asked.has(String(p.id)) || r.localPicture || (r.newly && r.produce)) return;
		// A source's picture is on its way
		if (S.ui.pictureComing == p.id) return;
		// Offline, a picture can't go up: asked next time instead
		if (B.offline && !B.offline.online()) return;
		asked.add(String(p.id));
		const choice = await prompt(() => dialog(`
			<div class="dlg-icon">${icon('camera')}</div>
			<h3>Add a picture?</h3>
			<p>${esc(r.newly ? `${p.name} is new, and no source had a picture of it. Take one or choose one, and Basil adds it.` : `${p.name} has no picture yet. Take one or choose one, and Basil adds it.`)}</p>
			<div class="dlg-btns"><button class="btn" data-dlg="cancel">Skip</button><button class="btn primary" data-dlg="take">${icon('camera')}Take photo</button></div>
			<button class="btn ghost block" data-dlg="choose">Choose from gallery</button>`));
		if (!choice) return;
		addPhoto(r, choice === 'take');
	}

	async function addPhoto(r, capture)
	{
		r = r || S.ui.result;
		if (!r) return;
		const file = await choosePhoto(capture);
		if (!file) return;
		toast(`Adding the photo to ${r.p.name}`);
		r.localPicture = URL.createObjectURL(file);
		paintResult();
		try
		{
			await setProductPicture(r.p.id, file);
			loadStock().catch(() => {});
		}
		catch (e)
		{
			toast("Couldn't add the photo: " + e.message, { error: true });
		}
	}

	// ---------------------------------------------------------------- leftovers

	async function openLeftovers()
	{
		const sheet = openSheet(`
			<div class="grab"></div>
			<h2>Leftovers</h2>
			<div id="lo-recent"></div>
			<div class="field" id="lo-name-field"><label for="lo-name">What is it?</label><input id="lo-name" maxlength="100" placeholder="Chicken curry" autocomplete="off"></div>
			<div class="field"><label for="lo-days">Good for <b id="lo-days-n">3 days</b></label><input id="lo-days" type="range" min="1" max="7" value="3"></div>
			<div class="faint" id="lo-due"></div>
			<div class="dlg-btns"><button class="btn" data-act="close-sheet">Cancel</button><button class="btn primary" data-act="lo-add">${icon('printer')}Add${labels() ? ' &amp; print label' : ''}</button></div>`);
		const range = $('#lo-days', sheet);
		const show = () =>
		{
			const n = parseInt(range.value, 10);
			$('#lo-days-n', sheet).textContent = `${n} day${n === 1 ? '' : 's'}`;
			$('#lo-due', sheet).textContent = 'Due ' + fmtDay(addDays(today(), n), { weekday: 'short', month: 'short', day: 'numeric' });
		};
		range.addEventListener('input', show);
		show();
		setTimeout(() => $('#lo-name', sheet).focus(), 50);
		// What was planned for the two meals that just passed, then Custom for the text field
		try
		{
			const meals = await B.lastMeals();
			const titles = meals.map((m) => m.title);
			const box = $('#lo-recent', sheet);
			const field = $('#lo-name-field', sheet);
			if (box && field && titles.length && !$('#lo-name', sheet).value.trim())
			{
				box.innerHTML = `<label class="dlg-label">What is it?</label><div class="chips">${meals.map((m) => `<button type="button" class="chip" data-act="lo-pick" data-name="${esc(m.title)}" data-pic="${esc(m.path)}">${esc(m.title)}</button>`).join('')}<button type="button" class="chip" data-act="lo-custom">${icon('pencil', 'tiny')}Custom</button></div>`;
				field.hidden = true;
				$('label', field).textContent = 'Your own';
				$('#lo-name', sheet).blur();
			}
		}
		catch (e) { /* no plan */ }
	}

	// The chip picked on the leftovers sheet; a suggestion hides the text field again
	function loChip(el)
	{
		el.parentNode.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === el));
		if (el.dataset.act === 'lo-pick') $('#lo-name-field').hidden = true;
	}

	async function addLeftover()
	{
		const name0 = ($('#lo-name').value || '').trim();
		// The meal's picture when its chip was picked (and the name not changed since), else the takeout box
		const chip = $('#lo-recent .chip.on[data-act="lo-pick"]');
		const pic = chip && chip.dataset.name === name0 ? chip.dataset.pic : '';
		const days = parseInt($('#lo-days').value, 10);
		if (!name0) return toast($('#lo-name-field').hidden ? 'Pick what it is, or Custom' : 'What is it?', { error: true });
		closeSheet();
		const due = iso(addDays(today(), days));
		const dueText = fmtDay(addDays(today(), days), { weekday: 'short', month: 'short', day: 'numeric' });
		try
		{
			const names = new Set(S.data.products.map((p) => p.name.toLowerCase()));
			let name = name0;
			// Where Basil Server lets products share a name (duplicate_names), it keeps the meal's name;
			// grocy's names are unique, so there a taken one gets the date
			if (!C.duplicateNames && names.has(name.toLowerCase()))
			{
				const base = `${name0} (${fmtDay(today())})`;
				name = base;
				for (let i = 2; names.has(name.toLowerCase()) && i < 100; i++) name = `${base} ${i}`;
			}
			const fridge = S.data.locations.find((l) => /fridge|refrigerator/i.test(l.name)) || S.data.locations[0];
			const serving = S.data.qus.find((q) => /^serving$/i.test(q.name)) || S.data.qus[0];
			const id = await B.createProduct({ name, location_id: fridge && fridge.id, qu_id: serving && serving.id });
			await put(`/objects/products/${id}`, { due_type: 2, default_best_before_days: days }).catch(() => {});
			const body = { amount: 1, best_before_date: due, transaction_type: 'purchase', location_id: fridge && fridge.id, note: 'Leftover' };
			try { await post(`/stock/products/${id}/add`, body); }
			catch (e)
			{
				delete body.note;
				try { await post(`/stock/products/${id}/add`, body); }
				catch (e2) { await del(`/objects/products/${id}`).catch(() => {}); throw e2; }
			}
			await B.setProductFlag(id, 'leftover', true).catch(() => {});
			try { await B.setProductPicture(id, pic ? await B.fetchPicture(pic) : await B.iconPicture('takeout')); }
			catch (e) { try { await B.setProductPicture(id, await B.iconPicture('takeout')); } catch (e2) { /* no picture */ } }
			let printed = false;
			if (labels())
			{
				try
				{
					const ents = await get(`/stock/products/${id}/entries`);
					if (ents[0]) { await printEntry(ents[0].id); printed = true; }
				}
				catch (e) { /* no label */ }
			}
			toast(`Added ${name}, due ${dueText}` + (labels() ? (printed ? ' · label printing' : ' · the label didn’t print') : ''));
			await loadStock();
			renderView();
		}
		catch (e)
		{
			toast("Couldn't add the leftovers: " + e.message, { error: true });
		}
	}

	// ---------------------------------------------------------------- weighed products

	// A unit that's a weight, by its name or plural (case ignored): its short name and grams, the fallback
	// for converting when the server has no conversion between two of them
	const WEIGHTS = [['oz', 28.3495, ['ounce', 'ounces', 'oz']], ['lb', 453.592, ['pound', 'pounds', 'lb', 'lbs']],
		['g', 1, ['gram', 'grams', 'g']], ['kg', 1000, ['kilogram', 'kilograms', 'kg']]];
	function weightOf(quId)
	{
		const q = S.data.qus.find((x) => x.id == quId);
		if (!q) return null;
		const names = [q.name, q.name_plural].map((n) => String(n || '').trim().toLowerCase());
		const w = WEIGHTS.find((x) => x[2].some((n) => names.includes(n)));
		return w ? { abbr: w[0], grams: w[1] } : null;
	}

	// How many of [to] one [from] is, for weights: the server's conversion (a household-wide one first, then any
	// product's), else the standard factor. Resolved conversions are read once a session, as Recipes does.
	let resolvedConversions = null;
	async function weightFactor(from, to)
	{
		if (from == to) return 1;
		if (!resolvedConversions) resolvedConversions = await get('/objects/quantity_unit_conversions_resolved').catch(() => []);
		const lists = [S.data.conversions.filter((c) => !c.product_id), resolvedConversions];
		for (const list of lists)
		{
			const there = list.find((c) => c.from_qu_id == from && c.to_qu_id == to && parseFloat(c.factor) > 0);
			if (there) return parseFloat(there.factor);
			const back = list.find((c) => c.from_qu_id == to && c.to_qu_id == from && parseFloat(c.factor) > 0);
			if (back) return 1 / parseFloat(back.factor);
		}
		const a = weightOf(from), b = weightOf(to);
		return a && b ? a.grams / b.grams : 1;
	}

	// ---------------------------------------------------------------- create product

	// A barcode no lookup knew: the user names the product and says where it goes. Saved, the scan it came
	// from carries on, as a looked-up product's does (a purchase adds the stock). As Basil for Android and iOS.
	// Without a barcode (New product, on Scan and Stock: a roast for the freezer, meat from the butcher) it can
	// add the stock itself and print its label, whose code is what's scanned later. [opts.name] fills the name;
	// [opts.photo] (Identify with Gemini's) is its picture, which Gemini then identifies it from.
	let camForSheet = false;
	function openNewProduct(code, scanMode, opts)
	{
		opts = opts || {};
		const standalone = !code;
		const { foldPick, locChips } = B;
		const dl = deviceLoc();
		const st = {
			code, scanMode, location_id: String((dl || S.data.locations[0] || {}).id || ''), product_group_id: '',
			qu_id: String(B.unitFor('item')), touched: {}, shelf: {}, picture: null, standalone
		};
		const unitName = (v) => quName(v, 1) || '?';
		const locName = (v) => (loc(v) || {}).name || 'None';
		const grpName = (v) => (v && (grp(v) || {}).name) || 'Ungrouped';
		const carryOn = scanMode === 'purchase' && code;
		const sheet = openSheet(`
			<div class="grab"></div>
			<div class="edit-head np-head">
				<button type="button" class="thumb lg add-pic" data-act="np-photo" title="Add a picture">${icon('camera')}</button>
				<div class="field"><label for="np-name">Name</label><input id="np-name" form="np-form" data-f="name" maxlength="120" autocomplete="off" required placeholder="Oat milk">${code ? `<small class="muted">Barcode ${esc(code)}</small>` : ''}</div>
			</div>
			<small class="amber-text np-taken" id="np-taken" hidden></small>
			<form id="np-form">
				${C.productBrand ? `<div class="field"><label for="np-brand">Brand</label><input id="np-brand" data-f="brand" maxlength="80" autocomplete="off" list="np-brands">${B.brandList('np-brands')}</div>` : ''}
				${aiReady() && B.ai ? `<button type="button" class="btn ghost block" data-act="np-ai">${icon('sparkle')}Identify with Gemini</button>` : ''}
				${foldPick('product_group_id', 'Product group', grpName(''), `${S.data.groups.map((g) => `<button type="button" class="chip" data-v="${g.id}">${esc(g.name)}</button>`).join('')}<button type="button" class="chip on" data-v="">Ungrouped</button>`)}
				${foldPick('location_id', 'Default location', locName(st.location_id), locChips(st.location_id))}
				${foldPick('qu_id', 'Stock unit', unitName(st.qu_id), S.data.qus.map((q) => `<button type="button" class="chip ${String(q.id) === st.qu_id ? 'on' : ''}" data-v="${q.id}">${esc(q.name)}</button>`).join(''))}
				<div class="field"><label for="np-days">Due after (days)</label><input id="np-days" data-f="days" type="number" min="0" inputmode="numeric"></div>
				${standalone ? `<label class="switch"><input type="checkbox" id="np-stock" checked><span>Add to stock</span></label>
				<div class="field" id="np-amount-field"><label for="np-amount">Amount</label><input id="np-amount" type="number" min="0" step="any" inputmode="decimal" value="1">
					<div class="np-conv" id="np-conv" hidden><span class="faint">or</span><input id="np-conv-n" type="number" min="0" step="any" inputmode="decimal" aria-label="Weight in another unit"><select id="np-conv-qu" aria-label="Unit"></select></div></div>
				${labels() ? '<label class="switch"><input type="checkbox" id="np-print" checked><span>Print label</span></label>' : ''}` : ''}
				<div class="dlg-btns"><button type="button" class="btn" data-act="close-sheet">Cancel</button><button type="submit" class="btn primary" data-act="np-save">${carryOn ? `${icon('cart')}Create &amp; add` : 'Create'}</button></div>
			</form>`);
		sheet._np = st;
		// Picked or suggested: on in its row, and named in the folded field
		const show = (k, v, fold) =>
		{
			st[k] = String(v);
			const row = sheet.querySelector(`[data-pick="${k}"]`);
			row.querySelectorAll('[data-v]').forEach((c) => c.classList.toggle('on', c.dataset.v === st[k]));
			const field = row.closest('.pick-field');
			field.querySelector('[data-fold] span').textContent = k === 'location_id' ? locName(st[k]) : k === 'qu_id' ? unitName(st[k]) : grpName(st[k]);
			if (fold) B.foldTo(field, false);
			if (k === 'qu_id' && sheet._weigh) sheet._weigh();
			if (k === 'product_group_id') dueHint();
		};
		// Left blank, Due after follows the group's due-date strategy: said in the field
		const dueHint = () =>
		{
			const strategy = B.groupStrategy(grp(st.product_group_id));
			$('#np-days', sheet).placeholder = strategy === 'not_required' ? 'No due date'
				: strategy !== 'user_entry' && aiReady() && B.ai ? 'Gemini estimates' : 'Ask when saving';
		};
		dueHint();
		sheet._show = show;
		sheet.addEventListener('click', (e) =>
		{
			const toggle = e.target.closest('[data-fold]');
			if (toggle)
			{
				const field = toggle.closest('.pick-field');
				const open = !field.classList.contains('open');
				sheet.querySelectorAll('.pick-field.open').forEach((f) => B.foldTo(f, false));
				B.foldTo(field, open);
			}
			const chip = e.target.closest('[data-pick] [data-v]');
			if (chip)
			{
				const k = chip.parentNode.dataset.pick;
				st.touched[k] = true;
				show(k, chip.dataset.v, true);
			}
		});
		// Until the user picks them, the group and unit follow the name, as a looked-up product's do
		// A name another product has: Basil Server (duplicate_names) takes it, with a hint to tell them apart;
		// grocy refuses it on save, so it's said here first
		const taken = () =>
		{
			const name = ($('#np-name', sheet).value || '').trim().toLowerCase();
			const brand = C.productBrand ? ($('#np-brand', sheet).value || '').trim().toLowerCase() : '';
			const same = name ? S.data.products.filter((p) => p.name.toLowerCase() === name) : [];
			const hint = $('#np-taken', sheet);
			// A brand none of them has tells it apart
			const clash = same.length && !(C.duplicateNames && brand && !same.some((p) => String(p.brand || '').trim().toLowerCase() === brand));
			hint.hidden = !clash;
			hint.textContent = !clash ? '' : !C.duplicateNames ? 'Another product is called this; pick another name'
				: C.productBrand ? 'Another product is called this; add a brand to tell them apart' : 'Another product is called this too';
		};
		sheet.addEventListener('input', (e) => { if (e.target.id === 'np-name' || e.target.id === 'np-brand') taken(); });
		$('#np-name', sheet).addEventListener('input', (e) =>
		{
			const name = e.target.value.trim();
			if (!name) return;
			const cat = B.categorize(name);
			const g = B.suggestGroup(cat, name);
			if (!st.touched.product_group_id) show('product_group_id', g ? g.id : '');
			if (!st.touched.qu_id) show('qu_id', B.unitFor(cat.unit));
		});
		// Without a barcode: Add to stock shows the amount, Print label (where labels are set up) says whether
		// one prints, and the button says both
		const stockSwitch = $('#np-stock', sheet), printSwitch = $('#np-print', sheet);
		const saveLabel = () =>
		{
			const add = stockSwitch.checked, print = !!(printSwitch && printSwitch.checked);
			$('#np-amount-field', sheet).hidden = !add;
			$('[data-act="np-save"]', sheet).innerHTML = print ? `${icon('printer')}${add ? 'Add' : 'Create'} &amp; print label` : add ? `${icon('plus')}Add` : 'Create';
		};
		if (stockSwitch) { stockSwitch.addEventListener('change', saveLabel); saveLabel(); }
		if (printSwitch) printSwitch.addEventListener('change', saveLabel);
		// A weight (a tenderloin in ounces): Amount says the unit and takes decimals, and the household's other
		// weight units can be typed beside it (1.2 lb fills in 19.2 oz); what's stored is in the stock unit
		const amountIn = $('#np-amount', sheet);
		if (amountIn)
		{
			const convN = $('#np-conv-n', sheet), convQu = $('#np-conv-qu', sheet);
			const fill = async () =>
			{
				const n = parseFloat(convN.value);
				if (!(n > 0)) return;
				const f = await weightFactor(convQu.value, st.qu_id);
				amountIn.value = String(Math.round(n * f * 100) / 100);
			};
			sheet._weigh = () =>
			{
				const w = weightOf(st.qu_id);
				$('label[for="np-amount"]', sheet).textContent = w ? `Weight (${w.abbr})` : 'Amount';
				const others = w ? S.data.qus.filter((q) => q.id != st.qu_id && weightOf(q.id)) : [];
				$('#np-conv', sheet).hidden = !others.length;
				const keep = convQu.value;
				convQu.innerHTML = others.map((q) => `<option value="${q.id}">${esc(weightOf(q.id).abbr)}</option>`).join('');
				if (others.some((q) => String(q.id) === keep)) convQu.value = keep;
				fill();
			};
			convN.addEventListener('input', fill);
			convQu.addEventListener('change', fill);
			// Typing the weight itself leaves the other unit behind
			amountIn.addEventListener('input', () => { convN.value = ''; });
			sheet._weigh();
		}
		if (opts.name)
		{
			const i = $('#np-name', sheet);
			i.value = String(opts.name).slice(0, 120);
			i.dispatchEvent(new Event('input', { bubbles: true }));
		}
		// Scans wait while it's open
		if (liveCam && !camForSheet) { camForSheet = true; liveCam.pause(true); }
		if (opts.photo)
		{
			npPicture(sheet, opts.photo);
			npIdentify($('[data-act="np-ai"]', sheet), sheet);
		}
		else setTimeout(() => $('#np-name', sheet).focus(), 50);
	}

	// Create product's first question, with Gemini on, as Add recipe asks: Identify with Gemini, from a photo
	// taken or chosen (it becomes the product's picture), or Enter manually. Resolves { photo }, 'manual' or null.
	async function chooseNewProduct(code)
	{
		let photo = null;
		const r = await dialog(`
			<h3>Create product</h3>
			<div class="import-hero">${icon('sparkle')}</div>
			<p class="faint import-say">Take a picture of it and Gemini fills in its name, brand, group, location and unit. The picture becomes its photo.${code ? `<br><small>Barcode ${esc(code)}</small>` : ''}</p>
			<div class="import-btns">
				<button class="btn primary" data-photo="camera">${icon('camera')}Identify with Gemini</button>
				<button class="btn" data-photo="file">${icon('image')}Choose a picture</button>
			</div>
			<input type="file" accept="image/*" capture="environment" hidden data-pick="camera">
			<input type="file" accept="image/*" hidden data-pick="file">
			<div class="dlg-btns"><button class="btn" data-dlg="cancel">Cancel</button><button class="btn" data-dlg="manual">Enter manually</button></div>`, (box, done) =>
		{
			box.querySelectorAll('[data-photo]').forEach((b) => b.addEventListener('click', () => box.querySelector(`[data-pick="${b.dataset.photo}"]`).click()));
			box.querySelectorAll('[data-pick]').forEach((f) => f.addEventListener('change', () =>
			{
				if (!f.files.length) return;
				photo = f.files[0];
				done('photo');
			}));
		});
		return r === 'photo' ? { photo } : r;
	}

	// Create product (a scan's unknown barcode) and New product: with Gemini on, asked first how it's filled in
	async function startNewProduct(code, scanMode, opts)
	{
		opts = opts || {};
		if (aiReady() && B.ai && !opts.name)
		{
			const how = await chooseNewProduct(code);
			if (!how) return;
			if (how.photo) opts = Object.assign({}, opts, { photo: how.photo });
		}
		openNewProduct(code, scanMode, opts);
	}
	B.on('sheet-close', () =>
	{
		if (!camForSheet) return;
		camForSheet = false;
		if (liveCam && !S.ui.prompting) liveCam.pause(false);
	});

	async function npPhoto()
	{
		const sheet = $('.sheet.open');
		const st = sheet && sheet._np;
		if (!st) return;
		const file = await B.photoMenu({ title: ($('#np-name', sheet).value || '').trim() || 'New product' });
		if (!file || file === 'remove') return;
		npPicture(sheet, file);
	}

	function npPicture(sheet, file)
	{
		sheet._np.picture = file;
		const slot = $('[data-act="np-photo"]', sheet);
		if (slot) slot.innerHTML = `<img alt="" src="${URL.createObjectURL(file)}">`;
	}

	// Identify with Gemini: a photo of the product (its picture, or one taken now, which becomes its picture) that
	// Gemini reads its name, brand, group, location and unit from. Android's ProductIdentify asks Gemini the same,
	// word for word: change both together.
	const IDENTIFY_MAX_EDGE = 1600;
	function identifyPrompt(groups, locations, units)
	{
		const listed = (names) => names.join(', ') || '(none)';
		return [
			'You are identifying a grocery or household product for Basil, a household\'s kitchen app, from the attached photo of it: its package, its label, or the item itself.',
			'If the photo doesn\'t show a product you can identify, answer with "found": false and, in "problem", one short sentence saying what you see instead. Otherwise "found" is true and "problem" is "".',
			'',
			'"name": what the household would call it on a shopping list: the product itself, with its variety or flavor, in title case. Leave out the brand, the size or weight, and marketing words: "Oat Milk", "Sharp Cheddar Cheese", "Honey Nut Cereal", "Bananas".',
			'"brand": the brand printed on it, as printed, in title case if it is printed in capitals. "" when it has none or it can\'t be read.',
			`"group": the product group it belongs in, exactly as written in this list, or "" when none fits: [${listed(groups)}].`,
			`"location": where the household would keep it, exactly as written in this list, or "" when none fits: [${listed(locations)}].`,
			`"unit": the unit its stock is counted in, exactly as written in this list: [${listed(units)}]. A packaged product is counted in pieces (a piece, an item, a pack or the like); a weight is only for loose food sold by weight. "" when none fits.`,
			'',
			'Answer only with JSON in exactly this shape:',
			'{"found": true, "problem": "", "name": "Oat Milk", "brand": "Oatly", "group": "Dairy", "location": "Fridge", "unit": "Piece"}'
		].join('\n');
	}
	const IDENTIFY_KEYS = ['found', 'problem', 'name', 'brand', 'group', 'location', 'unit'];
	const IDENTIFY_SCHEMA = {
		type: 'OBJECT', required: IDENTIFY_KEYS, propertyOrdering: IDENTIFY_KEYS,
		properties: Object.fromEntries(IDENTIFY_KEYS.map((k) => [k, { type: k === 'found' ? 'BOOLEAN' : 'STRING' }]))
	};
	// A name still in capitals, as a package prints it, in title case
	const titleCase = (t) => (t && t === t.toUpperCase() && /\p{L}/u.test(t) ? t.toLowerCase().replace(/(^|[\s(-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()) : t);
	const blobBase64 = (blob) => new Promise((resolve, reject) =>
	{
		const fr = new FileReader();
		fr.onload = () => resolve(String(fr.result).replace(/^data:[^,]*,/, ''));
		fr.onerror = () => reject(new Error('The picture couldn’t be read.'));
		fr.readAsDataURL(blob);
	});

	// [sheet] is the one just opened, not yet .open
	async function npIdentify(el, sheet)
	{
		sheet = sheet || $('.sheet.open');
		const st = sheet && sheet._np;
		if (!st || !el) return;
		if (!st.picture)
		{
			const file = await B.photoMenu({ title: ($('#np-name', sheet).value || '').trim() || 'New product' });
			if (!file || file === 'remove' || !sheet.isConnected) return;
			npPicture(sheet, file);
		}
		const label = el.innerHTML;
		el.disabled = true;
		el.innerHTML = '<span class="spinner"></span>Gemini is identifying it…';
		try
		{
			const blob = await B.shrinkImage(st.picture, IDENTIFY_MAX_EDGE, 0.85);
			const j = await B.ai.json(identifyPrompt(S.data.groups.map((g) => g.name), S.data.locations.map((l) => l.name), S.data.qus.map((q) => q.name)),
				0, IDENTIFY_SCHEMA, [{ mimeType: 'image/jpeg', data: await blobBase64(blob) }]);
			if (!sheet.isConnected) return;
			const name = titleCase(String(j.name || '').trim()).slice(0, 120);
			if (j.found === false || !name)
			{
				const problem = String(j.problem || '').trim().replace(/\.$/, '');
				throw new Error(problem ? `Gemini couldn't tell what it is: ${problem}.` : "Gemini couldn't tell what it is.");
			}
			const pick = (list, said) => list.find((x) => x.name.trim().toLowerCase() === String(said || '').trim().toLowerCase());
			const g = pick(S.data.groups, j.group), l = pick(S.data.locations, j.location), q = pick(S.data.qus, j.unit);
			// Its own picks win over the ones the name suggests
			if (g) st.touched.product_group_id = true;
			if (q) st.touched.qu_id = true;
			const nameIn = $('#np-name', sheet);
			nameIn.value = name;
			nameIn.dispatchEvent(new Event('input', { bubbles: true }));
			const brandIn = $('#np-brand', sheet);
			if (brandIn && j.brand) { brandIn.value = titleCase(String(j.brand).trim()).slice(0, 80); brandIn.dispatchEvent(new Event('input', { bubbles: true })); }
			if (g) sheet._show('product_group_id', g.id);
			if (l) { st.touched.location_id = true; sheet._show('location_id', l.id); }
			if (q) sheet._show('qu_id', q.id);
			// And how long it lasts, as for any new product's name
			el.innerHTML = '<span class="spinner"></span>Estimating shelf life…';
			const shelf = await B.ai.suggest(name).catch(() => ({}));
			if (!sheet.isConnected) return;
			delete shelf.product_group_id;
			delete shelf.location_id;
			st.shelf = shelf;
			const days = $('#np-days', sheet);
			if (shelf.default_best_before_days > 0 && !days.value) days.value = shelf.default_best_before_days;
		}
		catch (e) { toast((/^Gemini/.test(e.message) ? '' : 'Gemini: ') + e.message, { error: true }); }
		finally
		{
			el.disabled = false;
			el.innerHTML = label;
		}
	}

	async function saveNewProduct()
	{
		const sheet = $('.sheet.open');
		const st = sheet && sheet._np;
		if (!st) return;
		const name = ($('#np-name', sheet).value || '').trim().slice(0, 120);
		if (!name) { toast('What is it called?', { error: true }); return $('#np-name', sheet).focus(); }
		if (!C.duplicateNames && S.data.products.some((p) => p.name.toLowerCase() === name.toLowerCase()))
		{
			toast(`There's already a product named ${name}`, { error: true });
			return $('#np-name', sheet).focus();
		}
		const brand = C.productBrand ? ($('#np-brand', sheet).value || '').trim() : '';
		const days = parseInt($('#np-days', sheet).value, 10);
		const fields = Object.assign({}, st.shelf, {
			name, location_id: parseInt(st.location_id, 10) || null, product_group_id: parseInt(st.product_group_id, 10) || null,
			qu_id: parseInt(st.qu_id, 10) || null, brand: brand || null
		});
		const freezer = (loc(fields.location_id) || {}).is_freezer == 1;
		// Typed days win; in a freezer they're its frozen shelf life too
		if (days > 0)
		{
			fields.default_best_before_days = days;
			if (freezer) fields.default_best_before_days_after_freezing = days;
		}
		const addStock = st.standalone && $('#np-stock', sheet).checked;
		const print = st.standalone && labels() && !!($('#np-print', sheet) || {}).checked;
		const amount = parseFloat($('#np-amount', sheet) ? $('#np-amount', sheet).value : '') || 0;
		if (addStock && !(amount > 0)) { toast(weightOf(st.qu_id) ? 'How much does it weigh?' : 'How many?', { error: true }); return $('#np-amount', sheet).focus(); }
		// The stock's due date. Without days, the group's due-date strategy decides, as a purchase scan's: asked
		// (User entry), Gemini's estimate (AI estimate; asked without Gemini), or none (Not required). Settled
		// before anything is made, so Cancel makes nothing; and never booked without one on a shelf life of 0.
		let due = null;
		if (addStock && days > 0) due = iso(addDays(today(), days));
		else if (addStock)
		{
			const strategy = B.groupStrategy(grp(fields.product_group_id));
			if (strategy === 'not_required')
			{
				due = NEVER;
				fields.default_best_before_days = -1;
			}
			else
			{
				if (strategy !== 'user_entry' && aiReady() && B.ai)
				{
					const btn = $('[data-act="np-save"]', sheet);
					const label = btn.innerHTML;
					btn.disabled = true;
					btn.innerHTML = '<span class="spinner"></span>Estimating shelf life…';
					try
					{
						const shelf = await B.ai.suggest(name);
						delete shelf.location_id;
						delete shelf.product_group_id;
						const est = freezer && shelf.default_best_before_days_after_freezing > 0 ? shelf.default_best_before_days_after_freezing : shelf.default_best_before_days;
						if (est > 0)
						{
							Object.assign(fields, shelf);
							if (freezer) fields.default_best_before_days_after_freezing = est;
							due = iso(addDays(today(), est));
						}
					}
					catch (e) { /* asked instead */ }
					finally { btn.disabled = false; btn.innerHTML = label; }
					if (!sheet.isConnected) return;
				}
				if (!due)
				{
					buzz([0, 150, 100, 150]);
					due = await prompt(() => dateDialog({ title: 'Set Expiration', body: name, start: iso(today()) }));
					if (!due) return;
				}
			}
		}
		closeSheet();
		const { code } = st;
		if (code) loading('Creating product…', code);
		let id;
		try
		{
			id = await B.createProduct(fields);
			if (code)
			{
				try { await post('/objects/product_barcodes', { product_id: id, barcode: code, amount: 1 }); }
				catch (e) { await del(`/objects/products/${id}`).catch(() => {}); throw e; }
			}
		}
		catch (e)
		{
			const msg = cantReach(e) ? B.UNREACHABLE : "Couldn't create the product: " + (e.message || 'HTTP ' + e.status);
			if (code) return fail(msg, code, { server: isServerError(e) });
			return toast(msg, { error: true });
		}
		// Typed in by a person, so there's nothing for To review to catch: it starts looked over
		if (C.productReview) await post('/basil/products/recent/reviewed', { product_ids: [id] }).catch(() => {});
		// Asked for in the sheet: not asked again after the purchase
		asked.add(String(id));
		if (st.picture) await setProductPicture(id, st.picture).catch((e) => toast("Couldn't add the photo: " + e.message, { error: true }));
		await loadStock().catch(() => {});
		if (code && st.scanMode === 'purchase' && mode().id === 'purchase' && !S.ui.transfer)
		{
			return doScan(code, { again: true, here: true });
		}
		if (code) { S.ui.result = null; paintResult(); }
		if (st.standalone) return bookNewProduct(id, name, { addStock, print, amount, due, locId: fields.location_id, quId: fields.qu_id });
		toast(`Created ${name}`);
		if (S.route !== 'scan') renderView();
	}

	// New product (no barcode): its stock, due "due after" days from today, and with Print label on (only
	// offered where labels are set up) its label: the stock entry's, else the product's. Leftovers prints the same way.
	async function bookNewProduct(id, name, o)
	{
		let text = `Created ${name}`, entryId = null;
		if (o.addStock)
		{
			const body = { amount: o.amount, transaction_type: 'purchase' };
			if (o.locId) body.location_id = o.locId;
			if (o.due) body.best_before_date = o.due;
			try
			{
				const log = await post(`/stock/products/${id}/add`, body);
				const first = Array.isArray(log) && log[0];
				const where = loc(first && first.location_id || o.locId);
				text = `Added ${name} (${amountText(o.amount, o.quId)})${where ? ' to ' + where.name : ''}`
					+ (o.due && o.due !== NEVER ? ', due ' + fmtDay(parseDay(o.due), { weekday: 'short', month: 'short', day: 'numeric' }) : '');
				if (o.print)
				{
					const ents = await get(`/stock/products/${id}/entries`).catch(() => []);
					const e = ents.find((x) => first && x.stock_id === first.stock_id) || ents[0];
					entryId = e ? e.id : null;
				}
			}
			catch (e)
			{
				await loadStock().catch(() => {});
				renderView();
				return toast(`Created ${name}, but couldn't add it to stock: ` + (cantReach(e) ? B.UNREACHABLE : e.message || 'HTTP ' + e.status), { error: true });
			}
		}
		if (o.print)
		{
			let printed = false;
			try { await (entryId ? printEntry(entryId) : printProduct(id)); printed = true; sound('printed'); }
			catch (e) { /* said in the toast */ }
			text += printed ? ' · label printing' : ' · the label didn’t print';
		}
		toast(text);
		await loadStock().catch(() => {});
		renderView();
	}

	// ---------------------------------------------------------------- events

	B.views.scan = renderScan;

	Object.assign(actions, {
		'scan-mode': (el) => { S.ui.scanMode = el.dataset.id; S.ui.scanOnce = null; S.ui.result = null; buzz(10); renderView(); },
		// A second tap on the chosen one turns it off
		'scan-sub': (el) => { S.ui.scanOnce = S.ui.scanOnce === el.dataset.id ? null : el.dataset.id; buzz(10); paintSub(); },
		'cam-start': () => startLiveCam(),
		'result-close': () => { if (S.ui.link) cancelLink(); else { S.ui.result = null; paintResult(); } },
		'r-qty': () => changeQty(),
		'r-due': () => changeDue(),
		'r-used': () => changeUsed(),
		'r-print': () => S.ui.result && printPurchase(S.ui.result),
		'r-open': () => openAfterPurchase(),
		'r-link': () => startLink(),
		'r-undo': () => undoResult(S.ui.result),
		'r-shop': () => shopFromResult(),
		'r-block': () => blockFromResult(),
		'r-photo': () => addPhoto(S.ui.result, !matchMedia('(pointer: fine)').matches),
		'link-cancel': () => cancelLink(),
		'scan-undo': (el) => undoResult(S.ui.scans.find((x) => String(x.tid) === el.dataset.id)),
		transfer: () => startTransfer(),
		'transfer-end': () => endTransfer(),
		leftovers: () => openLeftovers(),
		'lo-pick': (el) => { $('#lo-name').value = el.dataset.name; loChip(el); },
		'lo-custom': (el) =>
		{
			const i = $('#lo-name');
			if (!$('#lo-name-field').hidden && el.classList.contains('on')) return i.focus();
			i.value = '';
			$('#lo-name-field').hidden = false;
			loChip(el);
			i.focus();
		},
		'lo-add': () => addLeftover(),
		'r-create': () => { const r = S.ui.result; if (r && r.unknown) startNewProduct(r.code, r.mode); },
		// No barcode: on Scan's and Stock's headers, and Stock's "no matching items" with the search as its name
		'new-product': (el) => startNewProduct('', null, { name: el.dataset.name || '' }),
		'np-photo': () => npPhoto(),
		'np-ai': (el) => npIdentify(el),
		// Enter in the name too: the form's implicit submit clicks this button
		'np-save': () => saveNewProduct(),
		produce: () => B.openProduce({ mode: S.ui.transfer ? 'transfer' : mode().id })
	});

	document.addEventListener('keydown', (e) =>
	{
		if (e.target.id === 'scan-input' && e.key === 'Enter')
		{
			const code = e.target.value;
			e.target.value = '';
			doScan(code, { again: true });
		}
	});

	// Keep a hardware (keyboard wedge) scanner's input landing in the scan field
	document.addEventListener('keydown', (e) =>
	{
		if (S.route !== 'scan' || $('.sheet.open') || $('.dlg-scrim')) return;
		const input = $('#scan-input');
		if (input && document.activeElement !== input && /^[\w-]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))
		{
			input.focus();
		}
	}, true);

	B.on('leave', (prev, next) => { if (next !== 'scan' && liveCam) liveCam.stop('left'); });
	B.on('route', () => resumeLiveCam());
	B.on('hidden', () => { if (liveCam) liveCam.stop('hidden'); });
	B.on('visible', () => resumeLiveCam());

	Object.assign(B, { productByBarcode, doScan, startLiveCam, resumeLiveCam, addPhoto, shelfLife, deviceLoc, scanMode: mode, MODES });
})(window.Basil);
