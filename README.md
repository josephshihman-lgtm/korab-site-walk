# Korab Site Walk

A phone app (Progressive Web App) for recording lighting inventory on electrical site walks.
It is plain HTML, CSS and JavaScript, so it needs no installs or build tools.

## What works now (round 1)
- Site visits: create, edit, duplicate, delete; list of past visits
- Areas from quick presets or a typed name, with automatic numbering (Staircase #1, #2)
- Fixtures per area with big +/- counters; optional lamp type, watts, lamps per fixture, hours
- Emergency lights, and exit signs split into "already LED" and "not LED"
- Photos per area (camera or gallery) with an optional note
- Notes per area and per visit, with voice-to-text where the browser supports it (needs signal)
- Summary: inventory by area, inventory by type, and fixture details, with totals
- CSV export (opens in Excel / Google Sheets)
- Works fully offline: data in the phone's storage (IndexedDB), app cached by a service worker
- Dark high-contrast mode by default, light mode toggle; installable to the home screen

## Round 2 (done)
- Google sign-in and Drive sync (`js/sync.js`): folder "Korab Site Walks", one Google Sheet per visit
  (Inventory by area / Inventory by type / Details) and a "... - Photos" folder per visit.
  Syncs a few seconds after changes and when back online; status button in the top bar.
  Sync only writes to Drive; the phone's copy is never changed or deleted by it.
  Photos deleted on the phone go to the Drive bin. Deleting a visit keeps its Drive copy.
- Export / share: branded PDF summary (`js/pdf.js`), Excel .xlsx (`js/xlsx.js`), CSV. No outside libraries.

## Still to do
- Later: LED retrofit savings and BC Hydro calculator. The data already stores watts, lamps
  and hours per fixture line; `annualHours()` in `js/summary.js` is ready for this.

## Live app
https://josephshihman-lgtm.github.io/korab-site-walk/ (GitHub Pages, from the `main` branch of
github.com/josephshihman-lgtm/korab-site-walk). Every upload to `main` updates it within a minute or two.
Remember to bump `VERSION` in `sw.js` so phones fetch the new version.

## Google Cloud setup (done 2026-12-01)
- Project: **Korab Site Walk** (ID `korab-site-walk`), owned by the personal Gmail account
- APIs turned on: Google Drive API, Google Sheets API
- Sign-in screen (Google Auth Platform): External, **Testing** mode. Only listed test users can sign in;
  add more at console.cloud.google.com > Google Auth Platform > Audience > Test users
- OAuth client "Korab Site Walk web app" (Web application). Allowed origins:
  `https://josephshihman-lgtm.github.io` and `http://localhost:8770`. Client ID is in `js/config.js`.
  No client secret is used (the app signs in from the browser).
- Access asked for: `drive.file` only (the app sees only the files it creates)

## Run it on this computer
In PowerShell, from this folder:

    powershell -NoProfile -ExecutionPolicy Bypass -File serve.ps1

Then open http://localhost:8770 . Close the window to stop.

## Files
- `index.html`, `css/app.css` - page and look
- `js/app.js` - screens and buttons
- `js/presets.js` - the area and fixture lists (edit here to change the buttons)
- `js/summary.js` - totals; `js/export.js` - shared tables + CSV; `js/db.js` - storage on the phone
- `js/sync.js` - Google sign-in and Drive/Sheets sync; `js/config.js` - Google client ID and company details
- `js/pdf.js`, `js/xlsx.js` - PDF and Excel builders
- `sw.js` - offline cache. **Bump `VERSION` in sw.js whenever you change app files**, so phones get the update.
- `manifest.webmanifest`, `icons/` - home-screen install (`tools/make-icons.ps1` redraws the PNG icons)
- `serve.ps1` - local test server only (port 8770)
