<script setup>
import { ref, onMounted, onBeforeUnmount, watch, computed } from "vue"
import { PhPlus, PhX, PhEye, PhEyeSlash } from "@phosphor-icons/vue"
import { useRoute } from "vue-router"
import { addCustomer, getCustomers, updateCustomer } from "../services/customerService"
import { getActiveProducts } from "../services/productService"
import SearchInput from "@/components/SearchInput.vue"
import CustomerDetail from "@/components/CustomerDetail.vue"
import { getBillingStatusMap, getCustomerPaymentHistory } from "../services/customerReportService"
import { currentMonth, formatMonthId } from "../utils/date"
import SheetModal from "@/components/SheetModal.vue"
import StatusBadge from "@/components/StatusBadge.vue"
import { useToast } from "@/composables/useToast"
import { maskNik, digitsOnly } from "@/utils/mask"

// NIK disamarkan secara default; bisa dibuka penuh selama sesi tab ini
// (sessionStorage → kembali tersamar saat tab/browser ditutup).
const NIK_PREF_KEY = "zn:show-full-nik"
const showFullNik = ref(sessionStorage.getItem(NIK_PREF_KEY) === "1")
function toggleFullNik() {
  showFullNik.value = !showFullNik.value
  sessionStorage.setItem(NIK_PREF_KEY, showFullNik.value ? "1" : "0")
}
const nikText = (nik) => (showFullNik.value ? String(nik ?? "").trim() : maskNik(nik)) || "–"

const { showToast } = useToast()

const customers = ref([])
const products = ref([])

// form state (tambah pelanggan)
const isAddOpen = ref(false)
const name = ref("")
const phone = ref("")
const nik = ref("") // Kolom baru
const address = ref("")
const productId = ref("")
const price = ref("")
const password = ref("")
const searchQuery = ref("")
// ?filter=debt dipakai tombol "Lihat semua" di Dashboard
const route = useRoute()
const filterStatus = ref(["all", "active", "debt", "inactive"].includes(route.query.filter) ? route.query.filter : "all")

const filterOptions = [
  { key: "all", label: "Semua" },
  { key: "active", label: "Aktif" },
  { key: "debt", label: "Belum lunas" },
  { key: "inactive", label: "Nonaktif" },
]

// ?product=<id> dipakai tombol "Lihat pelanggan" di halaman Produk
const filterProduct = ref(typeof route.query.product === "string" ? route.query.product : "")
const sortBy = ref("name")

// ── Status tagihan (tunggakan & status bulan berjalan) ─────
const billingMap = ref(new Map())
const EMPTY_BILLING = { debt: 0, openCount: 0, currentStatus: null }
const billingOf = (c) => billingMap.value.get(c?.id) || EMPTY_BILLING
const monthLabel = formatMonthId(currentMonth()).replace(/^\w/, ch => ch.toUpperCase())

async function loadBilling() {
  try {
    billingMap.value = await getBillingStatusMap()
  } catch (err) {
    console.error("Gagal memuat status tagihan:", err)
  }
}

const rp = (n) => "Rp " + Number(n || 0).toLocaleString("id-ID")
const initials = (name = "") =>
  name.split(" ").filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase() || "?"

// ── Detail pelanggan (panel kanan / sheet di layar kecil) ──
const selected = ref(null)
const history = ref([])
const loadingHistory = ref(false)
let historyToken = 0

async function selectCustomer(c) {
  selected.value = c
  history.value = []
  loadingHistory.value = true
  const token = ++historyToken
  try {
    const { rows } = await getCustomerPaymentHistory(c.id)
    if (token === historyToken) history.value = rows
  } catch (err) {
    console.error("Gagal memuat riwayat:", err)
  } finally {
    if (token === historyToken) loadingHistory.value = false
  }
}

const wideQuery = window.matchMedia("(min-width: 1100px)")
const isWide = ref(wideQuery.matches)
const onWideChange = (e) => { isWide.value = e.matches }
wideQuery.addEventListener("change", onWideChange)
onBeforeUnmount(() => wideQuery.removeEventListener("change", onWideChange))

