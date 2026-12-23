<script setup>
import { ref, onMounted, computed } from "vue"
import { PhLightning, PhPlus, PhUsers, PhInfo, PhMagnifyingGlass } from "@phosphor-icons/vue"
import { addProduct, getProducts } from "../services/productService"
import { getCustomers } from "../services/customerService"
import SheetModal from "@/components/SheetModal.vue"
import StatusBadge from "@/components/StatusBadge.vue"
import MoneyInput from "@/components/MoneyInput.vue"
import { useToast } from "@/composables/useToast"

const { showToast } = useToast()

const products = ref([])
const customers = ref([])
const loading = ref(true)
const loadError = ref("")
const searchQuery = ref("")

const isAddOpen = ref(false)
const isSubmitting = ref(false)
const formError = ref("")
const name = ref("")
const speed = ref("")
const price = ref("")

async function loadData() {
  loadError.value = ""
  try {
    const [prods, custs] = await Promise.all([
      getProducts(),
      // statistik pelanggan bersifat pelengkap: kalau gagal, daftar paket tetap tampil
      getCustomers().catch(err => { console.error("Gagal memuat pelanggan:", err); return [] }),
    ])
    products.value = prods
    customers.value = custs
  } catch (err) {
    console.error("Gagal memuat paket:", err)
    loadError.value = err.message || "Gagal memuat paket"
  } finally {
    loading.value = false
  }
}

const rp = (n) => "Rp " + Number(n || 0).toLocaleString("id-ID")

// ── Statistik per paket (hanya baca dari data pelanggan) ───
const activeCustomers = computed(() => customers.value.filter(c => c.is_active))

const statsById = computed(() => {
  const map = {}
  for (const c of activeCustomers.value) {
    if (!c.product_id) continue
    const s = (map[c.product_id] ||= { count: 0, revenue: 0, custom: 0 })
    s.count++
    s.revenue += Number(c.custom_price) || 0
  }
  for (const p of products.value) {
    const s = map[p.id]
    if (!s) continue
    s.custom = activeCustomers.value.filter(c => c.product_id === p.id && Number(c.custom_price) !== Number(p.price)).length
  }
  return map
})
const statOf = (p) => statsById.value[p.id] || { count: 0, revenue: 0, custom: 0 }

const totalRevenue = computed(() => activeCustomers.value.reduce((a, c) => a + (Number(c.custom_price) || 0), 0))
const avgBill = computed(() => activeCustomers.value.length ? Math.round(totalRevenue.value / activeCustomers.value.length) : 0)
const activeProductCount = computed(() => products.value.filter(p => p.is_active).length)
const customPriceCount = computed(() => Object.values(statsById.value).reduce((a, s) => a + s.custom, 0))
const noProductCount = computed(() => activeCustomers.value.filter(c => !c.product_id).length)
const topProductId = computed(() => {
  let best = null
  for (const p of products.value) if (statOf(p).count > 0 && (!best || statOf(p).count > statOf(best).count)) best = p
  return best?.id
})
const sharePct = (p) => activeCustomers.value.length ? Math.round((statOf(p).count / activeCustomers.value.length) * 100) : 0

const filteredProducts = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  return products.value
    .filter(p => !q || (p.name || "").toLowerCase().includes(q))
    .sort((a, b) => (b.is_active - a.is_active) || (Number(a.price) - Number(b.price)))
})

// ── Tambah paket ───────────────────────────────────────────
function openAdd() {
  name.value = ""; speed.value = ""; price.value = ""; formError.value = ""
  isAddOpen.value = true
}

async function submitProduct() {
  if (isSubmitting.value) return
  formError.value = ""
  if (!name.value || !price.value) {
    formError.value = "Nama & harga wajib diisi"
    return
  }

  isSubmitting.value = true
  try {
    await addProduct({
      name: name.value,
      speed: speed.value ? Number(speed.value) : null,
      price: Number(price.value)
    })
    isAddOpen.value = false
    showToast("Paket berhasil disimpan")
    await loadData()
  } catch (err) {
    console.error("Gagal menyimpan paket:", err)
    formError.value = err.message || "Gagal menyimpan paket"
  } finally {
    isSubmitting.value = false
  }
}

