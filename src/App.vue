<script setup>
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from "vue"
import { useRoute, useRouter } from "vue-router"
import {
  PhHouse, PhPackage, PhTrendDown, PhTrendUp, PhBuildings, PhUsers, PhWallet, PhChartBar,
  PhGift, PhReceipt, PhDotsThreeOutline, PhMagnifyingGlass, PhSignOut, PhPlus, PhArrowRight
} from "@phosphor-icons/vue"
import Toast from "@/components/Toast.vue"
import SheetModal from "@/components/SheetModal.vue"
import { useAuth } from "@/composables/useAuth"

const route = useRoute()
const router = useRouter()
const { state, logout } = useAuth()

// ── Menu (dikelompokkan) ───────────────────────────────────
const navGroups = [
  { label: "Ringkasan", items: [
    { to: "/", icon: PhHouse, label: "Dasbor", bnavLabel: "Beranda" },
  ] },
  { label: "Operasional", items: [
    { to: "/customers", icon: PhUsers, label: "Pelanggan", bnavLabel: "Pelanggan" },
    { to: "/payments", icon: PhWallet, label: "Pembayaran", bnavLabel: "Bayar" },
    { to: "/products", icon: PhPackage, label: "Paket Layanan" },
    { to: "/promo", icon: PhGift, label: "Promo Bulanan" },
  ] },
  { label: "Keuangan", items: [
    { to: "/revenues", icon: PhTrendUp, label: "Pendapatan Lain" },
    { to: "/expenses", icon: PhTrendDown, label: "Pengeluaran" },
    { to: "/payables", icon: PhBuildings, label: "Hutang Vendor" },
  ] },
  { label: "Laporan", items: [
    { to: "/reports", icon: PhChartBar, label: "Laba Rugi & Setoran", bnavLabel: "Laporan" },
    { to: "/reports/customer-payments", icon: PhReceipt, label: "Riwayat Pembayaran" },
  ] },
]
const navItems = navGroups.flatMap(g => g.items.map(i => ({ ...i, group: g.label })))

const isActive = (to) => route.path === to
const currentItem = computed(() => navItems.find(i => i.to === route.path))
const crumb = computed(() => currentItem.value?.group || "")

// Bottom-nav mobile cuma muat 4 menu yang paling sering dipakai; sisanya di "Lainnya".
const MOBILE_PRIMARY_PATHS = ["/", "/customers", "/payments", "/reports"]
const primaryMobileItems = computed(() =>
  MOBILE_PRIMARY_PATHS.map(p => navItems.find(i => i.to === p))
)
const moreGroups = computed(() =>
  navGroups
    .map(g => ({ ...g, items: g.items.filter(i => !MOBILE_PRIMARY_PATHS.includes(i.to)) }))
    .filter(g => g.items.length)
)
const isMoreOpen = ref(false)
const isMoreActive = computed(() => !!currentItem.value && !MOBILE_PRIMARY_PATHS.includes(route.path))

// ── Pengguna ───────────────────────────────────────────────
const userName = computed(() => state.user?.displayName || state.user?.email || "Admin")
const userInitial = computed(() => userName.value.charAt(0).toUpperCase())
const todayLabel = computed(() =>
  new Date().toLocaleDateString("id-ID", { weekday: "short", day: "numeric", month: "short", year: "numeric" })
)

// Kalau sesi berakhir (logout di tab lain / token habis) saat sedang di
// halaman non-publik, langsung lempar ke /login tanpa nunggu navigasi berikutnya.
watch(() => state.user, (user) => {
  if (!user && state.ready && !route.meta.public) {
    router.replace("/login")
  }
})

watch(() => route.fullPath, () => {
  isMoreOpen.value = false
  closePalette()
})

// Judul tab browser mengikuti halaman
watch(() => route.meta.title, (t) => {
  document.title = t ? `${t} · Zakanet Billing` : "Zakanet Billing"
}, { immediate: true })

async function handleLogout() {
  if (!confirm("Keluar dari Zakanet Billing?")) return
  isMoreOpen.value = false
  await logout()
  router.replace("/login")
}

// ── Pencarian cepat (Ctrl/⌘ K) ─────────────────────────────
const isPaletteOpen = ref(false)
const paletteQuery = ref("")
const paletteIndex = ref(0)
const paletteInput = ref(null)

const quickActions = [
  { to: "/payments", icon: PhWallet, label: "Terima pembayaran", group: "Aksi cepat" },
  { to: "/customers", icon: PhPlus, label: "Tambah / cari pelanggan", group: "Aksi cepat" },
  { to: "/expenses", icon: PhTrendDown, label: "Catat pengeluaran", group: "Aksi cepat" },
  { to: { path: "/reports", query: { tab: "settlement" } }, icon: PhReceipt, label: "Cetak nota setoran ISP", group: "Aksi cepat" },
]

