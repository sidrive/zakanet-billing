<script setup>
import { ref, computed, onMounted, onBeforeUnmount, nextTick } from "vue"
import { useRoute } from "vue-router"
import { PhMagnifyingGlass, PhX, PhWallet, PhCheckCircle, PhArrowLeft, PhInfo } from "@phosphor-icons/vue"
import { getCustomers } from "../services/customerService"
import { getBillingStatusMap } from "../services/customerReportService"
import { digitsOnly } from "../utils/mask"
import { getOpenInvoices, createPayment, ensureInvoiceThisMonth, applyAutoSubscribe } from "../services/paymentService"
import { doc, updateDoc, getDoc } from "firebase/firestore"
import { db } from "../firebase"
import { currentMonth, formatMonthId } from "../utils/date"
import { allocatePayment, totalOutstanding } from "../utils/paymentAllocation"
import SheetModal from "@/components/SheetModal.vue"
import StatusBadge from "@/components/StatusBadge.vue"
import { useToast } from "@/composables/useToast"

const { showToast } = useToast()

const rp = (n) => "Rp " + Number(n || 0).toLocaleString("id-ID")

// ── Daftar pelanggan ──────────────────────────────────────────────
const customers = ref([])
const customersLoading = ref(true)
const searchQuery = ref("")
const searchInput = ref(null)

// Status tagihan per pelanggan (tunggakan + status bulan ini) untuk daftar.
// Gagal dimuat tidak menghalangi pembayaran — daftar tetap tampil tanpa status.
const billingMap = ref(new Map())
const EMPTY_BILLING = { debt: 0, openCount: 0, currentStatus: null }
const billingOf = (c) => billingMap.value.get(c?.id) || EMPTY_BILLING

async function loadBilling() {
  try {
    billingMap.value = await getBillingStatusMap()
  } catch (err) {
    console.error("Gagal memuat status tagihan:", err)
  }
}

async function loadCustomers() {
  customersLoading.value = true
  try {
    const [list] = await Promise.all([getCustomers(), loadBilling()])
    customers.value = list
  } finally {
    customersLoading.value = false
  }
}
// Dibuka dari halaman lain dengan ?customer=<id> → langsung pilih pelanggan itu.
const route = useRoute()
loadCustomers().then(() => {
  const id = route.query.customer
  const c = id && customers.value.find(x => x.id === id)
  if (c) selectCustomer(c)
})

const LIST_LIMIT = 50

// Filter status: semua | belum lunas (ada tunggakan) | lunas
const listFilter = ref("all")
const isUnpaid = (c) => c.is_active !== false && billingOf(c).debt > 0
const isPaidUp = (c) => c.is_active !== false && billingOf(c).debt <= 0 && billingOf(c).currentStatus === "paid"

const filterCounts = computed(() => ({
  all: customers.value.length,
  unpaid: customers.value.filter(isUnpaid).length,
  paid: customers.value.filter(isPaidUp).length
}))

const matchedCustomers = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  const qDigits = digitsOnly(q)
  const byFilter = listFilter.value === "unpaid" ? isUnpaid : listFilter.value === "paid" ? isPaidUp : () => true
  const list = customers.value.filter(c =>
    byFilter(c) && (!q ||
      c.name?.toLowerCase().includes(q) ||
      String(c.phone || "").includes(q) ||
      c.id.toString().includes(q) ||
      (qDigits.length >= 4 && digitsOnly(c.nik).includes(qDigits)))
  )
  return q ? list : list.sort((a, b) => (a.name || "").localeCompare(b.name || ""))
})

const filteredCustomers = computed(() => matchedCustomers.value.slice(0, LIST_LIMIT))
const totalMatches = computed(() => matchedCustomers.value.length)

// Tekan "/" di mana saja untuk langsung ke kolom pencarian pelanggan.
function onKeydown(e) {
  if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return
  const tag = (e.target?.tagName || "").toLowerCase()
  if (tag === "input" || tag === "textarea" || tag === "select" || e.target?.isContentEditable) return
  e.preventDefault()
  if (selectedCustomer.value && window.matchMedia("(max-width: 1024px)").matches) clearSelectedCustomer()
  nextTick(() => searchInput.value?.focus())
}

function onSearchEnter() {
  if (filteredCustomers.value.length) selectCustomer(filteredCustomers.value[0])
}

onMounted(() => window.addEventListener("keydown", onKeydown))
onBeforeUnmount(() => window.removeEventListener("keydown", onKeydown))

// ── Pelanggan terpilih ────────────────────────────────────────────
const selectedCustomer = ref(null)
const unpaidInvoices = ref([])
const loading = ref(false)
const saldoAwal = ref(0)
const saldoDipakai = ref(0)
const alreadyPaidThisMonth = ref(false)
const lastResult = ref(null)

