import { closeOnBackdrop } from '../lib/dialog'
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ChevronDown, History, LogOut, X } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { sections } from '../routes'
import { BackButton } from './BackButton'
import { Brand } from './Brand'
import type { ApiUser } from '../lib/api'

const mobileFlowRoutes = ['/home', '/car', '/problem', '/repair', '/valuation', '/scenarios', '/history']

export function Layout({ user, onLogout, canDescribe, canReview, canValue, canViewScenarios }: {
  user: ApiUser
  onLogout: () => void
  canDescribe: boolean
  canReview: boolean
  canValue: boolean
  canViewScenarios: boolean
}) {
  const account = useRef<HTMLDivElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  function isAvailable(path: string) {
    if (path === '/problem') return canDescribe
    if (path === '/repair') return canReview
    if (path === '/valuation') return canValue
    if (path === '/scenarios') return canViewScenarios
    return true
  }
  const [menuOpen, setMenuOpen] = useState(false)
  const { pathname } = useLocation()
  const isParts = pathname === '/parts'
  const mobileFlow = mobileFlowRoutes.includes(pathname)
  useEffect(() => {
    if (!menuOpen) return
    function closeOutside(event: Event) {
      if (event.target instanceof Node && !account.current?.contains(event.target)) setMenuOpen(false)
    }
    function closeMenu() { setMenuOpen(false) }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('focusin', closeOutside)
    window.addEventListener('popstate', closeMenu)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('focusin', closeOutside)
      window.removeEventListener('popstate', closeMenu)
    }
  }, [menuOpen])
  const aboutDialog = useRef<HTMLDialogElement>(null)

  return (
    <div className={mobileFlow ? 'min-h-dvh app-mobile-flow' : 'min-h-dvh'}>
      <a href="#main-content" className="skip-link">Перейти к содержимому</a>
      <header className="app-header">
        <div className={`app-shell app-topbar app-topbar-expanded${isParts ? ' app-topbar-parts' : ''}${pathname === '/home' ? ' app-mobile-home' : ''}`}>
          <Brand />
          <nav aria-label="Основная навигация" className="app-navigation">
            <NavLink to="/home" className={({ isActive }) => isActive || ['/car', '/problem', '/repair', '/valuation', '/scenarios'].includes(pathname) ? 'app-tab app-tab-active' : 'app-tab'}>Главная</NavLink>
            <NavLink to="/history" className={({ isActive }) => isActive ? 'app-tab app-tab-active' : 'app-tab'}>История<span className="hidden sm:inline">&nbsp;расчётов</span></NavLink>
            <NavLink to="/service-records" className={({ isActive }) => isActive ? 'app-tab app-tab-service-log app-tab-active' : 'app-tab app-tab-service-log'}>Журнал<span className="hidden sm:inline">&nbsp;обслуживания</span></NavLink>
            <NavLink to="/parts" className={({ isActive }) => isActive ? 'app-tab app-tab-active' : 'app-tab'}>Запчасти</NavLink>
            <button type="button" onClick={() => aboutDialog.current?.showModal()} className="app-tab">О сервисе</button>
          </nav>

          <div className="app-header-actions">
            {pathname !== '/home' && !isParts && <BackButton />}
            {pathname === '/problem' && <Link to="/history" className="app-mobile-shortcut app-mobile-history">
              История <History size={16} aria-hidden="true" />
            </Link>}
            {pathname === '/history' && <Link to="/home" className="app-mobile-shortcut">
              На главную <ArrowRight size={16} aria-hidden="true" />
            </Link>}
            <div ref={account} className="relative" onKeyDown={(event) => {
              if (event.key === 'Escape') { setMenuOpen(false); menuButton.current?.focus() }
            }}>
              <button
                type="button"
                ref={menuButton}
                className="account-button"
                aria-label={menuOpen ? 'Закрыть меню' : 'Открыть меню'}
                aria-expanded={menuOpen}
                aria-controls="account-navigation"
                onClick={() => setMenuOpen(!menuOpen)}
              >
                <span className="account-avatar" aria-hidden="true">{user?.email.slice(0, 2).toUpperCase() || 'А'}</span>
                <span className="hidden max-w-40 truncate sm:inline">{user?.email || 'Аккаунт'}</span>
                <ChevronDown size={16} strokeWidth={1} className="hidden text-forest sm:block" aria-hidden="true" />
              </button>

              {menuOpen && (
                <nav id="account-navigation" aria-label="Разделы приложения" className="account-menu">
                  {sections.map(({ path, title, icon: Icon }) => !isAvailable(path)
                    ? <span key={path} aria-disabled="true" className="nav-link opacity-60" title="Сначала выполните предыдущий шаг">
                      <Icon size={18} strokeWidth={1.6} aria-hidden="true" />{title}
                    </span>
                    : (
                    <NavLink key={path} to={path} onClick={() => setMenuOpen(false)} className={({ isActive }) => isActive ? 'nav-link nav-link-active' : 'nav-link'}>
                      <Icon size={18} strokeWidth={1.6} aria-hidden="true" />{title}
                    </NavLink>
                  ))}
                  <button type="button" onClick={() => { setMenuOpen(false); aboutDialog.current?.showModal() }} className="nav-link w-full">О сервисе</button>
                  <Link to="/" replace onClick={() => { setMenuOpen(false); onLogout() }} className="nav-link mt-2 border-t border-line">
                    <LogOut size={18} aria-hidden="true" />Выйти
                  </Link>
                </nav>
              )}
            </div>
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="app-shell app-main">
        <Outlet />
      </main>

      <dialog
        ref={aboutDialog}
        aria-labelledby="about-title"
        className="about-dialog"
        onClick={closeOnBackdrop}
      >
        <div className="flex items-start justify-between gap-6">
          <h2 id="about-title" className="text-xl font-bold">Об Авто-Интеллекте</h2>
          <button type="button" onClick={() => aboutDialog.current?.close()} aria-label="Закрыть" className="rounded p-1 text-muted"><X size={20} aria-hidden="true" /></button>
        </div>
        <p className="mt-4 text-sm leading-6 text-muted">Помогаем разобраться в стоимости ремонта и сравнить варианты: продать автомобиль как есть, отремонтировать и продать или продолжить пользоваться.</p>
        <p className="mt-3 text-sm leading-6 text-muted">Предварительная оценка помогает сориентироваться. Окончательное решение — за вами.</p>
        <button type="button" onClick={() => aboutDialog.current?.close()} className="primary-button mt-6">Понятно</button>
      </dialog>
    </div>
  )
}
