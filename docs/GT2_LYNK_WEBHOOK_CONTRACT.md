# GT2 — Lynk.id Webhook Integration Contract

**Tanggal:** 13 Desember 2026  
**Project:** Gajian Terkendali 2.0  
**Repository:** rovainc-studio/gajian-terkendali-lab  
**Related PR:** #136  
**Status:** Documented — Live integration pending

## 01. Objective

Mengintegrasikan pembayaran Lynk.id dengan sistem lisensi GT2 untuk mendukung aktivasi pelanggan secara mandiri, tanpa registrasi manual Cloudflare Zero Trust, OTP Cloudflare, atau deployment oleh pelanggan.

Pelanggan tetap menggunakan akun Google dan Google Sheets masing-masing.

## 02. Official Reference

Lynk Webhook Documentation:

https://documenter.getpostman.com/view/43601478/2sBXc8o3kn

Referensi telah diperiksa berdasarkan teks dokumentasi dan enam screenshot yang diberikan owner pada 13 Desember 2026.

## 03. Webhook Contract

| Parameter | Specification |
|---|---|
| HTTP Method | POST |
| Content-Type | application/json |
| Authentication header | X-Lynk-Signature |
| Authentication secret | Merchant Key |
| Hash algorithm | SHA-256 |
| Payment event | payment.received |
| Success response | HTTP 200 |

Signature construction:

SHA256(amount + refId + message_id + merchantKey)

Amount pada signature merujuk pada totals.grandTotal.

Merchant Key wajib disimpan sebagai encrypted environment secret dan tidak boleh ditampilkan kepada pelanggan.

## 04. Payload Mapping

| Field | Purpose |
|---|---|
| event | Event type |
| data.message_action | Transaction action |
| data.message_code | Transaction status code |
| data.message_id | Message identifier |
| data.message_data.refId | Payment reference |
| data.message_data.createdAt | Transaction timestamp |
| data.message_data.customer.email | Customer email |
| data.message_data.items[].uuid | Product identifier |
| data.message_data.items[].price | Product price |
| data.message_data.items[].qty | Product quantity |
| data.message_data.totals.grandTotal | Net seller proceeds |
| data.message_data.totals.totalPrice | Item price total |
| data.message_data.totals.discount | Discount |
| data.message_data.voucherCode | Applied voucher |
| data.message_data.voucherQuantity | Remaining voucher quantity |

## 05. Integration Findings

### F01 — Cloudflare Access incompatibility

Lynk.id Test URL menghasilkan HTTP 302 karena endpoint GT2 masih berada di belakang Cloudflare Access.

Dokumentasi resmi hanya menunjukkan X-Lynk-Signature sebagai authentication header.

Dukungan custom HTTP headers untuk Cloudflare Service Auth belum terdokumentasi.

Status: Awaiting Lynk.id support confirmation.

### F02 — Customer email availability

Webhook menyediakan customer.email.

Namun, email tidak termasuk dalam komponen signature yang didokumentasikan.

Email dari payload tidak boleh langsung dianggap sebagai identitas pembeli yang telah terverifikasi.

Automatic license delivery membutuhkan sumber identitas pembeli yang tepercaya.

### F03 — Payload compatibility

Field customerPay yang digunakan adapter GT2 saat ini tidak tercantum dalam contoh payload resmi yang diperiksa.

Adapter perlu dicocokkan dengan kontrak webhook dan Open API Lynk.id sebelum rilis.

grandTotal webhook merupakan pendapatan bersih penjual. Nilai ini tidak boleh langsung dianggap sebagai nominal pembayaran pelanggan.

Product UUID webhook juga tidak boleh diasumsikan identik dengan API block_id.

### F04 — Complimentary transactions

Dokumentasi menunjukkan dukungan informasi voucher.

Namun, belum ada bukti bahwa checkout dengan diskon 100% menghasilkan payment.received dan order berstatus PAID.

Adapter saat ini belum mendukung transaksi Rp0.