async function selectCustomer(c) {
  if (loading.value) return
  loading.value = true
  lastResult.value = null

  selectedCustomer.value = c
  payAmount.value = 0
  discountValue.value = 0
  saldoAmount.value = 0
  unpaidInvoices.value = []

  saldoAwal.value = c.balance || 0
  saldoDipakai.value = 0

  try {
    // 0️⃣ Ambil data terbaru dulu: halaman tidak lagi di-reload setelah
    // transaksi, jadi objek dari daftar bisa saja basi (saldo lama). Saldo
    // basi tidak boleh masuk ke applyAutoSubscribe karena fungsi itu
    // menimpa field balance.
    const snap = await getDoc(doc(db, "customers", c.id))
    c = { id: snap.id, ...snap.data() }
    selectedCustomer.value = c
    saldoAwal.value = c.balance || 0

    // 1️⃣ Pastikan invoice bulan ini ADA
    await ensureInvoiceThisMonth(c)

    // 2️⃣ Ambil invoice terbuka (TERMASUK bulan ini)
    const openInvoices = await getOpenInvoices(c.id)

    // 3️⃣ Auto subscribe PAKAI invoice ini
    await applyAutoSubscribe(c, openInvoices)

    await refreshSelectedCustomer()

    saldoDipakai.value = (saldoAwal.value || 0) - (selectedCustomer.value.balance || 0)

    // 4️⃣ Ambil ulang invoice SETELAH auto subscribe
    unpaidInvoices.value = await getOpenInvoices(c.id)

    // 5️⃣ Status bulan ini
    alreadyPaidThisMonth.value = unpaidInvoices.value.every(inv => inv.month !== currentMonth())
  } catch (err) {
    console.error("Gagal memuat data pelanggan:", err)
    showToast("Gagal memuat data pelanggan")
    selectedCustomer.value = null
  } finally {
    loading.value = false
  }
}

function clearSelectedCustomer() {
  selectedCustomer.value = null
  lastResult.value = null
  unpaidInvoices.value = []
  payAmount.value = 0
  discountValue.value = 0
  saldoAmount.value = 0
}

async function refreshSelectedCustomer() {
  const snap = await getDoc(doc(db, "customers", selectedCustomer.value.id))
  selectedCustomer.value = { id: snap.id, ...snap.data() }
}

// Muat ulang tagihan & saldo setelah transaksi tanpa menjalankan ulang
// auto-subscribe, supaya kartu pelanggan langsung menampilkan angka terbaru.
async function refreshAfterTransaction() {
  try {
    await refreshSelectedCustomer()
    unpaidInvoices.value = await getOpenInvoices(selectedCustomer.value.id)
  } catch (err) {
    // Transaksi sudah tersimpan; gagal refresh cukup dicatat, bukan dianggap gagal bayar.
    console.error("Gagal memuat ulang data pelanggan:", err)
  }
  payAmount.value = 0
  discountValue.value = 0
  saldoAmount.value = 0
}

const outstanding = computed(() => totalOutstanding(unpaidInvoices.value))
const currentBalance = computed(() => selectedCustomer.value?.balance || 0)

// ── Input nominal ─────────────────────────────────────────────────
const payAmount = ref(0)
const discountType = ref("nominal")
const discountValue = ref(0)
const saldoAmount = ref(0)

// Input nominal ditampilkan dengan pemisah ribuan, disimpan sebagai angka.
function moneyModel(source) {
  return computed({
    get: () => (source.value ? Number(source.value).toLocaleString("id-ID") : ""),
    set: (v) => { source.value = Number(String(v).replace(/\D/g, "")) || 0 }
  })
}
const payAmountText = moneyModel(payAmount)
const saldoAmountText = moneyModel(saldoAmount)

const discountAmount = computed(() => {
  const val = Number(discountValue.value || 0)
  if (val <= 0) return 0
  if (discountType.value === "percent") {
    return Math.round(outstanding.value * val / 100)
  }
  return val
})

// Nominal cepat: kumulatif sisa tagihan per bulan (bulan terlama dulu),
// sudah dikurangi diskon, plus "Lunasi semua".
const quickAmounts = computed(() => {
  const list = unpaidInvoices.value
  if (!list.length) return []
  const chips = []
  let cumulative = 0
  list.slice(0, 3).forEach((inv, i) => {
    cumulative += inv.amount - (inv.paid_amount || 0)
    if (i < list.length - 1) {
      chips.push({ label: `${i + 1} bulan`, value: Math.max(cumulative - discountAmount.value, 0) })
    }
  })
  chips.push({ label: "Lunasi semua", value: Math.max(outstanding.value - discountAmount.value, 0) })
  return chips
})

const topupQuick = computed(() => {
  const price = Number(selectedCustomer.value?.custom_price || 0)
  const values = [50000, 100000, price, price * 2].filter((v, i, a) => v > 0 && a.indexOf(v) === i)
  return values.map(v => ({ label: rp(v), value: v }))
})

// ── Pratinjau alokasi (live) ──────────────────────────────────────
const allocation = computed(() =>
  allocatePayment(unpaidInvoices.value, payAmount.value, discountAmount.value, currentBalance.value)
)

const canPay = computed(() => !loading.value && payAmount.value > 0 && unpaidInvoices.value.length > 0)
const canTopup = computed(() => !loading.value && saldoAmount.value > 0)

// ── Proses ────────────────────────────────────────────────────────
const showConfirm = ref(false)
const processing = ref(false)

