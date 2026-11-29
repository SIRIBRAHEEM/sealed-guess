import { BrowserProvider, ContractFactory, formatEther } from "ethers";
import { SEALED_GUESS_ABI, SEALED_GUESS_BYTECODE } from "./sealedGuessArtifact.js";
import "./styles.css";
import "./deploy.css";

const SEPOLIA_CHAIN_ID = 11155111;
const SEPOLIA_HEX = "0xaa36a7";
const SEPOLIA_PARAMS = {
  chainId: SEPOLIA_HEX,
  chainName: "Sepolia",
  nativeCurrency: { name: "Sepolia Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: ["https://ethereum-sepolia-rpc.publicnode.com"],
  blockExplorerUrls: ["https://sepolia.etherscan.io"],
};

const els = {
  status: document.getElementById("status"),
  connectBtn: document.getElementById("connect-btn"),
  switchBtn: document.getElementById("switch-btn"),
  deployBtn: document.getElementById("deploy-btn"),
  addressRow: document.getElementById("address-row"),
  address: document.getElementById("wallet-address"),
  balanceRow: document.getElementById("balance-row"),
  balance: document.getElementById("wallet-balance"),
  networkRow: document.getElementById("network-row"),
  network: document.getElementById("wallet-network"),
  result: document.getElementById("result"),
  contractAddress: document.getElementById("contract-address"),
  txHash: document.getElementById("tx-hash"),
  contractLink: document.getElementById("contract-link"),
  txLink: document.getElementById("tx-link"),
  copyAddressBtn: document.getElementById("copy-address-btn"),
  copyTxBtn: document.getElementById("copy-tx-btn"),
};

let provider = null;
let signer = null;
let account = "";
let onSepolia = false;
let busy = false;

function setStatus(text, tone = "") {
  els.status.textContent = text;
  els.status.className = `status ${tone}`.trim();
}

function shortAddress(value) {
  return value ? `${value.slice(0, 6)}...${value.slice(-4)}` : "";
}

function refreshButtons() {
  els.connectBtn.disabled = busy || Boolean(account);
  els.connectBtn.textContent = account ? "Wallet connected" : "Connect wallet";
  els.switchBtn.hidden = !account || onSepolia;
  els.switchBtn.disabled = busy;
  els.deployBtn.disabled = busy || !account || !onSepolia;
}

async function refreshWalletState() {
  if (!window.ethereum) {
    setStatus("No wallet found. Open this page in a browser with MetaMask or another injected wallet, then reload.", "warm");
    refreshButtons();
    return;
  }
  provider = new BrowserProvider(window.ethereum);
  const network = await provider.getNetwork();
  onSepolia = Number(network.chainId) === SEPOLIA_CHAIN_ID;
  els.networkRow.hidden = !account;
  els.network.textContent = onSepolia
    ? "Sepolia (chain 11155111)"
    : `Chain ${network.chainId} - switch to Sepolia to deploy`;
  if (account) {
    signer = await provider.getSigner();
    const balance = await provider.getBalance(account);
    els.balanceRow.hidden = false;
    els.balance.textContent = `${formatEther(balance)} Sepolia ETH`;
  }
  refreshButtons();
}

async function connectWallet() {
  if (busy) return;
  busy = true;
  refreshButtons();
  try {
    if (!window.ethereum) {
      throw new Error("No wallet found. Open this page in a browser with MetaMask or another injected wallet.");
    }
    setStatus("Connecting wallet...");
    const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
    account = accounts[0] || "";
    els.addressRow.hidden = !account;
    els.address.textContent = account;
    els.address.title = account;
    await refreshWalletState();
    if (account && onSepolia) {
      setStatus(`Connected: ${shortAddress(account)}. Ready to deploy on Sepolia.`, "good");
    } else if (account) {
      setStatus("Wallet connected, but it is not on Sepolia. Tap Switch to Sepolia.", "warm");
    }
  } catch (err) {
    setStatus(err?.shortMessage || err?.message || "Wallet connection failed.", "warm");
  } finally {
    busy = false;
    refreshButtons();
  }
}

async function switchToSepolia() {
  if (busy) return;
  busy = true;
  refreshButtons();
  try {
    setStatus("Switching wallet to Sepolia...");
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: SEPOLIA_HEX }],
      });
    } catch (err) {
      if (err?.code === 4902) {
        await window.ethereum.request({
          method: "wallet_addEthereumChain",
          params: [SEPOLIA_PARAMS],
        });
      } else {
        throw err;
      }
    }
    await refreshWalletState();
    setStatus(onSepolia ? "On Sepolia. Ready to deploy." : "Still not on Sepolia. Check your wallet network.", onSepolia ? "good" : "warm");
  } catch (err) {
    setStatus(err?.shortMessage || err?.message || "Network switch failed.", "warm");
  } finally {
    busy = false;
    refreshButtons();
  }
}

