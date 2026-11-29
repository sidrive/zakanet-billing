<script setup>
import { ref, computed, watch } from "vue"
import { useRoute, useRouter } from "vue-router"
import { PhHouse, PhPackage, PhTrendDown, PhTrendUp, PhBuildings, PhUsers, PhWallet, PhChartBar, PhGift, PhReceipt, PhDotsThreeOutline } from "@phosphor-icons/vue"
import Toast from "@/components/Toast.vue"
import SheetModal from "@/components/SheetModal.vue"
import { useAuth } from "@/composables/useAuth"

const route = useRoute()
const router = useRouter()
const { state, logout } = useAuth()

const navItems = [
  { to: "/", icon: PhHouse, label: "Dasbor", bnavLabel: "Beranda" },
  { to: "/products", icon: PhPackage, label: "Paket Layanan", bnavLabel: "Paket" },
  { to: "/expenses", icon: PhTrendDown, label: "Pengeluaran", bnavLabel: "Belanja" },
  { to: "/revenues", icon: PhTrendUp, label: "Pendapatan Lain", bnavLabel: "Pendapatan" },
  { to: "/payables", icon: PhBuildings, label: "Hutang Vendor", bnavLabel: "Hutang" },
  { to: "/customers", icon: PhUsers, label: "Data Pelanggan", bnavLabel: "Pelanggan" },
  { to: "/payments", icon: PhWallet, label: "Pembayaran", bnavLabel: "Bayar" },
  { to: "/reports", icon: PhChartBar, label: "Laporan", bnavLabel: "Laporan" },
  { to: "/reports/customer-payments", icon: PhReceipt, label: "Laporan Pembayaran", mobile: false },
  { to: "/promo", icon: PhGift, label: "Promo Bulanan", bnavLabel: "Promo" },
]

// Bottom-nav mobile cuma muat 4 menu yang paling sering dipakai supaya ikon &
// label tidak mengecil/berdesakan -- sisanya dibuka lewat tombol "Lainnya".
// Sudah 9+ menu sekarang (terus bertambah seiring modul baru), jadi tidak lagi
// realistis ditampilkan semua sekaligus di layar sempit.
const MOBILE_PRIMARY_PATHS = ["/", "/customers", "/payments", "/reports"]

const primaryMobileItems = computed(() =>
  navItems.filter(i => MOBILE_PRIMARY_PATHS.includes(i.to))
)

const moreMobileItems = computed(() =>
  navItems.filter(i => i.mobile !== false && !MOBILE_PRIMARY_PATHS.includes(i.to))
)

const isMoreOpen = ref(false)
const isMoreActive = computed(() => moreMobileItems.value.some(i => i.to === route.path))

function closeMore() {
  isMoreOpen.value = false
}

// Kalau sesi berakhir (logout di tab lain / token habis) saat sedang di
// halaman non-publik, langsung lempar ke /login tanpa nunggu navigasi berikutnya.
watch(() => state.user, (user) => {
  if (!user && state.ready && !route.meta.public) {
    router.replace("/login")
  }
})

watch(() => route.fullPath, closeMore)

async function handleLogout() {
  await logout()
  router.replace("/login")
}
</script>

<template>
  <div v-if="route.meta.public" class="auth-shell">
    <router-view />
  </div>

  <div v-else class="layout">
    <aside class="sidebar">
      <div class="logo-wrapper">
        <div class="logo-icon">Zn</div>
        <span class="logo-text">Billing<span class="text-green">Zakanet</span></span>
      </div>

      <nav class="nav-menu">
        <router-link v-for="item in navItems" :key="item.to" :to="item.to" class="nav-item">
          <component :is="item.icon" size="18" weight="bold" /> <span>{{ item.label }}</span>
        </router-link>
      </nav>

      <div class="sidebar-footer">
        <p class="admin-name">{{ state.user?.displayName || state.user?.email || 'Admin' }}</p>
        <button class="btn-logout" @click="handleLogout">Keluar</button>
      </div>
    </aside>

    <main class="main">
      <header class="topbar">
        <div class="topbar-left">
          <h3 class="page-title">{{ $route.meta.title || 'Billing ISP' }}</h3>
        </div>
        <div class="topbar-right">
          <div class="user-avatar">
            <img v-if="state.user?.photoURL" :src="state.user.photoURL" alt="" />
            <span v-else>{{ (state.user?.displayName || state.user?.email || '?').charAt(0).toUpperCase() }}</span>
          </div>
        </div>
      </header>

      <section class="content">
        <router-view />
      </section>

      <nav class="bottom-nav">
        <router-link v-for="item in primaryMobileItems" :key="item.to" :to="item.to" class="bnav-item">
          <component :is="item.icon" size="20" weight="bold" class="bnav-icon" />
          <span class="bnav-label">{{ item.bnavLabel }}</span>
        </router-link>
        <button
          type="button"
          class="bnav-item bnav-item--button"
          :class="{ 'router-link-active': isMoreActive }"
          @click="isMoreOpen = true"
        >
          <PhDotsThreeOutline size="20" weight="bold" class="bnav-icon" />
          <span class="bnav-label">Lainnya</span>
        </button>
      </nav>
    </main>

    <SheetModal v-model="isMoreOpen" title="Menu Lainnya">
      <div class="more-menu-list">
        <router-link
          v-for="item in moreMobileItems"
          :key="item.to"
          :to="item.to"
          class="more-menu-item"
          @click="closeMore"
        >
          <component :is="item.icon" size="20" weight="bold" />
          <span>{{ item.label }}</span>
        </router-link>
      </div>
    </SheetModal>

    <Toast />
  </div>
</template>

<style scoped>
.user-avatar {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: var(--color-chip-bg);
  color: var(--color-text-tertiary);
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: 13px;
  overflow: hidden;
  flex-shrink: 0;
}

.user-avatar img { width: 100%; height: 100%; object-fit: cover; }

.sidebar-footer {
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid var(--color-card-border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.admin-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.btn-logout {
  align-self: flex-start;
  padding: 6px 14px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--color-card-border);
  background: var(--color-card-bg);
  color: var(--color-text-secondary);
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  transition: var(--transition-card);
}

.btn-logout:hover { border-color: var(--color-red); color: var(--color-red); }

/* Tombol "Lainnya" di bottom-nav -- reset style <button> global supaya
   tampilannya identik dengan .bnav-item (yang aslinya router-link). */
.bnav-item--button {
  background: none;
  border: none;
  border-radius: 0;
  padding: 0;
  font: inherit;
}

.more-menu-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.more-menu-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 12px;
  border-radius: var(--radius-card);
  color: var(--color-text-primary);
  text-decoration: none;
  font-size: 14px;
  font-weight: 600;
  transition: var(--transition-card);
}

.more-menu-item:hover,
.more-menu-item.router-link-active {
  background: var(--color-green-tint);
  color: var(--color-green);
}
</style>