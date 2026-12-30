export interface EtaSnapshot {
  currentStep: number;
  totalSteps: number;
  percent: number;
  elapsedSeconds: number;
  estimatedSecondsRemaining: number | undefined;
  speedPerSecond: number;
  speedText: string;
}

export interface EmaProgressTrackerOptions {
  /** Smoothing factor for Exponential Moving Average (0 < alpha <= 1). Higher reacts faster to recent pages. */
  alpha?: number;
  /** Unit suffix shown in speedText (e.g. 'صفحة/ث' or 'p/s'). */
  unitLabel?: string;
}

/**
 * Tracks step throughput using an Exponential Moving Average (EMA) over recent steps
 * so ETA adapts quickly when PDF pages vary between light text and heavy scans.
 */
export class EmaProgressTracker {
  private readonly totalSteps: number;
  private readonly alpha: number;
  private readonly unitLabel: string;
  private readonly startedAt: number;
  private lastTime: number;
  private lastStep: number;
  private emaRate: number | null = null;

  constructor(totalSteps: number, options: EmaProgressTrackerOptions = {}) {
    this.totalSteps = Math.max(0, totalSteps);
    this.alpha = Math.min(1, Math.max(0.05, options.alpha ?? 0.3));
    this.unitLabel = options.unitLabel ?? 'صفحة/ث';
    this.startedAt = performance.now();
    this.lastTime = this.startedAt;
    this.lastStep = 0;
  }

  record(currentStep: number): EtaSnapshot {
    const now = performance.now();
    const clampedStep = Math.max(0, this.totalSteps > 0 ? Math.min(this.totalSteps, currentStep) : currentStep);
    const elapsedSeconds = Math.max(0, (now - this.startedAt) / 1000);
    const deltaSteps = clampedStep - this.lastStep;
    const deltaSeconds = (now - this.lastTime) / 1000;

    if (deltaSteps > 0 && deltaSeconds >= 0.01) {
      const instantRate = deltaSteps / deltaSeconds;
      this.emaRate =
        this.emaRate === null
          ? instantRate
          : this.alpha * instantRate + (1 - this.alpha) * this.emaRate;
      this.lastTime = now;
      this.lastStep = clampedStep;
    } else if (clampedStep > 0 && elapsedSeconds > 0 && this.emaRate === null) {
      this.emaRate = clampedStep / elapsedSeconds;
    }

    const avgRate = clampedStep > 0 && elapsedSeconds > 0 ? clampedStep / elapsedSeconds : 0;
    const effectiveRate = this.emaRate !== null && this.emaRate > 0 ? this.emaRate : avgRate;
    const remaining = Math.max(0, this.totalSteps - clampedStep);
    const estimatedSecondsRemaining =
      this.totalSteps > 0 && effectiveRate > 0
        ? remaining === 0
          ? 0
          : remaining / effectiveRate
        : undefined;

    const percent =
      this.totalSteps > 0
        ? Math.min(100, Math.round((clampedStep / this.totalSteps) * 100))
        : 0;

    const roundedSpeed = effectiveRate >= 10 ? effectiveRate.toFixed(0) : effectiveRate.toFixed(1);
    const speedText = effectiveRate > 0 ? `${roundedSpeed} ${this.unitLabel}` : '';

    return {
      currentStep: clampedStep,
      totalSteps: this.totalSteps,
      percent,
      elapsedSeconds,
      estimatedSecondsRemaining,
      speedPerSecond: effectiveRate,
      speedText,
    };
  }
}
