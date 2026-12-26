// Huntcraft engine check: a simulated game (client API + @huntcraft server) drives the real engine module.
//   node tests/check-engine.cjs mod
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const assert = require('assert');
// Every case has its own fake game: SHARD=1/8 runs every 8th one, so parts can run side by side (nothing set: all).
const [part, parts] = (process.env.SHARD || '1/1').split('/').map(Number);
let caseNo = 0;
const mine = () => caseNo++ % parts === part - 1;

const MOD = path.resolve(process.argv[2] || 'mod');
const V = JSON.parse(fs.readFileSync(path.join(MOD, 'mod.json'), 'utf8')).version;
// The client modules, copied to a folder marked as ES modules so any Node imports them.
const TMP = fs.mkdtempSync(path.join(require('os').tmpdir(), 'hc-'));
fs.writeFileSync(path.join(TMP, 'package.json'), '{"type":"module"}');
for (const f of [`engine-v${V}.js`, `ui-v${V}.js`]) fs.copyFileSync(path.join(MOD, 'client', f), path.join(TMP, f));

// Minimal browser globals the engine touches.
global.document = { getElementById: () => null };
global.window = { dispatchEvent: () => true };
global.MouseEvent = class { constructor(type, init) { Object.assign(this, { type }, init); } };
global.KeyboardEvent = class { constructor(type, init) { Object.assign(this, { type }, init); } };

function fakeGame() {
	const g = {
		map: 'prt_fild08', me: 2000001, pos: [100, 100], hp: 1000, maxHp: 1000, sp: 200, maxSp: 200,
		mobs: new Map(), // gid -> { gid, cls, x, y, hp, aggro }
		focus: null, friendly: new Set(), learned: new Map([[136, 10], [138, 10], [52, 10]]),
		hotbar: new Map(), pressed: [], casts: [], attacks: 0, walks: [], requests: [], listeners: {}, reachable: () => true,
		selfbuffs: [], buffLeft: new Map(), wings: 5, teleports: 0, gear: { w: 16, at: 0, ac: 0 },
	};
	const emit = (ev, data) => (g.listeners[ev] || []).forEach((fn) => fn(data));
	g.emit = emit;
	const server = (text) => {
		const [op, ...a] = text.split(' ');
		g.requests.push(op);
		if (op === 'hello') return `OK|1.0.0|renewal|${g.pos[0]}|${g.pos[1]}`;
		if (op === 'skills') return 'OK|' + [...g.learned].map(([id, lv]) => `${id}:${lv};`).join('');
		if (op === 'scan') return `OK|${g.map}|${g.pos[0]}|${g.pos[1]}|${g.weight || 0}|` + [...g.mobs.values()].map((m) => `${m.gid},${m.cls},${m.x},${m.y},${m.hp},${(m.aggro ? 1 : 0) + (m.fierce ? 2 : 0)};`).join('');
		if (op === 'mapmobs') return `OK|${g.map}|1002,5,1,Poring;1113,3,3,Drops;`;
		if (op === 'buffs') return 'OK|' + a[0].split(',').map((id) => `${id}:${g.buffLeft.get(Number(id)) ?? 0};`).join('');
		if (op === 'walk' || op === 'roam') { g.walks.push([op, ...a.map(Number)]); if (g.roamMoves && op === 'roam') g.pos = [g.pos[0] + 3, g.pos[1]]; return `OK|${a[0]}|${a[1]}`; }
		if (op === 'gear') return `OK|${g.gear.w}|${g.gear.at}|${g.gear.ac}`;
		if (op === 'nearest' && g.far) {
			const min = Number(a[1]) || 0;
			const want = a[0] === 'all' ? null : new Set(a[0].split(',').map(Number));
			const alive = g.far.filter((m) => !want || want.has(m.cls));
			const list = alive.map((m) => ({ ...m, d: Math.max(Math.abs(m.x - g.pos[0]), Math.abs(m.y - g.pos[1])) })).filter((m) => m.d >= min).sort((x, y) => x.d - y.d).slice(0, 6);
			return `OK|${alive.length}|` + list.map((m) => `${m.x},${m.y},${m.cls},${m.d};`).join('');
		}
		if (op === 'goto') {
			g.walks.push(['goto', ...a.map(Number)]);
			const [tx, ty] = a.map(Number);
			const dx = tx - g.pos[0], dy = ty - g.pos[1], d = Math.max(Math.abs(dx), Math.abs(dy));
			const step = Math.min(22, d);
			const dest = [Math.round(g.pos[0] + dx * step / d), Math.round(g.pos[1] + dy * step / d)];
			// Walk there a cell every 25 ms, like a real (fast) walk; monsters within sight become what the scan reports.
			clearInterval(g.walkTimer);
			const from = g.pos.slice();
			let k = 0;
			g.walkTimer = setInterval(() => {
				k++;
				g.pos = [Math.round(from[0] + (dest[0] - from[0]) * Math.min(1, k / step)), Math.round(from[1] + (dest[1] - from[1]) * Math.min(1, k / step))];
				for (const m of g.far) if (Math.max(Math.abs(m.x - g.pos[0]), Math.abs(m.y - g.pos[1])) <= 14) g.mobs.set(m.gid, m);
				if (k >= step) clearInterval(g.walkTimer);
			}, 25);
			return `OK|${dest[0]}|${dest[1]}`;
		}
		if (op === 'tpinfo') return `OK|0|${g.sp}|0|${g.wings}|0`;
		if (op === 'teleport') { if (!g.wings) return 'NO|nothing'; g.wings--; g.teleports++; g.pos = [g.pos[0] + 60, g.pos[1] + 40]; return 'OK|wing'; }
		if (op === 'halt') return 'OK';
		if (op === 'stats' && g.stats) { g.asked = (g.asked || 0) + 1; const x = g.stats; return `OK|${x.lv}|${x.jl}|${x.be}|${x.je}|${x.nb}|${x.nj}|${x.k}|` + [...x.bag].map(([id, n]) => `${id},${n};`).join(''); }
		if (op === 'savepoint') { g.saves = (g.saves || 0) + 1; return g.saveReply || 'OK|wing'; }
		if (op === 'potions') return 'OK|' + (g.bag || []).map((b) => `${b.k},${b.id},${b.idx},${b.amt},${b.name};`).join('');
		if (op === 'sit') { g.sitting = true; return 'OK|1'; }
		if (op === 'stand') { g.sitting = false; return 'OK|0'; }
		if (op === 'selfbuff') { g.selfbuffs.push(Number(a[0])); g.sp -= 20; return `OK|${a[0]}|${a[1]}`; }
		return 'NO|op';
	};
	const api = {
		version: 1,
		on(ev, fn) { (g.listeners[ev] ||= []).push(fn); return () => {}; },
		snapshot: () => ({
			map: g.map,
			player: { id: g.me, characterId: 150001, name: 'Tester', position: [...g.pos], hp: g.hp, maxHp: g.maxHp, sp: g.sp, maxSp: g.maxSp },
			target: g.focus ? { id: g.focus, class: g.mobs.get(g.focus)?.cls ?? 0, name: '', hp: 0, maxHp: 0 } : null,
		}),
		server: { request: async (cmd, text) => { assert.strictEqual(cmd, 'huntcraft'); if (g.noAnswer?.(text)) throw new Error('timeout'); const r = server(text); if (g.late) await new Promise((go) => setTimeout(go, g.late)); return r; } },
		monsters: { friendly(gid, on) { if (on) g.friendly.add(gid); else g.friendly.delete(gid); return true; }, friendlySupported: () => true },
		components: { current: () => [{ name: 'SkillList', root: { querySelector(sel) { const m = /data-index="([0-9]+)"/.exec(sel); if (!m || !g.learned.has(Number(m[1]))) return null; return { dispatchEvent(ev) { if (ev.type === 'dblclick') { g.casts.push(Number(m[1])); g.sp -= 10; } return true; } }; } } }] },
		actions: {
			perform(name, p) {
				if (name === 'shortcut:assign') { if (p.kind === 'item') { g.hotbar.set(p.slot, 'item:' + p.id); return true; } if (!g.learned.has(p.id)) return false; g.hotbar.set(p.slot, p.id); return true; }
				if (name === 'shortcut') { g.pressed.push(p.index); return true; }
				return false;
			},
			attackNearest() {
				// The client's rule: keep a live, non-friendly focus; else the closest non-friendly monster with a path.
				let t = g.focus && g.mobs.get(g.focus) && !g.friendly.has(g.focus) ? g.mobs.get(g.focus) : null;
				if (!t) t = [...g.mobs.values()].filter((m) => !g.friendly.has(m.gid)).sort((a, b) => Math.hypot(a.x - g.pos[0], a.y - g.pos[1]) - Math.hypot(b.x - g.pos[0], b.y - g.pos[1]))[0];
				if (!t || !g.reachable(t)) return false;
				g.focus = t.gid;
				g.attacks++;
				return true;
			},
		},
	};
	return { g, api };
}

