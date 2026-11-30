/**
 * Auction House — live-mode integration point (STUB, not connected).
 *
 * This file is where the live Esmeralda path plugs in. Every function
 * currently reports "not connected" and performs no transaction — the UI
 * shows that honestly instead of faking a connection.
 *
 * To wire live mode up:
 *  1. Detect Sapient (`window.tari`) or load the community `ootle-sdk-ts`
 *     package. Sapient is a desktop Chrome extension; there is no phone
 *     wallet for Ootle yet.
 *  2. Connect to the Esmeralda indexer and read each auction component's
 *     state (highest bid, deadline epoch, settled flag) plus its events.
 *     Esmeralda indexer: http://217.182.93.35:50124 (see the Ootle docs).
 *  3. Map template calls to transactions built with `ootle-rs`:
 *       new(...)    -> CallFunction on the published template, depositing
 *                      the item bucket and setting reserve + deadline epoch.
 *       bid(...)    -> CallMethod with a tTARI bucket; the bidder's payout
 *                      component is their account.
 *       settle()    -> CallMethod after the deadline epoch.
 *       cancel()    -> CallMethod, seller only, before any bid.
 *  4. Amounts: the template uses `Amount` in micro units (1 tTARI =
 *     1,000,000 units). Convert between the whole-tTARI numbers this UI
 *     shows and micro units at this boundary — nowhere else.
 *  5. Deadlines: the template takes a deadline *epoch*, not a timestamp.
 *     Read the current epoch from the indexer and convert the chosen
 *     duration (hours) into an epoch offset before calling `new`.
 *  6. Only when `isConnected()` returns true may the app swap its data
 *     source from `AuctionDemo` to this module. Until then, demo mode is
 *     the only working mode.
 */
(function (global) {
  'use strict';

  var NOT_CONNECTED =
    'Live mode is not connected. This app is running in demo mode on a simulated marketplace.';

  function notConnected() {
    return { ok: false, error: NOT_CONNECTED };
  }

  var Live = {
    provider: 'none', // 'sapient' | 'ootle-sdk-ts' | 'none'
    indexerUrl: null,
    templateAddress: null,

    isConnected: function () {
      return false;
    },

    // Detect a live provider without connecting. Returns { ok, provider }.
    detect: function () {
      if (typeof window !== 'undefined' && window.tari) {
        return { ok: true, provider: 'sapient' };
      }
      return { ok: false, provider: 'none', error: NOT_CONNECTED };
    },

    connect: function () {
      return Promise.resolve(notConnected());
    },

    listAuctions: function () {
      return Promise.resolve(notConnected());
    },

    getAuction: function (/* componentAddress */) {
      return Promise.resolve(notConnected());
    },

    createListing: function (/* fields */) {
      return Promise.resolve(notConnected());
    },

    placeBid: function (/* componentAddress, amountMicro */) {
      return Promise.resolve(notConnected());
    },

    settle: function (/* componentAddress */) {
      return Promise.resolve(notConnected());
    },

    cancel: function (/* componentAddress */) {
      return Promise.resolve(notConnected());
    },

    // Whole tTARI <-> micro units. The only place this conversion lives.
    toMicro: function (wholeTari) {
      return Math.round(wholeTari * 1000000);
    },

    fromMicro: function (micro) {
      return micro / 1000000;
    },
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Live;
  }
  global.AuctionLive = Live;
})(typeof window !== 'undefined' ? window : globalThis);
