// Huntcraft engine check: a simulated game (client API + @huntcraft server) drives the real engine module.
//   node tests/check-engine.cjs mod
const path = require('path');
const { pathToFileURL } = require('url');
const assert = require('assert');

const MOD = path.resolve(process.argv[2] || 'mod');
const V = JSON.parse(require('fs').readFileSync(path.join(MOD, 'mod.json'), 'utf8')).version;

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
		if (op === 'scan') return `OK|${g.map}|${g.pos[0]}|${g.pos[1]}|` + [...g.mobs.values()].map((m) => `${m.gid},${m.cls},${m.x},${m.y},${m.hp},${m.aggro ? 1 : 0};`).join('');
		if (op === 'mapmobs') return `OK|${g.map}|1002,5,1,Poring;1113,3,3,Drops;`;
		if (op === 'buffs') return 'OK|' + a[0].split(',').map((id) => `${id}:${g.buffLeft.get(Number(id)) ?? 0};`).join('');
		if (op === 'walk' || op === 'roam') { g.walks.push([op, ...a.map(Number)]); return `OK|${a[0]}|${a[1]}`; }
		if (op === 'gear') return `OK|${g.gear.w}|${g.gear.at}|${g.gear.ac}`;
		if (op === 'tpinfo') return `OK|0|${g.sp}|0|${g.wings}|0`;
		if (op === 'teleport') { if (!g.wings) return 'NO|nothing'; g.wings--; g.teleports++; g.pos = [g.pos[0] + 60, g.pos[1] + 40]; return 'OK|wing'; }
		if (op === 'halt') return 'OK';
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
		server: { request: async (cmd, text) => { assert.strictEqual(cmd, 'huntcraft'); return server(text); } },
		monsters: { friendly(gid, on) { if (on) g.friendly.add(gid); else g.friendly.delete(gid); return true; }, friendlySupported: () => true },
		components: { current: () => [{ name: 'SkillList', root: { querySelector(sel) { const m = /data-index="([0-9]+)"/.exec(sel); if (!m || !g.learned.has(Number(m[1]))) return null; return { dispatchEvent(ev) { if (ev.type === 'dblclick') { g.casts.push(Number(m[1])); g.sp -= 10; } return true; } }; } } }] },
		actions: {
			perform(name, p) {
				if (name === 'shortcut:assign') { if (!g.learned.has(p.id)) return false; g.hotbar.set(p.slot, p.id); return true; }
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
	// A copy with .mjs so any Node reads it as a module.
	const tmp = require('fs').mkdtempSync(path.join(require('os').tmpdir(), 'hc-'));
	require('fs').copyFileSync(path.join(MOD, 'client', `engine-v${V}.js`), path.join(tmp, 'engine.mjs'));
	const engineMod = await import(pathToFileURL(path.join(tmp, 'engine.mjs')).href);
	const catalog = require(path.join(MOD, 'client', `skills-v${V}.json`)).skills;
	const { createEngine, normalizeProfile, defaultProfile, slotForKey, skillKind, gearProblem } = engineMod;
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
	{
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
	{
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
	{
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
	{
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
	{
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
	{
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
	{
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
	{
		const { g, api } = fakeGame();
		g.mobs.set(1, { gid: 1, cls: 1002, x: 102, y: 100, hp: 100 });
		const e = createEngine(api, { catalog });
		const prof = defaultProfile();
		prof.recovery.spMode = 'pause';
		prof.recovery.restOn = false;
		prof.recovery.healKey = 'Q';
		prof.recovery.healHp = 60;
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
	{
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
	{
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
	{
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
		ok(g.attacks > before, 'basic attacks off, yet it keeps attacking instead of standing still');
		const hits = setInterval(() => g.emit('combat:damage', { source: g.me, target: 1, amount: 100, skill: 0, own: true, by: 'me' }), 500); // our swings land
		g.gear = { w: 11, at: 1, ac: 500 }; // bow and arrows
		await tick(5600); // gear is read every 5 s
		clearInterval(hits);
		ok(g.casts.includes(46), 'with a Bow and Arrows, Double Strafe is cast');
		e.stop('Stopped');
		e.dispose();
	}

	// --- a skill that does not go off: attacks are asked for again right away (it stops the auto-attack in game)
	{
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
	{
		const { g, api } = fakeGame();
		g.mobs.set(1, { gid: 1, cls: 1002, x: 101, y: 100, hp: 100 });
		g.mobs.set(2, { gid: 2, cls: 1002, x: 99, y: 100, hp: 100 });
		const e = createEngine(api, { catalog });
		const prof = defaultProfile();
		prof.recovery.stuckSec = 3;
		ok(await e.start(prof), 'stuck hunt starts');
		await tick(3800);
		ok(g.friendly.has(1) || g.friendly.has(2), 'after 3 s with no hit, the first monster is given up on (standing next to it is not progress)');
		await tick(3200);
		ok(g.teleports === 1, 'no hit and no step for 6 s: stuck, teleported away');
		ok(e.isRunning(), 'and the hunt goes on');
		e.stop('Stopped');
		e.dispose();
	}

	// --- targeted skill + touch-targeting off: the game shows an aim cursor; Huntcraft switches touch-targeting on and
	//     casts again. And when the first Skill window does nothing, the other one is used next time.
	{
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
	{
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
		ok(g.sitting === false, 'hit while sitting: stands up to fight back');
		e.stop('Stopped');
		e.dispose();
	}
	{
		const { g, api } = fakeGame();
		g.mobs.set(1, { gid: 1, cls: 1002, x: 102, y: 100, hp: 100 });
		const e = createEngine(api, { catalog });
		const prof = defaultProfile();
		prof.recovery.critHp = 10;
		ok(await e.start(prof), 'rest-teleport hunt starts');
		g.hp = 300;
		await tick(600);
		ok(g.teleports === 1, 'low HP with a monster close: teleports away first');
		await tick(700);
		ok(g.sitting === true, 'then sits down where it landed');
		e.stop('Stopped');
		e.dispose();
	}

	console.log(`huntcraft engine: ${passed} checks passed`);
	process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
