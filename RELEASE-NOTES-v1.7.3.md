# Huntcraft v1.7.3

## New
- **Never hunt:** press 🚫 next to a monster on the Hunting tab to leave it alone on every map, even when it attacks
  you. One click adds all plants and mushrooms. Area skills can still hit them.
- **Session tab:** the hunt in numbers: time, kills, base and job EXP (total and per hour), levels, deaths and the items
  gained. Time and kills are on the status panel too.
- **Stop the hunt when** a time is up, you reach a base level, or your bag has no healing items left. Then stay, or
  return to your save point (Teleport Lv 2 or one Butterfly Wing). All off by default.

## Fixed
- **Ticking monsters works at once**, also while the hunt runs. It used to wait for Save, so ticks seemed to do nothing
  (thanks Gilgamesh).
- The closest monster is targeted first, and a stuck character gets moving again sooner.
- **Refresh drops** on the Loot tab reads the drops again instead of showing the same list.
- **Lighter on the game and the server:** about half as many requests while fighting, and nearby monsters are looked up
  in a much cheaper way.
- **Low HP:** after getting away it sits down and recovers, also on a crowded map and with Rest switched off. Only monsters
  that attack you, or would on sight, make it move again.
- An unanswered teleport is tried again in seconds instead of after half a minute.
- **Keep buff up:** a buff that is still active is no longer cast again and again (Improve Concentration and others).
- **Bows and other skills on a busy server:** a skill that is confirmed late is waited for instead of pressed over.
- **Status panel:** keeps its width, and you can drag it from anywhere on it (point at the text to read all of it).
