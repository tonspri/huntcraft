// Huntcraft v1.8.0: the hunt engine.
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
//  - Portals (v1.8.0). The server lists the cells warps cover around you; monsters close to one are left alone, and
//    if you get close yourself the hunt steps away (teleporting only when it can't get clear).
//  - Death (v1.8.0). The game's own death window: a Token of Siegfried if you carry one, otherwise the save point,
//    where the hunt sits you down and stops, saying why.
//  - Loot (v1.8.0). Ticked items go on your own @alootid list (with your own command rights); anything you want that
//    still lies where a monster died is walked to and picked up with the game's own pick-up button.
// Everything is undone on Stop: friendly marks, the touch-targeting switch, the auto-target switch.

export const VERSION = '1.8.0';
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
		combat: { mode: 'priority', attackMode: 'hybrid', basicAttack: true, spam: 'target', skills: [] },
		hunt: { mode: 'roam', holdReach: 2, defend: true, portalSafe: true, mobs: {}, never: [] }, // never: [{ id, name }], on every map
		recovery: {
			healKey: '', healHp: 50, healUntil: 80, healCd: 0.3, healItems: true, spItems: true,
			spKey: '', healSkill: true, skipItems: [], itemKinds: {}, itemBuffs: [],
			spLow: 15, spResume: 40, spMode: 'basic',
			critHp: 20, critTeleport: false, critAction: 'escape',
			tpPref: 'infinite', idleTp: true, idleTpSec: 20,
			stuckSec: 5, maxFails: 6,
			restOn: true, restHp: 35, restUntil: 90, restTeleport: true,
			deathToken: true,
		},
		loot: { mode: 'off', items: {} }, // mode: off | ticked | all; items: map -> item ids
		stop: { timeOn: false, minutes: 120, levelOn: false, level: 99, noHeal: false, then: 'stay' }, // then: stay | save
		keys: { toggle: 'Quote' },
		savedAt: 0,
	};
}

const clampNum = (v, lo, hi, def) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : def);

export const NEVER_MAX = 30;
// Accept anything the window or an older save gives and return a complete, valid profile.
export function normalizeProfile(raw) {
	const d = defaultProfile();
	const p = raw && typeof raw === 'object' ? raw : {};
	const c = p.combat || {}, h = p.hunt || {}, r = p.recovery || {}, k = p.keys || {}, l = p.loot || {}, st = p.stop || {};
	const skills = Array.isArray(c.skills) ? c.skills : [];
	const out = {
		v: 1,
		combat: {
			mode: c.mode === 'sequence' ? 'sequence' : 'priority',
			// hybrid: skills + basic attacks; skills: skills only (never a basic attack); basic: basic attacks only.
			// Profiles from before v1.8.0 only had basicAttack (off meant skills only).
			spam: c.spam === 'always' ? 'always' : 'target',
			attackMode: c.basicAttack === false && (c.attackMode === 'hybrid' || !c.attackMode) ? 'skills' : ['hybrid', 'skills', 'basic'].includes(c.attackMode) ? c.attackMode : 'hybrid',
			basicAttack: true,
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
			// At most NEVER_MAX: the list travels in one chat line to the server's "nearest".
			never: [...new Map((Array.isArray(h.never) ? h.never : []).filter((n) => Number.isInteger(n?.id) && n.id > 0).map((n) => [n.id, { id: n.id, name: String(n.name || `#${n.id}`).slice(0, 40) }])).values()].slice(0, NEVER_MAX),
		},
		recovery: {
			healKey: validKey(r.healKey),
			healItems: r.healItems !== false,
			spItems: r.spItems !== false,
			spKey: validKey(r.spKey),
			healSkill: r.healSkill !== false,
			skipItems: Array.isArray(r.skipItems) ? [...new Set(r.skipItems.map(Number).filter((x) => Number.isInteger(x) && x > 0))].slice(0, 200) : [],
			itemKinds: Object.fromEntries(Object.entries(r.itemKinds && typeof r.itemKinds === 'object' ? r.itemKinds : {}).filter(([k, v]) => Number(k) > 0 && (v === 'h' || v === 's')).slice(0, 200)),
			itemBuffs: Array.isArray(r.itemBuffs) ? [...new Set(r.itemBuffs.map(Number).filter((x) => Number.isInteger(x) && x > 0))].slice(0, 40) : [],
			healHp: clampNum(r.healHp, 1, 99, d.recovery.healHp),
			healCd: clampNum(r.healCd, 0.2, 30, d.recovery.healCd),
			healUntil: clampNum(r.healUntil, 5, 100, d.recovery.healUntil),
			spLow: clampNum(r.spLow, 0, 95, d.recovery.spLow),
			spResume: clampNum(r.spResume, 1, 100, d.recovery.spResume),
			spMode: r.spMode === 'pause' ? 'pause' : 'basic',
			critHp: clampNum(r.critHp, 0, 90, d.recovery.critHp),
			critTeleport: r.critTeleport === true,
			critAction: r.critAction === 'stop' ? 'stop' : 'escape',
			tpPref: ['skill', 'wing', 'infinite'].includes(r.tpPref) ? r.tpPref : 'infinite',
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
		stop: {
			timeOn: st.timeOn === true, minutes: Math.round(clampNum(st.minutes, 1, 1440, d.stop.minutes)),
			levelOn: st.levelOn === true, level: Math.round(clampNum(st.level, 2, 999, d.stop.level)),
			noHeal: st.noHeal === true, then: st.then === 'save' ? 'save' : 'stay',
		},
		loot: { mode: ['ticked', 'all'].includes(l.mode) ? l.mode : 'off', items: {} },
		keys: { toggle: /^[A-Za-z0-9]{1,20}$/.test(String(k.toggle ?? '')) ? String(k.toggle) : d.keys.toggle },
		savedAt: Number(p.savedAt) || 0,
	};
	out.combat.basicAttack = out.combat.attackMode === 'hybrid';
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
const OTHERS = {
	MO_KITRANSLATION: 'Gives your spirit sphere to a party member: nothing to use it on in a hunt',
	SR_POWERVELOCITY: 'Gives your spirit spheres to another player (the game refuses it on yourself): nothing to use it on in a hunt',
	AL_WARP: 'Opens a portal to another map for a Blue Gemstone: it would end the hunt',
};
export function skillKind(cat) {
	if (!cat) return { usable: true, natural: 'attack', note: '' };
	if (OTHERS[cat.a]) return { usable: false, natural: 'buff', note: OTHERS[cat.a], why: 'not for hunting' };
	if (cat.place === 'snap') return { usable: true, natural: 'self', move: true, note: 'Jumps to the next monster, then your attack skills go off there (Skills only)' };
	if (cat.tg) return cat.keep ? { usable: true, natural: 'buff', note: 'Toggle: switched on whenever it is off (never off)' }
		: { usable: false, natural: 'self', note: 'Hides or moves you: not used' };
	if (cat.t === 'G' || cat.t === 'T') {
		if (cat.dmg || cat.place === 'mob') return { usable: true, natural: 'attack', note: 'Placed on the monster you fight' };
		if (cat.place === 'feet') return { usable: true, natural: 'buff', note: 'Placed where you stand, again when it runs out' };
		return { usable: false, natural: 'attack', note: 'Moves you, or needs other players: not used' };
	}
	if (cat.t === 'U') {
		const k = cat.self || (cat.selfOk === 1 ? (cat.du ? 'buff' : 'heal') : '');
		if (!k) return { usable: false, natural: 'buff', note: 'Only for other players: not used' };
		if (k === 'buff') return { usable: true, natural: 'buff', note: 'Cast on yourself by the server when it runs out' };
		if (k === 'heal') return { usable: true, natural: 'self', note: 'Cast on you by the server when you are hurt' };
		if (k === 'cure') return { usable: true, natural: 'self', note: 'Cast on you by the server when you are poisoned, silenced, stunned…' };
		return { usable: true, natural: 'self', note: 'Cast on yourself by the server' };
	}
	if (cat.t === 'S') {
		const longBuff = (Array.isArray(cat.du) ? cat.du[cat.du.length - 1] : cat.du || 0) >= 15000;
		return { usable: true, natural: longBuff || !cat.dmg ? 'buff' : 'self', note: '' };
	}
	return { usable: true, natural: 'attack', note: '' };
}

// Where a map cell is on screen, from the camera of the last frame drawn (the client's own moveMouseToEntity math).
export function cellToScreen(cam, x, y, rect) {
	const mul = (m, v) => [0, 1, 2, 3].map((i) => m[i] * v[0] + m[4 + i] * v[1] + m[8 + i] * v[2] + m[12 + i] * v[3]);
	const c = mul(cam.pj, mul(cam.mv, [x + 0.5, -(cam.h || 0), y + 0.5, 1]));
	if (!(c[3] > 0)) return null;
	return [rect.left + (rect.width / 2) * (1 + c[0] / c[3]), rect.top + (rect.height / 2) * (1 - c[1] / c[3])];
}

const at = (v, lv) => (Array.isArray(v) ? (v[Math.max(0, Math.min(v.length - 1, (lv || v.length) - 1))] ?? 0) : (Number(v) || 0));
const dist = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by)); // RO cells: chebyshev
const SIGHT = 14; // cells: about what the screen shows around you
const mapKey = (raw) => String(raw || '').trim().toLowerCase().replace(/\.(gat|rsw|gnd)$/i, '');

