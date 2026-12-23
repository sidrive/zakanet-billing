<script setup>
import { onMounted, computed, ref } from "vue"
import { useRoute } from "vue-router"
import { Line, Doughnut } from "vue-chartjs"
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
  ArcElement
} from "chart.js"
import { PhCaretLeft, PhCaretRight, PhPrinter, PhDownloadSimple, PhArrowRight, PhInfo } from "@phosphor-icons/vue"
import { useReports } from "../composables/useReports"
import StatusBadge from "@/components/StatusBadge.vue"
import SearchInput from "@/components/SearchInput.vue"
import { toMonthKey, shiftMonth, formatMonthId } from "@/utils/date"
import { terbilang } from "@/utils/terbilang"
import { downloadCsv } from "@/utils/csv"

ChartJS.register(
  CategoryScale, LinearScale, PointElement, LineElement,
  Title, Tooltip, Legend, Filler, ArcElement
)

const { loading, error, reportData, settlementData, detailRows, selectedMonth, loadReports, setMonth } = useReports()

const TAB_KEYS = ["pnl", "settlement", "analytics"]
const route = useRoute()
// ?tab=settlement dipakai tombol "Cetak nota setoran" di Dashboard
const activeTab = ref(TAB_KEYS.includes(route.query.tab) ? route.query.tab : "pnl")
const trendView = ref("daily")
const detailSearch = ref("")
const detailStatusFilter = ref("all")

const reportTabs = [
  { key: "pnl", label: "Laba Rugi" },
  { key: "settlement", label: "Nota Setoran" },
  { key: "analytics", label: "Analitik" },
]

const STATUS_LABEL = { paid: "Lunas", partial: "Partial", unpaid: "Belum Bayar" }
const CHART_COLORS = ["#059669", "#2563EB", "#93C5FD", "#EA580C", "#DC2626", "#7C3AED"]

onMounted(() => loadReports(selectedMonth.value))

// ── Formatters ──────────────────────────────────────────────
const formatRupiah = (val) => "Rp " + new Intl.NumberFormat("id-ID").format(val || 0)

const formatDate = (ts) => {
  if (!ts) return "-"
  const d = ts?.toDate ? ts.toDate() : new Date(ts)
  if (isNaN(d)) return "-"
  return d.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" })
}

const periodLabel = computed(() => formatMonthId(selectedMonth.value))

const printedAtLabel = computed(() =>
  new Date().toLocaleString("id-ID", { day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })
)

// ── Periode ────────────────────────────────────────────────
const thisMonth = toMonthKey()
const periodOptions = computed(() =>
  Array.from({ length: 12 }, (_, i) => {
    const value = shiftMonth(thisMonth, -i)
    return { value, label: formatMonthId(value) }
  })
)
const oldestMonth = computed(() => periodOptions.value[periodOptions.value.length - 1].value)
const canPrev = computed(() => selectedMonth.value > oldestMonth.value)
const canNext = computed(() => selectedMonth.value < thisMonth)

function stepMonth(delta) {
  const next = shiftMonth(selectedMonth.value, delta)
  if (next > thisMonth || next < oldestMonth.value) return
  setMonth(next)
}

// ── Ringkasan & laba rugi ──────────────────────────────────
const s = computed(() => reportData.value?.summary)

// Bagi hasil 0 padahal ada omzet = sudah dibayar & tercatat di Pengeluaran
// (lihat isIspShareExpense di reportService).
const ispShareAlreadyPaid = computed(() => s.value && s.value.baseIspShare === 0 && s.value.totalOmzet > 0)

const collectionRate = computed(() =>
  s.value?.totalOmzet > 0 ? Math.round((s.value.totalTerbayar / s.value.totalOmzet) * 100) : 0
)

const pnlSections = computed(() => {
  if (!s.value) return []
  return [
    {
      key: "rev", no: "1", title: "Pendapatan", tone: "green",
      rows: [
        { label: "Tagihan internet (pembayaran pelanggan)", value: s.value.totalTerbayar },
        { label: "Pendapatan lain (penjualan & jasa)", value: s.value.totalRevenuesMonth },
      ],
      totalLabel: "Total kas masuk", total: s.value.totalGrossRevenue,
    },
    {
      key: "isp", no: "2", title: "Kewajiban ke ISP Pusat", tone: "orange",
      rows: [
        {
          label: `Bagi hasil 50% × omzet tagihan ${formatRupiah(s.value.totalOmzet)}`,
          value: s.value.baseIspShare,
          note: ispShareAlreadyPaid.value ? "Sudah disetor — tercatat di Pengeluaran" : "",
        },
        { label: "Jasa teknisi / biaya pusat", value: s.value.totalIspBillExpensesMonth },
      ],
      totalLabel: "Total kewajiban bulan ini", total: s.value.totalIspObligation,
    },
    {
      key: "local", no: "3", title: "Beban operasional lokal", tone: "red",
      rows: [{ label: "Listrik, sewa, gaji & operasional lokal", value: s.value.totalLocalExpensesMonth }],
      totalLabel: "Total operasional lokal", total: s.value.totalLocalExpensesMonth,
    },
  ]
})

