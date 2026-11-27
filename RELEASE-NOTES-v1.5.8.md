# Huntcraft v1.5.8

A fix for v1.5.7.

## Fix
- **The game no longer freezes when you open the Huntcraft window.** When the Combat tab didn't know your skills yet
  and the game refused to send the request (for example when the window was opened from the settings menu), the
  window asked again and again without a pause and the game stopped responding. It now asks once at a time, waits 5
  seconds before trying again, and shows: "No answer from the server script: is Huntcraft switched on, and did you
  press Apply & restart after updating?"

## Tested
- Reproduced in the window check (v1.5.7 hangs, v1.5.8 stays responsive and shows the message).
- **Not yet confirmed in game** by the player who reported it.
- Everything else is unchanged from v1.5.7.

Install: replace the `huntcraft` folder in `%APPDATA%\Ragnarok Offline\state\mods\`, then Apply & restart.
