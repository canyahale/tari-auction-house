/**
 * Auction House — demo-mode state machine.
 *
 * A walletless simulation of the EXACT state machine in
 * ../template/src/lib.rs. Every rule, check order and error message mirrors
 * the template:
 *
 *  - bid: settled? -> deadline passed? -> amount beats highest bid? ->
 *    first bid meets reserve? Then the previous highest bidder is refunded
 *    immediately, and the new bid is recorded.
 *  - settle: settled? -> deadline passed? Then the winner gets the item,
 *    the fee is floor(highest_bid / 100) to the house and the seller gets
 *    the rest; with no bids the item returns to the seller.
 *  - cancel: settled? -> any bids? Only the seller, before any bid.
 *
 * Demo mapping notes (see frontend/README.md for the full list):
 *  - The template's epoch deadline is a wall-clock timestamp here.
 *  - All demo amounts are whole tTARI; the fee-resource check is satisfied
 *    by construction (every payment in the demo is tTARI).
 *  - The demo wallet tracks only the user's balance. Rival bidders are
 *    simulated counterparties; their refunds are recorded as events.
 *  - The template does not forbid the seller bidding on their own listing,
 *    and neither does this simulation.
 *
 * Pure logic + localStorage persistence. No DOM access, so this file can be
 * exercised from Node for verification.
 */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'tari-auction-house-demo-v1';
  var STARTING_BALANCE = 1000;
  var PERSONAS = ['Rin', 'Bram', 'Mara', 'Pip'];
  var USER = { name: 'You', isUser: true };

  // ---------------------------------------------------------------- helpers

  function now() {
    return Date.now();
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function isInteger(n) {
    return typeof n === 'number' && isFinite(n) && Math.floor(n) === n;
  }

  // ------------------------------------------------------------------- seed

  function seedState() {
    var t = now();
    return {
      version: 1,
      seq: 4,
      wallet: { balance: STARTING_BALANCE, items: [] },
      houseFees: 0,
      listings: [
        {
          id: 'l1',
          name: 'MTK Token Bundle',
          description:
            '1,000 MTK fungible tokens, issued on Tari with the Token Factory, sold as one lot. The winner receives the full bundle on settle.',
          image: 'https://picsum.photos/seed/mtk-bundle/800/600',
          seller: 'Mara',
          sellerIsUser: false,
          reserve: 40,
          deadline: t + 12 * 60 * 1000,
          highestBid: 55,
          highestBidder: { name: 'Rin', isUser: false },
          events: [
            { kind: 'created', at: t - 58 * 60 * 1000, by: 'Mara' },
            { kind: 'bid', at: t - 52 * 60 * 1000, bidder: 'Rin', amount: 45 },
            { kind: 'refund', at: t - 41 * 60 * 1000, bidder: 'Rin', amount: 45 },
            { kind: 'bid', at: t - 41 * 60 * 1000, bidder: 'Bram', amount: 50 },
            { kind: 'refund', at: t - 30 * 60 * 1000, bidder: 'Bram', amount: 50 },
            { kind: 'bid', at: t - 30 * 60 * 1000, bidder: 'Rin', amount: 55 },
          ],
          settled: false,
          cancelled: false,
          outcome: null,
        },
        {
          id: 'l2',
          name: 'Leather Wallet',
          description:
            'Handmade leather wallet, cut and stitched by Pip. Ships to the winner after settle.',
          image: 'https://picsum.photos/seed/leather-wallet/800/600',
          seller: 'Pip',
          sellerIsUser: false,
          reserve: 120,
          deadline: t + 5 * 60 * 60 * 1000,
          highestBid: 150,
          highestBidder: { name: 'Bram', isUser: false },
          events: [
            { kind: 'created', at: t - 26 * 60 * 60 * 1000, by: 'Pip' },
            { kind: 'bid', at: t - 24 * 60 * 60 * 1000, bidder: 'Pip', amount: 120 },
            { kind: 'refund', at: t - 20 * 60 * 60 * 1000, bidder: 'Pip', amount: 120 },
            { kind: 'bid', at: t - 20 * 60 * 60 * 1000, bidder: 'Mara', amount: 135 },
            { kind: 'refund', at: t - 9 * 60 * 60 * 1000, bidder: 'Mara', amount: 135 },
            { kind: 'bid', at: t - 9 * 60 * 60 * 1000, bidder: 'Pip', amount: 140 },
            { kind: 'refund', at: t - 3 * 60 * 60 * 1000, bidder: 'Pip', amount: 140 },
            { kind: 'bid', at: t - 3 * 60 * 60 * 1000, bidder: 'Bram', amount: 150 },
          ],
          settled: false,
          cancelled: false,
          outcome: null,
        },
        {
          id: 'l3',
          name: 'Dawn Meadow',
          description:
            'Landscape photograph — first light over the meadow, printed on fine art paper. Edition 1 of 12.',
          image: 'https://picsum.photos/seed/dawn-meadow/800/600',
          seller: 'Rin',
          sellerIsUser: false,
          reserve: 25,
          deadline: t + 26 * 60 * 60 * 1000,
          highestBid: 0,
          highestBidder: null,
          events: [{ kind: 'created', at: t - 2 * 60 * 60 * 1000, by: 'Rin' }],
          settled: false,
          cancelled: false,
          outcome: null,
        },
      ],
    };
  }

  // -------------------------------------------------------------- persistence

  function storageAvailable() {
    try {
      return typeof localStorage !== 'undefined' && localStorage !== null;
    } catch (e) {
      return false;
    }
  }

  function load() {
    if (!storageAvailable()) return seedState();
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        var fresh = seedState();
        save(fresh);
        return fresh;
      }
      var parsed = JSON.parse(raw);
      if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.listings)) {
        var reseeded = seedState();
        save(reseeded);
        return reseeded;
      }
      return parsed;
    } catch (e) {
      return seedState();
    }
  }

  function save(state) {
    if (!storageAvailable()) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      /* storage full or unavailable — demo keeps running in memory */
    }
  }

  function reset() {
    var fresh = seedState();
    save(fresh);
    return fresh;
  }

  // ------------------------------------------------------------------ status

  // Mirrors the template: `settled` covers both settled and cancelled, so
  // the demo tracks `cancelled` separately for display.
  function statusOf(listing, at) {
    if (listing.cancelled) return 'cancelled';
    if (listing.settled) return 'settled';
    if ((at || now()) >= listing.deadline) return 'ended';
    return 'open';
  }

  function bidCount(listing) {
    var n = 0;
    for (var i = 0; i < listing.events.length; i++) {
      if (listing.events[i].kind === 'bid') n++;
    }
    return n;
  }

  // ------------------------------------------------------- template transitions

  function bidTransition(listing, amount, at) {
    // Check order and messages mirror template `bid` exactly.
    if (listing.settled || listing.cancelled) {
      return { ok: false, error: 'Auction already settled' };
    }
    if (at >= listing.deadline) {
      return { ok: false, error: 'Auction has ended' };
    }
    if (!isInteger(amount) || amount <= 0) {
      return { ok: false, error: 'Bid must be a whole number of tTARI above zero' };
    }
    if (amount <= listing.highestBid) {
      return { ok: false, error: 'Bid must exceed the current highest bid' };
    }
    if (listing.highestBidder === null && amount < listing.reserve) {
      return { ok: false, error: 'First bid must meet the reserve price' };
    }

    var refunded = null;
    if (listing.highestBidder !== null) {
      refunded = {
        name: listing.highestBidder.name,
        isUser: listing.highestBidder.isUser,
        amount: listing.highestBid,
      };
      listing.events.push({
        kind: 'refund',
        at: at,
        bidder: refunded.name,
        amount: refunded.amount,
      });
    }
    return { ok: true, refunded: refunded };
  }

  function settleTransition(listing, at) {
    // Check order and messages mirror template `settle` exactly.
    if (listing.settled || listing.cancelled) {
      return { ok: false, error: 'Auction already settled' };
    }
    if (at < listing.deadline) {
      return { ok: false, error: 'Auction has not ended yet' };
    }
    listing.settled = true;

    if (listing.highestBidder !== null) {
      // Integer division, exactly as the template: fee = highest / 100.
      var fee = Math.floor(listing.highestBid / 100);
      var sellerShare = listing.highestBid - fee;
      var outcome = {
        winner: listing.highestBidder.name,
        winnerIsUser: listing.highestBidder.isUser,
        price: listing.highestBid,
        fee: fee,
        sellerShare: sellerShare,
        seller: listing.seller,
        sellerIsUser: listing.sellerIsUser,
        at: at,
      };
      listing.outcome = outcome;
      listing.events.push({
        kind: 'settled',
        at: at,
        winner: outcome.winner,
        price: outcome.price,
        fee: outcome.fee,
        sellerShare: outcome.sellerShare,
      });
      return { ok: true, outcome: outcome };
    }

    var noBidOutcome = {
      winner: null,
      price: 0,
      fee: 0,
      sellerShare: 0,
      seller: listing.seller,
      sellerIsUser: listing.sellerIsUser,
      at: at,
    };
    listing.outcome = noBidOutcome;
    listing.events.push({ kind: 'settled', at: at, winner: null, price: 0, fee: 0, sellerShare: 0 });
    return { ok: true, outcome: noBidOutcome };
  }

  function cancelTransition(listing) {
    // Check order and messages mirror template `cancel` exactly.
    if (listing.settled || listing.cancelled) {
      return { ok: false, error: 'Auction already settled' };
    }
    if (listing.highestBidder !== null) {
      return { ok: false, error: 'Cannot cancel after bids have been placed' };
    }
    listing.settled = true;
    listing.cancelled = true;
    listing.events.push({ kind: 'cancelled', at: now() });
    return { ok: true };
  }

  // ------------------------------------------------------------- public API

  function findListing(state, id) {
    for (var i = 0; i < state.listings.length; i++) {
      if (state.listings[i].id === id) return state.listings[i];
    }
    return null;
  }

  function createListing(state, fields) {
    var name = String(fields.name || '').trim();
    var description = String(fields.description || '').trim();
    var image = String(fields.image || '').trim();
    var reserve = fields.reserve;
    var durationMs = fields.durationMs;

    if (!name) return { ok: false, error: 'Give the item a name' };
    if (!description) return { ok: false, error: 'Add a short description' };
    if (!isInteger(reserve) || reserve <= 0) {
      return { ok: false, error: 'Reserve price must be a whole number of tTARI above zero' };
    }
    if (!isInteger(durationMs) || durationMs <= 0) {
      return { ok: false, error: 'Choose how long the auction runs' };
    }
    if (!image) {
      image =
        'https://picsum.photos/seed/auction-' +
        encodeURIComponent(name.toLowerCase().replace(/[^a-z0-9]+/g, '-')) +
        '/800/600';
    }

    var listing = {
      id: 'l' + state.seq++,
      name: name,
      description: description,
      image: image,
      seller: USER.name,
      sellerIsUser: true,
      reserve: reserve,
      deadline: now() + durationMs,
      highestBid: 0,
      highestBidder: null,
      events: [{ kind: 'created', at: now(), by: USER.name }],
      settled: false,
      cancelled: false,
      outcome: null,
    };
    state.listings.unshift(listing);
    save(state);
    return { ok: true, listing: clone(listing) };
  }

  // Bid as the demo user. The wallet check (enough balance) is a demo-side
  // guard — on chain, insufficient funds fail the transaction instead.
  function placeBid(state, listingId, amount) {
    var listing = findListing(state, listingId);
    if (!listing) return { ok: false, error: 'Listing not found' };
    if (!isInteger(amount) || amount <= 0) {
      return { ok: false, error: 'Bid must be a whole number of tTARI above zero' };
    }
    if (amount > state.wallet.balance) {
      return { ok: false, error: 'Insufficient balance for this bid' };
    }

    var at = now();
    var result = bidTransition(listing, amount, at);
    if (!result.ok) return result;

    // Wallet effects, applied only on success.
    state.wallet.balance -= amount;
    if (result.refunded && result.refunded.isUser) {
      state.wallet.balance += result.refunded.amount;
    }
    listing.highestBid = amount;
    listing.highestBidder = { name: USER.name, isUser: true };
    listing.events.push({ kind: 'bid', at: at, bidder: USER.name, amount: amount });
    save(state);
    return { ok: true, refunded: result.refunded, listing: clone(listing) };
  }

  // Place a bid from a simulated rival bidder (demo tool, user-triggered).
  // Rivals are counterparties with funds; only the user's wallet is tracked.
  function rivalBid(state, listingId) {
    var listing = findListing(state, listingId);
    if (!listing) return { ok: false, error: 'Listing not found' };

    var candidates = [];
    for (var i = 0; i < PERSONAS.length; i++) {
      if (!listing.highestBidder || PERSONAS[i] !== listing.highestBidder.name) {
        candidates.push(PERSONAS[i]);
      }
    }
    var rival = candidates[Math.floor(Math.random() * candidates.length)];
    var base = Math.max(listing.highestBid, listing.reserve);
    var increment = 5 + Math.floor(Math.random() * 21); // +5..+25 tTARI
    var amount = base + increment;

    var at = now();
    var result = bidTransition(listing, amount, at);
    if (!result.ok) return result;

    if (result.refunded && result.refunded.isUser) {
      state.wallet.balance += result.refunded.amount;
    }
    listing.highestBid = amount;
    listing.highestBidder = { name: rival, isUser: false };
    listing.events.push({ kind: 'bid', at: at, bidder: rival, amount: amount });
    save(state);
    return { ok: true, bidder: rival, amount: amount, refunded: result.refunded, listing: clone(listing) };
  }

  function settle(state, listingId) {
    var listing = findListing(state, listingId);
    if (!listing) return { ok: false, error: 'Listing not found' };

    var result = settleTransition(listing, now());
    if (!result.ok) return result;

    var outcome = result.outcome;
    // Wallet effects, applied only on success.
    if (outcome.winner !== null) {
      if (outcome.winnerIsUser) {
        state.wallet.items.push({
          name: listing.name,
          image: listing.image,
          acquired: outcome.at,
          note: 'Won for ' + outcome.price + ' tTARI',
        });
      }
      if (outcome.sellerIsUser) {
        state.wallet.balance += outcome.sellerShare;
      }
      state.houseFees += outcome.fee;
    } else if (outcome.sellerIsUser) {
      state.wallet.items.push({
        name: listing.name,
        image: listing.image,
        acquired: outcome.at,
        note: 'Returned unsold — no bids were placed',
      });
    }
    save(state);
    return { ok: true, outcome: outcome, listing: clone(listing) };
  }

  function cancel(state, listingId) {
    var listing = findListing(state, listingId);
    if (!listing) return { ok: false, error: 'Listing not found' };
    if (!listing.sellerIsUser) {
      return { ok: false, error: 'Only the seller can cancel this listing' };
    }

    var result = cancelTransition(listing);
    if (!result.ok) return result;

    state.wallet.items.push({
      name: listing.name,
      image: listing.image,
      acquired: now(),
      note: 'Listing cancelled — item returned to you',
    });
    save(state);
    return { ok: true, listing: clone(listing) };
  }

  var api = {
    USER: USER,
    PERSONAS: PERSONAS,
    STARTING_BALANCE: STARTING_BALANCE,
    load: load,
    save: save,
    reset: reset,
    seedState: seedState,
    statusOf: statusOf,
    bidCount: bidCount,
    findListing: findListing,
    createListing: createListing,
    placeBid: placeBid,
    rivalBid: rivalBid,
    settle: settle,
    cancel: cancel,
    clone: clone,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  global.AuctionDemo = api;
})(typeof window !== 'undefined' ? window : globalThis);
