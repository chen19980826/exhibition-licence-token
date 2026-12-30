// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";

/// @title ExhibitionLicence
/// @notice One token records one non-exclusive right to show a 3D model in one named
///         virtual exhibition for 365 days after activation.
/// @dev Academic prototype. The licensor and the authorisation document are simulated.
///      Holding a token does not transfer copyright, and this contract cannot verify that
///      the authorisation document is genuine or compel off-chain delivery of the model.
contract ExhibitionLicence is ERC721, AccessControl, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;
    using Strings for uint256;

    // ---------------------------------------------------------------- Roles

    bytes32 public constant LICENSOR_ROLE = keccak256("LICENSOR_ROLE");
    bytes32 public constant REGISTRAR_ROLE = keccak256("REGISTRAR_ROLE");
    bytes32 public constant APPROVER_ROLE = keccak256("APPROVER_ROLE");
    bytes32 public constant OPERATOR_ROLE = keccak256("OPERATOR_ROLE");

    // ----------------------------------------------------- Commercial terms

    /// @notice Licence fee, held in escrow until activation or exit.
    uint256 public constant FEE = 60 ether; // 60 tGBP (18 decimals)
    /// @notice Issuer's share on activation, and the fee kept on a voluntary exit.
    uint256 public constant ISSUER_SHARE = 12 ether;
    /// @notice Paid to the licensor on activation, or to the holder on a voluntary exit.
    uint256 public constant MAIN_SHARE = FEE - ISSUER_SHARE; // 48 tGBP

    uint256 public constant ACTIVATION_WINDOW = 90 days;
    uint256 public constant LICENCE_TERM = 365 days;
    uint256 public constant MAX_ATTESTATION_AGE = 7 days;
    uint256 public constant APPROVAL_VALIDITY = 24 hours;

    // ---------------------------------------------------------------- Types

    enum State {
        None,
        Issued, // fee in escrow, transferable to eligible holders
        Active, // bound to one exhibition, not transferable
        Closed, // term ended, burned
        Redeemed, // holder left before activation, burned
        Refunded // authorisation withdrawn before activation, burned
    }

    struct Authorisation {
        uint64 documentDate; // date of the latest licensor confirmation
        uint64 validUntil;
        uint32 quota;
        bool withdrawn;
    }

    struct Licence {
        State state;
        uint64 issuedAt;
        uint64 activatedAt;
        uint64 expiresAt;
        bytes32 authorisationHash;
        bytes32 exhibitionId;
    }

    /// @notice The exact content a human approves. Changing any field voids the approval.
    struct IssueIntent {
        bytes32 requestId;
        address recipient;
        uint256 fee;
        bytes32 authorisationHash;
        bytes32 evidenceHash; // hash of the agent's saved evidence bundle
    }

    struct IssueApproval {
        address approver;
        uint64 approvedAt;
    }

    // -------------------------------------------------------------- Storage

    IERC20 public immutable settlementToken;
    address public immutable licensorPayout;
    address public immutable issuerPayout;

    bytes32 public currentAuthorisation;
    mapping(bytes32 documentHash => Authorisation) public authorisations;
    mapping(uint256 tokenId => Licence) public licences;
    mapping(address holder => bool) public eligible;
    mapping(bytes32 requestId => bool) public requestUsed;
    mapping(bytes32 intentHash => IssueApproval) public approvals;

    uint256 public lastTokenId;
    /// @notice Licences not yet ended (Issued + Active). This is what the quota limits.
    uint256 public outstanding;
    /// @notice Licences whose fee is still in escrow (Issued only).
    uint256 public issuedCount;

    // --------------------------------------------------------------- Events

    event AuthorisationAttested(bytes32 indexed documentHash, uint256 quota, uint256 validUntil, uint256 documentDate);
    event AuthorisationWithdrawn(bytes32 indexed documentHash);
    event EligibilitySet(address indexed holder, bool eligible);
    event IssueApproved(bytes32 indexed intentHash, bytes32 indexed requestId, address indexed approver);
    event IssueApprovalRevoked(bytes32 indexed intentHash, address indexed revokedBy);
    event LicenceIssued(
        uint256 indexed tokenId, bytes32 indexed requestId, address indexed recipient, bytes32 intentHash, uint256 fee
    );
    event LicenceActivated(uint256 indexed tokenId, address indexed holder, bytes32 exhibitionId, uint256 expiresAt);
    event LicenceRedeemed(uint256 indexed tokenId, address indexed holder, uint256 refund, bool authorisationWithdrawn);
    event LicenceClosed(uint256 indexed tokenId);

    // --------------------------------------------------------------- Errors

    error ZeroAddress();
    error RolesNotSeparated();
    error InvalidAuthorisation();
    error AuthorisationTermsChanged();
    error AuthorisationNotCurrent();
    error AuthorisationIsWithdrawn();
    error AttestationStale(uint256 documentDate);
    error AuthorisationTooShort(uint256 validUntil, uint256 required);
    error QuotaExceeded(uint256 quota);
    error NotEligible(address account);
    error RequestAlreadyUsed(bytes32 requestId);
    error InvalidRequest();
    error WrongFee(uint256 given, uint256 required);
    error NotApproved(bytes32 intentHash);
    error ApprovalExpired(uint256 approvedAt);
    error ApproverCannotExecute();
    error NotHolder();
    error WrongState(State current);
    error ActivationWindowClosed(uint256 deadline);
    error ExhibitionRequired();
    error NotExpired(uint256 expiresAt);

    // ---------------------------------------------------------- Constructor

    /// @param admin    Manages roles, eligibility and the pause switch.
    /// @param licensor Simulated licensor: attests and withdraws authorisation, receives its fee share.
    /// @param approver Human who approves the content of each issue.
    /// @param operator Wallet that executes an approved issue and receives the issuer's share.
    constructor(
        string memory name_,
        string memory symbol_,
        IERC20 settlementToken_,
        address admin,
        address licensor,
        address approver,
        address operator
    ) ERC721(name_, symbol_) {
        if (
            address(settlementToken_) == address(0) || admin == address(0) || licensor == address(0)
                || approver == address(0) || operator == address(0)
        ) revert ZeroAddress();
        if (approver == operator || licensor == approver || licensor == operator) revert RolesNotSeparated();

        settlementToken = settlementToken_;
        licensorPayout = licensor;
        issuerPayout = operator;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(REGISTRAR_ROLE, admin);
        _grantRole(LICENSOR_ROLE, licensor);
        _grantRole(APPROVER_ROLE, approver);
        _grantRole(OPERATOR_ROLE, operator);
    }

    // ------------------------------------------ Authorisation (simulated)

    /// @notice Register an authorisation document, or confirm the same one again with a newer date.
    /// @dev The hash shows whether a file has changed. It does not prove that its content is true.
    function attestAuthorisation(bytes32 documentHash, uint32 quota, uint64 validUntil, uint64 documentDate)
        external
        onlyRole(LICENSOR_ROLE)
    {
        if (
            documentHash == bytes32(0) || quota == 0 || documentDate == 0 || documentDate > block.timestamp
                || validUntil <= block.timestamp
        ) revert InvalidAuthorisation();

        Authorisation storage a = authorisations[documentHash];
        if (a.withdrawn) revert AuthorisationIsWithdrawn();
        if (a.documentDate != 0) {
            // One document has one set of terms; new terms need a new document.
            if (a.quota != quota || a.validUntil != validUntil) revert AuthorisationTermsChanged();
            if (documentDate < a.documentDate) revert InvalidAuthorisation();
        }
        a.quota = quota;
        a.validUntil = validUntil;
        a.documentDate = documentDate;
        currentAuthorisation = documentHash;
        emit AuthorisationAttested(documentHash, quota, validUntil, documentDate);
    }

    /// @notice Permanently withdraw a document. Unactivated licences become fully refundable;
    ///         licences already active run to their stated expiry.
    function withdrawAuthorisation(bytes32 documentHash) external onlyRole(LICENSOR_ROLE) {
        Authorisation storage a = authorisations[documentHash];
        if (a.documentDate == 0) revert InvalidAuthorisation();
        if (a.withdrawn) revert AuthorisationIsWithdrawn();
        a.withdrawn = true;
        emit AuthorisationWithdrawn(documentHash);
    }

    // ------------------------------------------------ Eligibility and pause

    function setEligible(address holder, bool isEligible) external onlyRole(REGISTRAR_ROLE) {
        if (holder == address(0)) revert ZeroAddress();
        eligible[holder] = isEligible;
        emit EligibilitySet(holder, isEligible);
    }

    /// @notice Stops issue, transfer and activation. Redemption stays open on purpose.
    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    // ---------------------------------------------------- Controlled issuance

    /// @notice Binds an intent to this chain and this contract.
    function hashIntent(IssueIntent calldata intent) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), intent));
    }

    /// @notice Key one: a human approves the full content of one issue for 24 hours.
    function approveIssue(IssueIntent calldata intent) external onlyRole(APPROVER_ROLE) returns (bytes32 intentHash) {
        if (intent.requestId == bytes32(0) || intent.evidenceHash == bytes32(0)) revert InvalidRequest();
        if (requestUsed[intent.requestId]) revert RequestAlreadyUsed(intent.requestId);
        intentHash = hashIntent(intent);
        approvals[intentHash] = IssueApproval(msg.sender, uint64(block.timestamp));
        emit IssueApproved(intentHash, intent.requestId, msg.sender);
    }

    function revokeApproval(bytes32 intentHash) external onlyRole(APPROVER_ROLE) {
        if (approvals[intentHash].approver == address(0)) revert NotApproved(intentHash);
        delete approvals[intentHash];
        emit IssueApprovalRevoked(intentHash, msg.sender);
    }

    /// @notice Key two: the operator executes an approved issue. The fee and the token move
    ///         in one transaction, so neither happens without the other.
    /// @dev The recipient must first allow this contract to take FEE of the settlement token.
    function issue(IssueIntent calldata intent)
        external
        onlyRole(OPERATOR_ROLE)
        whenNotPaused
        nonReentrant
        returns (uint256 tokenId)
    {
        if (requestUsed[intent.requestId]) revert RequestAlreadyUsed(intent.requestId);
        _checkAuthorisation(intent.authorisationHash);
        if (!eligible[intent.recipient]) revert NotEligible(intent.recipient);
        if (intent.fee != FEE) revert WrongFee(intent.fee, FEE);
        bytes32 intentHash = hashIntent(intent);
        _checkApproval(intentHash);

        requestUsed[intent.requestId] = true;
        delete approvals[intentHash];
        tokenId = ++lastTokenId;
        ++outstanding;
        ++issuedCount;
        Licence storage l = licences[tokenId];
        l.state = State.Issued;
        l.issuedAt = uint64(block.timestamp);
        l.authorisationHash = intent.authorisationHash;

        // _mint, not _safeMint: no callback into the recipient during issue.
        _mint(intent.recipient, tokenId);
        emit LicenceIssued(tokenId, intent.requestId, intent.recipient, intentHash, FEE);
        settlementToken.safeTransferFrom(intent.recipient, address(this), FEE);
    }

    function _checkAuthorisation(bytes32 documentHash) private view {
        if (documentHash == bytes32(0) || documentHash != currentAuthorisation) revert AuthorisationNotCurrent();
        Authorisation storage a = authorisations[documentHash];
        if (a.withdrawn) revert AuthorisationIsWithdrawn();
        if (block.timestamp > a.documentDate + MAX_ATTESTATION_AGE) revert AttestationStale(a.documentDate);
        // A licence activated on the last permitted day must still end within the authorisation.
        uint256 required = block.timestamp + ACTIVATION_WINDOW + LICENCE_TERM;
        if (a.validUntil < required) revert AuthorisationTooShort(a.validUntil, required);
        if (outstanding >= a.quota) revert QuotaExceeded(a.quota);
    }

    function _checkApproval(bytes32 intentHash) private view {
        IssueApproval storage p = approvals[intentHash];
        if (p.approver == address(0) || !hasRole(APPROVER_ROLE, p.approver)) revert NotApproved(intentHash);
        if (p.approver == msg.sender) revert ApproverCannotExecute();
        if (block.timestamp > p.approvedAt + APPROVAL_VALIDITY) revert ApprovalExpired(p.approvedAt);
    }

    // -------------------------------------------------------- Holder actions

    /// @notice Exercise the licence: bind it to one exhibition, start the term, release the fee.
    function activate(uint256 tokenId, bytes32 exhibitionId) external whenNotPaused nonReentrant {
        Licence storage l = _heldIssuedLicence(tokenId);
        if (!eligible[msg.sender]) revert NotEligible(msg.sender);
        if (exhibitionId == bytes32(0)) revert ExhibitionRequired();
        _checkUsable(l);

        l.state = State.Active;
        l.activatedAt = uint64(block.timestamp);
        l.expiresAt = uint64(block.timestamp + LICENCE_TERM);
        l.exhibitionId = exhibitionId;
        --issuedCount;
        emit LicenceActivated(tokenId, msg.sender, exhibitionId, l.expiresAt);

        settlementToken.safeTransfer(licensorPayout, MAIN_SHARE);
        settlementToken.safeTransfer(issuerPayout, ISSUER_SHARE);
    }

    /// @notice Leave before activation: 48 tGBP normally, 60 tGBP if the authorisation was withdrawn.
    /// @dev Works while paused, after the activation window, and for holders later removed from
    ///      the eligible list, so nobody can lock a holder's refund.
    function redeem(uint256 tokenId) external nonReentrant {
        Licence storage l = _heldIssuedLicence(tokenId);
        bool withdrawn = authorisations[l.authorisationHash].withdrawn;
        uint256 refund = withdrawn ? FEE : MAIN_SHARE;

        l.state = withdrawn ? State.Refunded : State.Redeemed;
        --issuedCount;
        --outstanding;
        _burn(tokenId);
        emit LicenceRedeemed(tokenId, msg.sender, refund, withdrawn);

        settlementToken.safeTransfer(msg.sender, refund);
        if (!withdrawn) settlementToken.safeTransfer(issuerPayout, ISSUER_SHARE);
    }

    /// @notice Anyone may close an expired licence, which frees its quota place.
    function close(uint256 tokenId) external {
        Licence storage l = licences[tokenId];
        if (l.state != State.Active) revert WrongState(l.state);
        if (block.timestamp < l.expiresAt) revert NotExpired(l.expiresAt);
        l.state = State.Closed;
        --outstanding;
        _burn(tokenId);
        emit LicenceClosed(tokenId);
    }

    // ---------------------------------------------------- Transfer restriction

    /// @dev Every ERC-721 movement passes through here. Mint and burn are controlled above.
    function _update(address to, uint256 tokenId, address auth) internal override returns (address from) {
        from = super._update(to, tokenId, auth);
        if (from != address(0) && to != address(0)) {
            _requireNotPaused();
            Licence storage l = licences[tokenId];
            if (l.state != State.Issued) revert WrongState(l.state);
            if (!eligible[to]) revert NotEligible(to);
            _checkUsable(l);
        }
    }

    function _heldIssuedLicence(uint256 tokenId) private view returns (Licence storage l) {
        l = licences[tokenId];
        if (l.state != State.Issued) revert WrongState(l.state);
        if (ownerOf(tokenId) != msg.sender) revert NotHolder();
    }

    /// @dev An unusable licence can only be redeemed; it cannot be sold on or activated.
    function _checkUsable(Licence storage l) private view {
        if (authorisations[l.authorisationHash].withdrawn) revert AuthorisationIsWithdrawn();
        uint256 deadline = l.issuedAt + ACTIVATION_WINDOW;
        if (block.timestamp > deadline) revert ActivationWindowClosed(deadline);
    }

    // ---------------------------------------------------------------- Views

    /// @notice Fees owed to unactivated licences. Must never exceed the contract's tGBP balance.
    function escrowRequired() external view returns (uint256) {
        return issuedCount * FEE;
    }

    /// @notice True only while the licence permits display at its registered exhibition.
    function isInForce(uint256 tokenId) public view returns (bool) {
        Licence storage l = licences[tokenId];
        return l.state == State.Active && block.timestamp < l.expiresAt;
    }

    /// @notice Original certificate, generated on-chain. It contains no character artwork.
    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        string memory status = _status(tokenId);
        string memory expiry = licences[tokenId].expiresAt == 0 ? "Set on activation" : _date(licences[tokenId].expiresAt);
        string memory json = string.concat(
            '{"name":"',
            name(),
            " #",
            tokenId.toString(),
            '","description":"Academic prototype. Simulated authorisation, not licensed or endorsed by any rights holder. No copyright is transferred.","image":"data:image/svg+xml;base64,',
            Base64.encode(bytes(_certificate(tokenId, status, expiry))),
            '","attributes":[{"trait_type":"Status","value":"',
            status,
            '"},{"trait_type":"Expires","value":"',
            expiry,
            '"}]}'
        );
        return string.concat("data:application/json;base64,", Base64.encode(bytes(json)));
    }

    function _certificate(uint256 tokenId, string memory status, string memory expiry)
        private
        view
        returns (string memory)
    {
        return string.concat(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 400" font-family="serif" text-anchor="middle"><rect width="600" height="400" fill="#fbf7ee"/><rect x="16" y="16" width="568" height="368" fill="none" stroke="#a67c2e" stroke-width="3"/><path d="M40 330C180 250 420 410 560 330" fill="none" stroke="#a67c2e"/><g fill="#2b2416"><text x="300" y="90" font-size="24">',
            name(),
            '</text><text x="300" y="150" font-size="34">No. ',
            tokenId.toString(),
            '</text><text x="300" y="205" font-size="20">Status: ',
            status,
            '</text><text x="300" y="240" font-size="20">Expires: ',
            expiry,
            '</text><text x="300" y="290" font-size="14">Academic prototype. Simulated authorisation.</text></g></svg>'
        );
    }

    function _status(uint256 tokenId) private view returns (string memory) {
        Licence storage l = licences[tokenId];
        if (l.state == State.Active) return isInForce(tokenId) ? "Active" : "Expired";
        if (authorisations[l.authorisationHash].withdrawn) return "Refund available";
        return block.timestamp > l.issuedAt + ACTIVATION_WINDOW ? "Activation window closed" : "Issued";
    }

    /// @dev Unix time to YYYY-MM-DD (UTC), using the standard civil-from-days algorithm.
    function _date(uint256 timestamp) private pure returns (string memory) {
        uint256 z = timestamp / 1 days + 719468;
        uint256 era = z / 146097;
        uint256 doe = z - era * 146097;
        uint256 yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
        uint256 doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
        uint256 mp = (5 * doy + 2) / 153;
        uint256 d = doy - (153 * mp + 2) / 5 + 1;
        uint256 m = mp < 10 ? mp + 3 : mp - 9;
        uint256 y = yoe + era * 400 + (m <= 2 ? 1 : 0);
        return string.concat(
            y.toString(), m < 10 ? "-0" : "-", m.toString(), d < 10 ? "-0" : "-", d.toString()
        );
    }

    function supportsInterface(bytes4 id) public view override(ERC721, AccessControl) returns (bool) {
        return super.supportsInterface(id);
    }
}
