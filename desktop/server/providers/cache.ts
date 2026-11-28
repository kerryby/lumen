export class TtlCache<T> {
    private readonly entries = new Map<string, { value: T; expiresAt: number }>();
    private readonly maxEntries: number;

    constructor(maxEntries = 200) {
        this.maxEntries = maxEntries;
    }

    get(key: string): T | undefined {
        const entry = this.entries.get(key);
        if (!entry) {
            return undefined;
        }
        if (entry.expiresAt <= Date.now()) {
            this.entries.delete(key);
            return undefined;
        }
        return entry.value;
    }

    set(key: string, value: T, ttlMs: number): void {
        if (this.entries.size >= this.maxEntries) {
            const oldest = this.entries.keys().next().value;
            if (oldest !== undefined) {
                this.entries.delete(oldest);
            }
        }
        this.entries.set(key, { value, expiresAt: Date.now() + ttlMs });
    }

    delete(key: string): void {
        this.entries.delete(key);
    }
}
