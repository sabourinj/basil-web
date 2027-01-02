/* Basil Web: cooking mode. A recipe full screen, one step at a time, large, to swipe through (or the arrow
 * keys, or the buttons), with step N of M, the ingredients a tap away, and the screen kept awake (Wake Lock)
 * while it's open. Leaving full screen (Esc) leaves it too. Loaded after recipes.js. */
(function (B)
{
	'use strict';
	const { S, get, esc, $, nf, icon, toast } = B;

	// The one open, if any
	let K = null;

	async function open(id)
	{
		const r = B.recipeOf(id);
		if (!r || K) return;
		// Full screen right away, while the tap still counts; it may be refused (an iPhone has none for a
		// page), and cooking mode works without it
		const root = document.documentElement;
		const asked = !document.fullscreenElement && root.requestFullscreen
			? root.requestFullscreen({ navigationUI: 'hide' }).then(() => true, () => false) : Promise.resolve(false);
		const leave = () => asked.then((on) => { if (on && document.fullscreenElement) document.exitFullscreen().catch(() => {}); });
		let steps, ingredients;
		try
		{
			const [st, resolved, texts] = await Promise.all([B.loadSteps(id), get(`/objects/recipes_pos_resolved?query[]=recipe_id=${id}`), B.loadTextIngredients(id), B.loadConversions()]);
			steps = st;
			ingredients = resolved.map((x) => Object.assign(B.ingredientText(x), { note: x.note || '', group: (x.ingredient_group || '').trim() }))
				// Text-only ingredients last: linked to no product, so no stock is checked or used for them
				.concat(texts.map((g) => ({ name: g.name, amount: g.amount_text || '', note: g.note || '', group: '', text: true })));
		}
		catch (e) { leave(); return toast("Couldn't open cooking mode: " + e.message, { error: true }); }
		if (!steps.length) { leave(); return toast(`${r.name} has no steps yet. Add them with Edit.`, { error: true }); }

		const el = document.createElement('div');
		el.className = 'cook';
		el.setAttribute('role', 'dialog');
		el.setAttribute('aria-modal', 'true');
		el.setAttribute('aria-label', `Cooking ${r.name}`);
		const servings = parseFloat(r.desired_servings || r.base_servings) || 1;
		const last = steps.length;  // the slide after the steps: done
		// The recipe's picture: the left third beside the steps on a wide screen, a slice behind the header on a phone
		const pic = r.picture_file_name && !window.BasilMockApi
			? B.imgTag('/files/recipepictures/' + B.b64(r.picture_file_name) + '?force_serve_as=picture&best_fit_width=1000&best_fit_height=1400') : '';
		if (pic) el.classList.add('has-pic');
		el.innerHTML = `
			${pic ? `<div class="cook-pic">${pic}</div>` : ''}
			<div class="cook-top">
				<button class="cook-btn" data-k="close" title="Leave cooking mode (Esc)" aria-label="Leave cooking mode">${icon('x')}</button>
				<div class="cook-title"><b>${esc(r.name)}</b><span data-k-count aria-live="polite"></span></div>
				<button class="cook-btn wide" data-k="ings" title="Ingredients (I)" aria-expanded="false">${icon('viewList')}<span>Ingredients</span></button>
			</div>
			<div class="cook-bar"><i></i></div>
			<div class="cook-view">
				<div class="cook-track">
					${steps.map((x, i) => `
						<section class="cook-step" aria-label="Step ${i + 1} of ${steps.length}">
							<div class="cook-n">${i + 1}</div>
							<p class="${x.length > 320 ? 'long' : x.length > 160 ? 'mid' : ''}">${esc(x)}</p>
						</section>`).join('')}
					<section class="cook-step done" aria-label="Done">
						<div class="cook-n">${icon('check')}</div>
						<p>Enjoy your ${esc(r.name)}!</p>
						<div class="cook-end">
							${ingredients.some((g) => !g.text) && B.flag('STOCK') && B.can('recipes', 'edit') ? `<button class="btn primary" data-k="consume">${icon('dining')}Take the ingredients out of stock</button>` : ''}
							<button class="btn" data-k="close">Close</button>
							<button class="btn ghost" data-k="first">Back to step 1</button>
						</div>
					</section>
				</div>
			</div>
			<div class="cook-nav">
				<button class="cook-round" data-k="prev" title="Previous step (←)" aria-label="Previous step">${icon('chevL')}</button>
				<div class="cook-dots">${steps.map((_, i) => `<button data-k="go" data-i="${i}" aria-label="Step ${i + 1}"></button>`).join('')}</div>
				<button class="cook-round next" data-k="next" title="Next step (→)" aria-label="Next step">${icon('chevR')}</button>
			</div>
			<div class="cook-ings" aria-hidden="true">
				<div class="cook-ings-head"><b>Ingredients</b><span class="muted">${esc(nf.format(servings))} serving${servings === 1 ? '' : 's'} · tap one to tick it off</span>
					<button class="cook-btn" data-k="ings" aria-label="Close ingredients">${icon('x')}</button></div>
				${ingredients.length ? `<ul>${ingredients.map((g) => `<li><button data-k="tick"><span class="box">${icon('check', 'tiny')}</span>
					<span class="what"><b>${esc(g.name)}</b>${g.note || g.group ? `<small>${esc([g.group, g.note].filter(Boolean).join(' · '))}</small>` : ''}${g.text ? '<small>Not linked to stock</small>' : ''}</span><em>${esc(g.amount)}</em></button></li>`).join('')}</ul>`
					: '<p class="muted">This recipe has no ingredients listed.</p>'}
			</div>`;
		document.body.append(el);
		B.hydrateImages(el);
		root.classList.add('cooking');
		K = { id, el, i: 0, last, lock: null, full: false };

		el.addEventListener('click', onClick);
		document.addEventListener('keydown', onKey, true);
		document.addEventListener('visibilitychange', onVisible);
		document.addEventListener('fullscreenchange', onFullscreen);
		swipe(el.querySelector('.cook-view'));
		go(0, true);
		requestAnimationFrame(() => el.classList.add('open'));

		asked.then((on) => { if (K && on && document.fullscreenElement) K.full = true; });
		awake();
	}

	async function awake()
	{
		if (!K || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
		try
		{
			const lock = await navigator.wakeLock.request('screen');
			if (K) K.lock = lock;
			else lock.release().catch(() => {});
		}
		catch (e) { /* not allowed here: the screen sleeps as usual */ }
	}

	// The lock goes when the tab is hidden; it comes back with the tab
	function onVisible() { if (K && document.visibilityState === 'visible') awake(); }

	function onFullscreen()
	{
		if (!K) return;
		if (document.fullscreenElement) K.full = true;
		else if (K.full) { K.full = false; close(); }  // Esc, or the browser's own way out of full screen
	}

	function close()
	{
		if (!K) return;
		const { el, lock, full } = K;
		K = null;
		document.removeEventListener('keydown', onKey, true);
		document.removeEventListener('visibilitychange', onVisible);
		document.removeEventListener('fullscreenchange', onFullscreen);
		if (lock) lock.release().catch(() => {});
		if (full && document.fullscreenElement) document.exitFullscreen().catch(() => {});
		document.documentElement.classList.remove('cooking');
		el.classList.remove('open');
		setTimeout(() => el.remove(), 220);
	}

	function go(i, instant)
	{
		if (!K) return;
		K.i = Math.max(0, Math.min(K.last, i));
		const el = K.el;
		const track = el.querySelector('.cook-track');
		track.style.transition = instant ? 'none' : '';
		track.style.transform = `translateX(${-K.i * 100}%)`;
		const done = K.i === K.last;
		el.querySelector('[data-k-count]').textContent = done ? 'All done' : `Step ${K.i + 1} of ${K.last}`;
		el.querySelector('.cook-bar i').style.width = `${(Math.min(K.i + 1, K.last) / K.last) * 100}%`;
		el.querySelectorAll('.cook-dots button').forEach((b, n) => { b.classList.toggle('on', n === K.i); b.classList.toggle('past', n < K.i); });
		el.querySelector('[data-k="prev"]').disabled = K.i === 0;
		const next = el.querySelector('[data-k="next"]');
		next.disabled = done;
		next.classList.toggle('finish', K.i === K.last - 1);
		next.title = K.i === K.last - 1 ? 'Finish (→)' : 'Next step (→)';
		el.querySelectorAll('.cook-step').forEach((s, n) => s.setAttribute('aria-hidden', n === K.i ? 'false' : 'true'));
	}

	function ingredients(show)
	{
		if (!K) return;
		const panel = K.el.querySelector('.cook-ings');
		const on = show == null ? !panel.classList.contains('open') : show;
		panel.classList.toggle('open', on);
		panel.setAttribute('aria-hidden', on ? 'false' : 'true');
		K.el.querySelectorAll('[data-k="ings"]').forEach((b) => b.setAttribute('aria-expanded', on ? 'true' : 'false'));
	}

	function onClick(e)
	{
		const b = e.target.closest('[data-k]');
		if (!b || b.disabled || !K) return;
		const k = b.dataset.k;
		if (k === 'close') close();
		else if (k === 'prev') go(K.i - 1);
		else if (k === 'next') go(K.i + 1);
		else if (k === 'first') go(0);
		else if (k === 'go') go(parseInt(b.dataset.i, 10));
		else if (k === 'ings') ingredients();
		else if (k === 'tick') b.classList.toggle('ticked');
		else if (k === 'consume')
		{
			const id = K.id;
			close();
			setTimeout(() => B.cookRecipe(id), 240);
		}
	}

	function onKey(e)
	{
		if (!K) return;
		// A dialog over cooking mode (none yet) would have the keys
		if (e.target.closest && e.target.closest('.dlg')) return;
		const panelOpen = K.el.querySelector('.cook-ings.open');
		let done = true;
		if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && !panelOpen)) go(K.i + 1);
		else if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(K.i - 1);
		else if (e.key === 'Home') go(0);
		else if (e.key === 'End') go(K.last);
		else if (e.key === 'i' || e.key === 'I') ingredients();
		else if (e.key === 'Escape') { if (panelOpen) ingredients(false); else close(); }
		else done = false;
		if (done) { e.preventDefault(); e.stopPropagation(); }
	}

	// The step follows the finger, and goes on (or back) past a fifth of the width or with a flick
	function swipe(view)
	{
		let x0 = null, y0 = 0, t0 = 0, dx = 0, sideways = null, id = null;
		const track = view.querySelector('.cook-track');
		view.addEventListener('pointerdown', (e) =>
		{
			if (e.pointerType === 'mouse' && e.button !== 0) return;
			if (e.target.closest('button')) return;
			x0 = e.clientX; y0 = e.clientY; t0 = performance.now(); dx = 0; sideways = null; id = e.pointerId;
		});
		view.addEventListener('pointermove', (e) =>
		{
			if (x0 == null || e.pointerId !== id || !K) return;
			dx = e.clientX - x0;
			const dy = e.clientY - y0;
			if (sideways == null && Math.abs(dx) + Math.abs(dy) > 8)
			{
				sideways = Math.abs(dx) > Math.abs(dy);
				if (sideways) { view.setPointerCapture(id); track.style.transition = 'none'; }
			}
			if (!sideways) return;
			// Held back past either end
			const edge = (K.i === 0 && dx > 0) || (K.i === K.last && dx < 0);
			track.style.transform = `translateX(calc(${-K.i * 100}% + ${edge ? dx / 3 : dx}px))`;
		});
		const end = (e) =>
		{
			if (x0 == null || e.pointerId !== id || !K) return;
			const w = view.clientWidth || 1;
			const fast = Math.abs(dx) / Math.max(1, performance.now() - t0) > 0.5 && Math.abs(dx) > 30;
			if (sideways)
			{
				track.style.transition = '';
				if (dx < -w / 5 || (fast && dx < 0)) go(K.i + 1);
				else if (dx > w / 5 || (fast && dx > 0)) go(K.i - 1);
				else go(K.i);
			}
			x0 = null; sideways = null;
		};
		view.addEventListener('pointerup', end);
		view.addEventListener('pointercancel', end);
	}

	// Leaving the page (another tab of Basil, the back button) leaves cooking mode
	window.addEventListener('hashchange', close);

	B.cookMode = open;
})(window.Basil);
