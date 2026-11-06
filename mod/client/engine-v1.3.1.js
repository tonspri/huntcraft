// Huntcraft v1.3.1: the hunt engine.
//
// How a hunt works, all through the app's ordinary client API and the mod's own @huntcraft server script:
//  - Targets. Once a second the server lists the monsters around the player (gid, kind, cell, HP%, whether it is
//    after you). Every monster the hunt must leave alone -- not ticked, out of reach in Hold mode, or recently
//    unreachable -- is marked with api.monsters.friendly(gid), which keeps it out of api.actions.attackNearest().
//    So the game's own attack (client pathfinding, real attack packets) only ever picks a monster you chose.
//  - Movement. Roaming the map (toward the parts least visited, away from warps) and stepping back to a held spot
//    are walks the server plans with its
//    own pathfinding (unitwalk), instead of guessing directions.
//  - Skills. Skills are cast from your own Skill window (a double-click on the skill, as a player would), so no
//    hotbar slot is touched; the server still checks cooldowns,
//    SP, range and delays. A press counts only when the game confirms it: damage from that skill, or SP spent.
//    Support buffs aimed at yourself (Enchant Poison) are asked of the server, which casts them only when the
//    buff has run out.
//  - Recovery. Healing key, low-SP behaviour, a critical-HP stop, optional teleport.
// Everything is undone on Stop: friendly marks, the touch-targeting switch, the auto-target switch.

export const VERSION = '1.3.1';
export const PROFILE_PREFIX = 'profile-v1:';

