# Deima does

A personal goal tracker that installs on an Android phone like an app (PWA).
Single user. Dark mode. Data stays on the phone.

**App:** https://deima17.github.io/deima-does/

## Pages
- **Today**: what is left today. Done items sink. Workout card with Change.
- **Plan**: calendar. Week (default), Day, Month. Scroll up = past, down = future.
  Tap an empty slot to add. Tap a block to edit. Press and hold a block: handles appear,
  keep holding and drag to move it; drag a handle to move the start or end. Undo at the top.
- **Wishes**: long term (deadline), short term (moves to the next day until done),
  ongoing (rhythm, a missed day is lost), If free time, Missed (delete or reschedule).
- **Study**: one colour per course or project, hours done, 5-day gap warning
  (dismiss = never again for that gap), reality check per session, lecture import (.ics).
- **Body**: pill cycle (21 + 7, skip a break), month calendar: green outline = pill taken,
  pink outline = break, purple fill = emotion average (0 to 5, unlogged = 0),
  filled heart = sex, hollow heart = masturbation, red drop = period, dot = spotting.
- **Food**: permanent grocery list by section (ticked items move to "Have"), recipes.
- **Sport** (from Today): workout types, weekly plan with packages, last 4 weeks kept %.

## Notifications
Timed pushes (water, pill, workouts, timed to-dos, Sunday planning) come from a free
Cloudflare Worker in `worker/`. The phone sends the next 14 days of reminders; the
Worker's Durable Object wakes at each one. Buttons: Drank / Taken / Done / Remind later
(7 min, max 3 times for water).

Deploy: add repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`,
then run the "Deploy notification server" action. Paste the workers.dev address
into the app's Settings and tap Turn on.

## Code
Plain HTML, CSS and JavaScript modules. No build step.
`js/views/*` are the pages, `js/logic.js` holds the rules, `sw.js` handles offline and notifications.
