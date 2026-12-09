# `leave-app` — Mining Roster Leave, Dynamic Approval & Flight Analytics

Full-stack web application untuk manajemen cuti roster karyawan perusahaan tambang berbasis:
- **Backend**: Python **FastAPI** + SQLAlchemy 2.0 + **PostgreSQL** + JWT Auth (Access + Refresh Token rotation) + Dynamic RBAC + APScheduler Reminder Engine.
- **Frontend**: **React + Vite + Tailwind CSS v4** dengan **Clarity Grid Atomic Design** (DM Sans 4 ukuran, `border: 0`, `border-radius: 0`, shadow-only, ikon tunggal `lucide-react`, `NumberInput` text-mode auto-`0`, `DateInput` 1 ikon klik penuh).

## Fitur Utama (Zero Hardcoding)
- **Dynamic RBAC & Permission Authorization**: Role (`HRD`, `Atasan`, `PM`, `GM`, dll.) dapat ditambah/diubah dinamis beserta matriks permission-nya (`leave:create`, `leave:approve`, `ticket:manage`, `analytics:view`, `workflow:manage`, `rbac:manage`, `master:manage`).
- **Dynamic Per-User Approval Route**: Urutan approval bisa diatur khusus per karyawan (`UserApprovalRoute`) atau melalui template workflow (`ApprovalWorkflow`), lalu di-snapshot ke `leave_approval_steps` saat pengajuan.
- **Job Pending & Handover**: Daftar dinamis *job pending* beserta penerima serah-terima (`handover_to_user_id`).
- **Manajemen Tiket Pesawat & Analitik Biaya**: Tiket `OUTBOUND` & `RETURN` (asal–tujuan dinamis), harga tiket, maskapai, kode booking (PNR), tren biaya bulanan, biaya per departemen & rute.
- **Reminder H-X & Konfirmasi Kembali ke Site**: Aturan reminder dinamis (`reminder_rules`) + konfirmasi kesiapan kembali (`CONFIRMED_ON_TIME`, `RESCHEDULE_FLIGHT`, `ARRIVED_AT_SITE`, dll.).
- **Server-Side Pagination**: Seluruh endpoint transaksi (`leaves`, `tickets`, `returns`, `notifications`, `users`, `roles`, `masters`) memakai `PaginatedResponse`.

## Cara Menjalankan

### 1. Jalankan PostgreSQL (via Docker atau lokal)
```bash
cd D:\newprojects\leave-app
docker compose up -d
```

### 2. Jalankan Migrasi Alembic, Seeder & Backend FastAPI
```bash
cd D:\newprojects\leave-app\backend
copy .env.example .env
pip install -r requirements.txt
alembic upgrade head
python -m app.db.seed
uvicorn app.main:app --reload --port 8000
```
Dokumentasi API otomatis tersedia di `http://localhost:8000/docs`.

> **Migrasi Skema Selanjutnya (Production-Ready)**:
> ```bash
> alembic revision --autogenerate -m "deskripsi_perubahan"
> alembic upgrade head
> ```

### 3. Jalankan Frontend React
```bash
cd D:\newprojects\leave-app\frontend
copy .env.example .env
npm.cmd run dev
```

### Akun Awal (Seeder)
Password semua akun demo: `password123`
- Admin / HRD: `admin@mining.co.id`
- Atasan: `atasan@mining.co.id`
- PM: `pm@mining.co.id`
- GM: `gm@mining.co.id`
- Karyawan Roster: `karyawan@mining.co.id`
