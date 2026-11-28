/* Focus mode and counting up. Focus mode is the timer alone, filling the
   screen -- the rest of the desk stepped away, the plant big -- and Esc, the
   cross or the button again brings it all back. Counting up -- where pip
   starts -- the clock is the day's study, from zero each morning, with no
   end; every half hour a plant goes into the garden and a new one starts,
   without stopping; finish puts what was growing in the garden and starts the
   break; count up again goes back to sessions of a length. Both are
   remembered. */
const { chromium } = require('./browser');
const MIN = 60 * 1000;

(async () => {
  const b = await chromium.launch();
  const errs = []; let pass = 0, fail = 0;
  const check = (n, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want);
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${n}`); if (!ok) console.log(`        got  ${JSON.stringify(got)}\n        want ${JSON.stringify(want)}`);
    ok ? pass++ : fail++; };

  const ctx = await b.newContext({ viewport: { width: 1280, height: 820 } });
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push('PAGE: ' + e.message));
  p.on('console', m => { const t = m.text(); if (m.type() === 'error' && !/ERR_TUNNEL|ERR_CONN|Failed to load|fullscreen/i.test(t)) errs.push('CON: ' + t); });
  await p.clock.install({ time: new Date(2026, 10, 16, 16, 0) });
  await p.goto('http://127.0.0.1:8899/app/'); await p.clock.runFor(1500);
  const face = () => p.evaluate(() => document.getElementById('countdown').textContent);
  const hidden = sel => p.evaluate(s => getComputedStyle(document.querySelector(s)).display === 'none', sel);

  const line = () => p.evaluate(() => document.getElementById('stats').textContent);
  const picked = () => p.evaluate(() => [...document.querySelectorAll('#presets [aria-current="true"]')].map(b => b.textContent));
  const toast = () => p.evaluate(() => { const t = [...document.querySelectorAll('.toast-text')].pop(); return t ? t.textContent : null; });

  console.log('--- counting up the day: where pip starts ---');
  check('it starts from nothing, the day so far', [await face(), await p.evaluate(() => document.getElementById('phase').textContent),
    await p.evaluate(() => document.getElementById('countUp').getAttribute('aria-pressed'))], ['0:00', 'today', 'true']);
  check('no lengths to pick: plants come every half hour on their own', [await hidden('#presets'), await hidden('#minus'), await line()],
    [true, true, 'a new plant every half hour of study']);
  await p.click('#startPause'); await p.clock.runFor(500);
  await p.clock.fastForward(10 * MIN); await p.clock.runFor(1200);
  check('ten minutes in, it says ten minutes', /^10:0\d$/.test(await face()), true);
  check('and when the next plant is due', await line(), 'next plant in 20m');
  check('the button beside pause finishes it', await p.evaluate(() => document.getElementById('reset').textContent), 'finish');
  await p.clock.fastForward(25 * MIN); await p.clock.runFor(1500);
  check('half an hour in, a plant goes into the garden', [await p.evaluate(() => Garden.count()), await p.evaluate(() => Garden.last().mins), /into your garden$/.test(await toast())],
    [1, 30, true]);
  check('and the clock carries on, a new seed growing', [/^35:0\d$/.test(await face()), await p.evaluate(() => document.body.dataset.status),
    await p.evaluate(() => +document.querySelector('#potNow svg').dataset.g < 0.3), await line()], [true, 'running', true, 'next plant in 25m · 1 plant today']);
  await p.clock.fastForward(105 * MIN); await p.clock.runFor(1500);
  check('away for a while, it catches up: a plant for every half hour', [/^2:20:0\d$/.test(await face()), await p.evaluate(() => Garden.count()),
    await p.evaluate(() => Garden.weeks()[0].plants.map(x => x.mins))], [true, 4, [30, 30, 30, 30]]);
  check('the line says the next one is ten minutes off, and how many today', await line(), 'next plant in 10m · 4 plants today');
  await p.click('#reset'); await p.clock.runFor(800);
  check('finish: what was growing goes into the garden', [await p.evaluate(() => Garden.count()), await p.evaluate(() => Garden.last().mins)], [5, 20]);
  check('and the break begins, counting down', [await p.evaluate(() => document.body.dataset.mode), /^(10:00|9:5\d)$/.test(await face())], ['break', true]);
  await p.click('#reset'); await p.clock.runFor(500);
  check('after it, the clock is still the day so far, not zero', /^2:20:0\d$/.test(await face()), true);

  console.log('\n--- too short to grow ---');
  await p.click('#startPause'); await p.clock.runFor(500);
  await p.clock.fastForward(2 * MIN); await p.clock.runFor(1000);
  await p.click('#reset'); await p.clock.runFor(500);
  check('two minutes, finished: nothing grown, no break, the two minutes counted', [await p.evaluate(() => Garden.count()), await p.evaluate(() => document.body.dataset.mode),
    /^2:22:0\d$/.test(await face())], [5, 'focus', true]);

  console.log('\n--- remembered, and a new day ---');
  await p.reload(); await p.clock.runFor(1500);
  check('after a reload it still counts up, from where the day was', [/^2:22:0\d$/.test(await face()),
    await p.evaluate(() => document.getElementById('countUp').getAttribute('aria-pressed'))], [true, 'true']);
  await p.clock.fastForward(12 * 60 * MIN); await p.clock.runFor(1500);
  check('the next morning it starts from zero again', await face(), '0:00');
  await p.click('#countUp'); await p.clock.runFor(300);
  check('count up again goes back to counting down, the lengths back', [await face(),
    await p.evaluate(() => document.getElementById('countUp').getAttribute('aria-pressed')), await picked(), await hidden('#presets')], ['30:00', 'false', ['30'], false]);
  await p.locator('#presets button', { hasText: '45' }).click(); await p.clock.runFor(300);
  check('and the lengths are lengths again', await face(), '45:00');

  console.log('\n--- focus mode ---');
  await p.click('#zenBtn'); await p.clock.runFor(800);
  check('the rest of the desk steps away', [await hidden('.top'), await hidden('.plan-card'), await hidden('.tasks-card')], [true, true, true]);
  check('the timer fills the screen', await p.evaluate(() => { const r = document.querySelector('.bar').getBoundingClientRect();
    return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }), [0, 0, 1280, 820]);
  check('with the plant big in the middle', await p.evaluate(() => document.getElementById('potNow').getBoundingClientRect().height > 820 * 0.35), true);
  check('and only what a session needs', [await hidden('.sill'), await hidden('.timer-lengths'), await hidden('.today-line'), await hidden('#zenExit')],
    [true, true, true, false]);
  await p.click('#startPause'); await p.clock.runFor(800);
  check('start works from here', await p.evaluate(() => document.body.dataset.status), 'running');
  await p.click('#potNow'); await p.clock.runFor(400);
  check('the plant is just the plant here: no garden', await p.evaluate(() => document.body.classList.contains('garden-open')), false);
  await p.keyboard.press('Escape'); await p.clock.runFor(400);
  check('Esc brings the desk back, still running', [await hidden('.tasks-card'), await p.evaluate(() => document.body.dataset.status)], [false, 'running']);
  await p.keyboard.press('f'); await p.clock.runFor(400);
  check('f goes back in', await p.evaluate(() => document.body.classList.contains('zen')), true);
  await p.click('#zenExit'); await p.clock.runFor(400);
  check('and the cross comes out', await p.evaluate(() => document.body.classList.contains('zen')), false);
  await p.click('#menuBtn'); await p.click('#fullBtn'); await p.clock.runFor(400);
  check('the menu has it as well', await p.evaluate(() => document.body.classList.contains('zen')), true);
  await p.keyboard.press('Escape'); await p.clock.runFor(300);

  console.log('\n--- on a phone ---');
  const q = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  q.on('pageerror', e => errs.push('PHONE: ' + e.message));
  await q.goto('http://127.0.0.1:8899/app/'); await q.waitForTimeout(1200);
  await q.click('#zenBtn'); await q.waitForTimeout(700);
  check('it fits a phone, nothing off the edge', await q.evaluate(() => {
    const els = ['#potNow', '#countdown', '#startPause', '#zenExit'].map(s => document.querySelector(s).getBoundingClientRect());
    return els.every(r => r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight); }), true);

  console.log('\n--- a fresh desk, and one from before ---');
  async function desk(state) {
    const c = await b.newContext({ viewport: { width: 1280, height: 820 } });
    if (state) await c.addInitScript(`(() => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
      localStorage.setItem('pip.state.v1', ${JSON.stringify(JSON.stringify(state))}); })()`);
    const d = await c.newPage();
    d.on('pageerror', e => errs.push('DESK: ' + e.message));
    await d.clock.install({ time: new Date(2026, 10, 16, 9, 0) });
    await d.goto('http://127.0.0.1:8899/app/'); await d.clock.runFor(1500);
    return d;
  }
  const look = d => d.evaluate(() => [document.getElementById('countdown').textContent, document.getElementById('countUp').getAttribute('aria-pressed')]);
  const fresh = await desk();
  check('a new desk counts up the day', await look(fresh), ['0:00', 'true']);
  await fresh.click('#startPause'); await fresh.clock.runFor(500);
  await fresh.clock.fastForward(50 * MIN); await fresh.clock.runFor(1500);
  check('and runs past half an hour, a plant grown on the way, no break', [/^50:0\d$/.test((await look(fresh))[0]),
    await fresh.evaluate(() => [document.body.dataset.mode, document.body.dataset.status, Garden.count()])], [true, ['focus', 'running', 1]]);
  const before = await desk({ settings: { countUp: false, focusMs: 45 * MIN }, mode: 'focus', status: 'idle', duration: 45 * MIN, remaining: 45 * MIN });
  check('a desk from before, between sessions, counts up too, from now on', await look(before), ['0:00', 'true']);
  await before.reload(); await before.clock.runFor(1500);
  await before.click('#countUp'); await before.clock.runFor(300);
  await before.reload(); await before.clock.runFor(1500);
  check('and turned off, it stays off, its length as it was', await look(before), ['45:00', 'false']);
  const midway = await desk({ settings: { countUp: false, focusMs: 45 * MIN }, mode: 'focus', status: 'paused', duration: 45 * MIN, remaining: 20 * MIN, seed: 'mid', grown: 25 * MIN });
  check('one in the middle of a session is left to finish it', await look(midway), ['20:00', 'false']);
  await midway.click('#reset'); await midway.clock.runFor(500);
  await midway.reload(); await midway.clock.runFor(1500);
  check('and counts up the next time it is opened between them', await look(midway), [await midway.evaluate(() => document.getElementById('countdown').textContent), 'true']);

  console.log(`\n${pass} passed, ${fail} failed, ${errs.length} console errors`);
  errs.slice(0, 5).forEach(e => console.log('  !', e));
  await b.close();
  process.exit(fail || errs.length ? 1 : 0);
})();
