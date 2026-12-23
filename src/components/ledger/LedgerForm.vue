<script setup>
// Form catat/ubah transaksi Pendapatan Lain & Pengeluaran (dipakai LedgerPage).
import MoneyInput from "@/components/MoneyInput.vue"

const form = defineModel({ type: Object, required: true })

defineProps({
  kind: { type: String, required: true }, // "expense" | "revenue"
  categories: { type: Array, default: () => [] },
  submitting: { type: Boolean, default: false },
  error: { type: String, default: "" },
  mode: { type: String, default: "add" }, // "add" | "edit"
})

defineEmits(["submit", "manage-categories", "remove"])

const METHODS = ["Tunai", "Transfer", "Lainnya"]
</script>

<template>
  <form class="lf" @submit.prevent="$emit('submit', false)">
    <div class="lf__field">
      <span class="lf__label">Nominal</span>
      <MoneyInput v-model="form.amount" large aria-label="Nominal" />
    </div>

    <label class="lf__field">
      <span class="lf__label">Keterangan</span>
      <input
        v-model="form.description"
        class="lf__input"
        :placeholder="kind === 'expense' ? 'Contoh: Bayar listrik ruko' : 'Contoh: Penjualan router TP-Link'"
      />
    </label>

    <div class="lf__field">
      <span class="lf__label">Kategori</span>
      <div class="lf__chips" role="radiogroup" aria-label="Kategori">
        <button
          v-for="cat in categories"
          :key="cat.id"
          type="button"
          role="radio"
          :aria-checked="form.category === cat.name"
          class="lf__chip"
          :class="{ 'lf__chip--on': form.category === cat.name }"
          @click="form.category = cat.name"
        >{{ cat.name }}</button>
        <button type="button" class="lf__chip lf__chip--ghost" @click="$emit('manage-categories')">+ Kategori</button>
      </div>
    </div>

    <div class="lf__row">
      <label class="lf__field">
        <span class="lf__label">Tanggal</span>
        <input v-model="form.date" type="date" class="lf__input" />
      </label>
      <div class="lf__field">
        <span class="lf__label">Metode</span>
        <div class="lf__seg" role="radiogroup" aria-label="Metode pembayaran">
          <button
            v-for="m in METHODS"
            :key="m"
            type="button"
            role="radio"
            :aria-checked="form.payment_method === m"
            :class="{ 'lf__seg--on': form.payment_method === m }"
            @click="form.payment_method = m"
          >{{ m }}</button>
        </div>
      </div>
    </div>

    <label v-if="kind === 'revenue'" class="lf__field">
      <span class="lf__label">Nama pembeli / pihak (opsional)</span>
      <input v-model="form.payer_name" class="lf__input" placeholder="Nama pelanggan / pembeli" />
    </label>

    <label v-if="kind === 'expense'" class="lf__toggle">
      <input v-model="form.is_isp_bill" type="checkbox" />
      <span>
        <b>Tagihkan ke ISP Pusat</b>
        <small>Masuk ke kewajiban setoran &amp; nota setoran bagian B</small>
      </span>
    </label>

    <label class="lf__field">
      <span class="lf__label">Catatan (opsional)</span>
      <textarea v-model="form.note" class="lf__input lf__textarea" placeholder="Keterangan tambahan…"></textarea>
    </label>

    <p v-if="error" class="lf__error" role="alert">{{ error }}</p>

    <div class="lf__actions">
      <template v-if="mode === 'add'">
        <button type="submit" class="lf__btn lf__btn--primary" :disabled="submitting">
          {{ submitting ? "Menyimpan…" : "Simpan" }}
        </button>
        <button type="button" class="lf__btn" :disabled="submitting" @click="$emit('submit', true)">Simpan &amp; catat lagi</button>
      </template>
      <template v-else>
        <button type="submit" class="lf__btn lf__btn--primary" :disabled="submitting">
          {{ submitting ? "Menyimpan…" : "Simpan perubahan" }}
        </button>
        <button type="button" class="lf__btn lf__btn--danger" :disabled="submitting" @click="$emit('remove')">Hapus</button>
      </template>
    </div>
  </form>
</template>

<style scoped>
.lf { display: flex; flex-direction: column; gap: 14px; }
.lf__field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.lf__label { font-size: 12px; font-weight: 700; color: var(--color-text-secondary); }
.lf__input {
  height: 44px; padding: 0 12px; border-radius: 12px;
  border: 1px solid var(--color-card-border); background: var(--color-card-bg);
  font-family: inherit; font-size: 14px; color: var(--color-text-primary); box-sizing: border-box;
}
.lf__input:focus { outline: 0; border-color: var(--color-green); box-shadow: 0 0 0 3px var(--color-green-tint); }
.lf__textarea { height: 72px; padding: 10px 12px; resize: vertical; }
.lf__row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); gap: 10px; }

.lf__chips { display: flex; flex-wrap: wrap; gap: 6px; }
.lf__chip {
  height: 32px; padding: 0 12px; border-radius: var(--radius-pill);
  border: 1px solid var(--color-card-border); background: var(--color-card-bg);
  color: var(--color-text-primary); font-size: 12px; font-weight: 600;
}
.lf__chip--on { background: var(--color-dark-surface); border-color: var(--color-dark-surface); color: #FFFFFF; }
.lf__chip--ghost { border-style: dashed; color: var(--color-text-secondary); }

.lf__seg { display: flex; gap: 3px; padding: 3px; border-radius: 12px; background: #E4E5E9; height: 44px; box-sizing: border-box; }
.lf__seg button { flex: 1; padding: 0 6px; border-radius: 9px; background: transparent; color: var(--color-text-quaternary); font-size: 12px; font-weight: 700; }
.lf__seg .lf__seg--on { background: #FFFFFF; color: var(--color-text-primary); box-shadow: 0 1px 3px rgba(0,0,0,.1); }

.lf__toggle {
  display: flex; gap: 10px; align-items: flex-start; padding: 12px; border-radius: 12px;
  background: var(--color-orange-tint); cursor: pointer;
}
.lf__toggle input { width: 18px; height: 18px; margin: 2px 0 0; accent-color: var(--color-orange-icon); flex-shrink: 0; }
.lf__toggle span { display: flex; flex-direction: column; font-size: 13px; color: var(--color-orange-text); }
.lf__toggle small { font-size: 12px; opacity: .85; }

.lf__error { margin: 0; font-size: 13px; color: var(--color-red); background: var(--color-red-tint); padding: 8px 12px; border-radius: 10px; }

.lf__actions { display: flex; gap: 8px; }
.lf__btn {
  flex: 1; height: 44px; padding: 0 12px; border-radius: 12px;
  border: 1px solid var(--color-card-border); background: var(--color-card-bg);
  color: var(--color-text-primary); font-size: 14px; font-weight: 700;
}
.lf__btn--primary { background: var(--color-green); border-color: var(--color-green); color: #FFFFFF; }
.lf__btn--danger { flex: 0 0 auto; color: var(--color-red); }
.lf__btn:disabled { opacity: .5; cursor: not-allowed; }
</style>
