import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from 'playwright'
import { focusNativeWindow, pick } from './nativeMenu'
import { installNotebook } from './notebook'
import { fieldLabels, mockForms } from './formFixture'
import { test, expect, type Desktop } from './browser'

const phrase = 'A throwaway passphrase just for this test'
const sample = 'Synthetic credential for example.org only'
const username = 'sample-041@example.org'
const card = '4242 4242 4242 4242'
async function preferences(d: Desktop) {
  const opened = d.app.waitForEvent('window')
  await d.page.evaluate(() =>
    window.arc.request('openWindow', { mode: 'settings', section: 'Profiles' }),
  )
  const page = await opened
  await expect(page.locator('.profiles-settings')).toBeVisible()
  return page
}
async function open(d: Desktop, profile: Page, name = 'Passwords') {
  const opened = d.app.waitForEvent('window')
  await profile.getByRole('button', { name, exact: true }).click()
  const manager = await opened
  manager.setDefaultTimeout(6500)
  await expect(manager.getByRole('main')).toBeVisible()
  await d.waitForWindowFocus(manager)
  return manager
}
async function create(d: Desktop, manager: Page) {
  await manager.getByRole('button', { name: /^Add (password|payment method|address)$/ }).click()
  await manager.getByLabel('New passphrase').fill(phrase)
  await manager.getByLabel('Confirm passphrase').fill(phrase)
  // The actual manager must still have native focus when creating
  // the store. A blurred manager correctly refuses to unlock.
  await d.waitForWindowFocus(manager)
  // A loaded Mac runner can still be dispatching the native press
  // when the ordinary 6.5 s locator budget runs out. Keep one submit
  // and give it the same allowance as the store creation it starts.
  const timeout = 15_000
  await manager.getByRole('button', { name: 'Continue' }).click({ timeout })
  await expect(manager.getByRole('dialog', { name: /Add/ })).toBeVisible({ timeout })
}
async function unlock(manager: Page, pass = phrase) {
  await manager.getByRole('button', { name: 'Unlock saved data' }).click()
  await manager.getByLabel('Passphrase', { exact: true }).fill(pass)
  await manager.getByRole('button', { name: 'Unlock', exact: true }).click()
}
async function checkFiles(d: Desktop) {
  for (const name of ['Sidebar.json', 'Sidebar.json.bak', 'Library.sqlite', 'Library.sqlite-wal']) {
    const content = await readFile(join(d.profile, name)).catch(() => undefined)
    if (name === 'Library.sqlite' || name === 'Sidebar.json') expect(content).toBeDefined()
    if (!content) continue
    for (const text of [sample, phrase, username, card, card.replaceAll(' ', '')]) {
      expect(content.includes(text)).toBe(false)
      expect(content.includes(Buffer.from(text, 'utf16le'))).toBe(false)
    }
  }
}
test('Profiles stores only encrypted entries, hides secrets from the shell, locks and survives a relaunch', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const page = await preferences(d)
  const manager = await open(d, page)
  expect(
    await manager.evaluate(() => [typeof window.arc, typeof window.require, location.protocol]),
  ).toEqual(['undefined', 'undefined', 'file:'])
  expect(await page.evaluate(() => typeof window.savedData)).toBe('undefined')
  expect(await d.page.evaluate(() => typeof window.savedData)).toBe('undefined')
  await create(d, manager)
  await manager.screenshot({ path: info.outputPath('new-password.png'), animations: 'disabled' })
  await manager.getByLabel('Site', { exact: true }).fill('https://example.org:8443/signin?not-stored')
  await manager.getByLabel('Username').fill(username)
  const field = manager.getByLabel('Password', { exact: true })
  await manager.getByRole('button', { name: 'Generate' }).click()
  expect((await field.inputValue()).length).toBe(24)
  await manager.getByRole('button', { name: 'Hide password' }).click()
  await field.fill(sample)
  await manager.getByLabel('Note').fill('Temporary account')
  await manager.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(manager.getByRole('status')).toHaveText('Password saved')
  const item = manager.getByRole('button', { name: /example.org:8443/ })
  await expect(item).toContainText(username)
  await expect(manager.locator('body')).not.toContainText(sample)
  await expect(manager.locator('body')).not.toContainText('not-stored')
  await item.click()
  await expect(field).toHaveAttribute('type', 'password')
  await expect(field).toHaveValue(sample)
  await manager.getByLabel('Note').fill('Revised')
  await manager.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(item).toBeVisible()
  await manager.getByRole('button', { name: 'Lock saved data' }).click()
  await expect(item).toHaveCount(0)
  await unlock(manager, phrase + ' typo')
  await expect(manager.getByRole('alert')).toContainText('Couldn’t unlock')
  await manager.keyboard.press('Escape')
  await manager.close()
  await page.close()
  await checkFiles(d)
  await d.restart()
  const settings = await preferences(d)
  const reopened = await open(d, settings)
  await expect(reopened.locator('.entry')).toHaveCount(0)
  await unlock(reopened)
  await reopened.locator('.entry').click()
  await expect(reopened.getByLabel('Note')).toHaveValue('Revised')
  await reopened.getByRole('button', { name: 'Delete', exact: true }).click()
  await reopened.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(reopened.getByRole('status')).toHaveText('Password deleted')
  await expect(reopened.locator('.entry')).toHaveCount(0)
  await checkFiles(d)
})
test('card summary shows only the last four digits, disappears on lock and is isolated by Profile', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const settings = await preferences(d)
  const manager = await open(d, settings, 'Credit Cards')
  await create(d, manager)
  await manager.screenshot({ path: info.outputPath('new-card.png'), animations: 'disabled' })
  await manager.getByLabel('Card number', { exact: true }).fill(card)
  await manager.getByLabel('Expiration year').selectOption(String(new Date().getFullYear() + 1))
  await manager.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(manager.locator('.entry')).toContainText('Visa •••• 4242')
  await expect(manager.locator('body')).not.toContainText('424242')
  await manager.getByRole('button', { name: 'Menu', exact: true }).click()
  await manager.getByRole('button', { name: 'Passwords', exact: true }).click()
  await expect(manager.locator('.entry')).toHaveCount(0)
  await manager.getByRole('button', { name: 'Menu', exact: true }).click()
  await manager.getByRole('button', { name: 'Payment methods', exact: true }).click()
  await manager.locator('.entry').click()
  await expect(manager.getByLabel('Card number', { exact: true })).toHaveAttribute('type', 'password')
  await d.app.evaluate(({ powerMonitor }) => {
    powerMonitor.emit('lock-screen')
  })
  await expect(manager.getByRole('dialog')).toHaveCount(0)
  await expect(manager.getByRole('button', { name: 'Unlock saved data' })).toBeVisible()
  await manager.close()
  await checkFiles(d)
  await settings.getByRole('button', { name: 'Add Profile' }).click()
  await settings.getByLabel('Profile name').fill('Separate')
  await settings.getByRole('button', { name: 'Create Profile' }).click()
  const peer = await open(d, settings, 'Credit Cards')
  await expect(peer.getByRole('button', { name: 'Add payment method' })).toBeVisible()
  await expect(peer.locator('body')).not.toContainText('4242')
})

