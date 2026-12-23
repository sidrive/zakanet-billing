<script setup>
// Halaman bersama untuk Pendapatan Lain (revenues) & Pengeluaran (expenses).
// Sebelumnya Revenues.vue dan Expenses.vue berisi logika yang ~95% sama; perbedaannya
// sekarang hanya di KIND_CONFIG di bawah. Service, validasi & field yang disimpan tetap.
import { ref, computed, onMounted, onBeforeUnmount } from "vue"
import { PhCaretLeft, PhCaretRight, PhDownloadSimple, PhGear, PhPlus, PhTrash, PhMagnifyingGlass } from "@phosphor-icons/vue"
import { getExpenses, addExpense, updateExpense, deleteExpense } from "@/services/expenseService"
import { getRevenues, addRevenue, updateRevenue, deleteRevenue } from "@/services/revenueService"
import { getCategories, addCategory, deleteCategory } from "@/services/categoryService"
import SheetModal from "@/components/SheetModal.vue"
import LedgerForm from "./LedgerForm.vue"
import { useToast } from "@/composables/useToast"
import { toMonthKey, toDateKey, shiftMonth, formatMonthId } from "@/utils/date"
import { downloadCsv } from "@/utils/csv"

const props = defineProps({
  kind: { type: String, required: true, validator: v => ["expense", "revenue"].includes(v) },
})

const KIND_CONFIG = {
  expense: {
    title: "Pengeluaran", noun: "pengeluaran", addLabel: "Catat pengeluaran",
    defaultCategory: "Operasional", sign: "−", tone: "red",
    list: getExpenses, add: addExpense, update: updateExpense, remove: deleteExpense,
    blank: () => ({ is_isp_bill: false }),
    fromItem: (item) => ({ is_isp_bill: item.is_isp_bill ?? false }),
  },
  revenue: {
    title: "Pendapatan Lain", noun: "pendapatan", addLabel: "Catat pendapatan",
    defaultCategory: "Penjualan Perangkat", sign: "+", tone: "green",
    list: getRevenues, add: addRevenue, update: updateRevenue, remove: deleteRevenue,
    blank: () => ({ payer_name: "" }),
    fromItem: (item) => ({ payer_name: item.payer_name || "" }),
  },
}
const cfg = KIND_CONFIG[props.kind]
const { showToast } = useToast()

// ── Data ───────────────────────────────────────────────────
const items = ref([])
const categories = ref([])
const loading = ref(true)
const loadError = ref("")

async function loadData() {
  loadError.value = ""
  try {
    const [list, cats] = await Promise.all([cfg.list(), getCategories(props.kind)])
    items.value = list
    categories.value = cats
    if (!addForm.value.category && cats.length) addForm.value.category = cats[0].name
  } catch (err) {
    console.error(`Gagal memuat data ${cfg.noun}/kategori:`, err)
    loadError.value = err.message || "Gagal memuat data"
  } finally {
    loading.value = false
  }
}

const toDate = (ts) => {
  if (!ts) return null
  const d = ts.toDate ? ts.toDate() : new Date(ts)
  return isNaN(d) ? null : d
}
const rp = (n) => "Rp " + Number(n || 0).toLocaleString("id-ID")
const fmtDate = (ts) => {
  const d = toDate(ts)
  return d ? d.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" }) : "-"
}

// ── Periode ────────────────────────────────────────────────
const thisMonth = toMonthKey()
const period = ref(thisMonth) // "YYYY-MM" | "all"
const monthOf = (item) => { const d = toDate(item.date); return d ? toMonthKey(d) : "" }

const periodOptions = computed(() => {
  const set = new Set([thisMonth])
  items.value.forEach(i => { const m = monthOf(i); if (m) set.add(m) })
  return [...set].sort().reverse()
})
const canPrev = computed(() => period.value !== "all" && periodOptions.value.some(m => m < period.value))
const canNext = computed(() => period.value !== "all" && period.value < thisMonth)
function step(delta) { if (period.value !== "all") period.value = shiftMonth(period.value, delta) }
const periodLabel = computed(() => period.value === "all" ? "Semua periode" : formatMonthId(period.value))

