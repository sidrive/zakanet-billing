<script setup>
import { computed } from "vue"
import { PhWallet, PhPencilSimple, PhWhatsappLogo } from "@phosphor-icons/vue"
import StatusBadge from "@/components/StatusBadge.vue"
import { toDate } from "@/utils/customerReport"

const props = defineProps({
  customer: { type: Object, required: true },
  billing: { type: Object, default: null },     // { debt, openCount, currentStatus }
  history: { type: Array, default: () => [] },  // buildPaymentHistory rows (terbaru di atas)
  loadingHistory: { type: Boolean, default: false },
})

defineEmits(["edit"])

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"]
const MONTHS_FULL = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"]

const rp = (n) => "Rp " + Number(n || 0).toLocaleString("id-ID")

const initials = computed(() =>
  (props.customer.name || "?").split(" ").filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase()
)

const joinLabel = computed(() => {
  const d = toDate(props.customer.join_date)
  return d ? `sejak ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}` : "pelanggan lama"
})

// 6 bulan terakhir, urut lama → baru untuk strip riwayat.
const recent = computed(() =>
  props.history.slice(0, 6).reverse().map(row => {
    const [y, m] = row.month.split("-").map(Number)
    return {
      ...row,
      short: MONTHS_SHORT[(m || 1) - 1],
      full: `${MONTHS_FULL[(m || 1) - 1]} ${y}`,
    }
  })
)


// wa.me butuh format internasional tanpa "+" / "0" di depan.
const waLink = computed(() => {
  const digits = String(props.customer.phone || "").replace(/\D/g, "")
  if (!digits) return null
  const intl = digits.startsWith("0") ? "62" + digits.slice(1) : digits
  return `https://wa.me/${intl}`
})
</script>

<template>
  <div class="cd">
    <div class="cd__head">
      <span class="cd__avatar">{{ initials }}</span>
      <div class="cd__id">
        <div class="cd__name">{{ customer.name }}</div>
        <div class="cd__sub">{{ customer.phone || 'No HP -' }} · {{ joinLabel }}</div>
      </div>
      <StatusBadge :variant="customer.is_active === false ? 'inactive' : 'active'" />
    </div>

    <div class="cd__stats">
      <div class="cd__stat">
        <div class="cd__stat-label">Tunggakan</div>
        <div class="cd__stat-value num" :class="{ 'is-red': billing?.debt > 0 }">{{ rp(billing?.debt) }}</div>
        <div v-if="billing?.openCount" class="cd__stat-hint">{{ billing.openCount }} bulan</div>
      </div>
      <div class="cd__stat">
        <div class="cd__stat-label">Saldo</div>
        <div class="cd__stat-value num">{{ rp(customer.balance) }}</div>
      </div>
    </div>

    <dl class="cd__facts">
      <div><dt>Paket</dt><dd>{{ customer.product_name || 'Tanpa paket' }}</dd></div>
      <div><dt>Tagihan bulanan</dt><dd class="num">{{ rp(customer.custom_price) }}</dd></div>
      <div v-if="customer.nik"><dt>NIK</dt><dd>{{ customer.nik }}</dd></div>
      <div v-if="customer.address"><dt>Alamat</dt><dd>{{ customer.address }}</dd></div>
    </dl>

    <div class="cd__history">
      <div class="cd__section-title">Riwayat 6 bulan</div>
      <p v-if="loadingHistory" class="cd__muted">Memuat riwayat…</p>
      <p v-else-if="!recent.length" class="cd__muted">Belum ada tagihan.</p>
      <template v-else>
        <div class="cd__strip">
          <div v-for="r in recent" :key="r.id" class="cd__strip-cell">
            <span class="cd__strip-bar" :class="`is-${r.status}`" :title="`${r.full}`"></span>
            <span class="cd__strip-month">{{ r.short }}</span>
          </div>
        </div>
        <ul class="cd__rows">
          <li v-for="r in [...recent].reverse()" :key="r.id">
            <span class="cd__row-month">{{ r.full }}</span>
            <span class="cd__row-amt num">{{ r.outstanding > 0 ? 'sisa ' + rp(r.outstanding) : rp(r.amount) }}</span>
            <StatusBadge :variant="r.status" />
          </li>
        </ul>
      </template>
    </div>

    <div class="cd__actions">
      <router-link
        v-if="customer.is_active !== false"
        :to="{ path: '/payments', query: { customer: customer.id } }"
        class="cd__btn cd__btn--primary"
      >
        <PhWallet size="16" weight="bold" /> Terima pembayaran
      </router-link>
      <div class="cd__actions-row">
        <button type="button" class="cd__btn" @click="$emit('edit', customer)">
          <PhPencilSimple size="16" weight="bold" /> Ubah data
        </button>
        <a v-if="waLink" :href="waLink" target="_blank" rel="noopener" class="cd__btn">
          <PhWhatsappLogo size="16" weight="bold" /> Chat WA
        </a>
      </div>
    </div>
  </div>
