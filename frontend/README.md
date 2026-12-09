# Clarity Grid — Reusable React + Tailwind Atomic Design Template

Template reusable berbasis **Template 01 (Clarity Grid)** dengan **React + Vite + Tailwind CSS v4** dan ikon tunggal **`lucide-react`**.

## Prinsip Desain (Single Source of Truth)
Seluruh token warna, shadow, dan skala teks diatur di `src/index.css` (`@theme`):
- **Font**: `DM Sans` (Variable dengan *optical sizing*, di-bundle lokal via `@fontsource-variable/dm-sans`).
- **Skala Teks Ketat (4 ukuran)**: `32px` (`xl`), `20px` (`lg`), `14px` (`md`), `12px` (`sm`).
- **Tanpa Border & Tanpa Rounded**: `border: 0` dan `border-radius: 0` di seluruh elemen; pemisahan menggunakan elevasi `box-shadow` dan kontras latar.
- **Warna**: Dominan putih (`#FFFFFF`, `#F4F8FC`), biru langit (`#E0F2FE`, `#38BDF8`, `#0EA5E9`), dan aksen biru (`#1D4ED8`).
- **Ikon**: 100% `lucide-react` melalui atom `<Icon />` (`strokeWidth={1.75}`).

## Struktur Atomic Design
```
src/
├── index.css                  # Token Tailwind @theme (warna, shadow, tipografi)
├── utils/cn.js                # Penggabung className ringan
├── components/
│   ├── atoms/                 # Elemen terkecil yang tidak dapat dipecah lagi
│   │   ├── Typography.jsx     # Heading, Text, Label, Eyebrow (4 ukuran)
│   │   ├── Icon.jsx           # Wrapper seragam lucide-react
│   │   ├── Button.jsx         # primary, sky, white, soft, ghost, danger
│   │   ├── Surface.jsx        # Surface, Badge, Avatar, AccentBar
│   │   ├── TextInput.jsx      # text, email, password (dengan toggle lihat)
│   │   ├── NumberInput.jsx    # type="text" tanpa panah, otomatis "0" saat dihapus
│   │   ├── Textarea.jsx       # Textarea & DateInput
│   │   └── SelectionControls.jsx # Checkbox, Radio, Switch (sudut 90° tajam)
│   ├── molecules/             # Gabungan beberapa atom
│   │   ├── FormField.jsx      # Label + Input + Helper/Error
│   │   ├── SearchInput.jsx    # Input pencarian + tombol clear
│   │   ├── SelectDropdown.jsx # Select option custom tajam (tanpa rounded OS)
│   │   ├── SearchableSelect.jsx # Search dropdown (single & multi-select)
│   │   ├── ChoiceGroup.jsx    # RadioGroup, CheckboxGroup, ChoiceCards
│   │   ├── BrandLogo.jsx      # Logo + nama brand
│   │   ├── Cards.jsx          # StatCard (KPI) & FeatureCard
│   │   └── NavigationAndFeed.jsx # NavItem, UserProfileCard, ActivityItem, Pagination
│   ├── organisms/             # Seksi UI utuh
│   │   ├── LandingOrganisms.jsx # Navbar, HeroSection, FeatureGrid, MetricsCtaBand, Footer
│   │   ├── AdminOrganisms.jsx   # AdminSidebar, AdminTopbar, DataTable, ActivityFeed
│   │   └── InputShowcaseOrganism.jsx # Demo interaktif seluruh input & live state
│   └── templates/             # Kerangka tata letak halaman
│       ├── LandingTemplate.jsx
│       └── AdminTemplate.jsx
└── pages/
    ├── LandingPage.jsx
    └── AdminWorkspacePage.jsx
```

## Menjalankan Proyek
```bash
npm install
npm run dev
```