// ── Filter ─────────────────────────────────────────────────
const search = ref("")
const filterCategory = ref("all")

const periodItems = computed(() =>
  period.value === "all" ? items.value : items.value.filter(i => monthOf(i) === period.value)
)

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  return periodItems.value.filter(item => {
    const matchSearch = !q ||
      (item.description || "").toLowerCase().includes(q) ||
      (item.category || "").toLowerCase().includes(q) ||
      (item.payer_name || "").toLowerCase().includes(q) ||
      (item.note || "").toLowerCase().includes(q)
    const matchCategory = filterCategory.value === "all" || item.category === filterCategory.value
    return matchSearch && matchCategory
  })
})

const sum = (list) => list.reduce((a, i) => a + (Number(i.amount) || 0), 0)
const total = computed(() => sum(periodItems.value))
const prevTotal = computed(() =>
  period.value === "all" ? null : sum(items.value.filter(i => monthOf(i) === shiftMonth(period.value, -1)))
)
const diff = computed(() => prevTotal.value === null ? null : total.value - prevTotal.value)
const ispTotal = computed(() => sum(periodItems.value.filter(i => i.is_isp_bill)))
const ispUnpaid = computed(() => periodItems.value.filter(i => i.is_isp_bill && !i.is_paid).length)

const PALETTE = ["#059669", "#2563EB", "#EA580C", "#7C3AED", "#0891B2", "#DB2777", "#65A30D", "#6B7280"]
const composition = computed(() => {
  const map = new Map()
  periodItems.value.forEach(i => map.set(i.category, (map.get(i.category) || 0) + (Number(i.amount) || 0)))
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([name, amount], idx) => ({
      name, amount,
      pct: total.value > 0 ? (amount / total.value) * 100 : 0,
      color: PALETTE[idx % PALETTE.length],
    }))
})

// ── Form tambah (panel kanan / sheet di layar kecil) ───────
const blankForm = () => ({
  id: "",
  category: categories.value?.[0]?.name || cfg.defaultCategory,
  description: "",
  amount: "",
  date: toDateKey(),
  payment_method: "Tunai",
  note: "",
  ...cfg.blank(),
})
const addForm = ref(blankForm())
const addError = ref("")
const isAddSheetOpen = ref(false)
const isSubmitting = ref(false)

function validate(f) {
  if (!f.description || !f.amount || !f.date) return "Keterangan, nominal, dan tanggal wajib diisi."
  if (Number(f.amount) <= 0) return "Nominal harus lebih besar dari 0."
  return ""
}

async function submitAdd(keepOpen) {
  if (isSubmitting.value) return
  addError.value = validate(addForm.value)
  if (addError.value) return
  isSubmitting.value = true
  try {
    await cfg.add(addForm.value)
    showToast(`${cfg.title} berhasil dicatat`)
    const { category, date, payment_method } = addForm.value
    addForm.value = { ...blankForm(), category, date, payment_method }
    if (!keepOpen) isAddSheetOpen.value = false
    // tampilkan bulan transaksi yang baru dicatat
    if (period.value !== "all") period.value = date.slice(0, 7)
    await loadData()
  } catch (err) {
    console.error(`Gagal menambah ${cfg.noun}:`, err)
    addError.value = err.message || `Gagal menambah ${cfg.noun}`
  } finally {
    isSubmitting.value = false
  }
}

// ── Form ubah ──────────────────────────────────────────────
const editForm = ref(null)
const editError = ref("")
const isEditOpen = ref(false)

function openEdit(item) {
  const d = toDate(item.date)
  editForm.value = {
    id: item.id,
    category: item.category,
    description: item.description,
    amount: item.amount,
    date: d ? toDateKey(d) : toDateKey(),
    payment_method: item.payment_method || "Tunai",
    note: item.note || "",
    ...cfg.fromItem(item),
  }
  editError.value = ""
  isEditOpen.value = true
}

