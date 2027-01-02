# Gyakuten Arcade pilot

The teacher home panel assigns a snapshot of a teacher-owned text set. Scan its QR code or enter the 10-character code at /arcade/. Anyone with the code can download that snapshot, including answers. Avoid sensitive content. Use pseudonyms. This is independent practice and the browser reports scores. Do not use for graded tests.

## Deployment

Generate the Prisma client and deploy all three Arcade migrations using the existing pipeline on a staging database first. The server database role must have access to the RLS-enabled tables. Memory-only servers return 503. Publish the static frontend alongside the API. The public student app targets api.gyakuteneigo.com outside localhost and 127.0.0.1. For isolated testing use the localhost Vite proxy or configure a staging API in app.js before building. Bump the matching cache names in app.js and sw.js on each shell release. Close prior arcade tabs to activate an update.

## Student saves

Students need internet for the initial load. Keep the same alias, assignment code and private recovery key. Record the key in the game chooser after joining. On a personal browser opt in to Remember to enable the resume shortcut. Use Forget remembered sign-in in the recovery panel to remove that shortcut. On shared devices enter the key to resume. Omitting a key with no remembered profile starts a new player, even with the same alias. Use one device/tab at a time. Reuse a remembered profile across units for game continuity. On a new device restore the most recently played unit with the key before starting a new unit. Mastery belongs to a single unit.

IndexedDB holds saves, questions and device credentials. The offline cache stores the shell and selected game modules. Unsynced changes need another visit to that assignment if the tab closes offline. Wait for Cloud saved before changing devices. Competing cloud writes are rejected. A fresh browser with the recovery key restores the last cloud copy, not the conflicting local changes. Deleting an assignment removes server data but cannot revoke downloaded copies. Clear site storage on shared computers after confirming cloud sync. No automatic retention period is configured.

## Verification

Run `node --test scripts/arcade/*.test.mjs`. Test a text set with at least two questions, two different teachers, wrong and correct answers, switching games, offline reload, reconnection, restoration from a clean profile, dashboard refresh and deletion. Confirm the school browser permits persistent site data and service workers. Check Render metrics during a real class before retiring any older modes.

## Solo games

Use /arcade/?demo=1 for a three-minute demo shared by all games in one browser with sample English and Japanese questions. Practice saves separately on the device and never posts results. Open each game online once before using it offline.

Assigned units use the same six games with the teacher's questions. Glow Grove and Skywatch 88 pause for one question at each level-up before the weapon choice. Selecting a weapon resumes play immediately. Pond Hop requires a correct answer after every pond completion and each lost heart, including the last heart before replay. Orchard Guard, Pudding Street and Prism Drop pause every 45 seconds of active play. The timer saves per game and stops during quizzes and pauses. Correct answers count toward mastery. Pudding Street also asks when restocking and resets the 45-second timer after a successful restock. A missed answer shows the correction before another attempt. Each game keeps its own progress. The six games use save slots 6 through 11. Slots 0 through 5 are retired and must stay reserved to preserve existing saves.

After a loss in any of the six games, choose Continue and answer three questions correctly to resume the same run. Mistakes keep previous correct answers. Challenge progress is saved, and answers count toward mastery. Play again starts over. In Pond Hop the final heart counts as the first Continue question, or requires one answer before a restart. Victories in Orchard Guard and Pudding Street only offer replay.

### Balance and controls

In Pond Hop, use the arrows, WASD or taps to reach the lotus flowers. The middle bank is a checkpoint. Three fireflies in one crossing restore one heart up to the three-heart limit. Each successive pond changes the currents and beetle speeds. Logs shrink from 148 to 100 pixels across the first nine ponds. The quiz pauses play until the student answers correctly.

In Glow Grove, drag away from the hero or use WASD or the arrow keys to explore the 7200 × 4800 forest. The minimap shows springs in green, enemies in red, bosses in gold and the hero in white. Map pauses the action and shows the whole forest. Zoom switches between close and wide views. Each spring gives one heart or two XP once per wave. Watch the red attack line and sidestep. Every wave requires defeating a boss.

