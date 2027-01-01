export const VERIFICATION_NET_VOTES_THRESHOLD = 1000;

export interface VerificationProgress {
  threshold: number;
  netVotes: number;
  formattedNetVotes: string;
  progressRatio: number;
  remainingVotes: number;
  isVerified: boolean;
  isManualOverride: boolean;
}

export function formatNetVotes(netVotes: number): string {
  if (netVotes > 0) {
    return `+${netVotes}`;
  }
  return String(netVotes);
}

/**
 * Computes a user's progress toward automatic verification (+1000 net votes).
 */
export function getVerificationProgress(
  netVotes: number,
  isVerified: boolean,
): VerificationProgress {
  const safeNetVotes = Number.isFinite(netVotes) ? Math.trunc(netVotes) : 0;
  const clamped = Math.max(
    0,
    Math.min(safeNetVotes, VERIFICATION_NET_VOTES_THRESHOLD),
  );
  const progressRatio = clamped / VERIFICATION_NET_VOTES_THRESHOLD;
  const remainingVotes = Math.max(
    0,
    VERIFICATION_NET_VOTES_THRESHOLD - safeNetVotes,
  );
  const meetsThreshold = safeNetVotes >= VERIFICATION_NET_VOTES_THRESHOLD;

  return {
    threshold: VERIFICATION_NET_VOTES_THRESHOLD,
    netVotes: safeNetVotes,
    formattedNetVotes: formatNetVotes(safeNetVotes),
    progressRatio,
    remainingVotes,
    isVerified,
    isManualOverride: isVerified !== meetsThreshold,
  };
}