async function deployContract() {
  if (busy || !account || !onSepolia) return;
  busy = true;
  refreshButtons();
  try {
    setStatus("Preparing deployment. Confirm the transaction in your wallet...");
    provider = new BrowserProvider(window.ethereum);
    signer = await provider.getSigner();
    const factory = new ContractFactory(SEALED_GUESS_ABI, SEALED_GUESS_BYTECODE, signer);
    const contract = await factory.deploy();
    const deployTx = contract.deploymentTransaction();
    const txHash = deployTx ? deployTx.hash : "";
    if (txHash) {
      els.txHash.textContent = txHash;
      els.txLink.href = `https://sepolia.etherscan.io/tx/${txHash}`;
      els.txLink.hidden = false;
    }
    setStatus("Transaction sent. Waiting for it to be mined on Sepolia...");
    await contract.waitForDeployment();
    const address = await contract.getAddress();
    els.contractAddress.textContent = address;
    els.contractLink.href = `https://sepolia.etherscan.io/address/${address}`;
    els.contractLink.hidden = false;
    els.result.hidden = false;
    setStatus("Deployed. Copy the contract address below and send it back so the game can be pointed at it.", "good");
    await refreshWalletState();
  } catch (err) {
    setStatus(err?.shortMessage || err?.message || "Deployment failed. Check the wallet prompt and try again.", "warm");
  } finally {
    busy = false;
    refreshButtons();
  }
}

async function copyText(text, button) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    document.body.appendChild(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
  const original = button.textContent;
  button.textContent = "Copied";
  setTimeout(() => {
    button.textContent = original;
  }, 1600);
}

els.connectBtn.addEventListener("click", connectWallet);
els.switchBtn.addEventListener("click", switchToSepolia);
els.deployBtn.addEventListener("click", deployContract);
els.copyAddressBtn.addEventListener("click", () => copyText(els.contractAddress.textContent.trim(), els.copyAddressBtn));
els.copyTxBtn.addEventListener("click", () => copyText(els.txHash.textContent.trim(), els.copyTxBtn));

if (window.ethereum) {
  window.ethereum.on("accountsChanged", async (accounts) => {
    account = accounts[0] || "";
    els.addressRow.hidden = !account;
    els.address.textContent = account;
    await refreshWalletState();
    setStatus(account ? `Account changed: ${shortAddress(account)}.` : "Wallet disconnected.");
  });
  window.ethereum.on("chainChanged", async () => {
    await refreshWalletState();
    setStatus(onSepolia ? "On Sepolia. Ready to deploy." : "Network changed. Switch to Sepolia to deploy.", onSepolia ? "good" : "warm");
  });
  // If the wallet already authorised this page, show the account at once.
  window.ethereum
    .request({ method: "eth_accounts" })
    .then(async (accounts) => {
      if (accounts && accounts.length > 0) {
        account = accounts[0];
        els.addressRow.hidden = false;
        els.address.textContent = account;
        await refreshWalletState();
        setStatus(onSepolia ? `Connected: ${shortAddress(account)}. Ready to deploy on Sepolia.` : "Wallet connected, but it is not on Sepolia. Tap Switch to Sepolia.", onSepolia ? "good" : "warm");
      } else {
        await refreshWalletState();
      }
    })
    .catch(() => refreshWalletState());
} else {
  refreshWalletState();
}

refreshButtons();
