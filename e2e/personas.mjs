// Each persona choice must change Home (title, intro, shortcuts), Ask (suggested questions) and Guides (order).
// Run against the emulators and the web build on :8082. Saves screenshots to e2e/shots/persona-*.png.
import { chromium } from 'playwright';
import { L, OUT, pageHelpers, reporter, signUpUI, tr, watchErrors } from './lib.mjs';

const { check, done } = reporter();
const b = await chromium.launch();
const errors = [];
const firstGuide = { justArrived: 'timeline', family: 'schools', moving: 'property', belong: 'events', guide: 'events' };
const shortcut = { justArrived: 'guides.card_timeline', family: 'guides.card_schools', moving: 'guides.card_property', belong: 'events.meetups', guide: 'home.matchesCta' };

for (const persona of ['justArrived', 'family', 'moving', 'belong', 'guide']) {
  const a = persona === 'guide' ? 'volunteer' : persona;
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const pg = await ctx.newPage();
  watchErrors(pg, persona, errors);
  const { go } = pageHelpers(pg);
  const email = `persona-${a}-${Date.now()}@example.com`;
  await signUpUI(pg, { name: `P ${a}`, persona, email, verify: false });
  // The first save on a cold emulator can take longer than signUpUI waits.
  await pg.waitForURL(/\/home/, { timeout: 45000 });
  await go('/home');
  await pg.getByText(L.home[`title_${a}`], { exact: true }).first().waitFor({ timeout: 30000 }).catch(() => {});
  check(`${a}: Home title`, await pg.getByText(L.home[`title_${a}`], { exact: true }).count() > 0);
  check(`${a}: Home intro`, await pg.getByText(L.home[`intro_${a}`], { exact: true }).count() > 0);
  await pg.screenshot({ path: `${OUT}persona-${a}-home.png` });
  const sc = pg.getByRole('button', { name: tr(shortcut[persona]) }).first();
  check(`${a}: first shortcut`, await sc.count() > 0);
  if (await sc.count()) { await sc.scrollIntoViewIfNeeded(); await pg.waitForTimeout(400); await pg.screenshot({ path: `${OUT}persona-${a}-shortcuts.png` }); }
  await go('/ask');
  await pg.getByText(L.ask[`q_${a}_1`], { exact: true }).first().waitFor({ timeout: 30000 }).catch(() => {});
  check(`${a}: Ask suggestions`, await pg.getByText(L.ask[`q_${a}_1`], { exact: true }).count() > 0);
  await pg.getByText(L.ask[`q_${a}_1`], { exact: true }).first().scrollIntoViewIfNeeded().catch(() => {});
  await pg.screenshot({ path: `${OUT}persona-${a}-ask.png` });
  await go('/guides');
  await pg.getByText(L.guides.card_timeline, { exact: true }).first().waitFor({ timeout: 30000 }).catch(() => {});
  const titles = await pg.getByText(new RegExp(`^(${Object.keys(firstGuide).map((k) => L.guides[`card_${firstGuide[k]}`]).join('|')}|${L.guides.card_services}|${L.guides.card_offers}|${L.guides.card_explore})$`)).allTextContents();
  check(`${a}: Guides first card`, titles[0] === L.guides[`card_${firstGuide[persona]}`], titles.slice(0, 3).join(' / '));
  await pg.screenshot({ path: `${OUT}persona-${a}-guides.png` });
  await ctx.close();
}

await b.close();
done(errors);
