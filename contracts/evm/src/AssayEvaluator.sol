// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IERC8183} from "./interfaces/IERC8183.sol";
import {IFeeSwapper} from "./swap/UniswapV3FeeSwapper.sol";
import {AssayErc8004} from "./AssayErc8004.sol";

interface IERC8004Identity {
    function ownerOf(uint256 agentId) external view returns (address);
}

/// @title AssayEvaluator
/// @notice A decentralized AI jury that any ERC-8183 job can name as its `evaluator`.
///
/// Flow: the client creates an ERC-8183 job with `evaluator = this`, then calls `registerCase` to lock the
/// criteria hash and pay the jury fee. After the provider submits, anyone calls `startJudging`; three jurors
/// (at most one per operator while enough operators exist) commit, then reveal per-criterion verdicts.
/// Anyone calls `finalize`: every MUST criterion passed by majority -> `kernel.complete`, else `kernel.reject`.
///
/// Appeal (v2): when `appealTerms.window > 0` at registration, a majority verdict first becomes `Decided`. During the
/// window the losing party (the client if the work passed, the provider if it failed) may `appeal` once by paying
/// `appealTerms.fee`; three new jurors, none of whom sat on the case before, judge again and their majority is final.
/// Without an appeal anyone calls `settle` after the window. The first jury is paid and never slashed for being
/// overturned; the appeal jury is paid from the appeal fee whatever it decides; if it forms no majority the first
/// decision stands and the fee goes back to the appellant.
///
/// Properties this contract is built to keep (each has a test in test/AssayEvaluator.t.sol):
///  1. No owner function can complete or reject a job; only `finalize` over revealed votes can.
///  2. A juror cannot call the kernel directly (the kernel only accepts this contract as evaluator).
///  3. A reveal that does not match its commitment reverts.
///  4. Jurors who reveal are paid the same whatever the verdict (the fee is paid up front, outside the escrow).
///  5. The kernel's `claimRefund` after expiry is never blocked by Assay.
/// Jurors are slashed only for objective faults (no commit / no reveal), never for disagreeing with the majority.
contract AssayEvaluator is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint8 public constant JURY_SIZE = 3;
    uint8 public constant MAJORITY = 2;
    uint8 public constant MAX_CRITERIA = 32;
    uint8 public constant FAIL = 0;
    uint8 public constant PASS = 1;
    uint8 public constant UNSURE = 2;
    uint8 public constant MUST = 0;
    uint8 public constant SHOULD = 1;

    // ───────────────────────────── types ─────────────────────────────

    struct Params {
        uint96 juryFee; // paid by the client at registerCase, split equally among jurors who reveal
        uint96 jurorBond; // posted by the operator at registerJuror
        uint96 slashAmount; // taken from the bond per missed commit/reveal
        uint32 commitWindow; // seconds
        uint32 revealWindow; // seconds
        uint32 exitDelay; // seconds between requestExit and withdrawBond
        uint16 maxMisses; // juror is deactivated after this many misses
        uint16 pruneMinVotes; // prune(): needs at least this many settled votes ...
        uint16 pruneMinAgreementBps; // ... and agreement below this rate
    }

    struct Juror {
        address operator; // who registered the juror and posted its bond
        address payout; // where fees go
        bytes32 ensNode; // namehash of the juror's ENS name (0 if none)
        uint256 erc8004Id; // ERC-8004 IdentityRegistry agent id (0 if none)
        string model; // declared model, e.g. "Qwen/Qwen3-32B"
        bool active;
        bool pruned;
        uint32 votes; // settled votes
        uint32 agreements; // votes whose every criterion matched the majority result
        uint32 missed;
        uint32 openCases;
        uint64 exitAt;
        uint256 bond;
    }

    enum CaseStatus {
        None,
        Registered,
        Committing,
        Completed,
        Rejected,
        Voided,
        Decided // v2: majority reached, appeal window open, kernel not called yet
    }

    /// Set by the owner; copied into each case at registration (window 0 = no appeal, settle at once as in v1).
    struct AppealTerms {
        uint96 fee;
        uint32 window;
    }

    struct Appeal {
        uint96 fee; // terms copied at registration
        uint32 window;
        uint64 decidedAt; // when the first majority was reached (0 = not yet)
        bool decidedPass; // first decision: every MUST criterion passed
        uint8 decidedRound; // round whose jury reached it
        uint8 appealRound; // round of the appeal jury (0 = no appeal)
        bool overturned; // the appeal jury reached the opposite outcome
        address appellant;
    }

    struct Case {
        address kernel;
        uint256 jobId;
        address client;
        address provider;
        bytes32 criteriaHash; // sha256 of the canonical CriteriaDoc v1
        CaseStatus status;
        uint8 round;
        bool independent;
        uint8 commits;
        uint8 reveals;
        uint64 commitDeadline;
        uint64 revealDeadline;
        // parameters copied at registration, so later owner changes never apply retroactively
        uint96 juryFee;
        uint96 slashAmount;
        uint32 commitWindow;
        uint32 revealWindow;
    }

    struct Vote {
        bytes32 commitment;
        bool revealed;
        bool injectionFlag;
        bytes32 evidenceHash;
        bytes32 attestationHash;
        uint8[] verdicts;
    }

    // ───────────────────────────── storage ─────────────────────────────

    IERC20 public immutable feeToken;
    address public treasury;
    Params public params;
    IFeeSwapper public feeSwapper;
    address public identityRegistry; // ERC-8004 IdentityRegistry (Sepolia 0x8004A818…BD9e)
    address public reputationRegistry; // ERC-8004 ReputationRegistry (Sepolia 0x8004B663…8713)
    mapping(uint256 => uint256) public providerAgentId;

    mapping(address => Juror) internal _jurors;
    address[] internal jurorList;
    mapping(address => uint256) public earned;

    uint256 public caseCount;
    mapping(uint256 => Case) internal _cases;
    mapping(uint256 => uint8[]) internal _kinds;
    mapping(uint256 => string) public criteriaURI;
    mapping(uint256 => string) public deliverableURI;
    mapping(address kernel => mapping(uint256 jobId => uint256 caseId)) public caseOf;
    mapping(uint256 => mapping(uint8 => mapping(address => Vote))) internal _votes;
    mapping(uint256 => mapping(address => bool)) internal excluded;

    AppealTerms public appealTerms;
    mapping(uint256 => Appeal) internal _appeals;
    mapping(uint256 => mapping(uint8 => address[3])) internal _juryAt;

    // ───────────────────────────── events ─────────────────────────────

    event ParamsUpdated(Params params);
    event TreasuryUpdated(address treasury);
    event JurorRegistered(
        address indexed juror, address indexed operator, address payout, bytes32 ensNode, uint256 erc8004Id, string model
    );
    event JurorUpdated(address indexed juror, address payout, bytes32 ensNode, uint256 erc8004Id, string model);
    event JurorBondChanged(address indexed juror, uint256 bond);
    event JurorExitRequested(address indexed juror, uint64 exitAt);
    event JurorRejoined(address indexed juror);
    event JurorBondWithdrawn(address indexed juror, address indexed operator, uint256 amount);
    event JurorSlashed(uint256 indexed caseId, address indexed juror, uint256 amount, uint32 missed, bool deactivated);
    event JurorPruned(address indexed juror, uint32 votes, uint32 agreements);
    event CaseRegistered(
        uint256 indexed caseId,
        address indexed kernel,
        uint256 indexed jobId,
        address client,
        bytes32 criteriaHash,
        uint8[] kinds,
        string criteriaURI,
        uint256 juryFee
    );
    event DeliverableURISet(uint256 indexed caseId, string uri);
    event JurySelected(
        uint256 indexed caseId,
        uint8 round,
        address[3] jurors,
        uint64 commitDeadline,
        uint64 revealDeadline,
        bool independent
    );
    event VoteCommitted(uint256 indexed caseId, uint8 round, address indexed juror, bytes32 commitment);
    event VoteRevealed(
        uint256 indexed caseId,
        uint8 round,
        address indexed juror,
        uint8[] verdicts,
        bool injectionFlag,
        bytes32 evidenceHash,
        bytes32 attestationHash,
        string model
    );
    event CaseSettled(
        uint256 indexed caseId,
        CaseStatus status,
        uint8[] result,
        bytes32 reasonHash,
        bool independent,
        uint8 reveals
    );
    event AppealTermsUpdated(uint96 fee, uint32 window);
    event CaseDecided(
        uint256 indexed caseId, uint8 round, bool pass, uint8[] result, bytes32 reasonHash, uint64 appealDeadline
    );
    event CaseAppealed(uint256 indexed caseId, address indexed appellant, uint8 round, uint256 fee);
    event AppealResolved(uint256 indexed caseId, bool overturned, bool noQuorum);
    event FeeEarned(uint256 indexed caseId, address indexed juror, uint256 amount);
    event FeeWithdrawn(address indexed juror, address indexed payout, uint256 amount);
    event FeeWithdrawnAsETH(address indexed juror, address indexed payout, uint256 amountIn, uint256 ethOut);
    event FeeSwapperUpdated(address swapper);
    event Erc8004Updated(address identity, address reputation);
    event ProviderAgentLinked(uint256 indexed caseId, uint256 indexed agentId);
    event FeedbackFailed(uint256 indexed caseId, uint256 indexed agentId);
    /// Same shape as ERC-8004 ValidationRegistry.ValidationResponse (no ValidationRegistry is deployed on Sepolia yet).
    event ValidationResponse(
        address indexed validatorAddress,
        uint256 indexed agentId,
        bytes32 indexed requestHash,
        uint8 response,
        string responseURI,
        bytes32 responseHash,
        string tag
    );

    // ───────────────────────────── errors ─────────────────────────────

    error BadParams();
    error ZeroAddress();
    error AlreadyRegistered();
    error NotOperator();
    error NotJuror();
    error UnknownCase();
    error WrongCaseStatus();
    error WrongJobStatus();
    error NotClient();
    error NotProvider();
    error NotEvaluator();
    error CaseExists();
    error BadKinds();
    error BadVerdicts();
    error NotEnoughJurors();
    error CommitClosed();
    error AlreadyCommitted();
    error NotCommitted();
    error AlreadyRevealed();
    error RevealNotOpen();
    error CommitmentMismatch();
    error TooEarly();
    error CannotExit();
    error CannotRejoin();
    error CannotPrune();
    error NothingToWithdraw();
    error NoSwapper();
    error NotAgentOwner();
    error InsufficientOutput(uint256 received, uint256 minOut);
    error NotLosingParty();
    error AppealClosed();

    constructor(IERC20 feeToken_, address treasury_, Params memory params_) Ownable(msg.sender) {
        if (address(feeToken_) == address(0) || treasury_ == address(0)) revert ZeroAddress();
        feeToken = feeToken_;
        treasury = treasury_;
        _setParams(params_);
    }

    // ───────────────────────────── owner (cannot settle) ─────────────────────────────

    function setParams(Params calldata p) external onlyOwner {
        _setParams(p);
    }

    /// @notice Swap adapter for withdrawAsETH. A juror only uses it by calling withdrawAsETH with its own `minOut`.
    function setFeeSwapper(IFeeSwapper s) external onlyOwner {
        feeSwapper = s;
        emit FeeSwapperUpdated(address(s));
    }

    function setTreasury(address t) external onlyOwner {
        if (t == address(0)) revert ZeroAddress();
        treasury = t;
        emit TreasuryUpdated(t);
    }

    /// @notice Applies to cases registered afterwards. window 0 turns appeals off.
    function setAppealTerms(uint96 fee, uint32 window) external onlyOwner {
        if (window != 0 && window < 60) revert BadParams();
        appealTerms = AppealTerms(fee, window);
        emit AppealTermsUpdated(fee, window);
    }

    function _setParams(Params memory p) internal {
        if (
            p.commitWindow < 60 || p.revealWindow < 60 || p.maxMisses == 0 || p.slashAmount > p.jurorBond
                || p.pruneMinAgreementBps > 10_000 || p.pruneMinVotes == 0
        ) revert BadParams();
        params = p;
        emit ParamsUpdated(p);
    }

    // ───────────────────────────── jurors (permissionless) ─────────────────────────────

    /// @notice Anyone can add a juror by posting `params.jurorBond`. `msg.sender` becomes its operator.
    function registerJuror(address juror, address payout, bytes32 ensNode, uint256 erc8004Id, string calldata model)
        external
        nonReentrant
    {
        if (juror == address(0) || payout == address(0)) revert ZeroAddress();
        Juror storage j = _jurors[juror];
        if (j.operator != address(0)) revert AlreadyRegistered();
        uint256 bond = params.jurorBond;
        j.operator = msg.sender;
        j.payout = payout;
        j.ensNode = ensNode;
        j.erc8004Id = erc8004Id;
        j.model = model;
        j.active = true;
        j.bond = bond;
        jurorList.push(juror);
        if (bond > 0) feeToken.safeTransferFrom(msg.sender, address(this), bond);
        emit JurorRegistered(juror, msg.sender, payout, ensNode, erc8004Id, model);
        emit JurorBondChanged(juror, bond);
    }

    function updateJuror(address juror, address payout, bytes32 ensNode, uint256 erc8004Id, string calldata model)
        external
    {
        Juror storage j = _onlyOperator(juror);
        if (payout == address(0)) revert ZeroAddress();
        j.payout = payout;
        j.ensNode = ensNode;
        j.erc8004Id = erc8004Id;
        j.model = model;
        emit JurorUpdated(juror, payout, ensNode, erc8004Id, model);
    }

    function topUpBond(address juror, uint256 amount) external nonReentrant {
        Juror storage j = _onlyOperator(juror);
        j.bond += amount;
        feeToken.safeTransferFrom(msg.sender, address(this), amount);
        emit JurorBondChanged(juror, j.bond);
    }

    /// @notice Stop being selected. The bond can be withdrawn after `exitDelay` once no case is open.
    function requestExit(address juror) external {
        Juror storage j = _onlyOperator(juror);
        j.active = false;
        j.exitAt = uint64(block.timestamp) + params.exitDelay;
        emit JurorExitRequested(juror, j.exitAt);
    }

    function rejoin(address juror) external {
        Juror storage j = _onlyOperator(juror);
        if (j.active || j.pruned || j.missed >= params.maxMisses || j.bond < params.jurorBond) revert CannotRejoin();
        j.active = true;
        j.exitAt = 0;
        emit JurorRejoined(juror);
    }

    function withdrawBond(address juror) external nonReentrant {
        Juror storage j = _onlyOperator(juror);
        if (j.active || j.openCases != 0 || (j.exitAt == 0 && !j.pruned && j.missed < params.maxMisses)) {
            revert CannotExit();
        }
        if (j.exitAt != 0 && block.timestamp < j.exitAt) revert CannotExit();
        uint256 amount = j.bond;
        j.bond = 0;
        if (amount > 0) feeToken.safeTransfer(j.operator, amount);
        emit JurorBondWithdrawn(juror, j.operator, amount);
        emit JurorBondChanged(juror, 0);
    }

    /// @notice Anyone may retire a juror whose agreement with the majority stayed below the threshold.
    /// This only stops selection; the bond is not touched (disagreement is never slashed).
    function prune(address juror) external {
        Juror storage j = _jurors[juror];
        if (j.operator == address(0)) revert NotJuror();
        if (
            j.pruned || j.votes < params.pruneMinVotes
                || uint256(j.agreements) * 10_000 >= uint256(j.votes) * params.pruneMinAgreementBps
        ) revert CannotPrune();
        j.pruned = true;
        j.active = false;
        emit JurorPruned(juror, j.votes, j.agreements);
    }

    /// @notice Withdraw earned fees as native ETH through `feeSwapper` (Uniswap), so a juror pays its own gas from
    /// what it earns. Reverts unless the payout address actually received at least `minOut` wei.
    function withdrawAsETH(uint256 minOut) external nonReentrant returns (uint256 received) {
        IFeeSwapper swapper = feeSwapper;
        if (address(swapper) == address(0)) revert NoSwapper();
        uint256 amount = earned[msg.sender];
        if (amount == 0) revert NothingToWithdraw();
        earned[msg.sender] = 0;
        address payout = _jurors[msg.sender].payout;
        uint256 before = payout.balance;
        feeToken.safeTransfer(address(swapper), amount);
        swapper.swapToETH(address(feeToken), amount, minOut, payout);
        received = payout.balance - before;
        if (received < minOut) revert InsufficientOutput(received, minOut);
        emit FeeWithdrawnAsETH(msg.sender, payout, amount, received);
    }

    /// @notice Withdraw earned jury fees to the juror's payout address. Called by the juror key.
    function withdraw() external nonReentrant {
        uint256 amount = earned[msg.sender];
        if (amount == 0) revert NothingToWithdraw();
        earned[msg.sender] = 0;
        address payout = _jurors[msg.sender].payout;
        feeToken.safeTransfer(payout, amount);
        emit FeeWithdrawn(msg.sender, payout, amount);
    }

    function _onlyOperator(address juror) internal view returns (Juror storage j) {
        j = _jurors[juror];
        if (j.operator == address(0)) revert NotJuror();
        if (j.operator != msg.sender) revert NotOperator();
    }

    // ───────────────────────────── cases ─────────────────────────────

    /// @notice Lock the criteria for an ERC-8183 job that names this contract as evaluator, and pay the jury fee.
    /// Must be called by the job's client while the job is still Open (i.e. before any work is funded).
    function registerCase(
        address kernel,
        uint256 jobId,
        bytes32 criteriaHash,
        uint8[] calldata kinds,
        string calldata uri
    ) external nonReentrant returns (uint256 caseId) {
        IERC8183.Job memory job = IERC8183(kernel).getJob(jobId);
        if (job.id != jobId || jobId == 0) revert WrongJobStatus();
        if (job.status != IERC8183.JobStatus.Open) revert WrongJobStatus();
        if (job.client != msg.sender) revert NotClient();
        if (job.evaluator != address(this)) revert NotEvaluator();
        if (caseOf[kernel][jobId] != 0) revert CaseExists();
        if (kinds.length == 0 || kinds.length > MAX_CRITERIA) revert BadKinds();
        for (uint256 i; i < kinds.length; ++i) {
            if (kinds[i] > SHOULD) revert BadKinds();
        }

        caseId = ++caseCount;
        Params memory p = params;
        _cases[caseId] = Case({
            kernel: kernel,
            jobId: jobId,
            client: msg.sender,
            provider: job.provider,
            criteriaHash: criteriaHash,
            status: CaseStatus.Registered,
            round: 0,
            independent: false,
            commits: 0,
            reveals: 0,
            commitDeadline: 0,
            revealDeadline: 0,
            juryFee: p.juryFee,
            slashAmount: p.slashAmount,
            commitWindow: p.commitWindow,
            revealWindow: p.revealWindow
        });
        _kinds[caseId] = kinds;
        criteriaURI[caseId] = uri;
        caseOf[kernel][jobId] = caseId;
        AppealTerms memory t = appealTerms;
        if (t.window > 0) {
            Appeal storage ap = _appeals[caseId];
            ap.fee = t.fee;
            ap.window = t.window;
        }
        if (p.juryFee > 0) feeToken.safeTransferFrom(msg.sender, address(this), p.juryFee);
        emit CaseRegistered(caseId, kernel, jobId, msg.sender, criteriaHash, kinds, uri, p.juryFee);
    }

    /// @notice Optional: where jurors can fetch the deliverable whose sha256 the provider submitted to the kernel.
    function setDeliverableURI(uint256 caseId, string calldata uri) external {
        Case storage c = _case(caseId);
        if (c.status != CaseStatus.Registered && c.status != CaseStatus.Committing) revert WrongCaseStatus();
        if (IERC8183(c.kernel).getJob(c.jobId).provider != msg.sender) revert NotProvider();
        deliverableURI[caseId] = uri;
        emit DeliverableURISet(caseId, uri);
    }

    /// @notice If the job ended on the kernel before judging started (client rejected it while Open, or it expired),
    /// anyone can return the jury fee to the client.
    function reclaimFee(uint256 caseId) external nonReentrant {
        Case storage c = _case(caseId);
        if (c.status != CaseStatus.Registered) revert WrongCaseStatus();
        IERC8183.JobStatus s = IERC8183(c.kernel).getJob(c.jobId).status;
        if (s != IERC8183.JobStatus.Rejected && s != IERC8183.JobStatus.Expired) revert WrongJobStatus();
        c.status = CaseStatus.Voided;
        if (c.juryFee > 0) feeToken.safeTransfer(c.client, c.juryFee);
        emit CaseSettled(caseId, CaseStatus.Voided, new uint8[](0), bytes32(0), false, 0);
    }

    /// @notice Anyone can open judging once the provider has submitted on the kernel.
    function startJudging(uint256 caseId) external {
        Case storage c = _case(caseId);
        if (c.status != CaseStatus.Registered) revert WrongCaseStatus();
        IERC8183.Job memory job = IERC8183(c.kernel).getJob(c.jobId);
        if (job.status != IERC8183.JobStatus.Submitted) revert WrongJobStatus();
        c.provider = job.provider;
        if (!_selectJury(caseId, c)) revert NotEnoughJurors();
        c.status = CaseStatus.Committing;
    }

    function commitVote(uint256 caseId, bytes32 commitment) external {
        Case storage c = _case(caseId);
        if (c.status != CaseStatus.Committing) revert WrongCaseStatus();
        if (!_onJury(caseId, msg.sender)) revert NotJuror();
        if (block.timestamp > c.commitDeadline) revert CommitClosed();
        Vote storage v = _votes[caseId][c.round][msg.sender];
        if (v.commitment != bytes32(0)) revert AlreadyCommitted();
        v.commitment = commitment;
        c.commits++;
        emit VoteCommitted(caseId, c.round, msg.sender, commitment);
    }

    /// @notice Reveal opens once all three committed, or the commit deadline passed.
    function revealVote(
        uint256 caseId,
        uint8[] calldata verdicts,
        bool injectionFlag,
        bytes32 evidenceHash,
        bytes32 salt,
        bytes32 attestationHash,
        string calldata model
    ) external {
        Case storage c = _case(caseId);
        if (c.status != CaseStatus.Committing) revert WrongCaseStatus();
        Vote storage v = _votes[caseId][c.round][msg.sender];
        if (v.commitment == bytes32(0)) revert NotCommitted();
        if (v.revealed) revert AlreadyRevealed();
        if ((c.commits < JURY_SIZE && block.timestamp <= c.commitDeadline) || block.timestamp > c.revealDeadline) {
            revert RevealNotOpen();
        }
        uint8[] storage kinds = _kinds[caseId];
        if (verdicts.length != kinds.length) revert BadVerdicts();
        for (uint256 i; i < verdicts.length; ++i) {
            if (verdicts[i] > UNSURE) revert BadVerdicts();
        }
        if (commitmentOf(caseId, c.round, msg.sender, verdicts, injectionFlag, evidenceHash, salt) != v.commitment) {
            revert CommitmentMismatch();
        }
        v.revealed = true;
        v.injectionFlag = injectionFlag;
        v.evidenceHash = evidenceHash;
        v.attestationHash = attestationHash;
        v.verdicts = verdicts;
        c.reveals++;
        emit VoteRevealed(caseId, c.round, msg.sender, verdicts, injectionFlag, evidenceHash, attestationHash, model);
    }

    /// @notice Anyone can settle: early when all three revealed, otherwise after the reveal deadline
    /// (or after the commit deadline when a majority can no longer commit).
    function finalize(uint256 caseId) external nonReentrant {
        Case storage c = _case(caseId);
        if (c.status != CaseStatus.Committing) revert WrongCaseStatus();
        bool allIn = c.reveals == JURY_SIZE;
        bool noQuorumPossible = block.timestamp > c.commitDeadline && c.commits < MAJORITY;
        if (!allIn && !noQuorumPossible && block.timestamp <= c.revealDeadline) revert TooEarly();

        IERC8183 kernel = IERC8183(c.kernel);
        uint8 round = c.round;
        address[3] memory jury = _juryAt[caseId][round];
        Appeal storage ap = _appeals[caseId];
        bool appealRound = ap.appealRound != 0;
        // an appeal round is paid from the appeal fee, and what is not paid out goes back to the appellant
        uint256 pool = appealRound ? ap.fee : c.juryFee;
        address payer = appealRound ? ap.appellant : c.client;

        // The job expired and someone called claimRefund on the kernel: nothing to settle there.
        if (kernel.getJob(c.jobId).status != IERC8183.JobStatus.Submitted) {
            _closeRound(caseId, c, jury, round);
            uint256 rest = pool - _payRevealers(caseId, pool, c.reveals, jury, round);
            c.status = CaseStatus.Voided;
            if (rest > 0) feeToken.safeTransfer(payer, rest);
            emit CaseSettled(caseId, CaseStatus.Voided, new uint8[](0), bytes32(0), c.independent, c.reveals);
            return;
        }

        if (c.reveals < MAJORITY) {
            _closeRound(caseId, c, jury, round);
            if (appealRound) {
                // The appeal jury formed no majority: the first decision stands and the appeal fee goes back.
                if (pool > 0) feeToken.safeTransfer(payer, pool);
                emit AppealResolved(caseId, false, true);
                _settleDecided(caseId, c, ap);
                return;
            }
            if (round == 0) {
                for (uint256 i; i < JURY_SIZE; ++i) {
                    if (!_votes[caseId][0][jury[i]].revealed) excluded[caseId][jury[i]] = true;
                }
                c.round = 1;
                c.commits = 0;
                c.reveals = 0;
                if (_selectJury(caseId, c)) return; // restarted with a fresh jury
            }
            // No quorum twice (or nobody left to ask): refund the job and the jury fee.
            bytes32 noQuorum = keccak256(abi.encode("assay:no-quorum", caseId, round));
            c.status = CaseStatus.Rejected;
            if (c.juryFee > 0) feeToken.safeTransfer(c.client, c.juryFee);
            emit CaseSettled(caseId, CaseStatus.Rejected, new uint8[](0), noQuorum, c.independent, c.reveals);
            kernel.reject(c.jobId, noQuorum, "");
            return;
        }

        (uint8[] memory result, bool mustOk) = _tally(caseId, jury, round);
        bytes32 reasonHash = _reasonHash(caseId, jury, round, result);
        _closeRound(caseId, c, jury, round);
        _recordAgreement(caseId, jury, round, result);
        uint256 dust = pool - _payRevealers(caseId, pool, c.reveals, jury, round);
        if (dust > 0) feeToken.safeTransfer(treasury, dust);

        if (appealRound) {
            ap.overturned = mustOk != ap.decidedPass;
            emit AppealResolved(caseId, ap.overturned, false);
        } else if (ap.window > 0) {
            ap.decidedAt = uint64(block.timestamp);
            ap.decidedPass = mustOk;
            ap.decidedRound = round;
            c.status = CaseStatus.Decided;
            emit CaseDecided(caseId, round, mustOk, result, reasonHash, ap.decidedAt + ap.window);
            return;
        }
        _settle(caseId, c, mustOk, result, reasonHash);
    }

    /// @notice The losing party asks three other jurors to judge again, once, while the appeal window is open.
    /// Reverts (and takes nothing) if fewer than three jurors who have not sat on this case are available.
    function appeal(uint256 caseId) external nonReentrant {
        Case storage c = _case(caseId);
        if (c.status != CaseStatus.Decided) revert WrongCaseStatus();
        Appeal storage ap = _appeals[caseId];
        if (block.timestamp > ap.decidedAt + ap.window) revert AppealClosed();
        if (msg.sender != (ap.decidedPass ? c.client : c.provider)) revert NotLosingParty();
        if (IERC8183(c.kernel).getJob(c.jobId).status != IERC8183.JobStatus.Submitted) revert WrongJobStatus();
        for (uint8 r; r <= c.round; ++r) {
            address[3] storage prev = _juryAt[caseId][r];
            for (uint256 i; i < JURY_SIZE; ++i) {
                excluded[caseId][prev[i]] = true;
            }
        }
        c.round++;
        c.commits = 0;
        c.reveals = 0;
        ap.appellant = msg.sender;
        ap.appealRound = c.round;
        if (!_selectJury(caseId, c)) revert NotEnoughJurors();
        c.status = CaseStatus.Committing;
        if (ap.fee > 0) feeToken.safeTransferFrom(msg.sender, address(this), ap.fee);
        emit CaseAppealed(caseId, msg.sender, c.round, ap.fee);
    }

    /// @notice Anyone applies the first decision once the appeal window passed without an appeal.
    function settle(uint256 caseId) external nonReentrant {
        Case storage c = _case(caseId);
        if (c.status != CaseStatus.Decided) revert WrongCaseStatus();
        Appeal storage ap = _appeals[caseId];
        if (block.timestamp <= ap.decidedAt + ap.window) revert TooEarly();
        // The job expired meanwhile and the client took its refund: nothing left to settle on the kernel.
        if (IERC8183(c.kernel).getJob(c.jobId).status != IERC8183.JobStatus.Submitted) {
            c.status = CaseStatus.Voided;
            emit CaseSettled(caseId, CaseStatus.Voided, new uint8[](0), bytes32(0), c.independent, c.reveals);
            return;
        }
        _settleDecided(caseId, c, ap);
    }

    /// @dev The first decision, recomputed from the stored votes of the round that reached it.
    function _settleDecided(uint256 caseId, Case storage c, Appeal storage ap) internal {
        uint8 r = ap.decidedRound;
        address[3] memory jury = _juryAt[caseId][r];
        (uint8[] memory result, bool pass) = _tally(caseId, jury, r);
        _settle(caseId, c, pass, result, _reasonHash(caseId, jury, r, result));
    }

    function _settle(uint256 caseId, Case storage c, bool pass, uint8[] memory result, bytes32 reasonHash) internal {
        c.status = pass ? CaseStatus.Completed : CaseStatus.Rejected;
        emit CaseSettled(caseId, c.status, result, reasonHash, c.independent, c.reveals);
        _reportErc8004(caseId, c, result, reasonHash, pass);
        if (pass) IERC8183(c.kernel).complete(c.jobId, reasonHash, "");
        else IERC8183(c.kernel).reject(c.jobId, reasonHash, "");
    }

    // ───────────────────────────── ERC-8004 ─────────────────────────────

    /// @notice The provider links its ERC-8004 agent id to the case, so the verdict becomes reputation for that agent.
    function linkProviderAgent(uint256 caseId, uint256 agentId) external {
        Case storage c = _case(caseId);
        if (c.status != CaseStatus.Registered && c.status != CaseStatus.Committing) revert WrongCaseStatus();
        if (IERC8183(c.kernel).getJob(c.jobId).provider != msg.sender) revert NotProvider();
        if (identityRegistry != address(0) && IERC8004Identity(identityRegistry).ownerOf(agentId) != msg.sender) {
            revert NotAgentOwner();
        }
        providerAgentId[caseId] = agentId;
        emit ProviderAgentLinked(caseId, agentId);
    }

    function setErc8004(address identity, address reputation) external onlyOwner {
        identityRegistry = identity;
        reputationRegistry = reputation;
        emit Erc8004Updated(identity, reputation);
    }

    /// @dev ValidationResponse event + ReputationRegistry feedback, in the AssayErc8004 library (DELEGATECALL, so the
    /// event comes from this contract and the registry sees this contract as the caller).
    function _reportErc8004(uint256 caseId, Case storage c, uint8[] memory result, bytes32 reasonHash, bool mustOk)
        internal
    {
        AssayErc8004.report(
            caseId,
            c.kernel,
            c.jobId,
            providerAgentId[caseId],
            reputationRegistry,
            criteriaURI[caseId],
            result,
            reasonHash,
            mustOk
        );
    }

    // ───────────────────────────── internals ─────────────────────────────

    /// @dev Pick 3 jurors: Fisher–Yates over eligible jurors, first pass at most one per operator, second pass fills.
    /// `prevrandao` can be biased by the block proposer; fine for testnet, production would use a VRF.
    function _selectJury(uint256 caseId, Case storage c) internal returns (bool) {
        uint256 n = jurorList.length;
        address[] memory pool = new address[](n);
        uint256 m;
        uint256 minBond = c.slashAmount;
        for (uint256 i; i < n; ++i) {
            address a = jurorList[i];
            Juror storage j = _jurors[a];
            if (!j.active || j.bond < minBond || a == c.client || a == c.provider || excluded[caseId][a]) continue;
            pool[m++] = a;
        }
        if (m < JURY_SIZE) return false;

        uint256 seed = uint256(keccak256(abi.encode(block.prevrandao, caseId, c.round)));
        for (uint256 i = m - 1; i > 0; --i) {
            uint256 k = uint256(keccak256(abi.encode(seed, i))) % (i + 1);
            (pool[i], pool[k]) = (pool[k], pool[i]);
        }

        address[3] memory picked;
        address[3] memory ops;
        uint256 got;
        for (uint256 i; i < m && got < JURY_SIZE; ++i) {
            address op = _jurors[pool[i]].operator;
            bool seen;
            for (uint256 x; x < got; ++x) {
                if (ops[x] == op) seen = true;
            }
            if (seen) continue;
            ops[got] = op;
            picked[got++] = pool[i];
            pool[i] = address(0);
        }
        bool independent = got == JURY_SIZE;
        for (uint256 i; i < m && got < JURY_SIZE; ++i) {
            if (pool[i] == address(0)) continue;
            picked[got++] = pool[i];
        }

        for (uint256 i; i < JURY_SIZE; ++i) {
            _jurors[picked[i]].openCases++;
        }
        _juryAt[caseId][c.round] = picked;
        c.independent = independent;
        c.commitDeadline = uint64(block.timestamp) + c.commitWindow;
        c.revealDeadline = c.commitDeadline + c.revealWindow;
        emit JurySelected(caseId, c.round, picked, c.commitDeadline, c.revealDeadline, independent);
        return true;
    }

    /// @dev Release the jurors of this round; slash every juror who did not reveal (no commit counts too).
    function _closeRound(uint256 caseId, Case storage c, address[3] memory jury, uint8 round) internal {
        for (uint256 i; i < JURY_SIZE; ++i) {
            Juror storage j = _jurors[jury[i]];
            if (j.openCases > 0) j.openCases--;
            if (_votes[caseId][round][jury[i]].revealed) continue;
            uint256 amt = c.slashAmount < j.bond ? c.slashAmount : j.bond;
            j.bond -= amt;
            j.missed++;
            bool off = j.missed >= params.maxMisses;
            if (off) j.active = false;
            if (amt > 0) feeToken.safeTransfer(treasury, amt);
            emit JurorSlashed(caseId, jury[i], amt, j.missed, off);
            emit JurorBondChanged(jury[i], j.bond);
        }
    }

    /// @dev Equal share per revealing juror, independent of the verdict (P3 in the plan).
    function _payRevealers(uint256 caseId, uint256 pool, uint256 r, address[3] memory jury, uint8 round)
        internal
        returns (uint256 paid)
    {
        if (r == 0 || pool == 0) return 0;
        uint256 share = pool / r;
        for (uint256 i; i < JURY_SIZE; ++i) {
            if (!_votes[caseId][round][jury[i]].revealed) continue;
            earned[jury[i]] += share;
            paid += share;
            emit FeeEarned(caseId, jury[i], share);
        }
    }

    /// @dev Same rule as contracts/juri/src/tally.rs: a criterion passes iff #PASS >= majority (UNSURE is not PASS).
    function _tally(uint256 caseId, address[3] memory jury, uint8 round)
        internal
        view
        returns (uint8[] memory result, bool mustOk)
    {
        uint8[] storage kinds = _kinds[caseId];
        uint256 k = kinds.length;
        result = new uint8[](k);
        mustOk = true;
        for (uint256 i; i < k; ++i) {
            uint256 passes;
            for (uint256 x; x < JURY_SIZE; ++x) {
                Vote storage v = _votes[caseId][round][jury[x]];
                if (v.revealed && v.verdicts[i] == PASS) passes++;
            }
            if (passes >= MAJORITY) result[i] = 1;
            else if (kinds[i] == MUST) mustOk = false;
        }
    }

    function _recordAgreement(uint256 caseId, address[3] memory jury, uint8 round, uint8[] memory result) internal {
        for (uint256 x; x < JURY_SIZE; ++x) {
            Vote storage v = _votes[caseId][round][jury[x]];
            if (!v.revealed) continue;
            Juror storage j = _jurors[jury[x]];
            j.votes++;
            bool agree = true;
            for (uint256 i; i < result.length; ++i) {
                if ((v.verdicts[i] == PASS) != (result[i] == 1)) agree = false;
            }
            if (agree) j.agreements++;
        }
    }

    /// @notice keccak256(abi.encode(caseId, result, evidenceHash[3], attestationHash[3])), in jury order
    /// (zero for a juror who did not reveal). Recomputable in the browser from the VoteRevealed events.
    function _reasonHash(uint256 caseId, address[3] memory jury, uint8 round, uint8[] memory result)
        internal
        view
        returns (bytes32)
    {
        bytes32[3] memory ev;
        bytes32[3] memory at;
        for (uint256 x; x < JURY_SIZE; ++x) {
            Vote storage v = _votes[caseId][round][jury[x]];
            if (!v.revealed) continue;
            ev[x] = v.evidenceHash;
            at[x] = v.attestationHash;
        }
        return keccak256(abi.encode(caseId, result, ev, at));
    }

    function _onJury(uint256 caseId, address a) internal view returns (bool) {
        address[3] storage jury = _juryAt[caseId][_cases[caseId].round];
        return jury[0] == a || jury[1] == a || jury[2] == a;
    }

    function _case(uint256 caseId) internal view returns (Case storage c) {
        c = _cases[caseId];
        if (c.status == CaseStatus.None) revert UnknownCase();
    }

    // ───────────────────────────── views ─────────────────────────────

    /// @notice The commitment a juror submits. Binds chain, this contract, case, round and juror (no replay).
    function commitmentOf(
        uint256 caseId,
        uint8 round,
        address juror,
        uint8[] calldata verdicts,
        bool injectionFlag,
        bytes32 evidenceHash,
        bytes32 salt
    ) public view returns (bytes32) {
        return keccak256(
            abi.encode(block.chainid, address(this), caseId, round, juror, verdicts, injectionFlag, evidenceHash, salt)
        );
    }

    function getCase(uint256 caseId) external view returns (Case memory) {
        return _cases[caseId];
    }

    function getKinds(uint256 caseId) external view returns (uint8[] memory) {
        return _kinds[caseId];
    }

    function getJury(uint256 caseId) external view returns (address[3] memory) {
        return _juryAt[caseId][_cases[caseId].round];
    }

    function getAppeal(uint256 caseId) external view returns (Appeal memory) {
        return _appeals[caseId];
    }

    function getVote(uint256 caseId, uint8 round, address juror) external view returns (Vote memory) {
        return _votes[caseId][round][juror];
    }

    function getJuror(address juror) external view returns (Juror memory) {
        return _jurors[juror];
    }

    function getJurors() external view returns (address[] memory) {
        return jurorList;
    }
}
