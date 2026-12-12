import { emptyCarProfile } from '../types/carProfile'
import type { ApiCar } from './api'
import type { CarProfileDraft } from '../types/carProfile'

const storageKey = (userId: number) => 'autointellect.car-profile.v2.' + userId

export function matchesProfile(car: ApiCar, draft: CarProfileDraft) {
  return car.brand === draft.brand && car.model === draft.model && car.year === Number(draft.year) &&
    car.region === draft.region && car.mileage === Number(draft.mileage.replace(/\s/g, ''))
}

function parseCarProfile(value: unknown): CarProfileDraft | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const draft = value as Record<string, unknown>
  const textFields = ['brand', 'model', 'year', 'mileage', 'region'] as const
  if (!textFields.every((field) => typeof draft[field] === 'string')) return null
  if (typeof draft.saveToProfile !== 'boolean') return null

  const brand = (draft.brand as string).trim()
  const model = (draft.model as string).trim()
  const year = (draft.year as string).trim()
  const mileage = (draft.mileage as string).replace(/[ \u00a0\u202f]/g, '')
  const region = (draft.region as string).trim()

  if (!brand || brand.length > 100 || !model || model.length > 100) return null
  if (!/^\d{4}$/.test(year) || Number(year) < 1900 || Number(year) > new Date().getFullYear() + 1) return null
  if (!/^\d+$/.test(mileage) || !Number.isSafeInteger(Number(mileage)) || Number(mileage) > 5_000_000) return null
  if (!region || region.length > 100) return null

  return { brand, model, year, mileage, region, saveToProfile: draft.saveToProfile }
}

export function loadSavedCarProfile(userId: number): CarProfileDraft {
  try {
    const stored = localStorage.getItem(storageKey(userId))
    if (!stored) return { ...emptyCarProfile }
    const draft = parseCarProfile(JSON.parse(stored))
    return draft?.saveToProfile ? draft : { ...emptyCarProfile }
  } catch {
    return { ...emptyCarProfile }
  }
}

export function saveCarProfile(userId: number, draft: CarProfileDraft): void {
  if (!draft.saveToProfile) {
    let stored: string | null
    try {
      stored = localStorage.getItem(storageKey(userId))
    } catch {
      return
    }
    if (stored === null) return
    localStorage.removeItem(storageKey(userId))
    return
  }

  const parsed = parseCarProfile(draft)
  if (!parsed) throw new Error('Проверьте данные автомобиля перед сохранением.')
  localStorage.setItem(storageKey(userId), JSON.stringify(parsed))
}