async function chooseField(d: Desktop, id = 'secret', label = 'Select password') {
  const wait = d.app.waitForEvent('window', { timeout: 6500 })
  void wait.catch(() => {})
  await pick(d, () => d.guestClick('#' + id, [], undefined, 'right'), [label])
  const page = await wait
  page.setDefaultTimeout(6500)
  await expect(page.getByRole('heading')).toBeVisible()
  // Hidden native windows can have DOM focus before AppKit makes
  // them key. A request at that point correctly returns a locked view.
  await d.waitForWindowFocus(page)
  await page.getByLabel('Passphrase for this Profile').fill(phrase)
  await d.waitForWindowFocus(page)
  // The press returns before the local store has opened. Wait for the
  // form to leave, even when the result is an empty list. A failed
  // unlock or loss of native focus must leave this check failing.
  const timeout = 15_000
  await page.getByRole('button', { name: 'Unlock', exact: true }).click({ timeout })
  await expect(page.locator('form#unlock')).toHaveCount(0, { timeout })
  return page
}
async function fillSelection(page: Page, label = 'Fill Password') {
  const closed = page.waitForEvent('close')
  await page
    .getByRole('button', { name: label, exact: true })
    .click()
    .catch((e) => {
      if (!String(e).includes('Target page, context or browser has been closed')) throw e
    })
  await closed
}

async function signInForm(d: Desktop) {
  await d.skip()
  await mockForms(d)
  await d.open('https://login.example.test:8443/path')
  await d.ready('Test form')
  const settings = await preferences(d)
  const manager = await open(d, settings)
  await create(d, manager)
  await manager.getByLabel('Site', { exact: true }).fill('https://login.example.test:8443/start')
  await manager.getByLabel('Username').fill(username)
  await manager.getByLabel('Password', { exact: true }).fill(sample)
  await manager.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(manager.locator('.entry')).toBeVisible()
  await manager.close()
  await settings.close()
  await d.page.bringToFront()
}

test('a saved password can include the empty username on the same form only after an extra choice', async ({
  desktop: d,
}, info) => {
  test.setTimeout(80000)
  await signInForm(d)
  const login = async (setup = '') =>
    d.guest(`(() => {
    const form=document.querySelector('form')
    form.method='post'
    const user = document.getElementById('user')
    const secret = document.getElementById('secret')
    user.autocomplete = 'username webauthn'
    user.value = ''
    secret.value = ''
    ${setup}
    return true
  })()`)
  await login()
  const values = () =>
    d.guest('[document.getElementById("user").value,document.getElementById("secret").value]')
  const option = (page: Page) => page.getByRole('checkbox', { name: 'Include username' })
  const label = 'Fill Username and Password'
  const first = await chooseField(d)
  await expect(first.getByRole('button', { name: 'Fill Password', exact: true })).toBeEnabled()
  await expect(option(first)).not.toBeChecked()
  await option(first).check()
  await expect(first.getByRole('button', { name: label })).toBeEnabled()
  expect(await values()).toEqual(['', ''])
  // A new node with identical markup is still a different field.
  await login('user.replaceWith(user.cloneNode())')
  await first.getByRole('button', { name: label }).click()
  await expect(first.getByRole('alert')).toContainText('no longer available')
  expect(await values()).toEqual(['', ''])
  await first.close()
  await d.page.bringToFront()
  const fresh = await chooseField(d)
  await expect(fresh.getByRole('button', { name: 'Fill Password', exact: true })).toBeEnabled()
  await expect(option(fresh)).not.toBeChecked()
  await option(fresh).check()
  await fresh.screenshot({ path: info.outputPath('confirm-login.png') })
  await fillSelection(fresh, label)
  expect(await values()).toEqual([username, sample])
  expect(await d.guest('document.body.dataset.submitted')).toBe(undefined)
  await login("user.value='My own draft'")
  const occupied = await chooseField(d)
  await expect(occupied.getByRole('button', { name: 'Fill Password', exact: true })).toBeEnabled()
  await expect(option(occupied)).toHaveCount(0)
  await fillSelection(occupied)
  expect(await values()).toEqual(['My own draft', sample])
})

