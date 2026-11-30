/**
 * Auction House — UI layer (demo mode + live-mode notice).
 *
 * Hash routing:  #/                 listings
 *                 #/listing/<id>     listing detail
 *                 #/create           create a listing
 *
 * All marketplace behaviour lives in demo.js (AuctionDemo). This file only
 * renders state and wires up forms. Live mode is intentionally not faked:
 * when live is selected, the UI shows the not-connected notice from live.js.
 */
(function () {
  'use strict';

  var state = AuctionDemo.load();
  var mode = 'demo';
  try {
    mode = localStorage.getItem('tari-auction-house-mode') || 'demo';
  } catch (e) {
    mode = 'demo';
  }

  var viewEl = document.getElementById('view');
  var balanceEl = document.getElementById('wallet-balance');
  var noticeEl = document.getElementById('notice');
  var lastStatusSignature = '';

  // ------------------------------------------------------------------ helpers

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fmtTari(n) {
    return Number(n).toLocaleString('en-GB') + ' tTARI';
  }

  function fmtCountdown(deadline, at) {
    var ms = deadline - (at || Date.now());
    if (ms <= 0) return 'Ended';
    var mins = Math.floor(ms / 60000);
    if (mins < 60) return mins + 'm left';
    var hours = Math.floor(mins / 60);
    if (hours < 48) {
      var rem = mins % 60;
      return hours + 'h' + (rem ? ' ' + rem + 'm' : '') + ' left';
    }
    var days = Math.floor(hours / 24);
    return days + 'd ' + (hours % 24) + 'h left';
  }

  function fmtTime(ts) {
    return new Date(ts).toLocaleString('en-GB', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function statusPill(status) {
    var labels = {
      open: 'Open',
      ended: 'Ended — ready to settle',
      settled: 'Settled',
      cancelled: 'Cancelled',
    };
    return '<span class="pill pill-' + status + '">' + labels[status] + '</span>';
  }

  function minNextBid(listing) {
    return listing.highestBidder === null
      ? Math.max(listing.reserve, 1)
      : listing.highestBid + 1;
  }

  function showNotice(msg, isError) {
    noticeEl.textContent = msg;
    noticeEl.className = 'notice ' + (isError ? 'notice-error' : 'notice-ok');
    noticeEl.hidden = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function clearNotice() {
    noticeEl.hidden = true;
    noticeEl.textContent = '';
  }

  function refreshState() {
    state = AuctionDemo.load();
  }

  function setMode(next) {
    mode = next;
    try {
      localStorage.setItem('tari-auction-house-mode', next);
    } catch (e) {}
    document.querySelectorAll('[data-mode-btn]').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-mode-btn') === next);
      b.setAttribute('aria-pressed', b.getAttribute('data-mode-btn') === next ? 'true' : 'false');
    });
    render();
  }

  // ---------------------------------------------------------------- live view

  // Live mode reads the REAL auction from the Esmeralda indexer (see
  // live.js). This is read-only: placing a bid or settling from this page
  // needs a wallet that can sign Ootle transactions, and there is no Ootle
  // wallet for phones yet (Sapient is desktop Chrome only).
  var liveLoaded = null;

  function shortAddr(addr) {
    var s = String(addr || '');
    return s.length > 22 ? s.slice(0, 12) + '…' + s.slice(-6) : s;
  }

  function liveViewHtml() {
    if (liveLoaded && liveLoaded.ok) {
      var a = liveLoaded.auction;
      var status = a.settled ? 'Settled' : 'Open';
      var bidLine =
        a.highestBidder === null
          ? 'No bids yet — reserve ' + fmtTari(a.reserve)
          : 'Current bid <strong>' +
            fmtTari(a.highestBid) +
            '</strong> · bidder ' +
            esc(shortAddr(a.highestBidder.pubkey));
      var epochLine =
        liveLoaded.epoch !== null
          ? 'Deadline: epoch ' +
            a.deadlineEpoch +
            ' (chain is at epoch ' +
            liveLoaded.epoch +
            ')'
          : 'Deadline: epoch ' + a.deadlineEpoch;
      return (
        '<section class="card live-card">' +
        '<h2>Live on Esmeralda</h2>' +
        '<p>This is the real auction, read straight from the chain — not a simulation.</p>' +
        '<p><strong>Item:</strong> ' +
        fmtTari(liveLoaded.itemAmount) +
        ' in tTARI, held by the auction itself.</p>' +
        '<p><strong>Status:</strong> ' +
        status +
        ' · ' +
        bidLine +
        '</p>' +
        '<p class="muted">' +
        epochLine +
        '<br>Auction: <code>' +
        esc(shortAddr(a.componentAddress)) +
        '</code><br>Template: <code>' +
        esc(shortAddr(a.templateAddress)) +
        '</code></p>' +
        '<p class="muted">Bidding from this page needs a wallet that can sign Ootle transactions. ' +
        'There is no Ootle wallet for phones yet (Sapient is desktop Chrome only), ' +
        'so this page is read-only for now. Bids and settles on the real auction run through the project wallet.</p>' +
        '<p><button class="btn btn-primary" data-action="go-demo">Switch to demo mode</button></p>' +
        '</section>'
      );
    }
    if (liveLoaded && !liveLoaded.ok) {
      return (
        '<section class="card live-card">' +
        '<h2>Live mode could not load</h2>' +
        '<p>' +
        esc(liveLoaded.error) +
        '</p>' +
        '<p class="muted">The live auction is still on the chain — this page just could not reach the indexer right now. Try again in a moment.</p>' +
        '<p><button class="btn btn-primary" data-action="go-demo">Switch to demo mode</button> ' +
        '<button class="btn btn-ghost" data-action="retry-live">Try live again</button></p>' +
        '</section>'
      );
    }
    return (
      '<section class="card live-card">' +
      '<h2>Live on Esmeralda</h2>' +
      '<p>Reading the real auction from the chain…</p>' +
      '<p><button class="btn btn-primary" data-action="go-demo">Switch to demo mode</button></p>' +
      '</section>'
    );
  }

  function loadLive() {
    if (liveLoaded) return;
    liveLoaded = { loading: true };
    AuctionLive.getAuction()
      .then(function (a) {
        return Promise.all([
          a,
          AuctionLive.getVaultAmount(a.itemVault),
          AuctionLive.getCurrentEpoch(),
        ]);
      })
      .then(function (parts) {
        liveLoaded = {
          ok: true,
          auction: parts[0],
          itemAmount: parts[1],
          epoch: parts[2],
        };
        if (mode === 'live') render();
      })
      .catch(function (err) {
        liveLoaded = {
          ok: false,
          error: (err && err.message) || 'Could not read the live auction.',
        };
        if (mode === 'live') render();
      });
  }

  // -------------------------------------------------------------- list view

  function listingCard(l) {
    var status = AuctionDemo.statusOf(l);
    var bidLine =
      l.highestBidder === null
        ? 'No bids yet — reserve ' + fmtTari(l.reserve)
        : 'Current bid <strong>' +
          fmtTari(l.highestBid) +
          '</strong> by ' +
          esc(l.highestBidder.name);
    return (
      '<article class="card listing-card">' +
      '<a href="#/listing/' +
      esc(l.id) +
      '"><img class="card-img" src="' +
      esc(l.image) +
      '" alt="" loading="lazy" onerror="this.onerror=null;this.src=\'https://picsum.photos/seed/auction-fallback/800/600\'"></a>' +
      '<div class="card-body">' +
      '<div class="card-top">' +
      '<h3><a href="#/listing/' +
      esc(l.id) +
      '">' +
      esc(l.name) +
      '</a></h3>' +
      statusPill(status) +
      '</div>' +
      '<p class="card-seller">Listed by ' +
      esc(l.seller) +
      '</p>' +
      '<p class="card-bid">' +
      bidLine +
      '</p>' +
      '<p class="card-meta"><span data-countdown="' +
      l.deadline +
      '">' +
      fmtCountdown(l.deadline) +
      '</span> · ' +
      AuctionDemo.bidCount(l) +
      ' bid' +
      (AuctionDemo.bidCount(l) === 1 ? '' : 's') +
      '</p>' +
      '</div>' +
      '</article>'
    );
  }

  function listView() {
    var activeBids = state.listings.filter(function (l) {
      return (
        l.highestBidder &&
        l.highestBidder.isUser &&
        AuctionDemo.statusOf(l) === 'open'
      );
    }).length;

    var itemsHtml = '';
    if (state.wallet.items.length) {
      itemsHtml =
        '<h3>Your items</h3><ul class="items-list">' +
        state.wallet.items
          .map(function (it) {
            return (
              '<li><img src="' +
              esc(it.image) +
              '" alt="" loading="lazy"><div><strong>' +
              esc(it.name) +
              '</strong><br><span class="muted">' +
              esc(it.note) +
              '</span></div></li>'
            );
          })
          .join('') +
        '</ul>';
    }

    var sorted = state.listings.slice().sort(function (a, b) {
      var rank = { open: 0, ended: 1, settled: 2, cancelled: 3 };
      return (
        rank[AuctionDemo.statusOf(a)] - rank[AuctionDemo.statusOf(b)] ||
        a.deadline - b.deadline
      );
    });

    return (
      '<section class="card wallet-card">' +
      '<div><span class="muted">Your demo balance</span><br>' +
      '<strong class="balance">' +
      fmtTari(state.wallet.balance) +
      '</strong></div>' +
      '<div class="wallet-stats"><span>' +
      activeBids +
      ' active bid' +
      (activeBids === 1 ? '' : 's') +
      '</span><span>' +
      state.wallet.items.length +
      ' item' +
      (state.wallet.items.length === 1 ? '' : 's') +
      ' owned</span><span>House fees: ' +
      fmtTari(state.houseFees) +
      '</span></div>' +
      itemsHtml +
      '</section>' +
      '<section class="card how-card">' +
      '<h2>How it works</h2>' +
      '<ol class="how-list">' +
      '<li><strong>List an item.</strong> Set a reserve price and how long the auction runs.</li>' +
      '<li><strong>Bid in tTARI.</strong> Every bid must beat the current highest bid.</li>' +
      '<li><strong>Outbid? You get your money back straight away.</strong> No waiting for the auction to end.</li>' +
      '<li><strong>When time runs out, anyone can settle it.</strong> The winner gets the item, the seller gets 99% of the winning bid, and 1% goes to the house.</li>' +
      '</ol>' +
      '</section>' +
      '<div class="list-head"><h2>Auctions</h2>' +
      '<a class="btn btn-primary" href="#/create">List an item</a></div>' +
      '<div class="grid">' +
      sorted.map(listingCard).join('') +
      '</div>' +
      '<p class="muted footer-note">Demo mode — play money, real rules. ' +
      '<a href="#" data-action="reset-demo">Reset demo data</a></p>'
    );
  }

  // ------------------------------------------------------------ detail view

  function historyHtml(listing) {
    var bids = listing.events.filter(function (e) {
      return e.kind === 'bid';
    });
    if (!bids.length) return '<p class="muted">No bids yet.</p>';
    var rows = bids
      .slice()
      .reverse()
      .map(function (e) {
        return (
          '<tr><td>' +
          esc(e.bidder) +
          '</td><td>' +
          fmtTari(e.amount) +
          '</td><td>' +
          fmtTime(e.at) +
          '</td></tr>'
        );
      })
      .join('');
    return (
      '<table class="history"><thead><tr><th>Bidder</th><th>Amount</th><th>When</th></tr></thead>' +
      '<tbody>' +
      rows +
      '</tbody></table>'
    );
  }

  function eventsHtml(listing) {
    var notes = listing.events
      .filter(function (e) {
        return e.kind === 'refund' || e.kind === 'settled' || e.kind === 'cancelled';
      })
      .map(function (e) {
        if (e.kind === 'refund')
          return '<li>' + esc(e.bidder) + ' was refunded ' + fmtTari(e.amount) + ' after being outbid.</li>';
        if (e.kind === 'settled' && e.winner)
          return (
            '<li>Settled — ' +
            esc(e.winner) +
            ' won for ' +
            fmtTari(e.price) +
            '. Seller received ' +
            fmtTari(e.sellerShare) +
            ', house fee ' +
            fmtTari(e.fee) +
            '.</li>'
          );
        if (e.kind === 'settled')
          return '<li>Settled with no bids — the item went back to the seller.</li>';
        return '<li>Listing cancelled — the item went back to the seller.</li>';
      });
    if (!notes.length) return '';
    return '<h3>What happened</h3><ul class="events">' + notes.join('') + '</ul>';
  }

  function detailView(id) {
    var listing = AuctionDemo.findListing(state, id);
    if (!listing) {
      return '<p>That listing does not exist.</p><p><a href="#/">&larr; Back to auctions</a></p>';
    }
    var status = AuctionDemo.statusOf(listing);
    var isMine = listing.sellerIsUser;
    var iAmHighest = listing.highestBidder && listing.highestBidder.isUser;

    var actions = '';
    if (status === 'open') {
      actions +=
        '<form id="bid-form" class="bid-form">' +
        '<label for="bid-amount">Your bid (tTARI)</label>' +
        '<input id="bid-amount" name="amount" type="number" min="' +
        minNextBid(listing) +
        '" step="1" required placeholder="' +
        minNextBid(listing) +
        '">' +
        '<p class="muted">Minimum bid: ' +
        fmtTari(minNextBid(listing)) +
        (listing.highestBidder === null
          ? ' (reserve price)'
          : ' (current bid ' + fmtTari(listing.highestBid) + ' + 1)') +
        '. Your demo balance: ' +
        fmtTari(state.wallet.balance) +
        '.</p>' +
        '<button class="btn btn-primary" type="submit">Place bid</button>' +
        '</form>' +
        '<button class="btn btn-ghost" data-action="rival-bid" data-id="' +
        esc(listing.id) +
        '">Demo tool: simulate a rival bid</button>';
      if (isMine && listing.highestBidder === null) {
        actions +=
          '<button class="btn btn-danger" data-action="cancel" data-id="' +
          esc(listing.id) +
          '">Cancel listing</button>';
      }
    } else if (status === 'ended') {
      actions +=
        '<p>The auction has ended. Anyone can settle it now.</p>' +
        '<button class="btn btn-primary" data-action="settle" data-id="' +
        esc(listing.id) +
        '">Settle auction</button>';
    } else if (status === 'settled' && listing.outcome) {
      var o = listing.outcome;
      actions += o.winner
        ? '<p><strong>' +
          esc(o.winner) +
          '</strong> won this item for <strong>' +
          fmtTari(o.price) +
          '</strong>. Seller received ' +
          fmtTari(o.sellerShare) +
          ', house fee ' +
          fmtTari(o.fee) +
          '.</p>'
        : '<p>This auction ended with no bids. The item went back to the seller.</p>';
    } else if (status === 'cancelled') {
      actions += '<p>This listing was cancelled before any bids. The item went back to the seller.</p>';
    }

    return (
      '<p><a href="#/">&larr; Back to auctions</a></p>' +
      '<article class="card detail-card">' +
      '<img class="detail-img" src="' +
      esc(listing.image) +
      '" alt="" onerror="this.onerror=null;this.src=\'https://picsum.photos/seed/auction-fallback/800/600\'">' +
      '<div class="card-body">' +
      '<div class="card-top"><h2>' +
      esc(listing.name) +
      '</h2>' +
      statusPill(status) +
      '</div>' +
      '<p class="card-seller">Listed by ' +
      esc(listing.seller) +
      (isMine ? ' (you)' : '') +
      ' · Reserve ' +
      fmtTari(listing.reserve) +
      '</p>' +
      '<p>' +
      esc(listing.description) +
      '</p>' +
      '<p class="card-meta">Ends ' +
      fmtTime(listing.deadline) +
      ' · <span data-countdown="' +
      listing.deadline +
      '">' +
      fmtCountdown(listing.deadline) +
      '</span></p>' +
      '<p class="current-bid">' +
      (listing.highestBidder === null
        ? 'No bids yet.'
        : 'Current bid: <strong>' +
          fmtTari(listing.highestBid) +
          '</strong> by ' +
          esc(listing.highestBidder.name) +
          (iAmHighest ? ' (you)' : '')) +
      '</p>' +
      actions +
      '<h3>Bid history</h3>' +
      historyHtml(listing) +
      eventsHtml(listing) +
      '</div>' +
      '</article>'
    );
  }

  // ------------------------------------------------------------ create view

  function createView() {
    return (
      '<p><a href="#/">&larr; Back to auctions</a></p>' +
      '<section class="card">' +
      '<h2>List an item</h2>' +
      '<p class="muted">In demo mode the item is listed from your demo collection. ' +
      'On the live marketplace you would pick an item you own.</p>' +
      '<form id="create-form">' +
      '<label for="f-name">Item name</label>' +
      '<input id="f-name" name="name" type="text" maxlength="80" required placeholder="e.g. Ember Mask">' +
      '<label for="f-desc">Description</label>' +
      '<textarea id="f-desc" name="description" rows="3" maxlength="400" required placeholder="What is it? Why would someone want it?"></textarea>' +
      '<label for="f-image">Image URL (optional — a picture is picked for you if you leave this blank)</label>' +
      '<input id="f-image" name="image" type="url" placeholder="https://…">' +
      '<label for="f-reserve">Reserve price (tTARI)</label>' +
      '<input id="f-reserve" name="reserve" type="number" min="1" step="1" required placeholder="25">' +
      '<label for="f-duration">How long should the auction run?</label>' +
      '<select id="f-duration" name="duration">' +
      '<option value="900000">15 minutes</option>' +
      '<option value="3600000" selected>1 hour</option>' +
      '<option value="21600000">6 hours</option>' +
      '<option value="86400000">24 hours</option>' +
      '<option value="259200000">3 days</option>' +
      '<option value="604800000">7 days</option>' +
      '</select>' +
      '<p class="muted">Once listed, anyone can bid. You can cancel it only before the first bid. ' +
      'When time runs out, anyone can settle it — the winner gets the item, you get 99% of the winning bid, and 1% goes to the house.</p>' +
      '<button class="btn btn-primary" type="submit">List this item</button>' +
      '</form>' +
      '</section>'
    );
  }

  // ---------------------------------------------------------------- render

  function render() {
    clearNotice();
    var hash = location.hash || '#/';
    var html;
    if (mode === 'live') {
      html = liveViewHtml();
      loadLive();
    } else if (hash.indexOf('#/listing/') === 0) {
      html = detailView(hash.slice('#/listing/'.length));
    } else if (hash === '#/create') {
      html = createView();
    } else {
      html = listView();
    }
    viewEl.innerHTML = html;
    balanceEl.textContent = fmtTari(state.wallet.balance);
    lastStatusSignature = state.listings
      .map(function (l) {
        return l.id + ':' + AuctionDemo.statusOf(l);
      })
      .join('|');
  }

  // ---------------------------------------------------------------- events

  viewEl.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var form = ev.target;

    if (form.id === 'bid-form') {
      var id = (location.hash || '').slice('#/listing/'.length);
      var amount = parseInt(form.amount.value, 10);
      var result = AuctionDemo.placeBid(state, id, amount);
      if (!result.ok) {
        showNotice(result.error, true);
        return;
      }
      refreshState();
      render();
      var msg = 'Bid placed — ' + fmtTari(amount) + '. You are the highest bidder.';
      if (result.refunded && result.refunded.isUser) {
        msg += ' Your previous bid of ' + fmtTari(result.refunded.amount) + ' was refunded to you.';
      } else if (result.refunded) {
        msg += ' ' + result.refunded.name + ' was refunded ' + fmtTari(result.refunded.amount) + ' straight away.';
      }
      showNotice(msg, false);
      return;
    }

    if (form.id === 'create-form') {
      var fields = {
        name: form.name.value,
        description: form.description.value,
        image: form.image.value,
        reserve: parseInt(form.reserve.value, 10),
        durationMs: parseInt(form.duration.value, 10),
      };
      var created = AuctionDemo.createListing(state, fields);
      if (!created.ok) {
        showNotice(created.error, true);
        return;
      }
      refreshState();
      location.hash = '#/listing/' + created.listing.id;
      render();
      showNotice('Listed — your auction is live. You can cancel it any time before the first bid.', false);
    }
  });

  viewEl.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-action]');
    if (!el) return;
    var action = el.getAttribute('data-action');
    var id = el.getAttribute('data-id');

    if (action === 'go-demo') {
      setMode('demo');
      return;
    }

    if (action === 'retry-live') {
      liveLoaded = null;
      render();
      return;
    }

    if (action === 'reset-demo') {
      ev.preventDefault();
      if (el.getAttribute('data-confirm') === '1') {
        state = AuctionDemo.reset();
        location.hash = '#/';
        render();
        showNotice('Demo data reset — fresh listings and a 1,000 tTARI balance.', false);
      } else {
        el.setAttribute('data-confirm', '1');
        el.textContent = 'Tap again to confirm reset';
        setTimeout(function () {
          el.removeAttribute('data-confirm');
          el.textContent = 'Reset demo data';
        }, 3000);
      }
      return;
    }

    if (action === 'rival-bid') {
      var r = AuctionDemo.rivalBid(state, id);
      if (!r.ok) {
        showNotice(r.error, true);
        return;
      }
      refreshState();
      render();
      var rmsg = r.bidder + ' bid ' + fmtTari(r.amount) + '.';
      if (r.refunded && r.refunded.isUser) {
        rmsg += ' You were outbid — ' + fmtTari(r.refunded.amount) + ' was refunded to your balance straight away.';
      }
      showNotice(rmsg, false);
      return;
    }

    if (action === 'settle') {
      var s = AuctionDemo.settle(state, id);
      if (!s.ok) {
        showNotice(s.error, true);
        return;
      }
      refreshState();
      render();
      var o = s.outcome;
      showNotice(
        o.winner
          ? 'Settled — ' +
              o.winner +
              ' won for ' +
              fmtTari(o.price) +
              '. Seller received ' +
              fmtTari(o.sellerShare) +
              ', house fee ' +
              fmtTari(o.fee) +
              '.'
          : 'Settled with no bids — the item went back to the seller.',
        false
      );
      return;
    }

    if (action === 'cancel') {
      if (el.getAttribute('data-confirm') === '1') {
        var c = AuctionDemo.cancel(state, id);
        if (!c.ok) {
          showNotice(c.error, true);
          return;
        }
        refreshState();
        location.hash = '#/';
        render();
        showNotice('Listing cancelled — the item is back in your collection.', false);
      } else {
        el.setAttribute('data-confirm', '1');
        el.textContent = 'Tap again to confirm cancel';
        setTimeout(function () {
          el.removeAttribute('data-confirm');
          el.textContent = 'Cancel listing';
        }, 3000);
      }
    }
  });

  document.querySelectorAll('[data-mode-btn]').forEach(function (b) {
    b.addEventListener('click', function () {
      setMode(b.getAttribute('data-mode-btn'));
    });
  });

  window.addEventListener('hashchange', render);

  // Countdown ticker: refresh the time-left labels every second, and
  // re-render only when a listing's status actually flips (and the user is
  // not typing in a form, so input is never lost).
  setInterval(function () {
    var at = Date.now();
    document.querySelectorAll('[data-countdown]').forEach(function (el) {
      el.textContent = fmtCountdown(parseInt(el.getAttribute('data-countdown'), 10), at);
    });
    var sig = state.listings
      .map(function (l) {
        return l.id + ':' + AuctionDemo.statusOf(l, at);
      })
      .join('|');
    if (sig !== lastStatusSignature) {
      var active = document.activeElement;
      var typing =
        active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT');
      if (!typing) {
        refreshState();
        render();
      }
    }
  }, 1000);

  // Initial mode button state, then first render.
  document.querySelectorAll('[data-mode-btn]').forEach(function (b) {
    b.classList.toggle('active', b.getAttribute('data-mode-btn') === mode);
    b.setAttribute('aria-pressed', b.getAttribute('data-mode-btn') === mode ? 'true' : 'false');
  });
  render();
})();
