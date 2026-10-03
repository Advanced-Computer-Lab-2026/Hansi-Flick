import { useState } from 'react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import DataTable from '@/components/DataTable'
import api, { getErrorMessage } from '@/lib/api'

const template =
  'code,name,creditHours,courseType,faculty,major,recommendedSemester,offeringSeasons,prerequisites,lectureHours,tutorialHours,labHours\nDEMO 101,Example course,3,core,MET,CSEN;DMET,1;1,winter,,2,2,0\n'

export default function CsvImport({ open, onOpenChange, onImported }) {
  const [csv, setCsv] = useState('')
  const [preview, setPreview] = useState(null)
  const [errors, setErrors] = useState([])
  const [pending, setPending] = useState(false)
  const clear = () => {
    setCsv('')
    setPreview(null)
    setErrors([])
  }
  const run = async (commit) => {
    setPending(true)
    setErrors([])
    try {
      const { data } = await api.post(commit ? '/courses/import' : '/courses/import/preview', {
        csv,
      })
      if (commit) {
        toast.success(`${data.created} courses created, ${data.updated} updated`)
        await onImported()
        clear()
        onOpenChange(false)
      } else {
        setPreview(data)
        toast.success('CSV validated. Review the courses before importing.')
      }
    } catch (failure) {
      setPreview(null)
      setErrors(
        failure.response?.data?.errors?.length
          ? failure.response.data.errors
          : [{ message: getErrorMessage(failure) }],
      )
      toast.error(getErrorMessage(failure))
    } finally {
      setPending(false)
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) {
          clear()
          onOpenChange(next)
        }
      }}
    >
      <DialogContent className="max-h-screen overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">Import courses from CSV</DialogTitle>
          <DialogDescription>
            New codes create courses; existing codes update them. Every row must be valid before any
            changes are saved.
          </DialogDescription>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Use semicolons for multiple majors, seasons or prerequisite codes. Match semesters to
          majors in order, or use one semester for all. Electives may leave the semester blank.
          Faculty is MET. Optional hour columns preserve existing values when omitted. Maximum 50 KB
          and 500 courses.
        </p>
        <Button variant="outline" asChild>
          <a
            href={`data:text/csv;charset=utf-8,${encodeURIComponent(template)}`}
            download="catalogue-template.csv"
          >
            Download CSV template
          </a>
        </Button>
        <Label htmlFor="catalogue-csv">CSV file</Label>
        <Input
          id="catalogue-csv"
          type="file"
          accept=".csv,text/csv"
          disabled={pending}
          onChange={async (event) => {
            clear()
            const file = event.target.files?.[0]
            if (!file) return
            if (file.size > 50000) {
              setErrors([{ message: 'Choose a CSV file of 50 KB or smaller' }])
              return
            }
            setPending(true)
            try {
              setCsv(await file.text())
            } catch {
              setErrors([{ message: 'Could not read this file. Choose it again.' }])
            } finally {
              setPending(false)
            }
          }}
        />
        {errors.length > 0 && (
          <div role="alert">
            <DataTable
              columns={[
                { accessorKey: 'row', header: 'CSV line' },
                { accessorKey: 'field', header: 'Field' },
                { accessorKey: 'message', header: 'Error' },
              ]}
              data={errors}
              searchPlaceholder="Search errors"
            />
          </div>
        )}
        {preview && (
          <DataTable
            columns={[
              { accessorKey: 'row', header: 'CSV line' },
              {
                accessorKey: 'code',
                header: 'Code',
                cell: ({ getValue }) => <span className="font-mono">{getValue()}</span>,
              },
              { accessorKey: 'name', header: 'Course' },
              { accessorKey: 'action', header: 'Action' },
            ]}
            data={preview}
            searchPlaceholder="Search preview"
          />
        )}
        <div className="flex justify-end gap-2">
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => {
              clear()
              onOpenChange(false)
            }}
          >
            Cancel
          </Button>
          <Button disabled={!csv || pending} onClick={() => run(Boolean(preview))}>
            {pending
              ? 'Please wait…'
              : preview
                ? `Import ${preview.length} courses`
                : 'Validate CSV'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
