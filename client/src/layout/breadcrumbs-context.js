import { createContext, useContext } from 'react'

// Pages set their breadcrumbs through <PageHeader breadcrumbs={...}>; the top bar
// shows them. Nobody else needs these.
export const BreadcrumbsContext = createContext({ breadcrumbs: [], setBreadcrumbs: () => {} })

export const useBreadcrumbs = () => useContext(BreadcrumbsContext)
