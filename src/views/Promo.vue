<script setup>
import { ref, computed, onMounted } from "vue"
import { PhDiceFive, PhTrophy, PhCheckCircle, PhClock, PhDownloadSimple, PhMagnifyingGlass, PhInfo } from "@phosphor-icons/vue"
import { toMonthKey } from "@/utils/date"
import { downloadCsv } from "@/utils/csv"
import { useToast } from "@/composables/useToast"
import {
  getPromoSettings, updatePromoSettings,
  toggleAutoDraw, seedPromoHistory, drawWinners,
  getWinnersForMonth, getAllWinners, getEligibleQueue
} from "../services/promoService"

const { showToast } = useToast()

// ── State ──────────────────────────────────────────────────
const loading        = ref(true)
const loadError      = ref("")
const isDrawing      = ref(false)
const actionError    = ref("")
const settings       = ref(null)
const currentWinners = ref([])
const eligibleQueue  = ref([])
const allWinners     = ref([])
const queueSearch    = ref("")
const discountInput  = ref("")
const isSavingSettings = ref(false)

const currentMonth = toMonthKey()

// ── Helpers ────────────────────────────────────────────────
const formatRupiah = (val) => "Rp " + new Intl.NumberFormat("id-ID").format(val || 0)

const monthLabel = (m) => {
  if (!m) return "-"
  const [y, mo] = m.split("-")
  return new Date(Number(y), Number(mo) - 1).toLocaleDateString("id-ID", { month: "long", year: "numeric" })
}

const formatJoinDate = (ts) => {
  if (!ts) return "Pelanggan lama"
  const d = ts.toDate ? ts.toDate() : new Date(ts)
  return "sejak " + d.toLocaleDateString("id-ID", { month: "short", year: "numeric" })
}

const initials = (name = "") =>
  name.split(" ").filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase() || "?"

// ── Computed ───────────────────────────────────────────────
const historyGrouped = computed(() => {
  const groups = {}
  allWinners.value.forEach(w => {
    if (!groups[w.month]) groups[w.month] = []
    groups[w.month].push(w)
  })
  return Object.entries(groups)
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([month, winners]) => ({
      month,
      winners,
      batch: winners[0]?.batch ?? 0,
      seeded: winners.every(w => w.seeded),
      total: winners.reduce((a, w) => a + (Number(w.discount_amount) || 0), 0),
    }))
})

const totalWinnersReal = computed(() => allWinners.value.filter(w => !w.seeded).length)
const totalDiscountGiven = computed(() => allWinners.value.reduce((a, w) => a + (Number(w.discount_amount) || 0), 0))

const isCurrentMonthDrawn = computed(() =>
  settings.value?.last_draw_month === currentMonth || currentWinners.value.length > 0
)

const currentBatch = computed(() => settings.value?.current_batch ?? 1)
// Pemenang yang sudah keluar di batch berjalan (batch 1 ikut menghitung data historis batch 0,
// sama seperti aturan eksklusi di promoService.getEligibleCustomers).
const wonInBatch = computed(() => {
  const batches = currentBatch.value <= 1 ? [0, 1] : [currentBatch.value]
  return allWinners.value.filter(w => batches.includes(w.batch ?? 0)).length
})
const batchTotal = computed(() => wonInBatch.value + eligibleQueue.value.length)
const batchPct = computed(() => batchTotal.value ? Math.round((wonInBatch.value / batchTotal.value) * 100) : 0)

const filteredQueue = computed(() => {
  const q = queueSearch.value.trim().toLowerCase()
  return eligibleQueue.value.filter(c => !q || (c.name || "").toLowerCase().includes(q))
})

// ── Data loader ────────────────────────────────────────────
async function loadAll() {
  const [s, winners, queue, history] = await Promise.all([
    getPromoSettings(),
    getWinnersForMonth(currentMonth),
    getEligibleQueue(currentMonth),
    getAllWinners()
  ])
  settings.value       = s
  currentWinners.value = winners
  eligibleQueue.value  = queue
  allWinners.value     = history
  discountInput.value  = s.discount_percent ?? 50
}

