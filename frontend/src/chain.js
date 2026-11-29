import { BrowserProvider, Contract } from "ethers";

// Set VITE_CONTRACT_ADDRESS in frontend/.env after deploying to Sepolia.
// Without it, the app runs in local demo mode so the game can be tried
// and recorded before the onchain deployment is live.
const CONTRACT_ADDRESS = import.meta.env.VITE_CONTRACT_ADDRESS || "";

export const SEALED_GUESS_ABI = [
  "function startRound() external returns (uint256)",
  "function guess(uint256 roundId, bytes32 encryptedGuess, bytes inputProof) external",
  "function closeRound(uint256 roundId) external",
  "function getScore(uint256 roundId, address player) external view returns (bytes32)",
  "function getAttempts(uint256 roundId, address player) external view returns (uint32)",
  "function getSecret(uint256 roundId) external view returns (bytes32)",
  "function getRound(uint256 roundId) external view returns (address host, bool open, uint256 totalGuesses)",
  "function roundCount() external view returns (uint256)",
  "event RoundStarted(uint256 indexed roundId, address indexed host)",
];

export function isOnchainConfigured() {
  return CONTRACT_ADDRESS.length === 42;
}

let provider;
let signer;
let contract;
let relayer;

export async function connectWallet() {
  if (!window.ethereum) {
    throw new Error("No wallet found. Install MetaMask and switch to Sepolia.");
  }
  provider = new BrowserProvider(window.ethereum);
  signer = await provider.getSigner();
  contract = new Contract(CONTRACT_ADDRESS, SEALED_GUESS_ABI, signer);
  return signer.getAddress();
}

async function getRelayer() {
  if (relayer) return relayer;
  const { createInstance, SepoliaConfig } = await import("@zama-fhe/relayer-sdk/web");
  relayer = await createInstance({ ...SepoliaConfig, network: window.ethereum });
  return relayer;
}

export const onchain = {
  async startRound() {
    const tx = await contract.startRound();
    const receipt = await tx.wait();
    for (const log of receipt.logs) {
      try {
        const parsed = contract.interface.parseLog(log);
        if (parsed?.name === "RoundStarted") return Number(parsed.args.roundId);
      } catch {
        // Not our event, keep looking.
      }
    }
    return Number(await contract.roundCount());
  },

  async guess(roundId, value) {
    const instance = await getRelayer();
    const input = instance.createEncryptedInput(CONTRACT_ADDRESS, await signer.getAddress());
    input.add32(value);
    const encrypted = await input.encrypt();
    const tx = await contract.guess(roundId, encrypted.handles[0], encrypted.inputProof);
    await tx.wait();
  },

  async getAttempts(roundId, player) {
    return Number(await contract.getAttempts(roundId, player));
  },

  async decryptScore(roundId, player) {
    const handle = await contract.getScore(roundId, player);
    if (handle === "0x0000000000000000000000000000000000000000000000000000000000000000") return 0;
    const instance = await getRelayer();
    const keypair = instance.generateKeypair();
    const eip712 = instance.createEIP712(keypair.publicKey, [CONTRACT_ADDRESS]);
    const signature = await signer.signTypedData(eip712.domain, { UserDecryptRequestVerification: eip712.types.UserDecryptRequestVerification }, eip712.message);
    const result = await instance.userDecrypt(
      [{ handle, contractAddress: CONTRACT_ADDRESS }],
      keypair.privateKey,
      keypair.publicKey,
      signature.replace("0x", ""),
      [CONTRACT_ADDRESS],
      player,
      eip712.message.startTimestamp,
      eip712.message.durationDays,
    );
    return Number(result[handle]);
  },

  async closeRound(roundId) {
    const tx = await contract.closeRound(roundId);
    await tx.wait();
  },

  async revealSecret(roundId) {
    const handle = await contract.getSecret(roundId);
    const instance = await getRelayer();
    const result = await instance.publicDecrypt([handle]);
    return Number(result[handle]);
  },
};