const kpis = computed(() => {
  if (!s.value) return []
  return [
    { label: "Kas masuk", value: s.value.totalGrossRevenue, hint: `${collectionRate.value}% tagihan tertagih` },
    { label: "Wajib setor ISP Pusat", value: s.value.totalIspObligation, hint: "Bagi hasil + jasa teknisi" },
    { label: "Operasional lokal", value: s.value.totalLocalExpensesMonth, hint: "Dari modul Pengeluaran" },
    { label: "Laba bersih", value: s.value.netProfit, hint: "Estimasi", dark: true },
  ]
})

// ── Nota setoran ───────────────────────────────────────────
const notaNumber = computed(() => {
  const [y, m] = selectedMonth.value.split("-")
  return `ZN/SET/${y}/${m}`
})

const ispTechTotal = computed(() =>
  (settlementData.value?.ispTechExpenses || []).reduce((sum, e) => sum + (Number(e.amount) || 0), 0)
)

// ── Grafik ─────────────────────────────────────────────────
const lineChartData = computed(() => {
  if (!reportData.value) return null
  const trend = trendView.value === "daily" ? reportData.value.dailyTrend : reportData.value.monthlyTrend
  return {
    labels: trend.labels,
    datasets: [{
      label: "Pendapatan",
      data: trend.data,
      borderColor: "#059669",
      backgroundColor: "rgba(5, 150, 105, 0.10)",
      borderWidth: 2.5,
      fill: true, tension: 0.3, cubicInterpolationMode: "monotone",
      pointRadius: 2.5, pointHoverRadius: 6,
      pointBackgroundColor: "#059669",
      pointBorderColor: "#fff", pointBorderWidth: 2
    }]
  }
})

const shortRupiah = (val) => {
  if (val >= 1000000) return (val / 1000000).toLocaleString("id-ID", { maximumFractionDigits: 1 }) + " jt"
  if (val >= 1000) return (val / 1000).toFixed(0) + " rb"
  return String(val)
}

const lineChartOptions = {
  responsive: true, maintainAspectRatio: false,
  interaction: { intersect: false, mode: "index" },
  plugins: {
    legend: { display: false },
    tooltip: {
      backgroundColor: "#111318", padding: 10, cornerRadius: 8,
      callbacks: { label: (ctx) => "  " + formatRupiah(ctx.raw) }
    }
  },
  scales: {
    x: { grid: { display: false }, ticks: { font: { size: 11 }, color: "#6B6E76" } },
    y: {
      grid: { color: "rgba(0,0,0,0.05)" },
      border: { display: false },
      ticks: { font: { size: 11 }, color: "#6B6E76", callback: (val) => shortRupiah(val) }
    }
  }
}

const donutChartData = computed(() => {
  if (!reportData.value?.packageDist?.length) return null
  return {
    labels: reportData.value.packageDist.map(p => p.name),
    datasets: [{
      data: reportData.value.packageDist.map(p => p.count),
      backgroundColor: CHART_COLORS, borderWidth: 0, hoverOffset: 6
    }]
  }
})

const donutChartOptions = {
  responsive: true, maintainAspectRatio: false,
  plugins: {
    legend: { display: false },
    tooltip: { callbacks: { label: (ctx) => `  ${ctx.label}: ${ctx.parsed} pelanggan` } }
  },
  cutout: "68%"
}

// ── Detail transaksi ───────────────────────────────────────
const detailFilterOptions = computed(() => {
  const rows = detailRows.value
  const count = (st) => rows.filter(r => r.status === st).length
  return [
    { key: "all", label: "Semua", count: rows.length },
    { key: "paid", label: "Lunas", count: count("paid") },
    { key: "partial", label: "Partial", count: count("partial") },
    { key: "unpaid", label: "Belum Bayar", count: count("unpaid") },
  ]
})

const filteredDetailRows = computed(() => {
  const keyword = detailSearch.value.toLowerCase().trim()
  return detailRows.value.filter(row => {
    const matchName = !keyword || (row.customer_name || "").toLowerCase().includes(keyword)
    const matchStatus = detailStatusFilter.value === "all" || row.status === detailStatusFilter.value
    return matchName && matchStatus
  })
})

const paymentMethod = (row) => {
  if (row.status === "unpaid") return "-"
  return row.auto_subscribed ? "Auto dari saldo" : "Manual"
}

// ── Aksi: cetak & unduh ────────────────────────────────────
function printReport() {
  window.print()
}

function exportCsv() {
  const period = selectedMonth.value
  if (activeTab.value === "pnl") {
    const rows = []
    for (const sec of pnlSections.value) {
      for (const r of sec.rows) rows.push([`${sec.no}. ${sec.title}`, r.label, r.value])
      rows.push([`${sec.no}. ${sec.title}`, sec.totalLabel, sec.total])
    }
    rows.push(["Hasil", "Laba bersih", s.value.netProfit])
    downloadCsv(`laba-rugi-${period}`, ["Bagian", "Keterangan", "Nominal (Rp)"], rows)
  } else if (activeTab.value === "settlement") {
    const rows = [
      ["A. Bagi hasil", "Total omzet tagihan pelanggan", "", s.value.totalOmzet],
      ["A. Bagi hasil", "Porsi bagi hasil ISP Pusat (50%)", "", settlementData.value.baseIspShare],
      ...settlementData.value.ispTechExpenses.map(e => ["B. Jasa teknisi", e.description, formatDate(e.date), Number(e.amount) || 0]),
      ...settlementData.value.activePayables.map(p => ["C. Sisa hutang material", `${p.description} (${p.supplier_name || "-"})`, "", p.remaining]),
      ["Total", "Kewajiban setoran bulan ini (A + B)", "", s.value.totalIspObligation],
      ["Total", "Sisa hutang material (C)", "", s.value.totalPayablesMonth],
      ["Total", "Grand total wajib setor ke ISP Pusat", "", s.value.grandTotalIspObligation],
    ]
    downloadCsv(`nota-setoran-${period}`, ["Bagian", "Keterangan", "Tanggal", "Nominal (Rp)"], rows)
  } else {
    const rows = filteredDetailRows.value.map(r => [
      r.customer_name, r.month, r.amount, r.paid_amount, r.outstanding,
      STATUS_LABEL[r.status] || r.status, formatDate(r.paid_at), paymentMethod(r), r.balance, r.note === "-" ? "" : r.note
    ])
    downloadCsv(`transaksi-pelanggan-${period}`,
      ["Pelanggan", "Bulan", "Tagihan", "Dibayar", "Sisa", "Status", "Tanggal bayar", "Cara bayar", "Saldo", "Catatan"], rows)
  }
}
</script>

