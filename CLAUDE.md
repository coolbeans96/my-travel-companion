# My Travel Companion: guide for Claude

An offline travel app (PWA) for phones: itinerary, maps, bookings, expenses,
shopping, packing, phrases. Installed from the website to the home screen,
no app store, no accounts. Live at https://coolbeans96.github.io/my-travel-companion/

## Working with the owner

- The owner has **no coding experience**. Explain in plain words, no jargon.
- **Push back** on ideas that add bloat, duplicate an existing feature or are
  more complicated than needed. Recommend one path, offer the lighter version
  first, then build what they decide.
- Advise on process too: plan before building, one feature per session,
  test on the phone before going live.
- **Don't deploy until the owner says so** ("put it live").
- Check changes in the browser with text (page text, measurements), not
  screenshots, unless asked.
- **Feature freeze from 29 December 2026** until the owner says it is over:
  bug fixes only, and only for things that are broken. Add no new saved
  fields. Note new ideas for later, and say so if the owner asks for one.
- **One chat at a time changes the app.** Before editing app code, check
  that no other chat is changing it (`git status`, and ask the owner if
  unsure). Editing trip data through the app is fine alongside.
- **Bugs:** make the bug happen first, then fix it, then show it is gone. If
  you can't make it happen, say so. After two failed tries at the same fix,
  stop and explain the options.
- **Sharing, saved data, money or access rules:** before building, tell the
  owner the worst case, how it is undone, and what an older app version does
  with the change. Have a fresh agent try to break it before going live.
- Problems found but not fixed go on the fixes list, never only in a chat.

### Habits to hold the owner to

The owner asked (25 December 2026) to be reminded of these and pushed on them.
Say it in one line at the moment it applies, then do what they decide.

- **Publish at most once a day.** Collect fixes on the list, choose the few that
  matter, build and test them one at a time, then publish them together. If they
  ask to publish again the same day, say so and suggest waiting. Two exceptions
  go out alone: urgent faults, and changes to sharing or saved data.
- **"Put it live" is its own message.** If new requests come with it, publish
  what was tested first, and take the new requests afterwards.
- **"Fix all" or "build all":** first suggest which few matter and why.
- **Before they approve anything risky,** give the worst case and the way back
  without waiting to be asked.
- After each publish, remind them to update every phone.

## Privacy rules (the repository is public)

- The repo holds **only the fictional demo trip** (`src/model/demo-trip.json`,
  Lisbon and Porto). Real trips live on the owner's devices and travel as
  `.trip.json` / `.trip.zip` files.
- `reference/` holds real trip data and is gitignored. **Never commit anything
  from it**, and never copy real trip names, places, hotels, dates or map
  positions into code, tests, examples or commit messages. Use neutral
  examples (Tokyo: Shibuya, Nara, Lisbon).
- Before every commit, search the changes for the real trip's place names
  (the owner's private notes list them) and check `git status`.
- The Firebase settings in `src/sync/config.ts` are public by design; access is
  enforced by `firestore.rules`. GitHub's "secret detected" alert for that key
  is a false positive.

## How it's built

Preact + TypeScript + Vite. Data on the phone in IndexedDB via Dexie.
Maps: Leaflet with OpenStreetMap (place lookups via Nominatim; map labels are in the local language, as free English tiles need a key). Weather: Open-Meteo.
Sharing: Firebase Firestore (free Spark plan) with anonymous sign-in per phone.

- `src/model/`: the trip format (`schema.ts`), checking imported files
  (`validate.ts`), new trips (`factory.ts`), the demo trip.
- `src/db/`: the database on the phone (`db.ts`, schema upgrades by version),
  saving trips and attachments (`trips.ts`), export and import (`files.ts`).
- `src/logic/`: plain functions with no screens (stops, today, expenses,
  places and areas, shopping, packing, day swaps). Most tests cover these.
- `src/features/<area>/`: the screens (itinerary, today, bookings, expenses,
  places, shopping, packing, phrases, share, trips, trip).
- `src/sync/`: live sharing. `merge.ts` merges edits item by item (three-way),
  `engine.ts` talks to Firestore. Viewers get `ReadOnlyError` on edits.
- `src/ui/`: shared pieces (dialogs and toasts, `Fold` boxes, maps, covers).
- `sw/sw.js`: the hand-written service worker for offline use; a Vite plugin
  fills in the list of files to save and a version, so phones get updates.
- `firestore.rules`: who may read and change shared trips. The owner pastes
  changes into the Firebase console by hand, so say so when they change.

Saved trip fields that are off or empty are left out rather than stored as
`false` (for example a stop's `done`), and `validate.ts` drops bad values.
Photos and files stay on the phone, except booking ticket files a member
ticks "Share with the group" for (milestone 7d, `src/sync/files.ts`): locked
with the trip's key on the phone, stored in Firestore in parts under
`shares/{id}/files`, up to 5 MB each and 50 MB per trip. Which files are
shared lives only in Firestore, not in the trip data, so older app versions
can't undo it.

## Commands

```
npm run dev        # dev server on port 5173
npm test           # unit tests (Vitest, tests/)
npm run typecheck  # TypeScript
npm run build      # typecheck + production build in dist/
npm run e2e        # build, then browser tests (Playwright, e2e/, phone size)
```

Run `npm test` and `npm run e2e` before committing. The browser tests start
from an empty browser each time, which opens with the demo trip.

## Deploying

Pushing `main` to GitHub runs `.github/workflows/deploy.yml`: unit tests,
build, browser tests, then publish to GitHub Pages. A failing test stops the
publish. Only push when the owner asks.

- Push from the owner's Terminal panel (`git push origin main`); Claude's own
  shell has no GitHub sign-in. Never push the local branch `local-history`.
- Confirm a deploy by checking the latest Actions run for the commit, then
  that the live `assets/*.js` file contains a new piece of text.
- Commit author: coolbeans96 (already set in git config).
- **Going back:** prefer a small fix. Otherwise re-run the last good publish
  in GitHub Actions. Never go back to before 691f36f: older versions drop
  the "To buy" status for the whole group.

## Not built yet

- Sharing receipts, cover photos or luggage photos: left out on purpose
  (milestone 7d covers booking ticket files only).