test('the password picker refuses a changed form and a second or obstructed username field', async ({
  desktop: d,
}) => {
  test.setTimeout(80000)
  await signInForm(d)
  await d.guest('document.querySelector("form").method="post"')
  const first = await chooseField(d)
  const option = (page: Page) => page.getByRole('checkbox', { name: 'Include username' })
  await option(first).check()
  await d.guest('document.querySelector("form").action="https://other.example.test/receive"')
  await first.getByRole('button', { name: 'Fill Username and Password' }).click()
  await expect(first.getByRole('alert')).toContainText('no longer available')
  expect(await d.guest('Array.from(document.querySelectorAll("input"),i=>i.value)')).toEqual([
    '',
    '',
    '',
    '',
    '',
  ])
  await first.close()
  await d.page.bringToFront()
  await d.guest("document.querySelector('form').action='/login';true")
  for (const setup of [
    "const duplicate=user.cloneNode();duplicate.id='other';user.after(duplicate)",
    "document.querySelector('#other').remove();user.style.opacity=0",
    "user.style.opacity=1;document.querySelector('form').method='get'",
    "const form = document.querySelector('form'); form.method='post';form.id='login';document.body.insertAdjacentHTML('beforeend', '<button id=redirect form=login formaction=/other>Send</button>')",
    "document.querySelector('#redirect').remove();user.removeAttribute('autocomplete')",
  ]) {
    await d.guest(`(()=>{const user=document.querySelector('#user');${setup};return true})()`)
    const picker = await chooseField(d)
    await expect(picker.getByRole('button', { name: 'Fill Password', exact: true })).toBeEnabled()
    await expect(option(picker)).toHaveCount(0)
    await picker.close()
    await d.page.bringToFront()
  }
})

test('trusted field selection requires explicit confirmation and binds the login to one HTTPS origin, port and input', async ({
  desktop: d,
}, info) => {
  await signInForm(d)
  const first = await chooseField(d)
  await expect(first.getByText('https://login.example.test:8443', { exact: true })).toBeVisible()
  await expect(first.getByRole('button', { name: 'Fill Password', exact: true })).toBeEnabled()
  await first.screenshot({ path: info.outputPath('confirm-fill.png') })
  expect(await d.guest("document.querySelector('#secret').value")).toBe('')
  await d.guest(
    "document.querySelector('#secret').replaceWith(document.querySelector('#secret').cloneNode())",
  )
  await first.getByRole('button', { name: 'Fill Password', exact: true }).click()
  await expect(first.getByRole('alert')).toContainText('no longer available')
  expect(await d.guest("document.querySelector('#secret').value")).toBe('')
  await first.close()
  await d.page.bringToFront()
  const fresh = await chooseField(d)
  await fillSelection(fresh)
  expect(await d.guest("document.querySelector('#secret').value")).toBe(sample)
  expect(await d.guest("document.querySelector('#user').value")).toBe('')
  expect(await d.guest('document.body.dataset.submitted')).toBe(undefined)
  await d.open('https://login.example.test/path')
  await d.ready('Test form')
  const wrongPort = await chooseField(d)
  await expect(wrongPort.getByText('No saved login matches this exact website and port.')).toBeVisible()
  await expect(wrongPort.locator('.matches button')).toHaveCount(0)
  expect(await d.guest("document.querySelector('#secret').value")).toBe('')
  await wrongPort.close()
  await checkFiles(d)
})

test('the payment picker sends only the field selected by the user, without clipboard or submission', async ({
  desktop: d,
}) => {
  await d.skip()
  await mockForms(d)
  await d.open('https://shop.example.test/pay')
  await d.ready('Test form')
  const settings = await preferences(d)
  const manager = await open(d, settings, 'Credit Cards')
  await create(d, manager)
  await manager.getByLabel('Card number', { exact: true }).fill(card)
  await manager.getByLabel('Expiration year').selectOption(String(new Date().getFullYear() + 2))
  await manager.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(manager.locator('.entry')).toBeVisible()
  await manager.close()
  await settings.close()
  await d.page.bringToFront()
  await d.app.evaluate(({ clipboard }) => {
    clipboard.writeText('unchanged sample')
  })
  const fill = await chooseField(d, 'payment', 'Fill Card Number…')
  await expect(fill.getByText('https://shop.example.test', { exact: true })).toBeVisible()
  await expect(fill.locator('.matches')).toContainText('•••• 4242')
  await expect(fill.locator('body')).not.toContainText(card.replaceAll(' ', ''))
  await fillSelection(fill, 'Fill Card Number')
  expect(await d.guest("document.querySelector('#payment').value")).toBe(card.replaceAll(' ', ''))
  expect(await d.guest("document.querySelector('#secret').value")).toBe('')
  expect(await d.guest("document.querySelector('#user').value")).toBe('')
  expect(await d.guest('document.body.dataset.submitted')).toBe(undefined)
  expect(await d.app.evaluate(({ clipboard }) => clipboard.readText())).toBe('unchanged sample')
  await checkFiles(d)
})

