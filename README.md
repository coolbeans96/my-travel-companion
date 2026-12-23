# My Travel Companion

A travel companion that works offline: itinerary, maps, bookings, expenses,
shopping, packing, phrases and taxi cards. Install it to your phone's home
screen from the website — no app store, no account.

**Your trips stay on your device** unless you choose to share one. To back up
a trip, export it as a file.

**Sharing a trip** (Trip settings → Share with your travel group) copies that
trip to a private Firebase database and gives you an invite link. Anyone with
the link can ask to join; only people you approve can see the trip, and you can
turn the link off or stop sharing at any time. Photos stay on
each phone, and so do ticket files unless you choose to share them (locked). Access is enforced by `firestore.rules`; the Firebase settings in
`src/sync/config.ts` only name the project and are not secret.

This repository holds only the app and a fictional demo trip.

## Development

```
npm install
npm run dev      # local dev server
npm test         # tests
npm run build    # production build in dist/
```

Pushing to `main` builds and publishes the site with GitHub Pages
(see `.github/workflows/deploy.yml`).

Maps © OpenStreetMap contributors. Weather by Open-Meteo.