async function submitEdit() {
  if (isSubmitting.value) return
  editError.value = validate(editForm.value)
  if (editError.value) return
  isSubmitting.value = true
  try {
    await cfg.update(editForm.value.id, editForm.value)
    isEditOpen.value = false
    showToast(`Perubahan ${cfg.noun} disimpan`)
    await loadData()
  } catch (err) {
    console.error(`Gagal mengupdate ${cfg.noun}:`, err)
    editError.value = err.message || `Gagal mengupdate ${cfg.noun}`
  } finally {
    isSubmitting.value = false
  }
}

async function removeItem() {
  if (!confirm(`Yakin ingin menghapus catatan ${cfg.noun} ini?`)) return
  try {
    await cfg.remove(editForm.value.id)
    isEditOpen.value = false
    showToast(`${cfg.title} dihapus`)
    await loadData()
  } catch (err) {
    console.error(`Gagal menghapus ${cfg.noun}:`, err)
    editError.value = err.message || `Gagal menghapus ${cfg.noun}`
  }
}

// ── Kategori ───────────────────────────────────────────────
const isCategoryOpen = ref(false)
const newCategoryName = ref("")
const categoryError = ref("")

async function handleAddCategory() {
  if (isSubmitting.value) return
  categoryError.value = ""
  if (!newCategoryName.value.trim()) { categoryError.value = "Nama kategori wajib diisi"; return }
  isSubmitting.value = true
  try {
    await addCategory(props.kind, newCategoryName.value)
    newCategoryName.value = ""
    categories.value = await getCategories(props.kind)
    showToast("Kategori baru ditambahkan")
  } catch (err) {
    categoryError.value = err.message || "Gagal menambah kategori"
  } finally {
    isSubmitting.value = false
  }
}

async function handleRemoveCategory(id) {
  if (!confirm("Hapus kategori ini?")) return
  try {
    await deleteCategory(id)
    categories.value = await getCategories(props.kind)
    showToast("Kategori dihapus")
  } catch (err) {
    categoryError.value = "Gagal menghapus kategori"
  }
}

// ── Ekspor ─────────────────────────────────────────────────
function exportCsv() {
  const headers = ["Tanggal", "Keterangan", "Kategori", "Metode", "Nominal"]
  if (props.kind === "revenue") headers.splice(2, 0, "Pembeli")
  if (props.kind === "expense") headers.push("Tagihan ISP Pusat")
  headers.push("Catatan")
  const rows = filtered.value.map(i => {
    const d = toDate(i.date)
    const row = [d ? toDateKey(d) : "", i.description, i.category, i.payment_method, Number(i.amount) || 0]
    if (props.kind === "revenue") row.splice(2, 0, i.payer_name || "")
    if (props.kind === "expense") row.push(i.is_isp_bill ? (i.is_paid ? "Ya (sudah disetor)" : "Ya") : "")
    row.push(i.note || "")
    return row
  })
  downloadCsv(`${props.kind === "expense" ? "pengeluaran" : "pendapatan-lain"}-${period.value === "all" ? "semua" : period.value}`, headers, rows)
}

// ── Layout ─────────────────────────────────────────────────
const wideQuery = window.matchMedia("(min-width: 1180px)")
const isWide = ref(wideQuery.matches)
const onWide = (e) => { isWide.value = e.matches }
wideQuery.addEventListener("change", onWide)
onBeforeUnmount(() => wideQuery.removeEventListener("change", onWide))

onMounted(loadData)
</script>