async function addressForm(d: Desktop, lines = false) {
  await d.skip()
  await mockForms(d)
  await d.open('https://shop.example.test/address')
  await d.ready('Test form')
  const settings = await preferences(d)
  const manager = await open(d, settings)
  await manager.getByRole('button', { name: 'Menu' }).click()
  await manager.getByRole('button', { name: 'Addresses', exact: true }).click()
  await create(d, manager)
  await manager.getByLabel('Full name').fill('Sample Person')
  await manager.getByLabel('Address line 1').fill('20 Sample Street')
  await manager.getByLabel('City').fill('Sample City')
  await manager.getByLabel('Email').fill('sample@example.test')
  if (lines) {
    await manager.getByLabel('Address line 2').fill('Unit 3')
    await manager.getByLabel('Country code').fill('US')
    await manager.getByLabel('State or region').fill('CA')
  }
  await manager.getByLabel('Postal code').fill('90210')
  await manager.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(manager.locator('.entry')).toBeVisible()
  await manager.close()
  await settings.close()
  await d.page.bringToFront()
}

test('the address picker fills only a chosen shipping field on an HTTPS page', async ({
  desktop: d,
}) => {
  await addressForm(d)
  const fill = await chooseField(d, 'postcode', 'Fill Postal code…')
  await expect(fill.locator('.matches')).toContainText('Sample Person')
  await fillSelection(fill, 'Fill Postal code')
  expect(await d.guest("document.querySelector('#postcode').value")).toBe('90210')
  expect(await d.guest("document.querySelector('#street').value")).toBe('')
  expect(await d.guest("document.querySelector('#user').value")).toBe('')
  expect(await d.guest('document.body.dataset.submitted')).toBe(undefined)
})

async function checkout(d: Desktop) {
  await addressForm(d)
  await d.guest(`(() => {
    document.body.innerHTML = '<form id="checkout" method="post" action="/ship" onsubmit="event.preventDefault();document.body.dataset.submitted=1">' +
      '<input id="postcode" autocomplete="section-delivery shipping postal-code">' +
      '<input id="street" autocomplete="section-delivery shipping street-address">' +
      '<input id="city" autocomplete="section-delivery shipping address-level2">' +
      '<input id="email" type="email" autocomplete="section-delivery shipping email">' +
      '<input id="other" autocomplete="section-second shipping name">' +
      '<input id="bill" autocomplete="section-delivery billing name">' +
      '<input id="user" autocomplete="username">' +
      '<input id="card" autocomplete="cc-name">' +
      '<button>Submit test</button></form>'
    const form = document.getElementById('checkout')
    document.body.dataset.events = ''
    form.addEventListener('input', (e) => {
      document.body.dataset.events += e.target.id + ','
      document.body.dataset.first ??= [form.postcode.value, form.street.value,form.city.value].join('|')
    })
    return true
  })()`)
}
const addressFill = (d: Desktop) => chooseField(d, 'postcode', 'Fill Postal code…')
const readInputs = (d: Desktop) => d.guest('Array.from(document.querySelectorAll("input"), i=>i.value)')

test('a saved address can fill reviewed shipping fields without billing, other sections or submission', async ({
  desktop: d,
}, info) => {
  await checkout(d)
  const page = await addressFill(d)
  await expect(page.getByRole('button', { name: 'Fill Postal code', exact: true })).toBeEnabled()
  const choices = page.getByRole('group', { name: 'Also fill empty fields' })
  await expect(choices.getByRole('checkbox')).toHaveCount(3)
  await expect(choices.locator(':checked')).toHaveCount(0)
  await choices.getByRole('button', { name: 'Select all' }).click()
  await expect(page.getByRole('button', { name: 'Fill 4 fields' })).toBeEnabled()
  await choices.getByRole('button', { name: 'Clear selection' }).click()
  await expect(choices.locator(':checked')).toHaveCount(0)
  await choices.getByLabel('Street address').check()
  await choices.getByLabel('City').check()
  await expect(choices.getByLabel('Email')).not.toBeChecked()
  expect(await readInputs(d)).toEqual(Array(8).fill(''))
  await page.screenshot({ path: info.outputPath('address-review.png') })
  await fillSelection(page, 'Fill 3 fields')
  expect(await readInputs(d)).toEqual(['90210', '20 Sample Street', 'Sample City', '', '', '', '', ''])
  expect(await d.guest('document.body.dataset.first')).toBe('90210|20 Sample Street|Sample City')
  expect(await d.guest('document.body.dataset.events')).toBe('street,city,postcode,')
  expect(await d.guest('document.body.dataset.submitted')).toBe(undefined)
})

