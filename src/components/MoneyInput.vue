<script setup>
// Input nominal Rupiah: tampil dengan pemisah ribuan, v-model tetap angka.
import { computed } from "vue"

const props = defineProps({
  modelValue: { type: [Number, String], default: "" },
  placeholder: { type: String, default: "0" },
  large: { type: Boolean, default: false },
})
const emit = defineEmits(["update:modelValue"])

const text = computed({
  get: () => (Number(props.modelValue) ? Number(props.modelValue).toLocaleString("id-ID") : ""),
  set: (v) => emit("update:modelValue", Number(String(v).replace(/\D/g, "")) || ""),
})
</script>

<template>
  <label class="money" :class="{ 'money--lg': large }">
    <span class="money__prefix">Rp</span>
    <input v-model="text" inputmode="numeric" :placeholder="placeholder" class="money__input" v-bind="$attrs" />
  </label>
</template>

<script>
export default { inheritAttrs: false }
</script>

<style scoped>
.money {
  display: flex; align-items: center; gap: 8px;
  height: 44px; padding: 0 14px; border-radius: 12px;
  border: 1px solid var(--color-card-border); background: var(--color-card-bg);
  cursor: text;
}
.money:focus-within { border-color: var(--color-green); box-shadow: 0 0 0 3px var(--color-green-tint); }
.money__prefix { font-weight: 700; color: var(--color-text-secondary); font-size: 14px; }
.money__input {
  flex: 1; min-width: 0; width: auto; border: 0; outline: 0; padding: 0; background: transparent;
  font-family: inherit; font-size: 15px; font-weight: 700; font-variant-numeric: tabular-nums; color: var(--color-text-primary);
}
.money--lg { height: 56px; }
.money--lg .money__prefix { font-size: 16px; }
.money--lg .money__input { font-size: 22px; font-weight: 800; }
</style>
