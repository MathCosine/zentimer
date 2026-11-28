# pip

A study desk that plans your evening: your tasks, a timer, and tonight laid out before
bedtime. It works around your calendar, notices what has to come first, and still makes
room for practice. Every study session grows a plant, and five in a week grow into a tree.

Static files on GitHub Pages, no build step. Everything lives in the browser first; with an
account it syncs through Supabase, one row at a time, and the AI and the calendar work
through that account.

## Pages

| | |
|---|---|
| `/` | the front page, with the real desk running in a frame |
| `/app/` | the desk |
| `/account/` | sign in, make an account, forgotten password, your account |
| `/welcome/` | a minute of setting up: classes, practice, bedtime, calendar, a note for the AI |
| `/privacy.html` | what it stores, and what the AI is sent |

## Setting it up

| | |
|---|---|
| [`supabase/README.md`](supabase/README.md) | the database: run `supabase/schema.sql` (safe to run again after every update) |
| [`docs/ACCOUNTS.md`](docs/ACCOUNTS.md) | redirect URLs, and the optional "continue with Google" |
| [`docs/AI.md`](docs/AI.md) | the AI: Puter needs nothing; the optional own-server AI needs two free keys |
| [`docs/CALENDAR.md`](docs/CALENDAR.md) | the calendar relay, and where people find their iCal link |

## The AI

