import { expect, type Page } from '@playwright/test'

/** Logs in through the Nextcloud login form (same markup on NC 33–35). */
export async function login(page: Page, user: string, password: string): Promise<void> {
	await page.goto('/index.php/login')
	await page.locator('#user').fill(user)
	await page.locator('#password').fill(password)
	await page.locator('#password').press('Enter')
	await expect(page).not.toHaveURL(/\/login(\?|$)/, { timeout: 30_000 })
}
