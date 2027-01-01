class WindowTaskRegistry {
  constructor() {
    this.tasks = new Map();
    this.closing = new Set();
  }

  run(ownerId, cancel, operation) {
    if (this.closing.has(ownerId)) {
      throw new Error("The window is closing; new media operations are not accepted.");
    }
    let entries = this.tasks.get(ownerId);
    if (!entries) {
      entries = new Set();
      this.tasks.set(ownerId, entries);
    }

    const control = { canceled: false };
    const entry = {
      cancel: () => {
        if (control.canceled) return;
        control.canceled = true;
        try { cancel?.(); } catch {}
      },
      promise: null
    };
    entries.add(entry);

    entry.promise = Promise.resolve()
      .then(() => {
        if (control.canceled) throw new Error("Operation canceled because its window is closing.");
        return operation(control);
      })
      .finally(() => {
        entries.delete(entry);
        if (entries.size === 0) this.tasks.delete(ownerId);
      });
    return entry.promise;
  }

  async close(ownerId) {
    this.closing.add(ownerId);
    const entries = [...(this.tasks.get(ownerId) || [])];
    for (const entry of entries) entry.cancel();
    await Promise.allSettled(entries.map(entry => entry.promise));
  }

  ownerIds() {
    return [...new Set([...this.tasks.keys(), ...this.closing])];
  }
}

module.exports = { WindowTaskRegistry };
