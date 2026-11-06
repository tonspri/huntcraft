First public version of **Huntcraft**: an in-game Auto Combat window. Set up your hunt inside the game, press **Save & Start**, and your character hunts the way you set it up. No launcher pages, no JSON files, no GM rights. Renewal and pre-renewal.

### Open it
- The Huntcraft badge (a dagger in a gold ring) sits next to the RODEX icon. Drag it anywhere.
- The Escape menu has a **Huntcraft** button that opens and closes the window.
- A small status panel shows what the hunt is doing, with Start/Stop. The start/stop key is `'` by default.

### Combat
- Your skills are found on your character, with their icons. Click one to add it. A first setup is filled in for you, and **Suggest Thief setup** builds a Thief-family rotation.
- **Priority** or **Sequence** rotation. Each skill has a use (on the target, on yourself, or keep a buff up), a condition (target HP, your HP or SP, monsters around you) and a minimum time between uses.
- Skills are cast from your own Skill window, at the level set there, so your hotbar is never touched.
- A skill counts only when the game confirms it: damage from that skill, or SP spent.
- Skills that need a weapon or ammo you don't hold are skipped and say why, for example Double Strafe without a Bow and Arrows.
- After every skill it goes straight back to attacking.

### Hunting
- **Roam the map:** walks toward the parts of the map it hasn't seen lately, using the server's pathfinding, and keeps clear of warp portals.
- **Hold position:** fights only within a few cells of where you pressed Start.
- **Monsters:** tick which monsters to hunt on each map (the list comes from the server). Monsters you didn't tick are left alone.
- **Defend against attackers:** fights back even when the attacker isn't ticked.

### Recovery
- **Healing:** press a heal key at a set HP%. A hotbar key, or any key you bound yourself.
- **Low SP:** keep fighting with basic attacks, or pause.
- **Rest:** sits down to recover when HP is low and nothing is hitting you (it teleports away first if monsters are close), and stands up when recovered or when hit.
- **Teleport:** finds what you can teleport with by itself: Infinite Flywing, the Teleport skill (including from gear) or Fly Wings. It teleports when nothing is found for a while, and never on maps that forbid it.
- **Your own teleports:** fine. The hunt follows you and carries on where you land.
- **Unreachable monsters:** a monster you can't reach is skipped. If that happens too often, or you stop hitting and moving altogether, it teleports away or stops and says why.
- **Critical-HP stop:** stops the hunt, optionally teleporting first.

### Also
- **Settings** are saved per character, and monster choices per map. You can copy settings from another character.
- **Sizing:** window and text sizes go from Small to Largest.
- **Copy diagnostics** (Profile tab): copies what Huntcraft saw on its last skill tries, for bug reports.

### Known limits
- Ground skills (Venom Dust…) and toggles (Hiding, Cloaking) aren't used yet. Of the Support skills, only Enchant Poison is cast, on yourself, by the server when it runs out.
- The skill level is the one set in your Skill window.
- Don't run Auto-Hunt at the same time.

### Tested
- **Confirmed in game (renewal, a Stalker) on earlier builds:** attacking, roaming, teleporting with Fly Wings, following manual teleports, skill detection with icons, the window, sizes and the support button.
- **Not yet confirmed in game:** the fixes in this version for targeted skills (switching on touch-targeting and retrying), and resting.
- **Pre-renewal:** covered only by the automated checks.
- **Automated checks:** the hunt engine against a simulated game (65 checks) and the window in a browser (33 checks).