<template>
  <div class="lp" :class="{ 'lp--wide': isWide }">
    <div class="lp-main">
      <!-- Toolbar -->
      <div class="lp-toolbar">
        <div class="period-nav">
          <button type="button" class="icon-btn" :disabled="!canPrev" aria-label="Bulan sebelumnya" @click="step(-1)">
            <PhCaretLeft size="16" weight="bold" />
          </button>
          <select v-model="period" class="lp-select" aria-label="Periode">
            <option v-for="m in periodOptions" :key="m" :value="m">{{ formatMonthId(m) }}</option>
            <option value="all">Semua periode</option>
          </select>
          <button type="button" class="icon-btn" :disabled="!canNext" aria-label="Bulan berikutnya" @click="step(1)">
            <PhCaretRight size="16" weight="bold" />
          </button>
        </div>
        <div class="lp-toolbar__end">
          <button type="button" class="btn-outline" @click="isCategoryOpen = true"><PhGear size="16" /> Kategori</button>
          <button type="button" class="btn-outline" :disabled="!filtered.length" @click="exportCsv"><PhDownloadSimple size="16" weight="bold" /> Unduh Excel</button>
          <button v-if="!isWide" type="button" class="btn-primary" @click="isAddSheetOpen = true"><PhPlus size="16" weight="bold" /> {{ cfg.addLabel }}</button>
        </div>
      </div>

      <!-- KPI -->
      <div class="lp-kpis">
        <div class="kpi">
          <span class="kpi__label">Total {{ periodLabel }}</span>
          <span class="kpi__value num" :class="`tone-${cfg.tone}`">{{ rp(total) }}</span>
        </div>
        <div class="kpi">
          <span class="kpi__label">Transaksi</span>
          <span class="kpi__value num">{{ periodItems.length }}</span>
        </div>
        <div v-if="diff !== null" class="kpi">
          <span class="kpi__label">Dibanding {{ formatMonthId(shiftMonth(period, -1)).split(' ')[0] }}</span>
          <span class="kpi__value num">{{ diff > 0 ? '+' : diff < 0 ? '−' : '' }} {{ rp(Math.abs(diff)) }}</span>
        </div>
        <div v-if="kind === 'expense'" class="kpi">
          <span class="kpi__label">Ditagihkan ke ISP Pusat</span>
          <span class="kpi__value num tone-orange">{{ rp(ispTotal) }}</span>
          <span class="kpi__hint">{{ ispUnpaid }} belum disetor</span>
        </div>
      </div>

      <!-- Komposisi -->
      <section v-if="composition.length" class="card comp">
        <div class="comp__head">
          <h2 class="card__title">Komposisi per kategori</h2>
          <button v-if="filterCategory !== 'all'" type="button" class="link-btn" @click="filterCategory = 'all'">Tampilkan semua</button>
        </div>
        <div class="comp__bar" role="img" :aria-label="composition.map(c => `${c.name} ${Math.round(c.pct)}%`).join(', ')">
          <span v-for="c in composition" :key="c.name" :style="{ flexGrow: c.amount, background: c.color }"></span>
        </div>
        <div class="comp__legend">
          <button
            v-for="c in composition"
            :key="c.name"
            type="button"
            class="comp__item"
            :class="{ 'is-on': filterCategory === c.name, 'is-dim': filterCategory !== 'all' && filterCategory !== c.name }"
            :aria-pressed="filterCategory === c.name"
            @click="filterCategory = filterCategory === c.name ? 'all' : c.name"
          >
            <span class="comp__dot" :style="{ background: c.color }"></span>
            <span class="comp__name">{{ c.name }}</span>
            <span class="comp__amt num">{{ rp(c.amount) }}</span>
          </button>
        </div>
      </section>

      <!-- Tabel -->
      <section class="card card--flush">
        <div class="tbl-head">
          <label class="search">
            <PhMagnifyingGlass size="16" />
            <input v-model="search" :placeholder="`Cari ${cfg.noun}…`" aria-label="Cari" />
          </label>
          <span class="muted">{{ filtered.length }} transaksi · {{ rp(sum(filtered)) }}</span>
        </div>

        <div v-if="loading" class="state"><div class="spinner"></div></div>
        <div v-else-if="loadError" class="state state--err">
          {{ loadError }} <button type="button" class="link-btn" @click="loadData">Coba lagi</button>
        </div>
        <template v-else>
          <table class="tbl">
            <thead>
              <tr>
                <th scope="col">Tanggal</th>
                <th scope="col">Keterangan</th>
                <th scope="col">Kategori</th>
                <th scope="col">Metode</th>
                <th scope="col" class="t-right">Nominal</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in filtered" :key="item.id" tabindex="0" @click="openEdit(item)" @keydown.enter="openEdit(item)">
                <td class="nowrap muted">{{ fmtDate(item.date) }}</td>
                <td>
                  <div class="desc">{{ item.description }}</div>
                  <div class="sub">
                    <span v-if="item.is_isp_bill" class="tag" :class="item.is_paid ? 'tag--green' : 'tag--orange'">
                      {{ item.is_paid ? 'ISP · disetor' : 'Tagihan ISP' }}
                    </span>
                    <span v-if="item.payer_name">{{ item.payer_name }}</span>
                    <span v-if="item.note" class="sub__note">{{ item.note }}</span>
                  </div>
                </td>
                <td><span class="cat">{{ item.category }}</span></td>
                <td class="muted">{{ item.payment_method }}</td>
                <td class="t-right num amt" :class="`tone-${cfg.tone}`">{{ cfg.sign }} {{ rp(item.amount) }}</td>
              </tr>
            </tbody>
          </table>

          <ul class="cards">
            <li v-for="item in filtered" :key="item.id">
              <button type="button" class="mcard" @click="openEdit(item)">
                <span class="mcard__main">
                  <span class="desc">{{ item.description }}</span>
                  <span class="sub">{{ fmtDate(item.date) }} · {{ item.category }} · {{ item.payment_method }}</span>
                </span>
                <span class="num amt" :class="`tone-${cfg.tone}`">{{ cfg.sign }} {{ rp(item.amount) }}</span>
              </button>
            </li>
          </ul>

          <p v-if="!filtered.length" class="state muted">
            {{ items.length ? `Tidak ada ${cfg.noun} yang cocok di ${periodLabel}.` : `Belum ada catatan ${cfg.noun}.` }}
          </p>
        </template>
      </section>
    </div>

    <!-- Panel catat (desktop) -->
    <aside v-if="isWide" class="card lp-side" :aria-label="cfg.addLabel">
      <h2 class="card__title">{{ cfg.addLabel }}</h2>
      <LedgerForm
        v-model="addForm"
        :kind="kind"
        :categories="categories"
        :submitting="isSubmitting"
        :error="addError"
        @submit="submitAdd"
        @manage-categories="isCategoryOpen = true"
      />
    </aside>

    <SheetModal v-if="!isWide" v-model="isAddSheetOpen" :title="cfg.addLabel">
      <LedgerForm
        v-model="addForm"
        :kind="kind"
        :categories="categories"
        :submitting="isSubmitting"
        :error="addError"
        @submit="submitAdd"
        @manage-categories="isCategoryOpen = true"
      />
    </SheetModal>

    <SheetModal v-model="isEditOpen" :title="`Ubah ${cfg.noun}`">
      <LedgerForm
        v-if="editForm"
        v-model="editForm"
        mode="edit"
        :kind="kind"
        :categories="categories"
        :submitting="isSubmitting"
        :error="editError"
        @submit="submitEdit"
        @remove="removeItem"
        @manage-categories="isCategoryOpen = true"
      />
    </SheetModal>

    <SheetModal v-model="isCategoryOpen" :title="`Kategori ${cfg.noun}`">
      <div class="cats">
        <form class="cats__add" @submit.prevent="handleAddCategory">
          <input v-model="newCategoryName" class="cats__input" placeholder="Nama kategori baru…" aria-label="Nama kategori baru" />
          <button type="submit" class="btn-primary" :disabled="isSubmitting">Tambah</button>
        </form>
        <p v-if="categoryError" class="cats__err" role="alert">{{ categoryError }}</p>
        <ul class="cats__list">
          <li v-for="cat in categories" :key="cat.id">
            <span>{{ cat.name }}</span>
            <button type="button" class="cats__del" :aria-label="`Hapus kategori ${cat.name}`" @click="handleRemoveCategory(cat.id)">
              <PhTrash size="15" />
            </button>
          </li>
        </ul>
      </div>
    </SheetModal>
  </div>
