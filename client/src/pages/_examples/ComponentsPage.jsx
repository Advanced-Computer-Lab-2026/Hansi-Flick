import { useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { z } from 'zod'
import ConfirmDialog from '@/components/ConfirmDialog'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import FormDialog from '@/components/form/FormDialog'
import FormField from '@/components/form/FormField'
import FormSheet from '@/components/form/FormSheet'
import PageHeader from '@/components/PageHeader'
import StatCard, { StatGroup } from '@/components/StatCard'
import StatusBadge from '@/components/StatusBadge'
import TimeInput from '@/components/TimeInput'
import WeekCalendar from '@/components/WeekCalendar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import {
  ACADEMIC_STANDING,
  ADVISING_WORKFLOW_STATUS,
  ADVISING_WORKFLOW_STATUS_LABELS,
  COURSE_RECORD_STATUS,
  MAJORS,
  MEETING_FREQUENCIES,
  MEETING_WEEKS,
  NORMAL_WORKFLOW_STATUS,
  PUBLICATION_STATUS,
  SEASON_LABELS,
  SEASONS,
  SLOT_TYPES,
} from '@/constants'

// Development only (/dev/components): every shared component with fake data, so
// you can see how each looks and copy how it's used. Not part of the product.

const { LECTURE, TUTORIAL, LAB } = SLOT_TYPES

const GROUP_1 = [
  ['saturday', '08:15', '09:45', 'CSEN 701', 'Embedded System Architecture', LECTURE, 1, 'H12'],
  ['saturday', '10:00', '11:30', 'DMET 502', 'Computer Graphics', LECTURE, 1, 'H12'],
  ['sunday', '08:15', '09:45', 'CSEN 703', 'Analysis and Design of Algorithms', LECTURE, 1, 'H12'],
  ['sunday', '10:00', '11:30', 'CSEN 702', 'Microprocessors', LECTURE, 1, 'H12'],
  ['monday', '08:15', '09:45', 'CSEN 701', 'Embedded System Architecture', TUTORIAL, 1, 'C7.201'],
  ['monday', '10:00', '11:30', 'DMET 502', 'Computer Graphics', TUTORIAL, 1, 'C7.201'],
  [
    'tuesday',
    '08:15',
    '09:45',
    'CSEN 703',
    'Analysis and Design of Algorithms',
    TUTORIAL,
    1,
    'C7.201',
  ],
  ['tuesday', '10:00', '11:30', 'CSEN 702', 'Microprocessors', TUTORIAL, 1, 'C7.201'],
  ['wednesday', '08:15', '09:45', 'DMET 502', 'Computer Graphics', LAB, 1, 'C6.101'],
  ['wednesday', '10:00', '11:30', 'CSEN 704', 'Advanced Computer Lab', LAB, 1, 'C6.101'],
  // CSEN 704's lab group 1 meets twice a week (4 lab hours): one group, two items.
  ['tuesday', '11:45', '13:15', 'CSEN 704', 'Advanced Computer Lab', LAB, 1, 'C6.101'],
  // 3 lecture hours: a weekly lecture plus one every other week.
  [
    'saturday',
    '15:45',
    '17:15',
    'CSEN 701',
    'Embedded System Architecture',
    LECTURE,
    1,
    'H12',
    MEETING_FREQUENCIES.BIWEEKLY,
    MEETING_WEEKS.ODD,
  ],
  // Same time as CSEN 701 above, but in the other weeks: they alternate, no clash.
  [
    'saturday',
    '15:45',
    '17:15',
    'CSEN 702',
    'Microprocessors',
    LECTURE,
    1,
    'H13',
    MEETING_FREQUENCIES.BIWEEKLY,
    MEETING_WEEKS.EVEN,
  ],
].map(
  (
    [
      day,
      startTime,
      endTime,
      courseCode,
      courseName,
      slotType,
      groupNumber,
      room,
      frequency,
      weeks,
    ],
    index,
  ) => ({
    id: `example-${index}`,
    day,
    startTime,
    endTime,
    courseCode,
    courseName,
    slotType,
    groupNumber,
    room,
    frequency: frequency ?? MEETING_FREQUENCIES.WEEKLY,
    weeks,
  }),
)

const WITH_CLASH = [
  ...GROUP_1,
  {
    day: 'monday',
    startTime: '08:15',
    endTime: '09:45',
    courseCode: 'CSEN 601',
    slotType: LAB,
    room: 'C6.104',
  },
]