function openConfirm() {
  if (alreadyPaidThisMonth.value ? !canTopup.value : !canPay.value) return
  showConfirm.value = true
}

async function confirmProcess() {
  if (processing.value) return
  showConfirm.value = false
  if (alreadyPaidThisMonth.value) await addSaldoOnly()
  else await processPayment()
}

async function processPayment() {
  if (!selectedCustomer.value || !canPay.value) return
  processing.value = true

  const plan = allocatePayment(unpaidInvoices.value, payAmount.value, discountAmount.value, currentBalance.value)

  try {
    for (const item of plan.items) {
      if (item.pay <= 0) continue
      const inv = item.invoice
      if (item.status === "paid") {
        await updateDoc(doc(db, "invoices", inv.id), {
          paid_amount: inv.amount,
          status: "paid",
          paid_at: new Date()
        })
      } else {
        await updateDoc(doc(db, "invoices", inv.id), {
          paid_amount: (inv.paid_amount || 0) + item.pay,
          status: "partial"
        })
      }
    }

    // sisa uang jadi saldo HANYA jika semua invoice lunas
    if (plan.toBalance > 0) {
      await updateDoc(doc(db, "customers", selectedCustomer.value.id), {
        balance: currentBalance.value + plan.toBalance
      })
    }

    await createPayment({
      customer_id: selectedCustomer.value.id,
      name: selectedCustomer.value.name,
      amount: Number(payAmount.value),
      discount_type: discountType.value,
      discount_value: Number(discountValue.value),
      discount_amount: discountAmount.value,
      note: "Pembayaran invoice (partial enabled)"
    })

    lastResult.value = {
      type: "payment",
      name: selectedCustomer.value.name,
      amount: Number(payAmount.value),
      discount: discountAmount.value,
      items: plan.items.filter(i => i.pay > 0).map(i => ({ month: i.invoice.month, pay: i.pay, status: i.status })),
      leftDebt: plan.leftDebt,
      finalBalance: plan.finalBalance
    }
    showToast("Pembayaran berhasil diproses")
    await refreshAfterTransaction()
    loadCustomers()
  } catch (err) {
    console.error("Gagal memproses pembayaran:", err)
    showToast("Gagal memproses pembayaran: " + (err.message || err))
  } finally {
    processing.value = false
  }
}

async function addSaldoOnly() {
  if (!selectedCustomer.value || !canTopup.value) return
  processing.value = true

  try {
    const amount = Number(saldoAmount.value)
    await updateDoc(doc(db, "customers", selectedCustomer.value.id), {
      balance: currentBalance.value + amount
    })

    await createPayment({
      customer_id: selectedCustomer.value.id,
      amount,
      discount_type: null,
      discount_value: 0,
      discount_amount: 0,
      note: "Top up saldo"
    })

    lastResult.value = {
      type: "topup",
      name: selectedCustomer.value.name,
      amount,
      finalBalance: currentBalance.value + amount
    }
    showToast("Saldo berhasil ditambahkan")
    await refreshAfterTransaction()
    loadCustomers()
  } catch (err) {
    console.error("Gagal menambah saldo:", err)
    showToast("Gagal menambah saldo: " + (err.message || err))
  } finally {
    processing.value = false
  }
}

function startNew() {
  clearSelectedCustomer()
  searchQuery.value = ""
  nextTick(() => searchInput.value?.focus())
}

function initials(name = "") {
  return name.split(" ").filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase() || "?"
}

const confirmAmount = computed(() => alreadyPaidThisMonth.value ? saldoAmount.value : payAmount.value)
</script>