// ── Actions ────────────────────────────────────────────────
async function handleToggleAutoDraw() {
  actionError.value = ""
  const next = !settings.value.auto_draw_enabled
  try {
    await toggleAutoDraw(next)
    settings.value = { ...settings.value, auto_draw_enabled: next }
    showToast(next ? "Undian otomatis diaktifkan" : "Undian otomatis dimatikan")
  } catch (err) {
    actionError.value = err.message || "Gagal mengubah pengaturan"
  }
}

async function handleManualDraw() {
  if (isDrawing.value) return
  if (!confirm(`Jalankan undian ${monthLabel(currentMonth)} sekarang? Diskon langsung dipotong ke tagihan pemenang.`)) return
  actionError.value = ""
  isDrawing.value = true
  try {
    const result = await drawWinners(currentMonth)
    await loadAll()
    showToast(result.length ? `Undian selesai: ${result.length} pemenang` : "Tidak ada pelanggan yang memenuhi syarat")
  } catch (err) {
    console.error("Gagal menjalankan undian:", err)
    actionError.value = err.message || "Gagal menjalankan undian"
  } finally {
    isDrawing.value = false
  }
}

const discountInvalid = computed(() => {
  const num = Number(discountInput.value)
  return !num || num <= 0 || num > 100
})

async function handleSaveDiscount() {
  if (discountInvalid.value || isSavingSettings.value) return
  const num = Number(discountInput.value)
  isSavingSettings.value = true
  actionError.value = ""
  try {
    await updatePromoSettings({ discount_percent: num })
    settings.value = { ...settings.value, discount_percent: num }
    showToast("Pengaturan promo disimpan")
  } catch (err) {
    actionError.value = err.message || "Gagal menyimpan pengaturan"
  } finally {
    isSavingSettings.value = false
  }
}

function exportHistory() {
  const rows = allWinners.value.map(w => [
    w.month, w.customer_name, w.batch ?? 0, w.discount_percent ?? 50,
    Number(w.discount_amount) || 0,
    w.seeded ? "Data historis" : w.invoice_updated ? "Tagihan terpotong" : "Menunggu tagihan",
  ])
  downloadCsv("riwayat-pemenang-promo", ["Bulan", "Pemenang", "Batch", "Diskon (%)", "Nilai diskon (Rp)", "Status"], rows)
}