const NAMES = [
  'Ahmed Hossam',
  'Ali Samy',
  'Yasmin Tarek',
  'Karim Mostafa',
  'Salma Hesham',
  'Omar Fekry',
  'Laila Magdy',
  'Hassan Ibrahim',
  'Mariam Adel',
  'Youssef Nabil',
  'Farida Ashraf',
  'Mohamed Reda',
]
const STATUSES = Object.values(ADVISING_WORKFLOW_STATUS)
const STUDENTS = Array.from({ length: 24 }, (_, i) => ({
  _id: String(i),
  studentId: `58-${String(12000 + i * 37).padStart(5, '0')}`,
  fullName: `${NAMES[i % NAMES.length]}${i >= NAMES.length ? ' II' : ''}`,
  major: i % 3 ? MAJORS.CSEN : MAJORS.DMET,
  currentSemester: 3 + (i % 6),
  advisor: ['Rania Fathy', 'Omar Khaled', ''][i % 3],
  status: STATUSES[i % STATUSES.length],
}))

const COLUMNS = [
  {
    accessorKey: 'studentId',
    header: 'Student ID',
    cell: ({ getValue }) => <span className="font-mono">{getValue()}</span>,
  },
  { accessorKey: 'fullName', header: 'Name' },
  { accessorKey: 'major', header: 'Major' },
  { accessorKey: 'currentSemester', header: 'Semester' },
  {
    accessorKey: 'advisor',
    header: 'Advisor',
    cell: ({ getValue }) =>
      getValue() || <span className="text-muted-foreground">Not assigned</span>,
  },
  {
    accessorKey: 'status',
    header: 'Workflow status',
    cell: ({ getValue }) => <StatusBadge status={getValue()} />,
  },
]

const slotSchema = z
  .object({
    academicYear: z.string().regex(/^\d{4}\/\d{4}$/, 'Use the format 2026/2027'),
    season: z.enum(Object.values(SEASONS), { message: 'Choose a season' }),
    startTime: z.string().min(1, 'Enter a start time'),
    endTime: z.string().min(1, 'Enter an end time'),
    note: z.string().max(200, 'Keep the note under 200 characters'),
  })
  .refine((values) => values.endTime > values.startTime, {
    path: ['endTime'],
    message: 'End time must be after the start time',
  })

const EMPTY_FORM = { academicYear: '', season: '', startTime: '', endTime: '', note: '' }

// Pretends to be the server rejecting a duplicate, to show inline server errors.
async function fakeSave(values) {
  await new Promise((resolve) => setTimeout(resolve, 600))
  if (values.academicYear === '2026/2027') {
    throw {
      response: {
        data: {
          message: 'A term with this academic year and season already exists',
          errors: [{ field: 'academicYear', message: 'Winter 2026/2027 already exists' }],
        },
      },
    }
  }
}

