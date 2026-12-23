// Penyamaran data identitas untuk tampilan daftar.
// NIK lengkap tetap bisa dicari dan tetap terlihat di panel detail pelanggan.

// Hanya digit, supaya "3201 2345 ..." dan "3201-2345..." tetap cocok saat dicari
export const digitsOnly = (value) => String(value ?? "").replace(/\D/g, "")

// 3201234567890012 → 3201 •••• •••• 0012
export function maskNik(nik) {
  const d = digitsOnly(nik)
  if (!d) return ""
  if (d.length <= 8) return d
  return `${d.slice(0, 4)} •••• •••• ${d.slice(-4)}`
}
