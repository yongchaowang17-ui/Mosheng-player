import type { LyricLine } from "./lyrics";

type ClockListener = (index: number) => void;

export class LyricClock {
  private lines: LyricLine[] = [];
  private offset = 0;
  private rate = 1;
  private currentMs = 0;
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
    this.currentMs = 0;
    this.playing = false;
    this.index = -1;
    this.emit();
  }

  setOffset(offset: number): void {
    this.offset = Number.isFinite(offset) ? offset : 0;
    this.resync();
  }

  setRate(rate: number): void {
    this.rate = Number.isFinite(rate) && rate > 0 ? rate : 1;
    this.resync();
  }

  sync(currentMs: number, playing: boolean): void {
    const nextMs = Math.max(0, currentMs);
    const jumped = Math.abs(nextMs - this.currentMs) > 400;
    const stateChanged = playing !== this.playing;
    this.currentMs = nextMs;
    if (stateChanged) {
      if (playing) this.play(nextMs);
      else this.pause(nextMs);
      return;
    }
    if (!playing) {
      this.updateIndex(nextMs);
      return;
    }
    if (jumped) this.schedule();
  }

  play(currentMs = this.currentMs): void {
    this.currentMs = Math.max(0, currentMs);
    this.playing = true;
    this.updateIndex(this.currentMs);
    this.schedule();
  }

  pause(currentMs = this.currentMs): void {
    this.currentMs = Math.max(0, currentMs);
    this.playing = false;
    this.clearTimer();
    this.updateIndex(this.currentMs);
  }

  seek(currentMs: number): void {
    this.currentMs = Math.max(0, currentMs);
    this.updateIndex(this.currentMs);
    if (this.playing) this.schedule();
    else this.emit();
  }

  private effectiveTime(currentMs = this.currentMs): number {
    return currentMs + this.offset;
  }

  private findIndex(currentMs: number): number {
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
    this.updateIndex(this.currentMs);
    if (this.playing) this.schedule();
  }

  private schedule(): void {
    this.clearTimer();
    if (!this.playing || !this.lines.length) return;

    const effective = this.effectiveTime();
    const next = this.lines.find((line) => line.time > effective);
    if (!next) return;
    const delay = Math.max(0, (next.time - effective) / this.rate);
    if (typeof window === "undefined") return;
    this.timer = window.setTimeout(() => {
      this.timer = null;
      if (!this.playing) return;
      this.currentMs += delay * this.rate;
      this.updateIndex(this.currentMs);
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
