import { useState, useEffect, useMemo, useRef, useEffectEvent } from 'react'
import { useModalClose } from '../hooks/useModalClose'
import { X, Plus, CalendarRange, BookmarkPlus, Bookmark, ArrowDownLeft, ArrowUpRight, Banknote, CreditCard, Wallet, Landmark, Search } from 'lucide-react'
import type { AutoCategoryRule, Loan, Transaction, TransactionType, PaymentMethod, UserPaymentMethod, TransactionTemplate } from '../types'
import { INCOME_CATEGORIES, EXPENSE_CATEGORIES, CATEGORY_COLOR, PAYMENT_METHODS, PAYMENT_METHOD_LABEL } from '../types'
import FancyDatePicker from './FancyDatePicker'
import { uploadReceiptImage } from '../lib/receiptStorage'
import { showToast } from '../lib/toast'
import { auth } from '../firebase/firebase'
import { formatBillingRange, getBillingStage, getCardBillingRange, getStatementYMForCardExpense, isCreditPaymentMethod } from '../lib/cardBilling'
import { loadSettings } from '../lib/storage'
import { fmt, generateId, toLocalDateStr } from '../lib/format'
import { removeHashtag } from '../lib/tags'
import { applyAutoCategory, getCorrectionKeyword, mergeCategoryCorrections } from '../lib/autoCategoryRules'
import CategoryRuleOffer from './CategoryRuleOffer'
import { useUsageFlow } from '../hooks/useUsageFlow'
import EmptyState from './ui/EmptyState'
import CategoryIcon from './ui/CategoryIcon'

interface Props {
  transaction?: Transaction | null
  onSave: (data: Omit<Transaction, 'id' | 'createdAt'>[], usageFlowId?: string | null) => void
  onClose: () => void
  customExpenseCategories?: string[]
  customIncomeCategories?: string[]
  userPaymentMethods?: UserPaymentMethod[]
  transactionTemplates?: TransactionTemplate[]
  onSaveTemplates?: (templates: TransactionTemplate[]) => void
  onOpenCategoryModal?: () => void
  onOpenPaymentMethodsModal?: () => void
  autoCategoryRules?: AutoCategoryRule[]
  onSaveRules?: (rules: AutoCategoryRule[]) => void
  recentTransactions?: Transaction[]
  initialType?: TransactionType
}

type QueueItem = Omit<Transaction, 'id' | 'createdAt'>

