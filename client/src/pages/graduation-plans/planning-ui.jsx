import { z } from 'zod'
import FormDialog from '@/components/form/FormDialog'
import FormField from '@/components/form/FormField'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import StatusBadge from '@/components/StatusBadge'
import { GRADUATION_PLAN_STATUS_LABELS, REQUEST_DECISION_LABELS } from '@/constants'

export function Choice({ value, onChange, options, label, disabled = false }) {
  return (
    <Select
      value={value || '__none__'}
      onValueChange={(v) => onChange(v === '__none__' ? '' : v)}
      disabled={disabled}
    >
      <SelectTrigger className="w-full" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="__none__">Choose {label.toLowerCase()}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
export function PlanningStatus({ status }) {
  return (
    <StatusBadge
      label={{ ...GRADUATION_PLAN_STATUS_LABELS, ...REQUEST_DECISION_LABELS }[status] ?? status}
      tone={
        {
          draft: 'warning',
          submitted: 'info',
          accepted: 'success',
          pending: 'warning',
          approved: 'success',
          rejected: 'danger',
        }[status]
      }
    />
  )
}
const decisionSchema = z.object({
  decision: z.string().min(1, 'Choose a decision'),
  note: z.string().trim().min(1, 'Enter a response note').max(1000),
})
export function DecisionDialog({ open, onOpenChange, title, choices, onSubmit }) {
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description="Provide a response note explaining your decision."
      schema={decisionSchema}
      defaultValues={{ decision: '', note: '' }}
      onSubmit={onSubmit}
      successMessage="Decision recorded"
    >
      {(form) => (
        <>
          <FormField form={form} name="decision" label="Decision">
            {(field) => (
              <Choice
                value={field.value}
                onChange={field.onChange}
                options={choices}
                label="Decision"
              />
            )}
          </FormField>
          <FormField form={form} name="note" label="Response note">
            {(field) => <Textarea {...field} rows={4} />}
          </FormField>
        </>
      )}
    </FormDialog>
  )
}
