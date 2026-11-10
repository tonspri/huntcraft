Huntcraft **v1.5.1**: every job, renewal jobs included, plus warp-portal safety, death handling, a Loot tab, and a faster hunt. Everything since v1.3.1 is in here.

### Every job
- Your job is detected and shown on the Combat tab (for example "Dragon Knight · Swordsman family").
- **Suggest <your family> setup** fills in a starter rotation from the skills you have, for every family: Swordsman, Mage, Archer, Acolyte, Merchant, Thief, Taekwon, Gunslinger, Ninja, Summoner and Novice. Third, expanded and fourth jobs get their newest skills first.
- More Support skills are cast on you by the server when they run out: Blessing, Increase AGI, Kyrie Eleison, Aspersio, Assumptio, Expiatio, the Cardinal's buffs, the Summoner's Arclouse Dash, Fresh Shrimp and Tuna Party, the Soul Ascetic talismans and more. **Heal** is cast on you when your HP is low.
- Buffs are refreshed when the server says they ran out, for over 340 buff skills.
- Skills that use something up say so (Mammonite costs zeny, Acid Terror uses an Acid Bottle, Adoramus a Blue Gemstone…).

### Faster
- **Basic attacks between skills** off now means skills only: no basic attacks in the gaps; the skill is pressed again and again, even on cooldown, until the game takes it.
- The hunt checks 10 times a second. Teleporting when nothing is found can be set from 1 second.
- Right after a kill it goes for the next monster; knocked back, it fights the one hitting you first.

### Roaming
- The hunt asks the server where the monsters you want are on the whole map and heads there.
- It keeps a goal across the map (the part not seen lately) through fights, so it doesn't circle the spot of the last kill.
- It never just stands there: walks that don't move you are retried, turned around, stepped out of, or teleported away from.

### Warp portals, death, low HP
- **Keep away from warp portals** (on by default): monsters within 6 cells of a warp are left alone; if you get within 5 cells, the hunt steps away, and teleports only if it can't get clear.
- **When you die:** with a Token of Siegfried you get up where you fell (the game's own Resurrection button) and the hunt teleports away and carries on. Without one it returns you to your save point, sits you down and stops, saying why.
- **Low HP:** it teleports away and rests instead of stopping. Heal keeps pressing until the HP you set.

### Loot tab
- Shows what the monsters on your map drop, with drop rates. Pick **Nothing**, **Ticked items** or **Everything**.
- Ticked items go on your `@alootid` list while the hunt runs (if your account may use `@alootid`) and the list is cleared when it stops.
- Anything you want that still lies where a monster died is walked to and picked up with the game's own pick-up button, right after the kill, never while something is hitting you.

### Teleport wings
- Wings are found in your bag by name, so other mods' wings count too (Valhalla Rewards' Infinite Fly Wing, for example).

### Tested
- Tested in game by the author with the Thief family (Stalker) and Swordsman, renewal and pre-renewal; the v1.5.1 hunt (looting speed, skill spam, roaming, 1 s teleports) was tried and reported fine.
- The setups for the other families and the renewal jobs are new and have not each been played yet. Reports welcome: Profile tab → **Copy diagnostics**.

### Known limits
- Ground skills and toggles (Hiding, Cloaking) aren't used yet. Rune Knight runes, spirit spheres and songs are left out of the suggested setups.
- With several items on one cell, the pick-up button may take another one first.
- Don't run Auto-Hunt at the same time.

Install: put the `huntcraft` folder in `%APPDATA%\Ragnarok Offline\state\mods\` (replace the old one), or use Find Mods, then **Apply & restart**.

☕ Support the author: https://buymeacoffee.com/miisteryap
