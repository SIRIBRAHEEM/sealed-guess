import { useEffect, useMemo, useState } from "react";
import { connectWallet, isOnchainConfigured, onchain } from "./chain.js";

const MAX_ATTEMPTS = 5;
const CLOSE_RANGE = 5;

function rollSecret() {
  return 1 + Math.floor(Math.random() * 100);
}

function scoreFor(secret, guess) {
  if (guess === secret) return 100;
  if (Math.abs(guess - secret) <= CLOSE_RANGE) return 10;
  return 0;
}

export default function App() {
  const onchainMode = isOnchainConfigured();

  const [account, setAccount] = useState("");
  const [roundId, setRoundId] = useState(0);
  const [roundOpen, setRoundOpen] = useState(false);
  const [isHost, setIsHost] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [score, setScore] = useState(null);
  const [revealedSecret, setRevealedSecret] = useState(null);
  const [guessInput, setGuessInput] = useState("50");
  const [history, setHistory] = useState([]);
  const [status, setStatus] = useState("Start a round to play.");
  const [busy, setBusy] = useState(false);
  const [localSecret, setLocalSecret] = useState(null);

  const attemptsLeft = MAX_ATTEMPTS - attempts;
  const guessValue = Number(guessInput);
  const guessValid = Number.isInteger(guessValue) && guessValue >= 1 && guessValue <= 100;

  const modeLabel = onchainMode ? "Sepolia testnet" : "Local demo mode";

  const statusTone = useMemo(() => {
    if (status.toLowerCase().includes("exact")) return "good";
    if (status.toLowerCase().includes("close")) return "warm";
    return "";
  }, [status]);

  useEffect(() => {
    if (!onchainMode) {
      setStatus("Demo mode: the secret lives in this page so you can try the game. On Sepolia it stays encrypted onchain.");
    }
  }, [onchainMode]);

  async function run(label, fn) {
    setBusy(true);
    setStatus(label);
    try {
      await fn();
    } catch (err) {
      setStatus(err?.shortMessage || err?.message || "Something went wrong. Check the console for details.");
    } finally {
      setBusy(false);
    }
  }

  async function handleConnect() {
    await run("Connecting wallet...", async () => {
      const address = await connectWallet();
      setAccount(address);
      setStatus("Wallet connected. Start a round or join the current one.");
    });
  }

  async function handleStartRound() {
    if (!onchainMode) {
      const secret = rollSecret();
      setLocalSecret(secret);
      setRoundId((id) => id + 1);
      setRoundOpen(true);
      setIsHost(true);
      setAttempts(0);
      setScore(0);
      setRevealedSecret(null);
      setHistory([]);
      setStatus("Round started. The secret is sealed. You have 5 guesses.");
      return;
    }
    await run("Starting round on Sepolia...", async () => {
      const id = await onchain.startRound();
      setRoundId(id);
      setRoundOpen(true);
      setIsHost(true);
      setAttempts(0);
      setScore(0);
      setRevealedSecret(null);
      setHistory([]);
      setStatus("Round started onchain. The contract rolled an encrypted secret. Nobody knows it, not even you.");
    });
  }

  async function handleGuess() {
    if (!guessValid || !roundOpen || attemptsLeft <= 0) return;

    if (!onchainMode) {
      const points = scoreFor(localSecret, guessValue);
      const nextAttempts = attempts + 1;
      setAttempts(nextAttempts);
      setScore((s) => (s ?? 0) + points);
      setHistory((h) => [{ guess: guessValue, points }, ...h]);
      if (points === 100) setStatus("Exact hit. 100 points. The seal holds, the secret was never shown.");
      else if (points === 10) setStatus("Close. Within 5 of the secret. 10 points.");
      else setStatus(nextAttempts >= MAX_ATTEMPTS ? "Miss. No attempts left. Close the round to reveal the secret." : "Miss. 0 points. Try again.");
      return;
    }

    await run("Encrypting your guess and sending it onchain...", async () => {
      await onchain.guess(roundId, guessValue);
      const [nextAttempts, nextScore] = await Promise.all([
        onchain.getAttempts(roundId, account),
        onchain.decryptScore(roundId, account),
      ]);
      setAttempts(nextAttempts);
      setScore(nextScore);
      setHistory((h) => [{ guess: guessValue, points: null }, ...h]);
      setStatus("Guess scored onchain while encrypted. Your decrypted score is on the right.");
    });
  }

  async function handleCloseRound() {
    if (!onchainMode) {
      setRoundOpen(false);
      setRevealedSecret(localSecret);
      setStatus("Round closed. Secret revealed below so everyone can check the game was fair.");
      return;
    }
    await run("Closing round and revealing the secret...", async () => {
      await onchain.closeRound(roundId);
      setRoundOpen(false);
      const secret = await onchain.revealSecret(roundId);
      setRevealedSecret(secret);
      setStatus("Round closed. The secret is now publicly decryptable. Anyone can verify it.");
    });
  }

  return (
    <div className="page">
      <header className="topbar">
        <div className="brand">
          <span className="seal" aria-hidden="true">?</span>
          <div>
            <strong>Sealed Guess</strong>
            <small>the number nobody can see</small>
          </div>
        </div>
        <div className="topbar-actions">
          <span className="mode-pill">{modeLabel}</span>
          {onchainMode && !account && (
            <button className="btn btn-dark" onClick={handleConnect} disabled={busy}>
              Connect wallet
            </button>
          )}
          {account && <span className="account mono">{account.slice(0, 6)}...{account.slice(-4)}</span>}
        </div>
      </header>

      <main className="layout">
        <section className="board">
          <p className="eyebrow">Confidential gaming on Zama FHEVM</p>
          <h1>Guess the number.<br />Nobody can peek.</h1>
          <p className="lede">
            The contract rolls a secret number from 1 to 100 and keeps it encrypted onchain.
            Your guesses are encrypted too. Scoring happens on encrypted data, so a transparent
            blockchain still cannot leak the answer.
          </p>

          <div className="vault">
            <div className="vault-face">
              <span className="vault-label">Secret number</span>
              <span className="vault-number mono">{revealedSecret ?? "••"}</span>
              <span className="vault-state">
                {roundId === 0 ? "No round yet" : roundOpen ? `Round ${roundId} is open` : `Round ${roundId} closed`}
              </span>
            </div>
            <div className="vault-side">
              <button className="btn btn-gold" onClick={handleStartRound} disabled={busy || roundOpen}>
                Start new round
              </button>
              {roundOpen && isHost && (
                <button className="btn btn-ghost" onClick={handleCloseRound} disabled={busy}>
                  Close round and reveal
                </button>
              )}
              <p className="hint">
                Exact guess: 100 points. Within 5: 10 points. Five attempts per player.
              </p>
            </div>
          </div>

          <div className="guess-row">
            <label htmlFor="guess">Your guess</label>
            <div className="guess-controls">
              <input
                id="guess"
                type="number"
                min="1"
                max="100"
                value={guessInput}
                onChange={(e) => setGuessInput(e.target.value)}
                disabled={!roundOpen || attemptsLeft <= 0}
              />
              <input
                type="range"
                min="1"
                max="100"
                value={guessValid ? guessValue : 50}
                onChange={(e) => setGuessInput(e.target.value)}
                disabled={!roundOpen || attemptsLeft <= 0}
                aria-label="Pick a number from 1 to 100"
              />
              <button
                className="btn btn-dark"
                onClick={handleGuess}
                disabled={busy || !roundOpen || !guessValid || attemptsLeft <= 0}
              >
                Seal my guess
              </button>
            </div>
            <div className="pips" aria-label={`${attemptsLeft} attempts left`}>
              {Array.from({ length: MAX_ATTEMPTS }).map((_, i) => (
                <span key={i} className={i < attempts ? "pip used" : "pip"} />
              ))}
              <span className="pips-text">{attemptsLeft} attempts left</span>
            </div>
          </div>

          <p className={`status ${statusTone}`}>{status}</p>
        </section>

        <aside className="panel">
          <h2>Your score</h2>
          <div className="score mono">{score ?? "-"}</div>
          <p className="panel-note">
            {onchainMode
              ? "Your score is stored encrypted onchain. Only your wallet can decrypt it."
              : "In demo mode your score is kept in this page. On Sepolia it is encrypted onchain and only your wallet can decrypt it."}
          </p>

          <h3>Guess log</h3>
          {history.length === 0 ? (
            <p className="empty">No guesses yet. Seal your first guess.</p>
          ) : (
            <ul className="log">
              {history.map((item, i) => (
                <li key={i}>
                  <span className="mono">{item.guess}</span>
                  <span className={item.points === 100 ? "tag exact" : item.points === 10 ? "tag close" : "tag"}>
                    {item.points === null ? "scored onchain" : item.points === 100 ? "exact +100" : item.points === 10 ? "close +10" : "miss +0"}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <h3>How the seal works</h3>
          <ol className="steps">
            <li>The contract rolls the secret with encrypted onchain randomness.</li>
            <li>You encrypt your guess in the browser before sending it.</li>
            <li>The contract compares encrypted values and adds encrypted points.</li>
            <li>Only you can decrypt your score. The secret opens to everyone only after the host closes the round.</li>
          </ol>
        </aside>
      </main>

      <footer className="footer">
        <span>Built for the Zama Developer Program, Season 5: Confidential Gaming.</span>
        <span>
          Contract source and tests are in the GitHub repository.{" "}
          <a href="./deploy.html">Deploy the contract</a>
        </span>
      </footer>
    </div>
  );
}
