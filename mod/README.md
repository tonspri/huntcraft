# Huntcraft v1.3.1

An in-game **Auto Combat** window for Ragnarok Offline. Set up the hunt inside the game, press **Save & Start**,
and your character hunts the way you configured it. No launcher pages, no JSON files, no GM rights.

## Open it

- The **Huntcraft badge** (a dagger in a gold ring) sits left of the RODEX icon, or left of the Item Repairs badge.
  Drag it anywhere; the Profile tab puts it back.
- The Escape menu has a **Huntcraft** button that opens and closes the window.
- A small **status panel** (top of the screen, movable by its icon) shows what the hunt is doing, with Start/Stop.
- The start/stop key is **'** (Quote) by default; change it on the Profile tab.

## The window

| Tab | What you set |
|---|---|
| Combat | Priority or Sequence rotation, basic attacks on/off, and your skills, with their icons: the character's skills are found by themselves (click one to add it, and a first setup is filled in for you); when each is used (on the target, on yourself in a fight, or "keep buff up"), a condition (target HP, your SP or HP, monsters around you) and a minimum time between uses. **Suggest Thief setup** fills in a starter rotation from the skills you have. |
| Hunting | **Roam the map** (keep walking toward the parts not visited lately, away from warps) or **hold position**. Tick the monsters to hunt on this map (the list comes from the server: what is alive there now); nothing ticked = all monsters. Defend against attackers. |
| Recovery | Heal key and HP%, sitting down to rest when HP is low (teleporting away first if monsters are close), low-SP behaviour (keep basic attacks or pause), critical-HP stop (optionally teleport first), teleport when nothing is found for a while (the Teleport skill, an Infinite Flywing or Fly Wings, found by themselves), and when to give up on a target that can't be reached. |
| Profile | Settings are saved per character. Copy another character's settings, reset, change the start/stop key, window size and text size (Small to Largest), and put the badge back. |

**Save** keeps the settings (and applies them to a running hunt). **Save & Start** saves and starts. **Stop** stops.

## How it hunts

- **Only the monsters you chose.** Once a second the mod's server script lists the monsters around you. Monsters that
  are not ticked, are outside the hunting area, or could not be reached are hidden from the game's "attack nearest",
  so the normal attack (with the client's own pathfinding) only goes for the right ones. They are back to normal
  the moment the hunt stops.
- **Roaming.** When there is nothing to fight, the server walks you about 18 cells at a time toward the part of the
  map you have not seen lately, with its own pathfinding, keeping clear of warp portals. In Hold mode it walks you
  back to your spot instead.
- **Teleports.** Teleport yourself whenever you like: the hunt notices the jump and carries on from where you land.
  Its own teleports use an Infinite Flywing, the Teleport skill (10 SP, from gear too) or one Fly Wing, done by the
  server the way the player could, and never on no-teleport maps.
- **Skills.** Huntcraft casts your skills from your own Skill window (a double-click on the skill, as you would), at
  the level set there, so your hotbar is never touched. The server still checks
  cooldowns, SP, range and delays. A press only counts when the game confirms it (damage from that skill or SP spent);
  otherwise the skill waits a little and is tried again. In Sequence mode a skill that can't be used for 4 seconds is
  skipped. Buffs are refreshed when the server says they have run out (Enchant Poison, EDP, Poison React, Preserve,
  Counter Instinct, Hallucination Walk and a few others), or after their duration otherwise.
- **Gear.** Skills that need a certain weapon or ammo (Double Strafe: a Bow and Arrows; Sonic Blow: a Katar) are
  skipped while you don't hold it, and the Combat tab says so. After every skill the hunt goes straight back to
  attacking, so a skill that can't go off never leaves you standing.
- **Stuck targets.** A monster you neither hit nor walk toward for a few seconds (1 to 30, you choose) is skipped for
  20 seconds. If that happens too often within a minute, the spot is probably bad (walls, cliffs): the hunt
  teleports somewhere else, or stops and says why if teleporting is off.
- **Stuck watchdog.** No hit of yours and no step taken for a while (twice the give-up time, at least 6 s) while it
  says "Fighting": the hunt teleports away, or walks on if teleporting is off.

## Something not working?

Profile tab → **Copy diagnostics** copies what Huntcraft saw on its last skill tries (which Skill window it used, whether
the game asked for a target click, the touch-targeting switch). Paste it into your report.

## Limits in v1.3

- The skill **level** is the one set in your Skill window.
- A **Support the author** button sits at the top of the window (it copies the link: the game window can't open pages).
- **Ground skills** (Venom Dust, Abyss Square…) and **toggles** (Hiding, Cloaking) are not used yet.
- **Support skills** are aimed at the monster by the game, so only Enchant Poison is supported, cast on you by the
  server when it has run out (it checks your skill level, SP and that the buff is not already on).
- Targeted skills use the client's touch-targeting mode while the hunt runs (restored when it stops). If the
  Mobile UI is turned off, targeted skills may wait for a click.
- Don't run Auto-Hunt at the same time: turn one of them off.

## Install

1. Put the `huntcraft` folder in `%APPDATA%\Ragnarok Offline\state\mods\`, or use Find Mods / import the ZIP.
2. Settings → Mods: turn **huntcraft** on, then **Apply & restart** (the server must load the mod's script).

## Files

```
huntcraft/
├── mod.json
├── client/index.js                 entry: window, badge, Escape menu button
├── client/engine-v1.3.1.js        the hunt: targets, skills, movement, recovery
├── client/ui-v1.3.1.js            the Auto Combat window and the status panel
├── client/launcher-v1.3.1.js      the badge
├── client/skills-v1.3.1.json      skill catalog (target type, cooldown, cast time, duration, SP)
├── client/badge-*-v1.3.1.png
├── npc/huntcraft-v1.3.1.txt       the @huntcraft server script (bound at level 0)
└── data/texture/ui/esc_hcr_*.bmp   Escape menu buttons
```

By DaggerHashimoto. Ideas from Ragnarok Online Zero (one window for the whole hunt), Ragnarok Origin (attacks follow
cooldowns, buffs refresh when they expire) and Ragnarok Begins (hunting range, recovery thresholds, stop conditions).
