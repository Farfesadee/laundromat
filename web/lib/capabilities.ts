export type Capability = {
  id: string;
  label: string;
  description: string;
};

export const CAPABILITIES: Capability[] = [
  {
    id: 'queue.manage',
    label: 'Run the queue',
    description: 'Start washes, move loads to the dryer, mark ready, collect, and skip.',
  },
  {
    id: 'wash.move',
    label: 'Move a wash',
    description: 'Move a wash between stages or machines, with a recorded reason.',
  },
  {
    id: 'wash.remove',
    label: 'Remove a wash',
    description: 'Take a wash out of the shop, with a recorded reason.',
  },
  {
    id: 'checkin.manage',
    label: 'Check customers in',
    description: 'Register walk-in customers and check them in for their wash.',
  },
  {
    id: 'orders.create',
    label: 'Create orders',
    description: 'Create wash orders for customers at the counter.',
  },
  {
    id: 'orders.complete',
    label: 'Complete orders',
    description: 'Close an order once every wash has been collected.',
  },
  {
    id: 'pos.sell',
    label: 'Sell products',
    description: 'Sell coffee, latte, espresso, drinks, and other catalogue items.',
  },
  {
    id: 'payments.collect',
    label: 'Record payments',
    description: 'Take cash, transfer, or card terminal payments and push balances.',
  },
];

export const CAPABILITY_IDS = CAPABILITIES.map((item) => item.id);

export function hasCapability(
  capabilities: string[] | undefined | null,
  id: string,
): boolean {
  return Boolean(capabilities && capabilities.includes(id));
}