</template>

<style scoped>
.num { font-variant-numeric: tabular-nums; }
.t-right { text-align: right !important; }
.nowrap { white-space: nowrap; }
.muted { color: var(--color-text-secondary); font-size: 13px; }
.tone-red { color: var(--color-red); }
.tone-green { color: var(--color-green); }
.tone-orange { color: var(--color-orange-text); }

.lp { display: grid; grid-template-columns: minmax(0, 1fr); gap: 20px; align-items: start; max-width: 1320px; }
.lp--wide { grid-template-columns: minmax(0, 1fr) 360px; }
.lp-main { display: flex; flex-direction: column; gap: 14px; min-width: 0; }

.lp-toolbar { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
.lp-toolbar__end { display: flex; gap: 8px; flex-wrap: wrap; }
.period-nav { display: flex; align-items: center; gap: 6px; }
.icon-btn {
  width: 40px; height: 40px; padding: 0; border-radius: 10px;
  border: 1px solid var(--color-card-border); background: var(--color-card-bg); color: var(--color-text-primary);
  display: flex; align-items: center; justify-content: center;
}
.icon-btn:disabled { opacity: .4; cursor: not-allowed; }
.lp-select {
  width: auto; height: 40px; padding: 0 12px; border-radius: 10px;
  border: 1px solid var(--color-card-border); background: var(--color-card-bg);
  font-family: inherit; font-size: 14px; font-weight: 700; color: var(--color-text-primary);
}
.btn-outline, .btn-primary {
  display: inline-flex; align-items: center; gap: 8px; height: 40px; padding: 0 14px;
  border-radius: 10px; font-size: 13px; font-weight: 700;
}
.btn-outline { border: 1px solid var(--color-card-border); background: var(--color-card-bg); color: var(--color-text-primary); }
.btn-primary { background: var(--color-green); color: #FFFFFF; border: 1px solid var(--color-green); }
.btn-outline:disabled, .btn-primary:disabled { opacity: .45; cursor: not-allowed; }

.lp-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }
.kpi {
  display: flex; flex-direction: column; gap: 4px; padding: 14px 18px;
  border-radius: var(--radius-card-lg); background: var(--color-card-bg); border: 1px solid var(--color-card-border);
}
.kpi__label { font-size: 13px; font-weight: 600; color: var(--color-text-secondary); }
.kpi__value { font-size: 21px; font-weight: 800; color: var(--color-text-primary); }
.kpi__value.tone-red { color: var(--color-red); }
.kpi__value.tone-green { color: var(--color-green); }
.kpi__value.tone-orange { color: var(--color-orange-text); }
.kpi__hint { font-size: 12px; color: var(--color-text-secondary); }

.card {
  background: var(--color-card-bg); border: 1px solid var(--color-card-border);
  border-radius: var(--radius-card-lg); padding: 18px 20px;
}
.card--flush { padding: 0; overflow: hidden; }
.card__title { font-size: 15px; font-weight: 700; margin: 0; color: var(--color-text-primary); }
.link-btn { padding: 0; background: none; border-radius: 0; color: var(--color-green); font-size: 13px; font-weight: 700; }

.comp { display: flex; flex-direction: column; gap: 12px; }
.comp__head { display: flex; justify-content: space-between; align-items: center; }
.comp__bar { display: flex; gap: 3px; height: 12px; border-radius: 99px; overflow: hidden; }
.comp__bar span { flex-basis: 0; min-width: 4px; }
.comp__legend { display: flex; flex-wrap: wrap; gap: 6px; }
.comp__item {
  display: inline-flex; align-items: center; gap: 8px; height: 34px; padding: 0 12px;
  border-radius: var(--radius-pill); border: 1px solid var(--color-card-border); background: var(--color-card-bg);
  font-size: 12px; font-weight: 600; color: var(--color-text-primary);
}
.comp__item.is-on { border-color: var(--color-text-primary); box-shadow: inset 0 0 0 1px var(--color-text-primary); }
.comp__item.is-dim { opacity: .5; }
.comp__dot { width: 9px; height: 9px; border-radius: 3px; }
.comp__amt { color: var(--color-text-secondary); }

.tbl-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; padding: 14px 16px; border-bottom: 1px solid var(--color-card-border); }
.search {
  display: flex; align-items: center; gap: 8px; flex: 0 1 320px; height: 38px; padding: 0 12px;
  border-radius: 10px; background: var(--color-surface); color: var(--color-text-secondary);
}
.search input { flex: 1; min-width: 0; width: auto; border: 0; outline: 0; padding: 0; background: transparent; font-family: inherit; font-size: 13px; color: var(--color-text-primary); }

