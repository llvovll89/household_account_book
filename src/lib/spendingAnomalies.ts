import type { Transaction } from '../types'
import { getExpenseGroup } from './expenseBreakdown'

export interface SpendingAnomaly {
  cat: string
  amt: number
  /** 지난 달들의 월평균 (소비 기록이 있는 달만 센다) */
  avg: number
  /** 이번 달 ÷ 월평균 × 100 */
  ratio: number
}

/**
 * 이번 달 소비가 지난 달들 평균보다 크게 늘어난 카테고리를 찾는다.
 * - 저축·대출 상환은 소비가 아니므로 보지 않는다 (늘어도 경고할 일이 아니다)
 * - 평균은 소비 기록이 있는 달만으로 낸다. 기록이 없는 달까지 나누면 막 쓰기 시작한 사용자의 평균이 낮아져 모든 항목이 튄다
 */
export function findSpendingAnomalies(
  currentExpenses: Transaction[],
  pastMonths: Transaction[][],
  { minRatio = 1.5, minAmount = 10_000 }: { minRatio?: number; minAmount?: number } = {},
): SpendingAnomaly[] {
  const isConsumption = (t: Transaction) => t.type === 'expense' && getExpenseGroup(t) === 'consumption'

  // 저축·대출만 있는 달은 소비 기록이 없는 달이다 (세면 평균이 낮아져 다시 튄다)
  const recordedMonths = pastMonths.filter((month) => month.some(isConsumption))
  if (recordedMonths.length === 0) return []

  const pastTotal: Record<string, number> = {}
  for (const month of recordedMonths) {
    for (const t of month) if (isConsumption(t)) pastTotal[t.category] = (pastTotal[t.category] ?? 0) + t.amount
  }

  const current: Record<string, number> = {}
  for (const t of currentExpenses) if (isConsumption(t)) current[t.category] = (current[t.category] ?? 0) + t.amount

  return Object.entries(current)
    .map(([cat, amt]) => ({ cat, amt, avg: (pastTotal[cat] ?? 0) / recordedMonths.length }))
    .filter(({ amt, avg }) => avg > 0 && amt > avg * minRatio && amt > minAmount)
    .map(({ cat, amt, avg }) => ({ cat, amt, avg: Math.round(avg), ratio: Math.round((amt / avg) * 100) }))
    .sort((a, b) => b.ratio - a.ratio)
}