function parseHashtags(text: string): string[] {
  const matches = text.match(/#([^\s#]+)/g)
  if (!matches) return []
  return [...new Set(matches.map((m) => m.slice(1)))]
}

function fmtShortDate(date: string) {
  const [, m, d] = date.split('-')
  return `${parseInt(m)}.${d}`
}

export default function TransactionModal({ transaction, onSave, onClose, customExpenseCategories = [], customIncomeCategories = [], userPaymentMethods = [], transactionTemplates = [], onSaveTemplates, onOpenCategoryModal, onOpenPaymentMethodsModal, autoCategoryRules = [], onSaveRules, recentTransactions = [], initialType }: Props) {
  const usage = useUsageFlow('entry', !transaction)
  const amountInputRef = useRef<HTMLInputElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const paymentMethodInitialized = useRef(false)
  const categoryManuallySet = useRef(false)
  const [type, setType] = useState<TransactionType>(transaction?.type ?? initialType ?? 'expense')
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash')
  const [selectedMethodId, setSelectedMethodId] = useState<string | null>(null)
  const [amount, setAmount] = useState('')
  const [amountFocused, setAmountFocused] = useState(false)
  const [category, setCategory] = useState('')
  const [description, setDescription] = useState('')
  const [date, setDate] = useState(toLocalDateStr())
  const [dateEnd, setDateEnd] = useState('')
  const [showDateEnd, setShowDateEnd] = useState(false)
  const [queue, setQueue] = useState<QueueItem[]>([])
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null)
  const [receiptFile, setReceiptFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const [receiptImageUrl, setReceiptImageUrl] = useState<string>('')
  const [cardBillingDay, setCardBillingDay] = useState(25)
  const [creditBillingDayInput, setCreditBillingDayInput] = useState('25')
  const [showTemplates, setShowTemplates] = useState(false)
  const [rememberCorrection, setRememberCorrection] = useState(false)
  const offersRule = !!transaction && transaction.category !== category && transaction.type === type
    && !!getCorrectionKeyword(description) && applyAutoCategory(description, type, autoCategoryRules) !== category
  const [autoCategoryApplied, setAutoCategoryApplied] = useState(false)
  const [showReceipt, setShowReceipt] = useState(false)
  const [showAdvanced, setShowAdvanced] = useState(!!transaction)
  const [fieldErrors, setFieldErrors] = useState<{ amount?: string; category?: string; billingDay?: string; loan?: string }>({})

  const [categoryQuery, setCategoryQuery] = useState('')
  const [loanPrincipal, setLoanPrincipal] = useState(transaction?.loanPrincipal?.toString() ?? '')
  const [loanInterest, setLoanInterest] = useState(transaction?.loanInterest?.toString() ?? '')
  const [splitLoan, setSplitLoan] = useState(transaction?.loanPrincipal !== undefined)
  const [loanId, setLoanId] = useState(transaction?.loanId ?? '')
  const [loans, setLoans] = useState<Loan[]>([])
  const [showDiscardPrompt, setShowDiscardPrompt] = useState(false)
  const discardConfirmedRef = useRef(false)
  const keepEditingRef = useRef<HTMLButtonElement>(null)
  const originalCreditDayRef = useRef('25')
  const isEditMode = !!transaction
  const hasDraft = queue.length > 0 || (transaction
    ? Number(amount.replaceAll(',', '')) !== transaction.amount || category !== transaction.category
      || description !== transaction.description || date !== transaction.date
      || dateEnd !== (transaction.dateEnd ?? '') || paymentMethod !== (transaction.paymentMethod ?? 'cash')
      || selectedMethodId !== (transaction.paymentMethodId ?? null) || !!receiptFile
      || receiptImageUrl !== (transaction.receiptImageUrl ?? '')
      || (splitLoan !== (transaction.loanPrincipal !== undefined))
      || (paymentMethod === 'credit' && creditBillingDayInput !== originalCreditDayRef.current)
      || loanPrincipal !== (transaction.loanPrincipal?.toString() ?? '')
      || loanId !== (transaction.loanId ?? '')
      || loanInterest !== (transaction.loanInterest?.toString() ?? '')
    : !!(amount || description.trim() || receiptFile))
  const { closing, handleClose, modalRef } = useModalClose(onClose, {
    initialFocusRef: typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches ? closeButtonRef : amountInputRef,
    onBeforeClose: () => {
      if (uploading) return false
      if (hasDraft && !discardConfirmedRef.current) {
        setShowDiscardPrompt(true)
        return false
      }
      return true
    },
  })
  useEffect(() => {
    if (showDiscardPrompt) keepEditingRef.current?.focus()
  }, [showDiscardPrompt])
  useEffect(() => {
    const viewport = window.visualViewport
    const dialog = modalRef.current?.parentElement
    if (!viewport || !dialog) return
    const resize = () => {
      dialog.style.height = viewport.height + 'px'
      dialog.style.top = viewport.offsetTop + 'px'
      dialog.style.bottom = 'auto'
      dialog.dataset.keyboard = String(window.innerHeight - viewport.height > 150)
    }
    resize()
    viewport.addEventListener('resize', resize)
    viewport.addEventListener('scroll', resize)
    return () => { viewport.removeEventListener('resize', resize); viewport.removeEventListener('scroll', resize) }
  }, [modalRef])
  const tags = parseHashtags(description)
  const errorTextClass = 'mt-2 text-xs font-semibold text-expense'

  const categories = useMemo(() => type === 'income'
    ? [...new Set([...INCOME_CATEGORIES, ...customIncomeCategories])]
    : [...new Set([...EXPENSE_CATEGORIES, ...customExpenseCategories])], [type, customIncomeCategories, customExpenseCategories])

  const visibleCategories = categories.filter(c => c.toLocaleLowerCase().includes(categoryQuery.trim().toLocaleLowerCase()))
  const recentCategoryNames = useMemo(() => {
    const latest = new Map<string, number>()
    for (const t of recentTransactions) {
      if (t.type === type) latest.set(t.category, Math.max(latest.get(t.category) ?? 0, t.createdAt))
    }
    return [...latest].sort((a, b) => b[1] - a[1]).map(([name]) => name)
  }, [recentTransactions, type])
  const recentCategories = recentCategoryNames.filter(c => categories.includes(c)).slice(0, 4)
  const quickEntries = useMemo(() => {
    const seen = new Set<string>()
    return [...recentTransactions].sort((a, b) => b.createdAt - a.createdAt).filter(t => {
      if (t.type !== type || !categories.includes(t.category)) return false
      if (t.paymentMethodId && !userPaymentMethods.some(m => m.id === t.paymentMethodId)) return false
      const key = JSON.stringify([t.category, t.description, t.paymentMethod, t.paymentMethodId])
      if (seen.has(key)) return false
      seen.add(key)
      return true
    }).slice(0, 4)
  }, [recentTransactions, type, categories, userPaymentMethods])

  useEffect(() => {
    if (!transaction && !paymentMethodInitialized.current && userPaymentMethods.length > 0) {
      paymentMethodInitialized.current = true
      const lastUsed = [...recentTransactions].sort((a, b) => b.createdAt - a.createdAt)
        .find(t => userPaymentMethods.some(m => m.id === t.paymentMethodId))
      const first = userPaymentMethods.find(m => m.id === lastUsed?.paymentMethodId) ?? userPaymentMethods[0]
      setPaymentMethod(first.type as PaymentMethod)
      setSelectedMethodId(first.id)
      if (first.type === 'credit' && first.billingDay) {
        setCreditBillingDayInput(String(first.billingDay))
      }
    }
  }, [userPaymentMethods, transaction, recentTransactions])

  const findPaymentMethod = useEffectEvent((id: string) => userPaymentMethods.find(m => m.id === id))

  useEffect(() => {
    if (transaction) {
      setType(transaction.type)
      setPaymentMethod(transaction.paymentMethod ?? 'cash')
      if (transaction.paymentMethodId) {
        setSelectedMethodId(transaction.paymentMethodId)
        const card = findPaymentMethod(transaction.paymentMethodId)
        originalCreditDayRef.current = String(card?.billingDay ?? 25)
        if (card?.billingDay) setCreditBillingDayInput(String(card.billingDay))
      } else if (typeof transaction.creditBillingDay === 'number') {
        originalCreditDayRef.current = String(transaction.creditBillingDay)
        setCreditBillingDayInput(String(transaction.creditBillingDay))
      }
      setAmount(transaction.amount.toLocaleString())
      setCategory(transaction.category)
      setDescription(transaction.description)
      setDate(transaction.date)
      if (transaction.dateEnd) {
        setDateEnd(transaction.dateEnd)
        setShowDateEnd(true)
      }
      if (transaction.receiptImageUrl) {
        setReceiptImageUrl(transaction.receiptImageUrl)
        setReceiptPreview(transaction.receiptImageUrl)
        setShowReceipt(true)
      }
      setShowAdvanced(!!(transaction.dateEnd || transaction.receiptImageUrl))
    } else {
      setShowAdvanced(false)
    }
  }, [transaction])

  if (!transaction && !categories.includes(category)) {
    setCategory(categories[0])
  }

  useEffect(() => {
    let cancelled = false

    void loadSettings().then((settings) => {
      if (!cancelled) {
        const firstCredit = settings.userPaymentMethods.find((m) => m.type === 'credit')
        const defaultDay = firstCredit?.billingDay ?? settings.cardBillingDay ?? 25
        setCardBillingDay(defaultDay)
        setLoans(settings.loans ?? [])
        if (!transaction && !paymentMethodInitialized.current) setCreditBillingDayInput(String(defaultDay))
      }
    })

    return () => {
      cancelled = true
    }
  }, [transaction])

  const billingPreview = useMemo(() => {
    if (type !== 'expense' || !isCreditPaymentMethod(paymentMethod)) return null
    const parsedBillingDay = parseInt(creditBillingDayInput, 10)
    const effectiveBillingDay = Number.isInteger(parsedBillingDay) && parsedBillingDay >= 1 && parsedBillingDay <= 31
      ? parsedBillingDay
      : cardBillingDay
    const statementYM = getStatementYMForCardExpense(date, effectiveBillingDay)
    const stage = getBillingStage(date.slice(0, 7), statementYM)
    const stageLabel = stage === 'current' ? '이번 청구' : stage === 'next' ? '다음 청구' : `${statementYM.slice(5)}월 청구`
    return {
      stage,
      stageLabel,
      statementYM,
      rangeLabel: formatBillingRange(getCardBillingRange(statementYM, effectiveBillingDay)),
      effectiveBillingDay,
    }
  }, [type, paymentMethod, date, cardBillingDay, creditBillingDayInput])

  useEffect(() => {
    if (showDateEnd || !!receiptPreview) {
      setShowAdvanced(true)
    }
  }, [showDateEnd, receiptPreview])

  function buildItem(): QueueItem | null {
    const parsed = parseInt(amount.replace(/,/g, ''), 10)
    if (!parsed || parsed <= 0) return null
    const item: QueueItem = { type, amount: parsed, paymentMethod, category, description, tags, date, receiptImageUrl }
    if (selectedMethodId) item.paymentMethodId = selectedMethodId
    if (type === 'expense' && category === '대출' && splitLoan) {
      item.loanPrincipal = Number(loanPrincipal.replaceAll(',', ''))
      item.loanInterest = Number(loanInterest.replaceAll(',', ''))
    }
    if (type === 'expense' && category === '대출' && loanId && loans.some((l) => l.id === loanId)) item.loanId = loanId
    if (type === 'expense' && isCreditPaymentMethod(paymentMethod) && billingPreview) {
      item.creditBillingDay = billingPreview.effectiveBillingDay
    }
    if (showDateEnd && dateEnd) item.dateEnd = dateEnd
    return item
  }

  function validateCurrent(requiredAmount = true) {
    const nextErrors: { amount?: string; category?: string; billingDay?: string; loan?: string } = {}
    const parsed = parseInt(amount.replace(/,/g, ''), 10)
    const parsedBillingDay = parseInt(creditBillingDayInput, 10)

    if (requiredAmount && (!parsed || parsed <= 0)) {
      nextErrors.amount = '금액을 입력해주세요.'
    }
    if (!category) {
      nextErrors.category = '카테고리를 선택해주세요.'
    }
    if (type === 'expense' && isCreditPaymentMethod(paymentMethod)) {
      const isBillingDayValid = Number.isInteger(parsedBillingDay) && parsedBillingDay >= 1 && parsedBillingDay <= 31
      if (!isBillingDayValid) {
        nextErrors.billingDay = '결제일은 1~31 사이로 입력해주세요.'
      }
    }

    if (type === 'expense' && category === '대출' && splitLoan) {
      const principal = Number(loanPrincipal.replaceAll(',', ''))
      const interest = Number(loanInterest.replaceAll(',', ''))
      if (!loanPrincipal.trim() || !loanInterest.trim() || !Number.isSafeInteger(principal) || !Number.isSafeInteger(interest) || principal < 0 || interest < 0 || principal + interest !== parsed) {
        nextErrors.loan = '원금과 이자를 0원 이상으로 입력하고 합계를 거래 금액과 맞춰주세요.'
      }
    }
    setFieldErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      requestAnimationFrame(() => {
        const container = modalRef.current
        const target = nextErrors.amount ? amountInputRef.current
          : nextErrors.billingDay ? container?.querySelector<HTMLElement>('input[type="number"]')
          : nextErrors.loan ? container?.querySelector<HTMLElement>('.loan-split input:not([type="checkbox"])')
          : container?.querySelector<HTMLElement>('[aria-label="카테고리 선택"] button')
        target?.scrollIntoView?.({ block: 'center', behavior: 'auto' })
        target?.focus({ preventScroll: true })
      })
    }
    return Object.keys(nextErrors).length === 0
  }

  function handleAddToQueue() {
    if (!validateCurrent(true)) { usage.error('form'); return }
    const item = buildItem()
    if (!item) return
    setQueue((prev) => [...prev, item])
    // 금액·설명·영수증만 리셋, 날짜·타입·카테고리 유지
    setAmount('')
    setLoanPrincipal('')
    setLoanInterest('')
    setDescription('')
    setDateEnd('')
    setShowDateEnd(false)
    setReceiptImageUrl('')
    setReceiptFile(null)
    setReceiptPreview(null)
    setFieldErrors({})
    amountInputRef.current?.focus()
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()

    const hasCurrentDraft = !!amount.replace(/,/g, '').trim()
    const mustHaveCurrent = isEditMode || queue.length === 0
    if (mustHaveCurrent || hasCurrentDraft) {
      if (!validateCurrent(true)) { usage.error('form'); return }
    } else if (fieldErrors.amount || fieldErrors.category || fieldErrors.billingDay) {
      setFieldErrors({})
    }

    try {
      setUploading(true)
      let finalReceiptUrl = receiptImageUrl

      // 파일이 선택됨 → 업로드. 실패해도 거래는 저장하고 기존 영수증을 유지한다
      if (receiptFile && auth.currentUser) {
        try {
          finalReceiptUrl = await uploadReceiptImage(auth.currentUser.uid, receiptFile)
        } catch (error) {
          finalReceiptUrl = transaction?.receiptImageUrl ?? ''
          showToast(`${error instanceof Error ? error.message : '영수증 업로드 실패'} · 내역은 영수증 없이 저장했어요`, 5000, 'warning')
        }
      }

      const current = buildItem()
      // Apply receipt URL only to the current item; queue items keep their own
      const currentFinal = current ? { ...current, receiptImageUrl: finalReceiptUrl } : null
      const all = currentFinal ? [...queue, currentFinal] : [...queue]

      if (all.length === 0) return
      onSave(all, usage.submit())
      if (offersRule && rememberCorrection && onSaveRules) {
        onSaveRules(mergeCategoryCorrections(autoCategoryRules, [{ description, type, category }]))
      }

      // 모달 닫기
      setReceiptPreview(null)
      setReceiptFile(null)
      setReceiptImageUrl('')
    } catch (error) {
      usage.error('persist')
      showToast(error instanceof Error ? error.message : '저장 실패')
    } finally {
      setUploading(false)
    }
  }

  function handleRemoveFromQueue(idx: number) {
    setQueue((prev) => prev.filter((_, i) => i !== idx))
  }

  function handleAmountChange(val: string) {
    const digits = val.replace(/[^0-9]/g, '')
    if (digits && (!Number.isSafeInteger(Number(digits)) || Number(digits) > 999_999_999_999_999)) {
      setFieldErrors((prev) => ({ ...prev, amount: '금액은 999,999,999,999,999원까지 입력할 수 있어요.' }))
      return
    }
    setAmount(digits ? Number(digits).toLocaleString() : '')
    if (fieldErrors.amount) {
      setFieldErrors((prev) => ({ ...prev, amount: undefined }))
    }
  }

  function removeTag(tag: string) {
    setDescription(removeHashtag(description, tag))
  }

  function handleSaveAsTemplate() {
    const parsed = parseInt(amount.replace(/,/g, ''), 10)
    if (!parsed || !category) { showToast('금액과 카테고리를 입력하세요'); return }
    const label = description || category
    const tmpl: TransactionTemplate = {
      id: generateId(),
      label,
      type,
      amount: parsed,
      category,
      description,
      paymentMethod,
      paymentMethodId: selectedMethodId ?? undefined,
      createdAt: Date.now(),
    }
    onSaveTemplates?.([...transactionTemplates, tmpl])
    showToast('템플릿으로 저장됐어요')
  }

  function applyTemplate(tmpl: TransactionTemplate) {
    setType(tmpl.type)
    setAmount(tmpl.amount.toLocaleString())
    setCategory(tmpl.category)
    categoryManuallySet.current = true
    setDescription(tmpl.description)
    if (tmpl.paymentMethod) setPaymentMethod(tmpl.paymentMethod)
    setSelectedMethodId(tmpl.paymentMethodId ?? null)
    setShowTemplates(false)
  }

  function applyQuickEntry(item: Transaction) {
    paymentMethodInitialized.current = true
    categoryManuallySet.current = true
    setCategory(item.category)
    setDescription(item.description)
    setAmount(item.amount.toLocaleString())
    setPaymentMethod(item.paymentMethod ?? 'cash')
    setSelectedMethodId(item.paymentMethodId ?? null)
    const method = userPaymentMethods.find(m => m.id === item.paymentMethodId)
    setCreditBillingDayInput(String(method?.billingDay ?? item.creditBillingDay ?? cardBillingDay))
    setSplitLoan(item.loanPrincipal !== undefined)
    setLoanPrincipal(item.loanPrincipal?.toString() ?? '')
    setLoanInterest(item.loanInterest?.toString() ?? '')
    setAutoCategoryApplied(false)
    setFieldErrors({})
    requestAnimationFrame(() => { amountInputRef.current?.focus(); amountInputRef.current?.select() })
  }

  function deleteTemplate(id: string) {
    onSaveTemplates?.(transactionTemplates.filter(t => t.id !== id))
  }

  function toggleDateEnd() {
    if (showDateEnd) {
      setShowDateEnd(false)
      setDateEnd('')
    } else {
      setShowDateEnd(true)
      setDateEnd(date)
    }
  }

  function changeType(next: TransactionType) {
    // 수정 중 유형을 바꾸면 이전 유형의 카테고리가 남지 않게 비우고 다시 고르게 한다 (신규 입력은 렌더 중 첫 항목으로 맞춤)
    if (transaction && next !== type) setCategory('')
    setType(next)
    setCategoryQuery('')
  }

  // 영수증은 Firebase Storage에만 저장하므로 로그인 상태에서만 고를 수 있다
  const canUploadReceipt = !!auth.currentUser

  function handleImageSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return

    const reader = new FileReader()
    reader.onload = (event) => {
      setReceiptPreview(event.target?.result as string)
    }
    reader.readAsDataURL(file)
    setReceiptFile(file)
  }

  return (
    <div
      className="transaction-dialog fixed inset-0 bg-black/60 flex items-end justify-center z-50 modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="transaction-modal-title"
      onClick={(e) => e.target === e.currentTarget && handleClose()}
    >
      <div ref={modalRef} className="bg-surface w-full max-w-lg rounded-t-[28px] border-t border-white/6 max-h-[92dvh] flex flex-col modal-panel" {...(closing ? { 'data-closing': '' } : {})}>
        {/* 핸들 */}
        <div className="flex justify-center pt-3 pb-1 shrink-0">
          <div className="w-9 h-1 bg-white/10 rounded-full" />
        </div>

        {/* 헤더 */}
        <div className="flex items-center justify-between px-6 pt-2 pb-3 shrink-0">
          <div>
            <h2 id="transaction-modal-title" className="text-[18px] font-bold text-white">
              {transaction ? '내역 수정' : '내역 추가'}
            </h2>
            {queue.length > 0 && (
              <p className="text-xs text-accent font-semibold mt-0.5">저장 전 {queue.length}건</p>
            )}
          </div>
          <div className="flex items-center gap-2">
            {!transaction && (
              <button
                type="button"
                onClick={() => setShowTemplates((v) => !v)}
                aria-label="템플릿"
                className={`tap-target w-8 h-8 rounded-full flex items-center justify-center transition-colors ${showTemplates ? 'bg-tone-blue/20 text-accent' : 'bg-raised text-muted'}`}
              >
                <Bookmark size={15} />
              </button>
            )}
            <button ref={closeButtonRef} onClick={handleClose} aria-label="닫기" className="dialog-icon-button">
              <X size={16} className="text-muted" />
            </button>
          </div>
        </div>

        {/* 템플릿 목록 */}
        {showTemplates && (
          <div className="mx-6 mb-3 max-h-32 overflow-y-auto shrink-0">
            {transactionTemplates.length === 0 ? (
              <EmptyState
                emoji="🔖"
                title="저장된 템플릿이 없어요"
                description="자주 쓰는 내역을 저장하면 다음 입력을 더 빠르게 할 수 있어요"
                className="py-3 px-2"
              />
            ) : (
              <div className="flex flex-wrap gap-2">
                {transactionTemplates.map((tmpl) => (
                  <div key={tmpl.id} className="flex items-center gap-1 bg-raised rounded-2xl pl-3 pr-1.5 py-1.5">
                    <button type="button" onClick={() => applyTemplate(tmpl)} className="flex items-center gap-1.5">
                      <span className="text-sm"><CategoryIcon category={tmpl.category} size={16} /></span>
                      <span className="text-[12px] font-semibold text-white">{tmpl.label}</span>
                      <span className="text-[11px] text-muted num">{fmt(tmpl.amount)}원</span>
                    </button>
                    <button type="button" onClick={() => deleteTemplate(tmpl.id)} className="w-4 h-4 rounded-full bg-tone-red/15 flex items-center justify-center ml-1">
                      <X size={8} className="text-expense" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="transaction-scroll overflow-y-auto flex-1 min-h-0">
          {/* 대기열 */}
          {queue.length > 0 && (
            <details className="entry-queue mx-6 mb-3 bg-raised rounded-2xl overflow-hidden">
              <summary>입력 대기 {queue.length}건 <span>내역 확인</span></summary>
              {queue.map((item, idx) => {
                const qColor = CATEGORY_COLOR[item.category] ?? { bg: 'rgba(139,149,161,0.12)', text: 'var(--muted)' }
                const dateLabel = item.dateEnd
                  ? `${fmtShortDate(item.date)}~${fmtShortDate(item.dateEnd)}`
                  : fmtShortDate(item.date)
                return (
                  <div key={idx} className={`flex items-center gap-2.5 px-3 py-2.5 ${idx < queue.length - 1 ? 'border-b border-white/4' : ''}`}>
                    <div className="w-7 h-7 rounded-xl flex items-center justify-center text-sm shrink-0" style={{ backgroundColor: qColor.bg }}>
                      <CategoryIcon category={item.category} size={16} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <span className="text-[13px] font-bold" style={{ color: item.type === 'income' ? 'var(--income)' : 'var(--expense)' }}>
                        {item.type === 'income' ? '+' : '-'}{fmt(item.amount)}원
                      </span>
                      <span className="text-[11px] text-muted ml-1.5">{item.category}</span>
                      <span className="text-[11px] text-muted ml-1">· {PAYMENT_METHOD_LABEL[item.paymentMethod ?? 'cash']}</span>
                      {item.description && (
                        <span className="text-[11px] text-muted ml-1 truncate"> · {item.description}</span>
                      )}
                    </div>
                    <span className="text-[11px] text-muted shrink-0">{dateLabel}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveFromQueue(idx)}
                      className="w-11 h-11 rounded-full bg-tone-red/15 flex items-center justify-center shrink-0"
                      aria-label="대기열에서 제거"
                    >
                      <X size={10} className="text-expense" />
                    </button>
                  </div>
                )
              })}
            </details>
          )}

          <form id="transaction-entry-form" noValidate onSubmit={handleSubmit} className="px-6 pb-6 space-y-3">
            {/* 수입 / 지출 */}
            <div role="group" aria-label="거래 유형" className="transaction-type-switch flex gap-2 bg-raised p-1 rounded-xl">
              <button type="button" onClick={() => changeType('income')} data-kind="income"
                aria-pressed={type === 'income'}
                className={`flex-1 py-2.5 rounded-lg text-sm font-bold transition-all border ${type === 'income' ? 'bg-tone-green/15 border-tone-green/50 text-income' : 'border-transparent text-muted'
                  }`}>
                <ArrowDownLeft size={17} aria-hidden="true" /> 수입
              </button>
              <button type="button" onClick={() => changeType('expense')} data-kind="expense"
                aria-pressed={type === 'expense'}
                className={`flex-1 py-2.5 rounded-lg text-sm font-bold transition-all border ${type === 'expense' ? 'bg-tone-red/15 border-tone-red/50 text-expense' : 'border-transparent text-muted'
                  }`}>
                <ArrowUpRight size={17} aria-hidden="true" /> 지출
              </button>
            </div>

            {!transaction && quickEntries.length > 0 && (
              <section className="recent-entry-shortcuts" aria-label="최근 내역으로 빠른 입력">
                <p>최근 내역 불러오기 <span>금액만 바꿔 기록하세요</span></p>
                <div>
                  {quickEntries.map(item => (
                    <button type="button" key={item.id} onClick={() => applyQuickEntry(item)}>
                      <CategoryIcon category={item.category} size={16} />
                      <span>{item.description || item.category}<small>{item.category} · {userPaymentMethods.find(m => m.id === item.paymentMethodId)?.label ?? PAYMENT_METHOD_LABEL[item.paymentMethod ?? 'cash']}</small></span>
                      <strong className="num">{fmt(item.amount)}원</strong>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* 금액 */}
            <div
              className={`bg-raised rounded-2xl px-5 py-4 overflow-hidden cursor-text border ${fieldErrors.amount ? 'border-tone-red/40' : 'border-transparent'}`}
              onClick={() => amountInputRef.current?.focus()}
            >
              <div className="amount-heading flex items-center justify-between mb-2 min-h-9">
                <label htmlFor="transaction-amount" className="text-xs font-semibold text-muted">금액</label>
                {amountFocused && (
                  <button type="button" onPointerDown={(event) => event.preventDefault()} onClick={(event) => {
                    event.stopPropagation()
                    amountInputRef.current?.blur()
                  }} className="secondary-action">
                    입력 완료
                  </button>
                )}
              </div>
              <div className="flex items-baseline gap-2">
                <input
                  ref={amountInputRef}
                  id="transaction-amount"
                  aria-label="금액 (원)"
                  type="text" inputMode="numeric"
                  enterKeyHint="done"
                  autoComplete="off"
                  onFocus={() => setAmountFocused(true)}
                  onBlur={() => setAmountFocused(false)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      event.currentTarget.blur()
                    }
                  }}
                  value={amount}
                  onChange={(e) => handleAmountChange(e.target.value)}
                  placeholder="0"
                  style={{ fontSize: amount.length > 15 ? 'clamp(16px, 5vw, 22px)' : amount.length > 11 ? 'clamp(22px, 6vw, 28px)' : undefined }}
                  required={queue.length === 0}
                  aria-invalid={!!fieldErrors.amount}
                  aria-describedby={fieldErrors.amount ? 'transaction-amount-error' : undefined}
                  className={`flex-1 min-w-0 bg-transparent text-[34px] font-extrabold focus:outline-none num text-right placeholder-tone-slate transition-colors ${type === 'income' ? 'text-income' : 'text-expense'}`}
                />
                <span className="text-lg font-bold text-muted shrink-0">원</span>
              </div>
              <div className="amount-shortcuts flex gap-1.5 mt-3" onClick={(e) => e.stopPropagation()}>
                {[10000, 50000, 100000, 500000].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => {
                      const current = parseInt(amount.replace(/,/g, ''), 10) || 0
                      handleAmountChange(String(current + v))
                    }}
                    className={`flex-1 py-1.5 rounded-xl bg-surface text-[11px] font-bold text-muted transition-colors ${type === 'income' ? 'active:bg-tone-green/20 active:text-tone-green' : 'active:bg-tone-red/20 active:text-tone-red'}`}
                  >
                    +{v >= 10000 ? `${v / 10000}만` : `${v / 1000}천`}
                  </button>
                ))}
                {amount && (
                  <button
                    type="button"
                    onClick={() => handleAmountChange('')}
                    aria-label="금액 지우기"
                    className="px-3 py-1.5 rounded-xl bg-surface text-[11px] font-bold text-muted active:text-tone-red transition-colors"
                  >
                    지움
                  </button>
                )}
              </div>
              {fieldErrors.amount && (
                <p id="transaction-amount-error" role="alert" className={errorTextClass}>
                  {fieldErrors.amount}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-[11px] font-semibold text-muted uppercase tracking-wide">결제수단</span>
                {onOpenPaymentMethodsModal && (
                  <button
                    type="button"
                    onClick={onOpenPaymentMethodsModal}
                    className="tap-target px-2.5 py-1 rounded-lg bg-tone-blue/18 text-[11px] font-semibold text-accent border border-tone-blue/25 shrink-0 hover:bg-tone-blue/28 transition-colors"
                  >
                    결제수단 관리
                  </button>
                )}
              </div>
              {userPaymentMethods.length > 0 ? (
                <div
                  role="group"
                  aria-label="결제 수단"
                  className="bg-raised p-1 rounded-xl grid grid-cols-2 sm:grid-cols-3 gap-1"
                >
                {[...userPaymentMethods, ...(!userPaymentMethods.some(m => m.type === 'transfer') ? [{ id: 'builtin-transfer', type: 'transfer' as const, label: '계좌이체' }] : [])].map((m) => {
                  const isSelected = selectedMethodId === m.id || (m.id === 'builtin-transfer' && paymentMethod === 'transfer' && !selectedMethodId)
                  const MethodIcon = m.type === 'transfer' ? Landmark : m.type === 'cash' ? Banknote : m.type === 'check' ? Wallet : CreditCard
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setSelectedMethodId(m.id === 'builtin-transfer' ? null : m.id)
                        setPaymentMethod(m.type as PaymentMethod)
                        if (m.type === 'credit' && m.billingDay) {
                          setCreditBillingDayInput(String(m.billingDay))
                        }
                      }}
                      aria-pressed={isSelected}
                      className={`flex-1 py-2.5 rounded-xl text-xs font-bold transition-all border truncate px-1 ${isSelected
                        ? m.type === 'cash'
                          ? 'bg-tone-green/18 text-income border-tone-green/35'
                          : 'bg-tone-blue/18 text-accent border-tone-blue/35'
                        : 'text-muted border-transparent'
                      }`}
                    >
                      <MethodIcon size={15} aria-hidden="true" /> {m.label}
                    </button>
                  )
                })}
                </div>
              ) : (
                <div role="group" aria-label="결제 수단" className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-raised p-1 rounded-xl">
                  {PAYMENT_METHODS.map((method) => (
                    <button
                      key={method.value}
                      type="button"
                      onClick={() => { setPaymentMethod(method.value); setSelectedMethodId(null) }}
                      aria-pressed={paymentMethod === method.value}
                      className={`flex-1 py-2.5 rounded-xl text-sm font-bold transition-all border ${paymentMethod === method.value
                        ? method.value === 'cash'
                          ? 'bg-tone-green/18 text-income border-tone-green/35'
                          : 'bg-tone-blue/18 text-accent border-tone-blue/35'
                        : 'text-muted border-transparent'
                      }`}
                    >
                      {method.value === 'transfer' ? <Landmark size={15} aria-hidden="true" /> : method.value === 'cash' ? <Banknote size={15} aria-hidden="true" /> : <CreditCard size={15} aria-hidden="true" />} {method.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {billingPreview && (
              <div className={`rounded-2xl px-4 py-3 border ${fieldErrors.billingDay
                ? 'border-tone-red/40 bg-tone-red/8'
                : billingPreview.stage === 'current'
                ? 'bg-tone-amber/12 border-tone-amber/25'
                : 'bg-tone-blue/12 border-tone-blue/25'
                }`}>
                <p className="text-[11px] font-semibold text-muted mb-1">카드 청구 미리보기</p>
                <p className={`text-sm font-bold ${billingPreview.stage === 'current' ? 'text-warning' : 'text-accent'}`}>
                  {billingPreview.stageLabel}
                </p>
                <p className="text-[11px] text-muted mt-1">결제일 {billingPreview.effectiveBillingDay}일 기준 · {billingPreview.statementYM.replace('-', '년 ')}월 청구</p>
                <p className="text-[11px] text-muted mt-0.5">집계 기간: {billingPreview.rangeLabel}</p>
                <div className="mt-2 flex items-center gap-2">
                  <span className="text-[11px] text-muted">결제일</span>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    value={creditBillingDayInput}
                    onChange={(e) => {
                      setCreditBillingDayInput(e.target.value)
                      if (fieldErrors.billingDay) {
                        setFieldErrors((prev) => ({ ...prev, billingDay: undefined }))
                      }
                    }}
                    aria-invalid={!!fieldErrors.billingDay}
                    aria-describedby={fieldErrors.billingDay ? 'transaction-billing-day-error' : undefined}
                    onFocus={e => e.target.select()}
                    className="w-14 bg-raised text-white text-center rounded-lg px-2 py-1 text-[11px] focus:outline-none focus:ring-1 focus:ring-tone-blue/40"
                  />
                  <span className="text-[11px] text-muted">일</span>
                </div>
                {fieldErrors.billingDay && (
                  <p id="transaction-billing-day-error" role="alert" className={errorTextClass}>
                    {fieldErrors.billingDay}
                  </p>
                )}
              </div>
            )}

            <div className="bg-raised rounded-2xl px-4 py-3.5">
              <div className="entry-date-heading">
                <span className="text-xs text-muted">날짜</span>
                <div role="group" aria-label="빠른 날짜 선택">
                  {[{ label: '오늘', days: 0 }, { label: '어제', days: -1 }].map(({ label, days }) => {
                    const value = new Date()
                    value.setDate(value.getDate() + days)
                    const dateValue = toLocalDateStr(value)
                    return <button key={label} type="button" aria-pressed={date === dateValue}
                      onClick={() => setDate(dateValue)}>{label}</button>
                  })}
                </div>
              </div>
              <FancyDatePicker value={date} onChange={setDate} />
            </div>

            {/* 카테고리 그리드 */}
            <div
              className={`bg-raised rounded-2xl px-4 py-4 border ${fieldErrors.category ? 'border-tone-red/40' : 'border-transparent'}`}
              role="group"
              aria-label="카테고리 선택"
              aria-invalid={!!fieldErrors.category}
              aria-describedby={fieldErrors.category ? 'transaction-category-error' : undefined}
            >
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-1.5 min-w-0">
                  <p className="text-[11px] font-semibold text-muted uppercase tracking-wide">카테고리</p>
                  {autoCategoryApplied && (
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-tone-blue/15 text-accent">🤖 자동</span>
                  )}
                </div>
                {onOpenCategoryModal && (
                  <button
                    type="button"
                    onClick={onOpenCategoryModal}
                    className="tap-target px-2.5 py-1 rounded-lg bg-tone-blue/18 text-[11px] font-semibold text-accent border border-tone-blue/25 shrink-0 hover:bg-tone-blue/28 transition-colors"
                  >
                    카테고리 관리
                  </button>
                )}
              </div>
              <label htmlFor="category-search" className="text-xs text-muted block mb-2">카테고리 검색</label>
              <div className="category-search"><Search size={16} aria-hidden="true" /><input id="category-search" type="search" value={categoryQuery} onChange={e => setCategoryQuery(e.target.value)} placeholder="이름으로 찾기" /></div>
              {!categoryQuery && recentCategories.length > 0 && <div className="recent-categories" role="group" aria-label="최근 사용 카테고리"><span>최근 사용</span>{recentCategories.map(c => <button type="button" key={c} aria-pressed={category === c} onClick={() => { setCategory(c); categoryManuallySet.current = true; setAutoCategoryApplied(false) }}>{c}</button>)}</div>}
              <div className="grid grid-cols-4 gap-2">
                {visibleCategories.map((c) => {
                  const isSelected = category === c
                  return (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={isSelected}
                      data-category-choice=""
                      onClick={() => {
                        setCategory(c)
                        categoryManuallySet.current = true
                        setAutoCategoryApplied(false)
                        if (fieldErrors.category) {
                          setFieldErrors((prev) => ({ ...prev, category: undefined }))
                        }
                      }}
                      className={`flex flex-col items-center gap-1.5 py-3 rounded-xl transition-all border ${
                        isSelected ? 'border-current' : 'border-transparent bg-surface hover:bg-tone-hover'
                      }`}
                    >
                      <CategoryIcon category={c} />
                      <span
                        className="category-choice-label text-[11px] font-medium leading-tight text-center w-full px-0.5"
                      >
                        {c}
                      </span>
                    </button>
                  )
                })}
              </div>
              {offersRule && onSaveRules && <CategoryRuleOffer description={description} category={category} type={type} rules={autoCategoryRules} checked={rememberCorrection} onChange={setRememberCorrection} />}
              {visibleCategories.length === 0 && <p className="text-xs text-muted py-4" role="status">일치하는 카테고리가 없어요. 검색어를 바꾸거나 카테고리 관리에서 추가하세요.</p>}
              {fieldErrors.category && (
                <p id="transaction-category-error" role="alert" className={errorTextClass}>
                  {fieldErrors.category}
                </p>
              )}
            </div>

            {type === 'expense' && category === '대출' && <div className="loan-split bg-raised rounded-2xl p-4">
              {loans.length > 0 && <div className="mb-3" role="group" aria-label="상환한 대출">
                <p className="text-xs text-muted mb-2">어느 대출을 갚았나요? (선택)</p>
                <div className="flex flex-wrap gap-1.5">
                  {[{ id: '', name: '선택 안 함' }, ...loans].map((l) => (
                    <button key={l.id || 'none'} type="button" aria-pressed={loanId === l.id} onClick={() => setLoanId(l.id)}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${loanId === l.id ? 'bg-tone-blue/20 text-accent' : 'bg-surface text-muted hover:text-fg'}`}>
                      {l.name}
                    </button>
                  ))}
                </div>
              </div>}
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={splitLoan} onChange={e => setSplitLoan(e.target.checked)} />원금·이자 구분 (선택)</label>
              {splitLoan && <div className="grid grid-cols-2 gap-3 mt-3">
                <label className="text-xs">원금 (원)<input aria-describedby="loan-split-help" inputMode="numeric" value={loanPrincipal} onChange={e => setLoanPrincipal(e.target.value.replace(/[^0-9]/g, ''))} /></label>
                <label className="text-xs">이자 (원)<input aria-describedby="loan-split-help" inputMode="numeric" value={loanInterest} onChange={e => setLoanInterest(e.target.value.replace(/[^0-9]/g, ''))} /></label>
              </div>}
              <p id="loan-split-help" className="text-xs text-muted mt-2">합계는 위 거래 금액과 같아야 해요. 이자가 없으면 0을 입력하세요.</p>
              {fieldErrors.loan && <p role="alert" className="text-xs text-expense mt-2">{fieldErrors.loan}</p>}
            </div>}
            <div className="bg-raised rounded-2xl px-5 py-4 space-y-2">
              <p className="text-[11px] font-semibold text-muted uppercase tracking-wide">
                메모 (선택) · <span className="text-accent">#해시태그</span> 사용 가능
              </p>
              <textarea
                value={description}
                onChange={(e) => {
                  const val = e.target.value
                  setDescription(val)
                  if (!categoryManuallySet.current && autoCategoryRules.length > 0) {
                    const matched = applyAutoCategory(val, type, autoCategoryRules)
                    if (matched) { setCategory(matched); setAutoCategoryApplied(true) }
                    else setAutoCategoryApplied(false)
                  }
                }}
                placeholder={"어디서 사용했나요?\n#태그도 함께 입력해보세요"}
                rows={3}
                className="w-full bg-transparent text-[14px] font-medium text-white placeholder-tone-slate focus:outline-none resize-none leading-relaxed"
              />
              {tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {tags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold bg-tone-blue/15 text-accent"
                    >
                      #{tag}
                      <button
                        type="button"
                        onClick={() => removeTag(tag)}
                        aria-label={`#${tag} 태그 삭제`}
                        className="hover:text-white transition-colors"
                      >
                        <X size={10} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-raised rounded-2xl overflow-hidden">
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="w-full flex items-center justify-between px-5 py-3.5 text-left"
              >
                <div className="flex items-center gap-2">
                  <span className="text-sm">⚙️</span>
                  <span className="text-[13px] font-bold text-muted">고급 설정</span>
                  {(showDateEnd || !!receiptPreview) && (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-tone-blue/15 text-accent">활성</span>
                  )}
                </div>
                <span className={`text-[11px] font-bold transition-colors ${showAdvanced ? 'text-accent' : 'text-muted'}`}>
                  {showAdvanced ? '접기' : '펼치기'}
                </span>
              </button>
            </div>

            {showAdvanced && (
              <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-semibold text-muted uppercase tracking-wide">기간 설정 (선택)</p>
                    <button
                      type="button"
                      onClick={toggleDateEnd}
                      className={`flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-lg transition-colors ${showDateEnd ? 'bg-tone-blue/20 text-accent' : 'bg-raised text-muted hover:text-tone-gray'
                        }`}
                    >
                      <CalendarRange size={11} />
                      {showDateEnd ? '기간 사용 중' : '기간 설정'}
                    </button>
                  </div>
                  {showDateEnd && (
                    <div className="bg-raised rounded-2xl px-4 py-3.5">
                      <p className="text-[11px] font-semibold text-muted mb-1.5 uppercase tracking-wide">종료일</p>
                      <FancyDatePicker value={dateEnd || date} onChange={setDateEnd} min={date} />
                    </div>
                  )}
                </div>
            )}

            {/* 영수증 첨부 (접기/펼치기) */}
            <div className="bg-raised rounded-2xl overflow-hidden">
              <button
                type="button"
                onClick={() => setShowReceipt((v) => !v)}
                className="w-full flex items-center justify-between px-5 py-3.5 text-left"
              >
                <div className="flex items-center gap-2">
                  <span className="text-sm">{receiptPreview ? '📷' : '🧾'}</span>
                  <span className="text-[13px] font-bold text-muted">영수증 첨부</span>
                  {receiptPreview && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-tone-blue/15 text-accent">첨부됨</span>}
                </div>
                <span className={`text-[11px] font-bold transition-colors ${showReceipt ? 'text-accent' : 'text-muted'}`}>
                  {showReceipt ? '접기' : '펼치기'}
                </span>
              </button>

              {showReceipt && (
                <div className="px-4 pb-4 space-y-3">
                  {!canUploadReceipt && (
                    <p className="text-xs text-muted">로그인하면 영수증 사진을 첨부할 수 있어요.</p>
                  )}
                  {canUploadReceipt && <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading}
                    className={`w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-bold transition-all ${uploading
                        ? 'bg-tone-slate text-muted cursor-not-allowed'
                        : 'bg-tone-blue/20 hover:bg-tone-blue/30 text-accent'
                      }`}
                  >
                    {uploading ? <>⏳ 업로드 중...</> : receiptPreview ? <>✓ 다시 선택</> : <>📷 사진 선택</>}
                  </button>}

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleImageSelect}
                    className="hidden"
                  />

                  {receiptPreview && (
                    <div className="relative rounded-xl overflow-hidden border border-tone-blue/30">
                      <img src={receiptPreview} alt="영수증 미리보기" className="w-full" />
                      <button
                        type="button"
                        onClick={() => {
                          setReceiptPreview(null)
                          setReceiptFile(null)
                          setReceiptImageUrl('')
                        }}
                        className="absolute top-2 right-2 bg-tone-red/80 hover:bg-tone-red rounded-full p-2 transition-colors"
                      >
                        ✕
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

          </form>
        </div>
        <div className="transaction-footer">
            {/* 버튼 영역 */}
            {showDiscardPrompt ? (
              <div className="entry-discard-prompt">
                <p role="alert">작성 중인 내용을 닫을까요?</p>
                <p>저장하지 않은 내역은 사라져요.</p>
                <div>
                  <button ref={keepEditingRef} type="button" className="primary-action" onClick={() => {
                    setShowDiscardPrompt(false)
                    amountInputRef.current?.focus()
                  }}>계속 작성</button>
                  <button type="button" className="secondary-action" onClick={() => {
                    discardConfirmedRef.current = true
                    handleClose()
                  }}>저장하지 않고 닫기</button>
                </div>
              </div>
            ) : isEditMode ? (
              <button type="submit" form="transaction-entry-form" disabled={uploading}
                className={`w-full py-4 rounded-2xl font-bold text-[15px] disabled:opacity-60 active:scale-[0.98] transition-all flex items-center justify-center gap-2 bg-action text-on-action hover:bg-action-hover`}>
                {uploading && <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />}
                {uploading ? '저장 중...' : '저장'}
              </button>
            ) : (
              <>
                <div className="flex gap-2 mb-2">
                  <button
                    type="button"
                    onClick={handleAddToQueue}
                    disabled={uploading}
                    className="flex-1 py-3.5 rounded-2xl font-bold text-[14px] bg-raised text-muted hover:bg-tone-hover disabled:opacity-60 active:scale-[0.98] transition-all flex items-center justify-center gap-1.5"
                  >
                    <Plus size={15} />
                    계속 입력
                  </button>
                  <button type="submit" form="transaction-entry-form" disabled={uploading}
                    className={`font-bold text-[14px] rounded-2xl active:scale-[0.98] disabled:opacity-60 transition-all flex items-center justify-center gap-2 ${queue.length > 0 ? 'flex-[1.5] py-3.5' : 'flex-1 py-3.5'} bg-action text-on-action hover:bg-action-hover`}>
                    {uploading && <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />}
                    {uploading ? '저장 중...' : queue.length > 0 ? `저장 (${queue.length + (amount ? 1 : 0)}건)` : '저장'}
                  </button>
                </div>
                {onSaveTemplates && (
                  <button
                    type="button"
                    onClick={handleSaveAsTemplate}
                    data-template-save
                    className="w-full py-2.5 rounded-2xl font-semibold text-[13px] bg-raised text-muted hover:text-tone-gray active:scale-[0.98] transition-all flex items-center justify-center gap-1.5"
                  >
                    <BookmarkPlus size={13} />
                    템플릿으로 저장
                  </button>
                )}
              </>
            )}
        </div>
      </div>
    </div>
  )
}
