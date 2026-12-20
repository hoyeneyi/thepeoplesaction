# HANDOFF — The Peoples Action website

_Last updated: 2026-12-20 · branch `main` (deploys to https://www.thepeoplesaction.org)_

## State
Site rebuilt around TPA's December 2026 "Website Outline" doc (content + 27 photos + new seal artwork supplied by TPA).

- **Pages:** Home · About (mission, values from the seal, Know Our Zone, Meet the Staff) · Programs hub · Community Violence Intervention (`/programs/cvi/`) · Adopt The Block · CVI Athletics (`/programs/cvi-athletics/`) · CVI in School Mentoring (`/programs/cvi-mentoring/`) · Get Involved (volunteer interest form + live calendar) · Calendar (`/events/`) · Contact · Donate · 404.
- **Retired Wix-era pages** (`/peopleseconomy/`, `/detroitpeoplescommunity/`, `/peoplesarmy/`, `/peoplespolitics/`, `/houston/`, `/groups/`) are no longer in the outline. Their URLs still work: each is a noindex page that redirects to the closest new page.
- **Weekly schedule** lives in `src/assets/data/recurring.json` (CVI Fellowship Mon/Wed/Fri 4–8 pm; Tuesday in the Community, drop-in). It is expanded into dated occurrences on every calendar, with or without Firebase. Add holiday closures to `skipDates` (`"YYYY-MM-DD"`).
- **Event categories** (calendar filters + admin): CVI Fellowship, Tuesday in the Community, Adopt The Block, CVI Athletics, CVI in School Mentoring, Community Meeting.
- **Volunteer interest form** (`/get-involved/#volunteer`) saves to the same Firestore `messages` inbox as the contact form (age range and availability are folded into the message text, so the Firestore rules are unchanged). Without Firebase it falls back to a pre-filled email to info@thepeoplesaction.com.
- **Staff**: 9 people from TPA's doc. Only Negus Vu and Jacqueline Robinson have portraits; the others show a gold-initials monogram until headshots arrive. Admin "Import team" seeds the same 9.
- Photo galleries open in a keyboard-accessible lightbox.
- `npm test`: Playwright + axe across 11 pages × 5 widths, redirects, forms, lightbox, calendar, admin flow. In sandboxes without Playwright's own browser, run with `CHROME_PATH=/path/to/chrome npm test`.

## Needs TPA's input (placeholders or unverified)
1. **Vision statement** — TPA asked for a Vision section but didn't supply one. A draft is on /about/ (editable field `about.vision`): "We see a Detroit where young people are empowered…". Confirm or replace.
2. **Zone map** — the doc says "map below" but no map was attached. /about/#zone shows a "being finalized" panel (editable `about.zone.map`).
3. **Negus Vu** — the doc gives only "Executive Director"; the bio shown is the old website's. Confirm or send a new one.
4. **Name spellings** — doc has "Domonique" (heading) vs "Dominique" (bio) and "Dimaonte" (heading) vs "Diamante" (bio). Site uses **Domonique Allen** and **Diamante Baldwin**.
5. **Headshots** for the other 7 staff.
6. **Adopt The Block dates** — doc says dates exist but none were sent. Add them as events in the admin portal (category Adopt The Block).
7. **Holiday closures** for the weekly schedule (CVI Fellowship currently shows on Dec 25 / Jan 1).
8. **Photo permissions** — several photos show minors; TPA was asked to confirm permission and hasn't answered yet.
9. **Volunteer Agreement & Release Packet** — not supplied; the interest form tells volunteers TPA will send it.
10. **Home video** — doc mentions "maybe a video"; none supplied. YouTube is linked in the social band.
11. **Impact report PDFs** — the old Wix links now 404, so they were removed. Send the PDFs if they should be republished.
12. **Domain — DONE 2026-12-20.** Site is live at https://www.thepeoplesaction.org (GitHub Pages custom domain, HTTPS enforced). In Wix DNS for thepeoplesaction.org: A records → 185.199.108.153 / .109 / .110 / .111, `www` CNAME → hoyeneyi.github.io (previous Wix values: A 185.230.63.107/.186/.171, www → cdn3.wixdns.net). thepeoplesaction.com was NOT changed — it carries the Google Workspace email (MX → aspmx.l.google.com). Both domains stay registered at Wix (renew 2031 / 2029); no Wix site plan is needed.

## Firebase (connected 2026-12-20)
- Project **the-peoples-action-website** (console: https://console.firebase.google.com/project/the-peoples-action-website), Spark (free) plan, Firestore in nam5, Email/Password sign-in, `www.thepeoplesaction.org` authorized, `firebase/firestore.rules` published.
- Owned by Hafeez's personal Google account (oyeneyinhafeez@gmail.com) — his umich account can't create projects. **To do:** add a TPA Google account as Owner (Project settings → Users and permissions) so TPA isn't dependent on one person.
- Staff login: one shared user, info@thepeoplesaction.com (password set by Hafeez, never stored here). It is listed in `admins/{uid}`.
- No email alert on new messages: staff check the portal Inbox.
- `npm test` forces `FIREBASE_CONFIG` to null (static checks) or the local mock (admin checks); it never touches the real project.

## Still open from the first build
- Run Firestore rules in the emulator.
- Do **not** cancel the Wix account: it still holds both domain registrations and the DNS for the .com email. Only a Wix *site plan* is unnecessary.