// ── Mount ──────────────────────────────────────────────────
onMounted(async () => {
  try {
    await seedPromoHistory() // idempoten — hanya berjalan sekali
    await loadAll()
  } catch (err) {
    console.error("Gagal memuat promo:", err)
    loadError.value = err.message || "Gagal memuat data promo"
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="pm">
    <div v-if="loading" class="state"><div class="spinner"></div><p>Memuat data promo…</p></div>
    <div v-else-if="loadError" class="state state--err">{{ loadError }}</div>

    <template v-else>
      <p v-if="actionError" class="err" role="alert">{{ actionError }}</p>

      <div class="pm-top">
        <!-- Undian bulan ini -->
        <section class="hero">
          <div class="hero__head">
            <div>
              <div class="hero__eyebrow">Undian {{ monthLabel(currentMonth) }}</div>
              <h2 class="hero__title">
                {{ currentWinners.length ? `${currentWinners.length} pemenang bulan ini` : isCurrentMonthDrawn ? 'Undian sudah dijalankan' : 'Undian belum dijalankan' }}
              </h2>
            </div>
            <span class="hero__status" :class="isCurrentMonthDrawn ? 'is-done' : 'is-wait'">
              <PhCheckCircle v-if="isCurrentMonthDrawn" size="14" weight="bold" />
              <PhClock v-else size="14" weight="bold" />
              {{ isCurrentMonthDrawn ? 'Sudah diundi' : 'Menunggu' }}
            </span>
          </div>

          <div v-if="currentWinners.length" class="winners">
            <div v-for="(w, idx) in currentWinners" :key="w.id" class="winner">
              <span class="winner__avatar">{{ initials(w.customer_name) }}</span>
              <span class="winner__info">
                <span class="winner__rank"><PhTrophy size="12" weight="fill" /> Pemenang {{ idx + 1 }}</span>
                <span class="winner__name">{{ w.customer_name }}</span>
                <span class="winner__disc">
                  Diskon {{ w.discount_percent ?? 50 }}%<template v-if="w.discount_amount > 0"> · {{ formatRupiah(w.discount_amount) }}</template>
                </span>
              </span>
              <span class="winner__state" :class="w.invoice_updated || w.seeded ? 'is-ok' : 'is-wait'">
                {{ w.invoice_updated ? 'Tagihan terpotong' : w.seeded ? 'Data historis' : 'Menunggu tagihan' }}
              </span>
            </div>
            <p v-if="currentWinners.length < 2" class="hero__note">Pelanggan yang memenuhi syarat tidak cukup untuk 2 pemenang.</p>
          </div>

          <div v-else class="hero__empty">
            <p>
              {{ settings?.auto_draw_enabled
                ? 'Undian otomatis aktif — berjalan saat Dashboard dibuka di bulan ini.'
                : 'Undian otomatis nonaktif — jalankan undian secara manual.' }}
            </p>
          </div>

          <div class="hero__actions">
            <button
              v-if="!isCurrentMonthDrawn"
              type="button"
              class="btn-light"
              :disabled="isDrawing || !eligibleQueue.length"
              @click="handleManualDraw"
            >
              <PhDiceFive size="18" weight="bold" />
              {{ isDrawing ? 'Mengundi…' : 'Jalankan undian sekarang' }}
            </button>
            <span class="hero__meta">{{ eligibleQueue.length }} pelanggan ikut diundi · diskon {{ settings?.discount_percent ?? 50 }}% dari tagihan bulan ini</span>
          </div>
        </section>

        <!-- Batch & pengaturan -->
        <div class="side">
          <section class="card">
            <h3 class="card__title">Batch #{{ currentBatch }}</h3>
            <div class="batch">
              <span class="batch__big num">{{ wonInBatch }}</span>
              <span class="batch__of num">/ {{ batchTotal }} sudah menang</span>
            </div>
            <span class="bar" aria-hidden="true"><span :style="{ width: batchPct + '%' }"></span></span>
            <p class="muted">{{ eligibleQueue.length }} pelanggan masih di daftar tunggu. Batch baru dimulai setelah semua pelanggan yang memenuhi syarat pernah menang.</p>
          </section>

          <section class="card">
            <h3 class="card__title">Pengaturan</h3>
            <form class="set" @submit.prevent="handleSaveDiscount">
              <label class="set__row">
                <span>Diskon per pemenang</span>
                <span class="set__pct">
                  <input v-model="discountInput" type="number" min="1" max="100" class="set__input num" aria-label="Diskon per pemenang (persen)" />
                  <b>%</b>
                </span>
              </label>
              <p v-if="discountInvalid" class="set__err">Isi angka 1–100.</p>
              <button
                v-if="Number(discountInput) !== Number(settings?.discount_percent ?? 50)"
                type="submit"
                class="btn-primary"
                :disabled="discountInvalid || isSavingSettings"
              >{{ isSavingSettings ? 'Menyimpan…' : 'Simpan diskon' }}</button>
            </form>
            <button type="button" class="set__toggle" role="switch" :aria-checked="!!settings?.auto_draw_enabled" @click="handleToggleAutoDraw">
              <span>
                <b>Undi otomatis</b>
                <small>Berjalan sekali di awal bulan saat Dashboard dibuka</small>
              </span>
              <span class="switch" :class="{ on: settings?.auto_draw_enabled }"><span></span></span>
            </button>
            <p class="set__hint"><PhInfo size="13" weight="bold" /> Syarat ikut: aktif, bergabung ≥ 4 bulan, tanpa tunggakan bulan lalu.</p>
          </section>
        </div>
      </div>

      <div class="pm-bottom">
        <!-- Riwayat -->
        <section class="card card--flush">
          <div class="tbl-head">
            <div>
              <h3 class="card__title">Riwayat pemenang</h3>
              <p class="muted">{{ totalWinnersReal }} pemenang undian · total diskon {{ formatRupiah(totalDiscountGiven) }}</p>
            </div>
            <button type="button" class="btn-outline" :disabled="!allWinners.length" @click="exportHistory">
              <PhDownloadSimple size="16" weight="bold" /> Unduh Excel
            </button>
          </div>
          <div class="tbl-wrap">
            <table class="tbl">
              <thead>
                <tr>
                  <th scope="col">Bulan</th>
                  <th scope="col">Pemenang</th>
                  <th scope="col">Batch</th>
                  <th scope="col" class="t-right">Nilai diskon</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="g in historyGrouped" :key="g.month" :class="{ 'is-current': g.month === currentMonth }">
                  <td class="nowrap"><b>{{ monthLabel(g.month) }}</b></td>
                  <td>{{ g.winners.map(w => w.customer_name).join(', ') }}</td>
                  <td><span class="tag" :class="{ 'tag--muted': g.seeded }">{{ g.seeded ? 'Historis' : `Batch ${g.batch}` }}</span></td>
                  <td class="t-right num">{{ g.total > 0 ? formatRupiah(g.total) : `${g.winners[0]?.discount_percent ?? 50}%` }}</td>
                </tr>
              </tbody>
            </table>
            <p v-if="!historyGrouped.length" class="state muted">Belum ada riwayat pemenang.</p>
          </div>
        </section>

        <!-- Daftar tunggu -->
        <section class="card card--flush">
          <div class="tbl-head">
            <div>
              <h3 class="card__title">Daftar tunggu <span class="count num">{{ eligibleQueue.length }}</span></h3>
              <p class="muted">Belum menang di batch ini</p>
            </div>
          </div>
          <label class="search">
            <PhMagnifyingGlass size="16" />
            <input v-model="queueSearch" placeholder="Cari pelanggan…" aria-label="Cari di daftar tunggu" />
          </label>
          <ul class="queue">
            <li v-for="c in filteredQueue" :key="c.id">
              <span class="queue__avatar">{{ initials(c.name) }}</span>
              <span class="queue__info">
                <span class="queue__name">{{ c.name }}</span>
                <span class="muted">{{ c.product_name || 'Custom' }} · {{ formatJoinDate(c.join_date) }}</span>
              </span>
            </li>
          </ul>
          <p v-if="!filteredQueue.length" class="state muted">
            {{ eligibleQueue.length ? 'Tidak ada yang cocok.' : 'Semua pelanggan sudah menang di batch ini — batch baru dimulai di undian berikutnya.' }}
          </p>
        </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.num { font-variant-numeric: tabular-nums; }
.muted { color: var(--color-text-secondary); font-size: 13px; margin: 0; }
.t-right { text-align: right !important; }
.nowrap { white-space: nowrap; }
.pm { display: flex; flex-direction: column; gap: 16px; max-width: 1240px; }

.err { margin: 0; font-size: 13px; color: var(--color-red); background: var(--color-red-tint); padding: 10px 14px; border-radius: 10px; }

.pm-top { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(300px, 1fr); gap: 16px; align-items: start; }
.pm-bottom { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(300px, 1fr); gap: 16px; align-items: start; }

/* Hero */
.hero {
  display: flex; flex-direction: column; gap: 18px; padding: 24px;
  border-radius: var(--radius-card-lg); background: var(--color-dark-surface); color: #FFFFFF;
}
.hero__head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
.hero__eyebrow { font-size: 12px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--color-dark-surface-text); }
.hero__title { font-size: 22px; font-weight: 800; margin: 4px 0 0; }
.hero__status { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 700; padding: 5px 10px; border-radius: var(--radius-pill); white-space: nowrap; }
.hero__status.is-done { background: rgba(16,185,129,.18); color: #6EE7B7; }
.hero__status.is-wait { background: rgba(251,146,60,.18); color: #FDBA74; }

.winners { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 10px; }
.winner { display: flex; align-items: center; gap: 12px; padding: 14px; border-radius: 14px; background: rgba(255,255,255,.07); border: 1px solid rgba(255,255,255,.08); flex-wrap: wrap; }
.winner__avatar { width: 44px; height: 44px; border-radius: 12px; background: #FBBF24; color: #422006; font-weight: 800; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.winner__info { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.winner__rank { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 700; color: #FCD34D; }
.winner__name { font-size: 16px; font-weight: 800; }
.winner__disc { font-size: 12px; color: var(--color-dark-surface-text); }
.winner__state { font-size: 11px; font-weight: 700; padding: 3px 8px; border-radius: var(--radius-pill); }
.winner__state.is-ok { background: rgba(16,185,129,.18); color: #6EE7B7; }
.winner__state.is-wait { background: rgba(251,146,60,.18); color: #FDBA74; }
.hero__note, .hero__empty p { margin: 0; font-size: 13px; color: var(--color-dark-surface-text); }
.hero__actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.hero__meta { font-size: 12px; color: var(--color-dark-surface-text); }
.btn-light { display: inline-flex; align-items: center; gap: 8px; height: 44px; padding: 0 18px; border-radius: 12px; background: #FFFFFF; color: var(--color-dark-surface); font-size: 14px; font-weight: 800; }
.btn-light:disabled { opacity: .5; cursor: not-allowed; }

/* Cards */
.side { display: flex; flex-direction: column; gap: 16px; }
.card { display: flex; flex-direction: column; gap: 12px; padding: 18px 20px; border-radius: var(--radius-card-lg); background: var(--color-card-bg); border: 1px solid var(--color-card-border); min-width: 0; }
.card--flush { padding: 0; gap: 0; overflow: hidden; }
.card__title { font-size: 15px; font-weight: 700; margin: 0; color: var(--color-text-primary); display: flex; align-items: center; gap: 8px; }
.count { font-size: 12px; font-weight: 700; background: var(--color-green-tint); color: var(--color-green-hover); padding: 2px 8px; border-radius: var(--radius-pill); }

.batch { display: flex; align-items: baseline; gap: 6px; }
.batch__big { font-size: 30px; font-weight: 800; color: var(--color-text-primary); }
.batch__of { font-size: 14px; color: var(--color-text-secondary); }
.bar { display: block; height: 8px; border-radius: 99px; background: var(--color-chip-bg); overflow: hidden; }
.bar span { display: block; height: 100%; border-radius: 99px; background: var(--color-green); }

.set { display: flex; flex-direction: column; gap: 8px; }
.set__row { display: flex; justify-content: space-between; align-items: center; gap: 12px; font-size: 14px; color: var(--color-text-primary); }
.set__pct { display: flex; align-items: center; gap: 6px; }
.set__input { width: 72px; height: 40px; padding: 0 10px; border-radius: 10px; border: 1px solid var(--color-card-border); text-align: right; font-family: inherit; font-size: 15px; font-weight: 700; }
.set__input:focus { outline: 0; border-color: var(--color-green); box-shadow: 0 0 0 3px var(--color-green-tint); }
.set__err { margin: 0; font-size: 12px; color: var(--color-red); }
.set__toggle {
  display: flex; justify-content: space-between; align-items: center; gap: 12px; width: 100%;
  padding: 12px 0 0; border-radius: 0; border-top: 1px solid var(--color-divider); background: none; text-align: left; font-weight: 400; color: inherit;
}
.set__toggle span:first-child { display: flex; flex-direction: column; font-size: 14px; color: var(--color-text-primary); }
.set__toggle small { font-size: 12px; color: var(--color-text-secondary); }
.switch { width: 44px; height: 26px; border-radius: 99px; background: #D1D5DB; position: relative; flex-shrink: 0; transition: background .2s; }
.switch span { position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; border-radius: 50%; background: #FFFFFF; box-shadow: 0 1px 3px rgba(0,0,0,.2); transition: transform .2s; }
.switch.on { background: var(--color-green); }
.switch.on span { transform: translateX(18px); }
.set__hint { display: flex; gap: 6px; align-items: flex-start; margin: 0; font-size: 12px; color: var(--color-text-secondary); }
.set__hint svg { flex-shrink: 0; margin-top: 1px; }

.btn-primary { display: inline-flex; align-items: center; justify-content: center; gap: 8px; height: 40px; padding: 0 16px; border-radius: 10px; background: var(--color-green); border: 1px solid var(--color-green); color: #FFFFFF; font-size: 13px; font-weight: 700; }
.btn-primary:disabled { opacity: .5; cursor: not-allowed; }
.btn-outline { display: inline-flex; align-items: center; gap: 8px; height: 38px; padding: 0 14px; border-radius: 10px; border: 1px solid var(--color-card-border); background: var(--color-card-bg); color: var(--color-text-primary); font-size: 13px; font-weight: 700; }
.btn-outline:disabled { opacity: .45; cursor: not-allowed; }

/* Tabel & daftar */
.tbl-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 16px 18px 12px; flex-wrap: wrap; }
.tbl-wrap { overflow-x: auto; border-top: 1px solid var(--color-card-border); }
.tbl { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 14px; }
.tbl th { text-align: left; font-size: 12px; font-weight: 600; color: var(--color-text-secondary); background: #FAFAFB; padding: 10px 16px; border-bottom: 1px solid var(--color-card-border); white-space: nowrap; }
.tbl td { padding: 11px 16px; border-bottom: 1px solid var(--color-divider); vertical-align: top; }
.tbl tbody tr:last-child td { border-bottom: 0; }
.tbl tr.is-current { background: var(--color-green-tint); }
.tag { font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: var(--radius-pill); background: var(--color-green-tint); color: var(--color-green-hover); white-space: nowrap; }
.tag--muted { background: var(--color-chip-bg); color: var(--color-chip-text); }

.search { display: flex; align-items: center; gap: 8px; margin: 0 18px 10px; height: 38px; padding: 0 12px; border-radius: 10px; background: var(--color-surface); color: var(--color-text-secondary); }
.search input { flex: 1; min-width: 0; width: auto; border: 0; outline: 0; padding: 0; background: transparent; font-family: inherit; font-size: 13px; color: var(--color-text-primary); }
.queue { list-style: none; margin: 0; padding: 0; max-height: 420px; overflow-y: auto; border-top: 1px solid var(--color-card-border); }
.queue li { display: flex; align-items: center; gap: 10px; padding: 9px 18px; border-bottom: 1px solid var(--color-divider); }
.queue__avatar { width: 32px; height: 32px; border-radius: 9px; background: var(--color-chip-bg); color: var(--color-text-tertiary); font-size: 11px; font-weight: 700; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.queue__info { display: flex; flex-direction: column; min-width: 0; }
.queue__name { font-size: 14px; font-weight: 600; color: var(--color-text-primary); }

.state { padding: 32px 16px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 10px; color: var(--color-text-secondary); font-size: 13px; }
.state--err { color: var(--color-red); }
.spinner { width: 28px; height: 28px; border-radius: 50%; border: 3px solid var(--color-card-border); border-top-color: var(--color-green); animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

@media (max-width: 1024px) {
  .pm-top, .pm-bottom { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 600px) {
  .hero { padding: 18px; }
  .hero__head { flex-direction: column; }
  .hero__title { font-size: 19px; }
  .btn-light { width: 100%; justify-content: center; }
  /* Riwayat jadi baris ringkas: bulan + nilai, pemenang di bawahnya */
  .tbl thead { display: none; }
  .tbl tr { display: grid; grid-template-columns: minmax(0, 1fr) auto; padding: 10px 16px; border-bottom: 1px solid var(--color-divider); }
  .tbl td { padding: 0; border: 0; }
  .tbl td:nth-child(1) { order: 1; }
  .tbl td:nth-child(4) { order: 2; font-weight: 700; }
  .tbl td:nth-child(2) { order: 3; grid-column: 1 / -1; font-size: 13px; color: var(--color-text-tertiary); margin-top: 2px; }
  .tbl td:nth-child(3) { order: 4; grid-column: 1 / -1; margin-top: 6px; }
}
</style>
