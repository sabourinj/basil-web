/* Basil Web: Dashboards, a page past the tabs (More on phones, the side menu on wider screens).
 * Basil Server's figures over a period (/basil/dashboard, feature "dashboards"), each beside the
 * period of the same length just before, so you can see whether things are getting better: stock's
 * spending and what was thrown out, and each custom entity turned on for Dashboards in its settings.
 * The server names every figure and chart, so Basil for Android shows the same words.
 * Charts are inline SVG and plain bars: no libraries, so it works offline.
 * With Gemini on, a few words on the section shown, written from its figures by Basil Server
 * (/basil/dashboard/insights, feature "dashboard_insights").
 * Loaded after app.js (the shared core, Basil). */
(function (B)
{
	'use strict';
	const { C, S, get, esc, icon, topbar, renderView, toast, actions, prefs, aiAllowed } = B;

	// The periods to pick from, as Basil for Android has them
	const PERIODS = [{ days: 7, label: '7 days' }, { days: 30, label: '30 days' }, { days: 90, label: '90 days' }, { days: 365, label: 'Year' }];
	const DAYS_KEY = 'basil.dashboardDays';
	const days = () => { const d = parseInt(localStorage.getItem(DAYS_KEY), 10); return PERIODS.some((p) => p.days === d) ? d : 30; };

	// With more than one (stock, and each custom entity shown on Dashboards), one at a time, picked from a
	// dropdown and kept: its key, "stock" or "entity:<id>"
	const BOARD_KEY = 'basil.dashboardBoard';
	const pickedSection = (sections) => sections.find((s) => s.key === localStorage.getItem(BOARD_KEY)) || sections[0];

	// The server has them, and this user isn't None on the dashboards module (Basil Server 0.8.17)
	const shown = () => !!C.dashboards && B.can('dashboards', 'view');

	S.data.dashboard = S.data.dashboard || null;  // the last answer, for the period it was asked for
	let loading = null, failed = null;  // the period being fetched; the one that couldn't be

	async function loadDashboard()
	{
		const n = days();
		const board = await get(`/basil/dashboard?days=${n}`);
		if (n === days()) S.data.dashboard = board;
	}
	// Only while it's open: the figures are worked out from the whole stock journal
	B.loaders.push(() => (shown() && S.route === 'dashboards' ? loadDashboard().catch(() => {}) : Promise.resolve()));

	function reload()
	{
		failed = null;
		loading = loadDashboard().catch((e) => { failed = days(); toast(e.message, { error: true }); })
			.finally(() => { loading = null; if (S.route === 'dashboards') renderView(); });
	}

	// ---------------------------------------------------------------- insights

	// Gemini's few words on the section shown: the server has them (with its Gemini key, for a user allowed
	// AI), and this user turned Gemini on in Settings
	const insightsShown = () => !!C.dashboardInsights && aiAllowed() && !!prefs.ai;
	const insights = {};  // by "section|days": the answer, or { error }
	const asking = new Set();  // the same keys, while they're being fetched

	function loadInsights(section, n, refresh)
	{
		const k = `${section}|${n}`;
		if (asking.has(k)) return;
		asking.add(k);
		if (refresh) delete insights[k];
		get(`/basil/dashboard/insights?section=${encodeURIComponent(section)}&days=${n}${refresh ? '&refresh=1' : ''}`)
			.then((a) => { insights[k] = a; }, (e) => { insights[k] = { error: e.message || 'Couldn’t get Gemini’s view' }; })
			.finally(() => { asking.delete(k); if (S.route === 'dashboards') renderView(); });
	}

	function insightsCard(section, n)
	{
		const k = `${section.key}|${n}`;
		const a = insights[k];
		if (!a) loadInsights(section.key, n);  // answers after the figures are drawn
		const busy = asking.has(k);
		const again = `<button type="button" class="icon-btn dash-ins-again${busy ? ' spin' : ''}" data-act="dash-insights" data-section="${esc(section.key)}" title="Ask again" aria-label="Ask Gemini again" ${busy ? 'disabled' : ''}>${icon('refresh')}</button>`;
		let body;
		if (busy || !a) body = `<p class="faint dash-ins-wait">Reading the figures…</p>`;
		else if (a.error) body = `<p class="faint dash-ins-error">${esc(a.error)}</p>`;
		else if (!(a.insights || []).length) body = `<p class="faint dash-ins-wait">Nothing stands out in this period.</p>`;
		else body = `<ul class="dash-ins">${a.insights.map((i) =>
			`<li><span class="dash-ins-dot ${i.tone === 'good' || i.tone === 'bad' ? i.tone : ''}" aria-label="${i.tone === 'good' ? 'Good' : i.tone === 'bad' ? 'Needs a look' : 'Note'}"></span>${esc(i.text)}</li>`).join('')}</ul>`;
		const by = a && !a.error && !busy ? `<div class="faint dash-ins-by">Written by Gemini</div>` : '';
		return `<div class="card dash-insights" aria-live="polite">
			<div class="dash-ins-head">${icon('sparkle')}<h3>Insights</h3>${again}</div>${body}${by}</div>`;
	}

	// ---------------------------------------------------------------- numbers

	function fmt(v, kind, unit, currency)
	{
		if (v == null) return '—';
		const n = Number(v);
		if (kind === 'money') return new Intl.NumberFormat(C.locale, { style: 'currency', currency: currency || C.currency || 'USD', maximumFractionDigits: Math.abs(n) >= 100 ? 0 : 2 }).format(n);
		if (kind === 'percent') return new Intl.NumberFormat(C.locale, { maximumFractionDigits: n < 10 ? 1 : 0 }).format(n) + '%';
		const text = new Intl.NumberFormat(C.locale, { maximumFractionDigits: 1 }).format(n);
		return kind === 'amount' && unit ? `${text} ${unit}` : text;
	}

	// "the 30 days before", or "the year before"
	const before = (n) => (n === 365 ? 'the year before' : n === 7 ? 'the week before' : `the ${n} days before`);

	// How a figure compares with the period before: which way it went, and whether that's good
	function trend(k)
	{
		if (k.value == null || k.previous == null) return null;
		const d = Number(k.value) - Number(k.previous);
		if (Math.abs(d) < 1e-9) return { dir: 'same', good: null };
		const dir = d > 0 ? 'up' : 'down';
		return { dir, good: k.better ? k.better === dir : null };
	}

	// ---------------------------------------------------------------- KPIs

	function kpiTile(k, board)
	{
		const t = trend(k);
		const was = k.previous == null ? `Nothing ${before(board.days)}`
			: t && t.dir === 'same' ? `Same as ${before(board.days)}`
				: `Was ${fmt(k.previous, k.kind, k.unit, board.currency)} ${before(board.days)}`;
		const arrow = t && t.dir !== 'same' ? `<span class="dash-arrow ${t.good === true ? 'good' : t.good === false ? 'bad' : ''}" aria-label="${t.dir === 'up' ? 'Up' : 'Down'}${t.good === true ? ', better' : t.good === false ? ', worse' : ''}">${t.dir === 'up' ? '▲' : '▼'}</span>` : '';
		return `<div class="card dash-kpi">
			<div class="dash-kpi-label">${esc(k.label)}</div>
			<div class="dash-kpi-value">${esc(fmt(k.value, k.kind, null, board.currency))}${k.kind === 'amount' && k.unit && k.value != null ? ` <small>${esc(k.unit)}</small>` : ''}</div>
			<div class="dash-kpi-was">${arrow}${esc(was)}</div>
			${k.detail ? `<div class="dash-kpi-detail faint">${esc(k.detail)}</div>` : ''}
		</div>`;
	}

	// ---------------------------------------------------------------- charts

	// Colours by series: Thrown out is always red; the rest take turns
	const PALETTE = ['var(--accent)', 'var(--chart-2)', 'var(--warn)', 'var(--chart-4)', 'var(--chart-5)', 'var(--text-3)'];
	function colours(series)
	{
		let i = 0;
		return series.map((s) => (s.label === 'Thrown out' ? 'var(--danger)' : PALETTE[i++ % PALETTE.length]));
	}

	// Stacked bars, one per bucket, the highest figure at the top left
	function barChart(c, board)
	{
		const series = c.series || [];
		const n = board.buckets.length;
		const totals = board.buckets.map((_, i) => series.reduce((a, s) => a + (Number(s.values[i]) || 0), 0));
		const max = Math.max(0, ...totals);
		if (!max) return `<p class="faint dash-none">Nothing in this period</p>`;
		const W = 320, H = 132, top = 16, base = H - 20, gap = n > 20 ? 1 : 3;
		const bw = (W - gap * (n - 1)) / n;
		const col = colours(series);
		const every = Math.ceil(n / 7);  // a label under no more than about 7 bars
		const bars = board.buckets.map((b, i) =>
		{
			let y = base;
			const x = i * (bw + gap);
			const parts = series.map((s, j) =>
			{
				const v = Number(s.values[i]) || 0;
				if (!v) return '';
				const h = (v / max) * (base - top);
				y -= h;
				return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(h, 0.5).toFixed(1)}" rx="${Math.min(3, bw / 3).toFixed(1)}" fill="${col[j]}"></rect>`;
			}).join('');
			const tip = `${b.label}: ` + series.map((s) => `${series.length > 1 ? s.label + ' ' : ''}${fmt(s.values[i] || 0, c.kind, c.unit, board.currency)}`).join(', ');
			const label = i % every === 0 ? `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 4}" text-anchor="middle">${esc(b.label)}</text>` : '';
			return `<g><title>${esc(tip)}</title><rect x="${x.toFixed(1)}" y="${top}" width="${bw.toFixed(1)}" height="${base - top}" fill="transparent"></rect>${parts}</g>${label}`;
		}).join('');
		const legend = series.length > 1 ? `<div class="dash-legend">${series.map((s, j) => `<span><i style="background:${col[j]}"></i>${esc(s.label)}</span>`).join('')}</div>` : '';
		return `<svg class="dash-bars" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(c.title)}">
			<text class="dash-max" x="0" y="10">${esc(fmt(max, c.kind, c.unit, board.currency))}</text>
			<line x1="0" x2="${W}" y1="${base + 0.5}" y2="${base + 0.5}"></line>${bars}</svg>${legend}`;
	}

	// Rows, biggest first, each with a bar as long as its share of the biggest
	function breakdown(c, board)
	{
		const rows = c.rows || [];
		if (!rows.length) return `<p class="faint dash-none">Nothing in this period</p>`;
		const max = Math.max(...rows.map((r) => Number(r.value) || 0)) || 1;
		return `<div class="dash-rows">${rows.map((r) => `<div class="dash-row">
			<div class="dash-row-label"><span>${esc(r.label)}</span><b>${esc(fmt(r.value, c.kind, c.unit, board.currency))}</b></div>
			<div class="dash-row-bar"><i style="width:${Math.max(2, (100 * (Number(r.value) || 0)) / max).toFixed(1)}%"></i></div>
		</div>`).join('')}</div>`;
	}

	const chartCard = (c, board) => `<div class="card dash-chart"><h3>${esc(c.title)}</h3>${c.type === 'bars' ? barChart(c, board) : breakdown(c, board)}</div>`;

	// ---------------------------------------------------------------- page

	function renderDashboard(v)
	{
		const board = S.data.dashboard && S.data.dashboard.days === days() ? S.data.dashboard : null;
		if (!board && !loading && failed !== days()) reload();
		const period = `<div class="seg dash-period" role="group" aria-label="Period">${PERIODS.map((p) =>
			`<button type="button" class="${p.days === days() ? 'on' : ''}" data-act="dash-days" data-days="${p.days}" aria-pressed="${p.days === days()}">${esc(p.label)}</button>`).join('')}</div>`;
		const sections = board ? board.sections : [];
		const one = sections.length > 1 ? pickedSection(sections) : null;
		// The heading is the name of the dashboard on screen, as Shop's is the list's. With more than one it is
		// also the way to switch: the name and a chevron, with the dashboards' own picker laid over them. With
		// one it is plain text. The period sits on the right of the same row, below it where the row is narrow.
		const named = one || (sections.length === 1 ? sections[0] : null);
		const heading = one
			? `<span class="list-switch"><h2>${esc(one.title)}</h2>${icon('chevD')}<select data-act-change="dash-board" aria-label="${esc(`Dashboard: ${one.title}, switch dashboard`)}">${sections.map((s) =>
				`<option value="${esc(s.key)}" ${s === one ? 'selected' : ''}>${esc(s.title)}</option>`).join('')}</select></span>`
			: named ? `<h2>${esc(named.title)}</h2>` : '';
		const picker = `<div class="list-head dash-head">${heading}${period}</div>`;
		let body;
		if (!board && failed === days())
			body = `<div class="empty">${icon('alert')}<b>Couldn’t load the figures</b><div><button type="button" class="btn" data-act="dash-retry" style="margin-top:12px">${icon('refresh')}Try again</button></div></div>`;
		else if (!board) body = `<div class="stack">${'<div class="skeleton"></div>'.repeat(4)}</div>`;
		else if (!board.sections.length)
			body = `<div class="empty">${icon('chart')}<b>Nothing to show yet</b><div>Turn on Show on Dashboards in a custom entity’s settings to see it here.</div></div>`;
		else body = (one ? [one] : board.sections).map((s) => `
			${named ? '' : `<div class="section-label">${esc(s.title)}</div>`}
			${insightsShown() ? insightsCard(s, board.days) : ''}
			<div class="dash-kpis">${s.kpis.map((k) => kpiTile(k, board)).join('')}</div>
			<div class="grid dash-charts">${s.charts.map((c) => chartCard(c, board)).join('')}</div>`).join('')
			+ (board.sections.some((s) => s.entity_id != null) ? '' : `<p class="faint dash-hint">To see a custom entity here too, turn on Show on Dashboards in its settings.</p>`);
		v.innerHTML = `${topbar('Dashboards')}${picker}${body}`;
	}

	// ---------------------------------------------------------------- wiring

	B.pages.push({ id: 'dashboards', label: 'Dashboards', icon: 'chart', sub: 'Spending, waste and your lists over time', on: shown, view: renderDashboard });

	B.on('route', (r) => { if (r === 'dashboards' && S.loaded && shown() && !loading) reload(); });

	Object.assign(actions, {
		'dash-days': (el) =>
		{
			localStorage.setItem(DAYS_KEY, el.dataset.days);
			renderView();  // asks for the new period
		},
		'dash-retry': () => reload(),
		'dash-insights': (el) =>
		{
			loadInsights(el.dataset.section, days(), true);
			renderView();  // Reading the figures…
		}
	});

	document.addEventListener('change', (e) =>
	{
		if (e.target.dataset.actChange !== 'dash-board') return;
		localStorage.setItem(BOARD_KEY, e.target.value);
		renderView();
	});

	Object.assign(B, { loadDashboard });
})(window.Basil);
