import { PageHeader } from '../../components/ui';

export const metadata = {
  title: 'Refund and cancellation policy | SpinEase',
  description: 'How cancelling and refunds work for SpinEase online orders and in store purchases.',
};

export default function RefundsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader kicker="Legal" title="Refund and cancellation policy" sub="SpinEase Laundromat and Cafe · 7 Bajulaye Street, Shomolu, Lagos · +234 803 156 9517 · admin@spineaselaundry.com" />
      <div className="card space-y-5 text-sm leading-7 text-muted">
        <p>Plans change. Here is how cancelling and refunds work at SpinEase, for online orders and in the shop.</p>

        <section>
          <h2 className="text-lg font-semibold text-ink">Cancelling up to 4 hours before</h2>
          <p>You can cancel an online order up to 4 hours before the start time shown on your booking. You will get a full refund, or credit for a later visit if you would prefer.</p>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-ink">Less than 4 hours before, or once your wash has started</h2>
          <p>Orders cannot be cancelled or refunded within 4 hours of the start time, or once a wash has started.</p>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-ink">When something goes wrong on our side</h2>
          <p>If we cannot give you what you paid for because of us, we will reschedule your wash or give you a full refund, whichever you prefer. This covers a machine fault, a power cut, and items lost or damaged while in our care.</p>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-ink">Lost or damaged drop-off items</h2>
          <p>When you drop off, we count your items with you and write them on your drop-off list. To make a claim, the item must be on your drop-off list, you will need to show what it is worth with a receipt or the same item listed online, and you must tell us within 48 hours of collecting your laundry.</p>
          <p>We will look into it and agree a fair settlement with you, up to 3 times the price of the wash the item was in. We cannot accept claims for damage caused by items left in pockets, or by garments that are not machine-washable.</p>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-ink">If you miss your turn</h2>
          <p>If you are not here when we call you, your order stays valid for the rest of that day. We will fit you in at the next free machine.</p>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-ink">How refunds are paid</h2>
          <p>Refunds go back to the way you paid, such as your card or bank account, within 7 to 10 working days of us agreeing the refund.</p>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-ink">How to ask for a refund</h2>
          <p>Email us at admin@spineaselaundry.com or come to the counter, and give us your order number, such as A026. You can also call +234 803 156 9517.</p>
          <p>Please tell us about any problem within 48 hours, so we can look into it while it is fresh.</p>
        </section>

        <p className="text-xs">Last updated: December 2026</p>
      </div>
    </div>
  );
}
