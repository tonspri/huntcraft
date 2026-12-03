# Huntcraft

A mod for [Ragnarok Offline](https://github.com/Flux159/ragnarokoffline.app): an in-game **Auto Combat** window. Set up your hunt inside the game (skills, monsters, roaming, recovery, teleporting), press **Save & Start**, and your character hunts the way you set it up. Renewal and pre-renewal, on a normal player account.

## What is here

| Path | What it is |
|---|---|
| `mod/` | The mod exactly as it ships |
| `mod/client/engine-v*.js` | The hunt: targets, skills, movement, recovery |
| `mod/client/ui-v*.js` | The Auto Combat window and the status panel |
| `mod/client/skills-v*.json` | Skill catalog generated from rAthena's skill database and the client's skill tables: target type, cooldown, cast time, duration, SP, required weapon and ammo |
| `mod/npc/` | The `@huntcraft` server script |
| `tests/` | Package checks, and the hunt engine run against a simulated game; both run on every push |
| `scripts/` | Builds the release zip |

Each release is built by this repository's workflow from the commit it names, after the checks pass.

## How it works

- **Targets:** once a second the server script lists the monsters around you. Monsters you didn't tick, or that are out of reach, are marked with `api.monsters.friendly`, which keeps them out of the game's own `attackNearest`. The normal attack, with the client's own pathfinding, only goes for the right ones. The marks are removed when the hunt stops.
- **Movement:** roaming, and stepping back to a held spot, are walks the server plans with its own pathfinding (`unitwalk`), keeping clear of warp portals.
- **Skills:** cast from your own Skill window (a double-click on the skill, as you would). A skill counts only when the game confirms it: damage from that skill, or SP spent. Ground spells are placed by pointing the game's mouse at the monster's cell and clicking the map; the camera for that comes from a render hook (`api.graphics.hook`).
- **Healing and SP items:** the server lists the healing and SP items in your bag; the client uses one by double-clicking it in your Inventory window, or, when it isn't shown there, by putting it on the hotbar's last slot and pressing that.
- **The server script:** `@huntcraft` is a level-0 command, so it does only what a player could do by hand.
  - It walks, sits and stands you.
  - It teleports you to a random spot on the same map using what you chose first (an Infinite Flywing, Fly Wings or the Teleport skill, 10 SP), and never on no-teleport maps.
  - While you are dead it does nothing that moves or acts (a teleport would revive you with 1 HP).
  - It casts a listed Support skill on you (Enchant Poison, Blessing, Increase AGI, Kyrie Eleison and others) when it has run out, Heal and Aid Potion when your HP is low, and Cure or Detoxify only when something needs curing. Never attack skills.
  - It sets your own `@alootid` list for the Loot tab, with your own command rights (`useatcmd`): if your account may not use `@alootid`, nothing happens.
  - Everything else it does only reads (monsters, drops, items on the floor, warp cells, your bag, your weight, which item buffs are on you). The checks in `tests/check-package.cjs` hold it to this.
- **Death:** the hunt presses the game's own death-window buttons: Resurrection with a Token of Siegfried, otherwise Return to save point.
- **Loot:** items still on the floor are picked up with the game's own pick-up button.

## Limits

See the [mod's README](mod/README.md#limits-in-v16).

## Support

☕ https://buymeacoffee.com/miisteryap

## License

[MIT](LICENSE)
