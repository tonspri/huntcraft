# Huntcraft v1.8.0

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
| Combat | Priority or Sequence rotation, basic attacks on/off, and your skills, with their icons: the character's skills are found by themselves (click one to add it, and a first setup is filled in for you); when each is used (on the target, on yourself in a fight, or "keep buff up"), a condition (target HP, your SP or HP, monsters around you) and a minimum time between uses. Your job is detected (shown next to "Your skills"), and **Suggest <job> setup** fills in a starter rotation for your job family from the skills you have. |
| Hunting | **Roam the map** (keep walking toward the parts not visited lately, away from warps) or **hold position**. Tick the monsters to hunt on this map (the list comes from the server: what is alive there now); nothing ticked = all monsters. Ticks apply at once, also during a hunt; each map has its own list. **🚫 Never hunt** leaves a monster alone on every map, even when it attacks you (one click adds all plants and mushrooms). Defend against attackers. |
| Recovery | Healing from one HP% until another with what you have (Heal when learned, else the healing item you carry most of; a key only as a fallback), SP items at low SP, sitting down to rest when HP is low (teleporting away first if monsters are close), low-SP behaviour (keep basic attacks or pause), low HP: teleport away and rest (or stop, if you choose), teleport when nothing is found for a while (the Teleport skill, an Infinite Flywing or Fly Wings, found by themselves), and when to give up on a target that can't be reached. |
| Loot | Nothing, ticked items or everything. The list shows what the monsters on this map drop (with drop rates); tick what you want. Ticked items go on your @alootid list while the hunt runs (if your account may use it); anything you want that still lies where a monster died is walked to and picked up. |
| Session | This hunt in numbers: time, kills, base and job EXP (total and per hour), levels, deaths and the items gained. **Stop the hunt when** a time is up, you reach a base level, or your bag has no healing items left; then stay, or return to your save point (Teleport Lv 2 or a Butterfly Wing). |
| Profile | Settings are saved per character. Copy another character's settings, reset, change the start/stop key, window size and text size (Small to Largest), and put the badge back. |

**Save** keeps the settings (and applies them to a running hunt). **Save & Start** saves and starts. **Stop** stops.

## How it hunts

- **Only the monsters you chose.** Once a second the mod's server script lists the monsters around you. Monsters that
  are not ticked, are outside the hunting area, or could not be reached are hidden from the game's "attack nearest",
  so the normal attack (with the client's own pathfinding) only goes for the right ones. They are back to normal
  the moment the hunt stops.
- **Roaming.** The hunt picks a goal across the map: the part not seen lately, a group of the monsters you
  want there, or just a direction, keeping clear of warps. It fights what it meets on the way and then walks on toward
  the same goal, so it does not circle the spot of the last kill. In Hold mode it walks you back to your spot instead.
- **Teleports.** Teleport yourself whenever you like: the hunt notices the jump and carries on from where you land.
  Its own teleports use what you pick first (an Infinite Flywing, Fly Wings or the Teleport skill), then the others, done by the
  server the way the player could, and never on no-teleport maps.
- **Skills.** Huntcraft casts your skills from your own Skill window (a double-click on the skill, as you would), at
  the level set there, so your hotbar is never touched. The server still checks
  cooldowns, SP, range and delays. A press only counts when the game confirms it (damage from that skill or SP spent);
  otherwise the skill waits a little and is tried again. In Sequence mode a skill that can't be used for 4 seconds is
  skipped. Buffs are refreshed when the server says they have run out (Enchant Poison, EDP, Poison React, Preserve,
  Counter Instinct, Hallucination Walk, Two-Hand Quicken, Aura Blade, Concentration, Energy Coat, Blessing,
  Increase AGI, Kyrie Eleison, Angelus, Over Thrust, Adrenaline Rush and others), or after their duration otherwise.
- **Every job.** The Combat tab shows your job and suggests a setup for its family: Swordsman (Two-Hand Quicken,
  Bash, Bowling Bash, Holy Cross…), Mage (Energy Coat, the bolts, Jupitel Thunder…), Archer (Concentration, Double
  Strafe, Sharp Shooting…), Acolyte (Heal when HP is low, Blessing, Increase AGI, Kyrie Eleison, Holy Light…), Merchant
  (Over Thrust, Adrenaline Rush, Mammonite…), Thief, Gunslinger and Ninja. Skills that use something up say so
  (Mammonite costs zeny, Acid Terror uses an Acid Bottle). Renewal jobs too: Rune Knight, Royal Guard, Dragon
  Knight, Imperial Guard, Warlock, Sorcerer, Arch Mage, Elemental Master, Ranger, Windhawk, Troubadour/Trouvere,
  Arch Bishop, Sura, Cardinal, Inquisitor, Mechanic, Genetic, Meister, Biolo, Guillotine Cross, Shadow Chaser,
  Shadow Cross, Abyss Chaser, Star Emperor, Soul Reaper, Sky Emperor, Soul Ascetic, Rebellion, Night Watch,
  Kagerou/Oboro, Shinkiro/Shiranui, Summoner, Spirit Handler, Super and Hyper Novice. Their newest skills come
  first; buffs are refreshed when the server says they ran out.
- **Warp portals.** The server tells the hunt which cells around you a warp covers. Monsters within 6 cells of one
  are left alone, and so are monsters whose way runs over one; if you get within 5 cells yourself, the hunt steps away,
  and teleports only if it can't get clear. If you still step through a warp (one in the middle of a map, like the Ice
  Dungeon's), the hunt walks back through it and carries on.
- **Weight.** At 80% weight it stops picking up loot; at 90% the game blocks attacks and skills, so the hunt stops and
  says why.
- **Item buffs** (Recovery tab): tick the stat foods and Concentration/Awakening/Berserk or ATK/MATK potions in your
  bag to keep up; each is used when its effect has run out. Click a healing item (or Heal) to skip it; a healing item
  Huntcraft doesn't know is listed so you can say whether it is for HP or SP. An SP key works like the heal key.
- **Death.** The hunt uses the game's own death window: with a Token of Siegfried in your bag you get up where you
  fell and the hunt teleports away and carries on; without one it returns you to your save point, sits you down and
  stops, saying why.
- **Loot.** See the Loot tab above. Picking up never happens while something is hitting you.
- **How to attack** (Combat tab): **Skills + basic attacks** (skills when ready, swings in between: fighters,
  archers; with Free Cast a Sage keeps swinging while casting), **Skills only** (casters: it targets a monster only when a skill can be cast, casts, then presses the
  next skill again and again on the same target until the game takes it (cooldown or not); never a basic attack and never walking up to hit;
  at low SP it sits down to recover) or **Basic attacks only** (attack skills unused; buffs and Heal still are). The
  Mage family's suggested setup uses Skills only. **Ground skills** (Storm Gust, Lord of Vermilion, Meteor Storm,
  Arrow Shower…) are placed on the monster you fight. **Sequence** goes down the list in order and presses the next skill until it goes off; a skill that can't be used
  right now (SP, its condition, weapon) is passed over for that round.