const paletteResults = computed(() => {
  const q = paletteQuery.value.trim().toLowerCase()
  const all = [...quickActions, ...navItems]
  return q ? all.filter(i => i.label.toLowerCase().includes(q) || i.group.toLowerCase().includes(q)) : all
})

watch(paletteQuery, () => { paletteIndex.value = 0 })

async function openPalette() {
  isPaletteOpen.value = true
  paletteQuery.value = ""
  paletteIndex.value = 0
  await nextTick()
  paletteInput.value?.focus()
}
function closePalette() { isPaletteOpen.value = false }

function runPalette(item) {
  if (!item) return
  closePalette()
  router.push(item.to)
}

function onPaletteKey(e) {
  const n = paletteResults.value.length
  if (e.key === "ArrowDown") { e.preventDefault(); paletteIndex.value = (paletteIndex.value + 1) % Math.max(n, 1) }
  else if (e.key === "ArrowUp") { e.preventDefault(); paletteIndex.value = (paletteIndex.value - 1 + n) % Math.max(n, 1) }
  else if (e.key === "Enter") { e.preventDefault(); runPalette(paletteResults.value[paletteIndex.value]) }
  else if (e.key === "Escape") { e.preventDefault(); closePalette() }
}

function onGlobalKey(e) {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && !route.meta.public) {
    e.preventDefault()
    isPaletteOpen.value ? closePalette() : openPalette()
  }
}
onMounted(() => window.addEventListener("keydown", onGlobalKey))
onBeforeUnmount(() => window.removeEventListener("keydown", onGlobalKey))

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)
</script>

