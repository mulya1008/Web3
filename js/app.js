/**
 * app.js
 * Logika utama aplikasi PAO Wallet: state, navigasi antar view,
 * binding event UI, toast notification, dan orkestrasi pemanggilan
 * ke ContractService (contract.js).
 */

const AppState = {
  connected: false,
  account: null,
  chainIdHex: null,
  isCorrectNetwork: false,
  isOwner: false,
  ethBalance: "0",
  tokenInfo: null,        // { name, symbol, decimals, totalSupply, owner }
  paoBalance: "0",
  txHistory: [],
};

// =========================================================
// Helper umum
// =========================================================

function $(id) {
  return document.getElementById(id);
}

function shortenAddress(address, chars = 4) {
  if (!address) return "—";
  return `${address.slice(0, 2 + chars)}...${address.slice(-chars)}`;
}

/**
 * Format angka token (string desimal dari ethers.formatUnits) menjadi
 * tampilan ribuan yang rapi, TANPA melewati Number()/parseFloat().
 *
 * PENTING: ethers.formatUnits() mengembalikan string desimal presisi tinggi
 * (misalnya "1001000.000000000000000001"). Jika string ini diubah ke
 * Number() JavaScript, presisi floating-point bisa salah merepresentasikan
 * angka besar dan menampilkan saldo yang jauh meleset (kelipatan 10^18,
 * dst). Karena itu pemformatan ribuan dilakukan murni dengan manipulasi
 * string agar nilai aslinya tidak pernah berubah.
 */
function formatNumber(value, maxDecimals = 4) {
  if (value === null || value === undefined || value === "") return "0";

  let strValue = String(value).trim();
  const isNegative = strValue.startsWith("-");
  if (isNegative) strValue = strValue.slice(1);

  let [intPart, decPart = ""] = strValue.split(".");
  intPart = intPart.replace(/^0+(?=\d)/, "") || "0";

  // Potong (bukan dibulatkan ke atas) bagian desimal sesuai maxDecimals,
  // lalu buang trailing zero agar tampilan tetap bersih.
  decPart = decPart.slice(0, maxDecimals).replace(/0+$/, "");

  // Tambahkan pemisah ribuan (titik per 3 digit) pada bagian integer.
  const withThousands = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

  const result = decPart ? `${withThousands}.${decPart}` : withThousands;
  return isNegative && result !== "0" ? `-${result}` : result;
}

/**
 * Bandingkan dua string angka desimal tanpa konversi ke Number(),
 * untuk menghindari hilangnya presisi pada angka besar.
 * Mengembalikan: -1 jika a < b, 0 jika a == b, 1 jika a > b.
 */
function compareDecimalStrings(a, b) {
  const toBigIntScaled = (str, scale) => {
    let [intPart, decPart = ""] = String(str).split(".");
    decPart = decPart.slice(0, scale).padEnd(scale, "0");
    return BigInt(intPart || "0") * (10n ** BigInt(scale)) + BigInt(decPart || "0");
  };
  const scale = 36; // cukup besar untuk menampung 18 decimals token + buffer
  const bigA = toBigIntScaled(a, scale);
  const bigB = toBigIntScaled(b, scale);
  if (bigA < bigB) return -1;
  if (bigA > bigB) return 1;
  return 0;
}

