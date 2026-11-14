// Owner: Mohy (reqs 65, 68). Shared formatting for the removal-request pages.
export const formatDateTime = (value) =>
  value
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(value),
      )
    : '—'
