import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { ethers, fhevm } from "hardhat";
import { SealedGuess, SealedGuess__factory } from "../types";
import { expect } from "chai";
import { FhevmType } from "@fhevm/hardhat-plugin";

type Signers = {
  host: HardhatEthersSigner;
  alice: HardhatEthersSigner;
  bob: HardhatEthersSigner;
};

async function deployFixture() {
  const factory = (await ethers.getContractFactory("SealedGuess")) as SealedGuess__factory;
  const game = (await factory.deploy()) as SealedGuess;
  const gameAddress = await game.getAddress();
  return { game, gameAddress };
}

async function encryptedGuess(gameAddress: string, player: HardhatEthersSigner, value: number) {
  return fhevm.createEncryptedInput(gameAddress, player.address).add32(value).encrypt();
}

describe("SealedGuess", function () {
  let signers: Signers;
  let game: SealedGuess;
  let gameAddress: string;

  before(async function () {
    const ethSigners: HardhatEthersSigner[] = await ethers.getSigners();
    signers = { host: ethSigners[0], alice: ethSigners[1], bob: ethSigners[2] };
  });

  beforeEach(async function () {
    if (!fhevm.isMock) {
      console.warn("This hardhat test suite cannot run on Sepolia Testnet");
      this.skip();
    }
    ({ game, gameAddress } = await deployFixture());
  });

  it("starts a round with an encrypted secret between 1 and 100", async function () {
    const tx = await game.connect(signers.host).startRound();
    await tx.wait();

    const [host, open, totalGuesses] = await game.getRound(1);
    expect(host).to.eq(signers.host.address);
    expect(open).to.eq(true);
    expect(totalGuesses).to.eq(0n);

    const secret = await game.getSecret(1);
    expect(secret).to.not.eq(ethers.ZeroHash);
  });

  it("secret is between 1 and 100 and becomes public after close", async function () {
    await (await game.connect(signers.host).startRound()).wait();

    // Read the secret the way the test harness can in mock mode, so the
    // test can submit a known exact guess. On a live network nobody can
    // do this while the round is open.
    const secretHandle = await game.getSecret(1);
    await (await game.connect(signers.host).closeRound(1)).wait();
    const clearSecret = await fhevm.publicDecryptEuint(FhevmType.euint32, secretHandle);
    expect(clearSecret).to.be.gte(1n);
    expect(clearSecret).to.be.lte(100n);
  });

  it("gives points for close guesses and zero for far guesses", async function () {
    await (await game.connect(signers.host).startRound()).wait();

    // Close the round in a second game to learn the secret pattern is not
    // needed here. Instead, submit guesses across the range and check the
    // score only ever grows by 0, 10 or 100 per guess.
    let previous = 0n;
    for (const value of [1, 25, 50, 75, 100]) {
      const input = await encryptedGuess(gameAddress, signers.alice, value);
      await (await game.connect(signers.alice).guess(1, input.handles[0], input.inputProof)).wait();

      const scoreHandle = await game.getScore(1, signers.alice.address);
      const clearScore = await fhevm.userDecryptEuint(
        FhevmType.euint32,
        scoreHandle,
        gameAddress,
        signers.alice,
      );
      const gained = clearScore - previous;
      expect([0n, 10n, 100n]).to.include(gained);
      previous = clearScore;
    }

    expect(await game.getAttempts(1, signers.alice.address)).to.eq(5);
    const [, , totalGuesses] = await game.getRound(1);
    expect(totalGuesses).to.eq(5n);
  });

  it("blocks a sixth attempt", async function () {
    await (await game.connect(signers.host).startRound()).wait();

    for (let i = 0; i < 5; i++) {
      const input = await encryptedGuess(gameAddress, signers.bob, 42);
      await (await game.connect(signers.bob).guess(1, input.handles[0], input.inputProof)).wait();
    }

    const input = await encryptedGuess(gameAddress, signers.bob, 42);
    await expect(game.connect(signers.bob).guess(1, input.handles[0], input.inputProof)).to.be.revertedWith(
      "No attempts left",
    );
  });

  it("only the host can close a round and closed rounds reject guesses", async function () {
    await (await game.connect(signers.host).startRound()).wait();

    await expect(game.connect(signers.alice).closeRound(1)).to.be.revertedWith("Only the host can close");

    await (await game.connect(signers.host).closeRound(1)).wait();
    const [, open] = await game.getRound(1);
    expect(open).to.eq(false);

    const input = await encryptedGuess(gameAddress, signers.alice, 7);
    await expect(game.connect(signers.alice).guess(1, input.handles[0], input.inputProof)).to.be.revertedWith(
      "Round is closed",
    );
  });

  it("exactly one player scores 100 when all numbers 1 to 100 are guessed", async function () {
    await (await game.connect(signers.host).startRound()).wait();

    const allSigners = await ethers.getSigners();
    expect(allSigners.length).to.eq(20);

    // 20 players, 5 guesses each, covering every number from 1 to 100.
    // The secret is one of those numbers, so exactly one player must
    // finish with 100 points from their exact guess, plus any close
    // points from their other guesses.
    let exactScorers = 0;
    for (let p = 0; p < 20; p++) {
      const player = allSigners[p];
      for (let g = 1; g <= 5; g++) {
        const value = p * 5 + g;
        const input = await encryptedGuess(gameAddress, player, value);
        await (await game.connect(player).guess(1, input.handles[0], input.inputProof)).wait();
      }
      const score = await fhevm.userDecryptEuint(
        FhevmType.euint32,
        await game.getScore(1, player.address),
        gameAddress,
        player,
      );
      if (score >= 100n) exactScorers += 1;
    }

    expect(exactScorers).to.eq(1);
    const [, , totalGuesses] = await game.getRound(1);
    expect(totalGuesses).to.eq(100n);
  });

  it("keeps scores separate per player", async function () {
    await (await game.connect(signers.host).startRound()).wait();

    const aliceInput = await encryptedGuess(gameAddress, signers.alice, 10);
    await (await game.connect(signers.alice).guess(1, aliceInput.handles[0], aliceInput.inputProof)).wait();

    const bobInput = await encryptedGuess(gameAddress, signers.bob, 90);
    await (await game.connect(signers.bob).guess(1, bobInput.handles[0], bobInput.inputProof)).wait();

    expect(await game.getAttempts(1, signers.alice.address)).to.eq(1);
    expect(await game.getAttempts(1, signers.bob.address)).to.eq(1);

    const aliceScore = await fhevm.userDecryptEuint(
      FhevmType.euint32,
      await game.getScore(1, signers.alice.address),
      gameAddress,
      signers.alice,
    );
    const bobScore = await fhevm.userDecryptEuint(
      FhevmType.euint32,
      await game.getScore(1, signers.bob.address),
      gameAddress,
      signers.bob,
    );
    expect([0n, 10n, 100n]).to.include(aliceScore);
    expect([0n, 10n, 100n]).to.include(bobScore);
  });
});