const isSubmitting = ref(false);
const isLoadingList = ref(false);

// ── Edit Sheet ────────────────────────────────────────────
const isEditOpen   = ref(false)
const isUpdating   = ref(false)
const isEditDatePickerOpen = ref(false)
const isEditPasswordOpen   = ref(false)
const editForm     = ref({
  id: "", name: "", phone: "", nik: "", address: "",
  product_id: "", product_name: "", custom_price: "", is_active: true,
  join_date: "", balance: 0, password: "", has_password: false
})

function openEdit(customer) {
  let joinDateStr = ""
  if (customer.join_date) {
    const d = customer.join_date.toDate ? customer.join_date.toDate() : new Date(customer.join_date)
    joinDateStr = d.toISOString().slice(0, 10)
  }
  editForm.value = {
    id:           customer.id,
    name:         customer.name         ?? "",
    phone:        customer.phone        ?? "",
    nik:          customer.nik          ?? "",
    address:      customer.address      ?? "",
    product_id:   customer.product_id   ?? "",
    product_name: customer.product_name ?? "",
    custom_price: customer.custom_price ?? "",
    is_active:    customer.is_active    ?? true,
    join_date:    joinDateStr,
    balance:      customer.balance      ?? 0,
    password:     "",
    has_password: !!customer.password_hash
  }
  isEditDatePickerOpen.value = false
  // Password belum diatur → paksa terbuka supaya admin wajib mengisinya.
  isEditPasswordOpen.value = !editForm.value.has_password
  isEditOpen.value = true
}

// auto-fill harga saat ganti paket di form edit
watch(() => editForm.value.product_id, (val) => {
  const p = products.value.find(x => x.id === val)
  if (p) {
    editForm.value.custom_price  = p.price
    editForm.value.product_name  = p.name
  }
})

async function submitEdit() {
  if (isUpdating.value) return
  if (!editForm.value.name || !editForm.value.phone) {
    return alert("Nama dan No HP wajib diisi")
  }
  if (!editForm.value.has_password && !editForm.value.password) {
    return alert("Password cek tagihan wajib diisi untuk pelanggan ini")
  }
  isUpdating.value = true
  try {
    await updateCustomer(editForm.value.id, editForm.value)
    await loadCustomers()
    if (selected.value?.id === editForm.value.id) {
      selected.value = customers.value.find(c => c.id === editForm.value.id) || null
    }
    isEditOpen.value = false
    showToast("Perubahan pelanggan disimpan")
  } catch (err) {
    console.error("Gagal mengupdate pelanggan:", err)
    alert(err.message || "Gagal mengupdate pelanggan")
  } finally {
    isUpdating.value = false
  }
}

const MONTHS_SHORT_ID = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"]
const MONTHS_FULL_ID = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"]

const toDate = (ts) => {
  if (!ts) return null
  const d = ts.toDate ? ts.toDate() : new Date(ts)
  return isNaN(d) ? null : d
}

const joinShort = (ts) => {
  const d = toDate(ts)
  return d ? `Bergabung ${MONTHS_SHORT_ID[d.getMonth()]} ${d.getFullYear()}` : "Pelanggan Lama"
}

const joinFull = (ts) => {
  const d = toDate(ts)
  return d ? `${d.getDate()} ${MONTHS_FULL_ID[d.getMonth()]} ${d.getFullYear()}` : ""
}

function matchesStatus(c, key) {
  if (key === "active") return c.is_active
  if (key === "inactive") return !c.is_active
  if (key === "debt") return billingOf(c).debt > 0
  return true
}

const statusCounts = computed(() => {
  const counts = {}
  for (const opt of filterOptions) {
    counts[opt.key] = customers.value.filter(c => matchesStatus(c, opt.key)).length
  }
  return counts
})

