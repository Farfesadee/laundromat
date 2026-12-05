'use client';

import { CounterPanel } from '../../../components/counter-panel';
import { PageHeader } from '../../../components/ui';

export default function POS() {
  return (
    <div>
      <PageHeader
        kicker="Counter"
        title="Take an order"
        sub="Find the customer, add washes and drinks, then take payment. Every sale creates a normal order and queue entry."
      />
      <CounterPanel />
    </div>
  );
}
