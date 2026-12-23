<script setup>
import { ref, computed, onMounted } from "vue"
import { useDashboard } from "../composables/useDashboard"
import { checkAndAutoDraw } from "@/services/promoService"
import StatusBadge from "@/components/StatusBadge.vue"
import SheetModal from "@/components/SheetModal.vue"
import {
  PhCheckSquare, PhSquare, PhInfo, PhCaretRight, PhWallet, PhUserPlus, PhReceipt,
  PhCalculator, PhPrinter, PhWhatsappLogo, PhArrowDownLeft
} from "@phosphor-icons/vue"
import { getMonthlyTrend } from "@/services/reportService"
import { toMonthKey, toDateKey, formatMonthId } from "@/utils/date"
import { addExpense, markExpenseAsPaid } from "@/services/expenseService"
import { recordPayablePayment } from "@/services/payableService"
import { useToast } from "@/composables/useToast"

const { showToast } = useToast()
const { summary, unpaidList, loading, error, loadDashboard, recentPayments, ensureMonthlyInvoices } = useDashboard()

const currentMonth = toMonthKey()
const now = new Date()
const todayLabel = now.toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
const periodLabel = formatMonthId(currentMonth)
const monthShort = now.toLocaleDateString("id-ID", { month: "long" })
const greeting = (() => {
  const h = now.getHours()
  if (h < 11) return "Selamat pagi"
  if (h < 15) return "Selamat siang"
  if (h < 18) return "Selamat sore"
  return "Selamat malam"
})()

const formatRupiah = (val) => {
  const num = Number(val)
  if (isNaN(num)) return "0"
  return new Intl.NumberFormat("id-ID").format(num)
}

const formatDate = (timestamp) => {
  if (!timestamp) return "-"
  let date = null
  if (typeof timestamp.toDate === "function") {
    date = timestamp.toDate()
  } else if (timestamp?.seconds) {
    date = new Date(timestamp.seconds * 1000)
  } else {
    date = new Date(timestamp)
  }
  if (!date || isNaN(date.getTime())) return "-"
  return date.toLocaleDateString("id-ID")
}

const initials = (name = "") =>
  name.split(" ").filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase() || "?"

const formatDateTime = (timestamp) => {
  if (!timestamp) return "-"
  const date = typeof timestamp.toDate === "function" ? timestamp.toDate()
    : timestamp?.seconds ? new Date(timestamp.seconds * 1000) : new Date(timestamp)
  if (isNaN(date.getTime())) return "-"
  const sameDay = date.toDateString() === new Date().toDateString()
  const time = date.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })
  return sameDay ? `Hari ini ${time}` : `${date.toLocaleDateString("id-ID", { day: "numeric", month: "short" })} ${time}`
}

// Nomor HP lokal (08…) → wa.me/628…
const waLink = (phone) => {
  const digits = String(phone || "").replace(/\D/g, "")
  if (digits.length < 8) return ""
  const intl = digits.startsWith("0") ? "62" + digits.slice(1) : digits
  return `https://wa.me/${intl}`
}

const collectionRate = computed(() => {
  const s = summary.value
  return s?.totalBillableAmount > 0 ? Math.round((s.totalRevenue / s.totalBillableAmount) * 100) : 0
})

// ── Perlu ditagih: tunggakan terbesar di atas ──────────────
const DUE_LIMIT = 6
const showAllDues = ref(false)
const sortedUnpaid = computed(() =>
  [...unpaidList.value].sort((a, b) => (b.total_outstanding || 0) - (a.total_outstanding || 0))
)
const visibleUnpaid = computed(() => showAllDues.value ? sortedUnpaid.value : sortedUnpaid.value.slice(0, DUE_LIMIT))

// ── Tren 6 bulan (memakai getMonthlyTrend dari Laporan) ────
const trend = ref(null)
const trendError = ref(false)
async function loadTrend() {
  try {
    const t = await getMonthlyTrend()
    trend.value = { data: t.data.slice(-6), labels: t.labels.slice(-6).map(l => l.split(" ")[0]) }
  } catch (err) {
    console.error("Gagal memuat tren:", err)
    trendError.value = true
  }
}
const trendMax = computed(() => Math.max(1, ...(trend.value?.data || [0])))
const barHeight = (v) => `${Math.max(4, Math.round((v / trendMax.value) * 100))}%`
const toJuta = (v) => (v / 1e6).toLocaleString("id-ID", { maximumFractionDigits: 1 })

// State & Logic Kalkulator Pembayaran ISP
const isModalOpen = ref(false)
const showConfirm = ref(false)
const isSubmitting = ref(false)
const includeBaseShare = ref(true)
const selectedExpenses = ref([])
const selectedPayables = ref([])

onMounted(async () => {
  loadTrend()
  try {
    await loadDashboard(currentMonth)
  } catch (err) {
    console.error("Error in loadDashboard:", err)
  }

  try {
    ensureMonthlyInvoices(currentMonth)
  } catch (err) {
    console.error("Error in ensureMonthlyInvoices:", err)
  }

  try {
    checkAndAutoDraw(currentMonth)
  } catch (err) {
    console.error("Error in checkAndAutoDraw:", err)
  }
})

const retryLoad = async () => {
  try {
    await loadDashboard(currentMonth)
  } catch (err) {
    console.error("Error retrying loadDashboard:", err)
  }
}

