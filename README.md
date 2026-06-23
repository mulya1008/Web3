# PAO Wallet

Dashboard Web3 untuk token **PriaSolo (PAO)** — ERC-20 di jaringan **Ethereum Sepolia Testnet**.
Dibangun murni dengan **HTML5, CSS3, JavaScript ES6, dan Ethers.js v6** tanpa framework frontend apa pun.

---

## ✨ Fitur

- Connect / Disconnect MetaMask, auto-deteksi & auto-switch ke jaringan Sepolia
- Dashboard: saldo PAO, saldo SepoliaETH, total supply, network aktif, info akun
- Transfer token PAO (dengan validasi alamat & saldo, tombol MAX)
- Riwayat transaksi (diambil langsung dari event `Transfer` on-chain)
- Profil token (name, symbol, decimals, contract address, owner, total supply)
- Statistik (total supply, estimasi jumlah holder, jumlah transaksi termuat)
- Dashboard Admin (khusus wallet Owner): **Mint** dan **Burn** token
- Toast notification, modal konfirmasi transaksi, loading state, validasi input lengkap
- Tema **Dark Mode Modern Premium** (terinspirasi MetaMask + Binance + Trust Wallet), responsif penuh desktop & mobile

---

## 📁 Struktur Project

```
PAO-Wallet/
├── index.html
├── css/
│   └── style.css
├── js/
│   ├── config.js      → konfigurasi network, contract address, ABI
│   ├── contract.js     → semua fungsi interaksi ke smart contract (Ethers.js)
│   └── app.js          → logika UI, state, navigasi, event handler
├── assets/             → (folder untuk aset tambahan, kosong secara default)
└── README.md
```

---

## 🚀 Cara Menjalankan Project

Karena project ini murni file statis (tanpa build step / bundler), Anda hanya perlu menjalankannya melalui **local web server** (tidak disarankan membuka `index.html` langsung lewat `file://`, karena beberapa browser membatasi permintaan modul/skrip pada protokol file).

### Opsi 1 — VS Code Live Server
1. Buka folder `PAO-Wallet` di VS Code.
2. Pasang ekstensi **Live Server**.
3. Klik kanan `index.html` → **Open with Live Server**.

### Opsi 2 — Python
```bash
cd PAO-Wallet
python3 -m http.server 8080
```
Lalu buka `http://localhost:8080` di browser.

### Opsi 3 — Node.js (http-server)
```bash
cd PAO-Wallet
npx http-server -p 8080
```
Lalu buka `http://localhost:8080`.

### Prasyarat
- Browser dengan ekstensi **MetaMask** terpasang.
- Akun MetaMask yang sudah memiliki sedikit **SepoliaETH** (untuk gas fee). Anda bisa mendapatkannya dari Sepolia faucet, contoh: `https://sepoliafaucet.com` atau faucet resmi lain.
- Jaringan Sepolia akan otomatis ditambahkan/dipilih oleh aplikasi saat Anda klik **Connect Wallet** (via `wallet_switchEthereumChain` / `wallet_addEthereumChain`).

---

## ⚙️ Cara Mengubah Contract Address

Semua konfigurasi blockchain terpusat di **`js/config.js`**. Untuk mengganti contract address:

1. Buka `js/config.js`.
2. Ubah nilai `CONTRACT_ADDRESS`:

```javascript
CONTRACT_ADDRESS: "0xAlamatContractBaruAnda",
```

3. Jika ABI contract baru Anda berbeda (fungsi/struktur berbeda dari ERC-20 standar + mint/burn), perbarui juga array `CONTRACT_ABI` di file yang sama.
4. Jika decimals atau nama/simbol token berbeda, Anda **tidak perlu** mengubahnya secara manual di banyak tempat — aplikasi mengambil `name()`, `symbol()`, dan `decimals()` langsung dari contract secara on-chain. Nilai `TOKEN_NAME`, `TOKEN_SYMBOL`, `TOKEN_DECIMALS` di `config.js` hanya digunakan sebagai fallback/referensi dokumentasi.