<template>
  <div v-if="route.meta.public" class="auth-shell">
    <router-view />
    <Toast />
  </div>

  <div v-else class="layout">
    <aside class="sidebar" aria-label="Navigasi utama">
      <router-link to="/" class="brand">
        <span class="logo-icon">Zn</span>
        <span class="brand__text">
          <span class="brand__name">Zakanet</span>
          <span class="brand__sub">Billing ISP</span>
        </span>
      </router-link>

      <button type="button" class="side-search" @click="openPalette">
        <PhMagnifyingGlass size="16" />
        <span>Cari menu…</span>
        <kbd>{{ isMac ? '⌘' : 'Ctrl' }} K</kbd>
      </button>

      <nav class="nav-menu">
        <div v-for="g in navGroups" :key="g.label" class="nav-group">
          <span class="nav-group__label">{{ g.label }}</span>
          <router-link
            v-for="item in g.items"
            :key="item.to"
            :to="item.to"
            class="nav-item"
            :class="{ 'is-active': isActive(item.to) }"
            :aria-current="isActive(item.to) ? 'page' : undefined"
            :title="item.label"
          >
            <component :is="item.icon" size="18" :weight="isActive(item.to) ? 'fill' : 'bold'" />
            <span>{{ item.label }}</span>
          </router-link>
        </div>
      </nav>

      <div class="side-user">
        <span class="avatar">
          <img v-if="state.user?.photoURL" :src="state.user.photoURL" alt="" referrerpolicy="no-referrer" />
          <span v-else>{{ userInitial }}</span>
        </span>
        <span class="side-user__text">
          <span class="side-user__name">{{ userName }}</span>
          <span v-if="state.user?.email && state.user?.displayName" class="side-user__mail">{{ state.user.email }}</span>
        </span>
        <button type="button" class="icon-btn" aria-label="Keluar" title="Keluar" @click="handleLogout">
          <PhSignOut size="17" weight="bold" />
        </button>
      </div>
    </aside>

    <main class="main">
      <header class="topbar">
        <div class="topbar-left">
          <span v-if="crumb" class="crumb">{{ crumb }}</span>
          <h1 class="page-title">{{ route.meta.title || 'Billing ISP' }}</h1>
        </div>
        <div class="topbar-right">
          <span class="today">{{ todayLabel }}</span>
          <button type="button" class="icon-btn topbar-search" aria-label="Cari menu" @click="openPalette">
            <PhMagnifyingGlass size="18" weight="bold" />
          </button>
          <router-link v-if="route.path !== '/payments'" to="/payments" class="topbar-cta">
            <PhWallet size="16" weight="bold" /> <span>Terima pembayaran</span>
          </router-link>
          <span class="avatar topbar-avatar">
            <img v-if="state.user?.photoURL" :src="state.user.photoURL" alt="" referrerpolicy="no-referrer" />
            <span v-else>{{ userInitial }}</span>
          </span>
        </div>
      </header>

      <section class="content">
        <router-view />
      </section>

      <nav class="bottom-nav" aria-label="Navigasi utama">
        <router-link
          v-for="item in primaryMobileItems"
          :key="item.to"
          :to="item.to"
          class="bnav-item"
          :class="{ 'is-active': isActive(item.to) }"
          :aria-current="isActive(item.to) ? 'page' : undefined"
        >
          <component :is="item.icon" size="22" :weight="isActive(item.to) ? 'fill' : 'bold'" class="bnav-icon" />
          <span class="bnav-label">{{ item.bnavLabel }}</span>
        </router-link>
        <button
          type="button"
          class="bnav-item bnav-item--button"
          :class="{ 'is-active': isMoreActive }"
          @click="isMoreOpen = true"
        >
          <PhDotsThreeOutline size="22" :weight="isMoreActive ? 'fill' : 'bold'" class="bnav-icon" />
          <span class="bnav-label">Lainnya</span>
        </button>
      </nav>
    </main>

    <SheetModal v-model="isMoreOpen" title="Menu">
      <div class="more">
        <div v-for="g in moreGroups" :key="g.label" class="more__group">
          <span class="nav-group__label">{{ g.label }}</span>
          <div class="more__grid">
            <router-link
              v-for="item in g.items"
              :key="item.to"
              :to="item.to"
              class="more__item"
              :class="{ 'is-active': isActive(item.to) }"
            >
              <component :is="item.icon" size="22" weight="bold" />
              <span>{{ item.label }}</span>
            </router-link>
          </div>
        </div>

        <div class="more__user">
          <span class="avatar">
            <img v-if="state.user?.photoURL" :src="state.user.photoURL" alt="" referrerpolicy="no-referrer" />
            <span v-else>{{ userInitial }}</span>
          </span>
          <span class="side-user__text">
            <span class="side-user__name">{{ userName }}</span>
            <span v-if="state.user?.email && state.user?.displayName" class="side-user__mail">{{ state.user.email }}</span>
          </span>
          <button type="button" class="btn-logout" @click="handleLogout">
            <PhSignOut size="16" weight="bold" /> Keluar
          </button>
        </div>
      </div>
    </SheetModal>

    <!-- Pencarian cepat -->
    <div v-if="isPaletteOpen" class="palette-backdrop" @click.self="closePalette">
      <div class="palette" role="dialog" aria-modal="true" aria-label="Cari menu dan aksi">
        <label class="palette__search">
          <PhMagnifyingGlass size="18" />
          <input
            ref="paletteInput"
            v-model="paletteQuery"
            placeholder="Ketik nama menu atau aksi…"
            aria-label="Cari menu"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            :aria-activedescendant="`palette-opt-${paletteIndex}`"
            @keydown="onPaletteKey"
          />
          <kbd>Esc</kbd>
        </label>
        <ul id="palette-list" class="palette__list" role="listbox">
          <li
            v-for="(item, i) in paletteResults"
            :id="`palette-opt-${i}`"
            :key="item.group + item.label"
            role="option"
            :aria-selected="i === paletteIndex"
            class="palette__item"
            :class="{ 'is-on': i === paletteIndex }"
            @mouseenter="paletteIndex = i"
            @click="runPalette(item)"
          >
            <component :is="item.icon" size="18" weight="bold" />
            <span class="palette__label">{{ item.label }}</span>
            <span class="palette__group">{{ item.group }}</span>
            <PhArrowRight v-if="i === paletteIndex" size="14" weight="bold" />
          </li>
          <li v-if="!paletteResults.length" class="palette__empty">Tidak ada menu yang cocok.</li>
        </ul>
      </div>
    </div>

    <Toast />
  </div>
</template>

<style scoped>
.avatar {
  width: 36px; height: 36px; border-radius: 50%;
  background: var(--color-green-tint); color: var(--color-green-hover);
  display: flex; align-items: center; justify-content: center;
  font-weight: 800; font-size: 13px; overflow: hidden; flex-shrink: 0;
}
.avatar img { width: 100%; height: 100%; object-fit: cover; }

.icon-btn {
  width: 36px; height: 36px; padding: 0; border-radius: 10px; flex-shrink: 0;
  border: 1px solid var(--color-card-border); background: var(--color-card-bg); color: var(--color-text-tertiary);
  display: flex; align-items: center; justify-content: center;
}
.icon-btn:hover { color: var(--color-text-primary); }

kbd {
  font-family: inherit; font-size: 11px; font-weight: 700; color: var(--color-text-secondary);
  background: var(--color-card-bg); border: 1px solid var(--color-card-border); border-radius: 6px; padding: 1px 6px;
}

/* ── Sidebar ── */
.brand { display: flex; align-items: center; gap: 10px; text-decoration: none; padding: 0 6px; }
.brand__text { display: flex; flex-direction: column; line-height: 1.15; }
.brand__name { font-size: 17px; font-weight: 800; color: var(--color-text-primary); }
.brand__sub { font-size: 12px; color: var(--color-text-secondary); }

