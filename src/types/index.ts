export type TransactionType = 'income' | 'expense'
export type PaymentMethod = 'cash' | 'check' | 'credit' | 'card' | 'transfer'

export interface UserPaymentMethod {
  id: string
  type: 'cash' | 'check' | 'credit' | 'transfer'
  label: string
  billingDay?: number  // credit 타입만 사용
  /** 기준일(balanceAsOf) 시점의 실제 잔액. 신용카드를 뺀 현금·체크·계좌만 사용 */
  openingBalance?: number
  /** 시작 잔액을 입력한 날 (YYYY-MM-DD). 이날까지의 거래는 시작 잔액에 이미 반영된 것으로 본다 */
  balanceAsOf?: string
}

export const PAYMENT_METHODS: { value: PaymentMethod; label: string; emoji: string }[] = [
  { value: 'cash', label: '현금', emoji: '💵' },
  { value: 'check', label: '체크카드', emoji: '💳' },
  { value: 'credit', label: '신용카드', emoji: '💎' },
  { value: 'transfer', label: '계좌이체', emoji: '🏦' },
]

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: '현금',
  check: '체크카드',
  credit: '신용카드',
  card: '신용카드',
  transfer: '계좌이체',
}

export interface Transaction {
  id: string
  type: TransactionType
  amount: number
  paymentMethod?: PaymentMethod
  paymentMethodId?: string   // UserPaymentMethod.id 참조 (신규 내역)
  creditBillingDay?: number
  category: string
  description: string
  tags?: string[]
  date: string    // YYYY-MM-DD (시작일)
  dateEnd?: string // YYYY-MM-DD (종료일, 선택)
  createdAt: number
  receiptImageUrl?: string  // 영수증 이미지 URL
  loanPrincipal?: number
  loanInterest?: number
  /** 원금 상환이 들어간 대출 (Loan.id) */
  loanId?: string
}

export interface Memo {
  id: string
  title: string
  content: string
  pinned: boolean
  createdAt: number
  updatedAt: number
  date?: string    // YYYY-MM-DD (시작일, 사용자 지정)
  dateEnd?: string // YYYY-MM-DD (종료일, 선택)
  category?: string
}

export interface Budget {
  category: string
  limit: number // 월 예산 (원)
  carryover?: boolean // 미사용 예산을 다음 달로 이월
  yearMonth?: string // YYYY-MM, 설정 시 해당 월에만 적용 (없으면 전체 월 기본값)
}

export type RecurringFrequency = 'monthly' | 'weekly' | 'biweekly'

export interface RecurringTransaction {
  id: string
  type: TransactionType
  amount: number
  category: string
  description: string
  frequency?: RecurringFrequency // 없으면 'monthly'로 취급 (하위 호환)
  dayOfMonth: number       // frequency가 monthly(또는 미지정)일 때 사용, 매월 몇 일 (1-31)
  weekday?: number         // frequency가 weekly/biweekly일 때 사용, 0=일 ~ 6=토
  lastAppliedMonth: string // 월간 반복의 마지막 적용 월 YYYY-MM ('' = 미등록)
  lastAppliedDate?: string // 주/격주 반복의 마지막 적용 날짜 YYYY-MM-DD ('' = 미등록)
  createdAt: number
  paymentMethod?: PaymentMethod
  paymentMethodId?: string
  creditBillingDay?: number
}

export interface TransactionTemplate {
  id: string
  label: string
  type: TransactionType
  amount: number
  category: string
  description: string
  paymentMethod?: PaymentMethod
  paymentMethodId?: string
  createdAt: number
}

export const INCOME_CATEGORIES = ['급여', '부업', '용돈', '투자수익', '기타수입']

export const EXPENSE_CATEGORIES = [
  '식비', '교통비', '주거비', '통신비', '의료비',
  '쇼핑', '문화/여가', '교육', '저축', '대출', '보험', '기타지출',
]

export const MEMO_CATEGORIES = ['아이디어', '할일', '일정', '개인', '업무', '중요', '기타']

