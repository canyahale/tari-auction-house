# Auction House — design

Tari November Build Contest, theme MVP. Deadline 1 Dec 2026 00:00 UTC.
Status: picked by Isaiah 2026-11-18 (tapped "Auction house"). Design done same day.
Replaces the vetoed Quiz Pot idea (see ~/workspace/tari-quizpot/design.md).

## Idea

A real marketplace for Tari assets. Anyone lists an asset (an NFT or a
fungible amount) for auction. Bidders bid in tTARI. When the deadline passes,
anyone can settle: the highest bidder gets the asset, the seller gets the
winning bid minus a 1% house fee, and outbid bidders are refunded
automatically the moment they are outbid — no waiting for settlement.

This is Gavel's proven on-chain auction economy, applied to a real
marketplace instead of a game. No auction was entered in the Sept, Oct or
Nov Tari rounds.

## Template (Rust, `tari_template_lib = "0.20"`)

Crate: `auction_house`, scaffolded from `wasm-template` `wasm_templates/empty`.
One component = one auction (same pattern as the guessing game: one component
per game). The template is published once; each listing is an instance.

### State

```rust
pub struct Auction {
    item_vault: Vault,              // holds the listed item (any resource)
    bid_vault: Vault,               // holds the current highest bid (tTARI)
    fee_resource: ResourceAddress,  // tTARI resource address
    reserve_price: Amount,
    deadline_epoch: u64,
    seller: RistrettoPublicKeyBytes,
    seller_payout: ComponentManager,
    fee_recipient: ComponentManager,
    highest_bid: Amount,
    highest_bidder: Option<Bidder>,
    settled: bool,
}

pub struct Bidder {
    pubkey: RistrettoPublicKeyBytes,
    payout_to: ComponentManager,
}
```

### Methods

- `new(item: Bucket, fee_resource: ResourceAddress, reserve_price: Amount, deadline_epoch: u64, seller_payout: ComponentAddress, fee_recipient: ComponentAddress) -> Component<Self>`
  Seller is the transaction signer. Item vault is created from the deposited
  bucket (any resource — NFT or fungible). Bid vault starts empty for the fee
  resource. Access rules: `bid` and `settle` allow_all; everything else
  creator-only by default (so `cancel` is seller-only automatically — do NOT
  set `.default(rule!(deny_all))`, it would lock the seller out too).
- `bid(payment: Bucket, payout_to: ComponentAddress)`
  Anyone, while the auction is open (`!settled`, current epoch <
  deadline). Asserts the payment's resource is the fee resource and its
  amount is above the current highest bid (and at least the reserve on the
  first bid). Refunds the previous highest bidder immediately: withdraw the
  previous bid from the bid vault and invoke `deposit` on their payout
  component. Then deposits the new payment and records the new highest
  bidder. Emits BidPlaced.
- `settle()`
  Anyone, after the deadline (current epoch >= deadline), once. If there is
  a highest bidder: the item bucket goes to the winner's payout component,
  the winning bid is split 1% to the fee recipient and 99% to the seller.
  If there were no bids: the item returns to the seller. Sets `settled`.
  Emits Settled.
- `cancel()`
  Seller only, before any bid has been placed. Returns the item to the
  seller. Emits Cancelled.

Errors use `assert!` (transaction fails atomically, no state change).

### Open verifications (settle in code, not by guessing)

- Epoch API CONFIRMED via docs.rs: the `Consensus` module exposes the
  epoch via `current_epoch` (used as
  `tari_template_lib::consensus::Consensus::current_epoch()` — import path
  to be confirmed by the compiler).
- Constructor taking a `Bucket` works as expected (verify in `cargo test`).
- A template vault can hold stealth tTARI and receive it via Bucket
  (verify in `cargo test` with the harness faucet).
- The winner/seller payout components' `deposit` accepts any resource
  bucket (standard Ootle account behaviour — the guessing game relies on it).

### Build notes (VM)

- `cargo-generate` v0.26.0 FAILED to compile on this VM (2026-11-18);
  scaffold was copied by hand from the cloned `wasm-template` repo
  (`wasm_templates/empty` -> `template/`, placeholders substituted).
  The repo pins `tari_template_lib = "0.40"` and
  `tari_template_test_tooling = "0.53"` — newer than the (March 2026)
  skill doc's 0.20, so the repo's own guessing-game example is the
  reference, not the skill doc.

### Tests (2026-11-18): `cargo test` 9/9 PASS

full_flow_with_bids (outbid refund + 99/1 fee split verified by balance),
bid_below_reserve_fails, bid_must_exceed_highest,
settle_before_deadline_fails, bid_after_deadline_fails,
no_bids_returns_item_to_seller, cancel_before_bids_returns_item,
cancel_after_bid_fails, settle_twice_fails. First compile took ~15 min
(wasmer + engine); incremental re-runs ~1 min. Two import fixes needed:
`Consensus` comes from the prelude (the `consensus` module is private),
and `RistrettoSecretKey` from `tari_template_test_tooling::crypto`.

### Fees

Keep the WASM small (release profile opt-level `s`, lto, strip) — publish
fee is size-driven (~0.61 TARI for a 72 KiB template).

## Frontend (static, Vercel)

- Listings browser (from the indexer): item, current bid, time left, status.
- Create listing: seller picks an asset they own (live mode) and sets a
  reserve + deadline.
- Bid form, settle button, outbid notices.
- Live path: Sapient `window.tari` provider (desktop Chrome) or community
  `ootle-sdk-ts`. Walletless demo mode simulating the exact state machine
  (accepted pattern in earlier rounds) so the app is testable on a phone.
- Demo seeding: the house lists sample NFTs it owns; the template itself is
  item-agnostic.

### Frontend status (2026-11-18)

BUILT and verified in `frontend/` (index.html, app.js, demo.js,
styles.css, live.js, README.md). Demo mode simulates the exact template
state machine (same check order/error messages, instant refunds, 1% fee),
3 seeded listings, localStorage persistence; live mode is an honest
not-connected stub. Verified: `node --check` clean, 54-assertion Node
smoke test 54/54 pass, headless Chromium renders of all three views
checked.

NOT DEPLOYED: the currently connected Vercel account is **blessed-649
(otoyoreal@gmail.com)** — Christian's account, not Isaiah's. Isaiah's
Vercel accounts are isaiah-c1e0 (VeilProof/ALTAR), gavel6 (Gavel),
ownguard9 (OwnGround/Ladder). Deploy only once the right account is
connected (ask him which one).

## Test funds (SOLVED 2026-11-18)

- Community L1 faucet https://testnet-faucet.supportxtm.com/ hands out
  Esmeralda tXTM (balance ~97.6M XTM when checked). Burn tXTM in
  `minotari_console_wallet --network esmeralda`, claim tTARI in
  `tari_ootle_walletd --network esme`. 1 tXTM = 1 tTARI minus claim fee.
- The Ootle L2 faucet is EMPTY (0 after the 2 Nov reset) — do not rely on it.
- Fallback: CPU-mine Esmeralda (RandomX, proven by Oct entrants; ~1.5 tTARI
  covered a whole deployment) or ask on the forum thread
  "Esmeralda faucet is empty after the reset".
- No real money on any path. Real-money risk is only a mistake: burning
  mainnet XTM instead of testnet tXTM, or burning with the wrong claim key
  (both irreversible).

## Submission (forum thread)

Code link (public repo), app link, description, Tari payment address,
social post (Bluesky / Reddit / Medium / YouTube). Needs Isaiah's Tari
payment address and his social post at the end.