<template>
  <div class="rep">

    <!-- ── Toolbar ── -->
    <div class="rep-toolbar no-print">
      <div class="period-nav">
        <button type="button" class="icon-btn" :disabled="!canPrev || loading" aria-label="Bulan sebelumnya" @click="stepMonth(-1)">
          <PhCaretLeft size="16" weight="bold" />
        </button>
        <select class="period-select" :value="selectedMonth" aria-label="Periode laporan" @change="setMonth($event.target.value)">
          <option v-for="opt in periodOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
        </select>
        <button type="button" class="icon-btn" :disabled="!canNext || loading" aria-label="Bulan berikutnya" @click="stepMonth(1)">
          <PhCaretRight size="16" weight="bold" />
        </button>
      </div>

      <div class="seg" role="tablist" aria-label="Jenis laporan">
        <button
          v-for="t in reportTabs"
          :key="t.key"
          type="button"
          role="tab"
          :aria-selected="activeTab === t.key"
          :class="{ 'seg--on': activeTab === t.key }"
          @click="activeTab = t.key"
        >{{ t.label }}</button>
      </div>

      <div class="rep-actions">
        <button type="button" class="btn-outline" :disabled="!reportData || loading" @click="exportCsv">
          <PhDownloadSimple size="16" weight="bold" /> Unduh Excel
        </button>
        <button type="button" class="btn-dark" :disabled="!reportData || loading || activeTab === 'analytics'" @click="printReport">
          <PhPrinter size="16" weight="bold" /> Cetak PDF
        </button>
      </div>
    </div>

    <div v-if="loading" class="state-card no-print">
      <div class="spinner"></div>
      <p>Memuat laporan {{ periodLabel }}…</p>
    </div>

    <div v-else-if="error" class="state-card state-card--error no-print">
      <p>Gagal memuat data: {{ error }}</p>
      <button type="button" class="btn-outline" @click="loadReports(selectedMonth)">Coba lagi</button>
    </div>

    <template v-else-if="reportData">
      <!-- KPI -->
      <div class="kpi-grid no-print">
        <div v-for="k in kpis" :key="k.label" class="kpi" :class="{ 'kpi--dark': k.dark }">
          <span class="kpi__label">{{ k.label }}</span>
          <span class="kpi__value num" :class="{ 'is-neg': k.value < 0 }">{{ formatRupiah(k.value) }}</span>
          <span class="kpi__hint">{{ k.hint }}</span>
        </div>
      </div>

      <!-- ================= LABA RUGI ================= -->
      <div v-if="activeTab === 'pnl'" class="pnl-layout">
        <article class="doc print-area">
          <header class="doc__head">
            <div>
              <div class="doc__eyebrow">Laporan Laba Rugi</div>
              <h2 class="doc__title">Zakanet · {{ periodLabel }}</h2>
            </div>
            <div class="doc__meta">Dibuat {{ printedAtLabel }}</div>
          </header>

          <section v-for="sec in pnlSections" :key="sec.key" class="doc__section">
            <h3 class="doc__section-title" :class="`tone-${sec.tone}`">{{ sec.no }} · {{ sec.title }}</h3>
            <table class="stmt num">
              <tbody>
                <tr v-for="r in sec.rows" :key="r.label">
                  <th scope="row">
                    {{ r.label }}
                    <span v-if="r.note" class="stmt__note"><PhInfo size="12" weight="bold" /> {{ r.note }}</span>
                  </th>
                  <td>{{ formatRupiah(r.value) }}</td>
                </tr>
              </tbody>
              <tfoot>
                <tr><th scope="row">{{ sec.totalLabel }}</th><td>{{ formatRupiah(sec.total) }}</td></tr>
              </tfoot>
            </table>
          </section>

          <div class="net" :class="s.netProfit >= 0 ? 'net--profit' : 'net--loss'">
            <div>
              <div class="net__title">{{ s.netProfit >= 0 ? 'Laba bersih' : 'Rugi bersih' }}</div>
              <div class="net__sub">Kas masuk − (kewajiban ISP Pusat + operasional lokal)</div>
            </div>
            <div class="net__value num">{{ formatRupiah(s.netProfit) }}</div>
          </div>

          <p class="doc__foot">Sisa hutang material {{ formatRupiah(s.totalPayablesMonth) }} tidak dikurangkan dari laba — lihat Nota Setoran bagian C.</p>
        </article>

        <aside class="side no-print">
          <div class="panel">
            <h3 class="panel__title">Indikator penagihan</h3>
            <div class="meter">
              <div class="meter__bar"><span :style="{ width: Math.min(collectionRate, 100) + '%' }"></span></div>
              <span class="meter__label num"><b>{{ collectionRate }}%</b> tertagih</span>
            </div>
            <dl class="facts num">
              <div><dt>Omzet tagihan</dt><dd>{{ formatRupiah(s.totalOmzet) }}</dd></div>
              <div><dt>Terbayar</dt><dd>{{ formatRupiah(s.totalTerbayar) }}</dd></div>
              <div><dt>Piutang bulan ini</dt><dd class="is-red">{{ formatRupiah(s.totalPiutang) }}</dd></div>
              <div><dt>Auto-bayar dari saldo</dt><dd>{{ s.autoPayRate }}%</dd></div>
            </dl>
            <router-link to="/reports/customer-payments" class="panel__link">
              Riwayat pembayaran per pelanggan <PhArrowRight size="14" weight="bold" />
            </router-link>
          </div>

          <div class="panel">
            <h3 class="panel__title">Pendapatan 12 bulan</h3>
            <div class="mini-chart">
              <Line :data="{ labels: reportData.monthlyTrend.labels, datasets: [{ data: reportData.monthlyTrend.data, borderColor: '#059669', backgroundColor: 'rgba(5,150,105,.1)', fill: true, tension: .35, pointRadius: 0, borderWidth: 2 }] }" :options="{ ...lineChartOptions, scales: { x: { display: false }, y: { display: false } } }" />
            </div>
          </div>
        </aside>
      </div>

      <!-- ================= NOTA SETORAN ================= -->
      <div v-if="activeTab === 'settlement'" class="nota-wrap">
        <article class="nota print-area">
          <header class="nota__head">
            <div class="nota__brand">
              <span class="nota__logo">Zn</span>
              <div>
                <div class="nota__brand-name">ZAKANET</div>
                <div class="nota__brand-sub">Billing ISP · Mitra ISP Pusat</div>
              </div>
            </div>
            <div class="nota__title-box">
              <h2 class="nota__title">Nota Rekonsiliasi &amp; Setoran</h2>
              <div class="nota__no num">No. {{ notaNumber }}</div>
            </div>
          </header>

          <div class="nota__info">
            <div><span>Ditujukan ke</span><b>ISP Pusat</b></div>
            <div><span>Periode</span><b>{{ periodLabel }}</b></div>
            <div><span>Dicetak</span><b>{{ printedAtLabel }}</b></div>
          </div>

          <section class="nota__section">
            <h3>A. Bagi hasil tagihan pelanggan</h3>
            <table class="ntable num">
              <thead><tr><th scope="col">Keterangan</th><th scope="col" class="t-right">Nominal</th></tr></thead>
              <tbody>
                <tr><td>Total omzet tagihan pelanggan bulan ini</td><td class="t-right">{{ formatRupiah(s.totalOmzet) }}</td></tr>
                <tr>
                  <td>Porsi bagi hasil ISP Pusat (50%)<span v-if="ispShareAlreadyPaid" class="ntable__note"> · sudah disetor, tercatat di Pengeluaran</span></td>
                  <td class="t-right">{{ formatRupiah(settlementData.baseIspShare) }}</td>
                </tr>
              </tbody>
              <tfoot><tr><td>Subtotal A</td><td class="t-right">{{ formatRupiah(settlementData.baseIspShare) }}</td></tr></tfoot>
            </table>
          </section>

          <section class="nota__section">
            <h3>B. Tagihan jasa teknisi / biaya pusat</h3>
            <table v-if="settlementData.ispTechExpenses.length" class="ntable num">
              <thead><tr><th scope="col">Tanggal</th><th scope="col">Keterangan</th><th scope="col" class="t-right">Nominal</th></tr></thead>
              <tbody>
                <tr v-for="item in settlementData.ispTechExpenses" :key="item.id">
                  <td class="nowrap">{{ formatDate(item.date) }}</td>
                  <td>{{ item.description }}</td>
                  <td class="t-right">{{ formatRupiah(item.amount) }}</td>
                </tr>
              </tbody>
              <tfoot><tr><td>Subtotal B</td><td><br></td><td class="t-right">{{ formatRupiah(ispTechTotal) }}</td></tr></tfoot>
            </table>
            <p v-else class="nota__empty">Tidak ada tagihan teknisi bulan ini.</p>
          </section>

          <section class="nota__section">
            <h3>C. Sisa hutang material / perangkat</h3>
            <table v-if="settlementData.activePayables.length" class="ntable num">
              <thead><tr><th scope="col">Material / barang</th><th scope="col">Supplier</th><th scope="col" class="t-right">Sisa hutang</th></tr></thead>
              <tbody>
                <tr v-for="item in settlementData.activePayables" :key="item.id">
                  <td>{{ item.description }}</td>
                  <td>{{ item.supplier_name || '-' }}</td>
                  <td class="t-right">{{ formatRupiah(item.remaining) }}</td>
                </tr>
              </tbody>
              <tfoot><tr><td>Subtotal C</td><td><br></td><td class="t-right">{{ formatRupiah(s.totalPayablesMonth) }}</td></tr></tfoot>
            </table>
            <p v-else class="nota__empty">Tidak ada sisa hutang material.</p>
          </section>

          <div class="nota__sum num">
            <div class="nota__sum-row"><span>Kewajiban setoran bulan ini (A + B)</span><b>{{ formatRupiah(s.totalIspObligation) }}</b></div>
            <div class="nota__sum-row"><span>Sisa hutang material (C)</span><b>{{ formatRupiah(s.totalPayablesMonth) }}</b></div>
            <div class="nota__grand">
              <div>
                <div class="nota__grand-label">Grand total wajib setor ke ISP Pusat</div>
                <div class="nota__terbilang">Terbilang: {{ terbilang(s.grandTotalIspObligation) }}</div>
              </div>
              <div class="nota__grand-value">{{ formatRupiah(s.grandTotalIspObligation) }}</div>
            </div>
          </div>

          <div class="nota__sign">
            <div><span>Dibuat oleh,</span><span class="nota__sign-line">Admin Zakanet</span></div>
            <div><span>Diterima oleh,</span><span class="nota__sign-line">ISP Pusat</span></div>
          </div>
        </article>
      </div>

      <!-- ================= ANALITIK ================= -->
      <div v-if="activeTab === 'analytics'" class="ana">
        <div class="charts">
          <div class="panel panel--chart">
            <div class="panel__head">
              <h3 class="panel__title">Tren pendapatan</h3>
              <div class="seg seg--sm" role="group" aria-label="Rentang grafik">
                <button type="button" :class="{ 'seg--on': trendView === 'daily' }" @click="trendView = 'daily'">Harian</button>
                <button type="button" :class="{ 'seg--on': trendView === 'monthly' }" @click="trendView = 'monthly'">12 bulan</button>
              </div>
            </div>
            <div class="chart-body">
              <Line v-if="lineChartData" :data="lineChartData" :options="lineChartOptions" />
            </div>
          </div>

          <div class="charts__side">
            <div class="panel">
              <h3 class="panel__title">Distribusi paket</h3>
              <div v-if="donutChartData" class="donut">
                <div class="donut__canvas"><Doughnut :data="donutChartData" :options="donutChartOptions" /></div>
                <ul class="legend">
                  <li v-for="(item, idx) in reportData.packageDist" :key="item.name">
                    <span class="legend__dot" :style="{ background: CHART_COLORS[idx % CHART_COLORS.length] }"></span>
                    <span class="legend__name">{{ item.name }}</span>
                    <span class="num legend__val">{{ item.count }} · {{ item.percentage }}%</span>
                  </li>
                </ul>
              </div>
              <p v-else class="muted">Belum ada data paket.</p>
            </div>

            <div class="panel">
              <h3 class="panel__title">Saldo deposit terbesar</h3>
              <ul v-if="reportData.topCustomers.length" class="toplist">
                <li v-for="c in reportData.topCustomers" :key="c.id">
                  <span>{{ c.name }}</span><span class="num">{{ formatRupiah(c.balance) }}</span>
                </li>
              </ul>
              <p v-else class="muted">Belum ada pelanggan dengan saldo.</p>
            </div>
          </div>
        </div>

        <div class="panel panel--flush">
          <div class="detail-head">
            <div>
              <h3 class="panel__title">Transaksi pelanggan · {{ periodLabel }}</h3>
              <p class="muted">Tagihan dan pembayaran periode ini</p>
            </div>
            <SearchInput v-model="detailSearch" placeholder="Cari nama pelanggan…" class="detail-head__search" />
          </div>
          <div class="chips" role="group" aria-label="Filter status">
            <button
              v-for="opt in detailFilterOptions"
              :key="opt.key"
              type="button"
              class="chip"
              :class="{ 'chip--on': detailStatusFilter === opt.key }"
              @click="detailStatusFilter = opt.key"
            >{{ opt.label }} <span class="num chip__count">{{ opt.count }}</span></button>
          </div>

          <div class="dtable-wrap">
            <table class="dtable">
              <thead>
                <tr>
                  <th scope="col">Pelanggan</th>
                  <th scope="col" class="t-right">Tagihan</th>
                  <th scope="col" class="t-right">Dibayar</th>
                  <th scope="col" class="t-right">Sisa</th>
                  <th scope="col">Status</th>
                  <th scope="col">Dibayar pada</th>
                  <th scope="col" class="t-right">Saldo</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in filteredDetailRows" :key="row.id">
                  <td>
                    <div class="dname">{{ row.customer_name }}</div>
                    <div v-if="row.note && row.note !== '-'" class="dsub">{{ row.note }}</div>
                  </td>
                  <td class="t-right num">{{ formatRupiah(row.amount) }}</td>
                  <td class="t-right num" :class="row.paid_amount > 0 ? 'is-green' : 'is-muted'">{{ formatRupiah(row.paid_amount) }}</td>
                  <td class="t-right num" :class="row.outstanding > 0 ? 'is-red' : 'is-muted'">{{ row.outstanding > 0 ? formatRupiah(row.outstanding) : '–' }}</td>
                  <td><StatusBadge :variant="row.status" /></td>
                  <td class="nowrap">
                    <div>{{ row.status === 'unpaid' ? '–' : formatDate(row.paid_at) }}</div>
                    <div v-if="row.status !== 'unpaid'" class="dsub">{{ paymentMethod(row) }}</div>
                  </td>
                  <td class="t-right num" :class="row.balance > 0 ? 'is-green' : 'is-muted'">{{ row.balance > 0 ? formatRupiah(row.balance) : '–' }}</td>
                </tr>
              </tbody>
              <tfoot v-if="filteredDetailRows.length">
                <tr>
                  <td>Total {{ filteredDetailRows.length }} tagihan</td>
                  <td class="t-right num">{{ formatRupiah(filteredDetailRows.reduce((a, r) => a + r.amount, 0)) }}</td>
                  <td class="t-right num">{{ formatRupiah(filteredDetailRows.reduce((a, r) => a + r.paid_amount, 0)) }}</td>
                  <td class="t-right num">{{ formatRupiah(filteredDetailRows.reduce((a, r) => a + r.outstanding, 0)) }}</td>
                  <td><br></td><td><br></td><td><br></td>
                </tr>
              </tfoot>
            </table>
            <p v-if="!filteredDetailRows.length" class="muted empty">Tidak ada transaksi yang cocok.</p>
          </div>

          <!-- Kartu untuk layar kecil -->
          <div class="dcards">
            <div v-for="row in filteredDetailRows" :key="row.id" class="dcard">
              <div class="dcard__top">
                <span class="dname">{{ row.customer_name }}</span>
                <StatusBadge :variant="row.status" />
              </div>
              <div class="dcard__grid num">
                <div><span>Tagihan</span><b>{{ formatRupiah(row.amount) }}</b></div>
                <div><span>Dibayar</span><b :class="row.paid_amount > 0 ? 'is-green' : 'is-muted'">{{ formatRupiah(row.paid_amount) }}</b></div>
                <div><span>Sisa</span><b :class="row.outstanding > 0 ? 'is-red' : 'is-muted'">{{ formatRupiah(row.outstanding) }}</b></div>
                <div><span>Dibayar pada</span><b>{{ row.status === 'unpaid' ? '–' : formatDate(row.paid_at) }}</b></div>
              </div>
            </div>
            <p v-if="!filteredDetailRows.length" class="muted empty">Tidak ada transaksi yang cocok.</p>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
