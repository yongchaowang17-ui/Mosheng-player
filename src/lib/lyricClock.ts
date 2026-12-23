import type { LyricLine } from "./lyrics";

type ClockListener = (index: number) => void;

export class LyricClock {
  private lines: LyricLine[] = [];
  private offset = 0;
  private rate = 1;
  private anchorAudioMs = 0;
  private anchorPerfMs = 0;
  private playing = false;
  private timer: number | null = null;
  private index = -1;
  private listeners = new Set<ClockListener>();

  subscribe(listener: ClockListener): () => void {
    this.listeners.add(listener);
    listener(this.index);
    return () => this.listeners.delete(listener);
  }

  setLyric(lines: LyricLine[]): void {
    this.clearTimer();
    this.lines = [...lines].sort((a, b) => a.time - b.time);
    this.index = this.findIndex(this.currentAudioMs());
    this.emit();
    if (this.playing) this.schedule();
  }

  setOffset(offset: number): void {
    this.offset = Number.isFinite(offset) ? offset : 0;
    this.resync();
  }

  setRate(rate: number): void {
    const now = this.now();
    this.anchorAudioMs = this.currentAudioMs(now);
    this.anchorPerfMs = now;
    this.rate = Number.isFinite(rate) && rate > 0 ? rate : 1;
    this.resync();
  }

  sync(currentMs: number, playing: boolean): void {
    const nextMs = Math.max(0, Number.isFinite(currentMs) ? currentMs : 0);
    const now = this.now();
    this.anchorAudioMs = nextMs;
    this.anchorPerfMs = now;
    this.playing = playing;
    this.updateIndex(nextMs);
    if (playing) {
      this.schedule();
    } else {
      this.clearTimer();
    }
  }

  play(currentMs = this.currentAudioMs()): void {
    this.sync(currentMs, true);
  }

  pause(currentMs = this.currentAudioMs()): void {
    this.sync(currentMs, false);
  }

  seek(currentMs: number): void {
    const nextMs = Math.max(0, Number.isFinite(currentMs) ? currentMs : 0);
    const now = this.now();
    this.anchorAudioMs = nextMs;
    this.anchorPerfMs = now;
    this.updateIndex(nextMs);
    if (this.playing) this.schedule();
    else this.emit();
  }

  private now(): number {
    return typeof performance !== "undefined" ? performance.now() : Date.now();
  }

  private currentAudioMs(now = this.now()): number {
    if (!this.playing) return this.anchorAudioMs;
    return this.anchorAudioMs + Math.max(0, now - this.anchorPerfMs) * this.rate;
  }

  private effectiveTime(currentMs = this.currentAudioMs()): number {
    return currentMs + this.offset;
  }

  private findIndex(currentMs: number): number {
    if (!this.lines.length) return -1;
    const effective = this.effectiveTime(currentMs);
    let low = 0;
    let high = this.lines.length - 1;
    let result = -1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (this.lines[middle].time <= effective) {
        result = middle;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }
    return result;
  }

  private updateIndex(currentMs: number): void {
    const nextIndex = this.findIndex(currentMs);
    if (nextIndex !== this.index) {
      this.index = nextIndex;
      this.emit();
    }
  }

  private resync(): void {
    const current = this.currentAudioMs();
    this.updateIndex(current);
    if (this.playing) this.schedule();
  }

  private schedule(): void {
    this.clearTimer();
    if (!this.playing || !this.lines.length) return;

    const current = this.currentAudioMs();
    const effective = this.effectiveTime(current);
    const next = this.lines.find((line) => line.time > effective);
    if (!next) return;
    const delay = Math.max(16, Math.ceil((next.time - effective) / this.rate));
    if (typeof window === "undefined") return;
    this.timer = window.setTimeout(() => {
      this.timer = null;
      if (!this.playing) return;
      this.updateIndex(this.currentAudioMs());
      this.schedule();
    }, delay);
  }

  private clearTimer(): void {
    if (this.timer !== null && typeof window !== "undefined") {
      window.clearTimeout(this.timer);
    }
    this.timer = null;
  }

  private emit(): void {
    this.listeners.forEach((listener) => listener(this.index));
  }
}
