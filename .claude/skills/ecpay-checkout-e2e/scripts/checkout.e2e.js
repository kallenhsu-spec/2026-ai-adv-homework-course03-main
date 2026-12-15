// E2E: login -> add to cart -> checkout -> ECPay (staging) credit card -> back to the shop, order paid.
// Run through scripts/run.sh (it prepares Playwright, the server and OUT_DIR).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const TARGET_URL = (process.env.TARGET_URL || 'http://localhost:3001').replace(/\/$/, '');
const OUT_DIR = process.env.OUT_DIR;
const HEADLESS = process.env.HEADLESS === '1';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@hexschool.com';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '12345678';

// ECPay public staging test card (https://developers.ecpay.com.tw). Never use a real card.
const CARD = { parts: ['4311', '9522', '2222', '2222'], mm: '12', yy: '30', cvv: '222' };
const HOLDER = { name: 'WANG XIAO MEI', phone: '0912345678', email: 'mei@example.com' };
const RECIPIENT = { name: '王小美', email: 'mei@example.com', address: '台北市大安區和平東路 100 號' };
const STAGING_HOST = 'payment-stage.ecpay.com.tw';

if (!OUT_DIR) throw new Error('OUT_DIR is required (run via scripts/run.sh)');
fs.mkdirSync(OUT_DIR, { recursive: true });

const steps = [];
let page;
let orderId = null;

async function step(title, fn) {
  const n = String(steps.length + 1).padStart(2, '0');
  const slug = title.replace(/[^\w一-龥]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  const file = `${n}-${slug}.png`;
  const t0 = Date.now();
  const rec = { n, title, status: 'passed', screenshot: file, note: '', ms: 0 };
  steps.push(rec);
  try {
    rec.note = (await fn()) || '';
  } catch (e) {
    rec.status = 'failed';
    rec.note = e.message.split('\n')[0];
    throw e;
  } finally {
    rec.ms = Date.now() - t0;
    await page.screenshot({ path: path.join(OUT_DIR, file), fullPage: true }).catch(() => {});
    console.log(`${rec.status === 'passed' ? 'PASS' : 'FAIL'} ${n} ${title}${rec.note ? ' - ' + rec.note : ''}`);
  }
}

// ECPay computes the card number from key events, so `fill()` leaves it "empty". Type like a person.
async function typeInto(sel, value) {
  const el = page.locator(sel);
  await el.click();
  await el.pressSequentially(value, { delay: 70 });
}

function writeReport(ok, error) {
  const rows = steps
    .map((s) => `| ${s.n} | ${s.title} | ${s.status === 'passed' ? 'PASS' : 'FAIL'} | ${(s.ms / 1000).toFixed(1)}s | ${s.note.replace(/\|/g, '/')} |`)
    .join('\n');
  const shots = steps.map((s) => `### ${s.n} ${s.title}\n![${s.title}](${s.screenshot})`).join('\n\n');
  const md = `# ECPay checkout E2E report\n\n- Result: **${ok ? 'PASSED' : 'FAILED'}**${error ? ` (${error})` : ''}\n- Target: ${TARGET_URL}\n- Order id: ${orderId || '-'}\n- Time: ${new Date().toISOString()}\n\n| # | Step | Result | Time | Note |\n|---|---|---|---|---|\n${rows}\n\n${shots}\n`;
  fs.writeFileSync(path.join(OUT_DIR, 'report.md'), md);
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify({ ok, error: error || null, target: TARGET_URL, orderId, steps }, null, 2));
}

