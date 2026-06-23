/**
 * contract.js
 * Layer komunikasi dengan smart contract PAO menggunakan Ethers.js v6.
 * Semua fungsi di file ini murni berhubungan dengan blockchain / contract.
 * UI dan state aplikasi diatur di app.js.
 */

const ContractService = (() => {
  let provider = null;
  let signer = null;
  let contract = null;        // contract terhubung ke signer (untuk transaksi)
  let readContract = null;    // contract read-only (untuk query / event)

  /**
   * Cek apakah MetaMask (atau provider EIP-1193 lain) tersedia di browser.
   */
  function isMetaMaskInstalled() {
    return typeof window.ethereum !== "undefined";
  }

  /**
   * Inisialisasi provider, signer, dan instance contract.
   * Dipanggil setelah wallet berhasil connect.
   */
  async function init() {
    if (!isMetaMaskInstalled()) {
      throw new Error("MetaMask tidak terdeteksi di browser ini.");
    }

    provider = new ethers.BrowserProvider(window.ethereum);
    signer = await provider.getSigner();
    contract = new ethers.Contract(CONFIG.CONTRACT_ADDRESS, CONTRACT_ABI, signer);
    readContract = new ethers.Contract(CONFIG.CONTRACT_ADDRESS, CONTRACT_ABI, provider);

    return { provider, signer, contract, readContract };
  }

  /**
   * Reset semua state koneksi (dipanggil saat disconnect).
   */
  function reset() {
    provider = null;
    signer = null;
    contract = null;
    readContract = null;
  }

  /**
   * Minta MetaMask untuk membuka popup connect dan mengembalikan akun yang dipilih.
   */
  async function requestAccounts() {
    if (!isMetaMaskInstalled()) {
      throw new Error("MetaMask tidak terdeteksi di browser ini.");
    }
    const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
    return accounts;
  }

  /**
   * Ambil daftar akun yang sudah terhubung tanpa memunculkan popup (silent check).
   */
  async function getConnectedAccounts() {
    if (!isMetaMaskInstalled()) return [];
    try {
      const accounts = await window.ethereum.request({ method: "eth_accounts" });
      return accounts || [];
    } catch (err) {
      return [];
    }
  }

  /**
   * Ambil chain ID yang sedang aktif di MetaMask (hex string, contoh "0xaa36a7").
   */
  async function getChainId() {
    if (!isMetaMaskInstalled()) return null;
    return await window.ethereum.request({ method: "eth_chainId" });
  }

  /**
   * Minta MetaMask berpindah ke network Sepolia.
   * Jika network belum ada di MetaMask, otomatis tambahkan terlebih dahulu.
   */
  async function switchToSepolia() {
    if (!isMetaMaskInstalled()) {
      throw new Error("MetaMask tidak terdeteksi di browser ini.");
    }
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: CONFIG.CHAIN_ID_HEX }],
      });
    } catch (switchError) {
      // Error code 4902 = network belum ditambahkan ke MetaMask
      if (switchError && switchError.code === 4902) {
        await window.ethereum.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: CONFIG.CHAIN_ID_HEX,
              chainName: CONFIG.NETWORK_NAME,
              nativeCurrency: CONFIG.NATIVE_CURRENCY,
              rpcUrls: CONFIG.RPC_URLS,
              blockExplorerUrls: CONFIG.BLOCK_EXPLORER_URLS,
            },
          ],
        });
      } else {
        throw switchError;
      }
    }
  }

  /**
   * Ambil saldo native SepoliaETH untuk sebuah alamat.
   * Mengembalikan string yang sudah diformat (misal "0.1234").
   */
  async function getNativeBalance(address) {
    if (!provider) throw new Error("Provider belum diinisialisasi.");
    const balanceWei = await provider.getBalance(address);
    return ethers.formatEther(balanceWei);
  }

  /**
   * Ambil informasi dasar token: name, symbol, decimals, totalSupply, owner.
   */
  async function getTokenInfo() {
    if (!readContract) throw new Error("Contract belum diinisialisasi.");

    const [name, symbol, decimals, totalSupply, ownerAddr] = await Promise.all([
      readContract.name(),
      readContract.symbol(),
      readContract.decimals(),
      readContract.totalSupply(),
      readContract.owner(),
    ]);

    return {
      name,
      symbol,
      decimals: Number(decimals),
      totalSupply: ethers.formatUnits(totalSupply, decimals),
      totalSupplyRaw: totalSupply,
      owner: ownerAddr,
    };
  }

  /**
   * Ambil saldo PAO untuk sebuah alamat, sudah diformat sesuai decimals.
   */
  async function getTokenBalance(address, decimals) {
    if (!readContract) throw new Error("Contract belum diinisialisasi.");
    const balanceRaw = await readContract.balanceOf(address);
    return ethers.formatUnits(balanceRaw, decimals);
  }

  /**
   * Kirim transaksi transfer token.
   * @param {string} toAddress - alamat tujuan
   * @param {string} amount - jumlah token dalam format desimal (misal "10.5")
   * @param {number} decimals - jumlah desimal token
   */
  async function transferToken(toAddress, amount, decimals) {
    if (!contract) throw new Error("Contract belum diinisialisasi.");
    const amountInUnits = ethers.parseUnits(amount, decimals);
    const tx = await contract.transfer(toAddress, amountInUnits);
    const receipt = await tx.wait();
    return receipt;
  }

  /**
   * Mint token baru ke alamat tujuan. Hanya owner contract yang bisa berhasil
   * (jika contract menerapkan modifier onlyOwner, transaksi akan revert untuk non-owner).
   */
  async function mintToken(toAddress, amount, decimals) {
    if (!contract) throw new Error("Contract belum diinisialisasi.");
    const amountInUnits = ethers.parseUnits(amount, decimals);
    const tx = await contract.mint(toAddress, amountInUnits);
    const receipt = await tx.wait();
    return receipt;
  }

  /**
   * Burn token dari wallet yang sedang terhubung.
   */
  async function burnToken(amount, decimals) {
    if (!contract) throw new Error("Contract belum diinisialisasi.");
    const amountInUnits = ethers.parseUnits(amount, decimals);
    const tx = await contract.burn(amountInUnits);
    const receipt = await tx.wait();
    return receipt;
  }

  /**
   * Ambil riwayat event Transfer dari blockchain dalam rentang blok tertentu.
   * Mengembalikan array objek { blockNumber, timestamp, from, to, amount, txHash }.
   */
  async function getTransferHistory(decimals, blockRange) {
    if (!readContract || !provider) throw new Error("Contract belum diinisialisasi.");

    const latestBlock = await provider.getBlockNumber();
    const fromBlock = Math.max(0, latestBlock - blockRange);

    const filter = readContract.filters.Transfer();
    const events = await readContract.queryFilter(filter, fromBlock, latestBlock);

    // Urutkan dari yang terbaru
    const sortedEvents = events.sort((a, b) => b.blockNumber - a.blockNumber);

    // Ambil timestamp blok secara paralel, dengan cache sederhana agar tidak duplikat request
    const blockCache = {};
    const results = [];

    for (const ev of sortedEvents) {
      let timestamp = blockCache[ev.blockNumber];
      if (!timestamp) {
        const block = await provider.getBlock(ev.blockNumber);
        timestamp = block ? block.timestamp : null;
        blockCache[ev.blockNumber] = timestamp;
      }

      results.push({
        blockNumber: ev.blockNumber,
        timestamp,
        from: ev.args[0],
        to: ev.args[1],
        amount: ethers.formatUnits(ev.args[2], decimals),
        txHash: ev.transactionHash,
      });
    }

    return results;
  }

  /**
   * Validasi sederhana apakah string adalah alamat Ethereum yang valid.
   */
  function isValidAddress(address) {
    try {
      return ethers.isAddress(address);
    } catch (err) {
      return false;
    }
  }

  return {
    isMetaMaskInstalled,
    init,
    reset,
    requestAccounts,
    getConnectedAccounts,
    getChainId,
    switchToSepolia,
    getNativeBalance,
    getTokenInfo,
    getTokenBalance,
    transferToken,
    mintToken,
    burnToken,
    getTransferHistory,
    isValidAddress,
  };
})();
