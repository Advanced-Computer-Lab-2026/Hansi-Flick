import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

// A time of day as "HH:mm" (24-hour), the format the server stores (TIME_PATTERN).
// Works directly with FormField:
//   <FormField form={form} name="startTime" label="Start time">
//     {(field) => <TimeInput {...field} />}
//   </FormField>
export default function TimeInput({ value, onChange, className, ...props }) {
  return (
    <Input
      type="time"
      step={300}
      value={value ?? ''}
      onChange={(event) => onChange?.(event.target.value)}
      className={cn('w-36 font-mono', className)}
      {...props}
    />
  )
}
