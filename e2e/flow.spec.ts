import { test, expect } from '@playwright/test'
import { openLocal, signInAs, signOut, trackErrors, PASSWORD } from './helpers'

const SELLER = 'seller-demo@demo.cardloft.test'

test('sign up → buy → ship → confirm → rate → payout', async ({ page }) => {
  const errors = trackErrors(page)
  await openLocal(page)

  // 1. sign up a new buyer
  const user = `e2e${Date.now().toString(36)}`
  await page.goto('auth/sign-up')
  await page.getByLabel('Email').fill(`${user}@example.com`)
  await page.getByLabel('Username').fill(user)
  await page.getByLabel('Password', { exact: true }).fill('e2e-password-123')
  await page.getByLabel(/I accept the draft terms/).check()
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible()

  // 2. buy one card from the demo seller's shop
  await page.goto('u/seller-demo')
  const addButtons = page.getByRole('button', { name: /^Add to cart: / })
  await expect(addButtons.first()).toBeVisible()
  await addButtons.first().click()
  await page.goto('cart')
  await page.getByLabel('Name').fill('E2E Buyer')
  await page.getByLabel('Street').fill('Teststraße 1')
  await page.getByLabel('ZIP').fill('10115')
  await page.getByLabel('City').fill('Berlin')
  await page.getByRole('button', { name: 'Place order' }).click()
  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}$/)
  const orderUrl = page.url()
  await expect(page.getByText('paid', { exact: true }).first()).toBeVisible()

  // 3. the seller ships it
  await signOut(page)
  await signInAs(page, SELLER, PASSWORD)
  await page.goto(orderUrl)
  await page.getByRole('button', { name: 'Mark as shipped' }).click()
  await page.getByLabel(/Tracking code/).fill('DEMO-TRACK-1')
  await page.getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByText('shipped', { exact: true }).first()).toBeVisible()

  // 4. buyer confirms arrival and rates
  await signOut(page)
  await signInAs(page, `${user}@example.com`, 'e2e-password-123')
  await page.goto(orderUrl)
  await page.getByRole('button', { name: 'Confirm arrival' }).click()
  for (const k of ['description', 'packaging', 'communication', 'speed']) {
    await page.getByRole('radiogroup', { name: k }).getByRole('radio', { name: '5 stars' }).click()
  }
  await page.getByRole('button', { name: 'Submit rating' }).click()
  await expect(page.getByText('completed', { exact: true }).first()).toBeVisible()

  // 5. seller sees the money released and pays out
  await signOut(page)
  await signInAs(page, SELLER, PASSWORD)
  await page.goto('wallet')
  await expect(page.getByText('Sale released').first()).toBeVisible()
  await page.getByLabel('Amount (EUR)').fill('5')
  await page.getByRole('button', { name: 'Pay out' }).click()
  await expect(page.getByText('Payout', { exact: true }).first()).toBeVisible()

  expect(errors).toEqual([])
})

test('messaging between buyer and seller with unread badge', async ({ page }) => {
  const errors = trackErrors(page)
  await openLocal(page)
  await signInAs(page, 'buyer-demo@demo.cardloft.test')
  await page.goto('u/seller-demo')
  await page.getByRole('button', { name: /message/i }).first().click()
  await expect(page).toHaveURL(/\/messages\/[0-9a-f-]{36}$/)
  const text = `Hello from e2e ${Date.now()}`
  await page.getByRole('textbox', { name: /message/i }).fill(text)
  await page.keyboard.press('Enter')
  await expect(page.getByText(text).last()).toBeVisible()

  await signOut(page)
  await signInAs(page, SELLER)
  await expect(page.getByRole('link', { name: /Messages \(\d+\)/ })).toBeVisible()
  await page.goto('messages')
  await page.getByText(text).first().click()
  await expect(page.getByText(text).last()).toBeVisible()
  await page.getByRole('textbox', { name: /message/i }).fill('Thanks, reply from seller')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Thanks, reply from seller').last()).toBeVisible()
  expect(errors).toEqual([])
})
