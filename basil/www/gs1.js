/* Basil Web: GS1 2D codes, the QR codes (GS1 Digital Link) and Data Matrix codes that are replacing UPCs on
 * packages. Products carry both for years, so a plain UPC still works exactly as before.
 *
 * Two kinds are read:
 *  - Digital Link: an http(s) address, on any domain (the brand's own too), whose path holds /01/ and the
 *    14-digit GTIN: https://id.gs1.org/01/09506000134352/10/ABC?17=270131. The path may also hold /10/ (lot)
 *    and /21/ (serial), and the query 17 (expiry), 15 (best before), 16 (sell by) and 11 (produced).
 *  - Element strings, as a Data Matrix holds them: ]d2 (or ]Q3, ]C1, ]e0) or a leading GS, then 01 and the
 *    GTIN, then more fields. Variable-length fields end at a GS (ASCII 29), or at the end of the text when a
 *    scanner drops it. Plain text starting 01 and 14 digits, and the bracketed (01)...(17)..., are read too.
 * The GTIN must pass its check digit. Anything else, such as a marketing QR code, is not GS1: parse() gives
 * null, and the scan is treated as before (a URL is refused, never opened).
 *
 * The GTIN comes back as Basil stores barcodes: without the leading zeros of its 14 digits, down to UPC-A
 * (12), EAN-13 or EAN-8, so it's looked up like any scanned barcode, on grocy too. Dates are YYMMDD: day 00
 * is the month's last day, and the century follows GS1's sliding window around today.
 *
 * The same reader is basil-server's services/gs1.py and basil-android's Gs1Code.kt; the hub's
 * contract/gs1_cases.json holds the cases all three must agree on (the hub's contract tests run this file).
 * Plain functions only, loaded before scan.js. */
(function (root)
{
	'use strict';

	const GS = '\x1d';
	// Element strings' AIs whose length is fixed, by their first two digits: the AI and its data together
	// (GS1 General Specifications, the predefined length table). Every other field runs to a GS.
	const FIXED = { '00': 20, '01': 16, '02': 16, '03': 16, '04': 18, '11': 8, '12': 8, '13': 8, '14': 8, '15': 8,
		'16': 8, '17': 8, '18': 8, '19': 8, '20': 4, '31': 10, '32': 10, '33': 10, '34': 10, '35': 10, '36': 10, '41': 16 };
	const DATES = { '17': 'expiry', '15': 'best_before', '16': 'sell_by', '11': 'produced' };
	const TEXTS = { '10': 'lot', '21': 'serial' };
	const GTIN = /^[0-9]{14}$/;

	function checkDigitOk(code)
	{
		let total = 0;
		for (let i = code.length - 2, w = 3; i >= 0; i--, w = 4 - w) total += +code[i] * w;
		return (10 - total % 10) % 10 === +code[code.length - 1];
	}

	// 00000096385074 is 96385074, 00012345678905 is 012345678905 (UPC-A), 09506000134352 is 9506000134352
	function shortGtin(g)
	{
		if (g.startsWith('000000')) return g.slice(6);
		if (g.startsWith('00')) return g.slice(2);
		if (g.startsWith('0')) return g.slice(1);
		return g;
	}

	function decode(s)
	{
		try { return decodeURIComponent(s); }
		catch (e) { return s; }
	}

	function digitalLink(code)
	{
		const m = /^https?:\/\/[^/?#]*([^?#]*)(?:\?([^#]*))?/i.exec(code.trim());
		if (!m) return null;
		const parts = m[1].split('/').map(decode);
		const fields = {};
		for (let i = 0; i < parts.length; i++)
		{
			if (parts[i] !== '01' || !GTIN.test(parts[i + 1] || '')) continue;
			for (let j = i; j + 1 < parts.length; j += 2)
				if (!(parts[j] in fields)) fields[parts[j]] = parts[j + 1];
			break;
		}
		if (!('01' in fields)) return null;
		for (const pair of (m[2] || '').split('&'))
		{
			const at = pair.indexOf('=');
			const key = at < 0 ? pair : pair.slice(0, at);
			if (key in DATES && !(key in fields)) fields[key] = decode(at < 0 ? '' : pair.slice(at + 1));
		}
		return fields;
	}

	function bracketed(text)
	{
		const fields = {};
		const re = /\((\d{2,4})\)([^(]*)/g;
		let pos = 0, m;
		while ((m = re.exec(text)))
		{
			if (m.index !== pos) return null;
			if (!(m[1] in fields)) fields[m[1]] = m[2];
			pos = re.lastIndex;
		}
		return pos === text.length ? fields : null;
	}

	function elementString(code)
	{
		let text = code.replace(/^[ \r\n\t]+|[ \r\n\t]+$/g, '');
		if (text.startsWith('(')) return bracketed(text);
		text = text.replace(/^\](d2|Q3|C1|e0)/, '').replace(/^\x1d+/, '');
		if (!text.startsWith('01') || !GTIN.test(text.slice(2, 16))) return null;
		const fields = {};
		let i = 0;
		while (i < text.length)
		{
			if (text[i] === GS) { i++; continue; }
			const ai = text.slice(i, i + 2);
			const length = FIXED[ai];
			if (length)
			{
				if (!(ai in fields)) fields[ai] = text.slice(i + 2, i + length);
				i += length;
				continue;
			}
			let end = text.indexOf(GS, i);
			if (end < 0) end = text.length;
			if (ai in TEXTS && !(ai in fields)) fields[ai] = text.slice(i + 2, end);
			i = end;
		}
		return fields;
	}

	const pad = (n, w) => String(n).padStart(w, '0');

	// YYMMDD as an ISO date, or null: day 00 is the month's last day, and the century is the one that puts the
	// year within 49 years before or 50 after today (GS1's sliding window)
	function gs1Date(value, today)
	{
		if (!value || !/^[0-9]{6}$/.test(value)) return null;
		const yy = +value.slice(0, 2), month = +value.slice(2, 4);
		let day = +value.slice(4);
		const diff = yy - today.year % 100;
		const year = Math.floor(today.year / 100) * 100 + yy + (diff >= 51 ? -100 : diff <= -50 ? 100 : 0);
		if (month < 1 || month > 12) return null;
		const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
		if (day === 0) day = last;
		if (day > last) return null;
		return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
	}

	/* {gtin, expiry, best_before, sell_by, produced, lot, serial, due} for a GS1 code, or null for any other code.
	 * today ('2027-01-01' or a Date) is for the century of two-digit years; it defaults to now. */
	function parse(code, today)
	{
		code = String(code == null ? '' : code);
		const fields = /^\s*https?:\/\//i.test(code) ? digitalLink(code) : elementString(code);
		if (!fields || !GTIN.test(fields['01'] || '') || !checkDigitOk(fields['01'])) return null;
		const t = typeof today === 'string' ? { year: +today.slice(0, 4) } : { year: (today || new Date()).getFullYear() };
		const out = { gtin: shortGtin(fields['01']) };
		for (const ai in DATES) out[DATES[ai]] = gs1Date(fields[ai], t);
		for (const ai in TEXTS) out[TEXTS[ai]] = fields[ai] || null;
		out.due = out.expiry || out.best_before || out.sell_by;
		return out;
	}

	root.BasilGs1 = { parse, shortGtin, checkDigitOk };
})(typeof window !== 'undefined' ? window : this);