onMounted(loadData)
</script>

<template>
  <div class="pr">
    <div class="pr-head">
      <div class="pr-kpis">
        <div class="kpi">
          <span class="kpi__label">Paket aktif</span>
          <span class="kpi__value num">{{ activeProductCount }}</span>
          <span class="kpi__hint">dari {{ products.length }} paket</span>
        </div>
        <div class="kpi">
          <span class="kpi__label">Rata-rata tagihan</span>
          <span class="kpi__value num">{{ rp(avgBill) }}</span>
          <span class="kpi__hint">per pelanggan aktif</span>
        </div>
        <div class="kpi kpi--dark">
          <span class="kpi__label">Potensi omzet / bulan</span>
          <span class="kpi__value num">{{ rp(totalRevenue) }}</span>
          <span class="kpi__hint">{{ activeCustomers.length }} pelanggan aktif</span>
        </div>
      </div>
    </div>

    <div class="pr-toolbar">
      <label class="search">
        <PhMagnifyingGlass size="16" />
        <input v-model="searchQuery" placeholder="Cari paket…" aria-label="Cari paket" />
      </label>
      <button type="button" class="btn-primary" @click="openAdd"><PhPlus size="16" weight="bold" /> Buat paket</button>
    </div>

    <div v-if="loading" class="state"><div class="spinner"></div></div>
    <div v-else-if="loadError" class="state state--err">{{ loadError }} <button type="button" class="link-btn" @click="loadData">Coba lagi</button></div>

    <template v-else>
      <div class="grid">
        <article v-for="p in filteredProducts" :key="p.id" class="pcard" :class="{ 'is-inactive': !p.is_active, 'is-top': p.id === topProductId }">
          <div class="pcard__top">
            <span class="pcard__icon"><PhLightning size="18" weight="fill" /></span>
            <span v-if="p.id === topProductId" class="pill pill--green">Terlaris</span>
            <StatusBadge v-if="!p.is_active" variant="inactive" />
          </div>
          <h2 class="pcard__name">{{ p.name }}</h2>
          <div class="pcard__specs num">
            <span class="pcard__speed">{{ p.speed || '–' }}<small> Mbps</small></span>
            <span class="pcard__price">{{ rp(p.price) }}<small> / bulan</small></span>
          </div>

          <dl class="pcard__stats num">
            <div>
              <dt>Pelanggan</dt>
              <dd>{{ statOf(p).count }} <small>· {{ sharePct(p) }}%</small></dd>
            </div>
            <div>
              <dt>Omzet / bulan</dt>
              <dd>{{ rp(statOf(p).revenue) }}</dd>
            </div>
          </dl>
          <span class="bar" aria-hidden="true"><span :style="{ width: sharePct(p) + '%' }"></span></span>
          <p v-if="statOf(p).custom" class="pcard__note">{{ statOf(p).custom }} pelanggan memakai harga custom</p>

          <router-link :to="{ path: '/customers', query: { product: p.id } }" class="pcard__link">
            <PhUsers size="15" weight="bold" /> Lihat pelanggan
          </router-link>
        </article>

        <button type="button" class="pcard pcard--add" @click="openAdd">
          <PhPlus size="22" weight="bold" />
          <span>Paket baru</span>
        </button>
      </div>

      <p v-if="!filteredProducts.length && searchQuery" class="state muted">Tidak ada paket yang cocok.</p>

      <div v-if="customPriceCount || noProductCount" class="info">
        <PhInfo size="16" weight="bold" />
        <span>
          Harga paket dipakai sebagai harga awal saat menambah pelanggan; tagihan memakai harga per pelanggan.
          <template v-if="customPriceCount">{{ ' ' }}<b>{{ customPriceCount }} pelanggan</b> memakai harga custom.</template>
          <template v-if="noProductCount">{{ ' ' }}<b>{{ noProductCount }} pelanggan aktif</b> belum terhubung ke paket.</template>
        </span>
      </div>
    </template>

    <SheetModal v-model="isAddOpen" title="Buat paket baru">
      <form class="frm" @submit.prevent="submitProduct">
        <label class="frm__field">
          <span>Nama paket</span>
          <input v-model="name" class="inp" placeholder="Contoh: Home Ultra" />
        </label>
        <label class="frm__field">
          <span>Kecepatan</span>
          <span class="inp-wrap">
            <input v-model="speed" type="number" min="0" class="inp" placeholder="0" />
            <span class="inp-suffix">Mbps</span>
          </span>
        </label>
        <div class="frm__field">
          <span>Harga bulanan</span>
          <MoneyInput v-model="price" aria-label="Harga bulanan" />
        </div>
        <p v-if="formError" class="err" role="alert">{{ formError }}</p>
        <button type="submit" class="btn-primary btn-block" :disabled="isSubmitting">
          {{ isSubmitting ? "Menyimpan…" : "Simpan paket" }}
        </button>
      </form>
    </SheetModal>
  </div>
