import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { BadgeCheck, ChartNoAxesColumnIncreasing, GitBranch, Mail } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { BackButton } from '../components/BackButton'
import { Brand } from '../components/Brand'
import { api, errorMessage } from '../lib/api'
import { sections } from '../routes'
import './mobile-forms.css'

function AppleIcon() {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true">
      <path d="M16.7 3.1c-.8 1-1.9 1.7-3.1 1.6-.2-1.2.4-2.4 1.1-3.2C15.5.6 16.7.1 17.8 0c.1 1.2-.4 2.3-1.1 3.1ZM20.2 17.5c-.5 1.2-.8 1.8-1.4 2.8-.9 1.4-2.2 3.1-3.8 3.1-1.4 0-1.8-.9-3.8-.9-1.9 0-2.4.9-3.8.9-1.5.1-2.8-1.5-3.7-2.9C1.1 16.6.5 11 2.1 8.1 3.3 6 5.2 4.8 7.1 4.8c1.5 0 2.5.8 3.8.8 1.2 0 2-.8 3.8-.8 1.4 0 2.9.7 4 1.8-3.5 1.9-2.9 7.1 1.5 8.9v2Z" transform="translate(2 1) scale(.86)" />
    </svg>
  )
}

export function Login({ onAuthenticated }: { onAuthenticated: (token: string) => void }) {
  const navigate = useNavigate()
  const location = useLocation()
  const identifierInput = useRef<HTMLInputElement>(null)
  const request = useRef<AbortController | null>(null)
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [register, setRegister] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => () => request.current?.abort(), [])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (request.current) return
    const value = identifier.trim()
    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)

    if (!isEmail) {
      setError('Введите корректный email.')
      identifierInput.current?.focus()
      return
    }
    if (!password || password.length > 128 || (register && password.length < 8)) {
      setError(register ? 'Пароль должен содержать от 8 до 128 символов.' : 'Введите пароль.')
      return
    }

    setError('')
    setPending(true)
    const controller = new AbortController()
    request.current = controller
    try {
      const body = { email: value, password }
      if (register) {
        await api('/auth/register', { method: 'POST', body, signal: controller.signal })
        if (controller.signal.aborted) return
        setRegister(false)
        setNotice('Аккаунт создан. Если автоматический вход не удался, войдите с этим паролем.')
      }
      const result = await api<{ access_token: string }>('/auth/login', { method: 'POST', body, signal: controller.signal })
      if (controller.signal.aborted) return
      onAuthenticated(result.access_token)
      const from: unknown = location.state?.from
      const destination = typeof from === 'string' && sections.some((section) => section.path === from) ? from : '/home'
      void navigate(destination, { replace: true })
    } catch (error) {
      if (!controller.signal.aborted) setError(errorMessage(error))
    } finally {
      if (request.current === controller) request.current = null
      if (!controller.signal.aborted) setPending(false)
    }
  }

  function showProviderNotice(provider: string) {
    setNotice('Вход через ' + provider + ' пока недоступен. Используйте email и пароль.')
  }

  return (
    <div className="login-page">
      <a href="#login-form" className="skip-link">Перейти к форме входа</a>
      <div className="login-shell">
        <header className="login-header">
          <Brand />
          <BackButton />
        </header>

        <main className="login-content">
          <section className="login-pitch" aria-labelledby="login-pitch-title">
            <p className="login-eyebrow">СПОКОЙНОЕ РЕШЕНИЕ. ПОНЯТНЫЕ ЦИФРЫ.</p>
            <h2 id="login-pitch-title" className="login-pitch-title">
              Узнайте, выгоднее<br className="hidden xl:block" />{' '}
              отремонтировать или продать<br className="hidden xl:block" />{' '}
              автомобиль, за 3 минуты
            </h2>

            <ul className="login-benefits">
              <li>
                <ChartNoAxesColumnIncreasing size={28} strokeWidth={1.1} aria-hidden="true" />
                <span>Честный диапазон цен — от и до, без ложной точности</span>
              </li>
              <li>
                <GitBranch size={28} strokeWidth={1.1} aria-hidden="true" />
                <span>Три сценария: продать как есть, ремонт + продажа, ремонт + эксплуатация</span>
              </li>
              <li>
                <BadgeCheck size={28} strokeWidth={1.1} aria-hidden="true" />
                <span>Чёткая рекомендация с цифрами и объяснением</span>
              </li>
            </ul>
            <p className="login-pitch-note">Без сложных терминов. Окончательное решение — за вами.</p>
          </section>

          <section id="login-form" className="login-card" aria-labelledby="login-title">
            <h1 id="login-title" tabIndex={-1} className={`login-title${register ? ' login-title-register' : ''}`}>{register ? 'Создать аккаунт' : 'Вход в аккаунт'}</h1>
            <p className="login-subtitle">Сохраняйте расчёты и возвращайтесь к ним</p>

            <form onSubmit={handleSubmit} noValidate className="login-form">
              <label htmlFor="identifier" className="sr-only">Email</label>
              <div className="relative">
                <Mail size={20} strokeWidth={1.3} className="login-input-icon" aria-hidden="true" />
                <input
                  ref={identifierInput}
                  id="identifier"
                  name="identifier"
                  type="email"
                  autoComplete="username"
                  placeholder="Email"
                  required
                  maxLength={254}
                  disabled={pending}
                  value={identifier}
                  onChange={(event) => { setIdentifier(event.target.value); setError('') }}
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? 'identifier-error' : undefined}
                  className={error ? 'login-input border-error' : 'login-input'}
                />
              </div>
              <label htmlFor="password" className="sr-only">Пароль</label>
              <input id="password" type="password" placeholder={register ? 'Пароль — минимум 8 символов' : 'Пароль'} autoComplete={register ? 'new-password' : 'current-password'} required maxLength={128} disabled={pending} value={password} onChange={(event) => { setPassword(event.target.value); setError('') }} className="login-input mt-3 pl-4" />
              {error && <p id="identifier-error" role="alert" className="mt-2 text-xs leading-5 text-error">{error}</p>}
              <button type="submit" disabled={pending} className="login-continue disabled:opacity-50">{pending ? 'Подождите…' : register ? 'Зарегистрироваться' : 'Продолжить'}</button>
              <button type="button" disabled={pending} onClick={() => { setRegister(!register); setError(''); setNotice('') }} className="login-switch mt-4 text-sm text-forest hover:underline">{register ? 'Уже есть аккаунт? Войти' : 'Нет аккаунта? Зарегистрироваться'}</button>
            </form>

            <div className="login-divider" aria-hidden="true"><span />или<span /></div>
            <div className="login-social-options grid grid-cols-2 gap-4">
              <button type="button" onClick={() => showProviderNotice('Яндекс')} className="login-social">
                <span aria-hidden="true" className="login-yandex-mark text-[24px] font-semibold leading-none text-[#fc3f3f]">Я</span> Яндекс
              </button>
              <button type="button" onClick={() => showProviderNotice('Apple')} className="login-social"><AppleIcon /> Apple</button>
            </div>

            <p className="login-terms">Нажимая «Продолжить», вы соглашаетесь с Условиями и Политикой конфиденциальности</p>
            {notice && <p role="status" aria-live="polite" className="login-notice mt-3 text-xs leading-5 text-muted">{notice}</p>}
          </section>
        </main>
      </div>
    </div>
  )
}
