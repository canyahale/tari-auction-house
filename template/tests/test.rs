use tari_template_lib::prelude::*;
use tari_template_lib::types::constants::TARI_TOKEN;
use tari_template_test_tooling::{
    TemplateTest,
    crypto::RistrettoSecretKey,
    engine_types::{
        commit_result::ExecuteResult,
        virtual_substate::{VirtualSubstate, VirtualSubstateId},
    },
    support::assert_error::assert_reject_reason,
    transaction::args,
};

const TEMPLATE_NAME: &str = "Auction";
/// Amount of XTR the seller lists as the item.
const ITEM_AMOUNT: u64 = 500;
/// Minimum amount for the first bid.
const RESERVE: u64 = 100;
/// Epoch at which bidding closes.
const DEADLINE: u64 = 10;
/// XTR a funded test account starts with.
const FUNDED: u64 = 1_000_000_000;

struct Parties {
    seller: ComponentAddress,
    seller_proof: NonFungibleAddress,
    seller_secret: RistrettoSecretKey,
    house: ComponentAddress,
    bidder1: ComponentAddress,
    bidder1_proof: NonFungibleAddress,
    bidder1_secret: RistrettoSecretKey,
    bidder2: ComponentAddress,
    bidder2_proof: NonFungibleAddress,
    bidder2_secret: RistrettoSecretKey,
}

/// XTR balance of an account.
fn xtr_balance(test: &TemplateTest, account: ComponentAddress) -> Amount {
    let vaults = test
        .read_only_state_store()
        .get_vaults_for_account(account)
        .unwrap();
    vaults
        .get(&TARI_TOKEN)
        .map(|v| v.balance())
        .unwrap_or_else(Amount::zero)
}

/// Creates the seller, house (fee recipient) and two bidders, and lists an
/// auction of ITEM_AMOUNT XTR with reserve RESERVE and deadline DEADLINE.
fn setup(test: &mut TemplateTest) -> (ComponentAddress, Parties) {
    let template = test.get_template_address(TEMPLATE_NAME);

    let (seller, seller_proof, seller_secret) = test.create_funded_account();
    let (house, _, _) = test.create_funded_account();
    let (bidder1, bidder1_proof, bidder1_secret) = test.create_funded_account();
    let (bidder2, bidder2_proof, bidder2_secret) = test.create_funded_account();

    test.execute_expect_success(
        test.transaction()
            .call_method(seller, "withdraw", args![TARI_TOKEN, ITEM_AMOUNT])
            .put_last_instruction_output_on_workspace("item")
            .call_function(
                template,
                "new",
                args![
                    Workspace("item"),
                    TARI_TOKEN,
                    Amount::from(RESERVE),
                    DEADLINE,
                    seller,
                    house
                ],
            )
            .build_and_seal(&seller_secret),
        vec![seller_proof.clone()],
    );

    let (auction, _) = test
        .read_only_state_store()
        .get_components_by_template_address(template)
        .unwrap()
        .remove(0);

    (
        auction,
        Parties {
            seller,
            seller_proof,
            seller_secret,
            house,
            bidder1,
            bidder1_proof,
            bidder1_secret,
            bidder2,
            bidder2_proof,
            bidder2_secret,
        },
    )
}

/// Places a bid of `amount` XTR from `bidder` on `auction`.
fn bid(
    test: &mut TemplateTest,
    auction: ComponentAddress,
    bidder: ComponentAddress,
    bidder_proof: NonFungibleAddress,
    bidder_secret: &RistrettoSecretKey,
    amount: u64,
) -> ExecuteResult {
    test.execute_expect_success(
        test.transaction()
            .call_method(bidder, "withdraw", args![TARI_TOKEN, amount])
            .put_last_instruction_output_on_workspace("payment")
            .call_method(auction, "bid", args![Workspace("payment"), bidder])
            .build_and_seal(bidder_secret),
        vec![bidder_proof],
    )
}

fn set_epoch(test: &mut TemplateTest, epoch: u64) {
    test.set_virtual_substate(
        VirtualSubstateId::CurrentEpoch,
        VirtualSubstate::CurrentEpoch(epoch),
    );
}

fn has_event(result: &ExecuteResult, topic: &str) -> bool {
    result
        .finalize
        .events
        .iter()
        .any(|event| event.topic() == topic)
}

#[test]
fn full_flow_with_bids() {
    let mut test = TemplateTest::my_crate();
    let (auction, p) = setup(&mut test);

    // Bidder 1 bids the reserve.
    let result = bid(&mut test, auction, p.bidder1, p.bidder1_proof, &p.bidder1_secret, 150);
    assert!(has_event(&result, "Auction.BidPlaced"));

    // Bidder 2 outbids. Bidder 1 is refunded immediately.
    let result = bid(&mut test, auction, p.bidder2, p.bidder2_proof, &p.bidder2_secret, 250);
    assert!(has_event(&result, "Auction.BidPlaced"));
    assert_eq!(xtr_balance(&test, p.bidder1), Amount::from(FUNDED));

    // Settle after the deadline. Anyone can call settle; bidder 2 does it.
    set_epoch(&mut test, DEADLINE);
    let result = test.execute_expect_success(
        test.transaction()
            .call_method(auction, "settle", args![])
            .build_and_seal(&p.bidder2_secret),
        vec![],
    );
    assert!(has_event(&result, "Auction.Settled"));

    // Winner gets the item (500) on top of what is left of their funds.
    assert_eq!(
        xtr_balance(&test, p.bidder2),
        Amount::from(FUNDED - 250 + ITEM_AMOUNT)
    );
    // Seller gets 99% of the winning bid (250 - 2 fee = 248).
    assert_eq!(
        xtr_balance(&test, p.seller),
        Amount::from(FUNDED - ITEM_AMOUNT + 248)
    );
    // House gets the 1% fee (2).
    assert_eq!(xtr_balance(&test, p.house), Amount::from(FUNDED + 2));
}