const filteredCustomers = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  const qDigits = digitsOnly(q)
  const list = customers.value.filter((c) => {
    const matchesSearch = !q ||
      c.name.toLowerCase().includes(q) ||
      (c.phone && c.phone.includes(q)) ||
      (c.address && c.address.toLowerCase().includes(q)) ||
      (qDigits.length >= 4 && digitsOnly(c.nik).includes(qDigits))
    const matchesProduct = !filterProduct.value || c.product_id === filterProduct.value
    return matchesSearch && matchesProduct && matchesStatus(c, filterStatus.value)
  })

  if (sortBy.value === "debt") {
    list.sort((a, b) => billingOf(b).debt - billingOf(a).debt || a.name.localeCompare(b.name, "id"))
  } else if (sortBy.value === "name") {
    list.sort((a, b) => a.name.localeCompare(b.name, "id"))
  }
  // "newest" = urutan bawaan getCustomers (created_at desc)
  return list
})

async function loadCustomers() {
  isLoadingList.value = true;

  try {
    customers.value = await getCustomers();
  } catch (error) {
    console.error("Gagal memuat data pelanggan:", error);
  } finally {
    isLoadingList.value = false;
  }
}

async function loadProducts() {
  products.value = await getActiveProducts()
}

// auto isi harga saat pilih paket
watch(productId, (val) => {
  const p = products.value.find(x => x.id === val)
  if (p) {
    price.value = p.price
  }
})

async function submitCustomer() {
  if (isSubmitting.value) return
  if (!name.value || !phone.value || !productId.value) {
    return alert("Nama, HP, dan paket wajib diisi")
  }
  if (!password.value) {
    return alert("Password cek tagihan wajib diisi")
  }

  const product = products.value.find(p => p.id === productId.value)
  isSubmitting.value = true;

  try {
    await addCustomer({
      name: name.value,
      phone: phone.value,
      nik: nik.value,
      address: address.value,
      product_id: product.id,
      product_name: product.name,
      custom_price: Number(price.value),
      password: password.value
    })

    // reset
    name.value = ""
    phone.value = ""
    nik.value = ""
    address.value = ""
    productId.value = ""
    price.value = ""
    password.value = ""

    isAddOpen.value = false
    showToast("Pelanggan berhasil disimpan")
    await loadCustomers()
  } catch (err) {
    console.error("Gagal menambah pelanggan:", err)
    alert(err.message || "Gagal menambah pelanggan")
  } finally {
    isSubmitting.value = false;
  }
}

onMounted(() => {
  loadProducts()
  loadCustomers()
  loadBilling()
})
</script>

