/* Basil Web: reading barcodes with the camera. Loaded after app.js (the shared core, Basil). */
(function (B)
{
	'use strict';
	const { ASSETS, $, esc, icon, openSheet, closeSheet, on } = B;

	// ---------------------------------------------------------------- camera scanning
	// Reads barcodes from the camera the way the Android app's camera does: 2-D codes count
	// at once, 1-D codes once two frames in a row agree (to rule out a misread), and the same
	// code counts again only after a short wait. The browser's own BarcodeDetector reads them
	// where there is one (Chrome on Android); elsewhere zxing-wasm, shipped with Basil in
	// assets/, does, loaded the first time the camera opens.

	const CAM_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'code_93', 'itf', 'qr_code', 'data_matrix'];
	const CAM_2D = ['qr_code', 'data_matrix'];
	const ZXING = ASSETS + 'zxing-3.1.9/';
	const ZXING_FORMATS = ['EAN13', 'EAN8', 'UPCA', 'UPCE', 'Code128', 'Code39', 'Code93', 'ITF', 'QRCode', 'DataMatrix'];
	// From when the last scan finished: several of one product can be scanned in a row
	const SAME_CODE_REPEAT_MS = 2000;
	const POPUP_TIMEOUT_MS = 30000;
	// A camera nobody has scanned with for this long goes off, as on Android
	const IDLE_MS = 120000;
	let popupCam = null;
	let detectorPromise = null;

	// Why the camera can't scan in this browser at all, or '' if it can
	function cameraUnavailable()
	{
		if (!window.isSecureContext) return 'Scanning with the camera needs Basil opened over https.';
		if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return 'This browser can’t use a camera.';
		if (!('BarcodeDetector' in window) && typeof WebAssembly !== 'object') return 'This browser can’t read barcodes from a camera.';
		return '';
	}

	function getDetector()
	{
		if (!detectorPromise)
		{
			detectorPromise = (async () =>
			{
				if ('BarcodeDetector' in window)
				{
					const supported = await window.BarcodeDetector.getSupportedFormats().catch(() => []);
					const formats = CAM_FORMATS.filter((f) => supported.includes(f));
					if (formats.length) return new window.BarcodeDetector({ formats });
				}
				return zxingDetector();
			})();
			detectorPromise.catch(() => { detectorPromise = null; });
		}
		return detectorPromise;
	}

	function loadScript(src)
	{
		return new Promise((resolve, reject) =>
		{
			const el = document.createElement('script');
			el.src = src;
			el.onload = resolve;
			el.onerror = () => reject(new Error('Basil’s barcode reader couldn’t load.'));
			document.head.append(el);
		});
	}

	// zxing-wasm behind the same detect(video) as BarcodeDetector
	async function zxingDetector()
	{
		if (!window.ZXingWASM || !window.ZXingWASM.readBarcodes)
		{
			B.readerLoading = loadScript(ZXING + 'zxing-reader.js');
			await B.readerLoading;
		}
		const Z = window.ZXingWASM;
		// Basil's own copy of the WebAssembly, not the library's default CDN
		await Z.prepareZXingModule({
			overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? ZXING + path : prefix + path) },
			fireImmediately: true
		});
		const canvas = document.createElement('canvas');
		const ctx = canvas.getContext('2d', { willReadFrequently: true });
		return {
			async detect(video)
			{
				// Frames past 1280 pixels wide only slow the reader down
				const scale = Math.min(1, 1280 / video.videoWidth);
				const w = Math.round(video.videoWidth * scale), h = Math.round(video.videoHeight * scale);
				if (canvas.width !== w || canvas.height !== h)
				{
					canvas.width = w;
					canvas.height = h;
				}
				ctx.drawImage(video, 0, 0, w, h);
				const results = await Z.readBarcodes(ctx.getImageData(0, 0, w, h), { formats: ZXING_FORMATS, maxNumberOfSymbols: 4 });
				return results.filter((r) => r.isValid && r.text).map((r) =>
				{
					const pts = r.position ? [r.position.topLeft, r.position.topRight, r.position.bottomRight, r.position.bottomLeft] : [];
					const xs = pts.map((pt) => pt.x / scale), ys = pts.map((pt) => pt.y / scale);
					return {
						rawValue: r.text,
						format: /QRCode/.test(r.format) ? 'qr_code' : /DataMatrix/.test(r.format) ? 'data_matrix' : r.format,
						boundingBox: pts.length ? { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) } : null
					};
				});
			}
		};
	}

	function cameraErrorText(e)
	{
		const name = e && e.name;
		if (name === 'NotAllowedError' || name === 'SecurityError') return 'Camera access is blocked. Allow the camera for this site in the browser’s settings, then try again.';
		if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera was found.';
		if (name === 'NotReadableError' || name === 'AbortError') return 'The camera is busy in another app.';
		return (e && e.message) || 'The camera couldn’t start.';
	}

	// The code nearest the middle of the picture, when there are several
	function middleCode(codes, video)
	{
		const cx = video.videoWidth / 2, cy = video.videoHeight / 2;
		const dist = (c) => (c.boundingBox ? Math.hypot(c.boundingBox.x + c.boundingBox.width / 2 - cx, c.boundingBox.y + c.boundingBox.height / 2 - cy) : 0);
		return codes.reduce((a, b) => (dist(b) < dist(a) ? b : a));
	}

	// Starts a camera in a new element (cam.el). onCode gets each code read; while the
	// promise it returns is pending, nothing more is delivered. opts.onStop(why) runs once
	// when it stops: 'user' (its X), 'timeout', { error }, or the reason given to cam.stop().
	function startCamera(onCode, opts)
	{
		opts = opts || {};
		const el = document.createElement('div');
		el.className = 'cam';
		el.innerHTML = `
			<video playsinline muted autoplay></video>
			<div class="cam-frame"></div>
			<button class="cam-btn cam-close" type="button" title="Stop camera" aria-label="Stop camera">${icon('x')}</button>
			<button class="cam-btn cam-torch" type="button" title="Light" aria-label="Light" hidden>${icon('zap')}</button>
			<div class="cam-msg" hidden></div>`;
		const video = el.querySelector('video');
		const cam = { el, video, stream: null, stopped: false, busy: false, paused: false };
		let detector = null, track = null, torch = false, timer = 0, timeout = 0, idle = 0;
		const wake = () =>
		{
			clearTimeout(idle);
			if (opts.idle) idle = setTimeout(() => cam.stop('idle'), IDLE_MS);
		};
		// While paused (a prompt is open) the picture stays but nothing is read
		cam.pause = (on) =>
		{
			cam.paused = on;
			el.classList.toggle('paused', on);
			wake();
		};
		cam.wake = wake;
		let lastCandidate = null, lastDelivered = null, lastAt = 0;

		const release = () =>
		{
			clearTimeout(timer);
			clearTimeout(timeout);
			clearTimeout(idle);
			if (cam.stream) cam.stream.getTracks().forEach((t) => t.stop());
			video.srcObject = null;
		};
		cam.stop = (why) =>
		{
			if (cam.stopped) return;
			cam.stopped = true;
			release();
			if (opts.onStop) opts.onStop(why);
		};
		const fail = (e) =>
		{
			if (cam.stopped) return;
			const error = cameraErrorText(e);
			const msg = el.querySelector('.cam-msg');
			msg.textContent = error;
			msg.hidden = false;
			cam.stop({ error });
		};

		const deliver = (value) =>
		{
			cam.busy = true;
			wake();
			el.classList.add('hit');
			setTimeout(() => el.classList.remove('hit'), 400);
			Promise.resolve()
				.then(() => onCode(value))
				.catch(() => {})
				.finally(() => { cam.busy = false; lastAt = Date.now(); });
		};

		const tick = async () =>
		{
			if (cam.stopped) return;
			try
			{
				if (video.readyState >= 2 && video.videoWidth && !cam.paused)
				{
					const codes = (await detector.detect(video)).filter((c) => c.rawValue);
					const now = Date.now();
					if (cam.stopped) return;
					if (cam.busy)
					{
						// The repeat wait starts once the last scan is done
						if (lastDelivered) lastAt = now;
					}
					else if (!codes.length) lastCandidate = null;
					else
					{
						const best = middleCode(codes, video);
						const value = best.rawValue;
						const confirmed = CAM_2D.includes(best.format) || value === lastCandidate;
						lastCandidate = value;
						const tooSoon = value === lastDelivered && now - lastAt < SAME_CODE_REPEAT_MS;
						if (confirmed && !tooSoon)
						{
							lastDelivered = value;
							lastAt = now;
							deliver(value);
						}
					}
				}
			}
			catch (e)
			{
				// A frame that couldn't be read; the next one may be fine
			}
			if (!cam.stopped) timer = setTimeout(tick, 80);
		};

		el.querySelector('.cam-close').addEventListener('click', () => cam.stop('user'));
		el.querySelector('.cam-torch').addEventListener('click', (e) =>
		{
			torch = !torch;
			e.currentTarget.classList.toggle('on', torch);
			track.applyConstraints({ advanced: [{ torch }] }).catch(() => {});
		});
		video.addEventListener('playing', () => el.classList.add('live'));
		if (opts.timeout) timeout = setTimeout(() => cam.stop('timeout'), opts.timeout);

		(async () =>
		{
			try
			{
				detector = await getDetector();
				const stream = await navigator.mediaDevices.getUserMedia({
					audio: false,
					// 1-D barcodes need more pixels than a camera's smallest size
					video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
				});
				if (cam.stopped)
				{
					stream.getTracks().forEach((t) => t.stop());
					return;
				}
				cam.stream = stream;
				track = stream.getVideoTracks()[0];
				const caps = track.getCapabilities ? track.getCapabilities() : {};
				if (caps.focusMode && caps.focusMode.includes('continuous'))
				{
					track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
				}
				if (caps.torch) el.querySelector('.cam-torch').hidden = false;
				track.addEventListener('ended', () => fail(new Error('The camera stopped.')));
				video.srcObject = stream;
				video.play().catch(() => {});
				wake();
				tick();
			}
			catch (e)
			{
				fail(e);
			}
		})();
		return cam;
	}

	// A pop-up camera that reads one code, for the stock search
	function openCameraSheet(onCode, o)
	{
		o = o || {};
		const sheet = openSheet(`
			<div class="grab"></div>
			<h2>${esc(o.title || 'Scan a barcode')}</h2>
			<div id="cam-slot"></div>
			<p class="muted" style="text-align:center;margin:12px 0 4px">${esc(o.hint || 'Point the camera at a product’s barcode or Grocycode')}</p>`);
		const cam = startCamera((code) =>
		{
			B.buzz(30);
			closeSheet();
			return onCode(code);
		}, {
			timeout: POPUP_TIMEOUT_MS,
			onStop: (why) =>
			{
				if (popupCam === cam) popupCam = null;
				if (why === 'user' || why === 'timeout') closeSheet();
			}
		});
		popupCam = cam;
		const slot = sheet.querySelector('#cam-slot');
		if (slot) slot.replaceWith(cam.el);
	}

	// A pop-up camera that reads one code over an open sheet (a sheet would close it): resolves
	// the code, or null when it's closed or times out
	function scanDialog(o)
	{
		o = o || {};
		let cam = null;
		return B.dialog(`
			<h3>${esc(o.title || 'Scan a barcode')}</h3>
			<div data-cam-slot></div>
			<p class="muted" style="text-align:center;margin:4px 0 0">${esc(o.hint || 'Point the camera at the barcode')}</p>
			<div class="dlg-btns"><button class="btn" data-dlg="cancel">Cancel</button></div>`, (box, done) =>
		{
			cam = startCamera((code) =>
			{
				B.buzz(30);
				done({ code });
				return Promise.resolve();
			}, { timeout: POPUP_TIMEOUT_MS, onStop: (why) => { if (why === 'user' || why === 'timeout') done(null); } });
			box.querySelector('[data-cam-slot]').replaceWith(cam.el);
		}).then((r) =>
		{
			if (cam) cam.stop('closed');
			return r ? r.code : null;
		});
	}

	B.on('sheet-close', () => { if (popupCam) popupCam.stop('closed'); });
	B.on('hidden', () => { if (popupCam) closeSheet(true); });

	Object.assign(B, { cameraUnavailable, getDetector, loadScript, startCamera, openCameraSheet, scanDialog });
})(window.Basil);
