<script setup>
import { ref, onMounted, onBeforeUnmount, computed } from "vue"
import { PhPlus, PhPencilSimple, PhMagnifyingGlass, PhX, PhPackage, PhMoney } from "@phosphor-icons/vue"
import { getPayables, addPayable, updatePayable, recordPayablePayment, deletePayable, getPayablePayments } from "../services/payableService"
import SheetModal from "@/components/SheetModal.vue"
import StatusBadge from "@/components/StatusBadge.vue"
import MoneyInput from "@/components/MoneyInput.vue"
import { useToast } from "@/composables/useToast"
import { toDateKey } from "@/utils/date"

const { showToast } = useToast()

const payables = ref([])
const loading = ref(true)
const loadError = ref("")
const searchQuery = ref("")
const filterStatus = ref("active")

const STATUS_LABEL = { unpaid: "Belum Lunas", partial: "Sebagian", paid: "Lunas" }
const PAYMENT_METHOD_LABEL = { tunai_transfer: "Tunai / Transfer", barang: "Ganti Barang" }
const DUE_SOON_DAYS = 14

async function loadData() {
  loadError.value = ""
  try {
    payables.value = await getPayables()
  } catch (err) {
    console.error("Gagal memuat hutang:", err)
    loadError.value = err.message || "Gagal memuat hutang"
  } finally {
    loading.value = false
  }
}

// ── Helpers ────────────────────────────────────────────────
const rp = (n) => "Rp " + Number(n || 0).toLocaleString("id-ID")
const toDate = (ts) => {
  if (!ts) return null
  const d = ts.toDate ? ts.toDate() : new Date(ts)
  return isNaN(d) ? null : d
}
const fmtDate = (ts) => {
  const d = toDate(ts)
  return d ? d.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" }) : "-"
}
const remainingOf = (p) => Math.max(0, (Number(p.amount) || 0) - (Number(p.paid_amount) || 0))
const progressOf = (p) => (Number(p.amount) > 0 ? Math.min(100, ((Number(p.paid_amount) || 0) / Number(p.amount)) * 100) : 0)

function dueInfo(p) {
  if (p.status === "paid") return null
  const d = toDate(p.due_date)
  if (!d) return null
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const due = new Date(d); due.setHours(0, 0, 0, 0)
  const days = Math.round((due - today) / 86400000)
  if (days < 0) return { tone: "red", text: `Lewat ${-days} hari` }
  if (days === 0) return { tone: "red", text: "Jatuh tempo hari ini" }
  if (days <= DUE_SOON_DAYS) return { tone: "orange", text: `${days} hari lagi` }
  return { tone: "muted", text: `Tempo ${fmtDate(p.due_date)}` }
}

// ── Ringkasan ──────────────────────────────────────────────
const open = computed(() => payables.value.filter(p => p.status !== "paid"))
const totalRemaining = computed(() => open.value.reduce((a, p) => a + remainingOf(p), 0))
const totalPaid = computed(() => payables.value.reduce((a, p) => a + (Number(p.paid_amount) || 0), 0))
const dueSoon = computed(() => open.value.filter(p => {
  const info = dueInfo(p)
  return info && info.tone !== "muted"
}))
const dueSoonTotal = computed(() => dueSoon.value.reduce((a, p) => a + remainingOf(p), 0))

const filterOptions = computed(() => [
  { key: "active", label: "Aktif", count: open.value.length },
  { key: "unpaid", label: "Belum Lunas", count: payables.value.filter(p => p.status === "unpaid").length },
  { key: "partial", label: "Sebagian", count: payables.value.filter(p => p.status === "partial").length },
  { key: "paid", label: "Lunas", count: payables.value.filter(p => p.status === "paid").length },
  { key: "all", label: "Semua", count: payables.value.length },
])

const filteredPayables = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  return payables.value.filter(item => {
    const matchSearch = !q ||
      (item.supplier_name || "").toLowerCase().includes(q) ||
      (item.description || "").toLowerCase().includes(q)
    const st = filterStatus.value
    const matchStatus = st === "all" || (st === "active" ? item.status !== "paid" : item.status === st)
    return matchSearch && matchStatus
  })
})

