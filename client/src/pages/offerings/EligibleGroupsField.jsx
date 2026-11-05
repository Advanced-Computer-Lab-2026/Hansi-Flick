import { Controller } from 'react-hook-form'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { MAJORS } from '@/constants'

const SEMESTERS = Array.from({ length: 10 }, (_, i) => i + 1)

// Electives have no fixed semester, so the administrator ticks who may take the
// offering (pre-ticked: CSEN and DMET semesters 9 and 10). Values are "MAJOR:semester".
export default function EligibleGroupsField({ form, name = 'eligibleGroups' }) {
  return (
    <Controller
      control={form.control}
      name={name}
      render={({ field, fieldState: { error } }) => {
        const selected = new Set(field.value ?? [])
        const toggle = (key, on) => {
          const next = new Set(selected)
          if (on) next.add(key)
          else next.delete(key)
          field.onChange([...next])
        }
        return (
          <fieldset className="flex flex-col gap-3 rounded-lg border bg-muted p-3">
            <legend className="px-1 text-sm font-medium">Eligible groups (elective)</legend>
            {[MAJORS.CSEN, MAJORS.DMET].map((major) => (
              <div key={major} className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="w-12 font-mono text-sm">{major}</span>
                {SEMESTERS.map((semester) => {
                  const key = `${major}:${semester}`
                  const id = `eligible-${major}-${semester}`
                  return (
                    <div key={key} className="flex items-center gap-1.5">
                      <Checkbox
                        id={id}
                        checked={selected.has(key)}
                        onCheckedChange={(checked) => toggle(key, checked === true)}
                      />
                      <Label htmlFor={id} className="font-normal">
                        {semester}
                      </Label>
                    </div>
                  )
                })}
              </div>
            ))}
            {error && <p className="text-xs text-destructive">{error.message}</p>}
          </fieldset>
        )
      }}
    />
  )
}
