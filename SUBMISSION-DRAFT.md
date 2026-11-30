# Tari November Build Contest — submission draft (forum reply)

**Status:** DRAFT — prepared Fri 27 Nov 2026. Do NOT post yet: fill in the
four bracketed items, then reply to the contest thread.
**Deadline:** Tue 1 Dec 2026 00:00 UTC (01:00 WAT).
**Thread:** https://community.tari.com/t/november-build-contest-thread-mvp/520
**Rules:** https://community.tari.com/t/ootle-launch-date-and-launch-contest-rules/323

## Reply text (copy-paste, fill brackets first)

**Auction House — a real marketplace for Tari assets (Ootle MVP)**

List any Tari asset (an NFT or a fungible amount) for auction. Bidders bid
in tTARI. When the deadline passes, anyone can settle: the highest bidder
gets the asset, the seller gets the winning bid minus a 1% house fee, and
outbid bidders are refunded immediately the moment they are outbid — no
waiting for settlement.

- Code: [PUBLIC REPO LINK — not yet created; publish the template + frontend under MIT first]
- App: [APP LINK — not yet deployed; deploy frontend/ on the Vercel account Isaiah picks, not blessed-649]
- Description: one component = one auction. `new` lists an item with a
  reserve price and deadline epoch; `bid` refunds the previous highest
  bidder instantly; `settle` splits the winning bid 99% seller / 1% house
  fee after the deadline; `cancel` is seller-only before any bid.
  Template tests 9/9 pass; frontend verified 54/54 in demo mode, which
  simulates the exact on-chain state machine (same check order, same error
  messages, same 1% fee). Live mode is an honest not-connected stub until
  the template is published to Esmeralda.
- Tari payment address: [ISAIAH'S TARI PAYMENT ADDRESS — needed from him]
- Social post: [LINK TO HIS POST — Bluesky / Reddit / Medium / YouTube]

Built with the Ootle template (`tari_template_lib`), plain HTML/CSS/JS
frontend, no build step, mobile-first. Licence: MIT.

## What is still blocking this (all from design.md, unchanged since 18 Nov)

1. Publish the template to Esmeralda — manual wallet-UI step at
   localhost:5100, needs a computer. Esmeralda resets wipe published
   templates (last reset 2 Nov), so budget a republish if it resets again.
2. Deploy the frontend — Vercel account choice still unanswered. Isaiah's
   accounts: isaiah-c1e0, gavel6, ownguard9. Do NOT use blessed-649
   (Christian's, currently connected).
3. Isaiah's Tari payment address + his social announcement post.

## Facts used (do not invent)

- Prizes 1,750,000 XTM (1st 1M / 2nd 500K / 3rd 250K). Entries must be new
  code, OSI licence (MIT suggested). Winners chosen by the Tari Council,
  announced in December.
- Test funds: community L1 faucet https://testnet-faucet.supportxtm.com/
  hands out tXTM; burn tXTM, claim tTARI. No real money on any path.
  Never burn mainnet XTM — irreversible.
