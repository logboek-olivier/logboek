import { expect, test, type Page } from '@playwright/test'
import { translate, type Lang, type MessageKey } from '../../src/i18n'
import { mockGithub } from './helpers/fake-github'
import { collectConsoleErrors, createNewLogbook, expectNoHorizontalOverflow } from './helpers/logbook'

// Kladblok: vanaf Vandaag openen, een notitie van meer regels opslaan, bekijken, kopiëren, bewerken en verwijderen met
// ongedaan maken. Alle tekst verzonnen.

async function shots(page: Page, name: string, lang: Lang) {
  for (const width of [360, 412]) {
    for (const scheme of ['light', 'dark'] as const) {
      await page.setViewportSize({ width, height: 800 })
      await page.emulateMedia({ colorScheme: scheme })
      await expectNoHorizontalOverflow(page)
      await page.screenshot({ path: `screenshots/kladblok/${name}-${width}-${scheme}-${lang}.png` })
    }
  }
  await page.setViewportSize({ width: 360, height: 800 })
  await page.emulateMedia({ colorScheme: 'light' })
}

for (const lang of ['nl', 'en'] as Lang[]) {
  test.describe(lang, () => {
    test.use({ locale: lang === 'nl' ? 'nl-NL' : 'en-GB', viewport: { width: 360, height: 800 }, permissions: ['clipboard-read', 'clipboard-write'] })

    test(`kladblok: opslaan, bekijken, kopiëren, bewerken en verwijderen (${lang})`, async ({ page }) => {
      test.setTimeout(120_000)
      const L = (key: MessageKey) => translate(lang, key as 'common.save')
      const errors = collectConsoleErrors(page)
      const github = await mockGithub(page)
      await createNewLogbook(page, lang)
      const sheet = page.getByRole('dialog')

      await page.getByRole('button', { name: L('notes.screen'), exact: true }).click()
      await expect(page.getByRole('heading', { name: L('notes.screen') })).toBeVisible()
      await expect(page.getByText(L('notes.empty'))).toBeVisible()
      await page.getByLabel(L('notes.new')).fill('Nepidee voor de volgende week.\nTweede nepregel.')
      await page.getByRole('button', { name: L('common.save') }).click()
      await expect(page.locator('.toast')).toContainText(L('notes.saved'))
      await expect(page.getByLabel(L('notes.new'))).toHaveValue('')
      await expect(page.locator('.note-preview')).toHaveText(/Nepidee voor de volgende week\.\s+Tweede nepregel\./)
      await shots(page, 'lijst', lang)

      // Bekijken en kopiëren.
      await page.locator('.note-preview').click()
      await expect(sheet.locator('.note-text')).toHaveText('Nepidee voor de volgende week.\nTweede nepregel.')
      await sheet.getByRole('button', { name: L('notes.copy'), exact: true }).click()
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('Nepidee voor de volgende week.\nTweede nepregel.')
      await shots(page, 'bekijken', lang)

      // Bewerken.
      await sheet.getByRole('button', { name: L('common.edit') }).click()
      await sheet.getByLabel(L('notes.text')).fill('Aangepast nepidee.')
      await sheet.getByRole('button', { name: L('common.save') }).click()
      await expect(page.locator('.note-preview')).toHaveText('Aangepast nepidee.')

      // Kopieer alles.
      await page.getByRole('button', { name: L('notes.copyAll') }).click()
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('Aangepast nepidee.')

      // Verwijderen en ongedaan maken.
      await page.locator('.note-preview').click()
      await sheet.getByRole('button', { name: L('common.edit') }).click()
      await sheet.getByRole('button', { name: L('common.delete') }).click()
      await expect(page.locator('.note-preview')).toHaveCount(0)
      await page.locator('.toast').getByRole('button', { name: L('common.undo') }).click()
      await expect(page.locator('.note-preview')).toHaveText('Aangepast nepidee.')

      await expect.poll(() => github.files.has('notes.json.enc'), { timeout: 20_000 }).toBe(true)
      expect(errors).toEqual([])
    })
  })
}
