// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint32, ebool, externalEuint32} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title Sealed Guess, a confidential guessing game
/// @notice The contract rolls a secret number between 1 and 100 and keeps it
/// encrypted onchain. Players send encrypted guesses. The contract scores
/// every guess while it is still encrypted, so the secret and the guesses
/// are never visible on a transparent chain.
/// @dev Scoring: an exact guess earns 100 points. A guess within 5 of the
/// secret earns 10 points. Every player gets 5 attempts per round. When the
/// host closes a round, the secret becomes publicly decryptable so anyone
/// can check the round was fair.
contract SealedGuess is ZamaEthereumConfig {
    uint32 public constant MAX_ATTEMPTS = 5;
    uint32 public constant EXACT_POINTS = 100;
    uint32 public constant CLOSE_POINTS = 10;
    uint32 public constant CLOSE_RANGE = 5;

    struct Round {
        address host;
        euint32 secret;
        bool open;
        uint256 totalGuesses;
    }

    uint256 public roundCount;
    mapping(uint256 => Round) private _rounds;
    mapping(uint256 => mapping(address => euint32)) private _scores;
    mapping(uint256 => mapping(address => uint32)) private _attempts;

    event RoundStarted(uint256 indexed roundId, address indexed host);
    event GuessSubmitted(uint256 indexed roundId, address indexed player, uint32 attemptNumber);
    event RoundClosed(uint256 indexed roundId, address indexed host);

    /// @notice Start a new round. The secret is rolled by the contract using
    /// encrypted onchain randomness, so nobody knows it, not even the host.
    /// @return roundId The id of the new round.
    function startRound() external returns (uint256 roundId) {
        roundId = ++roundCount;

        // Roll an encrypted random value, fold it into 0 to 99, then shift
        // to 1 to 100. Bounded random needs a power of two bound, so the
        // roll uses 128 and a remainder.
        euint32 secret = FHE.add(FHE.rem(FHE.randEuint32(128), 100), FHE.asEuint32(1));

        _rounds[roundId] = Round({host: msg.sender, secret: secret, open: true, totalGuesses: 0});

        FHE.allowThis(secret);

        emit RoundStarted(roundId, msg.sender);
    }

    /// @notice Submit an encrypted guess for an open round.
    /// @param roundId The round to guess in.
    /// @param encryptedGuess The guess, encrypted by the player (1 to 100).
    /// @param inputProof Proof that the encrypted input is well formed.
    function guess(uint256 roundId, externalEuint32 encryptedGuess, bytes calldata inputProof) external {
        Round storage round = _rounds[roundId];
        require(round.open, "Round is closed");
        require(_attempts[roundId][msg.sender] < MAX_ATTEMPTS, "No attempts left");

        euint32 playerGuess = FHE.fromExternal(encryptedGuess, inputProof);
        euint32 points = _scoreGuess(round.secret, playerGuess);

        euint32 newScore = FHE.add(_scores[roundId][msg.sender], points);
        _scores[roundId][msg.sender] = newScore;

        FHE.allowThis(newScore);
        FHE.allow(newScore, msg.sender);

        _attempts[roundId][msg.sender] += 1;
        round.totalGuesses += 1;

        emit GuessSubmitted(roundId, msg.sender, _attempts[roundId][msg.sender]);
    }

    /// @dev Scores one guess while everything stays encrypted. Exact guess
    /// earns 100 points, a guess within 5 earns 10 points, anything else 0.
    function _scoreGuess(euint32 secret, euint32 playerGuess) internal returns (euint32) {
        ebool isExact = FHE.eq(playerGuess, secret);

        ebool guessIsHigher = FHE.gt(playerGuess, secret);
        euint32 distance = FHE.select(guessIsHigher, FHE.sub(playerGuess, secret), FHE.sub(secret, playerGuess));
        ebool isClose = FHE.le(distance, FHE.asEuint32(CLOSE_RANGE));

        return
            FHE.select(
                isExact,
                FHE.asEuint32(EXACT_POINTS),
                FHE.select(isClose, FHE.asEuint32(CLOSE_POINTS), FHE.asEuint32(0))
            );
    }

    /// @notice Close a round. Only the host can close it. Closing makes the
    /// secret publicly decryptable so anyone can verify the round was fair.
    /// @param roundId The round to close.
    function closeRound(uint256 roundId) external {
        Round storage round = _rounds[roundId];
        require(round.open, "Round is closed");
        require(msg.sender == round.host, "Only the host can close");

        round.open = false;
        FHE.makePubliclyDecryptable(round.secret);

        emit RoundClosed(roundId, msg.sender);
    }

    /// @notice Returns the encrypted score of a player in a round. Only the
    /// player can decrypt their own score.
    function getScore(uint256 roundId, address player) external view returns (euint32) {
        return _scores[roundId][player];
    }

    /// @notice Returns how many attempts a player has used in a round.
    function getAttempts(uint256 roundId, address player) external view returns (uint32) {
        return _attempts[roundId][player];
    }

    /// @notice Returns the encrypted secret of a round. It can only be
    /// decrypted by the public after the host closes the round.
    function getSecret(uint256 roundId) external view returns (euint32) {
        return _rounds[roundId].secret;
    }

    /// @notice Returns public round information.
    function getRound(uint256 roundId) external view returns (address host, bool open, uint256 totalGuesses) {
        Round storage round = _rounds[roundId];
        return (round.host, round.open, round.totalGuesses);
    }
}
