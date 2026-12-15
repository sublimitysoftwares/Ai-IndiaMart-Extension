# IndiaMART Agent (Local Filtering)

Chrome extension (Manifest V3) for the IndiaMART Seller Portal. It reads the BuyLead cards, filters them locally with fixed rules, contacts the leads that qualify, and exports the leads in your Lead Manager to Excel. Everything runs inside the extension. There is no AI or external API. The Gemini integration was removed.

---

## Features

### Lead scraping
- Opens `https://seller.indiamart.com/bltxn/?pref=relevant` and reads the lead cards.
- Scrolls the leads list itself (not the whole page), so the leads stay visible while more cards load. It aims for about 75 cards per cycle.

### Filtering
Filters are set in the popup under **Settings** and checked in this order:
1. **Keywords (required):** the enquiry title must contain at least one keyword. If no keywords are set, every lead is rejected.
2. **State:** the location must be an Indian state. Leads with no location are not rejected.
3. **Minimum quantity:** the card must show a quantity at or above the minimum. Leads with no quantity are rejected. Only the number is checked; the unit is not.
4. **Categories (optional):** checked only when categories are set.
5. **Minimum order value (optional):** checked only when it is above 0 and the card shows an order value.

### Auto-contact
- Each qualified lead is contacted through IndiaMART's **Contact Buyer Now** → **Send Reply** flow, and the extension checks that the reply went through.
- **Daily limit: 5 contacts.** After that, qualified leads are saved but not contacted.
- **No repeat contacts:** a lead is not contacted again for 10 days. Expired or already-purchased leads go on a skip list.
- **Human-like pacing:** random reading delays, a few leads skipped at random each cycle, and mouse hover and movement before clicks.
- **Zero BuyLead balance:** auto-contact is suspended and resumes later.
- **Repeated errors:** the extension backs off for 5–10 minutes after 3 errors within 10 minutes.

### Schedule
- **One cycle** means scroll, filter, contact, then wait **a random 10–20 minutes** and reload the page for the next cycle.
- **Night pause, 12 AM to 6 AM** (computer's local time): no scrolling, no reloads and no contacting. It resumes on its own after 6 AM. A cycle that runs past midnight stops right away.

### Logs and exports (popup header)
| Button | What it does |
|---|---|
| **Export Logs (n)** / **Clear Logs** | Download or clear the passed leads log (JSON) |
| **Export Rejected (n)** / **Clear Rejected** | Download or clear the rejected leads log, with the reason for each rejection (JSON) |
| **Export Lead Manager Excel (n)** | Download every Lead Manager lead as `.xlsx` |

- **Lead Manager sync:** while an IndiaMART tab is open, the extension reads your Lead Manager every 3 minutes and keeps adding new leads to a stored list. The popup shows the last sync time or the sync error.
- **Excel columns:** Date, Client Name, Company Name, Phone No., Product Name, Client Requirement, Address, City, State, Conuntry, Email, Email 2nd, 2nd Phone No., Type. They match the client's sheet, including its "Conuntry" spelling.
- **No Clear button for Lead Manager, by design.** It is the full lead list, not a log. The sync only fetches contacts that changed, so cleared leads would not come back.

### Agent controls
- **Start Agent:** opens the BuyLeads page, or reuses an IndiaMART tab that is already open, and starts scraping, filtering and auto-contact.
- **Auto-Contact toggle:** turns contacting on or off.
- **Stop Agent:** always visible. It stops contacting, scrolling and reloads right away.

A background service worker checks every 2 minutes that the agent is still on in open IndiaMART tabs. It does not restart a cycle that is already running.

---

## Getting Started

### Prerequisites
- Node.js 18 or later
- npm 9 or later
- Google Chrome

### Install and build
```bash
npm install
npm run build   # type-check (tsc) + Vite build -> dist/
```

### Load into Chrome
1. Open `chrome://extensions/`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `dist/` folder.
4. Pin the extension to the toolbar.

**After every rebuild:** click reload on the extension in `chrome://extensions/`, then reload the IndiaMART tab.

### Usage
1. Log in to the IndiaMART Seller Portal in Chrome.
2. Open the popup, click **Settings**, and set the keywords, minimum quantity and minimum order value (categories are optional).
3. Click **Start Agent**.
4. Watch progress in the popup, or in the page console (logs start with `[Content]`).
5. Use the export buttons to download passed or rejected logs, or the Lead Manager Excel.
6. Click **Stop Agent** to stop everything.

---

## Development Notes

- **The manifest that ships is `public/manifest.json`.** The root `manifest.json` is an old copy.
- **Most of the logic is in `content.ts`:** scraping, filtering, contacting and scheduling.
- **Lead Manager code is in `leadManager/`:** the sync and the Excel export.
- **Selectors:** IndiaMART selectors and button text are in `constants/selectors.ts`. Timings, including the cycle interval and night pause, are in `constants/timing.ts`.
- **Content-script imports:** `content.ts` cannot use ES modules, so a custom Vite plugin inlines what it imports. Use plain named exports in `constants/` and `utils/`.
- **No tests or linter.** Test changes by building and loading `dist/` in Chrome.

---

## Scripts

```bash
npm run build   # Type-check and build the extension with Vite
npm run dev     # Vite watch build (no type-check)
```

---

## License

MIT © 2025