// 다크 테마 카테고리 색상
export const CATEGORY_COLOR: Record<string, { bg: string; text: string }> = {
  급여: { bg: 'rgba(61,142,248,0.15)', text: 'var(--category-blue)' },
  부업: { bg: 'rgba(155,126,255,0.15)', text: 'var(--category-violet)' },
  용돈: { bg: 'rgba(240,110,196,0.15)', text: 'var(--category-pink)' },
  투자수익: { bg: 'rgba(42,207,106,0.15)', text: 'var(--category-green)' },
  기타수입: { bg: 'rgba(31,217,180,0.15)', text: 'var(--category-teal)' },
  식비: { bg: 'rgba(255,160,46,0.15)', text: 'var(--category-orange)' },
  교통비: { bg: 'rgba(61,142,248,0.15)', text: 'var(--category-blue)' },
  주거비: { bg: 'rgba(245,190,58,0.15)', text: 'var(--category-gold)' },
  통신비: { bg: 'rgba(155,126,255,0.15)', text: 'var(--category-violet)' },
  의료비: { bg: 'rgba(242,82,96,0.15)', text: 'var(--category-red)' },
  쇼핑: { bg: 'rgba(240,110,196,0.15)', text: 'var(--category-pink)' },
  '문화/여가': { bg: 'color-mix(in srgb, var(--category-lime) 15%, transparent)', text: 'var(--category-lime)' },
  교육: { bg: 'rgba(0,212,255,0.15)', text: 'var(--category-cyan)' },
  저축: { bg: 'rgba(42,207,106,0.15)', text: 'var(--category-green)' },
  대출: { bg: 'color-mix(in srgb, var(--category-indigo) 15%, transparent)', text: 'var(--category-indigo)' },
  보험: { bg: 'rgba(31,217,180,0.15)', text: 'var(--category-teal)' },
  기타지출: { bg: 'rgba(139,149,161,0.12)', text: 'var(--category-muted)' },
  아이디어: { bg: 'rgba(245,190,58,0.15)', text: 'var(--category-gold)' },
  할일: { bg: 'rgba(42,207,106,0.15)', text: 'var(--category-green)' },
  일정: { bg: 'rgba(61,142,248,0.15)', text: 'var(--category-blue)' },
  개인: { bg: 'rgba(240,110,196,0.15)', text: 'var(--category-pink)' },
  업무: { bg: 'rgba(155,126,255,0.15)', text: 'var(--category-violet)' },
  중요: { bg: 'rgba(255,160,46,0.15)', text: 'var(--category-orange)' },
  기타: { bg: 'rgba(139,149,161,0.12)', text: 'var(--category-muted)' },
}

export interface SavingsGoal {
  id: string
  name: string          // 목표명 (예: 제주도 여행)
  targetAmount: number  // 목표 금액
  currentAmount: number // 현재 저축된 금액
  startAmount?: number  // 목표를 만들 때 이미 있던 금액. 완료 예상 속도에서 뺀다 (없으면 0)
  emoji: string         // 이모지 아이콘
  color: string         // 카드 강조색 (hex)
  deadline?: string     // 목표 기한 YYYY-MM-DD (선택)
  memo: string
  createdAt: number
  linkedCategory?: string  // 이 카테고리의 누적 지출/수입을 자동 집계
  linkedTags?: string[]    // 이 태그를 가진 거래를 자동 집계
}

export interface Subscription {
  id: string
  name: string          // 서비스명 (예: 넷플릭스)
  amount: number
  currency: 'KRW' | 'USD'
  billingDay: number    // 결제일 (1-31)
  /** 결제 주기. 없으면 매월 */
  cycle?: 'monthly' | 'yearly'
  /** 연간 결제 월 (1-12), cycle이 yearly일 때만 */
  billingMonth?: number
  /** 자동 기록용으로 연결된 정기 내역 (RecurringTransaction.id) */
  recurringId?: string
  category: string      // EXPENSE_CATEGORIES 중 하나
  memo: string          // 선택 메모
  color?: string        // 카드 아이콘/포인트 색상
  createdAt: number
}

export interface MonthlyDataPoint {
  ym: string
  label: string
  income: number
  expense: number
  balance: number
}

export const CATEGORY_EMOJI: Record<string, string> = {
  급여: '💼', 부업: '💻', 용돈: '🎁', 투자수익: '📈', 기타수입: '💰',
  식비: '🍽️', 교통비: '🚌', 주거비: '🏠', 통신비: '📱', 의료비: '🏥',
  쇼핑: '🛍️', '문화/여가': '🎮', 교육: '📚', 저축: '🏦', 대출: '🏧', 보험: '🛡️', 기타지출: '📦',
  아이디어: '💡', 할일: '✅', 일정: '📅', 개인: '🙋', 업무: '💼', 중요: '⭐', 기타: '📝',
}

export interface AutoCategoryRule {
  id: string
  keyword: string
  category: string
  type: TransactionType
  enabled: boolean
}

/**
 * 내 계좌 간 이동 (계좌→계좌, 계좌→카드대금 납부).
 * 수입·지출이 아니므로 거래 목록·분석에는 넣지 않고 계좌 잔액에만 반영한다.
 */
export interface AccountTransfer {
  id: string
  date: string
  amount: number
  /** 나간 결제수단 (UserPaymentMethod.id) */
  fromId: string
  /** 들어간 결제수단. 신용카드면 카드대금 납부 */
  toId: string
  memo?: string
  createdAt: number
}

/** 대출. balance는 balanceAsOf 시점의 남은 원금 */
export interface Loan {
  id: string
  name: string
  balance: number
  balanceAsOf: string
  createdAt: number
  /** 연이율 (%, 예: 4.5). 상환 예측에만 쓴다 */
  annualRate?: number
  /** 매달 갚는 원리금. 없으면 최근 상환 기록의 월평균으로 추정 */
  monthlyPayment?: number
}

export type DashboardWidgetId =
  | 'loans'
  | 'month-close-helper'
  | 'subscription-alert'
  | 'recurring-pending'
  | 'sparkline-summary'
  | 'today-spending'
  | 'health-score'
  | 'spending-pace'
  | 'weekly-comparison'
  | 'timeofday-spending'
  | 'top3-expenses'
  | 'payday-countdown'
  | 'net-worth'
  | 'goal-daily-needed'
  | 'spending-spike'
  | 'spending-savings'