<template>
  <div class="cust-page" :class="{ 'cust-page--with-detail': selected && isWide }">
    <section class="cust-list">
      <div class="cust-toolbar">
        <SearchInput v-model="searchQuery" placeholder="Cari nama, no HP, NIK, atau alamat" class="cust-toolbar__search" />
        <select v-model="filterProduct" class="cust-select" aria-label="Filter paket">
          <option value="">Semua paket</option>
          <option v-for="p in products" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
        <select v-model="sortBy" class="cust-select" aria-label="Urutkan">
          <option value="name">Urut nama A–Z</option>
          <option value="debt">Tunggakan terbesar</option>
          <option value="newest">Terbaru bergabung</option>
        </select>
        <button type="button" class="btn-add" @click="isAddOpen = true">
          <PhPlus size="16" weight="bold" /> <span>Tambah pelanggan</span>
        </button>
      </div>

      <div class="cust-chips" role="group" aria-label="Filter status">
        <button
          v-for="opt in filterOptions"
          :key="opt.key"
          type="button"
          class="cust-chip"
          :class="{ 'cust-chip--on': filterStatus === opt.key }"
          @click="filterStatus = opt.key"
        >
          {{ opt.label }} <span class="num cust-chip__count">{{ statusCounts[opt.key] }}</span>
        </button>
      </div>

      <div v-if="isLoadingList" class="card loading-card">
        <div class="spinner"></div>
        <p>Memuat data pelanggan...</p>
      </div>

      <template v-else>
        <div class="cust-table-wrap">
          <table class="cust-table">
            <thead>
              <tr>
                <th scope="col">Pelanggan</th>
                <th scope="col" class="col-nik">
                  <span class="nik-head">
                    NIK / KTP
                    <button
                      type="button"
                      class="nik-toggle"
                      :aria-pressed="showFullNik"
                      :title="showFullNik ? 'Samarkan NIK' : 'Tampilkan NIK lengkap'"
                      @click.stop="toggleFullNik"
                    >
                      <component :is="showFullNik ? PhEyeSlash : PhEye" size="14" weight="bold" />
                      {{ showFullNik ? 'Samarkan' : 'Tampilkan' }}
                    </button>
                  </span>
                </th>
                <th scope="col">Paket</th>
                <th scope="col" class="t-right">Tagihan/bln</th>
                <th scope="col" class="t-right">Saldo</th>
                <th scope="col">{{ monthLabel }}</th>
                <th scope="col" class="t-right">Tunggakan</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="c in filteredCustomers"
                :key="c.id"
                :class="{ 'is-selected': selected?.id === c.id, 'is-inactive': !c.is_active }"
                @click="selectCustomer(c)"
              >
                <td>
                  <button type="button" class="cust-name" @click.stop="selectCustomer(c)">
                    <span class="cust-avatar">{{ initials(c.name) }}</span>
                    <span class="cust-name__text">
                      <span class="cust-name__main">{{ c.name }}</span>
                      <span class="cust-name__sub">{{ c.phone || 'No HP -' }} · {{ joinShort(c.join_date) }}</span>
                    </span>
                  </button>
                </td>
                <td class="col-nik num t-muted nowrap">{{ nikText(c.nik) }}</td>
                <td class="t-muted">{{ c.product_name || 'Tanpa paket' }}</td>
                <td class="t-right num">{{ rp(c.custom_price) }}</td>
                <td class="t-right num t-muted">{{ c.balance > 0 ? rp(c.balance) : '–' }}</td>
                <td>
                  <StatusBadge v-if="!c.is_active" variant="inactive" />
                  <StatusBadge v-else-if="billingOf(c).currentStatus" :variant="billingOf(c).currentStatus" />
                  <span v-else class="badge-muted">Belum terbit</span>
                </td>
                <td class="t-right num" :class="billingOf(c).debt > 0 ? 't-debt' : 't-none'">
                  {{ billingOf(c).debt > 0 ? rp(billingOf(c).debt) : '–' }}
                  <span v-if="billingOf(c).openCount > 1" class="t-sub">{{ billingOf(c).openCount }} bln</span>
                </td>
              </tr>
            </tbody>
          </table>
          <p v-if="filteredCustomers.length === 0" class="empty-state">Tidak ada pelanggan yang cocok.</p>
          <div v-else class="cust-foot">Menampilkan {{ filteredCustomers.length }} dari {{ customers.length }} pelanggan</div>
        </div>

        <!-- Kartu untuk layar kecil -->
        <div class="cust-cards">
          <button
            v-for="c in filteredCustomers"
            :key="c.id"
            type="button"
            class="cust-card"
            @click="selectCustomer(c)"
          >
            <span class="cust-avatar">{{ initials(c.name) }}</span>
            <span class="cust-card__text">
              <span class="cust-name__main">{{ c.name }}</span>
              <span class="cust-name__sub">{{ c.product_name || 'Tanpa paket' }} · {{ rp(c.custom_price) }}</span>
            </span>
            <span class="cust-card__end">
              <StatusBadge v-if="!c.is_active" variant="inactive" />
              <StatusBadge v-else-if="billingOf(c).currentStatus" :variant="billingOf(c).currentStatus" />
              <span v-if="billingOf(c).debt > 0" class="num t-debt">{{ rp(billingOf(c).debt) }}</span>
            </span>
          </button>
          <p v-if="filteredCustomers.length === 0" class="empty-state">Tidak ada pelanggan yang cocok.</p>
        </div>
      </template>
    </section>

    <aside v-if="selected && isWide" class="cust-detail" aria-label="Detail pelanggan">
      <button type="button" class="cust-detail__close" aria-label="Tutup detail" @click="selected = null">
        <PhX size="14" weight="bold" />
      </button>
      <CustomerDetail
        :customer="selected"
        :billing="billingOf(selected)"
        :history="history"
        :loading-history="loadingHistory"
        @edit="openEdit"
      />
    </aside>

    <SheetModal v-if="!isWide" :model-value="!!selected" title="Detail pelanggan" @update:model-value="v => { if (!v) selected = null }">
      <CustomerDetail
        v-if="selected"
        :customer="selected"
        :billing="billingOf(selected)"
        :history="history"
        :loading-history="loadingHistory"
        @edit="c => { selected = null; openEdit(c) }"
      />
    </SheetModal>

    <!-- ── Tambah Pelanggan ── -->
    <SheetModal v-model="isAddOpen" title="Tambah Pelanggan" subtitle="Isi data pelanggan baru">
      <div class="sheet-form">
        <div class="form-group">
          <label class="input-label">Nama Lengkap</label>
          <input v-model="name" placeholder="Contoh: Budi Santoso" class="main-input" />
        </div>
        <div class="form-group">
          <label class="input-label">Nomor WhatsApp</label>
          <input v-model="phone" placeholder="0812..." class="main-input" />
        </div>
        <div class="form-group">
          <label class="input-label">NIK / KTP</label>
          <input v-model="nik" placeholder="Nomor KTP" class="main-input" />
        </div>
        <div class="form-group">
          <label class="input-label">Pilih Paket Internet</label>
          <select v-model="productId" class="main-input">
            <option value="">-- Pilih Paket --</option>
            <option v-for="p in products" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
        </div>
        <div class="form-group">
          <label class="input-label">Harga Custom (Rp)</label>
          <input v-model="price" type="number" placeholder="Harga paket" class="main-input" />
        </div>
        <div class="form-group">
          <label class="input-label">Alamat Pemasangan</label>
          <textarea v-model="address" placeholder="Alamat lengkap lokasi pelanggan" class="main-input" rows="2"></textarea>
        </div>
        <div class="form-group">
          <label class="input-label">Password Cek Tagihan</label>
          <input v-model="password" type="password" placeholder="Wajib diisi" class="main-input" />
          <p class="input-hint">Dipakai pelanggan untuk cek tagihan sendiri lewat website</p>
        </div>
        <button
          @click="submitCustomer"
          class="btn-green full-width"
          :class="{ 'btn-loading': isSubmitting }"
          :disabled="isSubmitting"
        >
          <span v-if="!isSubmitting">Simpan Pelanggan</span>
          <span v-else class="loader-flex"><div class="mini-spinner"></div> Menyimpan...</span>
        </button>
      </div>
    </SheetModal>

    <!-- ── Edit Pelanggan ── -->
    <SheetModal v-model="isEditOpen" :title="`Edit ${editForm.name}`" subtitle="Perubahan akan langsung tersimpan ke database">
      <div v-if="editForm.balance > 0" class="saldo-info-row">
        <span>Saldo Deposit</span>
        <span class="saldo-info-row__value">Rp {{ editForm.balance.toLocaleString('id-ID') }}</span>
      </div>
      <div class="sheet-form">
        <div class="form-group">
          <label class="input-label">Nama Lengkap</label>
          <input v-model="editForm.name" placeholder="Nama pelanggan" class="main-input" />
        </div>
        <div class="form-group">
          <label class="input-label">Nomor WhatsApp</label>
          <input v-model="editForm.phone" placeholder="0812..." class="main-input" />
        </div>
        <div class="form-group">
          <label class="input-label">NIK / KTP</label>
          <input v-model="editForm.nik" placeholder="Nomor KTP" class="main-input" />
        </div>
        <div class="form-group">
          <label class="input-label">Pilih Paket Internet</label>
          <select v-model="editForm.product_id" class="main-input">
            <option value="">-- Pilih Paket --</option>
            <option v-for="p in products" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
        </div>
        <div class="form-group">
          <label class="input-label">Harga Custom (Rp)</label>
          <input v-model="editForm.custom_price" type="number" placeholder="Harga paket" class="main-input" />
        </div>
        <div class="form-group">
          <label class="input-label">Alamat Pemasangan</label>
          <textarea v-model="editForm.address" placeholder="Alamat lengkap" class="main-input" rows="2"></textarea>
        </div>
        <div class="form-group">
          <label class="input-label">Tanggal Bergabung</label>
          <div v-if="!isEditDatePickerOpen" class="join-date-display">
            <span v-if="editForm.join_date">Bergabung sejak {{ joinFull(editForm.join_date) }}</span>
            <span v-else>Tanggal bergabung belum diatur</span>
            <button type="button" class="link-btn" @click="isEditDatePickerOpen = true">Ubah tanggal</button>
          </div>
          <input v-else v-model="editForm.join_date" type="date" class="main-input main-input--focused" />
          <p class="input-hint">Mempengaruhi awal tagihan &amp; eligibilitas promo</p>
        </div>
        <div class="form-group">
          <label class="input-label">Password Cek Tagihan</label>
          <div v-if="editForm.has_password && !isEditPasswordOpen" class="join-date-display">
            <span>Password sudah diatur</span>
            <button type="button" class="link-btn" @click="isEditPasswordOpen = true">Ubah password</button>
          </div>
          <template v-else>
            <input v-model="editForm.password" type="password" placeholder="Wajib diisi" class="main-input main-input--focused" />
            <p v-if="!editForm.has_password" class="input-hint input-hint--warning">Belum diatur — wajib diisi supaya pelanggan bisa cek tagihan</p>
            <p v-else class="input-hint">Kosongkan &amp; simpan tanpa mengubah kalau tidak ingin mengganti password</p>
          </template>
        </div>
        <div class="form-group">
          <label class="input-label">Status Pelanggan</label>
          <div class="status-toggle-group">
            <button type="button" :class="['toggle-btn', editForm.is_active ? 'active' : '']" @click="editForm.is_active = true">Aktif</button>
            <button type="button" :class="['toggle-btn', 'danger-btn', !editForm.is_active ? 'active-danger' : '']" @click="editForm.is_active = false">Nonaktif</button>
          </div>
        </div>
        <button
          class="btn-green full-width"
          :class="{ 'btn-loading': isUpdating }"
          :disabled="isUpdating"
          @click="submitEdit"
        >
          <span v-if="!isUpdating">Simpan Perubahan</span>
          <span v-else class="loader-flex"><div class="mini-spinner"></div> Menyimpan...</span>
        </button>
      </div>
    </SheetModal>
  </div>
