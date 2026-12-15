// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IVaultOwner {
    function owner() external view returns (address);
}

/// Human-readable names for buyer agents on Base. A handle (e.g. "acme-buyer") points at one BuyerVault. Only the
/// vault's owner (the human sponsor) can register, renew or revoke it. `expiresAt` is the agent's credit line: after
/// it, the handle still resolves but `isActive` is false, and investors should stop funding.
/// The agent's limits live in its BuyerVault and its payment history in InvoiceMarket events; this contract only names.
contract AgentRegistry {
    error InvalidHandle();
    error HandleTaken();
    error VaultAlreadyNamed();
    error NotSponsor();
    error UnknownHandle();
    error ExpiryInPast();
    error ZeroAddress();

    struct Agent {
        address vault;
        address sponsor;
        uint64 expiresAt;
    }

    event AgentRegistered(string handle, address indexed vault, address indexed sponsor, uint64 expiresAt);
    event AgentRenewed(string handle, address indexed vault, uint64 expiresAt);
    event AgentRevoked(string handle, address indexed vault);

    mapping(bytes32 => Agent) private agents;
    mapping(address => string) private handles;

    function register(string calldata handle, address vault, uint64 expiresAt) external {
        if (vault == address(0)) revert ZeroAddress();
        if (!isValidHandle(handle)) revert InvalidHandle();
        if (expiresAt <= block.timestamp) revert ExpiryInPast();
        if (IVaultOwner(vault).owner() != msg.sender) revert NotSponsor();

        bytes32 key = keccak256(bytes(handle));
        if (agents[key].vault != address(0)) revert HandleTaken();
        if (bytes(handles[vault]).length != 0) revert VaultAlreadyNamed();

        agents[key] = Agent({vault: vault, sponsor: msg.sender, expiresAt: expiresAt});
        handles[vault] = handle;
        emit AgentRegistered(handle, vault, msg.sender, expiresAt);
    }

    function renew(string calldata handle, uint64 expiresAt) external {
        Agent storage a = _sponsored(handle);
        if (expiresAt <= block.timestamp) revert ExpiryInPast();
        a.expiresAt = expiresAt;
        emit AgentRenewed(handle, a.vault, expiresAt);
    }

    function revoke(string calldata handle) external {
        Agent storage a = _sponsored(handle);
        address vault = a.vault;
        delete handles[vault];
        delete agents[keccak256(bytes(handle))];
        emit AgentRevoked(handle, vault);
    }

    function resolve(string calldata handle) external view returns (Agent memory) {
        return agents[keccak256(bytes(handle))];
    }

    function handleOf(address vault) external view returns (string memory) {
        return handles[vault];
    }

    function isActive(string calldata handle) external view returns (bool) {
        Agent memory a = agents[keccak256(bytes(handle))];
        return a.vault != address(0) && block.timestamp < a.expiresAt;
    }

    /// 3 to 32 characters of a-z, 0-9 and "-", not starting or ending with "-".
    function isValidHandle(string calldata handle) public pure returns (bool) {
        bytes calldata b = bytes(handle);
        if (b.length < 3 || b.length > 32) return false;
        if (b[0] == "-" || b[b.length - 1] == "-") return false;
        for (uint256 i = 0; i < b.length; i++) {
            bytes1 c = b[i];
            bool ok = (c >= "a" && c <= "z") || (c >= "0" && c <= "9") || c == "-";
            if (!ok) return false;
        }
        return true;
    }

    function _sponsored(string calldata handle) private view returns (Agent storage a) {
        a = agents[keccak256(bytes(handle))];
        if (a.vault == address(0)) revert UnknownHandle();
        if (a.sponsor != msg.sender) revert NotSponsor();
    }
}
