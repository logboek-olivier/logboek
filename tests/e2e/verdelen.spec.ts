import { expect, test, type Page } from '@playwright/test'
import { mockGithub } from './helpers/fake-github'
import { collectConsoleErrors, createNewLogbook, expectNoHorizontalOverflow, openMore } from './helpers/logbook'

// Kosten verdelen over weken (src/model/spread.ts): alleen een overzicht. Een uitgave met "Verdelen over weken" over de
// werkweken bij Sailing Virgins; per geplande week het aandeel onder "Eigenlijke kosten van deze week", en Geld →
// Verdeelde kosten. Er komt een week bij: het aandeel per week wordt kleiner. Alle gegevens verzonnen.

test.use({ viewport: { width: 360, height: 740 } })

function iso(daysFromToday: number): string {
  const d = new Date()
  d.setDate(d.getDate() + daysFromToday)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

async function addSvWeek(page: Page, name: string, start: number) {
  await page.getByRole('button', { name: 'Toevoegen', exact: true }).click()
  await page.getByRole('tab', { name: 'Trip' }).click()
  await page.getByLabel('Startdatum').fill(iso(start))
  await page.getByLabel('Einddatum').fill(iso(start + 6))
  await page.getByLabel('Naam', { exact: true }).fill(name)
  await page.locator('.more-fields').click()
  await page.getByLabel('Organisatie').selectOption({ label: 'Sailing Virgins' })
  await page.getByRole('button', { name: 'Opslaan' }).click()
  await expect(page.locator('.toast')).toHaveText('Trip opgeslagen')
}

async function trueCostOf(page: Page, name: string) {
  await openMore(page, 'Periodes', 'Meer')
  await page.getByRole('searchbox').fill(name)
  await page.locator('.period-row').filter({ hasText: name }).first().click()
  const sheet = page.getByRole('dialog').last()
  await sheet.getByRole('button', { name: 'Toon bedragen' }).click()
  return sheet.getByTestId('true-cost')
}

test('een uitgave verdelen over de weken bij Sailing Virgins; per week het eigenlijke resultaat', async ({ page }) => {
  const errors = collectConsoleErrors(page)
  await mockGithub(page)
  await createNewLogbook(page, 'nl', { olivier: true })
  await addSvWeek(page, 'Nep SV een', 10)
  await addSvWeek(page, 'Nep SV twee', 20)

  // De cursus: € 1.000, verdeeld over de werkweken bij Sailing Virgins vanaf vandaag.
  await page.getByRole('button', { name: 'Toevoegen', exact: true }).click()
  await page.getByRole('tab', { name: 'Uitgave' }).click()
  await page.getByLabel('Bedrag').fill('1000')
  await page.getByLabel('Valuta').selectOption('EUR')
  await page.getByRole('radio', { name: 'Opleiding' }).click()
  await page.getByLabel('Omschrijving').fill('Nepcursus')
  await page.getByLabel('Verdelen over weken').check()
  await expect(page.getByRole('combobox', { name: 'Over', exact: true })).toHaveValue('sailing-virgins')
  await expect(page.getByTestId('spread-preview')).toHaveText('Nu over 2 weken (0 gedaan, 2 gepland) · € 500,00 per week')
  await expectNoHorizontalOverflow(page)
  await page.screenshot({ path: 'screenshots/geld/verdelen-invoer.png' })
  await page.getByRole('button', { name: 'Opslaan' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // Per week: het aandeel van de cursus en het eigenlijke resultaat.
  const block = await trueCostOf(page, 'Nep SV een')
  await expect(block).toContainText('Nepcursus: € 1.000,00 over 2 weken')
  await expect(block).toContainText('−€ 500,00')
  await expect(block).toContainText('Eigenlijk resultaat')
  await expectNoHorizontalOverflow(page)
  await page.screenshot({ path: 'screenshots/geld/verdelen-week.png' })
  await page.keyboard.press('Escape')
  await page.goBack()

  // Een week erbij: het aandeel per week wordt kleiner.
  await page.getByRole('navigation').getByRole('button', { name: 'Vandaag', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await addSvWeek(page, 'Nep SV drie', 30)
  await openMore(page, 'Geld', 'Meer')
  const list = page.getByTestId('spread-costs')
  await expect(list).toContainText('Nepcursus')
  await expect(list).toContainText('€ 1.000,00 over 3 weken (0 gedaan) · € 333,33 per week')
  expect(errors).toEqual([])
})
