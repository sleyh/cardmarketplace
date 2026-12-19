import { test, expect } from '@playwright/test'
import { openLocal, signInAs, trackErrors } from './helpers'

test('wants: quick add a card and get three basket plans', async ({ page }) => {
  const errors = trackErrors(page)
  await openLocal(page)
  await signInAs(page, 'buyer-demo@demo.cardloft.test')
  await page.goto('wants')
  const box = page.getByLabel('Add a card to wants')
  await box.fill('Lightning Bolt')
  await expect(page.getByRole('option').first()).toBeVisible({ timeout: 20_000 })
  await box.press('Enter')
  await expect(page.getByRole('link', { name: 'Lightning Bolt' }).first()).toBeVisible()
  const plans = page.getByRole('radiogroup', { name: 'Basket plan' })
  await expect(plans.getByRole('radio')).toHaveCount(3, { timeout: 30_000 })
  await expect(plans.getByRole('radio', { name: /Fewest packages/ })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('button', { name: /^Add \d+ cards? to cart$/ }).click()
  await expect(page.getByText('Basket added to cart')).toBeVisible()
  expect(errors).toEqual([])
})