(async () => {
  let browser;
  try {
    browser = await chromium.launch({
      channel: 'chrome',
      headless: HEADLESS,
      slowMo: HEADLESS ? 0 : 120,
      // Chrome's crash reporter writes under ~/Library/Application Support, which a sandboxed shell cannot do
      // ("Operation not permitted"). Disable it so the run works inside the project's sandbox.
      args: ['--disable-crash-reporter', '--disable-breakpad', '--no-first-run'],
    });
    page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  } catch (e) {
    const msg = e.message.split('\n')[0];
    fs.writeFileSync(
      path.join(OUT_DIR, 'report.md'),
      [
        '# ECPay checkout E2E report',
        '',
        '- Result: **FAILED before the first step**',
        `- Browser launch error: ${msg}`,
        '- Hint: Chrome cannot start inside the sandbox; run exactly `bash .claude/skills/ecpay-checkout-e2e/scripts/run.sh` (listed in sandbox.excludedCommands).',
        '',
      ].join('\n'),
    );
    console.log(`E2E FAILED: browser did not start: ${msg}\nREPORT: ${path.join(OUT_DIR, 'report.md')}`);
    process.exit(1);
  }
  let ok = false;
  let error = '';
  try {
    await step('Login as admin', async () => {
      await page.goto(`${TARGET_URL}/login`);
      await page.fill('#login-email', ADMIN_EMAIL);
      await page.fill('#login-password', ADMIN_PASSWORD);
      await page.click('button[type=submit]');
      await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
      await page.getByText('登出').first().waitFor();
    });

    let productName = '';
    await step('Add one product to cart', async () => {
      await page.goto(`${TARGET_URL}/`);
      await page.locator('article').first().waitFor({ timeout: 15000 });
      // Pick the first in-stock product: sold-out cards show「已售完」instead, so take name and button from the same article.
      const card = page.locator('article').filter({ has: page.locator('button:has-text("加入購物車")') }).first();
      await card.waitFor({ timeout: 15000 });
      productName = (await card.locator('h3').innerText()).trim();
      await card.locator('button:has-text("加入購物車")').click();
      await page.getByText('已加入購物車').waitFor();
      return productName;
    });

    await step('Open cart', async () => {
      await page.goto(`${TARGET_URL}/cart`);
      await page.getByText(productName).first().waitFor({ timeout: 15000 });
    });

    await step('Fill checkout form', async () => {
      await page.getByRole('button', { name: '前往結帳' }).click();
      await page.waitForURL('**/checkout');
      await page.fill('#recipient-name', RECIPIENT.name);
      await page.fill('#recipient-email', RECIPIENT.email);
      await page.fill('#recipient-address', RECIPIENT.address);
    });

    await step('Submit order', async () => {
      await page.getByRole('button', { name: '確認送出訂單' }).click();
      await page.waitForURL('**/orders/**', { timeout: 15000 });
      orderId = new URL(page.url()).pathname.split('/').pop();
      await page.getByText('待付款').first().waitFor();
      return `order ${orderId} is pending`;
    });

    await step('Go to ECPay checkout page', async () => {
      await Promise.all([
        page.waitForURL(/ecpay\.com\.tw/, { timeout: 30000 }),
        page.getByRole('button', { name: '前往綠界付款' }).click(),
      ]);
      // Safety: only ever type a test card into the staging host.
      const host = new URL(page.url()).host;
      if (host !== STAGING_HOST) throw new Error(`Refusing to enter card data on ${host} (expected ${STAGING_HOST})`);
      await page.locator('#CCpart1').waitFor({ timeout: 30000 });
    });

    await step('Choose credit card and enter test card', async () => {
      await page.getByText('信用卡', { exact: true }).first().click();
      for (let i = 0; i < 4; i++) await typeInto(`#CCpart${i + 1}`, CARD.parts[i]);
      await typeInto('#creditMM', CARD.mm);
      await typeInto('#creditYY', CARD.yy);
      await typeInto('#CreditBackThree', CARD.cvv);
      await typeInto('#CCHolderTemp', HOLDER.name);
      await typeInto('#CellPhoneCheck', HOLDER.phone);
      await typeInto('#EmailTemp', HOLDER.email);
    });

    await step('Submit payment and confirm', async () => {
      await page.getByText('立即付款').click();
      // ECPay may interpose two modals, in varying order: a "test environment" notice (關閉, after which
      // 立即付款 must be clicked again) and an amount confirmation (確定). Handle whichever shows up.
      const origin = new URL(TARGET_URL).origin;
      const deadline = Date.now() + 60000;
      while (Date.now() < deadline) {
        if (page.url().startsWith(origin)) break;
        const confirmBtn = page.getByRole('link', { name: '確定', exact: true }).or(page.getByText('確定', { exact: true })).first();
        const close = page.getByRole('link', { name: '關閉', exact: true }).or(page.getByText('關閉', { exact: true })).first();
        if (/ecpay\.com\.tw/.test(page.url()) && (await page.getByText('取得OTP服務密碼').first().isVisible().catch(() => false))) {
          break; // reached the 3D verification page; handled in the next step
        } else if (await confirmBtn.isVisible().catch(() => false)) {
          await confirmBtn.click();
        } else if (await close.isVisible().catch(() => false)) {
          await close.click();
          await page.getByText('立即付款').click().catch(() => {});
        } else {
          await page.waitForTimeout(500);
        }
      }
      await page.getByText('取得OTP服務密碼').first().waitFor({ timeout: 5000 });
    });

    await step('3D verification (simulated OTP)', async () => {
      // ECPay's simulated issuer shows the OTP on the page after "取得OTP服務密碼" (staging prints it as "OTP密碼：1234").
      await page.getByText('取得OTP服務密碼').first().click();
      const text = await page.getByText(/OTP密碼[:：]/).first().innerText({ timeout: 15000 });
      const otp = (text.match(/OTP密碼[:：]\s*(\d{4,8})/) || [])[1];
      if (!otp) throw new Error(`Could not read the OTP from: ${text}`);
      await page.locator('input[type=text], input[type=tel], input[type=password], input:not([type])').first().fill(otp);
      await page.screenshot({ path: path.join(OUT_DIR, `${steps[steps.length - 1].n}a-otp-filled.png`), fullPage: true }).catch(() => {});
      await page.getByText('送出(Submit)').or(page.getByRole('button', { name: /送出/ })).first().click();
      await page.getByText('付款成功').first().waitFor({ timeout: 60000 });
      return `OTP ${otp} accepted, ECPay shows payment success`;
    });

    await step('Return to the shop', async () => {
      // ECPay's success page only auto-redirects after a while; click 返回商店 (ClientBackURL) instead of waiting.
      await page.getByText('返回商店').first().click();
      await page.waitForURL((u) => u.origin === new URL(TARGET_URL).origin, { timeout: 60000 });
    });

    await step('Order shows as paid', async () => {
      // /orders/:id?payment=check auto-verifies; ECPay may lag, so retry the manual query (10s throttle).
      for (let i = 0; i < 4; i++) {
        if (await page.getByText('付款成功').first().waitFor({ timeout: 8000 }).then(() => true).catch(() => false)) break;
        const btn = page.getByRole('button', { name: '查詢付款結果' });
        if (await btn.isVisible().catch(() => false)) {
          await page.waitForTimeout(10500);
          await btn.click();
        }
      }
      await page.getByText('付款成功').first().waitFor({ timeout: 5000 });
      await page.getByText('已付款').first().waitFor({ timeout: 5000 });
      const status = await page.evaluate(async (id) => {
        const r = await fetch(`/api/orders/${id}`, { headers: { Authorization: `Bearer ${localStorage.getItem(Auth.TOKEN_KEY)}` } });
        return (await r.json()).data.status;
      }, orderId);
      if (status !== 'paid') throw new Error(`API says order status is "${status}", expected "paid"`);
      return 'UI shows paid, API status = paid';
    });

    ok = true;
  } catch (e) {
    error = e.message.split('\n')[0];
  } finally {
    writeReport(ok, error);
    await browser.close();
  }
  console.log(`\n${ok ? 'E2E PASSED' : 'E2E FAILED: ' + error}\nREPORT: ${path.join(OUT_DIR, 'report.md')}`);
  process.exit(ok ? 0 : 1);
})();
