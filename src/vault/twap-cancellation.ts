/** The two independent acknowledgements needed before a TWAP can read as cancelled. */
export type TwapStopState = 'pending' | 'unconfirmed' | 'confirmed';

/** Scoped to the schedule and vault; a local result must not apply on another chain or vault. */
export const twapStopKey = (network: string, vault: string, appData: string): string =>
  `twap.stop:${network}:${vault.toLowerCase()}:${appData.toLowerCase()}`;

export type TwapCancellationStage = 'parts_submit' | 'parts_unknown' | 'parts_reverted' | 'schedule_unknown';

export class TwapCancellationError extends Error {
  readonly stage: TwapCancellationStage;

  constructor(stage: TwapCancellationStage, detail?: string) {
    super(
      stage === 'parts_submit' ? (detail ?? 'Could not submit the on-chain cancellation.') :
      stage === 'parts_unknown' ? 'On-chain cancellation is not confirmed; the schedule stop was not requested.' :
      stage === 'parts_reverted' ? 'On-chain cancellation reverted; the schedule stop was not requested.' :
      `Bitty has not confirmed stopping the TWAP schedule${detail ? ` (${detail})` : ''}.`,
    );
    this.name = 'TwapCancellationError';
    this.stage = stage;
  }
}

/**
 * A relay hash is submission, not completion. Only a successful receipt permits the DELETE.
 * A rejected or non-2xx DELETE has an unknown server outcome; this function never retries it.
 */
export async function runTwapCancellation(o: {
  openPartUids: readonly string[];
  submitParts: () => Promise<string>;
  waitForReceipt: (hash: string) => Promise<{status: string}>;
  deleteSchedule: () => Promise<{ok: boolean; status: number}>;
  onSubmitted?: (hash: string) => void;
  onPartsConfirmed?: () => void;
  onDeleteStarted?: () => void;
}): Promise<void> {
  if (o.openPartUids.length > 0) {
    let hash: string;
    try {
      hash = await o.submitParts();
    } catch (e) {
      throw new TwapCancellationError('parts_submit', String((e as Error)?.message ?? e));
    }
    o.onSubmitted?.(hash);
    let receipt: {status: string};
    try {
      receipt = await o.waitForReceipt(hash);
    } catch {
      throw new TwapCancellationError('parts_unknown');
    }
    if (receipt.status !== 'success') throw new TwapCancellationError('parts_reverted');
    o.onPartsConfirmed?.();
  }

  o.onDeleteStarted?.();
  let response: {ok: boolean; status: number};
  try {
    response = await o.deleteSchedule();
  } catch {
    throw new TwapCancellationError('schedule_unknown');
  }
  if (!response.ok) throw new TwapCancellationError('schedule_unknown', `HTTP ${response.status}`);
}
