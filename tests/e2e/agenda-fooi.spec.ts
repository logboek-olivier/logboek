import { expect, test } from '@playwright/test'
import { mockGithub } from './helpers/fake-github'
import { collectConsoleErrors, createNewLogbook, expectNoHorizontalOverflow } from './helpers/logbook'

// Agenda → "Salaris deze maand" (360 px): bij een trip die nog niet voorbij is staat met "Toon bedragen" de geschatte
// fooi eronder, direct in te typen; de som onder de maand telt hem mee. Alles verzonnen.

test.use({ locale: 'nl-NL', viewport: { width: 360, height: 800 } })

test('agenda: geschatte fooi per trip invullen en in de maandsom', async ({ page }) => {
  test.setTimeout(60_000)
  await page.clock.setSystemTime(new Date('2027-03-08T10:00:00'))
  const errors = collectConsoleErrors(page)
  await mockGithub(page)
  await createNewLogbook(page, 'nl', { olivier: true })
  // Een trip van Sailing Virgins van vandaag tot en met 14 maart.
  await page.getByRole('navigation').getByRole('button', { name: 'Deze trip', exact: true }).click()
  await page.getByRole('main').getByRole('button', { name: 'Nieuwe trip' }).first().click()
  const form = page.getByRole('dialog')
  await form.getByLabel('Naam', { exact: true }).fill('Nepweek')
  await form.getByRole('combobox', { name: 'Organisatie' }).selectOption({ label: 'Sailing Virgins' })
  await form.getByRole('button', { name: 'Trip opslaan' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.getByRole('navigation').getByRole('button', { name: 'Agenda', exact: true }).click()
  await page.getByRole('button', { name: 'Toon bedragen' }).click()
  const list = page.locator('.month-salaries')
  // Verwacht salaris invullen.
  const row = list.locator('li').first()
  await row.locator('.month-salary').click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel('Salaris (bedrag)').fill('2000')
  await sheet.getByRole('button', { name: 'Opslaan' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // Nog geen fooi bekend: geen schatting; zelf invullen.
  await expect(row.locator('.month-tip')).toContainText('Fooi (schatting)')
  const cell = row.locator('.month-tip input.amount')
  await cell.fill('300')
  await cell.press('Enter')
  await expect(row.locator('.month-tip')).toContainText('€')
  await expect(page.locator('.agenda-income-sum')).toContainText('fooi (schatting)')
  await expect(page.locator('.agenda-income-sum')).not.toContainText('fooi (schatting) € 0,00')
  await expectNoHorizontalOverflow(page)
  await page.screenshot({ path: 'screenshots/agenda-geld/fooi-360-light-nl.png', fullPage: true })
  expect(errors).toEqual([])
})
