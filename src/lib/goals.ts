import type { SavingsGoal, Transaction } from '../types'

type GoalLink = Pick<SavingsGoal, 'linkedCategory' | 'linkedTags'>

function hasLink(g: GoalLink): boolean {
  return !!g.linkedCategory || (g.linkedTags?.length ?? 0) > 0
}

/** 목표에 연결된 카테고리·태그에 해당하는 거래인지 (둘 다 지정하면 둘 다 맞아야 함) */
export function isLinkedToGoal(g: GoalLink, t: Transaction): boolean {
  if (g.linkedCategory && t.category !== g.linkedCategory) return false
  if (g.linkedTags && g.linkedTags.length > 0 && !g.linkedTags.some((tag) => t.tags?.includes(tag))) return false
  return true
}

/**
 * 목표별 자동 집계 금액. 연결이 없는 목표는 결과에 없다.
 * 카테고리에 연결하면 그 카테고리 금액을 그대로 모은다(지출 카테고리 '저축'도 +로 쌓임).
 * 태그만 연결하면 수입은 +, 지출은 −인 순액으로 본다.
 */
export function getGoalAutoAmounts(goals: SavingsGoal[], transactions: Transaction[]): Record<string, number> {
  const map: Record<string, number> = {}
  for (const g of goals) {
    if (!hasLink(g)) continue
    map[g.id] = transactions
      .filter((t) => isLinkedToGoal(g, t))
      .reduce((s, t) => s + (g.linkedCategory || t.type === 'income' ? t.amount : -t.amount), 0)
  }
  return map
}

/** 목표별 연결 내역 최신 limit건 */
export function getRecentLinkedTransactions(goals: SavingsGoal[], transactions: Transaction[], limit = 5): Record<string, Transaction[]> {
  const map: Record<string, Transaction[]> = {}
  for (const g of goals) {
    if (!hasLink(g)) continue
    map[g.id] = transactions
      .filter((t) => isLinkedToGoal(g, t))
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
      .slice(0, limit)
  }
  return map
}

/** 완료 예상을 보여 주기 전에 필요한 최소 기간(일). 너무 짧으면 한두 번 넣은 금액이 속도로 부풀려진다 */
export const GOAL_ESTIMATE_MIN_DAYS = 30

/**
 * 목표를 만든 뒤 모은 속도((현재 금액 − 시작 금액) ÷ 지난 일수)로 완료 시점을 추정한다.
 * - 시작 금액은 목표를 만들 때 이미 있던 돈이라 속도에서 뺀다 (오늘 62만 원으로 시작하면 "2일 후 완료"가 나오던 문제)
 * - startAmount가 없는 예전 목표는 0으로 본다. 그래서 만든 지 GOAL_ESTIMATE_MIN_DAYS일이 안 됐으면 추정하지 않는다
 */
export function estimateGoalCompletion(
  goal: Pick<SavingsGoal, 'createdAt' | 'targetAmount' | 'startAmount'>,
  currentAmount: number,
  now: number = Date.now(),
): { daysLeft: number; date: Date } | null {
  const daysSince = (now - goal.createdAt) / 86_400_000
  if (daysSince < GOAL_ESTIMATE_MIN_DAYS) return null
  const remaining = goal.targetAmount - currentAmount
  const dailyRate = (currentAmount - (goal.startAmount ?? 0)) / daysSince
  if (remaining <= 0 || dailyRate <= 0) return null
  const daysLeft = Math.ceil(remaining / dailyRate)
  const date = new Date(now)
  date.setDate(date.getDate() + daysLeft)
  return { daysLeft, date }
}
