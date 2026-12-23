<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue"
import { useRoute } from "vue-router"
import { PhCaretRight, PhDownloadSimple, PhWarningCircle, PhX, PhWallet } from "@phosphor-icons/vue"
import SearchInput from "@/components/SearchInput.vue"
import FilterChips from "@/components/FilterChips.vue"
import StatusBadge from "@/components/StatusBadge.vue"
import SheetModal from "@/components/SheetModal.vue"
import { useCustomerPayments } from "@/composables/useCustomerPayments"
import { formatMonthId, toMonthKey } from "@/utils/date"
import { downloadCsv } from "@/utils/csv"

const route = useRoute()

const {
  loading,
  loadingHistory,
  error,
  customers,
  selectedCustomer,
  historyRows,
  historyTotals,
  loadCustomers,
  openCustomer,
  closeDetail
} = useCustomerPayments()

const search = ref("")
const statusFilter = ref("all") // all | active | inactive
const sortBy = ref("name")       // name | paid | debt | last
const historyFilter = ref("all") // all | paid | outstanding

const statusOptions = computed(() => [
  { key: "all", label: `Semua ${customers.value.length}` },
  { key: "active", label: `Aktif ${overview.value.active}` },
  { key: "inactive", label: `Nonaktif ${overview.value.total - overview.value.active}` }
])

const historyOptions = [
  { key: "all", label: "Semua" },
  { key: "paid", label: "Sudah dibayar" },
  { key: "outstanding", label: "Belum lunas" }
]

// ── Formatter ────────────────────────────────────────────────
const formatRupiah = (val) => "Rp " + new Intl.NumberFormat("id-ID").format(Math.round(val || 0))

const formatDate = (value) => {
  if (!value) return "-"
  const d = value instanceof Date ? value : new Date(value)
  if (isNaN(d)) return "-"
  return d.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" })
}

const initials = (name = "") =>
  name.split(" ").filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase() || "?"

// Kalau `paid_at` tidak tersimpan, tetap tampilkan bulan tagihan terakhir
// yang sudah dibayar -- jangan tampilkan "-" seolah tidak pernah bayar.
function lastPaymentLabel(customer) {
  if (customer.lastPaidAt) return formatDate(customer.lastPaidAt)
  if (customer.lastPaidMonth) return formatMonthId(customer.lastPaidMonth)
  return "-"
}

function paymentSource(row) {
  if (row.autoSubscribed) return "Saldo otomatis"
  if (row.status === "paid") return "Bayar manual"
  if (row.status === "partial") return "Bayar sebagian"
  return "-"
}

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0)

// ── Ringkasan ────────────────────────────────────────────────
const overview = computed(() => {
  const list = customers.value
  const invoiceCount = list.reduce((s, c) => s + c.invoiceCount, 0)
  const paidCount = list.reduce((s, c) => s + c.paidCount, 0)
  return {
    total: list.length,
    active: list.filter(c => c.isActive).length,
    paidCustomers: list.filter(c => c.totalPaid > 0).length,
    totalPaid: list.reduce((s, c) => s + c.totalPaid, 0),
    outstanding: list.reduce((s, c) => s + c.outstanding, 0),
    debtors: list.filter(c => c.outstanding > 0).length,
    invoiceCount,
    paidCount,
    paidRate: pct(paidCount, invoiceCount)
  }
})

const lastPaidValue = (c) => (c.lastPaidAt ? new Date(c.lastPaidAt).getTime() : 0)

const filteredCustomers = computed(() => {
  const keyword = search.value.toLowerCase().trim()

  const list = customers.value.filter(c => {
    const matchKeyword =
      !keyword ||
      c.name.toLowerCase().includes(keyword) ||
      c.productName.toLowerCase().includes(keyword) ||
      (c.phone || "").includes(keyword)

    const matchStatus =
      statusFilter.value === "all" ||
      (statusFilter.value === "active" ? c.isActive : !c.isActive)

    return matchKeyword && matchStatus
  })

  const sorters = {
    name: (a, b) => a.name.localeCompare(b.name, "id"),
    paid: (a, b) => b.totalPaid - a.totalPaid,
    debt: (a, b) => b.outstanding - a.outstanding,
    last: (a, b) => lastPaidValue(a) - lastPaidValue(b)
  }
  return [...list].sort(sorters[sortBy.value] || sorters.name)
})