Both shooters can fire all five weapons together. Adding another gun expands coverage and slows the individual firing rates. Selecting an owned weapon upgrades its rank. Each lost aircraft in Skywatch or lost heart in Glow Grove reduces every rank by one, down to one star. The weapons stay equipped. If a cloud save exceeds 32,000 characters, the browser omits in-flight player shots from the upload and keeps the full local save. Side shots are weaker than the main shot. Homing missiles have limited turning speed and flight time. In Skywatch, consecutive kills within 2.8 seconds increase score until the player takes a hit or the timer expires.

In Orchard Guard, choose Classic, Hard (+32% enemy health) or Endless before wave one. Pick Zap, Ice, Fire or Sniper (1–4). Hover and click open grass, or tap to preview and tap again to confirm. Select a tower to change aim (T), choose a permanent upgrade path (U or B), improve it through tier four (U) or sell for 70% (X). Zap covers fast foes and flyers, Ice slows, Fire splashes ground groups and Sniper pierces armour. The path bends back toward the bottom-left gate. Flyers follow the dotted shortcut. Scouts, runners and swarm units cost one heart, bosses cost five and other enemies cost two.

Start the first wave manually. Between waves, spend kill and clear gold during the 18-second countdown. Perfect waves earn six extra gold. Start early for up to eight gold. Space starts a wave or toggles combat speed. Endless rotates the last four formations with rising health after wave 12. All combat runs on the device.

In Pudding Street, serve the next guest within five seconds to continue a combo. Gold orders have shorter patience and double tips. Start with one of each food. Burger, Sundae, Pizza and Fries unlock on days two through five. Stock carries over between days. Tap Restock, press R or tap an empty menu item and answer correctly to add one to each of the six stocks. In Prism Drop use Hold or C once per placement to set a piece aside or swap with the held piece.

Skywatch starts with four aircraft and two stars per aircraft. Damage carries between waves. On losing an aircraft, all weapon ranks drop by one to a minimum of one, and Extra Shot, Rapid Fire and More Damage each lose one upgrade if available. After the last aircraft is lost, Continue requires three correct answers. Ordinary planes take at most three direct starter laser hits, fast planes two and heavy planes eight. A flagship arrives every third wave and tops out at 72 HP.

Defeating a flagship clears hostile bullets and releases five pickups. Fly through them or let them home in automatically. Each drop contains two distinct random weapons (owned weapons gain a rank), one bonus level without consuming XP, a spare aircraft or shield, and a repair if damaged or a shield or points at full health. An extra aircraft is guaranteed on the last life, with a five-aircraft limit. Level-up questions wait until the pickups arrive. If normal XP earned a level as well, each level grants its own quiz and weapon choice.

### Prism Drop

The board has 10 columns and 20 visible rows. Fill a row for 24 damage and 10 guard. Clear multiple rows together for 12 extra damage per additional row. Only full horizontal rows clear. Colours identify shapes and have no effect on play. Each shuffled set contains seven different four-block shapes. Next previews the upcoming shape. Hold or C stores the current shape in its starting orientation. Swap retrieves it without consuming Next. Guard absorbs damage before HP. The countdown advances once per piece placed. Every third enemy hit deals double damage. A winning punch cancels the counterattack for that turn.

A knockout advances directly to the next fight. Each new fight starts with an empty board and restores 15 HP up to 100. Six rivals cycle with increasing HP and attack power. They attack more often as you advance, down to every three drops. Losing all HP or filling the board ends the run.

Each rival uses a special on their first hit and every third hit after that. Have 10 guard at impact to prevent the special, including guard earned from that drop. Attack damage beyond your guard still reduces HP. Their duration counts placed pieces, so holding, pausing and answering questions do not use up drops.

Pepper hides the landing guide, Flash speeds up falling, Onyx hides Next and Blaze locks Hold for two drops each. Storm freezes rotation for one drop. Boulder raises one grey row with two adjacent gaps only when the top five rows are empty. This row stays on the board until cleared.

### Weapon ranks and sound

At two stars shots gain a bright trail. At three and five stars, Laser and Lightning cover a wider area, Dark Energy has a larger blast radius, and Spread Shot, Homing Missiles and Shockwave fire more projectiles. Side shots share a limited damage budget. Weapon choices show the next milestone. Losing a plane in Skywatch also reduces the firing pattern to the new rank.

Each game streams its own original instrumental loop from the static site on first play with music enabled. After the download completes the service worker caches it for offline use. Music and SFX switches are independent and saved on the device. Pausing, opening the map or answering a question pauses the track. Gameplay continues if audio is unavailable.