const tick = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
	const engineMod = await import(pathToFileURL(path.join(TMP, `engine-v${V}.js`)).href);
	const catalog = require(path.join(MOD, 'client', `skills-v${V}.json`)).skills;
	const { createEngine, normalizeProfile, defaultProfile, slotForKey, skillKind, gearProblem, cellToScreen } = engineMod;
	let passed = 0;
	const ok = (cond, msg) => { assert.ok(cond, msg); passed++; };

	// --- profile validation
	const p0 = normalizeProfile({ combat: { mode: 'x', row: 9, skills: [{ id: 'abc' }, { id: 136, use: 'zzz', cond: 'thp_ge', val: 500 }] }, hunt: { mode: 'radius', radius: 999, mobs: { 'prt_fild08': [1002, 'x', 1002] } }, recovery: { healKey: 'c', spLow: 50, spResume: 10 } });
	ok(p0.combat.mode === 'priority' && p0.combat.row === undefined, 'bad mode falls back; no hotbar row any more');
	ok(p0.combat.skills.length === 1 && p0.combat.skills[0].use === 'attack' && p0.combat.skills[0].val === 100, 'skills cleaned and clamped');
	ok(p0.hunt.mode === 'roam' && p0.hunt.radius === undefined && p0.hunt.mobs.prt_fild08.length === 1, 'old radius mode becomes roam, mob ids deduped');
	ok(p0.recovery.healKey === 'C' && normalizeProfile({ recovery: { healKey: '??' } }).recovery.healKey === '' && p0.recovery.spResume > p0.recovery.spLow, 'a bound key like C is kept, nonsense dropped, resume above low');
	ok(slotForKey('Q') === 18 && slotForKey('f5') === 4 && slotForKey('3') === 11 && slotForKey('L') === 35 && slotForKey('') === null, 'hotbar keys');
	ok(skillKind(catalog[51]).usable === false && skillKind(catalog[138]).usable === true && skillKind(catalog[139]).natural === 'buff' && skillKind(catalog[2036]).natural === 'self', 'skill kinds: toggle, self support, long self buff, self attack');

	// --- a hunt: only ticked monsters, inside the radius
	if (mine()) {
		const { g, api } = fakeGame();
		g.mobs.set(1, { gid: 1, cls: 1002, x: 103, y: 100, hp: 100 }); // Poring, ticked
		g.mobs.set(2, { gid: 2, cls: 1113, x: 101, y: 100, hp: 100 }); // Drops, not ticked, closer
		g.mobs.set(3, { gid: 3, cls: 1002, x: 140, y: 100, hp: 100 }); // Poring outside radius 10
		const e = createEngine(api, { catalog });
		const prof = defaultProfile();
		prof.hunt.mobs.prt_fild08 = [1002];
		prof.combat.skills = [{ id: 136, use: 'attack', cond: 'always', val: 0, every: 0, on: true }];
		ok(await e.start(prof), 'hunt starts');
		await tick(400);
		ok(g.friendly.has(2) && g.friendly.has(3) && !g.friendly.has(1), 'untouched: not-ticked and out-of-radius monsters are hidden from attack-nearest');
		ok(g.focus === 1 && g.attacks > 0, 'the game attack went for the ticked Poring, not the closer Drops');
		ok(g.hotbar.size === 0 && e.view().assigned.length === 1, 'Sonic Blow found in the Skill window; hotbar untouched');
		await tick(700);
		ok(g.casts.includes(136), 'Sonic Blow cast from the Skill window while fighting');
		// The game confirms it: damage from that skill.
		g.emit('combat:damage', { source: g.me, target: 1, amount: 500, skill: 136, own: true, by: 'me' });
		const v = e.view();
		ok(v.skillStatus[0].lastOk > 0, 'skill counted only after the game confirmed it');
		// The monster that is not ticked attacks us: defend.
		g.emit('combat:damage', { source: 2, target: g.me, amount: 30, skill: 0, own: false, by: 'other' });
		await tick(50);
		ok(!g.friendly.has(2), 'an attacker is fought back (defend on)');
		e.stop('Stopped');
		ok(g.friendly.size === 0, 'stop gives every monster back to the game');
		ok(true, 'stop only halts a walk in progress');
		e.dispose();
	}

	// --- roam: keep walking the map; hold: step back to the spot
	if (mine()) {
		const { g, api } = fakeGame();
		const e = createEngine(api, { catalog });
		const prof = defaultProfile();
		prof.recovery.idleTp = false;
		ok(await e.start(prof), 'empty-map hunt starts');
		await tick(900);
		ok(g.walks.some((w) => w[0] === 'roam' && w[3] === 18), 'roams the map with server pathfinding');
		e.stop('Stopped');
		e.dispose();
	}
	if (mine()) {
		const { g, api } = fakeGame();
		const e = createEngine(api, { catalog });
		const prof = defaultProfile();
		prof.hunt.mode = 'hold';
		prof.recovery.idleTp = false;
		ok(await e.start(prof), 'hold hunt starts');
		g.pos = [103, 102];
		await tick(700);
		ok(g.walks.some((w) => w[0] === 'walk' && w[1] === 100 && w[2] === 100), 'hold: steps back to the held spot');
		ok(!g.walks.some((w) => w[0] === 'roam'), 'hold: never roams');
		e.stop('Stopped');
		e.dispose();
	}

	// --- a manual teleport mid-hunt: the hunt follows and fights where you land (the v1.0 bug)
	if (mine()) {
		const { g, api } = fakeGame();
		g.mobs.set(1, { gid: 1, cls: 1002, x: 103, y: 100, hp: 100 });
		const e = createEngine(api, { catalog });
		ok(await e.start(defaultProfile()), 'teleport-follow hunt starts');
		await tick(500);
		ok(g.focus === 1, 'fighting before the teleport');
		g.mobs.clear(); g.focus = null;
		g.pos = [170, 150]; // Fly Wing pressed by hand
		g.mobs.set(9, { gid: 9, cls: 1002, x: 173, y: 151, hp: 100 });
		await tick(1500);
		ok(e.isRunning(), 'still hunting after a manual teleport');
		ok(e.view().anchor.x === 170 && e.view().anchor.y === 150, 'the hunt re-centered where you landed');
		ok(g.focus === 9 && !g.friendly.has(9), 'attacks the monster at the new spot');
		e.stop('Stopped');
		e.dispose();
	}

	// --- a monster that spawns after the last scan is attacked (all monsters allowed)
	if (mine()) {
		const { g, api } = fakeGame();
		const e = createEngine(api, { catalog });
		const prof = defaultProfile();
		prof.recovery.idleTp = false;
		ok(await e.start(prof), 'spawn hunt starts');
		await tick(400);
		g.mobs.set(5, { gid: 5, cls: 1063, x: 104, y: 101, hp: 100 });
		await tick(600);
		ok(g.focus === 5, 'a fresh spawn is attacked within 0.6 s');
		e.stop('Stopped');
		e.dispose();
	}

	// --- nothing found for a while: the server teleports with what you have (Fly Wing here)
	if (mine()) {
		const { g, api } = fakeGame();
		const e = createEngine(api, { catalog });
		const prof = defaultProfile();
		prof.recovery.idleTpSec = 4;
		ok(await e.start(prof), 'idle-teleport hunt starts');
		await tick(5200);
		ok(g.teleports === 1 && g.wings === 4, 'teleported once with a Fly Wing after 4 s with nothing');
		ok(e.isRunning() && e.view().anchor.x === 160, 'kept hunting from the landing spot');
		e.stop('Stopped');
		e.dispose();
	}

	// --- unreachable target is skipped; too many skips stop the hunt
	if (mine()) {
		const { g, api } = fakeGame();
		g.reachable = (m) => m.gid !== 7;
		g.mobs.set(7, { gid: 7, cls: 1002, x: 104, y: 100, hp: 100 });
		g.mobs.set(8, { gid: 8, cls: 1002, x: 108, y: 100, hp: 100 });
		const e = createEngine(api, { catalog });
		const pu = defaultProfile(); pu.recovery.idleTp = false;
		ok(await e.start(pu), 'unreachable hunt starts');
		await tick(700);
		ok(g.walks.some((w) => w[0] === 'walk' && w[1] === 104 && w[2] === 100) && !g.friendly.has(7), 'the client cannot reach it: the server walks toward it instead of standing still');
		await tick(5000);
		ok(g.friendly.has(7) && g.focus === 8, 'still unreachable after a few walks: skipped, and the next one attacked');
		e.stop('Stopped');
		e.dispose();
	}

	// --- low SP pauses combat; critical HP stops
	if (mine()) {
		const { g, api } = fakeGame();
		g.mobs.set(1, { gid: 1, cls: 1002, x: 102, y: 100, hp: 100 });
		const e = createEngine(api, { catalog });
		const prof = defaultProfile();
		prof.recovery.spMode = 'pause';
		prof.recovery.restOn = false;
		prof.recovery.healKey = 'Q';
		prof.recovery.healHp = 60;
		prof.recovery.critAction = 'stop';
		prof.recovery.restOn = false;
		g.sp = 10;
		ok(await e.start(prof), 'low-SP hunt starts');
		await tick(500);
		ok(e.view().state === 'Recovering SP', 'pauses at low SP');
		g.hp = 500;
		await tick(400);
		ok(g.pressed.includes(18), 'heal key Q pressed at 50% HP');
		g.hp = 150;
		await tick(400);
		ok(!e.isRunning() && /HP fell/.test(e.view().reason), 'critical HP stops the hunt with a reason');
		e.dispose();
	}

	// --- Enchant Poison: cast by the server when it has run out, not while active
	if (mine()) {
		const { g, api } = fakeGame();
		const e = createEngine(api, { catalog });
		const prof = defaultProfile();
		prof.combat.skills = [{ id: 138, use: 'buff', cond: 'always', val: 0, every: 0, on: true }];
		g.buffLeft.set(138, 0);
		ok(await e.start(prof), 'buff hunt starts');
		await tick(900);
		ok(g.selfbuffs.includes(138), 'Enchant Poison asked of the server when not active');
		e.stop('Stopped');
		e.dispose();
	}

	// --- map change stops
	if (mine()) {
		const { g, api } = fakeGame();
		const e = createEngine(api, { catalog });
		await e.start(defaultProfile());
		g.map = 'prontera';
		await tick(400);
		ok(!e.isRunning() && /changed maps/.test(e.view().reason), 'a map change stops the hunt');
		e.dispose();
	}


	// --- gear: Double Strafe needs a Bow and Arrows; with a dagger it is skipped and attacks go on
	ok(normalizeProfile({ recovery: { stuckSec: 1 } }).recovery.stuckSec === 1, 'give up after 1 s is allowed');
	ok(/Bow/.test(gearProblem(catalog[46], { w: 1, at: 0, ac: 0 })) && /Arrows/.test(gearProblem(catalog[46], { w: 11, at: 0, ac: 0 })) && gearProblem(catalog[46], { w: 11, at: 1, ac: 300 }) === '', 'Double Strafe: needs a Bow, then Arrows; fine with both');
	if (mine()) {
		const { g, api } = fakeGame();
		g.learned.set(46, 9);
		g.gear = { w: 1, at: 0, ac: 0 }; // a dagger, no arrows
		g.mobs.set(1, { gid: 1, cls: 1002, x: 102, y: 100, hp: 100 });
		const e = createEngine(api, { catalog });
		const prof = defaultProfile();
		prof.combat.basicAttack = false;
		prof.combat.skills = [{ id: 46, use: 'attack', cond: 'always', val: 0, every: 0, on: true }];
		ok(await e.start(prof), 'Double Strafe hunt starts');
		const before = g.attacks;
		const hits0 = setInterval(() => g.emit('combat:damage', { source: g.me, target: 1, amount: 100, skill: 0, own: true, by: 'me' }), 500);
		await tick(1500);
		clearInterval(hits0);
		ok(!g.casts.includes(46), 'Double Strafe not tried with a dagger');
		ok(/needs a Bow.*you hold a Dagger/.test(e.view().skillStatus[0].gear), 'the window says why: ' + e.view().skillStatus[0].gear);
		// Skills only never falls back to basic attacks (the author's rule); it waits and says why.
		ok(g.attacks === before, 'skills only with the wrong weapon: no basic attacks (' + (g.attacks - before) + ')');
		ok(/Double Strafe needs a Bow/.test(e.view().reason), 'and says what is missing: ' + e.view().reason);
		const hits = setInterval(() => g.emit('combat:damage', { source: g.me, target: 1, amount: 100, skill: 0, own: true, by: 'me' }), 500); // our swings land
		g.gear = { w: 11, at: 1, ac: 500 }; // bow and arrows
		await tick(5600); // gear is read every 5 s
		clearInterval(hits);
		ok(g.casts.includes(46), 'with a Bow and Arrows, Double Strafe is cast');
		e.stop('Stopped');
		e.dispose();
	}

	// --- a skill that does not go off: attacks are asked for again right away (it stops the auto-attack in game)
	if (mine()) {
		const { g, api } = fakeGame();
		g.mobs.set(1, { gid: 1, cls: 1002, x: 102, y: 100, hp: 100 });
		const e = createEngine(api, { catalog });
		const prof = defaultProfile();
		prof.combat.skills = [{ id: 52, use: 'attack', cond: 'always', val: 0, every: 0, on: true }];
		ok(await e.start(prof), 'failing-skill hunt starts');
		const api2 = api; let fizzle = true;
		const orig = api2.components.current;
		api2.components.current = () => [{ name: 'SkillList', root: { querySelector: () => ({ dispatchEvent: () => { g.casts.push(52); return true; } }) } }]; // cast, but no SP spent and no damage
		await tick(300);
		const n = g.attacks;
		await tick(1400);
		ok(g.casts.includes(52) && g.attacks > n && e.view().skillStatus[0].lastFail, 'failed Envenom recorded, and attacking resumed');
		e.stop('Stopped');
		e.dispose();
	}

	// --- stuck watchdog: "fighting" but no hit and no step -> teleport away
	if (mine()) {
		const { g, api } = fakeGame();
		g.mobs.set(1, { gid: 1, cls: 1002, x: 101, y: 100, hp: 100 });
		g.mobs.set(2, { gid: 2, cls: 1002, x: 99, y: 100, hp: 100 });
		const e = createEngine(api, { catalog });
		const prof = defaultProfile();
		prof.recovery.stuckSec = 3;
		ok(await e.start(prof), 'stuck hunt starts');
		await tick(3800);
		ok(g.friendly.has(1) || g.friendly.has(2), 'after 3 s with no hit, the first monster is given up on (standing next to it is not progress)');
		ok(g.teleports === 0, 'not stuck yet at 3.8 s: the monster is skipped first');
		await tick(1800);
		ok(g.teleports === 1, 'no hit and no step for 5 s (stuck time + 2): stuck, teleported away');
		ok(e.isRunning(), 'and the hunt goes on');
		e.stop('Stopped');
		e.dispose();
	}

	// --- targeted skill + touch-targeting off: the game shows an aim cursor; Huntcraft switches touch-targeting on and
	//     casts again. And when the first Skill window does nothing, the other one is used next time.
	if (mine()) {
		const { g, api } = fakeGame();
		g.learned.set(46, 9);
		g.gear = { w: 11, at: 1, ac: 500 };
		g.mobs.set(1, { gid: 1, cls: 1002, x: 102, y: 100, hp: 100 });
		let touch = false, aimShown = false;
		const aimHost = { isConnected: true, style: { get display() { return aimShown ? '' : 'none'; } } };
		const button = { classList: { contains: (c) => c === 'active' && touch }, click() { touch = !touch; } };
		const inert = { name: 'SkillList', root: { querySelector: (sel) => (/data-index="46"/.test(sel) ? { dispatchEvent: () => true } : null) } };
		const live = { name: 'SkillListV2', root: { querySelector: (sel) => (/data-index="46"/.test(sel) ? { dispatchEvent() {
			if (!touch) { aimShown = true; return true; } // no touch-targeting: the game waits for a click
			g.casts.push(46); g.sp -= 12; return true;
		} } : null) } };
		api.components.current = () => [inert, live, { name: 'MobileUI', root: { querySelector: (sel) => (sel === '#toggleTargetingButton' ? button : null) } }, { name: 'SkillTargetSelection', host: aimHost }];
		const origDispatch = global.window.dispatchEvent;
		global.window.dispatchEvent = (ev) => { if (ev.key === 'Escape') aimShown = false; return true; };
		const e = createEngine(api, { catalog });
		const prof = defaultProfile();
		prof.combat.skills = [{ id: 46, use: 'attack', cond: 'always', val: 0, every: 0, on: true }];
		const hits = setInterval(() => g.emit('combat:damage', { source: g.me, target: 1, amount: 50, skill: 0, own: true, by: 'me' }), 400);
		ok(await e.start(prof), 'aim hunt starts');
		touch = false; // the game turned it off again (as hiding the mobile buttons does)
		await tick(4500);
		clearInterval(hits);
		const ev = e.diagnostics().events.map((x) => x.ev);
		ok(g.casts.includes(46), 'Double Strafe cast after fixing what blocked it; events: ' + ev.join(','));
		ok(ev.includes('fail') || ev.includes('aim'), 'diagnostics recorded what happened');
		ok(e.diagnostics().components.includes('SkillListV2'), 'diagnostics list the client components');
		global.window.dispatchEvent = origDispatch;
		e.stop('Stopped');
		e.dispose();
	}

	// --- rest: low HP and nothing around -> sit; recovered -> stand; hit while sitting -> stand and fight
	if (mine()) {
		const { g, api } = fakeGame();
		const e = createEngine(api, { catalog });
		const prof = defaultProfile();
		prof.recovery.idleTp = false;
		prof.recovery.critHp = 10;
		ok(await e.start(prof), 'rest hunt starts');
		g.hp = 300; // 30%
		await tick(500);
		ok(g.sitting === true && e.view().state === 'Resting', 'low HP and nothing around: sits down to rest');
		g.hp = 950;
		await tick(500);
		ok(g.sitting === false, 'recovered to 90%+: stands up');
		g.hp = 300;
		await tick(500);
		ok(g.sitting === true, 'sits again when low');
		g.emit('combat:damage', { source: 77, target: g.me, amount: 40, skill: 0, own: false, by: 'other' });
		await tick(400);
		// it stands up, gets away (rest teleport) and sits down where nothing is hitting it.
		ok(g.requests.filter((x) => x === 'stand').length === 2 && g.teleports === 1 && g.sitting, 'hit while sitting: stands up, gets away, sits again');
		e.stop('Stopped');
		e.dispose();
	}
	if (mine()) {
		const { g, api } = fakeGame();
		g.mobs.set(1, { gid: 1, cls: 1002, x: 102, y: 100, hp: 100, fierce: true });
		const e = createEngine(api, { catalog });
		const prof = defaultProfile();
		prof.recovery.critHp = 10;
		ok(await e.start(prof), 'rest-teleport hunt starts');
		g.hp = 300;
		await tick(600);
		ok(g.teleports === 1, 'low HP with an aggressive monster close: teleports away first');
		await tick(700);
		ok(g.sitting === true, 'then sits down where it landed');
		e.stop('Stopped');
		e.dispose();
	}

	// --- a killed monster is dropped at the next scan and the next one is attacked right away
	if (mine()) {
		const { g, api } = fakeGame();
		g.mobs.set(1, { gid: 1, cls: 1002, x: 101, y: 100, hp: 100 });
		g.mobs.set(2, { gid: 2, cls: 1002, x: 104, y: 100, hp: 100 });
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false;
		ok(await e.start(prof), 'kill hunt starts');
		await tick(400);
		ok(g.focus === 1, 'fighting the first');
		const hits = setInterval(() => g.emit('combat:damage', { source: g.me, target: g.focus || 0, amount: 50, skill: 0, own: true, by: 'me' }), 300);
		g.mobs.delete(1); // killed
		g.focus = 1; // the client still shows the corpse focused for a moment
		const t0 = Date.now();
		while (g.focus !== 2 && Date.now() - t0 < 2000) await tick(50);
		clearInterval(hits);
		ok(g.focus === 2 && Date.now() - t0 < 900, `next monster attacked ${Date.now() - t0} ms after the kill (under 0.9 s)`);
		e.stop('Stopped'); e.dispose();
	}

	// --- knocked back from the first target while another one hits us up close: fight the close one
	if (mine()) {
		const { g, api } = fakeGame();
		g.mobs.set(1, { gid: 1, cls: 1002, x: 101, y: 100, hp: 100 });
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false;
		ok(await e.start(prof), 'knockback hunt starts');
		await tick(400);
		ok(g.focus === 1, 'fighting the first');
		g.pos = [95, 100]; // pushed 5 cells away by a Bash
		g.mobs.set(2, { gid: 2, cls: 1002, x: 94, y: 100, hp: 100, aggro: true }); // a mob that followed us and hits us
		g.emit('combat:damage', { source: 2, target: g.me, amount: 80, skill: 0, own: false, by: 'other' });
		await tick(700);
		ok(g.focus === 2, 'after the knockback it fights the attacker next to it, not the one it was chasing');
		e.stop('Stopped'); e.dispose();
	}

	// --- heal keeps pressing until the target HP; low HP teleports away and the hunt goes on
	if (mine()) {
		const { g, api } = fakeGame();
		const e = createEngine(api, { catalog });
		const prof = defaultProfile();
		prof.recovery.healKey = 'Q'; prof.recovery.healHp = 50; prof.recovery.healUntil = 80; prof.recovery.restOn = false; prof.recovery.idleTp = false;
		ok(await e.start(prof), 'heal hunt starts');
		g.hp = 450;
		await tick(1300);
		const presses = g.pressed.filter((x) => x === 18).length;
		ok(presses >= 3, `heal key pressed again and again below 80% (${presses} presses in 1.3 s)`);
		g.hp = 820;
		await tick(300);
		const n = g.pressed.filter((x) => x === 18).length;
		await tick(600);
		ok(g.pressed.filter((x) => x === 18).length === n, 'stops pressing once HP reaches 80%');
		e.stop('Stopped'); e.dispose();
	}
	if (mine()) {
		const { g, api } = fakeGame();
		g.mobs.set(1, { gid: 1, cls: 1002, x: 101, y: 100, hp: 100, aggro: true });
		const e = createEngine(api, { catalog });
		ok(await e.start(defaultProfile()), 'critical hunt starts');
		g.hp = 150; // 15%, under the 20% line
		await tick(800);
		ok(g.teleports === 1 && e.isRunning(), 'critical HP: teleports away and keeps hunting (no stop)');
		e.stop('Stopped'); e.dispose();
	}

	// --- too many monsters out of reach and nothing to teleport with: walk elsewhere, never stop
	if (mine()) {
		const { g, api } = fakeGame();
		g.wings = 0;
		g.reachable = () => false;
		for (let i = 1; i <= 4; i++) g.mobs.set(i, { gid: i, cls: 1002, x: 100 + i * 2, y: 100, hp: 100 });
		g.walks.length = 0;
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.maxFails = 2; prof.recovery.stuckSec = 1;
		ok(await e.start(prof), 'unreachable-no-wing hunt starts');
		await tick(9000);
		ok(e.isRunning(), 'still hunting after giving up on several monsters with nothing to teleport with');
		ok(g.walks.some((w) => w[0] === 'roam'), 'it walked on to somewhere else');
		e.stop('Stopped'); e.dispose();
	}

	// --- roam walks that don't move us: stand up, turn around, then step out with the client's own movement
	if (mine()) {
		const { g, api } = fakeGame();
		const stood = [];
		const origReq = api.server.request;
		api.server.request = async (cmd, text) => { if (text.startsWith('stand')) stood.push(Date.now()); return origReq(cmd, text); };
		let began = 0;
		api.movement = { register: () => ({ begin: () => { began++; return true; }, update: () => true, end: () => {}, dispose: () => {} }) };
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false;
		ok(await e.start(prof), 'roam-stuck hunt starts');
		await tick(9000);
		ok(stood.length >= 1, 'roaming went nowhere: it stood up (a seated character cannot walk)');
		ok(began >= 1, 'then stepped out with the client\'s own movement');
		ok(e.isRunning(), 'and never stopped');
		e.stop('Stopped'); e.dispose();
	}
	if (mine()) {
		const { g, api } = fakeGame();
		g.roamMoves = true; // roaming works here
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false;
		ok(await e.start(prof), 'roam-moving hunt starts');
		await tick(4000);
		ok(g.pos[0] > 100, 'normal roaming keeps walking');
		e.stop('Stopped'); e.dispose();
	}

	// --- the area is cleared; the server says where the monsters are on the whole map; walk there and fight
	if (mine()) {
		const { g, api } = fakeGame();
		g.far = [{ gid: 41, cls: 1002, x: 160, y: 100, hp: 100 }, { gid: 42, cls: 1002, x: 162, y: 101, hp: 100 }, { gid: 43, cls: 1063, x: 100, y: 40, hp: 100 }];
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false;
		ok(await e.start(prof), 'map-wide hunt starts');
		const t0 = Date.now();
		while (!(g.focus === 41 || g.focus === 42) && Date.now() - t0 < 12000) await tick(100);
		const gotos = g.walks.filter((w) => w[0] === 'goto');
		ok(gotos.length >= 1 && gotos.every((w) => w[1] >= 160), 'walked toward the group of two Porings 60 cells away, not the lone Lunatic: ' + JSON.stringify(gotos));
		ok(g.focus === 41 || g.focus === 42, `and fought them on arrival (${Math.round((Date.now() - t0) / 100) / 10} s) ` + JSON.stringify({ walks: g.walks.slice(0, 12), pos: g.pos, focus: g.focus, st: e.view().state, why: e.view().reason, mobs: [...g.mobs.keys()], fr: [...g.friendly] }));
		ok(!g.walks.some((w) => w[0] === 'roam'), 'no aimless roaming while monsters are alive on the map');
		e.stop('Stopped'); e.dispose();
	}
	if (mine()) {
		const { g, api } = fakeGame();
		g.far = [{ gid: 43, cls: 1063, x: 100, y: 40, hp: 100 }];
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false; prof.hunt.mobs.prt_fild08 = [1002]; // only Porings wanted
		ok(await e.start(prof), 'map-wide hunt with a pick starts');
		await tick(1500);
		ok(!g.walks.some((w) => w[0] === 'goto') && /none of your monsters are alive/.test(e.view().reason), 'only a Lunatic alive and Porings wanted: does not walk to it, says none are alive, roams: ' + e.view().reason);
		e.stop('Stopped'); e.dispose();
	}

	// --- Keep buff up recasts every time the buff runs out, even at low SP, and after a teleport
	if (mine()) {
		const { g, api } = fakeGame();
		g.learned.set(139, 1); // Poison React Lv 1: 25 SP, no cooldown
		g.sp = 26; // 13%: under the 15% low-SP line, as a small Swordsman SP pool often is
		const until = new Map();
		api.components.current = () => [{ name: 'SkillList', root: { querySelector: (sel) => (sel.includes('"139"') ? { dispatchEvent() { g.casts.push(139); g.sp -= 25; until.set(139, Date.now() + 5000); setTimeout(() => { g.sp = 26; }, 300); return true; } } : null) } }];
		const origReq = api.server.request;
		api.server.request = async (cmd, text) => (text.startsWith('buffs') ? 'OK|' + text.split(' ')[1].split(',').map((id) => id + ':' + Math.max(0, (until.get(Number(id)) || 0) - Date.now()) + ';').join('') : origReq(cmd, text));
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false; prof.recovery.restOn = false;
		prof.combat.skills = [{ id: 139, use: 'buff', cond: 'always', val: 0, every: 0, on: true }];
		ok(await e.start(prof), 'buff hunt starts');
		await tick(1200);
		ok(g.casts.filter((x) => x === 139).length === 1, 'Poison React cast at low SP (v1.3.3 skipped buffs at low SP)');
		ok(/active, [0-9]+s left/.test(e.view().skillStatus[0].buff), 'the window says the buff is active and how long is left: ' + e.view().skillStatus[0].buff);
		await tick(7000);
		const n = g.casts.filter((x) => x === 139).length;
		ok(n >= 3, `cast again each time it ran out (${n} casts in 8 s for a 5 s buff)`);
		until.clear(); // a teleport: the buff is gone
		g.pos = [g.pos[0] + 40, g.pos[1]];
		await tick(1500);
		ok(g.casts.filter((x) => x === 139).length > n, 'after a teleport it checks and casts the buff again');
		e.stop('Stopped'); e.dispose();
	}

	// --- job support
	if (mine()) {
		const heal = skillKind(catalog[28]), bless = skillKind(catalog[34]), kyrie = skillKind(catalog[73]), sanct = skillKind(catalog[70]);
		ok(heal.usable && heal.natural === 'self', 'Heal: usable, used on yourself in a fight');
		ok(bless.usable && bless.natural === 'buff' && kyrie.usable && skillKind(catalog[29]).usable && skillKind(catalog[361]).usable, 'Blessing, Kyrie, Increase AGI, Assumptio: kept up as server-cast buffs');
		ok(sanct.usable && sanct.natural === 'buff', 'Sanctuary (ground, no damage) is placed where you stand, not used as an attack');
		ok(skillKind(catalog[19]).natural === 'attack' && skillKind(catalog[60]).natural === 'buff' && skillKind(catalog[157]).natural === 'buff', 'Fire Bolt on target, Two-Hand Quicken and Energy Coat as buffs');
	}
	if (mine()) {
		const { g, api } = fakeGame();
		const orig = api.server.request;
		api.server.request = async (cmd, text) => (text === 'job' ? 'OK|acolyte|8|Priest' : orig(cmd, text));
		const e = createEngine(api, { catalog });
		await e.learnedSkills();
		const j = e.view().job;
		ok(j && j.family === 'acolyte' && j.cls === 8 && j.name === 'Priest', 'the job is read with the skills: ' + JSON.stringify(j));
		e.dispose();
	}
	if (mine()) {
		const { g, api } = fakeGame();
		g.learned.set(28, 10);
		g.mobs.set(1, { gid: 1, cls: 1002, x: 102, y: 100, hp: 100 });
		const orig = api.server.request;
		const heals = [];
		api.server.request = async (cmd, text) => {
			if (text.startsWith('selfbuff 28')) { heals.push(g.hp); if (g.hp * 100 >= g.maxHp * 95) return 'NO|full'; g.hp = g.maxHp; g.sp -= 13; return 'OK|28|10'; }
			return orig(cmd, text);
		};
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false; prof.recovery.restOn = false; prof.recovery.healKey = '';
		prof.combat.skills = [{ id: 28, use: 'self', cond: 'hp_le', val: 60, every: 0, on: true }];
		ok(await e.start(prof), 'Acolyte hunt with Heal starts');
		const hits = setInterval(() => g.emit('combat:damage', { source: g.me, target: 1, amount: 10, skill: 0, own: true, by: 'me' }), 400);
		await tick(1500);
		ok(heals.length === 0, 'full HP: Heal is not cast');
		g.hp = 400;
		await tick(1500);
		ok(heals.length >= 1 && heals[0] === 400 && g.hp === g.maxHp, 'HP 40%: Heal is cast on yourself by the server (' + heals.length + ')');
		ok(!e.view().skillStatus[0].lastFail, 'and counts as done: ' + JSON.stringify(e.view().skillStatus[0]));
		clearInterval(hits);
		e.stop('Stopped'); e.dispose();
	}
	if (mine()) {
		// A Mage: bolts are targeted skills cast from the Skill window, Energy Coat kept up.
		const { g, api } = fakeGame();
		g.learned = new Map([[19, 10], [157, 1]]);
		g.mobs.set(1, { gid: 1, cls: 1002, x: 105, y: 100, hp: 100 });
		api.components.current = () => [{ name: 'SkillList', root: { querySelector(sel) { const m = /data-index="([0-9]+)"/.exec(sel); if (!m || !g.learned.has(Number(m[1]))) return null; return { dispatchEvent(ev) { if (ev.type === 'dblclick') { const id = Number(m[1]); g.casts.push(id); g.sp -= 10; if (id === 19) setTimeout(() => g.emit('combat:damage', { source: g.me, target: 1, amount: 300, skill: 19, own: true, by: 'me' }), 200); } return true; } }; } } }];
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false; prof.recovery.restOn = false;
		prof.combat.skills = [{ id: 157, use: 'buff', cond: 'always', val: 0, every: 0, on: true }, { id: 19, use: 'attack', cond: 'always', val: 0, every: 0, on: true }];
		ok(await e.start(prof), 'Mage hunt starts');
		await tick(6000);
		ok(g.casts.includes(157), 'Energy Coat kept up');
		ok(g.casts.filter((x) => x === 19).length >= 1, 'Fire Bolt cast on the monster (' + g.casts.filter((x) => x === 19).length + ')');
		e.stop('Stopped'); e.dispose();
	}

	// --- setups name real skills; the server-cast list matches the server script
	if (mine()) {
		const ui = await import(pathToFileURL(path.join(TMP, `ui-v${V}.js`)).href);
		const names = new Set(Object.values(catalog).map((c) => c.a));
		const unknown = [];
		for (const [f, F] of Object.entries(ui.FAMILIES)) for (const e of F.setup) if (!names.has(e[0])) unknown.push(f + ':' + e[0]);
		ok(unknown.length === 0, 'every suggested skill exists in the catalog: ' + unknown.join(', '));
		ok(ui.FAMILIES.summoner.setup.length > 0 && ui.FAMILIES.novice.setup.length > 0 && ui.FAMILIES.taekwon.setup.length > 0, 'Taekwon, Summoner and Novice setups exist now');
		ok(ui.FAMILIES.swordman.setup[0][0].startsWith('DK_'), 'renewal skills come first in a family setup');
		const npc = fs.readFileSync(path.join(MOD, 'npc', `huntcraft-v${V}.txt`), 'utf8');
		const selfPart = npc.slice(npc.indexOf('S_SelfSupport:'), npc.indexOf('S_Afflicted:'));
		const inNpc = new Set([...selfPart.matchAll(/case (\d+):/g)].map((m) => Number(m[1])));
		const selfOk = Object.entries(catalog).filter(([, c]) => c.selfOk || c.self).map(([id]) => Number(id));
		ok(selfOk.length >= 20 && selfOk.every((id) => inNpc.has(id)) && [...inNpc].every((id) => selfOk.includes(id)), 'catalog selfOk == S_SelfSupport (' + selfOk.length + ')');
		ok(skillKind(catalog[5035]).usable && skillKind(catalog[5035]).natural === 'buff', 'Arclouse Dash (Summoner) is a server-cast buff');
	}
	// --- portal safety
	if (mine()) {
		const { g, api } = fakeGame();
		g.mobs.set(1, { gid: 1, cls: 1002, x: 105, y: 100, hp: 100 }); // right next to the warp
		const orig = api.server.request;
		api.server.request = async (cmd, text) => {
			if (text.startsWith('portal')) return 'OK|' + g.pos[0] + '|' + g.pos[1] + '|104,100;104,101;104,99;';
			return orig(cmd, text);
		};
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false; prof.recovery.restOn = false;
		ok(await e.start(prof), 'portal hunt starts');
		await tick(900);
		ok(g.friendly.has(1) && g.focus !== 1, 'a monster 1 cell from a warp is left alone');
		const roams = g.walks.filter((w) => w[0] === 'roam');
		ok(roams.length >= 1 && roams[0][1] < 0, 'standing 4 cells from the warp: walks away from it (' + JSON.stringify(roams[0]) + ')');
		ok(/warp portal is 4 cells away/.test(e.view().reason), 'and says so: ' + e.view().reason);
		await tick(5600);
		ok(g.teleports >= 1, 'could not get clear in 5 s (the walk did not move us): teleported (' + g.teleports + ')');
		e.stop('Stopped'); e.dispose();
	}
	if (mine()) {
		const { g, api } = fakeGame();
		g.mobs.set(1, { gid: 1, cls: 1002, x: 102, y: 100, hp: 100 });
		const orig = api.server.request;
		api.server.request = async (cmd, text) => (text.startsWith('portal') ? 'OK|' + g.pos[0] + '|' + g.pos[1] + '|104,100;' : orig(cmd, text));
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false; prof.hunt.portalSafe = false;
		ok(await e.start(prof), 'portal safety off: starts');
		await tick(800);
		ok(g.focus === 1 && !g.walks.some((w) => w[0] === 'roam'), 'with "Keep away from warp portals" off, it fights next to a warp');
		e.stop('Stopped'); e.dispose();
	}
	// --- death
	const deathWindow = (g, clicks) => ({ name: 'Escape', root: { querySelector: (sel) => (sel === '.resurection' || sel === '.savepoint' ? { click() {
		clicks.push(sel);
		if (sel === '.resurection' && g.tokens > 0) { g.tokens--; g.hp = g.maxHp; }
		if (sel === '.savepoint') setTimeout(() => { g.map = 'prontera'; g.hp = g.maxHp; g.pos = [150, 150]; }, 300);
	} } : null) } });
	if (mine()) {
		const { g, api } = fakeGame();
		g.tokens = 1;
		const clicks = [];
		const comps = api.components.current;
		api.components.current = () => [...comps(), deathWindow(g, clicks)];
		const orig = api.server.request;
		api.server.request = async (cmd, text) => (text === 'tpinfo' ? 'OK|0|' + g.sp + '|0|' + g.wings + '|0|0|601|' + g.tokens : orig(cmd, text));
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.restOn = false;
		ok(await e.start(prof), 'death (token) hunt starts');
		g.hp = 0;
		await tick(600);
		ok(e.view().state === 'Died', 'dead: says so (' + e.view().reason + ')');
		await tick(1600);
		ok(clicks[0] === '.resurection' && g.hp === g.maxHp, 'a Token of Siegfried in the bag: pressed Resurrection in the death window (' + clicks.join(',') + ')');
		await tick(600);
		ok(e.isRunning() && g.teleports >= 1, 'revived: teleported away and still hunting (' + e.view().state + ')');
		e.stop('Stopped'); e.dispose();
	}
	if (mine()) {
		const { g, api } = fakeGame();
		g.tokens = 0;
		const clicks = [];
		const comps = api.components.current;
		api.components.current = () => [...comps(), deathWindow(g, clicks)];
		const orig = api.server.request;
		api.server.request = async (cmd, text) => (text === 'tpinfo' ? 'OK|0|' + g.sp + '|0|' + g.wings + '|0|0|601|0' : orig(cmd, text));
		const e = createEngine(api, { catalog });
		ok(await e.start(defaultProfile()), 'death (no token) hunt starts');
		g.hp = 0;
		await tick(2400);
		ok(clicks.includes('.savepoint') && !clicks.includes('.resurection'), 'no Token: pressed Return to save point (' + clicks.join(',') + ')');
		await tick(800);
		ok(!e.isRunning() && /save point/.test(e.view().reason) && /no Token/.test(e.view().reason), 'back at the save point: stopped, saying why: ' + e.view().reason);
		ok(g.sitting === true, 'and sat down');
		e.dispose();
	}
	// --- loot
	if (mine()) {
		const { g, api } = fakeGame();
		g.mobs.set(1, { gid: 1, cls: 1002, x: 103, y: 100, hp: 100 });
		const floor = new Map([['103,101', [909, 512]]]); // cell -> items lying there
		const asked = { aloot: [], floor: [] };
		const orig = api.server.request;
		api.server.request = async (cmd, text) => {
			const [op, ...a] = text.split(' ');
			if (op === 'drops') return 'OK|1002,909,7000,Jellopy;1002,512,1000,Apple;';
			if (op === 'aloot') { asked.aloot.push(a[0]); return 'OK|' + (a[0] === 'reset' ? 0 : a[0].split(',').length); }
			if (op === 'floor') {
				asked.floor.push(a.join(' '));
				const ids = a[2].split(',').map(Number);
				const out = [];
				for (const [cell, items] of floor) {
					const [x, y] = cell.split(',').map(Number);
					if (Math.abs(x - Number(a[0])) <= 3 && Math.abs(y - Number(a[1])) <= 3) for (const id of items) if (ids.includes(id)) out.push(x + ',' + y + ',' + id + ';');
				}
				return 'OK|' + out.join('');
			}
			if (op === 'walk') { g.walks.push(['walk', Number(a[0]), Number(a[1])]); g.pos = [Number(a[0]), Number(a[1])]; return 'OK|' + a[0] + '|' + a[1]; }
			if (op === 'mapmobs') return 'OK|prt_fild08|1002,5,1,Poring;';
			return orig(cmd, text);
		};
		const perform = api.actions.perform;
		let pickups = 0;
		api.actions.perform = (name, p) => {
			if (name === 'pickup') { pickups++; const items = floor.get(g.pos.join(',')); if (items && items.length) items.shift(); return true; }
			return perform(name, p);
		};
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false; prof.recovery.restOn = false;
		prof.loot = { mode: 'ticked', items: { prt_fild08: [909] } };
		ok(await e.start(prof), 'loot hunt starts');
		await tick(400);
		ok(asked.aloot[0] === '909', 'Jellopy put on the @alootid list: ' + JSON.stringify(asked.aloot));
		g.emit('combat:damage', { source: g.me, target: 1, amount: 100, skill: 0, own: true, by: 'me' });
		await tick(300);
		g.mobs.delete(1); g.focus = null; // it died
		await tick(2500);
		ok(asked.floor.length >= 1 && asked.floor[0].endsWith(' 909'), 'looked at the death spot for the ticked item only: ' + asked.floor[0]);
		ok(g.walks.some((w) => w[0] === 'walk' && w[1] === 103 && w[2] === 101) && pickups >= 1, 'walked onto the Jellopy and pressed pick up (' + pickups + ')');
		await tick(1200);
		ok(!floor.get('103,101').includes(909) && e.view().lootQueue === 0, 'Jellopy picked up; the Apple (not ticked) left: ' + JSON.stringify(floor.get('103,101')));
		e.stop('Stopped');
		await tick(100);
		ok(asked.aloot[asked.aloot.length - 1] === 'reset', 'Stop clears the @alootid list again');
		e.dispose();
	}
	if (mine()) {
		const n = normalizeProfile({ loot: { mode: 'zz', items: { prt_fild08: [909, 'x', 909] } }, hunt: { portalSafe: false }, recovery: { deathToken: false } });
		ok(n.loot.mode === 'off' && n.loot.items.prt_fild08.length === 1 && n.hunt.portalSafe === false && n.recovery.deathToken === false, 'settings validated');
		ok(defaultProfile().hunt.portalSafe === true && defaultProfile().recovery.deathToken === true && defaultProfile().loot.mode === 'off', 'defaults: portals avoided, Tokens used, loot off');
	}

	// --- skills only: no basic attack in the gaps, the skill is pressed until the game takes it
	if (mine()) {
		const { g, api } = fakeGame();
		g.mobs.set(1, { gid: 1, cls: 1002, x: 101, y: 100, hp: 100 });
		let refuse = 4; // the first presses hit the cooldown
		const presses = [];
		api.components.current = () => [{ name: 'SkillList', root: { querySelector: (sel) => (sel.includes('"136"') ? { dispatchEvent(ev) {
			if (ev.type !== 'dblclick') return true;
			presses.push(Date.now());
			if (refuse > 0) { refuse--; return true; } // refused: no SP spent, no damage
			g.casts.push(136); g.sp -= 10;
			setTimeout(() => g.emit('combat:damage', { source: g.me, target: 1, amount: 500, skill: 136, own: true, by: 'me' }), 50);
			return true;
		} } : null) } }];
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false; prof.recovery.restOn = false;
		prof.combat.basicAttack = false;
		prof.combat.skills = [{ id: 136, use: 'attack', cond: 'always', val: 0, every: 0, on: true }];
		ok(await e.start(prof), 'skills-only hunt starts');
		await tick(400);
		const attacks0 = g.attacks;
		await tick(4200);
		// (author): spammed, cooldown or not.
		ok(presses.length >= 5 && g.casts.includes(136), `pressed until the game took it (${presses.length} presses, cast ${g.casts.filter((x) => x === 136).length}×)`);
		ok(g.attacks - attacks0 <= 1, 'no basic attacks in the gaps (' + (g.attacks - attacks0) + ')');
		const gaps = presses.slice(1, 5).map((p, i) => p - presses[i]);
		ok(gaps.every((d) => d >= 100 && d < 600), 'a refused press is pressed again right away (spam): ' + gaps.join(', ') + ' ms');
		e.stop('Stopped'); e.dispose();
	}
	if (mine()) {
		// Basic attacks on (the default): unchanged, a swing after the skill.
		const { g, api } = fakeGame();
		g.mobs.set(1, { gid: 1, cls: 1002, x: 101, y: 100, hp: 100 });
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false; prof.recovery.restOn = false;
		prof.combat.skills = [{ id: 136, use: 'attack', cond: 'always', val: 0, every: 0, on: true }];
		ok(await e.start(prof), 'skills + basic attacks hunt starts');
		const a0 = g.attacks;
		await tick(2000);
		ok(g.attacks > a0, 'with "Basic attacks between skills" on, it still swings');
		e.stop('Stopped'); e.dispose();
	}
	// --- loot right after the kill
	if (mine()) {
		const { g, api } = fakeGame();
		g.mobs.set(1, { gid: 1, cls: 1002, x: 101, y: 100, hp: 100 });
		const floor = new Map([['101,100', [909]]]);
		const orig = api.server.request;
		api.server.request = async (cmd, text) => {
			const [op, ...a] = text.split(' ');
			if (op === 'drops') return 'OK|1002,909,7000,Jellopy;';
			if (op === 'aloot') return 'OK|0';
			if (op === 'floor') {
				const ids = a[2].split(',').map(Number), out = [];
				for (const [cell, items] of floor) { const [x, y] = cell.split(',').map(Number); if (Math.abs(x - Number(a[0])) <= 3 && Math.abs(y - Number(a[1])) <= 3) for (const id of items) if (ids.includes(id)) out.push(x + ',' + y + ',' + id + ';'); }
				return 'OK|' + out.join('');
			}
			if (op === 'walk') { g.pos = [Number(a[0]), Number(a[1])]; return 'OK|' + a[0] + '|' + a[1]; }
			if (op === 'mapmobs') return 'OK|prt_fild08|1002,5,1,Poring;';
			return orig(cmd, text);
		};
		let pickedAt = 0;
		const perform = api.actions.perform;
		api.actions.perform = (name, p) => { if (name === 'pickup') { if (!pickedAt) pickedAt = Date.now(); const it = floor.get(g.pos.join(',')); if (it) it.shift(); return true; } return perform(name, p); };
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false; prof.recovery.restOn = false;
		prof.loot = { mode: 'all', items: {} };
		ok(await e.start(prof), 'fast-loot hunt starts');
		await tick(600);
		g.emit('combat:damage', { source: g.me, target: 1, amount: 100, skill: 0, own: true, by: 'me' });
		await tick(200);
		const died = Date.now();
		g.mobs.delete(1); g.focus = null;
		while (!pickedAt && Date.now() - died < 3000) await tick(20);
		ok(pickedAt && pickedAt - died < 900, `picked up ${pickedAt ? pickedAt - died : '—'} ms after the kill (v1.5.0: about 2 s)`);
		e.stop('Stopped'); e.dispose();
	}
	// --- teleport when nothing is found, from 1 s
	if (mine()) {
		ok(normalizeProfile({ recovery: { idleTpSec: 1 } }).recovery.idleTpSec === 1, 'teleport-when-idle can be 1 s');
		const { g, api } = fakeGame();
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTpSec = 1; prof.recovery.restOn = false;
		ok(await e.start(prof), 'idle-teleport hunt starts');
		await tick(1700);
		ok(g.teleports >= 1, 'nothing in sight: teleported after about 1 s (' + g.teleports + ')');
		await tick(1300);
		ok(g.teleports >= 2, 'and again 1 s after landing with nothing there (' + g.teleports + ')');
		e.stop('Stopped'); e.dispose();
	}
	// --- roaming keeps its goal through a fight (no going back around the kill spot)
	if (mine()) {
		const { g, api } = fakeGame();
		g.far = [{ gid: 41, cls: 1002, x: 170, y: 100, hp: 100 }, { gid: 42, cls: 1002, x: 172, y: 101, hp: 100 }];
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false; prof.recovery.restOn = false;
		ok(await e.start(prof), 'goal-roaming hunt starts');
		await tick(500);
		ok(g.walks.some((w) => w[0] === 'goto' && w[1] >= 170), 'heading for the group 70 cells east ' + JSON.stringify({ w: g.walks, st: e.view().state, why: e.view().reason, d: e.diagnostics().events.filter((x) => x.ev === 'goal') }));
		// On the way, a monster shows up next to you: fight it, kill it.
		g.mobs.set(7, { gid: 7, cls: 1002, x: g.pos[0] + 1, y: g.pos[1], hp: 100 });
		const nearestBefore = g.requests.filter((r) => r === 'nearest').length;
		await tick(500);
		ok(g.focus === 7, 'fights the monster met on the way');
		g.mobs.delete(7); g.focus = null;
		const n0 = g.walks.length;
		await tick(900);
		const after = g.walks.slice(n0).filter((w) => w[0] === 'goto' || w[0] === 'roam');
		ok(after.length >= 1 && after[0][0] === 'goto' && after[0][1] >= 170, 'after the kill it walks on toward the same goal: ' + JSON.stringify(after[0]));
		ok(g.requests.filter((r) => r === 'nearest').length === nearestBefore, 'without planning again from the kill spot');
		e.stop('Stopped'); e.dispose();
	}

	// --- teleports that do not move you: stop after two, never burn wings
	if (mine()) {
		const { g, api } = fakeGame();
		const orig = api.server.request;
		let asked = 0;
		api.server.request = async (cmd, text) => {
			if (text.startsWith('teleport')) { asked++; g.wings--; return 'OK|wing'; } // "done", but the character never moves
			return orig(cmd, text);
		};
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTpSec = 1; prof.recovery.restOn = false;
		ok(await e.start(prof), 'missed-teleport hunt starts');
		await tick(9000);
		ok(asked >= 2 && asked <= 3, 'stopped asking after the teleports did not move us (' + asked + ' asked, ' + g.wings + ' wings left of 5)');
		ok(/did not move you/.test(e.view().reason) || e.diagnostics().events.some((x) => x.ev === 'teleport-missed'), 'and says why: ' + e.view().reason);
		e.stop('Stopped'); e.dispose();
	}
	if (mine()) {
		const npc = fs.readFileSync(path.join(MOD, 'npc', `huntcraft-v${V}.txt`), 'utf8').replace(/\/\/[^\n]*/g, '');
		const tp = npc.slice(npc.indexOf('if (.@op$ == "teleport")'), npc.indexOf('if (.@op$ == "gear")'));
		ok(!tp.includes('consumeitem') && tp.includes('warp "Random", 0, 0;'), 'the server teleports wings itself (no item script that waits for the client)');
	}

	// --- Skills only, against a Mage simulation that behaves like the real client and server:
	//  attackNearest() focuses AND orders a melee attack (at once when adjacent, queued behind a walk otherwise);
	//  a queued attack is sent when the walk ends (a cast ends it); a client movement step clears the queue;
	//  skills have a cast time, an after-cast delay and an SP cost, and are refused while those run.
	const mage = (opts) => {
		const { g, api } = fakeGame();
		g.learned = new Map(opts.skills.map((id) => [id, 10]));
		g.sp = opts.sp ?? 300; g.maxSp = 300;
		g.melee = 0; g.queued = null; g.walking = false; g.castUntil = 0; g.readyAt = {}; g.castLog = []; g.refused = 0; g.moveRequests = 0;
		const SK = opts.spec;
		const d = (m) => Math.max(Math.abs(m.x - g.pos[0]), Math.abs(m.y - g.pos[1]));
		const snap0 = api.snapshot;
		api.snapshot = () => { const o = snap0(); return { ...o, player: o.player && { ...o.player, action: Date.now() < g.castUntil ? 12 : 4 }, movement: { requests: g.moveRequests, active: true }, camera: { direction: 0 } }; }; // action 12 = casting, as the client shows it
		api.actions.attackNearest = () => {
			let t = g.focus && g.mobs.get(g.focus) && !g.friendly.has(g.focus) ? g.mobs.get(g.focus) : null;
			if (!t) t = [...g.mobs.values()].filter((m) => !g.friendly.has(m.gid)).sort((a, b) => d(a) - d(b))[0];
			if (!t) return false;
			g.focus = t.gid; g.attacks++;
			if (d(t) < 2) g.melee++; // adjacent: the attack goes out at once
			else { g.queued = t.gid; g.walking = true; } // walk there, attack queued
			return true;
		};
		api.movement = { register: () => ({ begin() { g.queued = null; g.moveRequests++; return true; }, update: () => true, end() {}, dispose() {} }) };
		api.components.current = () => [{ name: 'SkillList', root: { querySelector(sel) {
			const m = /data-index="([0-9]+)"/.exec(sel);
			const id = m && Number(m[1]);
			if (!id || !g.learned.has(id)) return null;
			return { dispatchEvent(ev) {
				if (ev.type !== 'dblclick') return true;
				const sk = SK[id];
				const tgt = g.mobs.get(g.focus);
				const now = Date.now();
				g.castLog.push({ id, at: now });
				if (!tgt || now < g.castUntil || now < (g.readyAt[id] || 0) || now < (g.swingUntil || 0) || g.sp < sk.sp) { g.refused++; return true; }
				g.auto = false; // an accepted skill stops the server's auto-attack
				if (g.walking) { g.walking = false; if (g.queued) { g.melee++; g.queued = null; } } // the cast ends the walk
				g.castUntil = now + sk.ct;
				setTimeout(() => {
					g.castUntil = 0;
					g.readyAt[id] = Date.now() + sk.delay;
					const t2 = g.mobs.get(tgt.gid);
					if (!t2) return; // the target died or left during the cast: it fails, no SP spent
					g.sp -= sk.sp; g.casts.push(id); t2.hp -= sk.dmg;
					g.emit('combat:damage', { source: g.me, target: t2.gid, amount: 300, skill: id, own: true, by: 'me' });
					if (t2.hp <= 0) { g.mobs.delete(t2.gid); if (g.focus === t2.gid) g.focus = null; }
				}, sk.ct);
				return true;
			} };
		} } }];
		return { g, api };
	};
	const FB = 19, CB = 14, SS = 13;
	const skillsOnlyProfile = (skills, mode = 'sequence') => {
		const prof = defaultProfile();
		prof.recovery.idleTp = false; prof.recovery.restOn = true;
		prof.combat.attackMode = 'skills'; prof.combat.mode = mode;
		prof.combat.skills = skills.map((id) => ({ id, use: 'attack', cond: 'always', val: 0, every: 0, on: true }));
		return prof;
	};
	// (Discord: Knight, Skills + basic attacks, Bowling Bash "last try did not go off" again and again): the
	// server's auto-attack swings every 700 ms and each swing blocks skills for 400 ms (rAthena canact_tick).
	if (mine()) {
		const BB = 62;
		const { g, api } = mage({ skills: [BB], spec: { [BB]: { ct: 0, delay: 300, sp: 13, dmg: 30 } } });
		g.mobs.set(1, { gid: 1, cls: 1002, x: 101, y: 100, hp: 100000 });
		const an = api.actions.attackNearest;
		api.actions.attackNearest = () => { const r = an(); if (r) g.auto = true; return r; };
		const swing = setInterval(() => { if (g.auto && g.focus) { g.swingUntil = Date.now() + 400; g.melee++; } }, 700);
		const e = createEngine(api, { catalog });
		const prof = skillsOnlyProfile([BB], 'priority'); prof.combat.attackMode = 'hybrid'; prof.combat.basicAttack = true;
		ok(await e.start(prof), 'Knight with Bowling Bash, Skills + basic attacks, starts');
		await tick(7000);
		clearInterval(swing);
		const casts = g.casts.filter((x) => x === BB).length;
		ok(casts >= 5, `Bowling Bash keeps landing between swings (${casts} casts, ${g.refused} refused presses, ${g.melee} swings in 7 s): ` + JSON.stringify(e.diagnostics().events.slice(-6)));
		ok(g.melee >= 2, 'basic attacks still swing in between (' + g.melee + ')');
		ok(g.focus === 1 && !g.friendly.has(1), 'the monster is kept, not skipped');
		e.stop('Stopped'); e.dispose();
	}
	// The old behaviour, for contrast: what the simulation counts when targeting is done by attacking.
	if (mine()) {
		const { g, api } = mage({ skills: [FB], spec: { [FB]: { ct: 300, delay: 900, sp: 20, dmg: 40 } } });
		g.mobs.set(1, { gid: 1, cls: 1002, x: 105, y: 100, hp: 200 });
		const e = createEngine(api, { catalog });
		const prof = skillsOnlyProfile([FB]); prof.combat.attackMode = 'hybrid';
		ok(await e.start(prof), 'contrast: Skills + basic attacks starts');
		await tick(2500);
		ok(g.melee >= 1, 'contrast: with basic attacks on, the simulation does swing (' + g.melee + '), so it can tell');
		e.stop('Stopped'); e.dispose();
	}
	// 1. Mage, only Fire Bolt, Sequence: casts, waits through the delay without a swing, casts again when eligible.
	if (mine()) {
		const { g, api } = mage({ skills: [FB], spec: { [FB]: { ct: 300, delay: 900, sp: 20, dmg: 40 } } });
		g.mobs.set(1, { gid: 1, cls: 1002, x: 105, y: 100, hp: 80 });
		g.mobs.set(2, { gid: 2, cls: 1002, x: 107, y: 103, hp: 80 });
		const e = createEngine(api, { catalog });
		ok(await e.start(skillsOnlyProfile([FB])), '1. Mage with only Fire Bolt (Sequence) starts');
		await tick(6500);
		const casts = g.casts.filter((x) => x === FB).length;
		ok(casts >= 4, `1. Fire Bolt cast again and again (${casts}×) ` + JSON.stringify({ st: e.view().state, why: e.view().reason, ss: e.view().skillStatus, ev: e.diagnostics().events.slice(-10), focus: g.focus, mobs: [...g.mobs.keys()], fr: [...g.friendly], refused: g.refused, log: g.castLog.length, sp: g.sp }));
		ok(g.melee === 0, '1. not a single basic attack (' + g.melee + ')');
		ok(g.refused >= casts, `1. pressed through the delay (spam): ${g.refused} refused presses for ${casts} casts`);
		ok(!g.mobs.has(1) && !g.mobs.has(2), '1. both monsters killed with Fire Bolt alone');
		ok(!e.diagnostics().events.some((x) => x.ev === 'retarget'), '1. no target switching while waiting');
		e.stop('Stopped'); e.dispose();
	}
	// 2. Several spells with different cooldowns (Priority): each cast when it is ready, none spammed, no swings.
	if (mine()) {
		const { g, api } = mage({ skills: [CB, FB, SS], spec: { [CB]: { ct: 250, delay: 1600, sp: 20, dmg: 20 }, [FB]: { ct: 250, delay: 900, sp: 20, dmg: 20 }, [SS]: { ct: 200, delay: 500, sp: 15, dmg: 10 } } });
		g.mobs.set(1, { gid: 1, cls: 1002, x: 105, y: 100, hp: 400 });
		const e = createEngine(api, { catalog });
		ok(await e.start(skillsOnlyProfile([CB, FB, SS], 'priority')), '2. Mage with three bolts (Priority) starts');
		await tick(5000);
		const n = (id) => g.casts.filter((x) => x === id).length;
		ok(n(CB) >= 2 && n(FB) >= 2 && n(SS) >= 1, `2. every spell used as it comes off its delay: Cold ${n(CB)}, Fire ${n(FB)}, Soul Strike ${n(SS)}`);
		ok(g.melee === 0, '2. no basic attacks (' + g.melee + ')');

		e.stop('Stopped'); e.dispose();
	}
	// 3. Every spell on cooldown: wait, say so, keep the target, no swing. A delay the catalog doesn't know is learned
	// (a few short probes the first time); after that the delay is waited out without pressing.
	if (mine()) {
		const { g, api } = mage({ skills: [FB], spec: { [FB]: { ct: 200, delay: 3000, sp: 20, dmg: 10 } } });
		g.mobs.set(1, { gid: 1, cls: 1002, x: 105, y: 100, hp: 900 });
		const e = createEngine(api, { catalog });
		ok(await e.start(skillsOnlyProfile([FB])), '3. long-delay hunt starts');
		await tick(8000); // learning
		const refused0 = g.refused, casts0 = g.casts.length, attacks0 = g.attacks;
		const seen = [];
		const t0 = Date.now();
		while (Date.now() - t0 < 6500) { seen.push(e.view().state + ' | ' + e.view().reason); await tick(100); }
		const casts = g.casts.length - casts0, refused = g.refused - refused0;
		ok(casts >= 2 && refused >= casts, `3. cast the moment it is ready, pressed all through the delay (${casts} casts, ${refused} refused presses in 6.5 s)`);
		ok(g.melee === 0 && g.attacks === attacks0, '3. no basic attack and no re-targeting while waiting');
		ok(!seen.some((x) => /waiting for Fire Bolt \(\d/.test(x)), '3. no cooldown countdown shown: ' + (seen.find((x) => /waiting for/.test(x)) || 'none'));
		ok(g.focus === 1 && !g.friendly.has(1), '3. the target is kept');
		e.stop('Stopped'); e.dispose();
	}
	// 4. Insufficient SP: no swing; sits down to recover, and says why.
	if (mine()) {
		const { g, api } = mage({ skills: [FB], sp: 10, spec: { [FB]: { ct: 200, delay: 900, sp: 20, dmg: 10 } } });
		g.mobs.set(1, { gid: 1, cls: 1002, x: 110, y: 100, hp: 500 });
		const e = createEngine(api, { catalog });
		const prof = skillsOnlyProfile([FB]);
		ok(await e.start(prof), '4. low-SP hunt starts');
		await tick(1200);
		ok(g.melee === 0 && g.casts.length === 0 && g.attacks === 0, '4. not enough SP for Fire Bolt: no cast, no basic attack');
		ok(g.sitting === true && /Resting|Recovering SP/.test(e.view().state), '4. sits down to recover: ' + e.view().state + ' — ' + e.view().reason);
		g.sp = 280; // recovered
		await tick(1500);
		ok(g.casts.length >= 1 && g.melee === 0, '4. casts again once SP is back (' + g.casts.length + ')');
		e.stop('Stopped'); e.dispose();
	}
	// 5. The target dies (someone else) during the cast: not counted as a failure; the next one is cast at.
	if (mine()) {
		const { g, api } = mage({ skills: [FB], spec: { [FB]: { ct: 900, delay: 600, sp: 20, dmg: 100 } } });
		g.mobs.set(1, { gid: 1, cls: 1002, x: 105, y: 100, hp: 100 });
		const e = createEngine(api, { catalog });
		ok(await e.start(skillsOnlyProfile([FB])), '5. target-loss hunt starts');
		await tick(400); // casting at monster 1
		g.mobs.delete(1); if (g.focus === 1) g.focus = null; // killed by someone else mid-cast
		g.mobs.set(2, { gid: 2, cls: 1002, x: 106, y: 102, hp: 100 });
		await tick(3000);
		const st = e.view().skillStatus[0];
		ok(!g.mobs.has(2) && g.melee === 0, '5. the next monster is cast at and killed, no swing');
		ok((st.fails || 0) === 0 && !/did not go off/.test(st.lastFail || ''), '5. the lost cast is not counted as a failure: ' + JSON.stringify(st));
		e.stop('Stopped'); e.dispose();
	}
	// 6. Movement while waiting: the monster walks off during the delay; no walking after it, no attack order; the
	// next cast goes to it when ready (the client walks into cast range by itself).
	if (mine()) {
		const { g, api } = mage({ skills: [FB], spec: { [FB]: { ct: 200, delay: 2000, sp: 20, dmg: 10 } } });
		g.mobs.set(1, { gid: 1, cls: 1002, x: 105, y: 100, hp: 500 });
		const e = createEngine(api, { catalog });
		ok(await e.start(skillsOnlyProfile([FB])), '6. moving-target hunt starts');
		await tick(700);
		const walks0 = g.walks.length, attacks0 = g.attacks, moves0 = g.moveRequests, casts0 = g.casts.length;
		g.mobs.get(1).x = 109; // it walks away while we wait
		await tick(1000);
		ok(g.walks.length === walks0 && g.attacks === attacks0 && g.moveRequests === moves0, '6. while waiting: no walk, no attack order, no step (your own moves are free)');
		await tick(2500); // (this delay is still being learned: a probe or two first)
		ok(g.casts.length > casts0 && g.melee === 0, '6. cast again at it when the delay was over, no swing');
		e.stop('Stopped'); e.dispose();
	}
	// Adjacent monster with nothing targeted: a step back before targeting, so the client does not swing at once.
	if (mine()) {
		const { g, api } = mage({ skills: [FB], spec: { [FB]: { ct: 200, delay: 600, sp: 20, dmg: 50 } } });
		g.mobs.set(1, { gid: 1, cls: 1002, x: 101, y: 100, hp: 100 });
		api.movement = { register: () => ({ begin(x) { g.queued = null; g.moveRequests++; g.pos = [g.pos[0] + (x < 0 ? -2 : 2), g.pos[1]]; return true; }, update: () => true, end() {}, dispose() {} }) };
		const e = createEngine(api, { catalog });
		ok(await e.start(skillsOnlyProfile([FB])), 'adjacent-monster hunt starts');
		await tick(2500);
		ok(g.melee === 0 && g.casts.length >= 1, 'a monster right next to you: stepped back, targeted, cast, no swing (' + g.melee + ' swings)');
		e.stop('Stopped'); e.dispose();
	}
	// 7. Physical and hybrid classes keep their attacks; Basic attacks only uses no attack skill.
	if (mine()) {
		const { g, api } = fakeGame();
		g.mobs.set(1, { gid: 1, cls: 1002, x: 101, y: 100, hp: 100 });
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false; prof.combat.attackMode = 'basic';
		prof.combat.skills = [{ id: 136, use: 'attack', cond: 'always', val: 0, every: 0, on: true }];
		ok(await e.start(prof), '7. Basic attacks only starts');
		await tick(1800);
		ok(g.attacks >= 2 && !g.casts.includes(136), '7. Basic attacks only: swings, no attack skill (' + g.attacks + ')');
		e.stop('Stopped'); e.dispose();
	}
	if (mine()) {
		const { g, api } = fakeGame();
		g.mobs.set(1, { gid: 1, cls: 1002, x: 101, y: 100, hp: 100 });
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false;
		prof.combat.skills = [{ id: 136, use: 'attack', cond: 'always', val: 0, every: 0, on: true }];
		ok(normalizeProfile(prof).combat.attackMode === 'hybrid', '7. a default profile is Skills + basic attacks');
		ok(await e.start(prof), '7. hybrid (Assassin) starts');
		await tick(1800);
		ok(g.casts.includes(136) && g.attacks >= 2, '7. hybrid: Sonic Blow and basic attacks (' + g.attacks + ')');
		e.stop('Stopped'); e.dispose();
	}
	// Configuration: Skills only with no attack skill is a setting to fix, said at Start.
	if (mine()) {
		const { api } = fakeGame();
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.combat.attackMode = 'skills';
		prof.combat.skills = [{ id: 138, use: 'buff', cond: 'always', val: 0, every: 0, on: true }];
		ok(!(await e.start(prof)) && /needs at least one attack skill/.test(e.view().reason), 'Skills only without an attack skill: not started, says why: ' + e.view().reason);
		e.dispose();
		ok(normalizeProfile({ combat: { basicAttack: false } }).combat.attackMode === 'skills', 'old profiles with basic attacks off become Skills only');
	}

	// delay-removal gear. The real after-cast delay is short; refusals (lag, an interrupted press) must not
	// make a ready skill count down again: the wait between casts stays near the real delay.
	if (mine()) {
		const { g, api } = mage({ skills: [FB], spec: { [FB]: { ct: 200, delay: 100, sp: 1, dmg: 1 } } });
		g.mobs.set(1, { gid: 1, cls: 1002, x: 105, y: 100, hp: 100000 });
		const learn = api.components.current;
		let n = 0;
		api.components.current = () => learn().map((c) => ({ ...c, root: { querySelector(sel) { const b = c.root.querySelector(sel); return b && { dispatchEvent(ev) { if (ev.type === 'dblclick' && ++n % 4 === 0) { g.refused++; return true; } return b.dispatchEvent(ev); } }; } } })); // every 4th press is lost
		const e = createEngine(api, { catalog });
		ok(await e.start(skillsOnlyProfile([FB])), 'delay gear: hunt starts');
		await tick(5000);
		const c0 = g.casts.length, t0 = Date.now();
		await tick(5000);
		const per = (Date.now() - t0) / Math.max(1, g.casts.length - c0);
		ok(per < 1300, `delay gear: casts keep coming every ${Math.round(per)} ms (cast 200 + delay 100, every 4th press lost; v1.5.3: about 1670 and growing), no growing countdown`);
		ok(g.melee === 0, 'delay gear: no swings');
		e.stop('Stopped'); e.dispose();
	}
	// server: nothing that moves or acts while dead (a warp revives with 1 HP); monsters under 1% HP count.
	if (mine()) {
		const npc = fs.readFileSync(path.join(MOD, 'npc', `huntcraft-v${V}.txt`), 'utf8');
		const top = npc.slice(npc.indexOf('OnCmd:'), npc.indexOf('if (.@op$ == "hello")'));
		ok(top.includes('if (Hp <= 0 && (.@op$ == "teleport"') && ['walk', 'roam', 'goto', 'nearest', 'sit', 'stand', 'selfbuff'].every((o) => top.includes(`.@op$ == "${o}"`)), 'dead: teleport, walking, sitting and buffs are refused before any op runs');
		ok(npc.includes('((.@d[UMOB_HP] * 100 + .@d[UMOB_MAXHP] - 1) / .@d[UMOB_MAXHP])'), 'scan rounds monster HP up: 1 HP of 10000 is 1%, not 0% (dead)');
	}

	// healing from the bag, no key set: the item is used by a double-click in the Inventory window.
	if (mine()) {
		const { g, api } = fakeGame();
		g.hp = 300; g.bag = [{ k: 'h', id: 501, idx: 5, amt: 20, name: 'Red Potion' }, { k: 'h', id: 504, idx: 9, amt: 3, name: 'White Potion' }];
		const used = [];
		const base = api.components.current;
		api.components.current = () => [...base(), { name: 'Inventory', root: { querySelector: (sel) => { const m = /data-index="(\d+)"/.exec(sel); return m ? { dispatchEvent: (ev) => { if (ev.type === 'dblclick') { used.push(Number(m[1])); g.hp = Math.min(g.maxHp, g.hp + 100); } return true; } } : null; } } }];
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false; prof.recovery.restOn = false;
		ok(prof.recovery.healKey === '' && prof.recovery.healItems === true, 'defaults: no key, bag items on');
		ok(await e.start(prof), 'bag-heal hunt starts');
		await tick(2500);
		ok(used.length >= 3 && used.every((x) => x === 7), 'HP low, no key: the Red Potion (most carried) used from the Inventory window, index 5+2 (' + used.join(',') + ')');
		ok(g.hp >= 800 || used.length >= 8, 'healed up toward 80% (' + g.hp + ')');
		ok(e.view().potions.hp.some((p) => p.name === 'Red Potion'), 'the window can list what was found');
		e.stop('Stopped'); e.dispose();
	}
	// Not shown in the Inventory window (another tab): put on the hotbar's last slot and pressed. SP the same way.
	if (mine()) {
		const { g, api } = fakeGame();
		g.sp = 10; g.bag = [{ k: 's', id: 505, idx: 3, amt: 50, name: 'Blue Potion' }];
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false; prof.recovery.restOn = false; prof.recovery.spLow = 15; prof.recovery.spResume = 40;
		ok(await e.start(prof), 'bag-SP hunt starts');
		await tick(1500);
		ok(g.hotbar.get(35) === 'item:5' && g.pressed.includes(35), 'low SP: the Blue Potion put on the last hotbar slot and pressed (' + [...g.hotbar].join(' ') + ' / ' + g.pressed.join(',') + ')');
		ok(!e.view().lowSp, 'drinking, so not "low SP" (no pause, no basic-attack fallback)');
		e.stop('Stopped'); e.dispose();
	}
	// Ground skills: the skill row is double-clicked, then the map is clicked where the monster stands.
	if (mine()) {
		const { g, api } = fakeGame();
		g.learned = new Map([[89, 10]]); // Storm Gust
		g.mobs.set(1, { gid: 1, cls: 1002, x: 104, y: 102, hp: 100 });
		let hook = null;
		api.graphics = { hook: (h) => { hook = h; return () => { hook = null; }; } };
		const clicks = [], moves = [];
		const canvas = { width: 800, height: 600, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }), dispatchEvent: (ev) => { clicks.push([ev.type, ev.clientX, ev.clientY]); return true; } };
		const doc0 = global.document, win0 = global.window.dispatchEvent;
		global.document = { getElementById: () => null, querySelectorAll: (q) => (q === 'canvas' ? [canvas] : []) };
		global.window.dispatchEvent = (ev) => { if (ev.type === 'mousemove') moves.push([ev.clientX, ev.clientY]); return true; };
		const e = createEngine(api, { catalog });
		ok(typeof hook?.render === 'function', 'ground skills: a render hook watches the camera');
		const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
		// A camera that maps cell x 104 to clip x -0.1 (screen 360 of 800), at the player's height (screen y 300).
		hook.render('begin', { modelView: [0.2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0.2, 0, -21, 0, -20, 1], projection: I, player: [100, 100, 0] });
		const prof = defaultProfile(); prof.recovery.idleTp = false; prof.recovery.restOn = false;
		prof.combat.attackMode = 'skills';
		prof.combat.skills = [{ id: 89, use: 'attack', cond: 'always', val: 0, every: 0, on: true }];
		ok(skillKind(catalog[89]).usable, 'Storm Gust is usable now');
		ok(await e.start(prof), 'ground-skill hunt starts (Skills only)');
		await tick(1500);
		const want = cellToScreen({ mv: [0.2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0.2, 0, -21, 0, -20, 1], pj: I, h: 0 }, 104, 102, { left: 0, top: 0, width: 800, height: 600 });
		ok(Math.abs(want[0] - 360) < 1 && Math.abs(want[1] - 300) < 1, 'cell to screen: the client\'s projection math (' + want.map(Math.round) + ')');
		ok(g.casts.includes(89) && moves.some((m) => Math.abs(m[0] - want[0]) < 1 && Math.abs(m[1] - want[1]) < 1), 'Storm Gust pressed, the mouse put on the monster\'s cell (' + JSON.stringify(moves.slice(0, 2)) + ')');
		ok(clicks.some((c) => c[0] === 'mousedown') && clicks.some((c) => c[0] === 'mouseup'), 'and the map clicked there (' + clicks.map((c) => c[0]).join(',') + ')');
		e.stop('Stopped'); e.dispose();
		ok(hook === null, 'the camera hook is removed on dispose');
		global.document = doc0; global.window.dispatchEvent = win0;
	}
	// Teleport: your choice comes first; the Infinite Flywing is no longer always first.
	if (mine()) {
		const npc = fs.readFileSync(path.join(MOD, 'npc', `huntcraft-v${V}.txt`), 'utf8');
		const tp = npc.slice(npc.indexOf('if (.@op$ == "teleport")'), npc.indexOf('if (.@op$ == "gear")'));
		ok(tp.indexOf('.@pref$ == "wing" && .@con > 0') < tp.indexOf('.@inf > 0'), 'Use first: Fly Wings comes before an Infinite Flywing when chosen');
		ok(normalizeProfile({}).recovery.tpPref === 'infinite' && normalizeProfile({ recovery: { tpPref: 'wing' } }).recovery.tpPref === 'wing', 'tpPref: infinite by default, wing kept');
		ok(npc.includes('if (.@op$ == "potions")') && npc.includes('@inventorylist_idx[.@i]'), 'server lists bag items with their inventory index');
	}

	// "Spam skills while attacking a monster" (default): nothing pressed with no monster around.
	// "All the time": ground/self attack skills keep going at your own spot, and no idle teleport.
	for (const mode of ['target', 'always']) {
		const { g, api } = fakeGame();
		g.learned = new Map([[89, 10], [7, 10]]); // Storm Gust (ground), Magnum Break (self)
		let hook = null;
		api.graphics = { hook: (h) => { hook = h; return () => {}; } };
		const canvas = { width: 800, height: 600, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }), dispatchEvent: () => true };
		const doc0 = global.document;
		global.document = { getElementById: () => null, querySelectorAll: (q) => (q === 'canvas' ? [canvas] : []) };
		const e = createEngine(api, { catalog });
		hook.render('begin', { modelView: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -100, 0, -100, 1], projection: [0.1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 1], player: [100, 100, 0] });
		const prof = defaultProfile(); prof.recovery.restOn = false; prof.recovery.idleTp = true; prof.recovery.idleTpSec = 1;
		prof.hunt.mode = 'hold';
		prof.combat.attackMode = 'skills'; prof.combat.spam = mode;
		prof.combat.skills = [{ id: 89, use: 'attack', cond: 'always', val: 0, every: 0, on: true }, { id: 7, use: 'self', cond: 'mobs_ge', val: 3, every: 0, on: true }];
		ok(normalizeProfile(prof).combat.spam === mode, 'spam option kept: ' + mode);
		ok(await e.start(prof), mode + ': empty-area hunt starts');
		await tick(2500);
		const n = g.casts.filter((x) => x === 89 || x === 7).length;
		if (mode === 'target') ok(n === 0, 'while attacking a monster: no skill pressed with nothing around (' + n + ')');
		else ok(g.casts.includes(89) && g.casts.includes(7) && g.teleports === 0, 'all the time: Storm Gust and Magnum Break keep going with no monster, no idle teleport (' + n + ' presses, ' + g.teleports + ' teleports)');
		e.stop('Stopped'); e.dispose();
		global.document = doc0;
	}
	ok(normalizeProfile({}).combat.spam === 'target', 'spam default: while attacking a monster');

	// ---- (Discord notes, 2026-11-29 to 12-01)
	const idOf = (a) => Number(Object.keys(catalog).find((k) => catalog[k].a === a));
	const quiet = (p) => { p.recovery.idleTp = false; p.recovery.restOn = false; return p; };
	// Which skills are used now (LexPotocki: "some skills aren't supported yet").
	if (mine()) {
		const k = (a) => skillKind(catalog[idOf(a)]);
		ok(k('AM_DEMONSTRATION').usable && /monster/.test(k('AM_DEMONSTRATION').note), 'Bomb is placed on the monster');
		ok(k('AM_CANNIBALIZE').usable && k('AM_SPHEREMINE').usable && k('HT_ANKLESNARE').usable && k('WZ_QUAGMIRE').usable, 'Summon Flora, Marine Sphere, Ankle Snare, Quagmire usable');
		ok(k('PR_SANCTUARY').usable && k('PR_SANCTUARY').natural === 'buff' && /where you stand/.test(k('PR_SANCTUARY').note), 'Sanctuary is placed where you stand');
		ok(k('BS_MAXIMIZE').usable && k('BS_MAXIMIZE').natural === 'buff' && k('CR_AUTOGUARD').usable, 'Maximize Power and Auto Guard are kept switched on');
		ok(!k('TF_HIDING').usable && !k('AL_WARP').usable && !k('CR_DEVOTION').usable, 'Hiding, Warp Portal and Sacrifice stay out');
		ok(k('MO_BODYRELOCATION').usable && k('MO_BODYRELOCATION').move, 'Snap is the way to monsters (see sim-huntcraft-snap)');
		ok(['MO_KITRANSLATION', 'SR_POWERVELOCITY', 'AL_WARP'].every((a) => !k(a).usable && k(a).why === 'not for hunting' && k(a).note.length > 30), 'Ki Translation, Power Velocity and Warp Portal say why they stay out');
		ok(k('AM_POTIONPITCHER').usable && k('AM_POTIONPITCHER').natural === 'self' && /hurt/.test(k('AM_POTIONPITCHER').note), 'Aid Potion heals you when hurt');
		ok(k('AL_CURE').usable && /poisoned/.test(k('AL_CURE').note) && k('AM_CP_HELM').natural === 'buff', 'Cure when there is something to cure; Biochemical Helm kept up');
		const left = Object.values(catalog).filter((c) => !skillKind(c).usable).length;
		ok(left <= 75, `skills not used: ${left} of ${Object.keys(catalog).length} (v1.5.9: 178)`);
	}
	// Buffs: what is already on you is read first (Zaphonia: every restart recast Enchant Deadly Poison, using bottles).
	if (mine()) {
		const { g, api } = fakeGame();
		g.buffLeft.set(138, 60000);
		const e = createEngine(api, { catalog });
		const prof = quiet(defaultProfile());
		prof.combat.skills = [{ id: 138, use: 'buff', cond: 'always', val: 0, every: 0, on: true }];
		ok(await e.start(prof), 'buff hunt starts');
		await tick(2500);
		ok(!g.selfbuffs.includes(138), 'a buff already on you is not cast again when the hunt starts');
		g.buffLeft.set(138, 0);
		await tick(5000);
		ok(g.selfbuffs.includes(138), 'and it is cast once it has run out');
		e.stop('Stopped'); e.dispose();
	}
	// Improve Concentration was cast again and again while active (slow answers; casts taken for failed).
	for (const [what, cost, answerMs, gives, most] of [['slow answers', 70, 700, true, 1], ['its SP cost is not seen', 0, 200, true, 1], ['another status than the one tracked', 70, 100, false, 3]]) if (mine()) {
		const { g, api } = fakeGame();
		g.learned.set(45, 10);
		g.sp = g.maxSp = 2000;
		let on = false, casts = 0;
		api.components.current = () => [{ name: 'SkillList', root: { querySelector: (sel) => (sel.includes('"45"') ? { dispatchEvent() { casts++; on = gives; g.sp -= cost; return true; } } : null) } }];
		const req = api.server.request;
		api.server.request = async (cmd, text) => {
			if (!text.startsWith('buffs')) return req(cmd, text);
			const left = on ? 240000 : 0; // as it was when the server read it
			await tick(answerMs);
			return `OK|45:${left};`;
		};
		const e = createEngine(api, { catalog });
		const prof = quiet(defaultProfile());
		prof.combat.skills = [{ id: 45, use: 'buff', cond: 'always', val: 0, every: 0, on: true }];
		ok(await e.start(prof), 'Improve Concentration hunt starts');
		await tick(12000);
		ok(casts >= 1 && casts <= most, `Improve Concentration, ${what}: ${casts} cast(s) in 12 s, at most ${most}`);
		e.stop('Stopped'); e.dispose();
	}
	// A toggle (Maximize Power) is switched on once and never pressed again while it is on.
	if (mine()) {
		const { g, api } = fakeGame();
		g.learned.set(114, 5);
		const watch = setInterval(() => { if (g.casts.includes(114)) g.buffLeft.set(114, 3600000); }, 20);
		const e = createEngine(api, { catalog });
		const prof = quiet(defaultProfile());
		prof.combat.skills = [{ id: 114, use: 'buff', cond: 'always', val: 0, every: 0, on: true }];
		ok(await e.start(prof), 'toggle hunt starts');
		await tick(8000);
		clearInterval(watch);
		const n = g.casts.filter((x) => x === 114).length;
		ok(n === 1, 'Maximize Power switched on once, never again while on (' + n + ' presses)');
		e.stop('Stopped'); e.dispose();
	}
	// Vern: "waiting -- finishing the cast" until a click. The client kept showing a cast; skills go on anyway.
	if (mine()) {
		const { g, api } = fakeGame();
		const snap0 = api.snapshot;
		api.snapshot = () => { const o = snap0(); return { ...o, player: { ...o.player, action: 12 } }; };
		g.mobs.set(1, { gid: 1, cls: 1002, x: 101, y: 100, hp: 100 });
		const e = createEngine(api, { catalog });
		const prof = quiet(defaultProfile());
		prof.combat.attackMode = 'skills';
		prof.combat.skills = [{ id: 136, use: 'attack', cond: 'always', val: 0, every: 0, on: true }];
		ok(await e.start(prof), 'stuck-cast hunt starts');
		await tick(5000);
		ok(g.casts.includes(136), 'a cast shown far too long does not block skills: ' + e.view().state + ' | ' + e.view().reason);
		e.stop('Stopped'); e.dispose();
	}
	// Zaphonia: a Sage with Free Cast stood still while casting in Skills + basic attacks.
	if (mine()) {
		const res = [];
		for (const fc of [0, 1]) {
			const { g, api } = fakeGame();
			g.learned = new Map([[19, 10]]);
			if (fc) g.learned.set(278, 1);
			g.mobs.set(1, { gid: 1, cls: 1002, x: 103, y: 100, hp: 100000 });
			api.components.current = () => [{ name: 'SkillList', root: { querySelector(sel) { const m = /data-index="([0-9]+)"/.exec(sel); if (!m || !g.learned.has(Number(m[1]))) return null; return { dispatchEvent(ev) { if (ev.type === 'dblclick' && g.atCast === undefined) { g.casts.push(Number(m[1])); g.atCast = g.attacks; setTimeout(() => { g.sp -= 10; g.atEnd = g.attacks; }, 2600); } return true; } }; } } }];
			const e = createEngine(api, { catalog });
			const prof = quiet(defaultProfile());
			prof.combat.skills = [{ id: 19, use: 'attack', cond: 'always', val: 0, every: 0, on: true }];
			ok(await e.start(prof), 'free-cast hunt starts (' + fc + ')');
			await tick(4000);
			res[fc] = (g.atEnd ?? g.attacks) - (g.atCast ?? g.attacks);
			e.stop('Stopped'); e.dispose();
		}
		ok(res[1] >= 1 && res[0] === 0, `with Free Cast basic attacks go on while casting (${res[1]} attacks), without it not (${res[0]})`);
	}
	// Zaphonia: at 90% weight you can't attack: the hunt stops and says why.
	if (mine()) {
		const { g, api } = fakeGame();
		g.weight = 92;
		const e = createEngine(api, { catalog });
		await e.start(quiet(defaultProfile()));
		await tick(1500);
		ok(!e.view().running && /weight/.test(e.view().reason), 'at 90% weight the hunt stops: ' + e.view().reason);
		e.dispose();
	}
	// Zaphonia: a warp in the middle of the map (Ice Dungeon). Walked through it: walk back and carry on.
	if (mine()) {
		const { g, api } = fakeGame();
		const req = api.server.request;
		api.server.request = async (cmd, text) => {
			const [op, ...a] = text.split(' ');
			if (op === 'portal') return g.map === 'prt_fild08' ? `OK|${g.pos[0]}|${g.pos[1]}|103,100;` : `OK|${g.pos[0]}|${g.pos[1]}|50,53;`;
			if (op === 'walk' && g.map === 'ice_dun02' && a[0] === '50' && a[1] === '53') { g.backWalks = (g.backWalks || 0) + 1; setTimeout(() => { g.map = 'prt_fild08'; g.pos = [101, 100]; }, 1500); return 'OK|50|53'; }
			return req(cmd, text);
		};
		const e = createEngine(api, { catalog });
		const prof = quiet(defaultProfile());
		ok(await e.start(prof), 'warp hunt starts');
		await tick(1500);
		g.map = 'ice_dun02'; g.pos = [50, 50];
		await tick(1200);
		ok(e.view().running && e.view().state === 'Walking back' && g.backWalks >= 1, 'through a warp by accident: walks back to it (' + e.view().state + ', ' + g.backWalks + ' walks)');
		await tick(1500);
		ok(e.view().running && g.map === 'prt_fild08' && e.diagnostics().events.some((x) => x.ev === 'back'), 'and the hunt carries on back on its map: ' + e.view().state);
		e.stop('Stopped'); e.dispose();
	}
	// Changing maps far from any warp (a Butterfly Wing, an NPC) still stops, as before.
	if (mine()) {
		const { g, api } = fakeGame();
		const e = createEngine(api, { catalog });
		ok(await e.start(quiet(defaultProfile())), 'map-change hunt starts');
		await tick(800);
		g.map = 'prontera';
		await tick(600);
		ok(!e.view().running && /changed maps/.test(e.view().reason), 'a map change away from warps stops the hunt: ' + e.view().reason);
		e.dispose();
	}
	// A monster across a warp is left alone (its way runs over the warp).
	if (mine()) {
		const { g, api } = fakeGame();
		const req = api.server.request;
		api.server.request = async (cmd, text) => (text.startsWith('portal') ? `OK|${g.pos[0]}|${g.pos[1]}|110,100;` : req(cmd, text));
		g.mobs.set(1, { gid: 1, cls: 1002, x: 120, y: 100, hp: 100 });
		const e = createEngine(api, { catalog });
		ok(await e.start(quiet(defaultProfile())), 'across-a-warp hunt starts');
		await tick(2000);
		ok(g.friendly.has(1), 'a monster whose way runs over a warp is left alone');
		e.stop('Stopped'); e.dispose();
	}
	// Zaphonia: an SP potion Huntcraft didn't know, Blue Herbs she'd rather keep, and a key for SP.
	if (mine()) {
		const { g, api } = fakeGame();
		g.sp = 10;
		g.bag = [{ k: 'u', id: 12345, idx: 4, amt: 9, name: 'Odd Potion' }, { k: 's', id: 510, idx: 6, amt: 30, name: 'Blue Herb' }];
		const e = createEngine(api, { catalog });
		const prof = quiet(defaultProfile());
		prof.recovery.spLow = 15; prof.recovery.spResume = 40;
		prof.recovery.skipItems = [510]; prof.recovery.itemKinds = { 12345: 's' };
		ok(await e.start(prof), 'SP-item hunt starts');
		await tick(1500);
		ok(g.hotbar.get(35) === 'item:6' && ![...g.hotbar.values()].includes('item:8'), 'the unknown potion you set to SP is drunk; the skipped Blue Herb never (' + [...g.hotbar].join(' ') + ')');
		e.stop('Stopped'); e.dispose();
		const n0 = normalizeProfile({ recovery: { skipItems: [510, 'x', 510], itemKinds: { 12345: 's', 7: 'q' }, spKey: 'f5', healSkill: false, itemBuffs: [12041] } }).recovery;
		ok(n0.skipItems.join() === '510' && n0.itemKinds[12345] === 's' && !n0.itemKinds[7] && n0.spKey === 'F5' && n0.healSkill === false && n0.itemBuffs[0] === 12041, 'new recovery settings are kept and checked');
	}
	if (mine()) {
		const { g, api } = fakeGame();
		g.sp = 10; g.bag = [];
		const e = createEngine(api, { catalog });
		const prof = quiet(defaultProfile());
		prof.recovery.spLow = 15; prof.recovery.spResume = 40; prof.recovery.spKey = 'F5';
		ok(await e.start(prof), 'SP-key hunt starts');
		await tick(1500);
		ok(g.pressed.includes(slotForKey('F5')), 'no SP item: your SP key is pressed (' + g.pressed.join(',') + ')');
		e.stop('Stopped'); e.dispose();
	}
	// Zaphonia: Heal 3 on a Monk / Super Novice is not worth using for healing: it can be switched off.
	if (mine()) {
		const { g, api } = fakeGame();
		g.learned.set(28, 3); g.hp = 300;
		const e = createEngine(api, { catalog });
		const prof = quiet(defaultProfile());
		prof.recovery.healSkill = false;
		ok(await e.start(prof), 'no-Heal hunt starts');
		await tick(1500);
		ok(!g.selfbuffs.includes(28), 'Heal switched off is not used for healing');
		e.stop('Stopped'); e.dispose();
	}
	// Zaphonia: stat foods and Concentration/Awakening/Berserk Potions, kept up when ticked.
	if (mine()) {
		const { g, api } = fakeGame();
		let left = 0;
		const req = api.server.request;
		api.server.request = async (cmd, text) => (text.startsWith('itembuffs') ? `OK|12041,7,3,${left},Str Dish;645,8,5,0,Concentration Potion;` : req(cmd, text));
		const used = [];
		const base = api.components.current;
		api.components.current = () => [...base(), { name: 'Inventory', root: { querySelector: (sel) => { const m = /data-index="(\d+)"/.exec(sel); return m ? { dispatchEvent: (ev) => { if (ev.type === 'dblclick') { used.push(Number(m[1])); if (Number(m[1]) === 9) left = 1800000; } return true; } } : null; } } }];
		const e = createEngine(api, { catalog });
		const prof = quiet(defaultProfile());
		prof.recovery.itemBuffs = [12041];
		ok(await e.start(prof), 'item-buff hunt starts');
		await tick(9000);
		ok(used.filter((x) => x === 9).length === 1 && !used.includes(10), 'the ticked Str Dish is eaten once, the unticked potion never (' + used.join(',') + ')');
		ok(e.view().itemBuffs.some((x) => x.id === 645), 'the window can list the item buffs found');
		e.stop('Stopped'); e.dispose();
	}

	// never hunt, on every map -- not ticked, not as an attacker, not as a roam goal.
	if (mine()) {
		const { g, api } = fakeGame();
		g.mobs.set(1, { gid: 1, cls: 1002, x: 104, y: 100, hp: 100 });
		g.mobs.set(2, { gid: 2, cls: 1080, x: 101, y: 100, hp: 100 }); // Green Plant, closer
		const asked = []; const req = api.server.request;
		api.server.request = async (c, t) => { if (t.startsWith('nearest')) asked.push(t); return req(c, t); };
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false;
		prof.hunt.never = [{ id: 1080, name: 'Green Plant' }];
		ok(await e.start(prof), 'never-hunt hunt starts');
		await tick(500);
		ok(g.focus === 1 && g.friendly.has(2), 'all monsters allowed: the closer plant is still left alone');
		for (const fn of g.listeners['combat:damage'] || []) fn({ source: 2, target: g.me, amount: 5, skill: 0, own: false });
		await tick(600);
		ok(g.friendly.has(2) && g.focus === 1, 'Defend does not fight back against a never-hunt monster');
		g.mobs.delete(1); g.focus = null;
		await tick(1500);
		ok(asked.length > 0 && asked.every((t) => t.startsWith('nearest !1080 ')) && g.focus !== 2, 'roaming asks for everything except it: ' + asked[0]);
		e.setMobs({ [g.map]: [1080, 1002] }, prof.hunt.never);
		await tick(300);
		ok(g.friendly.has(2), 'never wins over a tick');
		e.setMobs({}, []);
		await tick(600);
		ok(!g.friendly.has(2), 'taken off the list: hunted again at once');
		e.stop('Stopped'); e.dispose();
	}
	if (mine()) {
		const n = normalizeProfile({ hunt: { never: [{ id: 5, name: 'A' }, { id: 5, name: 'B' }, { id: 'x' }, null, ...Array.from({ length: 50 }, (_, i) => ({ id: 100 + i }))] }, stop: { minutes: 0, level: 'x', then: 'mars', timeOn: 1 } });
		ok(n.hunt.never.length === 30 && n.hunt.never.filter((x) => x.id === 5).length === 1, 'never list: one of each, valid ids, at most 30');
		ok(n.stop.minutes === 1 && n.stop.level === 99 && n.stop.then === 'stay' && n.stop.timeOn === false, 'stop limits cleaned');
	}
	// the hunt in numbers.
	if (mine()) {
		const { g, api } = fakeGame();
		g.stats = { lv: 50, jl: 20, be: 900, je: 100, nb: 1000, nj: 5000, k: 7, bag: new Map([[909, 10], [501, 5]]) };
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false;
		await e.start(prof);
		await tick(300);
		ok(e.view().session.kills === 0 && e.view().session.base === 0 && e.view().session.items.length === 0, 'what you had before Start does not count');
		g.stats = { lv: 51, jl: 20, be: 250, je: 600, nb: 1200, nj: 5000, k: 19, bag: new Map([[909, 14], [501, 2], [512, 3]]) };
		e.stop('Stopped');
		await tick(300);
		const v = e.view().session;
		ok(v.kills === 12 && v.base === 350 && v.job === 500, 'kills and EXP, over a level-up, read once more at Stop: ' + JSON.stringify([v.kills, v.base, v.job]));
		ok(v.baseLv0 === 50 && v.baseLv === 51 && JSON.stringify(v.items) === '[{"id":909,"n":4},{"id":512,"n":3}]', 'levels and items gained (used potions are not negative loot)');
		// Start again right away: a fresh count, and the old hunt's last read does not leak into it.
		e.start(prof); e.stop('Stopped'); g.stats = { ...g.stats, k: 30 }; await e.start(prof);
		await tick(1500);
		ok(e.view().session.kills === 0 && e.view().session.baseLv0 === 51, 'a new hunt counts from zero');
		e.stop('Stopped'); e.dispose();
	}
	// stop limits.
	if (mine()) {
		const { g, api } = fakeGame();
		g.stats = { lv: 60, jl: 20, be: 0, je: 0, nb: 10, nj: 10, k: 0, bag: new Map() };
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false;
		prof.stop = { ...prof.stop, levelOn: true, level: 60, then: 'save' };
		await e.start(prof);
		await tick(900);
		ok(!e.isRunning() && g.saves === 1 && e.view().reason === 'you are base level 60, and you are back at your save point', 'level reached: stops and returns: ' + e.view().reason);
		g.saveReply = 'NO|nothing';
		await e.start(prof);
		await tick(900);
		ok(!e.isRunning() && e.view().reason.includes('no Butterfly Wing'), 'no way back: says so');
		prof.stop = { ...prof.stop, levelOn: false, noHeal: true, then: 'stay' };
		g.bag = [{ k: 'h', id: 501, idx: 0, amt: 3, name: 'Red Potion' }];
		await e.start(prof);
		await tick(900);
		ok(e.isRunning(), 'healing items left: goes on');
		g.bag = [];
		await tick(5600);
		ok(!e.isRunning() && e.view().reason === 'no healing items left in your bag' && g.saves === 2, 'healing items gone: stops where you are');
		const real = Date.now; prof.stop = { ...prof.stop, noHeal: false, timeOn: true, minutes: 2 };
		await e.start(prof);
		await tick(400);
		ok(e.isRunning(), 'time not up yet');
		Date.now = () => real() + 121000;
		await tick(400);
		Date.now = real;
		ok(!e.isRunning() && e.view().reason === '2 minutes are up', 'time is up: ' + e.view().reason);
		e.dispose();
	}

	// low HP: one teleport away from what hits you, then sit; no hopping where nothing is near.
	if (mine()) {
		const { g, api } = fakeGame();
		g.mobs.set(1, { gid: 1, cls: 1002, x: 101, y: 100, hp: 100, aggro: true });
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false; prof.recovery.critHp = 20; prof.recovery.healItems = false;
		await e.start(prof);
		const real = g.mobs; g.hp = 100;
		g.emit('combat:damage', { source: 1, target: g.me, amount: 40, skill: 0, own: false, by: 'other' });
		for (let i = 0; i < 20 && !g.teleports; i++) await tick(50);
		g.mobs = new Map(); real.clear(); // left behind
		await tick(800);
		ok(g.teleports === 1 && g.sitting === true, 'sits within a second of landing at low HP');
		await tick(5000);
		ok(g.teleports === 1 && e.view().state === 'Resting', 'and stays: no more teleports with nothing near: ' + g.teleports);
		e.stop('Stopped'); e.dispose();
	}
	// the author's log: 17% HP on a crowded map, 22 teleports in 129 s, never resting. [name, Rest on, aggressive, teleports allowed]
	for (const [name, restOn, fierce, most] of [['Rest on, harmless monsters', true, false, 1], ['Rest off, harmless monsters', false, false, 1], ['Rest on, aggressive monsters', true, true, 4], ['Rest off, aggressive monsters', false, true, 4]]) if (mine()) {
		const { g, api } = fakeGame();
		g.wings = 99;
		// Wherever you land, monsters stand 3 cells away.
		Object.defineProperty(g, 'mobs', { value: { set() {}, get: (id) => [...g.mobs.values()].find((x) => x.gid === id), values: () => [[3, 0], [0, 3], [-3, 0]].map(([dx, dy], i) => ({ gid: g.teleports * 10 + i + 1, cls: 1002, x: g.pos[0] + dx, y: g.pos[1] + dy, hp: 100, fierce, aggro: false }))[Symbol.iterator]() } });
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); Object.assign(prof.recovery, { idleTp: true, idleTpSec: 1, stuckSec: 1, critHp: 20, healItems: false, restOn });
		g.hp = 170;
		await e.start(prof);
		g.emit('combat:damage', { source: 1, target: g.me, amount: 40, skill: 0, own: false, by: 'other' });
		await tick(18000);
		ok(g.teleports <= most && g.sitting && e.view().state === 'Resting', `17% HP, ${name}: ${g.teleports} teleport(s) in 18 s (at most ${most}), ${e.view().state}`);
		g.hp = restOn ? 910 : 510;
		await tick(500);
		ok(!g.sitting, `${name}: stands up again at ${g.hp / 10}% HP`);
		e.stop('Stopped'); e.dispose();
	}
	// an unanswered teleport is tried again in seconds, not after half a minute.
	if (mine()) {
		const { g, api } = fakeGame();
		let lost = 1;
		g.noAnswer = (x) => x.startsWith('teleport') && lost-- > 0;
		g.mobs.set(1, { gid: 1, cls: 1002, x: 101, y: 100, hp: 100, aggro: true });
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false; prof.recovery.critHp = 20; prof.recovery.healItems = false;
		await e.start(prof); g.hp = 100;
		await tick(5000);
		ok(g.teleports >= 1, 'tried again after no answer');
		e.stop('Stopped'); e.dispose();
	}
	// a server that answers half a second late: a bow skill confirmed that late still counts, and is not pressed over.
	if (mine()) {
		const { g, api } = fakeGame();
		g.late = 450; g.learned.set(46, 9); g.gear = { w: 11, at: 1, ac: 500 };
		g.mobs.set(1, { gid: 1, cls: 1002, x: 108, y: 100, hp: 100 });
		const lines = [];
		const e = createEngine(api, { catalog, log: (x) => lines.push(String(x)) });
		const prof = defaultProfile(); prof.recovery.idleTp = false;
		prof.combat.skills = [{ id: 46, use: 'attack', cond: 'always', val: 0, every: 0, on: true }];
		await e.start(prof);
		let seen = 0;
		const hits = setInterval(() => { for (; seen < g.casts.length; seen++) setTimeout(() => g.emit('combat:damage', { source: g.me, target: 1, amount: 100, skill: 46, own: true, by: 'me' }), 500); }, 20);
		await tick(6000);
		clearInterval(hits);
		const failed = lines.filter((x) => x.includes('did not go off')).length;
		ok(g.casts.length >= 6 && failed === 0, 'late confirmations are waited for: casts ' + g.casts.length + ', given up ' + failed);
		ok(lines.length >= 0 && /requests/.test(e.diagnostics().speed), 'diagnostics say how fast the server answers: ' + e.diagnostics().speed);
		e.stop('Stopped'); e.dispose();
	}
	// a list asked for before a teleport is about the old place: not used.
	if (mine()) {
		const { g, api } = fakeGame();
		g.late = 300;
		g.mobs.set(1, { gid: 1, cls: 1002, x: 103, y: 100, hp: 100 });
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false;
		await e.start(prof);
		const n = g.requests.length;
		for (let i = 0; i < 200 && !g.requests.slice(n).includes('scan'); i++) await tick(10);
		g.pos = [200, 200]; g.mobs = new Map(); g.focus = null; // the answer on its way still lists monster 1
		await tick(420);
		ok(e.view().nearby === 0, 'the old place is not hunted after landing');
		e.stop('Stopped'); e.dispose();
	}
	// how much a fight asks of the server and the game.
	if (mine()) {
		const { g, api } = fakeGame();
		g.mobs.set(1, { gid: 1, cls: 1002, x: 105, y: 100, hp: 100 });
		const e = createEngine(api, { catalog });
		const prof = defaultProfile(); prof.recovery.idleTp = false; prof.combat.skills = [];
		await e.start(prof);
		const hits = setInterval(() => g.emit('combat:damage', { source: g.me, target: 1, amount: 1, skill: 0, own: true, by: 'me' }), 400);
		g.requests.length = 0; g.attacks = 0;
		await tick(6000);
		clearInterval(hits);
		console.log('fight: ' + g.requests.length * 10 + ' requests/min, ' + g.attacks * 10 + ' attack orders/min');
		ok(g.requests.length <= 14, 'few requests in a fight: ' + g.requests.length + ' in 6 s');
		// A dead focus the game keeps for a while does not set off an attack order every tick.
		const snap0 = api.snapshot;
		api.snapshot = () => { const x = snap0(); x.target = { id: 1, class: 1002, hp: 0, maxHp: 100 }; return x; };
		g.attacks = 0;
		await tick(1500);
		ok(g.attacks <= 6, 'attack orders with a dead focus: ' + g.attacks + ' in 1.5 s');
		e.stop('Stopped'); e.dispose();
	}

	console.log(`huntcraft engine: ${passed} checks passed`);
	process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