test('an address fill stops before writing anything if a reviewed field or the form changes', async ({
  desktop: d,
}) => {
  test.setTimeout(110_000)
  await checkout(d)
  for (const change of [
    'city.replaceWith(city.cloneNode())',
    'city.maxLength=1',
    'city.style.opacity=0',
    'city.autocomplete="section-delivery billing address-level2"',
    'form.action="/new"',
    'form.insertAdjacentHTML("afterend", "<button form=checkout formaction=/other>Send</button>")',
  ]) {
    await d.guest(`(() => {
      const form = document.getElementById('checkout')
      form.action='/ship'
      form.city.removeAttribute('maxlength')
      form.city.style.opacity=1
      form.city.autocomplete='section-delivery shipping address-level2'
      return true
    })()`)
    const page = await addressFill(d)
    await page.getByRole('button', { name: 'Select all' }).click()
    await d.guest(
      `(()=>{const form=document.getElementById('checkout'); const city=form.city; ${change};return true})()`,
    )
    await page.getByRole('button', { name: 'Fill 4 fields' }).click()
    await expect(page.getByRole('alert')).toContainText('no longer available')
    expect(await readInputs(d)).toEqual(Array(8).fill(''))
    expect(await d.guest('document.body.dataset.events')).toBe('')
    await page.close()
    await d.page.bringToFront()
  }
  const last = await addressFill(d)
  await expect(last.getByRole('button', { name: 'Fill Postal code', exact: true })).toBeEnabled()
  await expect(last.getByRole('checkbox')).toHaveCount(0)
})

test('the address picker skips occupied, duplicated and obscured fields and still supports one-field fill', async ({
  desktop: d,
}) => {
  await checkout(d)
  await d.guest(`(() => {
    const form = document.querySelector('form')
    form.city.value='Keep this'
    form.email.after(form.email.cloneNode())
    form.street.style.visibility='hidden'
    return true
  })()`)
  const page = await addressFill(d)
  await expect(page.getByRole('button', { name: 'Fill Postal code', exact: true })).toBeEnabled()
  await expect(page.getByRole('checkbox')).toHaveCount(0)
  await fillSelection(page, 'Fill Postal code')
  expect(await readInputs(d)).toEqual(['90210', '', 'Keep this', '', '', '', '', '', ''])
})

test('street address line breaks survive in a text area and region menus require an exact option', async ({
  desktop: d,
}) => {
  test.setTimeout(80000)
  await addressForm(d, true)
  await d.guest(`(() => {
    document.body.innerHTML = '<form method="post" action="/ship" onsubmit="return false">' +
      '<textarea style="width:300px;height:80px;margin:18px" id=lines autocomplete="shipping street-address"></textarea>' +
      '<select style="width:200px;height:36px" id=country autocomplete="shipping country">' +
      '<option value="">Country</option><option value="us">USA</option><option value="CA">Canada</option></select>' +
      '<select style="width:200px;height:36px" id=region autocomplete="shipping address-level1">' +
      '<option value="">Region</option><option value="CA">California</option><option value="CA">Duplicate</option></select></form>' +
      '<input id=single autocomplete="billing street-address">'
    return true
  })()`)
  const open = () => chooseField(d, 'lines', 'Fill Street address…')
  const values = () => d.guest('Array.from(document.querySelector("form").elements, i=>i.value)')
  const first = await open()
  await first.getByRole('button', { name: 'Select all' }).click()
  await first.getByRole('button', { name: 'Fill 3 fields' }).click()
  await expect(first.getByRole('alert')).toContainText('no longer available')
  expect(await values()).toEqual(['', '', ''])
  await first.close()
  await d.page.bringToFront()
  await d.guest('document.getElementById("region").lastElementChild.remove();true')
  const page = await open()
  await page.getByLabel('Country code').check()
  await page.getByLabel('State or region').check()
  await fillSelection(page, 'Fill 3 fields')
  expect(await values()).toEqual(['20 Sample Street\nUnit 3', 'us', 'CA'])
  await d.page.bringToFront()
  const one = await chooseField(d, 'single', 'Fill Street address…')
  await fillSelection(one, 'Fill Street address')
  expect(await d.guest('document.getElementById("single").value')).toBe('20 Sample Street, Unit 3')
})

test('changing a Profile filling preference removes just that field action on an already open page', async ({
  desktop: d,
}) => {
  await d.skip()
  await mockForms(d)
  await d.open('https://forms.example.test/')
  await d.ready('Test form')
  const labels = (id: string) => fieldLabels(d, id)
  expect(await labels('postcode')).toContain('Fill Postal code…')
  await d.open('arc://settings/addresses')
  const toggle = d.page.getByRole('switch', { name: 'Offer to fill addresses' })
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  await d.page.locator('.side-row').filter({ hasText: 'Test form' }).first().click()
  await d.ready('Test form')
  expect(await labels('postcode')).not.toContain('Fill Postal code…')
  expect(await labels('payment')).toContain('Fill Card Number…')
  const visible = await d.app.evaluate(
    ({ BaseWindow }) => BaseWindow.getAllWindows().filter((w) => w.isVisible()).length,
  )
  expect(visible).toBe(1)
})

