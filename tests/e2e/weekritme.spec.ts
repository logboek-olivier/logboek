import { expect, test } from '@playwright/test'
import { mockGithub } from './helpers/fake-github'
import { collectConsoleErrors, createNewLogbook, expectNoHorizontalOverflow, fillBoat } from './helpers/logbook'

// Weekritme: een lesweek die vandaag begint krijgt de vaste punten per dag; afvinken, een andere dag, een eigen punt,
// de checklist openen, en op Vandaag de punten van vandaag. Alle gegevens verzonnen.

test.use({ viewport: { width: 360, height: 740 } })

test('Weekritme: punten per dag, afvinken, verplaatsen, eigen punt en Vandaag', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = collectConsoleErrors(page)
  await mockGithub(page)
  await createNewLogbook(page, 'nl', { olivier: true })
  await page.getByRole('navigation').getByRole('button', { name: 'Deze trip', exact: true }).click()
  await page.getByRole('button', { name: 'Nieuwe trip' }).click()
  const sheet = page.getByRole('dialog')
  await sheet.getByRole('radio', { name: 'Training geven' }).click()
  await sheet.getByLabel('Deelnemer 1', { exact: true }).fill('Nepanna')
  await fillBoat(sheet)
  await sheet.getByRole('button', { name: 'Trip opslaan' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  const rhythm = page.locator('[data-fold="ritme"]')
  await expect(rhythm.getByRole('heading', { name: 'Weekritme' })).toBeVisible()
  for (const name of ['Check-in boot', 'Safety briefing', 'Boodschappen', 'Evaluatiegesprek', 'Examens', 'Check-out boot']) {
    await expect(rhythm.getByRole('checkbox', { name: `Gedaan: ${name}` })).toBeVisible()
  }
  await expect(rhythm.getByRole('checkbox', { name: /^Gedaan: Introductie/ })).toBeVisible()
  await expect(rhythm.getByRole('checkbox', { name: /^Gedaan: Afsluiting/ })).toBeVisible()
  await expectNoHorizontalOverflow(page)
  await rhythm.screenshot({ path: 'test-results/weekritme-360.png' })

  // Afvinken: het punt gaat naar "Gedaan of overgeslagen".
  await rhythm.getByRole('checkbox', { name: 'Gedaan: Evaluatiegesprek' }).click()
  await expect(rhythm.getByRole('button', { name: 'Gedaan of overgeslagen (1)' })).toBeVisible()
  await expect(rhythm.getByRole('checkbox', { name: 'Gedaan: Evaluatiegesprek' })).toHaveCount(0)

  // Examens een dag later.
  await rhythm.getByRole('button', { name: 'Andere dag of overslaan: Examens' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Dag later' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Opslaan' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(rhythm.locator('.rhythm-row', { hasText: 'Examens' })).toContainText('Verplaatst')

  // Een eigen punt.
  await rhythm.getByRole('button', { name: 'Punt toevoegen' }).click()
  await page.getByRole('dialog').getByLabel('Wat').fill('Nep marina bellen')
  await page.getByRole('dialog').getByRole('button', { name: 'Opslaan' }).click()
  await expect(rhythm.getByRole('checkbox', { name: 'Gedaan: Nep marina bellen' })).toBeVisible()

  // De checklist openen vanuit het weekritme.
  await rhythm.locator('.rhythm-row', { hasText: 'Check-in boot' }).locator('.rhythm-main').click()
  await expect(page.getByRole('dialog')).toContainText('Inventarislijst nalopen')
  await page.getByRole('dialog').getByRole('button', { name: 'Sluiten' }).first().click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // Vandaag: de punten van vandaag, niet de evaluatie (gedaan).
  await page.getByRole('navigation').getByRole('button', { name: 'Vandaag', exact: true }).click()
  const today = page.locator('.rhythm-today')
  await expect(today.getByRole('heading', { name: 'Weekritme vandaag' })).toBeVisible()
  await expect(today.getByRole('checkbox', { name: 'Gedaan: Check-in boot' })).toBeVisible()
  await expect(today.getByRole('checkbox', { name: 'Gedaan: Evaluatiegesprek' })).toHaveCount(0)
  await today.getByRole('checkbox', { name: 'Gedaan: Boodschappen' }).click()
  await expect(today.getByRole('checkbox', { name: 'Gedaan: Boodschappen' })).toHaveCount(0)
  await expectNoHorizontalOverflow(page)
  expect(errors).toEqual([])
})
