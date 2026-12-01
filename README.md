# Auction House — a real marketplace for Tari assets (Ootle MVP)

List any Tari asset (an NFT or a fungible amount) for auction. Bidders bid in
tTARI. When the deadline passes, anyone can settle: the highest bidder gets
the asset, the seller gets the winning bid minus a 1% house fee, and outbid
bidders are refunded immediately the moment they are outbid — no waiting for
settlement.

Built for the Tari November Build Contest (theme: MVP) on Ootle / Esmeralda
testnet.

## How it works

One component = one auction.

- `new` lists an item with a reserve price and deadline epoch. The seller is
  the transaction signer.
- `bid` — anyone, while the auction is open. The payment must beat the
  current highest bid (and the reserve on the first bid). The previous highest
  bidder is refunded immediately.
- `settle` — anyone, after the deadline, once. The item goes to the winner,
  the winning bid splits 99% seller / 1% house fee. With no bids, the item
  returns to the seller.
- `cancel` — seller only, before any bid has been placed. Returns the item.

## Live on Esmeralda

- Template: `template_796bddcf6295a0ffb520d61518c12b53a6b74341ea48b0918933ead2e4e51b94`
- Site: https://canyahale.github.io/tari-auction-house/ — Live mode reads the
  real auction straight from the chain.
- Current auction: `component_742a32ebb0561fb0a26e4526f104dd9a2d586db694e4919fca308410ef7eaeb2`
  — 0.5 tTARI item, reserve 0.1 tTARI, deadline epoch 13565, no bids yet.

## Layout

- `template/` — the Rust Ootle template (`tari_template_lib`). Tests 9/9 pass
  (`cargo test`): full flow with outbid refund + 99/1 split, bid guards,
  settle guards, cancel rules.
- `frontend/` — plain HTML/CSS/JS, no build step. Demo mode simulates the
  exact on-chain state machine (same check order, same error messages, same
  1% fee) with 3 seeded listings; live mode reads the real auction from the
  published template on Esmeralda.

## Build the template

```sh
cd template
cargo build --target wasm32-unknown-unknown --release
# -> target/wasm32-unknown-unknown/release/auction_house.wasm
```

Publish the `.wasm` from the Ootle wallet daemon web UI
(`http://localhost:5100`) or its JSON-RPC `transactions.publish_template`.

## Licence

MIT.