const openModal = () => {
  if (!summary.value) return
  // Jangan centang "Bagi Hasil Omzet" secara default kalau sudah lunas bulan ini (baseIspShare
  // sudah 0) -- kalau tidak, tiap kali kalkulator dibuka lagi (mis. buat bayar vendor yang baru
  // muncul) akan ikut membuat entri Pengeluaran "Setoran Bagi Hasil ISP" senilai Rp 0 berulang.
  includeBaseShare.value = !summary.value.isIspSharePaid
  selectedExpenses.value = (summary.value.ispExpenseList || []).map(e => e.id)
  selectedPayables.value = (summary.value.unpaidPayableList || []).map(p => p.id)
  isModalOpen.value = true
}

const selectAll = () => {
  includeBaseShare.value = !summary.value?.isIspSharePaid
  selectedExpenses.value = (summary.value?.ispExpenseList || []).map(e => e.id)
  selectedPayables.value = (summary.value?.unpaidPayableList || []).map(p => p.id)
}

const deselectAll = () => {
  includeBaseShare.value = false
  selectedExpenses.value = []
  selectedPayables.value = []
}

const toggleExpense = (id) => {
  const index = selectedExpenses.value.indexOf(id)
  if (index > -1) {
    selectedExpenses.value.splice(index, 1)
  } else {
    selectedExpenses.value.push(id)
  }
}

const togglePayable = (id) => {
  const index = selectedPayables.value.indexOf(id)
  if (index > -1) {
    selectedPayables.value.splice(index, 1)
  } else {
    selectedPayables.value.push(id)
  }
}

const calculatedTotal = computed(() => {
  if (!summary.value) return 0
  let total = 0
  if (includeBaseShare.value) {
    total += (summary.value.baseIspShare || 0)
  }

  if (summary.value.ispExpenseList) {
    summary.value.ispExpenseList.forEach(item => {
      if (selectedExpenses.value.includes(item.id)) {
        total += (item.amount || 0)
      }
    })
  }

  if (summary.value.unpaidPayableList) {
    summary.value.unpaidPayableList.forEach(item => {
      if (selectedPayables.value.includes(item.id)) {
        total += (item.remaining_amount || 0)
      }
    })
  }

  return total
})

const selectedCount = computed(() => {
  let count = 0
  if (includeBaseShare.value) count++
  count += selectedExpenses.value.length
  count += selectedPayables.value.length
  return count
})

const totalItemCount = computed(() => {
  let count = 1
  count += (summary.value?.ispExpenseList?.length || 0)
  count += (summary.value?.unpaidPayableList?.length || 0)
  return count
})