.tbl { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 14px; }
.tbl th {
  text-align: left; font-size: 12px; font-weight: 600; color: var(--color-text-secondary);
  background: #FAFAFB; padding: 10px 16px; border-bottom: 1px solid var(--color-card-border); white-space: nowrap;
}
.tbl td { padding: 11px 16px; border-bottom: 1px solid var(--color-divider); vertical-align: middle; }
.tbl tbody tr { cursor: pointer; }
.tbl tbody tr:hover, .tbl tbody tr:focus-visible { background: var(--color-surface); outline: 0; }
.tbl tbody tr:last-child td { border-bottom: 0; }
.desc { font-weight: 600; color: var(--color-text-primary); }
.sub { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; font-size: 12px; color: var(--color-text-secondary); margin-top: 2px; }
.sub__note { max-width: 280px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tag { font-size: 11px; font-weight: 700; padding: 1px 8px; border-radius: var(--radius-pill); }
.tag--orange { background: var(--color-orange-tint); color: var(--color-orange-text); }
.tag--green { background: var(--color-green-tint); color: var(--color-green-hover); }
.cat { display: inline-block; font-size: 12px; font-weight: 600; padding: 3px 10px; border-radius: var(--radius-pill); background: var(--color-chip-bg); color: var(--color-chip-text); white-space: nowrap; }
.amt { font-weight: 800; white-space: nowrap; }

.cards { display: none; list-style: none; margin: 0; padding: 8px; flex-direction: column; gap: 6px; }
.mcard {
  width: 100%; display: flex; align-items: center; gap: 12px; padding: 12px; border-radius: 12px;
  border: 1px solid var(--color-card-border); background: var(--color-card-bg); text-align: left; font-weight: 400; color: inherit;
}
.mcard__main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.mcard .sub { margin-top: 2px; }

.state { padding: 40px 16px; text-align: center; display: flex; justify-content: center; gap: 8px; }
.state--err { color: var(--color-red); font-size: 13px; }
.spinner { width: 28px; height: 28px; border-radius: 50%; border: 3px solid var(--color-card-border); border-top-color: var(--color-green); animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

.lp-side { position: sticky; top: 0; display: flex; flex-direction: column; gap: 14px; }

.cats { display: flex; flex-direction: column; gap: 12px; }
.cats__add { display: flex; gap: 8px; }
.cats__input { flex: 1; height: 44px; padding: 0 12px; border-radius: 12px; border: 1px solid var(--color-card-border); font-family: inherit; font-size: 14px; }
.cats__add .btn-primary { height: 44px; }
.cats__err { margin: 0; font-size: 13px; color: var(--color-red); }
.cats__list { list-style: none; margin: 0; padding: 0; }
.cats__list li { display: flex; justify-content: space-between; align-items: center; padding: 10px 0; border-bottom: 1px solid var(--color-divider); font-size: 14px; }
.cats__del { width: 34px; height: 34px; padding: 0; border-radius: 8px; background: var(--color-red-tint); color: var(--color-red); display: flex; align-items: center; justify-content: center; }

@media (max-width: 768px) {
  .tbl { display: none; }
  .cards { display: flex; }
  .lp-toolbar__end { width: 100%; }
  .lp-toolbar__end .btn-primary { flex: 1 1 100%; justify-content: center; order: -1; }
  .lp-toolbar__end .btn-outline { flex: 1; justify-content: center; }
  .lp-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .kpi { padding: 12px 14px; }
  .kpi__value { font-size: 17px; }
  .search { flex-basis: 100%; }
}
</style>