<template>
  <div class="pay" :class="{ 'pay--selected': selectedCustomer }">

    <!-- ── Kolom 1: pilih pelanggan ── -->
    <section class="pay-picker card-surface" aria-label="Pilih pelanggan">
      <label class="pay-search">
        <PhMagnifyingGlass size="16" class="pay-search__icon" />
        <input
          ref="searchInput"
          v-model="searchQuery"
          type="search"
          placeholder="Cari nama, no HP, atau NIK…"
          aria-label="Cari pelanggan"
          class="pay-search__input"
          @keydown.enter.prevent="onSearchEnter"
        />
        <button v-if="searchQuery" type="button" class="pay-search__clear" aria-label="Hapus pencarian" @click="searchQuery = ''">
          <PhX size="12" weight="bold" />
        </button>
      </label>

      <div class="pay-filter" role="tablist" aria-label="Filter status tagihan">
        <button
          v-for="f in [{ key: 'all', label: 'Semua' }, { key: 'unpaid', label: 'Belum lunas' }, { key: 'paid', label: 'Lunas' }]"
          :key="f.key"
          type="button"
          role="tab"
          :aria-selected="listFilter === f.key"
          class="pay-filter__chip"
          :class="{ 'is-on': listFilter === f.key }"
          @click="listFilter = f.key"
        >{{ f.label }} <span class="num">{{ filterCounts[f.key] }}</span></button>
      </div>

      <div class="pay-picker__meta">
        <span v-if="customersLoading">Memuat pelanggan…</span>
        <span v-else-if="searchQuery">Hasil · {{ totalMatches }}</span>
        <span v-else>{{ listFilter === 'unpaid' ? 'Belum lunas' : listFilter === 'paid' ? 'Lunas' : 'Semua pelanggan' }} · {{ totalMatches }}</span>
      </div>

      <div class="pay-picker__list">
        <p v-if="!customersLoading && !filteredCustomers.length" class="pay-empty">Tidak ada pelanggan yang cocok</p>
        <button
          v-for="c in filteredCustomers"
          :key="c.id"
          type="button"
          class="cust-row"
          :class="{ 'cust-row--active': selectedCustomer?.id === c.id }"
          @click="selectCustomer(c)"
        >
          <span class="cust-row__avatar">{{ initials(c.name) }}</span>
          <span class="cust-row__text">
            <span class="cust-row__name">{{ c.name }}</span>
            <span class="cust-row__sub">{{ c.product_name || 'Tanpa paket' }}</span>
          </span>
          <span class="cust-row__end">
            <StatusBadge v-if="c.is_active === false" variant="inactive" />
            <template v-else-if="billingOf(c).debt > 0">
              <span class="cust-row__debt num">{{ rp(billingOf(c).debt) }}</span>
              <span class="cust-row__state is-red">{{ billingOf(c).openCount > 1 ? `Nunggak ${billingOf(c).openCount} bln` : billingOf(c).currentStatus === 'partial' ? 'Bayar sebagian' : 'Belum lunas' }}</span>
            </template>
            <span v-else-if="billingOf(c).currentStatus === 'paid'" class="cust-row__state is-green">Lunas</span>
            <span v-else class="cust-row__state">Belum terbit</span>
            <span v-if="c.is_active !== false && c.balance > 0" class="cust-row__balance num">Saldo {{ rp(c.balance) }}</span>
          </span>
        </button>
        <p v-if="totalMatches > LIST_LIMIT" class="pay-picker__more">
          {{ totalMatches - LIST_LIMIT }} lainnya — persempit pencarian
        </p>
      </div>

      <p class="pay-picker__tip">Tekan <kbd>/</kbd> untuk mencari, <kbd>Enter</kbd> memilih hasil teratas.</p>
    </section>

    <!-- ── Kolom 2: detail & input ── -->
    <section class="pay-main">
      <div v-if="!selectedCustomer" class="pay-placeholder card-surface">
        <PhWallet size="28" weight="duotone" />
        <p class="pay-placeholder__title">Pilih pelanggan untuk mulai</p>
        <p class="pay-placeholder__text">Tunggakan, saldo, dan alokasi pembayaran akan tampil di sini.</p>
      </div>

      <template v-else>
        <button type="button" class="pay-back" @click="clearSelectedCustomer">
          <PhArrowLeft size="14" weight="bold" /> Ganti pelanggan
        </button>

        <div class="cust-card card-surface">
          <span class="cust-card__avatar">{{ initials(selectedCustomer.name) }}</span>
          <div class="cust-card__info">
            <div class="cust-card__name">{{ selectedCustomer.name }}</div>
            <div class="cust-card__sub">
              {{ selectedCustomer.product_name || 'Tanpa paket' }}
              <template v-if="selectedCustomer.custom_price"> · {{ rp(selectedCustomer.custom_price) }}/bln</template>
              <template v-if="selectedCustomer.address"> · {{ selectedCustomer.address }}</template>
            </div>
          </div>
          <div class="cust-card__stats">
            <div>
              <div class="stat-label">Tunggakan</div>
              <div class="stat-value num" :class="{ 'text-red': outstanding > 0 }">
                <template v-if="loading">…</template>
                <template v-else>{{ rp(outstanding) }}</template>
              </div>
              <div v-if="!loading && unpaidInvoices.length" class="stat-hint">{{ unpaidInvoices.length }} bulan</div>
            </div>
            <div>
              <div class="stat-label">Saldo</div>
              <div class="stat-value num">{{ loading ? '…' : rp(currentBalance) }}</div>
            </div>
          </div>
        </div>

        <div v-if="loading" class="pay-loading card-surface">
          <div class="spinner"></div>
          <p>Menyiapkan tagihan…</p>
        </div>

        <template v-else-if="!lastResult">
          <div v-if="saldoDipakai > 0" class="banner banner--info">
            <PhInfo size="16" weight="bold" />
            <span>Saldo {{ rp(saldoDipakai) }} otomatis dipakai untuk tagihan terbuka.</span>
          </div>

          <!-- Bayar tagihan -->
          <div v-if="!alreadyPaidThisMonth" class="form-card card-surface">
            <div class="field">
              <label class="field__label" for="pay-amount">Nominal diterima</label>
              <div class="amount-box">
                <span class="amount-box__prefix">Rp</span>
                <input
                  id="pay-amount"
                  v-model="payAmountText"
                  inputmode="numeric"
                  autocomplete="off"
                  placeholder="0"
                  class="amount-box__input num"
                  @keydown.enter.prevent="openConfirm"
                />
              </div>
              <div class="chips">
                <button
                  v-for="q in quickAmounts"
                  :key="q.label"
                  type="button"
                  class="chip"
                  :class="{ 'chip--on': payAmount === q.value && q.value > 0 }"
                  @click="payAmount = q.value"
                >
                  {{ q.label }} <span class="chip__value num">· {{ q.value.toLocaleString('id-ID') }}</span>
                </button>
              </div>
            </div>

            <div class="field">
              <span class="field__label">Promo / diskon (opsional)</span>
              <div class="discount-row">
                <div class="seg" role="group" aria-label="Jenis diskon">
                  <button type="button" :class="{ 'seg--on': discountType === 'nominal' }" @click="discountType = 'nominal'">Rp</button>
                  <button type="button" :class="{ 'seg--on': discountType === 'percent' }" @click="discountType = 'percent'">%</button>
                </div>
                <input
                  v-model.number="discountValue"
                  type="number"
                  min="0"
                  placeholder="0"
                  aria-label="Nilai diskon"
                  class="discount-input num"
                />
              </div>
              <p v-if="discountAmount > 0" class="field__hint">
                Diskon {{ rp(discountAmount) }}<template v-if="discountType === 'percent'"> ({{ discountValue }}% dari tunggakan)</template>
              </p>
            </div>
          </div>

          <!-- Top up saldo -->
          <div v-else class="form-card card-surface">
            <div class="banner banner--ok">
              <PhCheckCircle size="16" weight="fill" />
              <span>Tagihan bulan ini sudah lunas. Pembayaran tambahan disimpan sebagai saldo untuk periode berikutnya.</span>
            </div>
            <div class="field">
              <label class="field__label" for="topup-amount">Tambah saldo (top up)</label>
              <div class="amount-box">
                <span class="amount-box__prefix">Rp</span>
                <input
                  id="topup-amount"
                  v-model="saldoAmountText"
                  inputmode="numeric"
                  autocomplete="off"
                  placeholder="0"
                  class="amount-box__input num"
                  @keydown.enter.prevent="openConfirm"
                />
              </div>
              <div class="chips">
                <button
                  v-for="q in topupQuick"
                  :key="q.value"
                  type="button"
                  class="chip"
                  :class="{ 'chip--on': saldoAmount === q.value }"
                  @click="saldoAmount = q.value"
                >{{ q.label }}</button>
              </div>
            </div>
          </div>
        </template>
      </template>
    </section>

    <!-- ── Kolom 3: ringkasan ── -->
    <aside v-if="selectedCustomer && !loading" class="pay-summary card-surface" aria-label="Ringkasan transaksi">
      <!-- Hasil setelah berhasil -->
      <template v-if="lastResult">
        <div class="done">
          <span class="done__icon"><PhCheckCircle size="28" weight="fill" /></span>
          <div class="done__title">{{ lastResult.type === 'topup' ? 'Saldo ditambahkan' : 'Pembayaran tercatat' }}</div>
          <div class="done__sub">{{ lastResult.name }} · {{ rp(lastResult.amount) }}</div>
        </div>
        <div v-if="lastResult.items?.length" class="alloc">
          <div v-for="i in lastResult.items" :key="i.month" class="alloc__row">
            <span class="alloc__month">{{ formatMonthId(i.month) }}</span>
            <span class="alloc__pay num">{{ rp(i.pay) }}</span>
            <StatusBadge :variant="i.status" />
          </div>
        </div>
        <div class="totals num">
          <div v-if="lastResult.discount" class="totals__row"><span>Diskon</span><span>− {{ rp(lastResult.discount) }}</span></div>
          <div v-if="lastResult.type === 'payment'" class="totals__row"><span>Sisa tunggakan</span><span :class="{ 'text-red': lastResult.leftDebt > 0 }">{{ rp(lastResult.leftDebt) }}</span></div>
          <div class="totals__row"><span>Saldo akhir</span><span class="text-green">{{ rp(lastResult.finalBalance) }}</span></div>
        </div>
        <button type="button" class="btn-primary-lg" @click="startNew">Transaksi baru</button>
        <button type="button" class="btn-ghost" @click="selectCustomer(selectedCustomer)">Lihat pelanggan ini lagi</button>
      </template>

      <!-- Ringkasan top up -->
      <template v-else-if="alreadyPaidThisMonth">
        <h3 class="pay-summary__title">Ringkasan</h3>
        <div class="totals num">
          <div class="totals__row"><span>Saldo sekarang</span><span>{{ rp(currentBalance) }}</span></div>
          <div class="totals__row"><span>Top up</span><span>{{ rp(saldoAmount) }}</span></div>
          <div class="totals__row totals__row--strong"><span>Saldo akhir</span><span class="text-green">{{ rp(currentBalance + saldoAmount) }}</span></div>
        </div>
        <button type="button" class="btn-primary-lg" :disabled="!canTopup || processing" @click="openConfirm">
          {{ processing ? 'Memproses…' : `Konfirmasi top up ${rp(saldoAmount)}` }}
        </button>
      </template>

      <!-- Ringkasan pembayaran (live) -->
      <template v-else>
        <h3 class="pay-summary__title">Ringkasan</h3>
        <p class="pay-summary__note">Pembayaran otomatis melunasi bulan paling lama lebih dulu.</p>
        <div class="alloc">
          <div v-for="i in allocation.items" :key="i.invoice.id" class="alloc__row">
            <span class="alloc__month">{{ formatMonthId(i.invoice.month) }}</span>
            <span class="alloc__pay num">{{ i.pay > 0 ? rp(i.pay) : '–' }}</span>
            <StatusBadge :variant="i.status" />
          </div>
        </div>
        <div class="totals num">
          <div class="totals__row"><span>Diterima</span><span>{{ rp(payAmount) }}</span></div>
          <div class="totals__row"><span>Diskon</span><span>{{ discountAmount ? '− ' + rp(discountAmount) : '–' }}</span></div>
          <div class="totals__row"><span>Sisa tunggakan</span><span :class="{ 'text-red': allocation.leftDebt > 0 }">{{ rp(allocation.leftDebt) }}</span></div>
          <div class="totals__row totals__row--strong"><span>Saldo akhir</span><span class="text-green">{{ rp(allocation.finalBalance) }}</span></div>
        </div>
        <button type="button" class="btn-primary-lg" :disabled="!canPay || processing" @click="openConfirm">
          {{ processing ? 'Memproses…' : `Konfirmasi ${rp(payAmount)}` }}
        </button>
      </template>
    </aside>

    <SheetModal v-model="showConfirm" title="Konfirmasi" subtitle="Periksa kembali sebelum diproses">
      <div class="confirm-icon"><PhWallet size="22" weight="fill" /></div>
      <div class="confirm-box num">
        <div class="confirm-box__row"><span>Pelanggan</span><span class="text-bold">{{ selectedCustomer?.name }}</span></div>
        <div class="confirm-box__row">
          <span>{{ alreadyPaidThisMonth ? 'Top up saldo' : 'Uang diterima' }}</span>
          <span class="text-bold text-green">{{ rp(confirmAmount) }}</span>
        </div>
        <template v-if="!alreadyPaidThisMonth">
          <div v-if="discountAmount" class="confirm-box__row"><span>Diskon</span><span>− {{ rp(discountAmount) }}</span></div>
          <div v-for="i in allocation.items.filter(x => x.pay > 0)" :key="i.invoice.id" class="confirm-box__row">
            <span>{{ formatMonthId(i.invoice.month) }}</span>
            <span>{{ i.status === 'paid' ? 'Lunas' : 'Cicil ' + rp(i.pay) }}</span>
          </div>
          <div class="confirm-box__row"><span>Saldo akhir</span><span>{{ rp(allocation.finalBalance) }}</span></div>
        </template>
      </div>
      <div class="confirm-actions">
        <button type="button" class="btn-cancel" @click="showConfirm = false">Batal</button>
        <button type="button" class="btn-confirm" @click="confirmProcess">Ya, proses</button>
      </div>
    </SheetModal>
  </div>
