import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const car = { id: 8, brand: 'Hyundai', model: 'Solaris', year: 2018, mileage: 85000, region: 'Москва' }
const estimate = {
  recognized: true, min_price: 15000, max_price: 18000,
  works: [{ id: 2, name: 'Замена стойки', category: 'Подвеска', min_price: 15000, max_price: 18000 }],
}

async function setup(page: Page) {
  const state = {
    userId: 1, creates: 0, scenarios: 0, registrations: 0, failLogin: false,
    cars: [] as typeof car[], estimate, failProfile: false, failCars: false,
  }
  await page.route('**/api/**', async (route) => {
    const req = route.request()
    const { pathname } = new URL(req.url())
    switch (pathname) {
      case '/api/auth/register':
        state.registrations++
        return route.fulfill({ status: 201, json: {} })
      case '/api/auth/login':
        return state.failLogin ? route.fulfill({ status: 503 }) : route.fulfill({ json: { access_token: 'test-' + state.userId } })
      case '/api/users/me':
        return state.failProfile ? route.fulfill({ status: 503 }) : route.fulfill({ json: { id: state.userId, email: 'user@example.org' } })
      case '/api/reference/brands': return route.fulfill({ json: [{ id: 1, name: car.brand }] })
      case '/api/reference/models': return route.fulfill({ json: [{ id: 1, name: car.model }] })
      case '/api/reference/regions': return route.fulfill({ json: [{ id: 1, name: car.region }] })
      case '/api/cars':
        if (req.method() === 'GET') return state.failCars ? route.fulfill({ status: 503 }) : route.fulfill({ json: state.cars })
        state.creates++
        state.cars.push({ id: car.id, ...req.postDataJSON() })
        return route.fulfill({ status: 201, json: state.cars.at(-1) })
      case '/api/calculations/estimate': return route.fulfill({ json: state.estimate })
      case '/api/calculations/scenarios':
        state.scenarios++
        return route.fulfill({ status: 503 })
      case '/api/service-records': return route.fulfill({ json: [] })
      default: return route.fulfill({ status: 404 })
    }
  })
  await page.goto('/')
  return state
}

async function login(page: Page) {
  await page.fill('#identifier', 'user@example.org')
  await page.fill('#password', 'example-password')
  await page.click('.login-continue')
}

async function fillCar(page: Page) {
  await page.selectOption('#car-brand', car.brand)
  await page.selectOption('#car-model', car.model)
  await page.selectOption('#car-year', String(car.year))
  await page.fill('#car-mileage', '85 000')
  await page.selectOption('#car-region', car.region)
}