// ── Detail & pembayaran ────────────────────────────────────
const selected = ref(null)
const paymentHistory = ref([])
const loadingHistory = ref(false)
let historyToken = 0

const paymentAmount = ref("")
const paymentNote = ref("")
const paymentMethod = ref("tunai_transfer") // "tunai_transfer" | "barang"
const paymentItemDescription = ref("")
const paymentCombinedMonthly = ref(false)
const linkExpense = ref(false) // khusus method "barang": sekalian catat pembelian sebagai Pengeluaran
const expensePurchaseAmount = ref("")
const paymentError = ref("")
const isSubmitting = ref(false)

function resetPaymentForm() {
  paymentAmount.value = ""
  paymentNote.value = ""
  paymentMethod.value = "tunai_transfer"
  paymentItemDescription.value = ""
  paymentCombinedMonthly.value = false
  linkExpense.value = false
  expensePurchaseAmount.value = ""
  paymentError.value = ""
}

async function selectPayable(item) {
  selected.value = item
  resetPaymentForm()
  paymentHistory.value = []
  loadingHistory.value = true
  const token = ++historyToken
  try {
    const rows = await getPayablePayments(item.id)
    if (token === historyToken) paymentHistory.value = rows
  } catch (err) {
    console.error("Gagal memuat riwayat pembayaran hutang:", err)
  } finally {
    if (token === historyToken) loadingHistory.value = false
  }
}

function setMethod(m) {
  paymentMethod.value = m
  if (m === "tunai_transfer") { linkExpense.value = false; expensePurchaseAmount.value = "" }
}

async function submitPayment() {
  if (isSubmitting.value || !selected.value) return
  paymentError.value = ""
  const amountNum = Number(paymentAmount.value)
  if (!amountNum || amountNum <= 0) {
    paymentError.value = "Masukkan nominal pembayaran yang valid."
    return
  }
  if (paymentMethod.value === "barang" && !paymentItemDescription.value.trim()) {
    paymentError.value = "Deskripsi barang wajib diisi untuk pelunasan via ganti barang."
    return
  }

  const shouldLinkExpense = paymentMethod.value === "barang" && linkExpense.value
  const expenseAmountNum = Number(expensePurchaseAmount.value)
  if (shouldLinkExpense && (!expenseAmountNum || expenseAmountNum <= 0)) {
    paymentError.value = "Masukkan nominal pembelian barang (untuk dicatat sebagai pengeluaran) yang valid."
    return
  }

  const currentRemaining = remainingOf(selected.value)
  if (amountNum > currentRemaining) {
    paymentError.value = `Nominal pembayaran melebihi sisa hutang (Sisa: ${rp(currentRemaining)})`
    return
  }

  isSubmitting.value = true
  try {
    await recordPayablePayment(
      selected.value.id,
      {
        amount: amountNum,
        method: paymentMethod.value,
        item_description: paymentItemDescription.value,
        is_combined_with_monthly_settlement: paymentCombinedMonthly.value,
        note: paymentNote.value
      },
      shouldLinkExpense ? { amount: expenseAmountNum } : null
    )
    showToast(shouldLinkExpense ? "Pembayaran hutang & pengeluaran terkait dicatat" : "Pembayaran hutang dicatat")
    const id = selected.value.id
    await loadData()
    const fresh = payables.value.find(p => p.id === id)
    if (fresh) await selectPayable(fresh)
    else selected.value = null
  } catch (err) {
    paymentError.value = err.message || "Gagal mencatat pembayaran"
  } finally {
    isSubmitting.value = false
  }
}

// ── Tambah / ubah data hutang ──────────────────────────────
const isFormOpen = ref(false)
const formMode = ref("add") // "add" | "edit"
const formError = ref("")
const form = ref({ id: "", supplier_name: "ISP Pusat", description: "", amount: "", due_date: "", note: "" })

function openAdd() {
  formMode.value = "add"
  form.value = { id: "", supplier_name: "ISP Pusat", description: "", amount: "", due_date: "", note: "" }
  formError.value = ""
  isFormOpen.value = true
}

