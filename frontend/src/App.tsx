import { useEffect, useState } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Layout } from './components/Layout'
import { RouteEffects } from './components/RouteEffects'
import { Problem } from './pages/Home'
import { Parts } from './pages/Parts'
import { Garage } from './pages/Garage'
import { useMarketPrice } from './lib/useMarketPrice'
import { emptyCarProfile } from './types/carProfile'
import { CarProfile } from './pages/CarProfile'
import { RepairEstimate } from './pages/RepairEstimate'
import { CarValuation } from './pages/CarValuation'
import { Scenarios } from './pages/Scenarios'
import { History } from './pages/History'
import { ServiceRecords } from './pages/ServiceRecords'
import { Login } from './pages/Login'
import { NotFound } from './pages/Placeholder'
import { loadSavedCarProfile } from './lib/carProfileStorage'
import { api, canCompare, errorMessage, getToken, setToken } from './lib/api'
import type { ApiCar, ApiUser, EstimateResult, ScenariosResult } from './lib/api'
import type { CarProfileDraft } from './types/carProfile'

export function App() {
  const { pathname } = useLocation()
  const [session, setSession] = useState(getToken)

  useEffect(() => {
    function expired() { setSession(null) }
    window.addEventListener('auth-expired', expired)
    return () => window.removeEventListener('auth-expired', expired)
  }, [])

  if (!session) {
    return <>
      <RouteEffects />
      <Routes>
        <Route path="/" element={<Login onAuthenticated={(token) => { setToken(token); setSession(token) }} />} />
        <Route path="*" element={<Navigate to="/" replace state={{ from: pathname }} />} />
      </Routes>
    </>
  }

  return <Session key={session} onLogout={() => { setToken(null); setSession(null) }} />
}

function Session({ onLogout }: { onLogout: () => void }) {
  const [user, setUser] = useState<ApiUser | null>(null)
  const [failure, setFailure] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    void api<ApiUser>('/users/me', { signal: controller.signal }).then((profile) => {
      if (!controller.signal.aborted) setUser(profile)
    }).catch((error) => {
      if (!controller.signal.aborted) setFailure(errorMessage(error))
    })
    return () => controller.abort()
  }, [attempt])

  if (!user) return <main className="app-shell app-main">
    {failure ? <div role="alert" className="grid gap-4 justify-items-start">
      <p>{failure}</p>
      <button className="primary-button" onClick={() => { setFailure(''); setAttempt(attempt + 1) }}>Повторить загрузку</button>
      <button className="underline" onClick={onLogout}>Выйти</button>
    </div> : <p role="status">Загружаем профиль…</p>}
  </main>
  return <Workspace user={user} onLogout={onLogout} />
}

function Workspace({ user, onLogout }: { user: ApiUser; onLogout: () => void }) {
  const [problem, setProblem] = useState('')
  const [carDraft, setCarDraft] = useState(() => loadSavedCarProfile(user.id))
  const [priceAsIs, setPriceAsIs] = useState('')
  const [car, setCar] = useState<ApiCar | null>(null)
  const [estimate, setEstimate] = useState<EstimateResult | null>(null)
  const [comparison, setComparison] = useState<ScenariosResult | null>(null)

  function updateProblem(value: string) {
    setProblem(value)
    setPriceAsIs('')
    setEstimate(null)
    setComparison(null)
  }

  const [active, setActive] = useState(false)
  const market = useMarketPrice(active ? car : null)

  function startNew() {
    updateProblem('')
    setActive(false)
  }

  function selectCar(selected: ApiCar, calculate = true) {
    if (car?.id !== selected.id || !calculate) updateProblem('')
    setCar(selected)
    setActive(calculate)
  }

  function acceptCar(draft: CarProfileDraft, savedCar: ApiCar, calculate: boolean) {
    setCarDraft(draft)
    selectCar(savedCar, calculate)
  }

  const hasEstimate = car && estimate
  const comparable = hasEstimate && canCompare(estimate)
  const firstStep = car && active ? '/problem' : '/home'
  const nextStep = comparable ? '/valuation' : hasEstimate ? '/repair' : firstStep

  return <>
    <RouteEffects />
    <Routes>
      <Route element={<Layout user={user} onLogout={onLogout} canDescribe={active} canReview={!!hasEstimate} canValue={!!comparable} canViewScenarios={!!comparison} />}>
        <Route path="/" element={<Navigate to="/home" replace />} />
        <Route path="/home" element={<Garage userId={user.id} draft={carDraft} current={car} onSaved={acceptCar} onSelect={selectCar} />} />
        <Route path="/car" element={<CarProfile userId={user.id} initialDraft={emptyCarProfile} onSaved={acceptCar} />} />
        <Route path="/problem" element={car && active
          ? <Problem key={car.id} car={car} problem={problem} onProblemChange={updateProblem} onCalculated={setEstimate} />
          : <Navigate to="/home" replace />} />
        <Route path="/repair" element={car && estimate
          ? <RepairEstimate car={car} problem={problem} estimate={estimate} />
          : <Navigate to={firstStep} replace />} />
        <Route path="/valuation" element={car && estimate && comparable
          ? <CarValuation market={market} car={car} problem={problem} estimate={estimate} priceAsIs={priceAsIs}
            onPriceChange={(value) => { setPriceAsIs(value); setComparison(null) }} onCalculated={setComparison} />
          : <Navigate to={nextStep} replace />} />
        <Route path="/scenarios" element={car && comparison && comparable
          ? <Scenarios car={car} problem={problem} result={comparison} onStartNew={startNew} />
          : <Navigate to={nextStep} replace />} />
        <Route path="/parts" element={<Parts />} />
        <Route path="/history" element={<History onStartNew={startNew} />} />
        <Route path="/service-records" element={<ServiceRecords preferredCarId={car?.id} draft={carDraft} />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  </>
}
