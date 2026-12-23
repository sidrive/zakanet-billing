export function currentMonth() {
 const d = new Date()
 return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
}

export function formatMonthId(monthId) {
 if (!monthId) return "-"

 const [year, month] = monthId.split("-")
 const date = new Date(Number(year), Number(month) - 1)

 return date.toLocaleDateString("id-ID", {
   month: "long",
   year: "numeric"
 })
}

// "YYYY-MM" dari tanggal LOKAL. Jangan pakai toISOString().slice(0, 7):
// itu UTC, jadi di WIB (UTC+7) tanggal 1 pukul 00.00–06.59 terbaca bulan
// sebelumnya, dan new Date(y, m, 1) selalu jatuh ke bulan sebelumnya.
export function toMonthKey(date = new Date()) {
 return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`
}

// Geser "YYYY-MM" sebanyak `delta` bulan (negatif = mundur).
export function shiftMonth(monthKey, delta) {
 const [y, m] = monthKey.split("-").map(Number)
 return toMonthKey(new Date(y, m - 1 + delta, 1))
}

// "YYYY-MM-DD" dari tanggal LOKAL (pengganti toISOString().slice(0, 10)).
export function toDateKey(date = new Date()) {
 return `${toMonthKey(date)}-${String(date.getDate()).padStart(2, "0")}`
}