</template>

<style scoped>
.num { font-variant-numeric: tabular-nums; }

.cust-page {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 20px;
  align-items: start;
}

.cust-page--with-detail { grid-template-columns: minmax(0, 1fr) minmax(320px, 380px); }

.cust-list { display: flex; flex-direction: column; gap: 12px; min-width: 0; }

.cust-toolbar { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.cust-toolbar__search { flex: 1 1 260px; }

.cust-select {
  width: auto;
  height: 40px;
  padding: 0 12px;
  border-radius: 10px;
  border: 1px solid var(--color-card-border);
  background: var(--color-card-bg);
  font-family: inherit;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-primary);
}

.btn-add {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 40px;
  padding: 0 16px;
  border-radius: 10px;
  background: var(--color-green);
  color: #FFFFFF;
  font-size: 13px;
}

.btn-add:hover { background: var(--color-green-hover); }

.cust-chips { display: flex; flex-wrap: wrap; gap: 6px; }

.cust-chip {
  height: 36px;
  padding: 0 14px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--color-card-border);
  background: var(--color-card-bg);
  color: var(--color-text-primary);
  font-size: 13px;
  font-weight: 600;
}

.cust-chip__count { opacity: .7; margin-left: 2px; }
.cust-chip--on { background: var(--color-dark-surface); border-color: var(--color-dark-surface); color: #FFFFFF; }

.cust-table-wrap {
  background: var(--color-card-bg);
  border: 1px solid var(--color-card-border);
  border-radius: var(--radius-card-lg);
  overflow-x: auto;
}

.cust-table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 14px; }