test('a locked import discards its selection, passphrase and preview before offering a fresh choice', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const profile = await preferences(d)
  const manager = await open(d, profile)
  const path = join(d.profile, 'sample-accounts.csv')
  const rows =
    'name,url,username,password\r\nDemo,https://example.org/,' + username + ',' + sample + '\r\n'
  await writeFile(path, rows)
  await d.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, path)
  const button = (name: string) => manager.getByRole('button', { name, exact: true })
  const prompt = manager.getByRole('dialog', { name: 'Import passwords' })
  const recovery = async () => {
    await expect(prompt.getByRole('alert')).toContainText('Choose the CSV again')
    await expect(manager.locator('input[type="password"]')).toHaveCount(0)
    await expect(manager.locator('.entry')).toHaveCount(0)
    for (const text of [phrase, username, sample, 'sample-accounts.csv'])
      await expect(manager.locator('body')).not.toContainText(text)
  }
  await button('Import CSV…').click()
  await button('Choose CSV…').click()
  await manager.getByLabel('New passphrase').fill(phrase)
  // The manager is a modal sheet on Mac. Its parent cannot become
  // key while it is open. Switch to the independent browser window.
  await focusNativeWindow(d, d.page)
  await recovery()
  await focusNativeWindow(d, manager)
  await d.waitForWindowFocus(manager)
  await button('Choose CSV…').click()
  await expect(manager.getByLabel('New passphrase')).toHaveValue('')
  await manager.getByLabel('New passphrase').fill(phrase)
  await manager.getByLabel('Confirm passphrase').fill(phrase)
  await button('Continue').click()
  const review = manager.getByRole('dialog', { name: 'Review passwords' })
  await expect(review).toContainText('1 login ready to import')
  await d.app.evaluate(({ powerMonitor }) => powerMonitor.emit('lock-screen'))
  await recovery()
  await manager.screenshot({
    path: info.outputPath('switch-import-reselect.png'),
    animations: 'disabled',
  })
  await writeFile(path, rows + 'Office,https://example.com/,studio,temporary\r\n')
  await button('Choose CSV…').click()
  const field = manager.getByLabel('Passphrase', { exact: true })
  await expect(field).toHaveValue('')
  await field.fill(phrase)
  await button('Unlock').click()
  await expect(review).toContainText('2 logins ready to import')
  await button('Cancel').click()
  await expect(manager.locator('.entry')).toHaveCount(0)
  await expect(button('Lock saved data')).toBeVisible()
})

test('extension autofill limits update an open page and cannot turn payment or address offers back on', async ({
  desktop: d,
}) => {
  test.setTimeout(80000)
  await d.skip()
  const panel = await installNotebook(d, {
    search: ['privacy'],
    worker: `
      const addresses = chrome.privacy.services.autofillAddressEnabled
      const events = []
      addresses.onChange.addListener(value => events.push(value))
      chrome.runtime.onMessage.addListener((message, sender, send) => {
        if (message === 'events') { send(events); return }
        addresses.set({value: message}, () => send(chrome.runtime.lastError?.message || 'done'))
        return true
      })
    `,
  })
  const window = await d.app.browserWindow(panel)
  await window.evaluate((w) => w.hide())
  await window.dispose()
  const id = await panel.evaluate(() => chrome.runtime.id)
  const addresses = () => panel.evaluate(() => chrome.privacy.services.autofillAddressEnabled.get({}))
  const payments = () => panel.evaluate(() => chrome.privacy.services.autofillCreditCardEnabled.get({}))
  const limit = () => panel.evaluate(() => chrome.runtime.sendMessage(false))
  const free = { value: true, levelOfControl: 'controllable_by_this_extension' }
  const off = { value: false, levelOfControl: 'controlled_by_this_extension' }
  await focusNativeWindow(d, d.page)
  await expect(payments()).rejects.toThrow(/Allow privacy settings/)
  expect(await limit()).toContain('Allow privacy settings')
  await d.open('arc://extensions/?id=' + id)
  const grant = d.page.getByRole('switch', { name: 'Allow privacy settings' })
  await expect(d.page.getByText(/restrict address and payment autofill settings/)).toBeVisible()
  await grant.click()
  await expect(grant).toBeChecked()
  expect(await addresses()).toEqual(free)
  expect(await payments()).toEqual(free)
  await mockForms(d)
  await d.open('https://forms.example.test/')
  await d.ready('Test form')
  expect(await fieldLabels(d, 'postcode')).toContain('Fill Postal code…')
  expect(await limit()).toBe('done')
  expect(await addresses()).toEqual(off)
  await expect.poll(() => panel.evaluate(() => chrome.runtime.sendMessage('events'))).toEqual([off])
  expect(await fieldLabels(d, 'postcode')).not.toContain('Fill Postal code…')
  expect(await fieldLabels(d, 'payment')).toContain('Fill Card Number…')
  await panel.evaluate(() => chrome.privacy.services.autofillCreditCardEnabled.set({ value: false }))
  expect(await payments()).toEqual(off)
  expect(await fieldLabels(d, 'payment')).not.toContain('Fill Card Number…')
  expect(await fieldLabels(d, 'secret')).toContain('Select password')
  expect((await d.snapshot()).profiles[0].disabledFill).toBeUndefined()
  await d.open('arc://settings/addresses')
  const toggle = d.page.getByRole('switch', { name: 'Offer to fill addresses' })
  await expect(toggle).toBeDisabled()
  await expect(toggle).not.toBeChecked()
  await expect(d.page.getByRole('img', { name: 'Offer to fill addresses' })).toBeVisible()
  await panel.evaluate(() => chrome.privacy.services.autofillAddressEnabled.clear({}))
  await expect(toggle).toBeEnabled()
  await expect(toggle).toBeChecked()
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  await expect.poll(addresses).toEqual({ ...free, value: false })
  expect(await panel.evaluate(() => chrome.runtime.sendMessage(true))).toContain('cannot turn it on')
  await d.page.locator('.side-row').filter({ hasText: 'Extension' }).first().click()
  await grant.click()
  await expect(grant).not.toBeChecked()
  await expect(payments()).rejects.toThrow(/Allow privacy settings/)
  await d.page.locator('.side-row').filter({ hasText: 'Test form' }).first().click()
  await d.ready('Test form')
  expect(await fieldLabels(d, 'payment')).toContain('Fill Card Number…')
  expect(await fieldLabels(d, 'postcode')).not.toContain('Fill Postal code…')
})

