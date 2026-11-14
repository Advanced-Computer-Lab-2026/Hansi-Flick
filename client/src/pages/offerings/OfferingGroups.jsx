import { useState } from 'react'
import ConfirmDialog from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { SLOT_TYPES, SLOT_TYPE_LABELS } from '@/constants'
import GroupFields, { SelectField } from './GroupFields'
import { blankGroup, groupTypes } from './offering-helpers'

export default function OfferingGroups({
  form,
  course,
  groups: watchedGroups,
  fields,
  append,
  remove,
}) {
  // Field-array entries provide stable identities while watched values catch up after removal.
  const groups = fields.map((field, index) => watchedGroups[index] ?? field)
  const [pendingRemoval, setPendingRemoval] = useState(null)
  const hasLectures = course.lectureHours > 0
  const hasTutorials = course.tutorialHours > 0
  const hasLabs = course.labHours > 0
  const sameNumber = (a, b) => String(a) === String(b)
  const nextNumber = (types) =>
    Math.max(
      0,
      ...form
        .getValues('groups')
        .filter((g) => types.includes(g.slotType))
        .map((g) => Number(g.groupNumber) || 0),
    ) + 1
  const lectureNumbers = [
    ...new Set(
      groups
        .filter((g) => g.slotType === SLOT_TYPES.LECTURE && Number(g.groupNumber) > 0)
        .map((g) => Number(g.groupNumber)),
    ),
  ].sort((a, b) => a - b)
  const set = (index, field, value) =>
    form.setValue(`groups.${index}.${field}`, value, { shouldDirty: true })
  const renameLecture = (next, previous) =>
    groups.forEach((group, index) => {
      if (group.slotType !== SLOT_TYPES.LECTURE && sameNumber(group.lectureGroup, previous))
        set(index, 'lectureGroup', next)
    })
  const addChildren = (lectureGroup) => {
    const number = nextNumber([SLOT_TYPES.TUTORIAL, SLOT_TYPES.LAB])
    append(
      [...(hasTutorials ? [SLOT_TYPES.TUTORIAL] : []), ...(hasLabs ? [SLOT_TYPES.LAB] : [])].map(
        (type) => ({ ...blankGroup(course, type, number), lectureGroup }),
      ),
    )
  }
  const requestRemoval = (indices, title) => setPendingRemoval({ indices, title })
  const card = (index, { nested = false, numberLocked = false, onNumberChange } = {}) => (
    <GroupFields
      form={form}
      course={course}
      prefix={`groups.${index}.`}
      fixedType
      nested={nested}
      numberLocked={numberLocked}
      onNumberChange={onNumberChange}
    />
  )
  const renderChild = (index) => {
    const group = groups[index]
    const partnerIndex =
      group.slotType === SLOT_TYPES.TUTORIAL
        ? groups.findIndex(
            (other) =>
              other.slotType === SLOT_TYPES.LAB &&
              sameNumber(other.groupNumber, group.groupNumber) &&
              sameNumber(other.lectureGroup, group.lectureGroup),
          )
        : -1
    return (
      <section
        key={fields[index].id}
        className="flex flex-col gap-4 rounded-lg border bg-background p-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h4 className="font-display text-lg font-semibold">
            {SLOT_TYPE_LABELS[group.slotType]} group {group.groupNumber || '—'}
          </h4>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() =>
              requestRemoval(
                partnerIndex < 0 ? [index] : [index, partnerIndex],
                `Remove ${SLOT_TYPE_LABELS[group.slotType].toLowerCase()} group ${group.groupNumber}${partnerIndex < 0 ? '' : ' and its matching lab'}?`,
              )
            }
          >
            Remove {partnerIndex < 0 ? 'group' : 'tutorial and lab'}
          </Button>
        </div>
        {/* The Coordinator decides which lecture group each tutorial or lab belongs to
            (product manager's request). Choosing another one moves it, with its lab, there. */}
        <SelectField
          form={form}
          name={`groups.${index}.lectureGroup`}
          label="Belongs to lecture group"
          options={lectureNumbers.map((number) => ({
            value: String(number),
            label: `Lecture group ${number}`,
          }))}
          onValueChange={(next) => {
            if (partnerIndex >= 0) set(partnerIndex, 'lectureGroup', next)
          }}
        />
        {card(index, {
          nested: true,
          onNumberChange: (next) => {
            if (partnerIndex >= 0) set(partnerIndex, 'groupNumber', next)
          },
        })}
        {partnerIndex >= 0 && (
          <section className="flex flex-col gap-3 border-t pt-4">
            <h4 className="font-display text-lg font-semibold">
              Lab group {groups[partnerIndex].groupNumber || '—'}
            </h4>
            <p className="text-sm text-muted-foreground">
              Paired with this tutorial. Its capacity and meetings are separate.
            </p>
            {card(partnerIndex, { nested: true, numberLocked: true })}
          </section>
        )}
      </section>
    )
  }
  return (
    <>
      <h2 className="font-display text-xl font-semibold">
        {hasLectures ? 'Lecture groups' : 'Tutorial and lab groups'}
      </h2>
      <p className="text-sm text-muted-foreground">
        {hasLectures
          ? 'Add tutorials and labs inside a lecture group; you can move one to another lecture group at any time. '
          : 'Record the batch lecture group for each tutorial or lab. '}
        Group numbers continue across the offering. Meeting counts are suggestions; capacities are
        independent and editable.
      </p>
      {hasLectures
        ? groups.map((lecture, index) => {
            if (lecture.slotType !== SLOT_TYPES.LECTURE) return null
            const children = groups
              .map((group, i) => ({ group, i }))
              .filter(
                ({ group }) =>
                  group.slotType !== SLOT_TYPES.LECTURE &&
                  sameNumber(group.lectureGroup, lecture.groupNumber),
              )
            return (
              <section
                key={fields[index].id}
                className="flex flex-col gap-4 rounded-xl border bg-muted p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-xl font-semibold">
                    Lecture group {lecture.groupNumber || '—'}
                  </h3>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      requestRemoval(
                        [index, ...children.map(({ i }) => i)],
                        `Remove lecture group ${lecture.groupNumber}?`,
                      )
                    }
                  >
                    Remove lecture group
                  </Button>
                </div>
                {card(index, { onNumberChange: renameLecture })}
                {(hasTutorials || hasLabs) && (
                  <div className="flex flex-col gap-4 border-t pt-4">
                    <p className="text-sm font-medium">
                      {hasTutorials ? 'Tutorials' : 'Labs'} in this lecture group
                    </p>
                    {children
                      .filter(
                        ({ group }) =>
                          group.slotType !== SLOT_TYPES.LAB ||
                          !children.some(
                            ({ group: other }) =>
                              other.slotType === SLOT_TYPES.TUTORIAL &&
                              sameNumber(other.groupNumber, group.groupNumber),
                          ),
                      )
                      .map(({ i }) => renderChild(i))}
                    <Button
                      type="button"
                      variant="outline"
                      className="h-auto self-start text-left whitespace-normal"
                      disabled={
                        !Number.isSafeInteger(Number(lecture.groupNumber)) ||
                        Number(lecture.groupNumber) < 1
                      }
                      onClick={() => addChildren(lecture.groupNumber)}
                    >
                      Add{' '}
                      {hasTutorials ? (hasLabs ? 'tutorial and matching lab' : 'tutorial') : 'lab'}{' '}
                      to lecture {lecture.groupNumber || '—'}
                    </Button>
                  </div>
                )}
              </section>
            )
          })
        : groups.map((group, index) => (
            <section key={fields[index].id} className="flex flex-col gap-3 rounded-xl border p-4">
              <h3 className="font-display text-lg font-semibold">
                {SLOT_TYPE_LABELS[group.slotType]} group {group.groupNumber || '—'}
              </h3>
              {card(index)}
              <Button
                type="button"
                variant="ghost"
                onClick={() => requestRemoval([index], 'Remove group?')}
              >
                Remove group
              </Button>
            </section>
          ))}
      <div className="flex flex-wrap gap-2">
        {(hasLectures ? [SLOT_TYPES.LECTURE] : groupTypes(course)).map((type) => (
          <Button
            key={type}
            type="button"
            variant="outline"
            onClick={() => append(blankGroup(course, type, nextNumber([type])))}
          >
            Add {SLOT_TYPE_LABELS[type].toLowerCase()} group
          </Button>
        ))}
      </div>
      <ConfirmDialog
        open={Boolean(pendingRemoval)}
        onOpenChange={(open) => {
          if (!open) setPendingRemoval(null)
        }}
        title={pendingRemoval?.title ?? 'Remove group?'}
        description="This removes the selected group and any nested tutorial/lab groups, including their entered meetings, from this unsaved offering."
        destructive
        confirmLabel="Remove"
        onConfirm={() => remove(pendingRemoval.indices)}
      />
    </>
  )
}