</template>

<style scoped>
.num { font-variant-numeric: tabular-nums; }
.text-red { color: var(--color-red); }
.text-green { color: var(--color-green); }
.text-bold { font-weight: 700; }

.pay {
  display: grid;
  grid-template-columns: minmax(240px, 300px) minmax(0, 1fr) minmax(280px, 360px);
  gap: 20px;
  align-items: start;
  max-width: 1320px;
}

.card-surface {
  background: var(--color-card-bg);
  border: 1px solid var(--color-card-border);
  border-radius: var(--radius-card-lg);
  box-shadow: var(--shadow-card);
}

/* ── Picker ── */
.pay-picker {
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  position: sticky;
  top: 0;
  max-height: calc(100vh - 140px);
}

.pay-search {
  position: relative;
  display: flex;
  align-items: center;
}

.pay-search__icon {
  position: absolute;
  left: 12px;
  color: var(--color-text-secondary);
  pointer-events: none;
}

.pay-search__input {
  height: 44px;
  padding: 0 36px;
  border-radius: 12px;
  border: 1.5px solid var(--color-card-border);
  font-size: 14px;
  font-family: inherit;
  background: var(--color-surface);
}

.pay-search__input:focus { border-color: var(--color-green); background: #FFFFFF; }

.pay-search__clear {
  position: absolute;
  right: 10px;
  width: 22px;
  height: 22px;
  padding: 0;
  border-radius: 50%;
  background: var(--color-chip-bg);
  color: var(--color-text-tertiary);
  display: flex;
  align-items: center;
  justify-content: center;
}

.pay-picker__meta {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: .06em;
  text-transform: uppercase;
  color: var(--color-text-quaternary);
  padding: 0 4px;
}

.pay-picker__list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  overflow-y: auto;
  min-height: 120px;
  margin: 0 -4px;
  padding: 0 4px;
}

