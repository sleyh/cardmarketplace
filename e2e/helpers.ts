import { expect, type Page } from '@playwright/test'

export const PASSWORD = 'cardloft-demo-2026'

/** Collects console errors so a test can assert there were none. */
export function trackErrors(page: Page) {
  const errors: string[] = []
  page.on('console', (m) => {
    if (m.type() !== 'error') return
    const t = m.text()
    // images from the Scryfall CDN can be unreachable in a sandbox; not an app error
    if (/cards\.scryfall\.io|api\.scryfall\.com|net::ERR/.test(t)) return
    errors.push(`${t} @ ${page.url()}`)
  })
  page.on('pageerror', (e) => errors.push(`${e.message} @ ${page.url()}`))
  return errors
}

/** Opens the app in local (in-browser database) mode and waits for the demo data. */
export async function openLocal(page: Page, path = '') {
  // persist the in-browser database across page loads, like a real user's browser
  await page.addInitScript(() => localStorage.setItem('cardloft.persist', '1'))
  await page.goto(`${path}${path.includes('?') ? '&' : '?'}mode=local`)
  await expect(page.getByTestId('backend-ready')).toBeAttached({ timeout: 180_000 })
}

export async function signInAs(page: Page, email: string, password = PASSWORD) {
  await page.goto('auth/sign-in')
  await page.getByLabel('Email').first().fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible()
}

export async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Account menu' }).click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible()
}