function exportSummary() {
  const rows = filteredCustomers.value.map(c => [
    c.name, c.productName, c.isActive ? "Aktif" : "Nonaktif", c.durationLabel,
    c.paidCount, c.invoiceCount, c.totalBilled, c.totalPaid, c.outstanding, lastPaymentLabel(c)
  ])
  downloadCsv(
    `riwayat-pembayaran-pelanggan-${toMonthKey()}`,
    ["Pelanggan", "Paket", "Status", "Berlangganan", "Tagihan lunas", "Jumlah tagihan", "Total tagihan (Rp)", "Total dibayar (Rp)", "Tunggakan (Rp)", "Bayar terakhir"],
    rows
  )
}

// ── Detail ───────────────────────────────────────────────────
const filteredHistory = computed(() => {
  const rows = historyRows.value
  if (historyFilter.value === "paid") return rows.filter(r => r.hasPayment)
  if (historyFilter.value === "outstanding") return rows.filter(r => r.outstanding > 0)
  return rows
})

// Jejak 12 tagihan terakhir (lama → baru) untuk strip visual
const timeline = computed(() => historyRows.value.slice(0, 12).reverse())

function selectCustomer(c) {
  if (selectedCustomer.value?.id === c.id) return
  historyFilter.value = "all"
  openCustomer(c)
}

const STATUS_LABEL = { paid: "Lunas", partial: "Sebagian", unpaid: "Belum bayar" }

function exportHistory() {
  const c = selectedCustomer.value
  if (!c) return
  const rows = historyRows.value.map(r => [
    r.month, r.amount, r.paidAmount, r.outstanding, STATUS_LABEL[r.status] || r.status, r.paidAt ? formatDate(r.paidAt) : "", paymentSource(r)
  ])
  const slug = c.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
  downloadCsv(`riwayat-${slug}`, ["Bulan", "Tagihan (Rp)", "Dibayar (Rp)", "Sisa (Rp)", "Status", "Tanggal bayar", "Keterangan"], rows)
}

// ── Layout ───────────────────────────────────────────────────
const wideQuery = window.matchMedia("(min-width: 1100px)")
const isWide = ref(wideQuery.matches)
const onWide = (e) => { isWide.value = e.matches }
wideQuery.addEventListener("change", onWide)
onBeforeUnmount(() => wideQuery.removeEventListener("change", onWide))

// Deep link: /reports/customer-payments?customer=<id>
watch(customers, (list) => {
  const id = route.query.customer
  if (typeof id !== "string" || selectedCustomer.value) return
  const c = list.find(x => x.id === id)
  if (c) selectCustomer(c)
})

onMounted(loadCustomers)
</script>

