// Logs every test user in once per instance and stores the session (tests/e2e/.auth/<instance>/).
import { test as setup } from '@playwright/test'
import { authFile, USERS } from './helpers/env'
import { login } from './helpers/login'

for (const [user, password] of Object.entries(USERS)) {
	setup(`log in ${user}`, async ({ page, baseURL }, testInfo) => {
		const instance = testInfo.project.metadata.instance as string
		const res = await page.request.get(`${baseURL}/status.php`).catch(() => null)
		if (!res?.ok()) {
			throw new Error(`${instance} is not reachable at ${baseURL}. Start it with: npm run test:e2e:up -- ${instance}`)
		}
		await login(page, user, password)
		await page.context().storageState({ path: authFile(instance, user) })
	})
}
