# Gyakuten Arcade pilot

The teacher home panel assigns a snapshot of a teacher-owned text set. Scan its QR code or enter the 10-character code at /arcade/. Anyone with the code can download that snapshot, including answers. Avoid sensitive content. Use pseudonyms. This is independent practice and the browser reports scores. Do not use for graded tests.

## Deployment

Generate the Prisma client and deploy the additive migration using the existing pipeline on a staging database first. The server database role must have access to the RLS-enabled tables. Memory-only servers return 503. Publish the static frontend alongside the API. The public student app targets api.gyakuteneigo.com outside localhost and 127.0.0.1. For isolated testing use the localhost Vite proxy or configure a staging API in app.js before building. Bump the service worker cache name on each shell release. Close prior arcade tabs to activate an update. QuizStrike is unchanged as a fallback.

## Student saves

Students need internet for the initial load. Keep the same alias, assignment code and private recovery key. Record the key in the game chooser after joining. On a personal browser opt in to Remember each time. On shared devices enter the key to resume. Omitting a key with no remembered profile starts a new player, even with the same alias. Use one device/tab at a time. Reuse a remembered profile across units for game continuity. On a new device restore the most recently played unit with the key before starting a new unit. Mastery and tickets belong to a single unit.

IndexedDB holds saves, questions and device credentials. Only the shell is cached by the scoped service worker. Unsynced changes need another visit to that assignment if the tab closes offline. Wait for Cloud saved before changing devices. Competing cloud writes are rejected. A fresh browser with the recovery key restores the last cloud copy, not the conflicting local changes. Deleting an assignment removes server data but cannot revoke downloaded copies. Clear site storage on shared computers after confirming cloud sync. No automatic retention period is configured.

## Verification

Run node --test scripts/arcade/games.test.mjs. Test a text set with at least two questions, two different teachers, wrong and correct answers, switching games, offline reload, reconnection, restoration from a clean profile, dashboard refresh and deletion. Confirm the school browser permits persistent site data and service workers. Check Render metrics during a real class before retiring any older modes.

## Action games

The last three entries in the save array are Slipstream Rally, Sky Post and Lantern Isles. Existing slots retain their original positions. The chooser draws previews of saved games. Keep that save order stable when changing the visual layout.

- Racing and platforming use 20 seconds of active play per ticket. Two tickets are awarded per correct answer. Unused time carries over. Losing focus pauses the simulation. Local checkpoints run every two active seconds and at pauses.
- Lantern Isles grants 12 successful edits or crafting actions per ticket. Switching islands, rotating and selecting materials are free. The three 11×11 maps have an eight-block height limit.
- All scripts are included in the scoped offline shell. No game engine, artwork, music or SDK downloads are required. Run node --test scripts/arcade/*.test.mjs for both game suites.
