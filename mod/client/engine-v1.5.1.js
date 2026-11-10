// Huntcraft v1.5.1: the hunt engine.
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
//  - Portals (v1.5.1). The server lists the cells warps cover around you; monsters close to one are left alone, and
//    if you get close yourself the hunt steps away (teleporting only when it can't get clear).
//  - Death (v1.5.1). The game's own death window: a Token of Siegfried if you carry one, otherwise the save point,
//    where the hunt sits you down and stops, saying why.
//  - Loot (v1.5.1). Ticked items go on your own @alootid list (with your own command rights); anything you want that
//    still lies where a monster died is walked to and picked up with the game's own pick-up button.
// Everything is undone on Stop: friendly marks, the touch-targeting switch, the auto-target switch.

export const VERSION = '1.5.1';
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
	if (Array.isArray(c.w) && c.w.length && !c.w.includes(gear.w)) return `needs ${c.w.length >= 15 ? 'a weapon' : `a ${listNames(c.w, WEAPON_NAMES)}`} (you hold ${gear.w ? `a ${WEAPON_NAMES[gear.w] || 'weapon'}` : 'no weapon'})`;
	if (Array.isArray(c.am) && c.am.length && (!c.am.includes(gear.at) || gear.ac <= 0)) return `needs ${listNames(c.am, AMMO_NAMES)} equipped`;
	return '';
}

export function defaultProfile() {
	return {
		v: 1,
		combat: { mode: 'priority', basicAttack: true, skills: [] },
		hunt: { mode: 'roam', holdReach: 2, defend: true, portalSafe: true, mobs: {} },
		recovery: {
			healKey: '', healHp: 50, healUntil: 80, healCd: 0.3,
			spLow: 15, spResume: 40, spMode: 'basic',
			critHp: 20, critTeleport: false, critAction: 'escape',
			tpPref: 'skill', idleTp: true, idleTpSec: 20,
			stuckSec: 5, maxFails: 6,
			restOn: true, restHp: 35, restUntil: 90, restTeleport: true,
			deathToken: true,
		},
		loot: { mode: 'off', items: {} }, // mode: off | ticked | all; items: map -> item ids
		keys: { toggle: 'Quote' },
		savedAt: 0,
	};
}

const clampNum = (v, lo, hi, def) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : def);

