// Ekspor tabel ke CSV yang langsung terbuka rapi di Excel (locale Indonesia):
// pemisah ";" dan BOM UTF-8 supaya huruf non-ASCII tidak rusak.
function cell(value) {
  if (value === null || value === undefined) return ""
  const s = String(value)
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv(headers, rows) {
  return [headers, ...rows].map(r => r.map(cell).join(";")).join("\r\n")
}

export function downloadCsv(filename, headers, rows) {
  const blob = new Blob(["\uFEFF" + toCsv(headers, rows)], { type: "text/csv;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename.endsWith(".csv") ? filename : filename + ".csv"
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
