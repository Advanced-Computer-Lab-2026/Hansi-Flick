import { useId } from 'react'
import { Controller } from 'react-hook-form'
import { Label } from '@/components/ui/label'

// One labelled form control with its hint and inline error. `children` receives
// the field props to spread onto the control:
//   <FormField form={form} name="name" label="Course name">
//     {(field) => <Input {...field} />}
//   </FormField>
// Radix Select uses value/onValueChange instead of onChange:
//   {(field) => <Select value={field.value} onValueChange={field.onChange}>...</Select>}
export default function FormField({ form, name, label, description, children }) {
  const id = useId()
  const hintId = `${id}-hint`
  const errorId = `${id}-error`

  return (
    <Controller
      control={form.control}
      name={name}
      render={({ field, fieldState: { error } }) => (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={id}>{label}</Label>
          {children({
            ...field,
            id,
            'aria-invalid': Boolean(error),
            'aria-describedby': error ? errorId : description ? hintId : undefined,
          })}
          {error ? (
            <p id={errorId} className="text-xs text-destructive">
              {error.message}
            </p>
          ) : (
            description && (
              <p id={hintId} className="text-xs text-muted-foreground">
                {description}
              </p>
            )
          )}
        </div>
      )}
    />
  )
}
