// Shared constants for the e2e tests. Users and passwords match tests/e2e/stack.sh.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import instances from '../instances.json'

export const USERS = {
	admin: 'admin_test_pw',
	alice: 'alice_test_pw',
	bob: 'bob_test_pw',
	carol: 'carol_test_pw',
} as const
export type UserName = keyof typeof USERS

export const ROOT = path.resolve(__dirname, '..', '..', '..')
export const authFile = (instance: string, user: string) =>
	path.join(ROOT, 'tests', 'e2e', '.auth', instance, `${user}.json`)

/** The TMDB key the instances were set up with (TMDB_API_KEY or .env.local), or ''. Never log it. */
export function tmdbKey(): string {
	if (process.env.TMDB_API_KEY) return process.env.TMDB_API_KEY
	const file = path.join(ROOT, '.env.local')
	return existsSync(file) ? (readFileSync(file, 'utf8').match(/^TMDB_API_KEY=(\S+)/m)?.[1] ?? '') : ''
}

export const hasTmdbKey = (): boolean => tmdbKey() !== ''

/** Base URL of an instance (http://localhost:<port>). */
export const instanceUrl = (instance: string): string =>
	`http://localhost:${(instances as Record<string, { port: number }>)[instance].port}`

/** Basic-auth header for a user of the stack (password scheme of stack.sh / createUser). */
export function basicAuth(user: string): string {
	const password = user in USERS ? USERS[user as UserName] : `${user}_test_pw`
	return 'Basic ' + Buffer.from(`${user}:${password}`).toString('base64')
}

/** Runs `occ` in the instance's Nextcloud container and returns stdout. */
export function occ(instance: string, args: string[], env: Record<string, string> = {}): string {
	const envArgs = Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`])
	return execFileSync('docker', ['exec', '-u', 'www-data', ...envArgs, `mdb-e2e-${instance}-nc`, 'php', 'occ', ...args], {
		encoding: 'utf8',
	})
}

/** Creates a throwaway user (password = name + "_test_pw") and returns its name. */
export async function createUser(instance: string, prefix: string): Promise<string> {
	const name = `${prefix}${Date.now().toString(36)}`
	const password = `${name}_test_pw`
	occ(instance, ['user:add', '--password-from-env', name], { OC_PASS: password })
	await markReleasesSeen(instance, name, password)
	return name
}

/** Keeps the "What's new" dialog away (it would cover the app). */
export async function markReleasesSeen(instance: string, user: string, password: string): Promise<void> {
	const port = (instances as Record<string, { port: number }>)[instance].port
	const res = await fetch(`http://localhost:${port}/index.php/apps/moviedb/api/settings`, {
		method: 'PUT',
		headers: {
			Authorization: 'Basic ' + Buffer.from(`${user}:${password}`).toString('base64'),
			'OCS-APIRequest': 'true',
			'Content-Type': 'application/json',
		},
		body: JSON.stringify({ lastSeenVersion: '999.0.0' }),
	})
	if (!res.ok) throw new Error(`markReleasesSeen(${user}): ${res.status}`)
}

/**
 * Runs a query in the instance's database (SELECT returns rows, others the changed count) (through PHP's PDO in the Nextcloud
 * container, as tests/e2e/stack.sh does) and returns the rows as objects.
 */
export function sql(instance: string, query: string): Record<string, unknown>[] {
	const db = (instances as Record<string, { db: string }>)[instance].db
	const php = `
		$pdo = match (getenv("DB_KIND")) {
			"sqlite" => new PDO("sqlite:/var/www/html/data/nextcloud.db"),
			"pgsql" => new PDO("pgsql:host=" . getenv("DB_HOST") . ";dbname=nextcloud", "postgres", "e2e_db_pw"),
			default => new PDO("mysql:host=" . getenv("DB_HOST") . ";dbname=nextcloud", "root", "e2e_db_pw"),
		};
		$pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
		$sql = getenv("SQL");
		echo preg_match("/^\\s*SELECT/i", $sql) ? json_encode($pdo->query($sql)->fetchAll(PDO::FETCH_ASSOC)) : json_encode([["changed" => $pdo->exec($sql)]]);`
	const out = execFileSync('docker', ['exec', '-e', `DB_KIND=${db}`, '-e', `DB_HOST=mdb-e2e-${instance}-db`, '-e', `SQL=${query}`,
		`mdb-e2e-${instance}-nc`, 'php', '-r', php], { encoding: 'utf8' })
	return JSON.parse(out)
}