.pay-picker__more { font-size: 12px; color: var(--color-text-secondary); text-align: center; padding: 8px 0; }

.pay-picker__tip {
  font-size: 12px;
  color: var(--color-text-quaternary);
  border-top: 1px solid var(--color-divider);
  padding-top: 10px;
}

.pay-picker__tip kbd {
  font-family: inherit;
  font-size: 11px;
  font-weight: 700;
  border: 1px solid var(--color-card-border);
  border-radius: 5px;
  padding: 0 5px;
  background: var(--color-surface);
}

.cust-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 10px;
  border-radius: 12px;
  background: transparent;
  text-align: left;
  font-weight: 500;
  color: var(--color-text-primary);
  min-height: 52px;
}

.cust-row:hover { background: var(--color-surface); }

.cust-row--active,
.cust-row--active:hover {
  background: var(--color-green-tint);
  box-shadow: inset 0 0 0 1px var(--color-green-tint-border);
}

.cust-row__avatar {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: var(--color-chip-bg);
  color: var(--color-text-tertiary);
  font-weight: 700;
  font-size: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.cust-row--active .cust-row__avatar { background: var(--color-green); color: #FFFFFF; }

.cust-row__text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.cust-row__name { font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cust-row__sub { font-size: 12px; color: var(--color-text-secondary); }
.cust-row__end { display: flex; flex-direction: column; align-items: flex-end; gap: 1px; flex-shrink: 0; }
.cust-row__debt { font-size: 13px; font-weight: 700; color: var(--color-red); white-space: nowrap; }
.cust-row__state { font-size: 11px; font-weight: 700; white-space: nowrap; color: var(--color-text-secondary); }
.cust-row__state.is-red { color: var(--color-red); }
.cust-row__state.is-green { color: var(--color-green-hover); background: var(--color-green-tint); padding: 2px 8px; border-radius: var(--radius-pill); }
.cust-row__balance { font-size: 11px; font-weight: 600; color: var(--color-green-hover); white-space: nowrap; }
.pay-filter { display: flex; gap: 6px; margin-top: 10px; overflow-x: auto; }
.pay-filter__chip {
  display: inline-flex; align-items: center; gap: 5px; height: 30px; padding: 0 11px; border-radius: var(--radius-pill);
  border: 1px solid var(--color-card-border); background: var(--color-card-bg); color: var(--color-text-tertiary);
  font-family: inherit; font-size: 12px; font-weight: 700; white-space: nowrap;
}
.pay-filter__chip .num { color: var(--color-text-secondary); font-weight: 600; }
.pay-filter__chip.is-on { background: var(--color-dark-surface); border-color: var(--color-dark-surface); color: #FFFFFF; }
.pay-filter__chip.is-on .num { color: var(--color-dark-surface-text); }

.pay-empty { text-align: center; padding: 24px 8px; color: var(--color-text-secondary); font-size: 13px; }

/* ── Main ── */
.pay-main { display: flex; flex-direction: column; gap: 16px; min-width: 0; }

.pay-placeholder {
  min-height: 320px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  text-align: center;
  padding: 32px;
  color: var(--color-text-secondary);
}

.pay-placeholder__title { font-size: 15px; font-weight: 700; color: var(--color-text-primary); margin-top: 6px; }
.pay-placeholder__text { font-size: 13px; max-width: 320px; }

.pay-back {
  display: none;
  align-self: flex-start;
  align-items: center;
  gap: 6px;
  padding: 0;
  background: none;
  color: var(--color-green);
  font-size: 13px;
}

.cust-card {
  padding: 18px 20px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 16px;
}

.cust-card__avatar {
  width: 48px;
  height: 48px;
  border-radius: 14px;
  background: var(--color-green-tint);
  color: var(--color-green);
  font-weight: 800;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.cust-card__info { flex: 1 1 200px; min-width: 0; }
.cust-card__name { font-size: 18px; font-weight: 800; }
.cust-card__sub { font-size: 13px; color: var(--color-text-secondary); }

.cust-card__stats { display: flex; gap: 24px; }
.stat-label { font-size: 12px; color: var(--color-text-secondary); }
.stat-value { font-size: 18px; font-weight: 800; }
.stat-hint { font-size: 11px; color: var(--color-text-secondary); }

.pay-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  padding: 48px 20px;
  color: var(--color-text-secondary);
  font-size: 13px;
}

.spinner {
  width: 32px;
  height: 32px;
  border: 4px solid var(--color-card-border);
  border-top-color: var(--color-green);
  border-radius: 50%;
  animation: spin 1s linear infinite;
}

@keyframes spin { to { transform: rotate(360deg); } }

@media (prefers-reduced-motion: reduce) {
  .spinner { animation-duration: 3s; }
}

.banner {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 12px;
  font-size: 13px;
  line-height: 1.45;
}

.banner svg { flex-shrink: 0; margin-top: 1px; }
.banner--ok { background: var(--color-green-tint); color: var(--color-green-hover); border: 1px solid var(--color-green-tint-border); }
.banner--info { background: #EFF6FF; color: #1E40AF; border: 1px solid #BFDBFE; }

.form-card {
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.field { display: flex; flex-direction: column; gap: 8px; }
.field__label { font-size: 13px; font-weight: 600; color: var(--color-text-tertiary); }
.field__hint { font-size: 12px; color: var(--color-green-hover); }

.amount-box {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 64px;
  padding: 0 16px;
  border: 1.5px solid var(--color-card-border);
  border-radius: 14px;
  transition: var(--transition-input);
}

.amount-box:focus-within { border-color: var(--color-green); box-shadow: 0 0 0 3px rgba(5, 150, 105, .12); }
.amount-box__prefix { font-size: 20px; font-weight: 700; color: var(--color-text-secondary); }

.amount-box__input,
.amount-box__input:focus {
  flex: 1;
  min-width: 0;
  border: 0;
  padding: 0;
  box-shadow: none;
  font-size: 30px;
  font-weight: 800;
  font-family: inherit;
  background: transparent;
}

.chips { display: flex; flex-wrap: wrap; gap: 8px; }

.chip {
  min-height: 40px;
  padding: 0 14px;
  border-radius: 10px;
  border: 1px solid var(--color-card-border);
  background: #FFFFFF;
  color: var(--color-text-primary);
  font-size: 13px;
  font-weight: 600;
}

.chip:hover { border-color: var(--color-green-tint-border); }
.chip__value { color: var(--color-text-secondary); font-weight: 500; }
.chip--on { border-color: var(--color-green); background: var(--color-green-tint); color: var(--color-green-hover); }
.chip--on .chip__value { color: var(--color-green-hover); }

.discount-row { display: flex; gap: 8px; }

.seg {
  display: flex;
  border: 1px solid var(--color-card-border);
  border-radius: 12px;
  overflow: hidden;
  flex-shrink: 0;
}

.seg button {
  height: 44px;
  padding: 0 16px;
  border-radius: 0;
  background: #FFFFFF;
  color: var(--color-text-secondary);
  font-size: 13px;
}

.seg button + button { border-left: 1px solid var(--color-card-border); }
.seg .seg--on { background: var(--color-dark-surface); color: #FFFFFF; }

.discount-input {
  flex: 1;
  min-width: 0;
  height: 44px;
  border-radius: 12px;
  font-weight: 700;
  font-family: inherit;
}

/* ── Summary ── */
.pay-summary {
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  position: sticky;
  top: 0;
}

.pay-summary__title { font-size: 16px; font-weight: 700; }
.pay-summary__note { font-size: 12px; color: var(--color-text-secondary); margin-top: -8px; }

.alloc { display: flex; flex-direction: column; gap: 6px; }

.alloc__row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--color-surface);
}

.alloc__month { flex: 1; font-size: 13px; font-weight: 600; }
.alloc__pay { font-size: 13px; color: var(--color-text-tertiary); }

.totals {
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 14px;
  border-top: 1px dashed var(--color-card-border);
  padding-top: 12px;
}

.totals__row { display: flex; justify-content: space-between; gap: 12px; }
.totals__row > span:first-child { color: var(--color-text-secondary); }
.totals__row > span:last-child { font-weight: 600; }
.totals__row--strong > span:last-child { font-weight: 800; }

.btn-primary-lg {
  height: 52px;
  border-radius: 14px;
  background: var(--color-green);
  color: #FFFFFF;
  font-size: 15px;
  font-weight: 800;
}

.btn-primary-lg:hover:not(:disabled) { background: var(--color-green-hover); }
.btn-primary-lg:disabled { opacity: .45; cursor: not-allowed; }

.btn-ghost {
  height: 44px;
  border-radius: 12px;
  border: 1px solid var(--color-card-border);
  background: #FFFFFF;
  color: var(--color-text-primary);
  font-size: 13px;
  font-weight: 600;
}

.done { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 4px; padding: 8px 0; }
.done__icon { color: var(--color-green); }
.done__title { font-size: 16px; font-weight: 800; }
.done__sub { font-size: 13px; color: var(--color-text-secondary); }

/* ── Confirm sheet ── */
.confirm-icon {
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background: var(--color-green-tint);
  color: var(--color-green);
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0 auto 14px;
}

.confirm-box {
  background: var(--color-surface);
  border-radius: 12px;
  padding: 14px;
  margin-bottom: 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.confirm-box__row { display: flex; justify-content: space-between; gap: 12px; font-size: 13px; color: var(--color-text-secondary); }
.confirm-actions { display: flex; gap: 10px; }

.btn-cancel {
  flex: 1;
  padding: 12px;
  border: 1px solid var(--color-card-border);
  background: #FFFFFF;
  color: var(--color-text-tertiary);
  font-size: 13px;
}

.btn-confirm {
  flex: 1;
  padding: 12px;
  background: var(--color-green);
  color: #FFFFFF;
  font-size: 13px;
}

/* ── Responsif ── */
@media (max-width: 1280px) {
  .pay { grid-template-columns: minmax(240px, 280px) minmax(0, 1fr); }
  .pay-summary { grid-column: 2; position: static; }
}

@media (max-width: 1024px) {
  .pay { grid-template-columns: minmax(0, 1fr); gap: 14px; }
  .pay-summary { grid-column: auto; }
  .pay-picker { position: static; max-height: none; }
  .pay-picker__list { max-height: none; }
  .pay-picker__tip { display: none; }
  .pay--selected .pay-picker { display: none; }
  .pay:not(.pay--selected) .pay-main { display: none; }
  .pay-back { display: inline-flex; }
}

@media (max-width: 480px) {
  .cust-card__stats { width: 100%; justify-content: space-between; }
  .amount-box__input, .amount-box__input:focus { font-size: 26px; }
}
</style>