function openEdit(item) {
  const d = toDate(item.due_date)
  formMode.value = "edit"
  form.value = {
    id: item.id,
    supplier_name: item.supplier_name || "ISP Pusat",
    description: item.description || "",
    amount: item.amount || 0,
    due_date: d ? toDateKey(d) : "",
    note: item.note || "",
  }
  formError.value = ""
  isFormOpen.value = true
}

async function submitForm() {
  if (isSubmitting.value) return
  formError.value = ""
  if (!form.value.description || !form.value.amount) {
    formError.value = "Deskripsi material/barang dan nominal hutang wajib diisi."
    return
  }
  if (Number(form.value.amount) <= 0) {
    formError.value = "Nominal hutang harus lebih besar dari 0."
    return
  }

  isSubmitting.value = true
  try {
    if (formMode.value === "add") {
      await addPayable(form.value)
      showToast("Hutang material berhasil dicatat")
    } else {
      await updatePayable(form.value.id, form.value)
      showToast("Perubahan hutang disimpan")
    }
    isFormOpen.value = false
    await loadData()
    if (selected.value) {
      const fresh = payables.value.find(p => p.id === selected.value.id)
      selected.value = fresh || null
    }
  } catch (err) {
    console.error("Gagal menyimpan hutang:", err)
    formError.value = err.message || "Gagal menyimpan hutang"
  } finally {
    isSubmitting.value = false
  }
}

async function removePayable() {
  const id = form.value.id
  const currentPayable = payables.value.find(p => p.id === id) || form.value
  const paidAmount = Number(currentPayable.paid_amount || 0)
  const history = selected.value?.id === id ? paymentHistory.value : []
  const hasHistory = paidAmount > 0 || history.length > 0

  let confirmMessage = "Yakin ingin menghapus catatan hutang ini?"
  if (hasHistory) {
    const historyInfo = history.length > 0 ? ` (${history.length} kali pembayaran)` : ""
    confirmMessage = `PERINGATAN: Hutang ini memiliki riwayat pembayaran sebesar Rp ${paidAmount.toLocaleString('id-ID')}${historyInfo}.\n\nMenghapus hutang ini akan menghapus catatan hutang beserta SELURUH riwayat pembayarannya secara permanen.\n\nApakah Anda tetap yakin ingin menghapus?`
  }
  if (!confirm(confirmMessage)) return

  try {
    await deletePayable(id)
    isFormOpen.value = false
    if (selected.value?.id === id) selected.value = null
    showToast("Hutang dan riwayat pembayarannya berhasil dihapus")
    await loadData()
  } catch (err) {
    console.error("Gagal menghapus hutang:", err)
    formError.value = "Gagal menghapus hutang: " + (err.message || err)
  }
}

// ── Layout ─────────────────────────────────────────────────
const wideQuery = window.matchMedia("(min-width: 1100px)")
const isWide = ref(wideQuery.matches)
const onWide = (e) => { isWide.value = e.matches }
wideQuery.addEventListener("change", onWide)
onBeforeUnmount(() => wideQuery.removeEventListener("change", onWide))

onMounted(loadData)
</script>