function ExampleFields({ form }) {
  return (
    <>
      <FormField
        form={form}
        name="academicYear"
        label="Academic year"
        description="Try 2026/2027 to see a server error."
      >
        {(field) => <Input placeholder="2026/2027" {...field} />}
      </FormField>
      <FormField form={form} name="season" label="Season">
        {({ value, onChange, ...field }) => (
          <Select value={value} onValueChange={onChange}>
            <SelectTrigger className="w-48 bg-card" {...field}>
              <SelectValue placeholder="Choose a season" />
            </SelectTrigger>
            <SelectContent>
              {Object.values(SEASONS).map((season) => (
                <SelectItem key={season} value={season}>
                  {SEASON_LABELS[season]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </FormField>
      <div className="flex gap-4">
        <FormField form={form} name="startTime" label="Start time">
          {(field) => <TimeInput {...field} />}
        </FormField>
        <FormField form={form} name="endTime" label="End time">
          {(field) => <TimeInput {...field} />}
        </FormField>
      </div>
      <FormField form={form} name="note" label="Note (optional)">
        {(field) => <Textarea rows={3} {...field} />}
      </FormField>
    </>
  )
}

export default function ComponentsPage() {
  const navigate = useNavigate()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [tableLoading, setTableLoading] = useState(false)

  const showLoading = () => {
    setTableLoading(true)
    setTimeout(() => setTableLoading(false), 1500)
  }

  return (
    <>
      <PageHeader
        title="Component examples"
        breadcrumbs={[{ label: 'Development' }]}
        meta={
          <>
            <span className="font-mono text-foreground">client/src/components</span>
            <span>Development only</span>
          </>
        }
        actions={
          <>
            <Button variant="outline" onClick={() => setSheetOpen(true)}>
              Open form sheet
            </Button>
            <Button onClick={() => setDialogOpen(true)}>Open form dialog</Button>
          </>
        }
      />

      <Tabs defaultValue="page">
        <TabsList>
          <TabsTrigger value="page">Page parts</TabsTrigger>
          <TabsTrigger value="table">Table</TabsTrigger>
          <TabsTrigger value="forms">Forms and dialogs</TabsTrigger>
          <TabsTrigger value="calendar">Calendar</TabsTrigger>
        </TabsList>

        <TabsContent value="page" className="flex flex-col gap-8 pt-4">
          <Section title="StatGroup and StatCard">
            <StatGroup>
              <StatCard label="Credit hours" value={24} suffix="/ 28" />
              <StatCard label="GPA" value="2.84" />
              <StatCard label="Completed hours" value={142} />
              <StatCard
                label="Blocking step"
                value="CSEN 601 lab slot not assigned"
                tone="warning"
              />
            </StatGroup>
          </Section>

          <Section title="StatusBadge">
            <div className="flex flex-col gap-3">
              <BadgeRow statuses={Object.values(ADVISING_WORKFLOW_STATUS)} />
              <BadgeRow statuses={Object.values(NORMAL_WORKFLOW_STATUS)} />
              <BadgeRow
                statuses={[
                  ...Object.values(PUBLICATION_STATUS),
                  ...Object.values(ACADEMIC_STANDING),
                  ...Object.values(COURSE_RECORD_STATUS),
                ]}
              />
              <div className="flex gap-2">
                <StatusBadge label="Lab missing" tone="warning" />
                <StatusBadge label="Mandatory" tone="danger" />
              </div>
            </div>
          </Section>

          <Section title="EmptyState">
            <div className="rounded-xl border bg-card">
              <EmptyState
                title="No preferences submitted"
                description="The student hasn't submitted scheduling preferences. A schedule can still be created."
                action={<Button variant="outline">Create draft schedule</Button>}
              />
            </div>
          </Section>
        </TabsContent>

        <TabsContent value="table" className="pt-4">
          <DataTable
            columns={COLUMNS}
            data={STUDENTS}
            loading={tableLoading}
            searchPlaceholder="Search by ID or name"
            filters={[
              {
                column: 'status',
                label: 'Statuses',
                options: STATUSES.map((value) => ({
                  value,
                  label: ADVISING_WORKFLOW_STATUS_LABELS[value],
                })),
              },
              {
                column: 'major',
                label: 'Majors',
                options: [MAJORS.CSEN, MAJORS.DMET].map((value) => ({ value, label: value })),
              },
            ]}
            onRowClick={(student) => toast(`Would open ${student.fullName}'s Student Workspace`)}
            toolbar={
              <Button variant="outline" onClick={showLoading}>
                Show loading state
              </Button>
            }
          />
        </TabsContent>

        <TabsContent value="forms" className="flex flex-col gap-8 pt-4">
          <Section title="FormDialog, FormSheet and ConfirmDialog">
            <div className="flex flex-wrap gap-2.5">
              <Button onClick={() => setDialogOpen(true)}>Open form dialog</Button>
              <Button variant="outline" onClick={() => setSheetOpen(true)}>
                Open form sheet
              </Button>
              <Button variant="destructive" onClick={() => setConfirmOpen(true)}>
                Delete offering
              </Button>
            </div>
          </Section>
          <Section title="Empty table">
            <DataTable
              columns={COLUMNS}
              data={[]}
              emptyState={{
                title: 'No students match this advisor',
                description: 'Students appear here once a coordinator assigns them.',
              }}
            />
          </Section>
        </TabsContent>

        <TabsContent value="calendar" className="flex flex-col gap-8 pt-4">
          <Section title="WeekCalendar (full)">
            <WeekCalendar slots={GROUP_1} caption="CSEN semester 7, group 1" />
          </Section>
          <Section title="WeekCalendar (compact, with a clash)">
            <div className="max-w-2xl">
              <WeekCalendar slots={WITH_CLASH} size="compact" caption="Draft with a clash" />
            </div>
          </Section>
          <Button variant="link" className="w-fit px-0" onClick={() => navigate('/')}>
            Back to my home page
          </Button>
        </TabsContent>
      </Tabs>

      <FormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        title="Create term"
        description="An example form: leave fields empty or put the end before the start."
        schema={slotSchema}
        defaultValues={EMPTY_FORM}
        submitLabel="Create term"
        successMessage="Term created"
        onSubmit={fakeSave}
      >
        {(form) => <ExampleFields form={form} />}
      </FormDialog>

      <FormSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        title="Create term"
        description="The same form in a side sheet, for longer forms."
        schema={slotSchema}
        defaultValues={EMPTY_FORM}
        submitLabel="Create term"
        successMessage="Term created"
        onSubmit={fakeSave}
      >
        {(form) => <ExampleFields form={form} />}
      </FormSheet>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Delete the CSEN 501 offering?"
        description="Its lecture and tutorial groups are deleted too. No students are assigned, so no schedules change."
        confirmLabel="Delete offering"
        destructive
        successMessage="Offering deleted"
        onConfirm={() => new Promise((resolve) => setTimeout(resolve, 600))}
      />
    </>
  )
}

function Section({ title, children }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  )
}

function BadgeRow({ statuses }) {
  return (
    <div className="flex flex-wrap gap-2">
      {[...new Set(statuses)].map((status) => (
        <StatusBadge key={status} status={status} />
      ))}
    </div>
  )
}
