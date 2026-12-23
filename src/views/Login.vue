<script setup>
import { ref, watch } from "vue"
import { useRouter } from "vue-router"
import { useAuth } from "@/composables/useAuth"
import { PhWallet, PhReceipt, PhChartBar, PhHourglassMedium, PhWarningCircle, PhSignOut } from "@phosphor-icons/vue"

const router = useRouter()
const { state, loginWithGoogle, logout, refreshAuthorization } = useAuth()

const isSigningIn = ref(false)
const isChecking = ref(false)
const errorMessage = ref("")

// Redirect ke dashboard begitu status jadi "approved" — dipasang sebagai
// watcher (bukan dicek sekali setelah await loginWithGoogle()) supaya tidak
// kena race condition: pengecekan authorized_users ke Firestore baru selesai
// SETELAH signInWithPopup resolve, jadi status bisa saja masih belum ter-update
// tepat di titik itu. Watcher ini menangkap perubahan status kapan pun terjadi.
watch(() => state.status, (status) => {
  if (status === "approved") {
    router.replace("/")
  }
}, { immediate: true })

async function handleGoogleLogin() {
  errorMessage.value = ""
  isSigningIn.value = true
  try {
    await loginWithGoogle()
  } catch (err) {
    console.error("Gagal login:", err)
    // Popup ditutup sendiri oleh pengguna bukan error yang perlu ditampilkan
    if (err?.code === "auth/popup-closed-by-user" || err?.code === "auth/cancelled-popup-request") return
    errorMessage.value = err?.code === "auth/popup-blocked"
      ? "Popup login diblokir browser. Izinkan popup untuk situs ini lalu coba lagi."
      : "Gagal masuk dengan Google. Coba lagi."
  } finally {
    isSigningIn.value = false
  }
}

async function handleRetry() {
  isChecking.value = true
  try {
    await refreshAuthorization()
  } finally {
    isChecking.value = false
  }
}

async function handleLogout() {
  await logout()
}
</script>

<template>
  <div class="login">
    <section class="brand-panel" aria-hidden="true">
      <div class="brand-panel__logo"><span class="logo-icon">Zn</span> Zakanet Billing</div>
      <div class="brand-panel__body">
        <h1>Tagihan beres,<br />setoran jelas,<br /><span>laporan rapi.</span></h1>
        <p>Kelola pelanggan, terima pembayaran, dan cetak nota setoran ISP Pusat dari satu tempat.</p>
        <ul>
          <li><PhWallet size="18" weight="bold" /> Pembayaran otomatis melunasi bulan terlama</li>
          <li><PhReceipt size="18" weight="bold" /> Nota setoran ISP siap cetak</li>
          <li><PhChartBar size="18" weight="bold" /> Laba rugi &amp; tren bulanan</li>
        </ul>
      </div>
      <small>© {{ new Date().getFullYear() }} Zakanet</small>
    </section>

    <section class="form-panel">
      <div class="login-card">
        <div class="login-card__mobile-logo"><span class="logo-icon">Zn</span> Zakanet Billing</div>

        <!-- ── Belum login ── -->
        <template v-if="!state.user">
          <h2 class="login-card__title">Masuk</h2>
          <p class="login-card__subtitle">Gunakan akun Google yang sudah disetujui admin.</p>
          <button class="btn-google" :disabled="isSigningIn" @click="handleGoogleLogin">
            <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
              <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3c-1.6 4.7-6.1 8-11.3 8-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.5 6.1 29.5 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.7-.4-3.5z"/>
              <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.6 15.9 18.9 13 24 13c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.5 6.1 29.5 4 24 4 16 4 9.1 8.5 6.3 14.7z"/>
              <path fill="#4CAF50" d="M24 44c5.4 0 10.3-2.1 14-5.4l-6.5-5.5c-2 1.4-4.6 2.3-7.5 2.3-5.2 0-9.6-3.3-11.3-8l-6.5 5C9 39.5 15.9 44 24 44z"/>
              <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.3-2.2 4.2-4.1 5.6l6.5 5.5C41.5 36.6 44 30.9 44 24c0-1.3-.1-2.7-.4-3.5z"/>
            </svg>
            <span>{{ isSigningIn ? 'Menunggu Google…' : 'Masuk dengan Google' }}</span>
          </button>
          <p v-if="errorMessage" class="login-card__error" role="alert">{{ errorMessage }}</p>
          <p class="login-card__note">Akun baru akan berstatus <b>menunggu persetujuan</b> sampai pemilik mengaktifkannya.</p>
        </template>

        <!-- ── Sedang memeriksa status akun ── -->
        <div v-else-if="!state.status" class="login-card__center">
          <div class="spinner"></div>
          <p class="login-card__subtitle">Memeriksa akun…</p>
        </div>

        <!-- ── Menunggu persetujuan ── -->
        <template v-else-if="state.status === 'pending'">
          <div class="status-icon status-icon--wait"><PhHourglassMedium size="26" weight="bold" /></div>
          <h2 class="login-card__title">Menunggu persetujuan</h2>
          <div class="account">
            <span class="account__avatar">
              <img v-if="state.user.photoURL" :src="state.user.photoURL" alt="" referrerpolicy="no-referrer" />
              <span v-else>{{ (state.user.displayName || state.user.email).charAt(0).toUpperCase() }}</span>
            </span>
            <span class="account__text">
              <b>{{ state.user.displayName || 'Akun Google' }}</b>
              <small>{{ state.user.email }}</small>
            </span>
          </div>
          <p class="login-card__subtitle">Akun sudah tercatat. Minta pemilik/admin menyetujui akun ini, lalu tekan <b>Periksa lagi</b>.</p>
          <button class="btn-green" :disabled="isChecking" @click="handleRetry">{{ isChecking ? 'Memeriksa…' : 'Periksa lagi' }}</button>
          <button class="btn-text" @click="handleLogout"><PhSignOut size="15" weight="bold" /> Pakai akun lain</button>
        </template>

        <!-- ── Error ── -->
        <template v-else-if="state.status === 'error'">
          <div class="status-icon status-icon--err"><PhWarningCircle size="26" weight="bold" /></div>
          <h2 class="login-card__title">Gagal memeriksa akun</h2>
          <p class="login-card__subtitle">Periksa koneksi internet lalu coba lagi.</p>
          <button class="btn-green" :disabled="isChecking" @click="handleRetry">{{ isChecking ? 'Memeriksa…' : 'Coba lagi' }}</button>
          <button class="btn-text" @click="handleLogout"><PhSignOut size="15" weight="bold" /> Keluar</button>
        </template>

        <!-- ── Approved: sekilas sebelum watcher redirect ── -->
        <div v-else class="login-card__center">
          <div class="spinner"></div>
          <p class="login-card__subtitle">Berhasil masuk, mengarahkan…</p>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.login { min-height: 100vh; min-height: 100dvh; display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); background: var(--color-page-bg); }

