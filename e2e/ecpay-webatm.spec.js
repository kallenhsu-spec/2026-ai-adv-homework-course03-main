// E2E against the already-running app: login → cart → checkout → ECPay staging WebATM (土地銀行) → paid.
const { test, expect } = require('@playwright/test');
const path = require('path');

const SHOTS = path.join(__dirname, '..', 'e2e-screenshots', 'webatm');
const ADMIN = { email: 'admin@hexschool.com', password: '12345678' };
const { BASE_FEES, FREE_SHIPPING_THRESHOLD } = require('../src/utils/shipping');
const RECIPIENT = { name: '王小美', email: 'mei@example.com', address: '台北市大安區和平東路 100 號' };

test('網路 ATM 付款後訂單為已付款', async ({ page }) => {
  const shot = (name, target = page) =>
    target.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
  let productName;
  let orderId;
  let total;

  await test.step('登入', async () => {
    await page.goto('/login');
    await page.fill('#login-email', ADMIN.email);
    await page.fill('#login-password', ADMIN.password);
    await page.click('button[type=submit]');
    await expect(page.getByText('登出').first()).toBeVisible();
  });

  await test.step('選擇商品並加入購物車', async () => {
    // The admin cart persists between runs; start from an empty one so the amount is predictable.
    await page.evaluate(async () => {
      const { data } = await apiFetch('/api/cart');
      for (const item of data.items) await apiFetch(`/api/cart/${item.id}`, { method: 'DELETE' });
    });
    await page.goto('/');
    // A product below the threshold, so the order carries a shipping fee.
    const product = await page.evaluate(async (threshold) => {
      const { data } = await apiFetch('/api/products?limit=9');
      return data.products.find((p) => p.price < threshold && p.stock > 0);
    }, FREE_SHIPPING_THRESHOLD);
    expect(product, 'need an in-stock product under the free-shipping threshold').toBeTruthy();
    productName = product.name;
    total = product.price + BASE_FEES.home;
    const card = page.locator('article').filter({ has: page.locator('h3', { hasText: productName }) });
    await card.locator('button:has-text("加入購物車")').click();
    await expect(page.getByText('已加入購物車')).toBeVisible();
  });

  await test.step('進入結帳頁並建立訂單', async () => {
    await page.goto('/cart');
    await expect(page.getByText(productName).first()).toBeVisible();
    await page.getByRole('button', { name: '前往結帳' }).click();
    await page.waitForURL('**/checkout');
    await page.locator('input[name=delivery-method][value=home]').check();
    await page.fill('#recipient-name', RECIPIENT.name);
    await page.fill('#recipient-email', RECIPIENT.email);
    await page.fill('#recipient-address', RECIPIENT.address);
    await shot('01-checkout');
    await page.getByRole('button', { name: '確認送出訂單' }).click();
    await page.waitForURL(/\/orders\/[\w-]+$/);
    orderId = new URL(page.url()).pathname.split('/').pop();
    await expect(page.getByText('待付款').first()).toBeVisible();
  });

  await test.step('前往綠界，選網路 ATM → 台灣土地銀行', async () => {
    await page.getByRole('button', { name: '前往綠界付款' }).click();
    await page.waitForURL(/ecpay\.com\.tw/, { timeout: 30000 });
    expect(new URL(page.url()).host).toBe('payment-stage.ecpay.com.tw');
    await expect(page.getByText(`NT$${total.toLocaleString('en-US')}`)).toBeVisible();
    await page.getByText('網路 ATM').or(page.getByText('網路ATM')).first().click();
    await page.locator('select:visible').filter({ hasText: '土地銀行' }).selectOption({ label: '台灣土地銀行' });
    await shot('02-ecpay-webatm');
  });

  const bankPage = await test.step('前往付款並關閉提示視窗', async () => {
    const popup = page.context().waitForEvent('page', { timeout: 30000 }).catch(() => null);
    await page.getByRole('link', { name: '前往付款' }).filter({ visible: true }).click();
    const close = page.getByText('關閉', { exact: true }).filter({ visible: true }).first();
    await close.click();
    const opened = await popup;
    await shot('03-after-submit');
    return opened || page;
  });

  await test.step('土地銀行測試頁點 Save', async () => {
    await bankPage.waitForLoadState();
    const save = bankPage.locator('input[value="Save" i]').or(bankPage.getByRole('button', { name: /save/i })).first();
    await save.waitFor({ timeout: 60000 });
    await shot('04-bank', bankPage);
    await save.click();
  });

  const resultPage = await test.step('等待綠界顯示付款成功', async () => {
    let found;
    await expect.poll(async () => {
      for (const p of page.context().pages()) {
        if (await p.getByText('付款成功').first().isVisible().catch(() => false)) found = p;
      }
      return Boolean(found);
    }, { timeout: 90000 }).toBe(true);
    await shot('05-ecpay-success', found);
    return found;
  });

  await test.step('返回商店，訂單顯示已付款且狀態為 paid', async () => {
    await resultPage.getByText('返回商店').first().click();
    await resultPage.waitForURL((u) => u.host === 'localhost:3001' && u.pathname === `/orders/${orderId}`, { timeout: 60000 });
    // ?payment=check verifies automatically; ECPay can lag, so fall back to the manual query (10s throttle).
    await expect(async () => {
      const retry = resultPage.getByRole('button', { name: '查詢付款結果' });
      if (await retry.isVisible()) await retry.click();
      // Exact match: the unpaid panel's help text also contains 已付款.
      await expect(resultPage.getByText('已付款', { exact: true })).toBeVisible({ timeout: 8000 });
    }).toPass({ timeout: 60000, intervals: [11000] });
    const order = await resultPage.evaluate(async (id) => (await apiFetch(`/api/orders/${id}`)).data, orderId);
    expect(order.status).toBe('paid');
    expect(order).toMatchObject({ shipping_fee: BASE_FEES.home, total_amount: total });
    await shot('06-order-paid', resultPage);
    console.log(`order ${order.order_no}: ${order.status}, total NT$ ${order.total_amount}`);
  });
});