function formatDate(unixTimestamp) {
  if (!unixTimestamp) return "—";
  const date = new Date(unixTimestamp * 1000);
  return date.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function svgIcon(name) {
  const icons = {
    success: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9 12l2 2 4-4"/></svg>',
    error: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M15 9l-6 6M9 9l6 6"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/></svg>',
  };
  return icons[name] || icons.info;
}

// =========================================================
// Toast Notification
// =========================================================

function showToast(type, title, message, duration = 5000) {
  const container = $("toastContainer");
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;

  toast.innerHTML = `
    <div class="toast-icon">${svgIcon(type)}</div>
    <div class="toast-content">
      <div class="toast-title">${title}</div>
      <div class="toast-message">${message}</div>
    </div>
    <button class="toast-close">&times;</button>
  `;

  container.appendChild(toast);

  const remove = () => {
    toast.classList.add("hide");
    setTimeout(() => toast.remove(), 250);
  };

  toast.querySelector(".toast-close").addEventListener("click", remove);
  if (duration > 0) setTimeout(remove, duration);
}

function toastSuccess(title, message) { showToast("success", title, message); }
function toastError(title, message) { showToast("error", title, message); }
function toastInfo(title, message) { showToast("info", title, message); }

// =========================================================
// Transaction Modal (saat menunggu konfirmasi MetaMask)
// =========================================================

function showTxModal(title, desc) {
  $("txModalTitle").textContent = title;
  $("txModalDesc").textContent = desc;
  $("txModal").classList.add("show");
}

function hideTxModal() {
  $("txModal").classList.remove("show");
}

// =========================================================
// Error message helper — menerjemahkan error ethers/MetaMask
// menjadi pesan yang mudah dipahami pengguna.
// =========================================================

function parseErrorMessage(err) {
  if (!err) return "Terjadi kesalahan yang tidak diketahui.";

  // User menolak transaksi di MetaMask
  if (err.code === "ACTION_REJECTED" || err.code === 4001) {
    return "Transaksi dibatalkan oleh pengguna.";
  }

  // Custom error dari contract (ERC20InsufficientBalance, dll)
  if (err.reason) return err.reason;
  if (err.shortMessage) return err.shortMessage;

  if (err.info && err.info.error && err.info.error.message) {
    return err.info.error.message;
  }

  if (err.message) {
    // Potong pesan error panjang dari RPC node agar tetap rapi
    const msg = err.message;
    if (msg.length > 160) return msg.slice(0, 160) + "...";
    return msg;
  }

  return "Terjadi kesalahan saat memproses transaksi.";
}

// =========================================================
// Navigasi antar view
// =========================================================

const VIEW_TITLES = {
  dashboard: { title: "Dashboard", subtitle: "Ringkasan akun dan token PAO Anda" },
  transfer: { title: "Transfer Token", subtitle: "Kirim token PAO ke alamat wallet lain" },
  history: { title: "Riwayat Transaksi", subtitle: "Daftar transfer token PAO terbaru" },
  profile: { title: "Profil Token", subtitle: "Detail lengkap mengenai token PAO" },
  stats: { title: "Statistik", subtitle: "Statistik umum token PAO" },
  mint: { title: "Mint Token", subtitle: "Buat token PAO baru (khusus Owner)" },
  burn: { title: "Burn Token", subtitle: "Hapus token PAO secara permanen (khusus Owner)" },
};

function navigateTo(viewName) {
  // Cegah akses ke view admin jika bukan owner
  if ((viewName === "mint" || viewName === "burn") && !AppState.isOwner) {
    toastError("Akses Ditolak", "Hanya Owner contract yang dapat mengakses menu ini.");
    return;
  }

  document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
  document.querySelectorAll(".nav-item").forEach((n) => n.classList.remove("active"));

  const targetView = $(`view-${viewName}`);
  if (targetView) targetView.classList.add("active");

  const navItem = document.querySelector(`.nav-item[data-view="${viewName}"]`);
  if (navItem) navItem.classList.add("active");

  const meta = VIEW_TITLES[viewName];
  if (meta) {
    $("pageTitle").textContent = meta.title;
    $("pageSubtitle").textContent = meta.subtitle;
  }

  // Tutup sidebar di mobile setelah navigasi
  closeSidebarMobile();

  // Muat data spesifik per-view jika diperlukan
  if (viewName === "history") loadTransactionHistory();
  if (viewName === "stats") loadStatistics();
  if (viewName === "mint") loadMintViewData();
  if (viewName === "burn") loadBurnViewData();
}

function bindNavigation() {
  document.querySelectorAll(".nav-item[data-view]").forEach((item) => {
    item.addEventListener("click", () => navigateTo(item.dataset.view));
  });

  document.querySelectorAll("[data-goto-view]").forEach((item) => {
    item.addEventListener("click", () => navigateTo(item.dataset.gotoView));
  });
}

// =========================================================
// Sidebar mobile toggle
// =========================================================

function openSidebarMobile() {
  $("sidebar").classList.add("open");
  $("sidebarOverlay").classList.add("show");
}

function closeSidebarMobile() {
  $("sidebar").classList.remove("open");
  $("sidebarOverlay").classList.remove("show");
}

function bindSidebarToggle() {
  $("menuToggle").addEventListener("click", openSidebarMobile);
  $("sidebarOverlay").addEventListener("click", closeSidebarMobile);
}

// =========================================================
// Copy to clipboard
// =========================================================

function bindCopyButtons() {
  document.addEventListener("click", (e) => {
    const btn = e.target.closest(".copy-btn");
    if (!btn) return;
    const targetId = btn.dataset.copyTarget;
    const targetEl = $(targetId);
    if (!targetEl) return;

    // Ambil teks tanpa elemen tombol copy di dalamnya
    const text = targetEl.textContent.trim();
    navigator.clipboard.writeText(text).then(() => {
      toastInfo("Disalin", "Teks berhasil disalin ke clipboard.");
    }).catch(() => {
      toastError("Gagal Menyalin", "Browser tidak mengizinkan akses clipboard.");
    });
  });
}

// =========================================================
// Wallet connect / disconnect
// =========================================================

async function connectWallet() {
  if (!ContractService.isMetaMaskInstalled()) {
    $("metamaskWarning").style.display = "block";
    toastError("MetaMask Tidak Ditemukan", "Silakan pasang ekstensi MetaMask terlebih dahulu.");
    return;
  }

  try {
    setConnectButtonsLoading(true);
    const accounts = await ContractService.requestAccounts();
    if (!accounts || accounts.length === 0) {
      toastError("Koneksi Dibatalkan", "Tidak ada akun yang dipilih.");
      setConnectButtonsLoading(false);
      return;
    }

    await handleSuccessfulConnection(accounts[0]);
  } catch (err) {
    console.warn("connectWallet error:", err.message || err);
    toastError("Gagal Terhubung", parseErrorMessage(err));
  } finally {
    setConnectButtonsLoading(false);
  }
}

function setConnectButtonsLoading(isLoading) {
  const btn1 = $("connectBtn");
  const btn2 = $("connectBtnMain");
  [btn1, btn2].forEach((btn) => {
    if (!btn) return;
    btn.disabled = isLoading;
    if (isLoading) {
      btn.dataset.originalText = btn.innerHTML;
      btn.innerHTML = `<span class="spinner"></span> Menghubungkan...`;
    } else if (btn.dataset.originalText) {
      btn.innerHTML = btn.dataset.originalText;
    }
  });
}

async function handleSuccessfulConnection(account) {
  AppState.account = account;

  const chainIdHex = await ContractService.getChainId();
  AppState.chainIdHex = chainIdHex;
  AppState.isCorrectNetwork = chainIdHex === CONFIG.CHAIN_ID_HEX;

  if (!AppState.isCorrectNetwork) {
    toastInfo("Jaringan Berbeda", "Mengalihkan ke jaringan Ethereum Sepolia...");
    try {
      await ContractService.switchToSepolia();
      AppState.chainIdHex = await ContractService.getChainId();
      AppState.isCorrectNetwork = AppState.chainIdHex === CONFIG.CHAIN_ID_HEX;
    } catch (switchErr) {
      toastError("Gagal Beralih Jaringan", parseErrorMessage(switchErr));
    }
  }

  await ContractService.init();

  AppState.connected = true;
  AppState.isOwner = account.toLowerCase() === CONFIG.OWNER_WALLET.toLowerCase();

  updateWalletUI();
  toastSuccess("Berhasil Terhubung", `Wallet ${shortenAddress(account)} terhubung.`);

  await loadDashboardData();
}

function disconnectWallet() {
  AppState.connected = false;
  AppState.account = null;
  AppState.isOwner = false;
  AppState.tokenInfo = null;
  AppState.paoBalance = "0";
  AppState.txHistory = [];

  ContractService.reset();
  updateWalletUI();
  navigateTo("dashboard");
  toastInfo("Terputus", "Wallet berhasil diputuskan dari aplikasi.");
}

function updateWalletUI() {
  const connectBtn = $("connectBtn");
  const disconnectBtn = $("disconnectBtn");
  const walletChip = $("walletChip");
  const networkPill = $("networkPill");
  const networkPillText = $("networkPillText");
  const connectScreen = $("connectScreen");
  const appContent = $("appContent");
  const navAdminSection = $("navAdminSection");

  if (AppState.connected) {
    connectBtn.style.display = "none";
    disconnectBtn.style.display = "inline-flex";
    walletChip.classList.add("show");
    connectScreen.style.display = "none";
    appContent.style.display = "block";

    $("walletChipAddress").textContent = shortenAddress(AppState.account);
    $("walletAvatar").textContent = AppState.account.slice(2, 3).toUpperCase();

    networkPill.classList.add("show");
    if (AppState.isCorrectNetwork) {
      networkPill.classList.remove("wrong-network");
      networkPillText.textContent = "Sepolia";
    } else {
      networkPill.classList.add("wrong-network");
      networkPillText.textContent = "Network Salah";
    }

    if (AppState.isOwner) {
      navAdminSection.classList.add("visible");
    } else {
      navAdminSection.classList.remove("visible");
    }
  } else {
    connectBtn.style.display = "inline-flex";
    disconnectBtn.style.display = "none";
    walletChip.classList.remove("show");
    networkPill.classList.remove("show");
    connectScreen.style.display = "flex";
    appContent.style.display = "none";
    navAdminSection.classList.remove("visible");
  }
}

function bindWalletButtons() {
  $("connectBtn").addEventListener("click", connectWallet);
  $("connectBtnMain").addEventListener("click", connectWallet);
  $("disconnectBtn").addEventListener("click", disconnectWallet);

  $("walletChip").addEventListener("click", () => {
    if (!AppState.account) return;
    const url = `${CONFIG.BLOCK_EXPLORER_URLS[0]}/address/${AppState.account}`;
    window.open(url, "_blank", "noopener,noreferrer");
  });
}

// =========================================================
// MetaMask event listeners (account / network berubah)
// =========================================================

function bindMetaMaskEvents() {
  if (!ContractService.isMetaMaskInstalled()) return;

  window.ethereum.on("accountsChanged", async (accounts) => {
    if (!accounts || accounts.length === 0) {
      disconnectWallet();
      return;
    }
    toastInfo("Akun Berubah", "Memuat ulang data untuk akun baru...");
    await handleSuccessfulConnection(accounts[0]);
  });

  window.ethereum.on("chainChanged", async () => {
    toastInfo("Jaringan Berubah", "Memuat ulang data untuk jaringan saat ini...");
    if (AppState.account) {
      await handleSuccessfulConnection(AppState.account);
    }
  });
}

/**
 * Cek apakah wallet sudah pernah terhubung sebelumnya (silent reconnect),
 * tanpa memunculkan popup MetaMask.
 */
async function trySilentReconnect() {
  if (!ContractService.isMetaMaskInstalled()) return;
  const accounts = await ContractService.getConnectedAccounts();
  if (accounts && accounts.length > 0) {
    await handleSuccessfulConnection(accounts[0]);
  }
}

// =========================================================
// Dashboard data loading
// =========================================================

async function loadDashboardData() {
  try {
    const [ethBalance, tokenInfo] = await Promise.all([
      ContractService.getNativeBalance(AppState.account),
      ContractService.getTokenInfo(),
    ]);

    AppState.ethBalance = ethBalance;
    AppState.tokenInfo = tokenInfo;

    const paoBalance = await ContractService.getTokenBalance(AppState.account, tokenInfo.decimals);
    AppState.paoBalance = paoBalance;

    renderDashboard();
    renderProfile();
  } catch (err) {
    console.warn("loadDashboardData error:", err.message || err);
    toastError("Gagal Memuat Data", parseErrorMessage(err));
  }
}

function renderDashboard() {
  $("statPaoBalance").textContent = `${formatNumber(AppState.paoBalance)} PAO`;
  $("statEthBalance").textContent = `${formatNumber(AppState.ethBalance, 5)} ETH`;
  $("statTotalSupply").textContent = `${formatNumber(AppState.tokenInfo.totalSupply)} PAO`;
  $("statNetwork").textContent = AppState.isCorrectNetwork ? CONFIG.NETWORK_NAME : "Network Salah";

  $("infoWalletAddress").innerHTML = `${AppState.account}
    <button class="copy-btn" data-copy-target="infoWalletAddress" title="Copy">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 012-2h10"/></svg>
    </button>`;
  $("infoTokenName").textContent = AppState.tokenInfo.name;
  $("infoTokenSymbol").textContent = AppState.tokenInfo.symbol;
  $("infoOwner").textContent = shortenAddress(AppState.tokenInfo.owner, 6);

  const badge = $("infoAccountBadge");
  if (AppState.isOwner) {
    badge.textContent = "Owner";
    badge.classList.add("owner");
  } else {
    badge.textContent = "User";
    badge.classList.remove("owner");
  }

  $("transferAvailableBalance").textContent = formatNumber(AppState.paoBalance);
}

function renderProfile() {
  const t = AppState.tokenInfo;
  $("profileName").textContent = t.name;
  $("profileSymbol").textContent = t.symbol;
  $("profileDecimals").textContent = t.decimals;
  $("profileContract").innerHTML = `${CONFIG.CONTRACT_ADDRESS}
    <button class="copy-btn" data-copy-target="profileContract" title="Copy">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 012-2h10"/></svg>
    </button>`;
  $("profileOwner").textContent = t.owner;
  $("profileTotalSupply").textContent = `${formatNumber(t.totalSupply)} ${t.symbol}`;
  $("profileNetwork").textContent = CONFIG.NETWORK_NAME;
  $("profileChainId").textContent = CONFIG.CHAIN_ID_DEC;
}

async function refreshDashboard() {
  toastInfo("Memuat Ulang", "Mengambil data terbaru dari blockchain...");
  await loadDashboardData();
}

// =========================================================
// Transfer Token
// =========================================================

function validateTransferForm() {
  let isValid = true;
  const toInput = $("transferTo");
  const amountInput = $("transferAmount");
  const toError = $("transferToError");
  const amountError = $("transferAmountError");

  toInput.classList.remove("is-invalid");
  amountInput.classList.remove("is-invalid");
  toError.classList.remove("show");
  amountError.classList.remove("show");

  const toAddress = toInput.value.trim();
  const amount = amountInput.value.trim();

  if (!toAddress || !ContractService.isValidAddress(toAddress)) {
    toInput.classList.add("is-invalid");
    toError.classList.add("show");
    isValid = false;
  }

  const amountNum = Number(amount);
  if (!amount || Number.isNaN(amountNum) || amountNum <= 0) {
    amountInput.classList.add("is-invalid");
    amountError.textContent = "Jumlah tidak valid.";
    amountError.classList.add("show");
    isValid = false;
  } else if (compareDecimalStrings(amount, AppState.paoBalance) > 0) {
    amountInput.classList.add("is-invalid");
    amountError.textContent = "Saldo PAO Anda tidak cukup.";
    amountError.classList.add("show");
    isValid = false;
  }

  return isValid;
}

async function handleTransferSubmit(e) {
  e.preventDefault();
  if (!validateTransferForm()) return;

  const toAddress = $("transferTo").value.trim();
  const amount = $("transferAmount").value.trim();
  const submitBtn = $("transferSubmitBtn");

  try {
    submitBtn.disabled = true;
    submitBtn.innerHTML = `<span class="spinner"></span> Memproses...`;
    showTxModal("Menunggu Konfirmasi", "Silakan konfirmasi transaksi transfer pada popup MetaMask Anda.");

    const receipt = await ContractService.transferToken(toAddress, amount, AppState.tokenInfo.decimals);

    hideTxModal();
    toastSuccess("Transfer Berhasil", `Berhasil mengirim ${amount} PAO ke ${shortenAddress(toAddress)}.`);

    $("transferForm").reset();
    await loadDashboardData();
  } catch (err) {
    hideTxModal();
    console.warn("transfer error:", err.message || err);
    toastError("Transfer Gagal", parseErrorMessage(err));
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/></svg> Kirim Token`;
  }
}

function bindTransferForm() {
  $("transferForm").addEventListener("submit", handleTransferSubmit);
  $("transferMaxBtn").addEventListener("click", () => {
    $("transferAmount").value = AppState.paoBalance;
  });
}

// =========================================================
// Riwayat Transaksi
// =========================================================

async function loadTransactionHistory() {
  const tbody = $("historyTableBody");
  const emptyState = $("historyEmptyState");

  tbody.innerHTML = `
    <tr><td colspan="6"><div class="skeleton" style="height:18px;width:100%;"></div></td></tr>
    <tr><td colspan="6"><div class="skeleton" style="height:18px;width:100%;"></div></td></tr>
    <tr><td colspan="6"><div class="skeleton" style="height:18px;width:100%;"></div></td></tr>
  `;
  emptyState.style.display = "none";

  try {
    const history = await ContractService.getTransferHistory(
      AppState.tokenInfo.decimals,
      CONFIG.TX_HISTORY_BLOCK_RANGE
    );

    AppState.txHistory = history.slice(0, CONFIG.TX_HISTORY_MAX_ROWS);
    renderTransactionHistory();
  } catch (err) {
    console.warn("loadTransactionHistory error:", err.message || err);
    tbody.innerHTML = "";
    emptyState.style.display = "block";
    toastError("Gagal Memuat Riwayat", parseErrorMessage(err));
  }
}

function renderTransactionHistory() {
  const tbody = $("historyTableBody");
  const emptyState = $("historyEmptyState");

  if (!AppState.txHistory || AppState.txHistory.length === 0) {
    tbody.innerHTML = "";
    emptyState.style.display = "block";
    return;
  }

  emptyState.style.display = "none";
  const myAddress = AppState.account.toLowerCase();

  tbody.innerHTML = AppState.txHistory.map((tx) => {
    const isOutgoing = tx.from.toLowerCase() === myAddress;
    const isIncoming = tx.to.toLowerCase() === myAddress;
    let directionLabel = "Lainnya";
    let directionClass = "";

    if (isOutgoing) { directionLabel = "Keluar"; directionClass = "out"; }
    else if (isIncoming) { directionLabel = "Masuk"; directionClass = "in"; }

    const explorerUrl = `${CONFIG.BLOCK_EXPLORER_URLS[0]}/tx/${tx.txHash}`;

    return `
      <tr>
        <td>${formatDate(tx.timestamp)}</td>
        <td><span class="tx-direction ${directionClass}">${directionLabel}</span></td>
        <td class="tx-address" title="${tx.from}">${shortenAddress(tx.from)}</td>
        <td class="tx-address" title="${tx.to}">${shortenAddress(tx.to)}</td>
        <td>${formatNumber(tx.amount)} PAO</td>
        <td>
          <a class="tx-hash" href="${explorerUrl}" target="_blank" rel="noopener noreferrer" title="${tx.txHash}">
            ${shortenAddress(tx.txHash, 6)}
          </a>
        </td>
      </tr>
    `;
  }).join("");
}

function bindHistoryButtons() {
  $("refreshHistoryBtn").addEventListener("click", loadTransactionHistory);
}

// =========================================================
// Statistik
// =========================================================

async function loadStatistics() {
  $("statsTotalSupply").textContent = "Memuat...";
  $("statsHolders").textContent = "Memuat...";
  $("statsTxCount").textContent = "Memuat...";

  try {
    if (!AppState.txHistory || AppState.txHistory.length === 0) {
      AppState.txHistory = await ContractService.getTransferHistory(
        AppState.tokenInfo.decimals,
        CONFIG.TX_HISTORY_BLOCK_RANGE
      );
    }

    const uniqueAddresses = new Set();
    AppState.txHistory.forEach((tx) => {
      uniqueAddresses.add(tx.from.toLowerCase());
      uniqueAddresses.add(tx.to.toLowerCase());
    });
    // Hilangkan zero-address dari hitungan holder (biasa muncul di event mint)
    uniqueAddresses.delete("0x0000000000000000000000000000000000000000");

    $("statsTotalSupply").textContent = `${formatNumber(AppState.tokenInfo.totalSupply)} PAO`;
    $("statsHolders").textContent = `${uniqueAddresses.size} alamat`;
    $("statsTxCount").textContent = `${AppState.txHistory.length} transaksi`;
  } catch (err) {
    console.warn("loadStatistics error:", err.message || err);
    $("statsTotalSupply").textContent = "—";
    $("statsHolders").textContent = "—";
    $("statsTxCount").textContent = "—";
    toastError("Gagal Memuat Statistik", parseErrorMessage(err));
  }
}

// =========================================================
// Mint Token (Admin)
// =========================================================

function loadMintViewData() {
  if (!AppState.tokenInfo) return;
  $("mintCurrentSupply").textContent = `${formatNumber(AppState.tokenInfo.totalSupply)} PAO`;
  $("mintOwnerAddress").textContent = shortenAddress(AppState.tokenInfo.owner, 6);
}

function validateMintForm() {
  let isValid = true;
  const toInput = $("mintTo");
  const amountInput = $("mintAmount");
  const toError = $("mintToError");
  const amountError = $("mintAmountError");

  toInput.classList.remove("is-invalid");
  amountInput.classList.remove("is-invalid");
  toError.classList.remove("show");
  amountError.classList.remove("show");

  const toAddress = toInput.value.trim();
  const amount = amountInput.value.trim();

  if (!toAddress || !ContractService.isValidAddress(toAddress)) {
    toInput.classList.add("is-invalid");
    toError.classList.add("show");
    isValid = false;
  }

  const amountNum = Number(amount);
  if (!amount || Number.isNaN(amountNum) || amountNum <= 0) {
    amountInput.classList.add("is-invalid");
    amountError.classList.add("show");
    isValid = false;
  }

  return isValid;
}

async function handleMintSubmit(e) {
  e.preventDefault();
  if (!validateMintForm()) return;

  const toAddress = $("mintTo").value.trim();
  const amount = $("mintAmount").value.trim();
  const submitBtn = $("mintSubmitBtn");

  try {
    submitBtn.disabled = true;
    submitBtn.innerHTML = `<span class="spinner"></span> Memproses...`;
    showTxModal("Menunggu Konfirmasi", "Silakan konfirmasi transaksi mint pada popup MetaMask Anda.");

    await ContractService.mintToken(toAddress, amount, AppState.tokenInfo.decimals);

    hideTxModal();
    toastSuccess("Mint Berhasil", `Berhasil mint ${amount} PAO ke ${shortenAddress(toAddress)}.`);

    $("mintForm").reset();
    await loadDashboardData();
    loadMintViewData();
  } catch (err) {
    hideTxModal();
    console.warn("mint error:", err.message || err);
    toastError("Mint Gagal", parseErrorMessage(err));
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg> Mint Token`;
  }
}

function bindMintForm() {
  $("mintForm").addEventListener("submit", handleMintSubmit);
}

// =========================================================
// Burn Token (Admin / pemegang token)
// =========================================================

function loadBurnViewData() {
  if (!AppState.tokenInfo) return;
  $("burnCurrentBalance").textContent = `${formatNumber(AppState.paoBalance)} PAO`;
  $("burnCurrentSupply").textContent = `${formatNumber(AppState.tokenInfo.totalSupply)} PAO`;
  $("burnAvailableBalance").textContent = formatNumber(AppState.paoBalance);
}

function validateBurnForm() {
  let isValid = true;
  const amountInput = $("burnAmount");
  const amountError = $("burnAmountError");

  amountInput.classList.remove("is-invalid");
  amountError.classList.remove("show");

  const amount = amountInput.value.trim();
  const amountNum = Number(amount);

  if (!amount || Number.isNaN(amountNum) || amountNum <= 0) {
    amountInput.classList.add("is-invalid");
    amountError.textContent = "Jumlah tidak valid.";
    amountError.classList.add("show");
    isValid = false;
  } else if (compareDecimalStrings(amount, AppState.paoBalance) > 0) {
    amountInput.classList.add("is-invalid");
    amountError.textContent = "Saldo PAO Anda tidak cukup untuk dibakar.";
    amountError.classList.add("show");
    isValid = false;
  }

  return isValid;
}

async function handleBurnSubmit(e) {
  e.preventDefault();
  if (!validateBurnForm()) return;

  const amount = $("burnAmount").value.trim();
  const submitBtn = $("burnSubmitBtn");

  try {
    submitBtn.disabled = true;
    submitBtn.innerHTML = `<span class="spinner"></span> Memproses...`;
    showTxModal("Menunggu Konfirmasi", "Silakan konfirmasi transaksi burn pada popup MetaMask Anda.");

    await ContractService.burnToken(amount, AppState.tokenInfo.decimals);

    hideTxModal();
    toastSuccess("Burn Berhasil", `Berhasil membakar ${amount} PAO.`);

    $("burnForm").reset();
    await loadDashboardData();
    loadBurnViewData();
  } catch (err) {
    hideTxModal();
    console.warn("burn error:", err.message || err);
    toastError("Burn Gagal", parseErrorMessage(err));
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 14.5A2.5 2.5 0 0011 17a2.5 2.5 0 002.5-2.5c0-1.74-2-2.875-2-5 0 0-1.5 1.5-1.5 3 0 0-1.5-.5-1.5-2 0 0-2 1.5-2 3.5z"/></svg> Burn Token`;
  }
}

function bindBurnForm() {
  $("burnForm").addEventListener("submit", handleBurnSubmit);
  $("burnMaxBtn").addEventListener("click", () => {
    $("burnAmount").value = AppState.paoBalance;
  });
}

// =========================================================
// Dashboard refresh button
// =========================================================

function bindDashboardRefresh() {
  $("refreshDashboardBtn").addEventListener("click", refreshDashboard);
}

// =========================================================
// Inisialisasi aplikasi
// =========================================================

function initApp() {
  bindNavigation();
  bindSidebarToggle();
  bindCopyButtons();
  bindWalletButtons();
  bindTransferForm();
  bindHistoryButtons();
  bindMintForm();
  bindBurnForm();
  bindDashboardRefresh();
  bindMetaMaskEvents();

  if (!ContractService.isMetaMaskInstalled()) {
    $("metamaskWarning").style.display = "block";
  }

  updateWalletUI();
  trySilentReconnect();
}

document.addEventListener("DOMContentLoaded", initApp);
