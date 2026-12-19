import { test, expect } from '@playwright/test'
import { openLocal, trackErrors } from './helpers'

test('home, search and product page render without console errors', async ({ page }) => {
  const errors = trackErrors(page)
  await openLocal(page)
  await expect(page.getByText('Demo – no real payments', { exact: true })).toBeVisible()
  await page.goto('search?q=lightning+bolt')
  await expect(page.getByRole('link', { name: /Lightning Bolt/ }).first()).toBeVisible()
  await page.getByRole('link', { name: /Lightning Bolt/ }).first().click()
  await expect(page.getByRole('heading', { name: 'Lightning Bolt' })).toBeVisible()
  expect(errors).toEqual([])
})
