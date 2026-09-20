/**
 * pino-roll ships no TypeScript declarations. Only the subset of its API that the logger uses is
 * declared here; see the package README for the full list.
 */
declare module 'pino-roll' {
  export interface PinoRollOptions {
    /** Absolute path without the numbered suffix; files are written as `<file>.<n><extension>`. */
    file: string;
    /** Maximum size of a file before rolling, e.g. `'50m'`. */
    size?: string | number;
    /** Time-based rolling: `'daily'`, `'hourly'` or a number of milliseconds. */
    frequency?: string | number;
    /** File extension appended after the number, e.g. `'.jsonl'`. */
    extension?: string;
    /** Number of rolled files to keep in addition to the current one. */
    limit?: { count?: number; removeOtherLogFiles?: boolean };
    /** Maintain a `current.log` symlink (unreliable on Windows; not used). */
    symlink?: boolean;
    dateFormat?: string;
    /** Create the directory when missing. */
    mkdir?: boolean;
    /** Synchronous writes. */
    sync?: boolean;
  }

  /** The SonicBoom stream returned by `build`. */
  export interface PinoRollStream {
    write(msg: string): boolean;
    flush(cb?: (err?: Error | null) => void): void;
    flushSync(): void;
    end(): void;
    destroy(): void;
    on(event: string, listener: (...args: unknown[]) => void): this;
    once(event: string, listener: (...args: unknown[]) => void): this;
  }

  export default function build(options: PinoRollOptions): Promise<PinoRollStream>;
}
