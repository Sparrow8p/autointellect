import { CarFront, ChartNoAxesCombined, ClipboardList, GitCompareArrows, History, House, PackageSearch, Wrench } from 'lucide-react'

export const sections = [
  { path: '/home', title: 'Главная', name: 'Home', icon: House },
  { path: '/car', title: 'Добавить автомобиль', name: 'CarProfile', icon: CarFront },
  { path: '/problem', title: 'Описание проблемы', name: 'Problem', icon: Wrench },
  { path: '/repair', title: 'Оценка ремонта', name: 'RepairEstimate', icon: Wrench },
  { path: '/valuation', title: 'Стоимость авто', name: 'CarValuation', icon: ChartNoAxesCombined },
  { path: '/scenarios', title: 'Сценарии', name: 'Scenarios', icon: GitCompareArrows },
  { path: '/parts', title: 'Запчасти', name: 'Parts', icon: PackageSearch },
  { path: '/history', title: 'История расчётов', name: 'History', icon: History },
  { path: '/service-records', title: 'Журнал обслуживания', name: 'ServiceRecords', icon: ClipboardList },
] as const

export const placeholderSections = sections.filter((section) => !['/home', '/car', '/problem', '/repair', '/valuation', '/scenarios', '/history', '/service-records', '/parts'].includes(section.path))

export const backFallbacks: Record<string, string | undefined> = {
  '/car': '/home',
  '/problem': '/home',
  '/repair': '/problem',
  '/valuation': '/repair',
  '/scenarios': '/valuation',
  '/parts': '/home',
  '/history': '/home',
  '/service-records': '/home',
}