Owner Key dipisahkan dari transaksi komersial.

## 06. Target Architecture

Lynk.id Payment
→ GT2 Webhook
→ Signature Verification
→ Independent Order Verification
→ Product and Payment Validation
→ Idempotent Payment Proof
→ License Issuance
→ License Delivery
→ Google OAuth
→ Customer Google Sheets
→ GT2 Dashboard

Cloudflare Access digunakan untuk lingkungan internal dan closed pilot.

Pelanggan komersial menggunakan autentikasi GT2 sendiri tanpa mengonsumsi seat Zero Trust.

## 07. Infrastructure Configuration

Customer application:

https://gt2-customer-alpha.pages.dev

Webhook endpoint:

https://gt2-customer-alpha.pages.dev/auth/lynk/webhook

Production configuration:

| Variable | Type |
|---|---|
| GT2_LYNK_API_KEY | Secret |
| GT2_LYNK_MERCHANT_KEY | Secret |
| GT2_LYNK_BLOCK_ID | Variable |
| GT2_LYNK_MIN_IDR | Variable |
| GT2_AUTH_KEY | Secret |
| GT2_ORDER_KEY | Secret |
| GT2_GOOGLE_CLIENT_SECRET | Secret |
| GT2_AUTH_DB | D1 binding |
| GT2_ADMISSION | Durable Object binding |

Secret values must never appear in documentation, source code, screenshots, or logs.

## 08. Security Requirements

- Verify Lynk signature before processing payment events.
- Independently verify merchant order through Lynk Open API.
- Validate product, currency, quantity, and payment amount.
- Prevent duplicate entitlement issuance and replay.
- Preserve revoked and refunded entitlement states.
- Verify buyer identity before binding a commercial license.
- Protect shared Cloudflare Free-tier quotas.
- Preserve isolation between customer Google accounts.
- Never expose Google OAuth tokens or merchant secrets.

## 09. Release Acceptance

### Phase A — Owner acceptance

- [ ] Complimentary Owner Key implemented.
- [ ] Focused independent review completed.
- [ ] Coordinated deployment with updated secrets.
- [ ] Actual Google OAuth verified.
- [ ] Customer workbook discovery verified.
- [ ] Session restoration after refresh verified.
- [ ] Logout and subsequent login verified.

### Phase B — Lynk integration

- [ ] Webhook ingress architecture approved.
- [ ] Public traffic and shared quota safeguards verified.
- [ ] Adapter matched against documented payload.
- [ ] Lynk Test URL returns HTTP 200.
- [ ] Webhook History confirms delivery.
- [ ] Actual signed payment verified.
- [ ] Duplicate delivery does not duplicate entitlement.
- [ ] Trusted customer email binding verified.
- [ ] License delivery mechanism verified.
- [ ] Refund and revocation procedure verified.

### Phase C — Commercial release

- [ ] Customer access without Cloudflare OTP.
- [ ] Customer access without additional Zero Trust seat.
- [ ] Customer activation without owner registration.
- [ ] Free-tier capacity verified.
- [ ] Rollback procedure verified.
- [ ] Owner approves public release.

## 10. Architecture Decision

Recommended commercial architecture: public customer application and webhook endpoint with application-level authentication, payment verification, and adequate ingress protection.

Cloudflare Service Auth remains an optional closed-pilot solution, subject to Lynk.id compatibility.

Do not introduce new providers, paid infrastructure, or unnecessary changes to the financial engine.

This document records the proposed direction. It does not authorize public exposure, deployment, or real payment transactions.

## 11. Evidence Classification

**Documented:** Official Lynk webhook contract and payload fields.

**Implemented:** GT2 webhook handler, payment verification adapter, entitlement infrastructure, and customer pilot deployment.

**Synthetic verification:** Internal webhook test and authentication fixtures.

**Live observation:** Lynk Test URL returned HTTP 302.

**Pending live verification:** Actual payment, automatic license delivery, Google OAuth acceptance, and public ingress protection.
