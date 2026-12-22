'use strict';
// Package checks: the manifest, the files of this version, and the server script's safety rules.
// Run from the repository root: node tests/check-package.cjs
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const mod = path.resolve('mod');
const read = (rel) => fs.readFileSync(path.join(mod, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(mod, rel));
const manifest = JSON.parse(read('mod.json'));
const V = manifest.version;
const npc = read(`npc/huntcraft-v${V}.txt`);
const code = npc.replace(/\/\/[^\n]*/g, '');
const results = [];
const check = (label, fn) => { fn(); results.push(label); };

check('manifest: name, version, era and the release notes', () => {
	assert.equal(manifest.name, 'huntcraft');
	assert.match(V, /^\d+\.\d+\.\d+$/);
	assert.equal(manifest.requires.era, 'any');
	assert(fs.existsSync(`RELEASE-NOTES-v${V}.md`), 'release notes for this version');
});

check('files of this version are all there', () => {
	for (const f of ['client/index.js', `client/engine-v${V}.js`, `client/ui-v${V}.js`, `client/launcher-v${V}.js`, `client/skills-v${V}.json`,
		`client/badge-rest-v${V}.png`, `client/badge-hover-v${V}.png`, `client/badge-down-v${V}.png`,
		'data/texture/ui/esc_hcr_open_a.bmp', 'data/texture/ui/esc_hcr_open_b.bmp', 'data/texture/ui/esc_hcr_open_c.bmp', 'README.md', 'LICENSE.txt']) assert(exists(f), f);
	const index = read('client/index.js');
	for (const m of index.matchAll(/from '\.\/([\w.-]+)'/g)) assert(exists(`client/${m[1]}`), `index.js imports ${m[1]}`);
	assert(index.includes('skills-v${VERSION}.json'));
});

check('skill catalog: parses, and the Thief skills it relies on are there', () => {
	const cat = JSON.parse(read(`client/skills-v${V}.json`)).skills;
	assert(Object.keys(cat).length > 1000);
	assert.equal(cat[136].a, 'AS_SONICBLOW');
	assert.deepEqual(cat[46].w, [11]); // Double Strafe: a Bow
	assert.deepEqual(cat[46].am, [1]); // and Arrows
	assert.equal(cat[138].selfOk, 1); // Enchant Poison: cast on yourself by the server
	assert.equal(cat[28].selfOk, 1); // Heal, when HP is low
	assert(Object.values(cat).filter((c) => c.selfOk).length >= 20); // renewal Support skills too
});

check('npc: one level-0 command, balanced braces, every label used exists', () => {
	assert.match(code, /bindatcmd "huntcraft", strnpcinfo\(3\) \+ "::OnCmd", 0, 99;/);
	assert.equal((code.match(/{/g) || []).length, (code.match(/}/g) || []).length);
	for (const [, label] of code.matchAll(/callsub\(?\s*(S_\w+)/g)) assert(new RegExp(`^${label}:`, 'm').test(code), label);
	for (const [, label] of code.matchAll(/goto (L_\w+)/g)) assert(new RegExp(`^${label}:`, 'm').test(code), label);
});

check('npc: nothing a player could not do by hand', () => {
	for (const banned of ['getitem ', 'Zeny', 'atcommand', 'charcommand', 'query_sql', 'setitemscript', 'bonus_script', 'getexp', 'skill ', 'addtoskill'])
		assert(!code.includes(banned), banned);
	// Items are only ever taken as one Fly Wing for a teleport or one Butterfly Wing for the way home; warps are only
	// random spots on the same map, and your own save point.
	assert.deepEqual([...code.matchAll(/delitem ([^;]+);/g)].map((m) => m[1]), ['.@wid, 1', '602, 1']);
	assert.deepEqual([...code.matchAll(/\bwarp ([^;]+);/g)].map((m) => m[1]), ['"Random", 0, 0', '"SavePoint", 0, 0']);
	// SP is only taken as the Teleport skill's 10 SP.
	assert.deepEqual([...code.matchAll(/(?<![.@\w])heal ([^;]+);/g)].map((m) => m[1]), ['0, -10', '0, -10']);
	// The only skill the server casts is a listed Support skill on the player (a buff that has run out, or Heal).
	assert.equal((code.match(/unitskilluseid/g) || []).length, 1);
	assert.match(code, /unitskilluseid \.@me, \.@id, \.@lv, \.@me;/);
	// Commands run with the player's own command rights (useatcmd), and only for the player's own @alootid list.
	assert.deepEqual([...code.matchAll(/useatcmd ([^;]+);/g)].map((m) => m[1]), ['"@alootid reset"', '"@alootid +" + .@it']);
});

check('npc: commands that end the script on failure are guarded', () => {
	// unitwalk refuses while a forced walk is pending: every walk clears it first.
	assert.equal((code.match(/unitstopwalk \.@me, USW_FORCE_STOP;/g) || []).length, 4);
	// countitem on an unknown item id ends the script: wing checks go through S_Has (getitemname first).
	assert.equal((code.match(/countitem\(/g) || []).length, 2); // S_Has and the ammo count after getequipid
	assert.match(code, /S_Has:\s*if \(getitemname\(getarg\(0\)\) == "null"\) return 0;/);
	// getunitdata and explode push no value: never used in an expression.
	assert(!/= *getunitdata|getunitdata\([^)]*\) *[=!<>]/.test(code));
	assert(!/= *explode/.test(code));
});

check('npc: nothing acts while you are dead; bag items are only listed', () => {
	// A warp revives a dead character with 1 HP (rAthena pc_setpos): every op that moves or acts is refused while dead.
	const guard = code.slice(code.indexOf('if (Hp <= 0 &&'), code.indexOf('NO|dead'));
	for (const op of ['teleport', 'savepoint', 'walk', 'roam', 'nearest', 'goto', 'portal', 'sit', 'stand', 'selfbuff', 'halt']) assert(guard.includes(`.@op$ == "${op}"`), op);
	// "potions" only reads the bag (the client uses the item the way a player does).
	const pot = code.slice(code.indexOf('if (.@op$ == "potions")'), code.indexOf('if (.@op$ == "tpinfo")'));
	assert(pot.includes('getinventorylist') && !/delitem|consumeitem|itemheal|percentheal/.test(pot));
});

console.log(`huntcraft package v${V}: ${results.length} checks passed`);
for (const r of results) console.log(`  ok  ${r}`);
