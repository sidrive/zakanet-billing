// ============================================================
// Service: Laporan Pembayaran per Pelanggan
//
// Hanya mengambil data dari Firestore lalu menyerahkan agregasinya
// ke utils/customerReport.js (supaya tidak ada logika hitung di sini
// maupun di view).
//
// Sumber data:
// - `customers` → identitas, paket, join_date
// - `invoices`  → riwayat tagihan bulanan (amount, paid_amount, status, paid_at)
// ============================================================
import { collection, getDocs, query, where } from "firebase/firestore"
import { db } from "../firebase"
import {
  summarizeCustomers,
  buildPaymentHistory,
  aggregateHistory,
  summarizeBillingStatus
} from "@/utils/customerReport"
import { currentMonth } from "@/utils/date"

const customerRef = collection(db, "customers")
const invoiceRef = collection(db, "invoices")

// Daftar pelanggan + lama berlangganan + total pembayaran.
export async function getCustomerPaymentSummary() {
  const [customerSnap, invoiceSnap] = await Promise.all([
    getDocs(customerRef),
    getDocs(invoiceRef)
  ])

  const customers = customerSnap.docs.map(d => ({ id: d.id, ...d.data() }))
  const invoices = invoiceSnap.docs.map(d => ({ id: d.id, ...d.data() }))

  return summarizeCustomers(customers, invoices)
}

// Riwayat pembayaran tagihan internet satu pelanggan.
export async function getCustomerPaymentHistory(customerId) {
  if (!customerId) return { rows: [], totals: aggregateHistory([]) }

  const snap = await getDocs(query(invoiceRef, where("customer_id", "==", customerId)))
  const rows = buildPaymentHistory(snap.docs.map(d => ({ id: d.id, ...d.data() })))

  return { rows, totals: aggregateHistory(rows) }
}

// Status tagihan semua pelanggan: total tunggakan + status bulan berjalan.
// Hanya membaca invoice terbuka & invoice bulan ini (bukan seluruh riwayat).
export async function getBillingStatusMap() {
  const [openSnap, monthSnap] = await Promise.all([
    getDocs(query(invoiceRef, where("status", "in", ["unpaid", "partial"]))),
    getDocs(query(invoiceRef, where("month", "==", currentMonth())))
  ])

  return summarizeBillingStatus(
    openSnap.docs.map(d => d.data()),
    monthSnap.docs.map(d => d.data())
  )
}
