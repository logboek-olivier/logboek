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
  await page.getByLabel('Verdelen over weken').selectOption({ label: 'Alleen deze uitgave' })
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

async function addExpense(page: Page, amount: string, note: string, category: string, spread: string, pot?: { name: string; category: string }) {
  await page.getByRole('button', { name: 'Toevoegen', exact: true }).click()
  await page.getByRole('tab', { name: 'Uitgave' }).click()
  await page.getByLabel('Bedrag').fill(amount)
  await page.getByLabel('Valuta').selectOption('EUR')
  await page.getByRole('radio', { name: category, exact: true }).click()
  await page.getByLabel('Omschrijving').fill(note)
  await page.getByLabel('Verdelen over weken').selectOption({ label: spread })
  if (pot) {
    await page.getByLabel('Naam potje').fill(pot.name)
    await page.getByRole('radiogroup', { name: 'Soort kosten' }).getByRole('radio', { name: pot.category }).click()
    await expect(page.getByRole('combobox', { name: 'Over', exact: true })).toHaveValue('sailing-virgins')
    await expectNoHorizontalOverflow(page)
    await page.screenshot({ path: 'screenshots/geld/potje-nieuw.png' })
  }
  await page.getByRole('button', { name: 'Opslaan' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

test('kosten in een potje: cursus en Ubers samen als één bedrag over de weken, per soort', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = collectConsoleErrors(page)
  await mockGithub(page)
  await createNewLogbook(page, 'nl', { olivier: true })
  await addSvWeek(page, 'Nep SV een', 10)
  await addSvWeek(page, 'Nep SV twee', 20)

  // Een nieuw potje bij de cursus, een Uber erbij via de keuzelijst, en een tweede Uber later vanuit het potje.
  await addExpense(page, '1000', 'Nepcursus', 'Opleiding', 'Nieuw potje…', { name: 'Nep Yachtmaster', category: 'Training' })
  await addExpense(page, '60', 'Nep Uber een', 'Reizen', 'In potje: Nep Yachtmaster')
  await addExpense(page, '40', 'Nep Uber twee', 'Reizen', 'Niet verdelen')

  await openMore(page, 'Geld', 'Meer')
  const list = page.getByTestId('spread-costs')
  await expect(list.getByTestId('spread-group-training')).toContainText('Nep Yachtmaster')
  await expect(list.getByTestId('pot-row')).toContainText('€ 1.060,00 over 2 weken (0 gedaan) · € 530,00 per week')
  await expect(list.getByTestId('pot-row')).toContainText('2 uitgaven')
  await list.getByTestId('pot-row').click()
  const sheet = page.getByTestId('pot-sheet')
  await expect(sheet.getByTestId('pot-member')).toHaveCount(2)
  await page.getByRole('button', { name: 'Uitgaven toevoegen' }).click()
  await page.getByTestId('pot-candidate').filter({ hasText: 'Nep Uber twee' }).getByRole('checkbox').check()
  await expectNoHorizontalOverflow(page)
  await page.screenshot({ path: 'screenshots/geld/potje-toevoegen.png' })
  await page.getByRole('button', { name: '1 toevoegen' }).click()
  await expect(page.locator('.toast').first()).toHaveText(/1 uitgave in het potje/)
  await expect(list.getByTestId('pot-row')).toContainText('€ 1.100,00 over 2 weken (0 gedaan) · € 550,00 per week')
  await expect(list.getByTestId('pot-row')).toContainText('3 uitgaven')
  await expectNoHorizontalOverflow(page)
  await page.screenshot({ path: 'screenshots/geld/potjes.png' })

  // Per week: het potje als één regel onder Training.
  while ((await page.getByRole('dialog').count()) > 0) await page.keyboard.press('Escape')
  await page.getByRole('navigation').getByRole('button', { name: 'Vandaag', exact: true }).click()
  const block = await trueCostOf(page, 'Nep SV een')
  await expect(block.getByTestId('true-cost-training')).toContainText('Nep Yachtmaster: € 1.100,00 over 2 weken')
  await expect(block.getByTestId('true-cost-training')).toContainText('−€ 550,00')
  await expectNoHorizontalOverflow(page)
  await page.screenshot({ path: 'screenshots/geld/potje-week.png' })
  expect(errors).toEqual([])
})
