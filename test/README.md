# Tests

Browser tests driven by Playwright. The sync ones stand up a fake Supabase --
a shared in-memory database over HTTP that assigns `updated` from its own
counter, exactly as the trigger in `supabase/schema.sql` does -- so two real
browsers can be pointed at it and the cases worth testing become reproducible
without a Supabase project.

    npm install playwright          # or have it installed globally
    npx http-server -p 8899 -s &    # serve the site

    node test/twodevice.js    two devices: concurrent edits, deletes, offline queue
    node test/migrate.js      the old single document becoming rows
    node test/accounts.js     the account pages: making one and the welcome, in and out, a forgotten password, deleting it
    node test/landing.js      the front page, and the app at its new address
    node test/offline.js      the service worker, with the network switched off
    node test/update.js       a pushed fix reaching a browser that already has it
    node test/calendar.js     a Google-format calendar read in: repeats, skips, moves, timezones
    node test/ai.js           the AI on your own server: notes into tasks, links, tonight planned and checked, up next following it, when it asks
    node test/puter.js        the AI through Puter (the default): connecting, two models and a judge, the week, notes for today or the week
    node test/groq.js         the AI on your own Groq key: checked before it is kept, kept in the browser only, two models and a judge
    node test/garden.js       a session grows a plant, five in a week a tree; kept, synced, a new week
    node test/rarity.js       rarer plants: the odds, turning rarer mid-session, luck, rarer trees, the collection
    node test/zen.js          focus mode: the timer alone, full screen; counting up the day (the default), a plant every half hour, finishing, remembered, older desks
    node test/behind.js       a database a version behind: links kept, then sent once schema.sql is run
    node test/undo.js         undo, and the bin
    node test/findweek.js     searching, and the week
    node test/sorting.js      the five orders, both directions, inside a split
    node test/narrow.js       nothing spills, 260px up, alone and in the frame
    node test/deadlines.js    typed days including typos, and the due picker, which goes under its row
    node test/queue.js        what to do now, and the hours being optional
    node test/tagsview.js     every tag on screen at once, at five sizes; tiles as big as what is in them; counts that agree
    node test/progress.js     how far in a task is, and what that changes
    node test/practice.js     practice tags, and the queue not repeating itself
    node test/aim.js          how much today needs to hold, and when it is too much
    node test/pacing.js       the three rows as roles: now, a change of gear, a quick one
    node test/tonight.js      time till bed, and an evening planned to it
    node test/basics.js       the writing is readable, and clicking away is not a new block
    node test/sweep.js        every control, once, looking for console errors

Each exits non-zero on a failed check or any console error.
