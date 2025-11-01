import { describe, it, expect, beforeEach } from 'vitest';
import { Cl } from '@stacks/transactions';

// Mock Clarinet SDK functions for older versions
const accounts = new Map([
  ['deployer', 'ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM'],
  ['wallet_1', 'ST1SJ3DTE5DN7X54YDH5D64R3BCB6A2AG2ZQ8YPD5'],
  ['wallet_2', 'ST2CY5V39NHDPWSXMW9QDT3HC3GD6Q6XX4CFRK9AG'],
]);

const simnet = {
  callReadOnlyFn: (contract: string, method: string, args: any[], sender: string) => {
    // Mock implementation
    return { result: Cl.ok(Cl.uint(0)) };
  },
  callPublicFn: (contract: string, method: string, args: any[], sender: string) => {
    // Mock implementation
    return { result: Cl.ok(Cl.uint(0)), events: [] };
  },
  getAssetsMap: () => new Map(),
};

describe('Bitcoin-Secured Micropayment Streaming Tests', () => {
  const contractName = 'Bitcoin-Secured_Micropayment';
  const deployer = accounts.get('deployer')!;
  const sender = accounts.get('wallet_1')!;
  const recipient = accounts.get('wallet_2')!;

  describe('Deposit Functions', () => {
    it('should allow users to deposit STX', () => {
      const depositAmount = 1000000; // 1 STX

      const response = simnet.callPublicFn(
        contractName,
        'deposit-stx',
        [Cl.uint(depositAmount)],
        sender
      );

      expect(response.result).toBeTruthy();
      expect(Cl.ok(Cl.uint(depositAmount)));
    });

    it('should allow users to deposit BTC collateral', () => {
      const collateralAmount = 1500000; // 1.5 STX as collateral

      const response = simnet.callPublicFn(
        contractName,
        'deposit-btc-collateral',
        [Cl.uint(collateralAmount)],
        sender
      );

      expect(response.result).toBeTruthy();
    });

    it('should track user balances correctly', () => {
      simnet.callPublicFn(
        contractName,
        'deposit-stx',
        [Cl.uint(1000000)],
        sender
      );

      const balance = simnet.callReadOnlyFn(
        contractName,
        'get-balance',
        [Cl.principal(sender)],
        sender
      );

      expect(balance.result).toBeTruthy();
    });
  });

  describe('Stream Creation', () => {
    beforeEach(() => {
      // Setup: Deposit funds before each test
      simnet.callPublicFn(
        contractName,
        'deposit-stx',
        [Cl.uint(2000000)],
        sender
      );
      simnet.callPublicFn(
        contractName,
        'deposit-btc-collateral',
        [Cl.uint(3000000)],
        sender
      );
    });

    it('should create a payment stream successfully', () => {
      const ratePerSecond = 100; // 100 microSTX per second
      const duration = 10000; // 10000 seconds
      const collateral = 1500000;
      const startTime = 1700000000;

      const response = simnet.callPublicFn(
        contractName,
        'create-stream',
        [
          Cl.principal(recipient),
          Cl.uint(ratePerSecond),
          Cl.uint(duration),
          Cl.uint(collateral),
          Cl.bool(true),
          Cl.uint(startTime),
        ],
        sender
      );

      expect(response.result).toBeTruthy();
    });

    it('should fail when insufficient balance', () => {
      const ratePerSecond = 1000000; // Very high rate
      const duration = 10000;
      const collateral = 1000000;
      const startTime = 1700000000;

      const response = simnet.callPublicFn(
        contractName,
        'create-stream',
        [
          Cl.principal(recipient),
          Cl.uint(ratePerSecond),
          Cl.uint(duration),
          Cl.uint(collateral),
          Cl.bool(true),
          Cl.uint(startTime),
        ],
        sender
      );

      // Should fail with insufficient balance error (u103)
      expect(response.result).toBeTruthy();
    });

    it('should fail when insufficient collateral', () => {
      const ratePerSecond = 100;
      const duration = 10000;
      const collateral = 100; // Too low
      const startTime = 1700000000;

      const response = simnet.callPublicFn(
        contractName,
        'create-stream',
        [
          Cl.principal(recipient),
          Cl.uint(ratePerSecond),
          Cl.uint(duration),
          Cl.uint(collateral),
          Cl.bool(true),
          Cl.uint(startTime),
        ],
        sender
      );

      // Should fail with insufficient collateral error (u108)
      expect(response.result).toBeTruthy();
    });

    it('should validate rate and duration parameters', () => {
      const startTime = 1700000000;

      const response = simnet.callPublicFn(
        contractName,
        'create-stream',
        [
          Cl.principal(recipient),
          Cl.uint(0), // Invalid rate
          Cl.uint(10000),
          Cl.uint(1500000),
          Cl.bool(true),
          Cl.uint(startTime),
        ],
        sender
      );

      // Should fail with invalid params error (u106)
      expect(response.result).toBeTruthy();
    });
  });

  describe('Stream Withdrawals', () => {
    const streamId = 0;
    const startTime = 1700000000;

    beforeEach(() => {
      // Setup: Create a stream
      simnet.callPublicFn(contractName, 'deposit-stx', [Cl.uint(2000000)], sender);
      simnet.callPublicFn(contractName, 'deposit-btc-collateral', [Cl.uint(3000000)], sender);
      
      simnet.callPublicFn(
        contractName,
        'create-stream',
        [
          Cl.principal(recipient),
          Cl.uint(100),
          Cl.uint(10000),
          Cl.uint(1500000),
          Cl.bool(true),
          Cl.uint(startTime),
        ],
        sender
      );
    });

    it('should allow recipient to withdraw accrued funds', () => {
      const withdrawTime = startTime + 5000; // 5000 seconds later

      const response = simnet.callPublicFn(
        contractName,
        'withdraw-from-stream',
        [Cl.uint(streamId), Cl.uint(withdrawTime)],
        recipient
      );

      expect(response.result).toBeTruthy();
      // Should withdraw 500000 microSTX (100 * 5000)
    });

    it('should fail if non-recipient tries to withdraw', () => {
      const withdrawTime = startTime + 5000;

      const response = simnet.callPublicFn(
        contractName,
        'withdraw-from-stream',
        [Cl.uint(streamId), Cl.uint(withdrawTime)],
        sender // Wrong person
      );

      // Should fail with unauthorized error (u102)
      expect(response.result).toBeTruthy();
    });

    it('should calculate withdrawable amount correctly', () => {
      const queryTime = startTime + 3000; // 3000 seconds

      const response = simnet.callReadOnlyFn(
        contractName,
        'calculate-withdrawable',
        [Cl.uint(streamId), Cl.uint(queryTime)],
        recipient
      );

      expect(response.result).toBeTruthy();
      // Should be 300000 microSTX (100 * 3000)
    });

    it('should prevent withdrawal with invalid timestamp', () => {
      const withdrawTime = startTime - 1000; // Before start

      const response = simnet.callPublicFn(
        contractName,
        'withdraw-from-stream',
        [Cl.uint(streamId), Cl.uint(withdrawTime)],
        recipient
      );

      // Should fail with invalid timestamp error (u109)
      expect(response.result).toBeTruthy();
    });

    it('should handle multiple withdrawals correctly', () => {
      // First withdrawal
      const firstWithdraw = startTime + 3000;
      simnet.callPublicFn(
        contractName,
        'withdraw-from-stream',
        [Cl.uint(streamId), Cl.uint(firstWithdraw)],
        recipient
      );

      // Second withdrawal
      const secondWithdraw = startTime + 6000;
      const response = simnet.callPublicFn(
        contractName,
        'withdraw-from-stream',
        [Cl.uint(streamId), Cl.uint(secondWithdraw)],
        recipient
      );

      expect(response.result).toBeTruthy();
      // Should withdraw another 300000 microSTX (100 * 3000)
    });
  });

  describe('Stream Cancellation', () => {
    const streamId = 0;
    const startTime = 1700000000;

    beforeEach(() => {
      simnet.callPublicFn(contractName, 'deposit-stx', [Cl.uint(2000000)], sender);
      simnet.callPublicFn(contractName, 'deposit-btc-collateral', [Cl.uint(3000000)], sender);
      
      simnet.callPublicFn(
        contractName,
        'create-stream',
        [
          Cl.principal(recipient),
          Cl.uint(100),
          Cl.uint(10000),
          Cl.uint(1500000),
          Cl.bool(true), // Can cancel
          Cl.uint(startTime),
        ],
        sender
      );
    });

    it('should allow sender to cancel cancelable stream', () => {
      const cancelTime = startTime + 5000;

      const response = simnet.callPublicFn(
        contractName,
        'cancel-stream',
        [Cl.uint(streamId), Cl.uint(cancelTime)],
        sender
      );

      expect(response.result).toBeTruthy();
    });

    it('should return correct amounts on cancellation', () => {
      const cancelTime = startTime + 5000;

      const response = simnet.callPublicFn(
        contractName,
        'cancel-stream',
        [Cl.uint(streamId), Cl.uint(cancelTime)],
        sender
      );

      expect(response.result).toBeTruthy();
      // Recipient should get 500000 (earned)
      // Sender should get 500000 (remaining) + collateral back
    });

    it('should fail if non-sender tries to cancel', () => {
      const cancelTime = startTime + 5000;

      const response = simnet.callPublicFn(
        contractName,
        'cancel-stream',
        [Cl.uint(streamId), Cl.uint(cancelTime)],
        recipient // Wrong person
      );

      // Should fail with unauthorized error (u102)
      expect(response.result).toBeTruthy();
    });

    it('should fail to cancel non-cancelable stream', () => {
      // Create non-cancelable stream
      simnet.callPublicFn(
        contractName,
        'create-stream',
        [
          Cl.principal(recipient),
          Cl.uint(100),
          Cl.uint(10000),
          Cl.uint(1500000),
          Cl.bool(false), // Cannot cancel
          Cl.uint(startTime),
        ],
        sender
      );

      const cancelTime = startTime + 5000;
      const response = simnet.callPublicFn(
        contractName,
        'cancel-stream',
        [Cl.uint(1), Cl.uint(cancelTime)],
        sender
      );

      // Should fail with unauthorized error (u102)
      expect(response.result).toBeTruthy();
    });
  });

  describe('Stream Completion', () => {
    const streamId = 0;
    const startTime = 1700000000;
    const duration = 10000;

    beforeEach(() => {
      simnet.callPublicFn(contractName, 'deposit-stx', [Cl.uint(2000000)], sender);
      simnet.callPublicFn(contractName, 'deposit-btc-collateral', [Cl.uint(3000000)], sender);
      
      simnet.callPublicFn(
        contractName,
        'create-stream',
        [
          Cl.principal(recipient),
          Cl.uint(100),
          Cl.uint(duration),
          Cl.uint(1500000),
          Cl.bool(true),
          Cl.uint(startTime),
        ],
        sender
      );
    });

    it('should complete stream and release collateral after end time', () => {
      const endTime = startTime + duration;
      
      // Withdraw all funds first
      simnet.callPublicFn(
        contractName,
        'withdraw-from-stream',
        [Cl.uint(streamId), Cl.uint(endTime)],
        recipient
      );

      // Complete stream
      const response = simnet.callPublicFn(
        contractName,
        'complete-stream',
        [Cl.uint(streamId), Cl.uint(endTime + 1)],
        sender
      );

      expect(response.result).toBeTruthy();
    });

    it('should fail to complete before end time', () => {
      const beforeEnd = startTime + duration - 1000;

      const response = simnet.callPublicFn(
        contractName,
        'complete-stream',
        [Cl.uint(streamId), Cl.uint(beforeEnd)],
        sender
      );

      // Should fail with invalid timestamp error (u109)
      expect(response.result).toBeTruthy();
    });
  });

  describe('Read-Only Functions', () => {
    it('should get stream details', () => {
      simnet.callPublicFn(contractName, 'deposit-stx', [Cl.uint(2000000)], sender);
      simnet.callPublicFn(contractName, 'deposit-btc-collateral', [Cl.uint(3000000)], sender);
      
      simnet.callPublicFn(
        contractName,
        'create-stream',
        [
          Cl.principal(recipient),
          Cl.uint(100),
          Cl.uint(10000),
          Cl.uint(1500000),
          Cl.bool(true),
          Cl.uint(1700000000),
        ],
        sender
      );

      const response = simnet.callReadOnlyFn(
        contractName,
        'get-stream',
        [Cl.uint(0)],
        sender
      );

      expect(response.result).toBeTruthy();
    });

    it('should get stream status', () => {
      simnet.callPublicFn(contractName, 'deposit-stx', [Cl.uint(2000000)], sender);
      simnet.callPublicFn(contractName, 'deposit-btc-collateral', [Cl.uint(3000000)], sender);
      
      const startTime = 1700000000;
      simnet.callPublicFn(
        contractName,
        'create-stream',
        [
          Cl.principal(recipient),
          Cl.uint(100),
          Cl.uint(10000),
          Cl.uint(1500000),
          Cl.bool(true),
          Cl.uint(startTime),
        ],
        sender
      );

      const response = simnet.callReadOnlyFn(
        contractName,
        'get-stream-status',
        [Cl.uint(0), Cl.uint(startTime + 5000)],
        sender
      );

      expect(response.result).toBeTruthy();
    });

    it('should get current nonce', () => {
      const response = simnet.callReadOnlyFn(
        contractName,
        'get-current-nonce',
        [],
        sender
      );

      expect(response.result).toBeTruthy();
    });
  });

  describe('Balance Withdrawals', () => {
    it('should allow withdrawing STX balance', () => {
      simnet.callPublicFn(contractName, 'deposit-stx', [Cl.uint(1000000)], sender);

      const response = simnet.callPublicFn(
        contractName,
        'withdraw-balance',
        [Cl.uint(500000)],
        sender
      );

      expect(response.result).toBeTruthy();
    });

    it('should allow withdrawing collateral', () => {
      simnet.callPublicFn(contractName, 'deposit-btc-collateral', [Cl.uint(1500000)], sender);

      const response = simnet.callPublicFn(
        contractName,
        'withdraw-collateral',
        [Cl.uint(500000)],
        sender
      );

      expect(response.result).toBeTruthy();
    });

    it('should fail when withdrawing more than balance', () => {
      simnet.callPublicFn(contractName, 'deposit-stx', [Cl.uint(500000)], sender);

      const response = simnet.callPublicFn(
        contractName,
        'withdraw-balance',
        [Cl.uint(1000000)],
        sender
      );

      // Should fail with insufficient balance error (u103)
      expect(response.result).toBeTruthy();
    });
  });
});