#[test]
fn bid_below_reserve_fails() {
    let mut test = TemplateTest::my_crate();
    let (auction, p) = setup(&mut test);

    let reason = test.execute_expect_failure(
        test.transaction()
            .call_method(p.bidder1, "withdraw", args![TARI_TOKEN, RESERVE - 1])
            .put_last_instruction_output_on_workspace("payment")
            .call_method(auction, "bid", args![Workspace("payment"), p.bidder1])
            .build_and_seal(&p.bidder1_secret),
        vec![p.bidder1_proof],
    );
    assert_reject_reason(reason, "First bid must meet the reserve price");
}

#[test]
fn bid_must_exceed_highest() {
    let mut test = TemplateTest::my_crate();
    let (auction, p) = setup(&mut test);

    bid(&mut test, auction, p.bidder1, p.bidder1_proof, &p.bidder1_secret, 150);

    let reason = test.execute_expect_failure(
        test.transaction()
            .call_method(p.bidder2, "withdraw", args![TARI_TOKEN, 150])
            .put_last_instruction_output_on_workspace("payment")
            .call_method(auction, "bid", args![Workspace("payment"), p.bidder2])
            .build_and_seal(&p.bidder2_secret),
        vec![p.bidder2_proof],
    );
    assert_reject_reason(reason, "Bid must exceed the current highest bid");
}

#[test]
fn settle_before_deadline_fails() {
    let mut test = TemplateTest::my_crate();
    let (auction, p) = setup(&mut test);

    let reason = test.execute_expect_failure(
        test.transaction()
            .call_method(auction, "settle", args![])
            .build_and_seal(&p.seller_secret),
        vec![],
    );
    assert_reject_reason(reason, "Auction has not ended yet");
}

#[test]
fn bid_after_deadline_fails() {
    let mut test = TemplateTest::my_crate();
    let (auction, p) = setup(&mut test);

    set_epoch(&mut test, DEADLINE);

    let reason = test.execute_expect_failure(
        test.transaction()
            .call_method(p.bidder1, "withdraw", args![TARI_TOKEN, 150])
            .put_last_instruction_output_on_workspace("payment")
            .call_method(auction, "bid", args![Workspace("payment"), p.bidder1])
            .build_and_seal(&p.bidder1_secret),
        vec![p.bidder1_proof],
    );
    assert_reject_reason(reason, "Auction has ended");
}

#[test]
fn no_bids_returns_item_to_seller() {
    let mut test = TemplateTest::my_crate();
    let (auction, p) = setup(&mut test);

    set_epoch(&mut test, DEADLINE);
    let result = test.execute_expect_success(
        test.transaction()
            .call_method(auction, "settle", args![])
            .build_and_seal(&p.seller_secret),
        vec![],
    );
    assert!(has_event(&result, "Auction.Settled"));

    // The item comes back, so the seller is whole again; no fee is taken.
    assert_eq!(xtr_balance(&test, p.seller), Amount::from(FUNDED));
    assert_eq!(xtr_balance(&test, p.house), Amount::from(FUNDED));
}

#[test]
fn cancel_before_bids_returns_item() {
    let mut test = TemplateTest::my_crate();
    let (auction, p) = setup(&mut test);

    let result = test.execute_expect_success(
        test.transaction()
            .call_method(auction, "cancel", args![])
            .build_and_seal(&p.seller_secret),
        vec![p.seller_proof],
    );
    assert!(has_event(&result, "Auction.Cancelled"));
    assert_eq!(xtr_balance(&test, p.seller), Amount::from(FUNDED));
}

#[test]
fn cancel_after_bid_fails() {
    let mut test = TemplateTest::my_crate();
    let (auction, p) = setup(&mut test);

    bid(&mut test, auction, p.bidder1, p.bidder1_proof, &p.bidder1_secret, 150);

    let reason = test.execute_expect_failure(
        test.transaction()
            .call_method(auction, "cancel", args![])
            .build_and_seal(&p.seller_secret),
        vec![p.seller_proof],
    );
    assert_reject_reason(reason, "Cannot cancel after bids have been placed");
}

#[test]
fn settle_twice_fails() {
    let mut test = TemplateTest::my_crate();
    let (auction, p) = setup(&mut test);

    set_epoch(&mut test, DEADLINE);
    test.execute_expect_success(
        test.transaction()
            .call_method(auction, "settle", args![])
            .build_and_seal(&p.seller_secret),
        vec![],
    );

    let reason = test.execute_expect_failure(
        test.transaction()
            .call_method(auction, "settle", args![])
            .build_and_seal(&p.seller_secret),
        vec![],
    );
    assert_reject_reason(reason, "Auction already settled");
}