> **Catatan penting:** alamat Ethereum yang valid selalu terdiri dari `0x` + 40 karakter heksadesimal (total 42 karakter). Pastikan Anda menyalin alamat secara utuh dan akurat dari Etherscan atau hasil deploy contract Anda — alamat yang kurang atau lebih dari 40 karakter akan menyebabkan aplikasi gagal terhubung ke contract.

---

## 👑 Cara Mengganti Owner Wallet

Dashboard Admin (menu **Mint** dan **Burn**) hanya tampil jika wallet yang sedang login **sama** dengan alamat `OWNER_WALLET` yang dikonfigurasi di frontend.

1. Buka `js/config.js`.
2. Ubah nilai `OWNER_WALLET`:

```javascript
OWNER_WALLET: "0xAlamatOwnerBaruAnda",
```

> **Penting:** Pengecekan ini hanya bersifat **kosmetik/UI** (menyembunyikan atau menampilkan menu admin). Keamanan sesungguhnya tetap ditegakkan oleh **smart contract** itu sendiri — jika fungsi `mint()` pada contract Anda memiliki modifier `onlyOwner`, maka wallet non-owner yang tetap mencoba memanggil fungsi tersebut (misalnya lewat console browser) akan **ditolak oleh blockchain**, bukan hanya disembunyikan oleh UI. Pastikan owner di `config.js` selalu sinkron dengan `owner()` yang sesungguhnya tercatat di contract agar tidak membingungkan pengguna.

---

## 🌐 Cara Deploy ke Hosting

Karena project ini 100% file statis, Anda bisa men-deploy ke berbagai layanan hosting gratis berikut:

### Netlify
1. Buat akun di `https://netlify.com`.
2. Drag & drop folder `PAO-Wallet` ke dashboard Netlify (opsi "Deploy manually"), atau hubungkan repository GitHub.
3. Netlify otomatis akan menghosting `index.html` sebagai halaman utama.

### Vercel
1. Buat akun di `https://vercel.com`.
2. Import project (folder ini) sebagai **Static Site** — tidak perlu build command, cukup set **Output Directory** ke root folder.
3. Deploy.

### GitHub Pages
1. Push seluruh isi folder `PAO-Wallet` ke repository GitHub.
2. Masuk ke **Settings → Pages**.
3. Pilih branch (misal `main`) dan folder root (`/`) sebagai source.
4. Tunggu beberapa menit, situs akan tersedia di `https://username.github.io/nama-repo`.

### Hosting statis lain (cPanel / shared hosting)
1. Upload seluruh isi folder `PAO-Wallet` (termasuk subfolder `css/` dan `js/`) ke folder `public_html` (atau folder root web) melalui FTP / File Manager.
2. Pastikan `index.html` berada di root folder hosting.
3. Akses domain Anda — situs langsung berjalan tanpa konfigurasi server tambahan.

---

## 🔒 Catatan Keamanan

- Semua transaksi (`transfer`, `mint`, `burn`) memerlukan konfirmasi eksplisit dari pengguna melalui popup MetaMask — aplikasi tidak pernah menandatangani transaksi secara otomatis.
- Validasi alamat wallet dan jumlah token dilakukan di sisi frontend sebelum transaksi dikirim, namun validasi akhir & otoritas (misalnya `onlyOwner` untuk mint) tetap ditegakkan oleh smart contract.
- Variabel `OWNER_WALLET` di frontend hanya mengatur tampilan UI (menu admin terlihat/tidak), bukan mekanisme keamanan utama.
- Tidak ada private key yang disimpan atau diproses oleh aplikasi ini — seluruh penandatanganan transaksi dilakukan oleh MetaMask di sisi pengguna.

---

## 🧪 Teknologi

| Layer | Teknologi |
|---|---|
| Markup | HTML5 |
| Styling | CSS3 (custom properties, glassmorphism, animasi) |
| Logic | JavaScript ES6 (vanilla, modular per file) |
| Blockchain | Ethers.js v6 (CDN, UMD build) |
| Network | Ethereum Sepolia Testnet (Chain ID: 11155111) |

---

## 📜 Lisensi

Project ini dibuat untuk keperluan pembelajaran dan pengembangan pribadi terkait token **PriaSolo (PAO)**.
