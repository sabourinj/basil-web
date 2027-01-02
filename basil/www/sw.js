/* Basil Web's service worker: keeps the app shell (the page, its scripts and styles, fonts, icons and the barcode
 * reader) so Basil opens with no connection. offline.js registers it as sw.js?v=<version>, from secure pages only.
 *
 * It never keeps the server's answers, or anything carrying a key: nothing under ./api, ./gemini, ./login or
 * ./logout, nothing from another origin, and no request with an API key, session or Authorization header.
 * offline.js keeps the server's answers itself, per account, in IndexedDB.
 *
 * Updates still reach browsers: the page and config.js come from the network first (the shell's copy only when
 * there's no answer), a file the add-on gave a ?v=<hash> address is kept under that address (a new version is a new
 * address), and other scripts and styles come from the network first too. Each version has its own cache, and an
 * older version's goes once this one takes over.
 *
 * Paths are relative to where it's served, so it works under Home Assistant's ingress path
 * (/api/hassio_ingress/<token>/) as well as at a site's root. */
'use strict';

const VERSION = new URL(self.location.href).searchParams.get('v') || 'dev';
const CACHE = 'basil-shell-' + VERSION;
const SCOPE = new URL(self.registration ? self.registration.scope : './', self.location.href);

const SHELL = [
	'./', 'config.js', 'manifest.webmanifest', 'basil.css',
	'offline-rules.js', 'app.js', 'offline.js', 'gs1.js', 'camera.js', 'lookup.js', 'stock.js', 'audit.js', 'shop.js', 'scan.js', 'produce.js',
	'plan.js', 'ai.js', 'ideas.js', 'recipes.js', 'cook.js', 'chores.js', 'entities.js', 'dashboard.js', 'activity.js', 'settings.js',
	'assets/basil-logo.png', 'assets/fonts/PlusJakartaSans.ttf', 'assets/fonts/JetBrainsMono.ttf',
	'assets/icons/favicon-32.png', 'assets/icons/favicon-64.png', 'assets/icons/apple-touch-icon.png', 'assets/icons/icon-192.png', 'assets/icons/icon-512.png',
	'assets/leaf/bottom-left.png', 'assets/leaf/core.png', 'assets/leaf/right.png', 'assets/leaf/top-left.png', 'assets/leaf/top.png',
	'assets/sounds/scan_error.ogg', 'assets/sounds/scan_printed.ogg', 'assets/sounds/scan_server_error.ogg', 'assets/sounds/scan_undone.ogg',
	'assets/produce/plu_codes.tsv',
	'assets/zxing-3.1.9/zxing-reader.js', 'assets/zxing-3.1.9/zxing_reader.wasm', 'assets/zxing-3.1.9/zxing-writer.js', 'assets/zxing-3.1.9/zxing_writer.wasm'
];

// Network-first waits this long before the kept copy answers instead (a connection that hangs rather than fails)
const PATIENCE = 4000;

self.addEventListener('install', (event) =>
{
	event.waitUntil((async () =>
	{
		const cache = await caches.open(CACHE);
		// One at a time, so a file that's missing (or the server's hiccup) doesn't keep the rest out
		await Promise.all(SHELL.map((path) => cache.add(new Request(new URL(path, SCOPE), { cache: 'reload' })).catch(() => {})));
		await self.skipWaiting();
	})());
});

self.addEventListener('activate', (event) =>
{
	event.waitUntil((async () =>
	{
		for (const name of await caches.keys()) if (name.startsWith('basil-shell-') && name !== CACHE) await caches.delete(name);
		await self.clients.claim();
	})());
});

// Where under Basil a request goes ('api/stock', 'app.js'), or null when it's not Basil's
function within(url)
{
	if (url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return null;
	return url.pathname.slice(SCOPE.pathname.length);
}

const SECRET_HEADERS = ['grocy-api-key', 'basil-session', 'basil-act-as', 'authorization', 'x-goog-api-key'];

function kept(request)
{
	if (request.method !== 'GET') return false;
	const url = new URL(request.url);
	const path = within(url);
	if (path == null) return false;
	if (/^(api|gemini)(\/|$)|^(login|logout)$/.test(path)) return false;
	if (SECRET_HEADERS.some((h) => request.headers.has(h))) return false;
	return true;
}

const usable = (res) => res && res.ok && res.type === 'basic';

async function put(request, res, key)
{
	const cache = await caches.open(CACHE);
	const url = new URL(key || request.url);
	// One copy of each file: an older ?v= address of it goes
	if (url.searchParams.has('v'))
	{
		for (const old of await cache.keys())
		{
			const o = new URL(old.url);
			if (o.pathname === url.pathname && o.href !== url.href) await cache.delete(old);
		}
	}
	await cache.put(key || request, res);
}

// The server's answer, kept for next time; the kept copy when there's none (or it takes longer than PATIENCE)
async function networkFirst(request, key, fallbacks)
{
	const cache = await caches.open(CACHE);
	const fromCache = async () =>
	{
		for (const k of [key || request].concat(fallbacks || []))
		{
			const hit = await cache.match(k, { ignoreSearch: true });
			if (hit) return hit;
		}
		return null;
	};
	const net = fetch(request).then((res) =>
	{
		if (usable(res)) put(request, res.clone(), key).catch(() => {});
		return res;
	});
	let timer;
	const slow = new Promise((ok) => { timer = setTimeout(ok, PATIENCE); }).then(fromCache);
	try
	{
		// Whichever comes first: the network, or (after PATIENCE) a kept copy
		const first = await Promise.race([net.catch(() => null), slow.then((hit) => hit || net)]);
		if (first) return first;
	}
	catch (e) { /* no network: the kept copy, below */ }
	finally { clearTimeout(timer); }
	const hit = await fromCache();
	if (hit) return hit;
	return net;
}

// A file whose address names its version (?v=<hash>), or a font, icon or the barcode reader: the kept copy first
async function cacheFirst(request)
{
	const cache = await caches.open(CACHE);
	const exact = await cache.match(request);
	if (exact) return exact;
	try
	{
		const res = await fetch(request);
		if (usable(res)) put(request, res.clone()).catch(() => {});
		return res;
	}
	catch (e)
	{
		const any = await cache.match(request, { ignoreSearch: true });
		if (any) return any;
		throw e;
	}
}

self.addEventListener('fetch', (event) =>
{
	const request = event.request;
	if (!kept(request)) return;
	const url = new URL(request.url);
	const path = within(url);
	if (request.mode === 'navigate' || path === '' || path === 'index.html')
	{
		// The page, under one name whatever its query (?signin=ok)
		event.respondWith(networkFirst(request, new URL('./', SCOPE).href, [new URL('index.html', SCOPE).href]));
		return;
	}
	if (path === 'config.js' || path === 'manifest.webmanifest')
	{
		event.respondWith(networkFirst(request, new URL(path, SCOPE).href));
		return;
	}
	if (url.searchParams.has('v') || path.startsWith('assets/'))
	{
		event.respondWith(cacheFirst(request));
		return;
	}
	if (/\.(js|css)$/.test(path))
	{
		event.respondWith(networkFirst(request));
	}
});