export function createEngine(api, { catalog, log = () => {} }) {
	const listeners = new Set();
	// The camera of the last frame drawn, to place ground skills (a render hook is the only way a plugin sees it).
	let cam = null;
	let unhookCam = null;
	try { unhookCam = api.graphics?.hook?.({ name: 'huntcraft-aim', render(stage, c2) { const ctx = c2 && typeof c2 === 'object' ? c2 : stage; /* the game calls render(stageName, context) */ if (ctx && ctx.modelView && ctx.projection) cam = { mv: Array.from(ctx.modelView), pj: Array.from(ctx.projection), h: ctx.player ? ctx.player[2] || 0 : 0 }; } }); } catch { unhookCam = null; }
	const emit = () => { if (!listeners.size) return; const v = view(); for (const fn of listeners) try { fn(v); } catch (err) { console.error('[huntcraft] view listener', err); } };

	// ---- server requests ---------------------------------------------------------------------------------
	const inflight = new Map();
	async function ask(op, args = '', timeout = 4000) {
		if (inflight.get(op)) return null;
		inflight.set(op, true);
		const sentAt = now();
		perf.asked++;
		try {
			const text = await api.server.request('huntcraft', `${op}${args ? ` ${args}` : ''}`, { timeout });
			return typeof text === 'string' ? text : null;
		} catch (err) {
			lastServerError = String(err?.message || err);
			return null;
		} finally {
			inflight.delete(op);
			const ms = now() - sentAt;
			perf.slowest = Math.max(perf.slowest, ms);
			perf.waited += ms;
			replyMs.push(ms);
			if (replyMs.length > 10) replyMs.shift();
		}
	}
	// v1.8.0: how late the server answers now (a busy map: up to seconds). Waiting times stretch with it.
	const replyMs = [];
	const lag = () => (replyMs.length ? replyMs.reduce((a, b) => a + b, 0) / replyMs.length : 0);
	const newPerf = () => ({ at: Date.now(), asked: 0, waited: 0, slowest: 0, freezes: 0, longest: 0, teleports: 0 });
	let perf = newPerf();
	let lastTickAt = 0;
	const perfText = () => {
		const s = Math.max(1, (now() - perf.at) / 1000);
		return `${Math.round(s)} s, ${perf.asked} requests (${Math.round((perf.asked * 60) / s)}/min), answers ${Math.round(perf.waited / Math.max(1, perf.asked))} ms on average, slowest ${perf.slowest} ms; ${perf.freezes} pauses over 0.5 s (longest ${perf.longest} ms); ${perf.teleports} teleports`;
	};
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
	let buffSentAt = 0; // when the answer in buffLeft was asked for
	let buffReplyAt = 0; // when the server last said how long each buff has left
	let scanBusy = false;
	let lastOwnHit = { target: 0, at: 0 };
	let engaged = { gid: 0, since: 0, startPos: null };
	let lastAttackCall = 0;
	let deadFocus = 0, lastFocus = 0, engageOk = false;
	let fails = 0;
	let lastFailAt = 0;
	let lowSp = false;
	let lastHealAt = 0;
	// v1.8.0: healing and SP items found in the bag ({ id, idx, amt, name }), Heal when learned.
	let potions = { hp: [], sp: [] };
	let bagReadAt = 0; // when the bag was last read
	let potionsDue = 0, spDrinking = false, lastSpItemAt = 0, lastHealSkillAt = 0;
	let startedAt = 0, castSince = 0, weightPct = 0, strayed = null, lastAnchorPos = null;
	let itemBuffsFound = [], itemBuffsAt = 0, itemBuffsReplyAt = 0, itemBuffsBusy = false;
	const itemBuffUsedAt = new Map();
	const BAG_SLOT = 35; // an item not shown in the Inventory window goes on the hotbar's last slot to be used
	let walk = { busy: false, until: 0, kind: '', started: 0 };
	let tpInfoAt = 0;
	const approachTries = new Map(); // gid -> server walks tried toward it
	let idleSince = 0;
	let lastTpAt = 0;
	let tpPending = 0;
	let tpHow = ''; // what the last teleport used (skill, wing, infinite)
	let tpMissed = 0; // teleports the server said it did that did not move us, in a row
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
	// v1.8.0: portals, death, loot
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
			anchor, fails, lowSp, tpInfo, potions, spDrinking, gear, resting, mapCount, itemBuffs: itemBuffsFound, weightPct,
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
			session: session && { ...session, secs: Math.floor(((session.endedAt || now()) - session.startedAt) / 1000), items: [...session.items].map(([id, n]) => ({ id, n })).sort((a, b) => b.n - a.n) },
		};
	}

	// ---- this hunt in numbers ----------------------------------------------------------------------------------
	let session = null; // { startedAt, endedAt, kills, base, job, baseLv0, baseLv, jobLv0, jobLv, deaths, items: Map(id -> n) }
	let lastStats = null, statsAt = 0;
	async function refreshStats() {
		const s = session;
		let r = null;
		for (let i = 0; i < 4 && !r; i++) { // busy (the read of a hunt that just ended) or no answer: once more
			if (i) await new Promise((go) => setTimeout(go, 500));
			if (s !== session) return;
			r = await ask('stats', '', 4000);
		}
		if (!s || s !== session || !r || !r.startsWith('OK|')) return;
		const [, baseLv, jobLv, baseExp, jobExp, nextBase, nextJob, kills, bagText = ''] = r.split('|');
		const cur = { baseLv: Number(baseLv), jobLv: Number(jobLv), baseExp: Number(baseExp), jobExp: Number(jobExp), nextBase: Number(nextBase), nextJob: Number(nextJob), kills: Number(kills), bag: new Map() };
		for (const rec of bagText.split(';')) { const [id, n] = rec.split(',').map(Number); if (id > 0) cur.bag.set(id, (cur.bag.get(id) || 0) + n); }
		const was = lastStats;
		lastStats = cur;
		if (!was) { s.baseLv0 = cur.baseLv; s.jobLv0 = cur.jobLv; } else {
			// EXP only ever adds up: what a death takes away is not subtracted. Over a level: the rest of the old one + the new.
			// shortcut: two or more levels between two reads (5 s) miss the EXP of the levels in between.
			const gain = (l0, l1, e0, e1, next) => (l1 > l0 ? Math.max(0, next - e0) + e1 : Math.max(0, e1 - e0));
			s.base += gain(was.baseLv, cur.baseLv, was.baseExp, cur.baseExp, was.nextBase);
			s.job += gain(was.jobLv, cur.jobLv, was.jobExp, cur.jobExp, was.nextJob);
			s.kills += Math.max(0, cur.kills - was.kills);
			for (const [id, n] of cur.bag) { const more = n - (was.bag.get(id) || 0); if (more > 0) s.items.set(id, (s.items.get(id) || 0) + more); }
		}
		s.baseLv = cur.baseLv; s.jobLv = cur.jobLv;
		emit();
	}
	// The limits you set (Session tab). Returns why to stop, or ''.
	function limitReached(t) {
		const l = profile.stop;
		if (l.timeOn && t - session.startedAt >= l.minutes * 60000) return `${l.minutes} minute${l.minutes === 1 ? '' : 's'} are up`;
		if (l.levelOn && session.baseLv >= l.level) return `you are base level ${session.baseLv}`;
		if (l.noHeal && bagReadAt > session.startedAt && !potions.hp.length) return 'no healing items left in your bag';
		return '';
	}
	async function finishAtLimit(why) {
		const home = profile.stop.then === 'save';
		stop(`Stopped: ${why}${home ? ', returning to your save point' : ''}`);
		if (!home) return;
		const r = await ask('savepoint', '', 4000);
		if (running) return;
		const no = r ? r.split('|')[1] : 'no answer';
		setState('Stopped', r && r.startsWith('OK|') ? `${why}, and you are back at your save point`
			: `${why}. Not returned to your save point: ${no === 'nothing' ? 'no Butterfly Wing, and no Teleport Lv 2 with 10 SP' : no === 'noreturn' ? 'this map does not allow it' : no}`);
	}

	// ---- monster filter --------------------------------------------------------------------------------------
	function selectedFor(map) {
		const ids = profile.hunt.mobs[map];
		return Array.isArray(ids) && ids.length ? new Set(ids) : null;
	}
	const isNever = (cls) => profile.hunt.never.some((n) => n.id === cls);
	// What the server's "nearest" should look for: the ticked kinds, or all except the never-hunt ones.
	function wantArg() {
		const sel = anchor && selectedFor(anchor.map);
		if (sel) return [...sel].filter((c) => !isNever(c)).join(',') || '0';
		return profile.hunt.never.length ? `!${profile.hunt.never.map((n) => n.id).join(',')}` : 'all';
	}
	function eligible(m) {
		if (!m || m.hp <= 0 || isNever(m.cls)) return false; // never means never: not even when it attacks you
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
			const from = landedAt, sent = now();
			const r = await ask('scan', String(SIGHT + 2), 3000);
			if (!running || from !== landedAt) return; // v1.8.0: teleported meanwhile: that list is about the old place
			if (!r || !r.startsWith('OK|')) { if (!r) setState(state, 'Server not answering (is the mod enabled and the server restarted?)'); return; }
			const parts = r.split('|');
			weightPct = Number(parts[4]) || 0; // v1.8.0: the server adds your weight (% of the limit)
			const body = parts.slice(5).join('|');
			const sx = Number(parts[2]), sy = Number(parts[3]);
			const t = now();
			const seen = new Set();
			for (const rec of body.split(';')) {
				if (!rec) continue;
				const [gid, cls, x, y, hp, aggro] = rec.split(',').map(Number);
				if (!Number.isInteger(gid) || gid <= 0) continue;
				seen.add(gid);
				mobs.set(gid, { gid, cls, x, y, hp, aggro: (aggro & 1) === 1, fierce: (aggro & 2) === 2, seen: t, nearWarp: warpDist(x, y).d <= WARP_MOB || crossesWarp(sx, sy, x, y) });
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
			scanSentAt = sent;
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
	// A live monster of ours is focused (not one that just died or left).
	function liveTarget(snap) {
		const tg = snap.target;
		if (!tg || (tg.maxHp > 0 && tg.hp <= 0)) return false;
		const m = mobs.get(tg.id);
		return !!m && m.hp > 0;
	}
	let spamAnywhere = false; // set only while "spam all the time" presses with no monster around
	// The cell to place a ground skill on: the monster you fight, else the nearest one, else where you stand.
	function groundSpot(snap) {
		const me = snap.player.position;
		const m = (snap.target && mobs.get(snap.target.id)) || [...mobs.values()].filter(eligible).sort((a, b) => dist(a.x, a.y, me[0], me[1]) - dist(b.x, b.y, me[0], me[1]))[0];
		return m ? [m.x, m.y] : [me[0], me[1]];
	}
	function screenSpot([x, y]) {
		const canvas = [...(document.querySelectorAll?.('canvas') || [])].sort((a, b) => b.width * b.height - a.width * a.height)[0];
		const rect = cam && canvas && canvas.getBoundingClientRect();
		const p = rect && cellToScreen(cam, x, y, rect);
		return p ? { canvas, p, seen: p[0] >= rect.left && p[0] <= rect.left + rect.width && p[1] >= rect.top && p[1] <= rect.top + rect.height } : null;
	}
	// Point the game's mouse at that cell and click the map, as a click there would (the gamepad cursor does the same).
	function placeOnGround([x, y], waiting = () => true) {
		const { canvas, p } = screenSpot([x, y]) || {};
		if (!p) return false;
		// The game ignores map clicks while the mouse is over a window: let the windows know it left.
		for (const c of api.components.current()) { try { c.host?.dispatchEvent(new MouseEvent('mouseleave')); } catch {} }
		const opts = { bubbles: true, cancelable: true, view: window, clientX: p[0], clientY: p[1], button: 0 };
		window.dispatchEvent(new MouseEvent('mousemove', opts));
		// The cell under the mouse is found while the next frame is drawn: click after it.
		const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => setTimeout(fn, 16);
		raf(() => raf(() => {
			if (!running || !waiting()) return; // slow frames: given up on meanwhile, and a click now would attack
			canvas.dispatchEvent(new MouseEvent('mousedown', opts));
			canvas.dispatchEvent(new MouseEvent('mouseup', opts));
		}));
		note('ground', { x, y, sx: Math.round(p[0]), sy: Math.round(p[1]) });
		return true;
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
	const fights = (id) => { const k = skillKind(cat(id)); return k.usable && !k.move; };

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
				// A ground skill lands on the monster: count around it (others: around you).
				const c0 = cat(s.id);
				const [cx, cy] = (c0?.t === 'G' || c0?.t === 'T') && c0.place !== 'feet' && target && Number.isFinite(target.x) ? [target.x, target.y] : p.position;
				for (const m of mobs.values()) if (eligible(m) && dist(m.x, m.y, cx, cy) <= 3) n++;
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
	const skillsOnly = () => profile.combat.attackMode === 'skills';
	const basicOnly = () => profile.combat.attackMode === 'basic';
	const spamMode = skillsOnly; // (v1.5.1 name, still used by a few checks below)
	const SPAM_GAP = 120;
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
		if (!buffReplyAt && now() - startedAt < 5000) return false; // v1.8.0: read what is already on you first
		// v1.8.0: an answer asked for before the last press ended still says "not on you": wait for a newer one.
		const fresh = buffSentAt > Math.max(rt.lastPress || 0, rt.pressEnd || 0);
		if (c?.tg) return buffLeft.get(s.id) === 0 && now() - buffReplyAt < 6000 && fresh;
		// Cast three times and never seen on you: this skill gives another status, so go by its duration.
		if (buffLeft.has(s.id) && buffLeft.get(s.id) >= 0 && (rt.unseen || 0) < 3) {
			if (!fresh) return false;
			const left = buffLeft.get(s.id) - (now() - buffReplyAt);
			// The server's timer, unless it claims the buff outlived its own duration (then a different status is
			// tracked than this skill gives: go by the duration).
			if (left >= 2500 && dur > 0 && rt.lastOk && now() - Math.max(rt.lastOk, rt.lastPress || 0) > 3 * dur + 5000) return true; // v1.8.0: 3x (Research New Poison lengthens EDP)
			return c?.t === 'U' ? left <= 0 : left < 2500; // the server refuses its own cast while the buff is on
		}
		return byTimer;
	}
	async function refreshBuffs() {
		const ids = profile.combat.skills.filter((s) => s.on && s.use === 'buff').map((s) => s.id);
		if (!ids.length) { buffLeft = new Map(); return; }
		const sent = now();
		const r = await ask('buffs', ids.join(','), 3000);
		if (!r || !r.startsWith('OK|')) return;
		const m = new Map();
		for (const part of r.slice(3).split(';')) {
			const [id, left] = part.split(':').map(Number);
			if (Number.isInteger(id)) m.set(id, left);
		}
		buffLeft = m;
		buffSentAt = sent;
		buffReplyAt = now();
		profile.combat.skills.forEach((s, i) => {
			const rt = runtime.get(i);
			if (!rt || s.use !== 'buff') return;
			if (m.get(s.id) > 0) rt.unseen = 0;
			else if (rt.spent && sent > rt.pressEnd) rt.unseen = (rt.unseen || 0) + 1;
			if (sent > rt.pressEnd) rt.spent = false;
		});
	}

	// v1.8.0: a late server also confirms a skill late; pressing again before that only gets in its way.
	const pressWait = (least) => Math.max(least, Math.min(900, lag() * 1.5 + 100));
	function press(i, s, snap) {
		const c = cat(s.id);
		const rt = runtime.get(i) || {};
		runtime.set(i, rt);
		rt.lastPress = now();
		const lv = levelOf(s.id) || c?.m || 1;
		// Skills only: a press the game refuses (cooldown, delay) is known within a third of a second; press again then.
		const window = (!basicOnly() && s.use !== 'buff' && c?.t !== 'U' ? pressWait(250) : 900) + at(c?.ct, lv) + (c?.ct ? 400 : 0);
		if (c?.t === 'U') {
			pending = { idx: i, id: s.id, at: now(), sp: snap.player.sp, deadline: now() + window + 1500, server: true, name: c?.n };
			ask('selfbuff', `${s.id} ${lv}`, 3000).then((r) => {
				if (!pending || pending.idx !== i) return;
				if (!r || !r.startsWith('OK|')) {
					if (r && r.includes('active')) { finishPending(true, snap); return; }
					if (r && r.includes('full')) { pending = null; rt.backoff = now() + 1500; return; } // full HP / nothing to cure: not a failure
					finishPending(false, snap, r ? r.split('|')[1] : 'no answer');
				}
			});
			setState('Buffing', c?.n || `skill ${s.id}`);
			return true;
		}
		if (!castable(i)) return false;
		if (s.use !== 'buff' && !spamAnywhere && !liveTarget(snap)) return false; // v1.8.0: attack skills only at a live monster
		if ((c?.t === 'A' || ((c?.t === 'G' || c?.t === 'T') && c.place !== 'feet' && !spamAnywhere)) && skillsOnly() && !snap.target) return false; // targeting happens in engageAndCast, never by attacking
		if (c?.t === 'A') {
			ensureTouchTargeting();
			// A targeted skill completes on the focused monster; with nothing focused the game asks for a click instead.
			if (!snap.target) { api.actions.attackNearest(); lastAttackCall = now(); }
		}
		const winName = castFromSkillWindow(s.id);
		if (!winName) { const rt2 = runtime.get(i); if (rt2) rt2.notLearned = true; return false; }
		// A ground skill now waits for a click on the map: click the monster's cell.
		const ground = c?.t === 'G' || c?.t === 'T' ? (c.place === 'feet' ? [snap.player.position[0], snap.player.position[1]] : groundSpot(snap)) : null;
		if (ground && !placeOnGround(ground)) note('aim', { skill: c?.n, why: 'ground skill: the camera is not known yet' });
		note('cast', { skill: c?.a || s.id, window: winName, focus: !!snap.target, touch: touchButtonState(), sp: snap.player.sp });
		const act0 = snap.player.action;
		const quick = skillsOnly() && s.use !== 'buff' && at(c?.ct, lv) > 0 && Number.isFinite(act0) && act0 !== 12;
		pending = { idx: i, id: s.id, at: now(), sp: snap.player.sp, deadline: now() + window, server: false, target: snap.target ? snap.target.id : 0, quick, castSeen: false, name: c?.n, win: winName, targeted: c?.t === 'A', ground: !!ground, aim: false, retried: rt.retried || false };
		setState(s.use === 'buff' ? 'Buffing' : 'Casting', c?.n || `skill ${s.id}`);
		return true;
	}
	function finishPending(ok, snap, why = '') {
		if (!pending) return;
		const rt = runtime.get(pending.idx) || {};
		runtime.set(pending.idx, rt);
		const s = profile.combat.skills[pending.idx];
		if (s && s.use === 'buff') {
			rt.pressEnd = now();
			buffAskedAt = 0; // read its timer from the server now, also when it seems not to have gone off
			// Its own SP was spent, not that of an attack skill confirmed late.
			rt.spent = ok && !!snap && pending.sp - snap.player.sp >= Math.max(1, at(cat(s.id)?.sp, levelOf(s.id) || 1) / 2);
		}
		if (profile.combat.basicAttack && (ok || !s || s.use === 'buff' || skillsOnly())) lastAttackCall = 0; // swing again right away (v1.8.0: not after a refused attack skill)
		// Skills only: no basic attack in between (it is only used when no skill can be used at all).
		if (ok) {
			if (rt.lastOk && pending) rt.minOk = Math.min(rt.minOk || Infinity, pending.at - rt.lastOk); // the fastest it went off again
			rt.lastOk = now();
			if (s && s.use !== 'buff') attackOkAt = rt.lastOk; else lastProgressAny = rt.lastOk; // buffing on a late server is not being stuck
			rt.fails = 0;
			rt.refusals = 0;
			rt.retried = false;
			rt.lastFail = '';
			if (profile.combat.mode === 'sequence' && s && s.use !== 'buff') { seqIndex++; seqWaitSince = 0; }
		} else {
			rt.fails = (rt.fails || 0) + 1;
			rt.backoff = now() + Math.min(15000, 1500 * rt.fails);
			rt.lastFail = why || 'did not go off';
			rt.retried = false;
			if (skillsOnly() && s && s.use !== 'buff') {
				rt.backoff = 0;
				const c2 = cat(s.id), lv2 = levelOf(s.id) || c2?.m || 1;
				// A refusal counts against the target only once the skill is surely ready: past a gap it already went off after.
				const known = rt.minOk || at(c2?.dl, lv2);
				const fullyReady = known > 0 && now() >= (rt.lastOk || 0) + Math.max(at(c2?.cd, lv2), known) + 3000; // spam: refusals in the delay are normal; refused 3 s past it is the target
				rt.refusals = (rt.refusals || 0) + 1;
				// Refused: pressed again at once (spam); in Priority the other skills get a press first.
				rt.refusedAt = now();
				if (rt.lastOk && fullyReady) { engaged.fails = (engaged.fails || 0) + 1; rt.lastFail = why || 'did not go off'; }
				else if (!rt.lastOk && rt.refusals >= 6) {
					rt.backoff = now() + 2000; rt.refusals = 0;
					rt.lastFail = 'refused 6 times in a row (cooldown, range, SP?): trying again in 2 s';
				} else { rt.fails = Math.max(0, rt.fails - 1); rt.lastFail = 'waiting for the game to take it'; }
			} else if (!basicOnly() && s && s.use !== 'buff' && !pending.server) {
				// v1.8.0 Skills + basic attacks: a swing blocks skills for a moment, so press again right away.
				rt.backoff = 0;
				rt.fails = 0;
				rt.refusals = (rt.refusals || 0) + 1;
				if (rt.refusals >= 8) {
					rt.backoff = now() + 2000; rt.refusals = 0;
					rt.lastFail = 'refused 8 times in a row (range, SP, delay?): basic attacks for 2 s, then again';
				} else rt.lastFail = 'waiting for the game to take it (each basic attack blocks skills for a moment)';
			}
			log(`skill ${pending.name || pending.id} did not go off${why ? ` (${why})` : ''}`);
			if (profile.combat.mode === 'sequence' && s && s.use !== 'buff' && rt.fails >= 2) { seqIndex++; seqWaitSince = 0; }
		}
		pending = null;
	}
	function checkPending(snap) {
		if (!pending) return false;
		if (pending.spot) return checkSnap(snap);
		if (snap.player.sp < pending.sp) { note('ok', { skill: pending.name, by: 'SP spent' }); finishPending(true, snap); return false; }
		if (!pending.server && !(pending.ground && now() - pending.at < 800) && (aimVisible() || document.getElementById('SkillTargetSelection'))) {
			// The game is waiting for a target click: cancel it, fix why, and try again right away (once).
			window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
			const p = pending;
			const rt = runtime.get(p.idx) || {};
			runtime.set(p.idx, rt);
			let why;
			if (p.ground) why = 'the ground skill could not be placed on the map';
			else if (!snap.target) {
				if (!skillsOnly()) { api.actions.attackNearest(); lastAttackCall = now(); }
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
		if (pending.quick && !pending.castSeen) {
			// Skills only: the client shows a cast start (action SKILL) when the server accepted the cast.
			if (snap.player.action === 12) pending.castSeen = true;
			else if (now() - pending.at > pressWait(350)) { finishPending(false, snap, 'refused (no cast started)'); return false; }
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
			return s.on && s.use !== 'buff' && fights(s.id) && !gearProblem(cat(s.id), gear) && (castable(i) || cat(s.id)?.t === 'U');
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
	function hasSpamSkill(snap, target) {
		return profile.combat.skills.some((s, i) => s.on && s.use !== 'buff' && cat(s.id)?.t !== 'U' && fights(s.id)
			&& !gearProblem(cat(s.id), gear) && castable(i) && !(runtime.get(i) || {}).notLearned && condOk(s, snap, target) && spEnough(s, snap));
	}
	// "Spam all the time" with no monster: the ground or self attack skill pressed longest ago (conditions ignored:
	// they are about monsters, and there are none). Targeted skills need a monster, so they wait for one.
	function spamHere(snap) {
		const list = profile.combat.skills;
		let best = null;
		for (let i = 0; i < list.length; i++) {
			const s = list[i], c = cat(s.id), rt = runtime.get(i) || {};
			if (!s.on || s.use === 'buff' || !c || (c.t !== 'G' && c.t !== 'S') || !fights(s.id) || rt.notLearned) continue;
			if (gearProblem(c, gear) || !castable(i) || !spEnough(s, snap) || now() - (rt.lastPress || 0) < SPAM_GAP) continue;
			if (best === null || (rt.lastPress || 0) < ((runtime.get(best) || {}).lastPress || 0)) best = i;
		}
		return best;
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
	async function refreshPotions() {
		const r = await ask('potions', '', 3000);
		if (!r || !r.startsWith('OK|')) return potions;
		const out = { hp: [], sp: [], all: [] };
		const rr = profile.recovery || {};
		const skip = new Set(rr.skipItems || []);
		for (const rec of r.slice(3).split(';')) {
			const [k, id, idx, amt, ...name] = rec.split(',');
			if (!Number(id) || !Number(amt)) continue;
			const e = { id: Number(id), idx: Number(idx), amt: Number(amt), name: name.join(',').trim(), k };
			out.all.push(e);
			if (skip.has(e.id)) continue;
			const kind = k === 'u' ? (rr.itemKinds || {})[e.id] || '' : k;
			if (kind === 'h' || kind === 'b') out.hp.push({ ...e });
			if (kind === 's' || kind === 'b') out.sp.push({ ...e });
		}
		potions = out;
		bagReadAt = now();
		emit();
		return potions;
	}
	// Use an item from the bag: the one you carry most of. Double-click it in the Inventory window (hidden or not), the
	// way you would; when it is not shown there (another tab), it goes on the hotbar's last slot and that is pressed.
	function useBagItem(list, kind) {
		if (!list.length) return false;
		const it = list.reduce((a, b) => (b.amt > a.amt ? b : a));
		const idx = it.idx + 2; // the client numbers the inventory from 2 (rAthena's index + 2)
		let used = false;
		for (const c of api.components.current()) {
			if (!c.root || !/^Inventory/.test(c.name || '')) continue;
			const el = c.root.querySelector(`.item[data-index="${idx}"]`);
			if (el) { el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true, cancelable: true })); used = 'inventory'; break; }
		}
		if (!used && api.actions.perform('shortcut:assign', { slot: BAG_SLOT, kind: 'item', id: idx }) && api.actions.perform('shortcut', { index: BAG_SLOT })) used = 'hotbar';
		if (used) {
			note('item', { kind, item: it.name || it.id, by: used });
			if (--it.amt <= 0) list.splice(list.indexOf(it), 1);
			potionsDue = Math.min(potionsDue, now() + 1000); // read the bag again soon
		}
		return !!used;
	}
	async function refreshItemBuffs() {
		const r = await ask('itembuffs', '', 3000);
		if (!r || !r.startsWith('OK|')) return itemBuffsFound;
		const out = [];
		for (const rec of r.slice(3).split(';')) {
			const [id, idx, amt, left, ...name] = rec.split(',');
			if (!Number(id) || !Number(amt)) continue;
			out.push({ id: Number(id), idx: Number(idx), amt: Number(amt), left: Number(left) || 0, name: name.join(',').trim() });
		}
		itemBuffsFound = out;
		itemBuffsReplyAt = now();
		emit();
		return itemBuffsFound;
	}
	function keepItemBuffs(t) {
		const want = profile.recovery.itemBuffs;
		if (!want.length) return;
		if (t - itemBuffsAt > 5000 && !itemBuffsBusy) { itemBuffsAt = t; itemBuffsBusy = true; refreshItemBuffs().finally(() => { itemBuffsBusy = false; }); }
		if (t - itemBuffsReplyAt > 6000) return;
		for (const id of want) {
			const it = itemBuffsFound.find((x) => x.id === id);
			if (!it) continue;
			if (it.left - (t - itemBuffsReplyAt) > 1500 || t - (itemBuffUsedAt.get(id) || 0) < 8000) continue;
			itemBuffUsedAt.set(id, t);
			if (useBagItem([it], 'buff')) { itemBuffsAt = t - 3500; return; } // one per tick; read again soon
		}
	}
	function healNow(snap) {
		const r = profile.recovery;
		const hlv = levelOf(28);
		// Heal (the skill) when you have it and SP to spare; the server casts it on you (at most every 1.5 s).
		// (Not when Heal is in your skill list: its own rule casts it.)
		if (hlv > 0 && r.healSkill !== false && !profile.combat.skills.some((x) => x.on && x.id === 28) && now() - lastHealSkillAt >= 1500 && snap.player.sp >= at(cat(28)?.sp, hlv) + (snap.player.maxSp * r.spLow) / 100) {
			lastHealSkillAt = now();
			ask('selfbuff', `28 ${hlv}`, 2000);
			return 'skill';
		}
		if (r.healItems && useBagItem(potions.hp, 'hp')) return 'item';
		if (r.healKey) { pressKey(r.healKey); return 'key'; }
		return '';
	}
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
	let landedAt = 0; // the last teleport's landing
	let lowTps = 0; // teleports in a row to get away at low HP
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
		if (t < tpOffUntil || t - lastTpAt < 1000 || tpPending) return false; // the last one is not confirmed yet
		lastTpAt = t;
		setState('Teleporting', why);
		const r = await ask('teleport', profile.recovery.tpPref, 3000);
		if (r && r.startsWith('OK|')) { if (landedAt < t) tpPending = now(); perf.teleports++; tpHow = r.split('|')[1]; log(`teleport (${tpHow}): ${why}`); tpInfoAt = 0; return true; }
		const reason = r ? r.split('|')[1] : 'no answer';
		// v1.8.0: a late answer or "too soon" is not "cannot": try again shortly (30 s standing at low HP was the old way).
		tpOffUntil = now() + (r && reason !== 'busy' ? 30000 : 1500);
		setState('Searching', reason === 'nothing' ? 'no Teleport skill or Fly Wing to teleport with' : reason === 'noteleport' ? 'this map does not allow teleporting' : `could not teleport (${reason})`);
		return false;
	}
	// Any teleport -- yours or the hunt's -- moves the hunt with you: new center, fresh monster list.
	function onTeleported(pos, map) {
		snapped = null; snapWalk.clear();
		anchor = { map, x: pos[0], y: pos[1] };
		tpPending = 0;
		tpMissed = 0;
		landedAt = now();
		lastHitOnMe = 0; // what was hitting you stayed behind: you can sit down at once
		attackers.clear();
		pending = null;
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
	// v1.8.0: the way to a monster runs over a warp (one in the middle of a map, Ice Dungeon): leave it alone.
	function crossesWarp(x0, y0, x1, y1) {
		const set = anchor && warpCells.get(anchor.map);
		if (!set || !set.size || !Number.isFinite(x0)) return false;
		const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
		for (let i = 1; i < n; i++) {
			const x = Math.round(x0 + ((x1 - x0) * i) / n), y = Math.round(y0 + ((y1 - y0) * i) / n);
			for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (set.has(`${x + dx},${y + dy}`)) return true;
		}
		return false;
	}
	// Went through a warp anyway: walk onto the nearest warp of the new map (the one back), at most 4 times.
	async function walkBack(pos) {
		const r = await ask('portal', '9', 2500);
		if (!running || !r || !r.startsWith('OK|')) return;
		const cells = r.split('|').slice(3).join('|').split(';').map((c) => c.split(',').map(Number)).filter((c) => Number.isInteger(c[0]) && Number.isInteger(c[1]));
		cells.sort((a, b) => dist(a[0], a[1], pos[0], pos[1]) - dist(b[0], b[1], pos[0], pos[1]));
		if (cells[0]) await ask('walk', `${cells[0][0]} ${cells[0][1]}`, 2500);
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
			session.deaths++;
			pending = null; walk.until = 0; resting = false; healing = false; spDrinking = false; engaged = { gid: 0, since: 0, startPos: null };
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
	async function loadDrops(classes, again) {
		const need = [...new Set(classes.map(Number))].filter((c) => c > 0 && (again || !dropsByMob.has(c))).slice(0, 20);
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

	// ---- skills only ----------------------------------------------------------------------------------------------
	// Attack skills of the list, in order (Heal and buffs are not attack skills).
	function attackSkillIdx() {
		return profile.combat.skills.map((s, i) => i).filter((i) => {
			const s = profile.combat.skills[i];
			return s.on && s.use !== 'buff' && cat(s.id)?.t !== 'U' && fights(s.id);
		});
	}
	// 0 when this skill may be pressed now, else why not: { why: 'cooldown'|'sp'|'condition'|'gear'|'missing', ms }.
	function castLimit() {
		let m = 0;
		for (const s of profile.combat.skills) if (s.on) m = Math.max(m, at(cat(s.id)?.ct, levelOf(s.id) || cat(s.id)?.m || 1));
		return m + 2000;
	}
	function spellWait(i, snap, target) {
		const s = profile.combat.skills[i];
		const c = cat(s.id);
		const rt = runtime.get(i) || {};
		if (rt.notLearned || !castable(i)) return { why: 'missing' };
		if (snap.player && snap.player.action === 12 && now() - castSince < castLimit()) return { why: 'casting', ms: 100 }; // the client still shows a cast: let it finish
		const g = gearProblem(c, gear);
		if (g) return { why: 'gear', text: g };
		if (!condOk(s, snap, target)) return { why: 'condition' };
		if (!spEnough(s, snap)) return { why: 'sp', need: at(c?.sp, levelOf(s.id) || c?.m || 1) };
		// v1.8.0 (author): pressed again and again, cooldown or not; the game takes it the moment it can (no countdown).
		const nextAt = Math.max((rt.lastOk || 0) + (s.every || 0) * 1000, (rt.lastPress || 0) + SPAM_GAP, rt.backoff || 0);
		const t = now();
		return t >= nextAt ? 0 : { why: 'cooldown', ms: nextAt - t };
	}
	// Which attack skill to press now ({ i }) or what we are waiting for ({ wait }).
	//  Priority: the first skill in the list that may be pressed now.
	//  Sequence: in list order. Waits for the next skill's cooldown; a skill that can't be used at all right now
	//  (not enough SP for it, its condition, wrong weapon) is passed over for this round.
	function pickSpell(snap, target) {
		const idx = attackSkillIdx();
		if (!idx.length) return { wait: { why: 'none' } };
		const waits = idx.map((i) => ({ i, w: spellWait(i, snap, target) }));
		if (profile.combat.mode === 'sequence') {
			for (let k = 0; k < idx.length; k++) {
				const x = waits[(seqIndex + k) % idx.length];
				if (x.w === 0) { seqIndex = (seqIndex + k) % idx.length; return { i: x.i }; }
				if (x.w.why === 'cooldown' || x.w.why === 'casting') { seqIndex = (seqIndex + k) % idx.length; return { wait: { ...x.w, i: x.i } }; }
			}
		} else {
			// The first skill not refused since it last went off; when every one was: the one pressed longest ago (round robin).
			const rtOf = (x) => runtime.get(x.i) || {};
			const free = waits.filter((x) => x.w === 0);
			const now0 = free.find((x) => (rtOf(x).refusedAt || 0) <= (rtOf(x).lastOk || 0)) || free.sort((a, b) => (rtOf(a).lastPress || 0) - (rtOf(b).lastPress || 0))[0];
			if (now0) return { i: now0.i };
		}
		const cd = waits.filter((x) => x.w.why === 'cooldown' || x.w.why === 'casting').sort((a, b) => a.w.ms - b.w.ms)[0];
		if (cd) return { wait: { ...cd.w, i: cd.i } };
		const sp = waits.find((x) => x.w.why === 'sp');
		if (sp) return { wait: { ...sp.w, i: sp.i } };
		const other = waits[0];
		return { wait: { ...other.w, i: other.i } };
	}
	function waitText(w) {
		const n = w.i !== undefined ? cat(profile.combat.skills[w.i]?.id)?.n || 'the skill' : 'the skill';
		switch (w.why) {
			case 'cooldown': return `waiting for ${n} (${(w.ms / 1000).toFixed(1)} s)`;
			case 'casting': return 'finishing the cast';
			case 'sp': return `insufficient SP for ${n} (needs ${w.need})`;
			case 'condition': return `${n}: its "When" condition is not met`;
			case 'gear': return `${n} ${w.text}`;
			case 'missing': return `${n} is not in your Skill window`;
			default: return 'Skills only, but there is no attack skill in your list (Combat tab)';
		}
	}
	const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
	// One short step with the client's own movement: its sendMove clears the attack the client queued
	// (SessionStorage.moveAction). The movement module turns the direction by the camera, so turn it back.
	async function stepOnce(wx, wy) {
		if (!move) return false;
		let snap; try { snap = api.snapshot(); } catch { return false; }
		const before = snap.movement?.requests ?? 0;
		const f = ((snap.camera?.direction || 0) * 45 * Math.PI) / 180;
		const len = Math.hypot(wx, wy) || 1;
		const x = wx / len, y = wy / len;
		const sx = x * Math.cos(-f) - y * Math.sin(-f), sy = x * Math.sin(-f) + y * Math.cos(-f);
		try { if (!move.begin(sx, sy)) return false; } catch { return false; }
		const t0 = now();
		let moved = false;
		while (now() - t0 < 400) {
			await sleep(15);
			try { if ((api.snapshot().movement?.requests ?? 0) > before) { moved = true; break; } } catch { break; }
		}
		try { move.end(); } catch {}
		return moved;
	}
	let engaging = false;
	// Target the closest allowed monster and cast at it, without the client's queued melee attack.
	async function engageAndCast(i, near) {
		if (engaging) return;
		engaging = true;
		try {
			let snap = api.snapshot();
			let p = snap.player.position;
			// Right next to us: a step back first, or the client would swing at once when targeting it.
			if (near && dist(near.x, near.y, p[0], p[1]) <= 1) await stepOnce(p[0] - near.x, p[1] - near.y);
			if (!running) return;
			if (!api.actions.attackNearest()) { engageFailedAt = now(); return; }
			lastAttackCall = now();
			snap = api.snapshot();
			p = snap.player.position;
			const tm = snap.target ? mobs.get(snap.target.id) : near;
			const dx = tm ? tm.x - p[0] : 1, dy = tm ? tm.y - p[1] : 0;
			let cleared = !move || await stepOnce(dx, dy) || await stepOnce(-dy, dx) || await stepOnce(dy, -dx);
			if (!cleared) note('engage', { why: 'the queued attack could not be cleared' });
			snap = api.snapshot();
			if (!running || !snap.target) return;
			note('engage', { target: snap.target.id, skill: cat(profile.combat.skills[i]?.id)?.a });
			press(i, profile.combat.skills[i], snap);
		} catch (err) {
			log('engage failed', err);
		} finally {
			engaging = false;
		}
	}
	let engageFailedAt = 0;
	// ---- Snap (v1.8.0): jump to a monster, attack there until it is dead, jump to the next one --------------------------
	let snapped = null; // the last Snap: { spot, at }
	let snapOff = 0, snapRefused = 0; // refused again and again (no spirit sphere, not allowed on this map): walk until then
	const snapWalk = new Map(); // gid -> until when to walk to it (the way was blocked for a Snap)
	let attackOkAt = 0; // when an attack skill last went off
	let scanSentAt = 0; // when the newest monster list was asked for (late answers show the past)
	const snapIdx = () => profile.combat.skills.findIndex((s, i) => s.on && skillKind(cat(s.id)).move && castable(i));
	// From how far (cells) a skill still hits: one cell less than the area of a self skill, for monsters that walk.
	function reachOf(i) {
		const s = profile.combat.skills[i], c = cat(s.id), lv = levelOf(s.id) || c?.m || 1;
		return Math.max(1, c?.t === 'S' ? at(c.ar, lv) - 1 : Math.abs(at(c?.r, lv)));
	}
	// Where to land: the monster's own cell or one next to it. Only cells a monster stands on (surely walkable), the one
	// with the most monsters around it, never near a warp.
	function landing(m, area, pos, range) {
		const clear = (x) => Math.hypot(x.x - pos[0], x.y - pos[1]) <= range && warpDist(x.x, x.y).d > (profile.hunt.portalSafe ? WARP_ME : 1);
		const crowd = (x) => [...mobs.values()].filter((o) => eligible(o) && dist(o.x, o.y, x.x, x.y) <= area).length;
		return [m, ...[...mobs.values()].filter((x) => x.gid !== m.gid && x.hp > 0 && dist(x.x, x.y, m.x, m.y) <= 1)]
			.filter(clear).map((x) => ({ spot: [x.x, x.y], n: crowd(x) })).reduce((a, b) => (a && a.n >= b.n ? a : b), null)?.spot || null;
	}
	function pressSnap(i, m, spot, snap) {
		const s = profile.combat.skills[i], rt = runtime.get(i) || {};
		runtime.set(i, rt);
		rt.lastPress = now();
		const win = castFromSkillWindow(s.id);
		if (!win) { rt.notLearned = true; return false; }
		note('snap', { to: spot, from: snap.player.position.slice(0, 2), target: m.gid });
		const mine = pending = { idx: i, id: s.id, at: now(), sp: snap.player.sp, target: m.gid, spot, from: snap.player.position.slice(0, 2), name: cat(s.id)?.n, win };
		placeOnGround(spot, () => {
			if (pending !== mine) return false;
			mine.sent = true; mine.at = now(); // its time runs from the click
			snapped = { spot, at: mine.at };
			return true;
		});
		setState('Snapping', monsterName(m.cls));
		return true;
	}
	// Did the Snap land? The server takes its SP even when something is in the way, so only the position counts.
	function checkSnap(snap) {
		const h = pending, p = snap.player.position, age = now() - h.at, paid = snap.player.sp < h.sp;
		const rt = runtime.get(h.idx) || {};
		if (dist(p[0], p[1], ...h.spot) <= 1 || (paid && age > 500 && dist(p[0], p[1], ...h.from) > 0)) {
			rt.lastOk = now(); rt.lastFail = ''; snapRefused = 0;
			if (engaged.gid === h.target) { engaged.snaps = (engaged.snaps || 0) + 1; engaged.snapAt = now(); }
			pending = null;
			return false;
		}
		if (age < (!h.sent ? 3000 : paid ? 900 : pressWait(250))) return true;
		if (aimVisible() || document.getElementById('SkillTargetSelection')) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
		pending = null;
		if (paid) {
			rt.lastFail = 'something is in the way: walking closer';
			snapWalk.set(h.target, now() + 1500);
		} else if (now() - attackOkAt > 1500 && ++snapRefused >= 4) { // refused in the delay of the last attack skill is normal
			snapRefused = 0;
			snapOff = now() + 4000;
			rt.lastFail = 'refused (no spirit sphere, or not allowed here?): walking for 4 s';
		}
		note('snap-fail', { why: paid ? 'blocked' : 'refused', spot: h.spot });
		return false;
	}
	function fightWithSnap(si, snap, pos, t) {
		if (engaging) { setState('Targeting', 'casting at the closest allowed monster'); return; }
		// Read the buffs first, so they are up before the first jump (Raising Dragon: Snap then needs no spirit spheres).
		if (!buffReplyAt && t - startedAt < 8000 && profile.combat.skills.some((s) => s.on && s.use === 'buff')) { lastProgressAny = t; setState('Waiting', 'reading your buffs'); return; }
		// An attack just went off: look at who is left before choosing the next monster.
		if (t - attackOkAt < 600 + 2 * lag() && scanSentAt < attackOkAt + 150) { if (t - attackOkAt >= 150) scan(); setState('Casting', 'looking at what is left'); return; }
		const idx = attackSkillIdx();
		if (!idx.length) { setState('Waiting', waitText({ why: 'none' })); return; }
		const far = Math.max(...idx.map(reachOf));
		const sk = profile.combat.skills[si], sc = cat(sk.id);
		const near = [...mobs.values()].filter(eligible).map((m) => ({ m, d: dist(m.x, m.y, pos[0], pos[1]) }))
			.sort((a, b) => (a.d > far) - (b.d > far) || (b.m.gid === engaged.gid) - (a.m.gid === engaged.gid) || a.d - b.d);
		// The first monster some skill may be used on, judged from where we would stand.
		let m, d, spot, pick;
		for (const x of near.slice(0, 12)) {
			const land = landing(x.m, far + 1, pos, at(sc.r, 1) || 18);
			const from = x.d <= far ? pos : land || [x.m.x, x.m.y];
			const p = pickSpell({ ...snap, player: { ...snap.player, position: from } }, x.m);
			if (!pick || (pick.wait?.why === 'condition' && p.wait?.why !== 'condition')) ({ m, d } = x), spot = land, pick = p;
			if (pick.wait?.why !== 'condition') break;
		}
		if (!m) return;
		if (engaged.gid !== m.gid) engaged = { gid: m.gid, since: t, startPos: pos, fails: 0, snaps: 0 };
		if ((engaged.fails || 0) >= 3) { skip(m.gid, 'your skills did not go off on it 3 times'); return; }
		if (pick.wait) {
			// Waiting for a condition no monster here meets is not progress: the watchdog moves on.
			if (pick.wait.why !== 'condition') { engaged.lastProgress = t; lastProgressAny = t; }
			setState('Waiting', `${monsterName(m.cls)}: ${waitText(pick.wait)}`);
			return;
		}
		const s = profile.combat.skills[pick.i];
		const hitAt = ownHits.get(m.gid) || 0;
		if (t - hitAt < profile.recovery.stuckSec * 1000 || t - lastMoveAt < 1500) engaged.lastProgress = t;
		if (t - (engaged.lastProgress || engaged.since) > Math.max(profile.recovery.stuckSec, 8) * 1000) { skip(m.gid, `no hit or step for ${Math.max(profile.recovery.stuckSec, 8)}s`); return; }
		if (hitAt > (engaged.snapAt || 0)) engaged.snaps = 0; // three jumps without a hit: on foot
		// It went off and did not hit it: the monster is not where it was, go right up to it.
		const missed = attackOkAt > engaged.since && hitAt < engaged.since;
		if (d <= (missed ? 1 : reachOf(pick.i))) {
			if (cat(s.id)?.t === 'A' && !(liveTarget(snap) && eligible(mobs.get(snap.target.id)))) { engageAndCast(pick.i, m); setState('Targeting', monsterName(m.cls)); return; }
			if (press(pick.i, s, cat(s.id)?.t === 'A' ? snap : { ...snap, target: { id: m.gid } })) return;
			setState('Waiting', `${monsterName(m.cls)}: ${waitText({ why: 'missing', i: pick.i })}`);
			return;
		}
		const rt = runtime.get(si) || {};
		const enoughSp = snap.player.sp >= at(sc.sp, 1) + at(cat(s.id)?.sp, levelOf(s.id) || cat(s.id)?.m || 1);
		if (spot && enoughSp && t - (rt.lastOk || 0) >= (sk.every || 0) * 1000 && t >= snapOff && t >= (snapWalk.get(m.gid) || 0) && (engaged.snaps || 0) < 3 && condOk(sk, snap, m) && screenSpot(spot)?.seen) {
			// Where it stands now, not half a second ago: monsters walk.
			if (t - scanSentAt > 250 && lag() < 150) { scan(); return; }
			if (t - (rt.lastPress || 0) >= SPAM_GAP) { walk.until = 0; pressSnap(si, m, spot, snap); }
			return;
		}
		approach(m, pos, t, 0);
		setState('Approaching', `${monsterName(m.cls)} (on foot)`);
	}
	// Walk closer with the server, stopping short of it (a caster doesn't need to stand next to it); left alone after 3 tries.
	function approach(near, pos, t, short) {
		const tries = approachTries.get(near.gid) || 0;
		if (tries >= 3) { approachTries.delete(near.gid); skip(near.gid, 'unreachable'); return false; }
		if (t > walk.until && !walk.busy) {
			approachTries.set(near.gid, tries + 1);
			const d = dist(near.x, near.y, pos[0], pos[1]);
			const k = short && d > short + 1 ? (d - short) / d : 1;
			walkTo('walk', `${Math.round(pos[0] + (near.x - pos[0]) * k)} ${Math.round(pos[1] + (near.y - pos[1]) * k)}`)
				.then((went) => { if (!went) { approachTries.delete(near.gid); skip(near.gid, 'no path'); } });
		}
		return true;
	}
	// The fight when attacking with skills only. Never a basic attack; waits are spent waiting, on the same target.
	function fightSkillsOnly(snap, fm, targetOk, pos, t) {
		const r = profile.recovery;
		if (engaging) { setState('Targeting', 'casting at the closest allowed monster'); return; }
		const pick = pickSpell(snap, targetOk ? fm : null);
		if (pick.wait && pick.wait.why === 'none') { setState('Waiting', waitText(pick.wait)); return; }
		if (!targetOk) {
			const near = [...mobs.values()].filter(eligible).sort((x, y) => dist(x.x, x.y, pos[0], pos[1]) - dist(y.x, y.y, pos[0], pos[1]))[0];
			if (pick.wait) { lastProgressAny = t; setState('Waiting', waitText(pick.wait)); return; }
			if (!near) return;
			if (t - engageFailedAt < 1500) {
				// The client can't target it from here (not in view, or no path): walk closer with the server, stopping
				// short of it.
				if (!approach(near, pos, t, 4)) return;
				setState('Approaching', `${monsterName(near.cls)} (to cast)`);
				return;
			}
			engageAndCast(pick.i, near);
			setState('Targeting', monsterName(near.cls));
			return;
		}
		if (engaged.gid !== fm.gid) engaged = { gid: fm.gid, since: t, startPos: pos, fails: 0 };
		// Hit by something next to us while casting at a monster farther away: that one first, when a skill is ready.
		if (!pick.wait && dist(fm.x, fm.y, pos[0], pos[1]) > 2) {
			const threat = [...mobs.values()]
				.filter((m) => m.gid !== fm.gid && eligible(m) && dist(m.x, m.y, pos[0], pos[1]) <= 2 && (m.aggro || (attackers.get(m.gid) || 0) > t - 4000))
				.sort((a, b) => dist(a.x, a.y, pos[0], pos[1]) - dist(b.x, b.y, pos[0], pos[1]))[0];
			if (threat) {
				blocked.set(fm.gid, t + 2500);
				mark(fm.gid, true);
				note('retarget', { from: fm.gid, to: threat.gid });
				engageAndCast(pick.i, threat);
				setState('Targeting', `${monsterName(threat.cls)} (next to you) first`);
				return;
			}
		}
		// A monster our skills keep failing on (every timer had run out, three times): leave it.
		if ((engaged.fails || 0) >= 3) { skip(fm.gid, 'your skills did not go off on it 3 times'); return; }
		if (pick.wait) {
			// Waiting (cooldown, after-cast delay, SP, a condition) keeps this target: no switching, no basic attack.
			engaged.lastProgress = t;
			lastProgressAny = t;
			setState('Waiting', `${monsterName(fm.cls)}: ${waitText(pick.wait)}`);
			return;
		}
		const hitRecently = lastOwnHit.target === fm.gid && t - lastOwnHit.at < r.stuckSec * 1000;
		if (hitRecently || t - lastMoveAt < 1500) engaged.lastProgress = t;
		if (t - (engaged.lastProgress || engaged.since) > Math.max(r.stuckSec, 8) * 1000) {
			skip(fm.gid, `no hit or step for ${Math.max(r.stuckSec, 8)}s`);
			return;
		}
		if (press(pick.i, profile.combat.skills[pick.i], snap)) { engaged.lastProgress = t; return; }
		setState('Waiting', `${monsterName(fm.cls)}: ${waitText({ why: 'missing', i: pick.i })}`);
	}

	// v1.8.0: everything read now and then goes out one at a time (they used to go out together, and right after a teleport
	// all at once, while the game was still loading the map). The most urgent one first.
	let bgBusy = false, bgAt = 0, portalPos = null;
	function background(t, pos) {
		if (bgBusy || t - bgAt < 150 || t - landedAt < 500) return;
		let job = null;
		// Warps do not move: look again only after a few steps (7 cells are seen, 5 is too close).
		if (profile.hunt.portalSafe && !portalBusy && t - portalAt > 1000 && (!portalPos || portalPos.map !== anchor.map || dist(pos[0], pos[1], portalPos.x, portalPos.y) >= 2)) { portalAt = t; portalPos = { map: anchor.map, x: pos[0], y: pos[1] }; job = refreshPortal; }
		else if (t - buffAskedAt > 4000) { buffAskedAt = t; job = refreshBuffs; }
		else if (t >= potionsDue) { potionsDue = t + (healing || spDrinking || profile.stop.noHeal ? 5000 : 15000); job = refreshPotions; }
		else if (t - statsAt > 5000) { statsAt = t; job = refreshStats; }
		else if (t - gearAt > 5000) { gearAt = t; job = refreshGear; }
		else if (t - tpInfoAt > 30000) { tpInfoAt = t; job = refreshTpInfo; }
		if (!job) return;
		bgBusy = true;
		job().finally(() => { bgBusy = false; bgAt = now(); });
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
		if (lastTickAt && t - lastTickAt > 500) { perf.freezes++; perf.longest = Math.max(perf.longest, t - lastTickAt); note('pause', { ms: t - lastTickAt, sinceTeleport: landedAt ? t - landedAt : null }); }
		lastTickAt = t;

		if (anchor && map !== anchor.map) {
			if (death && death.step === 'save') {
				const why = death.why;
				death = null;
				ask('sit', '', 2000);
				stop(`Stopped: you died (${why}) and are back at your save point, sitting down`);
				return;
			}
			// v1.8.0: stepped through a warp while hunting (the last spot was next to one): walk back through it.
			const byWarp = strayed || (lastAnchorPos && warpDist(lastAnchorPos[0], lastAnchorPos[1]).d <= 4);
			if (!byWarp) { stop('Stopped: you changed maps (a warp portal?)'); return; }
			if (!strayed || strayed.map !== map) { strayed = { map, since: t, at: 0, tries: 0, busy: false }; note('strayed', { to: map, from: anchor.map }); }
			if (t - strayed.since > 25000 || (strayed.tries >= 4 && !strayed.busy && t - strayed.at > 4000)) { strayed = null; stop('Stopped: you went through a warp portal and the way back was not found'); return; }
			if (!strayed.busy && t - strayed.at > 4000) {
				const st = strayed;
				st.at = t; st.tries++; st.busy = true;
				walkBack(pos).finally(() => { st.busy = false; });
			}
			setState('Walking back', `you went through a warp portal; going back to ${anchor.map}`);
			return;
		}
		if (strayed) { note('back', { map }); strayed = null; idleSince = 0; }
		lastAnchorPos = pos;
		if (p.action === 12) { if (!castSince) castSince = t; } else castSince = 0;
		if (weightPct >= 90) { stop('Stopped: you carry 90% or more of your weight limit, so the game blocks attacks and skills. Store or sell some items, then start again.'); return; }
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

		const limit = limitReached(t);
		if (limit) { finishAtLimit(limit); return; }

		// A jump of more than a few cells between two ticks is a teleport (yours or ours): follow it.
		if (lastPos && dist(pos[0], pos[1], lastPos[0], lastPos[1]) > 6 && !(snapped && !tpPending && t - snapped.at < 3000 && dist(pos[0], pos[1], ...snapped.spot) < dist(lastPos[0], lastPos[1], ...snapped.spot))) onTeleported(pos, map); // v1.8.0: a Snap is not one
		if (tpPending && t - tpPending > 2500 + 2 * lag()) {
			// The server said it teleported us, but we did not move: never keep using up wings like that.
			tpPending = 0;
			tpMissed++;
			note('teleport-missed', { how: tpHow, n: tpMissed });
			if (tpMissed >= 2) {
				tpMissed = 0;
				tpOffUntil = t + 60000;
				setState('Searching', `teleporting (${tpHow}) did not move you twice: not teleporting for a minute`);
			}
		}
		// What you can see counts as visited: the 3x3 buckets (36 cells) around you.
		for (let bx = -1; bx <= 1; bx++) for (let by = -1; by <= 1; by++) visited.set(bucket(pos[0] + bx * 12, pos[1] + by * 12), t);
		if (lastPos && (pos[0] !== lastPos[0] || pos[1] !== lastPos[1])) { lastMoveAt = t; lastProgressAny = t; }
		lastPos = pos;

		const r = profile.recovery;
		const hpPct = p.maxHp > 0 ? (p.hp / p.maxHp) * 100 : 100;
		const spPct = p.maxSp > 0 ? (p.sp / p.maxSp) * 100 : 100;

		// v1.8.0: only what attacks you, or would on sight, keeps you from sitting down; harmless monsters are everywhere on a
		// crowded map. After three teleports in a row without a quiet spot, only what is really on you counts.
		const threat = () => [...mobs.values()].some((m) => m.aggro || (m.fierce && !resting && lowTps < 3 && t >= tpOffUntil && dist(m.x, m.y, pos[0], pos[1]) <= 9));
		const lowTeleport = (why) => teleport(why).then((ok) => { if (ok) lowTps++; });
		const critical = r.critHp > 0 && hpPct <= r.critHp;
		const restGoal = r.restOn ? r.restUntil : Math.min(100, Math.max(r.healHp, r.critHp + 10));
		if (!resting && hpPct > Math.max(r.critHp, r.restOn ? r.restHp : 0)) lowTps = 0;
		if (critical) {
			if (r.critAction === 'stop') {
				if (r.critTeleport) teleport('HP is critical');
				stop(`Stopped: HP fell to ${Math.round(hpPct)}%`);
				return;
			}
			// Escape: get away if we can, then sit down where we land (below); otherwise keep fighting and healing.
			// v1.8.0: only from something: every teleport loads the map again, and where nothing is near you can recover.
			if ((t - lastHitOnMe < 3000 || threat()) && t >= tpOffUntil && t - lastTpAt > 3000) lowTeleport(`HP ${Math.round(hpPct)}%: getting away`);
		}
		// Heal: from healHp until healUntil, with what you have: Heal, a healing item from the bag, else your key.
		if (!healing && hpPct <= r.healHp) healing = true;
		else if (healing && hpPct >= r.healUntil) healing = false;
		if (healing && t - lastHealAt >= r.healCd * 1000) { lastHealAt = t; healNow(snap); }
		// Low SP: an SP item from the bag, from spLow until spResume.
		if (!spDrinking && spPct <= r.spLow && r.spItems && potions.sp.length) spDrinking = true;
		else if (spDrinking === true && (spPct >= r.spResume || !potions.sp.length || !r.spItems)) spDrinking = false;
		if (!spDrinking && spPct <= r.spLow && r.spKey && !(r.spItems && potions.sp.length)) spDrinking = 'key'; // v1.8.0: your key, when no SP item is found
		else if (spDrinking === 'key' && (spPct >= r.spResume || !r.spKey)) spDrinking = false;
		if (spDrinking && t - lastSpItemAt >= r.healCd * 1000) { lastSpItemAt = t; if (spDrinking === 'key' || !(r.spItems && useBagItem(potions.sp, 'sp'))) pressKey(r.spKey); }
		if (skillsOnly()) {
			const idx = attackSkillIdx();
			if (idx.length && idx.every((i) => !spEnough(profile.combat.skills[i], snap))) lowSp = true;
		}
		if (spDrinking && !skillsOnly()) lowSp = false; // drinking: keep fighting with skills
		else if (!lowSp && spPct <= r.spLow && !spDrinking) lowSp = true;
		else if (lowSp && spPct >= r.spResume) lowSp = false;

		// In a fight with a live target the list changes little: look around half as often. Slower still when the server is late.
		const inFight = engaged.gid && snap.target && snap.target.id === engaged.gid && !(snap.target.maxHp > 0 && snap.target.hp <= 0);
		if (t - lastScanAt > (inFight ? 800 : 400) + Math.min(800, lag())) scan();
		if (!resting) keepItemBuffs(t);
		background(t, pos);
		if (!pending && assigned.some((a) => cat(profile.combat.skills[a.idx]?.id)?.t === 'A')) cancelStuckAim();

		if (pending && pending.target && !pending.spot && skillsOnly() && !pending.server && (!mobs.has(pending.target) || (snap.target && snap.target.id === pending.target && snap.target.maxHp > 0 && snap.target.hp <= 0))) {
			note('cast-target-gone', { skill: pending.name });
			pending = null; // the target died or left: nothing to wait for, and not the skill's fault
		}
		if (checkPending(snap)) {
			// v1.8.0: with Free Cast (Sage) basic attacks go on while casting, in Skills + basic attacks.
			if (!skillsOnly() && !basicOnly() && levelOf(278) > 0 && pending && !pending.server && snap.target && t - lastAttackCall > 1200) { lastAttackCall = t; api.actions.attackNearest(); }
			return; // a skill is being cast: let it finish
		}

		// Rest: sit when HP is low (or SP, in pause mode) and nothing is attacking you; stand up when recovered.
		const spPause = lowSp && (r.spMode === 'pause' || skillsOnly()); // skills only: no basic attacks, so recover SP
		const underAttack = t - lastHitOnMe < 3000;
		if (resting) {
			if (underAttack) { resting = false; ask('stand', '', 2000); note('rest', { ev: 'hit while sitting: standing up' }); }
			else if (hpPct >= restGoal && !spPause) { resting = false; ask('stand', '', 2000); idleSince = t; setState('Searching', 'rested'); }
			else { setState('Resting', `HP ${Math.round(hpPct)}% → ${restGoal}%${spPause ? `, SP → ${r.spResume}%` : ''}`); return; }
		} else if (critical || (r.restOn && (hpPct <= r.restHp || spPause))) { // v1.8.0: critical HP rests with Rest off too
			if (landedAt && lastScanAt < landedAt && t - landedAt < 2000) { setState('Searching', 'looking around before sitting down'); return; }
			if (!underAttack && !threat()) {
				resting = true;
				walk.until = 0;
				ask('sit', '', 2000);
				setState('Resting', `HP ${Math.round(hpPct)}%: sitting down`);
				return;
			}
			if (r.restOn && r.restTeleport && t >= tpOffUntil && t - lastTpAt > 4000) {
				lowTeleport(`HP ${Math.round(hpPct)}%: getting away to rest`);
				return;
			}
		}
		if (spPause) {
			setState('Recovering SP', `${skillsOnly() ? 'insufficient SP for your skills: ' : ''}waiting for ${r.spResume}% SP`);
			return;
		}
		if (portalGuard(pos, t)) return;

		// Buffs are kept up with or without a target, and even when SP is low (each still needs its own SP);
		// low SP only holds back attack skills. (v1.3.3 skipped buffs at low SP, so on a small SP pool they never came back.)
		{
			const list = profile.combat.skills;
			for (let i = 0; i < list.length; i++) {
				const s = list[i];
				if (!s.on || s.use !== 'buff' || !fights(s.id) || gearProblem(cat(s.id), gear)) continue;
				if (cat(s.id)?.t !== 'U' && !castable(i)) continue;
				if (buffDue(i, s) && condOk(s, snap, null) && spEnough(s, snap)) { if (press(i, s, snap)) return; }
			}
		}

		if (profile.loot.mode !== 'off' && pickupOk && weightPct < 80) { // v1.8.0: no picking up at 80% weight
			for (const spot of deathSpots) if (!spot.checked && t >= spot.at) { spot.checked = true; checkSpot(spot); }
			while (deathSpots.length && ((deathSpots[0].checked && deathSpots[0].done) || t - deathSpots[0].at > 10000)) deathSpots.shift();
			if (lootQueue.length && t - lastHitOnMe > 2000 && lootStep(pos, t)) return;
		}

		// Is the focused monster one of ours?
		const focus = snap.target;
		if ((focus?.id || 0) !== lastFocus) { lastFocus = focus?.id || 0; engageOk = false; } // the last one is gone: the next at once
		if (focus && focus.maxHp > 0 && focus.hp <= 0) {
			// Just died. Its spot is checked for loot right away.
			const dead = mobs.get(focus.id);
			if (dead && profile.loot.mode !== 'off') deathSpots.push({ x: dead.x, y: dead.y, cls: dead.cls, at: t, checked: false, tries: 0 });
			ownHits.delete(focus.id);
			mobs.delete(focus.id);
			if (focus.id !== deadFocus) { deadFocus = focus.id; lastAttackCall = 0; } // once: a dead focus can stay for many ticks
		}
		const fm = focus ? mobs.get(focus.id) : null;
		if (focus && !fm && Number(focus.class) >= 1000) {
			// Not in the last scan (just spawned). Leave it alone if it is not on the list.
			const sel = anchor && selectedFor(anchor.map);
			if ((sel && !sel.has(Number(focus.class))) || isNever(Number(focus.class))) mark(focus.id, true);
		}
		const targetOk = fm ? eligible(fm) : false;
		const anyEligible = [...mobs.values()].some(eligible);

		if (targetOk || anyEligible) {
			idleSince = 0;
			// A server walk ends when we arrive or stop moving; then the next step can start right away.
			if (walk.until && t - walk.started > 600 && t - lastMoveAt > 600) walk.until = 0;
			// Watchdog: no hit of ours and no step taken for a while, yet "fighting" -- we are stuck. Get out.
			const stuckAll = Math.max(5, r.stuckSec + 2) * 1000; // v1.8.0: was 2 x stuckSec
			if (t - lastProgressAny > stuckAll) { unstick(Math.round(stuckAll / 1000)); return; }
			const si = skillsOnly() ? snapIdx() : -1;
			if (si >= 0) { fightWithSnap(si, snap, pos, t); return; }
			if (skillsOnly()) { fightSkillsOnly(snap, fm, targetOk, pos, t); return; }
			if (!targetOk) {
				// Engage: the game's own attack picks the closest allowed monster.
				// v1.8.0: asked again every 0.35 s, not every tick: each request stops you and starts over (bows felt it most).
				if (engageOk && t - lastAttackCall < 350) return;
				lastAttackCall = t;
				engageOk = api.actions.attackNearest();
				if (engageOk) { setState('Approaching', 'closest allowed monster'); return; }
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
			// v1.8.0: Skills + basic attacks: keep the auto-attack going while a skill is pressed again and again.
			if (!skillsOnly() && t - lastAttackCall > 1200) { lastAttackCall = t; api.actions.attackNearest(); }
			// Skills first.
			if (!lowSp && !basicOnly()) {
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
		// "Spam all the time" (AFK in one spot): ground and self attack skills keep going where you stand.
		if (profile.combat.spam === 'always' && !lowSp && !basicOnly()) {
			const i = spamHere(snap);
			if (i !== null) {
				spamAnywhere = true;
				try { if (press(i, profile.combat.skills[i], snap)) { idleSince = t; setState('Casting', `${cat(profile.combat.skills[i].id)?.n || 'skill'}: no monster around (spamming all the time)`); return; } } finally { spamAnywhere = false; }
			}
		}
		if (!idleSince) idleSince = t;
		// A monster that spawned since the last scan: with every monster allowed, let the game's attack find it.
		if (profile.hunt.mode === 'roam' && !selectedFor(map) && !profile.hunt.never.length && !skillsOnly() && t - lastAttackCall > 250) {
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
	const passed = []; // spots just skipped or walked to: { x, y, at }
	async function pickGoal(pos) {
		while (passed.length && now() - passed[0].at > 60000) passed.shift();
		const next = (m) => skillsOnly() && snapIdx() >= 0 && m.d <= 30 && !(profile.hunt.portalSafe && warpDist(m.x, m.y).d <= WARP_MOB) && !passed.some((o) => dist(o.x, o.y, m.x, m.y) <= 3);
		const r = await ask('nearest', `${wantArg()} ${SIGHT + 1}`, 2500);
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
				const score = Math.min(600, ageAt(m.x, m.y) / 1000) + group * 20 - m.d * 0.8 + fwd((m.x - pos[0]) / len, (m.y - pos[1]) / len) * 25 + Math.random() * 20 + (next(m) ? 700 - m.d * 5 : 0);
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
			if (goal?.kind === 'mob' && goalDone(pos)) passed.push({ x: goal.x, y: goal.y, at: now() });
			if (goalDone(pos)) goal = await pickGoal(pos);
			if (!running) return;
			if (goal) {
				const from = pos;
				const went = goal.kind === 'mob'
					? await walkTo('goto', `${goal.x} ${goal.y}`)
					: await walkTo('roam', `${Math.round(goal.dx * 100)} ${Math.round(goal.dy * 100)} ${roamNoMove ? 10 : 18}`);
				if (!goal) return; // teleported while the server planned that walk
				if (went) { walk.from = from; goal.fails = 0; } else { goal.fails++; roamNoMove++; }
				const far = dist(pos[0], pos[1], goal.x, goal.y);
				setState('Searching', goal.kind === 'mob'
					? `heading to ${monsterName(goal.cls)}${goal.group > 1 ? ` and ${goal.group - 1} more` : ''}, ${far} cells away`
					: mapCount === 0 ? 'none of your monsters are alive on this map right now: roaming until they respawn' : 'roaming toward a part of the map not seen lately');
				return;
			}
			const r = await ask('nearest', `${wantArg()} ${SIGHT + 1}`, 2500);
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
		const gone = mobs.get(gid);
		if (gone) passed.push({ x: gone.x, y: gone.y, at: now() });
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
					} else if (e.skill) {
						// v1.8.0: a hit from a press already given up on: it did go off.
						const i = profile.combat.skills.findIndex((x) => x.on && x.id === e.skill);
						const rt = runtime.get(i);
						if (rt && now() - (rt.lastPress || 0) < 2500) { rt.lastOk = now(); rt.fails = 0; rt.refusals = 0; rt.backoff = 0; rt.lastFail = ''; }
					}
				} else if (me && e.target === me && e.source) {
					attackers.set(e.source, now());
					lastHitOnMe = now();
					// Hit by something: with Defend on, fight back right away.
					if (profile.hunt.defend && !isNever(mobs.get(e.source)?.cls)) { mark(e.source, false); blocked.delete(e.source); queueMicrotask(tick); }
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
		if (profile.combat.attackMode === 'skills' && !profile.combat.skills.some((s) => s.on && s.use !== 'buff' && cat(s.id)?.t !== 'U' && fights(s.id))) {
			setState('Stopped', '"Skills only" needs at least one attack skill in your list (Combat tab), or choose "Skills + basic attacks"');
			return false;
		}
		running = true;
		session = { startedAt: now(), endedAt: 0, kills: 0, base: 0, job: 0, baseLv0: 0, baseLv: 0, jobLv0: 0, jobLv: 0, deaths: 0, items: new Map() };
		lastStats = null; statsAt = now(); refreshStats();
		perf = newPerf(); lastTickAt = 0; landedAt = 0; lowTps = 0; portalPos = null; deadFocus = 0; engageOk = false;
		startedAt = now(); castSince = 0; weightPct = 0; strayed = null; lastAnchorPos = null; itemBuffsAt = 0; itemBuffsReplyAt = 0; itemBuffUsedAt.clear();
		anchor = { map: mapKey(snap.map), x: snap.player.position[0], y: snap.player.position[1] };
		mobs.clear(); blocked.clear(); attackers.clear(); runtime.clear(); approachTries.clear();
		fails = 0; lowSp = false; idleSince = 0; pending = null; seqIndex = 0; seqWaitSince = 0;
		goal = null; death = null; deathSpots.length = 0; lootQueue = []; ownHits.clear(); warpEscape = { since: 0, tries: 0 }; portalAt = 0; pickupOk = true; lootBusy = false;
		engaging = false; engageFailedAt = 0;
		passed.length = 0; snapped = null; snapWalk.clear(); snapOff = 0; snapRefused = 0; attackOkAt = 0;
		lastPos = snap.player.position; tpPending = 0; tpMissed = 0; buffReplyAt = 0; buffSentAt = 0; visited.clear(); lastHeading = null; lastProgressAny = now(); gearAt = now(); resting = false; lastHitOnMe = 0; healing = false; spDrinking = false; potionsDue = 0; roamNoMove = 0; nudgeUntil = 0; tpOffUntil = 0; tpInfoAt = 0; lastAttackCall = 0; buffAskedAt = 0; buffLeft = new Map();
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
		if (!running) return false;
		clearInterval(timer);
		timer = setInterval(tick, 100); // v1.8.0: 100 ms (looting and skill presses react faster)
		setState('Searching', '');
		tick();
		return true;
	}
	function stop(why = 'Stopped') {
		const was = running;
		running = false;
		if (was) { log(`hunt: ${perfText()}`); session.endedAt = now(); refreshStats(); } // the last kills and loot count too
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
		hello, learnedSkills, readJob, mapMonsters, setNames, refreshTpInfo, refreshGear, refreshPotions, refreshItemBuffs,
		start, stop,
		isRunning: () => running,
		setProfile(p) { profile = normalizeProfile(p); if (running) { assignSkills(); applyMarks(); applyAutoloot(); } },
		setMobs(m, never) { const h = normalizeProfile({ hunt: { mobs: m, never } }).hunt; profile.hunt.mobs = h.mobs; profile.hunt.never = h.never; if (running) applyMarks(); },
		loadDrops, dropsFor: (cls) => dropsByMob.get(Number(cls)) || null, itemName: (id) => itemNames.get(Number(id)) || '',
		subscribe(fn) { listeners.add(fn); fn(view()); return () => listeners.delete(fn); },
		view,
		diagnostics() {
			return {
				version: VERSION,
				components: api.components.current().map((c) => c.name),
				touchButton: touchButtonState(),
				camera: cam ? 'seen' : unhookCam ? 'hooked, no frame drawn yet' : 'no render hook',
				skillWindows: profile.combat.skills.map((x) => ({ skill: cat(x.id)?.a || x.id, windows: skillIcons(x.id).map((w) => w.name) })),
				gear, state, reason, speed: perfText(),
				events: diag.slice(),
			};
		},
		dispose() { stop(''); offDamage?.(); listeners.clear(); try { move?.dispose(); } catch {} try { unhookCam?.(); } catch {} },
	};
}