.side-search {
  display: flex; align-items: center; gap: 8px; width: 100%; height: 38px; padding: 0 10px;
  border-radius: 10px; background: var(--color-surface); color: var(--color-text-secondary);
  font-size: 13px; font-weight: 500; text-align: left;
}
.side-search span { flex: 1; }
.side-search:hover { color: var(--color-text-primary); }

.nav-group { display: flex; flex-direction: column; gap: 2px; }
.nav-group + .nav-group { margin-top: 14px; }
.nav-group__label { font-size: 11px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--color-text-secondary); padding: 0 10px 4px; }

.side-user { display: flex; align-items: center; gap: 10px; padding: 12px 6px 0; border-top: 1px solid var(--color-card-border); }
.side-user__text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.side-user__name { font-size: 13px; font-weight: 700; color: var(--color-text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.side-user__mail { font-size: 12px; color: var(--color-text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* ── Topbar ── */
.topbar-left { display: flex; flex-direction: column; min-width: 0; }
.crumb { font-size: 12px; font-weight: 600; color: var(--color-text-secondary); }
.topbar-right { display: flex; align-items: center; gap: 10px; }
.today { font-size: 13px; color: var(--color-text-secondary); white-space: nowrap; }
.topbar-cta {
  display: inline-flex; align-items: center; gap: 8px; height: 38px; padding: 0 14px; border-radius: 10px;
  background: var(--color-green); color: #FFFFFF; font-size: 13px; font-weight: 700; text-decoration: none; white-space: nowrap;
}
.topbar-cta:hover { background: var(--color-green-hover); }
.topbar-search { display: none; }

/* ── Bottom-nav "Lainnya" ── */
.bnav-item--button { background: none; border: none; border-radius: 0; padding: 0; font-family: inherit; }

.more { display: flex; flex-direction: column; gap: 16px; }
.more__group { display: flex; flex-direction: column; gap: 6px; }
.more__group .nav-group__label { padding: 0 2px; }
.more__grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.more__item {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; min-height: 78px; padding: 10px 6px;
  border-radius: 14px; background: var(--color-surface); color: var(--color-text-primary);
  font-size: 12px; font-weight: 600; text-align: center; text-decoration: none;
}
.more__item.is-active { background: var(--color-green-tint); color: var(--color-green-hover); }
.more__user { display: flex; align-items: center; gap: 10px; padding-top: 14px; border-top: 1px solid var(--color-card-border); }
.btn-logout {
  display: inline-flex; align-items: center; gap: 6px; height: 38px; padding: 0 14px; border-radius: 10px;
  border: 1px solid var(--color-card-border); background: var(--color-card-bg); color: var(--color-red); font-size: 13px; font-weight: 700;
}

/* ── Palette ── */
.palette-backdrop {
  position: fixed; inset: 0; z-index: 300; background: rgba(17, 19, 24, .45);
  display: flex; justify-content: center; align-items: flex-start; padding: 12vh 16px 16px;
}
.palette {
  width: 100%; max-width: 560px; background: var(--color-card-bg); border-radius: 16px;
  box-shadow: 0 24px 60px rgba(0,0,0,.25); overflow: hidden;
}
.palette__search { display: flex; align-items: center; gap: 10px; padding: 0 16px; height: 56px; border-bottom: 1px solid var(--color-card-border); color: var(--color-text-secondary); }
.palette__search input { flex: 1; width: auto; border: 0; outline: 0; box-shadow: none; padding: 0; font-family: inherit; font-size: 15px; color: var(--color-text-primary); background: transparent; }
.palette__search input:focus { box-shadow: none; }
.palette__list { list-style: none; margin: 0; padding: 6px; max-height: 360px; overflow-y: auto; }
.palette__item { display: flex; align-items: center; gap: 12px; padding: 10px 12px; border-radius: 10px; cursor: pointer; color: var(--color-text-primary); font-size: 14px; }
.palette__item.is-on { background: var(--color-green-tint); color: var(--color-green-hover); }
.palette__label { flex: 1; font-weight: 600; }
.palette__group { font-size: 12px; color: var(--color-text-secondary); }
.palette__empty { padding: 24px; text-align: center; color: var(--color-text-secondary); font-size: 13px; }

@media (max-width: 1100px) {
  .today { display: none; }
}
@media (max-width: 1024px) {
  .brand__text, .side-search span, .side-search kbd, .side-user__text, .nav-group__label { display: none; }
  .brand { padding: 0; }
  .side-search { width: 42px; justify-content: center; padding: 0; }
  .nav-group + .nav-group { margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--color-divider); }
  .side-user { flex-direction: column; padding: 12px 0 0; }
  .more .nav-group__label { display: block; }
}
@media (max-width: 768px) {
  .topbar-cta, .topbar-avatar { display: none; }
  .topbar-search { display: flex; }
  .crumb { display: none; }
}
</style>
