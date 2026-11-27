# Huntcraft v1.5.7

Everything since v1.5.1 (v1.5.2 to v1.5.7 were test builds).

## Fixes
- **Fly Wings teleport again.** v1.5.1 used up wings without teleporting. A wing is now used up only when you really
  jump. If two teleports in a row don't move you, it stops trying for a minute and says why.
- **Dying no longer leaves you up with 1 HP.** A teleport request that reached the server just after you died revived
  you with 1 HP while the death screen stayed. While you're dead the server now refuses every move, teleport, sit and
  buff.
- **Monsters at 1 HP are no longer ignored.** Their HP rounded down to 0%.
- **Mages no longer swing in between spells or wander to another monster while waiting.**

## New
- **How to attack** (Combat tab): Skills + basic attacks, **Skills only** (never a basic attack: for Mages and other
  casters), or Basic attacks only.
- **Skills are spammed**: pressed again and again until the game takes them, with no cooldown countdown, so
  after-cast delay gear pays off. **Spam skills**: *while attacking a monster* (default) or *all the time, even with
  no monster around* (to stay in one spot; ground and self skills keep going, no idle teleport).
- **Ground spells**: Storm Gust, Lord of Vermilion, Meteor Storm, Heaven's Drive, Thunderstorm, Arrow Shower and
  others are placed on the monster you fight. The Mage and Archer setups add them for groups of monsters.
- **Healing and SP without a key**: Heal when you have it, otherwise the healing item you carry the most of
  (potions, herbs, food), and SP items at low SP. The key is now only a fallback. An item not shown in your Inventory
  window goes on the hotbar's last slot to be used. Yggdrasil items, Royal Jelly, Ice Cream and Nice Sweet Potato are
  never used.
- **Teleport "Use first"**: Infinite Flywing, Fly Wings or the Teleport skill. Your choice comes first; the Infinite
  Flywing is no longer always used first.

## Tested in game by the author
- v1.5.5 played with Skills only and spamming: "seems to be working now".
- **Not yet confirmed in game:** ground spells (v1.5.7 fixed them never seeing the camera, after the author's
  diagnostics), the Spam skills option, items used from the bag, and the death fix. If something misbehaves, use
  Profile → Copy diagnostics and send it.

Install: replace the `huntcraft` folder in `%APPDATA%\Ragnarok Offline\state\mods\`, then Apply & restart.
