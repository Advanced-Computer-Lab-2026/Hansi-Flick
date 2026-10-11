import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, LoaderCircle } from 'lucide-react'
import { toast } from 'sonner'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import api, { getErrorMessage } from '@/lib/api'
import { transcriptCells, transcriptFilename, transcriptSections } from './transcript-format'
import { fetchTranscriptPdf, saveTranscriptPdf } from './transcript-download'

const columns = [
  {
    id: 'code',
    header: 'Course code',
    accessorFn: (record) => transcriptCells(record)[0],
    cell: ({ getValue }) => <span className="font-mono">{getValue()}</span>,
  },
  {
    id: 'name',
    header: 'Course name',
    accessorFn: (record) => transcriptCells(record)[1],
    cell: ({ getValue }) => <span className="block max-w-sm break-words">{getValue()}</span>,
  },
  {
    id: 'credits',
    header: 'Credit hours',
    accessorFn: (record) => transcriptCells(record)[2],
  },
  {
    id: 'grade',
    header: 'Recorded grade',
    accessorFn: (record) => transcriptCells(record)[3],
  },
  {
    accessorKey: 'status',
    header: 'Status',
    cell: ({ getValue }) => <StatusBadge status={getValue()} />,
  },
]

function LoadError({ message, retry }) {
  return (
    <div role="alert">
      <EmptyState
        title="Could not load transcript"
        description={message}
        action={
          <Button variant="outline" onClick={retry}>
            Try again
          </Button>
        }
      />
    </div>
  )
}

function Issues({ issues }) {
  if (!issues?.length) return null
  return (
    <div
      role="alert"
      className="space-y-1 rounded-lg bg-warning p-3 text-sm text-warning-foreground"
    >
      <p className="font-medium">Academic data needs attention</p>
      <ul className="list-disc pl-5">
        {issues.map((issue, index) => (
          <li key={index}>
            {issue.message}
            {issue.recordId && ` (record ${issue.recordId})`}
          </li>
        ))}
      </ul>
    </div>
  )
}

// Remount before any fetch when the target changes; cleanup rejects obsolete responses.
export default function Transcript({ studentId }) {
  return <TranscriptYears key={studentId} studentId={studentId} />
}

