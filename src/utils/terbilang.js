// Angka → kata dalam Bahasa Indonesia, untuk baris "Terbilang" di nota.
// Contoh: 13050000 → "tiga belas juta lima puluh ribu rupiah"
const SATUAN = ["", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh", "sebelas"]

function eja(n) {
  if (n < 12) return SATUAN[n]
  if (n < 20) return eja(n - 10) + " belas"
  if (n < 100) return eja(Math.floor(n / 10)) + " puluh" + (n % 10 ? " " + eja(n % 10) : "")
  if (n < 200) return "seratus" + (n - 100 ? " " + eja(n - 100) : "")
  if (n < 1000) return eja(Math.floor(n / 100)) + " ratus" + (n % 100 ? " " + eja(n % 100) : "")
  if (n < 2000) return "seribu" + (n - 1000 ? " " + eja(n - 1000) : "")
  if (n < 1e6) return eja(Math.floor(n / 1000)) + " ribu" + (n % 1000 ? " " + eja(n % 1000) : "")
  if (n < 1e9) return eja(Math.floor(n / 1e6)) + " juta" + (n % 1e6 ? " " + eja(n % 1e6) : "")
  if (n < 1e12) return eja(Math.floor(n / 1e9)) + " miliar" + (n % 1e9 ? " " + eja(n % 1e9) : "")
  return eja(Math.floor(n / 1e12)) + " triliun" + (n % 1e12 ? " " + eja(n % 1e12) : "")
}

export function terbilang(value) {
  const n = Math.round(Math.abs(Number(value) || 0))
  if (n === 0) return "nol rupiah"
  return (value < 0 ? "minus " : "") + eja(n).trim().replace(/\s+/g, " ") + " rupiah"
}