.cust-table th {
  text-align: left;
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-secondary);
  background: #FAFAFB;
  padding: 10px 14px;
  border-bottom: 1px solid var(--color-card-border);
  white-space: nowrap;
}

.cust-table td {
  padding: 10px 14px;
  border-bottom: 1px solid var(--color-divider);
  vertical-align: middle;
}

.cust-table tbody tr { cursor: pointer; transition: background .12s; }
.cust-table tbody tr:hover { background: var(--color-surface); }
.cust-table tbody tr.is-selected { background: var(--color-green-tint); }
.cust-table tbody tr.is-inactive .cust-name__main { color: var(--color-text-secondary); }
.cust-table tbody tr:last-child td { border-bottom: 0; }

.t-right { text-align: right !important; }
.t-muted { color: var(--color-text-tertiary); }
.t-debt { color: var(--color-red); font-weight: 700; }
.t-none { color: var(--color-text-secondary); }
.t-sub { display: block; font-size: 11px; font-weight: 500; color: var(--color-text-secondary); }

.cust-name {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0;
  border-radius: 0;
  background: none;
  text-align: left;
  font-weight: 400;
  color: inherit;
}

.cust-avatar {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: var(--color-chip-bg);
  color: var(--color-text-tertiary);
  font-size: 12px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.is-selected .cust-avatar { background: var(--color-green); color: #FFFFFF; }

.cust-name__text { display: flex; flex-direction: column; min-width: 0; }
.cust-name__main { font-weight: 600; font-size: 14px; color: var(--color-text-primary); }
.cust-name__sub { font-size: 12px; color: var(--color-text-secondary); }

.badge-muted {
  display: inline-block;
  padding: 4px 10px;
  border-radius: var(--radius-pill);
  font-size: 11px;
  font-weight: 700;
  background: var(--color-chip-bg);
  color: var(--color-chip-text);
  white-space: nowrap;
}

.cust-foot {
  padding: 12px 16px;
  border-top: 1px solid var(--color-divider);
  font-size: 13px;
  color: var(--color-text-secondary);
}

.cust-cards { display: none; flex-direction: column; gap: 8px; }

.cust-card {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 12px 14px;
  border-radius: var(--radius-card);
  border: 1px solid var(--color-card-border);
  background: var(--color-card-bg);
  text-align: left;
  font-weight: 400;
  color: inherit;
}

.cust-card__text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.cust-card__end { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; font-size: 13px; }

.cust-detail {
  position: sticky;
  top: 0;
  background: var(--color-card-bg);
  border: 1px solid var(--color-card-border);
  border-radius: var(--radius-card-lg);
  padding: 20px;
}

.cust-detail__close {
  position: absolute;
  top: 12px;
  right: 12px;
  width: 30px;
  height: 30px;
  padding: 0;
  border-radius: 50%;
  background: var(--color-chip-bg);
  color: var(--color-text-tertiary);
  display: flex;
  align-items: center;
  justify-content: center;
}

.cust-detail :deep(.cd__head) { padding-right: 28px; }

.nowrap { white-space: nowrap; }
.nik-head { display: inline-flex; align-items: center; gap: 8px; }
.nik-toggle {
  display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 8px; border-radius: var(--radius-pill);
  border: 1px solid var(--color-card-border); background: var(--color-card-bg); color: var(--color-text-tertiary);
  font-family: inherit; font-size: 11px; font-weight: 700; text-transform: none; letter-spacing: 0;
}
.nik-toggle:hover, .nik-toggle[aria-pressed="true"] { color: var(--color-green-hover); border-color: var(--color-green); }
/* Panel detail terbuka di layar sedang: NIK sudah tampil lengkap di panel, kolomnya disembunyikan */
@media (max-width: 1500px) {
  .cust-page--with-detail .col-nik { display: none; }
}

@media (max-width: 768px) {
  .cust-table-wrap { display: none; }
  .cust-cards { display: flex; }
  .cust-select { flex: 1 1 140px; }
  .btn-add { flex: 1 1 100%; justify-content: center; }
}

.empty-state {
  text-align: center;
  padding: 48px 20px;
  color: var(--color-text-secondary);
  font-size: 13px;
}

.loading-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 80px 20px;
  gap: 16px;
  color: var(--color-text-secondary);
}

.spinner {
  width: 40px; height: 40px;
  border: 4px solid var(--color-card-border);
  border-top-color: var(--color-green);
  border-radius: 50%;
  animation: spin 1s linear infinite;
}

@keyframes spin { to { transform: rotate(360deg); } }

/* ── Saldo Deposit info (edit sheet) ── */
.saldo-info-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: var(--color-green-tint);
  border: 1px solid var(--color-green-tint-border);
  border-radius: 12px;
  padding: 12px 14px;
  margin-bottom: 14px;
  font-size: 12px;
  font-weight: 600;
  color: var(--color-green-hover);
}

