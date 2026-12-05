import Link from 'next/link';
import { PageHeader } from '../../components/ui';

export const metadata = {
  title: 'Terms of use | SpinEase',
  description: 'Terms for using SpinEase Laundromat and Cafe, the queue and our services.',
};

export default function TermsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader kicker="Legal" title="Terms of use" sub="SpinEase Laundromat and Cafe · 7 Bajulaye Street, Shomolu, Lagos · +234 803 156 9517 · admin@spineaselaundry.com" />
      <div className="card space-y-5 text-sm leading-7 text-muted">
        <p>These terms apply when you use our website, create a SpinEase account, join our queue or buy anything from us, online or in store.</p>

        <section>
          <h2 className="text-lg font-semibold text-ink">Your account</h2>
          <p>Give us your real name, a phone number and an email address we can reach you on.</p>
          <p>Keep your password to yourself. You are responsible for orders placed from your account.</p>
          <p>You must be 18 or older to pay online.</p>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-ink">The queue</h2>
          <p>We run a live queue, not fixed time slots. Waiting times shown are estimates.</p>
          <p>Monday to Saturday, the queue opens at 7am and washes start at 9am. On Sunday, the queue opens at 9am and washes start at 10am.</p>
          <p>Please be here 10 minutes before your turn. If you are not here when called, we move to the next person.</p>
          <p>The queue closes when it reaches the last wash of the day.</p>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-ink">Paying, cancelling and refunds</h2>
          <p>Online orders are paid before they join the queue. Your order is confirmed and your place is held only once payment goes through.</p>
          <p>You can cancel an online order up to 4 hours before the start time shown on your booking, for a full refund or credit for a later visit. Our <Link href="/refunds" className="text-accent hover:underline">Refund and cancellation policy</Link> has the details.</p>
          <p>Walk-in customers join the queue at the counter and pay there after their wash, before they take their laundry home.</p>
          <p>If you miss your turn, your order stays valid for the rest of that day, and we will fit you in at the next free machine.</p>
          <p>If we cannot provide what you paid for because of a problem on our side, such as a machine fault or a power cut, we will reschedule or refund you in full.</p>
          <p>Prices are in naira and include a dry with every wash. We may change prices, but never for an order you have already paid for.</p>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-ink">Self-service</h2>
          <p>How much fits in one load depends on the size and type of your items, so bulky things like duvets take more room. A host can advise you. Please follow the machine instructions and ask a host if you are unsure.</p>
          <p>Check pockets and care labels before you wash. We are not responsible for damage caused by items left in pockets or by garments that are not machine-washable.</p>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-ink">Drop-off</h2>
          <p>We wash and dry your laundry by machine and message you when it is ready.</p>
          <p>Please tell us about delicate items or stains when you drop off. We wash everything according to its care label where one is present.</p>
          <p>When you drop off, we count your items with you and write them on your drop-off list. Please check the list before you leave. It is the record of what you handed in.</p>
          <p>If an item is lost or damaged while in our care, tell us within 48 hours of collection. To make a claim, the item must be on your drop-off list, and you will need to show what it is worth, with a receipt or the same item listed online. We will look into it and agree a fair settlement, up to 3 times the price of the wash it was in.</p>
          <p>Please collect within 7 days. If laundry is left for more than 2 months, and we have not been able to reach you, we may donate it.</p>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-ink">In the shop</h2>
          <p>Be kind to the team and to each other. We may ask anyone who is not to leave.</p>
          <p>Keep your belongings with you. We are not responsible for personal items left unattended in the lounge.</p>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-ink">Changes and the law</h2>
          <p>We may update these terms from time to time, and we will post the latest version here. These terms are governed by the laws of the Federal Republic of Nigeria.</p>
        </section>

        <p className="text-xs">Last updated: December 2026</p>
      </div>
    </div>
  );
}
