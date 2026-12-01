/**
 * Auction House — live-mode integration (read-only, Esmeralda testnet).
 *
 * Live mode reads the REAL on-chain auction from the public Esmeralda
 * indexer. No wallet is needed to read: the indexer allows cross-origin
 * requests (Access-Control-Allow-Origin: *), so this page fetches the
 * auction component's state straight from the chain and decodes it.
 *
 * What is live here:
 *  - The template is published on Esmeralda:
 *    template_796bddcf6295a0ffb520d61518c12b53a6b74341ea48b0918933ead2e4e51b94
 *  - A real auction component exists, created by the project wallet:
 *    component_742a32ebb0561fb0a26e4526f104dd9a2d586db694e4919fca308410ef7eaeb2
 *    (item: 0.5 tTARI, reserve 0.1 tTARI, deadline epoch 13565).
 *
 * What is NOT live here (honest limit):
 *  - Placing a bid or settling from this page needs a wallet that can sign
 *    Ootle transactions. Sapient is a desktop Chrome extension; there is
 *    no Ootle wallet for phones yet. So the live view is read-only for now.
 *    Bids and settles on the real auction are done by the project wallet
 *    on request.
 *
 * The component state comes back from the indexer as base64 CBOR. The
 * Auction struct (see template/src/lib.rs) decodes to a 10-item array:
 *  [item_vault, bid_vault, fee_resource, reserve_price, deadline_epoch,
 *   seller_payout, fee_recipient, highest_bid, highest_bidder, settled]
 * Addresses arrive as CBOR tags (128 = ComponentAddress,
 * 131 = ResourceAddress, 132 = VaultId) wrapping a 32-byte string.
 * Amounts are plain CBOR unsigned ints in micro units (1 tTARI = 1,000,000).
 */
