// Huntcraft v1.5.1: the launcher badge. Same behaviour as the Item Repair Hub badge: shown only in game, docked left of
// the RODEX icon (or left of the Item Repairs badge when that one is there), draggable, position remembered.
export const POSITION_KEY = 'launcher-position-v1';
const SIZE = 40, GAP = 4, FALLBACK = { right: 62, bottom: 28 };

export function badgeLauncher(api, toggle, pictures) {
	const button = document.createElement('button');
	button.type = 'button';
	button.title = 'Huntcraft (drag to move; Profile tab puts it back)';
	button.setAttribute('aria-label', 'Huntcraft');
	button.style.cssText = `position:fixed;z-index:9000;width:${SIZE}px;height:${SIZE}px;padding:0;margin:0;border:0;background:transparent no-repeat center/100% 100%;image-rendering:pixelated;cursor:grab;display:none;touch-action:none;user-select:none`;
	const picture = (name) => { button.style.backgroundImage = `url("${pictures[name]}")`; };
	picture('rest');
	for (const src of Object.values(pictures)) { const image = new Image(); image.src = src; }

	let inGame = false, disposed = false, saved = null, drag = null, moved = false, hover = false, rodex = null, timer = 0;
	const clamp = (v, max) => Math.max(0, Math.min(v, Math.max(0, max)));
	const visible = (el) => {
		if (!el || !el.isConnected || el.style.display === 'none') return null;
		const r = el.getBoundingClientRect();
		return r.width > 0 && r.height > 0 ? r : null;
	};
	const at = (x, y) => Object.assign(button.style, { left: clamp(x, innerWidth - SIZE) + 'px', top: clamp(y, innerHeight - SIZE) + 'px', right: 'auto', bottom: 'auto' });
	const neighbour = () => {
		const irh = document.querySelector('button[aria-label="Item Repairs"]');
		return irh && irh.dataset.dock === 'rodex' ? visible(irh) : null;
	};
	function place() {
		if (drag || !inGame) return;
		if (saved) { at(saved.x, saved.y); button.dataset.dock = 'saved'; return; }
		const n = neighbour();
		if (n) { at(n.left - GAP - SIZE, n.top + (n.height - SIZE) / 2); button.dataset.dock = 'irh'; return; }
		const r = visible(rodex);
		if (r) { at(r.left - GAP - SIZE, r.top + (r.height - SIZE) / 2); button.dataset.dock = 'rodex'; return; }
		Object.assign(button.style, { left: 'auto', top: 'auto', right: FALLBACK.right + 'px', bottom: FALLBACK.bottom + 'px' });
		button.dataset.dock = 'corner';
	}
	function show(on) {
		inGame = on;
		button.style.display = on ? '' : 'none';
		clearInterval(timer);
		timer = 0;
		if (on) { place(); timer = setInterval(place, 500); }
	}

	Promise.resolve(api.preferences.get(POSITION_KEY, null)).then((v) => {
		if (!disposed && !drag && Number.isFinite(v?.x) && Number.isFinite(v?.y)) { saved = { x: v.x, y: v.y }; place(); }
	}).catch(() => {});
	api.on('ui:append', (c) => { if (c?.name === 'RodexIcon') { rodex = c.host || null; place(); } });
	api.on('ui:remove', (c) => { if (c?.name === 'RodexIcon' && (!c.host || c.host === rodex)) { rodex = null; place(); } });
	api.on('map:enter', () => show(true));
	api.on('map:leave', () => show(false), { replay: false });
	try { api.on('exit', () => show(false), { replay: false }); } catch {}

	button.addEventListener('pointerenter', () => { hover = true; if (!drag) picture('hover'); });
	button.addEventListener('pointerleave', () => { hover = false; if (!drag) picture('rest'); });
	button.addEventListener('pointerdown', (event) => {
		if (event.button !== 0) return;
		event.stopPropagation();
		moved = false;
		picture('down');
		const r = button.getBoundingClientRect();
		drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: r.left, top: r.top };
		button.setPointerCapture(event.pointerId);
	});
	button.addEventListener('pointermove', (event) => {
		if (!drag || event.pointerId !== drag.id) return;
		event.stopPropagation();
		const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
		if (!moved && Math.hypot(dx, dy) < 5) return;
		if (!moved) { moved = true; picture(hover ? 'hover' : 'rest'); button.style.cursor = 'grabbing'; }
		at(drag.left + dx, drag.top + dy);
	});
	function finish(event) {
		if (!drag || event.pointerId !== drag.id) return;
		event.stopPropagation();
		const r = button.getBoundingClientRect();
		drag = null;
		button.style.cursor = 'grab';
		picture(hover ? 'hover' : 'rest');
		if (button.hasPointerCapture(event.pointerId)) button.releasePointerCapture(event.pointerId);
		if (moved) {
			saved = { x: Math.round(r.left), y: Math.round(r.top) };
			at(saved.x, saved.y);
			button.dataset.dock = 'saved';
			try { api.preferences.set(POSITION_KEY, saved); } catch { button.title = 'Position could not be saved; drag again to retry'; }
		}
	}
	button.addEventListener('pointerup', finish);
	button.addEventListener('pointercancel', finish);
	button.addEventListener('click', (event) => { event.stopPropagation(); if (moved) { moved = false; return; } toggle(); });
	addEventListener('resize', place);
	document.body.append(button);

	return {
		button,
		setRunning(on) { button.style.filter = on ? 'drop-shadow(0 0 3px #f2c14e)' : ''; },
		reset() { saved = null; place(); try { api.preferences.set(POSITION_KEY, null); } catch {} },
		dispose() { disposed = true; clearInterval(timer); removeEventListener('resize', place); button.remove(); },
	};
}