By default through [Puter](https://puter.com): each person connects their own free Puter
account, so there is no key and no server to run. Or, optionally, Groq and Gemini through an
Edge Function on your own Supabase project. Either way two models answer at once, each
answer is checked against what pip actually has, and when they disagree a third call judges
between them.

- **✦ by the add box** turns a note, or a pasted class page, into task cards: class, due
  date, minutes and what comes first. You fix them or leave some out, then add them.
- **Tonight's plan** is written by the AI from your tasks, deadlines, calendar, bedtime and
  "about you, right now" in settings. Every step is checked: made-up tasks are dropped,
  nothing comes before what it needs, and anything due tomorrow goes in even if it was left
  out. On its own it plans once a day, the first time pip is open from 5am; after that only
  when you press ↻ (which says **update** once something has changed) or tell it something.
  Whenever it can't answer, the rule-based planner takes over, as before.
- **The week.** **week** in the day row shows the next seven days: how much homework
  each holds against the time it has after school and around your calendar, big work
  spread out, a day that is too full marked, and the AI's note on what it moved.
- **Do this first.** A task can need others finished first. The reading takes on the quiz's
  deadline, and the quiz waits behind it. The AI suggests links it notices; you accept them.

## The shape of it

The page fills whatever window you give it, so it works docked as a strip down the side of
a monitor as well as full width:

- **narrow** — one column: the time and two buttons (alarms, and the gear), the
  timer, tonight (bars, up next, the day), then the task list taking whatever height is
  left and scrolling on its own.
- **900px and wider** — two columns: the timer and tonight on the left, the task list full
  height on the right.

Buttons squish when pressed, ticks pop, rows slide to their new places, finishing the
evening's homework gets a little confetti, and all of it stands down under "reduce motion".

## Tasks

- **Lists** down the top (`everything`, `School`, `Extracurricular`, plus any you add), a
  search box that is always there, the tag tiles button, and one more button for sort,
  split, finished tasks, paste and new list. **Tags** sit underneath as filter chips.
- **Tags come for free**: type `PHY Workbook Week 5` and it tags itself `PHY`. Anything
  starting with a short capitalised word does. `paste` takes a whole list at once, one per
  line, which is how you move in from Google Tasks.
- **Repeat** daily, on weekdays, or weekly — the daily ones come back each morning and are
  ticked off per day, so yesterday's tick doesn't clear today's. Give a repeat **a time and a
  length** and it lays itself on the timeline every day it's due. Move it and it stays where
  you put it; throw it off and it stays off for that day.
- **Due dates** are optional. Overdue goes red; today and tomorrow say so.
- **Tap a task** and the row opens into an editor in place — title, tags, due date, repeat,
  time, length, which list. No dialogs anywhere in the app: pasting a batch, naming a list and
  naming a block all happen inline.

## Today's plan

A timeline of the day, snapped to 15 minutes.

- **Any day, not just this one.** `‹` and `›` step through days — plan tomorrow tonight,
  or look back at yesterday. The day pill turns yellow when you're away from today; tap it
  (or *back to today*) to return. The timer always keeps tracking *today's* blocks, whatever
  day you happen to be looking at.
- It sizes itself to the window — a tall dock gets a tall timeline, a short one gets less,
  and opening it on a short screen borrows the today/alarms row rather than crushing the list.
- Tucked away it shows a few hours either side of now, with a red line for the time.
- **Rest the pointer on it and it grows**, smoothly, taking room from the list below rather
  than covering it. Passing through on your way somewhere else won't trigger it. The ▣ pin
  keeps it open; `esc` or moving away closes it.
- `+` on a task drops it in the next free slot. On empty timeline, **drag out the length you
  want** — a dashed preview follows the pointer with its times — or just tap for half an hour.
  Either way the name box is already waiting for you.
- Drag a block to move it, drag its bottom edge to make it longer. Click one to get the bar:
  rename, ±15 minutes, finished, remove.
- The bar above it always says what you should be doing now, or what's next.

### When something runs long

The block you're in turns amber the moment it should have ended, and the bar says how far
over you are with one button to **push the rest of the day back by that much** — so the
plan follows what actually happened rather than quietly becoming a lie. It only counts as
running over for an hour and a half; after that it's just an unfinished block from earlier
and stops nagging.

## The timer

It starts out counting up today's study, with a new plant every half hour (see "Focus mode,
and counting up" below); tap **count up** for the pomodoro instead — 15 / 30 / 45 / 60 / 90 /
120, then a 10-minute break. Either way it knows what you're on. Whatever block is running shows under the ring, and the time you
spend is logged against that task.

## The garden

Starting a session plants a seed in the pot beside the timer, and it grows while you focus:
a sprout, then leaves, then buds, then flowers — the longer the session, the further it gets
(about two hours grows one all the way). When the session ends, the plant goes into your
garden; a session stopped early keeps what it grew, and anything under five minutes grows
nothing. Each is drawn from the session's own seed, so no two are quite alike.

Some plants are rarer than others. There are nineteen kinds in four rarities:

| rarity | plants |
| --- | --- |
| common | fern, snake plant, pothos, succulent, cactus, daisy, lavender |
| uncommon | tulip, sunflower, monstera, aloe, lucky bamboo, strawberry |
| rare | orchid, bonsai, peace lily |
| legendary | moonflower, lotus, golden fern |

Every fifteen minutes of a session is a roll for something rarer, so the plant can turn into
a rarer one while you watch (it says so). A 25-minute session is about a one-in-three chance
of better than common and about one in seventy of legendary; a two-hour one is better than
common almost every time, and rare or legendary nearly half the time. Studying more in a week
adds luck — up to +60% at twenty hours in the last seven days.

Five plants in a week grow into a tree, as big as those five sessions were long, and every
tree stays in your grove. Most are oaks, pines, birches and maples; a rare plant among the
five (or six hours of sessions in them) grows a cherry tree or a willow, and a legendary one
the golden ginkgo.

The **collection** tab in the garden shows every kind: the ones you have found, full grown,
with how many; the rest only as shapes, waiting.

This week's plants sit in a row under the timer; the pot, that row, or `g` opens the whole
garden. It is kept in the browser and, signed in, with your account, so every device grows
the same one. The plants are drawn in `assets/plants.js`; the garden is `assets/garden.js`.

## Focus mode, and counting up

The corner button on the timer (or ⚙ → **focus mode**, or `f`) makes the timer the whole
screen: the plant, big, with the time, what it is for, and start. The rest of the desk steps
away, and it goes full screen where the browser allows. `Esc` or the × brings it all back.

pip starts **counting up**: the clock is how long you have studied today. It starts at 0:00
each day, runs whenever you are focusing (sessions of a length earlier in the day count too),
and has no end. Every half hour of it, the plant that has been growing goes into the garden
and a new one is planted, without stopping; the line under the clock says when the next is
due. **finish** puts what was growing into the garden and starts a break. Tap **count up** to
turn it off, for sessions of a set length (15 to 120 minutes, each growing one plant), and
again to turn it back on. A desk from before this starts counting up too, the next time it is
opened between sessions.

## Everything else

Alarms (the clock button, which wears the next one's time) with a full-screen ring, and
behind the gear: your account and whether it is synced, then settings, sound,
notifications, night mode, full screen. `space` start, `r` reset, `a` alarm,
`g` garden, `f` focus mode, `t` theme, `,` settings.

## Files

```
index.html                    the front page
app/index.html                the desk
account/index.html            signing in, and your account
welcome/index.html            the first minute
assets/style.css              palette, layout, components, the feel of it
assets/pages.css              the account and welcome pages
assets/landing.css            the front page
assets/config.js              sync settings (and google: true for Google sign-in)
assets/store.js               the data: lists, tags, tasks, links, blocks, logs
assets/sync.js                rows up and down to Supabase
assets/plan.js                the planner: list, tonight, up next, timeline, week
assets/ai.js                  asking the AI (Puter, or your server), and when
assets/ai-brain.js            what the AI is asked, and how its answers are checked
assets/calendar.js            your calendar, read in
assets/motion.js              the small movements
assets/app.js                 clock, timer, breaks, alarms, the top buttons
assets/settings.js            the settings page
assets/account.js             the account page
assets/welcome.js             the welcome
assets/plants.js              the plants and trees, drawn
assets/garden.js              the garden: plants kept, weeks grown into trees
supabase/schema.sql           the tables, row-level security, the AI allowance
supabase/functions/ai         the AI relay (Groq + Gemini)
supabase/functions/calendar   the calendar relay
test/                         Playwright suites (see test/README.md)
```
