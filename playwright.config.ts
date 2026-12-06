// Browser regression tests against throwaway Nextcloud instances, one per
// supported Nextcloud version (tests/e2e/instances.json). Local only:
//   npm run test:e2e:up && npm run test:e2e && npm run test:e2e:down
// See TESTING.md.
import { defineConfig, devices } from '@playwright/test'
import instances from './tests/e2e/instances.json'

const projects = Object.entries(instances).flatMap(([name, instance]) => {
	const use = { ...devices['Desktop Chrome'], baseURL: `http://localhost:${instance.port}` }
	return [
		{ name: `${name}-setup`, testMatch: /auth\.setup\.ts/, use, metadata: { instance: name } },
		{ name, testMatch: /specs\/.*\.spec\.ts/, dependencies: [`${name}-setup`], use, metadata: { instance: name } },
	]
})

export default defineConfig({
	testDir: 'tests/e2e',
	// One shared instance per project: no parallel workers, each spec isolates itself in its own library.
	workers: 1,
	fullyParallel: false,
	retries: 0,
	timeout: 60_000,
	expect: { timeout: 10_000 },
	reporter: [['list'], ['html', { open: 'never' }]],
	use: {
		trace: 'retain-on-failure',
		screenshot: 'only-on-failure',
		locale: 'en-US',
		timezoneId: 'Europe/Berlin',
		// No waiting for animations (the watchlist wheel spins for seconds otherwise).
		contextOptions: { reducedMotion: 'reduce' },
	},
	projects,
})