<template>
  <div class="pb" :class="{ 'pb--detail': selected && isWide }">
    <div class="pb-main">
      <!-- KPI -->
      <div class="pb-kpis">
        <div class="kpi kpi--dark">
          <span class="kpi__label">Sisa hutang</span>
          <span class="kpi__value num">{{ rp(totalRemaining) }}</span>
          <span class="kpi__hint">{{ open.length }} tagihan aktif</span>
        </div>
        <div class="kpi">
          <span class="kpi__label">Sudah dibayar</span>
          <span class="kpi__value num tone-green">{{ rp(totalPaid) }}</span>
          <span class="kpi__hint">Akumulasi seluruh cicilan</span>
        </div>
        <div class="kpi" :class="{ 'kpi--warn': dueSoon.length }">
          <span class="kpi__label">Jatuh tempo ≤ {{ DUE_SOON_DAYS }} hari</span>
          <span class="kpi__value num">{{ dueSoon.length }} tagihan</span>
          <span class="kpi__hint">{{ dueSoon.length ? rp(dueSoonTotal) + ' harus disiapkan' : 'Tidak ada yang mendesak' }}</span>
        </div>
      </div>

      <section class="card card--flush">
        <div class="pb-head">
          <h2 class="card__title">Daftar hutang material</h2>
          <div class="pb-head__end">
            <label class="search">
              <PhMagnifyingGlass size="16" />
              <input v-model="searchQuery" placeholder="Cari material / supplier…" aria-label="Cari hutang" />
            </label>
            <button type="button" class="btn-primary" @click="openAdd"><PhPlus size="16" weight="bold" /> Catat hutang</button>
          </div>
        </div>
        <div class="chips" role="group" aria-label="Filter status">
          <button
            v-for="opt in filterOptions"
            :key="opt.key"
            type="button"
            class="chip"
            :class="{ 'chip--on': filterStatus === opt.key }"
            @click="filterStatus = opt.key"
          >{{ opt.label }} <span class="num chip__count">{{ opt.count }}</span></button>
        </div>

        <div v-if="loading" class="state"><div class="spinner"></div></div>
        <div v-else-if="loadError" class="state state--err">{{ loadError }} <button type="button" class="link-btn" @click="loadData">Coba lagi</button></div>
        <ul v-else class="plist">
          <li v-for="item in filteredPayables" :key="item.id">
            <button
              type="button"
              class="pitem"
              :class="{ 'is-selected': selected?.id === item.id, 'is-paid': item.status === 'paid' }"
              @click="selectPayable(item)"
            >
              <span class="pitem__top">
                <span class="pitem__title">
                  <span class="pitem__desc">{{ item.description }}</span>
                  <span class="pitem__meta">{{ item.supplier_name || 'ISP Pusat' }} · dicatat {{ fmtDate(item.created_at) }}</span>
                </span>
                <span class="pitem__badges">
                  <span v-if="dueInfo(item)" class="due" :class="`due--${dueInfo(item).tone}`">{{ dueInfo(item).text }}</span>
                  <StatusBadge :variant="item.status" :label="STATUS_LABEL[item.status]" />
                </span>
              </span>
              <span class="bar" aria-hidden="true"><span :style="{ width: progressOf(item) + '%' }"></span></span>
              <span class="pitem__nums num">
                <span>Terbayar {{ rp(item.paid_amount) }} dari {{ rp(item.amount) }}</span>
                <b v-if="item.status !== 'paid'">Sisa {{ rp(remainingOf(item)) }}</b>
                <b v-else class="tone-green">Lunas</b>
              </span>
            </button>
          </li>
          <li v-if="!filteredPayables.length" class="state muted">
            {{ payables.length ? 'Tidak ada hutang yang cocok.' : 'Belum ada catatan hutang ke supplier.' }}
          </li>
        </ul>
      </section>
    </div>

    <!-- Detail: panel kanan (desktop) / sheet (layar kecil) -->
    <component
      :is="isWide ? 'aside' : SheetModal"
      v-if="selected"
      v-bind="isWide ? { class: 'card pb-detail', 'aria-label': 'Detail hutang' } : { modelValue: true, title: 'Detail hutang', 'onUpdate:modelValue': () => (selected = null) }"
    >
      <div class="dt">
        <div class="dt__head">
          <div>
            <div class="dt__vendor">{{ selected.supplier_name || 'ISP Pusat' }}</div>
            <div class="dt__desc">{{ selected.description }}</div>
          </div>
          <div class="dt__head-actions">
            <button type="button" class="icon-btn" aria-label="Ubah data hutang" @click="openEdit(selected)"><PhPencilSimple size="16" /></button>
            <button v-if="isWide" type="button" class="icon-btn" aria-label="Tutup detail" @click="selected = null"><PhX size="16" /></button>
          </div>
        </div>

        <div class="dt__sum">
          <span class="dt__sum-label">Sisa hutang</span>
          <span class="dt__sum-value num" :class="selected.status === 'paid' ? 'tone-green' : 'tone-red'">{{ rp(remainingOf(selected)) }}</span>
          <span class="bar bar--lg" aria-hidden="true"><span :style="{ width: progressOf(selected) + '%' }"></span></span>
          <span class="dt__sum-sub num">Terbayar {{ rp(selected.paid_amount) }} dari {{ rp(selected.amount) }} · {{ Math.round(progressOf(selected)) }}%</span>
          <span v-if="selected.due_date" class="dt__sum-sub">Jatuh tempo {{ fmtDate(selected.due_date) }}</span>
          <span v-if="selected.note" class="dt__note">{{ selected.note }}</span>
        </div>

        <!-- Bayar / cicil -->
        <form v-if="selected.status !== 'paid'" class="pay" @submit.prevent="submitPayment">
          <h3 class="dt__title">Bayar / cicil</h3>
          <div class="seg" role="radiogroup" aria-label="Metode pelunasan">
            <button type="button" role="radio" :aria-checked="paymentMethod === 'tunai_transfer'" :class="{ 'seg--on': paymentMethod === 'tunai_transfer' }" @click="setMethod('tunai_transfer')">
              <PhMoney size="15" weight="bold" /> Tunai / transfer
            </button>
            <button type="button" role="radio" :aria-checked="paymentMethod === 'barang'" :class="{ 'seg--on': paymentMethod === 'barang' }" @click="setMethod('barang')">
              <PhPackage size="15" weight="bold" /> Ganti barang
            </button>
          </div>

          <MoneyInput v-model="paymentAmount" :aria-label="paymentMethod === 'barang' ? 'Nilai taksiran barang' : 'Nominal bayar'" />
          <div class="quick">
            <button type="button" class="quick__chip" @click="paymentAmount = remainingOf(selected)">Lunasi sisa · {{ rp(remainingOf(selected)) }}</button>
            <button v-if="remainingOf(selected) >= 2000" type="button" class="quick__chip" @click="paymentAmount = Math.round(remainingOf(selected) / 2)">Separuh</button>
          </div>

          <input v-if="paymentMethod === 'barang'" v-model="paymentItemDescription" class="inp" placeholder="Deskripsi barang pengganti (wajib)" />
          <input v-model="paymentNote" class="inp" placeholder="Catatan (opsional)" />

          <label class="chk">
            <input v-model="paymentCombinedMonthly" type="checkbox" />
            Digabung dengan setoran bulanan ke ISP Pusat
          </label>

          <template v-if="paymentMethod === 'barang'">
            <label class="chk">
              <input v-model="linkExpense" type="checkbox" />
              Barang dibeli dari luar — sekalian catat sebagai Pengeluaran
            </label>
            <template v-if="linkExpense">
              <MoneyInput v-model="expensePurchaseAmount" placeholder="Harga beli riil" aria-label="Nominal pembelian riil barang" />
              <p class="hint">
                Dicatat di Pengeluaran (kategori "Pembelian Perangkat"), terpisah dari nilai taksiran di atas —
                boleh beda kalau harga beli tidak sama dengan nilai yang disepakati.
              </p>
            </template>
          </template>

          <p v-if="paymentError" class="err" role="alert">{{ paymentError }}</p>
          <button type="submit" class="btn-primary btn-block" :disabled="isSubmitting">
            {{ isSubmitting ? "Menyimpan…" : `Simpan pembayaran${paymentAmount ? ' ' + rp(paymentAmount) : ''}` }}
          </button>
        </form>

        <!-- Riwayat -->
        <div class="hist">
          <h3 class="dt__title">Riwayat pembayaran</h3>
          <div v-if="loadingHistory" class="state"><div class="spinner"></div></div>
          <ul v-else-if="paymentHistory.length" class="hist__list">
            <li v-for="pay in paymentHistory" :key="pay.id">
              <span class="hist__icon" :class="`is-${pay.method || 'tunai_transfer'}`">
                <PhPackage v-if="pay.method === 'barang'" size="14" weight="bold" />
                <PhMoney v-else size="14" weight="bold" />
              </span>
              <span class="hist__text">
                <b>{{ PAYMENT_METHOD_LABEL[pay.method] || PAYMENT_METHOD_LABEL.tunai_transfer }}<template v-if="pay.is_combined_with_monthly_settlement"> · + setoran bulanan</template></b>
                <span v-if="pay.method === 'barang' && pay.item_description">Barang: {{ pay.item_description }}</span>
                <span v-if="pay.note">{{ pay.note }}</span>
                <span class="muted">{{ fmtDate(pay.created_at) }}</span>
              </span>
              <span class="hist__amt num">{{ rp(pay.amount) }}</span>
            </li>
          </ul>
          <p v-else class="muted">Belum ada riwayat pembayaran.</p>
        </div>
      </div>
    </component>

    <!-- Tambah / ubah data -->
    <SheetModal v-model="isFormOpen" :title="formMode === 'add' ? 'Catat hutang material' : 'Ubah data hutang'">
      <form class="frm" @submit.prevent="submitForm">
        <label class="frm__field">
          <span>Supplier / ISP Pusat</span>
          <input v-model="form.supplier_name" class="inp" placeholder="ISP Pusat" />
        </label>
        <label class="frm__field">
          <span>Deskripsi material / barang</span>
          <input v-model="form.description" class="inp" placeholder="Contoh: Ambil 5 roll kabel & 10 router" />
        </label>
        <div class="frm__field">
          <span>Total nilai hutang</span>
          <MoneyInput v-model="form.amount" aria-label="Total nilai hutang" />
        </div>
        <label class="frm__field">
          <span>Jatuh tempo (opsional)</span>
          <input v-model="form.due_date" type="date" class="inp" />
        </label>
        <label class="frm__field">
          <span>Catatan (opsional)</span>
          <textarea v-model="form.note" class="inp inp--area" placeholder="Keterangan tambahan…"></textarea>
        </label>
        <p v-if="formError" class="err" role="alert">{{ formError }}</p>
        <div class="frm__actions">
          <button type="submit" class="btn-primary btn-block" :disabled="isSubmitting">
            {{ isSubmitting ? "Menyimpan…" : formMode === 'add' ? "Simpan hutang" : "Simpan perubahan" }}
          </button>
          <button v-if="formMode === 'edit'" type="button" class="btn-danger" :disabled="isSubmitting" @click="removePayable">Hapus</button>
        </div>
      </form>
    </SheetModal>
  </div>
