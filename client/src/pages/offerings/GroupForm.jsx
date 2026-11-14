import FormSheet from '@/components/form/FormSheet'
import api from '@/lib/api'
import GroupFields from './GroupFields'
import { blankGroup, groupDefaults, groupSchema, groupTypes } from './offering-helpers'

export default function GroupForm({ open, onOpenChange, offering, group, onSaved }) {
  const type = groupTypes(offering.course)[0]
  const nextNumber =
    Math.max(0, ...offering.groups.filter((g) => g.slotType === type).map((g) => g.groupNumber)) + 1
  const defaults = group ? groupDefaults(group) : blankGroup(offering.course, type, nextNumber)
  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title={group ? 'Edit group' : 'Add group'}
      description={`${offering.course.code} — ${offering.course.name}. Students attend all meetings of their selected group.`}
      schema={groupSchema}
      defaultValues={defaults}
      submitLabel={group ? 'Save changes' : 'Add group'}
      successMessage={group ? 'Group updated' : 'Group added'}
      onSubmit={async (values) => {
        const path = `/course-offerings/${offering._id}/groups`
        const { data } = group
          ? await api.patch(`${path}/${group._id}`, values)
          : await api.post(path, values)
        onSaved(data)
      }}
    >
      {(form) => (
        <GroupFields
          form={form}
          course={offering.course}
          locked={group?.identityLocked}
          groups={offering.groups}
        />
      )}
    </FormSheet>
  )
}
