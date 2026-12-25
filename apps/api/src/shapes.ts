import { FAILURE_TYPES } from '@nw/core';
import { z } from 'zod';

export const failureType = z.enum(FAILURE_TYPES).nullable();

export const incidentBrief = z.object({
  id: z.number(),
  siteId: z.number().nullable(),
  /** Empty for a problem with Night Watch itself. */
  siteName: z.string().nullable(),
  startedAt: z.date(),
  endedAt: z.date().nullable(),
  saw: z.string(),
});
