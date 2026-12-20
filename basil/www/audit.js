/* Basil Web: the stock audit. Swipe each thing in stock "still here" or "gone", then remove
 * the gone ones from Grocy. Loaded after app.js (the shared core, Basil) and stock.js. */
(function (B)
{
	'use strict';
	const { C, S, post, get, esc, $, nf, icon, thumb, parseDay, daysUntil, loc, grp, amountText, loadStock, renderView, toast, actions, confirmDialog, brandMark, buzz } = B;

	let A = null;

	function shuffle(a)
	{
		for (let i = a.length - 1; i > 0; i--)
		{
			const j = Math.floor(Math.random() * (i + 1));
			[a[i], a[j]] = [a[j], a[i]];
		}
		return a;
	}

	// One card per product per location, from what the Stock list shows now
	function start()
	{
		const rows = B.scoped(B.productRows().filter((r) => B.matchesQuery(r, S.ui.q.trim())));
		const cards = [];
		for (const r of rows)
		{
			for (const l of r.locs)
			{
				if (S.ui.loc !== 'all' && String(l.id) !== S.ui.loc) continue;
				const ents = (S.data.entriesByProduct.get(String(r.p.id)) || []).filter((e) => String(e.location_id) === String(l.id));
				const first = ents.reduce((m, e) => (!m || (e.best_before_date || '') < (m.best_before_date || '') ? e : m), null);
				const bought = ents.reduce((m, e) => (e.purchased_date && (!m || e.purchased_date > m) ? e.purchased_date : m), null);
				cards.push({ r, p: r.p, locId: String(l.id), amount: l.amount, due: first && B.realDate(first.best_before_date) ? first.best_before_date : null, bought, whole: r.locs.length === 1 });
			}
		}
		const scope = [S.ui.loc !== 'all' && (loc(S.ui.loc) || {}).name, S.ui.group !== 'all' && (S.ui.group === 'none' ? 'Ungrouped' : (grp(S.ui.group) || {}).name),
			S.ui.q.trim() && `“${S.ui.q.trim()}”`, S.ui.onlyLow && 'Low stock'].filter(Boolean).join(' · ');
		A = { cards: shuffle(cards), pos: 0, gone: [], keep: new Set(), scope, stage: 'swipe', applied: false };
		const el = document.createElement('div');
		el.className = 'audit';
		el.id = 'audit';
		document.body.append(el);
		document.body.classList.add('auditing');
		render();
	}

	const fmtDate = (s) => parseDay(s).toLocaleDateString(C.locale, { month: 'short', day: 'numeric', year: 'numeric' });

	function boughtText(s)
	{
		const days = -daysUntil(s);
		const ago = days <= 0 ? 'today' : days === 1 ? 'yesterday' : days >= 60 ? `${Math.round(days / 30)} months ago` : `${days} days ago`;
		return `Bought ${fmtDate(s)} (${ago})`;
	}

	function dueText(s)
	{
		if (!s) return '';
		const d = daysUntil(s);
		if (d < -1) return `<span class="red">Expired ${-d} days ago</span>`;
		if (d === -1) return '<span class="red">Expired yesterday</span>';
		if (d === 0) return '<span class="red">Due today</span>';
		if (d === 1) return 'Due tomorrow';
		return 'Due ' + fmtDate(s);
	}

	const goneCards = () => A.gone.map((g, i) => (g ? A.cards[i] : null)).filter(Boolean);
	const goneCount = () => A.gone.filter(Boolean).length;

	function cardHtml(c, cls)
	{
		return `
			<div class="audit-card ${cls}">
				<div class="audit-photo">${c.p.picture_file_name || c.p._emoji ? thumb(c.p, 600, 'xl') : icon('box')}</div>
				<div class="stamp keep">Still here</div><div class="stamp gone">Gone</div>
				<h3>${esc(c.p.name)}</h3>
				<div class="muted">${esc((loc(c.locId) || {}).name || '')} · ${esc(amountText(c.amount, c.p.qu_id_stock))}</div>
				${c.bought ? `<div class="faint">${esc(boughtText(c.bought))}</div>` : ''}
				${c.due ? `<div class="faint">${dueText(c.due)}</div>` : ''}
			</div>`;
	}

	function render()
	{
		const el = $('#audit');
		if (!el || !A) return;
		const n = A.cards.length;
		const kept = A.gone.filter((g) => !g).length, gone = goneCount();
		const head = `
			<header class="topbar">
				<span class="brand">${brandMark()}</span>
				<h1 class="page-title">Stock audit</h1>
				<button class="icon-btn" data-act="audit-close" title="Leave the audit">${icon('x')}</button>
			</header>`;
		if (!n)
		{
			el.innerHTML = head + `<div class="empty">${icon('cards')}<b>Nothing to audit</b><div>${A.scope ? `Nothing is in stock in ${esc(A.scope)}.` : 'Nothing is in stock yet.'}</div>
				<div class="empty-btns"><button class="btn primary" data-act="audit-close">Done</button></div></div>`;
			return;
		}
		if (A.stage === 'review')
		{
			const list = goneCards();
			const done = A.pos >= n;
			const ticked = list.filter((c) => !A.keep.has(c)).length;
			el.innerHTML = head + `
				<div class="audit-body">
					<h2>Remove from stock?</h2>
					<p class="muted">${done ? "That's the whole deck. You swiped these gone; untick anything that's actually still there." : "You swiped these gone so far. Untick anything that's actually still there."}</p>
					<div class="stack">${list.map((c, i) => `
						<label class="card check-row"><input type="checkbox" data-review="${i}" ${A.keep.has(c) ? '' : 'checked'}>
							<span><b>${esc(c.p.name)}</b><small>${esc((loc(c.locId) || {}).name || '')} · ${esc(amountText(c.amount, c.p.qu_id_stock))}</small></span></label>`).join('')}</div>
					<p class="faint">Each is consumed at its location, so it stays in the stock history.</p>
					<div class="dlg-btns">
						<button class="btn" data-act="audit-back">${done ? 'Back to last card' : 'Keep auditing'}</button>
						<button class="btn danger" data-act="audit-apply" ${ticked ? '' : 'disabled'}>${A.busy ? '<span class="spinner"></span>' : ''}Remove ${ticked}</button>
					</div>
				</div>`;
			return;
		}
		if (A.stage === 'done')
		{
			el.innerHTML = head + `<div class="empty">${icon('checkCircle')}<b>${esc(A.doneTitle)}</b><div>${esc(A.doneBody)}</div>
				<div class="empty-btns"><button class="btn primary" data-act="audit-close">Done</button></div></div>`;
			return;
		}
		const c = A.cards[A.pos], next = A.cards[A.pos + 1];
		el.innerHTML = head + `
			<div class="audit-body">
				<div class="audit-top">
					<div><b>${A.pos + 1} of ${n}</b><div class="faint">${esc(A.scope || 'All stock')}</div></div>
					<span class="tag green">${icon('check', 'tiny')}${kept}</span><span class="tag red">${icon('x', 'tiny')}${gone}</span>
					${gone ? `<button class="btn ghost" data-act="audit-review">Review ${gone} gone</button>` : ''}
				</div>
				<div class="progress"><div style="width:${(A.pos / n * 100).toFixed(1)}%"></div></div>
				<div class="audit-deck">
					${next ? cardHtml(next, 'under') : ''}
					${cardHtml(c, 'top')}
				</div>
				<div class="audit-btns">
					<button class="btn danger-outline" data-act="audit-swipe" data-gone="1">${icon('x')}Gone</button>
					<button class="btn primary" data-act="audit-swipe" data-gone="0">${icon('check')}Still here</button>
				</div>
			</div>`;
		attachDrag(el.querySelector('.audit-card.top'), el.querySelector('.audit-card.under'));
	}

	function swipe(gone)
	{
		if (!A || A.pos >= A.cards.length) return;
		buzz(15);
		A.gone[A.pos] = gone;
		A.pos++;
		if (A.pos >= A.cards.length)
		{
			if (goneCount()) A.stage = 'review';
			else finish(`All ${A.cards.length} still here`, 'Every card was swiped still here, so stock already matches the shelves.');
		}
		render();
	}

	// Drag the top card sideways; past 30% of its width it flies off
	function attachDrag(card, under)
	{
		if (!card) return;
		let x0 = null, dx = 0;
		const set = (x, fly) =>
		{
			const w = card.offsetWidth || 300;
			const f = Math.max(-1, Math.min(1, x / (w * 0.3)));
			card.style.transition = fly ? 'transform .22s ease-in' : x === 0 ? 'transform .2s' : 'none';
			card.style.transform = `translateX(${x}px) rotate(${f * 14}deg)`;
			card.querySelector('.stamp.keep').style.opacity = Math.max(0, f);
			card.querySelector('.stamp.gone').style.opacity = Math.max(0, -f);
			card.style.borderColor = f > 0.05 ? 'var(--accent)' : f < -0.05 ? 'var(--danger)' : '';
			if (under)
			{
				under.style.transform = `scale(${0.94 + 0.06 * Math.abs(f)})`;
				under.style.opacity = 0.6 + 0.4 * Math.abs(f);
			}
		};
		card.addEventListener('pointerdown', (e) => { x0 = e.clientX; dx = 0; card.setPointerCapture(e.pointerId); });
		card.addEventListener('pointermove', (e) => { if (x0 != null) { dx = e.clientX - x0; set(dx); } });
		const up = () =>
		{
			if (x0 == null) return;
			x0 = null;
			if (Math.abs(dx) > (card.offsetWidth || 300) * 0.3)
			{
				set(Math.sign(dx) * window.innerWidth, true);
				setTimeout(() => swipe(dx < 0), 200);
			}
			else set(0);
		};
		card.addEventListener('pointerup', up);
		card.addEventListener('pointercancel', up);
	}

	function finish(title, body)
	{
		A.stage = 'done';
		A.doneTitle = title;
		A.doneBody = body;
	}

	async function apply()
	{
		if (A.busy) return;
		A.busy = true;
		render();
		const list = goneCards().filter((c) => !A.keep.has(c));
		const cache = new Map();
		const failed = [];
		let removed = 0;
		for (const c of list)
		{
			try
			{
				if (!cache.has(c.locId)) cache.set(c.locId, await get(`/stock/locations/${c.locId}/entries`));
				const there = cache.get(c.locId).filter((e) => e.product_id == c.p.id).reduce((s, e) => s + (parseFloat(e.amount) || 0), 0);
				if (there > 0) await post(`/stock/products/${c.p.id}/consume`, { amount: there, location_id: parseInt(c.locId, 10), transaction_type: 'consume', spoiled: false });
				else if (c.whole) await post(`/stock/products/${c.p.id}/inventory`, { new_amount: 0 });
				else throw new Error('nothing there');
				removed++;
			}
			catch (e)
			{
				failed.push(c.p.name);
			}
		}
		A.busy = false;
		A.applied = true;
		const kept = A.gone.filter((g) => !g).length + A.keep.size;
		finish(`Removed ${removed} item${removed === 1 ? '' : 's'} from stock`,
			`Your stock now matches the shelves. ${kept} confirmed still here.` + (failed.length ? ` These didn't go through: ${failed.join(', ')}. Check them in Stock.` : ''));
		render();
		await loadStock().catch(() => {});
		renderView();
	}

	async function close()
	{
		if (A && !A.applied && A.stage !== 'done' && goneCount())
		{
			const leave = await confirmDialog({ title: 'Leave the audit?', ok: 'Leave', cancel: 'Review them',
				body: `You've swiped ${goneCount()} gone. Nothing has changed in stock yet, and leaving drops them.` });
			if (!leave) { A.stage = 'review'; render(); return; }
		}
		A = null;
		const el = $('#audit');
		if (el) el.remove();
		document.body.classList.remove('auditing');
	}

	Object.assign(actions, {
		audit: () => start(),
		'audit-close': () => close(),
		'audit-swipe': (el) => swipe(el.dataset.gone === '1'),
		'audit-review': () => { A.stage = 'review'; render(); },
		'audit-back': () =>
		{
			if (A.pos >= A.cards.length)
			{
				// Undo the last swipe
				A.pos--;
				A.keep.delete(A.cards[A.pos]);
				A.gone.length = A.pos;
			}
			A.stage = 'swipe';
			render();
		},
		'audit-apply': () => apply()
	});

	document.addEventListener('change', (e) =>
	{
		if (!A || e.target.dataset.review == null) return;
		const c = goneCards()[parseInt(e.target.dataset.review, 10)];
		if (e.target.checked) A.keep.delete(c);
		else A.keep.add(c);
		render();
	});

	document.addEventListener('keydown', (e) =>
	{
		if (!A || A.stage !== 'swipe' || $('.dlg-scrim')) return;
		if (e.key === 'ArrowLeft') swipe(true);
		if (e.key === 'ArrowRight') swipe(false);
		if (e.key === 'Escape') close();
	});

	B.on('leave', () => { if (A) { A = null; const el = $('#audit'); if (el) el.remove(); document.body.classList.remove('auditing'); } });
})(window.Basil);