(function (global) {
  'use strict';

  var INDEXER_URL = 'https://esme-indexer-a.ootle.tari.com';
  var TEMPLATE_ADDRESS =
    'template_796bddcf6295a0ffb520d61518c12b53a6b74341ea48b0918933ead2e4e51b94';
  var LIVE_AUCTION_COMPONENT =
    'component_742a32ebb0561fb0a26e4526f104dd9a2d586db694e4919fca308410ef7eaeb2';

  var NOT_CONNECTED =
    'Live mode is not connected. This app is running in demo mode on a simulated marketplace.';

  function notConnected() {
    return { ok: false, error: NOT_CONNECTED };
  }

  // ---------------------------------------------------------- minimal CBOR

  // Decodes CBOR into plain JS values. Tags become {tag, value}; byte
  // strings become lowercase hex; maps become objects with string keys.
  function decodeCbor(bytes, pos) {
    pos = pos || 0;
    var b = bytes[pos];
    var major = b >> 5;
    var ai = b & 31;
    var offset = pos + 1;

    function readArg() {
      if (ai < 24) return [ai, offset];
      if (ai === 24) return [bytes[offset], offset + 1];
      if (ai === 25) return [(bytes[offset] << 8) | bytes[offset + 1], offset + 2];
      if (ai === 26) {
        return [
          (bytes[offset] * 16777216) +
            ((bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]),
          offset + 4,
        ];
      }
      if (ai === 27) {
        // 8-byte uint: read as two 32-bit halves (safe while < 2^53).
        var hi =
          (bytes[offset] * 16777216) +
          ((bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]);
        var lo =
          (bytes[offset + 4] * 16777216) +
          ((bytes[offset + 5] << 16) | (bytes[offset + 6] << 8) | bytes[offset + 7]);
        return [hi * 4294967296 + lo, offset + 8];
      }
      throw new Error('CBOR: unsupported additional info ' + ai);
    }

    var arg, len, i, out, key, val;
    if (major === 0) {
      arg = readArg();
      return [arg[0], arg[1]];
    }
    if (major === 1) {
      arg = readArg();
      return [-1 - arg[0], arg[1]];
    }
    if (major === 2) {
      arg = readArg();
      len = arg[0];
      offset = arg[1];
      var hex = '';
      for (i = 0; i < len; i++) {
        var h = bytes[offset + i].toString(16);
        hex += h.length === 1 ? '0' + h : h;
      }
      return [hex, offset + len];
    }
    if (major === 3) {
      arg = readArg();
      len = arg[0];
      offset = arg[1];
      var text = '';
      for (i = 0; i < len; i++) text += String.fromCharCode(bytes[offset + i]);
      return [decodeURIComponent(escape(text)), offset + len];
    }
    if (major === 4) {
      arg = readArg();
      len = arg[0];
      offset = arg[1];
      out = [];
      for (i = 0; i < len; i++) {
        var item = decodeCbor(bytes, offset);
        out.push(item[0]);
        offset = item[1];
      }
      return [out, offset];
    }
    if (major === 5) {
      arg = readArg();
      len = arg[0];
      offset = arg[1];
      out = {};
      for (i = 0; i < len; i++) {
        var k = decodeCbor(bytes, offset);
        key = k[0];
        offset = k[1];
        var v = decodeCbor(bytes, offset);
        val = v[0];
        offset = v[1];
        out[String(key)] = val;
      }
      return [out, offset];
    }
    if (major === 6) {
      arg = readArg();
      var tag = arg[0];
      offset = arg[1];
      var inner = decodeCbor(bytes, offset);
      return [{ tag: tag, value: inner[0] }, inner[1]];
    }
    if (major === 7) {
      if (ai === 20) return [false, offset];
      if (ai === 21) return [true, offset];
      if (ai === 22) return [null, offset];
      if (ai === 23) return [undefined, offset];
      throw new Error('CBOR: unsupported simple value ' + ai);
    }
    throw new Error('CBOR: unknown major type ' + major);
  }

  function base64ToBytes(b64) {
    var raw = atob(b64.replace(/-/g, '+').replace(/_/g, '/'));
    var bytes = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return bytes;
  }

  function tagValue(v) {
    return v && typeof v === 'object' && 'tag' in v ? v.value : v;
  }

  // The indexer returns a substate as base64 CBOR. A component substate is
  // an envelope (version + header + state), not the state array alone, so
  // find the Auction state by shape: a 10-item array whose reserve and
  // deadline are numbers and whose last item is a boolean.
  function findAuctionState(v) {
    if (Array.isArray(v)) {
      if (
        v.length === 10 &&
        typeof v[3] === 'number' &&
        typeof v[4] === 'number' &&
        typeof v[9] === 'boolean'
      ) {
        return v;
      }
      for (var i = 0; i < v.length; i++) {
        var found = findAuctionState(v[i]);
        if (found) return found;
      }
    }
    return null;
  }

  // A vault substate holds [resource(tag 131), revealed, locked] somewhere
  // inside its envelope. Find that triple and return the revealed amount.
  function findVaultRevealed(v) {
    if (Array.isArray(v)) {
      if (
        v.length === 3 &&
        v[0] &&
        typeof v[0] === 'object' &&
        v[0].tag === 131 &&
        typeof v[1] === 'number'
      ) {
        return v[1];
      }
      for (var i = 0; i < v.length; i++) {
        var found = findVaultRevealed(v[i]);
        if (typeof found === 'number') return found;
      }
    }
    return null;
  }

  // -------------------------------------------------------------- fetching

  var cache = {};

  function fetchJson(url, cacheKey, ttlMs) {
    var now = Date.now();
    var hit = cacheKey && cache[cacheKey];
    if (hit && now - hit.at < ttlMs) return Promise.resolve(hit.value);
    return fetch(url).then(function (resp) {
      if (!resp.ok) throw new Error('Indexer returned HTTP ' + resp.status);
      return resp.json();
    }).then(function (json) {
      if (cacheKey) cache[cacheKey] = { at: now, value: json };
      return json;
    });
  }

  function fetchSubstate(substateId) {
    return fetchJson(
      INDEXER_URL + '/substates/' + encodeURIComponent(substateId),
      'substate:' + substateId,
      15000
    ).then(function (json) {
      var b64 = json && json.state && json.state.up && json.state.up.substate;
      if (!b64) throw new Error('Indexer returned no substate for ' + substateId);
      return decodeCbor(base64ToBytes(b64))[0];
    });
  }

  // Reads the real auction component and returns its fields in whole tTARI.
  function getAuction(componentAddress) {
    var address = componentAddress || LIVE_AUCTION_COMPONENT;
    return fetchSubstate(address).then(function (decoded) {
      var state = findAuctionState(decoded);
      if (!state) {
        throw new Error('Unexpected auction state (not 10 fields)');
      }
      var bidder = state[8];
      var bidderInfo = null;
      if (bidder && bidder.length === 2) {
        bidderInfo = {
          pubkey: tagValue(bidder[0]),
          payoutTo: tagValue(bidder[1]),
        };
      }
      return {
        ok: true,
        componentAddress: address,
        templateAddress: TEMPLATE_ADDRESS,
        itemVault: tagValue(state[0]),
        bidVault: tagValue(state[1]),
        feeResource: tagValue(state[2]),
        reserveMicro: state[3],
        reserve: state[3] / 1000000,
        deadlineEpoch: state[4],
        sellerPayout: tagValue(state[5]),
        feeRecipient: tagValue(state[6]),
        highestBidMicro: state[7],
        highestBid: state[7] / 1000000,
        highestBidder: bidderInfo,
        settled: !!state[9],
      };
    });
  }

  // Reads a vault's revealed amount (whole tTARI) from its substate.
  function getVaultAmount(vaultId) {
    return fetchSubstate('vault_' + vaultId).then(function (decoded) {
      var revealed = findVaultRevealed(decoded);
      if (typeof revealed !== 'number') throw new Error('Vault has no revealed amount');
      return revealed / 1000000;
    });
  }

  function getCurrentEpoch() {
    return fetchJson(INDEXER_URL + '/epoch-manager/stats', 'epoch-stats', 15000)
      .then(function (json) {
        return json && typeof json.current_epoch === 'number'
          ? json.current_epoch
          : null;
      });
  }

  var Live = {
    provider: 'live-indexer',
    indexerUrl: INDEXER_URL,
    templateAddress: TEMPLATE_ADDRESS,
    liveAuctionComponent: LIVE_AUCTION_COMPONENT,

    isConnected: function () {
      return true;
    },

    detect: function () {
      if (typeof window !== 'undefined' && window.tari) {
        return { ok: true, provider: 'sapient' };
      }
      return { ok: true, provider: 'live-indexer' };
    },

    connect: function () {
      return getAuction().then(function (a) {
        return { ok: true, provider: 'live-indexer', auction: a };
      });
    },

    listAuctions: function () {
      return getAuction().then(function (a) {
        return { ok: true, auctions: [a] };
      });
    },

    getAuction: getAuction,
    getVaultAmount: getVaultAmount,
    getCurrentEpoch: getCurrentEpoch,

    createListing: function () {
      return Promise.resolve({
        ok: false,
        error:
          'Creating a live listing needs a wallet that can sign Ootle transactions. There is no Ootle wallet for phones yet (Sapient is desktop Chrome only).',
      });
    },

    placeBid: function () {
      return Promise.resolve({
        ok: false,
        error:
          'Bidding from this page needs a wallet that can sign Ootle transactions. There is no Ootle wallet for phones yet (Sapient is desktop Chrome only).',
      });
    },

    settle: function () {
      return Promise.resolve({
        ok: false,
        error:
          'Settling from this page needs a wallet that can sign Ootle transactions. There is no Ootle wallet for phones yet (Sapient is desktop Chrome only).',
      });
    },

    cancel: function () {
      return Promise.resolve({
        ok: false,
        error:
          'Cancelling from this page needs a wallet that can sign Ootle transactions. There is no Ootle wallet for phones yet (Sapient is desktop Chrome only).',
      });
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