- **Snap (Inquisitor)**: add Snap to the list with Skills only and it becomes the way to monsters: buffs first (keep
  Raising Dragon up, Snap then needs no spirit spheres), Snap onto the monster or next to it, Explosion Blaster until it
  is dead, Snap to the next. When a Snap is blocked, refused or can't be paid for, it walks. Monsters it can't reach are
  skipped, and it teleports from them or from an empty area only if the Recovery tab says so.
- **Speed.** The hunt checks 10 times a second; loot is looked for the moment a monster dies; teleporting when
  nothing is found can be set from 1 second.
- **Gear.** Skills that need a certain weapon or ammo (Double Strafe: a Bow and Arrows; Sonic Blow: a Katar) are
  skipped while you don't hold it, and the Combat tab says so. After every skill the hunt goes straight back to
  attacking, so a skill that can't go off never leaves you standing.
- **Stuck targets.** A monster you neither hit nor walk toward for a few seconds (1 to 30, you choose) is skipped for
  20 seconds. If that happens too often within a minute, the spot is probably bad (walls, cliffs): the hunt
  teleports somewhere else, or stops and says why if teleporting is off.
- **Stuck watchdog.** No hit of yours and no step taken for a while (the give-up time plus 2 s, at least 5 s) while it
  says "Fighting": the hunt teleports away, or walks on if teleporting is off.

## Something not working?

Profile tab → **Copy diagnostics** copies what Huntcraft saw on its last skill tries (which Skill window it used, whether
the game asked for a target click, the touch-targeting switch). Paste it into your report.

## Limits in v1.7

- The skill **level** is the one set in your Skill window.
- A **Support the author** button sits at the top of the window (it copies the link: the game window can't open pages).
- **Traps** and ground skills are placed on the monster you fight; Safety Wall, Pneuma, Sanctuary, Volcano and the
  like where you stand. **Toggles** (Maximize Power, Auto Guard, stances) are switched on whenever they are off.
  Skills that hide you (Hiding, Cloaking), leave the map (Warp Portal) or need another player (Sacrifice, Ki Translation,
  Power Velocity) are not used.
- **Support skills** are aimed at the monster by the game, so they are cast on you by the server: buffs when they
  have run out (it asks the server what is on you first, so a restart doesn't recast them), Heal, Aid Potion and
  the like when your HP is below the value you set, and Cure, Detoxify and the like only when there is something to
  cure. The server checks your skill level, SP and items.
- Renewal Support skills cast on you by the server: Expiatio, Piety, Striking, Spell Enchanting, Zangetsu, the
  Cardinal's Argutus Vita/Telum, Presens Acies, Religio, Benedictum, the Summoner's Arclouse Dash, Fresh Shrimp,
  Tuna Party, and the Soul Ascetic's talismans.
- **Loot pick-up** presses the game's pick-up button standing on the item's cell; with several items on one cell it may
  pick up another one first. Monsters killed by someone else are not looted.
- **Warps** are only known once you have been within 7 cells of them; a path the game picks for an attack could still
  cross one far away.
- Only the **Thief family and Swordsman** have been tested in game so far; the other setups are new in v1.4.0/v1.5.0.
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
├── client/engine-v1.8.0.js        the hunt: targets, skills, movement, recovery
├── client/ui-v1.8.0.js            the Auto Combat window and the status panel
├── client/launcher-v1.8.0.js      the badge
├── client/skills-v1.8.0.json      skill catalog (target type, cooldown, cast time, duration, SP)
├── client/badge-*-v1.8.0.png
├── npc/huntcraft-v1.8.0.txt       the @huntcraft server script (bound at level 0)
└── data/texture/ui/esc_hcr_*.bmp   Escape menu buttons
```

By DaggerHashimoto. Ideas from Ragnarok Online Zero (one window for the whole hunt), Ragnarok Origin (attacks follow
cooldowns, buffs refresh when they expire) and Ragnarok Begins (hunting range, recovery thresholds, stop conditions).
