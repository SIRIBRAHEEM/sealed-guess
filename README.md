# Sealed Guess

A confidential guessing game built on the Zama Protocol (FHEVM), for the
Zama Developer Program Season 5: Confidential Gaming.

The contract rolls a secret number from 1 to 100 and keeps it encrypted
onchain. Players send encrypted guesses. The contract scores every guess
while everything is still encrypted, so the secret and the guesses are
never visible on a transparent blockchain. This game could not exist on a
fully transparent chain: anyone watching the chain would simply read the
secret and win every round.

## How to play

1. Any player starts a round. The contract rolls the secret using
   encrypted onchain randomness, so nobody knows it, not even the host.
2. Each player sends up to 5 encrypted guesses (numbers from 1 to 100).
3. Scoring happens on encrypted data:
   - Exact guess: 100 points
   - Within 5 of the secret: 10 points
   - Anything else: 0 points
4. Each player can decrypt only their own score, with their own wallet.
5. The host closes the round. Closing makes the secret publicly
   decryptable, so anyone can check the round was fair.

## How FHE and confidentiality are used

- The secret is an `euint32` created with `FHE.randEuint32`, so it is born
  encrypted and never exists in plaintext onchain.
- Guesses arrive as `externalEuint32` inputs with an input proof and are
  converted with `FHE.fromExternal`.
- The contract compares encrypted values with `FHE.eq`, `FHE.gt` and
  `FHE.le`, computes the encrypted distance with `FHE.sub` and
  `FHE.select`, and adds encrypted points to an encrypted score with
  `FHE.add`. No branch ever depends on a plaintext secret or guess.
- Access control uses `FHE.allowThis` and `FHE.allow`, so a score can be
  decrypted only by the player who owns it.
- `FHE.makePubliclyDecryptable` is called on the secret only when the
  host closes the round, which gives public verifiability after the game
  ends without leaking anything while the round is open.
- Fairness: the secret is fixed at round start by onchain randomness,
  guesses are fixed at submission time, and the reveal at the end lets
  anyone recompute every score.

## Project layout

- `contracts/` - Hardhat project based on the official Zama FHEVM Hardhat
  template (`@fhevm/solidity` v0.11, `@fhevm/hardhat-plugin` v0.4).
  - `contracts/contracts/SealedGuess.sol` - the game contract.
  - `contracts/test/SealedGuess.ts` - mock FHEVM test suite.
  - `contracts/deploy/deploy.ts` - deployment script.
- `frontend/` - React and Vite game interface.
  - Runs in local demo mode with no configuration, so the game can be
    tried right away.
  - Set `VITE_CONTRACT_ADDRESS` after deploying to Sepolia and the same
    interface plays against the live contract, encrypting guesses in the
    browser with `@zama-fhe/relayer-sdk`.
  - `frontend/deploy.html` is a wallet-signed deploy page (see below).
    It deploys the compiled contract from
    `frontend/src/sealedGuessArtifact.js` with the visitor's own wallet,
    so no private key or mnemonic is ever typed into a page or a file.

## How to run

Requirements: Node.js 20 or newer.

### Contracts and tests

```bash
cd contracts
npm install
npm test
```

The test suite runs on the mock FHEVM network and covers round start,
encrypted scoring, attempt limits, host-only closing, per-player score
separation, and a full-range test where 20 players guess every number
from 1 to 100 and exactly one player scores the exact hit.

### Deploy to Sepolia

Recommended: use the deploy page, so the deployer wallet signs in the
browser and no mnemonic is stored anywhere.

1. Open the deploy page (live site: `deploy.html`, or locally with
   `npm run dev` in `frontend/` then open `/deploy.html`).
2. Tap **Connect wallet** and approve the connection.
3. If the wallet is not on Sepolia, tap **Switch to Sepolia** (chain
   11155111). The page can add the network if the wallet does not have
   it yet.
4. Tap **Deploy contract** and confirm the transaction in the wallet.
   The contract takes no constructor arguments.
5. When the green box appears, copy the **contract address** (and keep
   the transaction hash). Paste the address into `frontend/.env` as
   `VITE_CONTRACT_ADDRESS`, rebuild, and republish the frontend.

Alternative with Hardhat (only if you prefer a local deploy): set your
wallet mnemonic and Infura key with Hardhat vars, then deploy:

```bash
cd contracts
npx hardhat vars set MNEMONIC
npx hardhat vars set INFURA_API_KEY
npx hardhat deploy --network sepolia
```

Copy the deployed `SealedGuess` address from the output.

### Frontend

```bash
cd frontend
npm install
cp .env.example .env
# paste the Sepolia contract address into .env as VITE_CONTRACT_ADDRESS
npm run dev
```

Open the local URL Vite prints, connect a wallet on Sepolia, start a
round, and seal your guesses. Without a contract address the interface
runs in local demo mode with the same rules.

## Live deployment

- Contract (Sepolia): `0x5a3f38628e412e0F7b703DB9fab2dfa72Aa51a3F`
- Sepolia Etherscan: https://sepolia.etherscan.io/address/0x5a3f38628e412e0F7b703DB9fab2dfa72Aa51a3F
- The frontend is configured with this address as
  `VITE_CONTRACT_ADDRESS` in `frontend/.env`.

## Status

- Contract: written and tested locally (7 passing tests on mock FHEVM),
  deployed to Sepolia at the address above.
- Frontend: built, playable in demo mode, wired for Sepolia with the
  deployed contract address.
- Deploy page: built (`frontend/deploy.html`), wallet-signed deploy to
  Sepolia complete.
- Video pitch and submission: pending.

## Licence

MIT. The Hardhat project is based on the official Zama FHEVM Hardhat
template, which keeps its own licence in `contracts/LICENSE`.
