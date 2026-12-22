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
Answered by Alexis Bruce on 2026-12-22 (now on the site): name spellings **Dominique Allen** / **Diamante Baldwin**; the vision draft is approved; no new bio from Negus Vu (the old-site bio stays); zone map = TPA's Google My Map, embedded on /about/#zone; staff without headshots show the TPA seal until headshots are taken (staff can upload them in the portal); Tuesday in the Community is 4–7 pm every Tuesday; CVI Fellowship has no public address (referral only) and no classes on major holidays; no impact-report PDFs and no home video for now; volunteer form fields stay as they are.

Still open:
1. **Tuesday in the Community address** — Alexis said it can be public but didn't give it. Add it to `src/assets/data/recurring.json` (`location`, `address`) once sent.
2. **Volunteer Agreement & Release Packet** — it's a link; the link itself hasn't been sent. Add it to /get-involved/ when it arrives.
3. **Major holidays** — no Fellowship on: New Year's Day, MLK Day, Memorial Day, Juneteenth, July 4, Labor Day, Thanksgiving and the day after, Christmas Eve, Christmas, New Year's Eve (weekend dates move to the nearest weekday). Defined in `majorHolidays()` in `src/assets/js/data.js`; confirm the list with TPA. Tuesday in the Community is NOT skipped on holidays.
4. **Headshots** — coming from TPA's photo shoot; staff upload them in the portal (Staff tab).
5. **Adopt The Block dates** — add as events in the portal.
6. **Photo permissions** — several photos show minors; permission not yet confirmed.
7. **Domain — DONE 2026-12-20.** Site is live at https://www.thepeoplesaction.org (GitHub Pages custom domain, HTTPS enforced). In Wix DNS for thepeoplesaction.org: A records → 185.199.108.153 / .109 / .110 / .111, `www` CNAME → hoyeneyi.github.io (previous Wix values: A 185.230.63.107/.186/.171, www → cdn3.wixdns.net). thepeoplesaction.com was NOT changed — it carries the Google Workspace email (MX → aspmx.l.google.com). Both domains stay registered at Wix (renew 2031 / 2029); no Wix site plan is needed.

## Firebase (connected 2026-12-20)
- Project **the-peoples-action-website** (console: https://console.firebase.google.com/project/the-peoples-action-website), Spark (free) plan, Firestore in nam5, Email/Password sign-in, `www.thepeoplesaction.org` authorized, `firebase/firestore.rules` published.
- Owned by Hafeez's personal Google account (oyeneyinhafeez@gmail.com) — his umich account can't create projects. **To do:** add a TPA Google account as Owner (Project settings → Users and permissions) so TPA isn't dependent on one person.
- Staff login: one shared user, info@thepeoplesaction.com (password set by Hafeez, never stored here). It is listed in `admins/{uid}`.
- No email alert on new messages: staff check the portal Inbox.
- `npm test` forces `FIREBASE_CONFIG` to null (static checks) or the local mock (admin checks); it never touches the real project.

## Still open from the first build
- Run Firestore rules in the emulator.
- Do **not** cancel the Wix account: it still holds both domain registrations and the DNS for the .com email. Only a Wix *site plan* is unnecessary.
