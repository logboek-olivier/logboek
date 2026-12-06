import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { mockGithub } from './helpers/fake-github'
import { collectConsoleErrors, createNewLogbook, openLogbook } from './helpers/logbook'

const fixture = fileURLToPath(new URL('../fixtures/mijlen-nep.csv', import.meta.url))

test.use({ viewport: { width: 360, height: 800 } })

test('Niets verplicht: lege dag en lege trip opslaan met "Onvolledig"; geen aanvulmelding op Vandaag', async ({ page }) => {
  // Zondag 1 november 2026 (de tijd loopt door, zodat elke wijziging een nieuwere updatedAt krijgt).
  await page.clock.setSystemTime(new Date('2026-11-01T10:00:00'))
  const errors = collectConsoleErrors(page)
  await mockGithub(page)
  await createNewLogbook(page)
  const nav = page.getByRole('navigation')

  // Een dag zonder iets: gewoon opslaan.
  await nav.getByRole('button', { name: 'Toevoegen', exact: true }).click()
  await page.getByRole('button', { name: 'Opslaan' }).click()
  await expect(page.getByText('Dag opgeslagen')).toBeVisible()

  // Import: oudere trips zonder bootgegevens.
  await openLogbook(page)
  await page.getByLabel('Mijlenbestand').setInputFiles(fixture)
  await page.getByRole('button', { name: 'Importeren' }).click()
  await page.getByRole('button', { name: 'Overslaan' }).click()
  await expect(page.locator('.trip .badge-incomplete').first()).toBeVisible()

  await nav.getByRole('button', { name: 'Vandaag', exact: true }).click()
  // Geen melding "N dingen aanvullen" meer op Vandaag (december 2026): de badge "Onvolledig" staat alleen bij de trip zelf.
  await expect(page.getByText(/dingen aanvullen/)).toHaveCount(0)
  expect(errors).toEqual([])
})
