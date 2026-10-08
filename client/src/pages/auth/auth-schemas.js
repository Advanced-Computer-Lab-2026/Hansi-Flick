import { z } from 'zod'
import { EMAIL_DOMAINS } from '@/constants'

// Owner: Arwa. Shared fields for the login and password-reset forms (reqs 1-2).
const GUC_DOMAINS = Object.values(EMAIL_DOMAINS)

export const gucEmail = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'Enter your GUC email')
  .email('Enter a valid email address')
  .refine(
    (value) => GUC_DOMAINS.some((domain) => value.endsWith(domain)),
    'Use your GUC email (@guc.edu.eg or @student.guc.edu.eg)',
  )

export const MIN_PASSWORD_LENGTH = 8