function TranscriptYears({ studentId }) {
  const [history, setHistory] = useState(null)
  const [year, setYear] = useState('')
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const updateIdentity = useCallback((student) => {
    setHistory((current) => current && { ...current, student })
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    api
      .get(`/students/${studentId}/transcript-years`, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return
        setHistory(data)
        setYear(data.years[0] ?? '')
        if (reload) toast.success('Transcript years refreshed')
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        const message = getErrorMessage(error, 'Could not load academic years')
        setError(message)
        toast.error(message)
      })
    return () => controller.abort()
  }, [studentId, reload])

  const refresh = () => {
    setHistory(null)
    setYear('')
    setError('')
    setReload((value) => value + 1)
  }
  return (
    <section aria-label="Transcript" className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 className="font-display text-xl font-semibold">Transcript</h2>
          {history && (
            <p className="break-words">
              {history.student.fullName} ·{' '}
              <span className="font-mono">{history.student.studentId}</span>
            </p>
          )}
        </div>
        <Button variant="outline" onClick={refresh} disabled={!history && !error}>
          Refresh
        </Button>
      </div>
      {error ? (
        <LoadError message={error} retry={refresh} />
      ) : !history ? (
        <div role="status" aria-label="Loading academic years">
          <Skeleton className="h-40 w-full" />
        </div>
      ) : (
        <>
          <Issues issues={history.issues} />
          {!history.years.length ? (
            <EmptyState
              title="No academic history"
              description="This student has no recorded academic years."
            />
          ) : (
            <>
              <div className="flex flex-col gap-2">
                <Label htmlFor={`transcript-year-${studentId}`}>Academic year</Label>
                <Select value={year} onValueChange={setYear}>
                  <SelectTrigger
                    id={`transcript-year-${studentId}`}
                    className="w-full bg-card sm:w-56"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {history.years.map((value) => (
                      <SelectItem key={value} value={value}>
                        {value}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <YearTranscript
                key={`${studentId}:${year}`}
                studentId={studentId}
                year={year}
                onLoadedIdentity={updateIdentity}
              />
            </>
          )}
        </>
      )}
    </section>
  )
}

function YearTranscript({ studentId, year, onLoadedIdentity }) {
  const [transcript, setTranscript] = useState(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [downloading, setDownloading] = useState(false)
  const [downloadError, setDownloadError] = useState('')
  const [changed, setChanged] = useState(false)
  const downloadRequest = useRef(null)
  useEffect(() => () => downloadRequest.current?.abort(), [])
  useEffect(() => {
    const controller = new AbortController()
    api
      .get(`/students/${studentId}/transcripts`, {
        params: { academicYear: year },
        signal: controller.signal,
      })
      .then(({ data }) => {
        if (!controller.signal.aborted) {
          setTranscript(data)
          onLoadedIdentity(data.student)
        }
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        const message = getErrorMessage(error, 'Could not load the selected year')
        setError(message)
        toast.error(message)
      })
    return () => controller.abort()
  }, [studentId, year, reload, onLoadedIdentity])
  const retry = () => {
    downloadRequest.current?.abort()
    downloadRequest.current = null
    setDownloading(false)
    setTranscript(null)
    setError('')
    setDownloadError('')
    setChanged(false)
    setReload((value) => value + 1)
  }
  const download = async () => {
    // The ref locks synchronously, before React renders the disabled button.
    if (downloadRequest.current || !transcript?.records.length || changed) return
    const controller = new AbortController()
    downloadRequest.current = controller
    setDownloading(true)
    setDownloadError('')
    try {
      const blob = await fetchTranscriptPdf(api, studentId, transcript, controller.signal)
      if (controller.signal.aborted) return
      saveTranscriptPdf(blob, transcriptFilename(transcript))
      toast.success('Transcript PDF downloaded')
    } catch (error) {
      if (controller.signal.aborted) return
      setDownloadError(error.message)
      setChanged(error.status === 409)
      toast.error(error.message)
    } finally {
      if (!controller.signal.aborted) {
        downloadRequest.current = null
        setDownloading(false)
      }
    }
  }
  if (error) return <LoadError message={error} retry={retry} />
  if (!transcript)
    return (
      <div role="status" aria-label={`Loading transcript for ${year}`}>
        <Skeleton className="h-64 w-full" />
      </div>
    )
  return (
    <div className="space-y-6" aria-label={`Transcript for ${transcript.academicYear}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-display text-lg font-semibold">
          Academic year {transcript.academicYear}
        </h3>
        <Button
          variant="outline"
          onClick={download}
          disabled={downloading || changed || !transcript.records.length || !transcript.revision}
          aria-busy={downloading}
        >
          {downloading ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <Download className="size-4" />
          )}
          {downloading ? 'Generating PDF…' : 'Download PDF'}
        </Button>
      </div>
      {downloadError && (
        <div role="alert" className="space-y-2 text-sm">
          <p>{downloadError}</p>
          {changed && (
            <Button variant="outline" onClick={retry}>
              Refresh transcript
            </Button>
          )}
        </div>
      )}
      <Issues issues={transcript.issues} />
      {!transcript.records.length ? (
        <EmptyState
          title="No results for this year"
          description={`No academic records were found for ${transcript.academicYear}. Select another year or refresh the year list.`}
        />
      ) : (
        transcriptSections(transcript).map(({ season, label, records }) => (
          <section key={season} aria-label={label} className="min-w-0 space-y-3">
            <h4 className="font-display text-lg font-semibold">{label}</h4>
            <DataTable
              columns={columns}
              data={records}
              searchPlaceholder={`Search ${label} results`}
            />
          </section>
        ))
      )}
    </div>
  )
}