.saldo-info-row__value { font-size: 14px; font-weight: 800; }

/* ── Tanggal Bergabung (edit-on-demand) ── */
.join-date-display {
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: var(--color-surface);
  border: 1px solid var(--color-card-border);
  border-radius: 10px;
  padding: 11px 14px;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-primary);
}

.link-btn {
  border: none;
  background: none;
  color: var(--color-green);
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  padding: 0;
  flex-shrink: 0;
}

.main-input--focused { border-color: var(--color-green); }

/* ── Sheet form ── */
.sheet-form { display: flex; flex-direction: column; gap: 12px; }
.form-group { display: flex; flex-direction: column; }
.input-label { font-size: 12px; font-weight: 600; color: var(--color-text-tertiary); margin-bottom: 4px; }

.main-input {
  padding: 11px 14px;
  border-radius: 10px;
  border: 1px solid var(--color-card-border);
  font-size: 13px;
  font-family: inherit;
  outline: none;
  width: 100%;
  box-sizing: border-box;
  resize: none;
  transition: var(--transition-input);
}

.main-input:focus { border-color: var(--color-green); }

.input-hint { font-size: 11px; color: var(--color-text-secondary); margin-top: 5px; }
.input-hint--warning { color: var(--color-red); font-weight: 600; }

.full-width { width: 100%; }

