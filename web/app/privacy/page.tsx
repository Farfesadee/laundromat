import { PageHeader } from '../../components/ui';

export const metadata = {
  title: 'Privacy policy | SpinEase',
  description: 'How SpinEase Laundromat and Cafe collects, uses and protects your information.',
};

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader kicker="Legal" title="Privacy policy" sub="SpinEase Laundromat and Cafe · 7 Bajulaye Street, Shomolu, Lagos · +234 803 156 9517 · admin@spineaselaundry.com" />
      <div className="card space-y-5 text-sm leading-7 text-muted">
        <p>We collect only what we need to run your laundry smoothly, and we look after it in line with the Nigeria Data Protection Act 2023.</p>

        <section>
          <h2 className="text-lg font-semibold text-ink">What we collect</h2>
          <p>Your full name and the name you would like us to call you.</p>
          <p>Your phone number and email address.</p>
          <p>Your orders and queue history: what you bought, when, how much you spent and how you paid.</p>
          <p>Payment confirmations from our payment provider. We never see or store your full card details.</p>
          <p>Basic technical information, such as your browser type, to keep the site working and secure.</p>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-ink">Why we use it</h2>
          <p>To manage your account, your place in the queue and your orders.</p>
          <p>To message you when it is your turn or your laundry is ready.</p>
          <p>To show you your wash history and what you have spent.</p>
          <p>To send you occasional news and offers, only if you agree. You can stop these at any time.</p>
          <p>To keep proper business and tax records.</p>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-ink">Who we share it with</h2>
          <p>We do not sell your information. We share it only with service providers who help us run SpinEase, such as our payment provider, our messaging provider and our website and booking system host, and only for the purposes above. We will also share it if the law requires us to.</p>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-ink">How long we keep it</h2>
          <p>We keep your account information while your account is open. We keep order and payment records for six years for tax purposes, then delete them.</p>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-ink">Your rights</h2>
          <p>You can ask to see the information we hold about you, correct it, delete your account, or stop us using it for news and offers. Call us on +234 803 156 9517, email admin@spineaselaundry.com, or visit us at 7 Bajulaye Street, Shomolu, Lagos. If you are not happy with how we handle your information, you can complain to the Nigeria Data Protection Commission.</p>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-ink">Cookies and storage</h2>
          <p>Our site uses your browser's storage to remember small things, such as the name you would like us to call you. We do not use advertising cookies.</p>
        </section>

        <p className="text-xs">Last updated: December 2026</p>
      </div>
    </div>
  );
}
