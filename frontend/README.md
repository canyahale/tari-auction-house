# Auction House — frontend

Static frontend for the Tari Auction House MVP (Tari November Build Contest,
theme MVP). Plain HTML/CSS/JS, no build step, no framework, mobile-first.
Open `index.html` in a browser, or serve the folder with any static server:

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

## Files

- `index.html` — page shell (header, mode toggle, notice area, view root).
- `styles.css` — mobile-first styles.
- `app.js` — UI layer: hash routing (`#/`, `#/listing/<id>`, `#/create`),
  rendering, forms, countdown ticker. No marketplace logic lives here.
- `demo.js` — demo-mode state machine. A walletless simulation of the
  EXACT state machine in `../template/src/lib.rs`: same check order, same
  error messages, same 1% fee (`floor(highestBid / 100)`), same instant
  outbid refunds. State persists in `localStorage` under
  `tari-auction-house-demo-v1`; "Reset demo data" in the footer reseeds it.
- `live.js` — live-mode integration point (stub, not connected).

## Demo mode

Runs on a simulated marketplace seeded with three listings and a 1,000 tTARI
demo balance. Bidding, outbid refunds, settlement, the 1% fee split and
cancel all behave exactly as the template specifies. A "Demo tool: simulate
a rival bid" button on open listings places a bid from a simulated bidder,
so the instant-refund flow can be tried directly. Create-listing durations
include 15 minutes, so a full list → bid → settle cycle can be run quickly.

Demo mapping notes (where demo time/money differs from the chain):

- The template's deadline is an *epoch*; demo deadlines are wall-clock
  timestamps. The before/after-deadline logic is identical.
- Demo amounts are whole tTARI for readability. On chain, `Amount` is in
  micro units (1 tTARI = 1,000,000 units) — see `live.js` `toMicro`.
- Only the user's demo wallet balance is tracked. Rival bidders are
  simulated counterparties; their refunds are recorded as events.
- The template does not forbid the seller bidding on their own listing,
  and neither does this simulation — it mirrors the template exactly.

## Live mode (not connected yet)

Selecting **Live** shows an honest "not connected" notice instead of faked
data. To wire it up, implement the functions in `live.js`:

1. Detect Sapient (`window.tari`, desktop Chrome) or load the community
   `ootle-sdk-ts` package.
2. Connect to the Esmeralda indexer (`http://217.182.93.35:50124`) and read
   each auction component's state and events.
3. Map template calls to `ootle-rs` transactions: `new` (CallFunction,
   deposit item bucket, set reserve + deadline epoch), `bid` (CallMethod
   with a tTARI bucket), `settle` (CallMethod after the deadline epoch),
   `cancel` (CallMethod, seller only, before any bid).
4. Convert amounts at the `live.js` boundary only (`toMicro`/`fromMicro`).
5. Convert chosen durations (hours) into deadline *epochs* using the
   current epoch from the indexer.
6. Only when `Live.isConnected()` returns true should the app swap its
   data source from `AuctionDemo` to `AuctionLive`.

## Player-facing language

No chain jargon in the UI beyond "tTARI" (the bidding currency). Words like
contract, epoch, vault, bucket and component never appear to the player.
