import { CarFront, ChartNoAxesCombined, ClipboardList, GitCompareArrows, History, House, Wrench } from 'lucide-react'

export const sections = [
  { path: '/home', title: 'Главная', name: 'Home', icon: House },
  { path: '/car', title: 'Профиль авто', name: 'CarProfile', icon: CarFront },
  { path: '/repair', title: 'Оценка ремонта', name: 'RepairEstimate', icon: Wrench },
  { path: '/valuation', title: 'Стоимость авто', name: 'CarValuation', icon: ChartNoAxesCombined },
  { path: '/scenarios', title: 'Сценарии', name: 'Scenarios', icon: GitCompareArrows },
  { path: '/history', title: 'История расчётов', name: 'History', icon: History },
  { path: '/service-records', title: 'Журнал обслуживания', name: 'ServiceRecords', icon: ClipboardList },
] as const

export const placeholderSections = sections.filter((section) => !['/home', '/car', '/repair', '/valuation', '/scenarios', '/history', '/service-records'].includes(section.path))

export const backFallbacks: Record<string, string | undefined> = {
  '/home': '/',
  '/car': '/home',
  '/repair': '/car',
  '/valuation': '/repair',
  '/scenarios': '/valuation',
  '/history': '/home',
}
