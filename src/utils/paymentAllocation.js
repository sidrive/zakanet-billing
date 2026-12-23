// Alokasi pembayaran ke invoice terbuka — satu sumber logika untuk pratinjau
// (ringkasan di layar) dan proses simpan, supaya angka yang dilihat admin
// selalu sama dengan yang ditulis ke Firestore.
//
// Aturan (Business_Rules.md §6–§8):
// - Bayar dulu bulan paling lama, tidak boleh loncat bulan.
// - Kurang dari sisa tagihan → invoice jadi "partial".
// - Diskon diperlakukan sebagai pembayaran tambahan tanpa uang tunai.
// - Sisa uang masuk saldo HANYA jika semua invoice terbuka lunas.

/**
 * @param {Array<{id:string, month:string, amount:number, paid_amount?:number}>} invoices
 *   invoice terbuka, sudah urut bulan naik (lihat getOpenInvoices)
 * @param {number} payAmount nominal uang yang diterima
 * @param {number} discount nominal diskon (Rp)
 * @param {number} currentBalance saldo pelanggan saat ini
 */
export function allocatePayment(invoices, payAmount, discount, currentBalance) {
  let remaining = Number(payAmount || 0) + Number(discount || 0)
  const items = []

  for (const inv of invoices) {
    const paidBefore = inv.paid_amount || 0
    const outstanding = inv.amount - paidBefore

    if (remaining <= 0) {
      items.push({ invoice: inv, pay: 0, outstanding, status: paidBefore > 0 ? "partial" : "unpaid" })
      continue
    }

    if (remaining >= outstanding) {
      items.push({ invoice: inv, pay: outstanding, outstanding, status: "paid" })
      remaining -= outstanding
    } else {
      items.push({ invoice: inv, pay: remaining, outstanding, status: "partial" })
      remaining = 0
    }
  }

  const allPaid = items.every(i => i.status === "paid")
  const toBalance = allPaid ? remaining : 0
  const leftDebt = items.reduce((sum, i) => sum + (i.outstanding - i.pay), 0)

  return {
    items,
    toBalance,
    leftDebt,
    finalBalance: (currentBalance || 0) + toBalance
  }
}

export function totalOutstanding(invoices) {
  return invoices.reduce((sum, inv) => sum + (inv.amount - (inv.paid_amount || 0)), 0)
}
