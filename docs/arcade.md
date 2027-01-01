# Gyakuten Arcade pilot

The teacher home panel assigns a snapshot of a teacher-owned text set. Scan its QR code or enter the 10-character code at /arcade/. Anyone with the code can download that snapshot, including answers. Avoid sensitive content. Use pseudonyms. This is independent practice and the browser reports scores. Do not use for graded tests.

## Deployment

Generate the Prisma client and deploy all three Arcade migrations using the existing pipeline on a staging database first. The server database role must have access to the RLS-enabled tables. Memory-only servers return 503. Publish the static frontend alongside the API. The public student app targets api.gyakuteneigo.com outside localhost and 127.0.0.1. For isolated testing use the localhost Vite proxy or configure a staging API in app.js before building. Bump the matching cache names in app.js and sw.js on each shell release. Close prior arcade tabs to activate an update. QuizStrike is unchanged as a fallback.

## Student saves

Students need internet for the initial load. Keep the same alias, assignment code and private recovery key. Record the key in the game chooser after joining. On a personal browser opt in to Remember to enable the resume shortcut. Use Forget remembered sign-in in the recovery panel to remove that shortcut. On shared devices enter the key to resume. Omitting a key with no remembered profile starts a new player, even with the same alias. Use one device/tab at a time. Reuse a remembered profile across units for game continuity. On a new device restore the most recently played unit with the key before starting a new unit. Mastery belongs to a single unit.

IndexedDB holds saves, questions and device credentials. The offline cache stores the shell and selected game modules. Unsynced changes need another visit to that assignment if the tab closes offline. Wait for Cloud saved before changing devices. Competing cloud writes are rejected. A fresh browser with the recovery key restores the last cloud copy, not the conflicting local changes. Deleting an assignment removes server data but cannot revoke downloaded copies. Clear site storage on shared computers after confirming cloud sync. No automatic retention period is configured.

## Verification

Run `node --test scripts/arcade/*.test.mjs`. Test a text set with at least two questions, two different teachers, wrong and correct answers, switching games, offline reload, reconnection, restoration from a clean profile, dashboard refresh and deletion. Confirm the school browser permits persistent site data and service workers. Check Render metrics during a real class before retiring any older modes.

## Solo games

Use /arcade/?demo=1 for no-login practice with sample English and Japanese questions. Practice saves separately on the device and never posts results. Open each game online once before using it offline.

Assigned units use the same five games with the teacher's questions. Play pauses for English at power-ups in Glow Grove and Skywatch 88, between Orchard Guard waves, for Pudding Street supplies and improvements, and every 4, 6 or 9 Prism Drop pieces depending on pace and after each knockout. A missed answer shows the correction before another attempt. Choose a reward to continue. Each game keeps its own progress. The five games use save slots 6 through 10. Slots 0 through 5 are retired and must stay reserved to preserve existing saves.

### Balance and controls

In Glow Grove, drag away from the hero or use WASD or the arrow keys to explore the 7200 × 4800 forest. The minimap shows springs in green, enemies in red, bosses in gold and the hero in white. Map pauses the action and shows the whole forest. Zoom switches between close and wide views. Each spring gives one heart or two XP once per wave. Watch the red attack line and sidestep. Every wave requires defeating a boss.

In both shooters, keeping a weapon adds a star and increases its damage with diminishing returns. Switching preserves each weapon's rank for the rest of the run. Side shots are weaker than the main shot. Homing missiles have limited turning speed and flight time. In Skywatch, consecutive kills within 2.8 seconds increase score until the player takes a hit or the timer expires.

Select a tower and tap Aim or press T to change targeting. In Pudding Street, serve the next guest within five seconds to continue a combo. Gold orders have shorter patience and double tips. In Prism Drop use Hold or C once per placement to set a piece aside or swap with the held piece.

Skywatch starts with four aircraft and two stars per aircraft. Damage carries between waves. On losing an aircraft, all weapon ranks drop by one to a minimum of one, and Extra Shot, Rapid Fire and More Damage each lose one upgrade if available. After the fourth aircraft, choose Continue and answer three questions correctly to resume at the same level and wave with four aircraft. Incorrect answers do not reset the count. Continuing preserves the reduced weapon ranks.

### Prism Drop

Fill a row for 24 damage and 10 guard. Clear multiple rows together for 12 extra damage per additional row. Only full horizontal rows clear. Colours identify shapes and have no effect on play. Each shuffled set contains seven different four-block shapes. Next previews the upcoming shape. Hold or C stores the current shape in its starting orientation. Swap retrieves it without consuming Next. Slow fall doubles the time between downward steps for six pieces. Guard absorbs damage before HP. The countdown advances once per piece placed. Every third enemy hit deals double damage. A winning punch cancels the counterattack for that turn.

After a knockout, answer an English question and choose extra healing, a double hit or a shield. Each new fight starts with an empty board and restores 15 HP up to 100. Six rivals cycle with increasing HP and attack power. They attack more often as you advance, down to every three drops. Losing all HP or filling the board ends the run.

Each rival uses a special on their first hit and every third hit after that. Have 10 guard at impact to prevent the special, including guard earned from that drop. Attack damage beyond your guard still reduces HP. Choosing Guard after a question ends temporary effects. Their duration counts placed pieces, so holding, pausing and answering questions do not use up drops.

Pepper hides the landing guide, Flash speeds up falling, Onyx hides Next and Blaze locks Hold for two drops each. Storm freezes rotation for one drop. Boulder raises one grey row with two adjacent gaps only when the top five rows are empty. This row stays on the board until cleared.
