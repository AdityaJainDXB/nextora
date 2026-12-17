// Deleting a Google or Apple account: the provider popup must confirm it first. The Auth emulator
// stands in for both providers, so this checks the app's flow, not the real consent screens.
import { BASE, L, reporter, clearAll, users, getDocRaw, until, pageHelpers, watchErrors, launch } from './lib.mjs';
const { check, done } = reporter();
const errors = [];
const browser = await launch();

/** Clicks something that opens the emulator's sign-in popup and returns that window. */
async function popupFrom(page, button) {
  const [popup] = await Promise.all([page.waitForEvent('popup'), button.click()]);
  await popup.waitForLoadState();
  await popup.waitForTimeout(1500);
  return popup;
}

try {
  for (const [provider, label] of [['google', L.auth.google], ['apple', L.auth.apple]]) {
    await clearAll();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    watchErrors(page, provider, errors);
    const { go, btn } = pageHelpers(page);
    await go('/language'); await page.getByText('English', { exact: true }).first().click(); await page.waitForTimeout(500);
    await go('/auth');
    // Sign-up asks for age before it offers any way in.
    await page.locator('input:visible').first().fill('30');
    await btn(L.common.continue).click(); await page.waitForTimeout(2000);

    const popup = await popupFrom(page, page.getByRole('button', { name: label }));
    await popup.getByText('Add new account').click();
    await popup.getByText('Auto-generate user information').click();
    await popup.getByRole('button', { name: /Sign in with/ }).click();
    await page.waitForTimeout(6000);
    const [user] = await users();
    check(`${provider}: account created`, !!user && !!(await getDocRaw(`users/${user.localId}`)), page.url());

    const startDeleting = async () => {
      await page.goto(`${BASE}/privacy`); await page.waitForTimeout(4000);
      // Past the five minutes in which a fresh sign-in is enough.
      await page.evaluate(() => { const now = Date.now.bind(Date); Date.now = () => now() + 6 * 60_000; });
      await btn(L.privacy.delete).click(); await page.waitForTimeout(800);
    };

    await startDeleting();
    check(`${provider}: no password field`, (await page.locator('input[type="password"]').count()) === 0);
    const cancelled = await popupFrom(page, page.getByRole('button', { name: L.privacy.deleteConfirm, exact: true }).last());
    await cancelled.close();
    await page.waitForTimeout(12000);
    check(`${provider}: closing the popup deletes nothing`, (await users()).length === 1 && !!(await getDocRaw(`users/${user.localId}`)));

    await startDeleting();
    const confirm = await popupFrom(page, page.getByRole('button', { name: L.privacy.deleteConfirm, exact: true }).last());
    await confirm.locator('li').first().click();
    check(`${provider}: confirming deletes the account`, await until(async () => (await users()).length === 0, 30000));
    check(`${provider}: account document removed`, !(await getDocRaw(`users/${user.localId}`)));
    await context.close();
  }
} catch (e) {
  check('script error', false, e.message.split('\n')[0]);
  for (const page of browser.contexts().flatMap((c) => c.pages())) {
    await page.screenshot({ path: `shots/social-FAIL-${Math.random().toString(36).slice(2, 6)}.png` }).catch(() => {});
  }
}
await browser.close();
done(errors);