// Accept anything the window or an older save gives and return a complete, valid profile.
export function normalizeProfile(raw) {
	const d = defaultProfile();
	const p = raw && typeof raw === 'object' ? raw : {};
	const c = p.combat || {}, h = p.hunt || {}, r = p.recovery || {}, k = p.keys || {}, l = p.loot || {};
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
			portalSafe: h.portalSafe !== false,
			mobs: {},
		},
		recovery: {
			healKey: validKey(r.healKey),
			healHp: clampNum(r.healHp, 1, 99, d.recovery.healHp),
			healCd: clampNum(r.healCd, 0.2, 30, d.recovery.healCd),
			healUntil: clampNum(r.healUntil, 5, 100, d.recovery.healUntil),
			spLow: clampNum(r.spLow, 0, 95, d.recovery.spLow),
			spResume: clampNum(r.spResume, 1, 100, d.recovery.spResume),
			spMode: r.spMode === 'pause' ? 'pause' : 'basic',
			critHp: clampNum(r.critHp, 0, 90, d.recovery.critHp),
			critTeleport: r.critTeleport === true,
			critAction: r.critAction === 'stop' ? 'stop' : 'escape',
			tpPref: r.tpPref === 'wing' ? 'wing' : 'skill',
			idleTp: r.idleTp !== false,
			idleTpSec: clampNum(r.idleTpSec, 1, 120, d.recovery.idleTpSec),
			stuckSec: clampNum(r.stuckSec, 1, 30, d.recovery.stuckSec),
			maxFails: clampNum(r.maxFails, 2, 50, d.recovery.maxFails),
			restOn: r.restOn !== false,
			restHp: clampNum(r.restHp, 1, 95, d.recovery.restHp),
			restUntil: clampNum(r.restUntil, 10, 100, d.recovery.restUntil),
			restTeleport: r.restTeleport !== false,
			deathToken: r.deathToken !== false,
		},
		loot: { mode: ['ticked', 'all'].includes(l.mode) ? l.mode : 'off', items: {} },
		keys: { toggle: /^[A-Za-z0-9]{1,20}$/.test(String(k.toggle ?? '')) ? String(k.toggle) : d.keys.toggle },
		savedAt: Number(p.savedAt) || 0,
	};
	if (out.recovery.healUntil <= out.recovery.healHp) out.recovery.healUntil = Math.min(100, out.recovery.healHp + 10);
	if (out.recovery.spResume <= out.recovery.spLow) out.recovery.spResume = Math.min(100, out.recovery.spLow + 10);
	if (h.mobs && typeof h.mobs === 'object') {
		for (const [map, ids] of Object.entries(h.mobs)) {
			if (!/^[a-z0-9_@-]{1,40}$/i.test(map) || !Array.isArray(ids)) continue;
			const list = [...new Set(ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 60);
			if (list.length) out.hunt.mobs[map.toLowerCase()] = list;
		}
	}
	if (l.items && typeof l.items === 'object') {
		for (const [map, ids] of Object.entries(l.items)) {
			if (!/^[a-z0-9_@-]{1,40}$/i.test(map) || !Array.isArray(ids)) continue;
			const list = [...new Set(ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 80);
			if (list.length) out.loot.items[map.toLowerCase()] = list;
		}
	}
	return out;
}

// Portal safety distances (cells, chebyshev): monsters this close to a warp cell are left alone; you this close
// step away (Hold mode: only when right next to it, the held spot may be near one).
export const WARP_MOB = 6;
export const WARP_ME = 5;
export const WARP_ME_HOLD = 2;

// What a configured skill is, from the catalog: how it can be used here, or why it cannot.
export function skillKind(cat) {
	if (!cat) return { usable: true, natural: 'attack', note: '' };
	if (cat.tg) return { usable: false, natural: 'self', note: 'Toggle skill: it would hide or switch you mid-fight' };
	if (cat.t === 'G' || cat.t === 'T') return { usable: false, natural: 'attack', note: 'Ground skill: needs a place to aim, not supported yet' };
	if (cat.t === 'U') {
		if (cat.selfOk !== 1) return { usable: false, natural: 'buff', note: 'Support skill: would be aimed at the monster; not supported yet' };
		// A Support skill with no duration (Heal) is used in a fight, on yourself; the others are kept up as buffs.
		return cat.du ? { usable: true, natural: 'buff', note: 'Cast on yourself by the server when it runs out' }
			: { usable: true, natural: 'self', note: 'Cast on yourself by the server' };
	}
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
	let job = null; // { family, cls, name } from the server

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

	// The character's job, read again with the skills (a job change brings new skills).
	async function readJob() {
		const r = await ask('job', '', 5000);
		if (!r || !r.startsWith('OK|')) return job;
		const [, family, cls, ...name] = r.split('|');
		job = { family: family || 'other', cls: Number(cls) || 0, name: name.join('|') || '' };
		return job;
	}

	async function learnedSkills() {
		const [r] = await Promise.all([ask('skills', '', 5000), readJob()]);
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
	let buffReplyAt = 0; // when the server last said how long each buff has left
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
	let healing = false;
	let roamNoMove = 0; // roam walks in a row that did not move us
	const move = (() => { try { return api.movement?.register?.('huntcraft', () => {}) || null; } catch { return null; } })();
	let nudgeUntil = 0;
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
	// v1.5.1: portals, death, loot
	const warpCells = new Map(); // map -> Set("x,y") of cells a warp (or touch NPC) covers, as the server reported
	let portalAt = 0, portalBusy = false;
	let warpEscape = { since: 0, tries: 0 };
	let death = null; // { at, step: 'wait'|'token'|'save', ... }
	const dropsByMob = new Map(); // monster class -> [{ id, rate, name }]
	const itemNames = new Map(); // item id -> name
	const ownHits = new Map(); // monster gid -> last own hit on it
	const deathSpots = []; // { x, y, cls, at, checked }
	let lootQueue = []; // { x, y, id, since, tries }
	let lastPickAt = 0;
	let lootBusy = false;
	let alootSet = false;
	let pickupOk = true;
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
			running, state, reason, era, serverOk, lastServerError, job,
			anchor, fails, lowSp, tpInfo, gear, resting, mapCount,
			warpNear: lastPos ? warpDist(lastPos[0], lastPos[1]).d : 99, died: death ? death.step : '', lootQueue: lootQueue.length, alootSet,
			targets: [...mobs.values()].filter(eligible).length,
			nearby: mobs.size,
			assigned: assigned.map((a) => ({ ...a })),
			skillStatus: profile.combat.skills.map((s, i) => {
				const rt = runtime.get(i) || {};
				const g = gearProblem(cat(s.id), gear);
				let buff = '';
				if (s.on && s.use === 'buff' && running) {
					const left = buffLeft.has(s.id) && buffLeft.get(s.id) >= 0 && now() - buffReplyAt < 10000 ? buffLeft.get(s.id) - (now() - buffReplyAt) : null;
					const c = cat(s.id);
					const needSp = at(c?.sp, levelOf(s.id) || c?.m || 1);
					let sp = 0; try { sp = api.snapshot().player?.sp || 0; } catch {}
					if (left !== null && left >= 2500) buff = `active, ${Math.round(left / 1000)}s left`;
					else if (needSp && sp < needSp) buff = `waiting for SP (${needSp} needed)`;
					else if (left !== null) buff = 'ran out: casting again';
				}
				return { id: s.id, notLearned: !!rt.notLearned, lastOk: rt.lastOk || 0, fails: rt.fails || 0, gear: g, lastFail: rt.lastFail || '', buff };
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
		if (m.nearWarp && profile.hunt.portalSafe) return false;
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
				mobs.set(gid, { gid, cls, x, y, hp, aggro: aggro === 1, seen: t, nearWarp: warpDist(x, y).d <= WARP_MOB });
			}
			for (const [gid, m] of mobs) {
				if (!seen.has(gid)) {
					// Killed or gone: next target right away. One we hit lately died there: look for its drops.
					if (profile.loot.mode !== 'off' && t - (ownHits.get(gid) || 0) < 15000) deathSpots.push({ x: m.x, y: m.y, cls: m.cls, at: t, checked: false, tries: 0 });
					ownHits.delete(gid);
					mark(gid, false);
					mobs.delete(gid);
				}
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
	// Skills only (basic attacks off): skills are pressed again and again, even on cooldown.
	const spamMode = () => !profile.combat.basicAttack;
	const SPAM_GAP = 120; // ms between two presses of the same skill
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
		const rt = runtime.get(i) || {};
		const lv = levelOf(s.id) || c?.m || 1;
		const dur = at(c?.du, lv);
		const every = s.every > 0 ? s.every * 1000 : dur > 0 ? Math.max(3000, dur - 3000) : 30000;
		const byTimer = now() - (rt.lastOk || 0) >= every;
		if (buffLeft.has(s.id) && buffLeft.get(s.id) >= 0 && now() - buffReplyAt < 10000) {
			const left = buffLeft.get(s.id) - (now() - buffReplyAt);
			// The server's timer, unless it claims the buff outlived its own duration (then a different status is
			// tracked than this skill gives: go by the duration).
			if (left >= 2500 && dur > 0 && rt.lastOk && now() - rt.lastOk > dur + 5000) return true;
			return left < 2500;
		}
		return byTimer;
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
		buffReplyAt = now();
	}

	function press(i, s, snap) {
		const c = cat(s.id);
		const rt = runtime.get(i) || {};
		runtime.set(i, rt);
		rt.lastPress = now();
		const lv = levelOf(s.id) || c?.m || 1;
		// Skills only: a press the game refuses (cooldown, delay) is known within a third of a second; press again then.
		const window = (spamMode() && s.use !== 'buff' ? 350 : 900) + at(c?.ct, lv) + (c?.ct ? 400 : 0);
		if (c?.t === 'U') {
			pending = { idx: i, id: s.id, at: now(), sp: snap.player.sp, deadline: now() + window + 1500, server: true, name: c?.n };
			ask('selfbuff', `${s.id} ${lv}`, 3000).then((r) => {
				if (!pending || pending.idx !== i) return;
				if (!r || !r.startsWith('OK|')) {
					if (r && r.includes('active')) { finishPending(true, snap); return; }
					if (r && r.includes('full')) { pending = null; return; } // Heal at full HP: nothing to do, not a failure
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
		// Skills only: no basic attack in between (it is only used when no skill can be used at all).
		if (ok) {
			if (s && s.use === 'buff') buffAskedAt = 0; // read its new timer from the server now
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
			if (spamMode() && s && s.use !== 'buff') { rt.backoff = 0; rt.lastFail = 'waiting for the game to take it (cooldown?)'; }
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
			// Nothing at all happened: try the other Skill window next time (unless this window worked before: then it
			// was the cooldown).
			if (!(runtime.get(pending.idx) || {}).lastOk) winPick.set(pending.id, (winPick.get(pending.id) || 0) + 1);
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
			if (spamMode() && castable(i) && now() - ((runtime.get(i) || {}).lastPress || 0) >= SPAM_GAP && condOk(s, snap, target) && spEnough(s, snap)) return i;
			return null;
		}
		for (const i of usableIdx) {
			const s = list[i];
			if (ready(i, s) && condOk(s, snap, target) && spEnough(s, snap)) return i;
		}
		if (spamMode()) return spamPick(usableIdx, snap, target);
		return null;
	}
	function hasSpamSkill(snap, target) {
		return profile.combat.skills.some((s, i) => s.on && s.use !== 'buff' && cat(s.id)?.t !== 'U' && skillKind(cat(s.id)).usable
			&& !gearProblem(cat(s.id), gear) && castable(i) && !(runtime.get(i) || {}).notLearned && condOk(s, snap, target) && spEnough(s, snap));
	}
	// Skills only, nothing known to be ready: press the first skill that may be used anyway (the game decides).
	function spamPick(usableIdx, snap, target) {
		const list = profile.combat.skills;
		for (const i of usableIdx) {
			const s = list[i];
			const rt = runtime.get(i) || {};
			if (rt.notLearned || cat(s.id)?.t === 'U') continue;
			if (s.every > 0 && now() - (rt.lastOk || 0) < s.every * 1000) continue;
			if (now() - (rt.lastPress || 0) < SPAM_GAP) continue;
			if (condOk(s, snap, target) && spEnough(s, snap)) return i;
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
				const [, dx, dy] = r.split('|').map(Number);
				walk.dest = Number.isFinite(dx) && Number.isFinite(dy) ? [dx, dy] : null;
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
		const [, skill, sp, inf, wings, blockedMap, , , tokens] = r.split('|').map(Number);
		tpInfo = { skill, sp, infinite: inf === 1, wings, blocked: blockedMap === 1, tokens: tokens || 0 };
		emit();
		return tpInfo;
	}
	async function teleport(why) {
		const t = now();
		if (t < tpOffUntil || t - lastTpAt < 1000) return false;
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
		buffAskedAt = 0; // check the buffs again right away
		goal = null;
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

	// ---- portals ------------------------------------------------------------------------------------------------
	function warpDist(x, y) {
		const set = anchor && warpCells.get(anchor.map);
		let d = 99, at = null;
		if (set) for (const k of set) {
			const [wx, wy] = k.split(',').map(Number);
			const dd = dist(x, y, wx, wy);
			if (dd < d) { d = dd; at = [wx, wy]; }
		}
		return { d, at };
	}
	async function refreshPortal() {
		if (portalBusy || !anchor) return;
		portalBusy = true;
		try {
			const r = await ask('portal', '7', 2500);
			if (!running || !r || !r.startsWith('OK|')) return;
			const map = anchor.map;
			if (!warpCells.has(map)) warpCells.set(map, new Set());
			const set = warpCells.get(map);
			const before = set.size;
			for (const rec of r.split('|').slice(3).join('|').split(';')) {
				const [x, y] = rec.split(',').map(Number);
				if (Number.isInteger(x) && Number.isInteger(y)) set.add(`${x},${y}`);
			}
			if (set.size !== before) {
				for (const m of mobs.values()) m.nearWarp = warpDist(m.x, m.y).d <= WARP_MOB;
				applyMarks();
			}
		} finally {
			portalBusy = false;
		}
	}
	// Too close to a warp: walk away from it; teleport only when walking doesn't get us clear. True while handling it.
	function portalGuard(pos, t) {
		if (!profile.hunt.portalSafe) return false;
		const w = warpDist(pos[0], pos[1]);
		const limit = profile.hunt.mode === 'hold' ? WARP_ME_HOLD : WARP_ME;
		if (w.d > limit) { warpEscape = { since: 0, tries: 0 }; return false; }
		if (!warpEscape.since) { warpEscape = { since: t, tries: 0 }; note('portal', { d: w.d, at: w.at, pos }); }
		if (t - warpEscape.since > 5000 && warpEscape.tries >= 3 && t >= tpOffUntil && t - lastTpAt > 4000) {
			warpEscape = { since: t, tries: 0 };
			teleport('could not walk clear of a warp portal');
			return true;
		}
		// A walk that is not moving us ends now, so the next try (or the teleport) is not held up.
		if (walk.until && t - walk.started > 1200 && t - lastMoveAt > 1200) walk.until = 0;
		if (t > walk.until && !walk.busy) {
			let dx = pos[0] - w.at[0], dy = pos[1] - w.at[1];
			if (!dx && !dy) { const a = Math.random() * Math.PI * 2; dx = Math.cos(a); dy = Math.sin(a); }
			const len = Math.hypot(dx, dy) || 1;
			warpEscape.tries++;
			walkTo('roam', `${Math.round((dx / len) * 100)} ${Math.round((dy / len) * 100)} 8`);
		}
		setState('Stepping away', `a warp portal is ${w.d} cell${w.d === 1 ? '' : 's'} away`);
		return true;
	}

	// ---- death: the game's own death window ----------------------------------------------------------------------
	function deathButton(sel) {
		for (const c of api.components.current()) {
			if (c.name !== 'Escape' || !c.root) continue;
			const b = c.root.querySelector(sel);
			if (b) return b;
		}
		return null;
	}
	function onDead(t) {
		if (!death) {
			death = { at: t, step: 'wait' };
			pending = null; walk.until = 0; resting = false; healing = false; engaged = { gid: 0, since: 0, startPos: null };
			refreshTpInfo();
			note('death', { pos: lastPos, tokens: tpInfo?.tokens });
			setState('Died', 'checking for a Token of Siegfried');
			return;
		}
		if (death.step === 'wait' && t - death.at > 1200) {
			const tokens = tpInfo ? tpInfo.tokens : 0;
			if (profile.recovery.deathToken && tokens > 0) {
				const b = deathButton('.resurection');
				if (b) { b.click(); death.step = 'token'; death.tokenAt = t; setState('Died', 'using a Token of Siegfried'); return; }
			}
			death.step = 'save-now';
			death.why = !profile.recovery.deathToken ? 'Tokens are switched off' : tokens > 0 ? 'the Resurrection button was not found' : 'no Token of Siegfried';
		}
		if (death.step === 'token' && t - death.tokenAt > 3000) { death.step = 'save-now'; death.why = 'the Token did not revive you'; }
		if (death.step === 'save-now') {
			const b = deathButton('.savepoint');
			if (!b) { stop('Stopped: you died (the death window was not found)'); death = null; return; }
			b.click();
			death.step = 'save';
			death.saveAt = t;
			setState('Died', `${death.why}: returning to your save point`);
			return;
		}
		if (death.step === 'save' && t - death.saveAt > 10000) { stop('Stopped: you died, and returning to the save point did not happen'); death = null; }
	}

	// ---- loot ----------------------------------------------------------------------------------------------------
	async function loadDrops(classes) {
		const need = [...new Set(classes.map(Number))].filter((c) => c > 0 && !dropsByMob.has(c)).slice(0, 20);
		if (!need.length) return true;
		const r = await ask('drops', need.join(','), 8000);
		if (!r || !r.startsWith('OK|')) return false;
		for (const c of need) dropsByMob.set(c, []);
		for (const rec of r.slice(3).split(';')) {
			if (!rec) continue;
			const [c, id, rate, ...name] = rec.split(',');
			const list = dropsByMob.get(Number(c));
			if (!list || !Number(id)) continue;
			if (!list.some((d) => d.id === Number(id))) list.push({ id: Number(id), rate: Number(rate) || 0, name: name.join(',').trim() });
			itemNames.set(Number(id), name.join(',').trim());
		}
		emit();
		return true;
	}
	function lootIdsFor(cls) {
		const l = profile.loot;
		if (l.mode === 'off' || !anchor) return [];
		const drops = dropsByMob.get(cls);
		if (l.mode === 'all') return drops ? drops.map((d) => d.id) : [];
		const ticked = l.items[anchor.map] || [];
		return drops ? ticked.filter((id) => drops.some((d) => d.id === id)) : ticked;
	}
	async function checkSpot(spot) {
		if (!dropsByMob.has(spot.cls)) await loadDrops([spot.cls]);
		const ids = lootIdsFor(spot.cls);
		if (!ids.length || !running) { spot.done = true; return; }
		const r = await ask('floor', `${spot.x} ${spot.y} ${ids.slice(0, 40).join(',')}`, 3000);
		spot.tries = (spot.tries || 0) + 1;
		if (!running || !r || !r.startsWith('OK|')) { spot.done = true; return; }
		const found = r.slice(3).split(';').filter(Boolean).length;
		if (!found && spot.tries < 2) { spot.checked = false; spot.at = now() + 300; return; }
		spot.done = true;
		for (const rec of r.slice(3).split(';')) {
			const [x, y, id] = rec.split(',').map(Number);
			if (!Number.isInteger(x) || !id) continue;
			if (!lootQueue.some((q) => q.x === x && q.y === y && q.id === id)) lootQueue.push({ x, y, id, since: now(), tries: 0 });
		}
		if (lootQueue.length) { emit(); queueMicrotask(tick); }
	}
	async function recheckItem(q) {
		const r = await ask('floor', `${q.x} ${q.y} ${q.id}`, 2500);
		if (!r || !r.startsWith('OK|')) return;
		const still = r.slice(3).split(';').some((rec) => { const [x, y, id] = rec.split(',').map(Number); return x === q.x && y === q.y && id === q.id; });
		if (still) { q.since = now(); if (!lootQueue.includes(q)) lootQueue.push(q); queueMicrotask(tick); } // still there: again
		else note('loot', { picked: q.id });
		emit();
	}
	// Walk onto the item's cell and press the game's pick-up button (it picks up the item closest to you).
	function lootStep(pos, t) {
		lootQueue = lootQueue.filter((q) => t - q.since < 15000 && q.tries < 4);
		if (!lootQueue.length) return false;
		const q = lootQueue.slice().sort((a, b) => dist(a.x, a.y, pos[0], pos[1]) - dist(b.x, b.y, pos[0], pos[1]))[0];
		const d = dist(q.x, q.y, pos[0], pos[1]);
		const name = itemNames.get(q.id) || `item ${q.id}`;
		if (d > 0 && !(d === 1 && q.walked >= 2)) {
			if (t > walk.until && !walk.busy) { q.walked = (q.walked || 0) + 1; walkTo('walk', `${q.x} ${q.y}`); }
			if (walk.until && ((walk.dest && dist(pos[0], pos[1], walk.dest[0], walk.dest[1]) === 0) || (t - walk.started > 500 && t - lastMoveAt > 500))) walk.until = 0;
			setState('Looting', `walking to ${name}`);
			return true;
		}
		if (t - lastPickAt < 100) { setState('Looting', `picking up ${name}`); return true; }
		lastPickAt = t;
		q.tries++;
		let ok = false;
		try { ok = api.actions.perform('pickup'); } catch {}
		if (!ok) { pickupOk = false; lootQueue = []; setState('Searching', "the game's pick-up button was not found: loot left on the floor"); return false; }
		// Taken off the list at once (the next item, or the hunt, goes on); the server says a moment later whether it
		// is really gone, and it is put back if not.
		lootQueue = lootQueue.filter((o) => o !== q);
		setTimeout(() => { recheckItem(q); }, 250);
		setState('Looting', `picking up ${name}`);
		return true;
	}
	// The player's @alootid list: the first 10 ticked items for this map (Ticked mode only).
	async function applyAutoloot() {
		const l = profile.loot;
		const ids = l.mode === 'ticked' && anchor ? (l.items[anchor.map] || []).slice(0, 10) : [];
		if (!ids.length) { if (alootSet) { alootSet = false; await ask('aloot', 'reset', 3000); } return; }
		const r = await ask('aloot', ids.join(','), 4000);
		alootSet = !!(r && r.startsWith('OK|'));
		emit();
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

		if (anchor && map !== anchor.map) {
			if (death && death.step === 'save') {
				const why = death.why;
				death = null;
				ask('sit', '', 2000);
				stop(`Stopped: you died (${why}) and are back at your save point, sitting down`);
				return;
			}
			stop('Stopped: you changed maps (a warp portal?)');
			return;
		}
		if (p.maxHp > 0 && p.hp <= 0) { onDead(t); return; }
		if (death && death.step === 'save') {
			// Back at a save point on this same map.
			const why = death.why;
			death = null;
			ask('sit', '', 2000);
			stop(`Stopped: you died (${why}) and are back at your save point, sitting down`);
			return;
		}
		if (death) {
			// Alive again on the same map: the Token worked.
			log('revived with a Token of Siegfried');
			note('revived', {});
			death = null;
			lastPos = pos; lastProgressAny = t; idleSince = t;
			refreshTpInfo();
			if (t >= tpOffUntil) teleport('revived: getting away from what killed you');
			else setState('Searching', 'revived with a Token of Siegfried');
			return;
		}

		// A jump of more than a few cells between two ticks is a teleport (yours or ours): follow it.
		if (lastPos && dist(pos[0], pos[1], lastPos[0], lastPos[1]) > 6) onTeleported(pos, map);
		if (tpPending && t - tpPending > 5000) tpPending = 0;
		// What you can see counts as visited: the 3x3 buckets (36 cells) around you.
		for (let bx = -1; bx <= 1; bx++) for (let by = -1; by <= 1; by++) visited.set(bucket(pos[0] + bx * 12, pos[1] + by * 12), t);
		if (lastPos && (pos[0] !== lastPos[0] || pos[1] !== lastPos[1])) { lastMoveAt = t; lastProgressAny = t; }
		lastPos = pos;

		const r = profile.recovery;
		const hpPct = p.maxHp > 0 ? (p.hp / p.maxHp) * 100 : 100;
		const spPct = p.maxSp > 0 ? (p.sp / p.maxSp) * 100 : 100;

		if (r.critHp > 0 && hpPct <= r.critHp) {
			if (r.critAction === 'stop') {
				if (r.critTeleport) teleport('HP is critical');
				stop(`Stopped: HP fell to ${Math.round(hpPct)}%`);
				return;
			}
			// Escape: get away if we can (the Rest rule then sits down where we land); otherwise keep fighting and healing.
			if ((!resting || t - lastHitOnMe < 3000) && t >= tpOffUntil && t - lastTpAt > 3000) teleport(`HP ${Math.round(hpPct)}%: getting away`);
		}
		// Heal: start at healHp and keep pressing (as fast as the game takes it) until healUntil.
		if (r.healKey) {
			if (!healing && hpPct <= r.healHp) healing = true;
			else if (healing && hpPct >= r.healUntil) healing = false;
			if (healing && t - lastHealAt >= r.healCd * 1000) { lastHealAt = t; pressKey(r.healKey); }
		}
		if (!lowSp && spPct <= r.spLow) lowSp = true;
		else if (lowSp && spPct >= r.spResume) lowSp = false;

		if (t - lastScanAt > 400) scan();
		if (t - buffAskedAt > 4000) { buffAskedAt = t; refreshBuffs(); }
		if (t - tpInfoAt > 30000) { tpInfoAt = t; refreshTpInfo(); }
		if (t - gearAt > 5000) { gearAt = t; refreshGear(); }
		if (profile.hunt.portalSafe && t - portalAt > 1000) { portalAt = t; refreshPortal(); }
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
		if (portalGuard(pos, t)) return;

		// Buffs are kept up with or without a target, and even when SP is low (each still needs its own SP);
		// low SP only holds back attack skills. (v1.3.3 skipped buffs at low SP, so on a small SP pool they never came back.)
		{
			const list = profile.combat.skills;
			for (let i = 0; i < list.length; i++) {
				const s = list[i];
				if (!s.on || s.use !== 'buff' || !skillKind(cat(s.id)).usable || gearProblem(cat(s.id), gear)) continue;
				if (cat(s.id)?.t !== 'U' && !castable(i)) continue;
				if (buffDue(i, s) && condOk(s, snap, null) && spEnough(s, snap)) { if (press(i, s, snap)) return; }
			}
		}

		if (profile.loot.mode !== 'off' && pickupOk) {
			for (const spot of deathSpots) if (!spot.checked && t >= spot.at) { spot.checked = true; checkSpot(spot); }
			while (deathSpots.length && ((deathSpots[0].checked && deathSpots[0].done) || t - deathSpots[0].at > 10000)) deathSpots.shift();
			if (lootQueue.length && t - lastHitOnMe > 2000 && lootStep(pos, t)) return;
		}

		// Is the focused monster one of ours?
		const focus = snap.target;
		if (focus && focus.maxHp > 0 && focus.hp <= 0) {
			// Just died. Its spot is checked for loot right away.
			const dead = mobs.get(focus.id);
			if (dead && profile.loot.mode !== 'off') deathSpots.push({ x: dead.x, y: dead.y, cls: dead.cls, at: t, checked: false, tries: 0 });
			ownHits.delete(focus.id);
			mobs.delete(focus.id);
			lastAttackCall = 0;
		}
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
			if (walk.until && t - walk.started > 600 && t - lastMoveAt > 600) walk.until = 0;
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
			if (dist(fm.x, fm.y, pos[0], pos[1]) > 2) {
				const threat = [...mobs.values()]
					.filter((m) => m.gid !== fm.gid && eligible(m) && dist(m.x, m.y, pos[0], pos[1]) <= 2 && (m.aggro || (attackers.get(m.gid) || 0) > t - 4000))
					.sort((a, b) => dist(a.x, a.y, pos[0], pos[1]) - dist(b.x, b.y, pos[0], pos[1]))[0];
				if (threat) {
					// Hide the far target from the game's attack for a moment, so it picks the one hitting us.
					blocked.set(fm.gid, t + 2500);
					mark(fm.gid, true);
					engaged = { gid: threat.gid, since: t, startPos: pos };
					lastAttackCall = t;
					api.actions.attackNearest();
					note('retarget', { from: fm.gid, to: threat.gid });
					setState('Fighting', `${monsterName(threat.cls)} (next to you) first`);
					return;
				}
			}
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
				// Skills only and a skill is waiting for its turn: no basic attack in the gap.
				if (spamMode() && hasSpamSkill(snap, fm)) { setState('Casting', `${monsterName(fm.cls)}: waiting for the skill`); return; }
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
		if (r.idleTp && t - idleSince > r.idleTpSec * 1000 && t >= tpOffUntil && t - lastTpAt > Math.max(1000, r.idleTpSec * 1000)) {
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
		if (nudgeUntil) {
			if (t < nudgeUntil) return;
			nudgeUntil = 0;
			try { move?.end(); } catch {}
		}
		if (walk.until && ((walk.dest && dist(pos[0], pos[1], walk.dest[0], walk.dest[1]) <= 1) || (t - walk.started > 600 && t - lastMoveAt > 600))) {
			walk.until = 0;
			arrivedAt = t;
			lastScanAt = 0; // look around here right away
			// Did that walk move us at all?
			if (walk.from && dist(pos[0], pos[1], walk.from[0], walk.from[1]) < 2) roamNoMove++;
			else roamNoMove = 0;
		}
		if (t > walk.until && !walk.busy && !heading && lastScanAt >= arrivedAt) {
			if (roamNoMove >= 2) { const w = roamWatchdog(pos); if (w) return; }
			headOut(pos);
		}
	}

	// Roaming is not moving us: escalate until something works. Never just stand there.
	// Nothing in sight: ask the server where the monsters you want are on the whole map, and walk toward the nearest
	// group (a stretch at a time). Plain roaming only when none of them are alive on this map.
	let heading = false;
	let arrivedAt = 0; // when the last roam stretch ended: the next goes out after a scan from there
	let mapCount = -1; // wanted monsters alive on the map, as of the last ask
	// Where roaming is going: a part of the map not seen lately (a wanted group there, or a compass heading). Kept
	// through fights, so after a kill the hunt walks on instead of circling the spot. { kind, x, y, dx, dy, at, from, fails }
	let goal = null;
	const ageAt = (x, y) => { const seen = visited.get(bucket(x, y)); return seen ? now() - seen : 10 * 60 * 1000; };
	async function pickGoal(pos) {
		const sel = anchor && selectedFor(anchor.map);
		const r = await ask('nearest', `${sel ? [...sel].join(',') : 'all'} ${SIGHT + 1}`, 2500);
		const cands = [];
		const fwd = (dx, dy) => (lastHeading ? (dx * lastHeading[0] + dy * lastHeading[1]) : 0);
		if (r && r.startsWith('OK|')) {
			const parts = r.split('|');
			mapCount = Number(parts[1]) || 0;
			const list = (parts.slice(2).join('|') || '').split(';').filter(Boolean).map((x) => {
				const [mx, my, cls, d] = x.split(',').map(Number);
				return { x: mx, y: my, cls, d };
			}).filter((m) => Number.isFinite(m.x) && m.d > SIGHT);
			for (const m of list) {
				const group = list.filter((o) => o !== m && dist(o.x, o.y, m.x, m.y) <= 8).length + 1;
				const len = Math.hypot(m.x - pos[0], m.y - pos[1]) || 1;
				const score = Math.min(600, ageAt(m.x, m.y) / 1000) + group * 20 - m.d * 0.8 + fwd((m.x - pos[0]) / len, (m.y - pos[1]) / len) * 25 + Math.random() * 20;
				cands.push({ kind: 'mob', x: m.x, y: m.y, cls: m.cls, group, d: m.d, score });
			}
		}
		for (let i = 0; i < 8; i++) {
			const a = (i / 8) * Math.PI * 2 + Math.random() * 0.4;
			const dx = Math.cos(a), dy = Math.sin(a);
			const x = Math.round(pos[0] + dx * 30), y = Math.round(pos[1] + dy * 30);
			if (x < 5 || y < 5) continue;
			const score = Math.min(600, ageAt(x, y) / 1000) - 24 + fwd(dx, dy) * 25 + Math.random() * 20 - (mapCount > 0 ? 30 : 0);
			cands.push({ kind: 'dir', x, y, dx, dy, score });
		}
		cands.sort((a, b) => b.score - a.score);
		const g = cands[0];
		if (!g) return null;
		const len = Math.hypot(g.x - pos[0], g.y - pos[1]) || 1;
		lastHeading = [(g.x - pos[0]) / len, (g.y - pos[1]) / len];
		note('goal', { kind: g.kind, to: [g.x, g.y], score: Math.round(g.score) });
		return { ...g, at: now(), from: pos, fails: 0 };
	}
	function goalDone(pos) {
		if (!goal) return true;
		const t = now();
		if (goal.fails >= 2) return true;
		if (goal.kind === 'mob') return dist(pos[0], pos[1], goal.x, goal.y) <= 5 || t - goal.at > 40000;
		return dist(pos[0], pos[1], goal.from[0], goal.from[1]) >= 30 || t - goal.at > 25000;
	}
	async function headOut(pos) {
		heading = true;
		try {
			if (goalDone(pos)) goal = await pickGoal(pos);
			if (!running) return;
			if (goal) {
				const from = pos;
				const went = goal.kind === 'mob'
					? await walkTo('goto', `${goal.x} ${goal.y}`)
					: await walkTo('roam', `${Math.round(goal.dx * 100)} ${Math.round(goal.dy * 100)} ${roamNoMove ? 10 : 18}`);
				if (went) { walk.from = from; goal.fails = 0; } else { goal.fails++; roamNoMove++; }
				const far = dist(pos[0], pos[1], goal.x, goal.y);
				setState('Searching', goal.kind === 'mob'
					? `heading to ${monsterName(goal.cls)}${goal.group > 1 ? ` and ${goal.group - 1} more` : ''}, ${far} cells away`
					: mapCount === 0 ? 'none of your monsters are alive on this map right now: roaming until they respawn' : 'roaming toward a part of the map not seen lately');
				return;
			}
			const sel = anchor && selectedFor(anchor.map);
			const r = await ask('nearest', `${sel ? [...sel].join(',') : 'all'} ${SIGHT + 1}`, 2500);
			if (!running) return;
			let target = null;
			if (r && r.startsWith('OK|')) {
				const parts = r.split('|');
				mapCount = Number(parts[1]) || 0;
				const list = (parts.slice(2).join('|') || '').split(';').filter(Boolean).map((x) => {
					const [mx, my, cls, d] = x.split(',').map(Number);
					return { x: mx, y: my, cls, d };
				}).filter((m) => Number.isFinite(m.x) && m.d > SIGHT); // the ones in sight were already tried (and skipped)
				// Nearest, but a group beats a lone one a little farther away.
				let best = Infinity;
				for (const m of list) {
					const group = list.filter((o) => o !== m && dist(o.x, o.y, m.x, m.y) <= 8).length;
					const score = m.d - group * 6;
					if (score < best) { best = score; target = { ...m, group: group + 1 }; }
				}
			}
			const from = pos;
			if (target) {
				const went = await walkTo('goto', `${target.x} ${target.y}`);
				if (went) walk.from = from; else roamNoMove++;
				setState('Searching', `heading to ${monsterName(target.cls)}${target.group > 1 ? ` and ${target.group - 1} more` : ''}, ${target.d} cells away`);
				note('head', { to: [target.x, target.y], d: target.d, cls: target.cls, went });
				return;
			}
			const h = roamHeading(pos);
			const went = await walkTo('roam', `${Math.round(h[0] * 100)} ${Math.round(h[1] * 100)} ${roamNoMove ? 10 : 18}`);
			if (went) walk.from = from; else roamNoMove++;
			setState('Searching', mapCount === 0 ? 'none of your monsters are alive on this map right now: roaming until they respawn' : roamNoMove ? 'roaming the map (finding a way out)' : 'roaming the map');
		} finally {
			heading = false;
		}
	}

	function roamWatchdog(pos) {
		const t = now();
		note('roam-stuck', { tries: roamNoMove, pos });
		if (roamNoMove === 2 || roamNoMove === 3) {
			ask('stand', '', 1500); // a seated character can't walk
			lastHeading = lastHeading ? [-lastHeading[0], -lastHeading[1]] : null; // turn around
			return false; // and roam again (shorter)
		}
		if (roamNoMove === 4 && move) {
			// Let the client walk us a few steps itself, in a random direction.
			const a = Math.random() * Math.PI * 2;
			try { if (move.begin(Math.cos(a), Math.sin(a))) { nudgeUntil = t + 1500; roamNoMove++; setState('Searching', 'stepping out of a tight spot'); return true; } } catch {}
		}
		if (roamNoMove >= 5) {
			roamNoMove = 0;
			if (profile.recovery.idleTp && t >= tpOffUntil) { teleport('could not walk anywhere from here'); return true; }
			visited.clear(); // forget where we have been: any direction is fine now
		}
		return false;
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
		roamNoMove = Math.max(roamNoMove, 2); // walking out did not happen by itself: let the roam watchdog push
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
			fails = 0;
			if (r.idleTp && t >= tpOffUntil) {
				teleport('too many unreachable targets here');
			} else {
				// No teleport: leave the area on foot. Everything here stays skipped for a while.
				for (const m of mobs.values()) if (eligible(m)) { blocked.set(m.gid, t + 20000); mark(m.gid, true); }
				lastHeading = lastHeading ? [-lastHeading[0], -lastHeading[1]] : null;
				walk.until = 0;
				idleSince = t;
				setState('Moving on', 'too many monsters out of reach here: walking somewhere else');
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
					ownHits.set(e.target, now());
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
		goal = null; death = null; deathSpots.length = 0; lootQueue = []; ownHits.clear(); warpEscape = { since: 0, tries: 0 }; portalAt = 0; pickupOk = true; lootBusy = false;
		lastPos = snap.player.position; tpPending = 0; buffReplyAt = 0; visited.clear(); lastHeading = null; lastProgressAny = now(); gearAt = now(); resting = false; lastHitOnMe = 0; healing = false; roamNoMove = 0; nudgeUntil = 0; tpOffUntil = 0; tpInfoAt = 0; lastAttackCall = 0; buffAskedAt = 0; buffLeft = new Map();
		setState('Starting', 'reading your Skill window');
		await refreshGear();
		await assignSkills();
		if (!running) return false;
		if (assigned.some((a) => cat(profile.combat.skills[a.idx]?.id)?.t === 'A') && !ensureTouchTargeting()) {
			log('touch-targeting switch not found: targeted skills may wait for a click');
		}
		if (!friendlyOk) setState('Starting', 'this app cannot filter monsters (api.monsters.friendly missing): attacking the nearest');
		await refreshTpInfo();
		if (profile.loot.mode !== 'off') { applyAutoloot(); mapMonsters().then((m) => m && loadDrops(m.list.map((x) => x.cls))); }
		await refreshPortal();
		await scan();
		clearInterval(timer);
		timer = setInterval(tick, 100); // v1.5.1: 100 ms (looting and skill presses react faster)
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
		if (alootSet) { alootSet = false; ask('aloot', 'reset', 3000); } // your @alootid list is cleared again
		lootQueue = []; deathSpots.length = 0;
		if (was && walk.until > now()) ask('halt', '', 2000); // only when a server walk may still be going
		try { move?.end(); } catch {}
		nudgeUntil = 0;
		walk.until = 0;
		if (document.getElementById('SkillTargetSelection') || aimVisible()) {
			window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
		}
		mobs.clear();
		setState('Stopped', why === 'Stopped' ? '' : why.replace(/^Stopped: /, ''));
	}

	return {
		hello, learnedSkills, readJob, mapMonsters, setNames, refreshTpInfo, refreshGear,
		start, stop,
		isRunning: () => running,
		setProfile(p) { profile = normalizeProfile(p); if (running) { assignSkills(); applyMarks(); applyAutoloot(); } },
		loadDrops, dropsFor: (cls) => dropsByMob.get(Number(cls)) || null, itemName: (id) => itemNames.get(Number(id)) || '',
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
		dispose() { stop(''); offDamage?.(); listeners.clear(); try { move?.dispose(); } catch {} },
	};
}
