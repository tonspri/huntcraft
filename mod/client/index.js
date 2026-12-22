// Huntcraft: an in-game Auto Combat window. Configure skills, hunting area, monsters and recovery inside the game,
// press Save & Start, and the character hunts as configured. See README.md.
import { createEngine, VERSION } from './engine-v1.7.2.js';
import { createUI } from './ui-v1.7.2.js';
import { badgeLauncher } from './launcher-v1.7.2.js';

export default async function init(parameters, api) {
	if (api?.version !== 1) throw new Error('Huntcraft requires client API 1');
	if (typeof api.ui?.window !== 'function' || typeof api.server?.request !== 'function') {
		console.error('[huntcraft] this app is too old for Huntcraft (needs plugin windows and server requests)');
		return false;
	}
	const here = (file) => new URL(file, import.meta.url).href;
	const log = (...a) => console.log('[huntcraft]', ...a);

	let catalog = {};
	try {
		const res = await fetch(here(`skills-v${VERSION}.json`));
		if (res.ok) catalog = (await res.json()).skills || {};
	} catch (err) {
		console.error('[huntcraft] skill catalog failed to load', err);
	}

	const pictures = {
		rest: here(`badge-rest-v${VERSION}.png`),
		hover: here(`badge-hover-v${VERSION}.png`),
		down: here(`badge-down-v${VERSION}.png`),
	};

	const engine = createEngine(api, { catalog, log });
	api.cleanup(() => engine.dispose());
	let badge = null;
	const ui = createUI(api, engine, { catalog, pictures, log, onResetBadge: () => badge?.reset() });
	api.cleanup(() => ui.dispose());

	badge = badgeLauncher(api, () => ui.toggle(), pictures);
	api.cleanup(() => badge.dispose());
	engine.subscribe((v) => badge.setRunning(v.running));

	if (typeof api.ui?.menuButton === 'function') {
		const add = (name, title, onClick) => {
			try { api.ui.menuButton({ background: `esc_hcr_${name}_a.bmp`, hover: `esc_hcr_${name}_b.bmp`, down: `esc_hcr_${name}_c.bmp`, title, onClick }); } catch (err) { console.error('[huntcraft] menu button', err); }
		};
		add('open', 'Huntcraft', () => ui.toggle());
	}

	log(`v${VERSION} ready: ${Object.keys(catalog).length} skills in the catalog`);
}
