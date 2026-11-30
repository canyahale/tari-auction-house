use tari_template_lib::prelude::*;

#[template]
mod auction_house {
    use super::*;
    // Note: `Consensus` comes from the prelude. Do NOT import it as
    // `tari_template_lib::consensus::Consensus` — the `consensus` module is
    // private; only the struct is re-exported (at the crate root + prelude).

    /// One auction: a seller lists an item (any resource), bidders bid in the
    /// fee resource (tTARI), and anyone can settle once the deadline passes.
    /// The highest bidder gets the item, the seller gets the winning bid
    /// minus a 1% house fee, and outbid bidders are refunded immediately.
    pub struct Auction {
        /// Vault holding the listed item (exactly one resource type).
        item_vault: Vault,
        /// Vault holding the current highest bid (fee resource only).
        bid_vault: Vault,
        /// The resource bids are paid in (tTARI on Esmeralda).
        fee_resource: ResourceAddress,
        /// Minimum amount for the first bid.
        reserve_price: Amount,
        /// Epoch at which bidding closes; settlement needs epoch >= deadline.
        deadline_epoch: u64,
        /// Where the seller receives the winning bid (minus fee).
        seller_payout: ComponentManager,
        /// Where the 1% house fee goes.
        fee_recipient: ComponentManager,
        /// Current highest bid (zero until the first bid).
        highest_bid: Amount,
        /// Current highest bidder, if any.
        highest_bidder: Option<Bidder>,
        /// True once settled or cancelled; the item and bid vaults are empty then.
        settled: bool,
    }

    pub struct Bidder {
        pubkey: RistrettoPublicKeyBytes,
        payout_to: ComponentManager,
    }

    impl Auction {
        /// Lists an item for auction. The caller (seller) deposits the item
        /// and becomes the component owner, so `cancel` is seller-only.
        ///
        /// # Panics
        ///
        /// Panics if the item bucket is empty or the deadline is not in the
        /// future.
        pub fn new(
            item: Bucket,
            fee_resource: ResourceAddress,
            reserve_price: Amount,
            deadline_epoch: u64,
            seller_payout: ComponentAddress,
            fee_recipient: ComponentAddress,
        ) -> Component<Self> {
            assert!(!item.is_empty(), "Item bucket must not be empty");
            assert!(
                deadline_epoch > Consensus::current_epoch(),
                "Deadline must be in the future"
            );

            // Only `bid` and `settle` are public. Everything else (notably
            // `cancel`) stays owner-only by default, i.e. seller-only.
            let access_rules = ComponentAccessRules::new()
                .method("bid", rule![allow_all])
                .method("settle", rule![allow_all]);

            Component::new(Self {
                item_vault: Vault::from_bucket(item),
                bid_vault: Vault::new_empty(fee_resource),
                fee_resource,
                reserve_price,
                deadline_epoch,
                seller_payout: ComponentManager::get(seller_payout),
                fee_recipient: ComponentManager::get(fee_recipient),
                highest_bid: Amount::from(0u64),
                highest_bidder: None,
                settled: false,
            })
            .with_access_rules(access_rules)
            .create()
        }

        /// Places a bid. The payment must be in the fee resource and exceed
        /// the current highest bid (and meet the reserve on the first bid).
        /// The previous highest bidder is refunded immediately.
        ///
        /// Callable by: anyone
        ///
        /// # Panics
        ///
        /// Panics if the auction is settled or has ended, if the payment is
        /// in the wrong resource, or if the bid does not beat the current
        /// highest bid (or the reserve, for the first bid).
        pub fn bid(&mut self, payment: Bucket, payout_to: ComponentAddress) {
            assert!(!self.settled, "Auction already settled");
            assert!(
                Consensus::current_epoch() < self.deadline_epoch,
                "Auction has ended"
            );
            assert!(
                payment.resource_address() == self.fee_resource,
                "Payment must be in the fee resource"
            );

            let amount = payment.amount();
            assert!(
                amount > self.highest_bid,
                "Bid must exceed the current highest bid"
            );
            if self.highest_bidder.is_none() {
                assert!(
                    amount >= self.reserve_price,
                    "First bid must meet the reserve price"
                );
            }

            // Refund the previous highest bidder straight away, so the bid
            // vault always holds exactly the current highest bid.
            if let Some(prev) = self.highest_bidder.take() {
                let refund = self.bid_vault.withdraw(self.highest_bid);
                prev.payout_to.invoke("deposit", args![refund]);
            }

            let bidder = CallerContext::transaction_signer_public_key();
            self.bid_vault.deposit(payment);
            self.highest_bid = amount;
            self.highest_bidder = Some(Bidder {
                pubkey: bidder,
                payout_to: ComponentManager::get(payout_to),
            });

            emit_event(
                "BidPlaced",
                metadata![
                    "bidder" => bidder.to_string(),
                    "amount" => amount.to_string(),
                ],
            );
        }

        /// Settles the auction after the deadline. With a winner: the item
        /// goes to the winner, 99% of the winning bid goes to the seller and
        /// 1% to the fee recipient. With no bids: the item returns to the
        /// seller.
        ///
        /// Callable by: anyone (after the deadline)
        ///
        /// # Panics
        ///
        /// Panics if the auction is already settled or the deadline has not
        /// passed yet.
        pub fn settle(&mut self) {
            assert!(!self.settled, "Auction already settled");
            assert!(
                Consensus::current_epoch() >= self.deadline_epoch,
                "Auction has not ended yet"
            );
            self.settled = true;

            match self.highest_bidder.take() {
                Some(winner) => {
                    let item = self.item_vault.withdraw_all();
                    winner.payout_to.invoke("deposit", args![item]);

                    let fee = self.highest_bid / Amount::from(100u64);
                    let seller_share = self.highest_bid - fee;
                    if !fee.is_zero() {
                        let fee_bucket = self.bid_vault.withdraw(fee);
                        self.fee_recipient.invoke("deposit", args![fee_bucket]);
                    }
                    let seller_bucket = self.bid_vault.withdraw(seller_share);
                    self.seller_payout.invoke("deposit", args![seller_bucket]);

                    emit_event(
                        "Settled",
                        metadata![
                            "winner" => winner.pubkey.to_string(),
                            "amount" => self.highest_bid.to_string(),
                        ],
                    );
                }
                None => {
                    let item = self.item_vault.withdraw_all();
                    self.seller_payout.invoke("deposit", args![item]);
                    emit_event("Settled", metadata!["winner" => "none"]);
                }
            }
        }

        /// Cancels the auction and returns the item to the seller. Only
        /// possible before any bid has been placed.
        ///
        /// Callable by: the seller (component owner)
        ///
        /// # Panics
        ///
        /// Panics if the auction is already settled or a bid has been placed.
        pub fn cancel(&mut self) {
            assert!(!self.settled, "Auction already settled");
            assert!(
                self.highest_bidder.is_none(),
                "Cannot cancel after bids have been placed"
            );
            self.settled = true;

            let item = self.item_vault.withdraw_all();
            self.seller_payout.invoke("deposit", args![item]);

            emit_event("Cancelled", metadata![]);
        }
    }
}
