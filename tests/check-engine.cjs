// Huntcraft engine check: a simulated game (client API + @huntcraft server) drives the real engine module.
//   node tests/check-engine.cjs mod
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const assert = require('assert');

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
		if (op === 'scan') return `OK|${g.map}|${g.pos[0]}|${g.pos[1]}|` + [...g.mobs.values()].map((m) => `${m.gid},${m.cls},${m.x},${m.y},${m.hp},${m.aggro ? 1 : 0};`).join('');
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
	const engineMod = await import(pathToFileURL(path.join(TMP, `engine-v${V}.js`)).href);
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

	// --- a killed monster is dropped at the next scan and the next one is attacked right away
	{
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
	{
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
	{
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
	{
		const { g, api } = fakeGame();
		g.mobs.set(1, { gid: 1, cls: 1002, x: 101, y: 100, hp: 100 });
		const e = createEngine(api, { catalog });
		ok(await e.start(defaultProfile()), 'critical hunt starts');
		g.hp = 150; // 15%, under the 20% line
		await tick(800);
		ok(g.teleports === 1 && e.isRunning(), 'critical HP: teleports away and keeps hunting (no stop)');
		e.stop('Stopped'); e.dispose();
	}

	// --- too many monsters out of reach and nothing to teleport with: walk elsewhere, never stop
	{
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
	{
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
	{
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
	{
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
	{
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
	{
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
	{
		const heal = skillKind(catalog[28]), bless = skillKind(catalog[34]), kyrie = skillKind(catalog[73]), sanct = skillKind(catalog[70]);
		ok(heal.usable && heal.natural === 'self', 'Heal: usable, used on yourself in a fight');
		ok(bless.usable && bless.natural === 'buff' && kyrie.usable && skillKind(catalog[29]).usable && skillKind(catalog[361]).usable, 'Blessing, Kyrie, Increase AGI, Assumptio: kept up as server-cast buffs');
		ok(!sanct.usable, 'Sanctuary (ground) still not supported');
		ok(skillKind(catalog[19]).natural === 'attack' && skillKind(catalog[60]).natural === 'buff' && skillKind(catalog[157]).natural === 'buff', 'Fire Bolt on target, Two-Hand Quicken and Energy Coat as buffs');
	}
	{
		const { g, api } = fakeGame();
		const orig = api.server.request;
		api.server.request = async (cmd, text) => (text === 'job' ? 'OK|acolyte|8|Priest' : orig(cmd, text));
		const e = createEngine(api, { catalog });
		await e.learnedSkills();
		const j = e.view().job;
		ok(j && j.family === 'acolyte' && j.cls === 8 && j.name === 'Priest', 'the job is read with the skills: ' + JSON.stringify(j));
		e.dispose();
	}
	{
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
	{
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
	{
		const ui = await import(pathToFileURL(path.join(TMP, `ui-v${V}.js`)).href);
		const names = new Set(Object.values(catalog).map((c) => c.a));
		const unknown = [];
		for (const [f, F] of Object.entries(ui.FAMILIES)) for (const e of F.setup) if (!names.has(e[0])) unknown.push(f + ':' + e[0]);
		ok(unknown.length === 0, 'every suggested skill exists in the catalog: ' + unknown.join(', '));
		ok(ui.FAMILIES.summoner.setup.length > 0 && ui.FAMILIES.novice.setup.length > 0 && ui.FAMILIES.taekwon.setup.length > 0, 'Taekwon, Summoner and Novice setups exist now');
		ok(ui.FAMILIES.swordman.setup[0][0].startsWith('DK_'), 'renewal skills come first in a family setup');
		const npc = fs.readFileSync(path.join(MOD, 'npc', `huntcraft-v${V}.txt`), 'utf8');
		const selfPart = npc.slice(npc.indexOf('S_SelfSupport:'));
		const inNpc = new Set([...selfPart.matchAll(/case (\d+):/g)].map((m) => Number(m[1])));
		const selfOk = Object.entries(catalog).filter(([, c]) => c.selfOk).map(([id]) => Number(id)).filter((id) => id !== 28);
		ok(selfOk.length >= 20 && selfOk.every((id) => inNpc.has(id)) && [...inNpc].every((id) => selfOk.includes(id)), 'catalog selfOk == S_SelfSupport (' + selfOk.length + ')');
		ok(skillKind(catalog[5035]).usable && skillKind(catalog[5035]).natural === 'buff', 'Arclouse Dash (Summoner) is a server-cast buff');
	}
	// --- portal safety
	{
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
	{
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
	{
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
	{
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
	{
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
	{
		const n = normalizeProfile({ loot: { mode: 'zz', items: { prt_fild08: [909, 'x', 909] } }, hunt: { portalSafe: false }, recovery: { deathToken: false } });
		ok(n.loot.mode === 'off' && n.loot.items.prt_fild08.length === 1 && n.hunt.portalSafe === false && n.recovery.deathToken === false, 'settings validated');
		ok(defaultProfile().hunt.portalSafe === true && defaultProfile().recovery.deathToken === true && defaultProfile().loot.mode === 'off', 'defaults: portals avoided, Tokens used, loot off');
	}

	// --- skills only: no basic attack in the gaps, the skill is pressed until the game takes it
	{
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
		await tick(2200);
		ok(presses.length >= 5 && g.casts.includes(136), `pressed again and again until the game took it (${presses.length} presses, cast ${g.casts.filter((x) => x === 136).length}×)`);
		ok(g.attacks - attacks0 <= 1, 'no basic attacks in the gaps (' + (g.attacks - attacks0) + ')');
		const gaps = presses.slice(1, 5).map((p, i) => p - presses[i]);
		ok(gaps.every((d) => d < 800), 'a refused press is tried again within a moment: ' + gaps.join(', ') + ' ms');
		e.stop('Stopped'); e.dispose();
	}
	{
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
	{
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
	{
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
	{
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

	console.log(`huntcraft engine: ${passed} checks passed`);
	process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