</template>

<style scoped>
.num { font-variant-numeric: tabular-nums; }
.muted { color: var(--color-text-secondary); font-size: 13px; }
.tone-green { color: var(--color-green); }
.tone-red { color: var(--color-red); }

.pb { display: grid; grid-template-columns: minmax(0, 1fr); gap: 20px; align-items: start; max-width: 1320px; }
.pb--detail { grid-template-columns: minmax(0, 1fr) 400px; }
.pb-main { display: flex; flex-direction: column; gap: 14px; min-width: 0; }

.pb-kpis { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.kpi {
  display: flex; flex-direction: column; gap: 4px; padding: 14px 18px;
  border-radius: var(--radius-card-lg); background: var(--color-card-bg); border: 1px solid var(--color-card-border);
}
.kpi__label { font-size: 13px; font-weight: 600; color: var(--color-text-secondary); }
.kpi__value { font-size: 21px; font-weight: 800; color: var(--color-text-primary); }
.kpi__hint { font-size: 12px; color: var(--color-text-secondary); }
.kpi--dark { background: var(--color-dark-surface); border-color: var(--color-dark-surface); }
.kpi--dark .kpi__label, .kpi--dark .kpi__hint { color: var(--color-dark-surface-text); }
.kpi--dark .kpi__value { color: #FCA5A5; }
.kpi--warn { background: var(--color-orange-tint); border-color: #FED7AA; }
.kpi--warn .kpi__value { color: var(--color-orange-text); }

.card { background: var(--color-card-bg); border: 1px solid var(--color-card-border); border-radius: var(--radius-card-lg); padding: 18px 20px; }
.card--flush { padding: 0; overflow: hidden; }
.card__title { font-size: 15px; font-weight: 700; margin: 0; color: var(--color-text-primary); }

.pb-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; padding: 16px 18px 10px; }
.pb-head__end { display: flex; gap: 8px; flex-wrap: wrap; }
.search {
  display: flex; align-items: center; gap: 8px; width: 260px; height: 40px; padding: 0 12px;
  border-radius: 10px; background: var(--color-surface); color: var(--color-text-secondary);
}
.search input { flex: 1; min-width: 0; width: auto; border: 0; outline: 0; padding: 0; background: transparent; font-family: inherit; font-size: 13px; color: var(--color-text-primary); }

.btn-primary, .btn-danger {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px; height: 40px; padding: 0 14px;
  border-radius: 10px; font-size: 13px; font-weight: 700;
}
.btn-primary { background: var(--color-green); color: #FFFFFF; border: 1px solid var(--color-green); }
.btn-primary:disabled { opacity: .5; cursor: not-allowed; }
.btn-danger { background: var(--color-card-bg); color: var(--color-red); border: 1px solid var(--color-card-border); }
.btn-block { width: 100%; height: 46px; font-size: 14px; }
.link-btn { padding: 0; background: none; border-radius: 0; color: var(--color-green); font-size: 13px; font-weight: 700; }
.icon-btn {
  width: 34px; height: 34px; padding: 0; border-radius: 9px; border: 1px solid var(--color-card-border);
  background: var(--color-card-bg); color: var(--color-text-primary); display: flex; align-items: center; justify-content: center;
}

.chips { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 18px 14px; border-bottom: 1px solid var(--color-card-border); }
.chip {
  height: 34px; padding: 0 12px; border-radius: var(--radius-pill);
  border: 1px solid var(--color-card-border); background: #FFFFFF; color: var(--color-text-primary); font-size: 13px; font-weight: 600;
}
.chip__count { opacity: .7; }
.chip--on { background: var(--color-dark-surface); border-color: var(--color-dark-surface); color: #FFFFFF; }

.plist { list-style: none; margin: 0; padding: 0; }
.pitem {
  width: 100%; display: flex; flex-direction: column; gap: 8px; padding: 14px 18px;
  border-radius: 0; background: transparent; border-bottom: 1px solid var(--color-divider);
  text-align: left; font-weight: 400; color: inherit;
}
.pitem:hover { background: var(--color-surface); }
.pitem.is-selected { background: var(--color-green-tint); box-shadow: inset 3px 0 0 var(--color-green); }
.pitem.is-paid .pitem__desc { color: var(--color-text-secondary); }
.pitem__top { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
.pitem__title { display: flex; flex-direction: column; min-width: 0; }
.pitem__desc { font-weight: 700; font-size: 14px; color: var(--color-text-primary); }
.pitem__meta { font-size: 12px; color: var(--color-text-secondary); }
.pitem__badges { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; justify-content: flex-end; }
.pitem__nums { display: flex; justify-content: space-between; gap: 12px; font-size: 12px; color: var(--color-text-secondary); flex-wrap: wrap; }
.pitem__nums b { color: var(--color-red); font-size: 13px; }

.due { font-size: 11px; font-weight: 700; padding: 3px 9px; border-radius: var(--radius-pill); white-space: nowrap; }
.due--red { background: var(--color-red-tint); color: var(--color-red); }
.due--orange { background: var(--color-orange-tint); color: var(--color-orange-text); }
.due--muted { background: var(--color-chip-bg); color: var(--color-chip-text); }

.bar { display: block; height: 6px; border-radius: 99px; background: var(--color-chip-bg); overflow: hidden; }
.bar span { display: block; height: 100%; background: var(--color-green); border-radius: 99px; }
.bar--lg { height: 10px; }

.state { padding: 32px 16px; text-align: center; display: flex; justify-content: center; gap: 8px; list-style: none; }
.state--err { color: var(--color-red); font-size: 13px; }
.spinner { width: 26px; height: 26px; border-radius: 50%; border: 3px solid var(--color-card-border); border-top-color: var(--color-green); animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

/* Detail */
.pb-detail { position: sticky; top: 0; }
.dt { display: flex; flex-direction: column; gap: 18px; }
.dt__head { display: flex; justify-content: space-between; gap: 12px; }
.dt__head-actions { display: flex; gap: 6px; }
.dt__vendor { font-size: 12px; font-weight: 700; color: var(--color-text-secondary); text-transform: uppercase; letter-spacing: .04em; }
.dt__desc { font-size: 17px; font-weight: 800; color: var(--color-text-primary); }
.dt__sum { display: flex; flex-direction: column; gap: 6px; padding: 14px; border-radius: 14px; background: var(--color-surface); }
.dt__sum-label { font-size: 12px; font-weight: 600; color: var(--color-text-secondary); }
.dt__sum-value { font-size: 26px; font-weight: 800; }
.dt__sum-sub { font-size: 12px; color: var(--color-text-secondary); }
.dt__note { font-size: 12px; color: var(--color-text-tertiary); border-top: 1px solid var(--color-card-border); padding-top: 6px; }
.dt__title { font-size: 14px; font-weight: 700; margin: 0; color: var(--color-text-primary); }

.pay { display: flex; flex-direction: column; gap: 10px; }
.seg { display: flex; gap: 3px; padding: 3px; border-radius: 12px; background: #E4E5E9; }
.seg button {
  flex: 1; height: 36px; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  padding: 0 8px; border-radius: 9px; background: transparent; color: var(--color-text-quaternary); font-size: 13px; font-weight: 700;
}
.seg .seg--on { background: #FFFFFF; color: var(--color-text-primary); box-shadow: 0 1px 3px rgba(0,0,0,.1); }
.quick { display: flex; flex-wrap: wrap; gap: 6px; }
.quick__chip {
  height: 30px; padding: 0 10px; border-radius: var(--radius-pill); border: 1px solid var(--color-card-border);
  background: var(--color-card-bg); color: var(--color-text-primary); font-size: 12px; font-weight: 600;
}
.inp {
  height: 44px; padding: 0 12px; border-radius: 12px; border: 1px solid var(--color-card-border);
  background: var(--color-card-bg); font-family: inherit; font-size: 14px; color: var(--color-text-primary); box-sizing: border-box; width: 100%;
}
.inp:focus { outline: 0; border-color: var(--color-green); box-shadow: 0 0 0 3px var(--color-green-tint); }
.inp--area { height: 72px; padding: 10px 12px; resize: vertical; }
.chk { display: flex; gap: 8px; align-items: flex-start; font-size: 13px; color: var(--color-text-primary); cursor: pointer; }
.chk input { width: 16px; height: 16px; margin: 2px 0 0; accent-color: var(--color-green); flex-shrink: 0; }
.hint { margin: 0; font-size: 12px; color: var(--color-text-secondary); }
.err { margin: 0; font-size: 13px; color: var(--color-red); background: var(--color-red-tint); padding: 8px 12px; border-radius: 10px; }

.hist { display: flex; flex-direction: column; gap: 8px; }
.hist__list { list-style: none; margin: 0; padding: 0; }
.hist__list li { display: flex; gap: 10px; align-items: flex-start; padding: 10px 0; border-bottom: 1px solid var(--color-divider); }
.hist__list li:last-child { border-bottom: 0; }
.hist__icon { width: 28px; height: 28px; border-radius: 50%; display: flex; align-items: center; justify-content: center; flex-shrink: 0; background: var(--color-green-tint); color: var(--color-green); }
.hist__icon.is-barang { background: #EDE9FE; color: #6D28D9; }
.hist__text { flex: 1; min-width: 0; display: flex; flex-direction: column; font-size: 12px; color: var(--color-text-tertiary); }
.hist__text b { font-size: 13px; color: var(--color-text-primary); }
.hist__amt { font-weight: 800; font-size: 13px; color: var(--color-text-primary); white-space: nowrap; }

.frm { display: flex; flex-direction: column; gap: 14px; }
.frm__field { display: flex; flex-direction: column; gap: 6px; }
.frm__field > span { font-size: 12px; font-weight: 700; color: var(--color-text-secondary); }
.frm__actions { display: flex; gap: 8px; }
.frm__actions .btn-danger { height: 46px; }

@media (max-width: 768px) {
  .pb-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .pb-kpis .kpi--dark { grid-column: 1 / -1; }
  .kpi { padding: 12px 14px; }
  .kpi__value { font-size: 17px; }
  .pb-head__end, .search { width: 100%; }
  .pb-head__end .btn-primary { flex: 1; }
  .pitem__top { flex-direction: column; gap: 6px; }
  .pitem__badges { justify-content: flex-start; }
}
</style>