<template>
  <div class="cp" :class="{ 'cp--detail': selectedCustomer && isWide }">
    <div class="cp-main">
      <div v-if="loading" class="card state"><div class="spinner"></div><p>Memuat data pelanggan…</p></div>

      <div v-else-if="error && !selectedCustomer" class="card state state--err">
        <PhWarningCircle size="22" weight="bold" />
        <p>Gagal memuat laporan: {{ error }}</p>
        <button type="button" class="btn-outline" @click="loadCustomers">Coba lagi</button>
      </div>

      <template v-else>
        <!-- KPI -->
        <div class="kpis">
          <div class="kpi">
            <span class="kpi__label">Pelanggan</span>
            <span class="kpi__value num">{{ overview.total }}</span>
            <span class="kpi__sub">{{ overview.active }} aktif · {{ overview.paidCustomers }} pernah bayar</span>
          </div>
          <div class="kpi kpi--dark">
            <span class="kpi__label">Total diterima</span>
            <span class="kpi__value kpi__value--green num">{{ formatRupiah(overview.totalPaid) }}</span>
            <span class="kpi__sub">sepanjang riwayat tagihan</span>
          </div>
          <div class="kpi">
            <span class="kpi__label">Total tunggakan</span>
            <span class="kpi__value num" :class="{ 'kpi__value--red': overview.outstanding > 0 }">{{ formatRupiah(overview.outstanding) }}</span>
            <span class="kpi__sub">{{ overview.debtors }} pelanggan</span>
          </div>
          <div class="kpi">
            <span class="kpi__label">Tagihan lunas</span>
            <span class="kpi__value num">{{ overview.paidRate }}%</span>
            <span class="bar" aria-hidden="true"><span :style="{ width: overview.paidRate + '%' }"></span></span>
            <span class="kpi__sub">{{ overview.paidCount }} dari {{ overview.invoiceCount }} tagihan</span>
          </div>
        </div>

        <!-- Toolbar -->
        <div class="toolbar">
          <SearchInput v-model="search" placeholder="Cari nama, paket, atau no HP…" class="toolbar__search" />
          <select v-model="sortBy" class="toolbar__select" aria-label="Urutkan">
            <option value="name">Urut nama A–Z</option>
            <option value="paid">Total dibayar terbesar</option>
            <option value="debt">Tunggakan terbesar</option>
            <option value="last">Bayar terakhir paling lama</option>
          </select>
          <button type="button" class="btn-outline" :disabled="!filteredCustomers.length" @click="exportSummary">
            <PhDownloadSimple size="16" weight="bold" /> Unduh Excel
          </button>
        </div>
        <FilterChips :options="statusOptions" v-model="statusFilter" />

        <!-- Tabel (desktop) -->
        <div class="card card--flush">
          <div class="tbl-wrap">
            <table class="tbl">
              <thead>
                <tr>
                  <th scope="col">Pelanggan</th>
                  <th scope="col" class="col-hide">Berlangganan</th>
                  <th scope="col">Tagihan lunas</th>
                  <th scope="col" class="t-right">Total dibayar</th>
                  <th scope="col" class="t-right">Tunggakan</th>
                  <th scope="col" class="col-hide">Bayar terakhir</th>
                  <th scope="col" aria-label="Buka"></th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="c in filteredCustomers"
                  :key="c.id"
                  tabindex="0"
                  :class="{ 'is-selected': selectedCustomer?.id === c.id, 'is-inactive': !c.isActive }"
                  @click="selectCustomer(c)"
                  @keydown.enter="selectCustomer(c)"
                >
                  <td>
                    <div class="who">
                      <span class="avatar">{{ initials(c.name) }}</span>
                      <span class="who__text">
                        <span class="who__name">{{ c.name }}</span>
                        <span class="who__sub">{{ c.productName }}<template v-if="!c.isActive"> · Nonaktif</template></span>
                      </span>
                    </div>
                  </td>
                  <td class="col-hide nowrap">{{ c.durationLabel }}</td>
                  <td>
                    <div class="ratio">
                      <span class="num">{{ c.paidCount }}/{{ c.invoiceCount }}</span>
                      <span class="bar bar--sm" aria-hidden="true"><span :style="{ width: pct(c.paidCount, c.invoiceCount) + '%' }"></span></span>
                    </div>
                  </td>
                  <td class="t-right num nowrap">{{ formatRupiah(c.totalPaid) }}</td>
                  <td class="t-right num nowrap" :class="c.outstanding > 0 ? 'txt-red' : 'txt-muted'">{{ c.outstanding > 0 ? formatRupiah(c.outstanding) : '–' }}</td>
                  <td class="col-hide nowrap txt-muted">{{ lastPaymentLabel(c) }}</td>
                  <td class="t-right"><PhCaretRight size="14" weight="bold" class="txt-muted" /></td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- Kartu (mobile) -->
          <ul class="mlist">
            <li v-for="c in filteredCustomers" :key="c.id">
              <button type="button" class="mrow" @click="selectCustomer(c)">
                <span class="avatar">{{ initials(c.name) }}</span>
                <span class="mrow__main">
                  <span class="who__name">{{ c.name }}</span>
                  <span class="who__sub">{{ c.productName }} · lunas {{ c.paidCount }}/{{ c.invoiceCount }} · {{ lastPaymentLabel(c) }}</span>
                </span>
                <span class="mrow__amt">
                  <span class="num">{{ formatRupiah(c.totalPaid) }}</span>
                  <span v-if="c.outstanding > 0" class="txt-red num">−{{ formatRupiah(c.outstanding) }}</span>
                </span>
              </button>
            </li>
          </ul>

          <p v-if="!filteredCustomers.length" class="state txt-muted">Tidak ada pelanggan yang cocok.</p>
          <p v-else class="tbl-foot">Menampilkan {{ filteredCustomers.length }} dari {{ customers.length }} pelanggan</p>
        </div>
      </template>
    </div>

    <!-- Detail: panel kanan (desktop) / sheet (layar kecil) -->
    <component
      :is="isWide ? 'aside' : SheetModal"
      v-if="selectedCustomer"
      v-bind="isWide ? { class: 'card cp-detail', 'aria-label': 'Riwayat pembayaran pelanggan' } : { modelValue: true, title: 'Riwayat pembayaran', 'onUpdate:modelValue': closeDetail }"
    >
      <div class="dt">
        <div class="dt__head">
          <span class="avatar avatar--lg">{{ initials(selectedCustomer.name) }}</span>
          <div class="dt__id">
            <div class="dt__name">{{ selectedCustomer.name }}</div>
            <div class="dt__meta">{{ selectedCustomer.productName }} · gabung {{ formatDate(selectedCustomer.joinDate) }} · {{ selectedCustomer.durationLabel }}</div>
          </div>
          <StatusBadge :variant="selectedCustomer.isActive ? 'active' : 'inactive'" />
          <button v-if="isWide" type="button" class="icon-btn" aria-label="Tutup detail" @click="closeDetail"><PhX size="16" /></button>
        </div>

        <div v-if="loadingHistory" class="state"><div class="spinner"></div><p>Memuat riwayat…</p></div>
        <div v-else-if="error" class="state state--err"><PhWarningCircle size="20" weight="bold" /><p>Gagal memuat riwayat: {{ error }}</p></div>

        <template v-else-if="historyTotals">
          <div class="dt__stats">
            <div><span>Total tagihan</span><b class="num">{{ formatRupiah(historyTotals.totalBilled) }}</b></div>
            <div><span>Total dibayar</span><b class="num txt-green">{{ formatRupiah(historyTotals.totalPaid) }}</b></div>
            <div><span>Tunggakan</span><b class="num" :class="{ 'txt-red': historyTotals.outstanding > 0 }">{{ formatRupiah(historyTotals.outstanding) }}</b></div>
            <div><span>Tagihan lunas</span><b class="num">{{ historyTotals.paidCount }}/{{ historyTotals.invoiceCount }}</b></div>
          </div>

          <div v-if="timeline.length" class="tl">
            <div class="tl__head">
              <span>Jejak {{ timeline.length }} tagihan terakhir</span>
              <span class="tl__legend"><i class="paid"></i>Lunas <i class="partial"></i>Sebagian <i class="unpaid"></i>Belum</span>
            </div>
            <div class="tl__cells">
              <span
                v-for="r in timeline"
                :key="r.id"
                class="tl__cell"
                :class="r.status"
                :title="`${formatMonthId(r.month)}: ${formatRupiah(r.paidAmount)} / ${formatRupiah(r.amount)}`"
              >{{ r.month.slice(5) }}</span>
            </div>
          </div>

          <div class="dt__actions">
            <router-link
              v-if="historyTotals.outstanding > 0 && selectedCustomer.isActive"
              :to="{ path: '/payments', query: { customer: selectedCustomer.id } }"
              class="btn-primary"
            ><PhWallet size="16" weight="bold" /> Terima pembayaran</router-link>
            <button type="button" class="btn-outline" :disabled="!historyRows.length" @click="exportHistory">
              <PhDownloadSimple size="16" weight="bold" /> Unduh riwayat
            </button>
          </div>

          <div class="dt__filter">
            <FilterChips :options="historyOptions" v-model="historyFilter" />
          </div>

          <ul class="hist">
            <li v-for="row in filteredHistory" :key="row.id" class="hist__row">
              <div class="hist__top">
                <b>{{ formatMonthId(row.month) }}</b>
                <StatusBadge :variant="row.status" />
              </div>
              <div class="hist__nums">
                <span>Tagihan <b class="num">{{ formatRupiah(row.amount) }}</b></span>
                <span>Dibayar <b class="num txt-green">{{ formatRupiah(row.paidAmount) }}</b></span>
                <span v-if="row.outstanding > 0">Sisa <b class="num txt-red">{{ formatRupiah(row.outstanding) }}</b></span>
              </div>
              <div v-if="row.hasPayment" class="hist__meta">{{ paymentSource(row) }}<template v-if="row.paidAt"> · {{ formatDate(row.paidAt) }}</template></div>
            </li>
          </ul>
          <p v-if="!filteredHistory.length" class="state txt-muted">
            {{ historyRows.length ? 'Tidak ada tagihan pada filter ini.' : 'Pelanggan ini belum punya catatan tagihan.' }}
          </p>
        </template>
      </div>
    </component>
  </div>