/* Aturan @media print global ada di src/assets/style/base.css (.print-area / .no-print). */
.num { font-variant-numeric: tabular-nums; }
.t-right { text-align: right !important; }
.nowrap { white-space: nowrap; }
.muted { font-size: 13px; color: var(--color-text-secondary); }
.empty { text-align: center; padding: 32px 16px; }
.is-red { color: var(--color-red); }
.is-green { color: var(--color-green); }
.is-muted { color: var(--color-text-secondary); }

.rep { display: flex; flex-direction: column; gap: 18px; max-width: 1240px; }

/* ── Toolbar ── */
.rep-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.period-nav { display: flex; align-items: center; gap: 6px; }

.icon-btn {
  width: 40px; height: 40px; padding: 0;
  border-radius: 10px; border: 1px solid var(--color-card-border);
  background: var(--color-card-bg); color: var(--color-text-primary);
  display: flex; align-items: center; justify-content: center;
}
.icon-btn:disabled { opacity: .4; cursor: not-allowed; }

.period-select {
  width: auto; height: 40px; padding: 0 12px;
  border-radius: 10px; border: 1px solid var(--color-card-border);
  background: var(--color-card-bg);
  font-family: inherit; font-size: 14px; font-weight: 700; color: var(--color-text-primary);
}