</template>

<style scoped>
.num { font-variant-numeric: tabular-nums; }
.cd { display: flex; flex-direction: column; gap: 16px; }

.cd__head { display: flex; align-items: center; gap: 12px; }
.cd__avatar {
  width: 48px; height: 48px; border-radius: 14px; flex-shrink: 0;
  background: var(--color-green-tint); color: var(--color-green);
  font-weight: 800; font-size: 16px;
  display: flex; align-items: center; justify-content: center;
}
.cd__id { flex: 1; min-width: 0; }
.cd__name { font-size: 17px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cd__sub { font-size: 13px; color: var(--color-text-secondary); }

.cd__stats { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.cd__stat { background: var(--color-surface); border-radius: 12px; padding: 12px; }
.cd__stat-label { font-size: 12px; color: var(--color-text-secondary); }
.cd__stat-value { font-size: 18px; font-weight: 800; }
.cd__stat-value.is-red { color: var(--color-red); }
.cd__stat-hint { font-size: 11px; color: var(--color-text-secondary); }

.cd__facts { display: flex; flex-direction: column; gap: 6px; font-size: 13px; margin: 0; }
.cd__facts div { display: flex; justify-content: space-between; gap: 16px; }
.cd__facts dt { color: var(--color-text-secondary); flex-shrink: 0; }
.cd__facts dd { margin: 0; font-weight: 600; text-align: right; }

.cd__section-title { font-size: 13px; font-weight: 700; margin-bottom: 8px; }
.cd__muted { font-size: 13px; color: var(--color-text-secondary); }

.cd__strip { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px; margin-bottom: 10px; }
.cd__strip-cell { display: flex; flex-direction: column; align-items: center; gap: 4px; }
.cd__strip-bar { width: 100%; height: 26px; border-radius: 6px; background: var(--color-chip-bg); }
.cd__strip-bar.is-paid { background: var(--color-green); }
.cd__strip-bar.is-partial { background: var(--color-orange-icon); }
.cd__strip-bar.is-unpaid { background: var(--color-red); }
.cd__strip-month { font-size: 11px; color: var(--color-text-secondary); }

.cd__rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.cd__rows li {
  display: flex; align-items: center; gap: 10px;
  padding: 8px 0; border-bottom: 1px solid var(--color-divider); font-size: 13px;
}
.cd__rows li:last-child { border-bottom: 0; }
.cd__row-month { flex: 1; font-weight: 600; }
.cd__row-amt { color: var(--color-text-tertiary); }

.cd__actions { display: flex; flex-direction: column; gap: 8px; }
.cd__actions-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; }
.cd__btn {
  height: 42px; padding: 0 12px; border-radius: 12px;
  border: 1px solid var(--color-card-border); background: #FFFFFF;
  color: var(--color-text-primary); text-decoration: none;
  font-size: 13px; font-weight: 700; font-family: inherit;
  display: flex; align-items: center; justify-content: center; gap: 8px; cursor: pointer;
}
.cd__btn:hover { border-color: var(--color-green-tint-border); }
.cd__btn--primary { height: 46px; border: 0; background: var(--color-green); color: #FFFFFF; font-size: 14px; }
.cd__btn--primary:hover { background: var(--color-green-hover); }
</style>
