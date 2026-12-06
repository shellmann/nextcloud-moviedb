import { expect, type Locator, type Page } from '@playwright/test'

/** Escapes every character that has a meaning in a regular expression. */
export const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')

let tagCounter = 0

/**
 * Returns a stable locator for an NcSelect (vue-select) found by its current accessible
 * name. The name changes once a value is picked, so the wrapper is tagged on first use.
 */
export async function select(scope: Locator | Page, name: string): Promise<Locator> {
	const tag = `e2e-select-${++tagCounter}`
	await scope.getByRole('combobox', { name }).first().evaluate((el, t) => {
		el.closest('.v-select')?.setAttribute('data-e2e', t)
	}, tag)
	return ('page' in scope ? scope.page() : scope).locator(`[data-e2e="${tag}"]`)
}

/**
 * Exact text, but whitespace-tolerant: NcEllipsisedOption (@nextcloud/vue) splits a long
 * option name in two for the middle ellipsis, so its accessible name gains a space.
 */
function looseName(text: string): RegExp {
	const chars = [...text.replace(/\s+/g, '')].map(escapeRegExp)
	return new RegExp(`^\\s*${chars.join('\\s*')}\\s*$`)
}

/** Opens the select and clicks the option. */
export async function choose(page: Page, wrapper: Locator, option: string | RegExp): Promise<void> {
	await wrapper.getByRole('combobox').click()
	const choice = page.getByRole('option', { name: typeof option === 'string' ? looseName(option) : option }).first()
	await expect(choice).toBeVisible()
	await choice.click()
}

/** Shortcut: find the select by name and pick an option. */
export async function pickOption(page: Page, combobox: string, option: string | RegExp, scope: Locator | Page = page): Promise<Locator> {
	const wrapper = await select(scope, combobox)
	await choose(page, wrapper, option)
	return wrapper
}

/** Clears an NcSelect through its "Clear selected" button. */
export async function clearSelect(wrapper: Locator): Promise<void> {
	await wrapper.getByRole('button', { name: 'Clear selected' }).click()
}

/**
 * Flips an NcCheckboxRadioSwitch. Its input is visually hidden (Playwright's check/click wait
 * for it forever), so click the label text, then wait for the state to change.
 */
export async function flipSwitch(page: Page, name: string): Promise<void> {
	const input = page.getByRole('switch', { name }).or(page.getByRole('checkbox', { name }))
	const before = await input.isChecked()
	await page.getByText(name, { exact: true }).click()
	await expect(input).toBeChecked({ checked: !before })
}

const DASHBOARD_SECTIONS = ['Continue watching', 'Coming up', 'Recently Watched', 'Top Rated', 'Watch Statistics']

/** Titles of the cards in one Dashboard section, in order (the h3 headings between two section headings). */
export async function dashboardRow(page: Page, section: string): Promise<string[]> {
	return page.getByRole('main').evaluate((main, [wanted, sections]) => {
		const out: string[] = []
		let inside = false
		for (const h of main.querySelectorAll('h3')) {
			const text = h.textContent?.trim() ?? ''
			if ((sections as string[]).includes(text)) { inside = text === wanted; continue }
			if (inside) out.push(text)
		}
		return out
	}, [section, DASHBOARD_SECTIONS] as const)
}
