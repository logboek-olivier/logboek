import { expect, test } from '@playwright/test'
import { mockGithub } from './helpers/fake-github'
import { collectConsoleErrors, createNewLogbook, expectNoHorizontalOverflow, fillBoat } from './helpers/logbook'

// Deze trip compact: elk onderdeel van de periodepagina is één regel met een samenvatting; een tik klapt alleen dat
// onderdeel open, en het apparaat onthoudt wat open staat. Met een lege opslag (de andere tests klappen alles open).
// Alle gegevens verzonnen.

test.use({ viewport: { width: 360, height: 740 }, storageState: { cookies: [], origins: [] } })

test('Deze trip: onderdelen ingeklapt met samenvatting, één tik klapt alleen dat onderdeel open', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = collectConsoleErrors(page)
  await mockGithub(page)
  await createNewLogbook(page, 'nl', { olivier: true })
  await page.getByRole('navigation').getByRole('button', { name: 'Deze trip', exact: true }).click()
  await page.getByRole('button', { name: 'Nieuwe trip' }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByRole('radio', { name: 'Training geven' }).click()
  await sheet.getByLabel('Deelnemer 1', { exact: true }).fill('Nepanna')
  await sheet.getByLabel('Deelnemer 2', { exact: true }).fill('Nepbert')
  await fillBoat(sheet)
  await sheet.getByRole('button', { name: 'Trip opslaan' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  const fold = (id: string) => page.locator(`[data-fold="${id}"]`)
  // Alles ingeklapt, met een samenvatting zonder bedragen.
  for (const id of ['ritme', 'route', 'mensen', 'lesweek', 'berichten', 'lijsten', 'geld']) {
    await expect(fold(id).getByRole('button', { expanded: false })).toBeVisible()
  }
  await expect(fold('mensen').locator('.fold-summary')).toHaveText('Nepanna, Nepbert')
  await expect(fold('route').locator('.fold-summary')).toHaveText('0 dagen gelogd · 0 nm')
  await expect(fold('geld').locator('.fold-summary')).toHaveText('Nog niets')
  await expect(fold('ritme').locator('.fold-summary')).toContainText('open')
  await expect(page.getByRole('button', { name: 'Persoon toevoegen' })).toHaveCount(0)
  await expectNoHorizontalOverflow(page)
  await page.screenshot({ path: 'test-results/compact-360.png' })

  // Een tik op de regel (ook op de samenvatting) klapt alleen Mensen open.
  await fold('mensen').locator('.fold-head').click()
  await expect(fold('mensen').getByRole('button', { name: 'Mensen', expanded: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Persoon toevoegen' })).toBeVisible()
  await expect(fold('route').getByRole('button', { expanded: false })).toBeVisible()

  // Na herladen staat Mensen nog open (per apparaat onthouden); dichtklappen.
  await page.reload()
  await page.getByRole('navigation').getByRole('button', { name: 'Deze trip', exact: true }).click()
  await expect(fold('mensen').getByRole('button', { name: 'Mensen', expanded: true })).toBeVisible()
  await fold('mensen').getByRole('button', { name: 'Mensen' }).click()
  await expect(page.getByRole('button', { name: 'Persoon toevoegen' })).toHaveCount(0)
  expect(errors).toEqual([])
})
