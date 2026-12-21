# My Travel Companion

A travel companion that works offline: itinerary, maps, bookings, expenses,
shopping, packing, phrases and taxi cards. Install it to your phone's home
screen from the website — no app store, no account.

**Your trips stay on your device.** Nothing you enter is sent to a server.
To back up a trip or share it with someone travelling with you, export it as
a file; they import it into their own copy of the app.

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