const processSettlement = async () => {
  if (isSubmitting.value) return
  isSubmitting.value = true

  try {
    // 1. Bayar Bagi Hasil -- skip kalau sudah lunas bulan ini (baseIspShare 0), biar tidak
    // bikin entri Pengeluaran Rp 0 yang redundan.
    if (includeBaseShare.value && summary.value.baseIspShare > 0) {
      await addExpense({
        category: "Setoran Bagi Hasil ISP",
        description: `Bagi hasil omzet 50% bulan ${currentMonth}`,
        amount: summary.value.baseIspShare,
        date: toDateKey(),
        payment_method: "Transfer",
        is_isp_bill: true,
        is_paid: true, // sudah lunas saat dicatat -- jangan sampai muncul lagi sebagai belum dibayar
        note: "Pembayaran otomatis via kalkulator dashboard"
      })
    }

    // 2. Bayar pengeluaran teknisi
    for (const expId of selectedExpenses.value) {
      await markExpenseAsPaid(expId)
    }

    // 3. Bayar payables
    for (const payId of selectedPayables.value) {
      const payable = summary.value.unpaidPayableList.find(p => p.id === payId)
      if (payable) {
        await recordPayablePayment(payId, {
          amount: payable.remaining_amount,
          method: "tunai_transfer",
          note: "Pelunasan otomatis via kalkulator dashboard"
        })
      }
    }

    showToast("Pembayaran berhasil diproses")
    showConfirm.value = false
    isModalOpen.value = false
    await loadDashboard(currentMonth)
  } catch (err) {
    console.error(err)
    alert("Gagal memproses pembayaran: " + err.message)
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <div class="dashboard-page">
    <header class="db-head">
      <div>
        <h1 class="db-head__hello">{{ greeting }}, Admin</h1>
        <p class="db-head__sub">Periode {{ periodLabel }} · {{ todayLabel }}</p>
      </div>
      <nav class="db-quick" aria-label="Aksi cepat">
        <router-link to="/payments" class="db-quick__btn db-quick__btn--primary">
          <PhWallet size="16" weight="bold" /> Terima pembayaran
        </router-link>
        <router-link to="/customers" class="db-quick__btn">
          <PhUserPlus size="16" weight="bold" /> Pelanggan
        </router-link>
        <router-link to="/expenses" class="db-quick__btn">
          <PhReceipt size="16" weight="bold" /> Catat pengeluaran
        </router-link>
      </nav>
    </header>

    <div v-if="!summary && error" class="card loading-card">
      <p class="db-error-title">Gagal memuat dashboard</p>
      <p class="db-error-text">{{ error }}</p>
      <button type="button" class="db-quick__btn" @click="retryLoad">Coba lagi</button>
    </div>

    <div v-else-if="!summary" class="card loading-card">
      <div class="spinner"></div>
      <p>Memuat data ringkasan...</p>
    </div>

    <div v-else class="dashboard-content animate-fade-in">

      <!-- KPI -->
      <div class="db-kpis">
        <div class="db-kpi db-kpi--dark">
          <span class="db-kpi__label">Pendapatan tagihan</span>
          <span class="db-kpi__value num">Rp {{ formatRupiah(summary.totalRevenue) }}</span>
          <span class="db-kpi__hint">{{ collectionRate }}% dari tagihan {{ monthShort }}</span>
        </div>
        <div class="db-kpi">
          <span class="db-kpi__label">Piutang pelanggan</span>
          <span class="db-kpi__value num is-red">Rp {{ formatRupiah(summary.totalOutstandingAll) }}</span>
          <span class="db-kpi__hint">{{ summary.debtorCount }} pelanggan · semua bulan</span>
        </div>
        <div class="db-kpi">
          <span class="db-kpi__label">Wajib setor ISP Pusat</span>
          <span class="db-kpi__value num">Rp {{ formatRupiah(summary.ispObligation) }}</span>
          <span class="db-kpi__hint">Bagi hasil + jasa teknisi</span>
        </div>
        <div class="db-kpi">
          <span class="db-kpi__label">Hutang material</span>
          <span class="db-kpi__value num">Rp {{ formatRupiah(summary.totalUnpaidPayables) }}</span>
          <span class="db-kpi__hint">{{ summary.unpaidPayableList?.length || 0 }} tagihan supplier aktif</span>
        </div>
      </div>

      <!-- Penagihan + tren -->
      <div class="db-row">
        <section class="db-card">
          <div class="db-card__head">
            <h2 class="db-card__title">Penagihan {{ monthShort }}</h2>
            <span class="db-big num">{{ collectionRate }}%</span>
          </div>
          <div class="db-meter" role="img" :aria-label="`Lunas ${summary.paidCount}, partial ${summary.partialCount}, belum bayar ${summary.unpaidCount}`">
            <span class="db-meter__seg is-paid" :style="{ flexGrow: summary.paidCount }"></span>
            <span class="db-meter__seg is-partial" :style="{ flexGrow: summary.partialCount }"></span>
            <span class="db-meter__seg is-unpaid" :style="{ flexGrow: summary.unpaidCount }"></span>
          </div>
          <p class="db-muted num">Rp {{ formatRupiah(summary.totalRevenue) }} tertagih dari Rp {{ formatRupiah(summary.totalBillableAmount) }}</p>
          <div class="db-counts">
            <div><span class="dot is-paid"></span><b class="num">{{ summary.paidCount }}</b> Lunas</div>
            <div><span class="dot is-partial"></span><b class="num">{{ summary.partialCount }}</b> Partial</div>
            <div><span class="dot is-unpaid"></span><b class="num">{{ summary.unpaidCount }}</b> Belum Bayar</div>
          </div>
          <p class="db-muted">dari {{ summary.totalInvoice }} tagihan bulan ini</p>
        </section>

        <section class="db-card db-card--trend">
          <div class="db-card__head">
            <h2 class="db-card__title">Pendapatan tagihan, 6 bulan</h2>
            <span class="db-muted">juta rupiah</span>
          </div>
          <div v-if="trend" class="db-bars">
            <div v-for="(v, i) in trend.data" :key="i" class="db-bars__col" :class="{ 'is-current': i === trend.data.length - 1 }">
              <span class="db-bars__val num">{{ toJuta(v) }}</span>
              <span class="db-bars__bar" :style="{ height: barHeight(v) }"></span>
              <span class="db-bars__label">{{ trend.labels[i] }}</span>
            </div>
          </div>
          <div v-else-if="trendError" class="db-muted db-empty">Tren tidak dapat dimuat.</div>
          <div v-else class="db-muted db-empty">Memuat tren…</div>
        </section>

        <section class="db-card db-card--isp">
          <div class="db-card__head">
            <h2 class="db-card__title">Kewajiban ke ISP Pusat</h2>
            <span v-if="summary.isIspSharePaid" class="db-pill db-pill--green">Bagi hasil sudah disetor</span>
          </div>
          <dl class="db-facts num">
            <div><dt>Bagi hasil 50% omzet</dt><dd>Rp {{ formatRupiah(summary.baseIspShare) }}</dd></div>
            <div><dt>Jasa teknisi / biaya pusat</dt><dd>Rp {{ formatRupiah(summary.totalIspBillExpensesMonth) }}</dd></div>
            <div class="is-total"><dt>Setoran bulan ini</dt><dd>Rp {{ formatRupiah(summary.ispObligation) }}</dd></div>
            <div><dt>Sisa hutang material</dt><dd>Rp {{ formatRupiah(summary.totalUnpaidPayables) }}</dd></div>
          </dl>
          <div class="db-grand">
            <span>Grand total wajib bayar</span>
            <b class="num">Rp {{ formatRupiah(summary.grandTotalIspObligation) }}</b>
          </div>
          <div class="db-card__actions">
            <button type="button" class="db-btn db-btn--dark" @click="openModal">
              <PhCalculator size="16" weight="bold" /> Rincian &amp; bayar
            </button>
            <router-link :to="{ path: '/reports', query: { tab: 'settlement' } }" class="db-btn">
              <PhPrinter size="16" weight="bold" /> Nota setoran
            </router-link>
          </div>
        </section>
      </div>

      <!-- Perlu ditagih + aktivitas -->
      <div class="db-row db-row--2">
        <section class="db-card db-card--flush">
          <div class="db-card__head db-pad">
            <h2 class="db-card__title">Perlu ditagih <span class="db-count num">{{ unpaidList.length }}</span></h2>
            <router-link :to="{ path: '/customers', query: { filter: 'debt' } }" class="db-link">
              Semua penunggak <PhCaretRight size="12" weight="bold" />
            </router-link>
          </div>

          <ul v-if="sortedUnpaid.length" class="db-dues">
            <li v-for="item in visibleUnpaid" :key="item.id" class="db-due">
              <span class="db-avatar">{{ initials(item.customer_name) }}</span>
              <span class="db-due__info">
                <span class="db-due__name">{{ item.customer_name }}</span>
                <span class="db-due__sub">{{ item.product_name || 'Tanpa paket' }}<template v-if="item.open_count > 1"> · {{ item.open_count }} bulan</template></span>
              </span>
              <StatusBadge :variant="item.status === 'unpaid' ? 'unpaid' : 'partial'" class="db-due__badge" />
              <span class="db-due__amt num">Rp {{ formatRupiah(item.total_outstanding) }}</span>
              <span class="db-due__acts">
                <a
                  v-if="waLink(item.phone)"
                  :href="waLink(item.phone)"
                  target="_blank"
                  rel="noopener"
                  class="db-icon-btn"
                  :aria-label="`Chat WhatsApp ${item.customer_name}`"
                ><PhWhatsappLogo size="16" weight="bold" /></a>
                <router-link :to="{ path: '/payments', query: { customer: item.customer_id } }" class="db-btn db-btn--sm">Bayar</router-link>
              </span>
            </li>
          </ul>
          <div v-else class="empty-box">
            <p>Semua pelanggan sudah lunas bulan ini.</p>
          </div>
          <button
            v-if="sortedUnpaid.length > DUE_LIMIT"
            type="button"
            class="db-more"
            @click="showAllDues = !showAllDues"
          >{{ showAllDues ? 'Tampilkan lebih sedikit' : `Tampilkan ${sortedUnpaid.length - DUE_LIMIT} lagi` }}</button>
        </section>

        <section class="db-card">
          <div class="db-card__head">
            <h2 class="db-card__title">Pembayaran terbaru</h2>
          </div>
          <ul v-if="recentPayments.length" class="db-acts">
            <li v-for="item in recentPayments" :key="item.id">
              <span class="db-acts__icon"><PhArrowDownLeft size="14" weight="bold" /></span>
              <span class="db-acts__text">
                <b>{{ item.name || 'Pelanggan' }}</b>
                <span class="db-muted">{{ formatDateTime(item.created_at) }}</span>
              </span>
              <span class="db-acts__amt num">+Rp {{ formatRupiah(item.amount) }}</span>
            </li>
          </ul>
          <div v-else class="empty-state-mini">
            <p>Belum ada pembayaran tercatat.</p>
          </div>
        </section>
      </div>

      <!-- Modal Rincian & Kalkulator Pembayaran ISP -->
      <SheetModal v-model="isModalOpen" title="Kalkulator Referensi Pembayaran ISP">
        <div v-if="summary" class="isp-calc-content">
          <!-- Banner Total Terpilih -->
          <div class="calc-total-card">
            <div class="calc-total-card__header">
              <span class="calc-total-card__label">Total Dipilih untuk Dibayar</span>
              <span class="calc-total-card__badge">{{ selectedCount }} dari {{ totalItemCount }} item</span>
            </div>
            <div class="calc-total-card__amount">
              Rp {{ formatRupiah(calculatedTotal) }}
            </div>
            <div class="calc-total-card__sub">
              Grand Total Keseluruhan: Rp {{ formatRupiah(summary.grandTotalIspObligation) }}
            </div>
          </div>

          <!-- Quick Actions -->
          <div class="calc-action-bar">
            <button type="button" class="btn-text-sm" @click="selectAll">
              <PhCheckSquare size="14" /> Pilih Semua
            </button>
            <button type="button" class="btn-text-sm btn-text-sm--red" @click="deselectAll">
              <PhSquare size="14" /> Kosongkan
            </button>
          </div>

          <!-- Section 1: 50% Omzet Share -->
          <div class="calc-section">
            <div class="calc-section__title">1. Bagi Hasil Omzet Bulanan</div>
            <div
              class="calc-item-row"
              :class="{ 'is-selected': includeBaseShare }"
              @click="includeBaseShare = !includeBaseShare"
            >
              <input
                type="checkbox"
                :checked="includeBaseShare"
                @click.stop="includeBaseShare = !includeBaseShare"
              />
              <div class="calc-item-row__info">
                <div class="calc-item-row__name">50% Omzet Tagihan Bulan Ini</div>
                <div class="calc-item-row__sub">Dari total tagihan Rp {{ formatRupiah(summary.totalBillableAmount) }}</div>
              </div>
              <div class="calc-item-row__amount">
                Rp {{ formatRupiah(summary.baseIspShare) }}
              </div>
            </div>
          </div>

          <!-- Section 2: Jasa Teknisi & Tagihan ISP -->
          <div class="calc-section">
            <div class="calc-section__title">
              2. Jasa Teknisi & Operasional ISP ({{ summary.ispExpenseList?.length || 0 }})
            </div>
            <div v-if="summary.ispExpenseList && summary.ispExpenseList.length > 0" class="calc-item-list">
              <div
                v-for="item in summary.ispExpenseList"
                :key="item.id"
                class="calc-item-row"
                :class="{ 'is-selected': selectedExpenses.includes(item.id) }"
                @click="toggleExpense(item.id)"
              >
                <input
                  type="checkbox"
                  :checked="selectedExpenses.includes(item.id)"
                  @click.stop="toggleExpense(item.id)"
                />
                <div class="calc-item-row__info">
                  <div class="calc-item-row__name">{{ item.description }}</div>
                  <div class="calc-item-row__sub">Kategori: {{ item.category }}</div>
                </div>
                <div class="calc-item-row__amount">
                  Rp {{ formatRupiah(item.amount) }}
                </div>
              </div>
            </div>
            <div v-else class="empty-section-hint">
              Tidak ada pengeluaran di-tag untuk ISP bulan ini
            </div>
          </div>

          <!-- Section 3: Hutang Material/Perangkat -->
          <div class="calc-section">
            <div class="calc-section__title">
              3. Hutang Material & Perangkat ({{ summary.unpaidPayableList?.length || 0 }})
            </div>
            <div v-if="summary.unpaidPayableList && summary.unpaidPayableList.length > 0" class="calc-item-list">
              <div
                v-for="item in summary.unpaidPayableList"
                :key="item.id"
                class="calc-item-row"
                :class="{ 'is-selected': selectedPayables.includes(item.id) }"
                @click="togglePayable(item.id)"
              >
                <input
                  type="checkbox"
                  :checked="selectedPayables.includes(item.id)"
                  @click.stop="togglePayable(item.id)"
                />
                <div class="calc-item-row__info">
                  <div class="calc-item-row__name">{{ item.description }}</div>
                  <div class="calc-item-row__sub">
                    {{ item.supplier_name }} &bull; Total: Rp {{ formatRupiah(item.amount) }} (Sisa: Rp {{ formatRupiah(item.remaining_amount) }})
                  </div>
                </div>
                <div class="calc-item-row__amount calc-item-row__amount--red">
                  Rp {{ formatRupiah(item.remaining_amount) }}
                </div>
              </div>
            </div>
            <div v-else class="empty-section-hint">
              Tidak ada sisa hutang material/perangkat aktif
            </div>
          </div>

          <div class="calc-footer-note">
            <PhInfo size="15" />
            <span>Pilih item yang ingin dilunasi di atas, lalu klik tombol pembayaran di bawah untuk mengeksekusi pelunasan otomatis.</span>
          </div>

          <!-- Tombol Aksi Bayar -->
          <div class="calc-footer-actions">
            <button
              type="button"
              class="btn-primary-action"
              :disabled="selectedCount === 0"
              @click="showConfirm = true"
            >
              <PhWallet size="18" weight="bold" />
              Bayar / Lunasi Terpilih (Rp {{ formatRupiah(calculatedTotal) }})
            </button>
          </div>
        </div>
      </SheetModal>

      <!-- Modal Konfirmasi Pembayaran -->
      <div v-if="showConfirm" class="modal-overlay">
        <div class="modal-dialog animate-scale-in">
          <div class="modal-header">
            <h3>Konfirmasi Pelunasan & Pembayaran</h3>
          </div>
          <div class="modal-body">
            <p>Anda akan memproses pelunasan untuk <strong>{{ selectedCount }} item</strong> dengan total sebesar:</p>
            <div class="confirm-total-box">
              Rp {{ formatRupiah(calculatedTotal) }}
            </div>
            <p class="confirm-note">
              Tindakan ini akan mencatat pembayaran secara otomatis dan menghilangkan item yang lunas dari daftar kewajiban di dashboard.
            </p>
          </div>
          <div class="modal-footer">
            <button
              type="button"
              class="btn-secondary"
              @click="showConfirm = false"
              :disabled="isSubmitting"
            >
              Batal
            </button>
            <button
              type="button"
              class="btn-primary"
              @click="processSettlement"
              :disabled="isSubmitting"
            >
              {{ isSubmitting ? 'Memproses...' : 'Ya, Bayar & Lunasi' }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.num { font-variant-numeric: tabular-nums; }
.is-red { color: var(--color-red); }
.db-muted { font-size: 12px; color: var(--color-text-secondary); }
.db-empty { padding: 40px 0; text-align: center; }
.db-error-title { color: var(--color-red); font-weight: 700; }
.db-error-text { font-size: 13px; color: var(--color-text-secondary); margin-bottom: 8px; }

.dashboard-content { display: flex; flex-direction: column; gap: 16px; }

/* ── Header ── */
.db-head { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; flex-wrap: wrap; margin-bottom: 18px; }
.db-head__hello { font-size: 22px; font-weight: 800; color: var(--color-text-primary); margin: 0; }
.db-head__sub { font-size: 13px; color: var(--color-text-secondary); margin: 2px 0 0; }
.db-quick { display: flex; gap: 8px; flex-wrap: wrap; }
.db-quick__btn {
  display: inline-flex; align-items: center; gap: 8px;
  height: 40px; padding: 0 14px; border-radius: 10px;
  border: 1px solid var(--color-card-border); background: var(--color-card-bg);
  color: var(--color-text-primary); font-size: 13px; font-weight: 700; text-decoration: none;
}
.db-quick__btn--primary { background: var(--color-green); border-color: var(--color-green); color: #FFFFFF; }
.db-quick__btn--primary:hover { background: var(--color-green-hover); }

/* ── KPI ── */
.db-kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.db-kpi {
  display: flex; flex-direction: column; gap: 4px; min-width: 0;
  padding: 16px 18px; border-radius: var(--radius-card-lg);
  background: var(--color-card-bg); border: 1px solid var(--color-card-border);
}
.db-kpi__label { font-size: 13px; font-weight: 600; color: var(--color-text-secondary); }
.db-kpi__value { font-size: 22px; font-weight: 800; color: var(--color-text-primary); }
.db-kpi__value.is-red { color: var(--color-red); }
.db-kpi__hint { font-size: 12px; color: var(--color-text-secondary); }
.db-kpi--dark { background: var(--color-dark-surface); border-color: var(--color-dark-surface); }
.db-kpi--dark .db-kpi__label, .db-kpi--dark .db-kpi__hint { color: var(--color-dark-surface-text); }
.db-kpi--dark .db-kpi__value { color: #FFFFFF; }

/* ── Cards ── */
.db-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr) minmax(0, 1fr); gap: 16px; align-items: stretch; }
.db-row--2 { grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr); align-items: start; }
.db-card {
  background: var(--color-card-bg); border: 1px solid var(--color-card-border);
  border-radius: var(--radius-card-lg); padding: 18px 20px;
  display: flex; flex-direction: column; gap: 12px; min-width: 0;
}
.db-card--flush { padding: 0 0 6px; gap: 0; }
.db-pad { padding: 18px 20px 10px; }
.db-card__head { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
.db-card__title { font-size: 15px; font-weight: 700; color: var(--color-text-primary); margin: 0; display: flex; align-items: center; gap: 8px; }
.db-count { font-size: 12px; font-weight: 700; background: var(--color-red-tint); color: var(--color-red); padding: 2px 8px; border-radius: var(--radius-pill); }
.db-big { font-size: 26px; font-weight: 800; color: var(--color-green); }
.db-card__actions { display: flex; gap: 8px; margin-top: auto; }
.db-link { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; font-weight: 700; color: var(--color-green); text-decoration: none; }
.db-pill { font-size: 11px; font-weight: 700; padding: 3px 9px; border-radius: var(--radius-pill); }
.db-pill--green { background: var(--color-green-tint); color: var(--color-green-hover); }

.db-btn {
  flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  height: 40px; padding: 0 12px; border-radius: 10px;
  border: 1px solid var(--color-card-border); background: var(--color-card-bg);
  color: var(--color-text-primary); font-size: 13px; font-weight: 700; text-decoration: none;
}
.db-btn--dark { background: var(--color-dark-surface); border-color: var(--color-dark-surface); color: #FFFFFF; }
.db-btn--sm { flex: none; height: 32px; padding: 0 12px; background: var(--color-green); border-color: var(--color-green); color: #FFFFFF; font-size: 12px; }

/* Penagihan */
.db-meter { display: flex; gap: 3px; height: 12px; border-radius: 99px; overflow: hidden; background: var(--color-chip-bg); }
.db-meter__seg { flex-basis: 0; min-width: 0; }
.is-paid { background: var(--color-green); }
.is-partial { background: var(--color-orange-icon); }
.is-unpaid { background: var(--color-red); }
.db-counts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; font-size: 12px; color: var(--color-text-secondary); }
.db-counts div { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.db-counts b { font-size: 18px; color: var(--color-text-primary); }
.dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }

/* Tren */
.db-bars { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 10px; align-items: end; height: 170px; }
.db-bars__col { display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 6px; height: 100%; }
.db-bars__bar { width: 100%; max-width: 40px; border-radius: 8px 8px 3px 3px; background: #CDEFE2; }
.db-bars__col.is-current .db-bars__bar { background: var(--color-green); }
.db-bars__val { font-size: 11px; font-weight: 700; color: var(--color-text-tertiary); }
.db-bars__label { font-size: 12px; color: var(--color-text-secondary); }

/* ISP */
.db-facts { display: flex; flex-direction: column; gap: 8px; margin: 0; font-size: 13px; }
.db-facts div { display: flex; justify-content: space-between; gap: 12px; }
.db-facts dt { color: var(--color-text-secondary); }
.db-facts dd { margin: 0; font-weight: 700; color: var(--color-text-primary); }
.db-facts .is-total { border-top: 1px solid var(--color-divider); padding-top: 8px; }
.db-facts .is-total dt, .db-facts .is-total dd { color: var(--color-text-primary); font-weight: 800; }
.db-grand {
  display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;
  padding: 12px 14px; border-radius: 12px; background: var(--color-red-tint); color: var(--color-red);
  font-size: 12px; font-weight: 700;
}
.db-grand b { font-size: 18px; }

/* Perlu ditagih */
.db-dues { list-style: none; margin: 0; padding: 0; }
.db-due {
  display: grid; grid-template-columns: 36px minmax(0, 1fr) auto auto auto; align-items: center; gap: 12px;
  padding: 10px 20px; border-top: 1px solid var(--color-divider);
}
.db-avatar {
  width: 36px; height: 36px; border-radius: 10px; background: var(--color-chip-bg); color: var(--color-text-tertiary);
  font-size: 12px; font-weight: 700; display: flex; align-items: center; justify-content: center;
}
.db-due__info { display: flex; flex-direction: column; min-width: 0; }
.db-due__name { font-weight: 600; font-size: 14px; color: var(--color-text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.db-due__sub { font-size: 12px; color: var(--color-text-secondary); }
.db-due__amt { font-weight: 800; color: var(--color-red); font-size: 14px; text-align: right; min-width: 92px; }
.db-due__acts { display: flex; gap: 6px; align-items: center; }
.db-icon-btn {
  width: 32px; height: 32px; border-radius: 8px; border: 1px solid var(--color-card-border);
  display: flex; align-items: center; justify-content: center; color: #128C4B;
}
.db-more {
  margin: 6px 20px 8px; height: 36px; border-radius: 10px; background: var(--color-surface);
  color: var(--color-text-primary); font-size: 13px; font-weight: 700; padding: 0;
}

/* Aktivitas */
.db-acts { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.db-acts li { display: flex; align-items: center; gap: 10px; padding: 9px 0; border-bottom: 1px solid var(--color-divider); }
.db-acts li:last-child { border-bottom: 0; }
.db-acts__icon {
  width: 30px; height: 30px; border-radius: 50%; background: var(--color-green-tint); color: var(--color-green);
  display: flex; align-items: center; justify-content: center; flex-shrink: 0;
}
.db-acts__text { flex: 1; min-width: 0; display: flex; flex-direction: column; font-size: 13px; }
.db-acts__text b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.db-acts__amt { font-weight: 800; color: var(--color-green); font-size: 13px; }

@media (max-width: 1200px) {
  .db-row { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .db-card--trend { grid-column: 1 / -1; order: 3; }
  .db-bars { height: 140px; }
}

@media (max-width: 900px) {
  .db-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .db-row, .db-row--2 { grid-template-columns: minmax(0, 1fr); }
}

@media (max-width: 600px) {
  .db-head__hello { font-size: 19px; }
  .db-quick { width: 100%; }
  .db-quick__btn { flex: 1 1 auto; justify-content: center; }
  .db-quick__btn--primary { flex-basis: 100%; }
  .db-kpis { gap: 8px; }
  .db-kpi { padding: 12px 14px; }
  .db-kpi__value { font-size: 17px; }
  .db-due { grid-template-columns: 36px minmax(0, 1fr) auto; row-gap: 6px; padding: 10px 16px; }
  .db-due__badge { display: none; }
  .db-due__acts { grid-column: 2 / -1; justify-content: flex-end; }
  .db-pad { padding: 16px 16px 8px; }
  .db-counts b { font-size: 16px; }
}

.dashboard-page { padding: 0; }

.calc-total-card {
  background: var(--color-dark-surface);
  color: var(--color-dark-surface-text);
  border-radius: var(--radius-card);
  padding: 16px;
  margin-bottom: 16px;
}

.calc-total-card__header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12px;
  opacity: 0.8;
}

.calc-total-card__amount {
  font-size: 24px;
  font-weight: 800;
  margin: 8px 0;
}

.calc-total-card__sub { font-size: 11px; opacity: 0.7; }

.calc-action-bar {
  display: flex;
  gap: 12px;
  margin-bottom: 16px;
}

.btn-text-sm {
  background: none;
  border: 1px solid var(--color-card-border);
  padding: 6px 12px;
  border-radius: var(--radius-pill);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 6px;
}

.btn-text-sm--red { color: var(--color-red); border-color: var(--color-red-tint); }

.calc-section { margin-bottom: 20px; }
.calc-section__title {
  font-size: 13px;
  font-weight: 700;
  color: var(--color-text-secondary);
  margin-bottom: 10px;
}

.calc-item-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  border-radius: var(--radius-card);
  border: 1px solid var(--color-card-border);
  cursor: pointer;
  margin-bottom: 6px;
  transition: background 0.2s;
}

.calc-item-row.is-selected { background: #f0fdf4; border-color: #bbf7d0; }

.calc-item-row__info { flex: 1; min-width: 0; }
.calc-item-row__name { font-size: 13px; font-weight: 600; }
.calc-item-row__sub { font-size: 11px; color: var(--color-text-secondary); }
.calc-item-row__amount { font-size: 13px; font-weight: 700; }
.calc-item-row__amount--red { color: var(--color-red); }

.empty-section-hint {
  font-size: 12px;
  color: var(--color-text-tertiary);
  font-style: italic;
  padding: 8px;
}

.calc-footer-note {
  display: flex;
  gap: 8px;
  font-size: 11px;
  color: var(--color-text-secondary);
  background: var(--color-chip-bg);
  padding: 10px;
  border-radius: var(--radius-card);
  line-height: 1.4;
}

.calc-footer-actions {
  margin-top: 24px;
  padding-top: 20px;
  border-top: 1px solid var(--color-divider);
}

.btn-primary-action {
  width: 100%;
  padding: 14px;
  background: var(--color-green);
  color: white;
  border: none;
  border-radius: var(--radius-card);
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  cursor: pointer;
  transition: all 0.2s ease;
}

.btn-primary-action:hover:not(:disabled) {
  background: #059669; /* var(--color-green-dark) approximation */
  transform: translateY(-2px);
}

.btn-primary-action:disabled {
  background: var(--color-text-tertiary);
  cursor: not-allowed;
}

/* Modal Konfirmasi */
.modal-overlay {
  position: fixed;
  top: 0; left: 0; right: 0; bottom: 0;
  background: rgba(0,0,0,0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  padding: 20px;
}

.modal-dialog {
  background: var(--color-card-bg);
  border-radius: var(--radius-card-lg);
  padding: 24px;
  width: 100%;
  max-width: 400px;
  box-shadow: var(--shadow-modal);
}

.modal-header h3 { font-size: 16px; font-weight: 800; color: var(--color-text-primary); }

.confirm-total-box {
  margin: 16px 0;
  padding: 16px;
  background: #f0fdf4;
  border: 1px solid #bbf7d0;
  color: #166534;
  font-size: 22px;
  font-weight: 800;
  text-align: center;
  border-radius: var(--radius-card);
}

.confirm-note { font-size: 13px; color: var(--color-text-secondary); line-height: 1.5; }

.modal-footer {
  margin-top: 24px;
  display: flex;
  gap: 12px;
}

.btn-secondary {
  flex: 1; padding: 12px; background: var(--color-bg);
  border: 1px solid var(--color-card-border);
  border-radius: var(--radius-card); font-weight: 600; cursor: pointer;
}

.btn-primary {
  flex: 1; padding: 12px; background: var(--color-green);
  color: white; border: none; border-radius: var(--radius-card);
  font-weight: 600; cursor: pointer;
}

/* --- States (Loading & Empty) --- */
.loading-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 100px;
  gap: 16px;
  color: var(--color-text-secondary);
}

.spinner {
  width: 40px; height: 40px;
  border: 4px solid var(--color-card-border);
  border-top-color: var(--color-green);
  border-radius: 50%;
  animation: spin 1s linear infinite;
}

@keyframes spin { to { transform: rotate(360deg); } }

.empty-box { text-align: center; padding: 40px; color: var(--color-text-secondary); }
.empty-box span { font-size: 40px; display: block; margin-bottom: 12px; }
.empty-state-mini { padding: 20px; text-align: center; color: var(--color-text-secondary); font-size: 13px; }

/* --- Transitions --- */
.animate-fade-in { animation: fadeIn 0.5s ease-out; }

@keyframes fadeIn {
  from { opacity: 0; transform: translateY(10px); }
  to { opacity: 1; transform: translateY(0); }
}

/* --- Responsive --- */
/* --- Kalkulator Modal Styles --- */
.isp-calc-content {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.calc-total-card {
  background: #fef2f2;
  border: 1px solid #fecaca;
  border-radius: var(--radius-card);
  padding: 16px;
}

.calc-total-card__header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.calc-total-card__label {
  font-size: 12px;
  font-weight: 700;
  color: #991b1b;
}

.calc-total-card__badge {
  font-size: 11px;
  font-weight: 700;
  background: #fca5a5;
  color: #7f1d1d;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
}

.calc-total-card__amount {
  font-size: 24px;
  font-weight: 800;
  color: #991b1b;
  margin-top: 6px;
}

.calc-total-card__sub {
  font-size: 11px;
  color: #b91c1c;
  margin-top: 4px;
}

.calc-action-bar {
  display: flex;
  gap: 12px;
  justify-content: flex-end;
}

.btn-text-sm {
  background: none;
  border: none;
  color: var(--color-text-secondary);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border-radius: 6px;
  transition: background 0.2s ease;
}

.btn-text-sm:hover {
  background: var(--color-chip-bg);
  color: var(--color-text-primary);
}

.btn-text-sm--red {
  color: var(--color-red);
}

.btn-text-sm--red:hover {
  background: #fee2e2;
}

.calc-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.calc-section__title {
  font-size: 13px;
  font-weight: 700;
  color: var(--color-text-primary);
}

.calc-item-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.calc-item-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  background: var(--color-card-bg);
  border: 1px solid var(--color-card-border);
  border-radius: 8px;
  cursor: pointer;
  transition: all 0.2s ease;
}

.calc-item-row input[type="checkbox"] {
  width: 18px;
  height: 18px;
  flex-shrink: 0;
  cursor: pointer;
  accent-color: var(--color-green);
}

.calc-item-row:hover {
  border-color: var(--color-green);
}

.calc-item-row.is-selected {
  background: var(--color-green-tint, #f0fdf4);
  border-color: var(--color-green, #16a34a);
}

.calc-item-row__info {
  flex: 1;
  min-width: 0;
}

.calc-item-row__name {
  font-size: 13px;
  font-weight: 700;
  color: var(--color-text-primary);
}

.calc-item-row__sub {
  font-size: 11px;
  color: var(--color-text-secondary);
  margin-top: 2px;
}

.calc-item-row__amount {
  font-size: 13px;
  font-weight: 800;
  color: var(--color-text-primary);
  text-align: right;
  flex-shrink: 0;
}

.calc-item-row__amount--red {
  color: var(--color-red);
}

.empty-section-hint {
  font-size: 12px;
  color: var(--color-text-secondary);
  font-style: italic;
  padding: 8px 12px;
  background: var(--color-chip-bg);
  border-radius: 8px;
}

.calc-footer-note {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 11px;
  color: var(--color-text-secondary);
  background: var(--color-chip-bg);
  padding: 10px 12px;
  border-radius: 8px;
  margin-top: 4px;
}

.calc-footer-note svg {
  flex-shrink: 0;
  margin-top: 1px;
}</style>