test('an extension restriction received during address review stops the pending fill', async ({
  desktop: d,
}) => {
  await checkout(d)
  const panel = await installNotebook(d, { search: ['privacy'] })
  const id = await panel.evaluate(() => chrome.runtime.id)
  const options = await d.app.browserWindow(panel)
  await options.evaluate((w) => w.hide())
  await options.dispose()
  const profileId = (await d.snapshot()).profiles[0].id
  await d.page.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { profileId, id, op: 'grantPrivacy' }),
    { profileId, id },
  )
  await focusNativeWindow(d, d.page)
  const chooser = await addressFill(d)
  await chooser.getByRole('button', { name: 'Select all' }).click()
  const fill = chooser.getByRole('button', { name: 'Fill 4 fields' })
  await expect(fill).toBeEnabled()
  await panel.evaluate(() => chrome.privacy.services.autofillAddressEnabled.set({ value: false }))
  await fill.click()
  await expect(chooser.getByRole('alert')).toContainText('An extension turned off address autofill')
  expect(await readInputs(d)).toEqual(Array(8).fill(''))
  expect(await d.guest('document.body.dataset.events')).toBe('')
  await chooser.close()
  await focusNativeWindow(d, d.page)
  expect(await fieldLabels(d, 'postcode')).not.toContain('Fill Postal code…')
})

test('locking a fill chooser clears an unfinished passphrase before the Profile is unlocked', async ({
  desktop: d,
}) => {
  await addressForm(d)
  const wait = d.app.waitForEvent('window')
  await pick(d, () => d.guestClick('#postcode', [], undefined, 'right'), ['Fill Postal code…'])
  const chooser = await wait
  const input = chooser.getByLabel('Passphrase for this Profile')
  await expect(input).toBeVisible()
  await d.waitForWindowFocus(chooser)
  const empty = () => input.evaluate((field: HTMLInputElement) => !field.value)
  await input.fill('unfinished sample')
  expect(await empty()).toBe(false)
  await d.app.evaluate(({ powerMonitor }) => powerMonitor.emit('lock-screen'))
  await expect.poll(empty).toBe(true)
  await expect(chooser.locator('.matches')).toHaveCount(0)
  expect(await d.guest('document.getElementById("postcode").value')).toBe('')

  // The dialog can still be used with a fresh entry after returning.
  await d.waitForWindowFocus(chooser)
  await input.fill(phrase)
  await chooser.getByRole('button', { name: 'Unlock', exact: true }).click()
  await expect(chooser.locator('.matches')).toContainText('Sample Person')
  await d.app.evaluate(({ powerMonitor }) => powerMonitor.emit('suspend'))
  await expect(chooser.locator('.matches')).toHaveCount(0)
  await expect.poll(empty).toBe(true)
})

test('the legacy autofill extension switch writes both choices together and only clears its own value', async ({
  desktop: d,
}) => {
  await d.skip()
  const panel = await installNotebook(d, {
    search: ['privacy'],
    worker: `
      const services = chrome.privacy.services
      const combined = services.autofillEnabled
      const events = []
      const settings = [services.autofillCreditCardEnabled, services.autofillAddressEnabled, combined]
      settings.forEach((s, i) => s?.onChange.addListener(val => events.push([i, val.value])))
      chrome.runtime.onMessage.addListener((message, sender, send) => {
        if (message === 'events') { send(events.splice(0)); return }
        if (!combined) { send('missing autofillEnabled'); return }
        combined.set({value: message}, () => send(chrome.runtime.lastError?.message || 'done'))
        return true
      })
    `,
  })
  const window = await d.app.browserWindow(panel)
  await window.evaluate((w) => w.hide())
  await window.dispose()
  const id = await panel.evaluate(() => chrome.runtime.id)
  const set = (value: boolean) => panel.evaluate((v) => chrome.runtime.sendMessage(v), value)
  const events = () => panel.evaluate(() => chrome.runtime.sendMessage('events'))
  const status = () =>
    panel.evaluate(async () => {
      const services = chrome.privacy.services
      return Promise.all([
        services.autofillEnabled.get({}),
        services.autofillAddressEnabled.get({}),
        services.autofillCreditCardEnabled.get({}),
      ])
    })
  const off = { value: false, levelOfControl: 'controlled_by_this_extension' }
  const enabled = { value: true, levelOfControl: 'controlled_by_this_extension' }
  const free = { value: true, levelOfControl: 'controllable_by_this_extension' }
  await focusNativeWindow(d, d.page)
  expect(await set(false)).toContain('Allow privacy settings')
  await d.open('arc://extensions/?id=' + id)
  const grant = d.page.getByRole('switch', { name: 'Allow privacy settings' })
  await grant.click()
  await expect(grant).toBeChecked()
  expect(await status()).toEqual([free, free, free])
  expect(await set(false)).toBe('done')
  expect(await status()).toEqual([off, off, off])
  expect(await events()).toEqual([
    [0, false],
    [1, false],
    [2, false],
  ])
  await panel.evaluate(() => chrome.privacy.services.autofillCreditCardEnabled.set({ value: true }))
  expect(await status()).toEqual([off, off, enabled])
  // Setting the same value again must reapply the two independent choices.
  await panel.evaluate(() => chrome.privacy.services.autofillEnabled.set({ value: false }))
  expect(await status()).toEqual([off, off, off])
  await panel.evaluate(() => chrome.privacy.services.autofillEnabled.clear({}))
  expect(await status()).toEqual([free, off, off])
  expect(await events()).toEqual([
    [0, true],
    [0, false],
    [2, true],
  ])
  await panel.evaluate(() => chrome.privacy.services.autofillAddressEnabled.clear({}))
  await d.open('arc://settings/addresses')
  const toggle = d.page.getByRole('switch', { name: 'Offer to fill addresses' })
  await expect(toggle).toBeEnabled()
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  const disabled = { ...free, value: false }
  await expect.poll(status).toEqual([free, disabled, off])
  // An address preference must also prevent a partial write to cards.
  expect(await set(true)).toContain('cannot turn it on')
  expect(await status()).toEqual([free, disabled, off])
  await expect(
    panel.evaluate(() =>
      chrome.privacy.services.autofillEnabled.clear({ scope: 'incognito_session_only' }),
    ),
  ).rejects.toThrow(/regular Profile/)
  expect((await d.snapshot()).profiles[0].disabledFill).toEqual(['addresses'])
})

