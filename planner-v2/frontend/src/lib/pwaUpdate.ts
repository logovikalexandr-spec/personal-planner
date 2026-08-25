export class PwaUpdateGate {
  private ready = false;
  private listeners = new Set<() => void>();

  markReady(): void {
    this.ready = true;
    for (const listener of this.listeners) listener();
    this.listeners.clear();
  }

  wait(timeoutMs: number): Promise<boolean> {
    if (this.ready) return Promise.resolve(true);

    return new Promise((resolve) => {
      const done = () => {
        window.clearTimeout(timer);
        this.listeners.delete(done);
        resolve(true);
      };
      const timer = window.setTimeout(() => {
        this.listeners.delete(done);
        resolve(false);
      }, timeoutMs);
      this.listeners.add(done);
    });
  }
}
