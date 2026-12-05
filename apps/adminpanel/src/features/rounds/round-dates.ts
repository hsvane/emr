/**
 * Date rules of a round, mirrored from the API (`checkDates` in the rounds service): a mission
 * always has surgery days; a local round may have none (check-ups or data collection only), and
 * then its screening day is required. Surgery dates go in pairs.
 */
import type { Round } from './api.js';

export interface RoundDateValues {
  type: Round['type'];
  screeningDate: string;
  surgeryStartDate: string;
  surgeryEndDate: string;
}

/** True when the round has surgery days (and so planning, the daily plan and post-op). */
export function hasSurgery(
  round: Pick<Round, 'surgeryStartDate' | 'surgeryEndDate'>,
): round is Pick<Round, 'surgeryStartDate' | 'surgeryEndDate'> & {
  surgeryStartDate: string;
  surgeryEndDate: string;
} {
  return Boolean(round.surgeryStartDate && round.surgeryEndDate);
}

/** react-hook-form `validate` rules; `message` is the "required" text. */
export function roundDateRules(message: string, screeningMessage: string) {
  const surgery =
    (other: 'surgeryStartDate' | 'surgeryEndDate') => (value: string, values: RoundDateValues) =>
      value || (values.type !== 'mission' && !values[other]) ? true : message;
  return {
    surgeryStartDate: { validate: surgery('surgeryEndDate') },
    surgeryEndDate: { validate: surgery('surgeryStartDate') },
    screeningDate: {
      validate: (value: string, values: RoundDateValues) =>
        value || values.type === 'mission' || values.surgeryStartDate ? true : screeningMessage,
    },
  };
}