test('an extension can exclude one site from autofill without seeing the Profile’s other sites', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const data = await d.snapshot()
  const id = data.profiles[0].id
  data.profiles[0].fillBlocks = { 'https://personal.example.test': ['cards'] }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const panel = await installNotebook(d, {
    search: ['privacy'],
    worker: `
      const setting = chrome.privacy.services.autofillSettings
      const events = []
      setting?.onChange.addListener(value => events.push(value))
      chrome.runtime.onMessage.addListener((message, sender, send) => {
        if (!setting) { send('missing autofillSettings'); return }
        if (message === 'events') { send(events); return }
        const reply = v => send(chrome.runtime.lastError?.message || v || 'ok')
        if (message === 'get') setting.get({}, reply)
        else if (message === 'clear') setting.clear({}, reply)
        else setting.set({value: message}, reply)
        return true
      })
    `,
  })
  const options = await d.app.browserWindow(panel)
  await options.evaluate((w) => w.hide())
  await options.dispose()
  const extension = await panel.evaluate(() => chrome.runtime.id)
  const ask = (message: unknown) => panel.evaluate((m) => chrome.runtime.sendMessage(m), message)
  const rule = { urlPattern: 'https://[*.]forms.example.test', blockedTypes: ['contact_info'] }
  const free = { value: [], levelOfControl: 'controllable_by_this_extension' }
  const owned = { value: [rule], levelOfControl: 'controlled_by_this_extension' }
  await focusNativeWindow(d, d.page)
  expect(await ask('get')).toContain('Allow privacy settings')
  await d.page.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { profileId, id, op: 'grantPrivacy' }),
    { profileId: id, id: extension },
  )
  expect(await ask('get')).toEqual(free)
  await mockForms(d)
  const url = 'https://order.forms.example.test/checkout'
  await d.open(url)
  await d.ready('Test form')
  expect(await fieldLabels(d, 'postcode')).toContain('Fill Postal code…')
  expect(await ask([rule])).toBe('ok')
  expect(await ask('get')).toEqual(owned)
  expect(await ask('events')).toEqual([owned])
  expect(await fieldLabels(d, 'postcode')).not.toContain('Fill Postal code…')
  expect(await fieldLabels(d, 'payment')).toContain('Fill Card Number…')
  expect(await fieldLabels(d, 'secret')).toContain('Select password')
  expect(await ask([{ ...rule, urlPattern: 'https://*.test' }])).toMatch(/autofill rule/)
  expect(await ask('get')).toEqual(owned)
  await d.open('arc://settings/addresses')
  const rows = d.page.getByRole('group', { name: 'Sites blocked from address autofill' })
  await expect(rows).toContainText('https://[*.]forms.example.test:*')
  await expect(rows.getByRole('img', { name: 'Controlled by Notebook' })).toBeVisible()
  await expect(rows.getByRole('button', { name: /Remove/ })).toHaveCount(0)
  await d.snap(info.outputPath('extension-site-fill.png'))
  expect(await ask('clear')).toBe('ok')
  await expect(rows).toHaveCount(0)
  expect(await ask('events')).toEqual([owned, free])
  await d.open('https://personal.example.test/')
  await d.ready('Test form')
  expect(await fieldLabels(d, 'postcode')).toContain('Fill Postal code…')
  expect(await fieldLabels(d, 'payment')).not.toContain('Fill Card Number…')
  expect(await ask('get')).toEqual(free)
  await panel.evaluate(async () => {
    const api = chrome.privacy.services as typeof chrome.privacy.services & {
      autofillSettings: chrome.types.ChromeSetting
    }
    await api.autofillSettings.set({ value: [{ urlPattern: '*', blockedTypes: ['all'] }] })
  })
  expect(await fieldLabels(d, 'postcode')).not.toContain('Fill Postal code…')
  expect(await fieldLabels(d, 'secret')).toContain('Select password')
  await d.page.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { profileId, id, op: 'revokePrivacy' }),
    { profileId: id, id: extension },
  )
  expect(await fieldLabels(d, 'postcode')).toContain('Fill Postal code…')
  expect(await fieldLabels(d, 'payment')).not.toContain('Fill Card Number…')
  expect(await ask('get')).toContain('Allow privacy settings')
})
