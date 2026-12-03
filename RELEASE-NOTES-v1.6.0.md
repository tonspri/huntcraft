# Huntcraft v1.6.0

Fixes and features from player reports on Discord (thanks Zaphonia, Vern, LexPotocki and the Knight tester).

## Skills
- **Far more skills are used.** Of 1,107 skills, only 71 are left out now (178 before), all on purpose: skills that
  hide or move you (Hiding, Cloaking, Warp Portal, Snap) or that need another player (Sacrifice).
  - Ground skills and traps are placed on the monster you fight: Bomb, Summon Flora, Marine Sphere, Ankle Snare,
    Quagmire and the like.
  - Safety Wall, Pneuma, Sanctuary, Volcano and the like are placed where you stand.
  - Toggles (Maximize Power, Auto Guard, stances) are switched on whenever they are off, and never switched off.
  - Support skills are cast on you by the server: buffs when they run out (Biochemical Helm, Alchemical Weapon and
    41 more), Heal, Aid Potion and the like when you are hurt, Cure and Detoxify only when something needs curing.
- **Buffs aren't recast at the start.** Huntcraft asks the server what is already on you first, so restarting the hunt
  no longer recasts Enchant Deadly Poison (and its poison bottle). The real time left is used, so Research New
  Poison's longer EDP is no longer cut short.
- **Skills + basic attacks (Knight, Bowling Bash):** a skill the game refuses because of the swing delay is pressed
  again right away instead of waiting longer and longer, so it lands between swings.
- **Sage with Free Cast:** basic attacks continue while you cast.
- **"Waiting – finishing the cast"** no longer hangs until you click: a cast shown far longer than any real cast stops
  blocking the hunt.

## Recovery tab
- Every healing item in the game is known (renewal and pre-renewal). A healing item Huntcraft doesn't know is listed:
  click it to use it for HP, click again for SP.
- Click any item, or Heal, to skip it (keep your Blue Herbs; no Heal Lv 3 on a Monk or Super Novice).
- **SP key:** a key to press at low SP, like the heal key.
- **Item buffs:** tick stat foods and Concentration, Awakening, Berserk or ATK/MATK potions to keep them up. Each is
  used when its effect has run out; unticked items are never used.

## Hunting
- **Weight:** at 80% weight loot is no longer picked up; at 90% the hunt stops and says why.
- **Warps in the middle of a map** (Ice Dungeon): monsters whose way runs over a warp are left alone. If you still go
  through one, the hunt walks back through it and carries on. Other map changes still stop the hunt.
- A stop while the hunt is still starting (for example at 90% weight) now shows its reason instead of "Searching".

## Tested
- Engine check 263, window check 55, server-script lint clean (checked against rAthena's own source).
- **Not yet confirmed in game.** If something looks wrong: Profile tab → Copy diagnostics, and paste it in your report.

Install: replace the `huntcraft` folder in `%APPDATA%\Ragnarok Offline\state\mods\`, then Apply & restart.