test('standalone add, retry on lookup failure and reuse after reload', async ({ page }) => {
  const state = await setup(page)
  await login(page)
  await fillCar(page)
  const viewport = page.viewportSize()!
  await page.setViewportSize({ width: 480, height: 800 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(480)
  await page.setViewportSize(viewport)
  state.failCars = true
  await page.click('button[value=save]')
  await expect(page.getByRole('alert')).toBeVisible()
  expect(state.creates).toBe(0)
  state.failCars = false
  await page.click('button[value=save]')
  await expect(page.locator('article')).toContainText('Hyundai Solaris')
  await page.reload()
  await page.click('article a[href="/problem"]')
  await page.fill('#problem', 'Стук в подвеске')
  await page.click('.home-calculate')
  await page.getByText('Что входит в расчёт').click()
  await expect(page.getByText('Замена стойки')).toBeVisible()
  expect(state.creates).toBe(1)
  await page.click('a[href="/valuation"]')
  await page.fill('#price-as-is', '500000')
  await expect(page.getByRole('alert')).toBeVisible()
  await page.getByRole('button', { name: 'Повторить' }).click()
  await expect.poll(() => state.scenarios).toBe(2)
  await page.click('.brand-link')
  await page.click('article a[href="/problem"]')
  await page.fill('#problem', 'Стук спереди')
  await page.click('.home-calculate')
  await page.click('a[href="/valuation"]')
  await expect(page.locator('#price-as-is')).toHaveValue('')
  expect(state.creates).toBe(1)
  state.cars.push({ ...car, id: 33, mileage: 100000 })
  await page.goto('/service-records')
  await expect(page.locator('#service-log-car')).toHaveValue(String(car.id))
})

for (const recognized of [true, false]) {
  test('diagnostics alone cannot trigger a sale recommendation, recognized=' + recognized, async ({ page }) => {
    const state = await setup(page)
    state.estimate = {
      recognized, min_price: 2000, max_price: 2000,
      works: [{ id: 30, category: 'Диагностика', name: 'Компьютерная диагностика', min_price: 2000, max_price: 2000 }],
    }
    await login(page)
    await fillCar(page)
    await page.click('.car-continue')
    await page.fill('#problem', recognized ? 'Горит Check Engine' : 'Машина дёргается')
    await page.click('.home-calculate')
    await expect(page.locator('h1')).toHaveText('Стоимость диагностики')
    await page.click('.account-button')
    await expect(page.locator('a[href="/valuation"], a[href="/scenarios"]')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.getByText('Уточнить описание').click()
    await expect(page.locator('#problem')).not.toHaveValue('')
    expect(state.scenarios).toBe(0)
  })
}

test('session retry, account isolation and navigation after login', async ({ page }) => {
  const state = await setup(page)
  state.failProfile = true
  await login(page)
  await expect(page.getByRole('alert')).toBeVisible()
  state.failProfile = false
  await page.getByText('Повторить загрузку').click()
  await fillCar(page)
  await page.click('button[value=save]')
  await expect(page.locator('article')).toContainText('Hyundai')
  await page.goto('/')
  await expect(page).toHaveURL('/home')
  await page.click('.account-button')
  await page.click('h1', { position: { x: 2, y: 10 } })
  await expect(page.locator('.account-menu')).toHaveCount(0)
  await page.click('.account-button')
  await page.getByText('Выйти').click()
  await expect(page).toHaveURL('/')
  state.userId = 2
  state.cars = []
  await login(page)
  await expect(page.locator('#car-brand')).toHaveValue('')
})

test('login retry after registration does not register twice', async ({ page }) => {
  const state = await setup(page)
  state.failLogin = true
  await page.getByText(/Нет аккаунта/).click()
  await login(page)
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.locator('h1')).toHaveText('Вход в аккаунт')
  state.failLogin = false
  await page.click('.login-continue')
  await expect(page.locator('#car-brand')).toBeVisible()
  expect(state.registrations).toBe(1)
})

test('journal dialog retains unsaved fields on an inside click', async ({ page }) => {
  const state = await setup(page)
  state.cars = [car]
  await login(page)
  await page.goto('/service-records')
  await page.click('.service-log-empty-add')
  const dialog = page.getByRole('dialog')
  await dialog.locator('[name=workName]').fill('Замена фильтра')
  await dialog.click({ position: { x: 14, y: 14 } })
  await expect(dialog.locator('[name=workName]')).toHaveValue('Замена фильтра')
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
})

test('the first journal entry starts with adding a car without a repair', async ({ page }) => {
  const state = await setup(page)
  await login(page)
  await expect(page.locator('#car-brand')).toBeVisible()
  await page.goto('/service-records')
  await page.locator('.service-log-empty-add').click()
  await fillCar(page)
  await page.click('button[value=save]')
  await expect(page).toHaveURL('/service-records')
  await page.locator('.service-log-empty-add').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  expect(state.creates).toBe(1)
  expect(state.scenarios).toBe(0)
})

test('market lookup overlaps the estimate and never replaces the damaged price', async ({ page }) => {
  const state = await setup(page)
  state.cars = [car]
  state.estimate = { ...estimate, works: [...estimate.works, { ...estimate.works[0], id: 8, name: 'Замена шаровой' }] }
  let release = () => {}
  const gate = new Promise<void>((resolve) => { release = resolve })
  const lookups: URL[] = []
  const estimates: string[] = []
  await page.route('**/api/market-prices?*', async (route) => {
    lookups.push(new URL(route.request().url()))
    await gate
    await route.fulfill({ json: { price: 800000, samples: 7, exact_year: false, year: 2017 } })
  })
  await page.route('**/api/calculations/estimate', async (route) => {
    estimates.push(route.request().postDataJSON().problem_text)
    await route.fulfill({ json: state.estimate })
  })
  try {
    await login(page)
    await page.click('article a[href="/problem"]')
    await expect.poll(() => lookups.length).toBe(1)
    expect(Object.fromEntries(lookups[0].searchParams)).toEqual({ brand: 'Hyundai', model: 'Solaris', year: '2018', mileage: '85000' })
    await page.fill('#problem', 'Стучит подвеска')
    await expect.poll(() => estimates).toEqual(['Стучит подвеска'])
    await page.click('.home-calculate')
    await expect(page.getByText('Замена шаровой')).toBeVisible()
    await page.click('a[href="/valuation"]')
    await page.fill('#price-as-is', '450000')
    await expect(page.locator('#market-info')).toContainText('Ищем')
    release()
    await expect(page.locator('#market-info')).toContainText('Средняя стоимость без поломки на Дром: 800 000 ₽')
    await expect(page.locator('#market-info')).toContainText('2017')
    await expect(page.locator('#price-as-is')).toHaveValue('450000')
    expect(estimates).toHaveLength(1)
    expect(lookups).toHaveLength(1)
    expect(state.creates).toBe(0)
  } finally { release() }
})

test('PDF is requested for the selected vehicle with authentication and can be retried', async ({ page }) => {
  const state = await setup(page)
  state.cars = [car, { ...car, id: 12, model: 'Creta' }]
  let releaseReport!: () => void
  const reportReady = new Promise<void>((resolve) => { releaseReport = resolve })
  let calls = 0
  await page.route('**/api/service-records/report?*', async (route) => {
    expect(route.request().headers().authorization).toBe('Bearer test-1')
    expect(new URL(route.request().url()).searchParams.get('car_id')).toBe(String(car.id))
    if (++calls === 1) return route.fulfill({ status: 503 })
    await reportReady
    return route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.7' })
  })
  await login(page)
  await page.click('.app-navigation [href="/service-records"]')
  await page.selectOption('#service-log-car', String(car.id))
  const button = page.getByRole('button', { name: 'Скачать PDF-отчёт', exact: true })
  await button.click()
  await expect(page.getByRole('alert')).toBeVisible()
  const file = page.waitForEvent('download')
  try {
    await button.click()
    await expect(page.getByRole('button', { name: 'Формируем отчёт…' })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Посмотреть отчёт' })).toBeDisabled()
  } finally {
    releaseReport()
  }
  expect((await file).suggestedFilename()).toBe('service-report-8.pdf')
  await expect(button).toBeEnabled()
  expect(calls).toBe(2)
})

test('parts load on submit only, with local filters and fresh repeated searches', async ({ page, isMobile }) => {
  const state = await setup(page)
  state.cars = [car]
  const offer = { id: 77, oem: '58101-2SA00', name: 'Передние тормозные колодки', condition: 'new', price: 5200, region: 'Москва', url: 'https://bibinet.ru/part/moskva/invnn-1' }
  const queries: URLSearchParams[] = []
  await page.route('**/api/parts?*', (route) => {
    const params = new URL(route.request().url()).searchParams
    queries.push(params)
    const items = params.get('q') === 'пусто' ? [] : [offer, { ...offer, id: 78, condition: 'used', price: 1300, region: 'Самара' }]
    return route.fulfill({ json: { items, total: items.length, source_url: 'https://bibinet.ru/part/', source_total: 82 } })
  })
  await login(page)
  await page.click('.app-navigation [href="/parts"]')
  const search = page.getByRole('searchbox')
  const find = async (value: string) => {
    await search.fill(value)
    await search.press('Enter')
  }
  await expect(page.getByText('Быстрый поиск')).toBeVisible()
  expect(queries).toHaveLength(0)
  await page.getByLabel('Автомобиль из гаража').selectOption('8')
  await find('58101-2SA00')
  await expect(page.locator('.part-card').first()).toContainText('5 200 ₽')
  await expect(page.locator('.part-link').first()).toHaveAttribute('href', offer.url)
  expect(Object.fromEntries(queries[0])).toMatchObject({ oem: '58101-2SA00', brand: 'Hyundai', model: 'Solaris' })
  if (isMobile) await page.getByRole('button', { name: 'Фильтры', exact: true }).click()
  await page.getByLabel('Цена от').fill('1200')
  await page.getByLabel('Цена до').fill('900')
  await expect(page.getByRole('alert')).toContainText('не должна превышать')
  await page.getByLabel('Цена до').fill('9500')
  await page.getByLabel('Новая').check()
  await expect(page.locator('.part-card')).toHaveCount(1)
  await page.locator('.parts-filters select').selectOption('Самара')
  await expect(page.getByText('Ничего не найдено')).toBeVisible()
  await page.locator('.parts-empty button').click()
  await page.getByLabel('Сортировка').selectOption('asc')
  await expect(page.locator('.part-card').first()).toContainText('1 300 ₽')
  expect(queries).toHaveLength(1)
  await search.press('Enter')
  await expect.poll(() => queries.length).toBe(2)
  await expect(page.locator('.part-card')).toHaveCount(2)
  if (isMobile) await page.locator('[aria-controls="parts-car"]').click()
  await page.getByRole('button', { name: 'Очистить', exact: true }).click()
  await find('XTA210930Y2765432')
  await expect.poll(() => queries.at(-1)?.get('vin')).toBe('XTA210930Y2765432')
  await find('пусто')
  await expect(page.getByText('Ничего не найдено')).toBeVisible()
  await page.locator('.parts-empty button').click()
  await expect(search).toHaveValue('')
  await page.getByRole('button', { name: 'Генератор' }).click()
  await expect.poll(() => queries.at(-1)?.get('q')).toBe('Генератор')
})

test('parts source failure offers a retry and clears stale offers on input', async ({ page }) => {
  await setup(page)
  let calls = 0
  await page.route('**/api/parts?*', (route) => {
    if (++calls === 1) return route.fulfill({ status: 503, json: { detail: 'Бибинет временно недоступен.' } })
    return route.fulfill({ json: { items: [{ id: 33, price: 900, condition: 'new', name: 'Фара' }] } })
  })
  await login(page)
  await page.click('.app-navigation [href="/parts"]')
  await page.getByRole('button', { name: 'Левая фара' }).click()
  await expect(page.getByRole('alert')).toContainText('Бибинет временно недоступен')
  await page.getByRole('button', { name: 'Повторить' }).click()
  await expect(page.locator('.part-card')).toBeVisible()
  await page.getByRole('searchbox').fill('правая фара')
  await expect(page.locator('.part-card')).toHaveCount(0)
  expect(calls).toBe(2)
})
