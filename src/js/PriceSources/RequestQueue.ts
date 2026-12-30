/** Runs one task at a time, with a minimum time between their starts */
export default class RequestQueue {
    #chain: Promise<void> = Promise.resolve();
    #lastStart = 0;

    constructor(private readonly interval: number) {}

    run<T>(task: () => Promise<T>): Promise<T> {
        const result = this.#chain.then(async () => {
            const wait = this.#lastStart + this.interval - Date.now();
            if (wait > 0) {
                await new Promise(resolve => setTimeout(resolve, wait));
            }
            this.#lastStart = Date.now();
            return task();
        });
        // Keep the queue alive even when a task rejects.
        this.#chain = result.then(() => undefined, () => undefined);
        return result;
    }
}