.seg { display: flex; gap: 4px; padding: 4px; border-radius: 12px; background: #E4E5E9; }
.seg button {
  height: 34px; padding: 0 14px; border-radius: 9px;
  background: transparent; color: var(--color-text-quaternary);
  font-size: 13px; font-weight: 700; white-space: nowrap;
}
.seg .seg--on { background: #FFFFFF; color: var(--color-text-primary); box-shadow: 0 1px 3px rgba(0,0,0,.1); }
.seg--sm button { height: 30px; padding: 0 12px; font-size: 12px; }

.rep-actions { display: flex; gap: 8px; margin-left: auto; }

.btn-outline, .btn-dark {
  display: flex; align-items: center; gap: 8px;
  height: 40px; padding: 0 14px; border-radius: 10px; font-size: 13px;
}
.btn-outline { border: 1px solid var(--color-card-border); background: var(--color-card-bg); color: var(--color-text-primary); }
.btn-dark { background: var(--color-dark-surface); color: #FFFFFF; }
.btn-outline:disabled, .btn-dark:disabled { opacity: .45; cursor: not-allowed; }

/* ── States ── */
.state-card {
  display: flex; flex-direction: column; align-items: center; gap: 14px;
  padding: 72px 20px; border-radius: var(--radius-card-lg);
  background: var(--color-card-bg); border: 1px solid var(--color-card-border);
  color: var(--color-text-secondary); font-size: 14px;
}
.state-card--error { color: var(--color-red); }
.spinner {
  width: 34px; height: 34px; border-radius: 50%;
  border: 4px solid var(--color-card-border); border-top-color: var(--color-green);
  animation: spin 1s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spinner { animation-duration: 3s; } }

/* ── KPI ── */
.kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
.kpi {
  display: flex; flex-direction: column; gap: 4px;
  padding: 16px 18px; border-radius: var(--radius-card-lg);
  background: var(--color-card-bg); border: 1px solid var(--color-card-border);
}
.kpi__label { font-size: 13px; font-weight: 600; color: var(--color-text-secondary); }
.kpi__value { font-size: 22px; font-weight: 800; }
.kpi__value.is-neg { color: var(--color-red); }
.kpi__hint { font-size: 12px; color: var(--color-text-secondary); }
.kpi--dark { background: var(--color-dark-surface); border-color: var(--color-dark-surface); }
.kpi--dark .kpi__label, .kpi--dark .kpi__hint { color: var(--color-dark-surface-text); }
.kpi--dark .kpi__value { color: #6EE7B7; }
.kpi--dark .kpi__value.is-neg { color: #FCA5A5; }

/* ── Panels ── */
.panel {
  background: var(--color-card-bg); border: 1px solid var(--color-card-border);
  border-radius: var(--radius-card-lg); padding: 18px 20px;
  display: flex; flex-direction: column; gap: 12px; min-width: 0;
}
.panel--flush { padding: 0; gap: 0; overflow: hidden; }
.panel__head { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
.panel__title { font-size: 15px; font-weight: 700; }
.panel__link {
  display: flex; align-items: center; gap: 6px;
  font-size: 13px; font-weight: 700; color: var(--color-green); text-decoration: none;
}

/* ── Laba rugi ── */
.pnl-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(280px, 340px); gap: 20px; align-items: start; }

.doc {
  background: var(--color-card-bg); border: 1px solid var(--color-card-border);
  border-radius: var(--radius-card-lg); padding: 28px 32px;
  display: flex; flex-direction: column; gap: 22px;
}
.doc__head {
  display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; flex-wrap: wrap;
  border-bottom: 2px solid var(--color-text-primary); padding-bottom: 14px;
}
.doc__eyebrow { font-size: 12px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--color-text-secondary); }
.doc__title { font-size: 20px; font-weight: 800; margin-top: 4px; }
.doc__meta { font-size: 12px; color: var(--color-text-secondary); }

.doc__section-title { font-size: 13px; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; margin-bottom: 6px; }
.tone-green { color: var(--color-green-hover); }
.tone-orange { color: var(--color-orange-text); }
.tone-red { color: var(--color-red); }

.stmt { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 14px; }
.stmt th, .stmt td { padding: 10px 0; border-bottom: 1px solid var(--color-divider); vertical-align: top; }
.stmt th { text-align: left; font-weight: 500; color: var(--color-text-tertiary); padding-right: 16px; }
.stmt td { text-align: right; white-space: nowrap; }
.stmt tfoot th, .stmt tfoot td { border-bottom: 0; border-top: 1.5px solid var(--color-text-primary); font-weight: 800; color: var(--color-text-primary); padding-top: 12px; }
.stmt__note { display: flex; align-items: center; gap: 4px; margin-top: 4px; font-size: 12px; color: var(--color-green-hover); }

.net {
  display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap;
  padding: 18px 20px; border-radius: 14px;
}
.net--profit { background: var(--color-green-tint); color: var(--color-green-hover); }
.net--loss { background: var(--color-red-tint); color: var(--color-red); }
.net__title { font-size: 13px; font-weight: 800; text-transform: uppercase; letter-spacing: .04em; }
.net__sub { font-size: 12px; opacity: .9; }
.net__value { font-size: 28px; font-weight: 800; }
.doc__foot { font-size: 12px; color: var(--color-text-secondary); }

.side { display: flex; flex-direction: column; gap: 16px; }
.meter { display: flex; flex-direction: column; gap: 6px; }
.meter__bar { height: 10px; border-radius: 99px; background: var(--color-chip-bg); overflow: hidden; }
.meter__bar span { display: block; height: 100%; border-radius: 99px; background: var(--color-green); }
.meter__label { font-size: 13px; color: var(--color-text-secondary); }
.meter__label b { color: var(--color-text-primary); }

.facts { display: flex; flex-direction: column; gap: 8px; margin: 0; font-size: 13px; }
.facts div { display: flex; justify-content: space-between; gap: 12px; }
.facts dt { color: var(--color-text-secondary); }
.facts dd { margin: 0; font-weight: 700; }
.mini-chart { height: 110px; position: relative; }

/* ── Nota ── */
.nota-wrap { display: flex; justify-content: center; }
.nota {
  width: 100%; max-width: 820px; box-sizing: border-box;
  background: #FFFFFF; border: 1px solid var(--color-card-border); border-radius: var(--radius-card-lg);
  padding: 40px 44px; display: flex; flex-direction: column; gap: 20px; color: #14161A;
}
.nota__head {
  display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap;
  border-bottom: 3px solid #14161A; padding-bottom: 16px;
}
.nota__brand { display: flex; align-items: center; gap: 12px; }
.nota__logo {
  width: 44px; height: 44px; border-radius: 10px; background: #14161A; color: #FFFFFF;
  font-weight: 800; display: flex; align-items: center; justify-content: center;
}
.nota__brand-name { font-weight: 800; font-size: 16px; }
.nota__brand-sub { font-size: 12px; color: #3F444D; }
.nota__title-box { text-align: right; }
.nota__title { font-size: 18px; font-weight: 800; text-transform: uppercase; letter-spacing: .02em; }
.nota__no { font-size: 12px; color: #3F444D; }

.nota__info { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.nota__info div { border: 1px solid #D9DBE0; border-radius: 8px; padding: 10px 12px; display: flex; flex-direction: column; gap: 2px; }
.nota__info span { font-size: 11px; font-weight: 700; color: #3F444D; text-transform: uppercase; letter-spacing: .04em; }
.nota__info b { font-size: 13px; }

.nota__section h3 { font-size: 13px; font-weight: 800; margin-bottom: 6px; }
.ntable { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 13px; }
.ntable th { text-align: left; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: #3F444D; background: #F4F5F7; padding: 8px; border-bottom: 1px solid #14161A; }
.ntable td { padding: 8px; border-bottom: 1px solid #D9DBE0; }
.ntable tfoot td { font-weight: 800; border-bottom: 0; border-top: 1.5px solid #14161A; }
.ntable__note { color: #047857; font-size: 12px; }
.nota__empty { font-size: 13px; color: #5F6470; padding: 8px; border: 1px dashed #D9DBE0; border-radius: 8px; }

.nota__sum { display: flex; flex-direction: column; gap: 8px; font-size: 13px; }
.nota__sum-row { display: flex; justify-content: space-between; gap: 16px; }
.nota__grand {
  display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap;
  border: 2px solid #14161A; border-radius: 10px; padding: 14px 18px; margin-top: 4px;
}
.nota__grand-label { font-size: 12px; font-weight: 800; text-transform: uppercase; letter-spacing: .03em; }
.nota__terbilang { font-size: 12px; color: #3F444D; font-style: italic; }
.nota__terbilang::first-letter { text-transform: uppercase; }
.nota__grand-value { font-size: 22px; font-weight: 800; }

.nota__sign { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 40px; text-align: center; font-size: 12px; margin-top: 12px; }
.nota__sign div { display: flex; flex-direction: column; gap: 56px; }
.nota__sign-line { border-top: 1px solid #14161A; padding-top: 6px; font-weight: 700; }

/* ── Analitik ── */
.ana { display: flex; flex-direction: column; gap: 16px; }
.charts { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(280px, 1fr); gap: 16px; align-items: start; }
.charts__side { display: flex; flex-direction: column; gap: 16px; }
.chart-body { height: 300px; position: relative; }

.donut { display: flex; align-items: center; gap: 16px; }
.donut__canvas { width: 120px; height: 120px; flex-shrink: 0; position: relative; }
.legend { list-style: none; margin: 0; padding: 0; flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; font-size: 13px; }
.legend li { display: flex; align-items: center; gap: 8px; }
.legend__dot { width: 10px; height: 10px; border-radius: 3px; flex-shrink: 0; }
.legend__name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.legend__val { color: var(--color-text-secondary); }

.toplist { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; font-size: 13px; }
.toplist li { display: flex; justify-content: space-between; gap: 12px; padding: 7px 0; border-bottom: 1px solid var(--color-divider); }
.toplist li:last-child { border-bottom: 0; }
.toplist li span:last-child { font-weight: 700; color: var(--color-green); }

.detail-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; padding: 16px 20px 12px; }
.detail-head__search { flex: 0 1 300px; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 20px 14px; }
.chip {
  height: 34px; padding: 0 12px; border-radius: var(--radius-pill);
  border: 1px solid var(--color-card-border); background: #FFFFFF; color: var(--color-text-primary);
  font-size: 13px; font-weight: 600;
}
.chip__count { opacity: .7; }
.chip--on { background: var(--color-dark-surface); border-color: var(--color-dark-surface); color: #FFFFFF; }

.dtable-wrap { overflow-x: auto; border-top: 1px solid var(--color-card-border); }
.dtable { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 14px; }
.dtable th {
  text-align: left; font-size: 12px; font-weight: 600; color: var(--color-text-secondary);
  background: #FAFAFB; padding: 10px 14px; border-bottom: 1px solid var(--color-card-border); white-space: nowrap;
}
.dtable td { padding: 10px 14px; border-bottom: 1px solid var(--color-divider); vertical-align: middle; }
.dtable tbody tr:hover { background: var(--color-surface); }
.dtable tfoot td { font-weight: 800; border-bottom: 0; border-top: 1px solid var(--color-card-border); background: #FAFAFB; }
.dname { font-weight: 600; }
.dsub { font-size: 12px; color: var(--color-text-secondary); }

.dcards { display: none; flex-direction: column; gap: 8px; padding: 0 12px 12px; }
.dcard { border: 1px solid var(--color-card-border); border-radius: 12px; padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; }
.dcard__top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.dcard__grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.dcard__grid div { display: flex; flex-direction: column; }
.dcard__grid span { font-size: 11px; color: var(--color-text-secondary); }
.dcard__grid b { font-size: 13px; }

/* ── Responsif ── */
@media (max-width: 1100px) {
  .pnl-layout, .charts { grid-template-columns: minmax(0, 1fr); }
}

@media (max-width: 768px) {
  .rep-actions { margin-left: 0; width: 100%; }
  .rep-actions button { flex: 1; justify-content: center; }
  .seg { width: 100%; }
  .seg button { flex: 1; padding: 0 6px; font-size: 12px; }
  .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .kpi { padding: 12px 14px; }
  .kpi__value { font-size: 17px; }
  .doc, .nota { padding: 20px; }
  .nota__info { grid-template-columns: minmax(0, 1fr); }
  .nota__title-box { text-align: left; }
  .net__value { font-size: 22px; }
  .dtable-wrap { display: none; }
  .dcards { display: flex; }
}

/* Cetak: nota & laporan selalu tampil penuh tanpa bingkai kartu */
@media print {
  .doc, .nota { border: 0; border-radius: 0; padding: 0; max-width: none; }
  .net--profit, .net--loss, .nota, .nota * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}
</style>