</template>

<style scoped>
.num { font-variant-numeric: tabular-nums; }
.t-right { text-align: right !important; }
.nowrap { white-space: nowrap; }
.txt-red { color: var(--color-red); }
.txt-green { color: var(--color-green-hover); }
.txt-muted { color: var(--color-text-secondary); }

.cp { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; align-items: start; max-width: 1400px; }
.cp--detail { grid-template-columns: minmax(0, 1fr) 400px; }
.cp-main { display: flex; flex-direction: column; gap: 14px; min-width: 0; }

.card { background: var(--color-card-bg); border: 1px solid var(--color-card-border); border-radius: var(--radius-card-lg); padding: 18px 20px; box-shadow: none; }
.card--flush { padding: 0; overflow: hidden; }

/* KPI */
.kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.kpi { display: flex; flex-direction: column; gap: 4px; padding: 16px 18px; border-radius: var(--radius-card-lg); background: var(--color-card-bg); border: 1px solid var(--color-card-border); min-width: 0; }
.kpi--dark { background: var(--color-dark-surface); border-color: var(--color-dark-surface); }
.kpi__label { font-size: 13px; font-weight: 600; color: var(--color-text-secondary); }
.kpi--dark .kpi__label, .kpi--dark .kpi__sub { color: var(--color-dark-surface-text); }
.kpi__value { font-size: 22px; font-weight: 800; color: var(--color-text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.kpi__value--green { color: #6EE7B7; }
.kpi__value--red { color: var(--color-red); }
.kpi__sub { font-size: 12px; color: var(--color-text-secondary); }
.bar { display: block; height: 6px; border-radius: 99px; background: var(--color-chip-bg); overflow: hidden; }
.bar span { display: block; height: 100%; border-radius: 99px; background: var(--color-green); }
.bar--sm { width: 64px; height: 5px; }

/* Toolbar */
.toolbar { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.toolbar__search { flex: 1; min-width: 220px; }
.toolbar__select { width: auto; height: 40px; padding: 0 12px; border-radius: 10px; border: 1px solid var(--color-card-border); background: var(--color-card-bg); font-family: inherit; font-size: 13px; font-weight: 600; color: var(--color-text-primary); }
.btn-outline { display: inline-flex; align-items: center; gap: 8px; height: 40px; padding: 0 14px; border-radius: 10px; border: 1px solid var(--color-card-border); background: var(--color-card-bg); color: var(--color-text-primary); font-size: 13px; font-weight: 700; white-space: nowrap; }
.btn-outline:disabled { opacity: .45; cursor: not-allowed; }
.btn-primary { display: inline-flex; align-items: center; gap: 8px; height: 40px; padding: 0 14px; border-radius: 10px; background: var(--color-green); color: #FFFFFF; font-size: 13px; font-weight: 700; text-decoration: none; white-space: nowrap; }
.btn-primary:hover { background: var(--color-green-hover); }
.icon-btn { width: 32px; height: 32px; padding: 0; border-radius: 8px; border: 1px solid var(--color-card-border); background: var(--color-card-bg); color: var(--color-text-tertiary); display: flex; align-items: center; justify-content: center; flex-shrink: 0; }

/* Tabel */
.tbl-wrap { overflow-x: auto; }
.tbl { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 14px; }
.tbl th { text-align: left; font-size: 12px; font-weight: 600; color: var(--color-text-secondary); background: #FAFAFB; padding: 10px 16px; border-bottom: 1px solid var(--color-card-border); white-space: nowrap; }
.tbl td { padding: 10px 16px; border-bottom: 1px solid var(--color-divider); vertical-align: middle; }
.tbl tbody tr { cursor: pointer; transition: background .12s; }
.tbl tbody tr:hover { background: var(--color-surface); }
.tbl tbody tr:focus-visible { outline: 2px solid var(--color-green); outline-offset: -2px; }
.tbl tbody tr.is-selected { background: var(--color-green-tint); }
.tbl tbody tr.is-inactive .who__name { color: var(--color-text-secondary); }
.tbl-foot { margin: 0; padding: 10px 16px; font-size: 12px; color: var(--color-text-secondary); border-top: 1px solid var(--color-divider); }

.who { display: flex; align-items: center; gap: 10px; min-width: 0; }
.who__text { display: flex; flex-direction: column; min-width: 0; }
.who__name { font-weight: 700; color: var(--color-text-primary); white-space: nowrap; }
.who__sub { white-space: nowrap; }
.who__sub { font-size: 12px; color: var(--color-text-secondary); }
.avatar { width: 36px; height: 36px; border-radius: 10px; background: var(--color-chip-bg); color: var(--color-text-tertiary); font-size: 12px; font-weight: 700; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.avatar--lg { width: 44px; height: 44px; border-radius: 12px; background: var(--color-green-tint); color: var(--color-green-hover); font-size: 14px; }
.ratio { display: flex; align-items: center; gap: 8px; }

.mlist { display: none; list-style: none; margin: 0; padding: 0; }
.mrow { display: flex; align-items: center; gap: 10px; width: 100%; padding: 12px 14px; border-radius: 0; background: none; border-bottom: 1px solid var(--color-divider); text-align: left; font-weight: 400; }
.mrow__main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.mrow__main .who__sub { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mrow__amt { display: flex; flex-direction: column; align-items: flex-end; font-size: 13px; font-weight: 700; color: var(--color-text-primary); }
.mrow__amt .txt-red { font-size: 12px; }

/* Detail */
.cp-detail { position: sticky; top: 0; max-height: calc(100vh - 68px - 48px); overflow-y: auto; padding: 18px; }
.dt { display: flex; flex-direction: column; gap: 14px; }
.dt__head { display: flex; align-items: flex-start; gap: 12px; }
.dt__id { flex: 1; min-width: 0; }
.dt__name { font-size: 17px; font-weight: 800; color: var(--color-text-primary); }
.dt__meta { font-size: 12px; color: var(--color-text-secondary); }
.dt__stats { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.dt__stats div { display: flex; flex-direction: column; gap: 2px; padding: 10px 12px; border-radius: 12px; background: var(--color-surface); }
.dt__stats span { font-size: 12px; color: var(--color-text-secondary); }
.dt__stats b { font-size: 15px; color: var(--color-text-primary); }
.dt__stats b.txt-green { color: var(--color-green-hover); }
.dt__stats b.txt-red { color: var(--color-red); }
.dt__actions { display: flex; gap: 8px; flex-wrap: wrap; }
.dt__filter { overflow-x: auto; }

.tl { display: flex; flex-direction: column; gap: 8px; }
.tl__head { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; font-size: 12px; font-weight: 600; color: var(--color-text-secondary); }
.tl__legend { display: inline-flex; align-items: center; gap: 4px; font-weight: 500; }
.tl__legend i { display: inline-block; width: 9px; height: 9px; border-radius: 3px; margin-left: 6px; }
.tl__cells { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 4px; }
.tl__cell { height: 30px; border-radius: 6px; display: flex; align-items: center; justify-content: center; font-size: 10px; font-weight: 700; }
.paid { background: var(--color-green); color: #FFFFFF; }
.partial { background: var(--color-orange-tint); color: var(--color-orange-text); box-shadow: inset 0 0 0 1px var(--color-orange-icon); }
.unpaid { background: var(--color-red-tint); color: var(--color-red); box-shadow: inset 0 0 0 1px var(--color-red); }

.hist { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; border-top: 1px solid var(--color-divider); }
.hist__row { display: flex; flex-direction: column; gap: 4px; padding: 10px 2px; border-bottom: 1px solid var(--color-divider); }
.hist__top { display: flex; justify-content: space-between; align-items: center; font-size: 14px; color: var(--color-text-primary); }
.hist__nums { display: flex; gap: 14px; flex-wrap: wrap; font-size: 12px; color: var(--color-text-secondary); }
.hist__nums b { color: var(--color-text-primary); }
.hist__nums b.txt-green { color: var(--color-green-hover); }
.hist__nums b.txt-red { color: var(--color-red); }
.hist__meta { font-size: 12px; color: var(--color-text-secondary); }

.state { padding: 32px 16px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 10px; color: var(--color-text-secondary); font-size: 13px; margin: 0; }
.state--err { color: var(--color-red); }
.spinner { width: 28px; height: 28px; border-radius: 50%; border: 3px solid var(--color-card-border); border-top-color: var(--color-green); animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

/* Panel detail terbuka: kolom sekunder disembunyikan, KPI 2 kolom */
.cp--detail .col-hide { display: none; }
@media (max-width: 1600px) {
  .cp--detail .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 1024px) {
  .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 768px) {
  .tbl-wrap { display: none; }
  .mlist { display: block; }
  .kpi__value { font-size: 18px; }
  .toolbar__search { flex-basis: 100%; }
  .toolbar__select { flex: 1; }
}
</style>
