# Gyakuten Arcade pilot

The teacher home panel assigns a snapshot of a teacher-owned text set. Scan its QR code or enter the 10-character code at /arcade/. Anyone with the code can download that snapshot, including answers. Avoid sensitive content. Use pseudonyms. This is independent practice and the browser reports scores. Do not use for graded tests.

## Deployment

Generate the Prisma client and deploy all three Arcade migrations using the existing pipeline on a staging database first. The server database role must have access to the RLS-enabled tables. Memory-only servers return 503. Publish the static frontend alongside the API. The public student app targets api.gyakuteneigo.com outside localhost and 127.0.0.1. For isolated testing use the localhost Vite proxy or configure a staging API in app.js before building. Bump the matching cache names in app.js and sw.js on each shell release. Close prior arcade tabs to activate an update. QuizStrike is unchanged as a fallback.

## Student saves

Students need internet for the initial load. Keep the same alias, assignment code and private recovery key. Record the key in the game chooser after joining. On a personal browser opt in to Remember to enable the resume shortcut. Use Forget remembered sign-in in the recovery panel to remove that shortcut. On shared devices enter the key to resume. Omitting a key with no remembered profile starts a new player, even with the same alias. Use one device/tab at a time. Reuse a remembered profile across units for game continuity. On a new device restore the most recently played unit with the key before starting a new unit. Mastery and unused turns belong to a single unit.

IndexedDB holds saves, questions and device credentials. The offline cache stores the shell and selected game modules. Unsynced changes need another visit to that assignment if the tab closes offline. Wait for Cloud saved before changing devices. Competing cloud writes are rejected. A fresh browser with the recovery key restores the last cloud copy, not the conflicting local changes. Deleting an assignment removes server data but cannot revoke downloaded copies. Clear site storage on shared computers after confirming cloud sync. No automatic retention period is configured.

## Verification

Run `node --test scripts/arcade/*.test.mjs`. Test a text set with at least two questions, two different teachers, wrong and correct answers, switching games, offline reload, reconnection, restoration from a clean profile, dashboard refresh and deletion. Confirm the school browser permits persistent site data and service workers. Check Render metrics during a real class before retiring any older modes.

## Action games

The last three entries in the save array are Slipstream Rally, Sky Post and Lantern Isles. Existing slots retain their original positions. The chooser draws previews of saved games. Keep that save order stable when changing the visual layout.

- Losing focus pauses the simulation. Local checkpoints run every two active seconds and at pauses. When play time runs out, the game pauses for a question. Students can answer more questions before resuming.
- Only successful edits and crafting consume build actions. Camera and material selection are free. Invalid tile moves cost nothing.
- Each game downloads on selection. Removing a module clears its offline cache entry for this device but leaves saves intact. A loaded module may remain in memory until the browser tab closes.

## Homework and practice pace

A student completes an assignment by meeting both the mastery percentage and minimum correct answer count. The optional due date is entered in teacher local time and displayed in each browser’s local time. Late work remains available. A deadline is a reminder. Arcade does not certify when students finished offline.

The teacher can rank the current report by mastery and then accuracy. This is a teacher-only snapshot, updated on refresh. The app sends changed saves about once a minute with a staggered interval, on reconnect, on hiding the tab or when requested. There is no multiplayer room, physics server or game socket in this flow.

Teachers can override the default mastery percentage. Consecutive correct answers for each item determine mastery. The bonus streak counts consecutive correct answers across the entire unit. An incorrect answer resets the streak and that item's mastery progress.

| Pace | Default mastery | Repeats | Racing or flight | Build actions | Orders or bait | Tile moves | Bonus quantity |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Intensive | 100% | 3 | 10 seconds | 6 | 1 | 3 | 1 |
| Balanced | 80% | 2 | 20 seconds | 12 | 2 | 5 | 2 |
| Relaxed | 60% | 2 | 40 seconds | 24 | 4 | 8 | 3 |

Every third consecutive correct answer in a game grants extra archers, rare lures, undos, turbo charges, stars or amber. Practising from the library banks a refill for any game, plus one extra refill on every third correct answer in a row. Existing assignments default to Balanced and retain their percentage goal. Each prior ticket remains worth one turn, 20 seconds or 12 building actions.

External missions are retired. The old missions column and historic results remain intact. Update the API before the browser shell, then close old tabs to activate the new service worker. Use the current shell for intensive assignments.

## Solo games

Use /arcade/?demo=1 for no-login practice with sample English and Japanese questions. Practice saves separately on the device and never posts results. Open each game online once before using it offline.

Assigned units use the same five games with the teacher's questions. Play pauses for English at power-ups in Glow Grove and Skywatch 88, between Orchard Guard waves, for Pudding Street supplies and improvements, and every 4, 6 or 9 Prism Drop pieces depending on pace. A missed answer shows the correction before another attempt. Choose a reward to continue. Each game keeps its own progress. The refill table above applies to the six titles under More games.
