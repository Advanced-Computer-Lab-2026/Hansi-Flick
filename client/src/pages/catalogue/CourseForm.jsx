import { z } from 'zod'
import FormSheet from '@/components/form/FormSheet'
import FormField from '@/components/form/FormField'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  COURSE_TYPES,
  COURSE_TYPE_LABELS,
  MAJORS,
  SEASONS,
  SEASON_LABELS,
  FACULTIES,
} from '@/constants'
import api from '@/lib/api'

const number = z
  .union([z.number(), z.string().trim().min(1, 'Enter a number')])
  .pipe(z.coerce.number().min(0, 'Enter a non-negative number'))
const schema = z
  .object({
    code: z.string().trim().min(1, 'Enter a course code'),
    name: z.string().trim().min(1, 'Enter a course name'),
    creditHours: number,
    lectureHours: number,
    tutorialHours: number,
    labHours: number,
    courseType: z.enum(Object.values(COURSE_TYPES)),
    csen: z.boolean(),
    dmet: z.boolean(),
    csenSemester: z.string(),
    dmetSemester: z.string(),
    offeringSeasons: z.array(z.enum(Object.values(SEASONS))).min(1, 'Select an offering season'),
    prerequisites: z.array(z.string()),
  })
  .superRefine((values, context) => {
    if (!values.csen && !values.dmet)
      context.addIssue({ code: 'custom', path: ['csen'], message: 'Select at least one major' })
    for (const key of ['csen', 'dmet']) {
      if (!values[key]) continue
      const text = values[`${key}Semester`]
      if (!text && values.courseType === COURSE_TYPES.ELECTIVE) continue
      const value = Number(text)
      if (!Number.isInteger(value) || value < 1 || value > 10)
        context.addIssue({
          code: 'custom',
          path: [`${key}Semester`],
          message: 'Enter a semester from 1 to 10',
        })
    }
  })

export default function CourseForm({ open, onOpenChange, course, courses, onSaved }) {
  const placement = (major) => course?.curriculum.find((item) => item.major === major)
  const defaults = {
    code: course?.code ?? '',
    name: course?.name ?? '',
    creditHours: course?.creditHours ?? 0,
    lectureHours: course?.lectureHours ?? 0,
    tutorialHours: course?.tutorialHours ?? 0,
    labHours: course?.labHours ?? 0,
    courseType: course?.courseType ?? COURSE_TYPES.CORE,
    csen: Boolean(placement(MAJORS.CSEN)),
    dmet: Boolean(placement(MAJORS.DMET)),
    csenSemester: String(placement(MAJORS.CSEN)?.semester ?? ''),
    dmetSemester: String(placement(MAJORS.DMET)?.semester ?? ''),
    offeringSeasons: course?.offeringSeasons ?? [],
    prerequisites: course?.prerequisites.map((item) => item._id ?? item) ?? [],
  }
  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title={course ? 'Edit course' : 'Create course'}
      description={`Faculty: ${FACULTIES.MET}. Set the study plan separately for each major.`}
      schema={schema}
      defaultValues={defaults}
      submitLabel={course ? 'Save changes' : 'Create course'}
      successMessage={course ? 'Course updated' : 'Course created'}
      onSubmit={async (values) => {
        const { csen, dmet, csenSemester, dmetSemester, ...body } = values
        body.curriculum = [
          ...(csen
            ? [{ major: MAJORS.CSEN, semester: csenSemester ? Number(csenSemester) : null }]
            : []),
          ...(dmet
            ? [{ major: MAJORS.DMET, semester: dmetSemester ? Number(dmetSemester) : null }]
            : []),
        ]
        if (course) await api.patch(`/courses/${course._id}`, body)
        else await api.post('/courses', body)
        await onSaved()
      }}
    >
      {(form) => (
        <>
          <FormField form={form} name="code" label="Course code">
            {(field) => <Input {...field} className="font-mono" placeholder="CSEN 101" />}
          </FormField>
          <FormField form={form} name="name" label="Course name">
            {(field) => <Input {...field} />}
          </FormField>
          <FormField form={form} name="courseType" label="Course type">
            {({ onChange, ...field }) => (
              <Select {...field} onValueChange={onChange}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.values(COURSE_TYPES).map((type) => (
                    <SelectItem key={type} value={type}>
                      {COURSE_TYPE_LABELS[type]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </FormField>
          <div className="grid grid-cols-2 gap-4">
            {[
              ['creditHours', 'Credit hours'],
              ['lectureHours', 'Lecture hours'],
              ['tutorialHours', 'Tutorial hours'],
              ['labHours', 'Lab hours'],
            ].map(([key, label]) => (
              <FormField key={key} form={form} name={key} label={label}>
                {(field) => <Input {...field} type="number" min="0" step="0.5" />}
              </FormField>
            ))}
          </div>
          <h2 className="font-display text-lg">Study plan</h2>
          <p className="text-sm text-muted-foreground">Electives may have no fixed semester.</p>
          {['csen', 'dmet'].map((key) => (
            <div key={key} className="grid grid-cols-2 items-center gap-4">
              <FormField form={form} name={key} label={key.toUpperCase()}>
                {({ value, onChange, ...field }) => (
                  <Checkbox
                    {...field}
                    checked={value}
                    onCheckedChange={(checked) => onChange(checked === true)}
                  />
                )}
              </FormField>
              <FormField
                form={form}
                name={`${key}Semester`}
                label={`${key.toUpperCase()} semester`}
              >
                {(field) => <Input {...field} type="number" min="1" max="10" step="1" />}
              </FormField>
            </div>
          ))}
          <FormField form={form} name="offeringSeasons" label="Offering seasons">
            {({ value, onChange }) => (
              <div className="flex flex-wrap gap-4">
                {Object.values(SEASONS).map((season) => (
                  <label key={season} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={value.includes(season)}
                      onCheckedChange={(checked) =>
                        onChange(
                          checked ? [...value, season] : value.filter((item) => item !== season),
                        )
                      }
                    />
                    {SEASON_LABELS[season]}
                  </label>
                ))}
              </div>
            )}
          </FormField>
          <FormField
            form={form}
            name="prerequisites"
            label="Prerequisites"
            description="Leave all unchecked if the course has no prerequisites."
          >
            {({ value, onChange }) => (
              <div className="flex max-h-56 flex-col gap-2 overflow-y-auto rounded-md border p-3">
                {courses
                  .filter((item) => item._id !== course?._id)
                  .map((item) => (
                    <label key={item._id} className="flex items-start gap-2 text-sm">
                      <Checkbox
                        checked={value.includes(item._id)}
                        onCheckedChange={(checked) =>
                          onChange(
                            checked ? [...value, item._id] : value.filter((id) => id !== item._id),
                          )
                        }
                      />
                      <span>
                        <span className="font-mono">{item.code}</span> · {item.name}
                      </span>
                    </label>
                  ))}
                {courses.filter((item) => item._id !== course?._id).length === 0 && (
                  <p className="text-sm text-muted-foreground">No other courses yet.</p>
                )}
              </div>
            )}
          </FormField>
        </>
      )}
    </FormSheet>
  )
}
