const TRUNCATED_NOTE = 'Warning: 50-page scan limit reached — some pledges may not be included.';

/** `countOf(1, 'hull')` is "1 hull"; `countOf(2, 'hull')` is "2 hulls". */
export function countOf(count, noun) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

export function formatRelativeTime(isoString, nowMs = Date.now()) {
  const ts = Date.parse(isoString || '');
  if (!Number.isFinite(ts)) return '';
  const seconds = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (seconds < 45) return 'Just now';
  if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))}m ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)}h ago`;
  if (seconds < 86400 * 30) return `${Math.round(seconds / 86400)}d ago`;
  return new Date(ts).toLocaleDateString();
}

/** Says why a scan gave no ships to use, or returns null when it did. */
export function describeScanProblem(scan) {
  if (scan.status === 'signed-out') {
    return {
      message:
        'RSI sign-in required — sign in to your RSI account, reload My Hangar, and try again.',
      tone: 'error',
    };
  }
  if (scan.status === 'interrupted') {
    return {
      message: `RSI stopped responding on page ${scan.page}, so nothing was synced or exported. Wait a minute and try again.`,
      tone: 'error',
    };
  }
  if (scan.ships.length > 0) return null;
  if (scan.totalBlocks > 0) {
    return {
      message: `Scanned ${countOf(scan.totalBlocks, 'pledge')}, but no ships were found (only non-ship items such as paints, flair, or upgrades).`,
      tone: 'warn',
    };
  }
  return {
    message: 'Your RSI My Hangar appears empty — no ship pledges were found.',
    tone: 'warn',
  };
}

export function describeSync({ shipCount, pagesScanned, truncated, host, glassLabel, glass }) {
  const summary = `Synced ${countOf(shipCount, 'ship')} (${countOf(pagesScanned, 'page')}) to ${host}`;
  const note = truncated ? ` ${TRUNCATED_NOTE}` : '';
  if (glass === 'failed') {
    return {
      message: `${summary}, but ${glassLabel} did not respond. Click the Desktop card to retry.${note}`,
      tone: 'warn',
    };
  }
  const destinations = glass === 'synced' ? `${summary} + ${glassLabel}` : summary;
  return truncated
    ? { message: `${destinations} (opened in background tab).${note}`, tone: 'warn' }
    : { message: `${destinations}!`, tone: 'ok' };
}

export function describeGlassRetry({ shipCount, truncated, glassLabel, pushed }) {
  if (!pushed) {
    return {
      message: `${glassLabel} still did not respond on 127.0.0.1:47110. Start ${glassLabel} and click Retry.`,
      tone: 'warn',
    };
  }
  const message = `Synced ${countOf(shipCount, 'ship')} to ${glassLabel}!`;
  return truncated
    ? { message: `${message} ${TRUNCATED_NOTE}`, tone: 'warn' }
    : { message, tone: 'ok' };
}

export function describeExport({ shipCount, filename, truncated, fromCache }) {
  const message = `Exported ${countOf(shipCount, fromCache ? 'cached ship' : 'ship')} to ${filename}`;
  return truncated
    ? { message: `${message}. ${TRUNCATED_NOTE}`, tone: 'warn' }
    : { message, tone: 'ok' };
}