</template>

<style scoped>
.num { font-variant-numeric: tabular-nums; }
.muted { color: var(--color-text-secondary); font-size: 13px; }
.pr { display: flex; flex-direction: column; gap: 16px; max-width: 1240px; }

.pr-kpis { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.kpi { display: flex; flex-direction: column; gap: 4px; padding: 14px 18px; border-radius: var(--radius-card-lg); background: var(--color-card-bg); border: 1px solid var(--color-card-border); }
.kpi__label { font-size: 13px; font-weight: 600; color: var(--color-text-secondary); }
.kpi__value { font-size: 22px; font-weight: 800; color: var(--color-text-primary); }
.kpi__hint { font-size: 12px; color: var(--color-text-secondary); }
.kpi--dark { background: var(--color-dark-surface); border-color: var(--color-dark-surface); }
.kpi--dark .kpi__label, .kpi--dark .kpi__hint { color: var(--color-dark-surface-text); }
.kpi--dark .kpi__value { color: #6EE7B7; }

.pr-toolbar { display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.search { display: flex; align-items: center; gap: 8px; flex: 0 1 320px; height: 40px; padding: 0 12px; border-radius: 10px; background: var(--color-card-bg); border: 1px solid var(--color-card-border); color: var(--color-text-secondary); }
.search input { flex: 1; min-width: 0; width: auto; border: 0; outline: 0; padding: 0; background: transparent; font-family: inherit; font-size: 13px; color: var(--color-text-primary); }
.btn-primary { display: inline-flex; align-items: center; justify-content: center; gap: 8px; height: 40px; padding: 0 16px; border-radius: 10px; background: var(--color-green); border: 1px solid var(--color-green); color: #FFFFFF; font-size: 13px; font-weight: 700; }
.btn-primary:disabled { opacity: .5; cursor: not-allowed; }
.btn-block { width: 100%; height: 46px; font-size: 14px; }
.link-btn { padding: 0; background: none; border-radius: 0; color: var(--color-green); font-size: 13px; font-weight: 700; }

.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 14px; }
.pcard {
  display: flex; flex-direction: column; gap: 12px; padding: 18px 20px;
  border-radius: var(--radius-card-lg); background: var(--color-card-bg); border: 1px solid var(--color-card-border);
}
.pcard.is-top { border-color: var(--color-green); box-shadow: 0 0 0 1px var(--color-green); }
.pcard.is-inactive { opacity: .65; }
.pcard__top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.pcard__icon { width: 38px; height: 38px; border-radius: 10px; background: var(--color-orange-tint); color: var(--color-orange-icon); display: flex; align-items: center; justify-content: center; }
.pill { font-size: 11px; font-weight: 700; padding: 3px 9px; border-radius: var(--radius-pill); }
.pill--green { background: var(--color-green-tint); color: var(--color-green-hover); }
.pcard__name { font-size: 17px; font-weight: 800; margin: 0; color: var(--color-text-primary); }
.pcard__specs { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.pcard__speed { font-size: 28px; font-weight: 800; color: var(--color-text-primary); line-height: 1; }
.pcard__price { font-size: 16px; font-weight: 800; color: var(--color-green); }
.pcard small { font-size: 12px; font-weight: 600; color: var(--color-text-secondary); }
.pcard__stats { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 0; padding-top: 12px; border-top: 1px solid var(--color-divider); }
.pcard__stats dt { font-size: 12px; color: var(--color-text-secondary); }
.pcard__stats dd { margin: 2px 0 0; font-size: 15px; font-weight: 800; color: var(--color-text-primary); }
.bar { display: block; height: 6px; border-radius: 99px; background: var(--color-chip-bg); overflow: hidden; }
.bar span { display: block; height: 100%; border-radius: 99px; background: var(--color-green); }
.pcard__note { margin: 0; font-size: 12px; color: var(--color-orange-text); }
.pcard__link {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 38px; margin-top: auto;
  border-radius: 10px; border: 1px solid var(--color-card-border); color: var(--color-text-primary);
  font-size: 13px; font-weight: 700; text-decoration: none;
}
.pcard__link:hover { background: var(--color-surface); }
.pcard--add {
  align-items: center; justify-content: center; min-height: 160px; border-style: dashed; border-width: 2px;
  background: transparent; color: var(--color-text-secondary); font-size: 14px; font-weight: 700;
}
.pcard--add:hover { color: var(--color-green); border-color: var(--color-green); }

.info { display: flex; gap: 10px; align-items: flex-start; padding: 12px 16px; border-radius: 12px; background: #EFF6FF; color: #1E40AF; font-size: 13px; }
.info svg { flex-shrink: 0; margin-top: 2px; }

.state { padding: 40px 16px; text-align: center; display: flex; justify-content: center; gap: 8px; }
.state--err { color: var(--color-red); font-size: 13px; }
.spinner { width: 28px; height: 28px; border-radius: 50%; border: 3px solid var(--color-card-border); border-top-color: var(--color-green); animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

.frm { display: flex; flex-direction: column; gap: 14px; }
.frm__field { display: flex; flex-direction: column; gap: 6px; }
.frm__field > span:first-child { font-size: 12px; font-weight: 700; color: var(--color-text-secondary); }
.inp { height: 44px; padding: 0 12px; border-radius: 12px; border: 1px solid var(--color-card-border); background: var(--color-card-bg); font-family: inherit; font-size: 14px; color: var(--color-text-primary); box-sizing: border-box; width: 100%; }
.inp:focus { outline: 0; border-color: var(--color-green); box-shadow: 0 0 0 3px var(--color-green-tint); }
.inp-wrap { position: relative; display: block; }
.inp-wrap .inp { padding-right: 56px; }
.inp-suffix { position: absolute; right: 14px; top: 50%; transform: translateY(-50%); font-size: 13px; font-weight: 700; color: var(--color-text-secondary); }
.err { margin: 0; font-size: 13px; color: var(--color-red); background: var(--color-red-tint); padding: 8px 12px; border-radius: 10px; }

@media (max-width: 768px) {
  .pr-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .pr-kpis .kpi--dark { grid-column: 1 / -1; }
  .kpi { padding: 12px 14px; }
  .kpi__value { font-size: 18px; }
  .search { flex-basis: 100%; }
  .pr-toolbar .btn-primary { flex: 1; }
  .pcard--add { min-height: 80px; flex-direction: row; }
}
</style>
