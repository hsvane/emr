/**
 * Release identifier stamped on every log line and exposed by `/health/ready` (spec §17.1).
 * It is build metadata, not configuration: CI sets `MJOLNIR_RELEASE` to the commit or tag,
 * otherwise the package version is used.
 */
import { createRequire } from 'node:module';

const pkg = createRequire(import.meta.url)('../package.json') as { version: string };

export const RELEASE: string = process.env.MJOLNIR_RELEASE?.trim() || pkg.version;
