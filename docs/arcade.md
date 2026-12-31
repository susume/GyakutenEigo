# Gyakuten Arcade pilot

The teacher home panel assigns a snapshot of a teacher-owned text set. Scan its QR code or enter the 10-character code at /arcade/. Anyone with the code can download that snapshot, including answers. Avoid sensitive content. Use pseudonyms. This is independent practice and the browser reports scores. Do not use for graded tests.

## Deployment

Generate the Prisma client and deploy both additive Arcade migrations using the existing pipeline on a staging database first. The server database role must have access to the RLS-enabled tables. Memory-only servers return 503. Publish the static frontend alongside the API. The public student app targets api.gyakuteneigo.com outside localhost and 127.0.0.1. For isolated testing use the localhost Vite proxy or configure a staging API in app.js before building. Bump the matching cache names in app.js and sw.js on each shell release. Close prior arcade tabs to activate an update. QuizStrike is unchanged as a fallback.

## Student saves

Students need internet for the initial load. Keep the same alias, assignment code and private recovery key. Record the key in the game chooser after joining. On a personal browser opt in to Remember to enable the resume shortcut. Use Forget remembered sign-in in the recovery panel to remove that shortcut. On shared devices enter the key to resume. Omitting a key with no remembered profile starts a new player, even with the same alias. Use one device/tab at a time. Reuse a remembered profile across units for game continuity. On a new device restore the most recently played unit with the key before starting a new unit. Mastery and tickets belong to a single unit.

IndexedDB holds saves, questions and device credentials. The offline cache stores the shell and selected game modules. Unsynced changes need another visit to that assignment if the tab closes offline. Wait for Cloud saved before changing devices. Competing cloud writes are rejected. A fresh browser with the recovery key restores the last cloud copy, not the conflicting local changes. Deleting an assignment removes server data but cannot revoke downloaded copies. Clear site storage on shared computers after confirming cloud sync. No automatic retention period is configured.

## Verification

Run `node --test scripts/arcade/*.test.mjs`. Test a text set with at least two questions, two different teachers, wrong and correct answers, switching games, offline reload, reconnection, restoration from a clean profile, dashboard refresh and deletion. Confirm the school browser permits persistent site data and service workers. Check Render metrics during a real class before retiring any older modes.

## Action games

The last three entries in the save array are Slipstream Rally, Sky Post and Lantern Isles. Existing slots retain their original positions. The chooser draws previews of saved games. Keep that save order stable when changing the visual layout.

- Racing and platforming use 20 seconds of active play per ticket. Two tickets are awarded per correct answer. Unused time carries over. Losing focus pauses the simulation. Local checkpoints run every two active seconds and at pauses.
- Lantern Isles grants 12 successful edits or crafting actions per ticket. Switching islands, rotating and selecting materials are free. The three 11×11 maps have an eight-block height limit.
- Each game downloads on selection. Removing a module clears its offline cache entry for this device but leaves saves intact. A loaded module may remain in memory until the browser tab closes.

## Homework and solo missions

A student completes an assignment by meeting both the mastery percentage and minimum correct answer count. The optional due date is entered in teacher local time and displayed in each browser’s local time. Late work remains available. A deadline is a reminder. Arcade does not certify when students finished offline.

The teacher can rank the current report by mastery and then accuracy. This is a teacher-only snapshot, updated on refresh. The app sends changed saves about once a minute with a staggered interval, on reconnect, on hiding the tab or when requested. There is no multiplayer room, physics server or game socket in this flow.

All six built-in games work with the ticket system. Ten optional missions are disabled by default. Review external destinations in apps/web/public/arcade/library.js before enabling them. Three correct practice answers unlock a link and a speaking prompt. The student self-reports playing and speaking. External sites receive no assignment parameters, alias, learner responses or recovery keys from Arcade. They have their own content, account policies, analytics and save mechanisms. Only mission progress and self-reported completions synchronise through Arcade. External titles do not earn in-game items from Arcade or install in its offline cache.

SuperTux, X-Moto, ROTA, 2048, A Dark Room, Frozen Bubble and Rocks’n’Diamonds have browser destinations. HyperRogue links to a demo. OpenTTD and Shattered Pixel Dungeon link to download pages. Leave these disabled on devices without installation rights. Some destinations include other game modes. Select solo play when available.