.btn-green {
  margin-top: 6px;
  padding: 13px;
  border-radius: var(--radius-pill);
  border: none;
  background: var(--color-green);
  color: #FFFFFF;
  font-weight: 700;
  font-size: 14px;
  cursor: pointer;
}

.btn-green:hover:not(:disabled) { background: var(--color-green-hover); }
.btn-loading { opacity: 0.8; cursor: not-allowed; }

.loader-flex { display: flex; align-items: center; justify-content: center; gap: 8px; }
.mini-spinner {
  width: 16px; height: 16px;
  border: 2px solid rgba(255, 255, 255, 0.3);
  border-top-color: #fff;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

.status-toggle-group { display: flex; gap: 8px; margin-top: 4px; }
.toggle-btn {
  flex: 1;
  padding: 10px;
  border-radius: var(--radius-pill);
  border: 1.5px solid var(--color-card-border);
  background: #FFFFFF;
  color: var(--color-text-secondary);
  font-weight: 700;
  font-size: 13px;
  cursor: pointer;
}

.toggle-btn.active {
  background: var(--color-green-tint);
  color: var(--color-green);
  border-color: var(--color-green);
}

.toggle-btn.danger-btn.active-danger {
  background: var(--color-red-tint);
  color: var(--color-red);
  border-color: var(--color-red);
}
</style>
