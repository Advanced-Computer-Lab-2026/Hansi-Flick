import { useEffect } from 'react'
import { useBreadcrumbs } from '@/layout/breadcrumbs-context'

// The top of every page: title, optional details line, actions on the right.
// Breadcrumbs appear in the top bar; list the parents, the title is added last.
//
//   <PageHeader
//     title="Yara Mostafa"
//     breadcrumbs={[{ label: 'Advising students', to: '/advising-students' }]}
//     meta={<span className="font-mono">64-12345</span>}
//     actions={<Button>Continue draft</Button>}
//   />
export default function PageHeader({ title, breadcrumbs = [], meta, actions }) {
  const { setBreadcrumbs } = useBreadcrumbs()

  // Serialized so a new array with the same crumbs doesn't re-run the effect.
  const trail = JSON.stringify([...breadcrumbs, { label: title }])
  useEffect(() => {
    setBreadcrumbs(JSON.parse(trail))
  }, [trail, setBreadcrumbs])

  return (
    <div className="flex flex-wrap items-end justify-between gap-6">
      <div className="flex min-w-0 flex-col gap-2">
        <h1 className="text-4xl leading-tight font-semibold tracking-tight">{title}</h1>
        {meta && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
            {meta}
          </div>
        )}
      </div>
      {actions && <div className="flex flex-wrap gap-2.5">{actions}</div>}
    </div>
  )
}
