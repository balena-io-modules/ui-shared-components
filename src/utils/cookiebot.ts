/// <reference types="cookiebot-sdk" />
// https://www.cookiebot.com/en/developer/

const COOKIEBOT_SCRIPT_ID = 'Cookiebot';
const COOKIEBOT_SCRIPT_SRC = 'https://consent.cookiebot.com/uc.js';

export interface LoadCookiebotOptions {
	cbid: string | undefined;
	/** Name prefixes of cookies to delete when statistics consent is declined. */
	removeCookies?: string[];
	/** Shows or hides Cookiebot's floating icon. Defaults to the Cookiebot Manager setting. */
	widgetEnabled?: boolean;
}

let options: LoadCookiebotOptions | undefined;
let script: HTMLScriptElement | undefined;
// Set once it's known there's no stored consent to wait for: the banner is
// shown (the user hasn't answered yet) or uc.js failed to load.
let hasNoStoredConsent = false;

export const isCookiebotEnabled = () => !!options?.cbid;

export const loadCookiebot = (opts: LoadCookiebotOptions) => {
	if (options != null) {
		return;
	}
	options = opts;
	if (!opts.cbid || document.getElementById(COOKIEBOT_SCRIPT_ID) != null) {
		return;
	}
	window.addEventListener('CookiebotOnDialogInit', () => {
		hasNoStoredConsent = true;
	});
	script = document.createElement('script');
	script.addEventListener('error', () => {
		hasNoStoredConsent = true;
	});
	script.id = COOKIEBOT_SCRIPT_ID;
	script.src = COOKIEBOT_SCRIPT_SRC;
	script.async = true;
	script.type = 'text/javascript';
	script.dataset.cbid = opts.cbid;
	if (opts.widgetEnabled != null) {
		script.dataset.widgetEnabled = String(opts.widgetEnabled);
	}
	document.head.appendChild(script);
};

export const hasStatisticsConsent = () =>
	!!window.Cookiebot?.hasResponse && !!window.Cookiebot.consent?.statistics;

export const waitForConsentReady = (timeoutMs: number) =>
	new Promise<boolean>((resolve) => {
		if (
			!isCookiebotEnabled() ||
			hasNoStoredConsent ||
			window.Cookiebot?.hasResponse
		) {
			resolve(hasStatisticsConsent());
			return;
		}
		// ConsentReady: consent stored on an earlier visit. DialogInit: the
		// banner is shown, so there is none. Script error: uc.js is blocked.
		// The timeout only covers uc.js loading slowly or hanging.
		const done = () => {
			window.clearTimeout(timer);
			window.removeEventListener('CookiebotOnConsentReady', done);
			window.removeEventListener('CookiebotOnDialogInit', done);
			script?.removeEventListener('error', done);
			resolve(hasStatisticsConsent());
		};
		const timer = window.setTimeout(done, timeoutMs);
		window.addEventListener('CookiebotOnConsentReady', done);
		window.addEventListener('CookiebotOnDialogInit', done);
		script?.addEventListener('error', done);
	});

const removeMatchingCookies = (prefixes: string[]) => {
	if (prefixes.length === 0) {
		return;
	}
	const hostParts = window.location.hostname.split('.');
	const domains = hostParts
		.map((_part, i) => hostParts.slice(i).join('.'))
		.filter((d) => d.includes('.'));
	for (const cookie of document.cookie.split(';')) {
		const name = cookie.split('=')[0]?.trim();
		if (!name || !prefixes.some((prefix) => name.startsWith(prefix))) {
			continue;
		}
		const expire = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
		document.cookie = expire;
		for (const domain of domains) {
			document.cookie = `${expire}; domain=.${domain}`;
		}
	}
};

export const onStatisticsConsentChange = (
	onChange: (granted: boolean) => void,
) => {
	let previous = hasStatisticsConsent();
	const handler = () => {
		const granted = hasStatisticsConsent();
		if (!granted) {
			removeMatchingCookies(options?.removeCookies ?? []);
		}
		if (previous && !granted) {
			// Running analytics clients can't be stopped in place.
			window.location.reload();
			return;
		}
		previous = granted;
		onChange(granted);
	};
	// ConsentReady reports a consent stored on an earlier visit, which may
	// arrive after subscribing.
	const events = [
		'CookiebotOnConsentReady',
		'CookiebotOnAccept',
		'CookiebotOnDecline',
	] as const;
	for (const event of events) {
		window.addEventListener(event, handler);
	}
	return () => {
		for (const event of events) {
			window.removeEventListener(event, handler);
		}
	};
};

export const renewCookieConsent = () => {
	window.Cookiebot?.renew();
};