.brand-panel {
  display: flex; flex-direction: column; justify-content: space-between; gap: 32px; padding: 40px 48px;
  background: var(--color-dark-surface); color: #FFFFFF;
}
.brand-panel__logo, .login-card__mobile-logo { display: flex; align-items: center; gap: 10px; font-size: 16px; font-weight: 800; }
.brand-panel__body { max-width: 460px; }
.brand-panel h1 { font-size: 40px; line-height: 1.12; font-weight: 800; letter-spacing: -.02em; margin: 0 0 16px; }
.brand-panel h1 span { color: #6EE7B7; }
.brand-panel p { font-size: 15px; color: var(--color-dark-surface-text); margin: 0 0 28px; }
.brand-panel ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
.brand-panel li { display: flex; align-items: center; gap: 12px; font-size: 14px; font-weight: 600; }
.brand-panel li svg { width: 34px; height: 34px; padding: 8px; border-radius: 10px; background: rgba(255,255,255,.08); color: #6EE7B7; flex-shrink: 0; }
.brand-panel small { font-size: 12px; color: var(--color-dark-surface-text); }

.form-panel { display: flex; align-items: center; justify-content: center; padding: 24px; }
.login-card {
  width: 100%; max-width: 380px; display: flex; flex-direction: column; gap: 14px;
  background: var(--color-card-bg); border: 1px solid var(--color-card-border); border-radius: var(--radius-card-lg);
  padding: 32px 28px;
}
.login-card__mobile-logo { display: none; color: var(--color-text-primary); margin-bottom: 8px; }
.login-card__title { font-size: 22px; font-weight: 800; color: var(--color-text-primary); margin: 0; }
.login-card__subtitle { font-size: 14px; color: var(--color-text-secondary); margin: 0; }
.login-card__error { margin: 0; font-size: 13px; color: var(--color-red); background: var(--color-red-tint); padding: 10px 12px; border-radius: 10px; }
.login-card__note { margin: 4px 0 0; font-size: 12px; color: var(--color-text-secondary); padding-top: 14px; border-top: 1px solid var(--color-divider); }
.login-card__center { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 24px 0; }

.btn-google {
  display: flex; align-items: center; justify-content: center; gap: 10px; width: 100%; height: 48px; padding: 0 16px;
  border-radius: 12px; border: 1px solid var(--color-card-border); background: var(--color-card-bg);
  color: var(--color-text-primary); font-size: 15px; font-weight: 700;
}
.btn-google:hover:not(:disabled) { border-color: var(--color-text-quaternary); background: var(--color-surface); }
.btn-google:disabled { opacity: .6; cursor: wait; }

.btn-green {
  width: 100%; height: 46px; border-radius: 12px; background: var(--color-green); color: #FFFFFF; font-size: 14px; font-weight: 700;
}
.btn-green:hover:not(:disabled) { background: var(--color-green-hover); }
.btn-green:disabled { opacity: .6; cursor: wait; }
.btn-text {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; align-self: center;
  background: none; padding: 6px 10px; color: var(--color-text-secondary); font-size: 13px; font-weight: 600; border-radius: 8px;
}
.btn-text:hover { color: var(--color-red); }

.status-icon { width: 52px; height: 52px; border-radius: 14px; display: flex; align-items: center; justify-content: center; }
.status-icon--wait { background: var(--color-orange-tint); color: var(--color-orange-icon); }
.status-icon--err { background: var(--color-red-tint); color: var(--color-red); }

.account { display: flex; align-items: center; gap: 12px; padding: 12px; border-radius: 12px; background: var(--color-surface); }
.account__avatar { width: 40px; height: 40px; border-radius: 50%; overflow: hidden; flex-shrink: 0; background: var(--color-green-tint); color: var(--color-green-hover); font-weight: 800; display: flex; align-items: center; justify-content: center; }
.account__avatar img { width: 100%; height: 100%; object-fit: cover; }
.account__text { display: flex; flex-direction: column; min-width: 0; font-size: 14px; color: var(--color-text-primary); }
.account__text small { font-size: 12px; color: var(--color-text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.spinner { width: 30px; height: 30px; border-radius: 50%; border: 3px solid var(--color-card-border); border-top-color: var(--color-green); animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

@media (max-width: 860px) {
  .login { grid-template-columns: minmax(0, 1fr); }
  .brand-panel { display: none; }
  .login-card__mobile-logo { display: flex; }
  .form-panel { align-items: flex-start; padding: 12vh 16px 24px; }
}
</style>
