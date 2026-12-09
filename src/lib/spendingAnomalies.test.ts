import { describe, expect, it } from 'vitest'
import type { Transaction } from '../types'
import { findSpendingAnomalies } from './spendingAnomalies'

let seq = 0
const tx = (category: string, amount: number, date: string, type: Transaction['type'] = 'expense'): Transaction => ({
  id: `t${++seq}`, type, amount, category, description: '', date, createdAt: 0,
})

describe('findSpendingAnomalies', () => {
  it('flags consumption that is well above the monthly average', () => {
    const past = [[tx('쇼핑', 40_000, '2026-09-10')], [tx('쇼핑', 40_000, '2026-10-10')], [tx('쇼핑', 40_000, '2026-11-10')]]
    expect(findSpendingAnomalies([tx('쇼핑', 89_000, '2026-12-07')], past)).toEqual([
      { cat: '쇼핑', amt: 89_000, avg: 40_000, ratio: 223 },
    ])
  })

  it('ignores savings and loan repayments even when they grow', () => {
    const past = [[tx('저축', 100_000, '2026-11-05'), tx('대출', 100_000, '2026-11-05')]]
    const current = [tx('저축', 300_000, '2026-12-05'), tx('대출', 300_000, '2026-12-05')]
    expect(findSpendingAnomalies(current, past)).toEqual([])
  })

  it('averages only over months that have records', () => {
    // 11월부터 쓰기 시작: 빈 9·10월까지 3으로 나누면 평균 4만이 되어 9만이 튄다
    const past = [[], [], [tx('식비', 120_000, '2026-11-20')]]
    expect(findSpendingAnomalies([tx('식비', 130_000, '2026-12-08')], past)).toEqual([])
  })

  it('does not count months that only have savings or loan payments', () => {
    const past = [[tx('저축', 300_000, '2026-09-05')], [tx('대출', 200_000, '2026-10-05')], [tx('식비', 120_000, '2026-11-20')]]
    expect(findSpendingAnomalies([tx('식비', 130_000, '2026-12-08')], past)).toEqual([])
  })

  it('returns nothing without past records, for new categories, or for small amounts', () => {
    expect(findSpendingAnomalies([tx('식비', 500_000, '2026-12-01')], [[], [], []])).toEqual([])
    expect(findSpendingAnomalies([tx('의료비', 500_000, '2026-12-01')], [[tx('식비', 1_000, '2026-11-01')]])).toEqual([])
    expect(findSpendingAnomalies([tx('식비', 9_000, '2026-12-01')], [[tx('식비', 1_000, '2026-11-01')]])).toEqual([])
  })
})
