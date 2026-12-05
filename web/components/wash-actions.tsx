'use client';

import { useState } from 'react';
import { Badge } from './ui';
import { CloseIcon } from './icons';

const TARGETS = [
  { id: 'queued', label: 'Back to queue' },
  { id: 'washing', label: 'Washing' },
  { id: 'wash_done', label: 'Wash done' },
  { id: 'drying', label: 'Drying' },
  { id: 'ready', label: 'Ready for collection' },
  { id: 'collected', label: 'Collected' },
];

function Shell({
  title,
  sub,
  onClose,
  children,
}: {
  title: string;
  sub: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-ink/40 p-4 sm:items-center"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-line bg-white p-5 shadow-xl rise sm:p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="eyebrow">Wash control</p>
            <h2 className="display mt-1 text-xl text-ink">{title}</h2>
            <p className="mt-1 text-xs leading-5 text-muted">{sub}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line text-muted transition hover:text-ink"
            aria-label="Close"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function WashMoveDialog({
  wash,
  machines,
  busy,
  onClose,
  onSave,
}: {
  wash: any;
  machines: any[];
  busy: boolean;
  onClose: () => void;
  onSave: (body: { status: string; machine_id?: string; reason: string }) => void;
}) {
  const nextTarget =
    wash.status === 'queued' || wash.status === 'grace'
      ? 'washing'
      : wash.status === 'washing'
        ? 'wash_done'
        : wash.status === 'wash_done'
          ? 'drying'
          : wash.status === 'drying'
            ? 'ready'
            : wash.status === 'ready'
              ? 'collected'
              : 'queued';
  const [status, setStatus] = useState(nextTarget);
  const [machineId, setMachineId] = useState('');
  const [reason, setReason] = useState('');

  const kind = status === 'washing' ? 'washer' : status === 'drying' ? 'dryer' : '';
  const choices = kind
    ? machines.filter((machine) => machine.kind === kind && machine.status !== 'error' && machine.status !== 'maintenance')
    : [];

  return (
    <Shell
      title={`Move ${wash.unit_no}`}
      sub="Choose the stage this wash should be in. The reason is saved in the audit trail."
      onClose={onClose}
    >
      <div className="mt-4 flex items-center gap-2">
        <span className="text-xs text-muted">Current stage</span>
        <Badge status={wash.status} />
      </div>

      <div className="mt-4">
        <label className="label mb-1.5 block" htmlFor="move-stage">Move to</label>
        <select
          id="move-stage"
          className="input"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setMachineId('');
          }}
        >
          {TARGETS.filter((target) => target.id !== wash.status).map((target) => (
            <option key={target.id} value={target.id}>{target.label}</option>
          ))}
        </select>
      </div>

      {kind && (
        <div className="mt-3">
          <label className="label mb-1.5 block" htmlFor="move-machine">
            {kind === 'washer' ? 'Washer' : 'Dryer'}
          </label>
          <select
            id="move-machine"
            className="input"
            value={machineId}
            onChange={(event) => setMachineId(event.target.value)}
          >
            <option value="">First available {kind}</option>
            {choices.map((machine) => (
              <option key={machine.id} value={machine.id}>
                {machine.label} ({machine.status})
              </option>
            ))}
          </select>
          {choices.length === 0 && (
            <p className="mt-1.5 text-xs text-[#8d3f36]">
              No {kind} is available. Free one first, then move this wash.
            </p>
          )}
        </div>
      )}

      <div className="mt-3">
        <label className="label mb-1.5 block" htmlFor="move-reason">Reason</label>
        <textarea
          id="move-reason"
          className="input min-h-[84px]"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="For example: customer asked for a different washer"
          maxLength={400}
        />
      </div>

      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button
          type="button"
          className="btn"
          disabled={busy || !reason.trim() || (Boolean(kind) && choices.length === 0)}
          onClick={() => onSave({ status, machine_id: machineId || undefined, reason: reason.trim() })}
        >
          {busy ? 'Moving...' : 'Move wash'}
        </button>
      </div>
    </Shell>
  );
}

export function WashRemoveDialog({
  wash,
  busy,
  onClose,
  onSave,
}: {
  wash: any;
  busy: boolean;
  onClose: () => void;
  onSave: (body: { reason: string }) => void;
}) {
  const [reason, setReason] = useState('');
  return (
    <Shell
      title={`Remove ${wash.unit_no}`}
      sub="This takes the wash out of the live queue. The order and any payments stay on record."
      onClose={onClose}
    >
      <div className="mt-4 rounded-xl border border-[#e7c9c4] bg-[#fbefed] p-3 text-sm leading-6 text-[#8d3f36]">
        The customer will see this wash as removed. Use this when the wash should not continue in the shop.
      </div>
      <div className="mt-4">
        <label className="label mb-1.5 block" htmlFor="remove-reason">Reason</label>
        <textarea
          id="remove-reason"
          className="input min-h-[84px]"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="For example: duplicate booking, customer left, or machine fault"
          maxLength={400}
        />
      </div>
      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" className="btn btn-ghost" onClick={onClose}>Keep wash</button>
        <button
          type="button"
          className="btn border-[#b45b4e] bg-[#b45b4e] text-white hover:bg-[#9c4a3e]"
          disabled={busy || !reason.trim()}
          onClick={() => onSave({ reason: reason.trim() })}
        >
          {busy ? 'Removing...' : 'Remove wash'}
        </button>
      </div>
    </Shell>
  );
}