export const HOTBAR_ROWS = [
	{ label: 'F1 – F9', start: 0, keys: ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9'] },
	{ label: '1 – 9', start: 9, keys: ['1', '2', '3', '4', '5', '6', '7', '8', '9'] },
	{ label: 'Q – O', start: 18, keys: ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O'] },
	{ label: 'A – L', start: 27, keys: ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'] },
];

// "Q" -> 18, "F5" -> 4, "3" -> 11 (the 1-9 row), "" -> null
export function slotForKey(raw) {
	const key = String(raw ?? '').trim().toUpperCase();
	if (!key) return null;
	for (const row of HOTBAR_ROWS) {
		const i = row.keys.indexOf(key);
		if (i >= 0) return row.start + i;
	}
	return null;
}
export function keyForSlot(slot) {
	for (const row of HOTBAR_ROWS) if (slot >= row.start && slot < row.start + 9) return row.keys[slot - row.start];
	return '?';
}

// Any single key: a hotbar key is pressed through the hotbar; anything else (a key you bound yourself, like C) is
// sent to the game as a key press.
export function validKey(raw) {
	const k = String(raw ?? '').trim().toUpperCase();
	return /^([A-Z0-9]|F([1-9]|1[0-2]))$/.test(k) ? k : '';
}

export const WEAPON_NAMES = ['Fist', 'Dagger', 'One-handed Sword', 'Two-handed Sword', 'One-handed Spear', 'Two-handed Spear',
	'One-handed Axe', 'Two-handed Axe', 'Mace', 'Two-handed Mace', 'Staff', 'Bow', 'Knuckle', 'Instrument', 'Whip', 'Book', 'Katar',
	'Revolver', 'Rifle', 'Gatling Gun', 'Shotgun', 'Grenade Launcher', 'Huuma Shuriken', 'Two-handed Staff'];
export const AMMO_NAMES = ['', 'Arrows', 'Throwing Daggers', 'Bullets', 'Shells', 'Grenades', 'Shuriken', 'Kunai', 'Cannonballs', 'Throwing Weapons'];
const listNames = (ids, names) => {
	const n = ids.map((i) => names[i] || `type ${i}`);
	return n.length <= 2 ? n.join(' or ') : `${n.slice(0, -1).join(', ')} or ${n[n.length - 1]}`;
};
// Why the gear in hand can't use this skill, or '' when it can (or the gear isn't known yet).
export function gearProblem(c, gear) {
	if (!c || !gear) return '';
	if (Array.isArray(c.w) && c.w.length && !c.w.includes(gear.w)) return `needs a ${listNames(c.w, WEAPON_NAMES)} (you hold ${gear.w ? `a ${WEAPON_NAMES[gear.w] || 'weapon'}` : 'no weapon'})`;
	if (Array.isArray(c.am) && c.am.length && (!c.am.includes(gear.at) || gear.ac <= 0)) return `needs ${listNames(c.am, AMMO_NAMES)} equipped`;
	return '';
}

export function defaultProfile() {
	return {
		v: 1,
		combat: { mode: 'priority', basicAttack: true, skills: [] },
		hunt: { mode: 'roam', holdReach: 2, defend: true, mobs: {} },
		recovery: {
			healKey: '', healHp: 50, healCd: 2,
			spLow: 15, spResume: 40, spMode: 'basic',
			critHp: 20, critTeleport: false,
			tpPref: 'skill', idleTp: true, idleTpSec: 20,
			stuckSec: 5, maxFails: 6,
			restOn: true, restHp: 35, restUntil: 90, restTeleport: true,
		},
		keys: { toggle: 'Quote' },
		savedAt: 0,
	};
}

const clampNum = (v, lo, hi, def) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : def);

// Accept anything the window or an older save gives and return a complete, valid profile.
export function normalizeProfile(raw) {
	const d = defaultProfile();
	const p = raw && typeof raw === 'object' ? raw : {};
	const c = p.combat || {}, h = p.hunt || {}, r = p.recovery || {}, k = p.keys || {};
	const skills = Array.isArray(c.skills) ? c.skills : [];
	const out = {
		v: 1,
		combat: {
			mode: c.mode === 'sequence' ? 'sequence' : 'priority',
			basicAttack: c.basicAttack !== false,
			skills: skills.slice(0, 12).filter((s) => s && Number.isInteger(Number(s.id)) && Number(s.id) > 0).map((s) => ({
				id: Number(s.id),
				use: ['attack', 'buff', 'self'].includes(s.use) ? s.use : 'attack',
				cond: ['always', 'thp_ge', 'thp_le', 'sp_ge', 'hp_le', 'mobs_ge'].includes(s.cond) ? s.cond : 'always',
				val: clampNum(s.val, 0, 100, 0),
				every: clampNum(s.every, 0, 600, 0),
				on: s.on !== false,
			})),
		},
		hunt: {
			mode: h.mode === 'hold' ? 'hold' : 'roam',
			holdReach: clampNum(h.holdReach, 1, 9, d.hunt.holdReach),
			defend: h.defend !== false,
			mobs: {},
		},
		recovery: {
			healKey: validKey(r.healKey),
			healHp: clampNum(r.healHp, 1, 99, d.recovery.healHp),
			healCd: clampNum(r.healCd, 0.5, 30, d.recovery.healCd),
			spLow: clampNum(r.spLow, 0, 95, d.recovery.spLow),
			spResume: clampNum(r.spResume, 1, 100, d.recovery.spResume),
			spMode: r.spMode === 'pause' ? 'pause' : 'basic',
			critHp: clampNum(r.critHp, 0, 90, d.recovery.critHp),
			critTeleport: r.critTeleport === true,
			tpPref: r.tpPref === 'wing' ? 'wing' : 'skill',
			idleTp: r.idleTp !== false,
			idleTpSec: clampNum(r.idleTpSec, 4, 120, d.recovery.idleTpSec),
			stuckSec: clampNum(r.stuckSec, 1, 30, d.recovery.stuckSec),
			maxFails: clampNum(r.maxFails, 2, 50, d.recovery.maxFails),
			restOn: r.restOn !== false,
			restHp: clampNum(r.restHp, 1, 95, d.recovery.restHp),
			restUntil: clampNum(r.restUntil, 10, 100, d.recovery.restUntil),
			restTeleport: r.restTeleport !== false,
		},
		keys: { toggle: /^[A-Za-z0-9]{1,20}$/.test(String(k.toggle ?? '')) ? String(k.toggle) : d.keys.toggle },
		savedAt: Number(p.savedAt) || 0,
	};
	if (out.recovery.spResume <= out.recovery.spLow) out.recovery.spResume = Math.min(100, out.recovery.spLow + 10);
	if (h.mobs && typeof h.mobs === 'object') {
		for (const [map, ids] of Object.entries(h.mobs)) {
			if (!/^[a-z0-9_@-]{1,40}$/i.test(map) || !Array.isArray(ids)) continue;
			const list = [...new Set(ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 60);
			if (list.length) out.hunt.mobs[map.toLowerCase()] = list;
		}
	}
	return out;
}

// What a configured skill is, from the catalog: how it can be used here, or why it cannot.
export function skillKind(cat) {
	if (!cat) return { usable: true, natural: 'attack', note: '' };
	if (cat.tg) return { usable: false, natural: 'self', note: 'Toggle skill: it would hide or switch you mid-fight' };
	if (cat.t === 'G' || cat.t === 'T') return { usable: false, natural: 'attack', note: 'Ground skill: needs a place to aim, not supported yet' };
	if (cat.t === 'U') return { usable: cat.selfOk === 1, natural: 'buff', note: cat.selfOk === 1 ? 'Cast on yourself by the server when it runs out' : 'Support skill: would be aimed at the monster; not supported yet' };
	if (cat.t === 'S') {
		const longBuff = (Array.isArray(cat.du) ? cat.du[cat.du.length - 1] : cat.du || 0) >= 15000;
		return { usable: true, natural: longBuff || !cat.dmg ? 'buff' : 'self', note: '' };
	}
	return { usable: true, natural: 'attack', note: '' };
}

const at = (v, lv) => (Array.isArray(v) ? (v[Math.max(0, Math.min(v.length - 1, (lv || v.length) - 1))] ?? 0) : (Number(v) || 0));
const dist = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by)); // RO cells: chebyshev
const SIGHT = 14; // cells: about what the screen shows around you
const mapKey = (raw) => String(raw || '').trim().toLowerCase().replace(/\.(gat|rsw|gnd)$/i, '');

export function createEngine(api, { catalog, log = () => {} }) {
	const listeners = new Set();
	const emit = () => { for (const fn of listeners) try { fn(view()); } catch (err) { console.error('[huntcraft] view listener', err); } };

	// ---- server requests ---------------------------------------------------------------------------------
	const inflight = new Map();
	async function ask(op, args = '', timeout = 4000) {
		if (inflight.get(op)) return null;
		inflight.set(op, true);
		try {
			const text = await api.server.request('huntcraft', `${op}${args ? ` ${args}` : ''}`, { timeout });
			return typeof text === 'string' ? text : null;
		} catch (err) {
			lastServerError = String(err?.message || err);
			return null;
		} finally {
			inflight.delete(op);
		}
	}
	let lastServerError = '';
	let serverOk = null; // null unknown, true/false
	let era = 'renewal';

	async function hello() {
		const r = await ask('hello', '', 5000);
		if (r && r.startsWith('OK|')) {
			const [, , e] = r.split('|');
			era = e === 'pre-renewal' ? 'pre-renewal' : 'renewal';
			serverOk = true;
		} else serverOk = false;
		emit();
		return serverOk;
	}

	async function learnedSkills() {
		const r = await ask('skills', '', 5000);
		if (!r || !r.startsWith('OK|')) return null;
		const out = new Map();
		for (const part of r.slice(3).split(';')) {
			const [id, lv] = part.split(':').map(Number);
			if (Number.isInteger(id) && id > 0 && lv > 0) out.set(id, lv);
		}
		learned = out;
		emit();
		return out;
	}

	async function mapMonsters() {
		const r = await ask('mapmobs', '', 6000);
		if (!r || !r.startsWith('OK|')) return null;
		const rest = r.slice(3);
		const bar = rest.indexOf('|');
		const map = mapKey(rest.slice(0, bar));
		const list = [];
		for (const part of rest.slice(bar + 1).split(';')) {
			if (!part) continue;
			const a = part.split(',');
			const cls = Number(a[0]);
			if (!Number.isInteger(cls) || cls <= 0) continue;
			list.push({ cls, count: Number(a[1]) || 0, level: Number(a[2]) || 0, name: a.slice(3).join(',').trim() || `Monster ${cls}` });
		}
		list.sort((x, y) => x.level - y.level || x.name.localeCompare(y.name));
		return { map, list };
	}

	// ---- state ---------------------------------------------------------------------------------------------
	let profile = defaultProfile();
	let learned = null; // Map skill id -> level
	let running = false;
	let state = 'Stopped';
	let reason = '';
	let anchor = null; // { map, x, y }
	let timer = 0;
	let me = 0;
	const mobs = new Map(); // gid -> { gid, cls, x, y, hp, aggro, seen }
	const marked = new Set(); // gids we marked friendly
	const blocked = new Map(); // gid -> until
	const attackers = new Map(); // gid -> last hit on me
	let lastScanAt = 0;
	let scanBusy = false;
	let lastOwnHit = { target: 0, at: 0 };
	let engaged = { gid: 0, since: 0, startPos: null };
	let lastAttackCall = 0;
	let fails = 0;
	let lastFailAt = 0;
	let lowSp = false;
	let lastHealAt = 0;
	let walk = { busy: false, until: 0, kind: '', started: 0 };
	let tpInfoAt = 0;
	const approachTries = new Map(); // gid -> server walks tried toward it
	let idleSince = 0;
	let lastTpAt = 0;
	let tpPending = 0;
	let lastPos = null;
	let lastMoveAt = 0;
	let lastProgressAny = 0; // own hit, or moving: anything that shows the hunt is getting somewhere
	let gear = null; // { w, at, ac }
	let resting = false;
	let lastHitOnMe = 0;
	let gearAt = 0;
	let pending = null; // { idx, id, at, sp, deadline, server }
	const runtime = new Map(); // skill idx -> { lastPress, lastOk, backoff, fails, notLearned }
	let seqIndex = 0;
	let seqWaitSince = 0;
	let assigned = []; // [{ idx, slot }]
	let buffLeft = new Map(); // skill id -> ms left (as of buffAskedAt)
	let buffAskedAt = 0;
	let touchWeEnabled = false;
	let autoWeEnabled = false;
	let aimSeenAt = 0;
	let friendlyOk = typeof api.monsters?.friendly === 'function' && (api.monsters.friendlySupported?.() ?? true);

	const now = () => Date.now();
	// The last cast attempts and what happened, for "Copy diagnostics" (Profile tab).
	const diag = [];
	const note = (ev, data = {}) => { diag.push({ t: new Date().toISOString().slice(11, 23), ev, ...data }); if (diag.length > 40) diag.shift(); };
	const setState = (s, why = '') => {
		if (s !== state || why !== reason) { state = s; reason = why; emit(); }
	};

	function view() {
		return {
			running, state, reason, era, serverOk, lastServerError,
			anchor, fails, lowSp, tpInfo, gear, resting,
			targets: [...mobs.values()].filter(eligible).length,
			nearby: mobs.size,
			assigned: assigned.map((a) => ({ ...a })),
			skillStatus: profile.combat.skills.map((s, i) => {
				const rt = runtime.get(i) || {};
				const g = gearProblem(cat(s.id), gear);
				return { notLearned: !!rt.notLearned, lastOk: rt.lastOk || 0, fails: rt.fails || 0, gear: g, lastFail: rt.lastFail || '' };
			}),
			learned,
		};
	}

	// ---- monster filter --------------------------------------------------------------------------------------
	function selectedFor(map) {
		const ids = profile.hunt.mobs[map];
		return Array.isArray(ids) && ids.length ? new Set(ids) : null;
	}
	function eligible(m) {
		if (!m || m.hp <= 0) return false;
		if ((blocked.get(m.gid) || 0) > now()) return false;
		const attacking = m.aggro || (attackers.get(m.gid) || 0) > now() - 8000;
		const defend = profile.hunt.defend && attacking;
		if (!anchor) return false;
		// Roam: anything on screen around you. Hold: only what comes within reach of the held spot.
		const hold = profile.hunt.mode === 'hold';
		const from = hold ? [anchor.x, anchor.y] : (lastPos || [anchor.x, anchor.y]);
		const reach = hold ? profile.hunt.holdReach : SIGHT;
		const d = dist(m.x, m.y, from[0], from[1]);
		if (defend) return d <= reach + 8;
		const sel = selectedFor(anchor.map);
		if (sel && !sel.has(m.cls)) return false;
		return d <= reach;
	}
	function mark(gid, on) {
		if (!friendlyOk) return;
		try {
			if (on && !marked.has(gid)) { if (api.monsters.friendly(gid, true)) marked.add(gid); }
			else if (!on && marked.has(gid)) { api.monsters.friendly(gid, false); marked.delete(gid); }
		} catch (err) {
			friendlyOk = false;
			log('friendly marking unavailable', err);
		}
	}
	function applyMarks() {
		for (const m of mobs.values()) mark(m.gid, !eligible(m));
	}
	function unmarkAll() {
		for (const gid of [...marked]) mark(gid, false);
		marked.clear();
	}

	async function scan() {
		if (scanBusy) return;
		scanBusy = true;
		try {
			const r = await ask('scan', String(SIGHT + 2), 3000);
			if (!running) return;
			if (!r || !r.startsWith('OK|')) { if (!r) setState(state, 'Server not answering (is the mod enabled and the server restarted?)'); return; }
			const parts = r.split('|');
			const body = parts.slice(4).join('|');
			const t = now();
			const seen = new Set();
			for (const rec of body.split(';')) {
				if (!rec) continue;
				const [gid, cls, x, y, hp, aggro] = rec.split(',').map(Number);
				if (!Number.isInteger(gid) || gid <= 0) continue;
				seen.add(gid);
				mobs.set(gid, { gid, cls, x, y, hp, aggro: aggro === 1, seen: t });
			}
			for (const [gid, m] of mobs) {
				if (!seen.has(gid) && t - m.seen > 3000) { mark(gid, false); mobs.delete(gid); }
			}
			for (const [gid, until] of blocked) if (until < t) blocked.delete(gid);
			for (const [gid, when] of attackers) if (when < t - 15000) attackers.delete(gid);
			lastScanAt = t;
			applyMarks();
			queueMicrotask(tick); // act on the new list now, not at the next tick
		} finally {
			scanBusy = false;
		}
	}

	// ---- client switches (restored on stop) ------------------------------------------------------------------
	const mobileButton = (sel) => {
		for (const c of api.components.current()) if (c.name === 'MobileUI' && c.root) return c.root.querySelector(sel);
		return null;
	};
	function ensureTouchTargeting() {
		if (touchWeEnabled) return true;
		const btn = mobileButton('#toggleTargetingButton');
		if (!btn) return false;
		if (btn.classList.contains('active')) return true;
		btn.click();
		touchWeEnabled = true;
		return true;
	}
	function restoreSwitches() {
		if (touchWeEnabled) {
			const btn = mobileButton('#toggleTargetingButton');
			if (btn && btn.classList.contains('active')) btn.click();
			touchWeEnabled = false;
		}
		if (autoWeEnabled) {
			const btn = mobileButton('#toggleAutoTargetButton');
			if (btn && btn.classList.contains('active')) btn.click();
			autoWeEnabled = false;
		}
	}
	function cancelStuckAim() {
		if (!document.getElementById('SkillTargetSelection') && !aimVisible()) { aimSeenAt = 0; return; }
		if (!aimSeenAt) { aimSeenAt = now(); return; }
		if (now() - aimSeenAt < 500) return;
		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
		aimSeenAt = 0;
	}
	function aimVisible() {
		for (const c of api.components.current()) {
			if (c.name === 'SkillTargetSelection' && c.host && c.host.isConnected && c.host.style.display !== 'none') return true;
		}
		return false;
	}

	// ---- skills -----------------------------------------------------------------------------------------------
	const cat = (id) => (catalog && catalog[id]) || null;
	const levelOf = (id) => (learned && learned.get(id)) || 0;

	// The player's Skill window is mounted (hidden) in game; each learned skill is a row with data-index = skill id,
	// and a double-click on its icon casts it at the level chosen there -- the client's own useSkillID.
	function skillIcons(id) {
		const out = [];
		for (const c of api.components.current()) {
			if (!c.root || !/^SkillList/.test(c.name || '') || /MH|Homun|Merc|Guild/i.test(c.name || '')) continue;
			const el = c.root.querySelector(`.skill[data-index="${id}"] .icon`) || c.root.querySelector(`.skill.id${id} .icon`);
			if (el) out.push({ el, name: c.name });
		}
		return out;
	}
	const skillIcon = (id) => skillIcons(id)[0]?.el || null;
	const winPick = new Map(); // skill id -> which Skill window to use (rotates when one does nothing)
	function castFromSkillWindow(id) {
		const list = skillIcons(id);
		if (!list.length) return null;
		const pick = list[(winPick.get(id) || 0) % list.length];
		pick.el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true, cancelable: true }));
		return pick.name;
	}
	function touchButtonState() {
		const btn = mobileButton('#toggleTargetingButton');
		return btn ? (btn.classList.contains('active') ? 'on' : 'off') : 'missing';
	}
	async function assignSkills() {
		assigned = [];
		for (let i = 0; i < profile.combat.skills.length; i++) {
			const s = profile.combat.skills[i];
			const rt = runtime.get(i) || {};
			runtime.set(i, rt);
			if (!s.on) continue;
			const kind = skillKind(cat(s.id));
			if (!kind.usable) continue;
			if (cat(s.id)?.t === 'U') continue; // server-cast self support
			const found = !!skillIcon(s.id);
			rt.notLearned = !found;
			if (found) assigned.push({ idx: i });
		}
		emit();
		return assigned.length;
	}
	const castable = (idx) => assigned.some((a) => a.idx === idx);

	function condOk(s, snap, target) {
		const p = snap.player;
		const hp = p.maxHp > 0 ? (p.hp / p.maxHp) * 100 : 100;
		const sp = p.maxSp > 0 ? (p.sp / p.maxSp) * 100 : 100;
		switch (s.cond) {
			case 'thp_ge': return target ? target.hp >= s.val : false;
			case 'thp_le': return target ? target.hp <= s.val : false;
			case 'sp_ge': return sp >= s.val;
			case 'hp_le': return hp <= s.val;
			case 'mobs_ge': {
				let n = 0;
				for (const m of mobs.values()) if (eligible(m) && dist(m.x, m.y, p.position[0], p.position[1]) <= 3) n++;
				return n >= s.val;
			}
			default: return true;
		}
	}
	function spEnough(s, snap) {
		const c = cat(s.id);
		if (!c) return true;
		return snap.player.sp >= at(c.sp, levelOf(s.id) || c.m);
	}
	// Is this skill free to press now (its own timers), regardless of conditions?
	function ready(i, s) {
		const rt = runtime.get(i) || {};
		if (rt.notLearned) return false;
		const t = now();
		if ((rt.backoff || 0) > t) return false;
		const c = cat(s.id);
		const lv = levelOf(s.id) || c?.m || 1;
		const cd = Math.max(at(c?.cd, lv), at(c?.dl, lv) > 0 ? 300 : 0);
		const every = (s.every || 0) * 1000;
		return t - (rt.lastOk || 0) >= Math.max(cd, every, 250);
	}
	function buffDue(i, s) {
		const c = cat(s.id);
		if (!ready(i, s)) return false;
		if (buffLeft.has(s.id) && buffLeft.get(s.id) >= 0) {
			const left = buffLeft.get(s.id) - (now() - buffAskedAt);
			return left < 2500;
		}
		const rt = runtime.get(i) || {};
		const lv = levelOf(s.id) || c?.m || 1;
		const dur = at(c?.du, lv);
		const every = s.every > 0 ? s.every * 1000 : dur > 0 ? Math.max(3000, dur - 3000) : 30000;
		return now() - (rt.lastOk || 0) >= every;
	}
	async function refreshBuffs() {
		const ids = profile.combat.skills.filter((s) => s.on && s.use === 'buff').map((s) => s.id);
		if (!ids.length) { buffLeft = new Map(); return; }
		const r = await ask('buffs', ids.join(','), 3000);
		if (!r || !r.startsWith('OK|')) return;
		const m = new Map();
		for (const part of r.slice(3).split(';')) {
			const [id, left] = part.split(':').map(Number);
			if (Number.isInteger(id)) m.set(id, left);
		}
		buffLeft = m;
		buffAskedAt = now();
	}

	function press(i, s, snap) {
		const c = cat(s.id);
		const rt = runtime.get(i) || {};
		runtime.set(i, rt);
		rt.lastPress = now();
		const lv = levelOf(s.id) || c?.m || 1;
		const window = 900 + at(c?.ct, lv) + (c?.ct ? 400 : 0);
		if (c?.t === 'U') {
			pending = { idx: i, id: s.id, at: now(), sp: snap.player.sp, deadline: now() + window + 1500, server: true, name: c?.n };
			ask('selfbuff', `${s.id} ${lv}`, 3000).then((r) => {
				if (!pending || pending.idx !== i) return;
				if (!r || !r.startsWith('OK|')) {
					if (r && r.includes('active')) { finishPending(true, snap); return; }
					finishPending(false, snap, r ? r.split('|')[1] : 'no answer');
				}
			});
			setState('Buffing', c?.n || `skill ${s.id}`);
			return true;
		}
		if (!castable(i)) return false;
		if (c?.t === 'A') {
			ensureTouchTargeting();
			// A targeted skill completes on the focused monster; with nothing focused the game asks for a click instead.
			if (!snap.target) { api.actions.attackNearest(); lastAttackCall = now(); }
		}
		const winName = castFromSkillWindow(s.id);
		if (!winName) { const rt2 = runtime.get(i); if (rt2) rt2.notLearned = true; return false; }
		note('cast', { skill: c?.a || s.id, window: winName, focus: !!snap.target, touch: touchButtonState(), sp: snap.player.sp });
		pending = { idx: i, id: s.id, at: now(), sp: snap.player.sp, deadline: now() + window, server: false, name: c?.n, win: winName, targeted: c?.t === 'A', aim: false, retried: rt.retried || false };
		setState(s.use === 'buff' ? 'Buffing' : 'Casting', c?.n || `skill ${s.id}`);
		return true;
	}
	function finishPending(ok, snap, why = '') {
		if (!pending) return;
		const rt = runtime.get(pending.idx) || {};
		runtime.set(pending.idx, rt);
		const s = profile.combat.skills[pending.idx];
		if (profile.combat.basicAttack) lastAttackCall = 0; // swing again right away
		else lastAttackCall = Math.min(lastAttackCall, now() - 600); // skills first, but never stand idle
		if (ok) {
			rt.lastOk = now();
			rt.fails = 0;
			rt.retried = false;
			rt.lastFail = '';
			if (profile.combat.mode === 'sequence' && s && s.use !== 'buff') { seqIndex++; seqWaitSince = 0; }
		} else {
			rt.fails = (rt.fails || 0) + 1;
			rt.backoff = now() + Math.min(15000, 1500 * rt.fails);
			rt.lastFail = why || 'did not go off';
			rt.retried = false;
			log(`skill ${pending.name || pending.id} did not go off${why ? ` (${why})` : ''}`);
			if (profile.combat.mode === 'sequence' && s && s.use !== 'buff' && rt.fails >= 2) { seqIndex++; seqWaitSince = 0; }
		}
		pending = null;
	}
	function checkPending(snap) {
		if (!pending) return false;
		if (snap.player.sp < pending.sp) { note('ok', { skill: pending.name, by: 'SP spent' }); finishPending(true, snap); return false; }
		if (!pending.server && (aimVisible() || document.getElementById('SkillTargetSelection'))) {
			// The game is waiting for a target click: cancel it, fix why, and try again right away (once).
			window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
			const p = pending;
			const rt = runtime.get(p.idx) || {};
			runtime.set(p.idx, rt);
			let why;
			if (!snap.target) {
				api.actions.attackNearest();
				lastAttackCall = now();
				why = 'nothing was targeted';
			} else {
				const btn = mobileButton('#toggleTargetingButton');
				if (btn) { btn.click(); touchWeEnabled = touchButtonState() === 'on'; /* restored on Stop */ why = `the game asked for a target click (touch-targeting was off; switched it, button now ${touchButtonState()})`; }
				else why = 'the game asked for a target click and the touch-targeting switch was not found';
			}
			note('aim', { skill: p.name, why, focus: !!snap.target, touch: touchButtonState() });
			pending = null;
			if (!p.retried) { rt.retried = true; rt.lastFail = why; return false; } // the next tick casts it again
			rt.retried = false;
			rt.fails = (rt.fails || 0) + 1;
			rt.backoff = now() + Math.min(15000, 1500 * rt.fails);
			rt.lastFail = why;
			return false;
		}
		if (now() > pending.deadline) {
			// Nothing at all happened: try the other Skill window next time.
			winPick.set(pending.id, (winPick.get(pending.id) || 0) + 1);
			note('fail', { skill: pending.name, window: pending.win, why: 'no damage, no SP spent, no aim cursor' });
			finishPending(false, snap, `nothing happened (${pending.win}); trying the other Skill window next`);
			return false;
		}
		return true; // still waiting
	}

	// Pick the next combat skill to press, or null.
	function nextCombatSkill(snap, target) {
		const list = profile.combat.skills;
		const usableIdx = list.map((s, i) => i).filter((i) => {
			const s = list[i];
			return s.on && s.use !== 'buff' && skillKind(cat(s.id)).usable && !gearProblem(cat(s.id), gear) && (castable(i) || cat(s.id)?.t === 'U');
		});
		if (!usableIdx.length) return null;
		if (profile.combat.mode === 'sequence') {
			const i = usableIdx[seqIndex % usableIdx.length];
			const s = list[i];
			if (ready(i, s) && condOk(s, snap, target) && spEnough(s, snap)) return i;
			if (!seqWaitSince) seqWaitSince = now();
			if (now() - seqWaitSince > 4000) { seqIndex++; seqWaitSince = 0; } // unavailable too long: skip it
			return null;
		}
		for (const i of usableIdx) {
			const s = list[i];
			if (ready(i, s) && condOk(s, snap, target) && spEnough(s, snap)) return i;
		}
		return null;
	}

	// ---- movement (server pathfinding) -----------------------------------------------------------------------
	async function walkTo(kind, args) {
		if (walk.busy) return false;
		walk.busy = true;
		try {
			const r = await ask(kind, args, 1500); // a refused walk used to hang here for 3 s
			if (r && r.startsWith('OK|')) {
				walk.until = now() + 8000;
				walk.started = now();
				walk.kind = kind;
				return true;
			}
			walk.until = now() + 2000; // do not hammer a refused walk
			return false;
		} finally {
			walk.busy = false;
		}
	}

	// ---- recovery ---------------------------------------------------------------------------------------------
	function pressKey(key) {
		const slot = slotForKey(key);
		if (slot !== null) return api.actions.perform('shortcut', { index: slot });
		const k = validKey(key);
		if (!k) return false;
		// A key the player bound themselves: send it like a key press.
		const code = /^F\d+$/.test(k) ? k : /^\d$/.test(k) ? `Digit${k}` : `Key${k}`;
		const keyCode = /^F(\d+)$/.test(k) ? 111 + Number(k.slice(1)) : k.charCodeAt(0);
		for (const type of ['keydown', 'keyup']) {
			window.dispatchEvent(new KeyboardEvent(type, { key: k.length === 1 ? k.toLowerCase() : k, code, keyCode, which: keyCode, bubbles: true, cancelable: true }));
		}
		return true;
	}

	// ---- teleport (server: Infinite Flywing, the Teleport skill or a Fly Wing) ---------------------------------
	let tpInfo = null; // { skill, sp, infinite, wings, blocked }
	let tpOffUntil = 0;
	async function refreshGear() {
		const r = await ask('gear', '', 3000);
		if (!r || !r.startsWith('OK|')) return gear;
		const [, w, at2, ac] = r.split('|').map(Number);
		gear = { w: w || 0, at: at2 || 0, ac: ac || 0 };
		emit();
		return gear;
	}
	async function refreshTpInfo() {
		const r = await ask('tpinfo', '', 3000);
		if (!r || !r.startsWith('OK|')) return tpInfo;
		const [, skill, sp, inf, wings, blockedMap] = r.split('|').map(Number);
		tpInfo = { skill, sp, infinite: inf === 1, wings, blocked: blockedMap === 1 };
		emit();
		return tpInfo;
	}
	async function teleport(why) {
		const t = now();
		if (t < tpOffUntil || t - lastTpAt < 4000) return false;
		lastTpAt = t;
		setState('Teleporting', why);
		const r = await ask('teleport', profile.recovery.tpPref, 3000);
		if (r && r.startsWith('OK|')) { tpPending = now(); log(`teleport (${r.split('|')[1]}): ${why}`); refreshTpInfo(); return true; }
		const reason = r ? r.split('|')[1] : 'no answer';
		tpOffUntil = now() + 30000;
		setState('Searching', reason === 'nothing' ? 'no Teleport skill or Fly Wing to teleport with' : reason === 'noteleport' ? 'this map does not allow teleporting' : `could not teleport (${reason})`);
		return false;
	}
	// Any teleport -- yours or the hunt's -- moves the hunt with you: new center, fresh monster list.
	function onTeleported(pos, map) {
		anchor = { map, x: pos[0], y: pos[1] };
		tpPending = 0;
		idleSince = now();
		mobs.clear();
		unmarkAll();
		blocked.clear();
		fails = 0;
		walk.until = 0;
		engaged = { gid: 0, since: 0, startPos: null };
		lastScanAt = 0;
		lastProgressAny = now();
		setState('Searching', 'after teleporting');
	}

	// ---- roaming: head for the part of the map least visited lately ---------------------------------------------
	const visited = new Map(); // "bx,by" (12-cell buckets) -> last time seen
	const bucket = (x, y) => `${Math.floor(x / 12)},${Math.floor(y / 12)}`;
	let lastHeading = null;
	function roamHeading(pos) {
		let best = null, bestScore = -Infinity;
		for (let i = 0; i < 8; i++) {
			const a = (i / 8) * Math.PI * 2;
			const dx = Math.cos(a), dy = Math.sin(a);
			const seen = visited.get(bucket(pos[0] + dx * 20, pos[1] + dy * 20));
			let score = seen ? now() - seen : 10 * 60 * 1000;
			if (lastHeading) score += (dx * lastHeading[0] + dy * lastHeading[1]) * 20000; // keep going, don't zigzag
			score += Math.random() * 15000;
			if (score > bestScore) { bestScore = score; best = [dx, dy]; }
		}
		lastHeading = best;
		return best;
	}

	// ---- the tick -----------------------------------------------------------------------------------------------
	function tick() {
		if (!running) return;
		let snap;
		try { snap = api.snapshot(); } catch { return; }
		if (!snap.map || !snap.player) return;
		const p = snap.player;
		me = p.id;
		const map = mapKey(snap.map);
		const pos = p.position;
		const t = now();

		if (anchor && map !== anchor.map) { stop('Stopped: you changed maps (a warp portal?)'); return; }

		// A jump of more than a few cells between two ticks is a teleport (yours or ours): follow it.
		if (lastPos && dist(pos[0], pos[1], lastPos[0], lastPos[1]) > 6) onTeleported(pos, map);
		if (tpPending && t - tpPending > 5000) tpPending = 0;
		visited.set(bucket(pos[0], pos[1]), t);
		if (lastPos && (pos[0] !== lastPos[0] || pos[1] !== lastPos[1])) { lastMoveAt = t; lastProgressAny = t; }
		lastPos = pos;

		const r = profile.recovery;
		const hpPct = p.maxHp > 0 ? (p.hp / p.maxHp) * 100 : 100;
		const spPct = p.maxSp > 0 ? (p.sp / p.maxSp) * 100 : 100;

		if (r.critHp > 0 && hpPct <= r.critHp) {
			if (r.critTeleport) teleport('HP is critical');
			stop(`Stopped: HP fell to ${Math.round(hpPct)}%`);
			return;
		}
		if (r.healKey && hpPct <= r.healHp && t - lastHealAt >= r.healCd * 1000) {
			lastHealAt = t;
			pressKey(r.healKey);
		}
		if (!lowSp && spPct <= r.spLow) lowSp = true;
		else if (lowSp && spPct >= r.spResume) lowSp = false;

		if (t - lastScanAt > 400) scan();
		if (t - buffAskedAt > 4000) { buffAskedAt = t; refreshBuffs(); }
		if (t - tpInfoAt > 30000) { tpInfoAt = t; refreshTpInfo(); }
		if (t - gearAt > 5000) { gearAt = t; refreshGear(); }
		if (!pending && assigned.some((a) => cat(profile.combat.skills[a.idx]?.id)?.t === 'A')) cancelStuckAim();

		if (checkPending(snap)) return; // a skill is being cast: let it finish

		// Rest: sit when HP is low (or SP, in pause mode) and nothing is attacking you; stand up when recovered.
		const spPause = lowSp && r.spMode === 'pause';
		const underAttack = t - lastHitOnMe < 3000;
		if (resting) {
			if (underAttack) { resting = false; ask('stand', '', 2000); note('rest', { ev: 'hit while sitting: standing up' }); }
			else if (hpPct >= r.restUntil && !spPause) { resting = false; ask('stand', '', 2000); idleSince = t; setState('Searching', 'rested'); }
			else { setState('Resting', `HP ${Math.round(hpPct)}% → ${r.restUntil}%${spPause ? `, SP → ${r.spResume}%` : ''}`); return; }
		} else if (r.restOn && (hpPct <= r.restHp || spPause)) {
			const close = [...mobs.values()].some((m) => eligible(m) && dist(m.x, m.y, pos[0], pos[1]) <= 6);
			if (!underAttack && !close) {
				resting = true;
				walk.until = 0;
				ask('sit', '', 2000);
				setState('Resting', `HP ${Math.round(hpPct)}%: sitting down`);
				return;
			}
			if (r.restTeleport && t >= tpOffUntil && t - lastTpAt > 4000) {
				teleport(`HP ${Math.round(hpPct)}%: getting away to rest`);
				return;
			}
		}
		if (spPause) {
			setState('Recovering SP', `waiting for ${r.spResume}% SP`);
			return;
		}

		// Buffs keep running with or without a target.
		if (!lowSp) {
			const list = profile.combat.skills;
			for (let i = 0; i < list.length; i++) {
				const s = list[i];
				if (!s.on || s.use !== 'buff' || !skillKind(cat(s.id)).usable || gearProblem(cat(s.id), gear)) continue;
				if (cat(s.id)?.t !== 'U' && !castable(i)) continue;
				if (buffDue(i, s) && condOk(s, snap, null) && spEnough(s, snap)) { if (press(i, s, snap)) return; }
			}
		}

		// Is the focused monster one of ours?
		const focus = snap.target;
		const fm = focus ? mobs.get(focus.id) : null;
		if (focus && !fm && Number(focus.class) >= 1000) {
			// Not in the last scan (just spawned). Leave it alone if it is not on the list.
			const sel = anchor && selectedFor(anchor.map);
			if (sel && !sel.has(Number(focus.class))) mark(focus.id, true);
		}
		const targetOk = fm ? eligible(fm) : false;
		const anyEligible = [...mobs.values()].some(eligible);

		if (targetOk || anyEligible) {
			idleSince = 0;
			// A server walk ends when we arrive or stop moving; then the next step can start right away.
			if (walk.until && t - walk.started > 1200 && t - lastMoveAt > 1200) walk.until = 0;
			// Watchdog: no hit of ours and no step taken for a while, yet "fighting" -- we are stuck. Get out.
			const stuckAll = Math.max(6, r.stuckSec * 2) * 1000;
			if (t - lastProgressAny > stuckAll) { unstick(Math.round(stuckAll / 1000)); return; }
			if (!targetOk) {
				// Engage: the game's own attack picks the closest allowed monster.
				lastAttackCall = t;
				if (api.actions.attackNearest()) { setState('Approaching', 'closest allowed monster'); return; }
				// The game can't attack it from here (not in view yet, or no client path). Walk toward it with the
				// server's pathfinding; skip it only when the server can't get there either.
				const near = [...mobs.values()].filter(eligible).sort((x, y) => dist(x.x, x.y, pos[0], pos[1]) - dist(y.x, y.y, pos[0], pos[1]))[0];
				if (near) {
					const tries = approachTries.get(near.gid) || 0;
					if (tries >= 3) { approachTries.delete(near.gid); skip(near.gid, 'unreachable'); return; }
					if (t > walk.until && !walk.busy) {
						approachTries.set(near.gid, tries + 1);
						walkTo('walk', `${near.x} ${near.y}`).then((went) => { if (!went) { approachTries.delete(near.gid); skip(near.gid, 'no path'); } });
					}
					setState('Approaching', monsterName(near.cls));
				}
				return;
			}
			if (engaged.gid !== fm.gid) engaged = { gid: fm.gid, since: t, startPos: pos };
			// Progress on this monster: our own hits on it, or walking toward it. Standing next to it doing nothing
			// is not progress (v1.2 counted it, and could stand there being hit forever).
			const hitRecently = lastOwnHit.target === fm.gid && t - lastOwnHit.at < r.stuckSec * 1000;
			if (hitRecently || t - lastMoveAt < 1500) engaged.lastProgress = t;
			if (t - (engaged.lastProgress || engaged.since) > r.stuckSec * 1000) {
				skip(fm.gid, `no hit or step for ${r.stuckSec}s`);
				return;
			}
			// Skills first.
			if (!lowSp) {
				const i = nextCombatSkill(snap, fm);
				if (i !== null && press(i, profile.combat.skills[i], snap)) return;
			}
			// Keep attacking: a skill (or a failed one) stops the auto-attack, so ask for it again.
			if (t - lastAttackCall > 1200) { lastAttackCall = t; api.actions.attackNearest(); }
			setState(lowSp ? 'Fighting (low SP: basic attacks)' : 'Fighting', monsterName(fm.cls));
			return;
		}

		// Nothing to fight.
		engaged = { gid: 0, since: 0, startPos: null };
		if (!idleSince) idleSince = t;
		// A monster that spawned since the last scan: with every monster allowed, let the game's attack find it.
		if (profile.hunt.mode === 'roam' && !selectedFor(map) && t - lastAttackCall > 250) {
			lastAttackCall = t;
			if (api.actions.attackNearest()) { setState('Approaching', 'a monster just appeared'); idleSince = 0; return; }
		}
		if (r.idleTp && t - idleSince > r.idleTpSec * 1000 && t >= tpOffUntil && t - lastTpAt > 6000) {
			idleSince = t;
			teleport(`nothing to hunt for ${r.idleTpSec}s`);
			return;
		}
		if (!anchor) return;
		if (profile.hunt.mode === 'hold') {
			const away = dist(pos[0], pos[1], anchor.x, anchor.y);
			if (away > 0 && t > walk.until) {
				walkTo('walk', `${anchor.x} ${anchor.y}`);
				setState('Returning', `back to the held spot, ${away} cells`);
				return;
			}
			if (t > walk.until) setState('Searching', 'holding position');
			return;
		}
		// Roam: keep walking the map. A walk ends when we arrive or stop moving.
		if (walk.until && t - walk.started > 1200 && t - lastMoveAt > 1200) walk.until = 0;
		if (t > walk.until) {
			const h = roamHeading(pos);
			walkTo('roam', `${Math.round(h[0] * 100)} ${Math.round(h[1] * 100)} 18`);
			setState('Searching', 'roaming the map');
		}
	}

	function unstick(secs) {
		const t = now();
		lastProgressAny = t;
		for (const m of mobs.values()) if (eligible(m)) { blocked.set(m.gid, t + 15000); mark(m.gid, true); }
		engaged = { gid: 0, since: 0, startPos: null };
		approachTries.clear();
		const r = profile.recovery;
		if (r.idleTp && t >= tpOffUntil) { teleport(`stuck: no hit and no step for ${secs}s`); return; }
		walk.until = 0;
		idleSince = t;
		setState('Unsticking', `no hit and no step for ${secs}s: moving on`);
	}

	function skip(gid, why) {
		blocked.set(gid, now() + 20000);
		mark(gid, true);
		const t = now();
		if (t - lastFailAt > 60000) fails = 0;
		fails++;
		lastFailAt = t;
		engaged = { gid: 0, since: 0, startPos: null };
		setState('Target unreachable', `skipping it (${why})`);
		const r = profile.recovery;
		if (fails >= r.maxFails) {
			if (r.idleTp && t >= tpOffUntil) {
				fails = 0;
				teleport('too many unreachable targets here');
			} else {
				stop(`Stopped: ${fails} targets in a row could not be reached`);
			}
		}
	}

	let names = null;
	const monsterName = (cls) => (names && names.get(cls)) || `monster ${cls}`;
	function setNames(list) {
		names = names || new Map();
		for (const m of list) names.set(m.cls, m.name);
	}

	// ---- damage evidence ---------------------------------------------------------------------------------------
	const offDamage = (() => {
		try {
			return api.on('combat:damage', (e) => {
				if (!running) return;
				if (e.own) {
					lastOwnHit = { target: e.target, at: now() };
					lastProgressAny = now();
					approachTries.delete(e.target);
					if (pending && e.skill && e.skill === pending.id) {
						note('ok', { skill: pending.name, by: 'damage' });
						let snap; try { snap = api.snapshot(); } catch {}
						finishPending(true, snap);
					}
				} else if (me && e.target === me && e.source) {
					attackers.set(e.source, now());
					lastHitOnMe = now();
					// Hit by something: with Defend on, fight back right away.
					if (profile.hunt.defend) { mark(e.source, false); blocked.delete(e.source); queueMicrotask(tick); }
				}
			}, { replay: false });
		} catch { return () => {}; }
	})();

	// ---- start / stop -------------------------------------------------------------------------------------------
	async function start(p) {
		if (running) stop('');
		profile = normalizeProfile(p);
		const snap = api.snapshot();
		if (!snap.map || !snap.player) { setState('Stopped', 'Enter a map first'); return false; }
		if (serverOk !== true) await hello();
		if (serverOk !== true) { setState('Stopped', 'The Huntcraft server script did not answer. Restart the server after enabling the mod.'); return false; }
		if (!learned) await learnedSkills();
		running = true;
		anchor = { map: mapKey(snap.map), x: snap.player.position[0], y: snap.player.position[1] };
		mobs.clear(); blocked.clear(); attackers.clear(); runtime.clear(); approachTries.clear();
		fails = 0; lowSp = false; idleSince = 0; pending = null; seqIndex = 0; seqWaitSince = 0;
		lastPos = snap.player.position; tpPending = 0; visited.clear(); lastHeading = null; lastProgressAny = now(); gearAt = now(); resting = false; lastHitOnMe = 0; tpOffUntil = 0; tpInfoAt = 0; lastAttackCall = 0; buffAskedAt = 0; buffLeft = new Map();
		setState('Starting', 'reading your Skill window');
		await refreshGear();
		await assignSkills();
		if (!running) return false;
		if (assigned.some((a) => cat(profile.combat.skills[a.idx]?.id)?.t === 'A') && !ensureTouchTargeting()) {
			log('touch-targeting switch not found: targeted skills may wait for a click');
		}
		if (!friendlyOk) setState('Starting', 'this app cannot filter monsters (api.monsters.friendly missing): attacking the nearest');
		await scan();
		clearInterval(timer);
		timer = setInterval(tick, 200);
		setState('Searching', '');
		tick();
		return true;
	}
	function stop(why = 'Stopped') {
		const was = running;
		running = false;
		clearInterval(timer);
		timer = 0;
		pending = null;
		unmarkAll();
		restoreSwitches();
		if (was && walk.until > now()) ask('halt', '', 2000); // only when a server walk may still be going
		walk.until = 0;
		if (document.getElementById('SkillTargetSelection') || aimVisible()) {
			window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
		}
		mobs.clear();
		setState('Stopped', why === 'Stopped' ? '' : why.replace(/^Stopped: /, ''));
	}

	return {
		hello, learnedSkills, mapMonsters, setNames, refreshTpInfo, refreshGear,
		start, stop,
		isRunning: () => running,
		setProfile(p) { profile = normalizeProfile(p); if (running) { assignSkills(); applyMarks(); } },
		subscribe(fn) { listeners.add(fn); fn(view()); return () => listeners.delete(fn); },
		view,
		diagnostics() {
			return {
				version: VERSION,
				components: api.components.current().map((c) => c.name),
				touchButton: touchButtonState(),
				skillWindows: profile.combat.skills.map((x) => ({ skill: cat(x.id)?.a || x.id, windows: skillIcons(x.id).map((w) => w.name) })),
				gear, state, reason,
				events: diag.slice(),
			};
		},
		dispose() { stop(''); offDamage?.(); listeners.clear(); },
	};
}
